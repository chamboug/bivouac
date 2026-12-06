/**
 * Fixed facts about the platform's base services, shared by `bivy validate`
 * and the reconciler so both always agree.
 */

/**
 * Exact images of the base services, pinned by digest: a tag like
 * `postgis/postgis:18-3.7` is rebuilt in place for Postgres minor releases,
 * and the reconciler only pulls an image it does not have, so a tag alone
 * would keep the first build forever. Renovate bumps the digests. Versions
 * verified on 6 November 2026: Caddy 2.11.9 and Pocket ID v2.19.2 are the
 * latest releases; Postgres 18 with PostGIS 3.7 is D51. Digests are those
 * of the multi-architecture indexes (`docker buildx imagetools inspect`).
 */
export const PLATFORM_IMAGES = {
  caddy: "caddy:2.11.9@sha256:4851e54a46b206517c574821bb5cc67f170d2156041e9fbc4c9193b45e84a75b",
  postgres: "postgis/postgis:18-3.7@sha256:50e0ff06abeb94b6722ec9b64ae06adea4271b0c7f200934b81be72a2d7a827a",
  pocketId: "ghcr.io/pocket-id/pocket-id:v2.19.3@sha256:189e03bb73bb86d7108fe81cbe2237c408cff2176b14cd7a39cc12a2ee8b2762",
  /** Latest release, verified on 8 November 2026. Throwaway containers only (D33). */
  restic: "restic/restic:0.20.0@sha256:93999df80d4ac6cb148e82d2ef1fe6a81996f17ff535e772723538211b31555a",
} as const;

export interface NetworkSpec {
  name: string;
  subnet: string;
  /** Addresses Docker hands out on its own: the upper half, never a fixed one. */
  ipRange: string;
  gateway: string;
}

/**
 * Two Docker networks:
 *
 * - `apps`: every app, with Caddy, Postgres and the reconciler;
 * - `internal`: Pocket ID, with Caddy, Postgres and the reconciler. No app
 *   is on it, so no app can reach Pocket ID's API or first-admin page
 *   without going through Caddy, nor listen to the reconciler's calls to it.
 *
 * Subnets are fixed so Caddy can have a fixed address on `internal`:
 * Pocket ID only trusts the client IP forwarded from that one address
 * (D27, D52).
 */
export const PLATFORM_NETWORKS = {
  apps: { name: "bivouac", subnet: "10.209.0.0/24", ipRange: "10.209.0.128/25", gateway: "10.209.0.1" },
  internal: { name: "bivouac-internal", subnet: "10.209.1.0/24", ipRange: "10.209.1.128/25", gateway: "10.209.1.1" },
} as const satisfies Record<string, NetworkSpec>;

/** Caddy's fixed address on the internal network, the only one Pocket ID trusts. */
export const CADDY_INTERNAL_ADDRESS = "10.209.1.10";

/**
 * Postgres extensions an app may ask for. Extensions are created by the
 * superuser in a database the app owns: a list of well-known ones closes the
 * door to anything that would hand the app more rights (D55). All are
 * shipped by `postgis/postgis:18-3.7`; pgvector will join with its image
 * (D51).
 */
export const ALLOWED_EXTENSIONS = [
  "btree_gin",
  "btree_gist",
  "citext",
  "fuzzystrmatch",
  "hstore",
  "pg_trgm",
  "pgcrypto",
  "postgis",
  "postgis_raster",
  "postgis_topology",
  "unaccent",
] as const;
