---
title: Why Bivouac
description: What Bivouac is for, what it gives you, and what it is not.
sidebar:
  order: 0
---

Making an app has become easy; keeping it alive has not. Bivouac hosts your apps on a server that protects and updates itself, backs them up every night, and runs all of them for the fixed price of one small server.

## Why now

Keeping an app online means a secure web address, a database, sign-in for the right people, backups, and security updates, for as long as the app lives. Security updates are no longer optional: AI is now used to find flaws at scale, and fixes keep coming. A server left without updates, because updating takes time or might break something, is an open door.

The usual answers each fall short:

- **Hosted services** charge for each app, and your data lives with them.
- **Platforms set up by clicking through a web interface** keep their configuration nowhere but on the server. The day the server is gone, nobody remembers what was clicked.
- **Doing it all by hand** is a job of its own.

## What Bivouac gives you

### A secure server you never have to think about

The server runs [Flatcar Container Linux](https://www.flatcar.org/), an immutable system: it is not a pile of packages changed one by one, but a whole read-only system, the same on every server, with your apps in containers beside it. An update is a complete new copy of the system, written next to the one running. The server restarts on it at night, about a minute offline, and if the new copy does not start, it goes back to the previous one. Updating is no longer a risk to weigh, so it happens on its own, every time.

The platform's own parts move to their new versions once a month, in small steps, so there is never a big jump after years of neglect. If an update breaks the web front door or the database, the platform goes back to the version before, and you get an alert.

The server shows the internet only what it needs: the web, and SSH with keys only, never a password. Each app has its own database, which the others cannot open. Whether your server is up to date and safe is no longer a question you ask yourself.

### Data that is safe, and a server you can lose

A backup leaves the server every night, and a restore is tested every week. The server cannot delete its own backups, even if someone breaks into it.

The whole configuration lives in a Git repository. If the server is destroyed, one command, [`bivy rebuild`](../../commands/rebuild/), brings it back from Git and the backups. Its test run, `bivy rebuild --test`, proves it every three months.

### Light, so it costs little

One small server, at a fixed price, holds all your apps: adding one costs nothing more while it has room. To get there, Bivouac makes a few choices for you: one database server shared by every app, each in its own corner; apps built by GitHub, never on the server; and one technology for the app template. A fixed technology is no constraint when AI writes the code: it adapts without effort.

### Apps that are quick to make and feel like real apps

Every app starts from a ready-made template and builds on shared building blocks: sign-in, database, health checks, access for Claude. A fix in a block reaches every app.

An app is a PWA, a web app you install on your phone from the browser. It feels close to a native app, without an app store review and without a separate Android or iOS build, and it is up to date as soon as you publish. With AI, this costs almost nothing extra.

### Each app chooses who gets in

By default, an app is for the people you invite: one account for every app, signed in with a passkey, no password to remember. That suits a circle of friends and family. An app can also be open to anyone, or keep its own accounts, like a recipe app you want to share widely.

### Apps open to Claude

An app can give Claude its own tools, such as finding a book or tidying a library, so a person can use the app from a conversation. The app writes those tools; Bivouac handles the hard part, letting Claude in safely. One line in the app's manifest opens it to Claude, which then signs in as the person, with the same rights, through the same sign-in as the app's invited users.

### Clear to Claude and to you

Bivouac is built so you can hand its upkeep to Claude: rare, always announced by an alert, each change explained in plain words before you accept it. Nothing is hidden, though. Every `bivy` command is documented here, and the whole configuration can be read in Git. Without AI, you are not stuck: you can do everything yourself, with this guide.

## What Bivouac is not

- **Not for high traffic**, and not for a service that must never stop: there is one server.
- **Not a promise of no data loss**: you can lose up to one day, the time since the last nightly backup.

It is made for a small community of friends and family.

## Next

See [what Bivouac provides](../overview/), on one picture. Then [install bivy](../install/) and follow [Your first platform](../first-platform/).
