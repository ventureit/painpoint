import { research, threadOf, Blocked } from './reddit.js';

const $ = id => document.getElementById(id);
const ICONS = { back: 'M15 5l-7 7 7 7', dots: 'M5 12h.01M12 12h.01M19 12h.01', up: 'M12 19V6M6 11.5L12 5.5l6 6', stop: 'M8 8h8v8H8z', who: 'M12 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM5 20c.6-3.6 3.4-5.5 7-5.5s6.4 1.9 7 5.5',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1', link: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6', short: 'M5 8h14M5 13h8', long: 'M5 6h14M5 11h14M5 16h9', page: 'M6 3h8l4 4v14H6zM9 12h6M9 16h4',
  q: 'M4 5h16v11H10l-5 4v-4H4z', ok: 'M5 12.5l4.5 4.5L19 7.5', down: 'M6 9l6 6 6-6', edit: 'M4 20l1-5L16 4l4 4L9 19z', fast: 'M13 3L5 14h6l-1 7 8-11h-6z', deep: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 9v3l2 2' };
// Everything from Reddit or Claude goes in as text, never as HTML.
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k in e && !k.startsWith('aria')) e[k] = v; else e.setAttribute(k, v);
  e.append(...kids.flat().filter(k => k || k === 0));
  return e;
}
function ic(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICONS[name]); s.append(p);
  return s;
}
const show = (...kids) => { $('body').replaceChildren(...kids.filter(Boolean)); };
const plural = (n, w, many = `${w}s`) => `${n} ${n === 1 ? w : many}`;
const out = (href, props, ...kids) => h('a', { href, target: '_blank', rel: 'noreferrer', ...props }, ...kids);

let products = [], current = '', model = 'sonnet', full = false;
let port = null, screen = 'start', answer = null, question = '', open = 0, openSub = -1, openAll = false, job = null, foot = 0, here = null;
const GOODS = '@goods';
const product = () => products.find(p => p.id === current);
const save = () => chrome.storage.local.set({ products, current, model, full });
function say(t, keep) { clearTimeout(foot); $('foot').textContent = t; if (!keep) foot = setTimeout(() => { $('foot').textContent = ''; }, 2500); }
async function copy(t) { try { await navigator.clipboard.writeText(t); say('Copied'); } catch { say("Couldn't copy"); } }

function frame(name) {
  screen = name;
  menu(false);
  const ready = ['home', 'loading', 'answer', 'problem'].includes(name);
  $('f').hidden = !ready;
  $('back').hidden = !ready || name === 'home';
  $('more').hidden = $('prod').hidden = !ready || name === 'loading';
  $('go').replaceChildren(ic(name === 'loading' ? 'stop' : 'up'));
  $('go').setAttribute('aria-label', name === 'loading' ? 'Stop' : 'Ask');
  $('t').disabled = name === 'loading';
  $('t').placeholder = product() ? 'Ask what customers think' : current === GOODS ? 'Which product or problem?' : 'Who do you want to build for?';
}

// ---- Setup and sign-in ----
const SETUP = 'cd ~/Downloads/painpoint-main && ./install.sh';
function setup(missing) {
  frame('setup');
  show(h('div', { className: 'big' }, h('h1', {}, 'One-time setup'),
    h('p', {}, 'Painpoint runs on your own Claude plan, through Claude Code on this Mac.'),
    h('ol', {}, h('li', {}, 'Install ', out('https://claude.com/claude-code', {}, 'Claude Code'), ' and ', out('https://nodejs.org', {}, 'Node.js'), ", if you don't have them."),
      h('li', {}, 'In Terminal, go to the Painpoint folder and run install.sh. If it is in Downloads:', h('code', {}, SETUP))),
    h('div', { className: 'btns' }, h('button', { className: 'main', onclick: start }, 'Check again'), h('button', { className: 'pill', onclick: () => copy(SETUP) }, ic('copy'), 'Copy command')),
    missing && h('p', { className: 'bad' }, "The helper is running, but it can't find Claude Code. Install it, then run install.sh again.")));
}
function signIn(waiting) {
  frame('signin');
  show(h('div', { className: 'big' }, h('h1', {}, waiting ? 'Finish in the Claude tab' : 'Sign in to start'),
    h('p', {}, waiting ? 'Sign in on the page that just opened. This panel continues by itself.' : "Uses the Claude plan you already have. You sign in on Claude's own page, and Painpoint never sees your login."),
    h('button', { className: 'main', onclick: () => { port?.postMessage({ type: 'login' }); signIn(true); } }, waiting ? 'Open the page again' : 'Open Claude Code sign-in')));
}
function start() {
  frame('start');
  show();
  if (!port) connect();
  port.postMessage({ type: 'auth' });
}
function connect() {
  const mine = port = chrome.runtime.connectNative('com.painpoint.helper');
  port.onMessage.addListener(m => {
    if (m.type === 'auth') { if (m.missing) setup(true); else if (!m.loggedIn) signIn(); else if (['start', 'signin', 'setup'].includes(screen)) home(); }
    if (!job) return;
    if (m.type === 'tool') onTool(m);
    if (m.type === 'text') job.text = m.text;
    if (m.type === 'error') job.error ??= m.text;
    if (m.type === 'done') finish();
  });
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;
    if (port !== mine) return;
    port = null;
    if (job) { job.error ??= 'The helper stopped. Try again.'; finish(); } else setup();
  });
}

