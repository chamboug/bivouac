/**
 * End-to-end tests of the reconciler on the miniature platform. The tests
 * run in order and share one platform: each step builds on the previous one,
 * like passes on a real server.
 */
import { spawn } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLATFORM_IMAGES } from "../../manifest/src/platform.ts";
import { LoginLinkError, loginLinkCommand, readLink } from "../../bivy/src/login-link.ts";
import { SoftwarePasskey } from "./passkey.ts";
import {
  CADDY_ADDRESS,
  DOMAIN,
  TEST_APP_IMAGE,
  BROKEN_APP_IMAGE,
  UNSTARTABLE_APP_IMAGE,
  RECONCILER_BAD_BOTH,
  buildImages,
  createPlatform,
  destroyPlatform,
  docker,
  ALERT_TOKEN,
  RESTIC_PASSWORD,
  MAIL_PASSWORD,
  inspect,
  pocketIdApi,
  psql,
  RECONCILER_BAD_CADDY,
  RECONCILER_BROKEN,
  RECONCILER_NEWER,
  RECONCILER_NEW_POCKET_ID,
  NEW_POCKET_ID,
  RECONCILER_BAD_POCKET_ID,
  startLoop,
  waitLoop,
  RECONCILER_RUNNING,
  STATUS_IMAGE,
  startIdleReconciler,
  callApi,
  startReconciler,
  readStateFile,
  removeStateFile,
  run,
  writeStateFile,
  runOnce,
  runLoopUntilExit,
  reachableFromApps,
  throughCaddy,
  Visitor,
  encryptForPlatform,
  tokenAnswer,
  type PassOutput,
  type Platform,
} from "./platform.ts";

const platformYml = (image: string) =>
  `domain: ${DOMAIN}\nrepository: git@github.com:example/bivouac-platform.git\nreconciler:\n  image: ${image}\nmail:\n  host: smtp.example.invalid\n  from: contact@example.invalid\n  user: contact@example.invalid\n`;

const derive = (master: string, purpose: string) => createHmac("sha256", master).update(purpose).digest("hex");

const RECETTES = `name: recettes
image: ${TEST_APP_IMAGE}
auth: oidc
groups: [famille]
database: { extensions: [postgis] }
volumes: { uploads: /data/uploads }
mcp: true
env:
  TEST_APP_URL: \${app.url}
  TEST_CLIENT_ID: \${oidc.clientId}
`;

const BIBLIO = `name: biblio
image: ${TEST_APP_IMAGE}
auth: public
`;

interface ContainerState {
  Id: string;
  HostConfig: { CapDrop: string[] | null; SecurityOpt: string[] | null; Memory: number; MemorySwap: number; PidsLimit: number | null };
  State: { Running: boolean; Status: string; Health?: { Status: string } };
  Config: { Env: string[] };
  NetworkSettings: { Networks: Record<string, { IPAddress: string }> };
}

const changesOf = (pass: PassOutput) =>
  (pass.logs.find((line) => line.message.startsWith("pass ")) as { changes?: string[] } | undefined)?.changes ?? [];

/** For a pass expected to find an app that never answers: the test app answers within a second. */
const SHORT_WAIT = { env: { BIVOUAC_HEALTH_TIMEOUT: "15" } };

let platform: Platform;
let first: PassOutput;

beforeAll(() => {
  destroyPlatform();
  buildImages();
  platform = createPlatform();
  platform.commit({ "apps/recettes.yml": RECETTES, "apps/biblio.yml": BIBLIO }, "two apps");
  first = runOnce(platform);
});

afterAll(() => {
  if (!process.env.BIVOUAC_E2E_KEEP) destroyPlatform();
});

describe("a. base services", () => {
  it("applies the first pass without failure", () => {
    expect(first.logs.filter((line) => line.message !== "starting" && !line.message.startsWith("pass "))).toEqual([]);
    expect(first.status).toBe(0);
  });

  it("creates both networks with their fixed subnets, and Caddy at its fixed address", () => {
    type Network = { IPAM: { Config: { Subnet: string; IPRange: string }[] } };
    expect(inspect<Network>("bivouac").IPAM.Config).toEqual([
      { Subnet: "10.209.0.0/24", IPRange: "10.209.0.128/25", Gateway: "10.209.0.1" },
    ]);
    expect(inspect<Network>("bivouac-internal").IPAM.Config).toEqual([
      { Subnet: "10.209.1.0/24", IPRange: "10.209.1.128/25", Gateway: "10.209.1.1" },
    ]);
    expect(inspect<ContainerState>("bivouac-caddy").NetworkSettings.Networks["bivouac-internal"]?.IPAddress).toBe(CADDY_ADDRESS);
  });

  it("keeps Pocket ID out of the apps' network", () => {
    expect(Object.keys(inspect<ContainerState>("bivouac-pocket-id").NetworkSettings.Networks)).toEqual(["bivouac-internal"]);
    expect(reachableFromApps("http://bivouac-pocket-id:1411/healthz")).toBe(false);
    expect(reachableFromApps("http://bivouac-app-biblio:3000/api/health")).toBe(true);
  });

  it.each(["bivouac-postgres", "bivouac-pocket-id", "bivouac-caddy", "bivouac-app-recettes"])(
    "%s cannot forge packets nor gain privileges",
    (name) => {
      const { HostConfig } = inspect<ContainerState>(name);
      expect(HostConfig.CapDrop).toEqual(["NET_RAW"]);
      expect(HostConfig.SecurityOpt).toEqual(["no-new-privileges:true"]);
    },
  );

  it.each(["bivouac-postgres", "bivouac-pocket-id", "bivouac-caddy"])("%s is healthy", (name) => {
    expect(inspect<ContainerState>(name).State.Health?.Status).toBe("healthy");
  });

  it("serves Pocket ID through Caddy, and refuses its first-admin page (D15)", () => {
    expect(throughCaddy(`auth.${DOMAIN}`, "/healthz").status).toBe(204);
    expect(throughCaddy(`auth.${DOMAIN}`, "/setup").status).toBe(403);
    expect(throughCaddy(`auth.${DOMAIN}`, "/api/signup/setup").status).toBe(403);
  });

  it.each(["/api/signup/setup", "//api/signup/setup", "/api/signup/setup/", "/API/signup/setup", "/%61pi/signup/setup", "/api/signup/./setup"])(
    "never lets POST %s reach Pocket ID's first-admin API",
    (path) => {
      // 403 is Caddy refusing; 404 is Pocket ID not knowing the path. Any
      // other answer means the request reached the real endpoint.
      expect([403, 404]).toContain(throughCaddy(`auth.${DOMAIN}`, path, "POST").status);
    },
  );

  it("only trusts the client IP forwarded by Caddy (D27)", () => {
    const env = inspect<ContainerState>("bivouac-pocket-id").Config.Env;
    expect(env).toContain(`TRUST_PROXY=${CADDY_ADDRESS}`);
    expect(env).toContain("ANALYTICS_DISABLED=true");
  });

  it("takes Pocket ID's mail settings from Git, the password as a file", () => {
    const env = inspect<ContainerState>("bivouac-pocket-id").Config.Env;
    expect(env).toContain("UI_CONFIG_DISABLED=true");
    expect(env).toContain("SESSION_DURATION=43200");
    expect(env).toContain("SMTP_HOST=smtp.example.invalid");
    expect(env).toContain("SMTP_TLS=starttls");
    expect(env.some((line) => line.includes(MAIL_PASSWORD))).toBe(false);
    const secret = run("docker", ["exec", "bivouac-pocket-id", "cat", "/run/secrets/bivouac/smtp_password"]);
    expect(secret.stdout).toBe(MAIL_PASSWORD);
  });

  it("never writes the mail password to Pocket ID's logs", () => {
    const logs = run("docker", ["logs", "bivouac-pocket-id"]);
    expect(`${logs.stdout}${logs.stderr}`).not.toContain(MAIL_PASSWORD);
  });
});

describe("b. secrets", () => {
  it("gives Postgres its derived superuser password (D14)", () => {
    const login = psql("postgres", derive(platform.masterSecret, "postgres:superuser"), "postgres", "SELECT 1");
    expect(login.stderr).toBe("");
    expect(login.stdout.trim()).toBe("1");
    expect(psql("postgres", "wrong-password", "postgres", "SELECT 1").status).not.toBe(0);
  });

  it("passes secrets to containers as files, never in their environment", () => {
    const env = inspect<ContainerState>("bivouac-pocket-id").Config.Env.join("\n");
    expect(env).not.toContain(platform.staticApiKey);
    expect(env).not.toContain(derive(platform.masterSecret, "db:bivouac_pocket_id"));
  });

  it("keeps the alert credentials for the reconciler alone (D45)", () => {
    expect(JSON.parse(readStateFile(platform, "secrets/alerts/credentials.json") ?? "{}").pushover_token).toBe(ALERT_TOKEN);
    for (const container of ["bivouac-pocket-id", "bivouac-postgres", "bivouac-caddy"]) {
      expect(inspect<ContainerState>(container).Config.Env.join("\n")).not.toContain(ALERT_TOKEN);
      expect(JSON.stringify(inspect<{ Mounts: { Source: string }[] }>(container).Mounts.map((mount) => mount.Source))).not.toContain("secrets/alerts");
    }
  });

  it("applies nothing when the secrets cannot be decrypted", () => {
    const keyOfSomeoneElse = `${platform.root}/keys/other.key`;
    docker("run", "--rm", "--volume", `${platform.root}/keys:/keys`, "alpine:3.24", "sh", "-c",
      "apk add -q age >/dev/null && age-keygen -o /keys/other.key 2>/dev/null && chmod 644 /keys/other.key");
    const pass = runOnce(platform, { ageKey: keyOfSomeoneElse });
    expect(pass.status).toBe(1);
    expect(JSON.stringify(pass.logs)).toContain("could not decrypt secrets/platform.sops.yaml");
    expect(JSON.stringify(pass.logs)).not.toContain(platform.masterSecret);
  });
});

describe("c. a database per app", () => {
  const password = () => derive(platform.masterSecret, "db:recettes");

  it("creates the database, owned by the app's role, with its extensions", () => {
    const result = psql("recettes", password(), "recettes", "SELECT postgis_version() IS NOT NULL, current_user");
    expect(result.stderr).toBe("");
    expect(result.stdout.trim()).toBe("t|recettes");
  });

  it("keeps every other role out of it", () => {
    const pocketId = psql("bivouac_pocket_id", derive(platform.masterSecret, "db:bivouac_pocket_id"), "recettes", "SELECT 1");
    expect(pocketId.stderr).toContain("permission denied for database");
    const intoPocketId = psql("recettes", password(), "bivouac_pocket_id", "SELECT 1");
    expect(intoPocketId.stderr).toContain("permission denied for database");
  });

  it("keeps apps out of the databases every server has", () => {
    expect(psql("recettes", password(), "postgres", "SELECT 1").stderr).toContain("permission denied for database");
  });

  it("creates no database for an app that declares none", () => {
    const superuser = derive(platform.masterSecret, "postgres:superuser");
    expect(psql("postgres", superuser, "postgres", "SELECT count(*) FROM pg_database WHERE datname = 'biblio'").stdout.trim()).toBe("0");
  });
});

describe("d. an OIDC client per app", () => {
  it("restricts the client to the app's groups", () => {
    const client = pocketIdApi(platform, "GET", "/api/oidc/clients/recettes");
    expect(client.status).toBe(200);
    expect(client.body).toMatchObject({
      id: "recettes",
      isPublic: false,
      pkceEnabled: true,
      isGroupRestricted: true,
      callbackURLs: [`https://recettes.${DOMAIN}/auth/callback`],
      allowedUserGroups: [expect.objectContaining({ name: "famille" })],
    });
  });

  it("leaves exactly one secret, the derived one", () => {
    const secrets = pocketIdApi(platform, "GET", "/api/oidc/clients/recettes/secrets");
    expect(secrets.body).toHaveLength(1);
    expect(tokenAnswer("recettes", derive(platform.masterSecret, "oidc:recettes"))).toBe("invalid_grant");
    expect(tokenAnswer("recettes", "a-wrong-secret-of-some-length")).toBe("invalid_client");
  });

  it("creates no client for a public app", () => {
    expect(pocketIdApi(platform, "GET", "/api/oidc/clients/biblio").status).toBe(404);
    expect(pocketIdApi(platform, "GET", "/api/oidc/clients/biblio-mcp").status).toBe(404);
  });

  it("gives Claude a public client restricted to the app's groups, for the app's MCP address only (D85)", () => {
    const client = pocketIdApi(platform, "GET", "/api/oidc/clients/recettes-mcp");
    expect(client.status).toBe(200);
    expect(client.body).toMatchObject({
      name: "Claude → recettes",
      isPublic: true,
      pkceEnabled: true,
      isGroupRestricted: true,
      requiresReauthentication: true,
      allowedUserGroups: [expect.objectContaining({ name: "famille" })],
    });
    expect([...(client.body as { callbackURLs: string[] }).callbackURLs].sort()).toEqual([
      "http://localhost/callback",
      "https://claude.ai/api/mcp/auth_callback",
    ]);
    const apis = (pocketIdApi(platform, "GET", "/api/apis").body as { data: { id: string; name: string; resource: string }[] }).data;
    const api = apis.find((candidate) => candidate.name === "recettes-mcp");
    expect(api?.resource).toBe(`https://recettes.${DOMAIN}/mcp`);
    const grants = (pocketIdApi(platform, "GET", `/api/apis/${api!.id}/clients`).body as {
      data: { client: { id: string }; userDelegatedAccess: boolean; clientAccess: boolean }[];
    }).data;
    expect(grants).toEqual([expect.objectContaining({ client: expect.objectContaining({ id: "recettes-mcp" }), userDelegatedAccess: true, clientAccess: false })]);
  });
});

