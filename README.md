# dsh-plugin-manager

[![GitHub topics: dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-7c3aed)](https://github.com/topics/dsh-plugin)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Formal (composition-mounted) DeepSeek Harness plugin: a **插件管理** tab in the
Web Plugins settings section that manages two plugin planes.

## What it manages

- **Agent presets** (`agentPresets` service): list, view composition text,
  mount-validate (`standingKeyFor`), duplicate (`copy`), delete (`remove`),
  and per-row enable/disable by `disabled: true` line surgery on a user
  preset's `agent.cordis.yml`. Shipped presets are read-only.
- **Dynamic Cordis plugins** (`dynamicCordisRunner` service): frame-wide
  inventory and panel-driven stop (`stopFromPanel`).

## Architecture

- `lib/index.js` — Host half (plain ESM, no imports): injects `agentPresets`,
  `webServer`, `dynamicCordisRunner`, `agents`, `fs`; serves a same-origin
  JSON API under `/plugin-manager/*` via `webServer.register` (wrapped in
  `ctx.effect`, so teardown removes the routes).
- `lib/client.js` — Client half: a hand-written web plugin bundle in the
  `window.__ModuleLoader__.load({id, factory})` format; registers
  `settings.plugins.tab` (id `manager`) and calls the host API with `fetch`.
  Only module dependency: `react`.

## Installation (web profile)

```sh
dsh plugin --profile web add <this-directory>
```

and add one row to the profile's `cordis.patch.yml`:

```yaml
- insert:
    - id: plugin-manager
      name: 'dsh-plugin-manager'
```

Then restart `dsh web`. The row is both a host row and (via the `dsh.client`
field in package.json) a browser roster row.

## Trust

The `/plugin-manager` routes perform the same mutations the shipped settings
pages offer, and are served on the same host/port as the Web UI with no
additional auth. Keep this plugin on loopback hosts.
