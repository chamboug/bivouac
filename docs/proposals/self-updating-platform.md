# Proposal: a platform you never have to update

Status: **decided by the owner on 6 Dec. 2026 as D115, not built.** This file is its design: what to build, why, and the code it rests on. The history of the versions is at the end.

## Goal

The maintenance promise (D44) is "zero config, maintenance that is rare, guided and never silent". This version pushes it as far as it reasonably goes: **everything updates by itself, by default, and the user hears from Bivouac only when something could not fix itself.** Security choices are proportionate: a measure is kept when it stops a threat that is likely and not already game over; otherwise the risk is written down and accepted.

What stays with the user, irreducibly:

| What | How often | Why it cannot go |
|---|---|---|
| Keep the age key, the backup password and the GitHub recovery codes | Once | They are what lets everything come back. |
| Run `bivy rebuild --test` and read its verdict | Every three months, reminded | It needs the age key and a Hetzner token, which stay off GitHub (D35). |
| Pay the server, the storage and the domain | Yearly | Outside Bivouac. |
| Answer an alert, each giving the command to run | Rarely | Something could not fix itself. |

Nothing to install beyond `bivy init`: no Renovate, no GitHub app. `bivy init` asks for one more token, the one the server uses to ring the bell (part 2).

## What exists today (verified in the code, 6 Dec. 2026)

