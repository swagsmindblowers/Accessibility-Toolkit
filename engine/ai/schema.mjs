// A tiny checker for the fixed reply shapes the judges ask for. It supports only what we use:
// type, properties, required, enum, items, maxLength, additionalProperties:false.
// Anything that does not fit is rejected, because an AI reply is untrusted input.
export function validate(value, schema, path = 'reply') {
  const bad = (m) => `${path}: ${m}`;
  if (schema.enum && !schema.enum.includes(value)) return bad('not an allowed value');
  switch (schema.type) {
    case 'object': {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return bad('not an object');
      for (const k of schema.required || []) if (!(k in value)) return bad(`missing ${k}`);
      for (const [k, s] of Object.entries(schema.properties || {})) {
        if (k in value) { const e = validate(value[k], s, `${path}.${k}`); if (e) return e; }
      }
      if (schema.additionalProperties === false) {
        for (const k of Object.keys(value)) if (!(k in (schema.properties || {}))) return bad(`unexpected ${k}`);
      }
      return null;
    }
    case 'array': {
      if (!Array.isArray(value)) return bad('not a list');
      if (schema.maxItems != null && value.length > schema.maxItems) return bad('too many items');
      for (let i = 0; i < value.length; i++) { const e = validate(value[i], schema.items || {}, `${path}[${i}]`); if (e) return e; }
      return null;
    }
    case 'string':
      if (typeof value !== 'string') return bad('not text');
      if (schema.maxLength != null && value.length > schema.maxLength) return bad('too long');
      return null;
    case 'boolean': return typeof value === 'boolean' ? null : bad('not true/false');
    case 'number': return typeof value === 'number' && Number.isFinite(value) ? null : bad('not a number');
    default: return null;
  }
}
