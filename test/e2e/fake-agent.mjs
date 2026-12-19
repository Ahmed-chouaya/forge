#!/usr/bin/env node
// A scripted stand-in for Claude Code in forge's e2e tests: no model, no network, the same every run.
// Usage: node fake-agent.mjs <script.json>. It prints Claude Code stream-json lines, which forge's parser reads.
// Script: { "steps": [ {"text": "..."} | {"sleep": ms} | {"sh": "command"} | {"mcp": {"tool": "...", "args": {}}} | {"result": "..."}
//   | {"resultSh": "command whose output is the result"} | {"fail": "error text"} ] }
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { execSync } from 'node:child_process';

const script = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const session = `fake-${process.pid}`;
const emit = (event) => process.stdout.write(`${JSON.stringify({ session_id: session, ...event })}\n`);
const say = (text) => emit({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function mcp(tool, args) {
  const file = process.env.FORGE_MCP_CONFIG;
  if (!file) throw new Error('no FORGE_MCP_CONFIG: this job was started without tools');
  const server = Object.values(JSON.parse(readFileSync(file, 'utf8')).mcpServers)[0];
  const res = await fetch(server.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...server.headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
  });
  return res.text();
}

emit({ type: 'system', subtype: 'init', model: 'fake' });
let result = '';
let ok = true;
for (const step of script.steps ?? []) {
  if (step.text !== undefined) say(step.text);
  else if (step.sleep !== undefined) await sleep(step.sleep);
  else if (step.sh !== undefined) {
    emit({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: step.sh } }] } });
    let out;
    let failed = false;
    try {
      out = execSync(step.sh, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 });
    } catch (e) {
      out = `${e.stdout ?? ''}${e.stderr ?? ''}${e.message}`;
      failed = true;
    }
    emit({ type: 'user', message: { content: [{ type: 'tool_result', is_error: failed, content: out.slice(0, 2000) }] } });
    say(`${failed ? 'failed' : 'ok'}: ${out.trim().slice(0, 500)}`);
  } else if (step.mcp !== undefined) {
    emit({ type: 'assistant', message: { content: [{ type: 'tool_use', name: `mcp__forge__${step.mcp.tool}`, input: step.mcp.args ?? {} }] } });
    let out;
    try {
      out = await mcp(step.mcp.tool, step.mcp.args ?? {});
    } catch (e) {
      out = `error: ${e.message}`;
    }
    say(`tool ${step.mcp.tool}: ${out.slice(0, 1500)}`);
  } else if (step.attachment) {
    const dir = join(dirname(process.env.FORGE_MCP_CONFIG), '..', 'uploads');
    const text = readFileSync(join(dir, 'aa', 'brief.txt'), 'utf8');
    let exposed = false;
    try { readFileSync(join(dir, 'bb', 'other.txt')); exposed = true; } catch {}
    if (exposed) throw Error('unrelated attachment is readable');
    result = text;
  } else if (step.result !== undefined) result = step.result;
  else if (step.resultSh !== undefined) {
    try {
      result = execSync(step.resultSh, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 });
    } catch (e) {
      result = `${e.stdout ?? ''}`;
    }
    say(result);
  }
  else if (step.fail !== undefined) {
    result = step.fail;
    ok = false;
  }
}
emit({ type: 'result', subtype: ok ? 'success' : 'error_during_execution', is_error: !ok, result, num_turns: 1, total_cost_usd: 0 });
