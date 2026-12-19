# Proposal: a platform you never have to update

Status: **decided by the owner on 6 Dec. 2026 as D115; steps 1 to 3 of its order of work are built on the branch `self-updating-platform` (19 Dec. 2026), except what only the owner can do; of step 4, parts 2 and 8 are built on the branch `instance-updates`, the packages (D116) on `app-packages`, parts 3 and 4 are not.** This file is its design. Rewritten on 19 Dec. 2026 around the normal case: what is built now, what waits for a need, and what happens when something fails. Part numbers are unchanged, since other documents cite them. The longer version, with every deferred detail, is in Git: `git show f8453e1:docs/proposals/self-updating-platform.md`.

## In normal times

1. The project prepares a release about once a month: newer base images, fixes, sometimes a new major of Pocket ID or Caddy. It is tested on the miniature platform, with a real sign-in into an app, then published on purpose.
2. Within a working day, each server sees it and asks its instance repo to take it. A workflow checks the configuration, commits one line, and the server installs the version a minute later.
3. Once a month, each app takes the newest shared packages and Nuxt fixes, runs its tests, and deploys itself.
4. Nobody does anything, and nobody is told anything.

This is what nearly every update looks like. A version that does not start should be caught on the miniature platform, before any server sees it.

What stays with the user:

| What | How often | Why it cannot go |
|---|---|---|
| Keep the age key, the backup password and the GitHub recovery codes | Once | They are what lets everything come back. |
| Run `bivy rebuild --test` and read its verdict | Every three months, reminded | It needs the age key and a Hetzner token, which stay off GitHub (D35). |
| Pay the server, the storage and the domain | Yearly | Outside Bivouac. |
| Answer an alert, each giving the command to run | Rarely | Something could not fix itself. |

Nothing to install beyond `bivy init`: no Renovate, no GitHub app. `bivy init` asks for one more token, the one the server uses to ring the bell (part 2).

## How we chose what to build

**By severity first, then by likelihood.** A breakdown that is visible and repairable (a service down for an hour) gets a simple answer: go back if that is easy, else an alert. Losing data without noticing gets a guard even if it is unlikely. Anything that only matters in a situation we are not in yet waits for it, with its trigger written down.

## To build now

### 1. Majors are the project's work

A major of Pocket ID, Caddy or restic is adopted in the monorepo: read, adapted, tested on the miniature platform, then released like any version, with a short note in the guide. Instances take every release; no version number waits for a human. CI also checks that sign-in stays closed as configured (no email login code, D37; no open sign-up), so a renamed Pocket ID setting cannot reopen them.

Postgres majors are the exception: **none is adopted before part 7 is built.**

### 2. The server rings, a workflow of our own updates the instance (replaces Renovate there)

**The bell.** Once a day, on a weekday between 9:00 and 17:00, the reconciler reads the release list the monorepo publishes. If it offers a newer release, neither refused there (`refused.env`) nor held (part 8), and the last nightly backup succeeded, it starts the update workflow of the instance repo (`workflow_dispatch`). It never writes to the repo: Git stays what says what runs.

