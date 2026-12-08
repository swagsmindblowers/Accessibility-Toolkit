// Plain-English layer: turns rule ids into words a website owner can act on, picks the top three things
// to fix, detects the website platform, and compares two runs.
//
// Wording rules: no jargon, no em dashes, never say a site "is accessible" or "complies". Platform steps say
// "look for" where the exact menu label differs between versions, rather than inventing a path.
import { pageKey } from '../scanners/crawl.mjs';
import { PLAIN_AXE } from './plain-axe.mjs';

// boost is an editorial judgement of how badly a problem blocks people, used only to order the top three.
// 1 = normal, above 1 = blocks people more than its severity label suggests, below 1 = usually minor.
const E = (title, what, fix, extra = {}) => ({ title, what, fix, boost: 1, ...extra });

export const PLAIN = {
  // ---- things people see (images, colour, text) ----
  'axe:image-alt': E('Pictures with no text description',
    'Some pictures have no description, so people using a screen reader (software that reads the page aloud) are told nothing about them.',
    'Give every meaningful picture a short description of what it shows. Decorative pictures should be marked as decorative.',
    { boost: 1.2, cms: {
      wordpress: 'Go to Media, open the picture and fill in the "Alternative Text" box. In the page editor, click the picture and use the same box in the right-hand panel.',
      wix: 'Click the picture in the editor, choose Settings, and write a description in the box about what the picture shows.',
      squarespace: 'Edit the image block and look for the alt text or image description field.' } }),
  'axe:color-contrast': E('Text that is hard to read against its background',
    'Some text is too pale against its background. People with low vision, or anyone in bright light, struggle to read it.',
    'Make the text darker or the background lighter. A contrast checker will tell you the ratio. Normal text needs at least 4.5 to 1.',
    { cms: { wordpress: 'Change the colour in your theme settings (Appearance, then Customize) or the block settings for that text.',
      wix: 'Select the text and change its colour in the text settings.', squarespace: 'Look in Design, then Site Styles, for colours and fonts.' } }),
  'axe:link-in-text-block': E('Links that can only be told apart by colour',
    'Some links sit inside a sentence and look different only by colour. People who cannot tell the colours apart will not see them.',
    'Underline links inside text, or make them bold, so they do not rely on colour alone.',
    { boost: 0.5 }),
  'axe:empty-heading': E('Empty headings',
    'There are headings with no words in them. Screen reader users hear "heading" and then nothing.',
    'Delete the empty heading, or type the heading text into it.', { boost: 0.7 }),
  'axe:heading-order': E('Headings that skip a level',
    'Headings jump, for example from a main heading straight to a small one. People who move around by headings get a confusing outline.',
    'Use headings in order (large, then the next size down) based on structure, not on how big you want the text to look.',
    { boost: 0.6 }),
  'axe:page-has-heading-one': E('Page has no main heading',
    'The page has no top-level heading, so there is no clear statement of what the page is about.',
    'Give each page one main heading that says what the page is about.', { boost: 0.7 }),
  'axe:document-title': E('Page has no title',
    'The page has no title. The title is what appears on the browser tab and what screen readers read first.',
    'Give every page a short, different title that says what it is about.', { boost: 1.1 }),
  'axe:html-has-lang': E('Page language is not set',
    'The page does not say what language it is written in, so screen readers may read it in the wrong accent.',
    'Set the site language in your platform settings.', { boost: 1.1 }),
  // ---- forms, buttons and links ----
  'axe:label': E('Form boxes with no label',
    'Some form boxes have no label. People using a screen reader or voice control cannot tell what to type there.',
    'Give every box a visible label that stays on screen, such as "Email address".',
    { boost: 1.2, cms: { wordpress: 'In your form plugin, open the field and fill in its label. Avoid hiding labels.',
      wix: 'Open the form, select the field and fill in its label.', squarespace: 'Edit the form block and fill in each field label.' } }),
  'axe:select-name': E('Drop-down lists with no label',
    'A drop-down list has no label, so people using a screen reader or voice control cannot tell what it is for.',
    'Add a visible label next to the drop-down list, for example "Where are you travelling from?".', { boost: 1.2 }),
  'axe:button-name': E('Buttons with no name',
    'Some buttons have no words or hidden name, so people using a screen reader hear only "button".',
    'Give every button text, or a name that says what it does, such as "Close" or "Search".', { boost: 1.2 }),
  'axe:link-name': E('Links with no name',
    'Some links contain only a picture with no description, so people using a screen reader hear only "link".',
    'Give each link words, or give its picture a description that says where the link goes.', { boost: 1.2 }),
  'axe:frame-title': E('Embedded boxes with no title',
    'An embedded box, such as a video player, has no title, so screen reader users do not know what it holds.',
    'Add a title to each embedded video, map or form, for example "Video: how to apply for advice".',
    { cms: { wordpress: 'If you use an embed block or plugin, look for a title setting. Otherwise ask your developer to add a title to the embed code.' } }),
  'axe:frame-title-unique': E('Embedded boxes sharing the same title', 'Two embedded boxes have the same title, so they cannot be told apart.', 'Give each embedded box its own title.'),
  'axe:aria-hidden-focus': E('Hidden items that can still be reached with the keyboard',
    'Something is hidden from screen readers but keyboard users can still land on it, so they get lost.',
    'This is usually a slideshow or pop-up. Ask your developer or the slideshow supplier to fix it, or choose a different one.', { boost: 1.1 }),
  'axe:aria-command-name': E('Buttons or links with no name', 'Some controls have no name for assistive software.', 'Ask whoever supplies this part of the page to add names.'),
  'axe:aria-dialog-name': E('Pop-up boxes with no name', 'A pop-up has no name, so screen readers cannot say what it is.', 'Ask whoever supplies this part of the page to name it.'),
  'axe:aria-allowed-attr': E('Technical markup used wrongly', 'Some code meant for assistive software is used wrongly, which can give confusing results.', 'Ask whoever supplies this part of the page to fix the markup.', { boost: 0.5 }),
  'axe:aria-prohibited-attr': E('Technical markup used wrongly', 'Some code meant for assistive software is used where it is not allowed.', 'Ask whoever supplies this part of the page to fix the markup.', { boost: 0.5 }),
  // ---- page structure ----
  'axe:region': E('Some content is not inside a page section',
    'Some content sits outside the main areas of the page (header, navigation, main, footer), which makes jumping around by section harder.',
    'Ask your developer to put all content inside labelled page sections. This is usually one change to the page template.', { boost: 0.4 }),
  'axe:landmark-one-main': E('Page has no main area', 'The page does not mark which part is the main content.', 'Ask your developer to mark the main content area.', { boost: 0.5 }),
  'axe:landmark-unique': E('Two page sections have the same name', 'Two sections, such as two navigation menus, cannot be told apart.', 'Give each a different name, for example "Main menu" and "Breadcrumb".', { boost: 0.5 }),
  'axe:bypass': E('No way to skip past the menu', 'Keyboard users must tab through every menu link on each page.', 'Add a "Skip to main content" link as the first thing on the page.'),
  'axe:duplicate-id': E('Repeated technical names', 'Parts of the page share a technical name, which can break labels.', 'Ask your developer to make each name unique.', { boost: 0.5 }),
  'axe:list': E('Lists built wrongly', 'A list is not built as a real list, so assistive software cannot count its items.', 'Use the list button in your editor.'),
  'axe:listitem': E('List items outside a list', 'An item is marked as a list item but is not inside a list.', 'Use the list button in your editor.'),
  'axe:tabindex': E('Keyboard order forced by hand', 'Some items force the keyboard order, which usually makes it confusing.', 'Ask your developer to remove the forced order.'),
  'axe:target-size': E('Buttons and links too small to tap', 'Some tap targets are very small, which is hard for people with tremors or large fingers.', 'Make links and buttons larger or give them more space around them.'),
  'axe:meta-viewport': E('Zooming is blocked', 'The page stops people from zooming in, which people with low vision rely on.', 'Ask your developer to allow zooming.', { boost: 1.2 }),
  'axe:video-caption': E('Video with no captions', 'A video has no captions, so deaf and hard of hearing people cannot follow it.', 'Add accurate captions to every video that has speech.', { boost: 1.3 }),
  'axe:audio-caption': E('Audio with no transcript', 'Audio has no text version.', 'Add a transcript next to every audio clip.', { boost: 1.3 }),
  'axe:autocomplete-valid': E('Form hints set up wrongly', 'A form box has the wrong autofill hint.', 'Ask your developer to correct it.', { boost: 0.5 }),
  'axe:scrollable-region-focusable': E('Scrolling areas the keyboard cannot reach', 'An area that scrolls cannot be scrolled with the keyboard.', 'Ask your developer to make it keyboard friendly.'),
  // ---- our own checks ----
  'custom:no-focus-indicator': E('You cannot see where the keyboard is',
    'When someone moves through the page with the Tab key, nothing on the screen shows which link or button they are on. People who cannot use a mouse are working blind.',
    'Show a clear outline or highlight on whatever has the keyboard focus. This is often one small change in the site stylesheet, so ask your developer to look for "outline: none".',
    { boost: 1.3 }),
  'custom:no-skip-link': E('No "skip to main content" link',
    'Keyboard and screen reader users have to go through the whole menu on every page before they reach the content.',
    'Add a link at the very top of each page that says "Skip to main content" and shows when it gets keyboard focus.',
    { cms: { wordpress: 'Many themes include one. Check your theme settings, or ask your developer to add it.' } }),
  'custom:keyboard-trap': E('Keyboard can get stuck', 'Someone using only the keyboard may not be able to leave part of the page.', 'Make sure Tab and Escape always let people move on.', { boost: 1.5 }),
  'custom:reflow-320': E('Page scrolls sideways on a small screen',
    'When zoomed in a lot, or on a small phone, part of the page pushes off the edge, so people must scroll sideways to read.',
    'Ask your developer to let the content wrap to the screen width. Check forms and embedded boxes first.', { boost: 1.1 }),
  'custom:text-spacing-clipping': E('Text gets cut off when spacing is increased',
    'Some people increase letter and line spacing so text is easier to read. Here some text then gets cut off.',
    'Ask your developer to let boxes grow with their text, instead of a fixed height.', { boost: 0.8 }),
  'custom:generic-link-text': E('Links that say "read more" or "click here"',
    'People who move through a list of links hear many identical "Read more" with no clue where each goes.',
    'Make link text say where it goes, for example "Read more about our housing advice".', { boost: 0.9 }),
  'custom:placeholder-only-label': E('Form boxes labelled only by faint hint text',
    'The only label is hint text that vanishes when typing, and it is often too pale to read.', 'Add a visible label above each box.', { boost: 1.1 }),
  'custom:video-no-captions-track': E('Video with no captions file', 'No captions were found for a video. Burned-in captions would not be detected, so check by watching.', 'Add accurate captions.', { boost: 1.3 }),
  'custom:autoplay-media': E('Sound or video that starts by itself', 'Moving media starts without being asked, which is hard for many people.', 'Turn autoplay off, or give a clear pause button.', { boost: 1.1 }),
  'custom:no-reduced-motion': E('Moving parts ignore the "reduce motion" setting', 'Some people feel unwell from movement and ask their device to reduce it.', 'Ask your developer to respect that setting.', { boost: 0.6 }),
  'custom:link-purpose-duplicate': E('Different links with the same name',
    'Several links have exactly the same words but go to different places. Someone listening to a list of the links on the page cannot tell them apart.',
    'Give each link its own words, for example "Housing advice" and "Housing repairs". Where the same words are right, make sure the text around the link says which is which.',
    { boost: 0.9 }),
  'custom:label-in-name': E('Buttons that voice control cannot find',
    'Some buttons or links are shown with one word on screen but have a different hidden name. People who use voice control say what they see, for example "click Search", and nothing happens.',
    'Make the hidden name start with, or include, the words shown on screen. If you are not sure how, ask your developer to check the "aria-label" on these items.',
    { boost: 1.1 }),
  'custom:reading-order-mismatch': E('Order on screen is not the order it is read in',
    'The design shows things in a different order from the order they are written in the page. Screen reader users and keyboard users follow the written order, so the page can make less sense to them.',
    'Ask your developer to put the content in the order it should be read, and to avoid using layout tricks to change the order on screen.',
    { boost: 0.9 }),
  'custom:tab-order-jump': E('Keyboard focus keeps jumping back up the page',
    'When someone presses the Tab key, the highlight jumps up and down the page instead of moving steadily forward, which is disorienting.',
    'Remove any "tabindex" numbers above 0 and let the order follow the page. Ask your developer to look for them.',
    { boost: 0.9 }),
  'custom:contrast-over-image': E('Text on pictures or gradients that is hard to read',
    'Some text sits on a photograph or a colour gradient, and in the hardest part of the picture it is too faint to read comfortably. People with low vision, or anyone in bright light, struggle with it.',
    'Put the text on a solid panel, darken or lighten the picture behind it, or move the text to a plainer part of the picture. Many page builders have an "overlay" setting that darkens a picture behind text.',
    { boost: 1.1, cms: { wordpress: 'In the block editor, a Cover block has an overlay colour and an opacity slider. Increase them until the text is easy to read.',
      wix: 'Select the strip or picture, look for the overlay or tint setting, and darken it.', squarespace: 'Edit the section background and add or strengthen the colour overlay.' } }),
  'custom:ai-alt-text': E('Picture descriptions an AI thinks do not match',
    'An AI model looked at some pictures and their descriptions and thought a few were vague or described something else. It can be wrong, so look at each one.',
    'Open each listed picture, compare it with its description, and rewrite the description if it is not right.', { boost: 0.5 }),
  'custom:ai-colour-only': E('Meaning an AI thinks depends on colour alone',
    'An AI model compared a normal and a greyscale view and thought some messages lose their meaning without colour. It can be wrong, so check them yourself.',
    'Add words or an icon to anything that uses only colour, for example "Error:" before an error message.', { boost: 0.5 }),
  'custom:ai-plain-language': E('Wording an AI thinks is hard to follow',
    'An AI model read short pieces of your text and marked some as unclear, jargon or vague, with a suggested rewrite. Treat the rewrites as drafts.',
    'Read each marked piece aloud to someone who does not work with you, and simplify it if they stumble.', { boost: 0.4 }),
  'custom:ai-focus-not-visible': E('Keyboard focus an AI could not see',
    'An AI model compared before and after pictures of some links and buttons and could not see a clear mark when they receive keyboard focus. It can be wrong.',
    'Press the Tab key on the page and watch whether you can always see where you are. If not, ask your developer to restore a clear focus outline.', { boost: 0.6 }),
  'custom:poor-alt-text': E('Picture descriptions that do not describe',
    'Some pictures have a description that is a file name, a single word like "image", very long, or the same as the link next to it. A screen reader will read it out, but it tells the listener nothing useful.',
    'Replace each with a short description of what the picture shows or what it is for, for example "Volunteers serving lunch at the 2024 open day". Leave it empty only for pictures that are pure decoration.',
    { boost: 1, cms: { wordpress: 'Go to Media, open the picture and edit the "Alternative Text" box.', wix: 'Select the picture, choose Settings, and edit the description.', squarespace: 'Edit the image block and change the alt text field.' } }),
  'custom:input-boundary-contrast': E('Form boxes you can hardly see',
    'Some form boxes have a very faint edge and no clear fill, so it is hard to see where to click or type. This matters most to people with low vision.',
    'Give form boxes a darker border (at least a medium grey) or a clearly different background colour from the page.', { boost: 0.9 }),
  'custom:target-size-small': E('Buttons and links that are too small on a phone',
    'On a phone some buttons or links are tiny and sit right next to each other. People with tremors, large fingers or limited movement hit the wrong one.',
    'Make each button or link at least about 24 pixels square, or leave a little space around small ones. Ask your developer to check the phone layout.', { boost: 0.8 }),
  'custom:text-in-image-not-in-alt': E('Words in pictures that screen readers never hear',
    'Some pictures contain words, such as opening hours or a date on a banner, but the description of the picture does not say them. Someone using a screen reader never learns what the picture says.',
    'Put the same words in the picture description, or better, put the words on the page as real text next to or instead of the picture.',
    { boost: 1.2, cms: { wordpress: 'Go to Media, open the picture and type the words into the "Alternative Text" box. Where you can, use a text block instead of a picture of text.',
      wix: 'Select the picture, choose Settings, and write what it says in the description. Better still, use a text box.', squarespace: 'Edit the image block, add the words to the alt text field, or replace the picture with a text block.' } }),
  'custom:images-of-text': E('Pictures of text',
    'Some pictures are mostly words. Real text can be made bigger, recoloured and read aloud by the person visiting, but a picture of text cannot, and it goes blurry when enlarged.',
    'Where you can, use real text styled the way you want. Logos are fine. If you keep a picture of text, make sure its description says the same words.', { boost: 0.5 }),
  'custom:audio-autoplay': E('Sound that starts by itself',
    'Some audio or video starts playing with sound as soon as the page opens, and there is no obvious way to pause it. People who use a screen reader cannot hear it over the sound, and many others find it startling or distracting.',
    'Turn autoplay off, so visitors choose to play it. If sound must start, give a clear pause button right at the top of the page.',
    { boost: 1.2, cms: { wordpress: 'In the block editor, select the video or audio block and turn off "Autoplay" in the settings panel.', wix: 'Select the video, choose Settings, and turn off Autoplay.', squarespace: 'Edit the video block and turn off Autoplay.' } }),
  'custom:autoplay-motion': E('Moving pictures that cannot be paused',
    'A video or animation starts moving by itself and keeps going, with no way to pause it. This is hard for people who are easily distracted, have a vestibular condition, or find moving pictures hard to read around.',
    'Add a pause button, or stop it after a few seconds. Many "background videos" can be replaced by a still picture.', { boost: 0.9 }),
  'custom:audio-no-transcript': E('Audio with no written version',
    'Some recordings, such as podcasts or talks, have no transcript. Deaf and hard of hearing people cannot get what is said, and many other people prefer to read.',
    'Put a transcript on the page or link to one next to the recording. A draft from this check (see the transcripts folder) can be a starting point. It will have mistakes, so someone must check it.',
    { boost: 1.2 }),
  'custom:audio-description-check': E('Videos that may need audio description',
    'Some videos show things the speech never says, such as text on screen or what people are doing. People who cannot see the picture miss it.',
    'Watch each video with your eyes closed. If you lose important information, add a spoken description or a second version with one.', { boost: 0.6 }),
  'custom:flashing-content': E('Content that flashes',
    'Something on the page flashes more than three times a second over a large part of the screen. Flashing like this can trigger seizures in some people, so it is one of the most serious problems a page can have.',
    'Remove the flashing, or slow it to fewer than three flashes a second, or make it much smaller. Check animated pictures, banners and videos. Look at the page yourself, keeping away from anyone who is sensitive to flashing.',
    { boost: 1.8 }),
  'custom:flash-check-unclear': E('Flashing could not be checked on this page', 'The check for flashing could not give an answer for this page.', 'Look at the page yourself for anything that flashes quickly.', { boost: 0.4 }),
  'custom:captions-mismatch': E('Captions that do not match what is said',
    'A computer listened to a video and the captions are quite different from the words spoken. Deaf and hard of hearing people read the captions, so wrong captions give them the wrong information.',
    'Watch the video with the captions on and correct them. A draft transcript made from the sound is saved in the transcripts folder to help. It will contain mistakes too, so check it as you go.',
    { boost: 1.3 }),
  'custom:captions-missing-parts': E('Stretches of speech with no captions',
    'A computer listened to a video and found stretches of speech where there is no caption on screen. Deaf and hard of hearing people miss that part completely.',
    'Add captions for the missing parts. A draft transcript with times is saved in the transcripts folder, which you can use as a starting point and then correct.',
    { boost: 1.3 }),
  // ---- advisories: a person has to decide ----
  'custom:reading-level': E('Wording may be hard to read', 'The text reads at a fairly high level. This is a rough guide only.', 'Use shorter sentences and everyday words. Ask someone who does not know your work to read a page and tell you what is unclear.', { boost: 0.5 }),
  'custom:pdf-links': E('PDF documents need checking', 'PDFs are not tested here. Many PDFs cannot be read by screen readers.', 'Open each PDF with a screen reader or a PDF checker, or put the content on a web page instead.'),
  'custom:embedded-media-captions': E('Embedded videos need checking by a person', 'The tool cannot tell whether captions and transcripts are accurate.', 'Watch each video with captions on and check they are right.'),
};

