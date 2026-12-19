# Decision log

Why Bivouac is built the way it is: one entry per decision, with its context, the choice, the alternatives rejected and the risks accepted. An entry states what holds **today**; when a decision changed, its **History** line says what it was and when it changed. How things work in detail is in the code, the [runbook](runbook.md) and the [adapter contracts](adapters.md). Entries were condensed on 20 November 2026: the longer versions, with the full verification notes, rehearsal logs and review findings, are in Git history (`git show 014143f:docs/decisions.md`).

"Verified" means a source was checked at decision time; "from memory" means it was not.

## Index

Status: **current** unless marked. *Deferred*: recorded, not built. *Not built*: decided, waiting for a need.

| | Decision | |
|---|---|---|
| D1 | Public monorepo, private instance repo | |
| D2 | Reconciler polls Git every minute | |
| D3 | `POST /sync` for an immediate pass | |
| D4 | Brief and log public, operations log private | |
| D5 | App repo opens a deployment PR | see D86, D88, D92, D109 |
| D6 | Node LTS everywhere | |
| D7 | No secret in Ignition, metadata service blocked | |
| D8 | Docker socket in the reconciler only | |
| D9 | Weekly restore test, rebuild test before prod | |
| D10 | Four auth modes | `forward` not built |
| D11 | A dedicated SSH key for Claude | |
| D12 | One SSH key per machine, listed in Git | |
| D13 | `*.apps.example.org` | |
| D14 | Secrets derived from a master secret | |
| D15 | Pocket ID's `/setup` refused for good | |
| D16 | restic over S3 to B2 | |
| D17 | Private app images, classic `read:packages` PAT | |
| D18 | Removing an app archives, never deletes | not built |
| D19 | Framework-agnostic app contract | |
| D20 | `backup: { stop: true }` | |
| D21 | Failed image marked; additive migrations | rollback not built |
| D22 | Static sites served by Caddy | dropped |
| D23 | One Nuxt app template | |
| D24 | Existing CX23 reinstalled in place | |
| D25 | x86, not Arm | |
| D26 | IPv4 required, IPv6 on top | |
| D27 | Pocket ID trusts only Caddy's address | |
| D28 | No Komodo or doco-cd | |
| D29 | Postgres majors by dump and restore | |
| D30 | Read-only deploy key | |
| D31 | `bivy` talks to official APIs directly | |
| D32 | Platform MCP over SSH | rejected, see D104 |
| D33 | The reconciler schedules backups | |
| D34 | Reserved app names | |
| D35 | CI never decrypts secrets | |
| D36 | The `bivouac-deploy` token | |
| D37 | No email login code | |
| D38 | Lost machine; secrets shown once | `bivy machine add` not built |
| D39 | `bivy rebuild --test` | |
| D40 | `auth.` and `gate.` hostnames | |
| D41 | Public repo in English | |
| D42 | Resource usage with 30 days of history | history dropped |
| D43 | No permanent dev or staging instance | |
| D44 | "Rare, guided, never silent"; build in layers | |
| D45 | Alerts: Pushover and healthchecks.io | |
| D46 | MIT license | |
| D47 | npm workspaces, strict TypeScript, Zod, Vitest | |
| D48 | Instance repo validation rules | |
| D49 | OVH keys limited to one zone | |
| D50 | Reconciler published as exact versions | see D60, D61 |
| D51 | `postgis/postgis:18-3.7`, no pgvector | |
| D52 | Pocket ID settings and API facts | |
| D53 | Generated Caddyfile | |
| D54 | Reconciler pass rules | |
| D55 | Containers through the Docker API | |
| D56 | Two networks, hardened containers and Postgres | |
| D57 | Platform secrets file | |
| D58 | OIDC callback convention | |
| D59 | Miniature platform and end-to-end tests | |
| D60 | Reconciler version and repo address in `platform.yml` | |
| D61 | Reconciler self-update, digest, automatic fallback | extended by D109 |
| D62 | Metadata block: our own nftables table | |
| D63 | SSH key sync through a host script | |
| D64 | Who can write to the instance repo | accepted risk |
| D65 | Making the Flatcar snapshot | |
| D66 | Deploy key generated on the server | |
| D67 | IPv6 on Flatcar; no `AAAA` record | |
| D68 | Pocket ID's minute of failure after a restart | accepted |
| D69 | Publishing the wildcard before the first admin | |
| D70 | Pocket ID mails through the OVH mailbox | relay for apps open |
| D71 | Personal details out of the public repo | |
| D72 | S3-ready apps, no S3 server | |
| D73 | Backups at B2, a key that cannot delete | |
| D74 | How the nightly backup runs | |
| D75 | Retention and the weekly restore test | |
| D76 | Alerts as built | |
| D77 | Superuser sessions ignore database settings | |
| D78 | `gh` on the owner's Mac, for Claude | |
| D79 | The Nuxt app template | |
| D80 | Shared layers by exact commit | revised by D81; to be replaced by D116 |
| D81 | Dormant apps: Renovate for the layers only | |
| D82 | Alerts tried for real; normal priority | |
| D83 | Apps checked on the Mac (`dev:local`) | |
| D84 | Web Push without a relay | *deferred* |
| D85 | App MCPs signed in through Pocket ID | |
| D86 | Deployment PRs merge by themselves | |
| D87 | App tests in Playwright's image | |
| D88 | No deployment token where others can push | narrowed by D92 |
| D89 | Real data: the interim phase | |
| D90 | Restoring one app (`restore-app`) | |
| D91 | `bivy rebuild` and `bivy rebuild --test` | |
| D92 | A trusted organization gets automatic deployments | |
| D93 | The CLI as a readable showcase | |
| D94 | Rule 6 review of the whole base | two items open |
| D95 | The interim phase stays | |
| D96 | Status page and internal API | |
| D97 | `local` apps and an app's own secrets | |
| D98 | The "new app" skill as a plugin | |
| D99 | `bivy init` and `bivy configure` | `init` proven 22 Nov. 2026; `configure` never run for real |
| D100 | Visual identity | |
| D101 | `bivy restore <app>` | |
| D102 | A Pocket ID sign-in lasts 30 days | |
| D103 | Apps installable on a phone, with a theme choice | |
| D104 | Claude works through `bivy`; a gap becomes a command | replaces D32 |
| D105 | `bivy status` and `bivy backup` | |
| D106 | `bivy pin reconciler\|status <commit>` | |
| D107 | `bivy login-link`: an admin's way back in | |
| D108 | `bivy secret set`: one platform secret changed | |
| D109 | Base images updated once a month by Renovate; rollback on a broken Caddy or Postgres | |
| D110 | `bivy restore pocket-id`: Pocket ID's database back to a nightly copy | |
| D111 | The `bivy` user guide: Starlight on GitHub Pages | started: site set up, every command page, overview with a diagram |
| D112 | `bivy` picks the SSH key from `~/.ssh` and remembers it | |
| D113 | `bivy init` and `bivy configure images` set the token that pulls app images | |
| D114 | `bivy` on npm: one version for `cli` and `core`, published by a tag | built; published from CI since 1.0.1 (5 Dec. 2026) |
| D115 | A platform you never have to update: every release taken by itself, majors included | *built in part* |
| D116 | The shared layers as npm packages under `@bivouacjs` | *decided, not built* |

---

### D1 — Repo layout
- **Choice**: a public monorepo `bivouac` (CLI, reconciler, schema, templates, docs), and one private instance repo `bivouac-platform` per installation.
- **Rejected**: a private monorepo with public packages (`npx` would need authentication, and the repo would lose its showcase value).

### D2 — Reconciler trigger
- **Choice**: poll Git every minute, with a read-only deploy key.
- **Rejected**: a webhook (one more public endpoint and secret, to gain at best a minute).

### D3 — On-demand sync
- **Choice**: `POST /sync` on the reconciler's internal API, no parameters, at most once every 10 s, the API's only write; used by the status page's button.
- **Rejected**: nothing; it only brings an idempotent pass forward.

### D4 — Where rule 7's memory lives
- **Choice**: the brief and this log in the public monorepo, written as a product, with nothing personal; the operations log and a short `CLAUDE.md` in the private instance repo.
- **Rejected**: keeping everything private.

### D5 — Deploying a new app version
- **Choice**: after the build, the app repo's workflow opens a PR on the instance repo changing the image tag; it merges by itself when CI is green (how: D86; which repos hold the token: D88, D92).
- **Rejected**: Renovate (verified: one run every 4 hours on the free plan, and it cannot order `sha-…` tags); a moving `:main` tag (no longer "as code").

### D6 — Runtime
- **Choice**: Node LTS for the CLI and the reconciler. **Rejected**: Bun, Deno (less known, rule 9).

### D7 — No secrets in Ignition
- **Context**: verified, Hetzner user-data can be read from the server at `http://169.254.169.254/hetzner/v1/userdata`.
- **Choice**: Ignition holds only public keys, the sshd config and systemd units. The age key and the deploy key are placed over SSH. The metadata service is blocked from containers (D62). One exception: the provisional host key of a new server, swapped at the first connection (D91).
- **Rejected**: secrets in user-data.

### D8 — Docker socket
- **Choice**: only the reconciler mounts it; the status page reads through the reconciler's internal API (D96).
- **Rejected**: the socket in the status page.

### D9 — Restore testing
- **Choice**: every week, `restic check` and the latest dumps restored into a throwaway Postgres (D75); a full `bivy rebuild --test` before prod, then every 3 months (D39, D44).
- **History**: the first draft of the brief called the rebuild test "not a priority".

### D10 — Auth modes
- **Choice**: `oidc` (default), `forward` (Tinyauth), `public`, `local` (D97). `forward` is built when an app needs it (D44).
- **Possibility** (the owner, 7 Dec. 2026, not decided): `forward` as every app's sign-in, so apps never talk to Pocket ID and a breaking change there is absorbed by the platform alone (D115, part 9). Needs D94's isolation first, a way for `/mcp` (D85), and rule 6.
- **History**: first "all four in v1".

### D11 — Claude's SSH key
- **Choice**: a dedicated `bivouac-claude` key on the owner's Mac, revocable alone.
- **Accepted**: it logs in as `core` (sudo, Docker): read-only is discipline, not a barrier.
- **Rejected**: a "read-only" user (illusory: reading Docker logs already takes root-equivalent access).

### D12 — Authorized SSH keys
- **Choice**: one key per machine and per use, never copied; the only list is `ssh-keys.yml` in the instance repo, applied by the reconciler and a host script (D63). Every change is high-risk.
- **Rejected**: keys only in Ignition (a rebuild per key); a private key shared between machines.

### D13 — Domain scheme
- **Choice**: `*.apps.example.org`.
- **Rejected**: `*.bivouac.example.org` (the project name baked into passkeys); `*.example.org` (session cookies shared with the whole domain).

### D14 — Derived secrets
- **Context**: a per-database `pg_dump` does not keep roles; Pocket ID lets us choose an OIDC client's secret (verified).
- **Choice**: every secret the platform generates is `HMAC-SHA256(master secret, "<purpose>")`, never stored, recomputed identically after a rebuild. Purposes: `postgres:superuser`, `db:<database>`, `oidc:<app>`, `session:<app>` (D97), `api:status` (D96). Rotation: a version suffix.
- **Rejected**: storing generated secrets somewhere that must be backed up.

### D15 — Pocket ID's `/setup`
- **Context**: `/setup` creates the first admin for whoever gets there first (verified).
- **Choice**: `/setup` and `/api/signup/setup` are refused by Caddy for good, except from the owner's public IPv4 (`auth.setupFrom`) while the first admin is created (D53, D99).
- **History**: first "the route is removed after setup"; on 8 Nov. 2026 only the exception is removed, which also covers an empty Pocket ID after a reinstall.

### D16 — restic to B2
- **Choice**: B2 through its S3-compatible API, as restic's docs recommend (verified). **Rejected**: the native B2 backend; rclone.

