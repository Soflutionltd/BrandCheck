/**
 * Contrôles de BrandCheck : un contrôle par source, chacun ne rend « pris » ou « dispo »
 * que sur un signal qui distingue réellement les deux cas. Tout le reste est « incertain »
 * (la source n'a pas répondu comme attendu) ou « non vérifiable » (aucun signal sans connexion).
 */

import { resolveNs as dnsResolveNs } from "dns/promises";
import { checkTrademarks, formatTrademarkRecords, type TrademarkRecord } from "./trademarks.js";

export type CheckStatus = "available" | "taken" | "unknown" | "unverifiable";

export interface CheckResult {
  platform: string;
  category: string;
  url: string;
  available: boolean | null; // null = pas de verdict
  status: CheckStatus;
  detail?: string;
}

/** Accès réseau, remplaçable dans les tests. */
export interface Network {
  fetch: typeof fetch;
  resolveNs: (domain: string) => Promise<string[]>;
}

export const realNetwork: Network = { fetch: (input, init) => fetch(input, init), resolveNs: dnsResolveNs };

export const DEFAULT_TLDS = ["com", "fr", "io", "co", "app", "ai", "dev", "org", "net", "eu"];

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const REQUEST_TIMEOUT_MS = 10000;
const RDAP_BOOTSTRAP_URL = "https://data.iana.org/rdap/dns.json";

// ─── Résultats ────────────────────────────────────────────────────────

function taken(platform: string, category: string, url: string, detail?: string): CheckResult {
  return { platform, category, url, available: false, status: "taken", detail };
}

function available(platform: string, category: string, url: string, detail?: string): CheckResult {
  return { platform, category, url, available: true, status: "available", detail };
}

function unknown(platform: string, category: string, url: string, detail: string): CheckResult {
  return { platform, category, url, available: null, status: "unknown", detail };
}

function unverifiable(platform: string, category: string, url: string, detail: string): CheckResult {
  return { platform, category, url, available: null, status: "unverifiable", detail };
}

function errorLabel(error: unknown): string {
  if (error instanceof Error) return error.name === "AbortError" ? "délai dépassé" : error.message;
  return String(error);
}

// ─── HTTP ─────────────────────────────────────────────────────────────

interface HttpAnswer {
  status: number;
  body: string;
}

async function request(network: Network, url: string, method: "HEAD" | "GET", headers: Record<string, string> = {}): Promise<HttpAnswer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await network.fetch(url, {
      method,
      signal: controller.signal,
      redirect: "follow",
      headers: { "User-Agent": BROWSER_USER_AGENT, "Accept-Language": "en", ...headers },
    });
    const body = method === "GET" ? await response.text() : "";
    return { status: response.status, body };
  } finally {
    clearTimeout(timer);
  }
}

// ─── Domaines ─────────────────────────────────────────────────────────

let rdapServersByTld: Promise<Map<string, string>> | null = null;

/** Oublie la liste RDAP en mémoire (tests). */
export function resetRdapBootstrap(): void {
  rdapServersByTld = null;
}

async function loadRdapServers(network: Network): Promise<Map<string, string>> {
  const answer = await request(network, RDAP_BOOTSTRAP_URL, "GET", { Accept: "application/json" });
  if (answer.status !== 200) throw new Error(`liste RDAP de l'IANA : HTTP ${answer.status}`);
  const bootstrap = JSON.parse(answer.body) as { services: [string[], string[]][] };
  const servers = new Map<string, string>();
  for (const [tlds, urls] of bootstrap.services) {
    const httpsUrl = urls.find((candidate) => candidate.startsWith("https://"));
    if (!httpsUrl) continue;
    for (const tld of tlds) servers.set(tld.toLowerCase(), httpsUrl.replace(/\/$/, ""));
  }
  return servers;
}

