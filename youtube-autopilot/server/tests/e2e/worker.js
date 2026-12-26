/** The server as Cloudflare Pages runs it: named addresses go to the code, all others to the files. */
import { handle } from "../../src/app.js";

const NAMED = /^\/(api|authorize|google|mcp|oauth|push|\.well-known)(\/|$)/;

const worker = {
  /** @param {Request} request @param {any} env @param {import("../../src/app.js").Context} context */
  fetch: (request, env, context) => (NAMED.test(new URL(request.url).pathname) ? handle(request, env, context) : env.FILES.fetch(request)),
};

export default worker;