- Base image versions are pinned in `packages/manifest/src/platform.ts` and baked into the reconciler image: one `v1.0.<n>` is one coherent set.
- The server moves when `reconciler.image` in `platform.yml` changes; Renovate (Mend's app) writes it monthly and merges when Validate is green; `v1.1.0`/`v2.0.0` wait for the owner. In app repos, Renovate moves `layersCommit` (D81).
- A new reconciler is on trial until its first pass that does not ask for a restart (`selfUpdater.confirm()`, `packages/reconciler/src/main.ts`); it goes back by itself only if a Caddy or Postgres it recreated is unhealthy (D61, D109). Pocket ID cannot go back: an older version refuses a database migrated by a newer one.
- Template apps' health endpoint checks migrations and the database, not sign-in.
- `validate.yml` in the instance is a read-only reusable workflow (`...validate-instance.yml@main`); `merge-deployments.yml` is a local copy (D86).
- A private repo on GitHub Free cannot protect `main` (verified, D64, D95).
- `propose.yml` runs only after a build started by a push (`workflow_run.event == 'push'`).
- Every push to the monorepo's `main` publishes a reconciler `v1.0.<n>`, whatever it changed (`ci.yml`).
- A pull that fails (a registry or network outage) refuses the version until the reconciler restarts or `platform.yml` names another one (`SelfUpdater.check`).
- What Ignition places on the host (the systemd units, `/opt/bivouac/reconciler-trial`, the key script) is written once, at installation: no update reaches a running server.
- In the Postgres image, the data directory carries the major (`PGDATA=/var/lib/postgresql/18/docker`, read in the image on 19 Dec. 2026) under the one mount the reconciler uses: a new major started on the same volume would begin **empty**, beside the old data.
- Whoever can push to the monorepo's `main` already decides what every server runs: CI publishes the reconciler from it, and Renovate adopts it.

## The proposal

### 1. Majors are the project's work

A major of Pocket ID, Caddy or restic is adopted in the monorepo: read, adapted, tested on the miniature platform (which already signs in with a passkey into a template app through Caddy and OIDC), then released like any version, with a short note in the guide. A Postgres major too: it is adopted about a year after its release and converted by the reconciler (part 7). The miniature platform's CI also checks that sign-in stays closed as configured (no email login code, D37; no open sign-up), so a renamed Pocket ID setting cannot silently reopen them. Instances take every release; no version number waits for a human. An instance can still hold a whole version with `bivy pin`, as an exception (part 8).

**Never silent if the project goes quiet**: an alert when a base image is past its upstream end of life (a list kept in the monorepo, updated when a major is adopted), so a platform whose project stopped says so instead of ageing in silence.

### 2. The server rings, a workflow of our own updates the instance (replaces Renovate there)

**The server rings the bell.** Once a day, on a weekday between 9:00 and 17:00 (as Renovate does today, D109, so that someone is awake if an alert follows), the reconciler reads the release list the monorepo publishes. When its channel (part 11) offers a release newer than the version it runs, neither refused there (`refused.env`), skipped nor held (part 8), and the last nightly backup succeeded, it starts the update workflow of the instance repo (`workflow_dispatch`). It never writes to the repo: it only asks GitHub to run a workflow that is already there, and that workflow decides, validates and commits. Git stays what says what runs.

- Its token is a fine-grained token on the instance repo alone, with **Actions: write** and nothing else, with no expiry, in SOPS; set by `bivy init` or `bivy configure updates`, checked with GitHub, like the image token (D113). Verified in GitHub's docs (7 Dec. 2026): `workflow_dispatch` needs Actions: write; `repository_dispatch` would need Contents: write, which is why it is not used; a fine-grained token may have no expiry, and GitHub removes a token unused for a year (this one is used daily).
- A refused call (a revoked or deleted token, a disabled workflow) alerts at once, with the command to run.
- **A ring that leads nowhere alerts after three days**: GitHub accepts the call without saying how the run ends, but the server reads `platform.yml` every minute. If it still does not name the release rung for, the workflow failed. The same when the release list has been unreadable for three days.
- Why the server and not a schedule on GitHub: GitHub disables scheduled workflows after 60 days without activity "in a public repository" and says nothing of private ones, while an instance can go months without a commit; a release reaches the server within a day instead of within a month; and the server knows what GitHub does not, a version it refused or a hold, so it does not ring for nothing.

**The workflow updates.** `template/` ships the update workflow, started by the server or by hand, whose logic is a **reusable workflow in the monorepo** (so improving it needs no change in instances):

- **job 1, read-only** (`contents: read`): finds the next release for the instance in the release list (part 11): the newest of its channel, or the next stepping stone if there is one on the way, and validates the instance's configuration with both the running and the new version (the two-step rule learned on 21 Nov. 2026, D109). It outputs the digest.
- **job 2, write** (`contents: write`): runs no fetched code; checks the digest's form (`sha256:` and 64 hex characters) and that it is in the release list, and that `main` has not moved since job 1 validated it, then commits `reconciler.image`, the one line that names a Bivouac version (part 8).
- a `concurrency` group, so two runs never race. It does not read the server: the status API is internal and holds app logs (D96), and a public endpoint would show the platform's version to anyone. A version the server refused stays refused there (`refused.env`), and the alerts above report an update that is stuck.

No workflow here ever uses the app deployment token (`BIVOUAC_DEPLOY`) or `secrets: inherit`.

The server picks the commit up within a minute, as today. If the server is down, nothing rings, and nothing needs updating until it is back.

### 3. Apps follow layer releases by themselves (replaces Renovate there)

The layers are npm packages under `@bivouacjs` (D116). They carry everything an app uses to talk to the platform (sign-in, database connection and migrations, files, health, MCP) with the libraries behind it, so that following them is enough to stay compatible; Nuxt and Nuxt UI, which an app's pages use directly, are not covered. The app template ships an update workflow, its logic a reusable workflow in the monorepo like part 2's.

**The server rings here too**, once a month, for each app it runs whose layers are behind the latest release of their major. The app's build writes its layers' version as a label on its image, beside the contracts (part 9); an app without that label is not rung for. The reason is GitHub's 60-day rule (part 2): app repos are often dormant (D81), and proving that private ones are spared would take more than 60 days. The token has **Actions: write** and nothing else, like the instance's, but on the app repos: it can start, cancel or disable their workflows, not change their code. A refused call alerts, naming the app.

**One token per GitHub owner, and an organization is advised, never required** (the owner, 18 Dec. 2026). Verified in GitHub's docs (18 Dec. 2026): a fine-grained token reaches the repos of a single account or organization, and GitHub Free has organizations with unlimited private repos. So:

- **repos in a personal account**: one token, either on chosen repos (each new app is added to it) or on all of them (nothing to do per app, but it also reaches the account's unrelated repos);
- **apps in an organization kept for Bivouac** (advised): one token on all its repos, with nothing to do per app and nothing unrelated in reach. If the instance repo is there too, that token is the only one; otherwise the instance keeps its own;
- **both**: one token for each. An app whose owner has no token works as usual, is not rung for, and shows in the quarterly verdict.

An organization's default policy refuses fine-grained tokens that live more than 366 days (verified): its owner changes that setting once, or the token expires every year. `bivy` says so when the token is set, and a token with an end date is announced by an alert before it, never found dead. An organization does not spare the deployment secret of each app: on GitHub Free, organization secrets do not reach private repos (verified).

The workflow:

- **job 1, read-only, runs no fetched code**: moves each layer package to its newest version **within the same major**, accepting only versions published under `@bivouacjs` with a provenance statement naming the monorepo's publish workflow, and writes `package.json` and the lockfile without install scripts. Third-party packages published in the last few days are left out (npm's `min-release-age`): most poisoned packages are found and withdrawn within days;
- **job 2, read-only**: runs the app's tests on exactly those two files;
- **job 3, write, runs no fetched code**: commits the files of job 1, never anything job 2 produced, if `main` has not moved, then starts the build (`workflow_dispatch`, which GitHub always runs).

So what is committed is what was tested. `deploy.yml` must accept that dispatch too (its image job runs only on a push today), and `propose.yml` a build started by it from the same repo.

A run whose tests fail commits nothing. A new major of a layer (a Drizzle major that changes how tables are written, say) is never taken by itself: a major means the app's own code must change, which is a session. Both cases, and an app whose layers are behind, show in `bivy rebuild --test`'s verdict (part 6). The lockfile also moves the layers' own dependencies, which the app's tests check like any other change.

**A run that leads nowhere is said here too**: if the app's image still carries the old layers a week after the ring, the server alerts once, naming the app, instead of waiting for the quarterly verdict.

**An app whose new version does not start goes back to the previous one by itself.** Today it is stopped until its manifest changes (D21), which was acceptable while a person merged each deployment; with updates nobody asked for, it would mean an app down for no reason its users know. Migrations being additive, the previous image runs on the migrated database. The server keeps the previous image, refuses the new one and alerts.

**The files an app copies from the template age as well** (`deploy.yml`, `propose.yml`, `Dockerfile`, the Playwright image). The workflows become thin callers of reusable workflows in the monorepo, like the update one. What cannot be shared (the `Dockerfile` and its Node major) is compared with the template and listed in the quarterly verdict.

### 4. A deployment whose layers moved to a release merges by itself (revises D86)

`merge-deployments.yml` (as a reusable workflow too) merges a deployment PR when the app's layers are unchanged **or** moved forward, within their major, to versions published under `@bivouacjs` from the monorepo (checked by their provenance). Like D86 today, this rests on what the app's CI says: a convenience, not a barrier (accepted risk 3).

### 5. Pocket ID: the door closed, a copy before, and going back by itself only when it never came up

When a reconciler version changes the Pocket ID image:

1. **close the door**: Caddy answers "back in a few minutes" on the sign-in address instead of forwarding to Pocket ID. The apps keep running, and people already signed in keep using them;
2. stop Pocket ID, dump its database on the old image with `restore-pocket-id`'s checks (D110), store it as a restic snapshot tagged `pre-upgrade`; a failed dump blocks the upgrade, starts the old Pocket ID again, opens the door and alerts;
3. start the new image; keep the trial open until Pocket ID is healthy and serves its OIDC discovery, checked on the internal network, then open the door;
4. if it **never became healthy** within the start timeout (longer for an upgrade, as `restore-pocket-id` allows, so a slow migration is not mistaken for a failure): stop the new container, hold Pocket ID stopped (`pocketIdHeld`), load the dump, put the previous reconciler back, which starts the old Pocket ID and keeps refusing the new version (`refused.env`), open the door and alert.

**Why this loses nothing**: with the door closed, nobody can add a user or a passkey between the copy and the restore. An earlier version of this design left the door open and compared users and passkeys before and after; that comparison reads tables a major may have renamed, so it could fail exactly when needed.

The dump takes the lock shared with the nightly backup. A reconciler that crashes on trial is rolled back by the host script (D61) and gets no automatic restore: the alert gives the command. If Pocket ID came up and something else fails later, nothing is restored by itself: an alert gives `bivy restore pocket-id --pre-upgrade`. `bivy rebuild` takes the version Git names; after a refusal, the alert also says to run `bivy pin --skip` (part 8), so a rebuild does not bring the refused one back. The owner consents once, in this decision, to this one automatic restore (D89 otherwise asks each time).

**Pocket ID 3 is the first real case** (released on 10 Dec. 2026; read in its upgrade guide on 19 Dec. 2026, not tried). What it asks of us:

- the admin API moved (`/api/oidc/clients` becomes `/api/admin/clients`, and so on): the reconciler and `bivy login-link` do not work with it as they are;
- `SMTP_ENABLED=true` must be set beside `UI_CONFIG_DISABLED`, or invitations stop leaving;
- its first start downloads an upgrade tool from GitHub and answers 503 until it is done: it needs the Internet at that moment, and a long timeout;
- it runs as user 65532 and wants a cache folder;
- there is no way back but a copy from before;
- no end of support for version 2 was found: there is time to do it well, after the guards of part 12.

### 6. Checks after an update, and a quarterly verdict

After every new version: each app's health endpoint, compared with before the update (an app already down, or deploying at the same time, is not blamed); a failure alerts, nothing is undone (an app's own new version is another matter, part 3). Template apps' health endpoint also checks that sign-in is configured, through the layers.

