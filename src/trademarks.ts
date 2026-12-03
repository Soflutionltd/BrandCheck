/**
 * Trademark lookups in the official registers: INPI (French, EU and international marks) and
 * EUIPO (EU marks and international registrations designating the EU). Each register needs
 * credentials from the environment; without them the check says which variables to set.
 */

import type { CheckResult, Network } from "./checks.js";

const REQUEST_TIMEOUT_MS = 15000;
const MAX_RESULTS = 100;

/** Nice classes shown first: software (9), business and advertising (35), IT services (42). */
export const HIGHLIGHTED_CLASSES = [9, 35, 42];

export type TrademarkState = "live" | "pending" | "expired" | "refused" | "withdrawn" | "cancelled" | "unknown";

export interface TrademarkRecord {
  register: "INPI" | "EUIPO";
  office: string; // FR, EM, WO
  number: string;
  name: string;
  holder: string | null;
  state: TrademarkState;
  statusLabel: string;
  classes: number[];
  url: string;
  exact: boolean;
}

export interface TrademarkCheck {
  result: CheckResult;
  records: TrademarkRecord[];
}

type Env = Record<string, string | undefined>;

// ─── Helpers ──────────────────────────────────────────────────────────

/** Lowercase, no accent, letters and digits only: "Light-Frame" and "LIGHT FRAME" both give "lightframe". */
export function compactName(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Spellings to search: the name, the name as typed with its spaces, and each two-word split ("light frame", "light-frame"). */
export function nameVariants(name: string): string[] {
  const compact = compactName(name);
  const variants = new Set<string>([compact]);
  const typed = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9 -]/g, "").trim().replace(/\s+/g, " ");
  if (typed.length > 0) variants.add(typed);
  if (compact.length >= 4 && compact.length <= 20) {
    for (let cut = 2; cut <= compact.length - 2; cut++) {
      variants.add(`${compact.slice(0, cut)} ${compact.slice(cut)}`);
      variants.add(`${compact.slice(0, cut)}-${compact.slice(cut)}`);
    }
  }
  return [...variants];
}

function errorLabel(error: unknown): string {
  if (error instanceof Error) return error.name === "AbortError" ? "délai dépassé" : error.message;
  return String(error);
}

interface Answer {
  status: number;
  text: string;
  setCookies: string[];
}

/** One request, body included, within REQUEST_TIMEOUT_MS. */
async function send(network: Network, url: string, init: RequestInit): Promise<Answer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await network.fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    return { status: response.status, text, setCookies: response.headers.getSetCookie() };
  } finally {
    clearTimeout(timer);
  }
}

function parseJson(source: string, answer: Answer): unknown {
  try {
    return JSON.parse(answer.text);
  } catch {
    throw new Error(`${source} : réponse illisible (HTTP ${answer.status}, pas du JSON)`);
  }
}

function missingVariables(env: Env, names: string[]): string[] {
  return names.filter((variable) => !env[variable] || env[variable]!.trim().length === 0);
}

/** What a register answered, before the verdict. */
export interface ParsedHits {
  records: TrademarkRecord[];
  /** Entries in the answer that could not be read (no name, no number). */
  unreadable: number;
  /** True when the register says it holds more matches than it returned. */
  truncated: boolean;
}

/**
 * "Taken" only on an exact mark in force or pending. "Available" only when the answer was read
 * completely and every exact mark has a known, dead status. Anything else is "uncertain".
 */