- Its token is fine-grained, on the instance repo alone, **Actions: write** and nothing else, with no expiry, in SOPS; set by `bivy init` or `bivy configure updates`, checked with GitHub like the image token (D113). `repository_dispatch` would need Contents: write (verified, GitHub's docs, 7 Dec. 2026).
- A refused call alerts at once, with the command to run. Any other update that gets stuck is caught by the 45-day alert that exists today (D109), which measures the age of the running image: it works as long as the project releases at least once a month, and so also tells when the project goes quiet.
- Why not a schedule on GitHub: it disables scheduled workflows after 60 days without activity "in a public repository" and says nothing of private ones.

**The workflow.** `template/` ships a thin caller of a **reusable workflow in the monorepo**, so improving it needs no change in instances:

- **job 1, read-only**: finds the newest release in the list and validates the configuration with both the running and the new version (the two-step rule learned on 21 Nov. 2026, D109). It outputs the digest;
- **job 2, write** (`contents: write`): runs no fetched code; checks the digest's form and that it is in the list, and that `main` has not moved, then commits `reconciler.image`, the one line that names a version (part 8);
- one run at a time (`concurrency`). It does not read the server: the status API is internal and holds app logs (D96).

No workflow here uses `BIVOUAC_DEPLOY` or `secrets: inherit`.

### 3. Apps follow layer releases and Nuxt by themselves (replaces Renovate there)

The layers become npm packages under `@bivouacjs` (D116), carrying everything an app uses to talk to the platform. They do not cover Nuxt, which every page of an app is built on.

**So the same update also takes Nuxt's minor and patch versions**, with what Nuxt itself brings (added by the owner on 19 Dec. 2026; revises D81, where everything but the layers is frozen until the quarterly check). Someone who installs Bivouac will not maintain their apps, and a flaw in Nuxt would otherwise stay open until a person acts. A Nuxt major is a session. Not covered, and left to the quarterly verdict: Nuxt UI (a minor version can change how pages look, which tests do not see), the libraries an app adds itself, and apps built on something else than Nuxt.

**The server rings here too**, once a month, for each app whose image carries the label its build writes with its layers' version; an app without the label is not rung for. It rings even when the layers are current, since Nuxt may not be: a run that finds nothing newer commits nothing. Same kind of token, on the app repos. A refused call alerts, naming the app.

**One token per GitHub owner; an organization is advised, never required** (the owner, 18 Dec. 2026). A fine-grained token reaches the repos of a single account or organization, and GitHub Free has organizations with unlimited private repos (verified, 18 Dec. 2026):

- **personal account**: one token, on chosen repos or on all of them;
- **an organization kept for Bivouac** (advised): one token on all its repos, nothing to do per app;
- **both**: one token each. An app whose owner has no token works as usual and shows in the quarterly verdict.

An organization refuses by default tokens that live more than 366 days (verified): its owner changes that setting once, or the token expires every year. `bivy` says so when the token is set, and an end date is announced by an alert beforehand. Organization secrets do not reach private repos on GitHub Free (verified), so each app keeps its deployment secret.

The workflow, a reusable one like part 2's:

- **job 1, read-only, runs no fetched code**: moves each layer package to its newest version **within the same major**, accepting only versions published under `@bivouacjs` with a provenance statement naming the monorepo's publish workflow; moves `nuxt` and its own dependencies within its major; writes `package.json` and the lockfile without install scripts, leaving out third-party packages published in the last few days (npm's `min-release-age`);
- **job 2, read-only**: runs the app's tests on exactly those two files;
- **job 3, write, runs no fetched code**: commits the files of job 1, never anything job 2 produced, if `main` has not moved, then starts the build. `deploy.yml` must accept that dispatch, and `propose.yml` a build started by it from the same repo (both know only pushes today).

The layers and Nuxt are tried together; if the tests fail, the layers alone, so a Nuxt that breaks an app does not hold back a sign-in fix. A run whose tests fail both times commits nothing. A new major of a layer is never taken by itself: the app's code must change, which is a session. Both show in the quarterly verdict (part 6).

**An app whose new version does not start goes back to the previous one by itself.** Today it is stopped until its manifest changes (D21). Migrations being additive, the previous image runs on the migrated database. The server keeps the previous image, refuses the new one and alerts.

**The files an app copies from the template**: the workflows become thin callers of reusable ones; what cannot be shared (the `Dockerfile` and its Node major) is compared with the template in the quarterly verdict.

### 4. A deployment whose layers moved to a release merges by itself (revises D86)

`merge-deployments.yml` (a reusable workflow too) merges a deployment PR when the app's layers are unchanged **or** moved forward, within their major, to versions published under `@bivouacjs` from the monorepo (checked by their provenance). Like D86 today, it rests on what the app's CI says: a convenience, not a barrier.

### 5. Pocket ID: a copy before, and going back if it does not start

An older Pocket ID refuses a database migrated by a newer one, so going back needs a copy. When a reconciler version changes the Pocket ID image:

1. **close the door**: Caddy answers "back in a few minutes" on the sign-in address. The apps keep running for people already signed in, and nobody can add a user or a passkey that a return would lose;
2. stop Pocket ID and dump its database with `restore-pocket-id`'s checks (D110), as a restic snapshot tagged `pre-upgrade`, under the lock shared with the nightly backup. If the dump fails, the old Pocket ID starts again, the door opens, and an alert leaves;
3. start the new image; once it is healthy and serves its OIDC discovery on the internal network, open the door. This is the normal end, a few minutes later;
4. if it **never becomes healthy** (with a longer timeout than usual, so a slow migration is not taken for a failure): stop it, hold it stopped (`pocketIdHeld`), load the dump, put the previous reconciler back, which refuses the new version (`refused.env`), open the door and alert.

Nothing else is restored by itself. If Pocket ID came up and something fails later, or if the reconciler itself crashes on trial (the host script brings the previous one back, D61), the alert gives `bivy restore pocket-id --pre-upgrade`. The owner consents once, in this decision, to this one automatic restore (D89 otherwise asks each time).