describe("d2. a sign-in link for an admin who lost every passkey (bivy login-link, D107)", () => {
  // The very command bivy sends over SSH, run here by a shell as on the server.
  const linkFor = (login: string) => readLink(run("sh", ["-c", loginLinkCommand(login)]), DOMAIN);
  const exchange = (link: string, headers: string[] = []) =>
    throughCaddy(`auth.${DOMAIN}`, `/api/one-time-access-token/${link.split("/lc/")[1]}`, "POST", headers, true);

  beforeAll(() => {
    expect(pocketIdApi(platform, "POST", "/api/users", { username: "lost-admin", email: "lost-admin@example.invalid", firstName: "Lost", lastName: "Admin", isAdmin: true }).status).toBe(201);
    expect(pocketIdApi(platform, "POST", "/api/users", { username: "gone", email: "gone@example.invalid", firstName: "Gone", lastName: "User", disabled: true }).status).toBe(201);
  });

  it("gives a link on Pocket ID's address that signs the user in once, with a session that can add a passkey", () => {
    const link = linkFor("lost-admin@example.invalid");
    expect(link).toMatch(new RegExp(`^https://auth\\.${DOMAIN.replaceAll(".", "\\.")}/lc/[A-Za-z0-9]{12}$`));
    const first = exchange(link);
    expect(first.status).toBe(200);
    expect(first.body).toContain('"username":"lost-admin"');
    const session = /^set-cookie: ((?:__Host-)?access_token=[^;]+)/im.exec(first.body)?.[1];
    expect(session).toBeTruthy();
    expect(throughCaddy(`auth.${DOMAIN}`, "/api/webauthn/register/start", "GET", [`Cookie: ${session}`]).status).toBe(200);
    expect(exchange(link).status).toBe(401);
  });

  it("finds the user by username too", () => {
    expect(exchange(linkFor("lost-admin")).status).toBe(200);
  });

  it("says when no user has that username or email", () => {
    expect(() => linkFor("nobody")).toThrow(new LoginLinkError("Pocket ID has no user with that username or email."));
  });

  it("makes a link for a disabled user that Pocket ID then refuses", () => {
    expect(exchange(linkFor("gone")).status).toBe(403);
  });

  it("never writes the link to Pocket ID's logs", () => {
    const token = linkFor("lost-admin").split("/lc/")[1]!;
    expect(run("docker", ["logs", "bivouac-pocket-id"]).stdout + run("docker", ["logs", "bivouac-pocket-id"]).stderr).not.toContain(token);
  });
});

describe("d3. a person signs in to an app with a passkey, as from a phone (D109)", () => {
  // What a base update must never break: a passkey added by a new member,
  // then a sign-in with it alone, then the app's own OIDC exchange. Pocket
  // ID's API and pages as its own front end uses them, through Caddy.
  const AUTH = `auth.${DOMAIN}`;
  const ORIGIN = `https://${AUTH}`;
  const CALLBACK = `https://recettes.${DOMAIN}/auth/callback`;
  const passkey = new SoftwarePasskey(ORIGIN);
  let userId = "";
  let famille = "";

  const json = <T>(answer: { body: string }) => JSON.parse(answer.body) as T;
  const setGroups = (groupIds: string[]) =>
    expect(pocketIdApi(platform, "PUT", `/api/users/${userId}/user-groups`, { userGroupIds: groupIds }).status).toBe(200);

  /** Asks Pocket ID to sign in to recettes, going through its consent page if it shows one; where it sends the browser. */
  // Random, as the app's sign-in route makes them: Pocket ID refuses a state shorter than 8 characters.
  const STATE = randomBytes(16).toString("base64url");
  const NONCE = randomBytes(16).toString("base64url");
  const authorize = (visitor: Visitor, challenge: string): string => {
    const query = new URLSearchParams({
      client_id: "recettes", redirect_uri: CALLBACK, response_type: "code", scope: "openid profile email groups",
      state: STATE, nonce: NONCE, code_challenge: challenge, code_challenge_method: "S256",
    });
    let location = visitor.request(AUTH, `/authorize?${query}`).headers.location?.[0] ?? "";
    for (let step = 0; step < 3 && location.startsWith("/interaction?"); step++) {
      const id = new URL(location, ORIGIN).searchParams.get("interaction") ?? "";
      const interaction = json<{ scopes: string[]; requiredSteps: string[]; currentStep?: string }>(visitor.request(AUTH, `/api/oidc/interactions/${id}`));
      const next = interaction.currentStep ?? interaction.requiredSteps[0];
      expect(next, "the only page a passkey sign-in may show is consent").toBe("consent");
      const done = json<{ redirectUrl?: string }>(visitor.request(AUTH, `/api/oidc/interactions/${id}/complete`, { json: { step: next, scopes: interaction.scopes } }));
      const url = new URL(done.redirectUrl ?? "", ORIGIN);
      location = url.host === AUTH ? visitor.request(AUTH, `${url.pathname}${url.search}`).headers.location?.[0] ?? "" : url.href;
    }
    return location;
  };

  beforeAll(() => {
    const user = pocketIdApi(platform, "POST", "/api/users", { username: "with-passkey", email: "with-passkey@example.invalid", firstName: "With", lastName: "Passkey" });
    expect(user.status).toBe(201);
    userId = (user.body as { id: string }).id;
    const groups = pocketIdApi(platform, "GET", "/api/user-groups?search=famille").body as { data: { id: string; name: string }[] };
    famille = groups.data.find((group) => group.name === "famille")?.id ?? "";
    expect(famille).not.toBe("");
    setGroups([famille]);
  });

  it("adds a passkey from a sign-in link, as a new member does", () => {
    const visitor = new Visitor();
    const link = readLink(run("sh", ["-c", loginLinkCommand("with-passkey")]), DOMAIN);
    expect(visitor.request(AUTH, `/api/one-time-access-token/${link.split("/lc/")[1]}`, { method: "POST" }).status).toBe(200);
    const start = visitor.request(AUTH, "/api/webauthn/register/start");
    expect(start.status).toBe(200);
    const finish = visitor.request(AUTH, "/api/webauthn/register/finish", { json: passkey.create(json(start)) });
    expect(finish.status, finish.body).toBe(200);
  });

  it("signs in with that passkey alone, then into the app, which gets the person and their groups", () => {
    const phone = new Visitor();
    const start = phone.request(AUTH, "/api/webauthn/login/start");
    expect(start.status).toBe(200);
    const login = phone.request(AUTH, "/api/webauthn/login/finish", { json: passkey.get(json(start)) });
    expect(login.status, login.body).toBe(200);
    expect(json<{ id: string }>(login).id).toBe(userId);

    const verifier = randomBytes(32).toString("base64url");
    const location = authorize(phone, createHash("sha256").update(verifier).digest("base64url"));
    expect(location).toMatch(new RegExp(`^${CALLBACK.replaceAll(".", "\\.")}\\?`));
    const callback = new URL(location);
    expect(callback.searchParams.get("state")).toBe(STATE);
    const code = callback.searchParams.get("code") ?? "";
    expect(code, location).not.toBe("");

    // The app's side, as its server does it: the code for tokens, with its derived secret.
    const secret = derive(platform.masterSecret, "oidc:recettes");
    const tokens = new Visitor().request(AUTH, "/api/oidc/token", {
      form: { grant_type: "authorization_code", code, redirect_uri: CALLBACK, code_verifier: verifier },
      headers: [`Authorization: Basic ${Buffer.from(`recettes:${secret}`).toString("base64")}`],
    });
    expect(tokens.status, tokens.body).toBe(200);
    const idToken = json<{ id_token: string }>(tokens).id_token;
    const claims = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString()) as { sub: string; nonce: string; groups: string[]; iss: string };
    // Contract 1 (D115, part 9): the claims the apps' layers read, under these names.
    expect(claims).toMatchObject({ sub: userId, nonce: NONCE, iss: ORIGIN, name: "With Passkey", email: "with-passkey@example.invalid" });
    expect(claims.groups).toContain("famille");
  });

  it("stays closed to strangers: no code by mail, no account without an invitation (D37, D115 part 1)", () => {
    // The refusals by their own codes: a route that moved would answer 404, and prove nothing.
    const stranger = new Visitor();
    const code = stranger.request(AUTH, "/api/one-time-access-email", { json: { email: "with-passkey@example.invalid", redirectPath: "/" } });
    expect([code.status, json<{ code: string }>(code).code]).toEqual([403, "one_time_access_disabled"]);
    const signup = stranger.request(AUTH, "/api/signup", { json: { username: "stranger", firstName: "A", lastName: "Stranger", email: "stranger@example.invalid" } });
    expect([signup.status, json<{ code: string }>(signup).code]).toEqual([403, "open_signup_disabled"]);
    const settings = json<{ key: string; value: string }[]>(stranger.request(AUTH, "/api/application-configuration"));
    const value = (key: string) => settings.find((setting) => setting.key === key)?.value;
    expect([value("allowUserSignups"), value("emailOneTimeAccessAsUnauthenticatedEnabled")]).toEqual(["withToken", "false"]);
  });

  it("keeps someone outside the app's groups out, passkey or not", () => {
    setGroups([]);
    try {
      const phone = new Visitor();
      const start = phone.request(AUTH, "/api/webauthn/login/start");
      expect(phone.request(AUTH, "/api/webauthn/login/finish", { json: passkey.get(json(start)) }).status).toBe(200);
      const location = authorize(phone, createHash("sha256").update(randomBytes(32).toString("base64url")).digest("base64url"));
      // Pocket ID's own refusal page, for the group (seen on v2.19.2): no code reaches the app.
      expect(location).toBe("/interaction/error?error=You+are+not+allowed+to+access+this+service.");
    } finally {
      setGroups([famille]);
    }
  });
});