function verdict(register: string, url: string, parsed: ParsedHits): CheckResult {
  const { records } = parsed;
  const result = (status: "taken" | "available" | "unknown", detail: string): CheckResult => ({
    platform: register,
    category: "trademark",
    url,
    available: status === "unknown" ? null : status === "available",
    status,
    detail,
  });
  const containing = records.filter((record) => !record.exact).length;
  const others = containing > 0 ? `, ${containing} marque(s) contenant le nom` : "";
  const blocking = records.filter((record) => record.exact && (record.state === "live" || record.state === "pending"));
  if (blocking.length > 0) {
    const numbers = blocking.slice(0, 3).map((record) => record.number).join(", ");
    return result("taken", `marque identique en vigueur ou en cours : ${numbers}${others}`);
  }
  if (parsed.unreadable > 0) return result("unknown", `${parsed.unreadable} résultat(s) au format inattendu : vérifier à la main`);
  const unclear = records.filter((record) => record.exact && record.state === "unknown");
  if (unclear.length > 0) return result("unknown", `marque identique au statut non reconnu : ${unclear.slice(0, 3).map((record) => `${record.number} (${record.statusLabel})`).join(", ")}`);
  if (parsed.truncated) return result("unknown", `plus de ${MAX_RESULTS} marques trouvées : liste incomplète, vérifier à la main`);
  const deadExact = records.filter((record) => record.exact).length;
  const dead = deadExact > 0 ? `${deadExact} marque(s) identique(s) éteinte(s)` : "aucune marque identique";
  return result("available", `${dead}${others}`);
}

function unconfigured(register: string, url: string, variables: string[]): CheckResult {
  return {
    platform: register,
    category: "trademark",
    url,
    available: null,
    status: "unverifiable",
    detail: `non configuré : définir ${variables.join(" et ")} (voir le README)`,
  };
}

function failed(register: string, url: string, detail: string): CheckResult {
  return { platform: register, category: "trademark", url, available: null, status: "unknown", detail };
}

function sortRecords(records: TrademarkRecord[]): TrademarkRecord[] {
  const rank: Record<TrademarkState, number> = { live: 0, pending: 1, unknown: 2, expired: 3, cancelled: 4, withdrawn: 5, refused: 6 };
  return [...records].sort((left, right) => rank[left.state] - rank[right.state] || left.name.localeCompare(right.name));
}

// ─── INPI ─────────────────────────────────────────────────────────────

const INPI_GATEWAY = "https://api-gateway.inpi.fr";
export const INPI_VARIABLES = ["INPI_USERNAME", "INPI_PASSWORD"];

interface InpiSession {
  cookies: Map<string, string>;
}

let inpiSession: { key: string; session: Promise<InpiSession> } | null = null;

/** Forget the INPI session (tests, expired cookies). */
export function resetInpiSession(): void {
  inpiSession = null;
}

/** Applies Set-Cookie lines; a cookie with Max-Age=0 or an empty value is removed. */
function readSetCookies(lines: string[], into: Map<string, string>): void {
  for (const line of lines) {
    const [pair, ...attributes] = line.split(";");
    const equals = pair.indexOf("=");
    if (equals <= 0) continue;
    const key = pair.slice(0, equals).trim();
    const value = pair.slice(equals + 1).trim();
    const expired = attributes.some((attribute) => /^\s*max-age\s*=\s*0\s*$/i.test(attribute));
    if (expired || value.length === 0) into.delete(key);
    else into.set(key, value);
  }
}

function cookieHeader(cookies: Map<string, string>): string {
  return [...cookies].map(([key, value]) => `${key}=${value}`).join("; ");
}

async function openInpiSession(network: Network, env: Env): Promise<InpiSession> {
  const cookies = new Map<string, string>();
  const first = await send(network, `${INPI_GATEWAY}/services/uaa/api/authenticate`, { method: "GET" });
  readSetCookies(first.setCookies, cookies);
  const xsrf = cookies.get("XSRF-TOKEN");
  if (!xsrf) throw new Error(`connexion INPI : pas de jeton XSRF (HTTP ${first.status})`);

  const login = await send(network, `${INPI_GATEWAY}/auth/login`, {
    method: "POST",
    headers: {
      Accept: "application/json, text/plain, */*",
      "Content-Type": "application/json",
      "X-XSRF-TOKEN": xsrf,
      Cookie: cookieHeader(cookies),
    },
    body: JSON.stringify({ username: env.INPI_USERNAME, password: env.INPI_PASSWORD, rememberMe: true }),
  });
  readSetCookies(login.setCookies, cookies);
  if (login.status === 401 || login.status === 403) throw new Error("connexion INPI refusée : vérifier INPI_USERNAME et INPI_PASSWORD");
  if (login.status !== 200) throw new Error(`connexion INPI : HTTP ${login.status}`);
  if (!cookies.has("access_token")) throw new Error("connexion INPI : pas de jeton d'accès dans la réponse");
  return { cookies };
}

