/**
 * Sent to every MCP client in the initialize result, so any agent knows how to use the server
 * without extra setup.
 */
export const SERVER_INSTRUCTIONS = [
  "brandcheck checks whether a brand name looks free: domains (.com, .fr, .io, .ai...), social handles (X, Instagram, TikTok, LinkedIn, YouTube, Bluesky...), App Store and Google Play, French trademarks (INPI), npm and GitHub. It only reads public pages and registers nothing: it does not buy domains, reserve handles or file trademarks, and it is not legal advice.",
  "Call brandcheck first: one call runs every check in parallel. Use brandcheck_domains or brandcheck_social only to recheck one category (for example other TLDs).",
  "If the user has not given the exact name to test, ask for it; for several candidates, call brandcheck once per name.",
  "Read each line as ✅ free, ❌ taken, ❓ uncertain. Uncertain means the check could not decide (rate limit, timeout, INPI unavailable): say so and give the link to check by hand, never count it as free.",
  "Domains are judged by DNS only (no A record = shown as free) and the INPI check is basic: tell the user to confirm with a registrar and a full search on data.inpi.fr before deciding.",
].join("\n");