`bivy rebuild --test` runs the same checks on the throwaway server and prints a verdict per app, adding what runbook section 13 does by hand: layers behind the latest release, and high or critical `npm audit` advisories, listed for a human or Claude to judge.

### 7. A Postgres major is converted by the reconciler

A Postgres major is adopted by the project **about a year after its upstream release**: by then its early defects are fixed (a defect that silently damages data is what tests on the miniature platform cannot catch), and the image with PostGIS has followed. Other parts' majors are adopted as soon as the project has adapted and tested them: a defect there breaks a service, not data. One year, rather than waiting for the end of support (five years), because small, frequent steps beat big jumps (D44), and because a conversion run every year or two proves the mechanism works instead of finding it broken after five.

When a reconciler version changes Postgres's major:

1. it checks there is room on the disk for a second copy of the data; if not, it changes nothing and alerts;
2. it runs at night, after the nightly backup, under the lock shared with the backup; apps and Pocket ID are stopped for the few minutes it takes;
3. it dumps every database with the old image, initialises a **new** data volume, under a name carrying its major, with the new image, and loads the dump into it. The old volume is not touched: going back is pointing Postgres at it again;
4. if the new Postgres does not become healthy, or the load fails, it goes back to the old volume and the previous reconciler, refuses the new version (`refused.env`) and alerts. Nothing written in between is lost: apps were stopped;
5. once the new Postgres is in place, the server records the format of its data (part 12): no earlier version may start the databases again, since it would open the old volume and serve old data as if nothing had happened;
6. once the weekly restore test has passed on the new version, the old volume is removed.

