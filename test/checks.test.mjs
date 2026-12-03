// Chaque contrôle est testé avec un réseau simulé : aucun appel réel.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  brandCheck,
  checkAppStore,
  checkDomain,
  checkGitHub,
  checkGooglePlay,
  checkNpm,
  checkSocials,
  formatDomainResults,
  formatResults,
  normalizeName,
  resetRdapBootstrap,
} from "../dist/checks.js";
import { checkTrademarks } from "../dist/trademarks.js";

const BOOTSTRAP = JSON.stringify({
  services: [
    [["com", "net"], ["https://rdap.example-registry.test/v1/"]],
    [["fr"], ["http://plain.example.test/", "https://rdap.example-fr.test"]],
  ],
});

function dnsError(code) {
  return Object.assign(new Error(code), { code });
}

/** Réseau simulé : `routes` associe un début d'URL à { status, body } ou à une erreur à lever. */
function fakeNetwork(routes = {}, nameServers = {}) {
  const calls = [];
  return {
    calls,
    fetch: async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method });
      if (String(url) === "https://data.iana.org/rdap/dns.json" && !("https://data.iana.org" in routes)) {
        return new Response(BOOTSTRAP, { status: 200 });
      }
      const key = Object.keys(routes).find((prefix) => String(url).startsWith(prefix));
      if (!key) throw new Error(`URL inattendue dans le test : ${url}`);
      const route = routes[key];
      if (route instanceof Error) throw route;
      return new Response(init.method === "HEAD" ? null : (route.body ?? ""), { status: route.status });
    },
    resolveNs: async (domain) => {
      const answer = nameServers[domain];
      if (answer === undefined) throw dnsError("ENOTFOUND");
      if (typeof answer === "string") throw dnsError(answer);
      return answer;
    },
  };
}

function byPlatform(results, platform) {
  const found = results.find((result) => result.platform === platform);
  assert.ok(found, `résultat absent pour ${platform}`);
  return found;
}

beforeEach(() => resetRdapBootstrap());

// ─── Domaines ─────────────────────────────────────────────────────────

test("domaine enregistré au registre : pris, même sans adresse IP", async () => {
  const network = fakeNetwork({ "https://rdap.example-registry.test/v1/domain/monapp.com": { status: 200 } });
  const result = await checkDomain("monapp", "com", network);
  assert.equal(result.status, "taken");
  assert.equal(result.available, false);
});

test("domaine absent du registre : dispo", async () => {
  const network = fakeNetwork({ "https://rdap.example-registry.test/v1/domain/monapp.net": { status: 404 } });
  const result = await checkDomain("monapp", "net", network);
  assert.equal(result.status, "available");
  assert.equal(result.available, true);
});

test("le serveur RDAP en https est préféré à celui en http", async () => {
  const network = fakeNetwork({ "https://rdap.example-fr.test/domain/monapp.fr": { status: 200 } });
  assert.equal((await checkDomain("monapp", "fr", network)).status, "taken");
});

test("registre qui limite le débit ou tombe : incertain, jamais dispo ni pris", async () => {
  const limited = fakeNetwork({ "https://rdap.example-registry.test/v1/domain/": { status: 429 } });
  assert.equal((await checkDomain("monapp", "com", limited)).status, "unknown");
  resetRdapBootstrap();
  const down = fakeNetwork({ "https://rdap.example-registry.test/v1/domain/": new Error("ECONNRESET") });
  const result = await checkDomain("monapp", "com", down);
  assert.equal(result.status, "unknown");
  assert.equal(result.available, null);
});

test("liste RDAP de l'IANA injoignable : incertain, et la panne n'est pas gardée en mémoire", async () => {
  const down = fakeNetwork({ "https://data.iana.org": new Error("ENETUNREACH") });
  assert.equal((await checkDomain("monapp", "com", down)).status, "unknown");
  const up = fakeNetwork({ "https://rdap.example-registry.test/v1/domain/monapp.com": { status: 404 } });
  assert.equal((await checkDomain("monapp", "com", up)).status, "available");
});

test("la liste RDAP n'est téléchargée qu'une fois", async () => {
  const network = fakeNetwork({ "https://rdap.example-registry.test/v1/domain/": { status: 404 } });
  await Promise.all([checkDomain("monapp", "com", network), checkDomain("monapp", "net", network)]);
  await checkDomain("autre", "com", network);
  assert.equal(network.calls.filter((call) => call.url.startsWith("https://data.iana.org")).length, 1);
});

