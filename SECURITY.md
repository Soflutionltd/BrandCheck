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

Each name given to a tool is sent, from your IP address, to these hosts: `x.com`, `www.linkedin.com`, `www.youtube.com`, `www.snapchat.com`, `www.tiktok.com`, `www.pinterest.com`, `public.api.bsky.app`, `itunes.apple.com`, `play.google.com`, `registry.npmjs.org` and `github.com`. Redirects are followed. No API key or credential is sent to these hosts. The README lists each call under "Your data".

Only when their credentials are set in the environment, the name is also sent to `api-gateway.inpi.fr` (with `INPI_USERNAME` and `INPI_PASSWORD` at log-in), to the EUIPO API (`euipo.europa.eu` for the token with `EUIPO_CLIENT_ID` and `EUIPO_CLIENT_SECRET`, then `api.euipo.europa.eu`, or the `-sandbox` hosts) and, as `name.tld`, to `api.cloudflare.com` (with `CLOUDFLARE_API_TOKEN`). These values are read from the environment only, kept in memory, never written to disk and never included in a report or an error message. The INPI session cookies and the EUIPO token are kept in memory for the life of the process.

For domains, the name is sent to the RDAP server of each extension's registry. The addresses of those servers are not written in the code: they are read from the list that IANA publishes at `https://data.iana.org/rdap/dns.json`, downloaded once per process, and only `https` addresses are kept. On 2026-12-01 the default extensions led to `rdap.verisign.com`, `rdap.nic.fr`, `pubapi.registry.google`, `rdap.identitydigital.services` and `rdap.publicinterestregistry.org`. An extension that has no server in that list (on 2026-12-01: `.io`, `.co`, `.eu`) is looked up through your DNS resolver instead (NS records of the name, then of the extension alone).

No request is sent to Instagram, Facebook, Threads, Reddit, `data.inpi.fr` or TMview. The report only contains a link to each, with the name in it.

Every request sent by a check carries the `User-Agent` of a desktop Chrome browser, not a name that identifies BrandCheck. That includes the requests to IANA, to the registries' RDAP servers, to the Bluesky API, to the iTunes Search API and to the npm registry. The version check sets no `User-Agent` of its own.

There is no telemetry and no analytics. The requests that are not about a name are the download of the IANA list and the version check to `registry.npmjs.org`.

## What it protects, and what it does not

- **The automatic update trusts npm.** The supervisor installs the latest `brandcheck` from the npm registry with `npm install`, which checks package integrity and runs the install scripts of the dependencies, if any. It does not verify a signature of its own. The release workflow (`.github/workflows/release.yml`) builds on GitHub Actions and runs `npm publish --provenance` with an npm token held in a GitHub Actions secret named `NPM_TOKEN`; it does not use npm Trusted Publishing, and it skips the publication when that secret is missing. A provenance attestation, when a version has one (1.0.2 does), is verified by `npm audit signatures`. Whoever holds that token or the publisher's npm account can publish a version that the installed copies will download and run.
- **How inputs are checked before use.** `brandcheck` and `brandcheck_social` reduce the name to the characters `a` to `z` and `0` to `9` for the domain, social, npm and GitHub lookups, after removing the accents from its letters, and return an error without sending anything when nothing is left. A name longer than the maximum handle length written in the code for X, Snapchat, Bluesky, TikTok, YouTube, Pinterest or GitHub is not sent to that website. The name as typed is URL-encoded into the App Store and Google Play queries and into the trademark links and the INPI and EUIPO queries (quotes and backslashes are removed from the EUIPO query). `brandcheck_domains` removes accents and keeps `a` to `z`, `0` to `9` and hyphens. Before any domain request, the name must be a valid label (1 to 63 characters, no hyphen at either end) and the extension must be 2 to 63 characters among `a` to `z`, `0` to `9` and hyphen; otherwise the line is "uncertain" and no request is sent for it. Each entry of `tlds` is lowercased and loses a leading dot before that test. `tlds` accepts 20 entries at most: one call sends one lookup per entry, in parallel.
- **Answers from the websites end up in the report.** The title of an App Store or Google Play result, when it matches the name, and the text of network errors are copied into the text returned to the model. That text is written by third parties; an MCP client should treat it as data.
- **The web install page (`docs/install.html`, on GitHub Pages) takes a server name and a config from its address** and, on load, posts them to `http://localhost:24680/api/install`, the local address of McpHub. Whether that request is accepted is decided by the program listening there, not by this repository.
- **The results are not a guarantee.** "Available" and "taken" are read from registry answers, DNS delegations, HTTP status codes and markers in pages. A name absent from a registry can be reserved or premium, the DNS result is a hint, and the page markers stop working when a website changes its pages. The README lists the limits under "Known limits". Trademarks are searched in INPI and EUIPO on the written name only, when credentials are set: the report is not legal advice and is not a full trademark search.
- **Known vulnerabilities in dependencies.** Up to version 1.0.2, `npm audit` reported advisories in 12 packages of the pinned dependency tree, all brought by the MCP SDK. With the dependencies pinned since 1.0.3 it reported none on 2026-12-01.

## State of review

BrandCheck has one maintainer. Its 27 automated tests (`npm test`) run the checks against a simulated network, and the release workflow runs them before publishing; they make no real call and do not measure the answers against the real websites. No audit by an outside security firm has been done. The source is public to read, and reports from outside are welcome.