The version that converts must know both images: it runs the old Postgres until night, and its trial is long over by then, so step 4 keeps its own record of the version to go back to.

Dump and load rather than an in-place upgrade (`pg_upgrade`): bases are small, it needs one image at a time, and it leaves the old data untouched. Extensions (PostGIS) are checked when the project adopts the major, not on the server.

### 8. `bivy pin` holds the whole of Bivouac (revises D106)

`bivy pin <version>` writes one Bivouac version **and marks it held** in `platform.yml`. The workflow of part 2 sees the mark and changes nothing; `bivy pin latest` removes the mark and writes the newest release. A held instance is never silent: the 45-day alert says it is held, and on which version.

**Skipping is not holding.** `bivy pin --skip <version>` goes back to the version before and passes over that one only: the next release is taken as usual. It is what the alerts suggest after a refused version, since a hold is easily forgotten and stops every later fix too.

**`bivy pin` never goes back past a stepping stone** (part 11): an older Pocket ID refuses a migrated database, and an older Postgres would open the old volume. It refuses and names the command that fits, `bivy restore pocket-id` for instance. What counts is the format of the data on the server (part 12), not what Git says: a platform whose upgrade was refused and undone may still skip it. So holding helps before a delicate release, not after; past it, the way out is a new release.

A commit still works in place of a version, for whoever works on the monorepo.

There is no setting for one part's version, Postgres's included: a version is one set, tested as such; a part on its own would make every release work with several Postgres majors, and the miniature platform test them all. Someone whose app breaks on a new release holds the whole version while the app is fixed, which also holds the fixes of the other parts, on purpose: it is a stopgap, not a state.

