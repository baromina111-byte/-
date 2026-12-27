/**
 * The Model Context Protocol over HTTP, for tools only. Every request is answered on its own with
 * one JSON document, so nothing has to be remembered between two of them. Two generations of the
 * protocol are spoken here:
 *
 * - up to 2025-11-25 a client says hello first ("initialize") and names the version in a header;
 * - from 2026-07-28 there is no hello: each request says in "_meta" who asks and in which version.
 *
 * https://modelcontextprotocol.io/specification
 */
import { empty, json, Problem } from "./http.js";
import { wrong } from "./tools.js";

/** @import { Tool } from "./tools.js" */

const OLDER = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const CURRENT = ["2026-07-28"];
const META = "io.modelcontextprotocol/";

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;
const HEADER_MISMATCH = -32020;
const UNSUPPORTED_VERSION = -32022;

/** What Claude may ask for in a minute at most is far below this. */
const MOST_BYTES = 512 * 1024;

class RpcError extends Error {
  /** @param {number} code @param {string} message @param {number} status @param {unknown} [data] */
  constructor(code, message, status, data) {
    super(message);
    this.code = code;
    this.status = status;
    this.data = data;
  }
}

/** @param {unknown} value @returns {value is Record<string, any>} */
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** A header may carry text beyond ASCII as "=?base64?…?=". @param {string} value */
function decoded(value) {
  const inner = /^=\?base64\?(.*)\?=$/.exec(value.trim())?.[1];
  if (inner === undefined) return value.trim();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(inner), (character) => character.charCodeAt(0)));
  } catch {
    return null;
  }
}

/**
 * Whether the request speaks the current generation, after checking that headers and body agree.
 * @param {Request} request @param {any} message
 */
function isCurrent(request, message) {
  const header = request.headers.get("mcp-protocol-version")?.trim();
  const meta = isObject(message.params) && isObject(message.params["_meta"]) ? message.params["_meta"] : null;
  const claimed = meta?.[`${META}protocolVersion`];
  if (claimed === undefined) {
    if (header && header >= /** @type {string} */ (CURRENT[0]) && message.id !== undefined) throw new RpcError(INVALID_PARAMS, `Missing _meta["${META}protocolVersion"]`, 400);
    return false;
  }
  if (typeof claimed !== "string") throw new RpcError(INVALID_PARAMS, `_meta["${META}protocolVersion"] must be a string`, 400);
  if (OLDER.includes(claimed)) return false;
  if (!CURRENT.includes(claimed)) throw new RpcError(UNSUPPORTED_VERSION, `Unsupported protocol version: ${claimed}`, 400, { supported: CURRENT, requested: claimed });
  if (message.id === undefined) return true;

  if (header !== claimed) throw new RpcError(HEADER_MISMATCH, "MCP-Protocol-Version does not match the request's _meta", 400);
  if (request.headers.get("mcp-method")?.trim() !== message.method) throw new RpcError(HEADER_MISMATCH, "Mcp-Method does not match the request's method", 400);
  if (message.method === "tools/call") {
    const name = request.headers.get("mcp-name");
    if (name === null || decoded(name) !== message.params.name) throw new RpcError(HEADER_MISMATCH, "Mcp-Name does not match the tool's name", 400);
  }
  if (!isObject(meta?.[`${META}clientCapabilities`])) throw new RpcError(INVALID_PARAMS, `Missing _meta["${META}clientCapabilities"]`, 400);
  return true;
}

/** @param {Record<string, Tool>} tools */
function listed(tools) {
  return Object.entries(tools).map(([name, { title, description, inputSchema, changes }]) => ({
    name,
    title,
    description,
    inputSchema,
    annotations: changes
      ? { title, readOnlyHint: false, destructiveHint: name === "update_video" || name === "set_thumbnail", idempotentHint: true, openWorldHint: true }
      : { title, readOnlyHint: true, openWorldHint: true },
  }));
}

/**
 * Problems with the work go to Claude as the tool's answer, in words it can pass on. Only a call
 * that makes no sense is an error of the protocol.
 * @param {Record<string, Tool>} tools @param {any} params @param {() => Promise<boolean>} paused
 */