// ---- Asking ----
const TASK = {
  thread: id => `Only read thread ${id}; do not search. Then call give_answer with the main points people make.`,
  product: p => `<product>\nName: ${p.name}\n${p.about}\n</product>\nThe user is improving this product. Each suggestion is one change to it.${p.subs ? `\nUse one or two searches in these subreddits first, then search all of Reddit: ${p.subs}` : ''}`,
  goods: 'The user wants a physical product to sell online. Look for what people dislike, break, return, replace or modify about products they already own, and for problems no product solves. Each suggestion is one specific improvement or new product that fixes that pain point.',
  idea: 'The user has no product yet and is looking for an iOS app worth building. Look for problems people repeat, work around or pay to fix. Each suggestion is one simple app idea that fixes that pain point.',
};
async function ask(text, seed) {
  if (job || !text) return;
  question = text;
  const steps = h('div', { className: 'load' }), stopper = new AbortController();
  const step = t => { steps.lastChild?.classList.replace('now', 'was'); steps.append(h('div', { className: 'now' }, ic('ok'), h('span', {}, t))); $('body').scrollTop = 1e6; };
  job = { stopper, step, reader: research({ signal: stopper.signal, step, seed }), queue: Promise.resolve() };
  frame('loading');
  show(h('div', { className: 'head' }, h('p', {}, text)), steps);
  step('Planning the search');
  say('Reads in its own tab. This can take a few minutes.', true);
  $('t').value = '';
  if (!port) connect();
  const p = product();
  port.postMessage({ type: 'prompt', model, text: `${seed ? TASK.thread(seed.id) : p ? TASK.product(p) : current === GOODS ? TASK.goods : TASK.idea}\n\nQuestion:\n${text}` });
}
function onTool(m) {
  const mine = job, from = port;
  job.queue = job.queue.then(async () => {
    let r;
    try {
      if (m.name === 'give_answer') mine.step(`Counting what ${plural(mine.reader.read, 'comment')} said`);
      r = { text: await mine.reader.call(m.name, m.input) };
      if (m.name === 'read_thread') mine.step(`Read ${plural(mine.reader.read, 'comment')} so far`);
    } catch (e) {
      r = { text: e.message, isError: true };
      if (e instanceof Blocked) { mine.error = e.message; stop(mine); return; }
    }
    if (!mine.stopper.signal.aborted) from.postMessage({ type: 'tool_result', id: m.id, ...r });
    if (mine.reader.answer && job === mine) { mine.text = ''; }
  });
}
function stop(mine = job) {
  mine.stopper.abort();
  port?.postMessage({ type: 'stop' });
}
async function finish() {
  const { reader, error, text, stopper } = job;
  await reader.close();
  job = null;
  say('');
  if (reader.answer) { answer = reader.answer; open = 0; openSub = -1; openAll = false; return draw(); }
  if (!error && stopper.signal.aborted) return home();
  if (/log ?in|authenticat|oauth|401/i.test(error || '') && !/reddit/i.test(error)) return signIn();
  problem(error || text || 'Claude finished without an answer. Try a simpler question.');
}
function problem(text) {
  const q = question;
  frame('problem');
  show(h('div', { className: 'big' }, h('h1', {}, 'No answer this time'), h('p', {}, text), h('button', { className: 'main', onclick: () => ask(q) }, 'Try again')));
}

