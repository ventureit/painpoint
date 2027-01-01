// Minimal MCP server (stdio). Each tool call is forwarded to the panel through host.js.
const net = require('net');
const { lines } = require('./framing');

const str = description => ({ type: 'string', description });
const tool = (name, description, properties, required) =>
  ({ name, description, inputSchema: { type: 'object', properties, required } });

const tools = [
  tool('search_reddit', 'Search Reddit posts from the past year. Returns thread ids and titles.', {
    query: str('2-6 plain words a frustrated person would type'),
    subreddit: str('Optional: only search this subreddit, without r/') }, ['query']),
  tool('read_thread', 'Read a thread found by search_reddit. Returns numbered comments.', {
    thread_id: str('Thread id from search_reddit') }, ['thread_id']),
  tool('give_answer', 'Show the finished answer to the user. Call once, at the end. The panel counts the people itself.', {
    answer: str('One plain sentence, under 14 words'),
    reasons: { type: 'array', minItems: 1, maxItems: 5, items: { type: 'object', required: ['title', 'comment_ids', 'quote', 'quote_id', 'suggestion'], properties: {
      title: str('The pain point in 3-7 words'),
      comment_ids: { type: 'array', items: { type: 'string' }, description: 'Every comment that raises this, e.g. ["c3","c18"]' },
      quote: str('Word-for-word words from one comment, 4-25 words'),
      quote_id: str('The comment the quote is from'),
      suggestion: str('One specific, small change, product idea or app idea, under 16 words') } } },
    disagree: str('One sentence: where people disagree'),
    caution: str('One sentence: how far to trust this, and who is missing') }, ['answer', 'reasons', 'disagree', 'caution']),
];

const out = msg => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
const host = net.connect(process.env.PAINPOINT_SOCKET);
host.on('error', () => process.exit(1));
host.on('close', () => process.exit(0));
lines(host, m => out({ id: m.id, result: { content: [{ type: 'text', text: m.text }], isError: m.isError } }));

lines(process.stdin, m => {
  if (m.id === undefined) return;
  if (m.method === 'initialize') return out({ id: m.id, result: {
    protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'reddit', version: '1.0.0' } } });
  if (m.method === 'tools/list') return out({ id: m.id, result: { tools } });
  if (m.method === 'ping') return out({ id: m.id, result: {} });
  if (m.method === 'tools/call') return host.write(JSON.stringify({ id: m.id, name: m.params.name, input: m.params.arguments || {} }) + '\n');
  out({ id: m.id, error: { code: -32601, message: 'Unknown method' } });
});
process.stdin.on('end', () => process.exit(0));