// wording for the remaining axe rules (added without overriding anything written by hand above)
for (const [k, v] of Object.entries(PLAIN_AXE)) if (!PLAIN[k]) PLAIN[k] = v;

export function plainFor(key, fallbackTitle = '') {
  const p = PLAIN[key];
  if (p) return { ...p, known: true };
  return { title: fallbackTitle || key, what: '', fix: 'Share the technical details below with your developer.', boost: 1, known: false };
}

const URGENT = new Set(['custom:flashing-content', 'custom:keyboard-trap']);
const WEIGHT = { Critical: 5, High: 4, Medium: 2, Low: 1, Advisory: 0 };
const TRUST = { rule: 1, heuristic: 0.7, ai: 0.7, 'needs-person': 0 };

// The three things that matter most. Advisories are never in it. Reach counts the share of pages affected, not the
// number of elements, so one shared cause (886 focus hits) does not drown out everything else.
export function topThree(issues, n = 3) {
  return issues
    .filter((i) => !i.advisory && i.method !== 'ai' && (WEIGHT[i.severity] ?? 0) > 0)
    .map((i) => {
      const p = plainFor(i.key, i.title);
      const share = i.pageShare ?? 0;
      const score = WEIGHT[i.severity] * (0.3 + 0.7 * share) * (TRUST[i.method ?? 'rule'] ?? 1) * p.boost;
      return { key: i.key, severity: i.severity, scope: i.scope, pages: i.pages.size ?? i.pages.length, score: +score.toFixed(2), plain: p };
    })
    // Problems that can physically harm a person lead the list, whatever their reach: flashing (seizures) and keyboard traps.
    .sort((a, b) => (URGENT.has(b.key) - URGENT.has(a.key)) || b.score - a.score)
    .slice(0, n);
}

