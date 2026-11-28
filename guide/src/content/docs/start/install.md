---
title: Install bivy
description: Put the bivy command on your computer, from Bivouac's source.
sidebar:
  order: 1
---

`bivy` runs on your computer, never on the server. It is not on npm yet: until it is, you build it from Bivouac's source, once, in a few minutes.

## What you need

- **Node.js 26 or later**: `node --version` shows it. npm only warns about an older one, and the build may then fail.
- **git**, with your name and address set: `git config --global user.name` and `git config --global user.email`.
- **Docker**, installed and started: `bivy` runs some of its tools in containers.
- **An SSH client**, the `ssh` command, as macOS and Linux have.

## Install

Clone the source into a folder you keep, then build and link it:

```sh
git clone https://github.com/chamboug/bivouac.git
cd bivouac
npm ci
npm run build
cd packages/bivy && npm link
```

`npm link` puts `bivy` in npm's global folder, pointing to this copy: keep the folder where it is. `bivy init` also reads the instance repository's template from it.

Check it works:

```text frame="terminal"
$ bivy --help
Usage: bivy <command> [instance-dir]

Commands:
  validate [dir]              check an instance repo (manifests, keys, secrets, Butane, Caddyfile)
  …
```

## Update

From the `bivouac` folder:

```sh
git pull
npm ci
npm run build
```

The link stays: `bivy` now runs the new version.

## If something goes wrong

| What you see | What it means, and what to do |
|---|---|
| The shell says `bivy` is not found | npm's global folder is not on your `PATH`. `npm prefix -g` shows that folder: add its `bin` folder to your `PATH`, then open a new terminal. |
| `npm link` is refused for lack of permission | npm's global folder belongs to another user. Reinstall Node.js with a version manager, as npm's documentation advises, rather than using `sudo`. |

## See also

- [Your first platform](../first-platform/): what to do next, from an empty Hetzner project to your first app.
