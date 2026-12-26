/**
 * One place for every connector call: reads may be retried once, writes never are, and each
 * failure keeps the code that tells the person what to do next.
 */

/** Codes after which a write may still have happened. */
const UNSURE = new Set(["server_unavailable", "upstream_error", "cancelled", "response_too_large"]);

export class ConnectorError extends Error {
  /**
   * @param {string} code @param {string} server @param {string} message
   * @param {{ retryable?: boolean, waitMs?: number }} [more]
   */
  constructor(code, server, message, { retryable = false, waitMs = 0 } = {}) {
    super(message);
    this.name = "ConnectorError";
    this.code = code;
    this.server = server;
    this.retryable = retryable;
    this.waitMs = waitMs;
  }

  /** The tool may have run although no answer arrived. */
  get unsure() {
    return UNSURE.has(this.code);
  }
}

/** @param {unknown} error @param {string} server */
export function asConnectorError(error, server) {
  if (error instanceof ConnectorError) return error;
  const raw = /** @type {{ code?: unknown, message?: unknown, retryable?: unknown, retryAfterMs?: unknown }} */ (error ?? {});
  return new ConnectorError(
    typeof raw.code === "string" ? raw.code : "upstream_error",
    server,
    typeof raw.message === "string" ? raw.message : String(error),
    { retryable: raw.retryable === true, waitMs: typeof raw.retryAfterMs === "number" ? raw.retryAfterMs : 0 },
  );
}

/**
 * The JSON answers of a result, first the structured one, then every text block that parses.
 * @param {any} result
 * @returns {unknown[]}
 */
export function answersIn(result) {
  /** @type {unknown[]} */
  const answers = [];
  if (result?.structuredContent !== undefined) answers.push(result.structuredContent);
  for (const block of Array.isArray(result?.content) ? result.content : []) {
    if (block?.type !== "text" || typeof block.text !== "string") continue;
    try {
      answers.push(JSON.parse(block.text));
    } catch {
      // Plain words, not data.
    }
  }
  if (!answers.length && result?.payload !== undefined) answers.push(result.payload);
  return answers;
}

/**
 * The first answer that looks right.
 * @template T
 * @param {unknown} result @param {(value: any) => boolean} fits @param {string} server
 * @returns {T}
 */
export function pick(result, fits, server) {
  const found = answersIn(result).find((value) => value !== null && fits(value));
  if (found === undefined) throw new ConnectorError("unexpected_answer", server, "예상과 다른 답을 받았습니다.");
  return /** @type {T} */ (found);
}

/**
 * @typedef {object} ReadOptions
 * @property {number} [fresh]     Serve a stored answer younger than this, in ms.
 * @property {number} [keep]      Keep the answer for this long, in ms.
 * @property {boolean} [refresh]  Skip the stored answer.
 *
 * @typedef {ReturnType<typeof createCaller>} Caller
 */

/**
 * @param {any} mcp The `mcp` capability.
 * @param {{ sleep?: (ms: number) => Promise<void>, random?: () => number, overhear?: (server: string, result: any) => void }} [tools] `overhear` is told of every answer.
 */
