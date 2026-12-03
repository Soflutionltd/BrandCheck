// Trademark registers (INPI, EUIPO) and Cloudflare prices, tested with a simulated network: no real call.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  checkEuipo,
  checkInpi,
  checkTrademarks,
  euipoQuery,
  formatTrademarkRecords,
  inpiContainsQuery,
  inpiExactQuery,
  inpiState,
  nameVariants,
  parseInpiHits,
  resetEuipoToken,
  resetInpiSession,
} from "../dist/trademarks.js";
import { addCloudflarePrices, checkSocials, formatResults } from "../dist/checks.js";

const INPI_ENV = { INPI_USERNAME: "user@example.test", INPI_PASSWORD: "secret-password" };
const EUIPO_ENV = { EUIPO_CLIENT_ID: "client-id", EUIPO_CLIENT_SECRET: "client-secret" };

/** Simulated network: `handler(url, init)` returns a Response or throws. Every call is recorded. */
function network(handler) {
  const calls = [];
  return {
    calls,
    fetch: async (url, init = {}) => {
      calls.push({ url: String(url), init });
      return handler(String(url), init);
    },
    resolveNs: async () => [],
  };
}

function json(status, body, headers = []) {
  return new Response(JSON.stringify(body), { status, headers: [["content-type", "application/json"], ...headers] });
}

// Real INPI shape: ApplicationNumber without prefix, the prefixed number only in the notice link,
// repeated fields with value null and an array in values, no status on international marks.
const COLLECTIONS = { FR: "FMARK", EU: "CTMARK", WO: "TMINT" };

function inpiHit(number, mark, status, classes, holder, extra = {}) {
  const digits = number.slice(2);
  const field = (name, content) => (Array.isArray(content) ? { name, value: null, values: content } : { name, value: content });
  const fields = [
    field("ApplicationNumber", digits),
    field("Mark", mark),
    field("ClassNumber", classes.length === 1 ? classes[0] : classes),
    field("ukey", `${COLLECTIONS[number.slice(0, 2)]}|${digits}`),
  ];
  if (status) fields.push(field("MarkCurrentStatusCode", status));
  if (holder) fields.push(field("DEPOSANT", holder));
  for (const [name, content] of Object.entries(extra)) fields.push(field(name, content));
  return {
    documentId: digits,
    xml: { href: `https://api-gateway.inpi.fr/services/apidiffusion/api/marques/notice/${number}` },
    fields,
  };
}

const INPI_RESULTS = {
  metadata: { count: 7 },
  results: [
    inpiHit("WO1806035", "LIGHT FRAME", null, ["42"], "Light Frame, Ltd.", { ExpiryDate: "20340520", DesignatedCountryCode: ["CH", "EM"] }),
    inpiHit("WO746259", "LIGHTFRAME", null, ["9"], "Ancien Titulaire", { ExpiryDate: "20201024", DesignatedCountryCode: ["FR"] }),
    inpiHit("EU4981486", "LightFrame", "Registration surrendered", ["9", "11", "16"], "Autre Titulaire"),
    inpiHit("FR4000001", "LIGHTFRAME STUDIO", "Marque enregistrée", ["9", "41"], "Studio Exemple"),
    inpiHit("FR3000002", "Lightframe", "Marque expirée", ["16"], "Ancien Titulaire"),
    inpiHit("FR3000003", "LIGHT FRAMES PRO", "Marque enregistrée", ["7"], "Autre Titulaire"),
    inpiHit("FR3000004", "LIGHT FAME", "Marque enregistrée", ["7"], "Bruit NGram"),
  ],
};

function inpiHandler({ search = () => json(200, INPI_RESULTS), login = () => json(200, {}, [["set-cookie", "access_token=abc; Path=/"], ["set-cookie", "refresh_token=def; Path=/"]]) } = {}) {
  return (url, init) => {
    if (url.endsWith("/services/uaa/api/authenticate")) return json(401, {}, [["set-cookie", "XSRF-TOKEN=xsrf-1; Path=/"]]);
    if (url.endsWith("/auth/login")) return login(init);
    if (url.endsWith("/marques/search")) return search(init);
    throw new Error(`URL inattendue : ${url}`);
  };
}

