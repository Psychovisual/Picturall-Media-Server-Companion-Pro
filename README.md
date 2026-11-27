# Picturall Pro Dual (Bitfocus Companion module)

A [Bitfocus Companion](https://bitfocus.io/companion) module that drives a **main and a backup Analog Way Picturall** media server from one connection. Every action can target both servers, Main only or Backup only.

See [companion/HELP.md](companion/HELP.md) for what the module does, and [CHANGELOG.md](CHANGELOG.md) for each version.

## Install in Companion (5.1)

1. Download `picturall-pro-dual-<version>.tgz` from the [latest release](../../releases/latest).
2. In Companion, open **Modules**, choose **Import module package** and pick the file.
3. Add a connection of type **Picturall Pro Dual** and set the Main and Backup addresses.

Updating is the same import. Buttons and settings are kept.

## Development

Needs Node.js 22.

```sh
npm install
npm run build    # compile TypeScript to dist/
npm test         # unit tests + tests against two fake Picturall servers
npm run lint
npx companion-module-build   # makes the importable .tgz
```

The tests start fake Picturall servers (`test/fake-picturall.ts`) that answer like firmware 3.5.8, and run the real module class against them with a stand-in for Companion.

## Releasing

1. Bump `version` in `package.json` and add a matching `## x.y.z` section to `CHANGELOG.md`.
2. Merge to `main` and wait for CI to go green.
3. In the **Actions** tab, run the **Release** workflow. It tests, packages and publishes a GitHub Release with the `.tgz` and the changelog section as notes.