function rdapServers(network: Network): Promise<Map<string, string>> {
  if (!rdapServersByTld) {
    rdapServersByTld = loadRdapServers(network).catch((error) => {
      rdapServersByTld = null; // une panne de l'IANA ne doit pas rester en mémoire
      throw error;
    });
  }
  return rdapServersByTld;
}

async function checkDomainByDelegation(network: Network, domain: string, platform: string, url: string): Promise<CheckResult> {
  const note = "indice DNS, ce registre n'est pas interrogeable";
  try {
    const nameServers = await network.resolveNs(domain);
    if (nameServers.length > 0) return taken(platform, "domain", url, `serveurs de noms trouvés (${note})`);
    return unknown(platform, "domain", url, `réponse DNS vide (${note})`);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOTFOUND") return unknown(platform, "domain", url, `DNS ${code ?? errorLabel(error)}`);
  }
  // Un nom absent ne veut rien dire si l'extension elle-même n'existe pas.
  try {
    await network.resolveNs(domain.slice(domain.lastIndexOf(".") + 1));
    return available(platform, "domain", url, `aucune délégation DNS (${note})`);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOTFOUND") return unknown(platform, "domain", url, "extension inconnue");
    return unknown(platform, "domain", url, `DNS ${code ?? errorLabel(error)}`);
  }
}

export async function checkDomain(name: string, tld: string, network: Network = realNetwork): Promise<CheckResult> {
  const domain = `${name}.${tld}`;
  const platform = `.${tld}`;
  const url = `https://${domain}`;
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name) || !/^[a-z0-9-]{2,63}$/.test(tld)) {
    return unknown(platform, "domain", url, "nom de domaine invalide");
  }
  let server: string | undefined;
  try {
    server = (await rdapServers(network)).get(tld);
  } catch (error) {
    return unknown(platform, "domain", url, errorLabel(error));
  }
  if (!server) return checkDomainByDelegation(network, domain, platform, url);
  try {
    const answer = await request(network, `${server}/domain/${domain}`, "HEAD", { Accept: "application/rdap+json" });
    if (answer.status === 200) return taken(platform, "domain", url, "enregistré au registre");
    if (answer.status === 404) return available(platform, "domain", url, "absent du registre (un nom peut rester réservé ou premium)");
    return unknown(platform, "domain", url, `registre : HTTP ${answer.status}`);
  } catch (error) {
    return unknown(platform, "domain", url, `registre : ${errorLabel(error)}`);
  }
}

// ─── Réseaux sociaux ──────────────────────────────────────────────────

/**
 * Longueur maximale d'un pseudo, par site. Au-delà, le site répond « introuvable » parce que
 * l'adresse ne peut pas exister, pas parce que le pseudo est libre : aucun verdict n'est rendu.
 */
const HANDLE_MAX_LENGTH: Record<string, number> = {
  "X (Twitter)": 15,
  Snapchat: 15,
  Bluesky: 18,
  TikTok: 24,
  YouTube: 30,
  Pinterest: 30,
  "GitHub (org)": 39,
};

function tooLongFor(platform: string, name: string): string | null {
  const max = HANDLE_MAX_LENGTH[platform];
  if (max === undefined || name.length <= max) return null;
  return `${name.length} caractères : ce site n'accepte pas plus de ${max}`;
}

/** Sites dont le code HTTP de la page publique distingue un compte existant (200) d'un compte absent (404). */
const SOCIAL_BY_STATUS: [string, string][] = [
  ["X (Twitter)", "https://x.com/{name}"],
  ["LinkedIn (company)", "https://www.linkedin.com/company/{name}/"],
  ["YouTube", "https://www.youtube.com/@{name}"],
  ["Snapchat", "https://www.snapchat.com/add/{name}"],
];

