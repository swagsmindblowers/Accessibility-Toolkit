// Owner wording for the remaining axe rules. Many rules share one cause, so they share one piece of wording.
// A test fails if an axe rule we run has no wording, so new rules cannot slip through in technical text.
const E = (title, what, fix, boost = 1) => ({ title, what, fix, boost });

const NAME = E('Controls with no name for a screen reader',
  'Some buttons, boxes or widgets have no name that a screen reader can read out, so a listener hears "button" or "edit" and cannot tell what it does.',
  'Give each control a short, clear name (visible text, a label, or a hidden label). Ask your developer to add an "aria-label" or visible label where one is missing.', 1.2);
const ARIA = E('Technical markup that is used wrongly',
  'The page uses extra markup meant to help assistive technology (called ARIA), but some of it is wrong or incomplete. That can make a screen reader say the wrong thing, or nothing.',
  'This is a job for your developer. Wrong ARIA is often worse than none, so removing it is a valid fix. Share the technical details below with them.', 1);
const LANDMARK = E('Page layout areas that are repeated or misplaced',
  'The main areas of the page (banner, main content, footer) are missing, repeated or nested wrongly. People who jump between areas with a screen reader get a confusing map of the page.',
  'Use one banner at the top, one main area, and one footer, each once, and not inside each other. Most website themes can do this once the theme or template is fixed.', 0.6);
const TABLE = E('Tables that are not set up so they can be read',
  'Some tables are missing proper header cells or have headers that do not match their data. A screen reader cannot tell a listener which heading belongs to which figure.',
  'Mark the top row and first column as header cells. Use tables for data, not for page layout.', 0.8);
const LANG = E('Page language is missing or wrong',
  'The page does not say what language it is in, or says something that does not match the text. Screen readers may then read it in the wrong accent, which is hard to understand.',
  'Set the page language (for example English) in your site settings or theme.', 0.9);
const MOTION = E('Content that moves, blinks or refreshes on its own',
  'Something on the page blinks, scrolls or refreshes by itself. This can distract people, make reading hard, or reset where someone was in the page.',
  'Remove blinking and scrolling text, and give people a way to pause or stop anything that moves.', 1.1);

