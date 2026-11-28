import { describe, expect, it } from "vitest";
import { GhcrError, checkPullToken } from "./ghcr.js";

/** GitHub's answer to GET /user, as it would be for a token with these scopes (null: no header). */
function github(status: number, scopes: string | null, body: unknown = { login: "octo" }) {
  const seen: { url?: string; authorization?: string | undefined } = {};
  const fetch = (async (url: string, init: RequestInit) => {
    seen.url = url;
    seen.authorization = new Headers(init.headers).get("authorization") ?? undefined;
    return new Response(JSON.stringify(body), { status, headers: scopes === null ? {} : { "X-OAuth-Scopes": scopes } });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, seen };
}

describe("the token that pulls app images", () => {
  it("is a classic token with read:packages only, and gives its owner's login", async () => {
    const { fetch, seen } = github(200, "read:packages");
    expect(await checkPullToken(fetch, "ghp_token")).toBe("octo");
    expect(seen).toEqual({ url: "https://api.github.com/user", authorization: "Bearer ghp_token" });
  });

  it("is refused when it can do more than pull, without being sent elsewhere", async () => {
    await expect(checkPullToken(github(200, "read:packages, repo").fetch, "ghp_token")).rejects.toThrow("can do more than pull images (repo)");
    await expect(checkPullToken(github(200, "write:packages").fetch, "ghp_token")).rejects.toThrow("lacks the read:packages scope");
    await expect(checkPullToken(github(200, "").fetch, "ghp_token")).rejects.toThrow("lacks the read:packages scope");
  });

  it("says plainly what kind of token is wrong", async () => {
    let called = false;
    const fetch = (async () => {
      called = true;
      return new Response("{}");
    }) as unknown as typeof globalThis.fetch;
    await expect(checkPullToken(fetch, "github_pat_token")).rejects.toThrow("fine-grained token");
    await expect(checkPullToken(fetch, "ghp_a\u0000b")).rejects.toThrow("not a GitHub token");
    expect(called).toBe(false);
    await expect(checkPullToken(github(200, null).fetch, "gho_token")).rejects.toThrow("no scopes");
    await expect(checkPullToken(github(401, null).fetch, "ghp_token")).rejects.toThrow("GitHub refused the token");
    await expect(checkPullToken(github(503, null).fetch, "ghp_token")).rejects.toBeInstanceOf(GhcrError);
    await expect(checkPullToken(github(200, "read:packages", {}).fetch, "ghp_token")).rejects.toThrow("whose token");
  });
});
