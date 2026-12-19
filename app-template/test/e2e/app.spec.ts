import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { get } from "node:http";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { storageDir } from "../../playwright.config";

test("an app nobody could sign in to does not pass for healthy", async ({ request }) => {
  const { OIDC_CLIENT_SECRET: _without, ...env } = process.env;
  const app = spawn("node", [".output/server/index.mjs"], {
    env: { ...env, PORT: "3101", OIDC_ISSUER: "http://localhost:4010", OIDC_CLIENT_ID: "test-client" },
    stdio: "ignore",
  });
  try {
    // 503 is also what it answers while its migrations run: the reason tells them apart.
    await expect(async () => {
      const reply = await request.get("http://localhost:3101/api/health");
      expect([reply.status(), reply.statusText()]).toEqual([503, "Sign-in not configured"]);
    }).toPass({ timeout: 20_000 });
  } finally {
    app.kill();
  }
});

test("the health endpoint is public and sees the database", async ({ request }) => {
  const reply = await request.get("/api/health");
  expect(reply.status()).toBe(200);
  expect(await reply.json()).toEqual({ status: "ok" });
});

test("migrations ran at startup", async () => {
  const sql = postgres(process.env.DATABASE_URL!);
  const [row] = await sql`select to_regclass('public.notes') as name`;
  await sql.end();
  expect(row.name).toBe("notes");
});

test("without a session, data routes refuse and pages go to sign-in", async ({ request }) => {
  expect((await request.get("/api/me")).status()).toBe(401);
  expect((await request.get("/api/files/a.txt")).status()).toBe(401);
  expect((await request.post("/api/anything", { headers: { origin: "http://localhost:3100" } })).status()).toBe(401);
  const page = await request.get("/some/page", { maxRedirects: 0 });
  expect(page.status()).toBe(302);
  expect(page.headers().location).toBe("/auth/login?returnTo=%2Fsome%2Fpage");
});

test("a path with dot segments is refused, even when it ends on a public one", async () => {
  // Sent raw: browsers and test clients clean such paths up before sending.
  const status = (path: string) =>
    new Promise<number | undefined>((resolve, reject) => {
      get({ host: "localhost", port: 3100, path }, (reply) => {
        reply.resume();
        resolve(reply.statusCode);
      }).on("error", reject);
    });
  expect(await status("/api/files/x/%2e%2e/%2e%2e/%2e%2e/auth/login")).toBe(400);
  expect(await status("/secret/%2E%2E/auth/login")).toBe(400);
  expect(await status("/secret/../auth/login")).toBe(400);
  expect(await status("/secret/..%2fauth/login")).toBe(400);
  // Paths the router reads differently from URL parsing: a backslash, an empty segment.
  expect(await status("//_nuxt/secret")).toBe(400);
  expect(await status("/_nuxt\\secret")).toBe(400);
  expect(await status("/_nuxt%5Csecret")).toBe(400);
  expect(await status("/some//page")).toBe(400);
  // Dots elsewhere are fine: still the usual answer for a signed-out visitor.
  expect(await status("/a..b/page?next=/../x")).toBe(302);
});

test("requests that change something are refused from another site", async ({ request }) => {
  const sibling = { "sec-fetch-site": "same-site", origin: "http://other.localhost:3100" };
  expect((await request.post("/auth/logout", { headers: sibling })).status()).toBe(403);
  expect((await request.post("/api/anything")).status()).toBe(403);
});

test("the session cannot be passed in a header, and pages cannot be framed", async ({ request }) => {
  const reply = await request.get("/api/health");
  expect(reply.headers()["content-security-policy"]).toBe("frame-ancestors 'self'");
  expect((await request.get("/api/me", { headers: { "x-__host-bivouac-session-session": "x" } })).status()).toBe(401);
});

test("a phone can install the app without a session: manifest and icons are public", async ({ request }) => {
  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.status()).toBe(200);
  const { display, icons } = await manifest.json();
  expect(display).toBe("standalone");
  for (const path of ["/favicon.png", "/icon-180.png", ...icons.map((icon: { src: string }) => icon.src)]) {
    const icon = await request.get(path);
    expect(icon.status(), path).toBe(200);
    expect(icon.headers()["content-type"], path).toBe("image/png");
  }
});

test("the home page offers the theme choice and links the icons", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Theme" })).toBeVisible();
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/icon-180.png");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", /^#[0-9a-f]{6}$/);
});

test("a callback without a sign-in in progress is refused", async ({ request }) => {
  expect((await request.get("/auth/callback?code=x&state=y")).status()).toBe(400);
});