function inpiSessionFor(network: Network, env: Env): Promise<InpiSession> {
  const key = `${env.INPI_USERNAME}\u0000${env.INPI_PASSWORD}`;
  if (!inpiSession || inpiSession.key !== key) {
    const session = openInpiSession(network, env).catch((error) => {
      if (inpiSession?.session === session) inpiSession = null;
      throw error;
    });
    inpiSession = { key, session };
  }
  return inpiSession.session;
}

/** INPI query for the exact name, in each spelling. */
export function inpiExactQuery(name: string): string {
  return nameVariants(name).map((variant) => `[Mark_Exp="${variant}"]`).join(" OU ");
}

/** INPI query for the marks that contain the name. */
export function inpiContainsQuery(name: string): string {
  return `[NGram_Mark=${compactName(name)}]`;
}

type InpiHit = Record<string, unknown>;

/** The register escapes some characters as XML entities: "Charly&apos;s APPLE". */
function decodeEntities(text: string): string {
  return text.replace(/&(apos|quot|amp|lt|gt|#\d+);/g, (entity, code: string) => {
    if (code.startsWith("#")) return String.fromCodePoint(Number(code.slice(1)));
    return { apos: "'", quot: '"', amp: "&", lt: "<", gt: ">" }[code] ?? entity;
  });
}

/** A hit is either { fields: [{ name, value }] } or a flat object; values may be strings or arrays. */
function inpiFields(hit: InpiHit): Map<string, string[]> {
  const fields = new Map<string, string[]>();
  const add = (key: string, value: unknown) => {
    const values = (Array.isArray(value) ? value : [value]).filter((item) => item !== null && item !== undefined).map((item) => decodeEntities(String(item)).trim());
    fields.set(key, [...(fields.get(key) ?? []), ...values]);
  };
  if (Array.isArray(hit.fields)) {
    for (const field of hit.fields as { name?: string; value?: unknown; values?: unknown }[]) {
      if (field.name) add(field.name, field.value ?? field.values);
    }
    // The prefixed number (WO1806035, EU10164788, FR5271826) is only in the notice link.
    const href = (hit.xml as { href?: unknown } | undefined)?.href;
    if (typeof href === "string") add("NoticeNumber", href.split("/").pop());
  } else {
    for (const [key, value] of Object.entries(hit)) add(key, value);
  }
  return fields;
}

/** INPI status codes and labels, read loosely: the register publishes labels in French. */
export function inpiState(status: string): TrademarkState {
  const text = status.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (/(expir|non renouvel|caduc|lapsed)/.test(text)) return "expired";
  if (/(rejet|refus|irrecevab)/.test(text)) return "refused";
  if (/(retir|retrait|abandon|desist|withdrawn)/.test(text)) return "withdrawn";
  if (/(annul|radi|dechu|decheance|nullite|renonc|cancel|surrender|invalid|revoked)/.test(text)) return "cancelled";
  if (/(enregistr|renouvel|vigueur|registered|renewed)/.test(text)) return "live";
  if (/(depos|publi|examen|opposition|en cours|filed|pending|application)/.test(text)) return "pending";
  return "unknown";
}

const STATE_LABELS: Record<TrademarkState, string> = {
  live: "en vigueur",
  pending: "en cours",
  expired: "expirée",
  refused: "rejetée",
  withdrawn: "retirée",
  cancelled: "annulée ou radiée",
  unknown: "statut inconnu",
};

function parseClasses(values: string[]): number[] {
  const classes = new Set<number>();
  for (const value of values) {
    for (const match of value.matchAll(/\d{1,2}/g)) {
      const number = Number(match[0]);
      if (number >= 1 && number <= 45) classes.add(number);
    }
  }
  return [...classes].sort((left, right) => left - right);
}

/** ukey prefixes of the three INPI collections. */
const INPI_COLLECTIONS: Record<string, string> = { FMARK: "FR", CTMARK: "EM", TMINT: "WO" };

