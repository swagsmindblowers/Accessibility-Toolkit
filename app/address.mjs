// Turns whatever an owner types into a web address we can check, or a plain-English reason why not.
export function normaliseAddress(text) {
  let t = String(text ?? '').trim();
  if (!t) return { ok: false, error: 'Please type your website address, for example www.example.org.' };
  if (/\s/.test(t)) return { ok: false, error: 'A web address has no spaces in it. Please check what you typed.' };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) t = 'https://' + t;
  let u;
  try { u = new URL(t); } catch { return { ok: false, error: 'That does not look like a web address. Please check it and try again.' }; }
  if (!/^https?:$/.test(u.protocol)) return { ok: false, error: 'Only web addresses that start with http or https can be checked.' };
  const h = u.hostname;
  const looksFull = h.includes('.') || h === 'localhost' || h.startsWith('[');
  if (!looksFull) return { ok: false, error: 'That does not look like a full web address. Websites usually end in .org, .com, .uk or similar.' };
  u.hash = '';
  return { ok: true, url: u.href };
}
