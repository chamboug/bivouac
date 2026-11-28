/**
 * The token the server pulls private app images with, from GitHub's
 * container registry (D17), checked while setting it up. Verified (GitHub
 * docs, 28 November 2026): the registry "only supports authentication
 * using a personal access token (classic)"; `read:packages` is the scope
 * "to download container images"; fine-grained tokens start with
 * `github_pat_`, classic ones with `ghp_`; `X-OAuth-Scopes` lists the scopes
 * a token has (shown on a user endpoint, as here). Not checked against the
 * registry itself: that needs the name of an image the token can read.
 */

export class GhcrError extends Error {}

/** The token's GitHub login, once it is a classic token with `read:packages` and nothing more. */
export async function checkPullToken(fetch: typeof globalThis.fetch, token: string): Promise<string> {
  // Checked before any request: an invalid header would quote the token in fetch's error.
  if (!/^[A-Za-z0-9_]+$/.test(token)) throw new GhcrError("that is not a GitHub token: only letters, digits and _ are allowed");
  if (token.startsWith("github_pat_")) throw new GhcrError("that is a fine-grained token, which GitHub's container registry does not accept: make a classic one (Tokens (classic)) with read:packages only");
  const response = await fetch("https://api.github.com/user", {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status === 401) throw new GhcrError("GitHub refused the token: it is mistyped, expired or deleted");
  if (!response.ok) throw new GhcrError(`GitHub answered HTTP ${response.status}`);
  const scopes = response.headers.get("x-oauth-scopes");
  if (scopes === null) throw new GhcrError("GitHub shows no scopes for that token: make a classic token (Tokens (classic)) with read:packages only");
  const list = scopes.split(",").map((scope) => scope.trim()).filter(Boolean);
  if (!list.includes("read:packages")) throw new GhcrError("the token lacks the read:packages scope: make one with read:packages only");
  // The token sits on the server: it must not be able to do more than pull.
  const more = list.filter((scope) => scope !== "read:packages");
  if (more.length > 0) throw new GhcrError(`the token can do more than pull images (${more.join(", ")}): make one with read:packages only`);
  const user = (await response.json()) as { login?: unknown };
  if (typeof user.login !== "string" || !user.login) throw new GhcrError("GitHub did not say whose token it is");
  return user.login;
}
