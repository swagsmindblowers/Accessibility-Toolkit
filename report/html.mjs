// The report an owner opens: one self-contained HTML file (styles and pictures inline).
// It is built to the standard it checks: real headings, a skip link, table headers, dark text on a light page,
// links underlined, and meaning never carried by colour alone.
import { ticketText } from './handoff.mjs';
import { checkSummary } from '../session/store.mjs';
import { CANNOT_TELL } from '../scanners/report.mjs';
import { SEVERITY_ORDER } from '../scanners/triage.mjs';
import { plainFor, topThree } from '../engine/plain.mjs';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PERSONA = {
  blind: 'people who use screen readers',
  'low-vision': 'people with low vision',
  motor: 'people who cannot use a mouse or have limited movement',
  deaf: 'deaf and hard of hearing people',
  cognitive: 'people with learning disabilities, dyslexia or attention difficulties',
  language: 'people reading in a second language',
};
const SEVERITY_WORDS = { Critical: 'Fix first', High: 'Serious', Medium: 'Moderate', Low: 'Minor', Advisory: 'A person needs to decide' };
const METHOD_WORDS = {
  rule: 'Found by a fixed test.',
  heuristic: 'Found by a measurement that can be wrong. Please check it by eye.',
  ai: 'Judged by an AI model. Please check it.',
  'needs-person': 'Only a person can decide this.',
};
const SCOPE_WORDS = {
  'site-wide': 'It shows up on most pages, so it is probably one shared cause such as the header, footer or stylesheet. Fixing it once may clear it everywhere.',
  repeated: 'It shows up on several pages, probably from one template or component.',
  page: 'It shows up on one or two pages.',
};
const CMS_NAMES = { wordpress: 'WordPress', wix: 'Wix', squarespace: 'Squarespace', shopify: 'Shopify' };
const RESULT_WORDS = { worked: 'It worked', 'did-not-work': 'It did not work', 'could-not-do': 'Could not be done' };

const CSS = `
:root{--ink:#1a1a1a;--paper:#ffffff;--soft:#f3f4f6;--line:#767676;--link:#0b3d91;--warn:#fff4d6}
*{box-sizing:border-box}
body{font:1.0625rem/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:var(--paper);margin:0}
.skip{position:absolute;left:-999px;top:0;background:var(--ink);color:#fff;padding:.5rem 1rem}
.skip:focus{left:0;z-index:10}
header,main,footer{max-width:60rem;margin:0 auto;padding:0 1rem}
a{color:var(--link);text-decoration:underline}
a:focus,summary:focus,button:focus{outline:3px solid var(--ink);outline-offset:2px}
h1{font-size:2rem;line-height:1.2;margin:1.5rem 0 .5rem}
h2{font-size:1.5rem;margin:2.5rem 0 .75rem;border-top:2px solid var(--line);padding-top:1rem}
h3{font-size:1.2rem;margin:1.5rem 0 .25rem}
.note{background:var(--warn);border:2px solid var(--ink);padding:.75rem 1rem;margin:1rem 0}
.card{border:2px solid var(--ink);padding:.5rem 1rem 1rem;margin:1rem 0}
.tag{display:inline-block;border:2px solid var(--ink);padding:0 .5rem;font-weight:700;margin-right:.5rem}
table{border-collapse:collapse;width:100%;margin:1rem 0}
th,td{border:1px solid var(--line);padding:.5rem;text-align:left;vertical-align:top;overflow-wrap:anywhere}
a,small,summary,h1,h2,h3,h4{overflow-wrap:anywhere}
th{background:var(--soft)}
code,pre{font:.9rem/1.4 ui-monospace,Consolas,monospace;background:var(--soft);word-break:break-word;white-space:pre-wrap}
img{max-width:100%;height:auto;border:1px solid var(--line)}
figure{margin:1rem 0}
ol{padding-left:1.5rem}
details{margin:.5rem 0}
summary{cursor:pointer;font-weight:600}
@media print{.skip{display:none}details>*{display:block}a{color:inherit}}
`;

function list(items) { return items.length ? `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>` : ''; }