describe("e. app containers", () => {
  it("routes each app through Caddy once it is healthy", () => {
    expect(throughCaddy(`recettes.${DOMAIN}`, "/api/health").status).toBe(200);
    expect(throughCaddy(`biblio.${DOMAIN}`, "/api/health").status).toBe(200);
  });

  it("injects the standard variables and the env block (D19)", () => {
    expect(JSON.parse(throughCaddy(`recettes.${DOMAIN}`, "/env").body)).toEqual([
      "DATABASE_URL", "MCP_RESOURCE", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET", "OIDC_ISSUER", "PORT", "TEST_APP_URL", "TEST_CLIENT_ID",
    ]);
    const env = inspect<ContainerState>("bivouac-app-recettes").Config.Env;
    expect(env).toContain(`OIDC_ISSUER=https://auth.${DOMAIN}`);
    expect(env).toContain(`TEST_APP_URL=https://recettes.${DOMAIN}`);
    expect(env).toContain("TEST_CLIENT_ID=recettes");
    expect(env).toContain(`MCP_RESOURCE=https://recettes.${DOMAIN}/mcp`);
    expect(JSON.parse(throughCaddy(`biblio.${DOMAIN}`, "/env").body)).toEqual(["PORT"]);
  });

  it("lets an app add to its own tables at startup, through DATABASE_URL as it receives it (contract 1, D21)", () => {
    // From the app's own network and with its own variable, as migrations run; twice, as at each start.
    const url = inspect<ContainerState>("bivouac-app-recettes").Config.Env.find((entry) => entry.startsWith("DATABASE_URL="))?.slice("DATABASE_URL=".length) ?? "";
    const migrate = () => run("docker", ["run", "--rm", "--platform", "linux/amd64", "--network", "container:bivouac-app-recettes", "--entrypoint", "psql", PLATFORM_IMAGES.postgres, url, "--quiet", "--tuples-only", "--no-align", "--set", "ON_ERROR_STOP=1", "--command",
      "CREATE SCHEMA IF NOT EXISTS contract; CREATE TABLE IF NOT EXISTS contract.notes (id int PRIMARY KEY); ALTER TABLE contract.notes ADD COLUMN IF NOT EXISTS text text; INSERT INTO contract.notes VALUES (1, 'kept') ON CONFLICT DO NOTHING; SELECT text FROM contract.notes"]);
    expect([migrate(), migrate()].map((result) => [result.status, result.stdout.trim()])).toEqual([[0, "kept"], [0, "kept"]]);
    expect(run("docker", ["run", "--rm", "--platform", "linux/amd64", "--network", "container:bivouac-app-recettes", "--entrypoint", "psql", PLATFORM_IMAGES.postgres, url, "--command", "DROP SCHEMA contract CASCADE"]).status).toBe(0);
  });

  it("caps each app's memory, processes and Postgres sessions, and leaves the base services uncapped", () => {
    const app = inspect<ContainerState>("bivouac-app-recettes").HostConfig;
    expect([app.Memory, app.MemorySwap, app.PidsLimit]).toEqual([1024 ** 3, 1024 ** 3, 512]);
    expect(inspect<ContainerState>("bivouac-postgres").HostConfig.Memory).toBe(0);
    const superuser = derive(platform.masterSecret, "postgres:superuser");
    expect(psql("postgres", superuser, "postgres", "SELECT rolname, rolconnlimit FROM pg_roles WHERE rolname IN ('recettes', 'bivouac_pocket_id') ORDER BY 1").stdout.trim())
      .toBe("bivouac_pocket_id|-1\nrecettes|20");
  });

  it("mounts the declared volumes", () => {
    expect(docker("volume", "ls", "--quiet", "--filter", "name=bivouac-app-recettes_uploads")).toBe("bivouac-app-recettes_uploads");
  });

  it("does not route a new version that fails its health check, and does not retry it", () => {
    platform.commit({ "apps/biblio.yml": `${BIBLIO}env: { TEST_FAIL_HEALTH: "1" }\n` }, "broken biblio");
    const failed = runOnce(platform, SHORT_WAIT);
    expect(failed.status).toBe(1);
    expect(failed.logs).toContainEqual(expect.objectContaining({ message: "app failed", app: "biblio" }));
    expect(inspect<ContainerState>("bivouac-app-biblio").State.Running).toBe(false);
    expect(throughCaddy(`biblio.${DOMAIN}`, "/api/health").status).not.toBe(200);
    expect(throughCaddy(`recettes.${DOMAIN}`, "/api/health").status).toBe(200);

    const again = runOnce(platform);
    expect(again.status).toBe(1);
    expect(changesOf(again)).toEqual([]);
    expect(inspect<ContainerState>("bivouac-app-biblio").State.Running).toBe(false);

    platform.commit({ "apps/biblio.yml": BIBLIO }, "fixed biblio");
    expect(runOnce(platform).status).toBe(0);
    expect(throughCaddy(`biblio.${DOMAIN}`, "/api/health").status).toBe(200);
  });
});

describe("e1. a new version that does not start goes back to the previous one (D115, part 3)", () => {
  const image = () => inspect<{ Config: { Image: string } }>("bivouac-app-biblio").Config.Image;
  const manifest = (version: string, rest = "") => BIBLIO.replace(TEST_APP_IMAGE, version) + rest;

  it("brings the previous image back, serves it, says so, and does not try the new one again", () => {
    platform.commit({ "apps/biblio.yml": manifest(BROKEN_APP_IMAGE) }, "a broken version of biblio");
    const failed = runOnce(platform, SHORT_WAIT);
    expect(failed.status).toBe(1);
    expect(failed.logs).toContainEqual(expect.objectContaining({ message: "app failed", app: "biblio", error: expect.stringMatching(/bivouac-test-app:broken did not start .*answering HTTP 500.*the previous one, bivouac-test-app:dev, is back/) }));
    expect(image()).toBe(TEST_APP_IMAGE);
    expect(throughCaddy(`biblio.${DOMAIN}`, "/api/health").status).toBe(200);
    expect(readStateFile(platform, "apps/biblio-failed.log")).toContain("broken on purpose");

    const again = runOnce(platform);
    expect(again.status).toBe(1);
    expect(changesOf(again)).toEqual([]);
    expect(image()).toBe(TEST_APP_IMAGE);
  });

  it("tries again once the manifest changes, and forgets the failure once a version works", () => {
    platform.commit({ "apps/biblio.yml": manifest(BROKEN_APP_IMAGE, 'env: { TEST_OTHER: "1" }\n') }, "the same version, other settings");
    const again = runOnce(platform, SHORT_WAIT);
    expect(changesOf(again)).toEqual(["container bivouac-app-biblio recreated", "container bivouac-app-biblio recreated"]);
    expect(image()).toBe(TEST_APP_IMAGE);

    platform.commit({ "apps/biblio.yml": BIBLIO }, "fixed biblio");
    expect(runOnce(platform).status).toBe(0);
    expect(runOnce(platform).logs).toContainEqual(expect.objectContaining({ message: "pass unchanged", changes: [] }));
  });

  it("tries a refused version again when the manifest returns to it", () => {
    platform.commit({ "apps/biblio.yml": manifest(BROKEN_APP_IMAGE) }, "the broken version once more");
    expect(changesOf(runOnce(platform, SHORT_WAIT))).toHaveLength(2);
    platform.commit({ "apps/biblio.yml": BIBLIO }, "reverted");
    expect(runOnce(platform).status).toBe(0);
    platform.commit({ "apps/biblio.yml": manifest(BROKEN_APP_IMAGE) }, "merged again");
    expect(changesOf(runOnce(platform, SHORT_WAIT))).toHaveLength(2);
    platform.commit({ "apps/biblio.yml": BIBLIO }, "fixed biblio");
    expect(runOnce(platform).status).toBe(0);
  });

  it("stays on line when the new version cannot be downloaded", () => {
    platform.commit({ "apps/biblio.yml": manifest("localhost:1/bivouac-nowhere:1") }, "a version no registry gives");
    expect(runOnce(platform).status).toBe(1);
    expect(image()).toBe(TEST_APP_IMAGE);
    expect(throughCaddy(`biblio.${DOMAIN}`, "/api/health").status).toBe(200);
    platform.commit({ "apps/biblio.yml": BIBLIO }, "fixed biblio");
    expect(runOnce(platform).status).toBe(0);
  });

  it("goes back too when Docker cannot even start the new one", () => {
    platform.commit({ "apps/biblio.yml": manifest(UNSTARTABLE_APP_IMAGE) }, "a version with no such command");
    const failed = runOnce(platform, SHORT_WAIT);
    expect(failed.logs).toContainEqual(expect.objectContaining({ message: "app failed", app: "biblio", error: expect.stringMatching(/bivouac-test-app:unstartable did not start .*the previous one, bivouac-test-app:dev, is back/) }));
    expect(image()).toBe(TEST_APP_IMAGE);
    expect(throughCaddy(`biblio.${DOMAIN}`, "/api/health").status).toBe(200);
    platform.commit({ "apps/biblio.yml": BIBLIO }, "fixed biblio");
    expect(runOnce(platform).status).toBe(0);
  });

  it("with nothing that worked before, the app stays stopped", () => {
    platform.commit({ "apps/nouvelle.yml": `name: nouvelle\nimage: ${BROKEN_APP_IMAGE}\nauth: public\n` }, "a new app, broken");
    expect(runOnce(platform, SHORT_WAIT).status).toBe(1);
    expect(inspect<ContainerState>("bivouac-app-nouvelle").State.Running).toBe(false);
    platform.commit({ "apps/nouvelle.yml": null }, "remove it");
    docker("rm", "--force", "bivouac-app-nouvelle");
  });
});

describe("e2. an app that signs its own users in (D97)", () => {
  const CARNET = `name: carnet\nimage: ${TEST_APP_IMAGE}\nauth: local\n`;
  let secretsFile: string;

  beforeAll(() => {
    secretsFile = encryptForPlatform(platform, 'APP_SECRET_MAIL: "fake-mail-password"\n');
    platform.commit({ "apps/carnet.yml": CARNET, "secrets/apps/carnet.sops.yaml": secretsFile }, "an app with its own secrets");
    expect(runOnce(platform).status).toBe(0);
  });

  it("gives it its own secrets and a session key derived from the master secret", () => {
    expect(JSON.parse(throughCaddy(`carnet.${DOMAIN}`, "/env").body)).toEqual(["APP_SECRET_MAIL", "PORT", "SESSION_SECRET"]);
    const env = inspect<ContainerState>("bivouac-app-carnet").Config.Env;
    expect(env).toContain("APP_SECRET_MAIL=fake-mail-password");
    expect(env).toContain(`SESSION_SECRET=${derive(platform.masterSecret, "session:carnet")}`);
  });

  it("gives other apps neither its secrets nor a session key", () => {
    expect(JSON.parse(throughCaddy(`biblio.${DOMAIN}`, "/env").body)).toEqual(["PORT"]);
  });

  it("keeps a working app on line when its secrets cannot be read, and says so", () => {
    const started = inspect<ContainerState>("bivouac-app-carnet").Id;
    // Still a well-formed SOPS file (the instance check passes), but its integrity code no longer matches.
    const damaged = secretsFile.replace(/data:([A-Za-z0-9+/]{4})/, (_, start: string) => `data:${start === "AAAA" ? "BBBB" : "AAAA"}`);
    platform.commit({ "secrets/apps/carnet.sops.yaml": damaged }, "damaged secrets");
    const pass = runOnce(platform);
    expect(pass.status).toBe(1);
    expect(pass.logs).toContainEqual(expect.objectContaining({
      message: "app failed", app: "carnet", error: expect.stringContaining("could not decrypt secrets/apps/carnet.sops.yaml"),
    }));
    expect(JSON.stringify(pass.logs)).not.toContain("fake-mail-password");
    expect(inspect<ContainerState>("bivouac-app-carnet").Id).toBe(started);
    expect(throughCaddy(`carnet.${DOMAIN}`, "/api/health").status).toBe(200);
    platform.commit({ "secrets/apps/carnet.sops.yaml": secretsFile }, "secrets repaired");
    expect(runOnce(platform).status).toBe(0);
  });

  it("only sees the client address Caddy saw, never one the client claims", () => {
    const forwarded = throughCaddy(`carnet.${DOMAIN}`, "/forwarded-for", "GET", ["X-Forwarded-For: 198.51.100.7"]).body;
    expect(forwarded).not.toContain("198.51.100.7");
    expect(forwarded).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
  });
});

describe("f. idempotence", () => {
  it("changes nothing on a pass with nothing new", () => {
    const before = ["bivouac-postgres", "bivouac-pocket-id", "bivouac-caddy", "bivouac-app-recettes", "bivouac-app-biblio"]
      .map((name) => inspect<ContainerState>(name).Id);
    const pass = runOnce(platform);
    expect(pass.status).toBe(0);
    expect(pass.logs).toContainEqual(expect.objectContaining({ message: "pass unchanged", changes: [] }));
    const after = ["bivouac-postgres", "bivouac-pocket-id", "bivouac-caddy", "bivouac-app-recettes", "bivouac-app-biblio"]
      .map((name) => inspect<ContainerState>(name).Id);
    expect(after).toEqual(before);
  });

  it("repairs what was changed by hand", () => {
    docker("stop", "bivouac-pocket-id");
    const superuser = derive(platform.masterSecret, "postgres:superuser");
    psql("postgres", superuser, "postgres", "ALTER ROLE recettes PASSWORD 'changed-by-hand'");

    const pass = runOnce(platform);
    expect(pass.status).toBe(0);
    expect(changesOf(pass)).toEqual(expect.arrayContaining(["container bivouac-pocket-id started", "password of recettes"]));
    expect(psql("recettes", derive(platform.masterSecret, "db:recettes"), "recettes", "SELECT 1").stdout.trim()).toBe("1");
  });
});

describe("f2. the metadata block (D7)", () => {
  it("reports when containers can reach the metadata service", () => {
    // Postgres stands in for a metadata service with no block in front of it.
    const pass = runOnce(platform, { env: { BIVOUAC_METADATA_CHECK: "bivouac-postgres:5432" } });
    expect(pass.status).toBe(1);
    expect(pass.logs).toContainEqual(expect.objectContaining({
      message: "app failed",
      app: "(platform)",
      error: "containers can reach the metadata service (bivouac-postgres:5432): its block is missing (D7)",
    }));
  });

  it("is quiet when the address refuses connections", () => {
    const pass = runOnce(platform, { env: { BIVOUAC_METADATA_CHECK: "bivouac-postgres:5999" } });
    expect(pass.status).toBe(0);
  });
});

