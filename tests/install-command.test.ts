import assert from 'node:assert/strict'
import { test } from 'node:test'
import { terminalCommand } from '../shared/workspace.ts'

// Install opens Terminal with the agent's official install, then its sign-in (build questions 15 Dec 18:05, A2)
test('an agent that is not here installs, then signs in; one that is here only signs in', () => {
  assert.equal(terminalCommand('claude', true), 'curl -fsSL https://claude.ai/install.sh | bash && PATH=$HOME/.local/bin:$HOME/.opencode/bin:$PATH claude auth login')
  assert.equal(terminalCommand('codex', true), 'npm install -g @openai/codex && codex login')
  assert.equal(terminalCommand('opencode', true), 'curl -fsSL https://opencode.ai/v2/install | bash && PATH=$HOME/.local/bin:$HOME/.opencode/bin:$PATH opencode auth login')
  assert.equal(terminalCommand('grok', true), 'curl -fsSL https://x.ai/cli/unified/install.sh | bash && PATH=$HOME/.local/bin:$HOME/.opencode/bin:$PATH grok login')
  assert.equal(terminalCommand('claude'), 'claude auth login')
  assert.equal(terminalCommand('github', true), 'gh auth login --web', 'GitHub has no install here')
})
