---
title: Your instance repository
description: What each file of your instance repository does, who writes it, and when the server applies a change to it.
---

Your instance repository is the private GitHub repository `bivy init` made for your platform. It describes the whole platform: its settings, its apps, who may log in to the server, and its secrets, encrypted. Nothing is configured on the server itself.

Every minute, the reconciler on your server reads the repository's `main` branch and makes the server match it. To change the platform, change a file, commit and push: the server follows within a minute. To undo a change, push the file as it was before.

## What is in it

| File or folder | What it is | Who writes it |
|---|---|---|
| `platform.yml` | The platform's settings. | `bivy init` and `bivy configure`; the update workflow or `bivy pin` for the version. |
| `apps/<app>.yml` | One file per app, its *manifest*: the server runs what it describes. | You or Claude, when an app is added; the app's own pull requests for each new version. |
| `secrets/platform.sops.yaml` | The platform's passwords, keys and tokens, encrypted. | `bivy init`, `bivy configure`, `bivy secret set`. |
| `secrets/apps/<app>.sops.yaml` | An app's own secrets, encrypted, if it has any. | You, with `sops edit` (see below). |
| `.sops.yaml` | Which age key the secrets are encrypted for. | `bivy init`. |
| `ssh-keys.yml` | The SSH keys allowed to log in to the server. | `bivy init`; then you, carefully. |
| `butane/server.bu` | How a new server starts the first time. | `bivy init`. Never by hand. |
| `.github/workflows/` | The checks run on each push, the updates of Bivouac, and the merge of app versions. | The template. Never by hand. |
| `sites/` | Reserved for static websites, not available yet. | Nobody yet. |
| `OPERATIONS.md` | A log of what was done on the server, when and why. | Whoever acts on the server, Claude included. |
| `CLAUDE.md` | Instructions for Claude, pointing to Bivouac's documentation. | The template. |

Nothing in this repository is a secret in clear text, so a copy of it reveals your configuration but no password. Keep it private all the same: it lists your apps, their users' groups, and your server's address.

## platform.yml

The platform's settings, in a few lines:

```yaml
domain: apps.example.org
repository: git@github.com:you/bivouac-platform.git

reconciler:
  image: ghcr.io/chamboug/bivouac-reconciler:v1.0.124@sha256:a23a…

status:
  groups: [admins]

mail:
  host: smtp.example.net
  from: platform@example.org
  user: platform@example.org

backup:
  repository: s3:https://s3.eu-central-003.backblazeb2.com/my-bucket
```

| Key | What it says |
|---|---|
| `domain` | The platform's domain: each app is served at `<app>.<domain>`. Set once by `bivy init`: the passkeys of the sign-in service are bound to it. |
| `repository` | This repository's SSH address. The server reads it with a key that cannot write. |
| `reconciler.image` | The exact version of Bivouac the server runs, every part included. The update workflow moves it; the server then updates itself. `# held by bivy pin` at the end of the line keeps it there. |
| `status` | The status page at `status.<domain>`, and the groups allowed to see it. |
| `mail` | The mailbox the sign-in service sends mail from. Its password is in the secrets. |
| `backup` | Where the nightly backups go. Its keys and the backups' password are in the secrets. |

`status`, `mail` and `backup` are there once set up, during `bivy init` or with `bivy configure`. During `bivy init` only, an `auth.setupFrom` line opens the sign-in service's first-admin page to your address; `bivy init` removes it once your account exists.

## Apps

Each app has a manifest, `apps/<app>.yml`. The file's name is the app's name:

```yaml
name: recipes
image: ghcr.io/you/recipes:sha-556bfb1
database: {}
auth: oidc
groups: [family]
volumes: { photos: /app/uploads }
```

This one runs the image `recipes:sha-556bfb1` at `https://recipes.apps.example.org`, with its own database and a folder for its files, open to the members of the group `family` once signed in. [Put an app online](../../start/first-app/) shows how a manifest is written, and how a new version of the app reaches it.