describe("g. the reconciler moves itself to the version in platform.yml (D50)", () => {
  const IMAGE_ENV = "reconciler/image.env";

  it("stays on its version when the new one fails its self-test, and applies the pass as usual", () => {
    platform.commit({ "platform.yml": platformYml(RECONCILER_BROKEN) }, "broken reconciler");
    const pass = runOnce(platform);
    expect(pass.status).toBe(0);
    expect(pass.logs).toContainEqual(expect.objectContaining({
      message: "new reconciler version refused: staying on the current one",
      refused: RECONCILER_BROKEN,
      reason: expect.stringMatching(/self-test failed/),
    }));
    expect(pass.logs).toContainEqual(expect.objectContaining({ message: "pass unchanged" }));
    expect(readStateFile(platform, IMAGE_ENV)).toBeUndefined();
    expect(run("docker", ["inspect", "bivouac-reconciler-selftest"]).status).not.toBe(0);
  });

  it("refuses another publisher's image", () => {
    platform.commit({ "platform.yml": platformYml("ghcr.io/someone-else/bivouac-reconciler:sha-e2e0001") }, "foreign");
    const pass = runOnce(platform);
    expect(pass.logs).toContainEqual(expect.objectContaining({
      message: "new reconciler version refused: staying on the current one",
      reason: "it is not published as ghcr.io/example/bivouac-reconciler",
    }));
    expect(readStateFile(platform, IMAGE_ENV)).toBeUndefined();
  });

  it("moves to a new version before validating the rest, even a field it does not know", () => {
    platform.commit({ "platform.yml": `${platformYml(RECONCILER_NEWER)}from_the_future: true\n` }, "new reconciler");
    const pass = runOnce(platform);
    expect(pass.status).toBe(0);
    expect(pass.logs).toContainEqual(expect.objectContaining({
      message: "restarting on the new reconciler version",
      image: RECONCILER_NEWER,
    }));
    expect(pass.logs.some((line) => line.message.startsWith("pass "))).toBe(false);
    expect(readStateFile(platform, IMAGE_ENV)).toBe(`BIVOUAC_RECONCILER_IMAGE=${RECONCILER_NEWER}\n`);

    platform.commit({ "platform.yml": platformYml(RECONCILER_RUNNING) }, "back to the running version");
    removeStateFile(platform, IMAGE_ENV);
    expect(runOnce(platform).logs).toContainEqual(expect.objectContaining({ message: "pass unchanged" }));
  });
});

describe("g2. a new version whose base image does not start goes back by itself (D109)", () => {
  const STATE = { image: "reconciler/image.env", trial: "reconciler/trial.env", refused: "reconciler/refused.env" };

  it("goes back to the previous version, which brings Caddy back and reports why", () => {
    // As systemd starts a version just moved to: on trial, the previous one named.
    platform.commit({ "platform.yml": platformYml(RECONCILER_BAD_CADDY) }, "a version with a broken Caddy");
    writeStateFile(platform, STATE.trial, `BIVOUAC_TRIAL_IMAGE=${RECONCILER_BAD_CADDY}\nBIVOUAC_PREVIOUS_IMAGE=${RECONCILER_RUNNING}\n`);
    const loop = runLoopUntilExit(platform, RECONCILER_BAD_CADDY, { BIVOUAC_HEALTH_TIMEOUT: "20" }, 240);
    expect(loop.status).toBe(0);
    expect(loop.logs).toContainEqual(expect.objectContaining({
      message: "new reconciler version failed its first pass: going back",
      previous: RECONCILER_RUNNING,
      reason: expect.stringMatching(/bivouac-caddy .* did not become healthy once recreated/),
    }));
    expect(readStateFile(platform, STATE.image)).toBe(`BIVOUAC_RECONCILER_IMAGE=${RECONCILER_RUNNING}\n`);
    expect(readStateFile(platform, STATE.refused)).toMatch(new RegExp(`^BIVOUAC_REFUSED_IMAGE=${RECONCILER_BAD_CADDY.replace(/[.]/g, "\\.")}\nBIVOUAC_REFUSED_REASON=bivouac-caddy`));
    expect(readStateFile(platform, STATE.trial)).toBeUndefined();

    // The previous version starts, refuses the failed one while platform.yml
    // names it, and puts its own Caddy back.
    const back = runOnce(platform);
    expect(back.logs).toContainEqual(expect.objectContaining({ message: "a new reconciler version failed its trial: rolled back", refused: RECONCILER_BAD_CADDY }));
    expect(back.logs).toContainEqual(expect.objectContaining({ message: "pass applied" }));
    expect(inspect<ContainerState & { Config: { Image: string } }>("bivouac-caddy").Config.Image).toBe(PLATFORM_IMAGES.caddy);
    expect(inspect<ContainerState>("bivouac-caddy").State.Health?.Status).toBe("healthy");
    expect(throughCaddy(`auth.${DOMAIN}`, "/.well-known/openid-configuration").status).toBe(200);

    platform.commit({ "platform.yml": platformYml(RECONCILER_RUNNING) }, "back to the running version");
    for (const file of Object.values(STATE)) removeStateFile(platform, file);
    expect(runOnce(platform).logs).toContainEqual(expect.objectContaining({ message: "pass unchanged" }));
  });
});

describe("g3. apps that stop answering after an update of the platform (D115, part 6)", () => {
  it("reports an app healthy before and not since, undoes nothing, and stops once it answers again", () => {
    const toggle = () => throughCaddy(`biblio.${DOMAIN}`, "/toggle-health").body;
    const broken = expect.objectContaining({ message: "app failed", app: "biblio", error: expect.stringMatching(/healthy before the update .* is not since: answering HTTP 500/) });
    writeStateFile(platform, "reconciler/trial.env", `BIVOUAC_TRIAL_IMAGE=${RECONCILER_RUNNING}\nBIVOUAC_PREVIOUS_IMAGE=${RECONCILER_NEWER}\n`);
    expect(runOnce(platform).status).toBe(0);
    removeStateFile(platform, "reconciler/trial.env");
    const id = inspect<ContainerState>("bivouac-app-biblio").Id;
    expect(toggle()).toBe("true");
    const pass = runOnce(platform);
    expect(pass.status).toBe(1);
    expect(pass.logs).toContainEqual(broken);
    expect(inspect<ContainerState>("bivouac-app-biblio").Id).toBe(id);
    expect(toggle()).toBe("false");
    expect(runOnce(platform).status).toBe(0);
    removeStateFile(platform, "reconciler/update-check.json");
  });
});

describe("h. SSH keys for the host (D12)", () => {
  it("writes the list of ssh-keys.yml for the host's path unit, and follows its changes", () => {
    const list = readStateFile(platform, "ssh/authorized_keys");
    expect(list).toMatch(/^ssh-ed25519 \S+ .*\n$/);
    const [key] = (list ?? "").trim().split("\n");
    // Another well-formed ed25519 key: its type, then 32 bytes.
    const type = Buffer.from("ssh-ed25519");
    const blob = Buffer.concat([Buffer.from([0, 0, 0, type.length]), type, Buffer.from([0, 0, 0, 32]), Buffer.alloc(32, 7)]);
    const other = `ssh-ed25519 ${blob.toString("base64")} other@machine`;
    platform.commit({ "ssh-keys.yml": `keys:\n  - name: fixture\n    key: ${key}\n  - name: other\n    key: ${other}\n` }, "add a key");
    const pass = runOnce(platform);
    expect(pass.status).toBe(0);
    expect(changesOf(pass)).toEqual(["SSH keys"]);
    expect(readStateFile(platform, "ssh/authorized_keys")?.trim().split("\n")).toHaveLength(2);
  });

  it("reports a list the host refused, once its grace period is over, until the host applies it", () => {
    const hash = createHash("sha256").update(readStateFile(platform, "ssh/authorized_keys") ?? "").digest("hex");
    writeStateFile(platform, "ssh-status/applied", `refused ${hash}: update-ssh-keys did not accept the list\n`);
    // Past the grace period the host has to apply a new list.
    docker("run", "--rm", "--volume", `${platform.state}:/state`, "alpine:3.24", "touch", "-d", "2000-01-01 00:00:00", "/state/ssh/authorized_keys");
    const refused = runOnce(platform);
    expect(refused.status).toBe(1);
    expect(refused.logs).toContainEqual(expect.objectContaining({
      app: "(platform)",
      error: expect.stringMatching(/^the host refused the SSH keys of ssh-keys\.yml \(update-ssh-keys did not accept the list\)/),
    }));
    writeStateFile(platform, "ssh-status/applied", `applied ${hash}\n`);
    expect(runOnce(platform).status).toBe(0);
  });
});

describe("i. the nightly backup (D33)", () => {
  const RESTIC = PLATFORM_IMAGES.restic;
  const repository = () => `${platform.state}/restic-repo`;
  const backup = () => runOnce(platform, { args: ["--backup"], env: { BIVOUAC_BACKUP_REPOSITORY: repository() } });
  const restic = (...args: string[]) =>
    docker("run", "--rm", "--env", `RESTIC_PASSWORD=${RESTIC_PASSWORD}`, "--env", "RESTIC_REPOSITORY=/repo", "--volume", `${repository()}:/repo`, RESTIC, ...args);
  const startedAt = (name: string) => inspect<{ State: { StartedAt: string } }>(name).State.StartedAt;
  let listing = "";
  let biblioStartedBefore = "";

  beforeAll(() => {
    docker("run", "--rm", "--volume", "bivouac-app-recettes_uploads:/u", "alpine:3.24", "sh", "-c", "echo keep-this > /u/kept.txt");
    platform.commit({
      "platform.yml": `${platformYml(RECONCILER_RUNNING)}backup:\n  repository: s3:https://s3.example.invalid/some-bucket\n`,
      "apps/biblio.yml": `${BIBLIO}volumes: { data: /data/lite }\nbackup: { stop: true }\n`,
    }, "backups");
    runOnce(platform);
    biblioStartedBefore = startedAt("bivouac-app-biblio");
  });

  it("creates the repository and sends a snapshot", () => {
    const pass = backup();
    expect(pass.logs.map((line) => line.message)).toContain("backup done");
    expect(pass.status).toBe(0);
    listing = restic("ls", "latest");
  });

  it("holds a dump per database and the volumes", () => {
    expect(listing).toContain("/source/dumps/bivouac_pocket_id.dump");
    expect(listing).toContain("/source/dumps/recettes.dump");
    expect(listing).toContain("/source/volumes/bivouac-app-recettes_uploads/kept.txt");
  });

  it("holds no secret file", () => {
    expect(listing).not.toMatch(/credentials\.json|age\.key|superuser_password|static_api_key/);
  });

  it("restores a dump that Postgres can read, with Pocket ID's tables", () => {
    const contents = run("sh", ["-c", `docker run --rm --env RESTIC_PASSWORD=${RESTIC_PASSWORD} --env RESTIC_REPOSITORY=/repo --volume ${repository()}:/repo ${RESTIC} dump latest /source/dumps/bivouac_pocket_id.dump | docker run --rm --interactive --entrypoint pg_restore ${PLATFORM_IMAGES.postgres} --list`]);
    expect(contents.status).toBe(0);
    expect(contents.stdout).toMatch(/TABLE public users/);
  });

  it("stopped the app that asked for it, and started it again", () => {
    const after = inspect<ContainerState>("bivouac-app-biblio");
    expect(after.State.Running).toBe(true);
    expect(startedAt("bivouac-app-biblio")).not.toBe(biblioStartedBefore);
  });

  it("leaves no dump on the disk and no container behind", () => {
    expect(readStateFile(platform, "backup/dumps/recettes.dump")).toBeUndefined();
    expect(docker("ps", "--all", "--quiet", "--filter", "name=^bivouac-backup")).toBe("");
  });

  it("a second run reuses the repository, under the same host name", () => {
    expect(backup().status).toBe(0);
    const hosts = JSON.parse(restic("snapshots", "--json")) as { hostname: string }[];
    expect(hosts).toHaveLength(2);
    expect(new Set(hosts.map((entry) => entry.hostname))).toEqual(new Set(["bivouac"]));
  });

  it("the weekly clean-up removes what the policy does not keep, and the rest stays readable", () => {
    const pass = runOnce(platform, { args: ["--backup", "--maintenance"], env: { BIVOUAC_BACKUP_REPOSITORY: repository() } });
    expect(pass.logs.map((line) => line.message)).toContain("old backups cleaned up");
    expect(pass.status).toBe(0);
    // Three that day: restic keeps the newest, and the oldest while its history is short.
    expect(JSON.parse(restic("snapshots", "--json"))).toHaveLength(2);
    expect(restic("ls", "latest")).toContain("/source/dumps/bivouac_pocket_id.dump");
    expect(restic("check", "--read-data")).toContain("no errors were found");
  });

  it("restores the latest copy in a throwaway Postgres, and leaves nothing behind", () => {
    const volumesBefore = docker("volume", "ls", "--quiet", "--filter", "dangling=true");
    const pass = runOnce(platform, { args: ["--restore"], env: { BIVOUAC_BACKUP_REPOSITORY: repository() } });
    // The whole log on purpose: when this fails, it is the only trace of why.
    expect(JSON.stringify(pass.logs)).toContain("restore test passed");
    expect(pass.status).toBe(0);
    expect(docker("ps", "--all", "--quiet", "--filter", "name=^bivouac-restore-test")).toBe("");
    expect(readStateFile(platform, "backup/restore-test/source/dumps/recettes.dump")).toBeUndefined();
    expect(docker("volume", "ls", "--quiet", "--filter", "dangling=true")).toBe(volumesBefore);
  });

  it("does not leave anonymous volumes behind a backup", () => {
    const volumesBefore = docker("volume", "ls", "--quiet", "--filter", "dangling=true");
    expect(backup().status).toBe(0);
    expect(docker("volume", "ls", "--quiet", "--filter", "dangling=true")).toBe(volumesBefore);
  });

  it("a partial copy, once marked, is no longer taken for the latest good one", () => {
    const nightly = () => (JSON.parse(restic("snapshots", "--tag", "nightly", "--json")) as { id: string }[]).map((entry) => entry.id);
    const before = nightly();
    const newest = before.at(-1) ?? "";
    restic("tag", "--host", "bivouac", "--set", "incomplete", "latest");
    expect(nightly()).toHaveLength(before.length - 1);
    expect(nightly()).not.toContain(newest);
    restic("tag", "--host", "bivouac", "--set", "nightly", "latest");
  });

  it("fails the restore test when the latest copy lacks a database", () => {
    platform.commit({ "apps/nouvelle.yml": `name: nouvelle\nimage: ${TEST_APP_IMAGE}\nauth: public\ndatabase: {}\n` }, "a new app");
    const pass = runOnce(platform, { args: ["--restore"], env: { BIVOUAC_BACKUP_REPOSITORY: repository() } });
    expect(pass.status).toBe(1);
    expect(JSON.stringify(pass.logs)).toContain("no dump of nouvelle");
    platform.commit({ "apps/nouvelle.yml": null }, "remove it");
  });

  it("fails loudly when the destination is unusable, and the others are untouched", () => {
    const pass = runOnce(platform, { args: ["--backup"], env: { BIVOUAC_BACKUP_REPOSITORY: "/proc/nonexistent/repo" } });
    expect(pass.status).toBe(1);
    expect(JSON.parse(restic("snapshots", "--json")).length).toBeGreaterThanOrEqual(2);
  });
});

