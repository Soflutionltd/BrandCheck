<p align="center">
  <img src="static/banner.svg" alt="brandcheck" width="900"/>
</p>
<p align="center">
  <strong>An MCP server that gives an AI assistant a first look at whether a name is already in use: domain names, social handles, app stores, npm and GitHub.</strong><br>
  <sub>It runs on your computer with Node.js and queries public websites. It is a pre-check, not a trademark search and not legal advice.</sub>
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

> **Version 1.0.2 did not start when installed from npm.** If your MCP config pins `brandcheck@1.0.2`, move to 1.0.3 or later ([CHANGELOG](CHANGELOG.md)).

BrandCheck is a local [MCP](https://modelcontextprotocol.io) server. Connected to an AI assistant (Cursor, Claude Code, the Claude desktop app or any other MCP client), it gives the assistant 3 tools. Given a name, they send up to 26 lookups in parallel and return a report that marks each one "available", "taken" or "uncertain".

Those three words are guesses made from the outside: a DNS answer, an HTTP status code, a search result. Several of them are wrong in a systematic way, in both directions. The [table below](#what-each-check-does-and-how-far-to-trust-it) says which ones, with what was observed when they were run.

---

## Is it for you?

- **Yes, if you are brainstorming names with an AI assistant** and want it to drop the candidates that are obviously in use (a live `.com`, an existing npm package, a GitHub account) before you look closer by hand.
- **Probably not, if you need to know whether a name can be registered.** BrandCheck does not ask a domain registry or registrar, does not log in to any social network, and does not search a trademark register. "Available" in its report never means "you can register this".
- **Not for trademark clearance.** The only trademark lookup in the code targets the French INPI and currently returns "uncertain" for every name ([Known limits](#known-limits)). No other office is queried: not EUIPO, not WIPO, not USPTO, not any national office. Similar names, phonetic matches, classes of goods and services, logos, company names and unregistered rights are not looked at. The report is not legal advice and is not a prior-rights search.
- **The report is written in French**, and so are the tool descriptions. There is no language option.
- **Requirements:** Node.js 20 or later, an internet connection, and an MCP client that starts local programs. claude.ai in a web browser and the mobile apps cannot reach a program on your computer. It was run on macOS with Node.js 25 only; Linux, Windows and Node.js 20 were not tested.

## Before you install

- **License.** MIT, as declared in `package.json`. The repository does not contain a `LICENSE` file yet.
- **What gets installed.** One npm package, about 70 KB unpacked, with two direct dependencies (the MCP SDK and zod) and their own dependencies: 96 packages and about 26 MB on disk in all, measured by installing version 1.0.3 in an empty folder. No native binary. No API key, no account.
- **What runs.** A Node.js process started by your MCP client, with your user's rights, for as long as the client keeps it open. It has no sandbox of its own.
- **What an agent can do with it.** Send the names it is given to the websites listed under [Your data](#your-data), and read the answers. The tools take a name and a few switches. They do not read or write your files, run no command and change nothing on any website.
- **It updates itself** from npm when started through its launcher, which is the default since version 1.0.2: it downloads and runs new versions without asking ([Automatic updates](#automatic-updates)). Turn that off with `NO_UPDATE_NOTIFIER=1` or `SOFLUTION_AUTO_UPDATE=0`.
- **One maintainer, no tests, no outside review.** The repository has no automated test. Nobody outside the publisher has measured the accuracy of the checks or reviewed the code. What is written here can be checked in `src/index.ts` (about 400 lines) and `bin/supervise.cjs`, in the repository: the npm package ships the compiled `dist/` folder, not `src/`.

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

To stay on one version, replace `brandcheck@latest` with an exact one, for example `brandcheck@1.0.3`, and turn automatic updates off (see below): a pinned copy started through the launcher still moves to newer versions otherwise.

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
| `brandcheck` | `name`, and five optional switches, all on by default: `domains`, `social`, `apps`, `trademark`, `tech` | All 26 lookups, or the groups left on |
| `brandcheck_domains` | `name`, optional `tlds` (list of extensions) | The DNS lookups only. Default extensions: `com`, `fr`, `io`, `co`, `app`, `ai`, `dev`, `org`, `net`, `eu` |
| `brandcheck_social` | `name` | The 11 social lookups only |

The 26 lookups are 10 domain extensions, 11 social networks, 2 app stores, 1 trademark lookup, npm and GitHub. They run in parallel. Each HTTP request has a time limit for the server's first answer: 8 seconds (social networks, npm, GitHub) or 10 seconds (app stores, INPI). For the social networks and GitHub, a request that fails or times out is tried once more as a `GET` with a new 8-second limit, so one lookup can take about 16 seconds. Reading the body of an answer and the DNS lookups have no time limit of their own.

**How the name is transformed.** `brandcheck` and `brandcheck_social` lowercase the name and remove every character that is not `a` to `z` or `0` to `9` before the domain, social, npm and GitHub lookups: "My Brand-2" is checked as `mybrand2`, and an accented letter is dropped, not replaced. The app stores and INPI receive the name as typed. `brandcheck_domains` keeps hyphens.

### What each check does, and how far to trust it

"Observed" is what one run returned on 2026-12-01, from one computer in France, for three inputs: a well-known brand that holds an account everywhere, and two random strings of letters that exist nowhere. A correct check answers "taken" for the first and "available" for the other two. These websites change their behaviour often and answer differently by country, IP address and request rate, so another run can differ.

| Check | What the code does | Observed |
|-------|--------------------|----------|
| Domains | Asks your DNS resolver for an IPv4 address (A record) of `name.tld`. An address means "taken"; "no such domain" or "no A record" means "available". No WHOIS, no RDAP, no registry or registrar is asked. | Correct for 29 of 30. The `.app` domain of the well-known brand is registered but has no A record: reported "available". |
| X | `HEAD https://x.com/name`. 404 or 410 means "available", 200 means "taken", 403 or 429 means "uncertain". Same rule for every social network below. | Correct for the three inputs. |
| LinkedIn | `HEAD https://www.linkedin.com/company/name/` (company pages only, not personal profiles) | Correct for the three inputs. |
| YouTube | `HEAD https://www.youtube.com/@name` | Correct for the three inputs. |
| Snapchat | `HEAD https://www.snapchat.com/add/name` | Correct for the three inputs. |
| Instagram | `HEAD https://www.instagram.com/name/` | Not usable: one random string got "uncertain" (HTTP 500), the other "taken". |
| TikTok | `HEAD https://www.tiktok.com/@name` | Not usable: "taken" for the random strings. |
| Threads | `HEAD https://www.threads.net/@name` | Not usable: "taken" for the random strings. |
| Pinterest | `HEAD https://www.pinterest.com/name/` | Not usable: "taken" for the random strings. |
| Reddit | `HEAD https://www.reddit.com/r/name` (a subreddit, not a user name) | Not usable: "taken" for the random strings. |
| Facebook | `HEAD https://www.facebook.com/name` | Not usable: "uncertain" (HTTP 400) for every input. |
| Bluesky | `HEAD https://bsky.app/profile/name.bsky.social` | Not usable: "available" for every input, including the well-known brand. |
| App Store | iTunes Search API, French store only, first 5 results. "Taken" if a result has exactly that app name, or a bundle identifier that contains the name. | Correct for the three inputs. |
| Google Play | Downloads the search results page and looks for the name between quotes or tags in the HTML. | Not usable: "taken" for the random strings. |
| INPI (French trademarks) | `GET https://data.inpi.fr/api/v1/marques?q=name`. On any error, "uncertain" with a link to search by hand. | Not usable: the address answers HTTP 403, so every name gets "uncertain". |
| npm | `GET https://registry.npmjs.org/name`. 404 means "available". | Correct for the three inputs. |
| GitHub | `HEAD https://github.com/name` (user or organization). 404 means "available"; anything else means "taken". | Correct for the three inputs. |

### The report

A Markdown text in French: a count of "dispo", "pris" and "incertain", one table per group with a link for each lookup, then a short recommendation. An excerpt, for a random string:

```
| .com | ✅ Dispo | https://zqxvkwplomtrf.com |
| X (Twitter) | ✅ Dispo | https://x.com/zqxvkwplomtrf |
| TikTok | ❌ Pris | https://www.tiktok.com/@zqxvkwplomtrf |
| Google Play | ❌ Pris | https://play.google.com/store/search?q=zqxvkwplomtrf&c=apps |
```

The recommendation has two parts. The first looks at the `.com` and the `.fr` only: when both look free it encourages you to go ahead, whatever the other lookups returned, including when the trademark lookup failed. The second is a sentence about INPI, added only when the INPI lookup gives an answer, which it currently never does. With `domains` switched off and no INPI answer, the heading is printed with nothing under it. Do not read the recommendation as a conclusion.

---

## Your data

BrandCheck has no telemetry, no analytics, no account and no API key. It stores nothing about the names you check. The names leave your computer, though: checking a name means sending it to third parties, from your IP address.

| When | Where | What is sent |
|------|-------|--------------|
| Domain lookups | The DNS resolver configured on your computer (your internet provider's, or the one you chose) | `name.tld` for each extension |
| Social lookups | `x.com`, `www.instagram.com`, `www.tiktok.com`, `www.linkedin.com`, `www.facebook.com`, `www.youtube.com`, `www.threads.net`, `www.pinterest.com`, `www.reddit.com`, `www.snapchat.com`, `bsky.app` | The name, in the address of the page. Redirects are followed, so other hosts of the same companies can be reached. |
| App store lookups | `itunes.apple.com`, `play.google.com` | The name, as a search query |
| Trademark lookup | `data.inpi.fr` | The name, as a search query |
| npm and GitHub lookups | `registry.npmjs.org`, `github.com` | The name, in the address |
| Update check | `registry.npmjs.org` | A request for the latest `brandcheck` version. Not the names. |
| Automatic update | The npm registry configured on your computer | An ordinary `npm install brandcheck@<version>` |

- **The requests do not say they come from BrandCheck.** The social, GitHub and Google Play requests carry the `User-Agent` of a desktop Chrome browser, and the INPI request carries `depsonar/1.0`. Some of these websites forbid automated requests in their terms of use; the default full check sends 16 HTTP requests per name.
- **Timing.** A name you check before registering anything is visible to those websites and to your DNS resolver before you own it.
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
- No `LICENSE` file in the repository, no automated test, and the package was run on macOS only.
- **Dependencies.** Up to version 1.0.2, `npm audit` reported known vulnerabilities in 12 packages of the pinned dependency tree, brought by the MCP SDK. With the dependencies pinned for 1.0.3, `npm audit` reported none on 2026-12-01. An `npx` install resolves dependencies afresh, so this can change with later advisories.
- **Node.js 18 is no longer accepted.** A dependency of the MCP SDK (`@hono/node-server`) requires Node.js 20.

**"Available" that is wrong**

- **Domains.** A registered domain with no IPv4 address is reported "available": a domain kept without a website, used for email only, reachable over IPv6 only, on hold, or reserved by its registry. An extension that does not exist is reported "available" too.
- **Bluesky** answered "available" for every name tested.
- **App Store.** Only the French store and the first 5 results are read. An app that exists in another country, or sits lower in the results, is missed.
- **`brandcheck_social` and `brandcheck`** remove hyphens, spaces, dots and underscores from the name. The handle that is checked can differ from the one you typed.

**"Taken" that is wrong**

- **TikTok, Threads, Pinterest, Reddit and Google Play** answered "taken" for names that do not exist. Instagram did so on one of two tries.
- **GitHub.** Any answer other than 404 counts as "taken", including a timeout, a rate limit or no network.
- **App Store.** A bundle identifier that merely contains the name counts as "taken": a short name matches unrelated apps.
- **`brandcheck_domains`** prints a lookup that failed (DNS error, timeout) with a question mark followed by the word "pris" (taken).

**Not checked at all**

- **Trademarks.** The INPI lookup fails for every name, and no other trademark office is in the code. Had it answered, the code would only have compared the name with the first 5 results of a text search.
- Whether a domain can be bought, its price, premium or reserved names, extensions other than the ten listed (unless you pass `tlds`).
- Whether a social handle can be created: reserved, banned or deactivated accounts, and each network's naming rules.
- Company registers, a competitor using the name under another spelling, search engine results.
- A name with no letter from `a` to `z` and no digit (for example a name written in another alphabet) is reduced to an empty string. The report is then about the home pages of the websites, not about the name.

**Reliability**

- The rules rely on status codes and page content that these websites change without notice. The "Observed" column is one run, not a measurement. There is no retry and no cache.
- Many calls in a row from the same IP address can be rate-limited, which turns answers into "uncertain" or into a wrong "taken".

## Changelog and security

- [CHANGELOG.md](CHANGELOG.md): what changed in each version.
- [SECURITY.md](SECURITY.md): how to report a vulnerability, and what the program does on your machine and on the network.

## Also by Soflution

- **[depsonar](https://github.com/Soflutionltd/depsonar)**: an MCP server that checks, audits and updates the dependencies of local code projects.

## License

MIT, as declared in `package.json`. Published by Soflution.
