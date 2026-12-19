import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { readVersionLine } from "@bivouacjs/core";
import { PinError, findImageLine, pin, replaceImage, tagFor } from "./pin.js";

const OLD_RECONCILER = `ghcr.io/owner/bivouac-reconciler:sha-1111111@sha256:${"a".repeat(64)}`;
const OLD_STATUS = `ghcr.io/owner/bivouac-status:sha-2222222@sha256:${"b".repeat(64)}`;

const PLATFORM = `# The platform's base domain.
domain: apps.example.org

# Exact version (D61): a tag can be published again.
reconciler:
  image: ${OLD_RECONCILER}   # kept

# Status page (D96).
status:
  # same publisher
  image: "${OLD_STATUS}"
  groups: [admins]

apps:
  image: ghcr.io/owner/bivouac-reconciler:not-this-one
`;

const INDEX = JSON.stringify({ schemaVersion: 2, mediaType: "application/vnd.oci.image.index.v1+json", manifests: [] });
const DIGEST = `sha256:${createHash("sha256").update(INDEX).digest("hex")}`;

interface Registry {
  /** repository → tag → manifest body */
  images: Record<string, Record<string, string>>;
  /** The published list of releases. */
  list?: unknown;
  header?: string;
  type?: string;
}

/** A fake GHCR: anonymous tokens for the repositories it holds, manifests by tag. */
function registry({ images, list, header, type = "application/vnd.oci.image.index.v1+json" }: Registry) {
  const requests: { url: string; headers: Record<string, string> }[] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    requests.push({ url: url.href, headers: (init?.headers ?? {}) as Record<string, string> });
    if (url.host === "raw.githubusercontent.com") {
      expect(url.pathname).toBe("/owner/bivouac/releases/releases.json");
      return list === undefined ? new Response("404: Not Found", { status: 404 }) : Response.json(list);
    }
    if (url.pathname === "/token") {
      const repository = /^repository:(.+):pull$/.exec(url.searchParams.get("scope") ?? "")?.[1] ?? "";
      if (!images[repository]) return new Response(JSON.stringify({ errors: [{ code: "DENIED" }] }), { status: 403 });
      return Response.json({ token: `token-${repository}` });
    }
    const listed = /^\/v2\/(.+)\/tags\/list$/.exec(url.pathname);
    if (listed) {
      const repository = listed[1] ?? "";
      if ((init?.headers as Record<string, string>)?.Authorization !== `Bearer token-${repository}`) return new Response("", { status: 401 });
      const all = Object.keys(images[repository] ?? {});
      // Two tags a page, so that the Link header is followed.
      const start = Number(url.searchParams.get("last") ? all.indexOf(url.searchParams.get("last") ?? "") + 1 : 0);
      const page = all.slice(start, start + 2);
      const more = start + 2 < all.length;
      return Response.json({ name: repository, tags: page }, more ? { headers: { link: `</v2/${repository}/tags/list?n=2&last=${page.at(-1)}>; rel="next"` } } : {});
    }
    const match = /^\/v2\/(.+)\/manifests\/(.+)$/.exec(url.pathname);
    const repository = match?.[1] ?? "";
    if ((init?.headers as Record<string, string>)?.Authorization !== `Bearer token-${repository}`) return new Response("", { status: 401 });
    const body = images[repository]?.[match?.[2] ?? ""];
    if (body === undefined) return new Response("", { status: 404 });
    const digest = header ?? `sha256:${createHash("sha256").update(body).digest("hex")}`;
    return new Response(body, { status: 200, headers: { "content-type": type, "docker-content-digest": digest } });
  }) as typeof globalThis.fetch;
  return { fetch, requests };
}

function run(fake: ReturnType<typeof registry>, args: string[], validate = () => 0, text = PLATFORM) {
  const file = { text, writes: 0 };
  const lines: string[] = [];
  const result = pin(
    {
      read: () => file.text,
      write: (value) => {
        file.text = value;
        file.writes++;
      },
      fetch: fake.fetch,
      validate: () => validate(),
      log: (line) => lines.push(line),
    },
    args,
  );
  return result.then((code) => ({ code, file, output: lines.join("\n") }));
}

const OLD_LINE = `  image: ${OLD_RECONCILER}   # kept`;
const RECONCILER = "owner/bivouac-reconciler";