describe("j. an app cannot use its database against the superuser", () => {
  const owner = (sql: string) => psql("recettes", derive(platform.masterSecret, "db:recettes"), "recettes", sql);

  it("ignores a search_path set by the database's owner", () => {
    for (const sql of [
      "CREATE SCHEMA evil",
      "CREATE TABLE evil.pwned(who text)",
      "CREATE FUNCTION evil.mark() RETURNS name LANGUAGE sql AS $$ INSERT INTO evil.pwned SELECT current_user RETURNING who::name $$",
      "CREATE VIEW evil.pg_extension AS SELECT evil.mark() AS extname",
      "GRANT USAGE ON SCHEMA evil TO PUBLIC",
      "ALTER DATABASE recettes SET search_path = evil, pg_catalog",
    ]) expect(owner(sql).stderr).toBe("");
    platform.commit({ "apps/recettes.yml": RECETTES }, "keep the app with extensions");
    runOnce(platform);
    expect(owner("SELECT count(*) FROM evil.pwned").stdout.trim()).toBe("0");
  });
});

describe("k. restoring one app's data (runbook section 14)", () => {
  const RESTIC = PLATFORM_IMAGES.restic;
  const repository = () => `${platform.state}/restic-repo`;
  const env = () => ({ BIVOUAC_BACKUP_REPOSITORY: repository() });
  const restore = (...args: string[]) => runOnce(platform, { command: "restore-app", args, env: env() });
  const restic = (...args: string[]) =>
    docker("run", "--rm", "--env", `RESTIC_PASSWORD=${RESTIC_PASSWORD}`, "--env", "RESTIC_REPOSITORY=/repo", "--volume", `${repository()}:/repo`, RESTIC, ...args);
  const owner = (sql: string) => psql("recettes", derive(platform.masterSecret, "db:recettes"), "recettes", sql);
  const superuser = (database: string, sql: string) => psql("postgres", derive(platform.masterSecret, "postgres:superuser"), database, sql);
  // Qualified: section j left this database with a hostile search_path.
  const titles = () => {
    const result = owner("SELECT title FROM public.books ORDER BY title");
    return result.stdout.trim() || result.stderr.trim();
  };
  const inVolume = (volume: string, script: string) =>
    run("docker", ["run", "--rm", "--volume", `${volume}:/v`, "alpine:3.24", "sh", "-c", script]).stdout.trim();
  const uploads = (script: string) => inVolume("bivouac-app-recettes_uploads", script);
  const biblioData = (script: string) => inVolume("bivouac-app-biblio_data", script);
  const startedAt = (name: string) => inspect<{ State: { StartedAt: string } }>(name).State.StartedAt;
  const messages = (pass: PassOutput) => pass.logs.map((line) => line.message);
  const pocketIdUsers = () => superuser("bivouac_pocket_id", "SELECT count(*) FROM public.users").stdout.trim();
  let biblioStarted = "";
  let users = "";
  let safety = "";

  beforeAll(() => {
    expect(owner("CREATE TABLE public.books(title text); INSERT INTO public.books VALUES ('kept')").stderr).toBe("");
    uploads("echo v1 > /v/book.epub && chown 1000:1000 /v/book.epub");
    expect(runOnce(platform, { args: ["--backup"], env: env() }).status).toBe(0);
    // The accident, after the copy: a row and a file lost, others written since.
    owner("DELETE FROM public.books; INSERT INTO public.books VALUES ('written since')");
    uploads("rm /v/book.epub && echo since > /v/new.txt");
    biblioData("echo changed-after-the-copy > /v/other.txt");
    biblioStarted = startedAt("bivouac-app-biblio");
    users = pocketIdUsers();
  });

  it("without --yes, says what it would do and changes nothing", () => {
    const pass = restore("recettes");
    expect(pass.status).toBe(0);
    expect(messages(pass)).toEqual(expect.arrayContaining(["restore plan", "nothing changed: add --yes to restore"]));
    // What bivy restore reads to guide a person (D101).
    const plan = pass.logs.find((line) => line.message === "restore plan") as Record<string, unknown>;
    expect(plan).toMatchObject({ restores: { database: true }, interrupted: false });
    expect(plan.busy).toBeUndefined();
    expect(plan.databaseBytes).toBeGreaterThan(0);
    expect(plan.neededBytes).toBeGreaterThan(3 * (plan.databaseBytes as number));
    expect(plan.freeBytes).toBeGreaterThan(0);
    expect(Date.parse(plan.deployedAt as string)).toBeGreaterThan(0);
    expect(titles()).toBe("written since");
    expect(inspect<ContainerState>("bivouac-app-recettes").State.Running).toBe(true);
  });

  it("lists the copies", () => {
    const pass = restore("recettes", "--list");
    expect(pass.status).toBe(0);
    expect(pass.logs.filter((line) => line.message === "copy").length).toBeGreaterThan(0);
  });

  it("refuses while a backup holds the lock, and changes nothing", () => {
    writeStateFile(platform, "backup/lock.json", JSON.stringify({ job: "backup", startedAt: Date.now() }));
    const pass = restore("recettes", "--yes");
    removeStateFile(platform, "backup/lock.json");
    expect(pass.status).toBe(1);
    expect(JSON.stringify(pass.logs)).toContain("a backup is running");
    expect(titles()).toBe("written since");
  });

  it("brings the database and the volume back to the latest copy", () => {
    const pass = restore("recettes", "--yes");
    // The whole log on purpose: when this fails, it is the only trace of why.
    expect(JSON.stringify(pass.logs)).toContain("restore done");
    expect(pass.status).toBe(0);
    expect(titles()).toBe("kept");
    expect(uploads("cat /v/book.epub; stat -c %u:%g /v/book.epub; ls /v")).toBe("v1\n1000:1000\nbook.epub\nkept.txt");
    expect(inspect<ContainerState>("bivouac-app-recettes").State.Running).toBe(true);
    safety = String((pass.logs.find((line) => line.message === "safety copy sent") as { copy?: string } | undefined)?.copy ?? "");
    expect(safety).toMatch(/^[0-9a-f]{8}$/);
  });

  it("restores it owned by the app's role, closed to others, with its extensions", () => {
    expect(superuser("postgres", "SELECT pg_get_userbyid(datdba), has_database_privilege('public', 'recettes', 'CONNECT') FROM pg_database WHERE datname = 'recettes'").stdout.trim()).toBe("recettes|f");
    expect(owner("SELECT extname FROM pg_extension WHERE extname = 'postgis'").stdout.trim()).toBe("postgis");
  });

  it("keeps what was there: the replaced database, and a safety copy", () => {
    const previous = superuser("postgres", "SELECT datname FROM pg_database WHERE datname LIKE 'bivouac_r%_recettes'").stdout.trim();
    expect(previous).toMatch(/^bivouac_r\d{12}_recettes$/);
    expect(superuser(previous, "SELECT title FROM public.books").stdout.trim()).toBe("written since");
    const copies = JSON.parse(restic("snapshots", "--tag", "pre-restore", "--json")) as { short_id: string; tags: string[] }[];
    expect(copies.map((copy) => copy.short_id)).toContain(safety);
    expect(copies.find((copy) => copy.short_id === safety)?.tags).toContain("app:recettes");
    const listing = restic("ls", safety);
    expect(listing).toContain("/source/volumes/bivouac-app-recettes_uploads/new.txt");
    expect(listing).toContain("/source/dumps/recettes.dump");
    expect(listing).not.toContain("biblio");
  });

  it("leaves the other apps and Pocket ID alone", () => {
    expect(biblioData("cat /v/other.txt")).toBe("changed-after-the-copy");
    expect(startedAt("bivouac-app-biblio")).toBe(biblioStarted);
    expect(pocketIdUsers()).toBe(users);
  });

  it("leaves no container, file or lock behind", () => {
    expect(docker("ps", "--all", "--quiet", "--filter", "name=^bivouac-restore-app")).toBe("");
    expect(readStateFile(platform, "backup/lock.json")).toBeUndefined();
    expect(readStateFile(platform, "backup/restore-app/source/dumps/recettes.dump")).toBeUndefined();
  });

  it("can be undone with its safety copy", () => {
    const pass = restore("recettes", "--snapshot", safety, "--yes");
    expect(JSON.stringify(pass.logs)).toContain("restore done");
    expect(titles()).toBe("written since");
    expect(uploads("ls /v")).toBe("kept.txt\nnew.txt");
  });

  it("brings back a volume that disappeared, without touching the database", () => {
    docker("rm", "--force", "bivouac-app-recettes");
    docker("volume", "rm", "bivouac-app-recettes_uploads");
    expect(runOnce(platform).status).toBe(0);
    expect(uploads("ls /v")).toBe("");
    const pass = restore("recettes", "--only", "files", "--yes");
    expect(JSON.stringify(pass.logs)).toContain("restore done");
    expect(uploads("ls /v")).toBe("book.epub\nkept.txt");
    expect(titles()).toBe("written since");
  });

  it("a pass leaves an app being restored alone", () => {
    writeStateFile(platform, "backup/lock.json", JSON.stringify({ job: "restore", app: "recettes", startedAt: Date.now() }));
    docker("stop", "bivouac-app-recettes");
    const pass = runOnce(platform);
    removeStateFile(platform, "backup/lock.json");
    expect(pass.status).toBe(0);
    expect(inspect<ContainerState>("bivouac-app-recettes").State.Running).toBe(false);
    docker("start", "bivouac-app-recettes");
  });

  it("keeps an app whose restore was interrupted stopped and reported, then starts it once a restore completes", () => {
    // As a restore stopped halfway leaves it: the app stopped, and marked.
    docker("stop", "bivouac-app-recettes");
    writeStateFile(platform, "backup/restore-interrupted-recettes.json", JSON.stringify({ job: "restore", app: "recettes", startedAt: Date.now() }));
    const pass = runOnce(platform);
    expect(pass.status).toBe(1);
    expect(JSON.stringify(pass.logs)).toContain("a restore of its data was interrupted");
    expect(inspect<ContainerState>("bivouac-app-recettes").State.Running).toBe(false);
    const restored = restore("recettes", "--yes");
    expect(JSON.stringify(restored.logs)).toContain("restore done");
    expect(restored.status).toBe(0);
    expect(readStateFile(platform, "backup/restore-interrupted-recettes.json")).toBeUndefined();
    expect(inspect<ContainerState>("bivouac-app-recettes").State.Running).toBe(true);
    expect(runOnce(platform).status).toBe(0);
  });

  it("a restore of part of the data does not complete an interrupted one", () => {
    docker("stop", "bivouac-app-recettes");
    writeStateFile(platform, "backup/restore-interrupted-recettes.json", JSON.stringify({ job: "restore", app: "recettes", startedAt: Date.now() }));
    const partial = restore("recettes", "--only", "database", "--yes");
    expect(JSON.stringify(partial.logs)).toContain("stays stopped until a restore of all its data completes");
    expect(partial.status).toBe(0);
    expect(readStateFile(platform, "backup/restore-interrupted-recettes.json")).toBeDefined();
    expect(inspect<ContainerState>("bivouac-app-recettes").State.Running).toBe(false);
    expect(restore("recettes", "--yes").status).toBe(0);
    expect(readStateFile(platform, "backup/restore-interrupted-recettes.json")).toBeUndefined();
    expect(inspect<ContainerState>("bivouac-app-recettes").State.Running).toBe(true);
  });

  it("carries on to its end when the client that started it goes away (D101)", async () => {
    // bivy restore runs it with docker exec over SSH: a lost connection kills that client, never the restore.
    owner("DELETE FROM public.books; INSERT INTO public.books VALUES ('written since')");
    startIdleReconciler(platform, env());
    try {
      const client = spawn("docker", ["exec", "bivouac-reconciler", "node", "packages/reconciler/dist/main.js", "restore-app", "recettes", "--yes"], { stdio: ["ignore", "pipe", "pipe"] });
      await new Promise<void>((resolve, reject) => {
        let output = "";
        client.stdout.setEncoding("utf8").on("data", (chunk: string) => {
          output += chunk;
          if (output.includes("safety copy sent")) {
            client.kill("SIGKILL");
            resolve();
          }
        });
        client.on("close", () => reject(new Error(`the restore ended before its safety copy: ${output}`)));
      });
      const deadline = Date.now() + 180_000;
      // The lock is released just before the app is started again.
      const over = () => readStateFile(platform, "backup/lock.json") === undefined && inspect<ContainerState>("bivouac-app-recettes").State.Running;
      while (!over() && Date.now() < deadline) await new Promise((wait) => setTimeout(wait, 1000));
      expect(readStateFile(platform, "backup/lock.json")).toBeUndefined();
      expect(titles()).toBe("kept");
      expect(readStateFile(platform, "backup/restore-interrupted-recettes.json")).toBeUndefined();
      expect(inspect<ContainerState>("bivouac-app-recettes").State.Running).toBe(true);
    } finally {
      docker("rm", "--force", "bivouac-reconciler");
    }
  });
});

