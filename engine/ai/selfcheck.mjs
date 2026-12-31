// A short check of whether a model is worth using: can it see a picture, and does it judge two very simple examples the right way?
// Small models can answer in the right format and still be wrong, so passing this proves little, but failing it is a clear warning.
import { solidPng } from './testpicture.mjs';
import { PROMPTS, SCHEMAS } from '../senses/ai.mjs';
import { untrusted } from './mask.mjs';

export async function selfCheck(provider) {
  const png = solidPng(96, 96, [220, 30, 30]).toString('base64');
  const images = [{ mediaType: 'image/png', data: png }];
  const r1 = await provider.judge({ system: 'You are checking that you can see a picture. Reply with one JSON object only, nothing else.', user: 'What is the main colour of this picture? Reply as {"colour":"red"} using one of: red, green, blue, other.', images,
    schema: { type: 'object', required: ['colour'], additionalProperties: false, properties: { colour: { type: 'string', maxLength: 20 } } }, maxOutputTokens: 40 });
  if (!r1.ok) return { ok: false, reason: r1.reason, step: 'picture' };
  const sawPicture = /red/i.test(r1.data.colour);
  const alt = (text) => provider.judge({ system: PROMPTS.alt, user: `Alternative text:\n${untrusted(text)}`, images, schema: SCHEMAS.alt, maxOutputTokens: 200 });
  const good = await alt('A plain red square.');
  if (!good.ok) return { ok: false, reason: good.reason, step: 'judging', sawPicture };
  const bad = await alt('A smiling dog on a beach.');
  if (!bad.ok) return { ok: false, reason: bad.reason, step: 'judging', sawPicture };
  const judgedRight = good.data.verdict === 'ok' && bad.data.verdict !== 'ok';
  return { ok: true, sawPicture, judgedRight };
}

export function selfCheckText(r, where) {
  if (!r.ok) return null;
  if (!r.sawPicture) return 'The AI answered, but did not describe the test picture correctly. It may not read pictures well, so its opinions may be less useful. You can still try it, or choose another model.';
  if (!r.judgedRight) return 'The AI can see pictures, but it gave the wrong answer to a simple example: it either accepted a description that was clearly wrong or rejected one that was right. Its opinions about your pages are likely to be unreliable and may flag things that are fine.' + (where === 'local' ? ' A larger model usually does better, but needs more memory and is slower.' : ' Another model may do better.');
  return 'It worked: the AI described the test picture correctly and judged two simple examples correctly. That is only a basic check. It does not show that its opinions about your pages are good.';
}
