#!/usr/bin/env node
// Stand-in for the claude CLI. The question is JSON [[tool, input], ...] and
// signing in is a file in PAINPOINT_TEST_STATE.
const { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const { lines } = require('../host/framing');
const flag = path.join(process.env.PAINPOINT_TEST_STATE, 'signed-in');
const emit = m => process.stdout.write(JSON.stringify(m) + '\n');
if (process.argv[2] === 'auth') {
  if (process.argv[3] === 'login') setTimeout(() => { fs.writeFileSync(flag, ''); process.exit(0); }, 600);
  else { console.log(JSON.stringify({ loggedIn: fs.existsSync(flag) })); process.exit(fs.existsSync(flag) ? 0 : 1); }
} else {
  let prompt = '';
  process.stdin.on('data', d => prompt += d).on('end', async () => {
    fs.writeFileSync(path.join(process.env.PAINPOINT_TEST_STATE, 'sent'), JSON.stringify({ prompt, args: process.argv }));
    const q = prompt.split('\n\nQuestion:\n').pop();
    if (q === 'expired') return emit({ type: 'result', is_error: true, result: 'Please log in: authentication failed' });
    if (!q.startsWith('[')) return emit({ type: 'result', is_error: false, result: 'Too little to go on.' });
    const s = JSON.parse(process.argv[process.argv.indexOf('--mcp-config') + 1]).mcpServers.reddit;
    const p = spawn(s.command, s.args, { env: { ...process.env, ...s.env }, stdio: ['pipe', 'pipe', 'inherit'] });
    const wait = new Map(); let n = 1;
    lines(p.stdout, m => wait.get(m.id)(m.result));
    const rpc = (method, params) => new Promise(r => { wait.set(n, r); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n++, method, params }) + '\n'); });
    await rpc('initialize', { protocolVersion: '2025-06-18' }); await rpc('tools/list', {});
    const out = [];
    for (const [name, input] of JSON.parse(q)) {
      const r = await rpc('tools/call', { name, arguments: input });
      out.push({ error: !!r.isError, text: r.content[0].text });
      fs.writeFileSync(path.join(process.env.PAINPOINT_TEST_STATE, 'out'), JSON.stringify(out));
    }
    emit({ type: 'result', is_error: false, result: 'Done' });
    p.kill();
  });
}
