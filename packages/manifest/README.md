# @bivouacjs/core

The core shared by [Bivouac](https://github.com/chamboug/bivouac)'s command
line, [`@bivouacjs/cli`](https://www.npmjs.com/package/@bivouacjs/cli), and its
reconciler: the schema of app manifests and `platform.yml`, the validation of
an instance repo, and what both sides compute the same way (the Caddyfile,
derived secrets, the platform's images).

It is published so that `bivy` can depend on it. It has no stable API of its
own: its version always matches `bivy`'s, and it may change with it.

MIT licence.
