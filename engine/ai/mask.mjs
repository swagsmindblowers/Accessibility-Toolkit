// Remove personal details from text before it leaves the computer.
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /(?:\+?\d[\d\s().-]{7,}\d)/g;
const LONG_DIGITS = /\b\d{6,}\b/g;
const POSTCODE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/gi;
export function maskText(s) {
  return String(s || '').replace(EMAIL, '[email removed]').replace(PHONE, '[phone removed]').replace(LONG_DIGITS, '[number removed]').replace(POSTCODE, '[postcode removed]');
}
// Runs inside the page just before a picture is taken: blanks anything a person types or that sits in a form.
// Passed to page.evaluate as text, so it must stay self-contained.
export const MASK_PAGE_SRC = `(() => {
  const hide = (el) => { el.style.setProperty('visibility', 'hidden', 'important'); el.setAttribute('data-a11y-masked', '1'); };
  document.querySelectorAll('input, textarea, select, [contenteditable=""], [contenteditable="true"], form').forEach(hide);
  document.querySelectorAll('[autocomplete]').forEach((el) => { if (!/^(off|on)$/i.test(el.getAttribute('autocomplete'))) hide(el); });
  return document.querySelectorAll('[data-a11y-masked]').length;
})()`;
export const pageHasForm = (html) => /<form[\s>]/i.test(html);
export const UNMASK_PAGE_SRC = `(() => { document.querySelectorAll('[data-a11y-masked]').forEach((el) => { el.style.removeProperty('visibility'); el.removeAttribute('data-a11y-masked'); }); })()`;
export const untrusted = (s) => '<untrusted_page_text>\n' + String(s).replace(/<\/?untrusted_page_text>/gi, '') + '\n</untrusted_page_text>';
export const clean = (s, n = 200) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