// ---- Screens ----
const IDEAS = ['What do new parents wish an app did for them?', 'What do night-shift workers struggle with?', 'What do people hate about budgeting apps?'];
const THINGS = ['What do people hate about travel pillows?', 'What do dog owners keep having to replace?', 'What breaks first on cheap desk chairs?'];
const ABOUT = ['What do people complain about most?', 'Why do people quit apps like this?', 'What stops people from paying?', 'What do people use instead, and why?'];
async function home() {
  frame('home');
  await drawHome();
}
async function drawHome() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (screen !== 'home') return;
  const t = threadOf(tab?.url);
  here = t && { id: t[2], sub: t[1], title: (tab.title || 'this thread').replace(/ : r\/.*$/, '') };
  const item = (icon, text, go) => h('button', { className: 'item', onclick: go }, ic(icon), h('span', {}, text));
  show(h('div', { className: 'head' }, h('h1', {}, product() ? 'What do you want to know?' : current === GOODS ? 'Find a product people want' : 'Find an app people want'), h('p', {}, 'Answers from real Reddit threads.')),
    here && item('page', 'Summarize this thread', () => ask('What are people saying in this thread?', here)),
    ...(product() ? ABOUT : current === GOODS ? THINGS : IDEAS).map(q => item('q', q, () => ask(q))), h('div', { className: 'note' }));
}
for (const e of [chrome.tabs.onActivated, chrome.tabs.onUpdated]) e.addListener(() => { if (screen === 'home' && !$('body').contains(document.activeElement)) drawHome(); });

function draw() {
  const A = answer, top = $('body').scrollTop, same = screen === 'answer';
  frame('answer');
  const rows = A.reasons.flatMap((r, i) => [
    h('button', { className: 'row', 'data-r': i, 'aria-expanded': i === open, onclick: () => { open = open === i ? -1 : i; openAll = false; draw(); $('body').querySelector(`[data-r="${i}"]`).focus({ preventScroll: true }); } },
      h('span', { className: 'n', title: `${plural(r.people, 'person', 'people')} said this` }, ic('who'), String(r.people)),
      h('span', {}, h('b', {}, r.title), h('em', {}, `“${r.quote}”`), h('small', {}, `${r.subs.map(s => `r/${s}`).join(', ')} · ${plural(r.threads, 'thread')}`))),
    i === open && h('div', { className: 'fix' }, h('div', {}, h('span', { className: 'dim' }, 'Try this'), h('p', {}, r.suggestion),
      h('button', { className: 'pill', onclick: () => copy(r.suggestion) }, ic('copy'), 'Copy'), out(r.link, { className: 'pill' }, ic('link'), 'See comment'),
      h('button', { className: 'all', 'aria-expanded': openAll, onclick: () => { openAll = !openAll; draw(); $('body').querySelector('.all').focus({ preventScroll: true }); } }, ic('who'), h('span', {}, openAll ? 'Hide comments' : `See what ${r.people === 1 ? 'this person' : `all ${r.people} people`} said`), ic('down')),
      openAll && r.subs.map(s => h('section', { className: 'said' }, h('b', {}, `r/${s}`), ...r.voices.filter(v => v.sub === s).map(v => out(v.link, {}, v.text))))))]);
  const subs = A.subs.flatMap((s, i) => [
    h('button', { className: 'cols', 'data-sub': i, 'aria-expanded': i === openSub, onclick: () => { openSub = openSub === i ? -1 : i; draw(); const b = $('body').querySelector(`[data-sub="${i}"]`); b.focus({ preventScroll: true }); (openSub === i ? b.nextElementSibling : b).scrollIntoView({ block: 'nearest' }); } },
      h('b', {}, `r/${s.name}`), h('span', {}, s.threads.length), h('span', {}, s.people), ic('down')),
    i === openSub && h('ul', {}, s.threads.map(t => h('li', {}, out(t.url, {}, t.title))))]);
  show(...[h('div', { className: 'head' }, h('p', {}, question), h('h1', {}, A.answer), h('p', {}, `Read ${plural(A.people, 'person', 'people')} · ${plural(A.threads, 'thread')}`),
      h('div', { className: 'chips' }, A.subs.map((s, i) => h('button', { onclick: () => { openSub = i; draw(); const b = $('body').querySelector(`[data-sub="${i}"]`); b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'center' }); } }, `r/${s.name} `, h('span', {}, s.threads.length))))), ...rows,
    full && A.disagree && h('div', { className: 'note' }, h('b', {}, 'Where they disagree'), h('p', {}, A.disagree)),
    full && A.caution && h('div', { className: 'note' }, h('b', {}, 'Keep in mind'), h('p', {}, A.caution)),
    h('section', { className: 'src' }, h('h2', {}, 'Where this came from'), h('div', { className: 'cols' }, h('span', {}, 'Subreddit'), h('span', {}, 'Threads'), h('span', {}, 'People'), h('span')), ...subs),
    A.searches.length && h('div', { className: 'note' }, h('b', {}, 'How it searched'), h('ul', {}, A.searches.map(s => h('li', {}, `${s.q}${s.sub ? ` (r/${s.sub})` : ''}`))), h('p', {}, `${plural(A.skipped, 'other thread')} found but not read.`))].filter(Boolean));
  $('body').scrollTop = same ? top : 0;
}
const report = A => [`# ${question}`, '', A.answer, '', `Read ${A.people} people in ${A.threads} threads.`, '',
  ...A.reasons.flatMap(r => [`## ${r.title} (${r.people} people, ${r.threads} threads)`, `> ${r.quote}`, r.link, '', `Try this: ${r.suggestion}`, '']),
  `**Where they disagree:** ${A.disagree}`, '', `**Keep in mind:** ${A.caution}`, '', '| Subreddit | Threads | People |', '|---|---|---|', ...A.subs.map(s => `| r/${s.name} | ${s.threads.length} | ${s.people} |`)].join('\n');

