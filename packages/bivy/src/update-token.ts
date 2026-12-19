/**
 * The token the server asks its instance repo for updates with (D115, part
 * 2), checked while setting it up. Verified (GitHub's docs, 19 Dec. 2026): a
 * link can fill in the page that makes it (`actions=write`, `expires_in=none`,
 * `target_name`); both starting a workflow and enabling one need Actions:
 * write. So enabling the workflow, already enabled, proves the permission
 * without starting anything.
 */

export class UpdateTokenError extends Error {}

/** GitHub's page with everything filled in but the repository, which no link can choose. */
export function updateTokenLink(repository: string): string {
  const [owner = "", name = ""] = repository.split("/");
  const query = new URLSearchParams({ name: `${name} updates`.slice(0, 40), description: "The server starts its update workflow", target_name: owner, expires_in: "none", actions: "write" });
  return `https://github.com/settings/personal-access-tokens/new?${query}`;
}

/** Checks the token on the repo's update workflow. Returns when it expires, if it does. */
export async function checkUpdateToken(fetch: typeof globalThis.fetch, token: string, repository: string): Promise<string | undefined> {
  // Checked before any request: an invalid header would quote the token in fetch's error.
  if (!/^[A-Za-z0-9_]+$/.test(token)) throw new UpdateTokenError("that is not a GitHub token: only letters, digits and _ are allowed");
  if (!token.startsWith("github_pat_")) throw new UpdateTokenError("that is not a fine-grained token: a classic one reaches every repository of the account, and this token stays on the server");
  const response = await fetch(`https://api.github.com/repos/${repository}/actions/workflows/update.yml/enable`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status === 401) throw new UpdateTokenError("GitHub refused the token: it is mistyped, expired or deleted");
  if (response.status === 403) throw new UpdateTokenError(`the token may not start workflows of ${repository}: give it the permission Actions, Read and write`);
  if (response.status === 404) throw new UpdateTokenError(`the token does not reach ${repository}, or that repository has no .github/workflows/update.yml on main`);
  if (!response.ok) throw new UpdateTokenError(`GitHub answered HTTP ${response.status}`);
  return response.headers.get("github-authentication-token-expiration")?.slice(0, 10) ?? undefined;
}