**One version, one line.** The status page's image is pinned inside the reconciler, by digest, like the base images: CI publishes the status page first, then builds the reconciler with that digest. `platform.yml` keeps `status.groups` but loses `status.image` (first accepted and ignored by a release, then taken out of the file: the schema refuses unknown fields, and both versions must read the same file), so the reconciler, the status page and the base images are always the set that was tested together. Today the two images are published side by side and written on two lines, which a hand edit or a half-applied update can split.

### 9. A numbered contract between the platform and the apps

What an app relies on from the platform is a contract with a number. **Contract 1** is what exists today: the port and the health endpoint, the variables the platform provides (`DATABASE_URL`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `MCP_RESOURCE`, `SESSION_SECRET`), the claims of a Pocket ID sign-in the `oidc` layer reads (`sub`, `name`, `email`, `groups`), and additive migrations at startup (D19, D21).

**Why**: the miniature platform tests sign-in with the newest layers, while each app runs the layers of its last build, sometimes months old, and the server takes a release within a day when apps move once a month. A change of what apps see would break old apps without any test seeing it.

**The rule**: a change upstream (a Pocket ID major renaming a claim, say) is absorbed by the platform first, by configuring the part so apps see the same thing. Only when that is impossible does the contract change, and then by addition, like a migration:

1. a Bivouac release speaks contracts 1 and 2 for a transition;
2. the layer packages move to contract 2 inside the layer, so the app's code does not change: a minor version of the package, which apps take by themselves (part 3);
3. a later release drops contract 1, under the rule below.

**How long an old contract is kept** (the owner, 19 Dec. 2026):

- **at least three months** after the release that brings the new one, about three monthly updates for each app (part 3). Only a serious security flaw in the old contract itself shortens it. An upstream major that cannot serve the old contract waits out those months: the layers that speak both go first, the part moves after;
- **at two months, the server alerts**, naming each of its apps that does not speak the new contract yet, so a month is left to deal with it. The release list gives the date each contract arrived;
- **after three months, it is dropped when keeping it costs**: a few lines and a test can stay, duplicated code in sign-in goes;
- **an app that still depends on it is not broken**: its platform stays on its version, with an alert (below), and takes no more fixes until the app has moved.

Three months does not prove every app has followed: one whose tests fail, one outside the template, one with no token and a held platform do not move by themselves, and the project cannot see other people's platforms. Hence the alert and the check on each server.

**Who says what**: each layer package declares in its `package.json` the contracts it speaks (for example `"bivouac": { "contract": "1 || 2" }`); the app's build reads the installed layers and writes the contracts the app speaks as a label on its image, so nobody keeps it by hand. An image without the label speaks contract 1 (an app outside the template, D23, adds the label by hand when it moves). The release list (part 2) gives, for each release, the contracts it speaks.

**Where it is checked**: the server, before ringing the bell (part 2), compares the new release's contracts with the labels of the app images it runs. If an app speaks none of them, it does not ring and alerts, naming the app: the instance stays on its version until the app's layers move. The reconciler checks the same when it starts, for a version written by hand (`bivy pin`): it refuses the version (`refused.env`), with an alert. An app deployed with no contract the running platform speaks is not started, with an alert. So each instance drops an old contract only once all its own apps have left it.

**A possibility, not decided**: take sign-in out of the apps altogether with the `forward` mode (D10). Caddy, with Tinyauth, checks the sign-in with Pocket ID before a request reaches the app, and passes who is signed in as headers the platform controls. Apps would no longer talk to Pocket ID at all: a breaking change there would be absorbed in one place, tested on the miniature platform, with no app rebuilt, and the contract would shrink to a few headers, whatever the app's framework (D19). Its costs: apps isolated from each other first (D94), or one app could reach another without Caddy and claim to be anyone; a way for `/mcp`, where Claude signs in with its own token (D85); rule 6, since it is every app's sign-in; and the existing `oidc` apps moving over. Raised by the owner on 7 Dec. 2026.

### 10. The apps that already run keep working, with all their data

A condition on everything above, set by the owner on 18 Dec. 2026: every app already running must be able to move to the new version with all its data. Its data may be converted on the way, by Claude, in a session; what is not acceptable is an app with no way across, or data lost. There are three kinds today: Nuxt apps on both layers (`platform` and `oidc`), a Nuxt app on `platform` alone with its own accounts (`local`, D97), and an app outside the template, with no layer at all.