test("signing in shows the user, with a locked-down cookie", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Hello Test User" })).toBeVisible();
  await expect(page.getByText("Groups: famille")).toBeVisible();

  const cookie = (await context.cookies()).find((c) => c.name === "__Host-bivouac-session");
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax", path: "/" });
  expect((await context.cookies()).some((c) => c.name === "__Host-bivouac-login")).toBe(false);
});

test("signing out removes the session and ends the one at the identity provider", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Hello Test User" })).toBeVisible();
  const reply = await page.request.post("/auth/logout", { maxRedirects: 0, headers: { origin: "http://localhost:3100" } });
  expect(reply.status()).toBe(303);
  const target = new URL(reply.headers().location!);
  expect(target.origin + target.pathname).toBe("http://localhost:4010/logout");
  // The ID token as proof, so the provider signs out without asking (D102).
  expect(target.searchParams.get("client_id")).toBe("test-client");
  expect(target.searchParams.get("post_logout_redirect_uri")).toBe("http://localhost:3100/");
  const atProvider = await page.request.get(target.href, { maxRedirects: 0 });
  expect(atProvider.status()).toBe(302);
  expect(atProvider.headers().location).toBe("http://localhost:3100/");
  expect((await context.cookies()).some((c) => c.name === "__Host-bivouac-session")).toBe(false);
  expect((await page.request.get("/api/me")).status()).toBe(401);
});

test("a user with many groups still signs in, and signs out by confirming at the provider", async ({ page, context }) => {
  const groups = Array.from({ length: 60 }, (_, i) => `a-rather-long-group-name-${i}`).join(",");
  await page.request.get(`http://localhost:4010/test/next-user?sub=user-many&name=Many&groups=${groups}`);
  try {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Hello Many" })).toBeVisible();
    const cookie = (await context.cookies()).find((c) => c.name === "__Host-bivouac-session");
    expect(cookie!.name.length + cookie!.value.length).toBeLessThan(4096);
    const reply = await page.request.post("/auth/logout", { maxRedirects: 0, headers: { origin: "http://localhost:3100" } });
    const target = new URL(reply.headers().location!);
    expect(target.searchParams.has("id_token_hint")).toBe(false);
    expect((await page.request.get("/api/me")).status()).toBe(401);
  } finally {
    await page.request.get("http://localhost:4010/test/next-user");
  }
});

test("a return address on another site is ignored", async ({ page }) => {
  await page.goto("/auth/login?returnTo=//evil.example/");
  await expect(page).toHaveURL("/");
});

test("a signed-in user downloads a stored file, streamed and never rendered", async ({ page }) => {
  await mkdir(`${storageDir}/docs`, { recursive: true });
  await writeFile(`${storageDir}/docs/page.html`, "<script>alert(1)</script>");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Hello Test User" })).toBeVisible();
  const reply = await page.request.get("/api/files/docs/page.html");
  expect(reply.status()).toBe(200);
  expect(reply.headers()).toMatchObject({
    "content-type": "application/octet-stream",
    "content-disposition": "attachment",
    "content-length": "25",
    "x-content-type-options": "nosniff",
    "content-security-policy": "sandbox",
    "cache-control": "private, no-store",
  });
  expect(await reply.text()).toBe("<script>alert(1)</script>");
  expect((await page.request.get("/api/files/docs/none.html")).status()).toBe(404);
});

test("a large download can be abandoned mid-way, and the app carries on", async ({ page }) => {
  await mkdir(`${storageDir}/big`, { recursive: true });
  await writeFile(`${storageDir}/big/file.bin`, new Uint8Array(64 * 1024 * 1024).fill(1));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Hello Test User" })).toBeVisible();
  const cookie = (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  // Read a little, then hang up.
  const received = await new Promise<number>((resolve, reject) => {
    get({ host: "localhost", port: 3100, path: "/api/files/big/file.bin", headers: { cookie } }, (reply) => {
      expect(reply.statusCode).toBe(200);
      expect(reply.headers["content-length"]).toBe(String(64 * 1024 * 1024));
      let total = 0;
      reply.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total > 1024 * 1024) {
          reply.destroy();
          resolve(total);
        }
      });
    }).on("error", reject);
  });
  expect(received).toBeLessThan(64 * 1024 * 1024);
  expect((await page.request.get("/api/health")).status()).toBe(200);
  const whole = await page.request.get("/api/files/big/file.bin");
  expect((await whole.body()).length).toBe(64 * 1024 * 1024);
});