beforeEach(() => {
  resetInpiSession();
  resetEuipoToken();
});

// ─── Name variants and queries ────────────────────────────────────────

test("variantes : le nom collé, tel que saisi, et chaque coupure en deux mots", () => {
  const variants = nameVariants("LightFrame");
  assert.ok(variants.includes("lightframe"));
  assert.ok(variants.includes("light frame"));
  assert.ok(variants.includes("light-frame"));
  assert.deepEqual(nameVariants("Mon App").slice(0, 2), ["monapp", "mon app"]);
  assert.deepEqual(nameVariants("a" + "b".repeat(25)), ["a" + "b".repeat(25)], "pas de coupure au-delà de 20 caractères");
});

test("requêtes : INPI en syntaxe Solr, EUIPO en RSQL", () => {
  assert.match(inpiExactQuery("lightframe"), /^\[Mark_Exp="lightframe"\] OU /);
  assert.match(inpiExactQuery("lightframe"), /\[Mark_Exp="light frame"\]/);
  assert.doesNotMatch(inpiExactQuery("lightframe"), /NGram/);
  assert.equal(inpiContainsQuery("Light Frame"), "[NGram_Mark=lightframe]");
  assert.match(euipoQuery("lightframe"), /^\(wordMarkSpecification\.verbalElement=="\*lightframe\*" or /);
  assert.match(euipoQuery("lightframe"), /verbalElement=="\*light frame\*"/);
});

test("statuts INPI : libellés lus sans tenir compte des accents", () => {
  assert.equal(inpiState("Marque enregistrée"), "live");
  assert.equal(inpiState("Renouvellement"), "live");
  assert.equal(inpiState("Marque expirée"), "expired");
  assert.equal(inpiState("Demande rejetée"), "refused");
  assert.equal(inpiState("Demande retirée"), "withdrawn");
  assert.equal(inpiState("Marque radiée"), "cancelled");
  assert.equal(inpiState("Demande déposée"), "pending");
  assert.equal(inpiState("XYZ"), "unknown");
  assert.equal(inpiState("WITHDRAWN"), "withdrawn");
  assert.equal(inpiState("Surrendered"), "cancelled");
  assert.equal(inpiState("Marque déchue"), "cancelled");
  assert.equal(inpiState("Registration expired"), "expired");
  assert.equal(inpiState("Registration surrendered"), "cancelled");
  assert.equal(inpiState("Demande publiée"), "pending");
  assert.equal(inpiState("Demande totalement rejetée"), "refused");
  assert.equal(inpiState("Marque ayant fait l'objet d'un retrait total"), "withdrawn");
});

test("INPI : entités XML décodées, marque sans numéro préfixé ni collection illisible", () => {
  const parsed = parseInpiHits("charlys", {
    results: [
      inpiHit("FR4983832", "Charly&apos;s", "Marque ayant fait l&apos;objet d&apos;un retrait total", ["30"], "Exemple &amp; Fils"),
      { documentId: "123", fields: [{ name: "ApplicationNumber", value: "123" }, { name: "Mark", value: "CHARLYS" }] },
    ],
  });
  assert.equal(parsed.unreadable, 1);
  assert.deepEqual(parsed.records.map((record) => [record.name, record.holder, record.state]), [["Charly's", "Exemple & Fils", "withdrawn"]]);
});

// ─── INPI ─────────────────────────────────────────────────────────────

test("INPI : connexion XSRF puis cookies, nom exact séparé des noms qui le contiennent", async () => {
  const net = network(inpiHandler());
  const { result, records } = await checkInpi("lightframe", net, INPI_ENV);
  const login = net.calls.find((call) => call.url.endsWith("/auth/login"));
  assert.equal(login.init.headers["X-XSRF-TOKEN"], "xsrf-1");
  assert.deepEqual(JSON.parse(login.init.body), { username: INPI_ENV.INPI_USERNAME, password: INPI_ENV.INPI_PASSWORD, rememberMe: true });
  const searches = net.calls.filter((call) => call.url.endsWith("/marques/search"));
  assert.equal(searches.length, 2, "nom exact puis noms qui le contiennent, à part");
  assert.match(searches[0].init.headers.Cookie, /access_token=abc/);
  assert.deepEqual(JSON.parse(searches[0].init.body).collections, ["FR", "EU", "WO"]);
  assert.match(JSON.parse(searches[0].init.body).query, /^\[Mark_Exp=/);
  assert.match(JSON.parse(searches[1].init.body).query, /^\[NGram_Mark=/);

  assert.equal(result.status, "taken");
  assert.match(result.detail, /WO1806035/);
  const wo = records.find((record) => record.number === "WO1806035");
  assert.deepEqual({ office: wo.office, name: wo.name, holder: wo.holder, state: wo.state, classes: wo.classes, exact: wo.exact }, {
    office: "WO",
    name: "LIGHT FRAME",
    holder: "Light Frame, Ltd.",
    state: "live",
    classes: [42],
    exact: true,
  });
  assert.match(wo.statusLabel, /^en vigueur \(échéance 20\/05\/2034\), désigne CH, UE$/);
  assert.equal(wo.url, "https://data.inpi.fr/marques/WO1806035");
  const oldWo = records.find((record) => record.number === "WO746259");
  assert.equal(oldWo.state, "expired", "enregistrement international sans statut, échéance passée");
  const eu = records.find((record) => record.number === "EU4981486");
  assert.deepEqual({ office: eu.office, state: eu.state, classes: eu.classes }, { office: "EM", state: "cancelled", classes: [9, 11, 16] });
  assert.equal(records.find((record) => record.number === "FR3000002").state, "expired");
  assert.equal(records.find((record) => record.number === "FR4000001").exact, false);
  assert.equal(records.find((record) => record.number === "FR3000003").exact, false, "« LIGHT FRAMES PRO » contient le nom : il reste");
  assert.equal(records.find((record) => record.number === "FR3000004"), undefined, "bruit NGram : le nom n'y figure pas");
});

test("INPI : seules des marques éteintes ou contenant le nom donnent « dispo »", async () => {
  const net = network(inpiHandler({ search: () => json(200, { results: [inpiHit("FR1", "MONAPP", "Marque expirée", ["9"], "X"), inpiHit("FR2", "MONAPP PLUS", "Marque enregistrée", ["35"], "Y")] }) }));
  const { result } = await checkInpi("monapp", net, INPI_ENV);
  assert.equal(result.status, "available");
  assert.match(result.detail, /1 marque\(s\) identique\(s\) éteinte\(s\), 1 marque\(s\) contenant le nom/);
});

test("INPI : session expirée, une seule nouvelle connexion", async () => {
  let searches = 0;
  const net = network(inpiHandler({ search: () => (++searches === 1 ? json(401, {}) : json(200, { results: [] })) }));
  const { result } = await checkInpi("monapp", net, INPI_ENV);
  assert.equal(result.status, "available");
  assert.equal(net.calls.filter((call) => call.url.endsWith("/auth/login")).length, 2);
});

test("INPI : une réponse au format inattendu n'est jamais « dispo »", async () => {
  for (const body of [{ foo: [1] }, { results: [{ fields: [{ name: "Autre", value: "x" }] }] }]) {
    resetInpiSession();
    const { result } = await checkInpi("monapp", network(inpiHandler({ search: () => json(200, body) })), INPI_ENV);
    assert.equal(result.status, "unknown", JSON.stringify(body));
  }
  resetInpiSession();
  const html = await checkInpi("monapp", network(inpiHandler({ search: () => new Response("<html>maintenance</html>", { status: 200 }) })), INPI_ENV);
  assert.equal(html.result.status, "unknown");
  assert.match(html.result.detail, /pas du JSON/);
  assert.doesNotMatch(html.result.detail, /maintenance/);
});

test("INPI : une marque identique au statut non reconnu donne « incertain »", async () => {
  const net = network(inpiHandler({ search: () => json(200, { results: [inpiHit("FR9", "MONAPP", "Code 77", ["9"], "X")] }) }));
  const { result } = await checkInpi("monapp", net, INPI_ENV);
  assert.equal(result.status, "unknown");
  assert.match(result.detail, /statut non reconnu : FR9/);
});

test("INPI : liste du nom exact tronquée, « incertain » ; marque identique en vigueur, « pris » quand même", async () => {
  const many = { metadata: { count: 250 }, results: [inpiHit("FR1", "MONAPP", "Marque expirée", ["9"], "X")] };
  const truncated = await checkInpi("monapp", network(inpiHandler({ search: () => json(200, many) })), INPI_ENV);
  assert.equal(truncated.result.status, "unknown");
  assert.match(truncated.result.detail, /liste incomplète/);
  resetInpiSession();
  const live = { metadata: { count: 250 }, results: [inpiHit("FR2", "MONAPP", "Marque enregistrée", ["9"], "X")] };
  assert.equal((await checkInpi("monapp", network(inpiHandler({ search: () => json(200, live) })), INPI_ENV)).result.status, "taken");
});

test("INPI : un cookie renvoyé par la recherche remplace l'ancien", async () => {
  let searches = 0;
  const net = network(
    inpiHandler({ search: () => (++searches === 1 ? json(200, { results: [] }, [["set-cookie", "XSRF-TOKEN=xsrf-2; Path=/"]]) : json(200, { results: [] })) }),
  );
  await checkInpi("monapp", net, INPI_ENV);
  const second = net.calls.filter((call) => call.url.endsWith("/marques/search"))[1];
  assert.equal(second.init.headers["X-XSRF-TOKEN"], "xsrf-2");
});

test("INPI : identifiants refusés, message clair sans le mot de passe", async () => {
  const net = network(inpiHandler({ login: () => json(401, { title: "Unauthorized" }) }));
  const { result } = await checkInpi("monapp", net, INPI_ENV);
  assert.equal(result.status, "unknown");
  assert.match(result.detail, /vérifier INPI_USERNAME et INPI_PASSWORD/);
  assert.doesNotMatch(JSON.stringify(result), /secret-password/);
});

test("INPI : une variable manquante est nommée", async () => {
  const net = network(() => {
    throw new Error("aucun appel attendu");
  });
  const { result } = await checkInpi("monapp", net, { INPI_USERNAME: "user" });
  assert.equal(result.status, "unverifiable");
  assert.match(result.detail, /non configuré : définir INPI_PASSWORD/);
});

// ─── EUIPO ────────────────────────────────────────────────────────────

function euipoHandler(search, tokenStatus = 200) {
  return (url, init) => {
    if (url.endsWith("/oidc/accessToken")) return tokenStatus === 200 ? json(200, { access_token: "token-1", expires_in: 7200 }) : json(tokenStatus, {});
    if (url.includes("/trademark-search/trademarks?")) return search(url, init);
    throw new Error(`URL inattendue : ${url}`);
  };
}

const EUIPO_RESULTS = {
  trademarks: [
    { applicationNumber: "018000001", wordMarkSpecification: { verbalElement: "Light Frame" }, applicants: [{ office: "EM", name: "Example GmbH" }], status: "REFUSED", niceClasses: [42, 9] },
    { applicationNumber: "W01806035", wordMarkSpecification: { verbalElement: "LIGHT FRAME" }, applicants: [{ office: "WO", name: "Light Frame Ltd" }], status: "REGISTERED", niceClasses: [42] },
    { applicationNumber: "018000002", wordMarkSpecification: { verbalElement: "LIGHTFRAMER" }, status: "UNDER_EXAMINATION", niceClasses: [35] },
  ],
  size: 100,
  totalElements: 3,
  totalPages: 1,
  page: 0,
};

test("EUIPO : jeton client_credentials, recherche RSQL, statuts et titulaires", async () => {
  const net = network(euipoHandler(() => json(200, EUIPO_RESULTS)));
  const { result, records } = await checkEuipo("lightframe", net, EUIPO_ENV);
  const token = net.calls[0];
  assert.equal(token.url, "https://euipo.europa.eu/cas-server-webapp/oidc/accessToken");
  assert.match(token.init.body, /grant_type=client_credentials/);
  assert.match(token.init.body, /scope=uid/);
  const search = net.calls[1];
  assert.match(search.url, /^https:\/\/api\.euipo\.europa\.eu\/trademark-search\/trademarks\?query=/);
  assert.equal(search.init.headers.Authorization, "Bearer token-1");
  assert.equal(search.init.headers["X-IBM-Client-Id"], "client-id");

  assert.equal(result.status, "taken");
  assert.deepEqual(records.map((record) => [record.number, record.state, record.exact]), [
    ["W01806035", "live", true],
    ["018000002", "pending", false],
    ["018000001", "refused", true],
  ]);
  assert.deepEqual(records[2].classes, [9, 42]);
  assert.equal(records[0].office, "WO");
});

test("EUIPO : jeton refusé par la recherche, un seul nouveau jeton", async () => {
  let searches = 0;
  const net = network(euipoHandler(() => (++searches === 1 ? json(401, {}) : json(200, { trademarks: [], totalElements: 0 }))));
  const { result } = await checkEuipo("monapp", net, EUIPO_ENV);
  assert.equal(result.status, "available");
  assert.equal(net.calls.filter((call) => call.url.endsWith("/oidc/accessToken")).length, 2);
});

test("EUIPO : format inattendu ou liste tronquée donnent « incertain »", async () => {
  assert.equal((await checkEuipo("monapp", network(euipoHandler(() => json(200, { foo: [] }))), EUIPO_ENV)).result.status, "unknown");
  resetEuipoToken();
  const truncated = await checkEuipo("monapp", network(euipoHandler(() => json(200, { trademarks: [], totalElements: 500 }))), EUIPO_ENV);
  assert.equal(truncated.result.status, "unknown");
  resetEuipoToken();
  const figurative = { trademarks: [{ applicationNumber: "1", markFeature: "FIGURATIVE", status: "REGISTERED" }], totalElements: 1 };
  assert.equal((await checkEuipo("monapp", network(euipoHandler(() => json(200, figurative))), EUIPO_ENV)).result.status, "available");
});

test("EUIPO : bac à sable sur ses propres adresses, signalé dans le rapport", async () => {
  const net = network(euipoHandler(() => json(200, { trademarks: [] })));
  const { result } = await checkEuipo("monapp", net, { ...EUIPO_ENV, EUIPO_ENV: "sandbox" });
  assert.equal(net.calls[0].url, "https://auth-sandbox.euipo.europa.eu/oidc/accessToken");
  assert.match(net.calls[1].url, /^https:\/\/api-sandbox\.euipo\.europa\.eu\//);
  assert.match(result.platform, /bac à sable/);
});

test("EUIPO : quota, jeton refusé et environnement inconnu donnent « incertain »", async () => {
  assert.match((await checkEuipo("monapp", network(euipoHandler(() => json(429, {}))), EUIPO_ENV)).result.detail, /quota EUIPO/);
  resetEuipoToken();
  assert.match((await checkEuipo("monapp", network(euipoHandler(() => json(200, {}), 401)), EUIPO_ENV)).result.detail, /jeton EUIPO refusé/);
  const wrong = await checkEuipo("monapp", network(euipoHandler(() => json(200, {}))), { ...EUIPO_ENV, EUIPO_ENV: "prod" });
  assert.equal(wrong.result.status, "unknown");
  assert.match(wrong.result.detail, /choisir production ou sandbox/);
});

// ─── Both registers and report ────────────────────────────────────────

test("les deux registres : une même marque n'apparaît qu'une fois", async () => {
  const inpi = inpiHandler({ search: () => json(200, { results: [INPI_RESULTS.results[0]] }) });
  const euipo = euipoHandler(() => json(200, { trademarks: [EUIPO_RESULTS.trademarks[1]] }));
  const net = network((url, init) => (url.includes("inpi.fr") ? inpi(url, init) : euipo(url, init)));
  const { results, records } = await checkTrademarks("lightframe", net, { ...INPI_ENV, ...EUIPO_ENV });
  assert.deepEqual(results.map((result) => result.status), ["taken", "taken"]);
  assert.equal(records.length, 1);
  assert.equal(records[0].holder, "Light Frame, Ltd.");
});

test("rapport : nom exact puis noms qui le contiennent, classes 9, 35 et 42 en gras", async () => {
  const { results, records } = await checkTrademarks("lightframe", network(inpiHandler()), INPI_ENV);
  const lines = formatTrademarkRecords(records).join("\n");
  assert.match(lines, /\*\*Nom exact\*\* \(4\)[\s\S]*LIGHT FRAME\*\* \[WO1806035\][\s\S]*Light Frame, Ltd\. : en vigueur[\s\S]*classes \*\*42\*\* ⚠️/);
  assert.match(lines, /\*\*Contient le nom\*\* \(2\)[\s\S]*LIGHTFRAME STUDIO/);
  assert.ok(lines.indexOf("Nom exact") < lines.indexOf("Contient le nom"));
  const report = formatResults("lightframe", results, records);
  assert.match(report, /Marques trouvées/);
  assert.match(report, /ne sont interrogés que sur le nom écrit/);
  assert.doesNotMatch(report, /ne dit rien des marques déposées/);
});

// ─── Cloudflare ───────────────────────────────────────────────────────

const DOMAIN_LINES = [
  { platform: ".com", category: "domain", url: "https://sitefjord.com", available: true, status: "available", detail: "absent du registre" },
  { platform: ".io", category: "domain", url: "https://sitefjord.io", available: true, status: "available" },
  { platform: "npm", category: "tech", url: "https://www.npmjs.com/package/sitefjord", available: true, status: "available" },
];

test("Cloudflare : sans jeton, aucun appel", async () => {
  const net = network(() => {
    throw new Error("aucun appel attendu");
  });
  assert.deepEqual(await addCloudflarePrices(DOMAIN_LINES, net, {}), DOMAIN_LINES);
});

test("Cloudflare : le prix s'ajoute au verdict du registre sans le changer", async () => {
  const net = network(() =>
    json(200, {
      success: true,
      result: {
        domains: [
          { name: "sitefjord.com", registrable: true, tier: "standard", pricing: { currency: "USD", registration_cost: "10.46", renewal_cost: "10.46" } },
          { name: "sitefjord.io", registrable: false, reason: "extension_not_supported_via_api" },
        ],
      },
    }),
  );
  const lines = await addCloudflarePrices(DOMAIN_LINES, net, { CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ACCOUNT_ID: "acc" });
  assert.equal(net.calls[0].url, "https://api.cloudflare.com/client/v4/accounts/acc/registrar/domain-check");
  assert.deepEqual(JSON.parse(net.calls[0].init.body), { domains: ["sitefjord.com", "sitefjord.io"] });
  assert.equal(lines[0].status, "available");
  assert.equal(lines[0].detail, "absent du registre ; Cloudflare : 10.46 USD/an");
  assert.equal(lines[1].detail, "Cloudflare : extension non vendue par l'API");
  assert.equal(lines[2].detail, undefined);
});

test("Cloudflare : une erreur est notée, le verdict reste", async () => {
  const net = network(() => json(403, { success: false, errors: [{ message: "Authentication error" }] }));
  const lines = await addCloudflarePrices(DOMAIN_LINES, net, { CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ACCOUNT_ID: "acc" });
  assert.equal(lines[0].status, "available");
  assert.match(lines[0].detail, /prix Cloudflare indisponible : HTTP 403, Authentication error/);
});

// ─── Social networks: no false "taken" ────────────────────────────────

test("réseaux : un nom inventé n'est « pris » nulle part", async () => {
  const net = network((url) => {
    if (url.startsWith("https://www.tiktok.com/")) return new Response('{"statusCode":10221}', { status: 200 });
    if (url.startsWith("https://www.pinterest.com/")) return new Response("User not found", { status: 200 });
    if (url.startsWith("https://public.api.bsky.app/")) return new Response('{"error":"InvalidRequest","message":"Unable to resolve handle"}', { status: 400 });
    return new Response(null, { status: 404 });
  });
  const results = await Promise.all(checkSocials("sitefjord", net));
  assert.deepEqual(results.filter((result) => result.status === "taken"), []);
  for (const platform of ["Instagram", "Facebook", "Threads", "Reddit"]) {
    assert.equal(results.find((result) => result.platform === platform).status, "unverifiable");
  }
});
