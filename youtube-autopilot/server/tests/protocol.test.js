/** The two generations of the protocol, down to the codes. */
import assert from "node:assert/strict";
import test from "node:test";
import { readyStudio } from "./world.js";

const studio = await readyStudio();
const OLD = { "MCP-Protocol-Version": "2025-11-25" };
const NEW = "2026-07-28";
const meta = (version = NEW) => ({ "io.modelcontextprotocol/protocolVersion": version, "io.modelcontextprotocol/clientCapabilities": {}, "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" } });
const modern = (/** @type {string} */ method, /** @type {any} */ params = {}, /** @type {Record<string, string>} */ headers = {}, id = 1) =>
  studio.rpc({ jsonrpc: "2.0", id, method, params: { _meta: meta(), ...params } }, { "MCP-Protocol-Version": NEW, "Mcp-Method": method, ...(method === "tools/call" ? { "Mcp-Name": params.name } : {}), ...headers });

test("an older client says hello, and gets a version both know", async () => {
  const hello = async (/** @type {string} */ protocolVersion) => (await studio.rpc({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion, capabilities: {}, clientInfo: { name: "a", version: "1" } } })).body.result;
  const result = await hello("2025-06-18");
  assert.deepEqual([result.protocolVersion, result.capabilities, result.serverInfo.name], ["2025-06-18", { tools: {} }, "daymov-studio"]);
  assert.match(result.instructions, /list_channels/);
  assert.equal((await hello("2099-01-01")).protocolVersion, "2025-11-25");
  assert.equal((await studio.rpc({ jsonrpc: "2.0", method: "notifications/initialized" }, OLD)).status, 202);
  assert.deepEqual((await studio.rpc({ jsonrpc: "2.0", id: "p", method: "ping" }, OLD)).body, { jsonrpc: "2.0", id: "p", result: {} });
});

test("every tool has a title, a closed input and honest hints", async () => {
  const { tools } = (await studio.rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, OLD)).body.result;
  assert.deepEqual(tools.map((/** @type {any} */ tool) => tool.name), ["list_channels", "list_videos", "schedule_video", "get_upload", "update_video", "set_thumbnail", "get_audience"]);
  for (const tool of tools) {
    assert.ok(tool.title && tool.description && tool.annotations.title === tool.title, tool.name);
    assert.deepEqual([tool.inputSchema.type, tool.inputSchema.additionalProperties], ["object", false], tool.name);
    assert.equal(tool.annotations.readOnlyHint, /^(list|get_audience)/.test(tool.name), tool.name);
  }
});

test("the current generation needs no hello, and headers must agree with the body", async () => {
  const found = (await modern("server/discover")).body.result;
  assert.deepEqual([found.supportedVersions, found.resultType, found.capabilities, found._meta["io.modelcontextprotocol/serverInfo"].name], [[NEW], "complete", { tools: {} }, "daymov-studio"]);
  const listed = (await modern("tools/list")).body.result;
  assert.deepEqual([listed.tools.length, listed.resultType, listed.cacheScope], [7, "complete", "private"]);
  const called = (await modern("tools/call", { name: "list_channels", arguments: {} })).body.result;
  assert.deepEqual([called.isError, called.resultType, called.structuredContent.channels.length], [false, "complete", 2]);
  assert.deepEqual(JSON.parse(called.content[0].text), called.structuredContent);
  assert.equal((await modern("tools/call", { name: "list_channels" }, { "Mcp-Name": `=?base64?${btoa("list_channels")}?=` })).status, 200);

  const refused = async (/** @type {any} */ answer) => {
    const { status, body } = await answer;
    return [status, body.error.code];
  };
  assert.deepEqual(await refused(modern("tools/list", {}, { "MCP-Protocol-Version": "2025-11-25" })), [400, -32020]);
  assert.deepEqual(await refused(modern("tools/list", {}, { "Mcp-Method": "tools/call" })), [400, -32020]);
  assert.deepEqual(await refused(modern("tools/call", { name: "list_channels" }, { "Mcp-Name": "update_video" })), [400, -32020]);
  assert.deepEqual(await refused(modern("initialize")), [404, -32601]);
  assert.deepEqual(await refused(studio.rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { "MCP-Protocol-Version": NEW })), [400, -32602]);
  const other = await studio.rpc({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: meta("2027-05-05") } }, { "MCP-Protocol-Version": "2027-05-05", "Mcp-Method": "tools/list" });
  assert.deepEqual([other.status, other.body.error.code, other.body.error.data], [400, -32022, { supported: [NEW], requested: "2027-05-05" }]);
  const bare = { "io.modelcontextprotocol/protocolVersion": NEW };
  assert.deepEqual(await refused(modern("tools/list", { _meta: bare })), [400, -32602]);
});

test("what is not a request is refused with the right code", async () => {
  const code = async (/** @type {any} */ message) => {
    const { status, body } = await studio.rpc(message);
    return [status, body?.error.code];
  };
  assert.deepEqual(await code("{nonsense"), [400, -32700]);
  assert.deepEqual(await code([{ jsonrpc: "2.0", id: 1, method: "ping" }]), [400, -32600]);
  assert.deepEqual(await code({ id: 1, method: "ping" }), [400, -32600]);
  assert.deepEqual(await code({ jsonrpc: "2.0", id: null, method: "ping" }), [400, -32600]);
  assert.deepEqual(await code({ jsonrpc: "2.0", id: 1, method: "resources/list" }), [200, -32601]);
  assert.deepEqual(await code({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "delete_video" } }), [200, -32602]);
  assert.deepEqual(await code({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "constructor" } }), [200, -32602]);
  assert.equal((await studio.rpc({ jsonrpc: "2.0", id: 1, result: {} })).status, 202);

  const authorization = { Authorization: `Bearer ${studio.key}` };
  assert.equal((await studio.send("/mcp", { headers: authorization })).status, 405);
  assert.equal((await studio.send("/mcp", { method: "POST", headers: { ...authorization, Origin: "https://evil.example" }, body: "{}" })).status, 403);
  assert.equal((await studio.send("/mcp", { method: "POST", headers: { ...authorization, Origin: "https://claude.ai" }, body: "{}" })).status, 400);
});

test("a wrong input comes back as words for Claude", async () => {
  const fault = async (/** @type {string} */ name, /** @type {any} */ input) => (await studio.tool(name, input)).message;
  assert.equal(await fault("list_videos", {}), "input.channel is missing");
  assert.equal(await fault("list_videos", { channel: "DAYMOV", limit: 51 }), "input.limit must be from 1 to 50");
  assert.equal(await fault("list_videos", { channel: "DAYMOV", limit: 1.5 }), "input.limit must be integer");
  assert.equal(await fault("list_videos", { channel: "DAYMOV", video_ids: [1] }), "input.video_ids[0] must be string");
  assert.equal(await fault("schedule_video", { channel: "DAYMOV", title: "a", visibility: "secret" }), "input.visibility must be one of private, unlisted, public");
  assert.equal(await fault("schedule_video", { channel: "DAYMOV", title: "a", publishAt: "now" }), "input.publishAt is not known here");
  assert.equal(await fault("update_video", { channel: "DAYMOV", video_id: "x", translations: { ko: { description: "a" } } }), "input.translations.ko.title is missing");
});
