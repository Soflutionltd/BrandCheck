<p align="center">
  <img src="static/banner.svg" alt="brandcheck" width="900"/>
</p>
<p align="center">
  <strong>An MCP server that gives an AI assistant a first look at whether a name is already in use: domain names, social handles, app stores, npm, GitHub and the INPI and EUIPO trademark registers.</strong><br>
  <sub>It runs on your computer with Node.js and queries public websites and official registers. It is a pre-check, not a full trademark clearance and not legal advice.</sub>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/brandcheck"><img src="https://img.shields.io/npm/v/brandcheck?color=8b5cf6&label=npm" alt="npm version"/></a>
  <img src="https://img.shields.io/node/v/brandcheck?color=34d399" alt="Node.js version"/>
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"/>
</p>
<p align="center">
  <a href="cursor://anysphere.cursor-deeplink/mcp/install?name=brandcheck&config=eyJ0eXBlIjoic3RkaW8iLCJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImJyYW5kY2hlY2tAbGF0ZXN0Il19"><img src="https://cursor.com/deeplink/mcp-install-dark.svg" alt="Install in Cursor" /></a>
  &nbsp;&nbsp;
  <a href="https://soflutionltd.github.io/BrandCheck/install.html?name=brandcheck&config=eyJ0eXBlIjoic3RkaW8iLCJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImJyYW5kY2hlY2tAbGF0ZXN0Il19"><img src="https://img.shields.io/badge/Install_via-Web-8b5cf6?style=for-the-badge" alt="Install via Web" /></a>
</p>

> **Versions up to 1.0.3 gave wrong answers on several checks** (registered domains without an IPv4 address, TikTok, Threads, Pinterest, Reddit, Google Play, Bluesky, GitHub on a network error), and version 1.0.2 did not start when installed from npm. Version 1.0.4 rewrites the checks. If your MCP config pins an older version, move to 1.0.4 or later ([CHANGELOG](CHANGELOG.md)).