/** Sites qui répondent 200 dans les deux cas : le verdict vient d'un marqueur dans la page. */
const SOCIAL_BY_PAGE: { platform: string; template: string; takenMarker: (name: string) => RegExp; availableMarker: RegExp }[] = [
  {
    platform: "TikTok",
    template: "https://www.tiktok.com/@{name}",
    takenMarker: (name) => new RegExp(`"uniqueId":"${name}"`, "i"),
    availableMarker: /"statusCode":(?:10221|10202)\b/,
  },
  {
    platform: "Pinterest",
    template: "https://www.pinterest.com/{name}/",
    takenMarker: (name) => new RegExp(`"username":"${name}"`, "i"),
    availableMarker: /User not found/i,
  },
];

/** Sites qui répondent de la même façon que le compte existe ou non, sans connexion. */
const SOCIAL_UNVERIFIABLE: [string, string][] = [
  ["Instagram", "https://www.instagram.com/{name}/"],
  ["Facebook", "https://www.facebook.com/{name}"],
  ["Threads", "https://www.threads.com/@{name}"],
  ["Reddit", "https://www.reddit.com/r/{name}"],
];

export const SOCIAL_PLATFORMS: string[] = [
  ...SOCIAL_BY_STATUS.map(([platform]) => platform),
  ...SOCIAL_BY_PAGE.map((entry) => entry.platform),
  "Bluesky",
  ...SOCIAL_UNVERIFIABLE.map(([platform]) => platform),
];

async function checkSocialByStatus(network: Network, name: string, platform: string, template: string): Promise<CheckResult> {
  const url = template.replace("{name}", name);
  const tooLong = tooLongFor(platform, name);
  if (tooLong) return unknown(platform, "social", url, tooLong);
  try {
    const answer = await request(network, url, "HEAD");
    if (answer.status === 200) return taken(platform, "social", url);
    if (answer.status === 404 || answer.status === 410) return available(platform, "social", url);
    return unknown(platform, "social", url, `HTTP ${answer.status}`);
  } catch (error) {
    return unknown(platform, "social", url, errorLabel(error));
  }
}

async function checkSocialByPage(network: Network, name: string, entry: (typeof SOCIAL_BY_PAGE)[number]): Promise<CheckResult> {
  const url = entry.template.replace("{name}", name);
  const tooLong = tooLongFor(entry.platform, name);
  if (tooLong) return unknown(entry.platform, "social", url, tooLong);
  try {
    const answer = await request(network, url, "GET");
    if (answer.status !== 200) return unknown(entry.platform, "social", url, `HTTP ${answer.status}`);
    if (entry.takenMarker(name).test(answer.body)) return taken(entry.platform, "social", url);
    if (entry.availableMarker.test(answer.body)) return available(entry.platform, "social", url);
    return unknown(entry.platform, "social", url, "la page ne contient plus le marqueur attendu");
  } catch (error) {
    return unknown(entry.platform, "social", url, errorLabel(error));
  }
}

async function checkBluesky(network: Network, name: string): Promise<CheckResult> {
  const handle = `${name}.bsky.social`;
  const url = `https://bsky.app/profile/${handle}`;
  const tooLong = tooLongFor("Bluesky", name);
  if (tooLong) return unknown("Bluesky", "social", url, tooLong);
  try {
    const answer = await request(network, `https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=${handle}`, "GET");
    if (answer.status === 200 && answer.body.includes('"did"')) return taken("Bluesky", "social", url);
    if (answer.status === 400 && answer.body.includes("Unable to resolve handle")) return available("Bluesky", "social", url);
    return unknown("Bluesky", "social", url, `HTTP ${answer.status}`);
  } catch (error) {
    return unknown("Bluesky", "social", url, errorLabel(error));
  }
}

export function checkSocials(name: string, network: Network = realNetwork): Promise<CheckResult>[] {
  return [
    ...SOCIAL_BY_STATUS.map(([platform, template]) => checkSocialByStatus(network, name, platform, template)),
    ...SOCIAL_BY_PAGE.map((entry) => checkSocialByPage(network, name, entry)),
    checkBluesky(network, name),
    ...SOCIAL_UNVERIFIABLE.map(([platform, template]) =>
      Promise.resolve(unverifiable(platform, "social", template.replace("{name}", name), "ouvrir le lien : ce site répond pareil que le compte existe ou non")),
    ),
  ];
}