**Pocket ID 3 is the first real case** (released on 10 Dec. 2026; its upgrade guide read on 19 Dec. 2026, not tried):

- the admin API moved (`/api/oidc/clients` becomes `/api/admin/clients`, and so on): the reconciler and `bivy login-link` must be adapted;
- `SMTP_ENABLED=true` must be set beside `UI_CONFIG_DISABLED`, or invitations stop leaving;
- its first start downloads an upgrade tool from GitHub and answers 503 until it is done: it needs the Internet and a long timeout;
- it runs as user 65532 and wants a cache folder;
- no end of support for version 2 was found: there is time to do it well.

### 6. Checks after an update, and a quarterly verdict

After a new version, each app's health endpoint is compared with before the update; a failure alerts, nothing is undone. Template apps' health endpoint also checks that sign-in is configured, through the layers.

`bivy rebuild --test` runs the same checks on the throwaway server and prints a verdict per app, adding what runbook section 13 does by hand: layers or Nuxt behind, and high or critical `npm audit` advisories, to be judged.

### 8. `bivy pin` holds the whole of Bivouac (revises D106)

`bivy pin <version>` writes one Bivouac version **and marks it held** in `platform.yml`; the bell and the workflow respect it. `bivy pin latest` removes the mark and takes the newest release. The 45-day alert says the instance is held, and on which version. A commit still works in place of a version.

There is no setting for one part's version, Postgres's included: a version is one set, tested as such.

**One version, one line.** The status page's image is pinned inside the reconciler, by digest, like the base images: CI publishes it first, then builds the reconciler with that digest. `platform.yml` keeps `status.groups` and loses `status.image` (first accepted and ignored by a release, then taken out of the file: both versions must read the same file).

### 10. The apps that already run keep working, with all their data

The owner's condition, set on 18 Dec. 2026: every app already running must be able to move with all its data, converted on the way by Claude if needed. There are three kinds today: Nuxt apps on both layers, a Nuxt app on `platform` alone with its own accounts (`local`, D97), and an app outside the template with no layer.

**Nothing forces an app to move.** An app on layers by commit (D80), or with no layer, keeps running as it is; it is only not updated by itself. Packages can be taken one by one.

**What an update taken by itself never changes**, because an app's data hangs on it:

- the tables: a package holds no table and no migration of an app's, and keeps the place where Drizzle records the migrations already applied;
- the files: same volumes, same mount path (`/app/uploads`), same keys;
- the people: `sub` stays the one Pocket ID gave, and a `local` app's accounts stay in its own database;
- the secrets derived for an app (D14).

**When one of these has to change, it is a conversion**: a script kept in Git, a major of the package, run by Claude in a session with the owner's consent (D89).

**How each app moves to the packages**: its own PR, one app at a time, after a successful `bivy backup`, first tried on a copy of its data: it starts, no migration runs again, every table has the same number of rows, every file is there. Going back is the previous image if no data was converted; otherwise the previous image and the backup, so the app stays closed to its users until the checks pass.

### 11. Releases made on purpose

With a daily bell, publishing every push to `main` would restart every platform on every commit. CI keeps publishing an image per commit (`sha-<commit>`, for `bivy pin <commit>` and the tests), but only a release, made by a tag like `bivy`'s (D114), enters the list.

- **At least one a month**, so that the 45-day alert keeps its meaning.
- **At most one delicate part per release**: if one version brought a new Pocket ID and a Caddy that does not start, going back for Caddy would leave the old Pocket ID in front of a migrated database (read in `pass.ts` and `main.ts`, not seen happening).
- **The list is read by old servers**: it only ever gains fields, and the images it names are never deleted. Each entry gives the version, commit, digest and date. Everything deferred below can be added to it later.

### 12. Three guards

Small, and useful whatever comes next:

1. **The fallback script** (D61) knew only `sha-` tags, so a `v1.0.<n>` version crashing at start would not have been rolled back. Fixed in the monorepo on 19 Dec. 2026, still to be replaced by hand on running servers (runbook section 8).
2. **A known database that has disappeared is never recreated empty.** The reconciler creates a missing database (`ensureDatabase`), right for a new app and wrong for an old one: the app would start empty, and the nightly copies would slowly fill with emptiness. It keeps the list of the databases it has created; one of them missing stops that app and alerts. `bivy rebuild` and the restores are the ways to bring it back.
3. **A failed download is tried again** on later passes, with an alert if it lasts a day. Today it refuses the version (`SelfUpdater.check`).

## Later, when the need comes

