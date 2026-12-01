---
title: Glossary
description: The few internal words bivy shows on screen, one line each.
---

These words appear in what `bivy` prints. Each is explained in one line.

| Word | What it is |
|---|---|
| Age key | The key your platform's secrets are encrypted for. Kept in your password manager, on your computer and on the server, never in GitHub. |
| GHCR | GitHub's container registry, where the platform's versions are published. |
| Instance repository | Your platform's private GitHub repository: its settings, apps, SSH keys and encrypted secrets. See [Your instance repository](../instance-repository/). |
| Manifest | The file `apps/<app>.yml` that tells the server to run an app. |
| Pass | One round of the reconciler: it runs every minute. |
| Reconciler | The program on your server that reads your instance repository every minute and makes the server match it: apps, databases, certificates and backups. |
| Renovate | The tool that opens, once a month, the pull requests that update the platform. |
| SOPS | The tool that encrypts the values of the secrets files and leaves their names readable. |
