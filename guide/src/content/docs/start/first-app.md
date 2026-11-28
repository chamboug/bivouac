---
title: Put an app online
description: Make an app with Claude Code, put it on your platform, then ship its new versions.
sidebar:
  order: 3
---

An app on Bivouac has its own GitHub repository, private unless you choose otherwise. GitHub builds it into an image, and a short file in your instance repository, its *manifest*, tells the server to run it at `https://<app>.apps.example.org`, with its own database and sign-in.

## Before you start

- The platform downloads private app images from GitHub with a token: set it up with [`bivy configure images`](../../commands/configure/), unless you did during `bivy init`. A public image needs no token.
- On your computer: Claude Code, git with a way to push to GitHub, Node.js 26 or later, and Docker running, to try the app before it goes online.

## 1. Make the app

Install Bivouac's plugin once, in a Claude Code session:

```text
/plugin marketplace add chamboug/bivouac
/plugin install bivouac@bivouac
```

Then say "new app", or run `/bivouac:new-app`. Claude agrees on the app with you, its name, who may use it and what it keeps, creates its GitHub repository, and builds it on your computer, where you try it in your browser. Nothing leaves your computer until you agree.

The app's name becomes its address, its repository and its database at once: choose it with care.

## 2. Its first image

When you are happy with the app, it is pushed to GitHub. GitHub tests it and builds its image, named after the commit: `ghcr.io/<account>/<app>:sha-<commit>`. The plugin finds it for you.

## 3. Tell the server about it

The server runs an app once your instance repository holds its manifest, `apps/<app>.yml`. The plugin writes it with you:

```yaml
# Recipes: the family's recipes.
name: recipes
image: ghcr.io/you/recipes:sha-1a2b3c4
database: {}
auth: oidc
groups: [recipes, recipes-admin]
volumes: { uploads: /app/uploads }
```

- `groups`: who may sign in. The server creates groups that do not exist yet; put people in them in Pocket ID.
- `volumes`: only if the app stores files. They are backed up every night, with its database.

Check the repository with [`bivy validate`](../../commands/validate/), then commit and push. Within a few minutes, the server creates the database and the sign-in, and starts the app. [`bivy status`](../../commands/status/) shows it.

Sign in at `https://<app>.apps.example.org` and try it.

## 4. New versions

Each push to the app's `main` builds a new image. To put it online, change the `image:` line of the manifest to the new one, then push your instance repository.

Or let GitHub do it: in the app repository's settings, Secrets and variables, Actions, add

- a variable `INSTANCE_REPO`: your instance repository, as `owner/name`;
- a secret `BIVOUAC_DEPLOY`: a fine-grained GitHub token limited to your instance repository, with Contents and Pull requests in read and write.

Each new image then opens a pull request on your instance repository. It merges by itself once its checks pass, when only the image changed and the app's shared sign-in code did not; otherwise it waits for you to merge it.

:::caution
Anyone who can push to the app's repository can read that token, and through it change everything your server runs. Set it only on repositories where everyone who can write is someone you trust with the server.
:::

## See also

- [`bivy exec`](../../commands/exec/): run a command in an app's container.
- [`bivy restore`](../../commands/restore/): bring an app's data back from a backup.
