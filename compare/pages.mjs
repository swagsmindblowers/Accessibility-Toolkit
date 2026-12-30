// The pages every tool is run on. Remote sites are public demos built for testing, plus one site the owner is authorised to test.
export const SETS = {
  // our own planted-fault site, served locally by run.mjs. Biased towards our tool, because we planted faults it looks for.
  planted: { local: true, pages: ['index', 'about', 'alt', 'alt-file', 'clipped', 'colours', 'contrast-image', 'donate', 'focus', 'inputs', 'list', 'long', 'map', 'media-bad', 'media-good', 'ocr', 'reading', 'recaptcha', 'search', 'short'].map((n) => `/${n}.html`) },
  // W3C WAI "Before and After Demonstration": the same small site with deliberate barriers, and then repaired
  'w3c-bad-before': { pages: ['home', 'news', 'tickets', 'survey'].map((n) => `https://www.w3.org/WAI/demos/bad/before/${n}.html`) },
  'w3c-bad-after': { pages: ['home', 'news', 'tickets', 'survey'].map((n) => `https://www.w3.org/WAI/demos/bad/after/${n}.html`) },
  // Deque's demonstration site for testing tools
  'deque-mars': { pages: ['https://dequeuniversity.com/demo/mars/'] },
};