// ─── Boutiques d'applications ─────────────────────────────────────────

export async function checkAppStore(name: string, network: Network = realNetwork): Promise<CheckResult> {
  const pageUrl = `https://apps.apple.com/search?term=${encodeURIComponent(name)}`;
  const apiUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(name)}&entity=software&limit=25&country=fr`;
  try {
    const answer = await request(network, apiUrl, "GET");
    if (answer.status !== 200) return unknown("App Store", "app", pageUrl, `HTTP ${answer.status}`);
    const payload = JSON.parse(answer.body) as { results?: { trackName?: string }[] };
    const titles = (payload.results ?? []).map((app) => app.trackName ?? "").filter((title) => title.length > 0);
    const match = titles.find((title) => titleUsesName(title, name));
    if (match) return taken("App Store", "app", pageUrl, `"${match}"`);
    if (titles.length === 0) return unknown("App Store", "app", pageUrl, "aucun résultat dans la boutique française");
    return unknown("App Store", "app", pageUrl, `aucune app de ce nom parmi les ${titles.length} premiers résultats de la boutique française`);
  } catch (error) {
    return unknown("App Store", "app", pageUrl, errorLabel(error));
  }
}

/** Vrai si le titre est le nom, ou commence par le nom suivi d'un séparateur (« MonApp 3 », « MonApp - Notes »). */
function titleUsesName(title: string, name: string): boolean {
  const lowerTitle = title.trim().toLowerCase();
  const lowerName = name.trim().toLowerCase();
  if (lowerTitle === lowerName) return true;
  return lowerTitle.startsWith(lowerName) && /^[^\p{L}\p{N}]/u.test(lowerTitle.slice(lowerName.length));
}

function decodeHtmlEntities(text: string): string {
  return text.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
}

export async function checkGooglePlay(name: string, network: Network = realNetwork): Promise<CheckResult> {
  const url = `https://play.google.com/store/search?q=${encodeURIComponent(name)}&c=apps&hl=en`;
  try {
    const answer = await request(network, url, "GET");
    if (answer.status !== 200) return unknown("Google Play", "app", url, `HTTP ${answer.status}`);
    const titles = [...answer.body.matchAll(/<(?:span class="DdYX5"|div class="vWM94c")>([^<]{1,120})</g)].map((match) => decodeHtmlEntities(match[1]).trim());
    const match = titles.find((title) => titleUsesName(title, name));
    if (match) return taken("Google Play", "app", url, `"${match}"`);
    if (titles.length === 0) return unknown("Google Play", "app", url, "aucun titre lisible dans la page de résultats");
    return unknown("Google Play", "app", url, `aucune app de ce nom parmi les ${titles.length} premiers résultats lus`);
  } catch (error) {
    return unknown("Google Play", "app", url, errorLabel(error));
  }
}

// ─── Prix Cloudflare (option) ────────────────────────────────────────

export const CLOUDFLARE_VARIABLES = ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"];
const CLOUDFLARE_BATCH = 20; // domain-check accepts 20 domains per request

interface CloudflareDomain {
  name: string;
  registrable: boolean;
  tier?: string;
  pricing?: { currency?: string; registration_cost?: string; renewal_cost?: string };
  reason?: string;
}

const CLOUDFLARE_REASONS: Record<string, string> = {
  domain_unavailable: "Cloudflare : déjà enregistré",
  domain_premium: "Cloudflare : nom premium, non achetable par l'API",
  extension_not_supported_via_api: "Cloudflare : extension non vendue par l'API",
  extension_not_supported: "Cloudflare : extension non vendue",
  extension_disallows_registration: "Cloudflare : extension fermée à l'enregistrement",
};