export const PLAIN_AXE = {
  'axe:accesskeys': E('Keyboard shortcut keys that clash', 'Some access keys are used twice, which can make shortcuts do the wrong thing.', 'Remove the duplicate shortcut keys, or ask your developer to.', 0.4),
  'axe:area-alt': E('Clickable parts of a picture with no description', 'A picture with clickable areas (an image map) has areas with no text, so screen reader users do not know where each one goes.', 'Give each clickable area a short description of where it leads.', 1),
  'axe:aria-allowed-role': ARIA, 'axe:aria-braille-equivalent': ARIA, 'axe:aria-conditional-attr': ARIA, 'axe:aria-deprecated-role': ARIA,
  'axe:aria-hidden-body': E('The whole page is hidden from screen readers', 'The page has been marked as hidden from assistive technology, so a screen reader user may hear nothing at all.', 'Ask your developer to remove "aria-hidden" from the page body. This one is serious.', 1.5),
  'axe:aria-input-field-name': NAME, 'axe:aria-meter-name': NAME, 'axe:aria-progressbar-name': NAME, 'axe:aria-toggle-field-name': NAME, 'axe:aria-tooltip-name': NAME, 'axe:aria-treeitem-name': NAME,
  'axe:aria-tab-name': NAME,
  'axe:aria-required-attr': ARIA, 'axe:aria-required-children': ARIA, 'axe:aria-required-parent': ARIA, 'axe:aria-roles': ARIA, 'axe:aria-text': ARIA,
  'axe:aria-valid-attr': ARIA, 'axe:aria-valid-attr-value': ARIA, 'axe:presentation-role-conflict': ARIA, 'axe:nested-interactive': E('Buttons or links placed inside other buttons or links',
    'A clickable item sits inside another clickable item. Screen readers and keyboards often cannot reach the inner one.', 'Ask your developer to separate them so each clickable item stands alone.', 1.1),
  'axe:avoid-inline-spacing': E('Text spacing that cannot be adjusted', 'Spacing is locked in a way that stops people who need wider letter or line spacing from changing it.', 'Ask your developer to avoid locking text spacing with "!important" in the page.', 0.7),
  'axe:blink': MOTION, 'axe:marquee': MOTION, 'axe:meta-refresh': MOTION,
  'axe:definition-list': TABLE, 'axe:dlitem': TABLE,
  'axe:duplicate-id-aria': E('Two parts of the page share one internal name', 'Two items use the same internal id, so a label or description may point at the wrong one.', 'Ask your developer to make each id unique.', 0.8),
  'axe:empty-table-header': TABLE, 'axe:scope-attr-valid': TABLE, 'axe:td-headers-attr': TABLE, 'axe:th-has-data-cells': TABLE, 'axe:table-duplicate-name': TABLE,
  'axe:form-field-multiple-labels': E('Form boxes with more than one label', 'Some form boxes have several labels, and screen readers may read only one of them.', 'Keep one clear label per box.', 0.7),
  'axe:frame-focusable-content': E('Embedded frames the keyboard cannot reach properly', 'A frame (an embedded part of a page) hides things from the keyboard that people need to reach.', 'Ask your developer to check the frame, or remove it if it is not needed.', 0.9),
  'axe:frame-tested': E('Some embedded parts of the page could not be checked', 'The checker could not look inside one or more embedded frames, so they are untested.', 'Check those embedded parts by hand, for example with the keyboard and a screen reader.', 0.3),
  'axe:html-lang-valid': LANG, 'axe:html-xml-lang-mismatch': LANG, 'axe:valid-lang': LANG,
  'axe:image-redundant-alt': E('Picture descriptions that repeat the text next to them', 'A picture description says the same words as the text beside it, so a screen reader reads it twice.', 'Make the picture description empty if the text next to it already says it, or describe something different.', 0.4),
  'axe:input-button-name': NAME, 'axe:summary-name': NAME,
  'axe:input-image-alt': E('Picture buttons with no text description', 'A button made from a picture has no text, so a screen reader user does not know what it does.', 'Give the button a description such as "Search" or "Send".', 1.2),
  'axe:label-content-name-mismatch': E('Button names that leave out the words shown on them', 'The hidden name of a control does not include the words on screen, which makes voice control ("click Search") fail.', 'Make the hidden name start with, or include, the visible words.', 0.9),
  'axe:label-title-only': E('Form boxes labelled only by a hover tip', 'A form box is named only by a "title" tip that appears on hover, which many people never see.', 'Add a proper visible label to the box.', 1),
  'axe:landmark-banner-is-top-level': LANDMARK, 'axe:landmark-contentinfo-is-top-level': LANDMARK, 'axe:landmark-main-is-top-level': LANDMARK,
  'axe:landmark-no-duplicate-banner': LANDMARK, 'axe:landmark-no-duplicate-contentinfo': LANDMARK, 'axe:landmark-no-duplicate-main': LANDMARK,
  'axe:meta-viewport-large': E('Zooming is possible but could be better', 'The page limits how far someone can zoom on a phone, which can stop people with low vision from enlarging text.', 'Let people zoom: do not set "maximum-scale" or "user-scalable=no".', 0.6),
  'axe:no-autoplay-audio': E('Sound that plays by itself', 'Something plays sound automatically for more than three seconds with no obvious way to stop it. That drowns out a screen reader and startles people.', 'Do not autoplay sound. If you must, give a visible pause or mute button right away.', 1.3),
  'axe:object-alt': E('Embedded objects with no description', 'An embedded object (such as a plug-in) has no text description, so screen reader users learn nothing about it.', 'Add a text description, or replace it with ordinary content.', 0.9),
  'axe:role-img-alt': E('Image-like items with no description', 'Something that behaves like a picture has no text description.', 'Add a short description of what it shows.', 1),
  'axe:svg-img-alt': E('Drawings and icons with no description', 'Some drawn graphics or icons carry meaning but have no text description for a screen reader.', 'Add a short description, or mark the graphic as decorative if it adds nothing.', 1),
  'axe:server-side-image-map': E('Pictures where clicking a spot is the only way to choose', 'A picture works by clicking a spot on it, which keyboard users and screen reader users cannot do.', 'Replace it with ordinary links.', 1),
  'axe:skip-link': E('The skip link does not lead anywhere', 'The "skip to main content" link points to a place that does not exist or is not reachable.', 'Make the skip link point to the id of the main content area.', 0.9),
};