**Nothing forces an app to move.** An app still on layers by commit (D80), or with no layer, speaks contract 1 (part 9) and keeps running as it is; it is only not updated by itself. Contract 1 is dropped from a platform only once none of its apps needs it. The packages can be taken one by one, so a `local` app takes the database and files without the sign-in. The libraries an app brings itself, Better Auth among them, stay its own.

**What an update taken by itself must never change**, because an app's data hangs on it (the first move to the packages keeps it too wherever it can, since a move that converts nothing is the safest):

- the tables: a package holds no table and no migration of an app's, and keeps the place where Drizzle records the migrations already applied. If that record were lost, the migrations would run again on a full database;
- the files: same volumes, same mount path (`/app/uploads`), same keys. The storage module moves into its package unchanged;
- the people: `sub` stays the one Pocket ID gave, and a `local` app's accounts stay in its own database;
- the secrets derived for an app (D14), so its database password and session key do not move. At worst, people sign in again.

**When one of these has to change, it is a conversion**: written as a script kept in Git, never typed by hand on the server; a major of the package, so no app takes it by itself; run by Claude in a session, with the owner's consent (D89). A Drizzle major that changes its record of migrations is the likely example.

**What each step must prove, before production:**

1. each existing app moves to the packages in its own PR, one at a time, after a successful `bivy backup`, first tried on a copy of its data: it starts, no migration runs again, every table has the same number of rows, every file is there (a conversion says beforehand which differences are expected). Going back is the previous image if no data was converted; otherwise the previous image and the backup, so the app stays closed to its users until the checks pass;
2. a Postgres conversion (part 7) compares every database before and after the load (tables, rows per table, sequences) **before any app restarts**; a difference counts as a failure, and the old volume takes over again;
3. `bivy rebuild --test` runs the new version with the real copies of every app before the first Postgres conversion, and before contract 1 is ever dropped.

**The limit**: "no data loss" rests on these checks and on the nightly copy. A bug that writes wrong data without failing anything would be found late; the copies (7 daily, 4 weekly, 6 monthly, D75) are what is left then.

### 11. Releases made on purpose, and two channels

Added on 19 Dec. 2026. A daily bell changes what publishing means: with every push to `main` published, every platform would restart on every commit, and a mistake would reach all of them the same day.

**A release is a deliberate act.** CI keeps publishing an image for each commit (`sha-<commit>`, for `bivy pin <commit>` and the tests), but only a release, made by a tag like `bivy`'s (D114), enters the release list.

**Two channels, the same rule for everyone** (the owner, 19 Dec. 2026, rather than making one instance an exception): `channel:` in `platform.yml`, `stable` by default.

- **`early`**: a release as soon as it is made. For whoever accepts finding a problem first, the project's own platform to begin with;
- **`stable`**: the same release, seven days later, unless it was withdrawn meanwhile. The very same image, never a rebuild. A serious security fix is marked urgent and reaches both at once.

Not called "nightly", which would announce a build of `main` every night; this is a real release, taken sooner. Going from `early` to `stable` never goes back a version: the platform waits until `stable` catches up. The delay is worth something only while at least one platform really runs on `early`, and only for what shows within a week.

**A release can be withdrawn**: marked in the list, it is offered to nobody any more. A platform already on it stays there until the next release, with an alert if the mark says it is harmful.

**Stepping stones.** A release that changes data for good (a Pocket ID major, a Postgres major, the end of a contract) is marked as a stepping stone: a platform that was off or held for months goes through each, one at a time, never over it. And **a release touches one delicate part at most**. Why: today, if one version brings a new Pocket ID and a Caddy that does not start, Pocket ID has already migrated its database when the version goes back for Caddy, and the old Pocket ID then refuses it: sign-in is down although Pocket ID was fine (read in `pass.ts` and `main.ts`, not seen happening).

**The list is a contract of its own**: old servers read it, so it only ever gains fields, and the images it names are never deleted. Each entry gives the version, commit, digest, date, contracts (part 9), and the marks urgent, withdrawn and stepping stone.

### 12. Guards a server keeps whatever version it runs

Added on 19 Dec. 2026. They must be on every server **before** the first delicate release: a version can only be stopped by a guard it already has.