test("extension sans RDAP : la délégation DNS sert d'indice", async () => {
  const network = fakeNetwork({}, { "monapp.io": ["ns1.example.test"], io: ["a0.nic.io"] });
  const takenResult = await checkDomain("monapp", "io", network);
  assert.equal(takenResult.status, "taken");
  assert.match(takenResult.detail, /indice DNS/);
  const freeResult = await checkDomain("libre", "io", network);
  assert.equal(freeResult.status, "available");
  assert.match(freeResult.detail, /indice DNS/);
});

test("extension sans RDAP : erreur DNS ou extension inconnue donnent incertain", async () => {
  const failing = fakeNetwork({}, { "monapp.eu": "ESERVFAIL", eu: ["x.dns.eu"] });
  assert.equal((await checkDomain("monapp", "eu", failing)).status, "unknown");
  const unknownTld = fakeNetwork();
  const result = await checkDomain("monapp", "zz", unknownTld);
  assert.equal(result.status, "unknown");
  assert.equal(result.detail, "extension inconnue");
});

test("nom de domaine invalide : incertain sans appel réseau", async () => {
  const network = fakeNetwork();
  assert.equal((await checkDomain("-monapp", "com", network)).status, "unknown");
  assert.equal((await checkDomain("monapp", "c/om", network)).status, "unknown");
  assert.equal(network.calls.length, 0);
});

// ─── Réseaux sociaux ──────────────────────────────────────────────────

const SOCIAL_FREE_ROUTES = {
  "https://x.com/": { status: 404 },
  "https://www.linkedin.com/": { status: 404 },
  "https://www.youtube.com/": { status: 404 },
  "https://www.snapchat.com/": { status: 404 },
  "https://www.tiktok.com/": { status: 200, body: '{"statusCode":10221}' },
  "https://www.pinterest.com/": { status: 200, body: "<h1>User not found</h1>" },
  "https://public.api.bsky.app/": { status: 400, body: '{"error":"InvalidRequest","message":"Unable to resolve handle"}' },
};

test("pseudo libre : dispo sur les sept sites contrôlés, non vérifiable sur les quatre autres", async () => {
  const results = await Promise.all(checkSocials("monapp", fakeNetwork(SOCIAL_FREE_ROUTES)));
  for (const platform of ["X (Twitter)", "LinkedIn (company)", "YouTube", "Snapchat", "TikTok", "Pinterest", "Bluesky"]) {
    assert.equal(byPlatform(results, platform).status, "available", platform);
  }
  for (const platform of ["Instagram", "Facebook", "Threads", "Reddit"]) {
    const result = byPlatform(results, platform);
    assert.equal(result.status, "unverifiable", platform);
    assert.equal(result.available, null, platform);
    assert.match(result.url, /monapp/);
  }
  assert.equal(results.length, 11);
});

test("pseudo pris : pris sur les sept sites contrôlés", async () => {
  const network = fakeNetwork({
    "https://x.com/": { status: 200 },
    "https://www.linkedin.com/": { status: 200 },
    "https://www.youtube.com/": { status: 200 },
    "https://www.snapchat.com/": { status: 200 },
    "https://www.tiktok.com/": { status: 200, body: '{"uniqueId":"MonApp","statusCode":0}' },
    "https://www.pinterest.com/": { status: 200, body: '{"username":"monapp"}' },
    "https://public.api.bsky.app/": { status: 200, body: '{"did":"did:plc:abc"}' },
  });
  const results = await Promise.all(checkSocials("monapp", network));
  for (const platform of ["X (Twitter)", "LinkedIn (company)", "YouTube", "Snapchat", "TikTok", "Pinterest", "Bluesky"]) {
    assert.equal(byPlatform(results, platform).status, "taken", platform);
  }
});

test("page sans marqueur, blocage ou panne : incertain, jamais un verdict par défaut", async () => {
  const network = fakeNetwork({
    "https://x.com/": { status: 403 },
    "https://www.linkedin.com/": { status: 999 },
    "https://www.youtube.com/": { status: 429 },
    "https://www.snapchat.com/": new Error("ECONNRESET"),
    "https://www.tiktok.com/": { status: 200, body: "<html>page de vérification</html>" },
    "https://www.pinterest.com/": { status: 200, body: "<html></html>" },
    "https://public.api.bsky.app/": { status: 502, body: "" },
  });
  const results = await Promise.all(checkSocials("monapp", network));
  for (const platform of ["X (Twitter)", "LinkedIn (company)", "YouTube", "Snapchat", "TikTok", "Pinterest", "Bluesky"]) {
    const result = byPlatform(results, platform);
    assert.equal(result.status, "unknown", platform);
    assert.equal(result.available, null, platform);
  }
});

test("TikTok : le pseudo d'un autre compte dans la page ne compte pas", async () => {
  const network = fakeNetwork({ ...SOCIAL_FREE_ROUTES, "https://www.tiktok.com/": { status: 200, body: '{"uniqueId":"monapp2"}' } });
  const results = await Promise.all(checkSocials("monapp", network));
  assert.equal(byPlatform(results, "TikTok").status, "unknown");
});