BrandCheck is a local [MCP](https://modelcontextprotocol.io) server. Connected to an AI assistant (Cursor, Claude Code, the Claude desktop app or any other MCP client), it gives the assistant 3 tools. Given a name, a full check sends 21 lookups in parallel, searches the INPI and EUIPO trademark registers when their credentials are set, and returns a report of 27 lines: the 21 lookups, 2 trademark register lines, and 4 search links for social networks that cannot be checked without logging in. Under the register lines, the report lists the marks found. Each line is marked "available", "taken", "uncertain" or "not verifiable".

"Available" and "taken" are read from the outside: a registry answer, an HTTP status code, a marker in a page, a search result. They are hints. "Uncertain" means the source did not answer as expected, and "not verifiable" means no request was sent at all. The [table below](#what-each-check-does-and-how-far-to-trust-it) says what each check does, with what was observed when it was run.

---

## Is it for you?

- **Yes, if you are brainstorming names with an AI assistant** and want it to drop the candidates that are obviously in use (a live `.com`, an existing npm package, a GitHub account) before you look closer by hand.
- **Probably not, if you need to know whether a name can be registered.** For a domain, BrandCheck asks the registry whether the name is registered (RDAP), or falls back on a DNS hint when the registry publishes no RDAP server. It does not ask a registrar, so it does not know whether a name absent from the registry is reserved, sold at a premium price or refused. It does not log in to any social network. "Available" in its report never means "you can register this".
- **A first trademark search, not a clearance.** With free credentials (see [Trademark registers and prices](#trademark-registers-and-prices)), BrandCheck searches the official registers of INPI (French marks, EU marks in force, international marks in force) and EUIPO (EU marks and international registrations designating the EU), on the written name: marks with the exact name, and marks that contain it. Without credentials, each register line says which variables to set. WIPO, USPTO and other national offices are not queried. Similar-sounding names, logos, company names and unregistered rights are not looked at. The report is not legal advice and is not a prior-rights search.
- **The report is written in French**, and so are the tool descriptions. There is no language option.
- **Requirements:** Node.js 20 or later, an internet connection, and an MCP client that starts local programs. claude.ai in a web browser and the mobile apps cannot reach a program on your computer. Against the real websites it was run on macOS with Node.js 25 only; Linux, Windows and Node.js 20 were not tested that way.

## Before you install

- **License.** MIT: see [LICENSE](LICENSE).
- **What gets installed.** One npm package, about 90 KB unpacked, with two direct dependencies (the MCP SDK and zod) and their own dependencies: 96 packages and about 27 MB on disk in all, measured on 2026-12-01 by installing the 1.0.4 package, built from this repository, in an empty folder. No native binary. No API key or account is needed for the domain, social, app store, npm and GitHub checks; the trademark registers and the Cloudflare price need credentials of your own, read from environment variables.
- **What runs.** A Node.js process started by your MCP client, with your user's rights, for as long as the client keeps it open. It has no sandbox of its own.
- **What an agent can do with it.** Send the names it is given to the websites listed under [Your data](#your-data), and read the answers. The tools take a name and a few switches. They do not read or write your files, run no command and change nothing on any website.
- **It updates itself** from npm when started through its launcher, which is the default since version 1.0.2: it downloads and runs new versions without asking ([Automatic updates](#automatic-updates)). Turn that off with `NO_UPDATE_NOTIFIER=1` or `SOFLUTION_AUTO_UPDATE=0`.
- **One maintainer, no outside review.** The repository has 51 automated tests (`npm test`), which the release workflow runs before publishing. They run the rules of each check against a simulated network and make no real call: they show that the code follows its own rules, not that the rules match what the real websites answer. Nobody outside the publisher has measured the checks against the real websites or reviewed the code. What is written here can be checked in `src/checks.ts` (about 580 lines), `src/trademarks.ts` (about 580 lines), `src/index.ts` (about 80 lines) and `bin/supervise.cjs`, in the repository: the npm package ships the compiled `dist/` folder, not `src/`.

## Install

### Cursor

Click **Install in Cursor** at the top of this page, or add this to `~/.cursor/mcp.json` and restart Cursor:

```json
{
  "mcpServers": {
    "brandcheck": {
      "command": "npx",
      "args": ["-y", "brandcheck@latest"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add brandcheck -- npx -y brandcheck@latest
```

### Any other MCP client

Use the same `npx` entry as for Cursor in the client's MCP settings file (for the Claude desktop app, `claude_desktop_config.json`).

To stay on one version, replace `brandcheck@latest` with an exact one, for example `brandcheck@1.0.4`, and turn automatic updates off (see below): a pinned copy started through the launcher still moves to newer versions otherwise.

### From a clone

```bash
git clone https://github.com/Soflutionltd/BrandCheck.git
cd BrandCheck && npm install && npm run build
```

```json
{
  "mcpServers": {
    "brandcheck": {
      "command": "node",
      "args": ["/path/to/BrandCheck/bin/supervise.cjs"]
    }
  }
}
```

Restart the client after editing its config.

### Trademark registers and prices

These lookups are optional. Each one reads its credentials from environment variables, set in the `env` block of the MCP client's config. When a variable is missing, the report line says which one and no request is sent to that register.

| Lookup | Variables | How to get them |
|--------|-----------|-----------------|
| INPI trademarks (French marks since 1976, EU marks in force, international marks in force) | `INPI_USERNAME`, `INPI_PASSWORD` | Free. Create a DATA INPI account at [data.inpi.fr](https://data.inpi.fr/login), then in "Mon espace client", tab "Accès APIs PI", ask for "Marques". INPI emails an activation link that sets the password of the API account on `api-gateway.inpi.fr`: these are the two values. |
| EUIPO trademarks (EU marks, live or not, and international registrations designating the EU) | `EUIPO_CLIENT_ID`, `EUIPO_CLIENT_SECRET`, optional `EUIPO_ENV` (`production`, the default, or `sandbox`) | Free. Sign in at [dev.euipo.europa.eu](https://dev.euipo.europa.eu) with an EUIPO account, create an application and subscribe it to "Trademark search". Sandbox access comes first (about one day); production access asks for identity documents (up to one week, per the portal's FAQ). The sandbox holds test data, not the real register. |
| Domain price | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | A Cloudflare API token with the single permission Account, Registrar: Domains, Read (checked on 2026-12-03: domain-check needs no write access, so the token cannot register a domain). The Registrar API is a beta; it answers for at most 20 domains per request. |

```json
{
  "mcpServers": {
    "brandcheck": {
      "command": "npx",
      "args": ["-y", "brandcheck@latest"],
      "env": {
        "INPI_USERNAME": "you@example.com",
        "INPI_PASSWORD": "…",
        "EUIPO_CLIENT_ID": "…",
        "EUIPO_CLIENT_SECRET": "…"
      }
    }
  }
}
```

Keep these values out of shared files: a password manager or your client's secret store is the right place.

### Web install page

The **Install via Web** button opens a page hosted in this repository's GitHub Pages ([`docs/install.html`](docs/install.html)). It shows the same JSON entry and the Cursor button. On load, it also sends one request to `http://localhost:24680/api/install` on your own computer, the address of McpHub, another program of the same publisher. If nothing listens there, nothing happens.

### Automatic updates

This applies to version 1.0.2 and later, started through `bin/supervise.cjs` (the `brandcheck` command of the npm package).

The MCP client talks to that small supervisor, which stays connected while the server runs behind it as a child process. Ten seconds after start-up and then every 6 hours, the supervisor asks `registry.npmjs.org` for the latest `brandcheck` version. When there is a newer one, it runs `npm install` for it in the background, into `~/.soflution/mcp/brandcheck/<version>/`, and switches to it as soon as no request is in flight. The client is told that the tool list may have changed. A version that stops within 30 seconds of its start, or does not answer the MCP handshake, is dropped: the previous one keeps running and that version is not picked again on that machine.

- **What protects the download:** npm checks the integrity of each package against the registry. The release workflow ([`.github/workflows/release.yml`](.github/workflows/release.yml)) builds the package on GitHub Actions and runs `npm publish --provenance`, authenticated by an npm token held in a GitHub Actions secret named `NPM_TOKEN`. It does not use npm Trusted Publishing: without that secret the publish step is skipped. Version 1.0.2 was published that way and carries a provenance attestation in the npm registry. The supervisor does not verify a signature of its own: it trusts the npm registry and the publisher's npm account. Whoever controls that account can run code on the machines that have automatic updates on.
- **What it needs:** `npm` on the machine. Without it, the installed version keeps running.
- **What it sends:** the request for the latest version, then, when there is one to install, the requests `npm install` makes on its own to the registry configured for npm (package metadata and downloads for `brandcheck` and its dependencies). Nothing about the names you checked.
- **How to turn it off:** start BrandCheck with `NO_UPDATE_NOTIFIER` set to any non-empty value (for example `1`) or with `SOFLUTION_AUTO_UPDATE=0`. It is also off when `CI` is set to a non-empty value. No check, no install, no switch.

Started directly with `node dist/index.js`, BrandCheck does not update itself. Three seconds after start-up it asks `registry.npmjs.org` for the latest version once, and if there is a newer one it appends a one-line notice to its first tool result. `NO_UPDATE_NOTIFIER=1` turns that off too.

---

## What it does

### Tools

| Tool | Arguments | What it runs |
|------|-----------|--------------|
| `brandcheck` | `name`, and five optional switches, all on by default: `domains`, `social`, `apps`, `trademark`, `tech` | All 21 lookups, the 2 trademark registers and the 4 social links, or the groups left on |
| `brandcheck_domains` | `name`, optional `tlds` (list of extensions) | The domain lookups only. Default extensions: `com`, `fr`, `io`, `co`, `app`, `ai`, `dev`, `org`, `net`, `eu` |
| `brandcheck_social` | `name` | The 7 social lookups and the 4 social links only |

A full check returns 27 lines. 21 are lookups: 10 domain extensions, 7 social networks (X, LinkedIn, YouTube, Snapchat, TikTok, Pinterest, Bluesky), 2 app stores, npm and GitHub. 2 are the trademark registers (INPI, EUIPO): a lookup when their credentials are set, a search link with the missing variables otherwise. 4 are search links for which no request is sent (Instagram, Facebook, Threads, Reddit). Under the register lines, the report lists the marks found: first those with the exact name, then those that contain it.

Each line has one of four statuses, printed in French in the report:

| Status | In the report | Meaning |
|--------|---------------|---------|
| available | `✅ Dispo` | The source gave the signal the check reads as "not in use" |
| taken | `❌ Pris` | The source gave the signal the check reads as "in use" |
| uncertain | `❓ Incertain` | The source did not answer as expected (error, time limit, block, rate limit, page without the expected marker). The reason is printed. |
| not verifiable | `🔗 Non vérifiable` | No request was sent. The line only gives a link to open in a browser. |

The lookups run in parallel. Each HTTP request has a time limit of 10 seconds, which covers the answer and the reading of its body. A request that fails or runs out of time is not tried again: the line is "uncertain". The DNS lookups have no time limit of their own.

**How the name is transformed.** Before the domain, social, npm and GitHub lookups, `brandcheck` and `brandcheck_social` remove the accents from the letters, lowercase the name and then remove every character that is not `a` to `z` or `0` to `9`: "Mon Café-2" is checked as `moncafe2`. When the name that is checked differs from the name as typed, the report says so in its first lines. If nothing is left, the tool returns an error and sends no request. The app stores and the trademark registers receive the name as typed; the registers also search it without spaces, signs or accents, and split in two words. `brandcheck_domains` removes accents too but keeps hyphens; a name that is not a valid domain label (empty, longer than 63 characters, or with a hyphen at either end) gets "uncertain" for every extension, with no request sent.

### What each check does, and how far to trust it

"Observed" is what one run returned on 2026-12-01, from one computer in France, for two inputs: a well-known brand, and a random string of letters that exists nowhere. "Correct" means "taken" for the first and "available" for the second. These websites change their behaviour often and answer differently by country, IP address and request rate, so another run can differ.

| Check | What the code does | Observed |
|-------|--------------------|----------|
| Domains, extensions with an RDAP server | Downloads the list of registry RDAP servers from `https://data.iana.org/rdap/dns.json`, once per process, then sends `HEAD <server>/domain/name.tld` to the registry of the extension. 200 means "taken" (registered), 404 means "available" (absent from the registry), anything else means "uncertain". If the list cannot be downloaded, these extensions are "uncertain". | Correct for both inputs on the 7 extensions concerned (`.com`, `.fr`, `.app`, `.ai`, `.dev`, `.org`, `.net`). |
| Domains, extensions without an RDAP server in that list (on 2026-12-01: `.io`, `.co`, `.eu`) | Asks your DNS resolver for the name servers (NS records) of `name.tld`. Name servers found means "taken". "No such domain" means "available" if the extension itself exists, and "uncertain" if it does not. Any other DNS answer means "uncertain". The report presents this result as a DNS hint. | Correct for both inputs on the 3 extensions concerned. |
| Handle length (X, Snapchat, Bluesky, TikTok, YouTube, Pinterest, GitHub) | Before any request, the name is compared with a maximum length written in the code: 15 characters for X and Snapchat, 18 for Bluesky, 24 for TikTok, 30 for YouTube and Pinterest, 39 for GitHub. A longer name gets "uncertain" and no request is sent to that website. LinkedIn has no maximum in the code. | Not applicable: both inputs were shorter. |
| X | `HEAD https://x.com/name`. 200 means "taken", 404 or 410 means "available", anything else means "uncertain". Same rule for the three networks below. | Correct for both inputs. |
| LinkedIn | `HEAD https://www.linkedin.com/company/name/` (company pages only, not personal profiles) | Correct for both inputs. |
| YouTube | `HEAD https://www.youtube.com/@name` | Correct for both inputs. |
| Snapchat | `HEAD https://www.snapchat.com/add/name` | Correct for both inputs. |
| TikTok | `GET https://www.tiktok.com/@name`, then looks in the page for the name as the account's identifier ("taken") or for one of two error codes ("available"). Neither found, or a status other than 200: "uncertain". | Correct for both inputs. |
| Pinterest | `GET https://www.pinterest.com/name/`, then looks in the page for the name as a user name ("taken") or for the text "User not found" ("available"). Neither found, or a status other than 200: "uncertain". | Correct for both inputs. |
| Bluesky | `GET https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=name.bsky.social`. 200 with an identifier means "taken"; 400 with "Unable to resolve handle" means "available"; anything else means "uncertain". | "Available" for both inputs, which is exact: the well-known brand has no `name.bsky.social` account. An account that uses its own domain as a handle is not seen. |
| Instagram, Facebook, Threads, Reddit | No request. These websites answer the same way whether the account exists or not without logging in, so the line is "not verifiable" and gives the link to open. | Not applicable. |
| App Store | iTunes Search API, French store only, first 25 results. Only the titles are read. "Taken" if a title is the name, or starts with the name followed by a separator (a space, a colon, a hyphen, any character that is neither a letter nor a digit). Otherwise "uncertain". Never "available". | "Taken" for the well-known brand (title of its app), "uncertain" for the random string. |
| Google Play | Downloads the search results page and reads the titles of the results. Same rule on titles as the App Store. Otherwise "uncertain", with the number of titles read. Never "available". | "Taken" for the well-known brand, "uncertain" for the random string. |
| INPI (trademarks) | Without `INPI_USERNAME` and `INPI_PASSWORD`: no request, a search link, "not verifiable". With them: gets an XSRF token from `api-gateway.inpi.fr/services/uaa/api/authenticate`, logs in at `/auth/login` (cookies kept in memory, one new login when they expire), then `POST /services/apidiffusion/api/marques/search` on the FR, EU and WO collections, at most 100 marks. Two searches, one after the other: the exact name in several spellings (`lightframe`, `light frame`, `light-frame`…), then the marks that contain it (`NGram_Mark`), so that a long list of the second kind cannot hide an exact mark. A mark is kept only if, without spaces, signs or accents, it contains the name; it is "exact" if it equals the name. "Taken" when an exact mark is in force or pending. "Available" only when the answer was read in full and every exact mark has a status read as dead (expired, refused, withdrawn, cancelled). "Uncertain" when the answer is not in the expected format, when an entry cannot be read, when an exact mark has a status that is not recognized, or when the exact search returns more than 100 marks. Each request, body included, has 15 seconds. | Written from INPI's API documentation (v1.0) and simulated answers; not yet run against the real register. |
| EUIPO (trademarks) | Without `EUIPO_CLIENT_ID` and `EUIPO_CLIENT_SECRET`: no request, a TMview link, "not verifiable". With them: OAuth2 token (client credentials, scope `uid`), then `GET /trademark-search/trademarks` with an RSQL query on `wordMarkSpecification.verbalElement` (the name between wildcards, in each spelling), at most 100 marks. Same rules as INPI for "exact", "taken", "available" and "uncertain" (one search only, so more than 100 matches in all gives "uncertain" unless an exact mark in force was found). A token refused by the search is renewed once. Status, holder and Nice classes come from the API. A mark found by both registers is listed once. | Written from the EUIPO OpenAPI specification (Trademark search 1.1.0) and simulated answers; not yet run against the real register. |
| Cloudflare price (domains) | Only with `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`: `POST /accounts/{id}/registrar/domain-check` with the domains checked (20 per request), then the price per year, the premium tier or the reason a name cannot be bought is added to each domain line. The registry verdict is not changed. | Checked against the live API on 2026-12-03 with a read-only Registrar token (prices per year, renewal price, TLDs Cloudflare does not sell). |
| npm | `GET https://registry.npmjs.org/name`. 200 means "taken", 404 means "available", anything else means "uncertain". | Correct for both inputs. |
| GitHub | `HEAD https://github.com/name` (user or organization). 200 means "taken", 404 means "available", anything else means "uncertain". | Correct for both inputs. |

### The report

A Markdown text in French: the name that was checked when it differs from the name as typed, a count of the four statuses ("dispo", "pris", "incertain", "non vérifiable"), one table per group with a link for each line, then a section named "À retenir". An excerpt, produced on 2026-12-01 for a random string, before the trademark registers were added (the register lines are not shown):

```
**Résumé:** ✅ 19 dispo · ❌ 0 pris · ❓ 2 incertain · 🔗 6 non vérifiable

| .com | ✅ Dispo (absent du registre (un nom peut rester réservé ou premium)) | https://zqxvkwplomtrf.com |
| .io | ✅ Dispo (aucune délégation DNS (indice DNS, ce registre n'est pas interrogeable)) | https://zqxvkwplomtrf.io |
| TikTok | ✅ Dispo | https://www.tiktok.com/@zqxvkwplomtrf |
| Instagram | 🔗 Non vérifiable (ouvrir le lien : ce site répond pareil que le compte existe ou non) | https://www.instagram.com/zqxvkwplomtrf/ |
| App Store | ❓ Incertain (aucun résultat dans la boutique française) | https://apps.apple.com/search?term=zqxvkwplomtrf |
| Google Play | ❓ Incertain (aucun titre lisible dans la page de résultats) | https://play.google.com/store/search?q=zqxvkwplomtrf&c=apps&hl=en |
| INPI (marques françaises) | 🔗 Non vérifiable (recherche à faire dans le navigateur : aucune base de marques n'est interrogée) | https://data.inpi.fr/search?q=zqxvkwplomtrf&type=brands |

## 💡 À retenir

Domaines : libres .com, .fr, .io, .co, .app, .ai, .dev, .org, .net, .eu ; pris aucun ; sans verdict aucun.

⚠️ Ce tri ne dit rien des marques déposées. Avant d'utiliser le nom, fais une recherche d'antériorité (INPI, TMview) ou consulte un conseil en propriété industrielle.
```

"À retenir" does not recommend anything. When domains were checked, it lists the extensions by status (free, taken, without a verdict). It always ends with a reminder. Without register credentials (as in the excerpt above), it says the report says nothing about registered trademarks. When at least one register was searched, it says the search covers the written name only (not similar-sounding names, logos or company names). In both cases, a full prior-rights search or a trademark attorney is needed before using the name. `brandcheck_domains` returns a shorter text: one line per extension with its status and the reason.

---

## Your data

BrandCheck has no telemetry and no analytics, and needs no account or API key of its own. The trademark registers and the Cloudflare price use credentials you create yourself, only when you set them. It stores nothing about the names you check. The names leave your computer, though: checking a name means sending it to third parties, from your IP address.

| When | Where | What is sent |
|------|-------|--------------|
| Domain lookups, first one of each process | `data.iana.org` | A request for the list of registry RDAP servers. Not the names. |
| Domain lookups, extensions with an RDAP server | The RDAP server that the IANA list gives for the extension. On 2026-12-01, for the default extensions: `rdap.verisign.com` (`.com`, `.net`), `rdap.nic.fr` (`.fr`), `pubapi.registry.google` (`.app`, `.dev`), `rdap.identitydigital.services` (`.ai`), `rdap.publicinterestregistry.org` (`.org`). Other extensions passed in `tlds` reach other registries. | `name.tld`, in the address |
| Domain lookups, extensions without an RDAP server (on 2026-12-01: `.io`, `.co`, `.eu`) | The DNS resolver configured on your computer (your internet provider's, or the one you chose) | `name.tld`, then the extension alone when the name is not found |
| Social lookups | `x.com`, `www.linkedin.com`, `www.youtube.com`, `www.snapchat.com`, `www.tiktok.com`, `www.pinterest.com`, `public.api.bsky.app` | The name, in the address of the page or of the API call. Redirects are followed, so other hosts of the same companies can be reached. |
| App store lookups | `itunes.apple.com`, `play.google.com` | The name, as a search query |
| npm and GitHub lookups | `registry.npmjs.org`, `github.com` | The name, in the address |
| INPI trademarks, only with credentials | `api-gateway.inpi.fr` | Your INPI login and password at log-in, then the name in the search query |
| EUIPO trademarks, only with credentials | `euipo.europa.eu` (token) and `api.euipo.europa.eu`, or their `-sandbox` hosts | Your client id and secret for the token, then the name in the search query |
| Domain price, only with a Cloudflare token | `api.cloudflare.com` | The domains checked (`name.tld`) and your account id |
| Update check | `registry.npmjs.org` | A request for the latest `brandcheck` version. Not the names. |
| Automatic update | The npm registry configured on your computer | An ordinary `npm install brandcheck@<version>` |

- **Not contacted:** `www.instagram.com`, `www.facebook.com`, `www.threads.com`, `www.reddit.com`, `data.inpi.fr` and `www.tmdn.org` (TMview, given as a link when EUIPO is not configured). The report only prints a link to them, with the name in it. The name reaches them if you, or your assistant, open the link.
- **The requests do not say they come from BrandCheck.** Every request sent by a check carries the `User-Agent` of a desktop Chrome browser and `Accept-Language: en`: the social networks, the app stores, GitHub, and also the IANA list, the registries' RDAP servers, the Bluesky API and the npm registry. The update check sets no `User-Agent` of its own. Some of these websites forbid automated requests in their terms of use; on 2026-12-01 a default full check sent 18 HTTP requests per name (7 to registries, 7 to social networks, 2 to app stores, npm and GitHub), one more for the IANA list on the first check of a process, and DNS queries for 3 extensions.
- **Timing.** A name you check before registering anything is visible to those websites, to the domain registries and to your DNS resolver before you own it.
- **The report goes to your MCP client** and to the model behind it, like any tool result.
- **Files written:** `~/.soflution/mcp/brandcheck/` (`state.json`, `install.lock`, one folder per downloaded version), only when automatic updates are on. With `npx`, npm also keeps the package in its own cache (`~/.npm/_npx/`).

## Uninstall

1. Remove the `brandcheck` entry from your MCP client's config (Claude Code: `claude mcp remove brandcheck`) and restart the client.
2. Delete the downloaded versions: `rm -rf ~/.soflution/mcp/brandcheck`
3. If you installed it globally: `npm uninstall -g brandcheck`. A clone is removed by deleting its folder.
4. The `npx` copy lives in npm's cache, under `~/.npm/_npx/`, and the downloaded archives under `~/.npm/_cacache/`. Both are shared with your other npm packages. `npm cache clean --force` empties the archive cache; deleting `~/.npm/_npx/` removes every `npx` copy, and `npx` downloads them again when needed.

Nothing else is left on the machine: no scheduled job, no config file, no log.

## Known limits

**Installation**

- **Version 1.0.2 did not start when installed from npm** (a compiled file was missing from the package). Fixed in 1.0.3: see the [CHANGELOG](CHANGELOG.md).
- Against the real websites, the package was run on macOS only.
- **Dependencies.** Up to version 1.0.2, `npm audit` reported known vulnerabilities in 12 packages of the pinned dependency tree, brought by the MCP SDK. With the dependencies pinned since 1.0.3, `npm audit` reported none on 2026-12-01. An `npx` install resolves dependencies afresh, so this can change with later advisories.
- **Node.js 18 is no longer accepted.** A dependency of the MCP SDK (`@hono/node-server`) requires Node.js 20.

**"Available" that is wrong**

- **Domains, registry answer.** A 404 from the registry's RDAP server means the name is absent from the registry. It can still be reserved by the registry, blocked, or sold at a premium price: "available" does not mean it can be bought.
- **Domains, DNS hint** (extensions without an RDAP server in the IANA list; on 2026-12-01 `.io`, `.co` and `.eu`). The check only sees a delegation. A domain that is registered but has no name servers, for example on hold, is reported "available".
- **X, LinkedIn, YouTube, Snapchat.** A 404 means there is no public page at that address. A handle that is reserved, suspended or deactivated can answer the same way.
- **Bluesky.** Only `name.bsky.social` is asked. An account that uses its own domain as a handle is not seen.
- **Handle rules.** Only the maximum lengths listed in the table above are checked, and they are written in the code: they do not follow a website that changes its rules. Minimum lengths, allowed characters and the other naming rules of each website are not checked, so a name that a website would refuse can still be reported "available".
- **`brandcheck_social` and `brandcheck`** remove hyphens, spaces, dots and underscores from the name, and accents from its letters. The handle that is checked can differ from the one you typed; the report prints it.

**"Taken" that is wrong**

- **App Store and Google Play.** A title that starts with the name followed by a separator counts as "taken". When the name is a common word, an unrelated app whose title begins with that word matches.
- **LinkedIn** is checked for company pages only, and **GitHub** answers 200 for a user as well as for an organization, although the line is labelled "GitHub (org)".

**"Uncertain" that you will see often**

- **App Store and Google Play** never answer "available". They answer "taken" when a result title is the name or starts with it, and "uncertain" in every other case. The App Store lookup reads the French store and its first 25 results only: an app that exists in another country, or sits lower in the results, is missed.
- **Long names.** A name longer than a website's maximum handle length is "uncertain" for that website.
- **TikTok, Pinterest and Google Play** are read from markers in the page: JSON fields and a text for the first two, two CSS class names for the titles of Google Play. These websites can change their pages without notice. The checks then answer "uncertain" until the markers are updated in the code.
- **Registries limit request rates.** An RDAP server that answers anything other than 200 or 404 (for example 429), or does not answer within 10 seconds, gives "uncertain". If the IANA list cannot be downloaded, every extension that depends on it is "uncertain"; the download is tried again at the next check.
- Many calls in a row from the same IP address can be blocked or rate-limited by any of these websites, which turns answers into "uncertain".

**Not checked at all**

- **Trademarks.** Only INPI and EUIPO, only on the written name, and only with credentials. Similar-sounding names, translations, figurative marks without words, company names and marks of other offices (WIPO outside what INPI and EUIPO hold, USPTO, national offices) are not searched. INPI holds EU and international marks only while they are in force. A mark whose name contains the brand split in more than two words (`light fra me`) is missed by the exact-name query.
- **Instagram, Facebook, Threads and Reddit.** No request is sent. The report gives the link to open.
- Whether a domain can be bought, its price, premium or reserved names, extensions other than the ten listed (unless you pass `tlds`).
- Whether a social handle can be created: reserved, banned or deactivated accounts, and each network's naming rules.
- Company registers, a competitor using the name under another spelling, search engine results.
- A name with no letter from `a` to `z` and no digit (for example a name written in another alphabet) cannot be checked: `brandcheck` and `brandcheck_social` return an error.

**Reliability**

- The rules rely on status codes, registry answers and page content that these websites change without notice. The "Observed" column is one run, for two names, from one computer: it is not a measurement.
- The 51 automated tests use a simulated network. They do not tell whether the real websites still answer the way the rules expect.
- There is no retry, and no cache apart from the IANA list, which is kept in memory for the life of the process.

## Changelog and security

- [CHANGELOG.md](CHANGELOG.md): what changed in each version.
- [SECURITY.md](SECURITY.md): how to report a vulnerability, and what the program does on your machine and on the network.

## Also by Soflution

- **[depsonar](https://github.com/Soflutionltd/depsonar)**: an MCP server that checks, audits and updates the dependencies of local code projects.

## License

MIT: see [LICENSE](LICENSE). Published by Soflution.