async function called(tools, params, paused) {
  const name = params?.name;
  const tool = typeof name === "string" && Object.hasOwn(tools, name) ? tools[name] : undefined;
  if (!tool) throw new RpcError(INVALID_PARAMS, `Unknown tool: ${String(name).slice(0, 60)}`, 200);
  const failed = (/** @type {string} */ code, /** @type {string} */ message, facts = {}) => {
    const answer = { error: code, message, ...facts };
    return { content: [{ type: "text", text: JSON.stringify(answer) }], structuredContent: answer, isError: true };
  };

  const input = params.arguments ?? {};
  const fault = wrong(tool.inputSchema, input);
  if (fault) return failed("bad-input", fault);
  try {
    if (tool.changes && (await paused())) return failed("paused", "설정 페이지에서 '잠시 멈춤'을 켜 두어 아무것도 올리거나 바꾸지 않았습니다.");
    const value = await tool.run(input);
    return { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value, isError: false };
  } catch (error) {
    if (error instanceof Problem) return failed(error.code, error.message, error.facts);
    console.error("tool failed", name, error);
    return failed("broken", "서버에서 문제가 생겼습니다. 잠시 뒤 다시 시도해 주세요.");
  }
}

/**
 * @param {Request} request
 * @param {{ tools: Record<string, Tool>, paused: () => Promise<boolean>, info: { name: string, title: string, version: string }, instructions: string }} server
 * @returns {Promise<Response>}
 */
export async function answerMcp(request, { tools, paused, info, instructions }) {
  if (request.method !== "POST") return empty(405, { Allow: "POST" });
  /** @type {string | number | null} */
  let id = null;
  try {
    if (Number(request.headers.get("content-length") ?? 0) > MOST_BYTES) throw new RpcError(INVALID_REQUEST, "The request is too large", 413);
    /** @type {any} */
    let message;
    try {
      message = await request.json();
    } catch {
      throw new RpcError(PARSE_ERROR, "The request is not JSON", 400);
    }
    if (!isObject(message) || message["jsonrpc"] !== "2.0") throw new RpcError(INVALID_REQUEST, "Not a JSON-RPC message", 400);
    // An answer to a question this server never asks.
    if (message["method"] === undefined && ("result" in message || "error" in message)) return empty(202);
    if (typeof message["method"] !== "string") throw new RpcError(INVALID_REQUEST, "Not a JSON-RPC message", 400);
    const silent = message["id"] === undefined;
    if (!silent && typeof message["id"] !== "string" && typeof message["id"] !== "number") throw new RpcError(INVALID_REQUEST, "A request needs an id", 400);
    id = message["id"] ?? null;

    const current = isCurrent(request, message);
    if (silent) return empty(202);
    const result = await resultOf(message, current);
    const full = current ? { resultType: "complete", ...result, _meta: { [`${META}serverInfo`]: info } } : result;
    return json({ jsonrpc: "2.0", id, result: full });
  } catch (error) {
    if (error instanceof RpcError) return json({ jsonrpc: "2.0", id, error: { code: error.code, message: error.message, ...(error.data ? { data: error.data } : {}) } }, error.status);
    console.error("request failed", error);
    return json({ jsonrpc: "2.0", id, error: { code: INTERNAL_ERROR, message: "Internal error" } }, 500);
  }

  /** @param {any} message @param {boolean} current @returns {Promise<Record<string, unknown>>} */
  async function resultOf({ method, params }, current) {
    // How long the answer may be kept: the list changes only with a new version of this server.
    const lasting = current ? { ttlMs: 300_000, cacheScope: "private" } : {};
    if (method === "tools/list") return { tools: listed(tools), ...lasting };
    if (method === "tools/call") return called(tools, params, paused);
    if (current && method === "server/discover") return { supportedVersions: CURRENT, capabilities: { tools: {} }, instructions, ...lasting };
    if (!current && method === "ping") return {};
    if (!current && method === "initialize") {
      const wanted = params?.protocolVersion;
      return { protocolVersion: OLDER.includes(wanted) ? wanted : OLDER[0], capabilities: { tools: {} }, serverInfo: info, instructions };
    }
    throw new RpcError(METHOD_NOT_FOUND, `Method not found: ${String(method).slice(0, 60)}`, current ? 404 : 200);
  }
}
