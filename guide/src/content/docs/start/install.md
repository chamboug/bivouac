---
title: Install bivy
description: Put the bivy command on your computer, from npm.
sidebar:
  order: 1
---

`bivy` runs on your computer, never on the server. It is published on npm as `@bivouacjs/cli`.

## What you need

- **Node.js 24 or later**: `node --version` shows it. npm only warns about an older one, and `bivy` may then fail.
- **git**, with your name and address set: `git config --global user.name` and `git config --global user.email`.
- **Docker**, installed and started: `bivy` runs some of its tools in containers.
- **An SSH client**, the `ssh` command, as macOS and Linux have.

## Install

```sh
npm install -g @bivouacjs/cli
```

The command is called `bivy`. Check it works:

```text frame="terminal"
$ bivy --help
Usage: bivy <command> [instance-dir]

Commands:
  validate [dir]              check an instance repo (manifests, keys, secrets, Butane, Caddyfile)
  …
```

To try it without installing anything, `npx @bivouacjs/cli --help` runs the latest version once.

## Update

```sh
npm install -g @bivouacjs/cli@latest
```

`npm ls -g @bivouacjs/cli` shows the version you have. Updating `bivy` changes nothing on your server: it keeps running as it is.

## If something goes wrong

| What you see | What it means, and what to do |
|---|---|
| The shell says `bivy` is not found | npm's global folder is not on your `PATH`. `npm prefix -g` shows that folder: add its `bin` folder to your `PATH`, then open a new terminal. |
| `npm install -g` is refused for lack of permission | npm's global folder belongs to another user. Reinstall Node.js with a version manager, as npm's documentation advises, rather than using `sudo`. |

## See also

- [Your first platform](../first-platform/): what to do next, from an empty Hetzner project to your first app.