### D17 — Private app images
- **Context**: verified, GHCR only accepts classic PATs.
- **Choice**: private images, pulled with a classic `read:packages` PAT without expiry, in SOPS. It reads every package of the owner, and nothing else. Also pulls images of the owner's organization (verified on the server, D88).
- **Rejected**: public images (the owner's choice).

### D18 — Removing an app *(not built)*
- **Choice**: a final `pg_dump` to restic tagged `archive`, then the database and volume renamed `archived_<app>_<date>`; actual deletion only on the owner's explicit action. Until it is built, removing a manifest only removes the route; the rest is removed by hand, with consent (runbook section 14). **Meanwhile the app's data leaves the nightly copies at once** (the backup lists current manifests only, D74) and older copies age out with retention: take a final copy by hand before removing a manifest.
- **Rejected**: automatic deletion.

### D19 — Framework-agnostic contract
- **Choice**: the manifest describes any image: port, health path, platform values renamed through `env`, `name → path` volumes, optional database. **Rejected**: one app type per framework.

### D20 — Apps that keep data in files
- **Choice**: `backup: { stop: true }` stops the container during the nightly backup; off by default.
- **Accepted**: the app is down for the whole upload, not "a few seconds" (D74).
- **Rejected**: copying live (inconsistent SQLite files).

### D21 — Failed deployments and migrations
- **Choice**: a container that fails its health check is stopped and its image marked, not retried until the manifest changes; migrations are additive only and run at startup (a destructive one takes two deployments), so the previous image can always run. Since D115 (part 3), the app then goes back by itself to the last image that worked, with an alert; with none, it stays stopped.
- **Rejected**: retrying every pass (redeploy loop); rolling migrations back.

### D22 — Static sites *(not built)*
- **Choice**: files in the instance repo's `sites/<name>/` with a `sites/<name>.yml`, served by Caddy's `file_server`, no container. Until built, a site manifest fails validation rather than being served unprotected.
- **Rejected**: one image per HTML page.
- **Dropped** (the owner, 1 Dec. 2026): no need for a home page on the domain. Its records still point to the server, which answers nothing there; removing them is a DNS change, for the owner to decide.

### D23 — One app template
- **Choice**: Nuxt only. Apps in other frameworks follow the contract by hand (the first `local` app is Next.js, D97). **Rejected**: a Next template while there is a single Next app.

### D24 — Server and IP
- **Context**: the owner's CX23 in `fsn1`, with `203.0.113.10`. Verified (6 Nov. 2026): the CX23 could no longer be ordered in `fsn1`, a Primary IP only goes to a server in its location, and the existing server keeps an older, lower price.
- **Choice**: reinstall the existing server in place with Hetzner's `rebuild` action, keeping server, type, price and IP; the IP is a Primary IP with `auto_delete=false`. `example.org` and `www.example.org` serve a static page (D22).
- **Learned**: CX23 availability changes by the minute and by location. When none can be ordered in the IPs' location, a real rebuild onto a new server stops and lists the types orderable there (`--server-type` picks one, keeping IPs and DNS); another location means new IPs and a DNS change, done by hand, not by `bivy` (D91).
- **Rejected**: moving to another location with a new IP (higher price, one more DNS change).

### D25 — Architecture
- **Choice**: x86. **Rejected**: Arm (every image built for two architectures).

### D26 — IPv4 required
- **Context**: verified (4 Nov. 2026), `github.com`, `api.github.com`, `ghcr.io` have no IPv6.
- **Choice**: IPv4 (€0.50/month), IPv6 on top (D67). **Rejected**: IPv6 only; a public NAT64 gateway.

### D27 — Proxy trust
- **Choice**: Pocket ID's `TRUST_PROXY` (a list, not a boolean: verified) and Tinyauth's `TRUSTEDPROXIES` name only Caddy's fixed address on the internal network (D56); Tinyauth runs with `ACLS_POLICY=deny`.
- **History**: first Caddy's subnet; narrowed on 6 Nov. 2026, since apps share a subnet with Caddy and could pass for it.

### D28 — Komodo and doco-cd
- **Choice**: rejected; the container part is about a hundred lines against the Docker API (D55). They would add a component with its own UI and state.

### D29 — Postgres major versions
- **Choice**: Renovate never proposes them; they go through dump-then-restore, as a high-risk change. **Rejected**: letting Renovate bump the image (Postgres would refuse to start).

### D30 — Server access to the instance repo
- **Choice**: a read-only deploy key, generated on the server (D66) and added by the owner at a link; during a rebuild the new key is added first and the old one removed only once everything worked.
- **Rejected**: the deploy key in SOPS (the repo must be read to decrypt it).

### D31 — How `bivy` reaches the outside
- **Choice**: `bivy` talks directly to the official APIs (Hetzner, GitHub, OVH, healthchecks.io); SOPS, Butane and the snapshot tool run in pinned containers. It depends on neither `gh`, `hcloud` nor `sops`. GitHub tokens: none for `bivy init` (D99); a one-day fine-grained PAT for `bivy rebuild --test` only (D91).
- **Rejected**: depending on `gh`; an OAuth App with device flow (one more component).
- **History**: first a 7-day PAT for every command. `gh` is on the Mac since 9 Nov. 2026, for Claude's work only (D78).

### D32 — Platform MCP *(rejected, see D104)*
- **Was**: the reconciler would serve a stdio MCP launched over SSH (`ssh core@<server> docker exec bivouac-reconciler mcp`): nothing exposed, the SSH key as authentication, off the internet because it holds the Docker socket's power (unlike app MCPs, D85). An MCP served by the status page was rejected.
- **History**: dropped on 21 Nov. 2026 (D104), never built: Claude already reaches the server through `bivy` and a terminal, so an MCP would be a second way in for the same work, one more component, and one the owner cannot use.

### D33 — Scheduling backups
- **Choice**: the reconciler triggers the nightly backup and the weekly test, running restic in throwaway containers (D74, D75).
- **Rejected**: a cron container (one more component); a systemd timer from Ignition (cannot change without a rebuild).

### D34 — Reserved names
- **Choice**: `auth`, `gate` and `status` are refused as app names; so are names clashing with Postgres or the platform (D56) and names ending in `-mcp` (D85).

### D35 — CI never decrypts secrets
- **Choice**: CI checks, without the key, that every secrets file is encrypted and well-formed; decryption is checked by the reconciler on each pass and by the restore test.
- **Rejected**: the age key in GitHub Actions.

### D36 — The deployment token
- **Context**: verified, on GitHub Free organization secrets are not available to private repos.
- **Choice**: a fine-grained `bivouac-deploy` PAT, limited to the instance repo (contents and PRs, write), kept in the owner's password manager and set by the owner by hand, only on app repos that meet D92's conditions. Whoever holds it can push to the instance repo's `main` (D64).
- **History**: first in SOPS and set by the "new app" skill; changed on 19 Nov. 2026 (D98): Claude's `gh` token cannot set secrets.
- **Rejected**: the age key in a repo; organization secrets.

### D37 — No email login code
- **Choice** (settled 15 Nov. 2026): `EMAIL_ONE_TIME_ACCESS_AS_ADMIN_ENABLED` and `EMAIL_ONE_TIME_ACCESS_AS_UNAUTHENTICATED_ENABLED` stay `false`. Someone who lost their passkeys gets a one-time **Login Code** link from the admin, through any messaging app. The admin's own rescue: `bivy login-link <user>` (D107, runbook section 10).
- **Why**: verified (Pocket ID v2.19.2 source), a session opened with the self-service code can enroll a passkey without re-authentication, so every account would be as safe as its mailbox; the admin-sent code is the same link sent by mail, with no gain.
- **Revisit**: when an app opens to the general public, or the community outgrows help by hand.

### D38 — Lost machine, and secrets shown once
- **Choice**: `bivy machine add` (*not built*) makes a key on a new machine and opens the PR adding it, removing a lost one. A lost Mac means rotating secrets, with consent. Until it is built: runbook section 20. `bivy init` shows the age key and restic password once and waits until `stored` is typed. The only lockout: losing both GitHub access and the password manager.

### D39 — Low-cost rebuild test
- **Choice**: `bivy rebuild --test` builds a temporary server billed by the hour, restores, checks, destroys everything, never touching the real IPs or DNS (D91). Before prod, then quarterly, with a reminder from the reconciler. **Rejected**: a permanent second VPS.

### D40 — Auth hostnames
- **Choice**: Pocket ID on `auth.apps.example.org`, **final** (it is in every passkey; changing it invalidates them all); Tinyauth on `gate.apps.example.org` (invisible, can change). **Rejected**: `id.`, `connexion.`, `idp.` (jargon).

### D41 — Language
- **Choice**: the public monorepo entirely in English, PRs included, in plain language (rule 3); conversations with the owner and the instance repo in the language set in `INSTANCE.md`.
- **Rejected**: a French or mixed public repo; two versions of the brief (they would drift).

### D42 — Resource usage
- **Choice**: current CPU, memory and disk for the host and each container, on the status page (built, D96); one sample a minute kept 30 days in Postgres (*not built*: the store is to discuss). Disk alert above 80% (D45).
- **Rejected**: Prometheus and Grafana (two components, hundreds of MB of RAM, from memory).
- **Dropped** (the owner, 1 Dec. 2026): the 30-day history. Current usage on the status page and the disk alert stay.

### D43 — Environments
- **Choice**: no permanent dev or staging instance. Apps are developed on the Mac (`dev:local`, D83); an `<app>-preview` manifest tries an app on the real server; the platform is tested on the miniature platform (D59) and with `bivy rebuild --test`.
- **Rejected**: a permanent dev instance (a second server, with separate Pocket ID accounts).

### D44 — Maintenance promise and building in layers
- **Context**: nothing connected to the internet runs untouched for years; a large platform risks being abandoned halfway.
- **Choice**: the promise is "zero config, maintenance that is rare, guided and never silent": a few interventions a year, each announced by an alert and handled in one session and one PR. Built in layers, each useful alone: foundations, base on the VPS, safety net (backups and alerts), first real app, rebuilding without memory, the rest of the reconciler, then features on demand. `forward` and `local` come when an app needs them.
- **Rejected**: a platform that "never needs touching" (impossible, hides the cost); Compose alone (the owner wants the product); a managed PaaS (cost per app, no shared login).

### D45 — Alerts
- **Choice**: Pushover is the only channel; the reconciler calls its API directly. The server reports what it can see: failed deployment, disk above 80%, failed backup or restore test, secrets that fail to decrypt, the quarterly rebuild-test reminder. healthchecks.io is the dead man's switch for what a dead server cannot send: nightly backup, weekly restore test, reconciler heartbeat; it notifies Pushover itself. One alert per change of state, at most one reminder a day (D76). All at normal priority (D82).
- **Verified** (5 Nov. 2026): Pushover 10,000 messages a month per account, then HTTP 429; healthchecks.io free plan, 20 checks, native Pushover integration.
- **Accepted**: healthchecks.io's addresses seem to be at Hetzner (from memory), so a Hetzner-wide outage could silence both.
- **Rejected**: email alerts; an alert per pass (quota gone in a week); UptimeRobot for now; a self-hosted monitor (it dies with the server).

### D46 — License
- **Choice**: MIT for the whole monorepo: every app copies the template, and AGPL would force each app to publish its source. **Rejected**: AGPLv3; two licenses in one repo.

### D47 — Monorepo tooling
- **Choice**: npm workspaces, strict TypeScript, Zod for the manifest schema, Vitest, Node 26 LTS (verified 5 Nov. 2026); Butane and SOPS in their official containers. **Rejected**: pnpm (one more tool everywhere for a handful of packages).

### D48 — Instance repo validation (`bivy validate`)
- **Choice**: the instance CI calls a reusable workflow of the public monorepo (verified: callable from any repo), so improving checks needs no change in the instance. Rules:
  - exact image versions only (tag or digest; `latest` refused), since rollback needs exact images; the reconciler and status images need a digest (D61, D96);
  - `oidc` and `forward` require at least one group; groups are refused where they do nothing;
  - unknown fields, non-`.yml` files in `apps/` or `sites/`, and a `name` differing from its file name are refused;
  - `ssh-keys.yml` is the only key list, never empty, never a private key;
  - every file in `secrets/` SOPS-encrypted for exactly the keys in `.sops.yaml`; any file holding a private key fails, wherever it is;
  - Butane compiled with `--strict`, and `caddy validate` on the generated Caddyfile: a warning fails.
- **Learned**: a YAML 1.2 parser reads `mode: 0600` as decimal while Butane reads octal; the CLI never re-serializes the Butane file.

### D49 — OVH API keys
- **Choice**: keys created at `https://api.eu.ovhcloud.com/createToken/` with GET, POST and PUT on `/domain/zone/example.org/*` only, no DELETE (a record is removed by hand). Checked: creating a record and refreshing the zone work with this scope.
- **Rejected**: rights on every zone; DELETE "just in case".

### D50 — Reconciler versions
- **Choice**: CI publishes `ghcr.io/<owner>/bivouac-reconciler:sha-<commit>` once the tests pass on `main`; the instance names the version in `platform.yml` (D60) and the reconciler moves itself to it (D61).
- **Learned**: the package could be pulled anonymously right after its first publication, although GitHub's docs say new packages are private.
- **Rejected**: the moving `:main` tag; a rebuild per version.

### D51 — Postgres image
- **Choice**: `postgis/postgis:18-3.7` (no pgvector, no arm64 build: runs under emulation on Apple Silicon). An image of our own when an app needs pgvector.

### D52 — Pocket ID settings
- **Choice**: `TRUST_PROXY` = Caddy's fixed address (D27), `ALLOW_INSECURE_CALLBACK_URLS=false`, secrets as `_FILE` variables, `FILE_BACKEND=database` (uploads in Postgres and its backups), `ANALYTICS_DISABLED=true`, `UI_CONFIG_DISABLED=true` (settings from Git, D70).
- **Learned** (v2.19.2, checked on a real container and by the end-to-end tests): an OIDC client's chosen secret is set with `POST /api/oidc/clients/{id}/secrets`, and creating a client also creates a random one; `PUT /api/oidc/clients/{id}` replaces the whole client, and leaving out `isGroupRestricted` turns the restriction off and empties the groups. The reconciler therefore always sends the full client with `isGroupRestricted: true`, then the groups, and leaves exactly one secret, the derived one. The docs site describes unreleased versions: every call is checked by the end-to-end tests.

### D53 — Generated Caddyfile
- **Choice**: the reconciler generates it (the same code runs in `bivy validate`); upstreams by container name; Caddy's admin API only inside its container, reloaded by `docker exec`, with the previous file put back if Caddy refuses a new one. First-admin paths refused before the proxy (D15). `forward` and static sites fail validation until built.
- **Learned**: Caddy passes the client's real IPv4 to Pocket ID (verified on the server); over IPv6 and from containers it sees a Docker gateway (D67, D69).

### D54 — Reconciler pass rules
- **Choice**: a shallow checkout, fetched and hard-reset with `git clean`, so a hand change on the server never survives a pass. A commit that fails validation applies nothing (the last valid state stays). Generated files written atomically and only when they change. GitHub's SSH host keys pinned in the image.

### D55 — Containers through the Docker API
- **Choice**: the Engine API over Node's HTTP module, pinned to API 1.48 (Flatcar ships Docker 28.2), with timeouts; node-postgres for Postgres. Each container carries a fingerprint of its spec in a label and is recreated only when it changes. Base images pinned by digest and pulled only when missing. Base services use Docker health checks, apps are checked over HTTP by the reconciler (no `curl` needed in images). Generated files in `/var/lib/bivouac`, mounted at the same path in the reconciler. Logs capped at 3 × 10 MB per container.
- **Learned**: in Caddy's image `localhost` is `::1`, where the admin API does not listen: use `127.0.0.1`.
- **Rejected**: dockerode (rule 9); `psql` through `docker exec` (passwords on a command line); Docker health checks for apps.

### D56 — Network isolation and Postgres hardening
- **Context**: rule 6 review, 6 Nov. 2026: apps shared a network with Pocket ID, and Docker's default `NET_RAW` would let a compromised app forge packets.
- **Choice**:
  - two networks with fixed subnets: `bivouac` (10.209.0.0/24: apps, Caddy, Postgres, reconciler) and `bivouac-internal` (10.209.1.0/24: Pocket ID, Caddy, Postgres, reconciler, status page); Caddy has the fixed address 10.209.1.10;
  - every container drops `NET_RAW` and runs with `no-new-privileges`; none on the host network;
  - apps may only ask for allowlisted extensions (PostGIS family, pg_trgm, unaccent, citext, pgcrypto, hstore, btree_gin, btree_gist, fuzzystrmatch); `CONNECT` on `postgres` and `template1` revoked; superuser sessions never log failing statements.
- **Accepted**: the Postgres image trusts local connections inside its container (only root benefits). Apps reach each other on `bivouac` without Caddy (D94).

### D57 — Platform secrets file
- **Choice**: `secrets/platform.sops.yaml` holds `master_secret` (≥ 32 characters), Pocket ID's `encryption_key` and `static_api_key` (≥ 16), and the tokens and credentials of backups, alerts and mail. Decrypted by sops copied into the reconciler image; a failure applies nothing, and no message quotes decrypted text. Base services get secrets as read-only files without a trailing newline; apps get theirs in the environment (D19). The internal API never shows container environments.
- **Rejected**: deriving Pocket ID's keys from the master secret (rotating it would lose the signing keys).

### D58 — OIDC callback convention
- **Choice**: client ID = app name; callbacks `https://<host>/auth/callback`, logout to `https://<host>/`. A manifest field will come with the first third-party app that needs another path.

### D59 — Miniature platform and end-to-end tests
- **Choice**: the tests build the reconciler image and run it against a throwaway instance repo on the local Docker, with real Postgres, Pocket ID, Caddy and test apps, on `apps.bivouac.localhost` (Caddy's local authority). CI publishes the image only when they pass. `npm run platform:up` starts the same platform locally; `platform:down` refuses on a machine holding `/etc/bivouac/age.key`.

### D60 — Reconciler version and repo address in `platform.yml`
- **Choice**: `platform.yml` has `repository` (SSH address on GitHub) and `reconciler.image` (same image repository only; it gets the Docker socket). `bivy ignition` fills the Butane's placeholders from them, by text replacement of schema-checked values, and refuses an Ignition config above Hetzner's 32 KiB.
- **Rejected**: the values written in the Butane (two places that drift).

### D61 — How the reconciler updates itself
- **Choice**:
  - Right after fetching Git and **before** validating (an older version may not understand a newer field), the reconciler reads `reconciler.image`. For another version of the same image, it pulls it, runs `main.js selftest` in a throwaway container, writes `/var/lib/bivouac/reconciler/image.env` and exits; systemd (`Restart=always`, `EnvironmentFile=` read before each start: verified) brings it back on the new version. Another publisher's image, or a failed self-test, is refused with an alert until `platform.yml` changes.
  - **Pinned by digest** (`…:sha-<commit>@sha256:…`, the multi-architecture index's digest): required by `bivy validate`, and a reconciler already on a digest never moves to a tag alone, since a push to `main` skips CI (D64).
  - **Automatic fallback**: a new version is on trial until its first pass that does not end in a move, whatever its outcome. A host script run by `ExecStartPre=-` counts its starts; at the fourth (about 40 s of crashing) it puts back the last proven version and records the failed one, which is not retried; the owner is alerted. Rehearsed on a test server (14 Nov. 2026). A counter in a file, because systemd's start limits with `Restart=always` are not spelled out.
- **Accepted**: a version that crashes after its first pass is not rolled back (the heartbeat reports it); going back by hand means writing the wanted version to `image.env`, never deleting it (that falls back to the version from Ignition, possibly months old). Since D109, Renovate moves the reconciler once a month through its `v1.0.<n>` tag, and a version on trial whose new base image does not start goes back by itself.
- **Broken from 21 Nov. to 19 Dec. 2026, found by reading**: the host script checked versions against a pattern that knew only `sha-` tags, while `platform.yml` had moved to `v1.0.<n>` (D109). A version crashing at start would have been left crashing ("left as is"), with the missing heartbeat as the only warning. It never happened. Cause: two copies of the same rule, the schema's and the script's, and tests with `sha-` tags only. Fixed in the template; a test now runs the script on every form of image the schema accepts. **A running server keeps the script it was installed with** until it is replaced by hand (runbook section 8): nothing updates the host's files (D115, point 12).

### D62 — Metadata block: our own nftables table
- **Choice**: Ignition writes `/etc/bivouac-metadata-block.nft` (table `inet bivouac_metadata`, forward hook, priority filter − 10, `ip daddr 169.254.169.254 reject`), loaded by `bivouac-metadata-block.service`, which `docker.service` requires: no container runs without it. Only forwarded traffic is affected; the host still reads its metadata. The reconciler checks on each pass that the address is out of reach. Invariants: no container on the host network; never `nft flush ruleset` on the server. Verified on the server: refused from containers, still so after a Docker restart and a reboot.
- **Rejected**: a `DOCKER-USER` rule (Docker's handling of it across restarts is undocumented).
- **History**: replaces D7's first plan (8 Nov. 2026).

### D63 — SSH key sync
- **Context**: verified (Flatcar source), sshd reads only `~core/.ssh/authorized_keys`, regenerated by `update-ssh-keys` from `authorized_keys.d/`; Ignition's own fragment would otherwise stay forever.
- **Choice**: on each valid pass, first of all, the reconciler writes the list to `/var/lib/bivouac/ssh/authorized_keys`. On the host, `bivouac-ssh-keys.path` (plus at boot and every 15 minutes) runs `/opt/bivouac/sync-ssh-keys`, which checks every line again, refuses an empty list, applies it as the `bivouac` fragment and only then removes every other fragment. It writes `applied` or `refused` with a hash; the reconciler alerts on a list refused or not applied after two minutes. Lockout rescue: runbook section 11, tried 8 Nov. 2026.
- **Rejected**: mounting `authorized_keys.d` in the reconciler.

### D64 — Who can write to the instance repo
- **Context**: pushing to the instance repo's `main` is root on the server (SSH keys, reconciler image). Branch protection and rulesets are refused on a private repo of GitHub Free (verified).
- **Choice** (14 Nov. 2026): isolate the `bivouac-deploy` token. In app repos, the workflow that runs `npm ci` and builds never names it; a second workflow, `propose.yml`, started by `workflow_run`, opens the deployment PR, runs no app or dependency code, and always runs as it is on the default branch (verified: Actions scrubs secrets a workflow does not reference). One run at a time, only the tip of `main`, forks refused. **The isolation assumes GitHub-hosted runners** (a fresh virtual machine per job, verified); a self-hosted runner would break it.
- **Accepted**: whoever can write to an app repo that holds the token can read it and push to the instance repo's `main` (hence D88, D92).
- **Rejected**: GitHub Pro to protect `main` (about $4 a month, from memory; possible later if more people are invited); a GitHub App of our own.

### D65 — Making the Flatcar snapshot
- **Choice**: `hcloud-upload-image` (a third party's tool), pinned by digest, in a read-only container, with a temporary Hetzner token deleted right after. The image is downloaded on the Mac and checked (Flatcar's GPG signature, then SHA-512), and that file is sent with `--image-path`. Delete protection set on the server and its IP first. The API is checked afterwards for leftovers with the tool's label (`bivy` never uses that label).
- **Learned**: Hetzner tokens cannot be narrower than read-write on the whole project; a server's delete and rebuild protection must have the same value, so both are lifted before a rebuild; a snapshot is not bound to a location; the tool cleans up with Go defers, which do not run if it is killed.
- **Rejected**: `--image-url` (no integrity check); the main token given to the tool.

### D66 — The deploy key is generated on the server
- **Choice**: `ssh-keygen` on the server (`/etc/bivouac/deploy_key`, 0600); only the public key leaves it; the owner adds it as read-only at a link. Read-only is checked from the server (a push is refused). The reconciler picks the key up without a restart.
- **Rejected**: generating it on the Mac; adding it with a token (verified: it takes "Administration: write", which can delete the repo; and a key added with a PAT disappears with the PAT, D91).

### D67 — IPv6 on Flatcar; no `AAAA` record
- **Context**: verified, Flatcar configures only DHCPv4 at Hetzner, and Docker networks have no IPv6, so IPv6 visitors reach Caddy through Docker's userland proxy and look like a Docker gateway.
- **Choice**: the instance's Butane configures the Primary IPv6 statically (a drop-in for Flatcar's default network file). **No `AAAA` record** (settled 16 Nov. 2026): visitors come over IPv4 only; the server uses IPv6 for SSH and outbound traffic. `setupFrom` refuses private, gateway-like and IPv4-mapped addresses, so the first-admin page is never opened to a Docker gateway.
- **Accepted**: a visitor with no IPv4 at all cannot connect (rare, NAT64 usually helps, from memory). If ever wanted: IPv6 on the `bivouac` network (recreating it), with a rule 6 review.
- **Rejected**: a boot unit reading the metadata service; a hand-set address (lost at rebuild).

### D68 — Pocket ID after a restart
- **Choice**: accepted (15 Nov. 2026). Verified (v2.19.2 and its actor library): Pocket ID registers as the single actor host in its database, considered alive 90 s after its last health check; a new instance finding a live one exits until then. After a reboot (Postgres stops before Pocket ID unregisters), nobody can sign in for one or two minutes; open sessions are unaffected. Since D94, the reconciler stops a container cleanly before replacing it, so version changes no longer trigger it.
- **Rejected**: a systemd unit stopping Pocket ID before Docker; `HA_ENABLED`.

### D69 — Publishing the wildcard before the first admin
- **Choice**: the rule 6 review runs **before** the DNS write (certificates are public: the first unknown visitor came 14 s after issuance). An `A` record only, TTL 3600. No change of Pocket ID's version while it has no admin.
- **Emergency stop**: close 80/tcp, 443/tcp and 443/udp at the Hetzner firewall, IPv4 and IPv6 (removing the DNS record closes nothing). If an unwanted admin ever appeared, Pocket ID's data would have to be reset too.
- **Learned**: traffic from every app through the public URL reaches Pocket ID from one gateway address and shares one rate limit; Node's `fetch` fails TLS with `eu.api.ovh.com` from the Mac, `api.eu.ovhcloud.com` works.

### D70 — Pocket ID sends through the OVH mailbox
- **Choice**: `platform.yml` has an optional `mail` block (host, port 587 with STARTTLS only, from, user); the password is in SOPS and reaches Pocket ID as a file. `ALLOW_USER_SIGNUPS=withToken` (invitation pages need it; open sign-up stays refused). `_dmarc.example.org` is `p=none`, no report address. SPF already covers OVH; it is never duplicated.
- **Rule**: the mailbox password opens the whole mailbox: **never given to apps**. `SMTP_*` for apps stays unimplemented until a send-only relay is chosen; meanwhile an app sends through its own account, as its own secret (D97).
- **Accepted**: a Pocket ID compromise yields the mailbox password, so the mailbox holds nothing that matters; spam would hurt the domain's reputation; the password file stays on disk if `mail` is later removed. The first test message landed in Gmail's spam (cause unknown).
- **Rejected**: Brevo for Pocket ID (one more account for a few messages a month; still a candidate for the apps' relay); settings through the admin screen.

### D71 — Personal details out of the public repo
- **Choice**: `example.org` and `203.0.113.10` stand in for the real values, kept in the instance repo's `INSTANCE.md`; Git history was rewritten and commits use GitHub's `noreply` address.
- **Accepted**: the owner's name stays in `LICENSE` and the GitHub handle in image and repo addresses; copies made before the rewrite may exist.

### D72 — S3-ready apps, without an S3 server
- **Choice**: apps reach user files through one small storage module: the declared volume by default, S3 when `S3_BUCKET` is set. Its tests run against both, with a throwaway Garage in CI only.
- **Rejected**: Garage in production (one more stateful component, a harder backup, no gain on one server; verified, a single node is for tests only and its secrets cannot be derived).
- **Revisit when**: a third-party app only speaks S3, an app needs direct browser uploads, or the platform spans several machines.

### D73 — Where the backups go, and what the server's key can do
- **Choice**: a private B2 bucket in EU Central (since 13 Nov. 2026; the first sign-up did not offer it), whose lifecycle rule keeps hidden files 30 days. The server's key has `listBuckets`, `listAllBucketNames`, `readBuckets`, `listFiles`, `readFiles`, `writeFiles` only (made through the native API with the master key): a compromised server can hide and read everything but destroy nothing for 30 days. Credentials and the restic password in SOPS. Caps since 14 Nov. 2026: $0.10/day storage, $1/day downloads (a full restore fits in a day).
- **Learned** (verified): the master key does not work with the S3 API; without a card every cap is $0; caps reset at 00:00 GMT; a new account cannot create buckets until its email address is verified.
- **Accepted** (owner's choice): no independent monthly check from outside the server (unlikely risk: a takeover that hides the copies unnoticed for 30 days); recovering a hidden file is written from memory and untried (runbook section 12).
- **Rejected**: "keep only the last version" (a compromise could destroy the history at once); hidden files kept 100 days.

### D74 — How the nightly backup runs
- **Choice**: at 02:00 UTC, retried once an hour later, caught up if the server was off, 110 minutes at most. `pg_dump --format custom --compress 0` per database in a throwaway container, then one `restic backup` with a fixed `--host` (otherwise retention never removes anything). A database that cannot be dumped tags the copy `incomplete`, never used as the latest good one. Refused when the dumps would fill more than 80% of free disk. **A server with no backup state waits for the next night** (an empty platform never becomes the latest copy), and the repository is only created before the first success; afterwards a missing one is an alert.
- **Accepted**: a self-update waits for a running backup; a removed app leaves the nightly set with no final archive until D18 is built.

### D75 — Retention and the weekly restore test
- **Choice**: weekly, after a good backup: `forget` on `nightly` snapshots (7 daily, 4 weekly, 6 monthly), `incomplete` kept 30 days, `prune`; `archive` snapshots never touched. Then `restic check --read-data-subset 10%`, and the latest copy restored into a throwaway Postgres (no network, no secret, limited resources), each dump loaded with `--no-owner --no-privileges --exit-on-error` and compared with the live databases.
- **Limit**: proves the data comes back, not that a passkey login works (D39). `pg_restore` as superuser is confined to this throwaway Postgres and never used against the real one.

### D76 — Alerts as built
- **Choice**: a problem is announced after 3 failing passes in a row, repeated at most once a day, announced as resolved after 3 clean ones; at most 50 messages a day; disk alert at 80%, cleared at 75%. Alert text redacted (passwords, tokens). The credentials are copied after each successful decryption to a root-only file, so "secrets cannot be decrypted" can still be sent. The heartbeat is withheld once alerts have been undeliverable for a day. `BIVOUAC_ALERTS=off` on the local platform.
- **Open**: an app that crashes after a healthy start may not raise an alert (with rollback, layer 6).

### D77 — Superuser sessions ignore a database's own settings
- **Choice**: an app's role can `ALTER DATABASE … SET search_path`, which would apply to the superuser too; superuser sessions connect with `-c search_path=pg_catalog`. Every database call has time limits. An end-to-end test plays the hostile app.

### D78 — `gh` on the owner's Mac, for Claude
- **Choice**: `gh` with a fine-grained PAT in the macOS keychain, limited to the monorepo and the instance repo (contents, Actions and statuses read; PRs write), 366 days. Verified: it cannot push, merge, rerun a workflow or set secrets. A second token covers the owner's organization (D88, D92). Not a dependency of the product (D31).
- **Limit**: its expiry is not alerted; `gh` fails with a 401 and the owner makes a new one.
- **Rejected**: `gh auth login` (write access everywhere); `GH_TOKEN` in a shell profile.

### D79 — The Nuxt app template
- **Choice**: `app-template/`, outside the npm workspaces, extending the shared layers (D80): `platform` (database, migrations, health) and `oidc` (sign-in). The session key is derived from the OIDC client secret by HKDF; the callback address comes from `Host`. Sessions last 24 hours in an encrypted cookie, with no server-side revocation (removing someone takes effect within a day). Everything is protected by default; dot segments, backslashes and empty segments are refused, and decisions read the router's own path (D94); requests that change something must come from the app's own origin (sibling apps are the same site). `/api/health` answers 503 until migrations end.
- **Rejected**: `nuxt-auth-utils`; `/auth/*` as a public prefix.

### D80 — Shared layers by exact commit
- **Choice**: the layers live in `app-layers/` of the monorepo; each app extends them at one exact commit, named in `nuxt.config.ts` beside its release tag `app-layers-v<x.y.z>`; the build fails if a layer is missing (Nuxt would only warn, giving an app with no sign-in). Publishing: merge with green CI, then tag that commit on `main`. Release tags are protected by a ruleset.
- **Rejected**: copying the layers (fixes would not reach apps); an npm package (one more account and token); a tag alone (it can move).
- **History**: weekly Renovate updates of everything, revised by D81.
- **Next** (decided 7 Dec. 2026, not built): D116 publishes the layers as npm packages; the reason npm was rejected here is gone with D114.

### D81 — Dormant apps
- **Context**: personal apps are left alone once finished; weekly update PRs would be ignored.
- **Choice**: in app repos Renovate only updates the shared layers' commit; minor and patch versions merge by themselves when tests pass, a major or a moved tag waits for the owner. Everything else is frozen until the quarterly check done with `bivy rebuild --test` (runbook section 13: high and critical advisories reachable from outside). Renovate is installed per app repo ("Only select repositories"), except in the owner's organization, where it covers every repo (D92).
- **Accepted**: a dependency flaw can stay open up to three months; nothing alerts on a layer PR stuck on red tests.
- **Rejected**: routine updates; Renovate on security advisories (noise).
- **Next** (decided 6 and 7 Dec. 2026, not built): D115 replaces Renovate with a workflow of our own that moves the layer packages (D116) and, since 19 Dec. 2026, Nuxt, within their major.

### D82 — Alerts tried for real
- **Choice**: every case of D45 was caused on the real server and received on the owner's phone (9 Nov. 2026). **Every message at normal priority** (owner's choice: one day of loss is accepted, nothing is worth waking for); Pushover's quiet hours decide. Server messages go to a Pushover delivery group. An alert keeps the first message of its incident; its end reads "No longer happening: …".
- **Learned** (healthchecks.io source): changing a check's schedule so it is already overdue marks it down **without notifying**; to rehearse a missed ping, send a success first.
- **History**: D45 first gave priority 1 to a full disk and a silent server.

### D83 — Apps are checked on the Mac
- **Choice**: `npm run dev:local` in the template: Postgres in Docker on 127.0.0.1, migrations, the tests' fake identity provider (groups from `DEV_GROUPS`), `nuxt dev`. Every interface change is checked there (light, dark, phone width) before pushing, never on the real server.
- **Learned**: `npm run build` while `dev:local` runs breaks the dev server.
- **Rejected**: the miniature platform for app work (heavy; real passkeys get in the way).

### D84 — Web Push without a relay *(deferred)*
- **Context**: unlike mail (blocked ports, poor VPS reputation, an all-powerful mailbox password), Web Push is one HTTPS request per message, signed with the app's own VAPID keys.
- **Direction**: no new container. On iPhone, Web Push works only once the app is added to the home screen (from memory, to check). The first app that did it keeps its VAPID keys **in its own database**, so they come back with the backups; a shared module can follow that model when a second app needs push.
- **Next** (decided 18 Dec. 2026, not built): a second app has it; the push package of D116, point 7.
- **Rejected**: Pushover for users; self-hosted ntfy; native APNs or FCM.

### D85 — An app may open an MCP for Claude
- **Choice**: manifest `mcp: true` (`oidc` apps only). The reconciler creates a public Pocket ID client `<app>-mcp`, restricted to the app's groups, with Claude's callbacks (`https://claude.ai/api/mcp/auth_callback` and `http://localhost/callback`) and **a passkey required at every sign-in**, plus an API whose resource is `https://<host>/mcp`. The app gets `MCP_RESOURCE`. The shared layer serves the protected-resource metadata and opens `/mcp` to bearer tokens only, never the cookie, checking signature, `typ: at+jwt`, issuer, audience, expiry and `client_id`; groups come from userinfo (cached up to 5 minutes). Each person reaches only their own data.
- **Verified** (Pocket ID v2.19, Claude docs, 11 Nov. 2026): public clients with PKCE; a `localhost` callback matches any port; resource-bound JWT access tokens; refresh tokens 30 days; Claude accepts a pre-registered client ID without a secret.
- **Why a passkey every time**: claude.ai's callback is the same for every Claude user, so a link prepared in someone else's account could otherwise have connected it silently.
- **Accepted**: an access token stays valid up to its hour (no revocation endpoint); a book title could try to steer Claude, within that person's data.
- **Open**: whether a connector added on claude.ai shows up in the phone app.
- **Rejected**: stdio over SSH for app MCPs (Claude Code only); session cookies or personal API keys; dynamic client registration (Pocket ID lacks it).

### D86 — Deployment PRs merge by themselves
- **Choice**: `merge-deployments.yml` in the instance repo runs when Validate succeeds, and merges, at the validated commit, a PR from a `deploy/` branch that changes exactly the `image:` line of one `apps/<name>.yml` to another `sha-` tag of the same image repository, **and** says `Shared layers: unchanged`. `CHANGED` or `unknown` waits for the owner. Older deployment PRs of the app are closed. When several apps deploy at once, GitHub refuses a merge with "Base branch was modified" until it catches up: that one error is tried again up to five times (21 Nov. 2026, after four simultaneous deployments left one to the owner); any other refusal still waits for the owner. The script lives in the instance repo, so code from another repo never gets write access to it.
- **Accepted**: a convenience, not a barrier (D64); an app commit can change its sign-in without touching the layers; a merge by the workflow does not rerun Validate on `main`; improving the script means copying it into each instance repo.
- **Rejected**: GitHub Pro; merging any green PR.
- **Next** (decided 6 Dec. 2026, not built): D115 also merges a deployment whose layers moved to a published layers release.

### D87 — App tests run in Playwright's image
- **Choice**: the template's `test` job runs in `mcr.microsoft.com/playwright:v<version>-noble`, at the exact version of `@playwright/test`, after Ubuntu's mirrors failed twice. A mismatch fails at once.
- **Rejected**: rerunning and waiting; caching apt packages.

### D88 — An app repo others can push to holds no deployment token
- **Context**: GitHub says anyone with write access to a repo can read its Actions secrets, and GitHub Free has no protected branch or environment on a private repo (verified).
- **Choice**: such a repo builds and pushes its image, nothing more; its manifest is changed by hand. A fine-grained token cannot reach a repo where its holder is only a collaborator, so such apps live in the owner's organization.
- **History**: narrowed by D92 (14 Nov. 2026): an organization whose writers are all trusted with the server gets the token back.

### D89 — Real data before the prod phase: the interim phase
- **Context**: 11 Nov. 2026, two apps hold data the owner keeps, before the prod phase's conditions were met.
- **Choice**: Claude still pushes to `main` and deploys without a PR, but the server is no longer disposable: anything that can lose data (rebuilding the server, recreating Postgres, touching a database, a volume, the backup repository, the bucket, the master secret or Pocket ID's key) needs the owner's consent **and** a backup that succeeded after the last change of data (force one if in doubt, runbook section 12). Before a change to the **data path** (Postgres version or settings, volumes, the backup or archiving code, how databases and volumes are created or renamed), check that last night's backup succeeded and announce how the data would come back. Experiments happen on the Mac or the miniature platform. App data is never deleted without asking.
- **Rejected**: declaring prod at once; asking the owner to stop adding data.

### D90 — Restoring one app's data
- **Choice**: `restore-app`, a reconciler command run with `docker exec` (runbook section 14; guided by `bivy restore`, D101). Without `--yes` it only plans. It first sends the app's current data to restic (`pre-restore`), so it can be undone; stops the app; loads the dump into a new database **as the app's own role** and swaps it in one transaction, keeping the replaced one renamed (`bivouac_r<time>_<db>`); restores volumes with `restic restore --delete` limited to each volume. One lock keeps backups and restores apart. An interrupted restore leaves the app stopped and reported until a restore completes; a lock older than 3 hours is an alert. Rehearsed on the server with a throwaway app (13 Nov. 2026).
- **Learned**: PostGIS's `spatial_ref_sys` belongs to the superuser and is left out; settings set with `ALTER DATABASE … SET` are not in a per-database dump.
- **Rejected**: a staging copy of the volume (twice the disk); dropping the replaced database (D18); `pg_restore` as superuser (D75); several apps at once.

### D91 — Rebuilding the server: `bivy rebuild` and `--test`
- **On the server**: a **rebuild marker** (`/etc/bivouac/rebuild.json`, `rebuild` or `test`) placed by `bivy` before the keys. While the data is not back, a pass only applies SSH keys, decrypts secrets and starts Postgres: nothing ever starts on an empty database. `restore-platform` (run with `docker exec`) restores the latest `nightly` copy: each database as its own role with its derived password, extensions from the allowlist only, volumes into new volumes, then `restored.json`; the next pass starts everything. Every restic call of a rebuild uses `--no-lock` and writes nothing. **Test mode**, for the server's life: no backup, alert, healthchecks.io ping or mail; Caddy uses its local authority.
- **The host key without the console**: `bivy` makes an ED25519 key on the Mac and puts it in the compiled Ignition as the server's host key (Flatcar keeps a key already present: verified, and seen on the first run); the first, verified connection makes the server replace it, and from then on only the new key is trusted. The provisional key is readable in the user-data only by those who could already take the server (Hetzner, the token's holder, the server itself). A guard decodes every file source of the Ignition and refuses any other key.
- **`--test`**: a temporary CX23 wherever one can be ordered, its own IPs, and a firewall open to the Mac's IP only; everything labelled `bivouac-rebuild-test=<run>`, recorded locally, deleted at the end or by `--cleanup`; it never lifts a protection. A one-day fine-grained PAT ("Administration: write") adds the test's deploy key; deleting the token removes the key. **Proven** on 14 Nov. 2026: about 4 to 6 minutes, the copy (about 5 GB) restored in about 95 s, Pocket ID with the real signing keys, apps healthy, data identical, about €0.01, nothing left behind.
- **Real rebuild** (*built and tested against fake APIs, never run*; running it is the owner's decision, rule 5): `--plan` only reads. In place if the server exists, otherwise a new server on the Primary IPs; never touches DNS. The checkout must be exactly `origin/main`. It goes ahead only after the owner types the domain in a terminal; makes a fresh backup on the old server first (or `--without-fresh-backup`, refused while the platform still answers); checks Pocket ID's signing keys before and after; lifts protection only around Hetzner's `rebuild` and puts it back whatever happens; the owner adds the new deploy key by hand and removes the old one at the end. Claude never runs it without `--plan`.
- **Accepted**: the test server decrypts the real secrets (B2 key, GHCR token, mail password, master secret), reachable from the Mac only for an hour or two; that it writes nothing to the backups rests on code and tests. Apps on a test server sign in against the **real** Pocket ID (the issuer name resolves to it). An app's own scheduled job runs on the test server too (users of an app with a daily Web Push summary get a second one: they are warned before each test; revisit when a job reaches people outside the household or costs something).
- **Not proven by `--test`**: a passkey login in a browser (passkeys are bound to the real name), Let's Encrypt and DNS, moving the real Primary IPs.
- **Rejected**: `pg_restore` as superuser; reading the host key in the console; trusting it on first use; starting apps then swapping databases (they would migrate empty ones first); asking for the restic password (it is in SOPS).

### D92 — A trusted organization gets automatic deployments back
- **Choice**: app repos of the owner's organization hold the `bivouac-deploy` token again (D5, D86), on one condition, met by people and settings, not by GitHub: **everyone who can write to them is trusted with the server**. Only the owner and one trusted member; only the owner is an organization owner; two-factor required; base permission Read or None; fork workflows get no secrets and no write token; `actions/checkout` pinned by commit. An outside contributor works from a fork; a repo needing an outside writer goes back to D88.
- **Accepted**: the member's GitHub account, and the Claude GitHub app they use in that organization, become ways into the server; so may Renovate (Mend), if it can write workflows and so read the token (from memory, to check). Moving a repo there does not move its GHCR package: old images stay under the owner's account, kept until a quarterly test has brought the app back from the new one.
- **Rejected**: GitHub Team for protected environments (paid).

### D93 — The CLI: a readable showcase
- **Choice** (19 Nov. 2026, with the owner): `bivy` is a **readable showcase built for the owner's stack**, for a developer who is not an infrastructure person; no promise of support or releases. Generic where nearly free: backups to any S3-compatible storage, Pocket ID's mail through any SMTP server, DNS through OVH or a manual provider; servers stay Hetzner, alerts stay Pushover and healthchecks.io. Adapters arrive by PR, behind written contracts (`docs/adapters.md`), never as npm modules near the tokens. `bivy` asks for each credential itself (hidden input, a file under `~/.config/bivouac/` only its owner reads), speaks English, uses one checked, pinned prompt library (`@clack/prompts`), and every ordinary question has a flag or a safe default so Claude can drive it; typed consents and secrets shown once never have one. Order: `bivy ssh`/`exec`, `bivy init`, guided `bivy rebuild` (proven by a real `--test` on 19 Nov. 2026), `bivy restore` (D101). One short branch per step.
- **Rejected**: a community project; "usable alone" with versioned releases; adapters everywhere; the macOS keychain (Mac only).
- **Deferred**: an overview of the platform with diagrams; a first one is in the guide since 6 Dec. 2026 (D111).
- **History**: first deferred until after V1 (14 Nov. 2026).

### D94 — Rule 6 review of the whole base
- **Context**: 15 Nov. 2026: six lots (server, reconciler, `bivy` and host scripts, layers and template, workflows and tokens, who can take the server), each read by a fresh reviewer, every finding checked again.
- **Result**: nothing high. Fixed and deployed: the restore test checks Pocket ID's `users` is a plain table before reading it as superuser; apps capped at 1 GiB of memory, 512 processes and 20 Postgres sessions; containers stopped cleanly before replacement; `pg_dump` lock timeout of 5 minutes; HSTS and `nosniff`; the sign-in layer reads the router's own path; no npm install scripts in the reconciler build and instance CI; actions and Butane pinned; 2 GiB of zram swap (its return after a reboot not yet seen). The Claude GitHub app, found on every repo with write access, was limited to the monorepo and suspended by the owner.
- **Accepted, with a deadline**:
  - **Before Tinyauth (`forward`)**: apps reach each other directly on `bivouac`, without Caddy; an app protected only by Caddy would be open to its neighbours (for example one network per app, shared with Caddy).
  - **Before the first app with a Postgres extension**: missing extensions are recreated as superuser in the app's own `public` schema; install them in a schema the app does not own, or alert instead.
- **Accepted** (owner's choice): idle SSH connections can keep sshd busy; a transient Pocket ID or Postgres error drops a route for one pass; after a rebuild the "never create a new repository" guard waits for the first backup; a few narrow races and redaction gaps; SSH port forwarding allowed (the keys already give root); an empty lock file on a full disk blocks backups without a server alert (healthchecks.io still alerts); an app commit could point its layers at a fork's commit (the PR says `CHANGED` and waits for the owner).

### D95 — The interim phase stays
- **Context**: 17 Nov. 2026, every prod condition met or accepted. GitHub Free cannot stop a red PR from being merged on the private instance repo; only the deployment merge workflow and the reconciler's own validation stand in the way.
- **Choice**: the owner keeps D89's interim phase. Claude pushes to `main`; D89's rules on data and rule 5's consents hold; app deployments keep D86.
- **Accepted**: a valid but wrong change by Claude reaches the server within a minute with no second reader; never merge a red PR.
- **History**: until 21 Nov. 2026 base images were updated by Claude, when it thought of it; since then Renovate does it once a month (D109).
- **Rejected for now**: the prod phase as rule 2 writes it; GitHub Pro.

### D96 — Status page and internal API
- **Choice**: the reconciler serves an API on port 8080 (`packages/reconciler/src/api.ts`): `GET /v1/state` (containers, last pass, backups, open incidents, host disk, memory and swap), `GET /v1/logs/<container>` (at most 1000 lines and 1 MiB, never Postgres's), `POST /v1/sync` (D3). It never shows environments, mounts or commands. Connections from outside the internal network are closed before a byte is read, and every request carries a token derived from the master secret, compared in constant time. The page (`status-page/`, image `bivouac-status`, Nuxt with the `oidc` layer) is an app the reconciler runs when `platform.yml` has `status: { image, groups }`, on the internal network only; the image must come from the reconciler's publisher, pinned by digest. Its only action is "Sync now".
- **Accepted**: the page sits beside Pocket ID and Postgres, and holds the API token; app logs shown to admins can hold personal data; removing someone from the admin group takes up to a day.
- **Rejected for now**: a third network for the page alone; pending Renovate PRs on the page (one more GitHub token on the server).

### D97 — `local` apps and an app's own secrets
- **Choice**:
  - **`local`**: the app signs its own users in with Better Auth (verified v1.7.25: Next App Router, mail through a function the app gives, rate limits, `X-Forwarded-For`). The platform creates no IdP client and gives `SESSION_SECRET` = `HMAC(master secret, "session:<app>")`.
  - **An app's own secrets**: `secrets/apps/<app>.sops.yaml`, a flat map of upper-case names to text, each an environment variable of that app. The check reads the names (SOPS leaves them in clear), never the values: the app must exist, values single text, no link, and no name the platform provides or keeps (`PORT`, `DATABASE_URL`, `SESSION_SECRET`, `MCP_RESOURCE`, `OIDC_*`, `SMTP_*`, `BIVOUAC_*`) or the manifest's `env` sets. A file that cannot be decrypted keeps the running version on line and raises an alert. Runbook section 18.
  - Verified end to end: Caddy replaces a client-sent `X-Forwarded-For`, so a `local` app may count sign-in attempts per address (neighbours can still forge it, D94).
- **Accepted**: app secrets sit in the container's environment, like `DATABASE_URL`; a `local` app's sign-in code is outside the shared layers, so "Shared layers: unchanged" says nothing about it; a rebuild test server gives apps their real secrets.
- **Rejected**: a Pocket ID account for every reader (an admin step per person; sign-up tokens last at most 31 days); the app's mail password in the manifest; the platform's mailbox (D70).

### D98 — The "new app" skill, as a Claude Code plugin
- **Choice**: `plugin/skills/new-app/SKILL.md`, in a plugin this repo publishes as a marketplace (`/plugin marketplace add chamboug/bivouac`, `/plugin install bivouac@bivouac`, `/bivouac:new-app`), so someone without the monorepo, `gh` or the instance repo can use it. It names two roles, author and admin; what the server needs becomes a message to the admin unless the author is the admin. It recommends the admin's organization for the repo (the server pulls with the admin's GHCR token). It sets no deployment token. The app is built with the person trying it on `dev:local`, agreeing before any push.
- **Rejected**: the skill in the monorepo's `.claude/skills` only; copying it into `~/.claude/skills`; widening Claude's `gh` token.
- **Not verified**: adding the marketplace from the desktop app without a terminal.

### D99 — `bivy init` and `bivy configure`
- **Choice** (settled with the owner before any code):
  - **A new platform only**, from an empty Hetzner project; it never erases anything (a project with a server `bivouac` is for `bivy rebuild`), and refuses on a machine already reaching a platform.
  - **Steps**: questions that change nothing (location and server type with prices, DNS provider, SSH key, the empty private repo the owner creates at a pre-filled link, backups, alerts and mail now or later); the cost and a typed domain; the instance repo with generated secrets, the age key and restic password shown once until `stored`; Hetzner (snapshot as D65, protected Primary IPv4 and IPv6, firewall, server with a provisional host key, D91); the deploy key added by the owner; DNS after a second typed consent; `/setup` open for the owner's IPv4 only, checked to hold exactly one account before closing. An interrupted run carries on from `~/.config/bivouac/init.json` (no secret).
  - **No GitHub token at all**; the GHCR token waits for the first private app image.
  - The age key is made by `bivy` (X25519 and Bech32, checked against sops). Before writing DNS, `bivy` stops on a name pointing elsewhere, an `AAAA` or a CAA without Let's Encrypt, and never changes a record it did not create.
  - **`bivy configure backups|alerts|mail`** adds a missing part, checked against the real service. A part already set up is never changed by `bivy` (owner's choice).
- **Renovate** (1 Dec. 2026): the last step shows the link installing Renovate on the instance repo ("Only select repositories", that repo alone) and waits for a typed `done`. Without it the platform never moves and only the 45-day alert tells (D109); neither `bivy init` nor the guide said so. Not checked: `bivy` holds no GitHub token, and Renovate, finding `renovate.json` already there, opens no onboarding pull request to look for (seen on both of the owner's repos).
- **Rejected**: reinstalling an existing server from `bivy init`; a temporary GitHub token for two clicks; flags for consents; the main Hetzner token for the snapshot tool.
- **Accepted**: typed consents rely on a terminal being detected (discipline, as rule 4).
- **Proven** (22 Nov. 2026, with the owner): a first real run, end to end on the first try, from a machine user with an empty home (`HOME=<empty folder>`), a new Hetzner project, a throwaway private repo and a spare domain at OVH; about 35 minutes, a few cents, everything deleted afterwards and checked through the API. Verified on the way: OVH returns a TXT value wrapped in double quotes (bivy already compared without them); `/setup` answers 200 once allowed and 403 once closed; the image tool, run by bivy, cleans up after itself. Three small fixes: `~/.ssh` made for a new key, a message before each wait on the first-admin page, the new-repo link not printed again on a resumed run.
- **After the trial** (the owner's choice, 23 Nov. 2026, from the friction points it noted): bivy stops before any question when git has no identity (git would otherwise sign every commit with an address made from the machine's name); a mistyped domain at the cost or DNS confirmation asks again, Ctrl-C stops, as `stored` already did (an empty or wrong answer never confirms, so asking again is as safe and spares a rerun); the first-admin question asks for "your passkeys (two are safer: one on each device)", since bivy counts accounts, not passkeys; the snapshot tool's token is asked for as "a SECOND Hetzner token", saying the first one keeps working once it is deleted (the owner had asked whether the main token could serve). Kept: anything but `done` there stops, because answering otherwise is how the owner says the account is not theirs.
- **Not verified**: `bivy configure` against real services; other S3 providers' regions; backups, alerts and mail set up from `bivy init` (left for later in the trial).

### D100 — Visual identity
- **Choice**: a tent with its light on (shelter, and someone always awake: "never silent"), in `canvas` orange, `glow` amber, `night` and `snow`; IBM Plex Sans and Mono; borders rather than shadows; states as a word and an icon, never a colour alone; text contrast at least 4.5:1. Files and rules in `docs/brand/`. `bivy` prints an ASCII tent in a terminal, without colour under `NO_COLOR`.
- **Rejected**: a font for the wordmark; box-drawing characters in the banner; orange for warnings.

### D101 — `bivy restore <app>`, guided
- **Choice**: `bivy restore [app]` asks the app, the nightly copy (14 latest; older with `--snapshot`) and the part (both, database or files); shows the server's plan from a dry run of `restore-app` (what goes back, what is kept, disk needed and free); warns when the app was deployed after the copy; asks for the app's name typed in a terminal (no flag, rule 5); runs it with one sentence per step; ends with the undo command. `--plan` only reads, and is all Claude runs. A lost connection does not stop the restore on the server (`restore-app` ignores SIGHUP and a closed output: tested end to end). The reconciler's dry run now reports disk needed and free, and a real run refuses when it is short (closes D94's gap).
- **Rejected**: running the restore detached and polling it; reading the image history from Git; listing every copy.

### D102 — A Pocket ID sign-in lasts 30 days
- **Context**: people had to use their passkey again on every app, about once a day. Each app's session lasts 24 hours from sign-in and is not extended (D79); past it, the app sends the browser to Pocket ID, whose own sign-in lasted 60 minutes (its default), so it asked for the passkey again. Deployments played no part: the app session key is derived and does not change.
- **Choice**: `SESSION_DURATION=43200` (30 days) on Pocket ID, from Git. An app still asks Pocket ID once a day, so group changes keep taking effect within a day; the round trip is silent while the Pocket ID sign-in is valid and the app was already authorized. Facts verified in v2.19.2's source: the sign-in is a signed token whose lifetime is that setting, not extended on use; every request reloads the account, so disabling someone takes effect at once at Pocket ID and within a day in apps; MCP clients keep requiring a fresh passkey (D85). Login Codes, device login and invitation sign-ups get the same 30 days.
- **Sign-out**: the oidc layer keeps the ID token in the session cookie and sends it to Pocket ID's end-session endpoint with the app's address; Pocket ID then ends its own session at once and sends the browser back. Without it, Pocket ID only offered a confirmation page, and closing it kept the 30-day sign-in. The token is left out when the session data would pass 2600 bytes (a cookie over 4 KB is dropped and the user could not sign in); sign-out then confirms at Pocket ID, as do sessions opened before this layer version. Signing out of an app does not disconnect Claude from it (D85). The token travels in the URL, so Pocket ID's request log, which admins see on the status page, holds it: accepted, it only proves a past sign-in and opens nothing.
- **Met on the way**: an app keeps its own copy of the template's tests, so app-layers v1.3.0 failed the sign-out test of every app (it checked the exact provider address). Fixed in each app to check only where sign-out goes. A layer change that alters what the template's tests assert needs the same fix in each app before its Renovate PR can pass. Renovate's hosted app took hours to reach some repos (one PR within the hour, one after two and a half hours, none after four and a half for two others): when a layer version gates a platform change, a by-hand PR with the same one-line change does the job.
- **Accepted**: a browser left signed in, or a copied Pocket ID cookie, opens the apps for up to 30 days instead of an hour, and the owner's own browser is an admin credential that long. Logging out only clears the cookie, and removing a passkey does not end the sessions it opened; disabling an account cuts them only while it stays disabled. The real cut is `pocket-id key-rotate --session-key` then a restart, which signs everyone out (runbook section 20).
- **Rejected**: extending the app session on use (groups would no longer be reread, and each app would still ask once); a longer app session alone (same reason).

### D103 — Apps installable on a phone, with a theme choice
- **Context**: apps are used mostly on phones, often added to the home screen, where they open without the browser's bar; each app had to rediscover the manifest, the icons and dark mode.
- **Choice**: the app template ships a web manifest (`display: standalone`), a placeholder `public/icon.svg` and `npm run icons`, which draws the PNGs (favicon, `apple-touch-icon` for iOS, 192 and 512 for Android, the 512 also maskable) with the Chromium the tests already use. Every app replaces the name and draws its own icon. Every app keeps a theme choice (automatic, light, dark: Nuxt UI's `UColorModeSelect`, kept on the device), and `theme-color` follows the chosen theme. The template's `CLAUDE.md` says what a screen needs without a browser bar (its own way back, no dead end, outside links in a new tab).
- **Verified**: iOS takes the home-screen icon from `apple-touch-icon` and supports only `standalone` (web.dev, *Learn PWA*); maskable icons through `purpose` (MDN). Nuxt UI 4.12 has `UColorModeSelect` and a French locale.
- **Rejected**: `@vite-pwa/nuxt` (a service worker and its cache for every app, when offline use is rare; an app that wants one writes it, as the inventory app did); the theme choice in the shared layers (layers are for the platform's contract, not the interface); an icon generator package (one more dependency for four images).
- **Not verified**: the safe-area advice for a bar fixed at the bottom, on a real iPhone.

### D104 — Claude works through `bivy`; a gap becomes a command
- **Context**: procedures in the runbook still hold long hand-typed SSH and `docker` lines, and Claude improvises others in sessions. What only lives in a conversation is lost (rule 7), and work done with Claude's access alone is work the owner could not do without Claude (D44: never requires remembering how things work).
- **Choice** (21 Nov. 2026, with the owner): `bivy` is how Claude acts on the platform. `bivy ssh` and `bivy exec` stay as the escape hatch, with two paces:
  - **reading to understand** (diagnosis, an incident never seen before): improvising is allowed, and Claude says in the session what was missing;
  - **changing something** on the server goes through a written command or Git; a missing one is written first, except an announced emergency fix (rule 4).
- **Each time Claude improvises**, it asks two questions: would this be worth a command (it came back a second time, it changes something, or it is a runbook step)? Would it have been easy without Claude's privileged access (its SSH key, its `gh` token, its knowledge of the internals)? When the answer to the second is no, the gap is noted and the command, or a way to do without the access, is proposed. A one-off check for a one-off incident stays improvised: every command is code to maintain (rule 9).
- **Rejected**: a platform MCP over SSH (D32): the same work behind a second door, one more component, invisible to the owner; "only written commands, ever": it would block diagnosing an unknown failure.

### D105 — `bivy status` and `bivy backup`
- **Context** (21 Nov. 2026): the first two gaps found by applying D104 to the runbook. Every session began with checks improvised over SSH (backups, restarts, `OOMKilled`, swap, versions), and the status page that shows the same is behind the owner's passkey. A backup before a change that can lose data (D89) meant stopping the reconciler, editing its state file with `jq` and starting it again: fragile (a reconciler left stopped deploys nothing, and alerts take a quarter of an hour), and impossible without knowing the internals.
- **Choice**: two commands of the reconciler, run beside it with `docker exec`, as `restore-app` is: `status` prints the status page's state (the last pass now also saved to disk); `backup-now [--restore-test]` writes a request file that the running reconciler picks up at its next pass, and follows it. The backup is the night's own job: same lock, healthchecks.io pings, alerts and record; the scheduler's state is never written from outside. `bivy status` adds the sentences "what is worth a look" (a late pass or backup, a failure, a stopped, unhealthy or memory-killed container, one restarted within the last day (Docker counts restarts since creation: older ones are history), an incident, a disk past 80%, no swap). Neither asks for consent: one only reads, the other only adds a copy (an app with `backup: { stop: true }` is stopped during it, as at night).
- **Guard**: an older reconciler would take an unknown command for its main loop and start a second reconciler beside the first; `bivy` checks the compiled code names the command before sending it, and the reconciler now refuses any command it does not know.
- **Accepted**: an extra ping to healthchecks.io between two nightly ones (harmless to a cron check, which waits for the next scheduled time, from memory); a request picked up within a minute, not at once.
- **Rejected**: a write on the internal API (the status page's token would then start backups, and D3 keeps sync as its only action); editing the scheduler's state from outside (it is written back on every pass); a separate process running the backup (two runs could overlap the night's).

### D106 — `bivy pin reconciler|status <commit>`
- **Context** (21 Nov. 2026, D104): moving the reconciler or the status page meant `docker buildx imagetools inspect` by hand, copying the index digest and writing a long line into `platform.yml` (D61); a typo, or another publisher's image, was caught late or not at all.
- **Choice**: `bivy pin` asks GHCR itself (D31): an anonymous pull token from `https://ghcr.io/token` (the packages are public), then the manifest of `sha-<7 characters>` with the index and manifest media types in `Accept`. The digest is the SHA-256 of the bytes received, refused if the registry's `Docker-Content-Digest` header says otherwise: the same digest `imagetools` prints (checked on a real version). The owner is the one already in `platform.yml`, the package is fixed by the part: another publisher's image cannot be written. Only the value on the block's `image:` line changes, as text (never re-serialized, D48); then the checks of `bivy validate` run, and a failure puts the file back. It prints the old and new values and commits nothing.
- **Verified**: OCI distribution spec (manifest by tag, `Accept`, digest header to verify if used); Docker token authentication spec (`token` or `access_token`); GitHub docs (public images pull anonymously); a missing tag answers 404, a missing or private package refuses the token.
- **Rejected**: running `docker buildx imagetools` or `crane` (a CLI, D31); reading the digest from the CI job summary (needs `gh`, and is not what the registry serves); committing and pushing from the command (the commit message is where the session says why, rule 7).
- **Changed by D115** (19 Dec. 2026): `bivy pin <version|commit>` holds the whole of Bivouac, the status page included, and `bivy pin latest` lifts it; the part is no longer named.

### D107 — `bivy login-link`: an admin's way back in
- **Context** (21 Nov. 2026): the third runbook step found by D104. An admin who lost every passkey had a `docker exec` line to type over SSH, read in Pocket ID's source and never tried; `bivy exec` only reaches app containers.
- **Choice**: `bivy login-link <username or email>` runs Pocket ID's own `one-time-access-token` beside it over SSH and shows the link. Verified in v2.19.2's source and by the end-to-end tests: one argument, looked up as username or email; the link (`/lc/` and 12 characters out of 56) works once, within one hour, and its session can add a passkey; an unknown user gets `user not found`; a disabled user gets a link that Pocket ID refuses when it is opened. The link is a credential: `bivy` refuses to run unless standard input and output are both a terminal, before reaching the server, so a script, a pipe or Claude's ordinary shell never receives it; it is never written to a file, and an error never repeats the command's output. The login is checked against Pocket ID's username characters (and `+` for an email) before it reaches a shell. Pocket ID's hidden admin behind `STATIC_API_KEY` (`static-api-user-…`) is refused: a passkey added there would be an admin sign-in nobody sees (rule 6 review). No consent asked: only an admin of the server can run it, and it changes nothing but adding one short-lived link.
- **Accepted**: anything that looks like a terminal passes the guard (`script`, tmux, an IDE's terminal, a terminal panel Claude can also type in and read): it stops accidents, not someone with the SSH key, who is root on the server anyway (D11), so the owner runs it in a terminal of its own and Claude never runs it. Pocket ID looks the argument up as `username = ? OR email = ?`, and a username may contain `@`: an email could match another user's username, hence "give the username". Opening the link records a sign-in in Pocket ID's audit log; making it records nothing. The link shows in the terminal's scrollback, worth nothing once used or after the hour.
- **Rejected**: Pocket ID's admin API with `STATIC_API_KEY` (a key that opens every account, carried to the Mac); a QR code (one more dependency, the owner opens the link on the machine at hand); checking the account is enabled first (a database read for a case Pocket ID already refuses plainly).

### D108 — `bivy secret set`: one platform secret changed
- **Context** (21 Nov. 2026, D104): changing a value of `secrets/platform.sops.yaml` (a new mailbox password, a new B2 key) was done by hand: decrypt, edit, encrypt in one pipe, compare hashes after decryption, delete the plain file. Fragile, and the one place where a secret could reach the screen. `bivy configure` adds a missing part but never changes one already set (D99, the owner's choice).
- **Choice**: `bivy secret set <path> [dir]` changes one value already set, from a fixed list: `mail.password`, `pocket_id.static_api_key`, `backup.b2_key_id`, `backup.b2_application_key`, `alerts.pushover_token`, `alerts.pushover_user`, `alerts.healthchecks.{heartbeat,backup,restore}`, `ghcr.username`, `ghcr.token`. The value is typed twice with hidden input by a person at a terminal, or read with `--from-file` from a file of mode 600, the owner's, with one name, not a link, outside the instance repo (compared as macOS stores the case), deleted once the change is checked (D93: a secret never has a flag). It refuses a checkout behind `origin/main` or with other uncommitted changes: an encrypted file cannot be merged, so a stale one pushed would undo another change. The file is decrypted and encrypted again by the pinned sops container (D31), for `.sops.yaml`'s single recipient, which must be the file's, through JSON, as the reconciler reads it (in YAML, sops writes text such as `<<` or `1_000` unquoted, which a YAML reader takes for something else); sops keeps the order of the keys. After writing, bivy decrypts what is on disk and compares every value by its SHA-256, never printing one; any difference puts the previous file back. It says what the change does once pushed (Pocket ID restarts for its two values, D68; the others serve from the next backup, alert, ping or pull), and commits nothing: the owner reads the diff and pushes.
- **Never changed by it**: `master_secret` (every derived secret comes from it, D14: a rotation of its own); `pocket_id.encryption_key` (a new one loses Pocket ID's signing keys, D57); `backup.restic_password` (the repository's own key must change first, or every backup fails). Derived secrets are not in the file.
- **Review** (rule 6, fresh agent, 21 Nov. 2026): no high or medium finding. Fixed: values YAML readers disagree on, the repo check fooled by a path's case, no checkout check, and hardening (inherited names such as `__proto__`, hard links, non-UTF-8 files, saying where the value file is left after a failure). Not taken, by the owner's choice: asking twice in the file recipe, since the value is pasted from the password manager; the recipe says how many characters it got and writes nothing for an empty paste.
- **Accepted**: each change re-encrypts the whole file, so every value's ciphertext changes in the diff (the plain values are compared instead); the decrypted values sit in bivy's memory for the run, as in `bivy configure`.
- **Rejected**: `sops set --value-stdin` in the container (it edits a file in place, so the instance repo would be mounted writable in the container; bivy's sops only reads standard input and writes standard output, as for `bivy init` and `bivy configure`); a flag carrying the value (it would sit in the shell history and the process list); adding missing values (that is `bivy configure`, checked against the real service).

### D109 — Base images updated once a month, by Renovate, on both repos
- **Context** (decided with the owner on 18 Nov. 2026, built on 21 Nov.): Caddy, Postgres, Pocket ID and restic are pinned in the monorepo (`packages/manifest/src/platform.ts`) and baked into the reconciler; moving the server took a monorepo commit and then a `bivy pin` in the instance repo, both done by Claude when it thought of it (Pocket ID v2.19.3 came out on 15 Nov.; the server was still on v2.19.2 on the 21st). Release pace seen on their release pages: Pocket ID two or three a month, Caddy about one a month, restic about two a year; `postgis/postgis:18-3.7` is rebuilt in place.
- **Choice** (the owner's): everything automatic, once a month, no session needed.
  - **Monorepo**: Renovate (`renovate.json`) watches `platform.ts` only, with a regex manager on `"<image>:<tag>@sha256:<digest>"`. From the 1st to the 3rd (Paris time), one PR, `renovate/base-images`, groups every update (the 1st alone until 1 Dec. 2026, when Mend had not run on the repo by the evening and the owner had to trigger it from the Dependency Dashboard: a single day risked losing a whole month); Renovate merges it itself once CI is green (the miniature platform, now with a passkey sign-in into an app through Caddy and its OIDC exchange), on a weekday between 9:00 and 17:00, so the owner is awake if an alert follows. Majors get a PR of their own that waits for the owner; Postgres majors are never proposed (D29). The merge publishes a reconciler.
  - **Release tags**: CI tags the reconciler and the status page `v1.0.<run number of CI>` as well as `sha-<commit>`, the same number for both, so Renovate can order them (it cannot order `sha-` tags, D5, D50). The schema accepts `:v<x.y.z>` beside `:sha-<commit>`; the digest stays required. `bivy pin` writes the release tag of the same digest (found in GHCR's tag list, newest first); a version published before this has none and is written with its `sha-` tag, with a warning that Renovate cannot follow it.
  - **Instance repo**: `renovate.json` (also in `template/`) watches `reconciler.image` and `status.image` in `platform.yml` only, never app images (D5). From the 1st to the 10th, one grouped PR moves both to the newest `v1.0.<n>` with its digest; Renovate merges it when Validate is green, weekdays 9:00 to 17:00. A minor or major step (`v1.1.0`, `v2.0.0`) waits for the owner: the lever for a version that must not go out alone. The second step therefore follows the first the same day or the next (Mend runs about every 4 hours, verified in its docs).
  - **Rollback**: a reconciler version on trial (D61) whose first pass fails because a Caddy or Postgres container it created or recreated does not become healthy goes back by itself: it writes the previous version to `image.env`, itself and the reason to `refused.env`, and exits; the previous version starts, brings its own base images back and alerts until `platform.yml` changes. Not during a backup or a restore (the trial stays open; the next failed pass tries again). A pull error is not a health failure and does not roll back. **Not for Pocket ID** (rule 6 review): the older Pocket ID would refuse the database the newer one migrated, and a version only slow to migrate (more than 180 s) would be stopped; a Pocket ID that does not start is a failed pass and an alert.
  - **Never silent** (D44): the reconciler alerts when its own image was built more than 45 days ago: the monthly update stopped somewhere (a red PR, Renovate stopped, a refused version). The owner chose this over a Pushover message from GitHub on red tests, which needs the Pushover keys in two more places and misses Renovate itself stopping.
- **Verified**: in Renovate's source (21 Nov. 2026): a branch with no status check at all is "yellow" on GitHub and is not merged; an existing PR is still processed, and merged, outside `schedule` (`updateNotScheduled` defaults to true), within `automergeSchedule`; Docker versioning strips a leading `v`, ignores tags that are not versions (`sha-…`), and only compares tags of the same precision and suffix, so `18-3.7` only ever sees its own rebuilds (digest) or `19-3.7` (a major, disabled), never PostGIS 3.8; a repo with a config file is not onboarded. Renovate's docs: `schedule:monthly` is `* 0-3 1 * *` (hence a whole-day cron here), schedules are UTC unless `timezone`. A dry run (`--platform=local --dry-run=lookup`, Renovate 44.257.9) on the monorepo found exactly one group, `renovate/base-images`: Pocket ID v2.19.3, restic 0.20.0, and new digests for Caddy 2.11.9 and `18-3.7`. In Pocket ID v2.19.3's source: an older version refuses a database migrated by a newer one ("downgrades are not allowed" unless `ALLOW_DOWNGRADE`, which fetches down migrations from GitHub); a failed migration leaves the database "dirty" and Pocket ID refuses to start, so the pass fails and the alert goes out.
- **Accepted**: Mend's app can write to the instance repo, so it can drive the server (the owner, 21 Nov. 2026; already the case for the organization's app repos, D92). From the 1st to the 10th, whatever is on the monorepo's `main` reaches the server even if Claude did not pin it: a change that needs the owner's consent stays on a branch. A security fix in a base image can wait up to a month (Renovate cannot tell a Docker image's release is one; GitHub has no advisories for images) unless Claude sees it in a session. **Pocket ID cannot go back by itself** after a version that migrated its database: putting the old reconciler back is not enough, the database comes back from the night's copy, by hand with the owner, losing what changed in Pocket ID since the night (a passkey added that day). A restic image that breaks the backup is not rolled back (the backup is not a first pass): the backup alert reports it.
- **Learned** (incident, 21 Nov. 2026): the first `v1.0.124` written in `platform.yml` was refused by the reconciler then running (`sha-3d5b685`): it reads `reconciler.image` with its own schema, which knew only `sha-` tags, so the instance was "invalid" and no pass applied for 4 minutes (apps untouched, one alert, then "resolved"). Fixed by writing the same digest under `sha-44b60a1`, then `v1.0.124` once the new version ran. Rule: a change to what `platform.yml` may hold reaches the server in two steps, first a reconciler that reads it, then the file that uses it. Renovate on both repos installed by the owner the same day on their personal account ("Only select repositories"); Mend's page of each repo showed exactly the expected dependencies, and on the monorepo the single "base images" update awaiting its schedule.
- **Review** (rule 6, fresh agent, 21 Nov. 2026): no high finding. Fixed: the rollback no longer covers Pocket ID (above); `bivy pin` sends GHCR's pull token to GHCR only, whatever a page of tags points to; error messages name the `v` tags. Accepted knowingly: whoever can push a tag to `ghcr.io/<owner>/bivouac-reconciler` or `-status` can now get it adopted by tagging it `v1.0.<huge number>` (today the monorepo's publish jobs on `main` only; the owner's tokens hold `read:packages`, D17, and must not get `write:packages`); such a number would also stop later updates, which the 45-day alert reports. A rerun of a publish job pushes the same `v1.0.<n>` again with a new digest (Renovate proposes that digest: same commit, harmless); renaming `ci.yml` restarts the numbering, which would stop Renovate silently until the 45-day alert.
- **Rejected**: one Renovate PR per image (spam, one session each); updates as soon as published (the owner's choice: monthly); `minimumReleaseAge` (Renovate then requires a release date, which GHCR does not give, so Pocket ID would never move); Renovate on the instance repo following app images (D5); `ALLOW_DOWNGRADE` for Pocket ID (SQL fetched from GitHub at start, not tried).
- **Changed by D115** (19 Dec. 2026): CI publishes `sha-<commit>` only; `v1.0.<n>` is now a release, tagged on purpose, so the second step waits for one. Pocket ID has its own PR on the monorepo, and goes back by itself with the copy taken before it. The instance's second step is a workflow of our own, started by the server, once it has moved over (runbook section 26).

### D110 — `bivy restore pocket-id`: Pocket ID's database back to a nightly copy
- **Context** (the owner, 21 Nov. 2026): with monthly automatic updates (D109), an update of Pocket ID that breaks its database has no way back: the older version refuses a database the newer one migrated, so the database must come back from the night's copy, and that was only described as a manual procedure, to improvise during an outage that takes every sign-in down.
- **Choice**: `bivy restore pocket-id`, through a new reconciler command `restore-pocket-id` (`restore-pocket-id.ts`), the steps of `restore-app` (D90, D101) for one database: the lock shared with the backup, Pocket ID stopped, a safety copy tagged `pre-restore` and `platform:pocket-id`, the copy's dump loaded as Pocket ID's own role beside the live database (extensions from the allowlist, D56), `users` checked to be a plain table before anything reads it as superuser (D75), one-transaction swap, the replaced database kept, Pocket ID started and its health checked. While it runs, or after it was interrupted (`backup/restore-interrupted-bivouac-pocket-id.json`), a pass stops after Postgres: the apps' OIDC clients cannot be checked without Pocket ID, so apps and Caddy stay as they run, as when Pocket ID fails to start; an interrupted restore is reported until a restore completes. The lock names Pocket ID's container (`bivouac-pocket-id`), which no app name can be; `pocket-id` becomes a reserved app name, since `bivy restore` takes it. bivy shows what Pocket ID runs, its state and its accounts, warns when its container is newer than the copy, and asks to type `pocket-id` in a terminal (rule 5).
- **The order** (runbook section 22): the previous Pocket ID goes out as a new version (the image put back in the monorepo, a Renovate rule holding the broken one, `bivy pin`), then the database comes back. Restored under the broken version, the database would be migrated again; an older `v1.0.<n>` pinned by hand would be moved again by Renovate between the 1st and the 10th.
- **Rejected**: restoring and pinning in one command (the pin is a Git change on the Mac, the restore a data operation on the server: two decisions); comparing the copy's Pocket ID version with the running one (the backup does not record it; the container's date and the image are shown instead); `ALLOW_DOWNGRADE` (D109); `--only` (Pocket ID keeps its files in Postgres, `FILE_BACKEND=database`).
- **Review** (rule 6, fresh agent, 21 Nov. 2026): no high finding. Fixed: a Pocket ID container left on another image than the running reconciler names (possible after an interrupted restore, since held passes never recreate it) is removed after the swap rather than started, and the next pass creates it on the right image, so the broken version cannot migrate the restored database again; a pass stopped by the hold no longer counts as a healthy pass for the alerts, so "not healthy" and app incidents stay open instead of being sent as resolved; a copy with no account is refused when Pocket ID has some today. Accepted: a restart before the swap still keeps Pocket ID stopped until a restore completes (conservative, reported); a `--plan` run at the same instant can make a restore fail before any change (shared read container, as for `restore-app`).
- **Since D115** (19 Dec. 2026): an upgrade of Pocket ID is preceded by a copy, and a version that never starts goes back with it alone, so this command is for what breaks later: `--pre-upgrade` takes that copy rather than the night's.
- **Accepted**: what changed in Pocket ID since the copy is no longer there (accounts, passkeys, invitations, sign-ins), and is in the safety copy and the kept database; sign-in is down from the failed update until the restore, the apps running meanwhile.

### D111 — The `bivy` user guide: Starlight on GitHub Pages
- **Context** (the owner, 22 Nov. 2026): `bivy --help` lists every command but reads like a directory, and the runbook is written for Claude. The owner wants a user guide that is accessible and as clear as possible, published with GitHub Pages and a doc generator, written in a session of its own that starts by agreeing on the tone. Its first reader: someone installing Bivouac from scratch.
- **Choice** (the owner's): **Starlight** (Astro), built in the monorepo's CI and published on GitHub Pages, off the server: a broken doc site never touches the platform or its data. An `llms.txt` (community plugin `starlight-llms-txt`) gives the whole guide to a model as plain text; no MCP server, since GitHub Pages serves files only and hosting one on the platform would take the guide down with it.
- **Verified** (npm and PyPI registries, 22 Nov. 2026): `@astrojs/starlight` 0.43.1 published 13 Nov. 2026, still before 1.0, with breaking changes in minor versions (0.39.3's changelog); VitePress's stable line is 1.6.4 from Aug. 2025, its 2.0 in alpha (2.0.0-alpha.21); `mkdocs-material` 9.8.2 published 19 Nov. 2026, in maintenance mode since Nov. 2025, its successor Zensical at 0.1.3. None has a built-in `llms.txt` or MCP; each has community plugins for `llms.txt`.
- **From memory, to check when built**: each has an official GitHub Pages guide; Starlight's `llms.txt` plugin is written by one of its core maintainers.
- **Tone** (the owner's choice, 23 Nov. 2026, from one `bivy backup` page written three ways: warm and conversational, a plain reference, step by step): **the plain reference**. Each page says what the command does, when to use it, how, and what to know if it goes wrong, clearly and concisely. Steps and the expected output on screen only where a newcomer needs them, with moderation. Rejected: the warm tone throughout (wears thin and lengthens every page); step by step throughout (heavy for simple commands).
- **Writing rules** (the owner's choice, 23 Nov. 2026): English only for now (public repo, D41), a French version later if wanted; internal names such as "reconciler" stay out of the text unless they show on screen, and then a glossary explains them in one line; very little humour, and never where something has failed.
- **Installing `bivy`** (the owner's choice, 23 Nov. 2026): published on npm, `npm install -g @bivouacjs/cli`; the command stays `bivy` (the package's `bin` field names it, npm docs) and `npx @bivouacjs/cli` runs it without installing. A free npm organization `@bivouacjs` (unlimited public packages, npm docs), owned by the owner's npm account (two-factor authentication already on, for sign-in and publishing), created on 23 Nov. 2026 on the free plan, before any package, so the name is not taken meanwhile (the owner's choice), and published from GitHub Actions with trusted publishing (OIDC, no token to keep, npm docs). `packages/manifest` goes with it, renamed `@bivouacjs/core`: `bivy` depends on it, and it holds more than the manifest schema (Caddyfile, derived secrets, status). Until then the guide's install page is the clone and the build. Version numbers, publishing and the minimum Node: D114.
  - **Verified** (npm registry and website, 23 Nov. 2026): `@bivouac` is an organization with no public package, and `@bivy` is taken; `@bivouacjs` was free (created at once). npm's dispute policy: it "does not resolve squatting claims on demand" and transfers a name only for a trademark, so `@bivouac` cannot be asked for. An organization can be deleted; its packages go with it only if they can be unpublished, otherwise they are deprecated; an organization cannot be renamed (moving means republishing under the new scope).
  - **Rejected**: GitHub's npm registry, `npm.pkg.github.com` (checked on 1 Dec. 2026 in GitHub's docs: "You need an access token to publish, install, and delete private, internal, and public packages", a classic token with `read:packages`, plus an `.npmrc` line naming the registry for the scope: every newcomer would need a GitHub token just to install `bivy`; npm installs a public package with no account, and its trusted publishing from GitHub Actions keeps the one advantage of staying on GitHub, no token to keep); a standalone binary (`node --build-sea` still in active development, a bundler to add, an unsigned binary blocked by macOS when downloaded in a browser); Homebrew (one more repository to update on every release, no Windows); a Docker image (`bivy` runs Docker and needs the SSH keys itself); the unscoped name `bivy` (the owner prefers one scope for everything); `@getbivouac`, `@bivouac-sh`, `@bivouac-dev` and the like (a slogan, a domain we do not have, a development build); `@bivouac-platform` (the name of the private instance repo).
- **Accepted**: before 1.0, a Starlight update can break the site's build; Renovate and CI show it at once, and the worst case is a guide a few days out of date.
- **Set up** (23 Nov. 2026, the owner's wish, to judge the rendering before more pages): `guide/`, its own npm project outside the workspaces (Starlight 0.43.1, Astro 7.4.13, `starlight-llms-txt` 0.12.0, exact versions), `site`/`base` for `chamboug.github.io/bivouac`. The brand (`docs/brand/README.md`) on Starlight's variables in `guide/src/styles/bivouac.css`: IBM Plex, a 680 px column (760 px since 25 Nov. 2026, with "On this page" fixed at the left sidebar's 300 px, the text centred between them: the owner found the right column too wide), `canvas-shade` for links, no shadow, code blocks on `night` in both themes (one Expressive Code theme, `github-dark`); after the owner's review, smaller headings with a fixed space above them, and inline code in dark brick on a brick tint (the colours in the brand's README). Built and seen on the Mac only; the GitHub Pages workflow is not written yet.
- **The model page** (`bivy backup`, approved by the owner on 23 Nov. 2026). Every command page follows it:
  - frontmatter `title` (the command, e.g. `bivy backup`) and `description` (one sentence); one opening sentence saying what the command does;
  - `## Usage`: the synopsis in a `sh` block, where to run it, a table of options; `## When to use it`; `## What it does`; `## Example`; `## If something goes wrong`; `## See also`. A section with nothing to say is left out;
  - the example is a `text` block with `frame="terminal"`: `$ ` before the command, then the lines exactly as `bivy` prints them, taken from the code, never invented; only the run a newcomer meets, variants in one sentence after it;
  - "If something goes wrong" opens with what holds for every failure (if anything), then one two-column table: the message in `<samp>`, as the screen says it with variable parts as `…`, or only its first words when the list is long (header "The message starts with", as on `bivy status`, so a rewording of the rest does not desync the page), and what it means and what to do. A page with two kinds of messages may split them under two `###` headings, each with its table. The owner's choice, 25 Nov. 2026, after `bivy status`: one `###` per message made the section verbose (it was the first form, 23 Nov.); a message lost its own link. "On this page" lists the `##` sections only (`tableOfContents` in `guide/astro.config.mjs`);
  - every statement is checked against the code; what was not is said to the owner, never written;
  - links between pages are relative (`../../reference/glossary/`), since the site lives under `/bivouac/`; no link to a page not written yet;
  - a word shown on screen that a newcomer cannot know (`reconciler`, `pass`) gets one line in `reference/glossary.md`;
  - what the reader types (a command, an option, a file, a value) is in `code`, in brick; what the screen shows, in a table or a sentence, is in `<samp>`, monospace in the text's own colour on a neutral grey tint with a hairline border (the owner's choice, 25 Nov. 2026, on `bivy status`'s tables; rejected: no tint, not marked enough, and the `night` background of code blocks, too heavy in a long table). In a table, an option in the first column stays on one line up to 14rem.
- **Messages kept in step** (the owner's choice, 25 Nov. 2026): `packages/bivy/src/guide-messages.test.ts`, run by CI, checks that every piece of a `<samp>` quote in the guide is still in the code of `bivy`, the reconciler or the manifest package, allowing for the values the code fills in, so a reworded message fails CI until its page follows. Defects found while writing the pages and fixed the same day: `bivy validate` no longer fails with a stack trace on a missing `butane/server.bu` or folder, and stops at once without `platform.yml` (it used to read every file below it); `bivy ssh -- <command>` runs the command on the server (it was silently ignored); `bivy restore --list` lists every copy with its ID (older copies could only be named by an ID never shown), and `--yes` is refused rather than ignored; every error after `✗` starts with a capital letter (`say.ts`). The references to the runbook and to decision numbers in `bivy`'s messages stay for now: the runbook is to move into the guide, as the single source of truth, and the messages will point there.
- **The command pages** (one per command of `bivy --help`, thirteen in `guide/src/content/docs/commands/`): approved by the owner on 28 Nov. 2026. Then, on 28 Nov. 2026, a "Start here" group in `guide/src/content/docs/start/`: "Install bivy" (the clone, `npm ci`, `npm run build`, then `npm link` in `packages/bivy`, tried in a temporary npm prefix: `bivy --help` answers; `bivy init` through the link not run) and "Your first platform" (the accounts to have ready, then `init`, `status`, `backup`, the plugin's first app, `rebuild --test`), each step linking to its command page; the owner had a section on `bivy configure` taken out, and asked for app deployment on a page of its own: "Put an app online" (the plugin, the first image, the manifest, new versions by hand or with the deployment token and its warning), linked from "Your first platform". The three pages approved by the owner on 28 Nov. 2026. Still to do for a first version: the GitHub Pages workflow.
- **Rejected**: VitePress (stable line idle for 15 months, a 2.0 migration ahead); MkDocs Material (Python beside an all-Node repo, rule 9, and its authors moving to Zensical, whose plugins do not run MkDocs ones yet); a single Markdown page on GitHub (Claude's first proposal; the owner wants a real site); an MCP server for the guide (above).
- **Diagrams** (the owner's choice, 6 Dec. 2026, from one overview drawn with Mermaid in four layouts, PlantUML, D2 and by hand): **Mermaid**, dagre layout, its own curved arrows, in the brand's colours, drawn in the reader's browser by `guide/src/components/Diagram.astro` from the guide's own `mermaid` dependency (exact version, never a CDN), drawn again when the reader switches theme; its `label` says the picture in words, for screen readers and readers without JavaScript. Dagre places the boxes itself: a longer arrow (`---->`) moves a box one column further, which is how "Off the server" sits beside the server. First use: "What Bivouac provides" (`start/overview.mdx`), the overview D93 deferred. Rejected: images rendered at build time, light and dark (a headless browser to build them, for little gain); Mermaid from a CDN (a site outside GitHub Pages on every visit).

### D112 — `bivy` picks the SSH key from `~/.ssh` and remembers it
- **Context** (the owner, 23 Nov. 2026, reviewing the guide's `bivy backup` page): every command that reaches the server took `~/.ssh/id_ed25519` unless given `--ssh-key <file>`. A machine whose key has another name, or that holds several keys, had the person look for the right file and type it on each command.
- **Choice** (`packages/bivy/src/ssh-key.ts`, the owner's answers on 23 Nov. 2026): `--ssh-key` first; then the key remembered in `~/.config/bivouac/ssh-key` (one line, its path); then `~/.ssh`. A private key there is a file with its `.pub` pair, of a type the platform takes (the list `bivy init` already used), so `known_hosts`, `config` and the like are never offered. One key: used, with a line saying so when it is not `id_ed25519`. Several, at a terminal: an arrow-key list, once, and the choice is remembered (delete the file to choose again). Several, without a terminal (Claude, a script): `~/.ssh/id_ed25519` as before, else today's error, with the keys found listed. `bivy init` remembers the key it set up, so the next commands need no flag. `--ssh-key` never changes the remembered key. `bivy rebuild --test --cleanup` and `bivy rebuild --abandon` use no key and ask for none. Notes go to stderr, so `bivy status --json` stays clean.
- **Rejected**: asking on every command (two keys on a machine is common, e.g. the owner's and Claude's, D11); a remembered key per instance (one key per machine, D12); offering every file in `~/.ssh` (a key without its `.pub` cannot be named in the list, and is rare); always refusing without a terminal (would break today's scripts and Claude's use).
- **Review** (rule 6, fresh agent, 23 Nov. 2026): no high or medium finding. The key's path reaches `ssh` as one argument after `-i`, with no shell; only `.pub` files are read; host key checking is unchanged, so a wrong pick costs a failed login, never access. Fixed: a path given relative to one folder is remembered absolute.
- **Accepted**: a remembered key that the server no longer accepts fails at SSH, as a wrong `--ssh-key` did; the fix is deleting `~/.config/bivouac/ssh-key` or passing `--ssh-key`.

### D113 — `bivy init` and `bivy configure images` set the token that pulls app images
- **Context** (28 Nov. 2026, writing the guide's "Put an app online"): the server pulls private app images with a classic `read:packages` token in the secrets (`ghcr.username`, `ghcr.token`, D17). The owner's platform had it set by hand; `bivy init` never asked for it, and `bivy secret set` only changes a value already set. A platform made by `bivy init` could not run a private app.
- **Choice** (the owner's, 28 Nov. 2026): a fourth optional part, `images`, like backups, alerts and mail (D93): `bivy init --images now|later`, then `bivy configure images`. One hidden question, the token, kept in `~/.config/bivouac/ghcr-token` until pushed. `bivy` asks `GET https://api.github.com/user` whose token it is and saves that login as `ghcr.username`; it refuses a fine-grained token (`github_pat_`), a token whose `X-OAuth-Scopes` is not exactly `read:packages` (the token sits on the server: least privilege), and any character outside letters, digits and `_`, before any request. A part already set up points to `bivy secret set ghcr.token`.
  - **Verified** (GitHub docs, 28 Nov. 2026): the registry "only supports authentication using a personal access token (classic)"; `read:packages` downloads images; `X-OAuth-Scopes` lists a token's scopes (the docs show it on a user endpoint); classic tokens start with `ghp_`, fine-grained ones with `github_pat_`; a token unused for a year is revoked (the reconciler uses it at least monthly, for the base images on GHCR).
  - **Not verified**: the token against the registry itself, which needs an image name; whether a new package from a private repo is always private (from memory).
- **Rejected**: explaining it in the guide only (the one way was editing the encrypted secrets by hand); letting `bivy secret set` add a missing value (it changes values only, D108).
- **Review** (rule 6, fresh agent, 28 Nov. 2026): no high or medium finding. Low, fixed: a pasted token with a control character made `fetch` quote it in its error, on the owner's terminal; such a token is now refused before any request. Info, fixed the same day at the owner's request: `bivy secret set ghcr.token` runs the same check, and also refuses a token of another account than `ghcr.username` (set the username first when the account changes); reviewed again by a fresh agent: no high or medium finding; low, fixed: a token pasted into `ghcr.username` by mistake would have been quoted by that refusal, so `ghcr.username` must now look like a GitHub login and is quoted only then. Checked: the token goes only to `api.github.com` and into the encrypted file; the reconciler sends it only for images starting with `ghcr.io/`.

### D114 — `bivy` on npm: one version for `cli` and `core`, published by a tag
- **Context** (the owner, 5 Dec. 2026): D111 chose npm and the `@bivouacjs` scope; the packages were still private, at `0.0.0`, and `bivy init` copied `template/` from the clone, which a package installed from npm does not have.
- **Choice**:
  - **Names**: `@bivouacjs/cli` (`packages/bivy`, command `bivy`), `@bivouacjs/core` (`packages/manifest`), and `@bivouacjs/reconciler`, never published. The folders keep their names: `packages/manifest` is the path Renovate watches (D109) and the layout of the reconciler's image.
  - **Versions**: semantic versioning, the owner's wish. `cli` and `core` always share one number, starting at `1.0.0` (`bivy` already runs a real platform; a `0.x` means anything may change); `bivy` depends on its exact `core`. **Major**: a command or flag removed or changing meaning, a higher minimum Node, or a `bivy` that needs a newer reconciler on the server (the "too old" case `bivy status` already reports). **Minor**: a new command or flag. **Patch**: a fix with no visible change.
  - **Releases**: `npm run release -- patch|minor|major` on a clean `main` writes the number in the three `package.json` and the lockfile, commits `bivy <x.y.z>` and tags `cli-v<x.y.z>`; pushing the tag starts `publish.yml`. A first job checks the tag is on `main` and matches the packages, builds, runs `bivy`'s and `core`'s unit tests, packs both, installs the tarballs alone and runs `bivy --help`; only a second job, which runs no package code, may ask npm for a publishing token, and publishes those tarballs, `core` then `cli`, skipping one already published, so a rerun finishes a half-done release. No token: npm trusts that workflow by name (trusted publishing, OIDC) and adds a provenance statement on its own. The tag is prefixed like `app-layers-v`: a bare `v` would read like the reconciler's `v1.0.<n>` image tags (D109), and the layers may become packages too.
  - **The template in the package**: `npm pack` copies `template/` and the root `LICENSE` into `packages/bivy` (`scripts/pack-files.ts`, `prepack`) and removes them after (`postpack`). npm never packs a file named `.gitignore`, so the template's travels as `gitignore` and `bivy init` renames it; `bivy` takes the packed template when present, else the clone's.
  - **Node 24 at least** (`engines`), not the platform's 26: Node 24 is supported until 30 April 2028, Node 22 only until 30 April 2027 (nodejs/Release's schedule, read on 5 Dec. 2026). The unit tests gave the same results on Node 22, 24 and 26 (7 failures in all three, from tools missing in the Alpine image), and CI runs `bivy`'s and `core`'s tests on Node 24 (`bivy-oldest-node`) so the promise holds. Raising it is a major version.
  - **The first version of each package is published by hand**, by the owner (runbook section 23): npm trusts a workflow only for a package that already exists. Then the trusted publisher is set on each package, tokens are refused for publishing, and the `cli-v*` tags join the ruleset protecting release tags. A new trusted publisher must publish once within 2 days or it expires, so a patch release follows at once from CI; it is the first version with provenance.
  - **Verified** (5 Dec. 2026): `npm version` in a workspace changes the number but makes neither commit nor tag, from the root with `-w` as from the package's folder (tried with npm 11.20); `npm pack` leaves out `.gitignore` (tried); the packed `cli` and `core`, installed globally in a clean `node:26-alpine`, answer `bivy --help` and run `bivy validate` on the packed template; the unscoped name `bivy` is not on npm. npm's docs (trusted publishers, edited 6 Oct. 2026; `npm help trust`): npm 11.5.1 and Node 22.14 at least for trusted publishing, `id-token: write`, the workflow's file name and `repository.url` must match exactly, GitHub-hosted runners only, provenance by default from a public repo, "Package must exist" before trust can be set, the 2-day expiry, and the advice to "disallow tokens" once trusted publishing works.
  - **Not verified**: whether another npm package installs a command named `bivy` (npm cannot be searched by command; from memory, a global install refuses a command another package already owns rather than replacing it).
- **Rejected**: `npm version`'s own tags (none inside workspaces, and `v<x.y.z>` would mix with the image tags); separate numbers for `cli` and `core` (`core` has no user but `bivy` and the reconciler); renaming `packages/manifest` (Renovate's path and the image layout, during the interim phase, for a name); fetching the template from GitHub at `bivy init` (network, and a template that may not match the installed `bivy`); a long-lived npm token in GitHub (trusted publishing needs none).
- **Review** (rule 6, fresh agent, 5 Dec. 2026): no high finding. Fixed: the publishing token was available to the job running TypeScript and Vitest (now two jobs); the first publication packed the everyday checkout (now a fresh clone at the tag, its file list read first); the template fallback could take a `node_modules/template` package (the clone is now recognised by its root `package.json`); `pack-files.ts` could delete a `LICENSE` or `template/` in any folder it was run from (now the two packages only). Medium, handled by the owner's ruleset: the tag ruleset of `app-layers-v*` blocks moving and deleting a tag, not creating one (checked with GitHub's API), and the workflow that runs is the tagged commit's own, so its "on `main`" check holds only for honest tags; the `cli-v*` ruleset restricts creations too (runbook section 23).
- **Accepted**: the hand-published first versions have no provenance; whoever holds the owner's GitHub access can publish (the owner, and Claude through Git over SSH); a compromised build tool (TypeScript, Vitest) could still change what is packed, though it can no longer publish anything itself.
- **First publication** (5 Dec. 2026): the owner published 1.0.0 of both by hand from a fresh clone (runbook section 23), then set the trusted publisher on each, "Require two-factor authentication and disallow bypass 2fa tokens" (npm's current wording), and the `cli-v*` tag ruleset; the `app-layers-v*` ruleset now restricts creations too, with "Repository admin" as its bypass (it had none: restricting creations alone would have blocked every layer release). Checked with GitHub's API. Then 1.0.1 was released from CI.
  - **Provenance, verified**: 1.0.1 of both, published from tarballs, carry a SLSA provenance statement (`dist.attestations` in the registry's manifest) naming `chamboug/bivouac`, `.github/workflows/publish.yml`, `refs/tags/cli-v1.0.1` and the tagged commit. A clean global install of 1.0.1 answers `bivy --help` and has its template.
  - **What went wrong**: the `cli-v1.0.0` run failed and published nothing: npm read `packs/x.tgz` as the GitHub repository `packs/x.tgz` (an `npm install` and `npm publish` argument with a `/` and no `./` is a GitHub shorthand). Fixed by `./packs/`; that run stays red, since a tag runs its own commit's workflow. At the hand publication npm warned "auto-corrected… bin[bivy]… invalid and removed" for `./dist/cli.js`, though the registry kept `bin`; `bin` is now `dist/cli.js`. Only `npm publish --dry-run` shows that warning, never `npm pack --dry-run` (tried, npm 11.20).
  - **Seen, not explained**: each package also has a version `0.0.0-stage` ("Temporary package placeholder for staged publishing"), published under the owner's account about a minute before its 1.0.0. npm's docs (staged publishing, edited 10 Nov. 2026) say staging a package that does not exist yet publishes that placeholder; how it came from the hand publication is not established. Harmless: `latest` is 1.0.1.
  - **A version appears a few minutes late**: `npm publish` ends with "Your package is being processed and may take a few minutes to become available"; 1.0.1 answered `npm view` about a minute after the run.
  - **1.1.0** (5 Dec. 2026, the owner's wish): `bivy --version` (or `-v`) prints the version from `bivy`'s own `package.json`, and `publish.yml` checks it matches the tag; an unknown flag now prints one line, as `bivy init` did, instead of a stack trace.
  - **Kept, the owner's choice (5 Dec. 2026)**: the trusted publisher may `npm publish` directly, so a release needs nothing from the owner. npm's docs advise stage-only (`npm stage publish`, each version then approved by a maintainer with two-factor authentication on npmjs.com or `npm stage approve`, which cannot use OIDC). That would stop someone holding only the owner's GitHub access from publishing, at the cost of one approval by the owner per release; accepted, as long as only the owner (and Claude through the owner's SSH key) can push a release tag.

### D115 — A platform you never have to update: every release taken by itself, majors included
- **Context** (the owner, 6 Dec. 2026, writing the guide's Maintenance page): for someone who installs Bivouac and is not its author, too much is left to them: Renovate to install on the instance and on every app (`bivy init` cannot check it), every major of a platform part waiting for "the owner" (D109), a Pocket ID that cannot go back after a bad update, and the quarterly app check done by hand. The owner wants a platform that needs no updating at all, with security that is **proportionate**: a measure is kept when it stops a threat that is likely and not already game over; otherwise the risk is written down and accepted.
- **Choice** (the owner's, *not built*); the design, with its reasoning and the code it rests on, is in `docs/proposals/self-updating-platform.md`, whose part numbers are these:
  1. **Majors are the project's work**: adopted in the monorepo, tested on the miniature platform, released like any version with a note in the guide; instances take every release. CI checks that sign-in stays closed as configured (no email code, no open sign-up). No Postgres major before part 7 is built.
  2. **The server rings, a workflow of our own updates the instance**, replacing Renovate there: once a day, on weekdays 9:00 to 17:00 and after a successful backup, the reconciler reads the release list and, for a newer release neither refused nor held, starts the instance's update workflow (`workflow_dispatch`) with a fine-grained token on that repo alone, Actions: write only, no expiry, in SOPS (`bivy init`, `bivy configure updates`); a refused call alerts at once. The server never writes to the repo. The workflow is a reusable one from the monorepo: a read-only job validates the configuration with both the running and the new version; a write job that runs no fetched code checks the digest and commits it.
  3. **Apps follow layer releases and Nuxt by themselves**, replacing Renovate there: rung for once a month by the server (one token per GitHub account or organization; an organization for the apps is advised, never required), a workflow moves each layer package (D116) to its newest version within the same major, accepts only versions published under `@bivouacjs` with provenance from the monorepo, moves Nuxt and its own dependencies within its major too (the owner, 19 Dec. 2026, revises D81: nobody will maintain an app's Nuxt by hand; Nuxt UI, an app's own libraries and majors stay out), leaves out third-party packages published in the last days, runs the app's tests, and commits exactly the files tested. A layer's major is never taken by itself. No workflow uses `BIVOUAC_DEPLOY` or `secrets: inherit`. An app whose new version does not start goes back to the previous image (builds what D21 left open).
  4. **A deployment whose layers moved to a release merges by itself** (revises D86), within their major, a convenience resting on the app's CI as today.
  5. **Pocket ID**: before a new image, Caddy closes the sign-in address and a `pre-upgrade` copy is taken (no copy, no upgrade); if the new Pocket ID never becomes healthy, the copy and the previous version come back by themselves, with an alert; if it fails later, the alert gives `bivy restore pocket-id --pre-upgrade`. The owner consents once, here, to this one automatic restore (revises D89 for this case).
  6. **Checks after an update** that alert only; **`bivy rebuild --test` prints a verdict per app**, with layers behind and high or critical advisories (runbook section 13's automatable steps).
  7. *Later*: **a Postgres major is converted by the reconciler**, adopted about a year after its upstream release: at night after the backup, dump and load into a new volume, the old one untouched, every table compared before any app restarts. A guard goes out in an earlier release: the server records the format of its data, and a version that does not know it does not start the databases.
  8. **`bivy pin` holds the whole of Bivouac** (revises D106): the status page's image is pinned inside the reconciler, so `platform.yml` names a version on one line; `bivy pin <version>` writes it and marks it held, which the bell and the workflow respect; `bivy pin latest` lifts it; the 45-day alert says the instance is held. No setting for one part's version: a version is one set, tested as such.
  9. **The contract between the platform and the apps**: contract 1 is today's (port, health endpoint, provided variables, the sign-in claims the `oidc` layer reads, additive migrations, D19, D21), checked by a test of its own on the miniature platform; an upstream change is absorbed by the platform. *Later*, only if one cannot be: a second contract beside the first, declared by the layer packages and written as an image label (none means contract 1), the old one **kept at least three months** with an alert at two (the owner, 19 Dec. 2026).
  10. **The apps that already run can all move, with all their data** (the owner's condition, 18 Dec. 2026): nothing goes live otherwise. Claude may convert their data on the way, by a script kept in Git, in a session. An app on commits or with no layer is never forced to move; an update taken by itself never changes an app's tables, the record of its applied migrations, its volumes and file keys, the `sub` of its people or its derived secrets. Each app moves alone, after a backup, tried first on a copy of its data.
  11. **Releases made on purpose**: only a tagged release enters the list, no longer every push; at least one a month, so that the 45-day alert (D109) keeps its meaning, and at most one delicate part in each.
  12. **Three guards**: the fallback script repaired on running servers (D61); a known database that disappeared is never recreated empty; a failed download is tried again instead of refusing the version.
- **Deferred, each with its trigger** (the owner, 19 Dec. 2026; the table is in the proposal): parts 7 and 9's second contract, two release channels (`early`, and `stable` seven days later), withdrawn releases, an alert on upstream end of life, stepping stones, `bivy pin --skip`, finer alerts, host files and an outdated `bivy` reported. Why: the design had grown a mechanism for every failure it could imagine, and read as if failures were the norm. We now sort by severity first: silent data loss gets a guard even if unlikely; a visible, repairable breakdown gets a simple answer; what only matters in a situation we are not in yet (a second platform, a Postgres major) waits for it. Nothing deferred leaves an app or a server behind when it is added.
- **Left to the user**: the three secrets, `bivy rebuild --test` every three months, the bills, rare alerts each giving the command to run.
- **Accepted**: the project is trusted without review (whoever controls the monorepo, already true through Renovate's auto-merge; also Mend on the monorepo and CI test actions not pinned by commit); a release that breaks an app but not Pocket ID is fixed in a session, on alert; whoever can push to an app repo deploys what they want (already true, D64, D86, D92); an update that stops is reported at once when the server's call is refused, else by the 45-day alert (an app's, by the quarterly verdict); whoever controls the server can start, cancel or disable the workflows of the instance and the apps with its tokens (the server is game over anyway); a Nuxt update that breaks a page no test covers is noticed by a person; an automatic Pocket ID restore that goes wrong leaves sign-in down until a session; a Postgres defect found after the old volume is gone means the nightly copy, by hand.
- **Rejected**: building every guard up front (more code that can itself break, for cases that may never come); one platform taking releases first as an exception (when channels come, they are the same rule for everyone, the owner, 19 Dec. 2026); a "nightly" channel of every build of `main` (`bivy pin <commit>` already does it); the server writing to its own instance repo (a write key on the server would let a compromise into Git, and so through `bivy rebuild`); a monthly schedule on GitHub for the instance or the apps (GitHub disables scheduled workflows after 60 days without activity in public repos and does not say for private ones; a month's delay; GitHub does not know a refused or held version); `repository_dispatch` for the bell (it needs Contents: write); following a release channel without Git (Git would no longer say what runs); Postgres majors left to the user, or taken only at the end of support (a procedure run every five years is found broken when needed); keeping every contract for ever (each must be tested at every release, and one may be flawed in itself); dropping one on a date alone (an app may not have followed, and the project cannot see other people's platforms); adopting a Postgres major at its release (a defect that damages data silently is not caught by tests); a version setting per part (every release would have to work with several Postgres majors); `pg_upgrade` (two images at once, and it converts in place; bases are small); keeping Renovate and documenting it (a third-party app that can write to the repo driving the server, and an install step that cannot be checked); each app providing its own tests for majors (apps are dormant, D81; they would need a staging copy, D43); restoring Pocket ID's data on any failed check (a false positive, or one app's health endpoint, would erase sign-in data); the instance reading the server's status API from GitHub (internal, and holds app logs, D96); workflows as npm packages (npm does not distribute workflows; reusable workflows do).
- **Reviews** (6 Dec. 2026): a first, more cautious version by four fresh agents (an outsider given only the public guide, the principles, security, reliability and cost): partly aligned twice, two high security findings, "not now". A second, cautious version followed; the owner judged it gave up too much for threats already game over, and asked for this one. Its security review, asked to judge likelihood: "acceptable with the listed fixes", all in the design.
- **Verified** (19 Dec. 2026): a private repo can call a reusable workflow of a public one, whose token never has more permissions than the caller's (GitHub's docs). Pocket ID 3 came out on 10 Dec. 2026: admin API moved, `SMTP_ENABLED` to set, an upgrade tool downloaded at first start, no way back but a copy (its upgrade guide; not tried): the first real case for points 1 and 5.
- **Built** (19 Dec. 2026, on the branch `self-updating-platform`): parts 1 (its check), 5, 6, 11, 12, the return of an app in part 3, and contract 1's test (part 9), each failure caused for real on the miniature platform. What building them settled:
  - *Guards*: the known databases are listed in `postgres/known-databases.json`, started from what exists the first time; a damaged list is an error, never an empty list. An app whose database disappeared is removed, not just stopped, so a restore finds it free. A download is tried again every ten minutes, with an alert after a day.
  - *Pocket ID's upgrade* is written step by step in `pocket-id/upgrade.json`, so a pass cut short carries on where it was. Only a newer version counts as an upgrade: a person going back is never fought. Without backups configured, the copy stays on the server. A test server of `bivy rebuild --test` takes none. The wait is three times the usual health timeout, under the heartbeat's alarm.
  - *An app going back* runs the last image that answered, with the manifest's other settings. One alert, "the previous one is back", until the manifest changes.
  - *After an update*, the apps' health is noted on trial and compared for 15 minutes; only an app healthy before is reported, for as long as it fails.
  - *The verdict* reads an app's code with the Mac's own Git access, at the commit in its image's name: nothing to configure, and what cannot be read is said, never taken for "up to date".
  - *A release* copies CI's images under `v1.0.<n>`, same digest, and adds a line to `releases.json` on the branch `releases`. `npm run release:platform` refuses Pocket ID with Caddy or Postgres in one release. A server that misses a release still receives both at once: closing the door brings the new Caddy first, so one that does not start is found before Pocket ID is touched.
  - *Review* (rule 6, fresh agent, 19 Dec. 2026): no high finding. Fixed: the record of an upgrade undone or cut short could be taken for a later one (no new copy, or an old copy put back over newer data), it now counts only while the container has not gone back; a Caddy reload that timed out could leave the sign-in address closed with no alert; an app image Docker cannot start did not go back; the Caddy order above. *Second reviews* (security of those fixes, and reliability, two fresh agents, the same day): no high finding. Fixed: a version that cannot be downloaded, or Pocket ID not answering, took a running app off line; an open alert kept naming an old failure, or said an app was back when it was down; a refused version was never tried again after a revert; the verdict could call an app with no health address started when it was not. Accepted: an app image Docker refuses even to create (no command at all) leaves the app stopped, with an alert; a pass killed between creating and starting a container blames the new version; going back to a reconciler from before this one, or rebuilding the server, while an app is on its previous version tries the refused one again, so fix or revert its manifest first; if GitHub does not answer on a new version's first pass, the health comparison is skipped. Accepted before: a backup storage that does not answer during an upgrade refuses that release (the old Pocket ID runs on, with an alert; the next release tries again); a reconciler killed in the second between writing the Caddyfile and reloading it; whoever can push a `platform-v*` tag releases (a ruleset limits it to the owner).
- **Built** (19 Dec. 2026, on the branch `instance-updates`, not merged): parts 2 and 8. What building them settled:
  - *The held mark is a comment* on the version's line, `# held by bivy pin`, not a field of `platform.yml`: `bivy pin` goes back to older versions, whose strict schema would refuse an unknown field and apply nothing (the incident of D109).
  - *The token is tried every working day*, by reading the workflow, not only when a release is out: a dead token is said the next day, not a month later. GitHub gives its end date in a header: an alert two weeks before. GitHub not answering is tried again ten minutes later and never an alert.
  - *`bivy configure updates` proves the permission* by enabling the workflow, already enabled: it needs the same right as starting it and changes nothing (GitHub's docs). The page that makes the token opens filled in, but for the repository, which no link can choose.
  - *`bivy init` ends with that token*, after the repo is pushed, since it is checked on the repo's own workflow. It replaces the Renovate step.
  - *A `sha-` version that is no release* cannot be put in order: never moved, like a held one.
  - *The status page's digest is built into the reconciler*; `status.image` is ignored when it is there, and stays in the file until no version that asks for it can come back.
  - *Review* (rule 6, fresh agent, 19 Dec. 2026): no high finding. Fixed: a version asked for that does not come is an alert the next working day, not after 45 days; `bivy init` could call the token set while its push had failed; `bivy pin latest` proposed a revert, which the next working day would have undone; an error quoting the token is redacted before it is logged. *Accepted*: whoever can push to the monorepo's `main` can now commit to an instance at its next update, without a release (already trusted, as above; Mend loses its write access in exchange); npm code compromised in the read-only job could choose an older official release, or override a hold, never an image of its own; a list of releases that cannot be read is only said by the 45-day alert.
  - *Not tried for real*: the workflow on GitHub (its writing step was run as written against a fake repository: a version taken, one not in the list refused, `main` moved) and the server's call. Both come with runbook section 26.
- **To check before building**: how the server learns an app's repo; that a token on "all repositories" covers later ones, and that a free organization can lift its 366-day limit on tokens; that the dispatch of part 3 needs `actions: write`; a source for upstream end-of-life dates; Postgres's support window, a dump loading into a newer major, and whether a PostGIS minor needs `ALTER EXTENSION ... UPDATE`. What was added since 7 Dec. 2026, the server's bell included, is not reviewed yet; the bell adds a token on the server, so it needs the rule 6 review.

### D116 — The shared layers as npm packages under `@bivouacjs`
- **Context** (the owner, 7 Dec. 2026, discussing D115): apps extend the layers at an exact commit (D80), which says nothing about what a layer is compatible with. D80 rejected npm for one more account and token; both are gone with D114 (the `@bivouacjs` organization exists, and CI publishes by trusted publishing, with no token to keep). D115 has apps follow layer releases by themselves and numbers the contract between the platform and the apps (part 9): a package's version and its `package.json` are where both belong.
- **Choice** (the owner's, *not built*):
  1. each layer of `app-layers/` is published as a package under `@bivouacjs` (names chosen when built), from CI by trusted publishing with a provenance statement, like `bivy` (D114); a layers release is one version for all of them, published by a tag, in place of the `app-layers-v<x.y.z>` tags;
  2. version numbers say what an app's code must do: a patch or a minor needs nothing, a major means the app's code must change; a contract change (D115, part 9) is made inside the layer, so it is a minor version;
  3. the app's build writes its layers' version as a label on its image (D115, part 3); the contracts each package speaks are declared the same way the day a second contract exists (D115, part 9);
  4. an app names its layers in `package.json` and `extends` them by package name in `nuxt.config.ts`; the build still fails if a layer is missing (D80);
  5. built with D115's part 3: the existing apps move over in one PR each; until then they stay on commits.
- **What the packages cover** (the owner's, 18 Dec. 2026, *not built*): Bivouac answers for the compatibility of everything an app uses to talk to the platform, so it belongs in the packages, not in copies inside each app.
  1. **Files and libraries move in.** The storage module (D72), copied into each app today so that no fix reaches them, becomes a package's; so does the safe part of serving a file (headers, streaming), while who may read it stays the app's own code, refused by default. The libraries the layers need (`openid-client`, `jose`, `postgres`, `drizzle-orm`, the S3 client) are brought by the packages, at versions tested together, and leave the app's `package.json`.
  2. **Apps do not know Pocket ID.** An app sees a signed-in person (`sub`, `name`, `email`, `groups`) and nothing of who signed them in; what is particular to Pocket ID (sign-out, the `<app>-mcp` client of D85) stays inside the `oidc` package.
  3. **Postgres is assumed, not hidden.** The packages hide the connection, the driver and the running of migrations; apps keep writing their tables and queries for Postgres, with Drizzle. A major of Drizzle that changes that code is a major of the package.
  4. **Clean boundaries, no adapter in advance.** A second implementation is written when one is needed, as files already have two (volume and S3). The packages stay small: sign-in, database, files, health, MCP.
  5. **The development and test tools are a package too**, a development dependency: `dev:local`, the fake identity provider, and the sign-in and MCP tests. Each app has its own copy today, so one layers release (v1.3.0) broke the same sign-out test in every app, fixed one by one. An app keeps only the tests of its own features. Built with the first packages.
  6. **When a new package is born**: when a second app has the same need, or when the subject touches the platform or security. Push (D84) is the first, point 7. Candidates, none decided: mail (after the relay, D70), scheduled jobs (run once even across a restart, nothing sent from a test server, an alert on failure), members (the people who may use the app, to share or assign), images (thumbnails, rotation, GPS position removed). Push and mail may later sit behind one "notify this person" call. Left out: appearance and icons (D103), offline use (too tied to each app's data), search (Postgres does it).
  7. **A push package comes right after the first ones** (the owner, 18 Dec. 2026): two running apps already send push, each with its own, nearly identical copy of the code. It is optional, taken only by apps that send.
     - *In the package*: the app's VAPID keys, made once and kept in its own database (D84); sending; forgetting a device the push service no longer knows; checking that a subscription's address is a real push service (the browser supplies it and the server calls it); the browser's side (permission, subscribing) and the part of the service worker that shows a notification, which an app can add to its own.
     - *In the app*: what to say, to whom and when; and the two tables, `settings` and `push_subscriptions`, since a package holds no table (D115, part 10). The template shows them; an app may add columns.
     - *No device signs up again*: both apps keep their keys and subscriptions under the same names and columns (verified in their code), and the package reads those. New keys would silently cut off every subscribed phone.
     - *To settle when built*: nothing must be sent from a `bivy rebuild --test` server, where an app with its own timer sends twice today (D91). The package is the place to refuse, but the platform must tell the app it runs on a test server: an addition to the contract (D115, part 9).
- **Limits**: Nuxt and Nuxt UI are used directly by an app's pages, so no package can absorb their majors: those stay a session per app (Nuxt's minor and patch versions are taken by the app's update workflow, D115, part 3). A package is built into the app's image, so a fix reaches an app only once it is rebuilt and its tests pass. Interchangeable means **chosen when a platform is set up**, not swapped on a running one (the owner, 18 Dec. 2026): apps store `sub` in their own tables (who owns a row), and the identity provider chooses it. The packages make an app indifferent to that choice; offering it would be work on the platform's side (the reconciler, `bivy` and the backups know Pocket ID by name), done when a second provider is wanted.
- **Rejected**: keeping commits (a commit says nothing about compatibility, and we would keep our own list of releases); GitHub's npm registry (a token to install, D114); each layer declaring the Bivouac versions it works with (a version number of the platform is not what apps rely on, and every release would mean updating every layer: the contract is); hiding Postgres behind a neutral database interface (apps would lose what it does well, PostGIS and search among others, for much more code of ours); adapters written before a second component exists (a boundary drawn from a single case is often wrong).
- **Accepted**: whoever can publish under `@bivouacjs` decides every app's sign-in through the `oidc` layer; trusted publishing ties publishing to the monorepo's workflow, so this is the trust already given to the monorepo's `main` (D115, accepted risk 1). An npm outage blocks app builds, not running apps.
- **To check before building**: that Nuxt's `extends` takes an npm package with its server routes, as a commit does today; the build's check that every layer is present, with packages; that an app's tables (`drizzle-orm/pg-core`) and the package's connection share a single copy of `drizzle-orm`, and that `drizzle-kit` finds it (peer dependency or re-export, to choose); rule 6 review, since the `oidc` layer is every app's sign-in.
