/**
 * Sent to every MCP client in the initialize result, so any agent knows how to use the server
 * without extra setup.
 */
export const SERVER_INSTRUCTIONS = [
  "brandcheck checks whether a brand name looks free: domains at the registry (RDAP), social handles (X, LinkedIn, YouTube, Snapchat, TikTok, Pinterest, Bluesky; Instagram, Facebook, Threads and Reddit only as links), App Store and Google Play, npm and GitHub, and the trademark registers of INPI (French, EU and international marks) and EUIPO. It only reads: it does not buy domains, reserve handles or file trademarks, and it is not legal advice.",
  "Call brandcheck first: one call runs every check in parallel. Use brandcheck_domains or brandcheck_social only to recheck one category (for example other TLDs).",
  "If the user has not given the exact name to test, ask for it; for several candidates, call brandcheck once per name.",
  "Read each line as ✅ free, ❌ taken, ❓ uncertain, 🔗 not verifiable. Uncertain means the source did not answer as expected (rate limit, timeout, blocked): say so and give the link to check by hand, never count it as free.",
  "Trademarks: report the marks listed under 'Nom exact' first, with holder, status and classes, and point out classes 9, 35 and 42. A register line marked 'non configuré' means its credentials are missing (INPI_USERNAME and INPI_PASSWORD, EUIPO_CLIENT_ID and EUIPO_CLIENT_SECRET): say that this register was not searched. The registers are searched on the written name only, so tell the user to confirm with a full clearance search before deciding.",
].join("\n");
