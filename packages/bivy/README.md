# bivy

The command line of [Bivouac](https://github.com/chamboug/bivouac), a
self-hosting platform for small apps run as code: one server, Git as the
source of truth, nightly off-site backups and one-command rebuilds.

```bash
npm install -g @bivouacjs/cli
bivy --help
```

`bivy init` creates a platform from an empty Hetzner project and a domain;
`bivy status`, `bivy backup`, `bivy rebuild` and `bivy restore` look after it.
Every command is described in the
[guide](https://github.com/chamboug/bivouac/tree/main/guide).

Built for one owner's stack and shared as a readable showcase: there is no
promise of support. Versions follow semantic versioning; a major version may
need a newer reconciler on the server.

MIT licence.
