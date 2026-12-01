# Security policy

## Reporting a vulnerability

Report it privately with GitHub's **[Report a vulnerability](https://github.com/Soflutionltd/BrandCheck/security/advisories/new)** form (Security tab of this repository). Please do not publish the details of a vulnerability in a public issue. If the form is not available to you, open an issue that only asks for a private contact, without any detail.

Say what you found, how to reproduce it, and which version and system you used. The maintainer answers on the report itself and fixes confirmed vulnerabilities in a new release.

## Supported versions

Only the latest release on npm is supported. From version 1.0.2 on, BrandCheck updates itself from npm unless it is started with `NO_UPDATE_NOTIFIER` set to a non-empty value or with `SOFLUTION_AUTO_UPDATE=0`. Version 1.0.2 as published on npm did not start; 1.0.3 fixes it.

## What BrandCheck does on your computer

BrandCheck is a local program started by your MCP client, with your user's rights. It has no sandbox of its own.

- **Its three tools only make network requests.** They take a name, a few switches and a list of domain extensions. They read no file, write no file and run no command.
- **The launcher installs and runs new versions.** `bin/supervise.cjs` asks `registry.npmjs.org` for the latest version ten seconds after start-up and every 6 hours, runs `npm install` for a newer one into `~/.soflution/mcp/brandcheck/<version>/`, and starts it in place of the running one. It writes `state.json` and `install.lock` in `~/.soflution/mcp/brandcheck/`. It starts two kinds of process: `node` for the server and `npm` for the install.
- **Environment variables it reads:** `NO_UPDATE_NOTIFIER`, `SOFLUTION_AUTO_UPDATE` and `CI` (turn updates off), `SOFLUTION_REGISTRY` (another address for the version check; `npm install` still uses the registry configured for npm), `SOFLUTION_FIRST_CHECK_MS` (delay of the first check) and `PATH` (to find `npm`).

## What it does on the network

Each name given to a tool is sent, from your IP address, to your DNS resolver and to these hosts: `x.com`, `www.instagram.com`, `www.tiktok.com`, `www.linkedin.com`, `www.facebook.com`, `www.youtube.com`, `www.threads.net`, `www.pinterest.com`, `www.reddit.com`, `www.snapchat.com`, `bsky.app`, `itunes.apple.com`, `play.google.com`, `data.inpi.fr`, `registry.npmjs.org` and `github.com`. Redirects are followed. No API key or credential is sent. The README lists each call under "Your data".

The requests to the social networks, GitHub and Google Play carry a desktop browser `User-Agent`, not a name that identifies BrandCheck.

There is no telemetry and no analytics. The only request that is not about a name is the version check to `registry.npmjs.org`.

## What it protects, and what it does not

- **The automatic update trusts npm.** The supervisor installs the latest `brandcheck` from the npm registry with `npm install`, which checks package integrity and runs the install scripts of the dependencies, if any. It does not verify a signature of its own. The release workflow (`.github/workflows/release.yml`) builds on GitHub Actions and runs `npm publish --provenance` with an npm token held in a GitHub Actions secret named `NPM_TOKEN`; it does not use npm Trusted Publishing, and it skips the publication when that secret is missing. A provenance attestation, when a version has one (1.0.2 does), is verified by `npm audit signatures`. Whoever holds that token or the publisher's npm account can publish a version that the installed copies will download and run.
- **A name is not validated before use.** It is reduced to the characters `a` to `z` and `0` to `9` for most lookups, and URL-encoded for the search queries. The `tlds` argument of `brandcheck_domains` is passed to the DNS resolver as written.
- **Answers from the websites end up in the report.** App names, bundle identifiers and npm package descriptions are copied into the text returned to the model. That text is written by third parties; an MCP client should treat it as data.
- **The web install page (`docs/install.html`, on GitHub Pages) takes a server name and a config from its address** and, on load, posts them to `http://localhost:24680/api/install`, the local address of McpHub. Whether that request is accepted is decided by the program listening there, not by this repository.
- **The results are not a guarantee.** "Available" and "taken" are guesses from DNS answers and HTTP status codes, and several are wrong in a systematic way. The README says which under "Known limits". The report is not legal advice and is not a trademark search.
- **Known vulnerabilities in dependencies.** Up to version 1.0.2, `npm audit` reported advisories in 12 packages of the pinned dependency tree, all brought by the MCP SDK. With the dependencies pinned for 1.0.3 it reported none on 2026-12-01.

## State of review

BrandCheck has one maintainer and no automated test. No audit by an outside security firm has been done. The source is public to read, and reports from outside are welcome.
