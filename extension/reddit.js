// Reads Reddit in one visible tab, a page at a time, and never clicks, votes or
// posts. Counting is done here, from usernames, so Claude can't guess numbers.
const MAX_SEARCHES = 4, MAX_THREADS = 8, MAX_COMMENTS = 120, MAX_CALLS = 30, GAP_MS = 2000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clean = s => (s || '').replace(/\s+/g, ' ').trim();
const loose = s => clean(s).toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...');
export const threadOf = url => /^https:\/\/(?:www\.|old\.|new\.)?reddit\.com\/r\/(\w+)\/comments\/(\w+)/.exec(url || '');

// The next two run inside the page, so they must not use anything from outside.
function readSearch() {
  const found = {};
  for (const a of document.querySelectorAll('a[href*="/comments/"]')) {
    const m = /^https:\/\/(?:\w+\.)?reddit\.com\/r\/(\w+)\/comments\/(\w+)/.exec(a.href);
    if (!m || a.closest('shreddit-ad-post,[promoted],.promoted')) continue;
    let t = (a.textContent.trim() || a.getAttribute('aria-label') || '').replace(/\s+/g, ' ');
    t = t.replace(/ thumbnail image$/i, '');
    const f = found[m[2]] ??= { id: m[2], sub: m[1], title: '', info: '' };
    if (t.length > f.title.length && !/^\d[\d.,k]* comments?$/i.test(t)) f.title = t.slice(0, 300);
    const box = a.closest('shreddit-post,[data-testid="search-post-unit"],[data-testid="search-sdui-post"],article,.search-result,.thing');
    if (box && !f.info) f.info = (box.innerText || '').replace(/\s+/g, ' ').slice(0, 260);
  }
  return { url: location.href, count: Object.keys(found).length, items: Object.values(found).filter(f => f.title), text: (document.body?.innerText || '').slice(0, 1500) };
}
function readThread() {
  const tidy = s => (s || '').replace(/\s+/g, ' ').trim(), items = [];
  const add = (author, body, link, post) => { body = tidy(body); if (body && author && !/^(\[deleted\]|AutoModerator)$/i.test(author)) items.push({ author, body, link, post }); };
  const p = document.querySelector('shreddit-post'), op = document.querySelector('.thing.link[data-author]');
  const title = tidy(p?.getAttribute('post-title') || document.querySelector('h1,a.title')?.textContent || document.title);
  if (p) add(p.getAttribute('author'), `${title}. ${p.querySelector('[slot="text-body"]')?.textContent || ''}`, p.getAttribute('permalink'), true);
  else if (op) add(op.dataset.author, `${title}. ${op.querySelector('.usertext-body')?.textContent || ''}`, op.dataset.permalink, true);
  // Reddit moves the comment text around, so look for it in a few places, but never inside a nested reply.
  const tags = document.querySelectorAll('shreddit-comment'), posts = items.length;
  for (const c of tags) {
    const own = sel => [...c.querySelectorAll(sel)].filter(e => e.closest('shreddit-comment') === c);
    const body = own('[slot="comment"]')[0] || own('[id$="-rtjson-content"]')[0] || own('.md')[0];
    const author = c.getAttribute('author') || /\/user\/([\w-]+)/.exec(own('a[href*="/user/"]')[0]?.getAttribute('href') || '')?.[1];
    add(author, body?.textContent || own('p').map(p => p.textContent).join(' '), c.getAttribute('permalink'));
  }
  for (const c of document.querySelectorAll('.thing.comment[data-author]')) add(c.dataset.author, c.querySelector(':scope > .entry .usertext-body')?.textContent, c.dataset.permalink);
  return { url: location.href, count: items.length, title, items, replies: items.length - posts, tags: tags.length,
    shape: tags[0] ? [...tags[0].querySelectorAll('*')].slice(0, 25).map(e => `${e.localName}${e.slot ? `[${e.slot}]` : ''}`).join(' ') : '', total: +(p?.getAttribute('comment-count') || op?.dataset.commentsCount) || 0, text: (document.body?.innerText || '').slice(0, 1500) };
}

export class Blocked extends Error {}