function cloudflareNote(domain: CloudflareDomain): string {
  if (!domain.registrable) return CLOUDFLARE_REASONS[domain.reason ?? ""] ?? `Cloudflare : non enregistrable (${domain.reason ?? "sans raison"})`;
  const pricing = domain.pricing;
  if (!pricing?.registration_cost) return "Cloudflare : enregistrable";
  const premium = domain.tier === "premium" ? " premium" : "";
  const renewal = pricing.renewal_cost && pricing.renewal_cost !== pricing.registration_cost ? `, renouvellement ${pricing.renewal_cost}` : "";
  return `Cloudflare${premium} : ${pricing.registration_cost} ${pricing.currency ?? ""}/an${renewal}`.replace(/ \/an/, "/an");
}

type CloudflareNotes = { notes: Map<string, string>; failure: string | null };

function cloudflareConfigured(env: Record<string, string | undefined>): boolean {
  return CLOUDFLARE_VARIABLES.every((variable) => (env[variable] ?? "").trim().length > 0);
}

/** Asks the Cloudflare Registrar API for each domain (20 per request). Never throws. */
export async function fetchCloudflareNotes(
  domains: string[],
  network: Network = realNetwork,
  env: Record<string, string | undefined> = process.env,
): Promise<CloudflareNotes> {
  const notes = new Map<string, string>();
  let failure: string | null = null;
  const accountId = encodeURIComponent((env.CLOUDFLARE_ACCOUNT_ID ?? "").trim());
  for (let start = 0; start < domains.length; start += CLOUDFLARE_BATCH) {
    const batch = domains.slice(start, start + CLOUDFLARE_BATCH);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await network.fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/registrar/domain-check`, {
        method: "POST",
        signal: controller.signal,
        headers: { Authorization: `Bearer ${(env.CLOUDFLARE_API_TOKEN ?? "").trim()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ domains: batch }),
      });
      const text = await response.text();
      let payload: { success?: boolean; result?: { domains?: CloudflareDomain[] }; errors?: { message?: string }[] } = {};
      try {
        payload = JSON.parse(text);
      } catch {
        failure = `prix Cloudflare indisponible : HTTP ${response.status}, réponse illisible`;
        continue;
      }
      if (response.status !== 200 || !payload.success) {
        failure = `prix Cloudflare indisponible : HTTP ${response.status}${payload.errors?.[0]?.message ? `, ${payload.errors[0].message}` : ""}`;
        continue;
      }
      for (const domain of payload.result?.domains ?? []) notes.set(domain.name.toLowerCase(), cloudflareNote(domain));
    } catch (error) {
      failure = `prix Cloudflare indisponible : ${errorLabel(error)}`;
    } finally {
      clearTimeout(timer);
    }
  }
  return { notes, failure };
}

function applyCloudflareNotes(results: CheckResult[], { notes, failure }: CloudflareNotes): CheckResult[] {
  return results.map((result) => {
    if (result.category !== "domain") return result;
    const note = notes.get(new URL(result.url).hostname) ?? failure;
    if (!note) return result;
    return { ...result, detail: result.detail ? `${result.detail} ; ${note}` : note };
  });
}

/**
 * Adds the Cloudflare Registrar price to each domain line when CLOUDFLARE_API_TOKEN and
 * CLOUDFLARE_ACCOUNT_ID are set. The registry verdict stays the reference; Cloudflare only adds a note.
 */
export async function addCloudflarePrices(
  results: CheckResult[],
  network: Network = realNetwork,
  env: Record<string, string | undefined> = process.env,
): Promise<CheckResult[]> {
  const domains = results.filter((result) => result.category === "domain");
  if (domains.length === 0 || !cloudflareConfigured(env)) return results;
  return applyCloudflareNotes(results, await fetchCloudflareNotes(domains.map((result) => new URL(result.url).hostname), network, env));
}