Removing an app is not fully supported yet. Its database and files leave the nightly backups as soon as its manifest is gone: take a last copy of them first.

## Secrets

Passwords, keys and tokens are kept in the repository too, encrypted with *SOPS*. SOPS encrypts the values of a YAML file and leaves the names readable:

```yaml
mail:
    password: ENC[AES256_GCM,data:…,type:str]
backup:
    restic_password: ENC[AES256_GCM,data:…,type:str]
```

So the history shows which secret changed, and when, without showing any value.

The values are encrypted for your *age key*, a key `bivy init` made and showed you once. It is kept in three places: in your password manager, on your computer in `~/.config/sops/age/keys.txt`, and on the server. Never in GitHub. Without it, nobody can read the secrets, you included: if the server and your computer are both lost, the key in your password manager is the only way back.

**The platform's secrets**, `secrets/platform.sops.yaml`: change one with [`bivy secret set`](../../commands/secret-set/), never by hand. A part you skipped during `bivy init` is added with [`bivy configure`](../../commands/configure/).

**An app's own secrets**, `secrets/apps/<app>.sops.yaml`: a value only that app needs, such as a token for an outside service. Each name becomes one of the app's environment variables, in upper case: `WEATHER_API_TOKEN: "…"`. No `bivy` command writes them yet: edit the file with the `sops` tool, installed on your computer, from the repository's folder:

```sh
sops edit secrets/apps/recipes.sops.yaml
```

`sops` opens the file decrypted in your editor and encrypts it again when you save. Never write a value in a file outside it, or in a chat. Once pushed, the app restarts with the new value. The names the platform already gives an app, such as `DATABASE_URL`, are refused. When you remove an app, remove its secrets file in the same commit.

## SSH keys

`ssh-keys.yml` lists the public keys allowed to log in to the server, one per computer:

```yaml
keys:
  - name: alex-laptop
    key: ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA… alex@laptop
```

Once pushed, the server applies the list within a minute. A list that is empty or holds a damaged key is refused, an alert reaches your phone, and the server keeps the previous list.

Change it with care: a mistake can lock you out of the server. Add the new key, check you can log in with it, and only then remove the old one. Only ever a `.pub` file goes here, never a private key.

Whoever can push to this repository can add a key here, and so log in to the server. Give write access to nobody you would not give the server.

## The checks

Each push and each pull request runs the *Validate* check on GitHub: manifests, keys, secrets' names and the server's start file. A change it refuses is shown in red on the pull request, with the reason. Run the same checks on your computer before pushing, with [`bivy validate`](../../commands/validate/).

A pull request that only moves one app to its new image merges by itself once Validate is green, unless the app's sign-in code changed. Anything else waits for you to merge it.

## Updates

The *Update* workflow moves the platform to the newest version of Bivouac. The server starts it when a version is out, on a weekday during the day, if the last backup went well. It checks that your configuration suits the new version, then changes one line of `platform.yml`, and the server installs it.

It needs the token of [`bivy configure updates`](../../commands/configure/#updates). You can also start it by hand, from the repository's Actions tab. If you hold a version with [`bivy pin`](../../commands/pin/), it changes nothing.

## What applies when

| You change | The server applies it |
|---|---|
| `platform.yml`, a manifest, a secret | Within a minute: the reconciler's next pass. An app restarts when its manifest or its secrets change. |
| `ssh-keys.yml` | Within a minute. |
| `butane/server.bu` | Only when a server is created, with `bivy init` or `bivy rebuild`. |
| `OPERATIONS.md`, `CLAUDE.md` | Never: the server does not read them. |

[`bivy status`](../../commands/status/) shows which commit the server applied last, and whether it went well.

## See also

- [`bivy secret set`](../../commands/secret-set/): change one of the platform's secrets.
- [`bivy validate`](../../commands/validate/): check the repository before pushing.
- [Glossary](../glossary/): *reconciler*, *pass*, *SOPS*, *age key*.
