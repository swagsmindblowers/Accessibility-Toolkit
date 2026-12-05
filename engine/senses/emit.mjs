// Shared helper for senses: turns "these elements are the problem" into findings, and sets aside anything
// that lives inside a third-party widget (map, embedded player) so it is reported separately.
export function makeEmitter(url) {
  const findings = [];
  const thirdParty = [];
  // pk = { first: {count, items}, third: {count, items} }
  const emit = (base, pk, detail) => {
    if (pk.first.count) findings.push({ ...base, url, count: pk.first.count, elements: pk.first.items, detail: detail(pk.first) });
    if (pk.third.count) thirdParty.push({ ...base, url, count: pk.third.count, elements: pk.third.items, detail: detail(pk.third) });
  };
  const pageLevel = (base, items, detail) => findings.push({ ...base, url, count: items.length || 1, elements: items, detail });
  return { findings, thirdParty, emit, pageLevel };
}

// Splits already-described elements ({selector, html, thirdParty, ...}) into the two sides, keeping 5 examples each.
export function splitDescribed(list, total = list.length, max = 5) {
  const first = list.filter((e) => !e.thirdParty);
  const third = list.filter((e) => e.thirdParty);
  const strip = ({ thirdParty, ...rest }) => rest;
  const share = (side) => (list.length ? Math.round((side.length / list.length) * total) : 0);
  return {
    first: { count: share(first), items: first.slice(0, max).map(strip) },
    third: { count: share(third), items: third.slice(0, max).map(strip) },
  };
}