// ─── npm et GitHub ────────────────────────────────────────────────────

export async function checkNpm(name: string, network: Network = realNetwork): Promise<CheckResult> {
  const url = `https://www.npmjs.com/package/${name}`;
  try {
    const answer = await request(network, `https://registry.npmjs.org/${encodeURIComponent(name)}`, "GET", { Accept: "application/vnd.npm.install-v1+json" });
    if (answer.status === 404) return available("npm", "tech", url);
    if (answer.status === 200) return taken("npm", "tech", url);
    return unknown("npm", "tech", url, `HTTP ${answer.status}`);
  } catch (error) {
    return unknown("npm", "tech", url, errorLabel(error));
  }
}

export async function checkGitHub(name: string, network: Network = realNetwork): Promise<CheckResult> {
  const url = `https://github.com/${name}`;
  const tooLong = tooLongFor("GitHub (org)", name);
  if (tooLong) return unknown("GitHub (org)", "tech", url, tooLong);
  try {
    const answer = await request(network, url, "HEAD");
    if (answer.status === 200) return taken("GitHub (org)", "tech", url);
    if (answer.status === 404) return available("GitHub (org)", "tech", url);
    return unknown("GitHub (org)", "tech", url, `HTTP ${answer.status}`);
  } catch (error) {
    return unknown("GitHub (org)", "tech", url, errorLabel(error));
  }
}

// ─── Contrôle complet ─────────────────────────────────────────────────

export interface BrandCheckOptions {
  domains?: boolean;
  social?: boolean;
  apps?: boolean;
  trademark?: boolean;
  tech?: boolean;
  /** Environment holding the register credentials (default: process.env). */
  env?: Record<string, string | undefined>;
}

export interface BrandCheckReport {
  results: CheckResult[];
  trademarks: TrademarkRecord[];
}