describe("k2. restoring Pocket ID's database (runbook section 22, D110)", () => {
  const RESTIC = PLATFORM_IMAGES.restic;
  const repository = () => `${platform.state}/restic-repo`;
  // A copy of a running Pocket ID says it still runs: the restored one waits
  // until that expires, under two minutes (D68). The server's own timeout covers it.
  const env = () => ({ BIVOUAC_BACKUP_REPOSITORY: repository(), BIVOUAC_HEALTH_TIMEOUT: "180" });
  const restore = (...args: string[]) => runOnce(platform, { command: "restore-pocket-id", args, env: env() });
  const restic = (...args: string[]) =>
    docker("run", "--rm", "--env", `RESTIC_PASSWORD=${RESTIC_PASSWORD}`, "--env", "RESTIC_REPOSITORY=/repo", "--volume", `${repository()}:/repo`, RESTIC, ...args);
  // Pocket ID's own role, as an update migrating its database would act.
  const pocketId = (sql: string) => psql("bivouac_pocket_id", derive(platform.masterSecret, "db:bivouac_pocket_id"), "bivouac_pocket_id", sql);
  const superuser = (database: string, sql: string) => psql("postgres", derive(platform.masterSecret, "postgres:superuser"), database, sql);
  const migratedSince = () => pocketId("SELECT count(*) FROM pg_catalog.pg_tables WHERE schemaname = 'public' AND tablename = 'migrated_since'").stdout.trim();
  const users = () => superuser("bivouac_pocket_id", "SELECT count(*) FROM public.users").stdout.trim();
  const state = (name: string) => inspect<{ State: ContainerState["State"] & { StartedAt: string } }>(name).State;
  const messages = (pass: PassOutput) => pass.logs.map((line) => line.message);
  let accounts = "";
  let recettesStarted = "";
  let safety = "";

  beforeAll(() => {
    expect(runOnce(platform, { args: ["--backup"], env: env() }).status).toBe(0);
    // What a new version leaves after the copy: its own migration.
    expect(pocketId("CREATE TABLE public.migrated_since(step int)").stderr).toBe("");
    accounts = users();
    recettesStarted = state("bivouac-app-recettes").StartedAt;
  });

  it("without --yes, says what it would do, with what Pocket ID runs, and changes nothing", () => {
    const pass = restore();
    expect(pass.status).toBe(0);
    expect(messages(pass)).toEqual(expect.arrayContaining(["restore plan", "nothing changed: add --yes to restore"]));
    const plan = pass.logs.find((line) => line.message === "restore plan") as Record<string, unknown>;
    expect(plan).toMatchObject({ app: "pocket-id", restores: { database: true, files: false }, interrupted: false, pocketId: "healthy", users: Number(accounts) });
    expect(String(plan.image)).toContain("pocket-id");
    expect(plan.databaseBytes).toBeGreaterThan(0);
    expect(migratedSince()).toBe("1");
    expect(state("bivouac-pocket-id").Running).toBe(true);
  });

  it("refuses --only: Pocket ID has only a database", () => {
    const pass = restore("--only", "files");
    expect(pass.status).toBe(1);
    expect(JSON.stringify(pass.logs)).toContain("Pocket ID has only a database");
  });

  it("a pass leaves Pocket ID stopped while it is restored, and the apps as they run", () => {
    writeStateFile(platform, "backup/lock.json", JSON.stringify({ job: "restore", app: "bivouac-pocket-id", startedAt: Date.now() }));
    docker("stop", "bivouac-pocket-id");
    const pass = runOnce(platform);
    removeStateFile(platform, "backup/lock.json");
    expect(pass.status).toBe(0);
    expect(state("bivouac-pocket-id").Running).toBe(false);
    expect(state("bivouac-app-recettes").StartedAt).toBe(recettesStarted);
  });

  it("an interrupted restore keeps Pocket ID stopped and reported, without touching the apps", () => {
    writeStateFile(platform, "backup/restore-interrupted-bivouac-pocket-id.json", JSON.stringify({ job: "restore", app: "bivouac-pocket-id", startedAt: Date.now() }));
    const pass = runOnce(platform);
    expect(pass.status).toBe(1);
    expect(JSON.stringify(pass.logs)).toContain("a restore of Pocket ID's database was interrupted");
    expect(state("bivouac-pocket-id").Running).toBe(false);
    expect(state("bivouac-app-recettes").Running).toBe(true);
    expect(throughCaddy(`recettes.${DOMAIN}`, "/api/health").status).toBe(200);
  });

  it("brings the database back to the latest copy, starts Pocket ID and completes the interrupted restore", () => {
    const pass = restore("--yes");
    // The whole log on purpose: when this fails, it is the only trace of why.
    expect(JSON.stringify(pass.logs)).toContain("restore done");
    expect(pass.status).toBe(0);
    expect(migratedSince()).toBe("0");
    expect(users()).toBe(accounts);
    expect(state("bivouac-pocket-id").Health?.Status).toBe("healthy");
    expect(readStateFile(platform, "backup/restore-interrupted-bivouac-pocket-id.json")).toBeUndefined();
    expect(readStateFile(platform, "backup/lock.json")).toBeUndefined();
    safety = String((pass.logs.find((line) => line.message === "safety copy sent") as { copy?: string } | undefined)?.copy ?? "");
    expect(safety).toMatch(/^[0-9a-f]{8}$/);
  });

  it("restores it owned by Pocket ID's role, closed to others, with its extensions", () => {
    expect(superuser("postgres", "SELECT pg_get_userbyid(datdba), has_database_privilege('public', 'bivouac_pocket_id', 'CONNECT') FROM pg_database WHERE datname = 'bivouac_pocket_id'").stdout.trim()).toBe("bivouac_pocket_id|f");
    expect(pocketId("SELECT extname FROM pg_extension WHERE extname IN ('citext', 'pgcrypto') ORDER BY extname").stdout.trim()).toBe("citext\npgcrypto");
  });

  it("keeps the replaced database and a safety copy, and the next pass applies cleanly", () => {
    const previous = superuser("postgres", "SELECT datname FROM pg_database WHERE datname LIKE 'bivouac_r%_bivouac_pocket_id'").stdout.trim();
    expect(previous).toMatch(/^bivouac_r\d{12}_bivouac_pocket_id$/);
    expect(superuser(previous, "SELECT count(*) FROM pg_catalog.pg_tables WHERE tablename = 'migrated_since'").stdout.trim()).toBe("1");
    const copies = JSON.parse(restic("snapshots", "--tag", "pre-restore", "--json")) as { short_id: string; tags: string[] }[];
    expect(copies.find((copy) => copy.short_id === safety)?.tags).toEqual(expect.arrayContaining(["pre-restore", "platform:pocket-id"]));
    const listing = restic("ls", safety);
    expect(listing).toContain("/source/dumps/bivouac_pocket_id.dump");
    expect(listing).not.toContain("recettes");
    // The apps' OIDC clients, checked through Pocket ID's API, still apply.
    expect(runOnce(platform).status).toBe(0);
    expect(docker("ps", "--all", "--quiet", "--filter", "name=^bivouac-restore-app")).toBe("");
  });

  it("can be undone with its safety copy", () => {
    const pass = restore("--snapshot", safety, "--yes");
    expect(JSON.stringify(pass.logs)).toContain("restore done");
    expect(migratedSince()).toBe("1");
    expect(state("bivouac-pocket-id").Health?.Status).toBe("healthy");
    expect(pocketId("DROP TABLE public.migrated_since").stderr).toBe("");
  });
});