Agreed, not built. Nothing here blocks what is above, and each can be added without leaving an app or a server behind.

| What | Trigger | What to remember |
|---|---|---|
| **7. A Postgres major converted by the reconciler**, with the guard on the data's format | Before the first Postgres major is adopted, about a year after its upstream release | See below |
| **9. Two contracts at once** between the platform and the apps | An upstream change that the platform cannot absorb | See below |
| **Two channels**, `early` and `stable` seven days later | A second platform, run by someone else | `channel:` in `platform.yml`, `stable` by default, the same image on both, urgent fixes on both at once. With a single platform a delay protects nobody |
| **Withdrawn releases** | Same | Until then a bad release is replaced by the next one |
| **An alert when a base image is past its upstream end of life** | Same | A list kept in the monorepo. Until then the 45-day alert tells when the project goes quiet |
| **Stepping stones**: releases that cannot be jumped over | Before a second release that changes data for good, if a platform could miss the first | A mark in the list; the workflow takes them one at a time; `bivy pin` does not go back past one |
| **`bivy pin --skip`** | A refused release that a `bivy rebuild` would bring back | A refused version is already passed over by the server, which takes the next one |
| **Finer alerts** (an update stuck for three days, an app's for a week; weekly reminders) | The 45-day alert or the quarterly verdict once proved too late | |
| **Host files updated, or reported as outdated** | The next change to a file Ignition places on the host | They run as root: rule 6 review |
| **`bivy` says it is outdated** | The first command that needs a newer `bivy` | `bivy rebuild` and `bivy restore` refuse to run when too old |

### 7. A Postgres major (later)

In the Postgres image, the data directory carries the major (`PGDATA=/var/lib/postgresql/18/docker`, read in the image on 19 Dec. 2026): a new major started on the same volume would begin **empty**, beside the old data. So the project adopts none before this is built:

- at night after the backup, if the disk has room, apps and Pocket ID stopped: dump with the old image, load into a **new** volume with the new one, the old volume untouched;
- every database is compared (tables, rows per table, sequences) before any app restarts; a difference or a failure goes back to the old volume and the previous version, with an alert;
- the old volume is removed once the weekly restore test has passed, and `bivy rebuild --test` has run the new version on real copies before the first conversion;
- **the guard goes out in an earlier release than the conversion**: the server writes the format of its data (Postgres's major and volume), and a version that does not know it does not start the databases. A version can only be stopped by a guard it already has.

About a year after the upstream release, because a defect that silently damages data is what our tests cannot catch. Dump and load rather than `pg_upgrade`: one image at a time, and the old data stays untouched.

### 9. The contract between the platform and the apps (one now, two later)

**Contract 1** is what exists today: the port and the health endpoint, the variables the platform provides (`DATABASE_URL`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `MCP_RESOURCE`, `SESSION_SECRET`), the sign-in claims the `oidc` layer reads (`sub`, `name`, `email`, `groups`), and additive migrations at startup (D19, D21).

**Now, one thing**: a test on the miniature platform checks contract 1 as written here, not only through the newest layers, since apps run the layers of their last build. An upstream change is absorbed by the platform, so that apps see the same thing.

**Later, only if one cannot be absorbed**, the contract changes by addition:

1. a release speaks contracts 1 and 2; the layers move to 2 in a minor version, which apps take by themselves;
2. layer packages declare the contracts they speak and the app's build writes them as an image label. **No label means contract 1**, which is why nothing needs to be labelled today;
3. the server does not take a release that none of its apps' contracts fits, and alerts, naming the app;
4. the old contract is kept **at least three months** (the owner, 19 Dec. 2026), with an alert at two, less only for a serious flaw in it; then it is dropped when keeping it costs more than a few lines and a test.

**A possibility, not decided** (the owner, 7 Dec. 2026): take sign-in out of the apps with the `forward` mode (D10), so apps never talk to Pocket ID. It needs apps isolated from each other first (D94), a way for `/mcp` (D85), a rule 6 review, and the existing `oidc` apps moving over.

## If something fails

| What fails | Likely? | What happens |
|---|---|---|
| A new Caddy, or the same Postgres major, does not start | Rare | The previous version comes back by itself, with an alert (D61, D109, exists today) |
| A new reconciler crashes at start | Rare | Same, by the host script |
| A new Pocket ID does not start | Rare | Its copy and the previous version come back by themselves (part 5) |
| That restore fails too | Very rare | Sign-in is down until a session; the alert gives the command |
| A new version of an app does not start | Now and then | The app goes back to its previous version (part 3) |
| A new Nuxt breaks a page that no test covers | Now and then | Someone notices; going back is the previous image. An app's tests are worth what they cover |
| A release breaks an app in a way its health endpoint sees | A few times over years | An alert, a session |
| Updates stop | Rare | An alert at once if GitHub refuses the call, else within 45 days; nothing breaks meanwhile |
| Wrong data written without any error | Very rare | Found late; the nightly copies (7 daily, 4 weekly, 6 monthly, D75) are what is left |

**Accepted on trust**, all already true today:

- whoever controls the monorepo's `main` decides what every server runs (one account with two-factor authentication; also Mend's app, which auto-merges there, and CI's test jobs, whose `actions/*@v7` are not pinned by commit);
- whoever can push to an app repo deploys what they want (D64, D86, D92);
- whoever controls the server can start, cancel or disable the workflows with its tokens; they already hold far more.

## Order of work

1. The fallback script on running servers, the two other guards (part 12), and deliberate releases (part 11), while releases still go through Renovate.
2. Pocket ID: part 5, then version 3, the first real test.
3. Checks and verdict (part 6), going back for apps (part 3).
4. The bell, the workflows, Nuxt's fixes and `bivy pin` (parts 2 to 4, 8), with the packages (D116). The largest step: **we take stock with the owner before starting it**. Renovate works meanwhile, and each step before is worth having on its own.

Each part is tested on the miniature platform, where **each failure it guards against is caused for real** (a Pocket ID that does not start, a database that disappears, a download cut short): a safety net never tried does not count. The fallback script stayed broken for four weeks unseen. Everything that adds a token or a workflow with write access gets the rule 6 review: the bell, and what was added since 7 Dec. 2026, have not had it yet.

## The code it rests on (verified, 6 and 19 Dec. 2026)

- Base image versions are pinned in `packages/manifest/src/platform.ts` and baked into the reconciler image: one version is one coherent set.
- The server moves when `reconciler.image` in `platform.yml` changes; Renovate writes it monthly and merges when Validate is green. In app repos, Renovate moves `layersCommit` (D81).
- A new reconciler is on trial until its first pass that does not ask for a restart (`selfUpdater.confirm()`, `packages/reconciler/src/main.ts`).
- `validate.yml` in the instance is a read-only reusable workflow; `merge-deployments.yml` is a local copy (D86).
- A private repo on GitHub Free cannot protect `main` (D64, D95). It can call a reusable workflow of a public repo, whose token never has more permissions than the caller's (GitHub's docs): the caller must ask for the right ones from the start.
- `propose.yml` runs only after a build started by a push. Every push to `main` publishes a reconciler `v1.0.<n>` (`ci.yml`).
- What Ignition places on the host is written once, at installation.

## Still to check before building

- Pocket ID 3: whether its upgrade tool works on our Postgres and on the internal network. On the miniature platform.
- npm: which command moves `nuxt` and its own dependencies in the lockfile and nothing else; how `min-release-age` (11.10 or later) treats versions already in a lockfile and how to exempt `@bivouacjs`; that `npm install --ignore-scripts --package-lock-only` runs no package's code; how to check a provenance statement (`npm audit signatures`, from memory).
- Done, 19 Dec. 2026, in GitHub's docs: starting and enabling a workflow both need Actions: write, and a link fills in the page that makes a fine-grained token.
- GitHub: that a fine-grained token's `workflow_dispatch` starts a workflow on the default branch with the permissions the workflow file sets; that job 3's dispatch needs `actions: write`; that a token on "all repositories" covers later ones, and that a free organization can lift the 366-day limit (both from memory).
- How the server learns an app's repo (from its image's name, or a label the build writes).
- For part 7, when its time comes: Postgres's support window, a dump loading into a newer major, and whether a PostGIS minor needs `ALTER EXTENSION ... UPDATE`.

## History

- **6 Dec. 2026**: three versions in a day. The first was judged "not now" by four reviewers (two high security findings); the second was too cautious for the owner; the third, automatic by default with proportionate security, was reviewed ("acceptable with the listed fixes", all applied) and decided.
- **7 and 18 Dec. 2026**, with the owner: the contract, the bell in place of a schedule on GitHub, one version on one line, Postgres majors converted by the reconciler, the layers as npm packages and what they cover (D116), the condition on existing apps.
- **19 Dec. 2026**, with the owner: read against the code, which added channels, guards and stepping stones. The same day the owner found the document worrying for failures that are unlikely if the work is done well. Rewritten around the normal case; what only matters in situations we are not in yet was deferred, each with its trigger. Nuxt's minor and patch versions added to part 3.