describe("bivy pin", () => {
  it("names CI's tag from any spelling of the commit, and refuses what is not one", () => {
    expect(tagFor("4A764E9f00d1e2")).toBe("sha-4a764e9");
    expect(tagFor("sha-4a764e9")).toBe("sha-4a764e9");
    expect(() => tagFor("main")).toThrow(PinError);
    expect(() => tagFor("4a76")).toThrow(PinError);
  });

  it("finds the image line of the right block only, with its owner", () => {
    expect(findImageLine(PLATFORM)).toEqual({ index: 5, value: OLD_RECONCILER, owner: "owner" });
    expect(() => findImageLine("domain: x\n")).toThrow(/no reconciler block/);
    expect(() => findImageLine("reconciler:\n  image: docker.io/someone/bivouac-reconciler:1\n")).toThrow(/platform's own image/);
    expect(() => findImageLine("reconciler:\n  image: ghcr.io/owner/other:1\n")).toThrow(/platform's own image/);
  });

  it("marks the version as held and back, keeping quotes, layout and the comment already there", () => {
    const quoted = PLATFORM.replace(OLD_RECONCILER, `"${OLD_RECONCILER}"`);
    const held = replaceImage(quoted, findImageLine(quoted), "ghcr.io/owner/bivouac-reconciler:sha-3", true);
    expect(held).toBe(PLATFORM.replace(OLD_LINE, '  image: "ghcr.io/owner/bivouac-reconciler:sha-3" # held by bivy pin; kept'));
    expect(readVersionLine(held)?.held).toBe(true);
    expect(replaceImage(held, findImageLine(held), "ghcr.io/owner/bivouac-reconciler:sha-3", true)).toBe(held);
    const free = replaceImage(held, findImageLine(held), OLD_RECONCILER, false);
    expect(free).toBe(PLATFORM.replace(OLD_LINE, `  image: "${OLD_RECONCILER}" # kept`));
    const bare = "reconciler:\n  image: ghcr.io/owner/bivouac-reconciler:sha-1\n";
    const there = replaceImage(bare, findImageLine(bare), "ghcr.io/owner/bivouac-reconciler:sha-1", true);
    expect(replaceImage(there, findImageLine(there), "ghcr.io/owner/bivouac-reconciler:sha-1", false)).toBe(bare);
  });

  it("holds a commit's version, by the digest of the bytes GHCR serves, under the same owner", async () => {
    const fake = registry({ images: { [RECONCILER]: { "sha-4a764e9": INDEX } } });
    const { code, file, output } = await run(fake, ["4a764e9d1e2f"]);
    expect(code).toBe(0);
    const image = `ghcr.io/owner/bivouac-reconciler:sha-4a764e9@${DIGEST}`;
    // One line only: the status page's own line, from before, is left alone.
    expect(file.text).toBe(PLATFORM.replace(OLD_LINE, `  image: ${image} # held by bivy pin; kept`));
    expect(output).toContain(`was  ${OLD_RECONCILER}`);
    expect(output).toContain(`now  ${image} (held)`);
    expect(output).toMatch(/security fixes included.*bivy pin latest/);
    expect(output).toMatch(/Nothing is committed or pushed/);
    // Anonymous: no credential is ever sent but the registry's own pull token.
    expect(fake.requests[0]?.url).toBe("https://ghcr.io/token?service=ghcr.io&scope=repository%3Aowner%2Fbivouac-reconciler%3Apull");
    expect(fake.requests[1]?.headers.Accept).toContain("application/vnd.oci.image.index.v1+json");
  });

  it("holds a release by its number, or a commit by the release it became", async () => {
    const OTHER = JSON.stringify({ schemaVersion: 2, mediaType: "application/vnd.oci.image.index.v1+json", manifests: [{}] });
    const images = { [RECONCILER]: { "sha-1111111": OTHER, "v1.0.9": OTHER, "sha-4a764e9": INDEX, "v1.0.10": INDEX, "v1.0.11": OTHER, "main": INDEX } };
    for (const target of ["1.0.10", "v1.0.10", "4a764e9"]) {
      const fake = registry({ images });
      const { code, file } = await run(fake, [target]);
      expect(code).toBe(0);
      expect(file.text).toContain(`image: ghcr.io/owner/bivouac-reconciler:v1.0.10@${DIGEST} # held by bivy pin; kept`);
      if (target !== "4a764e9") continue;
      // Newest first: v1.0.11 (another digest), then v1.0.10; never v1.0.9 or a moving tag.
      const looked = fake.requests.map((request) => new URL(request.url).pathname).filter((path) => /manifests\/v/.test(path));
      expect(looked).toEqual(["/v2/owner/bivouac-reconciler/manifests/v1.0.11", "/v2/owner/bivouac-reconciler/manifests/v1.0.10"]);
    }
  });

  it("takes the newest release of the list and lets updates go on, even at the same version", async () => {
    const entry = (version: string, letter: string) => ({ version, commit: letter.repeat(40), images: { reconciler: `sha256:${letter.repeat(64)}` } });
    const fake = registry({ images: {}, list: { releases: [entry("1.0.9", "c"), entry("1.0.10", "d")] } });
    const image = `ghcr.io/owner/bivouac-reconciler:v1.0.10@sha256:${"d".repeat(64)}`;
    const { code, file, output } = await run(fake, ["latest"], () => 0, PLATFORM.replace(OLD_LINE, `  image: ${OLD_RECONCILER} # held by bivy pin`));
    expect(code).toBe(0);
    expect(file.text).toBe(PLATFORM.replace(OLD_LINE, `  image: ${image}`));
    expect(output).toContain(`was  ${OLD_RECONCILER} (held)`);
    expect(output).toMatch(/takes the next versions by itself/);
    // A revert would not last: the next working day takes the version again.
    expect(output).toMatch(/after it, bivy pin /);
    const freed = await run(fake, ["latest"], () => 0, PLATFORM.replace(OLD_LINE, `  image: ${image} # held by bivy pin`));
    expect(freed.file.text).toBe(file.text);

    for (const [list, message] of [[undefined, /answered 404/], [{}, /cannot be read/], [{ releases: [] }, /No release/]] as const) {
      const none = await run(registry({ images: {}, ...(list === undefined ? {} : { list }) }), ["latest"]);
      expect(none.code).toBe(1);
      expect(none.output).toMatch(message);
      expect(none.file.writes).toBe(0);
    }
  });

  it("never sends the pull token to another host than GHCR", async () => {
    const base = registry({ images: { [RECONCILER]: { "sha-4a764e9": INDEX, "a": INDEX, "b": INDEX } } });
    const sent: string[] = [];
    const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      sent.push(url.origin);
      const answer = await base.fetch(input, init);
      if (url.pathname.endsWith("/tags/list")) {
        return Response.json(await answer.json(), { headers: { link: '<https://elsewhere.example/v2/x/tags/list?last=b>; rel="next"' } });
      }
      return answer;
    }) as typeof globalThis.fetch;
    const { code, file, output } = await run({ fetch, requests: [] }, ["4a764e9"]);
    expect(code).toBe(1);
    expect(output).toMatch(/pointed the next page of tags elsewhere/);
    expect(file.writes).toBe(0);
    expect(sent.every((origin) => origin === "https://ghcr.io")).toBe(true);
  });

  it("changes nothing when the version does not exist, or the package is not public", async () => {
    for (const [target, tag] of [["4a764e9", "sha-4a764e9"], ["1.0.99", "v1\\.0\\.99"]] as const) {
      const missing = await run(registry({ images: { [RECONCILER]: {} } }), [target]);
      expect(missing.code).toBe(1);
      expect(missing.output).toMatch(new RegExp(`No ${tag} .*not a release`));
      expect(missing.file.writes).toBe(0);
    }
    const noPackage = await run(registry({ images: {} }), ["4a764e9"]);
    expect(noPackage.output).toMatch(/no access to owner\/bivouac-reconciler/);
    expect(noPackage.file.writes).toBe(0);
  });

  it("refuses a registry whose header disagrees with what it sent, or what is not an image", async () => {
    const lying = await run(registry({ images: { [RECONCILER]: { "sha-4a764e9": INDEX } }, header: `sha256:${"0".repeat(64)}` }), ["4a764e9"]);
    expect(lying.code).toBe(1);
    expect(lying.output).toMatch(/but what it sent is/);
    expect(lying.file.writes).toBe(0);
    const notImage = await run(registry({ images: { [RECONCILER]: { "sha-4a764e9": INDEX } }, type: "text/html" }), ["4a764e9"]);
    expect(notImage.output).toMatch(/not an image/);
  });

  it("puts the file back when the instance is no longer valid, or validation fails", async () => {
    const fake = registry({ images: { [RECONCILER]: { "sha-4a764e9": INDEX } } });
    const invalid = await run(fake, ["4a764e9"], () => 1);
    expect(invalid.code).toBe(1);
    expect(invalid.file.text).toBe(PLATFORM);
    expect(invalid.output).toMatch(/back as it was/);
    const thrown = { text: PLATFORM };
    await expect(
      pin({ read: () => thrown.text, write: (value) => (thrown.text = value), fetch: fake.fetch, validate: () => { throw new Error("docker missing"); }, log: () => {} }, ["4a764e9"]),
    ).rejects.toThrow("docker missing");
    expect(thrown.text).toBe(PLATFORM);
  });

  it("says when there is nothing to change, and how to ask", async () => {
    const image = `ghcr.io/owner/bivouac-reconciler:sha-4a764e9@${DIGEST}`;
    const fake = registry({ images: { [RECONCILER]: { "sha-4a764e9": INDEX } } });
    const same = await run(fake, ["4a764e9"], () => 1, PLATFORM.replace(OLD_LINE, `  image: ${image} # held by bivy pin`));
    expect(same.code).toBe(0);
    expect(same.file.writes).toBe(0);
    expect((await run(fake, [])).output).toMatch(/Which version/);
    expect((await run(fake, ["postgres"])).output).toMatch(/not a commit/);
    // As it was written before: one version names both now.
    for (const part of ["reconciler", "status"]) expect((await run(fake, [part, "4a764e9"])).output).toMatch(/names the reconciler and the status page together/);
  });
});