function inpiOffice(noticeNumber: string | undefined, ukey: string | undefined): string | null {
  const prefix = noticeNumber?.slice(0, 2).toUpperCase();
  if (prefix === "FR" || prefix === "WO") return prefix;
  if (prefix === "EU" || prefix === "EM") return "EM";
  return INPI_COLLECTIONS[ukey?.split("|")[0]?.toUpperCase() ?? ""] ?? null;
}

/** "20340520" as a date, or null. */
function parseCompactDate(value: string | undefined): Date | null {
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(value ?? "");
  return match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : null;
}

function frenchDate(date: Date): string {
  return date.toISOString().slice(0, 10).split("-").reverse().join("/");
}

function firstNumber(...values: unknown[]): number | null {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  }
  return null;
}

export function parseInpiHits(name: string, payload: unknown, now: number = Date.now()): ParsedHits {
  const body = (payload ?? {}) as { results?: unknown; hits?: unknown; content?: unknown; metadata?: { count?: unknown; total?: unknown }; total?: unknown; count?: unknown };
  const list = body.results ?? body.hits ?? body.content;
  if (!Array.isArray(list)) throw new Error("recherche INPI : réponse sans liste de résultats, format inattendu");
  const hits = list as InpiHit[];
  const total = firstNumber(body.metadata?.count, body.metadata?.total, body.total, body.count);
  const target = compactName(name);
  const records: TrademarkRecord[] = [];
  let unreadable = 0;
  for (const hit of hits) {
    const fields = inpiFields(hit);
    const first = (key: string) => fields.get(key)?.[0];
    const markName = first("Mark") ?? first("MARK") ?? first("Mark_Exp") ?? "";
    const rawNumber = first("ApplicationNumber") ?? first("documentId") ?? "";
    const office = inpiOffice(first("NoticeNumber"), first("ukey"));
    if (!markName || !rawNumber || !office) {
      unreadable += 1;
      continue;
    }
    const number = /^[A-Z]{2}/i.test(rawNumber) ? rawNumber.toUpperCase() : `${office === "EM" ? "EU" : office}${rawNumber}`;
    const status = first("MarkCurrentStatusCode") ?? first("MarkCurrentStatus") ?? first("Status") ?? "";
    const expiry = parseCompactDate(first("ExpiryDate"));
    // International registrations carry no status: the expiry date tells whether they are in force.
    let state = inpiState(status);
    let statusLabel = status ? `${STATE_LABELS[state]} (${status})` : STATE_LABELS[state];
    if (!status && expiry) {
      state = expiry.getTime() > now ? "live" : "expired";
      statusLabel = `${STATE_LABELS[state]} (échéance ${frenchDate(expiry)})`;
    }
    const designated = (fields.get("DesignatedCountryCode") ?? []).map((code) => (code === "EM" ? "UE" : code));
    if (office === "WO" && designated.length > 0) {
      const more = designated.length > 8 ? ` et ${designated.length - 8} autres` : "";
      statusLabel += `, désigne ${designated.slice(0, 8).join(", ")}${more}`;
    }
    const compact = compactName(markName);
    if (!compact.includes(target)) continue; // NGram noise: the name must appear, spaces and signs aside
    records.push({
      register: "INPI",
      office,
      number,
      name: markName,
      holder: first("DEPOSANT") ?? first("DEPOTIT") ?? first("Applicant") ?? null,
      state,
      statusLabel,
      classes: parseClasses([...(fields.get("ClassNumber") ?? []), ...(fields.get("CLASSNUMBER") ?? [])]),
      url: `https://data.inpi.fr/marques/${number}`,
      exact: compact === target,
    });
  }
  return { records, unreadable, truncated: hits.length >= MAX_RESULTS || (total !== null && total > hits.length) };
}

