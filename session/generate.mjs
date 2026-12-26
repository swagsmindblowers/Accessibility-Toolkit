// Builds the guided human-testing session from an audit's results.
// Everything a machine cannot judge becomes a step a person can follow: what to open, what to do, what to look for.
// Windows first: Narrator (built in) and NVDA (free). Steps for VoiceOver and TalkBack come in a later version.
//
// A step: { id, group, title, page, instructions: [string], relatesTo: [issue keys], result: null, notes: '', photo: null }
// result is later set to 'worked' | 'did-not-work' | 'could-not-do'.

const JOURNEYS = [
  { goal: 'contact the organisation', re: /contact|get in touch|enquir/i },
  { goal: 'get help or advice', re: /get help|advice|referral|refer|apply|assess/i },
  { goal: 'donate or support', re: /donat|support us|give|fundrais/i },
  { goal: 'volunteer or join', re: /volunteer|join|member|work with us|vacanc|job/i },
];

const SR_START = 'Windows has a free screen reader called Narrator. Press the Windows key, Ctrl and Enter together to turn it on, and the same keys again to turn it off. NVDA (free from nvaccess.org) is another good choice.';
const CAUTION = 'Do not send a real enquiry on the live site. If you must send one, use test details and tell your team first.';

// "Our Impact | Derbyshire Law Centre®" -> "Our Impact"
const name = (p) => {
  const t = String(p.title || '').split(/\s[|\u2013-]\s/)[0].trim();
  return t || (() => { try { return new URL(p.url).pathname; } catch { return p.url; } })();
};
const FORMISH = /form|contact|enquir|subscribe|apply|referral|donat|register/i;
const pagesWith = (results, id) => results.pages.filter((p) => p.custom.some((f) => f.id === id) || p.axe.violations.some((v) => v.id === id));

