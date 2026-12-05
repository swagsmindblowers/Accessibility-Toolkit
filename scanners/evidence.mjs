// Helpers that run inside the page, so every finding can name the element it is about.
// They are passed to page.evaluate as source text (see inPage below), so this function must stay
// self-contained: no imports, no references to anything outside it.

export const MAX_EVIDENCE = 5;

// Containers whose contents come from someone else's code (maps, embedded players, social widgets).
export const THIRD_PARTY_SELECTOR =
  '.gm-style, .gmnoprint, iframe, embed, object, .twitter-tweet, .twitter-timeline, .fb-page, .fb-post, .fb_iframe_widget, [id^="google_ads"], .g-recaptcha, .grecaptcha-badge';

function makeHelpers(site, thirdPartySelector, maxSnippet) {
  const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/[^a-zA-Z0-9_-]/g, '\\$&'));
  const unique = (sel, el) => {
    try { const all = document.querySelectorAll(sel); return all.length === 1 && all[0] === el; } catch { return false; }
  };
  const segment = (e) => {
    let s = e.tagName.toLowerCase();
    s += [...e.classList].slice(0, 2).map((c) => '.' + esc(c)).join('');
    const p = e.parentElement;
    if (p) {
      const same = [...p.children].filter((c) => c.tagName === e.tagName);
      if (same.length > 1) s += `:nth-of-type(${same.indexOf(e) + 1})`;
    }
    return s;
  };
  // Shortest CSS selector that matches only this element.
  const cssPath = (el) => {
    if (!(el instanceof Element)) return '';
    const parts = [];
    for (let cur = el; cur && cur !== document.documentElement; cur = cur.parentElement) {
      if (cur.id && unique('#' + esc(cur.id), cur)) { parts.unshift('#' + esc(cur.id)); break; }
      parts.unshift(segment(cur));
      const sel = parts.join(' > ');
      if (unique(sel, el)) return sel;
    }
    return parts.join(' > ');
  };
  const snippet = (el) => {
    const h = (el.outerHTML || '').replace(/\s+/g, ' ').trim();
    return h.length > maxSnippet ? h.slice(0, maxSnippet) + '...' : h;
  };
  const siteOf = (u) => {
    try { const x = new URL(u, location.href); return x.hostname.replace(/^www\./i, '').toLowerCase() + (x.port ? ':' + x.port : ''); }
    catch { return ''; }
  };
  const frameIsThirdParty = (f) => {
    const src = f.getAttribute('src');
    if (!src || /^(about:|javascript:)/i.test(src)) return false;
    return siteOf(src) !== site;
  };
  const isThirdParty = (el) => {
    const hit = el.closest(thirdPartySelector);
    if (!hit) return false;
    // The <iframe>/<embed>/<object> tag itself is the site's own markup (e.g. its title); only its contents are not.
    if (hit === el && /^(IFRAME|EMBED|OBJECT)$/.test(el.tagName)) return false;
    if (hit.tagName === 'IFRAME') return frameIsThirdParty(hit);
    return true;
  };
  const describe = (el) => ({ selector: cssPath(el), html: snippet(el), thirdParty: isThirdParty(el) });
  return { cssPath, snippet, isThirdParty, frameIsThirdParty, describe };
}

// Source text of the helpers factory. Inside a page.evaluate callback, rebuild them with:
//   const H = new Function('return (' + a.src + ')')()(a.site, a.tp, a.maxSnippet);
export const HELPERS_SRC = makeHelpers.toString();
export const inPageArgs = (site) => ({ src: HELPERS_SRC, site, tp: THIRD_PARTY_SELECTOR, maxSnippet: 200 });
