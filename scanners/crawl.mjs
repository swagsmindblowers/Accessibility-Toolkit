// Crawl helpers. Pure functions (no browser), so evals/run.mjs can test them directly.

export const SKIP_EXT = /\.(pdf|docx?|xlsx?|pptx?|zip|jpe?g|png|gif|svg|webp|mp[34]|mov|csv|xml)(\?|$)/i;

// "Same site" ignores a leading www. and the http/https difference. A different port is a different site.
export function siteKey(url) {
  const u = new URL(url);
  return u.hostname.replace(/^www\./i, '').toLowerCase() + (u.port ? ':' + u.port : '');
}

export function sameSite(a, b) {
  try { return siteKey(a) === siteKey(b); } catch { return false; }
}

// Key used to decide whether two URLs are "the same page".
// Ignores www, scheme, #fragment and a trailing slash. Ignores the query string unless keepQuery is set.
export function pageKey(url, { keepQuery = false } = {}) {
  const u = new URL(url);
  let p = u.pathname.replace(/\/+$/, '') || '/';
  let q = '';
  if (keepQuery && u.search) {
    q = '?' + [...u.searchParams.entries()].map(([k, v]) => `${k}=${v}`).sort().join('&');
  }
  return siteKey(url) + p + q;
}

// Decide what to do with one link. Returns { reason, href, key, first } where reason is one of:
// 'queue' | 'invalid' | 'not-http' | 'other-site' | 'skipped-extension' | 'disallowed-by-robots'
// | 'already-seen' | 'query-variant'.
// ctx: { siteUrl, seen: Map(pageKey -> first URL), keepQuery, isDisallowed? }
export function classifyLink(href, base, ctx) {
  let u;
  try { u = new URL(href, base); } catch { return { reason: 'invalid' }; }
  if (!/^https?:$/.test(u.protocol)) return { reason: 'not-http' };
  if (!sameSite(u.href, ctx.siteUrl)) return { reason: 'other-site', detail: u.origin };
  if (SKIP_EXT.test(u.pathname)) return { reason: 'skipped-extension' };
  u.hash = '';
  if (ctx.isDisallowed && ctx.isDisallowed(u)) return { reason: 'disallowed-by-robots' };
  const key = pageKey(u.href, ctx);
  const first = ctx.seen.get(key);
  if (first !== undefined) {
    // With query collapsing on, a different query string on a known page is a "variant", not a new page.
    const variant = !ctx.keepQuery && first !== u.href && new URL(first).search !== u.search;
    return { reason: variant ? 'query-variant' : 'already-seen', href: u.href, key, first };
  }
  return { reason: 'queue', href: u.href, key };
}

// --- robots.txt (minimal): Disallow rules for "User-agent: *" only ---
export function parseRobots(text) {
  const disallow = [];
  const sitemaps = [];
  let inStar = false;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const k = m[1].toLowerCase();
    if (k === 'sitemap') sitemaps.push(m[2]);
    else if (k === 'user-agent') inStar = m[2] === '*';
    else if (k === 'disallow' && inStar && m[2]) disallow.push(m[2]);
  }
  const isDisallowed = (u) => {
    const target = u.pathname + u.search;
    return disallow.some((rule) => {
      const re = new RegExp('^' + rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*'));
      return re.test(target);
    });
  };
  return { sitemaps, isDisallowed };
}

// --- sitemaps ---
// Returns { kind: 'index' | 'urlset' | null, locs: [...] }. Refuses anything that is not XML sitemap markup
// (some sites answer /sitemap.xml with a friendly "page not found" web page).
export function parseSitemap(body) {
  const text = String(body);
  const kind = /<sitemapindex[\s>]/i.test(text) ? 'index' : /<urlset[\s>]/i.test(text) ? 'urlset' : null;
  if (!kind) return { kind: null, locs: [] };
  const locs = [...text.matchAll(/<loc>\s*([^<\s][^<]*?)\s*<\/loc>/gi)]
    .map((m) => m[1].replace(/&amp;/g, '&').replace(/&#38;/g, '&'));
  return { kind, locs };
}

// Top-level section of a URL: "/about-us/our-team/" -> "about-us". A one-segment page such as "/faq/" only
// counts as a section if other known pages live under it (like "/about-us/"); otherwise it is a loose page ("").
export function parentSections(urls) {
  const out = new Set();
  for (const u of urls) {
    try { const segs = new URL(u).pathname.split('/').filter(Boolean); if (segs.length > 1) out.add(segs[0]); } catch { /* ignore */ }
  }
  return out;
}

export function sectionOf(url, parents) {
  try {
    const segs = new URL(url).pathname.split('/').filter(Boolean);
    if (segs.length > 1) return segs[0];
    if (segs.length === 1 && parents && parents.has(segs[0])) return segs[0];
  } catch { /* ignore */ }
  return '';
}

// Spread URLs across top-level sections so that a small --max-pages gets a sample of every section
// instead of 30 news posts.
export function roundRobinBySection(urls) {
  const parents = parentSections(urls);
  const groups = new Map();
  for (const u of urls) {
    const seg = sectionOf(u, parents);
    if (!groups.has(seg)) groups.set(seg, []);
    groups.get(seg).push(u);
  }
  const lists = [...groups.values()];
  const out = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i]);
  return out;
}

// --urls file: one URL per line. Blank lines and lines starting with # are ignored.
export function parseUrlList(text) {
  const out = [];
  const seen = new Set();
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    let u;
    try { u = new URL(line); } catch { throw new Error(`Not a valid URL in --urls file: ${line}`); }
    if (!/^https?:$/.test(u.protocol)) throw new Error(`Only http and https URLs are allowed in --urls file: ${line}`);
    u.hash = '';
    if (!seen.has(u.href)) { seen.add(u.href); out.push(u.href); }
  }
  return out;
}