export function generateSession(results, { now = new Date() } = {}) {
  const steps = [];
  const add = (s) => steps.push({ page: null, relatesTo: [], result: null, notes: '', photo: null, ...s, id: `${s.group}-${steps.length + 1}` });
  const home = results.pages[0] ? results.pages[0].url : results.target;
  const site = (() => { try { return new URL(results.target).hostname; } catch { return results.target; } })();

  // 1. keyboard
  add({ group: 'keyboard', title: 'Use the home page with only the keyboard', page: home,
    relatesTo: ['custom:no-focus-indicator', 'custom:no-skip-link', 'custom:keyboard-trap', 'custom:tab-order-jump'],
    instructions: [
      'Put the mouse out of reach. Open the page and press the Tab key repeatedly.',
      'Can you always see where you are on the page? Does the order make sense?',
      'Press Tab once right after the page loads. Does a "Skip to main content" link appear?',
      'Can you open and close every menu and pop-up, including any cookie banner, using only the keyboard?',
      'Can you always get out again? Say "could not do" if you ever got stuck.' ] });

  // 2. screen reader
  add({ group: 'screen-reader', title: 'Listen to the home page with a screen reader', page: home,
    relatesTo: ['axe:image-alt', 'axe:heading-order', 'axe:link-name', 'custom:link-purpose-duplicate', 'custom:reading-order-mismatch', 'custom:poor-alt-text'],
    instructions: [
      SR_START,
      'Close your eyes or turn the screen off, then listen to the home page for two minutes.',
      'Do the headings give you a good picture of what is on the page? Do pictures that matter have a useful description?',
      'Do the links make sense on their own? (A list of "Read more" is a fail.)',
      'Steps for VoiceOver (Mac and iPhone) and TalkBack (Android) will be added in a later version.' ] });

  // 2b. listen to the pages in this app (only when the audit captured screen reader transcripts)
  if (results.pages.some((p) => p.reading && p.reading.lines && p.reading.lines.length)) {
    add({ group: 'screen-reader', title: 'Compare what this app reads aloud with a real screen reader', page: home,
      relatesTo: ['custom:poor-alt-text', 'custom:text-in-image-not-in-alt', 'custom:label-in-name', 'custom:link-purpose-duplicate'],
      instructions: [
        'In this app, choose "Hear a page read aloud" and listen to your home page. The voice reads it the way a screen reader might.',
        'Now open the same page and listen to it with Narrator or NVDA. Does the real screen reader say the same things? Where does it say more, or less?',
        'Listen for "button, (no name)", "image, (no description)", and links that all say the same thing. Would a visitor know what to do?',
        'This app only approximates a screen reader. What you hear from the real one is the one that counts.'] });
  }

  // 3. key journeys found on this site
  const used = new Set();
  for (const j of JOURNEYS) {
    const page = results.pages.find((p) => !used.has(p.url) && (j.re.test(p.title || '') || j.re.test(new URL(p.url).pathname)));
    if (!page || used.size >= 3) continue;
    used.add(page.url);
    add({ group: 'journey', title: `Try to ${j.goal} using only a screen reader`, page: page.url,
      relatesTo: ['axe:label', 'axe:select-name', 'custom:placeholder-only-label'],
      instructions: [`Start at ${name(page)}.`, SR_START, `Imagine you are a visitor who wants to ${j.goal}. Can you do it without seeing the screen?`,
        'If there is a form: are the boxes announced with their names? If you make a mistake, is the error read out in words you understand?', CAUTION] });
  }

  // 4. zoom, contrast
  // A page with a form problem. Prefer one that looks like a real form over, say, an internal map page.
  const formCandidates = [...pagesWith(results, 'label'), ...pagesWith(results, 'placeholder-only-label'), ...pagesWith(results, 'select-name')];
  const pathOf = (p) => { try { return new URL(p.url).pathname; } catch { return p.url; } };
  const formPage = formCandidates.find((p) => FORMISH.test(pathOf(p)) || FORMISH.test(p.title || '')) || formCandidates[0];
  add({ group: 'low-vision', title: 'Zoom in to 200% and 400%', page: home, relatesTo: ['custom:reflow-320', 'custom:text-spacing-clipping'],
    instructions: ['Hold Ctrl and press the plus key until the browser says 200%. Is anything lost, cut off or overlapping?',
      'Keep going to 400%. Can you still read normal text without scrolling sideways?',
      formPage ? `Do the same on ${name(formPage)}.` : 'Do the same on a page with a form.'] });
  add({ group: 'low-vision', title: 'Turn on Windows High Contrast', page: home, relatesTo: ['axe:color-contrast', 'custom:contrast-over-image', 'custom:input-boundary-contrast'],
    instructions: ['Press the left Alt key, left Shift key and Print Screen together, then choose Yes. Press the same keys to turn it off.',
      'Can you still see every button, link, picture that carries meaning, and the edge of every form box?'] });
  if (results.pages.some((p) => p.sight)) {
    const shot = results.pages.find((p) => p.sight);
    add({ group: 'low-vision', title: 'Look at the grey and colour blind pictures in the report', page: shot.url,
      relatesTo: ['custom:contrast-over-image', 'axe:color-contrast', 'axe:link-in-text-block'],
      instructions: [
        'Open the report and find "How the page looks to different people". Look at the greyscale picture first.',
        'Can you still tell apart anything that was only different by colour: a link from the text around it, an error from a success message, a selected item from the others?',
        'Then look at the two colour blindness pictures. They are simulations, so they only approximate what people see. Ask someone who is colour blind to look at the real page if you can.',
        'Look at the "Windows High Contrast" picture. Are buttons and form boxes still easy to find?'] });
  }
  add({ group: 'low-vision', title: 'Look at the site on a phone', page: home, relatesTo: ['custom:reflow-320', 'custom:target-size-small'],
    instructions: ['Open the home page on a phone and turn the phone sideways and back.',
      'Can you tap the menu, links and buttons without hitting the wrong one? Does it ever scroll sideways?'] });

  // 5. captions and audio
  // pages where listening found a caption problem come first, then the older findings
  const media = [...new Map([...pagesWith(results, 'captions-mismatch'), ...pagesWith(results, 'captions-missing-parts'), ...pagesWith(results, 'video-no-captions-track'), ...pagesWith(results, 'embedded-media-captions'), ...pagesWith(results, 'audio-autoplay'), ...pagesWith(results, 'autoplay-motion'), ...pagesWith(results, 'audio-no-transcript')].map((p) => [p.url, p])).values()].slice(0, 5);
  for (const p of media) {
    const rec = ((p.hearing && p.hearing.analysed) || []).find((a) => a && !a.skipped);
    const extra = [];
    if (rec && rec.draft) extra.push(`The computer listened to this recording and made a draft transcript. It is in the "transcripts" folder in your results (${rec.draft.txt}). Use it to help you check the captions, but it has mistakes of its own.`);
    if (rec && rec.captions && rec.captions.read) {
      if (rec.captions.missing) extra.push(`The computer thinks about ${Math.round(rec.captions.uncoveredShare * 100)} percent of the speech has no caption. Look for stretches where people talk and no caption appears.`);
      else if (rec.captions.mismatch) extra.push(`The computer thinks the captions differ from the speech by about ${Math.round(rec.captions.difference * 100)} percent. Check whether the captions say what is spoken.`);
      else extra.push('The computer thinks the captions broadly agree with the speech. Please still check names, numbers and anything important.');
    }
    add({ group: 'media', title: `Check the captions on ${name(p)}`, page: p.url,
      relatesTo: ['custom:video-no-captions-track', 'custom:embedded-media-captions', 'custom:audio-autoplay', 'custom:autoplay-motion', 'custom:audio-no-transcript', 'custom:captions-mismatch', 'custom:captions-missing-parts'],
      instructions: ['Play each video with the sound off and the captions on.', 'Are the captions there, accurate, and in time? Are names and numbers right?',
        'Is there a text version (transcript) for anything that is only audio?', 'Does anything start playing by itself?', ...extra] });
  }

  // 5b. audio description (only when the audit found videos that may need it)
  const described = pagesWith(results, 'audio-description-check')[0];
  if (described) {
    add({ group: 'media', title: `Watch a video with your eyes closed on ${name(described)}`, page: described.url, relatesTo: ['custom:audio-description-check'],
      instructions: ['Play the video and listen without looking. Can you follow what is happening?', 'Is anything important only shown, such as text on screen, who is speaking, or what people are doing?',
        'If you lost important information, the video needs audio description: a spoken description of what is shown, or a second version that has one.',
        'The computer cannot tell whether a video needs this. Only a person can decide.'] });
  }

  // 5d. things an AI model flagged. They are opinions, so each is a step for a person to confirm or dismiss.
  const aiFlagged = results.pages.map((p) => ({ p, f: p.custom.filter((x) => x.id && x.id.startsWith('ai-')) })).filter((x) => x.f.length).slice(0, 4);
  for (const { p, f } of aiFlagged) {
    const what = f.map((x) => x.title.toLowerCase()).join('; ');
    add({ group: 'ai-confirm', title: `Confirm what an AI flagged on ${name(p)}`, page: p.url, relatesTo: f.map((x) => 'custom:' + x.id),
      instructions: ['An AI model gave an opinion on this page: ' + what + '. It can be wrong.',
        'Open the page and look at each item in the report under "What the AI check did". Do you agree with it?',
        'Say "it worked" if the page is fine, "it did not work" if you agree there is a problem, and add a note either way.'] });
  }

  // 5c. flashing (only when the audit found, or could not rule out, flashing)
  const flashy = results.pages.filter((p) => p.hearing && p.hearing.flash && (p.hearing.flash.flagged || p.hearing.flash.suspect)).slice(0, 3);
  for (const p of flashy) {
    add({ group: 'media', title: `Look at ${name(p)} for flashing`, page: p.url, relatesTo: ['custom:flashing-content', 'custom:flash-check-unclear'],
      instructions: ['Please do not do this step if you, or anyone near you, can be affected by flashing lights. Ask someone else to look at the page instead.',
        'Open the page and watch for a few seconds. Does anything flash on and off quickly, such as a banner, an animation or a video?',
        'Flashing more than three times a second over a large part of the screen is a serious problem. Note what flashes and where.',
        p.hearing.flash.flagged ? `The computer thought it saw about ${p.hearing.flash.changesPerSecond} brightness changes in one second. It is an approximation, so please confirm.` : 'The computer saw quick changes in brightness but could not be sure. Please look.'] });
  }

  // 6. PDFs
  const pdfPages = pagesWith(results, 'pdf-links').slice(0, 5);
  for (const p of pdfPages) {
    add({ group: 'documents', title: `Open the PDFs linked from ${name(p)}`, page: p.url, relatesTo: ['custom:pdf-links'],
      instructions: ['Open the first PDF. Can you select and copy the text? (If not, it is probably a picture of text.)',
        'Turn on a screen reader and listen to the first page. Does it read in a sensible order, with headings?',
        'Where possible, ask whether the same information could be on a web page instead.'] });
  }

  // 7. forms
  if (formPage) {
    add({ group: 'forms', title: `Test the form on ${name(formPage)}`, page: formPage.url,
      relatesTo: ['axe:label', 'axe:select-name', 'custom:placeholder-only-label'],
      instructions: ['Fill in the form on purpose with mistakes (leave a required box empty, type a wrong email).',
        'Are the errors clear, in plain words, and next to the right box? Are you told what to do about them?',
        'Is there any time limit? Is it explained?', CAUTION] });
  }

  // 8. plain language
  const wordy = results.pages.filter((p) => p.meta.readability && p.meta.readability.scored)
    .sort((a, b) => b.meta.readability.grade - a.meta.readability.grade).slice(0, 2);
  for (const p of wordy) {
    add({ group: 'plain-language', title: `Ask someone to read ${name(p)}`, page: p.url, relatesTo: ['custom:reading-level'],
      instructions: ['Ask someone who does not know your work to read the page and tell you in their own words what it says.',
        'Where do they stop, re-read or ask what a word means? Write those places down.'] });
  }

  // 9. lived experience
  add({ group: 'lived-experience', title: 'Ask disabled people to try your most important journey', page: null, relatesTo: [],
    instructions: ['Choose the one thing visitors most need to do on your site, such as getting advice or donating.',
      'Ask at least two people who use assistive technology every day to try it while you watch quietly. Pay them for their time.',
      'Write down where they got stuck. Do not help until they ask. Their experience matters more than any tool.'] });

  // single-element questions captured during the audit (empty for older results)
  const checks = (results.checks || []).filter((c) => c.files && c.files.length).map((c) => ({
    id: c.id, type: c.type, question: c.question, describe: c.describe, issueKey: c.issueKey, selector: c.selector, html: c.html, text: c.text || '',
    ...(c.alt != null ? { alt: c.alt } : {}), pages: c.pages, files: c.files, answer: null, notes: '',
  }));
  return { version: 2, site, date: now.toISOString().slice(0, 10), steps, checks, checksSeen: results.crawl && results.crawl.checks ? results.crawl.checks.candidates : null };
}
