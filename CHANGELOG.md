# Changelog

What changed for users, newest first. Dates are those of the npm publication. This file was rebuilt from the git history, the git tags and the npm registry.

## 1.0.3 (2026-12-01)

**If you run 1.0.2: update. That version did not start when installed from npm.**

- **The package contains the whole compiled server again.** `dist/update-notice.js` was missing from 1.0.2. The package now lists its files (`dist`, `bin` and the three documents) and no longer ships the sources, the web install page or the workflow.
- **Dependencies without known vulnerabilities.** MCP SDK 1.32.2 and zod 4.6.7; `npm audit` reported 12 vulnerable packages before, none on 2026-12-01. `zod`, which the server imports, is now declared as a dependency.
- **Node.js 20 or later is required**, as a dependency of the MCP SDK already demanded. The package used to declare 18.17.
- **Tool descriptions say what the tools do**: a DNS lookup or an HTTP status code, with results to be read as hints. They state that the INPI lookup currently fails for every name, and their examples are generic names.
- **The update notice is a plain statement.** The line added to a tool result when a newer version exists no longer contains a sentence addressed to the model.
- The server reports its version as 1.0.3.
- README rewritten, with what each check does and where it is wrong; `SECURITY.md` and this file added.

No change to the checks themselves: the wrong answers listed in the README under "Known limits" are still there.

## 1.0.2 (2026-11-14)

The git tag `v1.0.2` and its GitHub release date from 2026-10-28; the npm publication followed on 2026-11-14.

- **Known problem, fixed in 1.0.3: this version does not start when installed from npm.** The compiled file `dist/update-notice.js` is missing from the published package, and the server exits with `ERR_MODULE_NOT_FOUND`. Use 1.0.3 or later.
- **Automatic updates.** The `brandcheck` command now starts a supervisor (`bin/supervise.cjs`) that keeps the MCP client connected, asks `registry.npmjs.org` for the latest version ten seconds after start-up and every 6 hours, installs a newer one with `npm install` into `~/.soflution/mcp/brandcheck/<version>/` and switches to it when no request is in flight. A version that fails to start is dropped. Off with `NO_UPDATE_NOTIFIER=1` or `SOFLUTION_AUTO_UPDATE=0`, and when `CI` is set.
- **Update notice.** Started directly (`node dist/index.js`), the server asks the npm registry once for the latest version and, if there is a newer one, adds one line to its first tool result.
- Node.js 18.17 or later is now declared as required.
- First version published from GitHub Actions, with an npm provenance attestation.
- The server reports its version as 1.0.2.

No change to the three tools or to the checks.

## 1.0.1 (2026-02-19)

- README with a banner, an "Install in Cursor" link and npm badges; web install page (`docs/install.html`).
- No change to the code of the server, which still reports its version as 1.0.0.

## 1.0.0 (2026-02-19)

- First version: the tools `brandcheck`, `brandcheck_domains` and `brandcheck_social`, with 26 lookups (10 domain extensions by DNS, 11 social networks, the App Store, Google Play, INPI, npm and GitHub). The report is in French.
