/** The door on Cloudflare Pages: every address named in site/_routes.json is answered here. */
import { handle } from "../src/app.js";

/** @param {{ request: Request, env: import("../src/app.js").Env, waitUntil: (promise: Promise<unknown>) => void }} context */
export const onRequest = (context) => handle(context.request, context.env, { waitUntil: (promise) => context.waitUntil(promise) });