export function createCaller(mcp, { sleep = (ms) => new Promise((done) => setTimeout(done, ms)), random = Math.random, overhear = () => {} } = {}) {
  /** @param {string} server @param {string} tool @param {unknown} input @param {unknown} options */
  async function run(server, tool, input, options) {
    let result;
    try {
      result = await mcp.callTool(server, tool, input, options);
    } catch (error) {
      throw asConnectorError(error, server);
    }
    overhear(server, result);
    return result;
  }

  return {
    /** @param {string} server @param {string} tool @param {unknown} input @param {ReadOptions} [options] */
    async read(server, tool, input, { fresh = 0, keep = 300_000, refresh = false } = {}) {
      const options = { cache: { staleTime: fresh, gcTime: Math.max(keep, fresh), ...(refresh ? { refresh } : {}) } };
      try {
        return await run(server, tool, input, options);
      } catch (error) {
        if (!(error instanceof ConnectorError) || !error.retryable) throw error;
        await sleep((error.waitMs || 1200) + random() * 600);
        return run(server, tool, input, options);
      }
    },

    /** @param {string} server @param {string} tool @param {unknown} input */
    write(server, tool, input) {
      return run(server, tool, input, { cache: false });
    },

    /**
     * Keeps one answer current. Returns a function that stops it.
     * @param {string} server @param {string} tool @param {unknown} input
     * @param {(event: { result?: any, error?: ConnectorError }) => void} hear
     * @param {{ fresh?: number, keep?: number }} [options]
     * @returns {() => void}
     */
    watch(server, tool, input, hear, { fresh = 0, keep = 86_400_000 } = {}) {
      return mcp.watchTool(
        server,
        tool,
        input,
        (/** @type {any} */ event) => {
          if (event.type !== "data") return hear({ error: asConnectorError(event.error, server) });
          overhear(server, event.result);
          hear({ result: event.result });
        },
        { cache: { staleTime: fresh, gcTime: Math.max(keep, fresh) } },
      );
    },

    /** Forget stored answers after a write, so that watched ones are read again. @param {string} server @param {string} [tool] */
    async forget(server, tool) {
      try {
        await mcp.invalidate(server, tool);
      } catch {
        // Nothing was stored.
      }
    },

    /** Whether the person has let this page use a connector. Looking does not make Claude ask about it. @param {string} server */
    async isAllowed(server) {
      try {
        const { servers } = await mcp.listTools();
        return servers.some((/** @type {any} */ item) => item.server === server && item.authStatus !== "unknown");
      } catch {
        return false;
      }
    },

    /** Whether a file from this device can be sent along with a call. */
    async takesFiles() {
      try {
        return (await mcp.listTools()).fileArgs === true;
      } catch {
        return false;
      }
    },
  };
}

/**
 * What went wrong in the person's words, and the one thing that helps.
 * @param {unknown} error
 * @returns {{ text: string, fix: "connect" | "allow" | "wait" | "retry" }}
 */
export function explain(error) {
  if (!(error instanceof ConnectorError)) return { text: "앱 안에서 문제가 생겼습니다. 다시 시도해 주세요.", fix: "retry" };
  const name = error.server;
  switch (error.code) {
    case "needs_reauth":
      return { text: `${name} 로그인이 풀렸습니다. Claude 설정의 커넥터에서 다시 연결해 주세요.`, fix: "connect" };
    case "server_not_connected":
    case "server_not_found":
      return { text: `${name}가 연결돼 있지 않습니다. Claude 설정의 커넥터에서 연결해 주세요.`, fix: "connect" };
    case "selection_required":
      return { text: `${name} 연결이 여러 개 있습니다. 쓸 계정을 하나 골라 주세요.`, fix: "connect" };
    case "not_in_manifest":
    case "not_granted":
    case "consent_required":
      return { text: `이 앱이 ${name}를 쓰도록 허용해 주세요.`, fix: "allow" };
    case "approval_required":
      return { text: "허용을 눌러야 진행됩니다.", fix: "allow" };
    case "blocked_by_policy":
      return { text: `${name}의 이 기능은 지금 쓸 수 없습니다.`, fix: "connect" };
    case "rate_limited":
      return { text: `${name} 요청이 많아 잠시 쉽니다. 1분 뒤에 다시 시도해 주세요.`, fix: "wait" };
    case "response_too_large":
      return { text: `${name}에서 받은 내용이 너무 큽니다.`, fix: "retry" };
    case "tool_error":
      return { text: `${name}의 답: ${shorten(error.message)}`, fix: "retry" };
    case "busy":
    case "row_moved":
      return { text: error.message, fix: "retry" };
    case "held_export":
      return { text: `이 화면에서는 ${name}를 쓸 수 없습니다. Claude 앱에서 이 페이지를 직접 열어 주세요.`, fix: "connect" };
    case "unexpected_answer":
      return { text: `${name}가 예상과 다른 답을 보냈습니다. 다시 시도해 주세요.`, fix: "retry" };
    default:
      return { text: `${name}가 응답하지 않습니다. 잠시 뒤 다시 시도해 주세요.`, fix: "retry" };
  }
}

/** @param {string} message */
function shorten(message) {
  let text = message;
  try {
    const parsed = JSON.parse(message);
    text = parsed?.error?.message ?? parsed?.message ?? parsed?.error ?? message;
  } catch {
    // Already words.
  }
  text = String(text).replace(/\s+/g, " ").trim();
  return text.length > 220 ? `${text.slice(0, 220)}…` : text;
}
