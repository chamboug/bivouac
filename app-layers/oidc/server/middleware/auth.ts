import { createError, defineEventHandler, getHeader, getRequestURL, getSession, sendRedirect } from "h3";
import { MCP_PATH, mcpResource, mcpUser, protectedResourceMetadata } from "../utils/mcp";
import { sessionConfig, signInConfigured, type SessionUser } from "../utils/oidc";

// Everything requires a signed-in user, unless listed here. A new page or
// route is therefore protected without anyone having to think about it.
// (Files in public/ are the exception: they are served before this runs.)
const PUBLIC_PATHS = new Set([
  "/api/health",
  "/favicon.ico",
  // Nuxt renders error pages through this internal path.
  "/__nuxt_error",
  "/auth/login",
  "/auth/callback",
  "/auth/logout",
]);

function isPublic(path: string): boolean {
  return PUBLIC_PATHS.has(path) || path.startsWith("/_nuxt/") || path.startsWith("/_fonts/");
}

// The router sees the path as sent, this check sees it normalized: a path
// with ".." would be judged on one and served on the other. No real link
// contains one, so they are refused outright.
const DOT_SEGMENT = /(^|\/|\\|%2f|%5c)(\.|%2e){1,2}(\/|\\|%2f|%5c|$)/i;

// The same reason for a backslash and an empty segment: URL parsing (used for
// the list of public paths) turns `\` into `/` and `//_nuxt/x` into
// `/_nuxt/x`, while the router keeps them, so `//_nuxt/secret` would be judged
// public and served by the page renderer. No real link contains one either.
const ODD_SEGMENT = /\\|%5c|\/\//i;

// All apps share one registrable domain, so browsers send the cookie on
// requests coming from a sibling app: SameSite does not separate them.
function isSameOrigin(fetchSite: string | undefined, origin: string | undefined, host: string | undefined): boolean {
  if (fetchSite) return fetchSite === "same-origin";
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

declare module "h3" {
  interface H3EventContext {
    user?: SessionUser;
    /** True when the user comes from an MCP access token, not the session cookie. */
    mcp?: boolean;
  }
}

const WELL_KNOWN = "/.well-known/oauth-protected-resource";

export default defineEventHandler(async (event) => {
  const rawPath = (event.node.req.url ?? "").split("?")[0]!;
  // Every decision below reads the path as the router does (h3 decodes it,
  // `%2F` aside): `/%6dcp` is the router's `/mcp`, and must be treated as such.
  const routedPath = event.path.split("?")[0]!;
  if (DOT_SEGMENT.test(rawPath) || ODD_SEGMENT.test(rawPath) || DOT_SEGMENT.test(routedPath) || ODD_SEGMENT.test(routedPath)) {
    throw createError({ statusCode: 400, statusMessage: "Invalid path" });
  }

  // Claude's way in (D85): an access token, never the cookie, so a page on
  // another site cannot act through it, and no origin check is needed.
  const path = routedPath.replace(/\/+$/, "") || "/";
  if (path.toLowerCase() === MCP_PATH || path.toLowerCase() === `${WELL_KNOWN}${MCP_PATH}` || path.toLowerCase() === WELL_KNOWN) {
    const resource = mcpResource();
    if (!resource) throw createError({ statusCode: 404, statusMessage: "Not found" });
    if (path.toLowerCase() !== MCP_PATH) {
      if (event.method !== "GET" && event.method !== "HEAD") throw createError({ statusCode: 405, statusMessage: "Method not allowed" });
      return protectedResourceMetadata(resource);
    }
    if (path !== MCP_PATH) throw createError({ statusCode: 404, statusMessage: "Not found" });
    event.context.user = await mcpUser(event, resource);
    event.context.mcp = true;
    return;
  }
  if (
    event.method !== "GET" &&
    event.method !== "HEAD" &&
    !isSameOrigin(getHeader(event, "sec-fetch-site"), getHeader(event, "origin"), getHeader(event, "host"))
  ) {
    throw createError({ statusCode: 403, statusMessage: "Cross-origin request refused" });
  }

  const url = getRequestURL(event);
  // An app nobody can sign in to is not healthy, even if it runs. The settings
  // only: Pocket ID being down for a minute must not stop an app's deployment.
  if (routedPath === "/api/health" && !signInConfigured()) throw createError({ statusCode: 503, statusMessage: "Sign-in not configured" });
  if (isPublic(routedPath)) return;

  const session = await getSession<{ user?: SessionUser }>(event, sessionConfig());
  if (session.data.user) {
    event.context.user = session.data.user;
    return;
  }

  if (routedPath.startsWith("/api/") || event.method !== "GET") {
    throw createError({ statusCode: 401, statusMessage: "Sign-in required" });
  }
  const returnTo = encodeURIComponent(url.pathname + url.search);
  return sendRedirect(event, `/auth/login?returnTo=${returnTo}`, 302);
});
