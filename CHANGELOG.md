# Changelog

What changed for users, newest first. Dates are those of the npm publication. This file was rebuilt from the git history, the git tags and the npm registry.

## Unreleased

- **Trademarks are searched in the official registers**, INPI and EUIPO, when their credentials are set (`INPI_USERNAME`, `INPI_PASSWORD`, `EUIPO_CLIENT_ID`, `EUIPO_CLIENT_SECRET`, optional `EUIPO_ENV`). INPI covers French marks, EU marks in force and international marks in force; EUIPO covers EU marks and international registrations designating the EU. For each mark the report gives its name, number, holder, status (in force, pending, expired, refused, withdrawn, cancelled) and Nice classes, with classes 9, 35 and 42 in bold. Marks with the exact name are listed apart from marks that contain it. The name is also searched split in two words (`light frame`, `light-frame`). Without credentials, the line says which variables to set and no request is sent. A register answer that is not in the expected format, an exact mark with a status that is not recognized, or a list cut at 100 marks gives "uncertain", never "available".
- **Domain price from Cloudflare, as an option.** With `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, each domain line gets the price per year from the Cloudflare Registrar API, the premium tier, or the reason the name cannot be bought there. The registry verdict does not change.
- **The server sends instructions at connection**: how to call the tools and read the statuses, and how to report the marks.
- **`npm test` runs every test file**; it ran `test/checks.test.mjs` only. 51 tests.
- **The repository has a `LICENSE` file** (MIT, the licence already declared in `package.json`). It will be part of the npm package from the next version.

## 1.0.4 (2026-12-01)

**The checks are rewritten. A line is "taken" or "available" only when the source gives a signal that tells the two apart; everything else is "uncertain" or "not verifiable".**

- **Domains are asked at the registry.** The lookup uses RDAP: registered means "taken", absent from the registry means "available". The list of registry servers is downloaded from IANA (`data.iana.org`) once per process. Extensions without a server in that list (on 2026-12-01: `.io`, `.co`, `.eu`) are checked by DNS delegation (NS records), shown as a hint; an extension that does not exist gives "uncertain". The lookup of an IPv4 address is gone, and with it the registered domains without a website that were reported "available".
- **TikTok and Pinterest are read from a marker in the page**, and **Bluesky from its public API** (`public.api.bsky.app`). In 1.0.3 the first two answered "taken" for names that do not exist, and the third "available" for every name tested.
- **Instagram, Facebook, Threads and Reddit are no longer requested.** These websites answer the same way whether the account exists or not. The report gives the link to open, with a new status, "non vérifiable".
- **The App Store and Google Play conclude on the titles of the results only.** "Taken" when a title is the name or starts with the name followed by a separator, "uncertain" otherwise, never "available". The App Store lookup reads 25 results of the French store, where it read 5, and no longer looks at bundle identifiers: in 1.0.3 an identifier that merely contained the name counted as "taken". In 1.0.3 Google Play answered "taken" for names that do not exist.
- **A handle that is too long for a website is "uncertain"**, and no request is sent to that website: more than 15 characters for X and Snapchat, 18 for Bluesky, 24 for TikTok, 30 for YouTube and Pinterest, 39 for GitHub.
- **Accented letters keep their base letter.** "Café" is checked as `cafe`, where 1.0.3 dropped the accented letter. When the name that is checked differs from the name as typed, the report says so in its first lines.
- **No request to INPI any more.** The lookup was refused (HTTP 403) for every name. The report gives two search links, INPI and TMview, as "non vérifiable".
- **A network error is no longer "taken".** For GitHub and npm, anything other than 200 or 404 is "uncertain". `brandcheck_domains` no longer prints the word "pris" for a lookup that failed.
- **The report has four statuses** (dispo, pris, incertain, non vérifiable) and a section "À retenir" that lists the domains by status. The sentence that encouraged going ahead when the `.com` and the `.fr` looked free is removed. Every report ends with a reminder that it says nothing about registered trademarks.
- **A name with no letter and no digit is refused** with an error by `brandcheck` and `brandcheck_social`, where 1.0.3 checked the home pages of the websites.
- **One time limit and one `User-Agent` for all requests.** Each HTTP request has 10 seconds, body included, and is not tried again. All requests sent by the checks carry the `User-Agent` of a desktop Chrome browser; none carries `depsonar/1.0` any more.
- **Automated tests.** 27 tests with a simulated network (`npm test`), run by the release workflow before publishing. They make no real call and do not measure the checks against the real websites.
- The server reports its version as 1.0.4.
- README and `SECURITY.md` brought in line with the new checks.

Still true: the App Store lookup reads the French store only, hyphens, spaces and other signs are removed from the name before most lookups, and no trademark search is made. See "Known limits" in the README.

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
