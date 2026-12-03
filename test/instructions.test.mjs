// Run with: npm test (builds first, then tests dist/)
// MCP instructions: sent to every client in the initialize result.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { SERVER_INSTRUCTIONS } from "../dist/instructions.js";

const serverEntry = fileURLToPath(new URL("../dist/index.js", import.meta.url));

test("the server sends its instructions at connection", async () => {
  const client = new Client({ name: "brandcheck-instructions-test", version: "1.0.0" });
  try {
    await client.connect(
      new StdioClientTransport({ command: process.execPath, args: [serverEntry], stderr: "pipe" })
    );
    const instructions = client.getInstructions();
    assert.equal(instructions, SERVER_INSTRUCTIONS);
    assert.match(instructions, /Call brandcheck first/);
    assert.match(instructions, /never count it as free/);
    assert.match(instructions, /classes 9, 35 and 42/);
  } finally {
    await client.close();
  }
});
