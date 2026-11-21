// Maps axe findings to the people they affect and a severity.
// Personas: blind, low-vision, motor, deaf, cognitive, language

const CAT_PERSONAS = {
  'cat.color': ['low-vision'],
  'cat.keyboard': ['motor', 'blind'],
  'cat.text-alternatives': ['blind'],
  'cat.language': ['blind', 'language'],
  'cat.time-and-media': ['deaf', 'cognitive'],
  'cat.name-role-value': ['blind', 'motor'],
  'cat.structure': ['blind', 'cognitive'],
  'cat.forms': ['blind', 'cognitive', 'motor'],
  'cat.aria': ['blind'],
  'cat.semantics': ['blind'],
  'cat.sensory-and-visual-cues': ['low-vision', 'cognitive'],
  'cat.tables': ['blind'],
  'cat.parsing': ['blind'],
};

const RULE_OVERRIDES = {
  'video-caption': ['deaf'],
  'audio-caption': ['deaf'],
  'color-contrast': ['low-vision', 'cognitive'],
  'meta-viewport': ['low-vision'],
  'meta-refresh': ['cognitive', 'motor'],
  'target-size': ['motor'],
  'link-name': ['blind', 'motor'],
  'html-has-lang': ['blind', 'language'],
  'html-lang-valid': ['blind', 'language'],
  'valid-lang': ['blind', 'language'],
  'heading-order': ['blind', 'cognitive'],
  'page-has-heading-one': ['blind', 'cognitive'],
};

export function personasFor(ruleId, tags = []) {
  if (RULE_OVERRIDES[ruleId]) return RULE_OVERRIDES[ruleId];
  const out = new Set();
  for (const t of tags) for (const p of CAT_PERSONAS[t] || []) out.add(p);
  return out.size ? [...out] : ['blind'];
}

export const SEVERITY_ORDER = ['Critical', 'High', 'Medium', 'Low', 'Advisory'];

export function severityFor(impact) {
  return (
    { critical: 'Critical', serious: 'High', moderate: 'Medium', minor: 'Low' }[impact] || 'Medium'
  );
}

// "wcag1412" -> "1.4.12"; ignores level tags such as wcag2a, wcag21aa
export function wcagFromTags(tags = []) {
  const out = [];
  for (const t of tags) {
    const m = /^wcag(\d)(\d)(\d+)$/.exec(t);
    if (m) out.push(`${m[1]}.${m[2]}.${m[3]}`);
  }
  return out;
}
