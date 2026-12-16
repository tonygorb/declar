// A stand-in for the codex CLI in tests: `codex mcp add|remove` writes ~/.codex/config.toml under the scratch HOME, as the real
// tool does, and `codex --version` answers. Anything else fails, so a test never reaches OpenAI.
const args = process.argv.slice(2)
if (args[0] === 'mcp') { await (await import('./fake-mcp-config.mjs')).mcpConfig('codex', args); process.exit(0) }
if (args[0] === '--version') { console.log('codex-cli 0.0.0 (stand-in)'); process.exit(0) }
console.error('stand-in codex: only mcp add|remove and --version'); process.exit(1)