export async function checkInpi(name: string, network: Network, env: Env = process.env): Promise<TrademarkCheck> {
  const register = "INPI (FR, UE, international)";
  const url = `https://data.inpi.fr/search?q=${encodeURIComponent(name)}&type=brands`;
  const missing = missingVariables(env, INPI_VARIABLES);
  if (missing.length > 0) return { result: unconfigured(register, url, missing), records: [] };

  const search = async (session: InpiSession, query: string): Promise<Answer> => {
    const answer = await send(network, `${INPI_GATEWAY}/services/apidiffusion/api/marques/search`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-XSRF-TOKEN": session.cookies.get("XSRF-TOKEN") ?? "",
        Cookie: cookieHeader(session.cookies),
      },
      body: JSON.stringify({
        collections: ["FR", "EU", "WO"],
        query,
        fields: ["ApplicationNumber", "Mark", "ClassNumber", "MarkCurrentStatusCode", "DEPOSANT", "ukey", "ExpiryDate", "DesignatedCountryCode"],
        size: MAX_RESULTS,
        position: 0,
      }),
    });
    readSetCookies(answer.setCookies, session.cookies); // the gateway may refresh its XSRF token
    return answer;
  };
  const searchOnce = async (query: string): Promise<ParsedHits> => {
    let answer = await search(await inpiSessionFor(network, env), query);
    if (answer.status === 401 || answer.status === 403) {
      resetInpiSession(); // expired cookies: log in again once
      answer = await search(await inpiSessionFor(network, env), query);
    }
    if (answer.status !== 200) throw new Error(`recherche INPI : HTTP ${answer.status}`);
    return parseInpiHits(name, parseJson("recherche INPI", answer));
  };

  try {
    // Exact name first, alone, so that a long list of marks containing the name cannot hide it.
    const exact = await searchOnce(inpiExactQuery(name));
    const containing = await searchOnce(inpiContainsQuery(name));
    const byNumber = new Map<string, TrademarkRecord>();
    for (const record of [...exact.records, ...containing.records]) if (!byNumber.has(record.number)) byNumber.set(record.number, record);
    const records = sortRecords([...byNumber.values()]);
    const result = verdict(register, url, { records, unreadable: exact.unreadable + containing.unreadable, truncated: exact.truncated });
    if (containing.truncated && result.detail) result.detail += ` (liste des noms qui le contiennent limitée à ${MAX_RESULTS})`;
    return { result, records };
  } catch (error) {
    return { result: failed(register, url, errorLabel(error)), records: [] };
  }
}

// ─── EUIPO ────────────────────────────────────────────────────────────

export const EUIPO_VARIABLES = ["EUIPO_CLIENT_ID", "EUIPO_CLIENT_SECRET"];

const EUIPO_HOSTS = {
  production: { token: "https://euipo.europa.eu/cas-server-webapp/oidc/accessToken", api: "https://api.euipo.europa.eu/trademark-search" },
  sandbox: { token: "https://auth-sandbox.euipo.europa.eu/oidc/accessToken", api: "https://api-sandbox.euipo.europa.eu/trademark-search" },
};

let euipoToken: { value: string; expiresAt: number; key: string } | null = null;

/** Forget the EUIPO token (tests). */
export function resetEuipoToken(): void {
  euipoToken = null;
}

function euipoEnvironment(env: Env): "production" | "sandbox" {
  const value = (env.EUIPO_ENV ?? "production").trim().toLowerCase();
  if (value === "production" || value === "sandbox") return value;
  throw new Error(`EUIPO_ENV vaut « ${env.EUIPO_ENV} » : choisir production ou sandbox`);
}

async function euipoAccessToken(network: Network, env: Env, environment: "production" | "sandbox"): Promise<string> {
  const key = `${environment}\u0000${env.EUIPO_CLIENT_ID}\u0000${env.EUIPO_CLIENT_SECRET}`;
  if (euipoToken && euipoToken.key === key && euipoToken.expiresAt > Date.now() + 60000) return euipoToken.value;
  const response = await send(network, EUIPO_HOSTS[environment].token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: env.EUIPO_CLIENT_ID ?? "",
      client_secret: env.EUIPO_CLIENT_SECRET ?? "",
      scope: "uid",
    }).toString(),
  });
  if (response.status === 400 || response.status === 401) throw new Error("jeton EUIPO refusé : vérifier EUIPO_CLIENT_ID, EUIPO_CLIENT_SECRET et EUIPO_ENV");
  if (response.status !== 200) throw new Error(`jeton EUIPO : HTTP ${response.status}`);
  const payload = parseJson("jeton EUIPO", response) as { access_token?: string; expires_in?: number };
  if (!payload.access_token) throw new Error("jeton EUIPO : réponse sans access_token");
  euipoToken = { value: payload.access_token, expiresAt: Date.now() + (payload.expires_in ?? 3600) * 1000, key };
  return payload.access_token;
}