test("pseudo trop long pour un site : incertain sans appel, jamais dispo", async () => {
  const longName = "a".repeat(31);
  const network = fakeNetwork({ "https://www.linkedin.com/": { status: 404 } });
  const results = await Promise.all(checkSocials(longName, network));
  for (const platform of ["X (Twitter)", "YouTube", "Snapchat", "TikTok", "Pinterest", "Bluesky"]) {
    const result = byPlatform(results, platform);
    assert.equal(result.status, "unknown", platform);
    assert.match(result.detail, /n'accepte pas plus de/, platform);
  }
  assert.deepEqual(network.calls.map((call) => new URL(call.url).host), ["www.linkedin.com"]);
  assert.equal((await checkGitHub("a".repeat(40), fakeNetwork())).status, "unknown");
});

test("pseudo à la longueur maximale : le contrôle a lieu", async () => {
  const results = await Promise.all(checkSocials("a".repeat(15), fakeNetwork(SOCIAL_FREE_ROUTES)));
  assert.equal(byPlatform(results, "X (Twitter)").status, "available");
  assert.equal(byPlatform(results, "Snapchat").status, "available");
});

// ─── Boutiques d'applications ─────────────────────────────────────────

function appStore(titles, status = 200) {
  const body = JSON.stringify({ resultCount: titles.length, results: titles.map((trackName) => ({ trackName, bundleId: "com.example.monapp" })) });
  return fakeNetwork({ "https://itunes.apple.com/": { status, body } });
}

test("App Store : pris sur un titre qui est le nom ou commence par lui", async () => {
  assert.equal((await checkAppStore("monapp", appStore(["Autre", "MonApp"]))).status, "taken");
  assert.equal((await checkAppStore("monapp", appStore(["MonApp 3"]))).status, "taken");
  const withSuffix = await checkAppStore("monapp", appStore(["MonApp - Notes"]));
  assert.equal(withSuffix.status, "taken");
  assert.equal(withSuffix.detail, '"MonApp - Notes"');
});

test("App Store : un identifiant de bundle ou un mot plus long qui contient le nom ne vaut pas « pris »", async () => {
  const bundleOnly = await checkAppStore("monapp", appStore(["Liste de courses"]));
  assert.equal(bundleOnly.status, "unknown");
  assert.equal((await checkAppStore("monapp", appStore(["MonApplication"]))).status, "unknown");
});

test("App Store : l'absence du nom dans les résultats ne vaut jamais « dispo »", async () => {
  const none = await checkAppStore("monapp", appStore([]));
  assert.equal(none.status, "unknown");
  assert.equal(none.available, null);
  assert.equal((await checkAppStore("monapp", appStore([], 503))).status, "unknown");
  const invalidJson = fakeNetwork({ "https://itunes.apple.com/": { status: 200, body: "<html>" } });
  assert.equal((await checkAppStore("monapp", invalidJson)).status, "unknown");
});

test("Google Play : le nom cherché renvoyé dans la page ne vaut pas « pris »", async () => {
  const echoed = fakeNetwork({ "https://play.google.com/": { status: 200, body: '<input value="monapp"><script>["monapp"]</script>' } });
  const result = await checkGooglePlay("monapp", echoed);
  assert.equal(result.status, "unknown");
  assert.equal(result.available, null);
});

test("Google Play : pris sur un titre qui est le nom ou commence par lui, incertain sinon", async () => {
  const exact = fakeNetwork({ "https://play.google.com/": { status: 200, body: '<span class="DdYX5">Autre &amp; Co</span><span class="DdYX5">MonApp</span>' } });
  const takenResult = await checkGooglePlay("monapp", exact);
  assert.equal(takenResult.status, "taken");
  assert.equal(takenResult.detail, '"MonApp"');
  const featured = fakeNetwork({ "https://play.google.com/": { status: 200, body: '<div class="vWM94c">monapp</div>' } });
  assert.equal((await checkGooglePlay("monapp", featured)).status, "taken");
  const near = fakeNetwork({ "https://play.google.com/": { status: 200, body: '<span class="DdYX5">MonApp Pro</span>' } });
  assert.equal((await checkGooglePlay("monapp", near)).status, "taken");
  const other = fakeNetwork({ "https://play.google.com/": { status: 200, body: '<span class="DdYX5">MonApplication</span>' } });
  const nearResult = await checkGooglePlay("monapp", other);
  assert.equal(nearResult.status, "unknown");
  assert.match(nearResult.detail, /1 premiers résultats/);
});

// ─── Marques, npm, GitHub ─────────────────────────────────────────────

test("marques : sans identifiants, chaque registre dit quelles variables définir", async () => {
  const network = fakeNetwork();
  const { results, records } = await checkTrademarks("Mon App", network, {});
  assert.equal(results.length, 2);
  assert.equal(records.length, 0);
  assert.equal(network.calls.length, 0);
  for (const result of results) {
    assert.equal(result.status, "unverifiable");
    assert.equal(result.available, null);
    assert.match(result.url, /Mon%20App/);
  }
  assert.match(results[0].detail, /INPI_USERNAME et INPI_PASSWORD/);
  assert.match(results[1].detail, /EUIPO_CLIENT_ID et EUIPO_CLIENT_SECRET/);
  assert.match(results[0].url, /^https:\/\/data\.inpi\.fr\/search\?q=/);
  assert.match(results[1].url, /^https:\/\/www\.tmdn\.org\/tmview\//);
});

test("npm et GitHub : 404 dispo, 200 pris, le reste incertain", async () => {
  const free = fakeNetwork({ "https://registry.npmjs.org/": { status: 404 }, "https://github.com/": { status: 404 } });
  assert.equal((await checkNpm("monapp", free)).status, "available");
  assert.equal((await checkGitHub("monapp", free)).status, "available");
  const used = fakeNetwork({ "https://registry.npmjs.org/": { status: 200, body: "{}" }, "https://github.com/": { status: 200 } });
  assert.equal((await checkNpm("monapp", used)).status, "taken");
  assert.equal((await checkGitHub("monapp", used)).status, "taken");
  const broken = fakeNetwork({ "https://registry.npmjs.org/": new Error("ETIMEDOUT"), "https://github.com/": new Error("ETIMEDOUT") });
  assert.equal((await checkNpm("monapp", broken)).status, "unknown");
  const github = await checkGitHub("monapp", broken);
  assert.equal(github.status, "unknown");
  assert.equal(github.available, null);
  const limited = fakeNetwork({ "https://github.com/": { status: 429 } });
  assert.equal((await checkGitHub("monapp", limited)).status, "unknown");
});

// ─── Contrôle complet et mise en forme ────────────────────────────────

test("brandCheck : un nom sans lettre ni chiffre est refusé", async () => {
  await assert.rejects(() => brandCheck("!!!", {}, fakeNetwork()), /au moins une lettre ou un chiffre/);
});

test("le nom contrôlé est sans accent ni séparateur, et le rapport le dit", async () => {
  assert.equal(normalizeName("Café Été-2"), "cafeete2");
  const network = fakeNetwork({ "https://registry.npmjs.org/cafeete2": { status: 404 }, "https://github.com/cafeete2": { status: 404 } });
  const results = await brandCheck("Café Été-2", { domains: false, social: false, apps: false, trademark: false, env: {} }, network);
  assert.deepEqual(results.map((result) => result.status), ["available", "available"]);
  const report = formatResults("Café Été-2", results);
  assert.match(report, /Nom contrôlé sur les domaines, les réseaux, npm et GitHub : `cafeete2`/);
  assert.doesNotMatch(formatResults("monapp", results), /Nom contrôlé/);
});

test("brandCheck : les options coupent les familles de contrôles", async () => {
  const results = await brandCheck("monapp", { domains: false, social: false, apps: false, tech: false, env: {} }, fakeNetwork());
  assert.deepEqual(results.map((result) => result.category), ["trademark", "trademark"]);
});

test("le rapport compte les quatre statuts et ne recommande jamais de foncer", async () => {
  const network = fakeNetwork({ "https://rdap.example-registry.test/v1/domain/monapp.com": { status: 404 }, "https://rdap.example-fr.test/domain/monapp.fr": { status: 404 } });
  const results = [await checkDomain("monapp", "com", network), await checkDomain("monapp", "fr", network), ...(await checkTrademarks("monapp", network, {})).results];
  const report = formatResults("monapp", results);
  assert.match(report, /✅ 2 dispo · ❌ 0 pris · ❓ 0 incertain · 🔗 2 non vérifiable/);
  assert.match(report, /Domaines : libres \.com, \.fr ; pris aucun ; sans verdict aucun\./);
  assert.match(report, /ne dit rien des marques déposées/);
  assert.doesNotMatch(report, /Fonce/);
});

test("la liste des domaines n'affiche pas « pris » pour un résultat incertain", async () => {
  const network = fakeNetwork({ "https://rdap.example-registry.test/v1/domain/": { status: 500 } });
  const results = [await checkDomain("monapp", "com", network)];
  const report = formatDomainResults("MonApp", "monapp", results);
  assert.match(report, /❓ Incertain \*\*monapp\.com\*\*/);
  assert.doesNotMatch(report, /Pris|pris/);
});