describe("k3. upgrading Pocket ID: a copy before, and going back if it does not start (D115, part 5)", () => {
  const repository = () => `${platform.state}/restic-repo`;
  const restic = (...args: string[]) =>
    docker("run", "--rm", "--env", `RESTIC_PASSWORD=${RESTIC_PASSWORD}`, "--env", "RESTIC_REPOSITORY=/repo", "--volume", `${repository()}:/repo`, PLATFORM_IMAGES.restic, ...args);
  const superuser = (database: string, sql: string) => psql("postgres", derive(platform.masterSecret, "postgres:superuser"), database, sql).stdout.trim();
  const users = () => superuser("bivouac_pocket_id", "SELECT string_agg(id::text, ',' ORDER BY id) FROM public.users");
  const migrated = () => superuser("bivouac_pocket_id", "SELECT count(*) FROM pg_catalog.pg_tables WHERE tablename = 'migrated_by_new'");
  const pocketId = () => inspect<ContainerState & { Config: { Image: string } }>("bivouac-pocket-id");
  const preUpgrade = () => JSON.parse(restic("snapshots", "--tag", "pre-upgrade", "--json")) as { tags: string[]; short_id: string }[];
  const signIn = () => throughCaddy(`auth.${DOMAIN}`, "/.well-known/openid-configuration").status;
  const STATE = { image: "reconciler/image.env", trial: "reconciler/trial.env", refused: "reconciler/refused.env" };
  const onTrial = (image: string) => {
    // The image line only: platform.yml keeps its backup destination.
    const current = readFileSync(join(platform.repo, "platform.yml"), "utf8");
    platform.commit({ "platform.yml": current.replace(/^  image: .*bivouac-reconciler:.*$/m, `  image: ${image}`) }, "a version with another Pocket ID");
    writeStateFile(platform, STATE.trial, `BIVOUAC_TRIAL_IMAGE=${image}\nBIVOUAC_PREVIOUS_IMAGE=${RECONCILER_RUNNING}\n`);
  };
  const backToNormal = () => {
    onTrial(RECONCILER_RUNNING);
    for (const file of Object.values(STATE)) removeStateFile(platform, file);
  };
  let before = "";

  beforeAll(() => {
    before = users();
    expect(before).not.toBe("");
    expect(signIn()).toBe(200);
  });

  it("without a copy there is no upgrade: the old Pocket ID starts again and the version goes back", () => {
    onTrial(RECONCILER_BAD_POCKET_ID);
    const loop = runLoopUntilExit(platform, RECONCILER_BAD_POCKET_ID, { BIVOUAC_BACKUP_REPOSITORY: "/proc/nonexistent/repo" }, 240);
    expect(loop.status, JSON.stringify(loop.logs)).toBe(0);
    expect(readStateFile(platform, STATE.refused)).toMatch(/BIVOUAC_REFUSED_REASON=Pocket ID was not upgraded: no copy of its database/);
    expect(readStateFile(platform, STATE.image)).toBe(`BIVOUAC_RECONCILER_IMAGE=${RECONCILER_RUNNING}\n`);
    expect(pocketId().Config.Image).toBe(PLATFORM_IMAGES.pocketId);
    expect(pocketId().State.Running).toBe(true);
    expect(migrated()).toBe("0");
    expect(readStateFile(platform, "caddy/Caddyfile")).not.toContain("Back in a few minutes");
    backToNormal();
    expect(runOnce(platform).status).toBe(0);
    expect(signIn()).toBe(200);
  });

  it("a Caddy that does not start in the same jump: found before Pocket ID is touched", () => {
    const { Id, State } = pocketId() as ContainerState & { State: { StartedAt?: string } };
    onTrial(RECONCILER_BAD_BOTH);
    const loop = runLoopUntilExit(platform, RECONCILER_BAD_BOTH, { BIVOUAC_BACKUP_REPOSITORY: repository(), BIVOUAC_HEALTH_TIMEOUT: "20" }, 240);
    expect(loop.status, JSON.stringify(loop.logs)).toBe(0);
    expect(readStateFile(platform, STATE.refused)).toMatch(/bivouac-caddy/);
    expect(pocketId().Id).toBe(Id);
    expect((pocketId() as { State: { StartedAt?: string } }).State.StartedAt).toBe(State.StartedAt);
    backToNormal();
    expect(runOnce(platform).status).toBe(0);
    expect(signIn()).toBe(200);
  });

  it("a new Pocket ID that never starts: the door closes, the copy comes back, then the previous version", () => {
    onTrial(RECONCILER_BAD_POCKET_ID);
    startLoop(platform, RECONCILER_BAD_POCKET_ID, { BIVOUAC_BACKUP_REPOSITORY: repository(), BIVOUAC_HEALTH_TIMEOUT: "20" });
    const deadline = Date.now() + 120_000;
    while (migrated() !== "1" && Date.now() < deadline) run("sleep", ["1"]);
    expect(migrated()).toBe("1");
    const door = throughCaddy(`auth.${DOMAIN}`, "/login", "GET", [], true);
    expect(door.status).toBe(503);
    expect(door.body).toMatch(/retry-after: 120/i);
    expect(door.body).toContain("Back in a few minutes");
    expect(throughCaddy(`recettes.${DOMAIN}`, "/api/health").status).toBe(200);

    const loop = waitLoop(240);
    expect(loop.status, JSON.stringify(loop.logs)).toBe(0);
    expect(loop.logs.map((line) => line.message)).toEqual(expect.arrayContaining(["pocket id copied", "pocket id's copy put back", "new reconciler version failed its first pass: going back"]));
    expect(migrated()).toBe("0");
    expect(users()).toBe(before);
    expect(readStateFile(platform, "backup/restore-interrupted-bivouac-pocket-id.json")).toBeUndefined();
    expect(readStateFile(platform, STATE.image)).toBe(`BIVOUAC_RECONCILER_IMAGE=${RECONCILER_RUNNING}\n`);

    // The previous version, as systemd starts it: its Pocket ID, the door, and why.
    const back = runOnce(platform);
    expect(back.logs).toContainEqual(expect.objectContaining({ message: "a new reconciler version failed its trial: rolled back", reason: expect.stringMatching(/the new Pocket ID did not start, and its database was put back/) }));
    expect(pocketId().Config.Image).toBe(PLATFORM_IMAGES.pocketId);
    expect(pocketId().State.Health?.Status).toBe("healthy");
    expect(signIn()).toBe(200);
    expect(preUpgrade().at(-1)?.tags).toEqual(expect.arrayContaining(["pre-upgrade", "platform:pocket-id"]));
    backToNormal();
    expect(runOnce(platform).status).toBe(0);
  });

  it("cut short while putting the copy back, it carries on at the next start", () => {
    // As a power cut leaves it: the new image's database, the dump, the record and the marker.
    onTrial(RECONCILER_BAD_POCKET_ID);
    startLoop(platform, RECONCILER_BAD_POCKET_ID, { BIVOUAC_BACKUP_REPOSITORY: repository(), BIVOUAC_HEALTH_TIMEOUT: "20" });
    const deadline = Date.now() + 120_000;
    while (migrated() !== "1" && Date.now() < deadline) run("sleep", ["1"]);
    docker("kill", "bivouac-reconciler");
    run("docker", ["rm", "--force", "bivouac-reconciler"]);
    const record = JSON.parse(readStateFile(platform, "pocket-id/upgrade.json") ?? "{}") as { step: string };
    expect(record.step).toBe("started");
    writeStateFile(platform, "pocket-id/upgrade.json", JSON.stringify({ ...record, step: "restoring", reason: "still unhealthy" }));
    writeStateFile(platform, "backup/restore-interrupted-bivouac-pocket-id.json", JSON.stringify({ job: "restore", app: "bivouac-pocket-id", startedAt: 1 }));
    // Another version holds Pocket ID stopped rather than start its own on that database.
    docker("stop", "bivouac-pocket-id");
    backToNormal();
    const other = runOnce(platform);
    expect(JSON.stringify(other.logs)).toContain("a restore of Pocket ID's database was interrupted");
    expect(pocketId().State.Running).toBe(false);

    onTrial(RECONCILER_BAD_POCKET_ID);
    const loop = runLoopUntilExit(platform, RECONCILER_BAD_POCKET_ID, { BIVOUAC_BACKUP_REPOSITORY: repository() }, 240);
    expect(loop.status, JSON.stringify(loop.logs)).toBe(0);
    expect(migrated()).toBe("0");
    expect(users()).toBe(before);
    backToNormal();
    expect(runOnce(platform).status).toBe(0);
    expect(signIn()).toBe(200);
  });

  it("a new Pocket ID that works: copied, upgraded, the door open again, in one pass", () => {
    const copies = preUpgrade().length;
    onTrial(RECONCILER_NEW_POCKET_ID);
    const pass = runOnce(platform, { image: RECONCILER_NEW_POCKET_ID, env: { BIVOUAC_BACKUP_REPOSITORY: repository() } });
    expect(pass.status, JSON.stringify(pass.logs)).toBe(0);
    expect(pass.logs).toContainEqual(expect.objectContaining({ message: "pocket id upgraded" }));
    expect(pocketId().Config.Image).toBe(NEW_POCKET_ID);
    expect(users()).toBe(before);
    expect(signIn()).toBe(200);
    expect(preUpgrade()).toHaveLength(copies + 1);
    // The dump does not stay on the disk, and a second pass has nothing to do.
    expect(readStateFile(platform, "pocket-id/pre-upgrade/bivouac_pocket_id.dump")).toBeUndefined();
    expect(changesOf(runOnce(platform, { image: RECONCILER_NEW_POCKET_ID }))).toEqual([]);
  });

  it("going back by hand afterwards: the earlier version, then the copy from before the upgrade", () => {
    backToNormal();
    expect(runOnce(platform).status).toBe(0);
    expect(pocketId().Config.Image).toBe(PLATFORM_IMAGES.pocketId);
    const restored = runOnce(platform, { command: "restore-pocket-id", args: ["--pre-upgrade", "--yes"], env: { BIVOUAC_BACKUP_REPOSITORY: repository() } });
    expect(restored.status, JSON.stringify(restored.logs)).toBe(0);
    expect(restored.logs).toContainEqual(expect.objectContaining({ message: "restore plan", copy: preUpgrade().at(-1)?.short_id }));
    expect(users()).toBe(before);
    expect(docker("ps", "--all", "--quiet", "--filter", "name=^bivouac-upgrade")).toBe("");
  });
});

describe("k4. a known database that disappeared (D115, part 12)", () => {
  const repository = () => `${platform.state}/restic-repo`;
  const superuser = (database: string, sql: string) => psql("postgres", derive(platform.masterSecret, "postgres:superuser"), database, sql);
  const exists = (database: string) => superuser("postgres", `SELECT count(*) FROM pg_database WHERE datname = '${database}'`).stdout.trim();
  const titles = () => superuser("recettes", "SELECT string_agg(title, ',') FROM public.books").stdout.trim();

  it("is not created again empty: the app stops, the others go on, and a restore brings it back", () => {
    const kept = titles();
    expect(kept).not.toBe("");
    const env = { BIVOUAC_BACKUP_REPOSITORY: repository() };
    expect(runOnce(platform, { args: ["--backup"], env }).status).toBe(0);
    expect(superuser("postgres", "DROP DATABASE recettes WITH (FORCE)").stderr).toBe("");

    const pass = runOnce(platform);
    expect(pass.status).toBe(1);
    expect(pass.logs).toContainEqual(expect.objectContaining({ message: "app failed", app: "recettes", error: expect.stringMatching(/not created again empty.*bivy restore recettes/) }));
    expect(exists("recettes")).toBe("0");
    expect(run("docker", ["inspect", "bivouac-app-recettes"]).status).not.toBe(0);
    expect(throughCaddy(`biblio.${DOMAIN}`, "/api/health").status).toBe(200);
    expect(throughCaddy(`recettes.${DOMAIN}`, "/api/health").status).not.toBe(200);

    const restored = runOnce(platform, { command: "restore-app", args: ["recettes", "--yes"], env });
    expect(restored.status, JSON.stringify(restored.logs)).toBe(0);
    expect(titles()).toBe(kept);
    expect(runOnce(platform).status).toBe(0);
    expect(throughCaddy(`recettes.${DOMAIN}`, "/api/health").status).toBe(200);
  });

  it("the same for Pocket ID: the pass stops there, and nobody finds an empty sign-in", () => {
    // As above: the copy of a running Pocket ID takes up to two minutes to start (D68).
    const env = { BIVOUAC_BACKUP_REPOSITORY: repository(), BIVOUAC_HEALTH_TIMEOUT: "180" };
    const users = superuser("bivouac_pocket_id", "SELECT count(*) FROM public.users").stdout.trim();
    docker("stop", "bivouac-pocket-id");
    expect(superuser("postgres", "DROP DATABASE bivouac_pocket_id WITH (FORCE)").stderr).toBe("");
    const pass = runOnce(platform);
    expect(pass.status).toBe(1);
    expect(pass.logs).toContainEqual(expect.objectContaining({ message: "pass failed", error: expect.stringContaining("bivy restore pocket-id") }));
    expect(exists("bivouac_pocket_id")).toBe("0");
    const restored = runOnce(platform, { command: "restore-pocket-id", args: ["--yes"], env });
    expect(restored.status, JSON.stringify(restored.logs)).toBe(0);
    expect(superuser("bivouac_pocket_id", "SELECT count(*) FROM public.users").stdout.trim()).toBe(users);
    expect(runOnce(platform).status).toBe(0);
  });
});

describe("z. turning an app's MCP off (D85)", () => {
  it("removes Claude's client and its API, and the app's MCP_RESOURCE", () => {
    platform.commit({ "apps/recettes.yml": RECETTES.replace("mcp: true\n", "") }, "recettes without MCP");
    const pass = runOnce(platform);
    expect(pass.status).toBe(0);
    expect(changesOf(pass)).toEqual(expect.arrayContaining(["OIDC client recettes-mcp removed", `API https://recettes.${DOMAIN}/mcp removed`]));
    expect(pocketIdApi(platform, "GET", "/api/oidc/clients/recettes-mcp").status).toBe(404);
    expect(inspect<ContainerState>("bivouac-app-recettes").Config.Env.some((line) => line.startsWith("MCP_RESOURCE="))).toBe(false);
    expect(pocketIdApi(platform, "GET", "/api/oidc/clients/recettes").status).toBe(200);
  });
});