/** RSQL query: the verbal element contains the name, in each spelling. */
export function euipoQuery(name: string): string {
  const clauses = nameVariants(name).map((variant) => `wordMarkSpecification.verbalElement=="*${variant.replace(/["\\]/g, "")}*"`);
  return clauses.length === 1 ? clauses[0] : `(${clauses.join(" or ")})`;
}

const EUIPO_STATES: Record<string, TrademarkState> = {
  REGISTERED: "live",
  RECEIVED: "pending",
  UNDER_EXAMINATION: "pending",
  APPLICATION_PUBLISHED: "pending",
  REGISTRATION_PENDING: "pending",
  OPPOSITION_PENDING: "pending",
  APPEALED: "pending",
  APPEALABLE: "pending",
  CANCELLATION_PENDING: "live",
  START_OF_OPPOSITION_PERIOD: "pending",
  ACCEPTANCE_PENDING: "pending",
  ACCEPTED: "pending",
  EXPIRED: "expired",
  REFUSED: "refused",
  WITHDRAWN: "withdrawn",
  SURRENDERED: "cancelled",
  CANCELLED: "cancelled",
  REMOVED_FROM_REGISTER: "cancelled",
};

interface EuipoItem {
  applicationNumber?: string;
  niceClasses?: number[];
  wordMarkSpecification?: { verbalElement?: string };
  applicants?: { office?: string; name?: string }[];
  status?: string;
  markFeature?: string;
}

export function parseEuipoItems(name: string, payload: unknown): ParsedHits {
  const body = (payload ?? {}) as { trademarks?: unknown; totalElements?: unknown };
  if (!Array.isArray(body.trademarks)) throw new Error("recherche EUIPO : réponse sans liste « trademarks », format inattendu");
  const items = body.trademarks as EuipoItem[];
  const total = firstNumber(body.totalElements);
  const target = compactName(name);
  const records: TrademarkRecord[] = [];
  let unreadable = 0;
  for (const item of items) {
    const markName = item.wordMarkSpecification?.verbalElement ?? "";
    if (!markName || !item.applicationNumber) {
      // Figurative marks without words have no verbal element: not a reading error.
      if (item.applicationNumber && item.markFeature && item.markFeature !== "WORD") continue;
      unreadable += 1;
      continue;
    }
    const compact = compactName(markName);
    if (!compact.includes(target)) continue;
    const state = EUIPO_STATES[item.status ?? ""] ?? "unknown";
    const office = item.applicants?.[0]?.office ?? (/[A-Z]$/i.test(item.applicationNumber) ? "WO" : "EM");
    records.push({
      register: "EUIPO",
      office,
      number: item.applicationNumber,
      name: markName,
      holder: item.applicants?.map((applicant) => applicant.name).filter(Boolean).join(", ") || null,
      state,
      statusLabel: item.status ? `${STATE_LABELS[state]} (${item.status})` : STATE_LABELS[state],
      classes: [...(item.niceClasses ?? [])].sort((left, right) => left - right),
      url: `https://euipo.europa.eu/eSearch/#details/trademarks/${item.applicationNumber}`,
      exact: compact === target,
    });
  }
  return { records, unreadable, truncated: items.length >= MAX_RESULTS || (total !== null && total > items.length) };
}

