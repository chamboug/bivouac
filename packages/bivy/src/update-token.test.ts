import { describe, expect, it } from "vitest";
import { checkUpdateToken, updateTokenLink } from "./update-token.js";

const REPO = "example/bivouac-platform";
const answer = (status: number, headers: Record<string, string> = {}) => (async () => new Response(null, { status, headers })) as unknown as typeof fetch;

describe("the token the server asks for its updates with (D115)", () => {
  it("fills in GitHub's page: this owner, Actions: write alone, no end date", () => {
    const link = new URL(updateTokenLink(REPO));
    expect(link.origin + link.pathname).toBe("https://github.com/settings/personal-access-tokens/new");
    expect(Object.fromEntries(link.searchParams)).toEqual({ name: "bivouac-platform updates", description: expect.any(String), target_name: "example", expires_in: "none", actions: "write" });
  });

  it("proves the permission without starting anything, and says when the token expires", async () => {
    const calls: string[] = [];
    const fetch = (async (url: string, init: RequestInit) => {
      calls.push(`${init.method} ${url}`);
      return new Response(null, { status: 204, headers: { "github-authentication-token-expiration": "2027-12-31 10:00:00 UTC" } });
    }) as unknown as typeof globalThis.fetch;
    expect(await checkUpdateToken(fetch, "github_pat_x", REPO)).toBe("2027-12-31");
    expect(calls).toEqual([`PUT https://api.github.com/repos/${REPO}/actions/workflows/update.yml/enable`]);
    expect(await checkUpdateToken(answer(204), "github_pat_x", REPO)).toBeUndefined();
  });

  it("says what is wrong, and sends nothing that is not a fine-grained token", async () => {
    const never = (async () => {
      throw new Error("no request expected");
    }) as unknown as typeof fetch;
    await expect(checkUpdateToken(never, "ghp_x", REPO)).rejects.toThrow(/not a fine-grained token/);
    await expect(checkUpdateToken(never, "a b", REPO)).rejects.toThrow(/not a GitHub token/);
    for (const [status, message] of [[401, /mistyped, expired/], [403, /Actions, Read and write/], [404, /does not reach/], [500, /HTTP 500/]] as const) {
      await expect(checkUpdateToken(answer(status), "github_pat_x", REPO)).rejects.toThrow(message);
    }
  });
});
