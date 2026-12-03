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

async function send(network: Network, url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await network.fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function missingVariables(env: Env, names: string[]): string[] {
  return names.filter((variable) => !env[variable] || env[variable]!.trim().length === 0);
}

function verdict(register: string, url: string, records: TrademarkRecord[]): CheckResult {
  const blocking = records.filter((record) => record.exact && (record.state === "live" || record.state === "pending"));
  const containing = records.filter((record) => !record.exact).length;
  const others = containing > 0 ? `, ${containing} marque(s) contenant le nom` : "";
  if (blocking.length > 0) {
    const numbers = blocking.slice(0, 3).map((record) => record.number).join(", ");
    return { platform: register, category: "trademark", url, available: false, status: "taken", detail: `marque identique en vigueur ou en cours : ${numbers}${others}` };
  }
  const deadExact = records.filter((record) => record.exact).length;
  const dead = deadExact > 0 ? `${deadExact} marque(s) identique(s) éteinte(s)` : "aucune marque identique";
  return { platform: register, category: "trademark", url, available: true, status: "available", detail: `${dead}${others}` };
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
  xsrf: string;
  cookies: Map<string, string>;
}

let inpiSession: Promise<InpiSession> | null = null;

/** Forget the INPI session (tests, expired cookies). */
export function resetInpiSession(): void {
  inpiSession = null;
}

function readSetCookies(response: Response, into: Map<string, string>): void {
  for (const line of response.headers.getSetCookie()) {
    const pair = line.split(";")[0];
    const equals = pair.indexOf("=");
    if (equals > 0) into.set(pair.slice(0, equals).trim(), pair.slice(equals + 1).trim());
  }
}

function cookieHeader(cookies: Map<string, string>): string {
  return [...cookies].map(([key, value]) => `${key}=${value}`).join("; ");
}

async function openInpiSession(network: Network, env: Env): Promise<InpiSession> {
  const cookies = new Map<string, string>();
  const first = await send(network, `${INPI_GATEWAY}/services/uaa/api/authenticate`, { method: "GET" });
  readSetCookies(first, cookies);
  await first.text();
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
  readSetCookies(login, cookies);
  await login.text();
  if (login.status === 401 || login.status === 403) throw new Error("connexion INPI refusée : vérifier INPI_USERNAME et INPI_PASSWORD");
  if (login.status !== 200) throw new Error(`connexion INPI : HTTP ${login.status}`);
  if (!cookies.has("access_token")) throw new Error("connexion INPI : pas de jeton d'accès dans la réponse");
  return { xsrf: cookies.get("XSRF-TOKEN") ?? xsrf, cookies };
}

function inpiSessionFor(network: Network, env: Env): Promise<InpiSession> {
  if (!inpiSession) {
    inpiSession = openInpiSession(network, env).catch((error) => {
      inpiSession = null;
      throw error;
    });
  }
  return inpiSession;
}

/** INPI search query: the exact name in each spelling, and the names that contain it. */
export function inpiQuery(name: string): string {
  const exact = nameVariants(name).map((variant) => `[Mark_Exp="${variant}"]`);
  return [...exact, `[NGram_Mark=${compactName(name)}]`].join(" OU ");
}

type InpiHit = Record<string, unknown>;

/** A hit is either { fields: [{ name, value }] } or a flat object; values may be strings or arrays. */
function inpiFields(hit: InpiHit): Map<string, string[]> {
  const fields = new Map<string, string[]>();
  const add = (key: string, value: unknown) => {
    const values = (Array.isArray(value) ? value : [value]).filter((item) => item !== null && item !== undefined).map(String);
    fields.set(key, [...(fields.get(key) ?? []), ...values]);
  };
  if (Array.isArray(hit.fields)) {
    for (const field of hit.fields as { name?: string; value?: unknown; values?: unknown }[]) {
      if (field.name) add(field.name, field.value ?? field.values);
    }
  } else {
    for (const [key, value] of Object.entries(hit)) add(key, value);
  }
  return fields;
}

/** INPI status codes and labels, read loosely: the register publishes labels in French. */
export function inpiState(status: string): TrademarkState {
  const text = status.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (/(expir|non renouvel|caduc)/.test(text)) return "expired";
  if (/(rejet|refus|irrecevab)/.test(text)) return "refused";
  if (/(retir|abandon|desist)/.test(text)) return "withdrawn";
  if (/(annul|radi|decheance|nullite|renonc)/.test(text)) return "cancelled";
  if (/(enregistr|renouvel|vigueur|registered|publiee? enregistr)/.test(text)) return "live";
  if (/(depos|publi|examen|opposition|en cours|filed|pending)/.test(text)) return "pending";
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

function inpiOffice(number: string, collection: string | undefined): string {
  const prefix = number.slice(0, 2).toUpperCase();
  if (["FR", "EU", "EM", "WO"].includes(prefix)) return prefix === "EU" ? "EM" : prefix;
  return collection?.toUpperCase() === "EU" ? "EM" : (collection?.toUpperCase() ?? "FR");
}

export function parseInpiHits(name: string, payload: unknown): TrademarkRecord[] {
  const body = payload as { results?: InpiHit[]; hits?: InpiHit[]; content?: InpiHit[] };
  const hits = body.results ?? body.hits ?? body.content ?? [];
  const target = compactName(name);
  const records: TrademarkRecord[] = [];
  for (const hit of hits) {
    const fields = inpiFields(hit);
    const first = (key: string) => fields.get(key)?.[0];
    const markName = first("Mark") ?? first("MARK") ?? first("Mark_Exp") ?? "";
    const rawNumber = first("ApplicationNumber") ?? first("documentId") ?? (typeof hit.documentId === "string" ? hit.documentId : "") ?? "";
    if (!markName || !rawNumber) continue;
    const office = inpiOffice(rawNumber, first("Collection") ?? first("collection") ?? first("ukey")?.slice(0, 2));
    const number = /^[A-Z]{2}/i.test(rawNumber) ? rawNumber.toUpperCase() : `${office === "EM" ? "EU" : office}${rawNumber}`;
    const status = first("MarkCurrentStatusCode") ?? first("MarkCurrentStatus") ?? first("Status") ?? "";
    const state = inpiState(status);
    const compact = compactName(markName);
    if (!compact.includes(target)) continue; // NGram noise: the name must appear, spaces and signs aside
    records.push({
      register: "INPI",
      office,
      number,
      name: markName,
      holder: first("DEPOSANT") ?? first("DEPOTIT") ?? first("Applicant") ?? null,
      state,
      statusLabel: status ? `${STATE_LABELS[state]} (${status})` : STATE_LABELS[state],
      classes: parseClasses([...(fields.get("ClassNumber") ?? []), ...(fields.get("CLASSNUMBER") ?? [])]),
      url: `https://data.inpi.fr/marques/${number}`,
      exact: compact === target,
    });
  }
  return records;
}

export async function checkInpi(name: string, network: Network, env: Env = process.env): Promise<TrademarkCheck> {
  const register = "INPI (FR, UE, international)";
  const url = `https://data.inpi.fr/search?q=${encodeURIComponent(name)}&type=brands`;
  const missing = missingVariables(env, INPI_VARIABLES);
  if (missing.length > 0) return { result: unconfigured(register, url, missing), records: [] };

  const search = async (session: InpiSession) =>
    send(network, `${INPI_GATEWAY}/services/apidiffusion/api/marques/search`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-XSRF-TOKEN": session.xsrf,
        Cookie: cookieHeader(session.cookies),
      },
      body: JSON.stringify({
        collections: ["FR", "EU", "WO"],
        query: inpiQuery(name),
        fields: ["ApplicationNumber", "Mark", "ClassNumber", "MarkCurrentStatusCode", "DEPOSANT", "ukey"],
        size: MAX_RESULTS,
        position: 0,
      }),
    });

  try {
    let response = await search(await inpiSessionFor(network, env));
    if (response.status === 401 || response.status === 403) {
      await response.text();
      resetInpiSession(); // expired cookies: log in again once
      response = await search(await inpiSessionFor(network, env));
    }
    const text = await response.text();
    if (response.status !== 200) return { result: failed(register, url, `recherche INPI : HTTP ${response.status}`), records: [] };
    const records = sortRecords(parseInpiHits(name, JSON.parse(text)));
    return { result: verdict(register, url, records), records };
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
  const key = `${environment}:${env.EUIPO_CLIENT_ID}`;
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
  const text = await response.text();
  if (response.status === 400 || response.status === 401) throw new Error("jeton EUIPO refusé : vérifier EUIPO_CLIENT_ID, EUIPO_CLIENT_SECRET et EUIPO_ENV");
  if (response.status !== 200) throw new Error(`jeton EUIPO : HTTP ${response.status}`);
  const payload = JSON.parse(text) as { access_token?: string; expires_in?: number };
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

export function parseEuipoItems(name: string, payload: unknown): TrademarkRecord[] {
  const items = ((payload as { trademarks?: EuipoItem[] }).trademarks ?? []) as EuipoItem[];
  const target = compactName(name);
  const records: TrademarkRecord[] = [];
  for (const item of items) {
    const markName = item.wordMarkSpecification?.verbalElement ?? "";
    if (!markName || !item.applicationNumber) continue;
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
  return records;
}

export async function checkEuipo(name: string, network: Network, env: Env = process.env): Promise<TrademarkCheck> {
  const register = "EUIPO (UE, international désignant l'UE)";
  const url = `https://www.tmdn.org/tmview/#/tmview/results?page=1&pageSize=30&criteria=C&basicSearch=${encodeURIComponent(name)}`;
  const missing = missingVariables(env, EUIPO_VARIABLES);
  if (missing.length > 0) return { result: unconfigured(register, url, missing), records: [] };
  try {
    const environment = euipoEnvironment(env);
    const token = await euipoAccessToken(network, env, environment);
    const query = new URLSearchParams({ query: euipoQuery(name), page: "0", size: String(MAX_RESULTS) });
    const response = await send(network, `${EUIPO_HOSTS[environment].api}/trademarks?${query}`, {
      method: "GET",
      headers: { Accept: "application/json", Authorization: `Bearer ${token}`, "X-IBM-Client-Id": env.EUIPO_CLIENT_ID ?? "" },
    });
    const text = await response.text();
    if (response.status === 429) return { result: failed(register, url, "quota EUIPO atteint (HTTP 429)"), records: [] };
    if (response.status !== 200) return { result: failed(register, url, `recherche EUIPO : HTTP ${response.status}`), records: [] };
    const records = sortRecords(parseEuipoItems(name, JSON.parse(text)));
    const label = environment === "sandbox" ? `${register} [bac à sable]` : register;
    return { result: verdict(label, url, records), records };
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