export async function checkEuipo(name: string, network: Network, env: Env = process.env): Promise<TrademarkCheck> {
  const register = "EUIPO (UE, international désignant l'UE)";
  const url = `https://www.tmdn.org/tmview/#/tmview/results?page=1&pageSize=30&criteria=C&basicSearch=${encodeURIComponent(name)}`;
  const missing = missingVariables(env, EUIPO_VARIABLES);
  if (missing.length > 0) return { result: unconfigured(register, url, missing), records: [] };
  try {
    const environment = euipoEnvironment(env);
    const query = new URLSearchParams({ query: euipoQuery(name), page: "0", size: String(MAX_RESULTS) });
    const search = async () =>
      send(network, `${EUIPO_HOSTS[environment].api}/trademarks?${query}`, {
        method: "GET",
        headers: { Accept: "application/json", Authorization: `Bearer ${await euipoAccessToken(network, env, environment)}`, "X-IBM-Client-Id": env.EUIPO_CLIENT_ID ?? "" },
      });
    let answer = await search();
    if (answer.status === 401) {
      resetEuipoToken(); // revoked or expired token: ask for a new one once
      answer = await search();
    }
    if (answer.status === 429) return { result: failed(register, url, "quota EUIPO atteint (HTTP 429)"), records: [] };
    if (answer.status !== 200) return { result: failed(register, url, `recherche EUIPO : HTTP ${answer.status}`), records: [] };
    const parsed = parseEuipoItems(name, parseJson("recherche EUIPO", answer));
    const records = sortRecords(parsed.records);
    const label = environment === "sandbox" ? `${register} [bac à sable]` : register;
    return { result: verdict(label, url, { ...parsed, records }), records };
  } catch (error) {
    return { result: failed(register, url, errorLabel(error)), records: [] };
  }
}

// ─── Both registers ───────────────────────────────────────────────────

/** Same mark seen in both registers: keep the INPI line, which carries the holder for FR and WO marks. */
function mergeRecords(records: TrademarkRecord[]): TrademarkRecord[] {
  const seen = new Map<string, TrademarkRecord>();
  for (const record of records) {
    // INPI writes WO1806035 and EU018000001, EUIPO W01806035 and 018000001: compare the office and the digits.
    const key = `${record.office}:${record.number.replace(/\D/g, "").replace(/^0+/, "")}`;
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, record);
    } else if (!existing.holder && record.holder) {
      seen.set(key, { ...existing, holder: record.holder });
    }
  }
  return sortRecords([...seen.values()]);
}

export async function checkTrademarks(name: string, network: Network, env: Env = process.env): Promise<{ results: CheckResult[]; records: TrademarkRecord[] }> {
  const [inpi, euipo] = await Promise.all([checkInpi(name, network, env), checkEuipo(name, network, env)]);
  return { results: [inpi.result, euipo.result], records: mergeRecords([...inpi.records, ...euipo.records]) };
}

// ─── Report ───────────────────────────────────────────────────────────

function formatClasses(classes: number[]): string {
  if (classes.length === 0) return "classes inconnues";
  return classes.map((number) => (HIGHLIGHTED_CLASSES.includes(number) ? `**${number}**` : String(number))).join(", ");
}

function formatRecord(record: TrademarkRecord): string {
  const watched = record.classes.some((number) => HIGHLIGHTED_CLASSES.includes(number)) ? " ⚠️ classe 9, 35 ou 42" : "";
  const holder = record.holder ? `, ${record.holder}` : "";
  return `- **${record.name}** [${record.number}](${record.url}) (${record.office}, ${record.register})${holder} : ${record.statusLabel} ; classes ${formatClasses(record.classes)}${watched}`;
}

export function formatTrademarkRecords(records: TrademarkRecord[]): string[] {
  if (records.length === 0) return [];
  const lines: string[] = ["\n### Marques trouvées\n", "Classes en gras : 9 (logiciels), 35 (publicité, gestion), 42 (services informatiques).\n"];
  const exact = records.filter((record) => record.exact);
  const containing = records.filter((record) => !record.exact);
  lines.push(`**Nom exact** (${exact.length})\n`);
  lines.push(...(exact.length > 0 ? exact.map(formatRecord) : ["- aucune"]));
  lines.push(`\n**Contient le nom** (${containing.length})\n`);
  lines.push(...(containing.length > 0 ? containing.map(formatRecord) : ["- aucune"]));
  return lines;
}