1. **The format of the data is written on the server** (Postgres's major and volume, Pocket ID's major). A version that does not know that format does not start the databases, and alerts. Without this, going back to an older version after a Postgres conversion would silently serve old data, or create an empty volume once the old one is removed.
2. **A known database that has disappeared is never recreated empty.** The reconciler creates a missing database (`ensureDatabase`), right for a new app and wrong for an old one: the app would start empty, and the nightly copies would slowly fill with emptiness. It keeps the list of the databases it has created; one of them missing stops that app and alerts. `bivy rebuild` and the restores are the ways to bring it back.
3. **Only a real failure refuses a version.** A failed download is tried again on later passes, with an alert if it lasts a day.
4. **What is placed on the host follows too.** The fallback script knew only `sha-` tags while `platform.yml` had named `v1.0.<n>` ones since 21 Nov. 2026, so a version crashing at start would not have been rolled back (found and fixed in the monorepo on 19 Dec. 2026, D61). Running servers still have the old script. At the least, the reconciler must say when the host's files are not those of its version; how they get replaced is to be settled.
5. **Alerts that can wait come weekly, not daily** (held, an old contract at two months, an outdated app): repeated every day for a month, they teach people to ignore the others.
6. **`bivy` says when it is outdated**: it is installed by hand on a computer and used every three months, often older than the platform it acts on. It compares itself with the version the platform needs and gives the command to update; `bivy rebuild` and `bivy restore` refuse to run when too old.

## Order of work

1. The fallback script on running servers, then the guards of part 12 and deliberate releases (part 11), while releases still go through Renovate.
2. Pocket ID: part 5, then version 3, the first real test.
3. Checks and verdict (part 6), going back for apps (part 3).
4. The bell and the workflows (parts 2 to 4), the packages (D116), the contract (part 9) from the first package on.
5. Postgres (part 7) last: its first conversion needs everything above.

## Accepted risks, with how likely they are

1. **We trust the Bivouac project without review.** Whoever controls the monorepo's `main` (its owner's GitHub account) decides what every server runs. *Already true today* through Renovate's auto-merge; reusable workflows (parts 2 to 4) add write access to instances, which that person could obtain anyway through a reconciler release. Likelihood: low (one account with two-factor authentication; also Mend's app, which auto-merges on the monorepo, and the CI's test jobs, whose `actions/*@v7` are not pinned by commit, unlike the publish jobs); impact: every instance.
2. **A release breaks an app without breaking Pocket ID.** The checks of part 6 alert; the fix is a session. Likelihood: a few times over years; impact: one app down until fixed.
3. **Someone who can push to an app repo deploys what they want.** Already true today when the layers are unchanged (D64, D86); part 4 adds the case where they claim a layers release. They are, by D92, people trusted with the server. Likelihood: low; impact: that app, and through it whatever the app can reach.
4. **The update stops running** (an Actions outage, a workflow disabled, a token revoked). It alerts at once when the server's call is refused, after three days when the instance did not move, after a week for an app. Likelihood: low; impact: updates late.
5. **A Postgres major has a defect found after the old volume is removed.** The fix is the nightly copy, by hand, losing what changed since. Bounded by the year's wait and the weekly restore test before removal. Likelihood: very low; impact: every app's data back to a night.
6. **An automatic Pocket ID restore goes wrong** (part 5.3). Bounded by its trigger (Pocket ID never healthy) and by the closed door (nothing can be added meanwhile). Likelihood: very low; impact: sign-in down until a session, with an alert.
7. **Someone who controls the server uses its tokens.** On the instance and the app repos, they can start the workflows (harmless for the update ones: they take only published releases), cancel or disable them, or delete their run logs; a frozen instance is reported by the 45-day alert. They already hold far more: the server is game over. Likelihood: low; impact: updates stopped until the token is replaced.

## Still to check before building

