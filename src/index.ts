#!/usr/bin/env node
/**
 * brandcheck MCP: Check brand name availability everywhere
 * 
 * Checks: domains, social media, app stores, tech platforms, INPI and EUIPO trademark registers
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { attachUpdateNotice, startUpdateCheck } from "./update-notice.js";
import { z } from "zod";
import { DEFAULT_TLDS, addCloudflarePrices, brandCheck, brandCheckReport, checkDomain, formatDomainResults, formatResults } from "./checks.js";
import { SERVER_INSTRUCTIONS } from "./instructions.js";

const SERVER_NAME = "brandcheck";
const SERVER_VERSION = "1.0.4";

// ─── MCP Server ───────────────────────────────────────────────────────

const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: SERVER_INSTRUCTIONS });

server.tool(
  "brandcheck",
  "Premier tri d'un nom de marque : indique, source par source, si le nom semble déjà utilisé. Domaines (.com, .fr, .io, .co, .app, .ai, .dev, .org, .net, .eu) au registre par RDAP, ou par délégation DNS quand le registre n'est pas interrogeable (.io, .co, .eu). Réseaux sociaux : X, LinkedIn, YouTube, Snapchat, TikTok, Pinterest et Bluesky sont contrôlés ; Instagram, Facebook, Threads et Reddit sont rendus « non vérifiable » avec le lien à ouvrir. App Store (boutique française), Google Play, npm, GitHub. Marques : registres officiels INPI (marques françaises, de l'UE en vigueur et internationales en vigueur) et EUIPO (marques de l'UE et internationales désignant l'UE), avec nom, numéro, titulaire, statut et classes de Nice (9, 35 et 42 mises en avant), en séparant le nom exact des noms qui le contiennent ; chaque registre demande ses identifiants (INPI_USERNAME, INPI_PASSWORD, EUIPO_CLIENT_ID, EUIPO_CLIENT_SECRET), sinon la ligne dit « non configuré ». Prix Cloudflare des domaines en option (CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID). Statuts possibles : dispo, pris, incertain (la source n'a pas répondu comme attendu), non vérifiable. Ce sont des indices : ni la preuve qu'un nom peut être enregistré, ni une recherche d'antériorité complète (noms proches, logos, dénominations), ni un avis juridique.",
  {
    name: z.string().describe("Le nom de marque à vérifier (ex: 'monapp', 'example')"),
    domains: z.boolean().optional().describe("Vérifier les noms de domaine (défaut: true)"),
    social: z.boolean().optional().describe("Vérifier les réseaux sociaux (défaut: true)"),
    apps: z.boolean().optional().describe("Vérifier les app stores (défaut: true)"),
    trademark: z.boolean().optional().describe("Chercher dans les registres de marques INPI et EUIPO (défaut: true)"),
    tech: z.boolean().optional().describe("Vérifier npm et GitHub (défaut: true)"),
  },
  async ({ name, domains, social, apps, trademark, tech }) => {
    try {
      const report = await brandCheckReport(name, { domains, social, apps, trademark, tech });
      return { content: [{ type: "text" as const, text: formatResults(name, report.results, report.trademarks) }] };
    } catch (error) {
      return { content: [{ type: "text" as const, text: `Erreur: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
    }
  }
);

server.tool(
  "brandcheck_domains",
  "Indique si le nom est enregistré sur .com, .fr, .io, .co, .app, .ai, .dev, .org, .net, .eu (ou les extensions demandées). Le registre est interrogé par RDAP quand il en publie un ; sinon (.io, .co, .eu) le résultat vient de la délégation DNS et reste un indice. « Dispo » veut dire absent du registre : un nom peut rester réservé ou vendu à un prix premium. Avec CLOUDFLARE_API_TOKEN et CLOUDFLARE_ACCOUNT_ID, chaque ligne donne aussi le prix Cloudflare.",
  {
    name: z.string().describe("Le nom à vérifier"),
    tlds: z.array(z.string()).max(20).optional().describe("TLDs spécifiques à vérifier (ex: ['com', 'fr', 'io']). Par défaut: com, fr, io, co, app, ai, dev, org, net, eu. 20 au plus."),
  },
  async ({ name, tlds }) => {
    const cleanName = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9-]/g, "");
    const extensions = (tlds ?? DEFAULT_TLDS).map((tld) => tld.toLowerCase().replace(/^\./, ""));
    const results = await addCloudflarePrices(await Promise.all(extensions.map((tld) => checkDomain(cleanName, tld))));
    return { content: [{ type: "text" as const, text: formatDomainResults(name, cleanName, results) }] };
  }
);

server.tool(
  "brandcheck_social",
  "Indique si le pseudo semble pris sur X, LinkedIn, YouTube, Snapchat (code HTTP de la page publique), TikTok et Pinterest (marqueur dans la page) et Bluesky (API publique). Instagram, Facebook, Threads et Reddit répondent pareil que le compte existe ou non : ils sont rendus « non vérifiable » avec le lien à ouvrir.",
  {
    name: z.string().describe("Le pseudo à vérifier"),
  },
  async ({ name }) => {
    try {
      const results = await brandCheck(name, { domains: false, social: true, apps: false, trademark: false, tech: false });
      return { content: [{ type: "text" as const, text: formatResults(name, results) }] };
    } catch (error) {
      return { content: [{ type: "text" as const, text: `Erreur: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
    }
  }
);

// ─── Start ────────────────────────────────────────────────────────────

const transport = attachUpdateNotice(new StdioServerTransport());
startUpdateCheck("brandcheck", SERVER_VERSION, "https://github.com/Soflutionltd/BrandCheck");
await server.connect(transport);
console.error(`${SERVER_NAME} v${SERVER_VERSION} running on stdio`);