// A page that works on its own: open it, print it or share it. No usernames.
const PAGE = `:root{color-scheme:dark}body{margin:0;background:#1b1b1d;color:#f3f3f4;font:17px/1.5 -apple-system,system-ui,sans-serif}main{max-width:720px;margin:0 auto;padding:56px 24px}h1{font-size:36px;line-height:1.15;letter-spacing:-.02em;margin:8px 0 12px;text-wrap:balance}h2{font-size:21px;line-height:1.3;margin:0}p{margin:8px 0}.dim{color:#a1a1a8}a{color:#45cdb8}section{border-top:1px solid #333337;padding:24px 0;break-inside:avoid}.r{display:grid;grid-template-columns:76px minmax(0,1fr);gap:18px}.r>strong{font-size:38px;line-height:1;color:#45cdb8}.r>strong small{display:block;font-size:13px;font-weight:400;color:#a1a1a8;margin-top:5px}blockquote{margin:10px 0;color:#c6c6cb}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:8px 0;border-top:1px solid #333337}th{color:#a1a1a8;font-weight:400;border:0}td+td,th+th{text-align:right}main>section:first-of-type{margin-top:28px}@media print{body{background:#fff;color:#000}blockquote,.dim{color:#444}}`;
function reportPage(A) {
  const num = (n, w) => h('strong', {}, String(n), h('small', {}, w));
  const main = h('main', {}, h('p', { className: 'dim' }, question), h('h1', {}, A.answer),
    h('p', { className: 'dim' }, `${plural(A.people, 'person', 'people')} · ${plural(A.comments, 'comment')} · ${plural(A.threads, 'thread')} · ${new Date().toLocaleDateString('en', { dateStyle: 'long' })}`),
    ...A.reasons.map(r => h('section', { className: 'r' }, num(r.people, r.people === 1 ? 'person' : 'people'), h('div', {}, h('h2', {}, r.title), h('blockquote', {}, `“${r.quote}”`), h('p', {}, h('b', {}, 'Try this: '), r.suggestion), h('p', { className: 'dim' }, `${r.subs.map(s => `r/${s}`).join(', ')} · `, h('a', { href: r.link }, 'See comment'))))),
    h('section', {}, h('h2', {}, 'Keep in mind'), h('p', {}, A.caution), h('p', {}, A.disagree)),
    h('section', {}, h('h2', {}, 'Where this came from'), h('table', {}, h('tr', {}, h('th', {}, 'Subreddit'), h('th', {}, 'Threads'), h('th', {}, 'People')), A.subs.map(s => h('tr', {}, h('td', {}, `r/${s.name}`), h('td', {}, String(s.threads.length)), h('td', {}, String(s.people)))))),
    h('p', { className: 'dim' }, 'Made with Painpoint'));
  const data = JSON.stringify({ question, kind: current === GOODS ? 'product' : 'app', ...A }).replace(/</g, '\\u003c');
  const title = h('title', {}, question);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${title.outerHTML}<style>${PAGE}</style></head><body>${main.outerHTML}<script type="application/json" id="data">${data}</scr` + 'ipt></body></html>';
}
function saveReport() {
  const href = URL.createObjectURL(new Blob([reportPage(answer)], { type: 'text/html' }));
  h('a', { href, download: `painpoint-${question.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'report'}.html` }).click();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
  say('Saved to Downloads');
}

// ---- Menu and products ----
function menu(on) {
  $('menu').hidden = !on;
  $('more').setAttribute('aria-expanded', on);
  if (!on) return;
  const b = (icon, t, d, go, picked) => h('button', { ...(picked !== undefined && { 'aria-pressed': picked, 'aria-checked': picked, role: 'menuitemradio' }), onclick: () => { menu(false); go(); } }, ic(icon), h('span', {}, t, h('small', {}, d)));
  const has = screen === 'answer', set = f => () => { f(); save(); if (screen === 'answer') draw(); };
  $('menu').replaceChildren(...[
    has && h('p', {}, 'Answer'), has && b('short', 'Short', 'Reasons and fixes', set(() => { full = false; }), !full), has && b('long', 'Detailed', 'Adds doubts and limits', set(() => { full = true; }), full),
    has && h('p', {}, 'Take it with you'), has && b('copy', 'Copy all fixes', 'As a task list', () => copy(answer.reasons.map(r => `- [ ] ${r.suggestion} (${r.title}, ${plural(r.people, 'person', 'people')})`).join('\n'))),
    has && b('down', 'Save report', 'A page you can share', saveReport),
    has && b('page', 'Copy full report', 'With quotes and links', () => copy(report(answer))),
    h('p', {}, 'Claude model'), b('fast', 'Sonnet', 'Uses less of your plan', set(() => { model = 'sonnet'; }), model === 'sonnet'), b('deep', 'Opus', 'Slower, uses more', set(() => { model = 'opus'; }), model === 'opus'),
    product() && h('p', {}, 'Product'), product() && b('edit', `Edit ${product().name}`, 'Details and subreddits', () => form(product()))].filter(Boolean));
}
function drawProducts() {
  $('prod').replaceChildren(new Option('Find an app idea', ''), new Option('Find a product to sell', GOODS), ...products.map(p => new Option(p.name, p.id)), new Option('Add your product…', '+'));
  $('prod').value = current;
}
function form(p) {
  $('p-title').textContent = p ? 'Edit product' : 'Add your product';
  $('p-name').value = p?.name || ''; $('p-about').value = p?.about || ''; $('p-subs').value = p?.subs || '';
  $('p-delete').hidden = !p;
  $('dialog').dataset.id = p?.id || '';
  $('dialog').showModal();
}
const changed = () => { drawProducts(); save(); home(); };
$('prod').onchange = () => { if ($('prod').value === '+') { $('prod').value = current; return form(); } current = $('prod').value; changed(); };
$('p-cancel').onclick = () => $('dialog').close();
$('p-form').onsubmit = e => {
  e.preventDefault();
  const name = $('p-name').value.trim();
  if (!name) return;
  let p = products.find(p => p.id === $('dialog').dataset.id);
  if (!p) products.push(p = { id: crypto.randomUUID() });
  Object.assign(p, { name, about: $('p-about').value.trim(), subs: $('p-subs').value.split(/[\s,]+/).map(s => s.replace(/^\/?r\//, '')).filter(s => /^\w{2,30}$/.test(s)).join(', ') });
  current = p.id;
  $('dialog').close();
  changed();
};
$('p-delete').onclick = () => {
  const p = products.find(p => p.id === $('dialog').dataset.id);
  if (!confirm(`Delete "${p.name}" from Painpoint?`)) return;
  products = products.filter(x => x !== p);
  current = '';
  $('dialog').close();
  changed();
};
$('back').append(ic('back')); $('more').append(ic('dots')); $('more').firstChild.style.strokeWidth = 3;
$('back').onclick = () => { if (job) stop(); else home(); };
$('more').onclick = e => { e.stopPropagation(); menu($('menu').hidden); };
document.addEventListener('click', e => { if (!e.target.closest('#menu')) menu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('menu').hidden) { menu(false); $('more').focus(); } });
$('f').onsubmit = e => { e.preventDefault(); if (job) return stop(); const q = $('t').value.trim(); if (q) ask(q); else say('Type a question first'); };

const saved = await chrome.storage.local.get(['products', 'current', 'model', 'full']);
products = saved.products || []; model = saved.model || 'sonnet'; full = !!saved.full;
current = saved.current === GOODS || products.some(p => p.id === saved.current) ? saved.current : '';
drawProducts();
start();