- Settled in GitHub's docs (19 Dec. 2026): a private repo can call a reusable workflow of a public one, and the called workflow's `GITHUB_TOKEN` can have fewer permissions than the caller's, never more. So a later need for one more permission means editing the caller in every repo: the caller must ask for the right ones from the start.
- Pocket ID 3: whether its upgrade tool works on our Postgres and on the internal network, and whether it renames the tables our checks read (`public.users`). On the miniature platform.
- How npm's `min-release-age` (npm 11.10 or later) treats versions already in a lockfile, and how to exempt `@bivouacjs`.
- How the host's files can be replaced safely on a running server (part 12, point 4), with a rule 6 review: they run as root.
- The bell for apps (part 3): how the server learns an app's repo (from its image's name, or a label the build writes); that a token on "all repositories" also covers repos created later, and that an organization on GitHub Free can lift the 366-day limit (both from memory).
- That `npm install --ignore-scripts --package-lock-only` updates the lockfile without running any package's code, and how job 2 checks a provenance statement (`npm audit signatures`, from memory).
- That a fine-grained token's `workflow_dispatch` call starts a workflow on the default branch, and that the run's `GITHUB_TOKEN` keeps the permissions the workflow file sets, not the caller's token's.
- That `workflow_dispatch` from job 2 needs `actions: write`, and that `propose.yml` can tell such a dispatch from another trigger.
- Postgres: its support window (from memory: a major a year, five years of fixes), that `pg_dump` of an older major loads into a newer one, and whether a PostGIS minor (3.7 to 3.8) needs `ALTER EXTENSION ... UPDATE` in each database.

## History

- **First version**: replaced Renovate with our own workflows, auto-merged layer changes, restored Pocket ID's data on any failed check. Four reviewers (outsider, principles, security, reliability): partly aligned, partly aligned, two high security findings, "not now". Errors in it: `main` cannot be protected (verified), `validate.yml` was already reusable, runbook section 13 is a dependency audit, the 45-day alert does not cover a held major, the trial ends at the first pass.
- **Second version**: dropped everything automatic that touched trust or data; kept majors in the project, a copy before, checks that alert, and the quarterly verdict.
- **Third version** (this one), at the owner's request: back to automatic by default, judging each measure by how likely its threat is and whether it is already game over. Kept from the review: a write job that runs no fetched code; validation with both versions; never past a refused version; the automatic restore limited to a Pocket ID that never came up.
- **Review of the third version** (one security reviewer asked to judge likelihood, 6 Dec. 2026): "acceptable with the listed fixes", all applied above: no read of the status API from GitHub; job 2 of part 3 checks its input; a CI check that sign-in stays closed; part 5 compares with the dump, holds Pocket ID before handing back, waits longer, shares the backup lock, and names the paths it does not cover.
- **Added on 7 Dec. 2026**, with the owner: `forward` noted as a possibility to keep apps away from Pocket ID's changes (part 9); runtime-loaded layers served from the server considered and dropped (the layers are mostly server code, which cannot run in the browser, and code changing under an app without its tests would break every app at once). A numbered contract between the platform and the apps, declared by the layer packages (part 9), and the layers as npm packages (D116, parts 3 and 4). The server rings the instance's update workflow once a day instead of a monthly schedule on GitHub (part 2, accepted risk 7). The status page's image pinned inside the reconciler, so a version is one line (part 8). Postgres majors leave the user's list and are converted by the reconciler, a year after their release (part 7); `bivy pin` holds the whole of Bivouac and the monthly workflow respects it (part 8), since a pin today is overwritten by the next monthly update. Not reviewed yet.
- **Added on 18 Dec. 2026**, with the owner: what the packages cover (D116): the storage module and the libraries move into them, Pocket ID stays invisible to apps, Postgres is assumed rather than hidden, no adapter written in advance (part 3); the development and test tools are a package too, so a layers release no longer breaks tests copied into each app. Not reviewed yet. The same day, the server's bell extended to apps, in place of a monthly schedule on GitHub (part 3, accepted risks 4 and 7). Not reviewed yet either. One token per GitHub owner, an organization advised but never required (part 3). The apps that already run must keep working with all their data (part 10). A push package follows the first ones (D116, point 7).
- **Added on 19 Dec. 2026**, with the owner: how long an old contract is kept, three months at least, with an alert at two (part 9). Not reviewed yet.
- **Refined on 19 Dec. 2026**, with the owner, by reading the design against the code: deliberate releases with two channels, withdrawn releases and stepping stones (part 11); guards kept by every server (part 12); the door closed during a Pocket ID upgrade, in place of comparing users (part 5); skipping apart from holding, and no going back past a stepping stone (part 8); rings that lead nowhere reported within days, at working hours and after a good backup (part 2); the files tested are the files committed, and an app goes back by itself (part 3); an order of work. Pocket ID 3 read as the first case. Not reviewed yet.