/** Nom tel qu'il est contrôlé sur les domaines, les réseaux, npm et GitHub : minuscules, sans accent, a-z et 0-9 seulement. */
export function normalizeName(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export async function brandCheck(name: string, options: BrandCheckOptions, network: Network = realNetwork): Promise<CheckResult[]> {
  return (await brandCheckReport(name, options, network)).results;
}

export async function brandCheckReport(name: string, options: BrandCheckOptions, network: Network = realNetwork): Promise<BrandCheckReport> {
  const cleanName = normalizeName(name);
  if (cleanName.length === 0) throw new Error("Le nom doit contenir au moins une lettre ou un chiffre (a-z, 0-9).");
  const pending: Promise<CheckResult>[] = [];

  if (options.domains !== false) {
    for (const tld of DEFAULT_TLDS) pending.push(checkDomain(cleanName, tld, network));
  }
  if (options.social !== false) pending.push(...checkSocials(cleanName, network));
  if (options.apps !== false) {
    pending.push(checkAppStore(name, network));
    pending.push(checkGooglePlay(name, network));
  }
  const env = options.env ?? process.env;
  const trademarks = options.trademark !== false ? checkTrademarks(name, network, env) : null;
  // The price is asked at the same time as the registries, not after them.
  const prices =
    options.domains !== false && cloudflareConfigured(env) && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(cleanName)
      ? fetchCloudflareNotes(DEFAULT_TLDS.map((tld) => `${cleanName}.${tld}`), network, env)
      : null;
  if (options.tech !== false) {
    pending.push(checkNpm(cleanName, network));
    pending.push(checkGitHub(cleanName, network));
  }
  const [checked, registers, notes] = await Promise.all([Promise.all(pending), trademarks, prices]);
  const results = notes ? applyCloudflareNotes(checked, notes) : checked;
  if (registers) results.push(...registers.results);
  return { results, trademarks: registers?.records ?? [] };
}

// ─── Mise en forme ────────────────────────────────────────────────────

const STATUS_LABELS: Record<CheckStatus, string> = {
  available: "✅ Dispo",
  taken: "❌ Pris",
  unknown: "❓ Incertain",
  unverifiable: "🔗 Non vérifiable",
};

const CATEGORY_LABELS: Record<string, string> = {
  domain: "🌐 Noms de domaine",
  social: "📱 Réseaux sociaux",
  app: "📲 App Stores",
  trademark: "⚖️ Marques déposées",
  tech: "💻 Tech / Dev",
};

function countByStatus(results: CheckResult[], status: CheckStatus): number {
  return results.filter((result) => result.status === status).length;
}

export function formatResults(name: string, results: CheckResult[], trademarks: TrademarkRecord[] = []): string {
  const lines: string[] = [];
  lines.push(`# 🔍 Brand Check: "${name}"\n`);
  const checkedName = normalizeName(name);
  const usesCheckedName = results.some((result) => ["domain", "social", "tech"].includes(result.category));
  if (usesCheckedName && checkedName !== name) {
    lines.push(
      `Nom contrôlé sur les domaines, les réseaux, npm et GitHub : \`${checkedName}\` (minuscules, sans accent, espace ni tiret). ` +
        `Les boutiques d'applications et les registres de marques reçoivent le nom tel qu'il a été saisi.\n`,
    );
  }
  lines.push(
    `**Résumé:** ✅ ${countByStatus(results, "available")} dispo · ❌ ${countByStatus(results, "taken")} pris · ` +
      `❓ ${countByStatus(results, "unknown")} incertain · 🔗 ${countByStatus(results, "unverifiable")} non vérifiable\n`,
  );

  const categories = new Map<string, CheckResult[]>();
  for (const result of results) {
    const group = categories.get(result.category) ?? [];
    group.push(result);
    categories.set(result.category, group);
  }
  for (const [category, items] of categories) {
    lines.push(`\n## ${CATEGORY_LABELS[category] ?? category}\n`);
    lines.push("| Plateforme | Statut | URL |");
    lines.push("|------------|--------|-----|");
    for (const item of items) {
      const detail = item.detail ? ` (${item.detail})` : "";
      lines.push(`| ${item.platform} | ${STATUS_LABELS[item.status]}${detail} | ${item.url} |`);
    }
    if (category === "trademark") lines.push(...formatTrademarkRecords(trademarks));
  }

  lines.push("\n## 💡 À retenir\n");
  const domainResults = results.filter((result) => result.category === "domain");
  if (domainResults.length > 0) {
    const list = (status: CheckStatus) => domainResults.filter((result) => result.status === status).map((result) => result.platform).join(", ") || "aucun";
    lines.push(`Domaines : libres ${list("available")} ; pris ${list("taken")} ; sans verdict ${list("unknown")}.`);
  }
  const registersQueried = results.some((result) => result.category === "trademark" && result.status !== "unverifiable");
  lines.push(
    registersQueried
      ? "\n⚠️ Les registres ne sont interrogés que sur le nom écrit (identique ou le contenant) : ni les noms proches à l'oreille, " +
          "ni les logos, ni les dénominations sociales. Avant d'utiliser le nom, fais une recherche d'antériorité complète ou consulte un conseil en propriété industrielle."
      : "\n⚠️ Ce tri ne dit rien des marques déposées. Avant d'utiliser le nom, fais une recherche d'antériorité " +
          "(INPI, TMview) ou consulte un conseil en propriété industrielle.",
  );
  return lines.join("\n");
}

export function formatDomainResults(name: string, cleanName: string, results: CheckResult[]): string {
  const lines = [`# 🌐 Domaines pour "${name}"\n`];
  for (const result of results) {
    const detail = result.detail ? ` (${result.detail})` : "";
    lines.push(`${STATUS_LABELS[result.status]} **${cleanName}${result.platform}**${detail}`);
  }
  return lines.join("\n");
}
