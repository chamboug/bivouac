---
title: Maintenance
description: What the platform keeps up to date by itself, what warns you, and the few things left to you.
sidebar:
  order: 4
---

A platform on the internet cannot run untouched for years: security fixes, new versions and expiring cards come along. Bivouac does most of it by itself, in small steps, and tells you when something needs you. Expect a few interventions a year, each announced by an alert.

## What happens by itself

| What | When | What you notice |
|---|---|---|
| The server's system updates itself, then restarts on the new version. If the new version does not start, it goes back to the previous one. | When an update is out, at 04:00 UTC | About a minute offline; sign-in comes back a minute or two later. |
| A backup leaves the server: every database and every app's files, encrypted. | Every night, at 02:00 UTC | Nothing. |
| The backups are checked: a tenth of what is stored is read back, and the latest night's databases are loaded into a temporary database on the server, then counted. App files are not loaded; the quarterly `bivy rebuild --test` brings everything back. | Every week, on Sunday | Nothing. |
| The platform's own parts (the front door, Postgres, sign-in, the backup tool) move to their new versions. A version that does not start is undone: the platform goes back to the one before and sends you an alert. | When a version of Bivouac is out, about once a month, on a weekday during the day | About a minute of failed sign-ins. |
| An app's shared building blocks (sign-in, database, health checks) move to their new versions in the app's repository, if Renovate is installed on it. | When a new version is out | A pull request on your instance repository, to merge (see below). |

The system updates need nothing from you, and the backups nothing more once set up. The platform's own updates need a GitHub token, which `bivy init` asks for at its end; [`bivy configure updates`](../../commands/configure/#updates) adds it later. Without it, the platform's parts never move, and only the alert after 45 days without an update tells you.

## What warns you

Once alerts are set up (`bivy init`, or [`bivy configure alerts`](../../commands/configure/) later), an alert reaches your phone, once per problem and at most once a day while it lasts, then once more when it is over:

- a backup, or the weekly restore check, that failed;
- an app that does not start;
- a disk more than 80% full;
- an update that did not go through, because the new version refuses something in your configuration;
- an update that was refused, with the version the server went back to;
- a GitHub token that no longer works, or stops working within two weeks;
- no update for 45 days: something is stuck, or you held a version with [`bivy pin`](../../commands/pin/);
- the server gone silent: an outside service notices it and warns you;
- the reminder to run `bivy rebuild --test`.

When one arrives, start with [`bivy status`](../../commands/status/): it shows the server's state in one screen and lists what needs a look.

## What is left to you

| What | How often | What to do |
|---|---|---|
| Answer an alert. | A few times a year | Find the cause, fix it in Git. |
| Merge the pull requests that wait for you: a new version of an app whose shared building blocks changed. | A few times a year | Read what changes, then merge it on GitHub. |
| Prove the platform can come back from its backups, with [`bivy rebuild --test`](../../commands/rebuild/). | Every three months; the platform reminds you | Run it, and check your apps on the test server. |
| Keep the age key, the backup password and your GitHub account's recovery codes in your password manager. | Once, and again if one changes | Without them, a lost computer means a lost platform. |
| Pay for the server, the backup storage and the domain; renew the domain; replace a card before it expires. | Each year, or when a card expires | With each provider. |

You can hand the first three to Claude: each one is a session and a pull request, explained in plain words before you merge it. The secrets and the bills stay with you.

## What is not automatic yet

- **A new major version of Postgres** is never proposed, since it changes how the data is stored. Moving to one is done by hand, rarely, and has no written procedure yet.
- **An app's other dependencies**, beyond its shared building blocks, are not updated by themselves. A security flaw in one stays open until someone updates it: look at them every three months, when you run `bivy rebuild --test`.
- **An app that crashes after starting well** may not raise an alert. An app that does not start at all always does.

## See also

- [`bivy status`](../../commands/status/): the server's state, and what needs a look.
- [`bivy backup`](../../commands/backup/): a backup now, before a change.
- [`bivy rebuild`](../../commands/rebuild/): the quarterly test.
