---
title: bivy pin
description: Hold your platform on one version of Bivouac, or take the newest one now.
---

`bivy pin` chooses which version of Bivouac your platform runs: a version you name, held there until you say otherwise, or the newest one. It writes that version into `platform.yml`, checks the result, and leaves the commit to you.

## Usage

```sh
bivy pin <version> [--instance <dir>]
bivy pin <commit> [--instance <dir>]
bivy pin latest [--instance <dir>]
```

Run it on your computer, from the folder of your instance repository, or pass that folder with `--instance`. It needs an internet connection and Docker running (for the checks of `bivy validate`). It does not connect to your server.

| Argument or option | What it does |
|---|---|
| `<version>` | A release of Bivouac, like `1.0.130`. The platform stays on it. |
| `<commit>` | A commit of the `main` branch of the Bivouac repository, whose checks are green: its hash, at least 7 characters. The platform stays on it. |
| `latest` | The newest release. The platform then takes the next ones by itself again. |
| `--instance <dir>` | Your instance repository, if you are not in its folder. |

## When to use it

Rarely. Once the token of [`bivy configure updates`](../configure/#updates) is set, the server takes new versions by itself.

Use it when:

- a version causes a problem: hold the one before until it is fixed;
- you cannot wait for the next working day: `bivy pin latest`;
- you want to leave a version you were held on: `bivy pin latest`.

A platform held on a version receives nothing new, security fixes included. After 45 days, an alert reminds you of it.

## What it does

1. It finds the exact fingerprint (digest) of the version, so that the server runs those exact files and nothing else.
2. It replaces one line of `platform.yml`, the `image:` line of the `reconciler` block, and writes `# held by bivy pin` at its end, or takes that mark away with `latest`. The rest of the file is left as it is. That one line names every part of the platform: the status page, Caddy, Postgres and Pocket ID come with it.
3. It runs the checks of `bivy validate`. If they fail, `platform.yml` is put back as it was.
4. It prints the old and the new value.

It does not commit or push. The server moves within a minute once you commit and push the change to your instance repository.

## Example

```text frame="terminal"
$ bivy pin 1.0.130
✓ Instance is valid: 2 app(s), 0 site(s), 1 SSH key(s).

✓ reconciler.image in platform.yml:
  was  ghcr.io/example/bivouac-reconciler:v1.0.140@sha256:35ff1edf4de10de71730ee923e5279ded11ea0fc41629cde30b706966f129c57
  now  ghcr.io/example/bivouac-reconciler:v1.0.130@sha256:a23a4dea0123ccd5a7d41e2ce1684b376894e6c6c06f8b4005f81477048af358 (held)

Held: no update, security fixes included, reaches the server until: bivy pin latest
Nothing is committed or pushed: the server moves once this change is on main.
The way back: git checkout platform.yml before the commit; after it, git revert.
```

Then commit and push `platform.yml`:

```sh
git commit platform.yml -m "Hold Bivouac 1.0.130"
git push
```

If the version is already the one in `platform.yml`, `bivy pin` says `nothing to change` and changes nothing.

The command exits with `0` when `platform.yml` holds the version asked for, and `1` otherwise.

## If something goes wrong

Going back to a version from before an upgrade of Pocket ID, the sign-in service, also needs its database from before: see [`bivy restore`](../restore/).

| The message says | What it means, and what to do |
|---|---|
| <samp>Which version? bivy pin &lt;version&gt; (like 1.0.130), bivy pin &lt;commit&gt;, or bivy pin latest.</samp> | Give one version, and nothing else. |
| <samp>'…' is not a commit: give its hash (at least 7 characters), as in git log.</samp> | Give a version number, a commit's hash, or `latest`, not a branch name. |
| <samp>No … for ghcr.io/…: not a release, or a commit whose image CI has not published (yet).</samp> | That version does not exist, or its checks are still running. Look at the releases, or wait for the green check on GitHub. |
| <samp>The list of releases answered …: nothing was changed.</samp> | GitHub did not give the list of versions. Try again later. |
| <samp>With the new version the instance is not valid (above): platform.yml is back as it was.</samp> | The checks of `bivy validate` failed with the new line; their message is just above. Nothing was changed. If the problem is not in the new line, fix it first, then run `bivy pin` again. |
| <samp>GitHub could not be reached (…): nothing was changed.</samp> | Check your internet connection and try again. |
| <samp>No platform.yml in …: run bivy from the instance repo, or pass --instance &lt;dir&gt;.</samp> | You are not in your instance repository. Change to its folder, or pass it: `bivy pin <version> --instance <dir>`. |

## See also

- [`bivy validate`](../validate/): the checks `bivy pin` runs.
- `bivy status`: which version the server runs.
- [Glossary](../../reference/glossary/): *reconciler*.