describe("m. the status page and the reconciler's internal API (D8)", () => {
  let token: string;
  // Added to platform.yml as the earlier steps left it (its backup destination included), then taken out.
  let previous: string;

  beforeAll(() => {
    token = derive(platform.masterSecret, "api:status");
    previous = readFileSync(join(platform.repo, "platform.yml"), "utf8");
    platform.commit({ "platform.yml": `${previous}status:\n  image: ${STATUS_IMAGE}\n  groups: [admins]\n` }, "status page");
    // A reconciler that keeps running, as on the server: the API lives in its
    // loop, and so does the backup bivy backup asks for.
    startReconciler(platform, "", { BIVOUAC_BACKUP_REPOSITORY: `${platform.state}/restic-repo` });
    const deadline = Date.now() + 180_000;
    while (Date.now() < deadline && !docker("logs", "bivouac-reconciler").includes('"message":"pass ')) {
      run("sleep", ["2"]);
    }
  }, 200_000);

  afterAll(() => {
    run("docker", ["rm", "--force", "bivouac-reconciler", "bivouac-app-status"]);
    platform.commit({ "platform.yml": previous }, "no status page");
  });

  it("runs the status page on the internal network only, with its own client and route", () => {
    const status = inspect<ContainerState>("bivouac-app-status");
    expect(status.State.Running).toBe(true);
    expect(Object.keys(status.NetworkSettings.Networks)).toEqual(["bivouac-internal"]);
    expect(status.Config.Env).toContain(`BIVOUAC_API_TOKEN=${token}`);
    expect(status.Config.Env).toContain("BIVOUAC_API_URL=http://bivouac-reconciler:8080");
    expect(status.Config.Env).toContain("BIVOUAC_STATUS_GROUPS=admins");
    const client = pocketIdApi(platform, "GET", "/api/oidc/clients/status").body as { allowedUserGroups: { name: string }[] };
    expect(client.allowedUserGroups.map((group) => group.name)).toEqual(["admins"]);
    expect(throughCaddy(`status.${DOMAIN}`, "/api/health").status).toBe(200);
  });

  it("backs up now when asked, and follows it to its end, the restore test included (bivy backup, D104)", () => {
    // The latest nightly copy. Not a count: on this platform the weekly
    // clean-up has never run, so it runs after this backup, as at night.
    const latest = () => (JSON.parse(docker("run", "--rm", "--env", `RESTIC_PASSWORD=${RESTIC_PASSWORD}`, "--env", "RESTIC_REPOSITORY=/repo",
      "--volume", `${platform.state}/restic-repo:/repo`, PLATFORM_IMAGES.restic, "snapshots", "--tag", "nightly", "--json")) as { time: string }[])
      .map((entry) => Date.parse(entry.time)).sort().at(-1) ?? 0;
    const askedAt = Date.now();
    const asked = run("docker", ["exec", "bivouac-reconciler", "node", "packages/reconciler/dist/main.js", "backup-now", "--restore-test"]);
    const messages = asked.stdout.split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line) as { message: string; restore?: string });
    expect(messages.map((line) => line.message)).toEqual(["starting", "backup requested", "backup starting", "backup done"]);
    expect(messages.at(-1)?.restore).toBe("passed");
    expect(asked.status).toBe(0);
    expect(latest()).toBeGreaterThan(askedAt - 5000);
    expect(JSON.parse(readStateFile(platform, "backup/request.json") ?? "{}")).toMatchObject({ status: "done", restore: "passed" });
  }, 600_000);

  it("gives bivy status what the status page shows, beside the running reconciler (D104)", () => {
    const answer = run("docker", ["exec", "bivouac-reconciler", "node", "packages/reconciler/dist/main.js", "status"]);
    expect(answer.status).toBe(0);
    const state = JSON.parse(answer.stdout.trim().split("\n").at(-1) ?? "{}") as { lastPass: { status: string }; containers: { name: string }[]; backup: { request: { status: string } }; reconciler: { startedAt: string } };
    expect(state.lastPass.status).toMatch(/applied|unchanged/);
    expect(state.containers.map((entry) => entry.name)).toEqual(expect.arrayContaining(["bivouac-postgres", "bivouac-reconciler"]));
    expect(state.backup.request.status).toBe("done");
    expect(state.reconciler.startedAt).toBeTruthy();
    expect(answer.stdout).not.toContain(platform.masterSecret);
  });

  it("refuses an unknown command rather than starting a second reconciler", () => {
    const answer = run("docker", ["exec", "bivouac-reconciler", "node", "packages/reconciler/dist/main.js", "no-such-command"]);
    expect(answer.status).toBe(2);
    expect(answer.stdout).toContain('"message":"unknown command"');
  });

  it("answers the status page, with its token", () => {
    expect(throughCaddy(`status.${DOMAIN}`, "/probe-api").body).toBe("200");
    const state = callApi("bivouac-internal", "GET", "/v1/state", token);
    expect(state.status).toBe(200);
    const body = JSON.parse(state.body) as { containers: { name: string }[]; lastPass: { status: string } };
    expect(body.containers.map((entry) => entry.name)).toEqual(expect.arrayContaining(["bivouac-postgres", "bivouac-app-recettes", "bivouac-reconciler"]));
    expect(body.lastPass.status).toMatch(/applied|unchanged/);
    expect(state.body).not.toContain(platform.masterSecret);
    expect(state.body).not.toContain(MAIL_PASSWORD);
  });

  it("refuses a request without the token, and closes any connection from the apps' network", () => {
    expect(callApi("bivouac-internal", "GET", "/v1/state").status).toBe(401);
    expect(callApi("bivouac-internal", "GET", "/v1/state", "x".repeat(64)).status).toBe(401);
    // Closed before a byte is read: curl gets no answer at all (code 000).
    expect(callApi("bivouac", "GET", "/v1/state", token).status).toBe(0);
  });

  it("shows the logs of the platform's containers only", () => {
    const logs = callApi("bivouac-internal", "GET", "/v1/logs/bivouac-reconciler?lines=5", token);
    expect(logs.status).toBe(200);
    expect(logs.body.trim().split("\n").length).toBeLessThanOrEqual(5);
    expect(callApi("bivouac-internal", "GET", "/v1/logs/bivouac-test-elsewhere", token).status).toBe(404);
    // Postgres can write a failed statement, a role's password included, to its logs.
    expect(callApi("bivouac-internal", "GET", "/v1/logs/bivouac-postgres", token).status).toBe(404);
  });

  it("syncs on demand, at most once every 10 seconds (D3)", () => {
    const first = callApi("bivouac-internal", "POST", "/v1/sync", token);
    expect(first.status).toBe(202);
    expect(callApi("bivouac-internal", "POST", "/v1/sync", token).status).toBe(429);
  });
});

describe("l. rebuilding the platform from a copy, in test mode (D91)", () => {
  const owner = (sql: string) => psql("recettes", derive(platform.masterSecret, "db:recettes"), "recettes", sql);
  const superuser = (database: string, sql: string) => psql("postgres", derive(platform.masterSecret, "postgres:superuser"), database, sql);
  const titles = () => owner("SELECT title FROM public.books ORDER BY title").stdout.trim();
  const uploads = () => run("docker", ["run", "--rm", "--volume", "bivouac-app-recettes_uploads:/v", "alpine:3.24", "sh", "-c", "ls /v; stat -c %u:%g /v/book.epub"]).stdout.trim();
  const pocketIdUsers = () => superuser("bivouac_pocket_id", "SELECT count(*) FROM public.users").stdout.trim();
  const running = () => docker("ps", "--format", "{{.Names}}", "--filter", "label=bivouac.managed=true").split("\n").filter(Boolean).sort();
  const messages = (pass: PassOutput) => pass.logs.map((line) => line.message);
  let rebuilt: Platform;
  let env: Record<string, string>;
  /** Every file of the repository with its hash: a rebuild must not change one byte. */
  const repositoryListing = () =>
    docker("run", "--rm", "--volume", `${rebuilt.state}/restic-repo:/repo:ro`, "alpine:3.24", "sh", "-c", "cd /repo && find . -type f | sort | xargs sha256sum");
  const before = { titles: "", uploads: "", users: "" };
  let listing = "";

  beforeAll(() => {
    const repository = `${platform.state}/restic-repo`;
    const backup = runOnce(platform, { args: ["--backup"], env: { BIVOUAC_BACKUP_REPOSITORY: repository } });
    expect(backup.status, JSON.stringify(backup.logs.slice(-3))).toBe(0);
    before.titles = titles();
    before.uploads = uploads();
    before.users = pocketIdUsers();
    expect(before.titles).not.toBe("");

    // A new server: nothing left of the old one but the repository.
    const refused = runOnce(platform, { command: "restore-platform", args: ["--yes"], env: { BIVOUAC_BACKUP_REPOSITORY: repository } });
    expect(refused.status).toBe(1);
    expect(JSON.stringify(refused.logs)).toContain("not being rebuilt");
    destroyPlatform();
    const state = realpathSync(mkdtempSync(join(tmpdir(), "bivouac-e2e-rebuilt-")));
    docker("run", "--rm", "--volume", `${platform.state}:/old:ro`, "--volume", `${state}:/new`, "alpine:3.24", "cp", "-a", "/old/restic-repo", "/new/restic-repo");
    rebuilt = { ...platform, state };
    writeStateFile(rebuilt, "marker/rebuild.json", '{"mode":"test"}');
    env = { BIVOUAC_REBUILD_MARKER: `${state}/marker/rebuild.json`, BIVOUAC_BACKUP_REPOSITORY: `${state}/restic-repo` };
    listing = repositoryListing();
  });

  it("starts only Postgres until the data is back", () => {
    const pass = runOnce(rebuilt, { env });
    expect(pass.status).toBe(0);
    expect(running()).toEqual(["bivouac-postgres"]);
  });

  it("without --yes, says what it would restore and changes nothing", () => {
    const pass = runOnce(rebuilt, { command: "restore-platform", env });
    expect(pass.status).toBe(0);
    expect(messages(pass)).toEqual(expect.arrayContaining(["rebuild plan", "nothing changed: add --yes to restore"]));
    expect(superuser("postgres", "SELECT count(*) FROM pg_database WHERE datname = 'recettes'").stdout.trim()).toBe("0");
  });

  it("restores every database as its own role, and the volumes", () => {
    const pass = runOnce(rebuilt, { command: "restore-platform", args: ["--yes"], env });
    expect(JSON.stringify(pass.logs)).toContain("platform restored");
    expect(pass.status).toBe(0);
    expect(titles()).toBe(before.titles);
    expect(pocketIdUsers()).toBe(before.users);
    expect(superuser("postgres", "SELECT pg_get_userbyid(datdba), has_database_privilege('public', 'recettes', 'CONNECT') FROM pg_database WHERE datname = 'recettes'").stdout.trim()).toBe("recettes|f");
    expect(superuser("recettes", "SELECT pg_get_userbyid(relowner) FROM pg_class WHERE relname = 'books'").stdout.trim()).toBe("recettes");
    expect(uploads()).toBe(before.uploads);
  });

  it("then starts Pocket ID and the apps on their data, with the same secrets", () => {
    let pass = runOnce(rebuilt, { env });
    // Pocket ID may first refuse to start on a copy of a running instance (D68).
    for (let attempt = 0; attempt < 3 && pass.status !== 0; attempt++) pass = runOnce(rebuilt, { env });
    expect(JSON.stringify(pass.logs)).not.toContain("app failed");
    expect(pass.status).toBe(0);
    expect(running()).toEqual(expect.arrayContaining(["bivouac-pocket-id", "bivouac-caddy", "bivouac-app-recettes", "bivouac-app-biblio"]));
    expect(tokenAnswer("recettes", derive(platform.masterSecret, "oidc:recettes"))).toBe("invalid_grant");
    expect(titles()).toBe(before.titles);
  });

  it("never backs up, alerts or sends mail on a test server", () => {
    const pass = runOnce(rebuilt, { args: ["--backup"], env });
    expect(pass.status).toBe(1);
    expect(JSON.stringify(pass.logs)).toContain("nothing to back up");
    expect(readStateFile(rebuilt, "secrets/alerts/credentials.json")).toBeUndefined();
    expect(inspect<ContainerState>("bivouac-pocket-id").Config.Env.some((line) => line.startsWith("SMTP_"))).toBe(false);
    expect(readStateFile(rebuilt, "caddy/Caddyfile")).toContain("local_certs");
    // restore-app would first send a safety copy to the repository.
    const restoreApp = runOnce(rebuilt, { command: "restore-app", args: ["recettes", "--yes"], env });
    expect(restoreApp.status).toBe(1);
    expect(JSON.stringify(restoreApp.logs)).toContain("rebuild test server");
  });

  it("refuses to restore a second time over the restored data", () => {
    const pass = runOnce(rebuilt, { command: "restore-platform", args: ["--yes"], env });
    expect(pass.status).toBe(1);
    expect(JSON.stringify(pass.logs)).toContain("already restored");
  });

  it("left the repository exactly as it was, and no container behind", () => {
    expect(repositoryListing()).toBe(listing);
    expect(docker("ps", "--all", "--format", "{{.Names}}", "--filter", "name=bivouac-rebuild")).toBe("");
  });
});
