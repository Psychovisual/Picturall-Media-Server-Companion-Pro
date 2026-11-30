# Picturall Pro Dual (Bitfocus Companion module)

A [Bitfocus Companion](https://bitfocus.io/companion) module that drives a **main and a backup Analog Way Picturall** media server from one connection. Every action can target both servers, Main only or Backup only.

See [companion/HELP.md](companion/HELP.md) for what the module does, and [CHANGELOG.md](CHANGELOG.md) for each version.

## Install in Companion (5.1)

1. Download `analogway-picturall-dual-<version>.tgz` from the [latest release](../../releases/latest).
2. In Companion, open **Modules**, choose **Import module package** and pick the file.
3. Add a connection of type **Picturall Pro Dual** and set the Main and Backup addresses.

Updating is the same import. Buttons and settings are kept. Connections made with 0.1 or 0.2 under the old id `picturall-pro-dual` carry over (it is listed in `legacyIds`).

## Development

Needs Node.js 22 and Yarn 4 (`corepack enable` picks the version from `package.json`).

```sh
yarn install
yarn build    # compile TypeScript to dist/
yarn test     # unit tests + tests against two fake Picturall servers
yarn lint
yarn companion-module-check   # checks the manifest and dependency licences, as Bitfocus does
yarn companion-module-build   # makes the importable .tgz
```

The tests start fake Picturall servers (`test/fake-picturall.ts`) that answer like firmware 3.5.8, and run the real module class against them with a stand-in for Companion.

## Releasing

### Bitfocus module store

The module follows the [Bitfocus releasing guide](https://companion.free/for-developers/module-development/module-lifecycle/releasing-your-module/): id `analogway-picturall-dual` (manufacturer-product), MIT licence, `companion/manifest.json` and `companion/HELP.md`, Yarn, and `v`-prefixed tags.

1. First time only: request the repository `analogway-picturall-dual` in the [Bitfocus Developer Portal](https://developer.bitfocus.io/) (log in with GitHub), then push this code to the repository Bitfocus creates and update `repository` and `bugs` in `package.json` and `companion/manifest.json`.
2. Each version: bump `version` in `package.json`, add the `## x.y.z` changelog section, tag `vx.y.z` (the Release workflow below does it), then in the portal choose **My Connections**, the module, **Submit Version**, and the tag.

### GitHub release (for testing on the rig)

1. Bump `version` in `package.json` and add a matching `## x.y.z` section to `CHANGELOG.md`.
2. Merge to `main` and wait for CI to go green.
3. In the **Actions** tab, run the **Release** workflow. It tests, packages and publishes a GitHub Release with the `.tgz` and the changelog section as notes.