// ---- website platform ----
// Signals are collected in the page (collectCmsSignals) and judged here, so the judging is easy to test.
export function collectCmsSignals() {
  const gen = (document.querySelector('meta[name="generator"]') || {}).content || '';
  const urls = [...document.querySelectorAll('script[src], link[href], img[src]')]
    .map((e) => e.getAttribute('src') || e.getAttribute('href') || '').slice(0, 300);
  return { generator: gen, urls };
}

export function cmsFromSignals({ generator = '', urls = [] }) {
  const g = generator.toLowerCase();
  const all = urls.join(' ').toLowerCase();
  if (/wordpress/.test(g) || /\/wp-(content|includes)\//.test(all)) return 'wordpress';
  if (/wix\.com/.test(g) || /wixstatic\.com|parastorage\.com/.test(all)) return 'wix';
  if (/squarespace/.test(g) || /squarespace\.com|sqspcdn\.com|static1\.squarespace/.test(all)) return 'squarespace';
  if (/shopify/.test(g) || /cdn\.shopify\.com/.test(all)) return 'shopify';
  return null;
}

// ---- comparing two runs ----
// Compared per issue per page, and only on pages that both runs scanned: a page that was not scanned this time says
// nothing about whether its problems were fixed.
export function compareRuns(prev, cur) {
  const keyOf = (u) => pageKey(u);
  const index = (r) => {
    const m = new Map();
    for (const p of r.pages) {
      const set = new Set();
      for (const v of p.axe.violations) set.add('axe:' + v.id);
      for (const f of p.custom) set.add('custom:' + f.id);
      m.set(keyOf(p.url), set);
    }
    return m;
  };
  const a = index(prev);
  const b = index(cur);
  let fixed = 0; let added = 0; let remaining = 0; let compared = 0;
  const fixedIssues = new Map(); const newIssues = new Map();
  for (const [page, before] of a) {
    if (!b.has(page)) continue;
    compared++;
    const after = b.get(page);
    for (const k of before) {
      if (after.has(k)) remaining++; else { fixed++; fixedIssues.set(k, (fixedIssues.get(k) || 0) + 1); }
    }
    for (const k of after) if (!before.has(k)) { added++; newIssues.set(k, (newIssues.get(k) || 0) + 1); }
  }
  return {
    pagesCompared: compared,
    pagesOnlyBefore: [...a.keys()].filter((k) => !b.has(k)).length,
    pagesOnlyNow: [...b.keys()].filter((k) => !a.has(k)).length,
    fixed, new: added, remaining,
    fixedIssues: Object.fromEntries(fixedIssues), newIssues: Object.fromEntries(newIssues),
  };
}