function issueCard(i, cms, level = 3) {
  const p = plainFor(i.key, i.title);
  const who = (i.personas || []).map((x) => PERSONA[x]).filter(Boolean);
  const steps = cms && p.cms && p.cms[cms] ? `<p><strong>On ${CMS_NAMES[cms]}:</strong> ${esc(p.cms[cms])}</p>` : '';
  return `<div class="card"><h${level}><span class="tag">${esc(SEVERITY_WORDS[i.severity] || i.severity)}</span>${esc(p.title)}</h${level}>
${p.what ? `<p>${esc(p.what)}</p>` : ''}
<p><strong>What to do:</strong> ${esc(p.fix)}</p>${steps}
${who.length ? `<p><strong>Who it affects:</strong> ${esc(who.join(', '))}.</p>` : ''}
<p>Found on ${i.pages.size ?? i.pages.length} page${(i.pages.size ?? i.pages.length) === 1 ? '' : 's'}. ${i.scope && i.scope !== 'page' ? esc(SCOPE_WORDS[i.scope]) : ''}
${esc(METHOD_WORDS[i.method] || '')}</p></div>`;
}

// opts: { results, comparison?, session?, shots? (Map page url -> data URI), renders? (Map page url -> [{mode,label,describe,uri}]), maxShots = 40 }
export function renderHtmlReport({ results, comparison = null, session = null, shots = new Map(), renders = new Map(), annotated = new Map(), checkPictures = new Map(), maxShots = 40 }) {
  const { issues, thirdPartyIssues, pages, crawl } = results;
  const hasChecks = !!(session && session.checks && session.checks.length);
  const site = (() => { try { return new URL(results.target).hostname; } catch { return results.target; } })();
  const cms = results.cms;
  const real = issues.filter((i) => !i.advisory);
  const advisory = issues.filter((i) => i.advisory);
  const top = topThree(issues).map((t) => issues.find((i) => i.key === t.key));
  const out = [];
  out.push(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Accessibility check for ${esc(site)}</title><style>${CSS}</style></head><body>
<a class="skip" href="#main">Skip to the report</a>
<header><h1>Accessibility check for ${esc(site)}</h1>
<p>Run ${esc(results.started)}. ${pages.length} page${pages.length === 1 ? '' : 's'} checked${cms ? `. The site looks like it is built on ${esc(CMS_NAMES[cms])}` : ''}.</p>
<p class="note" role="note"><strong>Please read this first.</strong> This is an automated check. It finds some real problems and misses many others. It does not show that the site is accessible or that it meets any standard, and it must not be used to say so.</p>${results.cancelled ? `<p class="note" role="note"><strong>This check was stopped early.</strong> Only ${pages.length} page${pages.length === 1 ? ' was' : 's were'} checked, so the picture below is incomplete.</p>` : ''}</header><main id="main">`);

  out.push(`<h2 id="top">The ${top.length} thing${top.length === 1 ? '' : 's'} that matter most</h2>`);
  out.push(top.length ? `<p>These are chosen by how badly they block people and how much of the site they touch.</p>` : '<p>No serious problems were found by the tests that ran. That does not mean there are none.</p>');
  top.forEach((i) => out.push(issueCard(i, cms, 3)));

  if (comparison) {
    out.push(`<h2 id="changes">What has changed since last time</h2>
<p>Compared on the ${comparison.pagesCompared} page${comparison.pagesCompared === 1 ? '' : 's'} checked both times.</p>
<ul><li><strong>${comparison.fixed}</strong> problem${comparison.fixed === 1 ? '' : 's'} no longer found.</li>
<li><strong>${comparison.new}</strong> new problem${comparison.new === 1 ? '' : 's'}.</li>
<li><strong>${comparison.remaining}</strong> still there.</li></ul>
<p>A problem that is no longer found may still be there if the test did not look at the same part of the page, so please check anything you were told was fixed.</p>`);
  }

  const hist = results.history;
  if (Array.isArray(hist) && hist.length >= 2) {
    out.push(`<h2 id="trend">Your last ${hist.length} checks</h2>
<p>These are counts only, not a score. A check of more pages usually finds more kinds of problem, so compare checks of the same size. A drop in the count does not show that the site is in good shape.</p>
<table><caption>Past checks of this website, oldest first</caption><thead><tr><th scope="col">Date</th><th scope="col">Pages checked</th><th scope="col">Kinds of problem found</th><th scope="col">No longer found</th><th scope="col">New</th></tr></thead><tbody>
${hist.map((h) => `<tr><th scope="row">${esc(h.date || 'unknown')}</th><td>${esc(h.pages)}</td><td>${esc(h.kindsOfProblem)}</td><td>${h.fixed != null ? esc(h.fixed) : 'Not compared'}</td><td>${h.new != null ? esc(h.new) : 'Not compared'}</td></tr>`).join('')}
</tbody></table>`);
  }

  out.push('<h2 id="all">All the problems found, most serious first</h2>');
  for (const sev of SEVERITY_ORDER.filter((s) => s !== 'Advisory')) {
    const g = real.filter((i) => i.severity === sev);
    if (!g.length) continue;
    out.push(`<h3>${esc(SEVERITY_WORDS[sev])} (${g.length})</h3>`);
    g.forEach((i) => out.push(issueCard(i, cms, 4)));
  }
  if (!real.length) out.push('<p>None were found by the tests that ran.</p>');

  const nrTotals = new Map();
  for (const p of pages) for (const n of (p.axe && p.axe.needsReview) || []) { const e = nrTotals.get(n.id) || { help: n.help, nodes: 0, pages: new Set() }; e.nodes += n.nodes; e.pages.add(p.url); nrTotals.set(n.id, e); }
  if (advisory.length || nrTotals.size || (crawl && crawl.failures && crawl.failures.filter((x) => !x.broken).length)) {
    out.push('<h2 id="person">Things a person needs to check</h2><p>The tool cannot decide these. Please look at them yourself.</p>');
    advisory.forEach((i) => out.push(issueCard(i, cms, 3)));
    if (nrTotals.size) {
      const RULE_TYPE = { 'color-contrast': 'contrast', 'link-in-text-block': 'link' };
      const sum = hasChecks ? checkSummary(session) : null;
      out.push(`<h3>Items the automatic test could not decide</h3><ul>${[...nrTotals].sort((a, b) => b[1].nodes - a[1].nodes).map(([id, e]) => {
        const t = RULE_TYPE[id]; const v = sum && t && sum.byType[t];
        const reviewed = v ? v.fine + v.problem + v.unsure : 0;
        return `<li><strong>${esc(plainFor('axe:' + id, e.help).title)}</strong>: ${e.nodes} element${e.nodes === 1 ? '' : 's'} on ${e.pages.size} page${e.pages.size === 1 ? '' : 's'}.${v ? ` A person has looked at ${reviewed} of the ${e.nodes}: ${v.fine} fine, ${v.problem} ${v.problem === 1 ? 'problem' : 'problems'}, ${v.unsure} could not be judged. The other ${Math.max(0, e.nodes - reviewed)} have not been reviewed.` : ''}</li>`; }).join('')}</ul>`);
    }
    for (const f of ((crawl && crawl.failures) || []).filter((x) => !x.broken)) out.push(`<p>Could not check <a href="${esc(f.url)}">${esc(f.url)}</a>: ${esc(f.error)}. If this is a link on your site, it may be broken.</p>`);
  }

  if (thirdPartyIssues.length) {
    out.push(`<h2 id="third">Problems inside content from other companies</h2>
<p>These sit inside things like an embedded map, video player or social feed. You usually cannot change that code. You can choose a different widget, check its settings, tell the supplier, and make sure the same information (such as your address and opening hours) is also on the page as plain text. They still affect real visitors.</p>`);
    thirdPartyIssues.forEach((i) => out.push(issueCard(i, null, 3)));
  }

  if (session && ((session.steps && session.steps.length) || hasChecks)) {
    const done = (session.steps || []).filter((s) => s.result);
    out.push(`<h2 id="confirmed">Confirmed by a person</h2>
<p>These were tried by a person on ${esc(session.date || 'an earlier date')}. This is the only part of the report that records human testing.</p>`);
    if (session.steps && session.steps.length) out.push(`<h3>Steps tried</h3><p>${done.length} of ${session.steps.length} were completed.</p>
<table><caption>Human testing results</caption><thead><tr><th scope="col">Step</th><th scope="col">Result</th><th scope="col">Notes</th></tr></thead><tbody>
${session.steps.map((s) => `<tr><th scope="row">${esc(s.title)}</th><td>${esc(RESULT_WORDS[s.result] || 'Not done yet')}</td><td>${esc(s.notes || '')}</td></tr>`).join('')}
</tbody></table>`);
    if (hasChecks) {
      const sum = checkSummary(session, { seen: session.checksSeen });
      const TYPE_NAMES = { contrast: 'Text that might be hard to read', link: 'Links that might only be told apart by colour', alt: 'Picture descriptions that might not match' };
      const problems = session.checks.filter((c) => c.answer === 'no');
      out.push(`<h3 id="element-checks">Single elements a person looked at</h3>
<p>A person was shown ${sum.total} single element${sum.total === 1 ? '' : 's'} from the checked pages and asked one question about each. <strong>${sum.fine}</strong> ${sum.fine === 1 ? 'was' : 'were'} judged fine, <strong>${sum.problem}</strong> ${sum.problem === 1 ? 'was' : 'were'} judged a problem, <strong>${sum.unsure}</strong> could not be judged, and ${sum.notAnswered} ${sum.notAnswered === 1 ? 'has' : 'have'} not been answered yet.${sum.notAsked ? ` The check saw ${esc(sum.notAsked)} more item${sum.notAsked === 1 ? '' : 's'} that needed a person but did not ask about ${sum.notAsked === 1 ? 'it' : 'them'}, so ${sum.notAsked === 1 ? 'that one has' : 'those have'} not been reviewed.` : ''}</p>
<p>An answer covers only the element the person was shown. It says nothing about similar elements elsewhere, and "fine" is a judgement from a picture, not a measurement.</p>
<table><caption>Answers by kind of question</caption><thead><tr><th scope="col">Kind of question</th><th scope="col">Asked</th><th scope="col">Fine</th><th scope="col">Problem</th><th scope="col">Could not tell</th><th scope="col">Not answered yet</th></tr></thead><tbody>
${Object.entries(sum.byType).map(([t, v]) => `<tr><th scope="row">${esc(TYPE_NAMES[t] || t)}</th><td>${v.total}</td><td>${v.fine}</td><td>${v.problem}</td><td>${v.unsure}</td><td>${v.notAnswered}</td></tr>`).join('')}
</tbody></table>`);
      if (problems.length) {
        out.push(`<h3 id="confirmed-problems">Problems a person confirmed</h3>`);
        problems.forEach((c, n) => {
          const pics = checkPictures.get(c.id) || [];
          const fake = { key: c.issueKey, title: TYPE_NAMES[c.type] || c.type, severity: 'Medium', method: 'needs-person', scope: 'page', pages: c.pages, evidence: [{ url: c.pages[0], selector: c.selector, html: c.html, note: `A person looked at this and answered "no" to: ${c.question}${c.notes ? ` Their note: ${c.notes}` : ''}` }], wcag: [] };
          out.push(`<div class="card"><h4>${esc(TYPE_NAMES[c.type] || c.type)}</h4><p><strong>Question:</strong> ${esc(c.question)}</p><p>Answered: no.${c.notes ? ` Note: ${esc(c.notes)}` : ''}</p><p>Seen on ${c.pages.length} page${c.pages.length === 1 ? '' : 's'}, for example <a href="${esc(c.pages[0])}">${esc(c.pages[0])}</a>. <code>${esc(c.selector)}</code></p>
${pics.map((pc) => `<figure><img src="${pc.uri}" alt="${esc(c.describe)}${pc.label && pc.label !== 'normal' ? ' Shown ' + esc(pc.label) + '.' : ''}"></figure>`).join('')}
<details><summary>Ready to paste into a ticket</summary><pre>${esc(ticketText(fake))}</pre></details></div>`);
        });
      }
    }
  }

  // ---- how the site looks and sounds to different people (reading and sight senses) ----
  const readPages = pages.filter((p) => p.reading && p.reading.lines).slice(0, 5);
  if (readPages.length || renders.size) {
    out.push(`<h2 id="senses">How your site looks and sounds to different people</h2>
<p>These are approximations to help you see what some visitors meet. They are not what real assistive technology does, and they are no substitute for asking people who use it.</p>`);
    if (readPages.length) {
      out.push(`<h3 id="reader">What a screen reader would announce</h3>
<p>A screen reader reads a page aloud from top to bottom. This is Chrome's own picture of the page, in reading order. Real screen readers such as Narrator, NVDA, JAWS and VoiceOver word things a little differently. Look for items marked "(no name)" or "(no description)", and ask whether the headings alone would tell you what the page is about.</p>`);
      for (const p of readPages) {
        const r = p.reading; const st = r.stats || {};
        const shown = r.lines.slice(0, 60);
        out.push(`<details><summary>${esc(p.title || p.url)}: ${esc(r.totalLines)} things announced</summary>
<p>${esc(st.headings ?? 0)} heading${st.headings === 1 ? '' : 's'}, ${esc(st.links ?? 0)} link${st.links === 1 ? '' : 's'}, ${esc(st.buttons ?? 0)} button${st.buttons === 1 ? '' : 's'}, ${esc(st.fields ?? 0)} form field${st.fields === 1 ? '' : 's'}.
${st.unnamedLinks || st.unnamedButtons || st.unnamedFields || st.imagesNoDescription ? `Without a name or description: ${esc(st.unnamedLinks || 0)} link${st.unnamedLinks === 1 ? '' : 's'}, ${esc(st.unnamedButtons || 0)} button${st.unnamedButtons === 1 ? '' : 's'}, ${esc(st.unnamedFields || 0)} field${st.unnamedFields === 1 ? '' : 's'}, ${esc(st.imagesNoDescription || 0)} image${st.imagesNoDescription === 1 ? '' : 's'}.` : 'Every link, button, field and picture on this page has a name.'}</p>
<ol>${shown.map((l) => `<li>${esc(l)}</li>`).join('')}</ol>
${r.lines.length > shown.length ? `<p>Showing the first ${shown.length} of ${esc(r.totalLines)}. The full list is in results.json.</p>` : ''}
${r.headings && r.headings.length ? `<p><strong>Headings, as an outline:</strong></p><ul>${r.headings.slice(0, 40).map((h) => `<li>Level ${esc(h.level)}: ${esc(h.text || '(empty)')}</li>`).join('')}</ul>` : '<p>This page has no headings.</p>'}</details>`);
      }
      if (pages.filter((p) => p.reading && p.reading.lines).length > readPages.length) out.push(`<p>Shown for the first ${readPages.length} pages. All pages are in results.json.</p>`);
    }
    if (renders.size) {
      out.push(`<h3 id="looks">How the page looks to different people</h3>
<p>The top of the page, as it looks in different situations. Look for text you can no longer read, buttons or boxes that disappear, things that overlap, and anything you could only tell apart by colour. The colour blindness pictures are simulations and only approximate what people see.</p>`);
      for (const [url, list] of renders) {
        const pg = pages.find((p) => p.url === url) || { title: url };
        out.push(`<details><summary>${esc(pg.title || url)}</summary>${list.map((m) => `<figure><figcaption><strong>${esc(m.label)}</strong></figcaption><img src="${m.uri}" alt="The top of the page titled ${esc(pg.title || url)}, ${esc(m.describe)}."></figure>`).join('')}</details>`);
      }
      const sampled = pages.filter((p) => p.sight).length;
      if (sampled > renders.size) out.push(`<p>Pictures are shown here for ${renders.size} of the ${sampled} pages that were photographed, to keep this file small. The rest are in the screenshots folder next to this report.</p>`);
    }
  }

  // ---- where the problems are on the page (numbered boxes) and the order Tab visits controls ----
  const annPages = pages.filter((p) => p.sight && p.sight.annotated && (p.sight.annotated.items.length || p.sight.annotated.tab));
  if (annPages.length) {
    out.push(`<h2 id="where">Where the problems are on the page</h2>
<p>For the pages that were looked at more closely, the pictures show numbered boxes around some of the most serious problems, and the lists say what each number is. Only some problems are shown (up to 12 per page), and only the top part of the page is drawn. The full list of problems is further down.</p>`);
    if (annPages.length > annotated.size) out.push(`<p>Pictures are shown here for ${annotated.size} of the ${annPages.length} pages, to keep this file small. The rest are in the screenshots folder next to this report, and every page has its numbered list.</p>`);
    for (const pg of annPages) {
      const a = pg.sight.annotated; const u = annotated.get(pg.url) || {};
      const title = pg.title || pg.url;
      out.push(`<h3>${esc(title)}</h3>`);
      if (a.items.length) {
        if (u.picture) out.push(`<figure><img src="${u.picture}" alt="The top of the page titled ${esc(title)}, with ${a.items.filter((x) => x.inPicture).length} numbered boxes drawn around problems. The list below says what each number is."></figure>`);
        out.push(`<ol class="where">${a.items.map((x) => `<li value="${esc(x.n)}"><strong>${esc(plainFor(x.key, x.title).title)}</strong>. <code>${esc(x.selector)}</code>${!x.found ? ' (could not be found again when the picture was taken)' : !x.inPicture ? ' (lower down the page than the picture shows)' : ''}</li>`).join('')}</ol>`);
      }
      if (a.tab) {
        if (u.tab) out.push(`<figure><figcaption><strong>The order the Tab key visits controls</strong></figcaption><img src="${u.tab}" alt="The top of the page titled ${esc(title)}, with numbered dots joined by a line showing the order the Tab key visits the first ${esc(a.tab.count)} controls. The list below names them."></figure>`);
        out.push(`<details><summary>The first ${esc(a.tab.count)} controls, in Tab order</summary><ol>${a.tab.names.map((n) => `<li>${esc(n || '(no name)')}</li>`).join('')}</ol><p>This order is worked out from the page code (including any tabindex numbers), so it may differ slightly from what a real browser does. Check it by pressing Tab yourself.</p></details>`);
      }
    }
  }

  // ---- how the site sounds and moves (hearing sense and flashing) ----
  const mediaRows = [];
  for (const p of pages) for (const m of (p.hearing && p.hearing.media) || []) mediaRows.push({ p, m, a: ((p.hearing && p.hearing.analysed) || []).find((x) => x.src === m.src) });
  const flashPages = pages.filter((p) => p.hearing && p.hearing.flash);
  const drafts = pages.flatMap((p) => ((p.hearing && p.hearing.analysed) || []).filter((a) => a.draft).map((a) => ({ p, a })));
  if (mediaRows.length || flashPages.length) {
    const yes = (v, other = 'Not known') => (v === true ? 'Yes' : v === false ? 'No' : other);
    const heard = (a) => {
      if (!a) return 'Not listened to';
      if (a.skipped) return `Not listened to: ${a.skipped}`;
      if (a.speech === false) return 'Listened to: no speech found';
      if (a.captions && a.captions.read) return a.captions.missing ? `Listened to: ${Math.round(a.captions.uncoveredShare * 100)}% of the speech has no caption` : a.captions.mismatch ? `Listened to: captions differ from the speech by about ${Math.round(a.captions.difference * 100)}%` : `Listened to: captions agree with the speech (about ${Math.round(a.captions.difference * 100)}% difference)`;
      if (a.captions && !a.captions.read) return `Listened to: ${a.captions.note}`;
      return 'Listened to: speech found';
    };
    out.push(`<h2 id="hearing">How your site sounds and moves</h2>
<p>This looks at audio, video and anything that moves or flashes. Where it listened to a recording, a computer made a guess at the words, so comparing those with the captions is an estimate. It is a way to find videos worth checking, not proof that captions are right or wrong.</p>`);
    if (mediaRows.length) {
      const shown = mediaRows.slice(0, 40);
      out.push(`<h3 id="media">Audio and video found</h3>
<table><caption>Audio and video on the pages checked</caption><thead><tr><th scope="col">Page</th><th scope="col">What it is</th><th scope="col">Captions</th><th scope="col">Written version</th><th scope="col">Starts by itself</th><th scope="col">Checked by listening</th></tr></thead><tbody>
${shown.map(({ p, m, a }) => `<tr><th scope="row"><a href="${esc(p.url)}">${esc(p.title || p.url)}</a></th><td>${esc(m.provider ? m.provider + ' ' : '')}${esc(m.kind)}${m.src ? `<br><small>${esc(String(m.src).split('/').pop().slice(0, 60) || m.src.slice(0, 60))}</small>` : ''}</td><td>${esc(m.kind === 'video' && m.source === 'element' ? yes(m.captions) : 'Not known')}</td><td>${esc(m.kind === 'audio' ? yes(m.transcript, 'No') : 'Not needed for video with captions')}</td><td>${esc(m.autoplay ? 'Yes' : 'No')}</td><td>${esc(heard(a))}</td></tr>`).join('')}
</tbody></table>${mediaRows.length > shown.length ? `<p>Showing ${shown.length} of ${mediaRows.length}. The full list is in results.json.</p>` : ''}
<p>Embedded players such as YouTube and Vimeo are never downloaded or listened to, so their captions show as "Not known". Please check those by watching them.</p>`);
    }
    if (drafts.length) {
      out.push(`<h3 id="drafts">Draft transcripts you can start from</h3>
<p>For recordings the check listened to, a computer made a draft transcript. It will have mistakes, and must be checked against the recording before anyone relies on it. The files are in the "transcripts" folder next to this report.</p>
<ul>${drafts.map(({ p, a }) => `<li>${esc(p.title || p.url)}: <a href="${esc(a.draft.txt)}">text version</a> and <a href="${esc(a.draft.vtt)}">caption file (WebVTT)</a>${a.truncated ? `. Only the first ${Math.round(a.seconds)} seconds were listened to.` : ''}</li>`).join('')}</ul>`);
    }
    if (flashPages.length) {
      const bad = flashPages.filter((p) => p.hearing.flash.flagged), sus = flashPages.filter((p) => p.hearing.flash.suspect), unclear = flashPages.filter((p) => !p.hearing.flash.reliable);
      out.push(`<h3 id="flashing">Flashing</h3>
<p>${flashPages.length} page${flashPages.length === 1 ? ' was' : 's were'} watched for a few seconds for flashing. Flashing more than three times a second can trigger seizures in some people.
${bad.length ? `<strong>${bad.length} page${bad.length === 1 ? '' : 's'} flashed too much.</strong> ` : 'None was found flashing more than three times a second. '}${sus.length ? `${sus.length} changed brightness quickly enough that a person should look. ` : ''}${unclear.length ? `${unclear.length} could not be judged. ` : ''}
This looks at the page about 15 times a second, so the very fastest flashing can be undercounted, and it only sees what happens while it watches.</p>
${[...bad, ...sus.filter((p) => !p.hearing.flash.flagged)].length ? `<ul>${[...bad, ...sus.filter((p) => !p.hearing.flash.flagged)].map((p) => `<li><a href="${esc(p.url)}">${esc(p.title || p.url)}</a>: ${esc(p.hearing.flash.flagged ? `${p.hearing.flash.changesPerSecond} brightness changes in one second` : p.hearing.flash.note)}</li>`).join('')}</ul>` : ''}`);
    }
  }

  // ---- the optional AI check: what was sent, what it cost, and why it stopped ----
  const ai = results.crawl && results.crawl.ai;
  if (ai && ai.state && ai.state !== 'off') {
    out.push(`<h2 id="ai">What the AI check did</h2>`);
    if (ai.state === 'unavailable') out.push(`<p>You asked for the AI check, but it did not run. ${esc(ai.reason || ai.stoppedText || '')}</p>`);
    else {
      const reqs = `It made ${ai.calls} request${ai.calls === 1 ? '' : 's'}${ai.cached ? `, and reused ${ai.cached} earlier answer${ai.cached === 1 ? '' : 's'}` : ''}.`;
      if (ai.where === 'local') out.push(`<p>An AI model (${esc(ai.model)}) running on this computer through Ollama looked at a small sample of pictures and wording. For this step nothing was sent over the internet, and no key or payment was needed. Email addresses and phone numbers were replaced and form boxes were blanked before the model saw anything. ${reqs}</p>`);
      else out.push(`<p>An AI model (${esc(ai.model)}, through ${esc(ai.service || ai.provider)}) looked at a small sample of pictures and wording. Nothing else was sent: no cookies, nothing typed into a form, and email addresses and phone numbers were replaced first. ${reqs} ${ai.costKnown === false ? `The cost was not estimated, because no prices were entered, so only the number of requests (up to ${esc(String(ai.maxCalls))}) limited the check.` : `The cost is an estimate, about ${esc(String(ai.cost))} in the money units of your provider${ai.cap != null ? `, against the limit of ${esc(String(ai.cap))} that you set` : ''}.`}</p>`);
      out.push(`<p>${ai.stoppedBecause ? `<strong>It stopped early:</strong> ${esc(ai.stoppedText || '')} ` : ''}Every AI finding is marked "Judged by an AI model" and is an opinion for a person to confirm. An AI can be wrong in both directions, so a page with no AI findings has not been shown to be fine.</p>`);
    }
  }

  // ---- links that did not work (found while crawling) ----
  const broken = ((crawl && crawl.failures) || []).filter((f) => f.broken);
  if (broken.length) {
    out.push(`<h2 id="broken">Links that did not work</h2>
<p>While looking through your site, these addresses answered with an error. If a link on your site points to one of them, visitors will land on an error page. Some may be pages that are only blocked for automated visitors, so please try each one in your browser.</p>
<table><caption>Addresses that returned an error</caption><thead><tr><th scope="col">Address</th><th scope="col">What happened</th><th scope="col">Linked from</th></tr></thead><tbody>
${broken.slice(0, 50).map((f) => `<tr><th scope="row"><a href="${esc(f.url)}">${esc(f.url)}</a></th><td>${esc(f.error)}</td><td>${f.linkedFrom ? `<a href="${esc(f.linkedFrom)}">${esc(f.linkedFrom)}</a>` : 'Not known'}</td></tr>`).join('')}
</tbody></table>${broken.length > 50 ? `<p>Showing 50 of ${broken.length}. The rest are in results.json.</p>` : ''}`);
  }

  out.push(`<h2 id="pages">Pages checked</h2><table><caption>Every page the tool checked</caption><thead><tr><th scope="col">Page</th><th scope="col">Problems</th><th scope="col">Reading level of main text</th></tr></thead><tbody>`);
  for (const p of pages) {
    const r = p.meta && p.meta.readability;
    const rl = !r ? 'Not available' : r.scored ? `School grade about ${esc(r.grade)} (${r.words} words). A rough guide only.` : r.reason === 'list-like' ? `Not scored (${r.words} words, mostly a list)` : `Not scored (${r.words} words, too few to mean anything)`;
    out.push(`<tr><th scope="row"><a href="${esc(p.url)}">${esc(p.title || p.url)}</a><br><small>${esc(p.url)}</small></th><td>${p.axe.violations.length + p.custom.length}</td><td>${rl}</td></tr>`);
  }
  out.push('</tbody></table>');
  const withShots = pages.filter((p) => shots.has(p.url)).slice(0, maxShots);
  if (withShots.length) {
    out.push('<h3>What the checker saw</h3>');
    for (const p of withShots) out.push(`<details><summary>${esc(p.title || p.url)}</summary><img src="${shots.get(p.url)}" alt="Screenshot of the top of the page titled ${esc(p.title || p.url)}, as it looked to the checker."></details>`);
    if (pages.length > withShots.length) out.push(`<p>Pictures are included for ${withShots.length} of ${pages.length} pages to keep this file small.</p>`);
  }

  out.push('<h2 id="dev">Technical details for your developer</h2><p>You do not need to read this part. Send it to whoever looks after your website.</p>');
  for (const i of [...real, ...advisory, ...thirdPartyIssues]) {
    if (!i.evidence || !i.evidence.length) continue;
    out.push(`<details><summary>${esc(plainFor(i.key, i.title).title)} (${esc(i.key)})</summary>${list(i.evidence.map((e) => `<a href="${esc(e.url)}">${esc(e.url)}</a><br>Selector: <code>${esc(e.selector)}</code><br>HTML: <code>${esc(e.html)}</code>${e.note ? `<br>${esc(e.note)}` : ''}`))}<p><strong>Ready to paste into a ticket:</strong></p><pre>${esc(ticketText(i))}</pre></details>`);
  }

  out.push(`<h2 id="cannot">What this cannot tell you</h2>${list(CANNOT_TELL.map(esc))}
<p>Please do a human check before publishing any accessibility statement, and ask people who use assistive technology to try your key pages.</p></main>
<footer><p>Made by a11y-toolkit. This report is a starting point, not a certificate.</p></footer></body></html>`);
  return out.join('\n');
}