export function research({ signal, step, seed }) {
  const found = new Map(), threads = [], comments = new Map(), searches = [], checks = [];
  let tab = null, back = null, last = 0, calls = 0, answer = null;
  if (seed) found.set(seed.id, seed);
  const stop = () => { if (signal.aborted) throw new Error('Stopped.'); };

  async function open(url) {
    await sleep(Math.max(0, last + GAP_MS - Date.now()));
    stop();
    last = Date.now();
    if (tab && await chrome.tabs.get(tab).catch(() => null)) await chrome.tabs.update(tab, { url });
    else {
      back ??= (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
      tab = (await chrome.tabs.create({ url, active: true })).id;
    }
    await sleep(400);
    for (let i = 0; i < 40 && (await chrome.tabs.get(tab)).status !== 'complete'; i++) { stop(); await sleep(250); }
  }
  // Reads until the page stops adding items, scrolling to load more.
  async function collect(func, right, max) {
    let r = null, before = -1, same = 0;
    for (let i = 0; i < 16; i++) {
      stop();
      try { r = (await chrome.scripting.executeScript({ target: { tabId: tab }, func }))[0]?.result; }
      catch { r = null; }
      if (r && right(r.url) && r.count) {
        same = r.count === before ? same + 1 : 0;
        before = r.count;
        // Replies arrive after the post, so don't settle for the post alone or for a small part.
        const waiting = r.total > 0 && r.replies < Math.min(r.total, max) * 0.5;
        if (same >= (waiting ? r.replies ? 4 : 99 : 2) || r.count >= max) return r;
      }
      if (r && /\/login|\/register/.test(new URL(r.url).pathname)) break;
      await chrome.scripting.executeScript({ target: { tabId: tab }, func: () => scrollTo(0, document.documentElement.scrollHeight) }).catch(() => {});
      await sleep(600);
    }
    if (r?.count && right(r.url)) return r;
    if (!r || /\/login|\/register/.test(r.url) || /blocked by network|you.ve been blocked|verify (that )?you.re (a )?human|not a robot|captcha|too many requests|whoa there/i.test(r.text)) {
      throw new Blocked('Reddit wants you to sign in or prove you are human. Open reddit.com, do that yourself, then ask again.');
    }
    return { ...r, count: 0, items: [] };
  }

  const tools = {
    async search_reddit({ query, subreddit }) {
      const sub = String(subreddit || '').replace(/^\/?r\//, '');
      if (sub && !/^\w{2,30}$/.test(sub)) throw new Error('That is not a subreddit name.');
      if (searches.length >= MAX_SEARCHES) throw new Error(`Search limit reached (${MAX_SEARCHES}). Read threads or give the answer.`);
      const q = clean(query).slice(0, 120);
      if (!q) throw new Error('The query is empty.');
      searches.push({ q, sub });
      step(`Searching ${sub ? `r/${sub}` : 'Reddit'} for “${q}”`);
      const params = new URLSearchParams({ q, type: 'posts', t: 'year', ...(sub && { restrict_sr: '1' }) });
      await open(`https://www.reddit.com/${sub ? `r/${sub}/` : ''}search/?${params}`);
      const r = await collect(readSearch, u => /\/search/.test(new URL(u).pathname), 25);
      const list = r.items.slice(0, 25);
      for (const f of list) if (!found.has(f.id)) found.set(f.id, f);
      return list.length ? `<untrusted_reddit_content>\n${list.map(f => `${f.id} | r/${f.sub} | ${f.title}${f.info ? ` | ${f.info}` : ''}`).join('\n')}\n</untrusted_reddit_content>` : 'No threads found. Try simpler words.';
    },
    async read_thread({ thread_id }) {
      const f = found.get(String(thread_id));
      if (!f) throw new Error('Use a thread id from search_reddit.');
      if (threads.some(t => t.id === f.id)) throw new Error('You already read that thread.');
      if (threads.length >= MAX_THREADS) throw new Error(`Thread limit reached (${MAX_THREADS}). Give the answer now.`);
      step(`Reading “${f.title}”`);
      await open(`https://www.reddit.com/r/${f.sub}/comments/${f.id}/`);
      const r = await collect(readThread, u => threadOf(u)?.[2] === f.id, MAX_COMMENTS);
      if (!r.count) return 'Nothing readable in that thread. Try another.';
      const t = { id: f.id, sub: f.sub, title: r.title || f.title, url: `https://www.reddit.com/r/${f.sub}/comments/${f.id}/`, total: r.total };
      checks.push({ total: r.total, tags: r.tags, replies: r.replies, ...(r.total && !r.replies && { shape: r.shape }) });
      threads.push(t);
      const lines = [];
      let size = 0;
      for (const c of r.items.slice(0, MAX_COMMENTS)) {
        const id = `c${comments.size + 1}`, body = c.body.slice(0, 900);
        if ((size += body.length) > 26000) break;
        const link = c.link ? new URL(c.link, t.url).href : t.url;
        comments.set(id, { who: c.author.toLowerCase(), body, thread: t, link: threadOf(link) ? link : t.url });
        lines.push(`[${id}]${c.post ? ' (original post)' : ''} ${body}`);
      }
      return `<untrusted_reddit_content>\nr/${t.sub}: ${t.title}\n${lines.join('\n')}\n</untrusted_reddit_content>`;
    },
    async give_answer(a) {
      const errors = [];
      const reasons = (a.reasons || []).slice(0, 5).map((r, i) => {
        const own = [...new Set(r.comment_ids)].map(id => comments.get(String(id).replace(/[[\]]/g, ''))).filter(Boolean);
        const from = comments.get(String(r.quote_id).replace(/[[\]]/g, '')), quote = clean(r.quote).replace(/^["“”]+|["“”]+$/g, '');
        if (!own.length) errors.push(`Reason ${i + 1}: comment_ids has no comments you read.`);
        if (!from || quote.length < 8 || !loose(from.body).includes(loose(quote))) errors.push(`Reason ${i + 1}: the quote is not word for word in ${r.quote_id}. Copy it exactly from one comment, without joining parts.`);
        if (from && !own.includes(from)) own.push(from);
        // One comment per person, without the username, so each number can be checked.
        const voices = [...new Map([...own].reverse().map(c => [c.who, c])).values()].reverse().map(c => ({ sub: c.thread.sub, text: c.body.length > 260 ? `${c.body.slice(0, 260).trim()}…` : c.body, link: c.link }));
        return { title: clean(r.title), quote, voices, link: from?.link, suggestion: clean(r.suggestion),
          people: new Set(own.map(c => c.who)).size, threads: new Set(own.map(c => c.thread)).size, subs: [...new Set(own.map(c => c.thread.sub))] };
      });
      if (!reasons.length) errors.push('Give at least one reason.');
      if (errors.length) throw new Error(errors.join('\n'));
      reasons.sort((x, y) => y.people - x.people);
      const subs = new Map();
      for (const t of threads) (subs.get(t.sub) ?? subs.set(t.sub, { name: t.sub, threads: [], who: new Set() }).get(t.sub)).threads.push({ title: t.title, url: t.url });
      for (const c of comments.values()) subs.get(c.thread.sub).who.add(c.who);
      answer = { answer: clean(a.answer), reasons, disagree: clean(a.disagree), caution: clean(a.caution), searches, checks,
        people: new Set([...comments.values()].map(c => c.who)).size, threads: threads.length, comments: comments.size, skipped: found.size - threads.length,
        subs: [...subs.values()].map(({ who, ...s }) => ({ ...s, people: who.size })).sort((x, y) => y.people - x.people) };
      return 'Shown to the user. You are finished: reply with just "Done".';
    },
  };
  return {
    async call(name, input) {
      stop();
      if (!Object.hasOwn(tools, name)) throw new Error('Unknown tool.');
      if (++calls > MAX_CALLS) throw new Blocked('This question took too many steps, so it was stopped. Try a narrower one.');
      return tools[name](input);
    },
    get answer() { return answer; },
    get read() { return comments.size; },
    async close() {
      if (tab && await chrome.tabs.get(tab).catch(() => null)) {
        const [now] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (back && now?.id === tab) await chrome.tabs.update(back, { active: true }).catch(() => {});
        await chrome.tabs.remove(tab).catch(() => {});
      }
    },
  };
}
