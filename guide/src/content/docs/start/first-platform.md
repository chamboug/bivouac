---
title: Your first platform
description: From an empty Hetzner project and a domain to a running platform and its first app.
sidebar:
  order: 2
---

This page is the path from nothing to a platform you can keep data on, in the order to follow. Each step links to the page that tells it in full.

## Before you start

Have these ready:

- **A Hetzner account** and a new, empty project for the platform. The server is billed by the hour; [`bivy init`](../../commands/init/) shows the price before creating anything.
- **A domain of your own.** If its DNS is at OVHcloud, `bivy` writes the records itself; anywhere else, it shows them and you create them.
- **A GitHub account**, with this computer's SSH key on it.
- **A password manager**, for the keys `bivy` shows only once.
- For **backups**: an empty, private bucket on S3-compatible storage, such as Backblaze B2, and its key.
- For **alerts** on your phone: a Pushover account and a healthchecks.io account.
- For **mail** from the sign-in service: a mailbox that sends over SMTP.

The last three can wait: `bivy init` lets you set each one up later.

## 1. Install bivy

Follow [Install bivy](../install/).

## 2. Make the platform

Run [`bivy init`](../../commands/init/) in a terminal and answer its questions. It takes about 35 minutes, at the computer: along the way it asks you to create a repository on GitHub, add a key to it, and create your account in your browser.

When it shows the age master key, and the restic password if you set up backups, put them in your password manager before you type `stored`. Keep your GitHub account's recovery codes there too. With these three, the platform can be brought back even if your computer is lost.

## 3. Add what you left for later

For each part you answered `later` to, run [`bivy configure`](../../commands/configure/) from your instance repository's folder:

```sh
bivy configure backups
bivy configure alerts
bivy configure mail
```

Set up backups before you keep any data you care about on the platform. Without alerts, nobody is told when a backup fails or the server goes silent.

## 4. Check the platform

```sh
bivy status
```

[`bivy status`](../../commands/status/) shows the server's state in one screen and lists what needs a look. It only reads.

Then make a first backup with [`bivy backup`](../../commands/backup/), rather than waiting for the night, and watch it to its end.

## 5. Your first app

Apps are made with Claude Code and Bivouac's plugin, on your computer. Install the plugin once, in a Claude Code session:

```text
/plugin marketplace add chamboug/bivouac
/plugin install bivouac@bivouac
```

Then say "new app", or run `/bivouac:new-app`. It takes you from the idea to the app's first sign-in, at `https://<app>.apps.example.org`.

## Then

- When something needs you, an alert on your phone says so. Start with [`bivy status`](../../commands/status/).
- Every three months, run [`bivy rebuild --test`](../../commands/rebuild/): it proves the platform can come back from its backups, without touching your real server. The platform reminds you when it is due.
