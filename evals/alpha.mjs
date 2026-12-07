// Tests for the alpha extras: the feedback file and the short log.
import { redact, createLog, buildFeedback, runNumbers, MOODS } from '../app/feedback.mjs';

let fails = 0, total = 0;
const check = (name, ok, extra = '') => { total++; if (!ok) { fails++; console.log(`FAIL ${name}${extra ? ': ' + extra : ''}`); } else if (process.env.EVAL_VERBOSE === '1') console.log(`ok   ${name}`); };

const SITE = 'https://secret-charity.example.org/private/page?x=1';
const r1 = redact(`opened ${SITE} and mailed jo.smith@example.org from C:\\Users\\Jo\\Documents\\Checks and key sk-live-ABCDEFGHIJKLMN12345`);
check('redact: addresses, emails, folders and keys are hidden', !/secret-charity|jo\.smith|C:\\Users|sk-live/.test(r1) && /\[address\]/.test(r1) && /\[email\]/.test(r1) && /\[folder\]/.test(r1) && /\[secret\]/.test(r1), r1);
check('redact: a long token is hidden', !/A{40}/.test(redact('token ' + 'A'.repeat(40))));
check('redact: the opted-in host is kept, others are not', redact(`a ${SITE} b https://other.org/x`, { keepHost: 'secret-charity.example.org' }).includes('secret-charity.example.org') && !redact(`https://other.org/x`, { keepHost: 'secret-charity.example.org' }).includes('other.org'));
check('redact: a Linux home folder is hidden', !/\/home\/jo/.test(redact('saved to /home/jo/Documents/x')));

const log = createLog(200);
for (let i = 0; i < 350; i++) log.add('run', 'line ' + i);
check('log: keeps only the last 200 lines, newest last', log.size() === 200 && /line 349/.test(log.lines().at(-1)) && /line 150/.test(log.lines()[0]));

const MARK = { page: 'PAGE-TEXT-MARKER', result: 'RESULT-MARKER', key: 'sk-test-KEYMARKER-123456789', alt: 'ALT-MARKER' };
const numbers = runNumbers({ toolVersion: '0.5.0', pages: [{ url: 'https://x/' + MARK.page, title: MARK.page, custom: [{ id: 'x', detail: MARK.result }] }], issues: [{ key: 'custom:x', title: MARK.result }], crawl: { elapsedSeconds: 42, senses: { sight: 3, asr: 'on', ocr: 'on' }, ai: { state: 'on', calls: 4, stoppedBecause: null, model: 'm', provider: 'p' } } });
check('run numbers: only counts and states, no titles, addresses or findings', JSON.stringify(numbers).indexOf('MARKER') === -1 && numbers.pages === 1 && numbers.seconds === 42 && numbers.ai.calls === 4);
const lines = [`run: started ${SITE}`, `error: could not read ${SITE} for ${MARK.key}`];
const fb = buildFeedback({ version: '0.5.0', platform: 'win32', osRelease: '10.0.22631', log: lines, text: 'It was confusing', mood: 'confused', wasTrying: 'run a check', numbers, includeHost: false, host: 'secret-charity.example.org' });
const text = JSON.stringify(fb);
check('feedback: no site name, key or page marker anywhere in the file when the box is not ticked', !/secret-charity|KEYMARKER|PAGE-TEXT-MARKER|RESULT-MARKER|ALT-MARKER/.test(text) && fb.site === null, text.slice(0, 300));
const fb2 = buildFeedback({ version: '0.5.0', platform: 'win32', osRelease: '1', log: lines, text: 'x', mood: 'worked', numbers, includeHost: true, host: 'secret-charity.example.org' });
check('feedback: with the box ticked the host name is included, and the key still is not', fb2.site.host === 'secret-charity.example.org' && !JSON.stringify(fb2).includes('KEYMARKER'));
check('feedback: has the expected fields and a plain note about what it holds', fb.app.version === '0.5.0' && fb.mood === 'confused' && fb.whatHappened === 'It was confusing' && fb.wasTrying === 'run a check' && /no page content/.test(fb.note) && Array.isArray(fb.log));
check('feedback: a made-up mood is dropped, and the text is capped', buildFeedback({ version: 'v', text: 'a'.repeat(9000), mood: 'angry' }).mood === null && buildFeedback({ version: 'v', text: 'a'.repeat(9000), mood: 'worked' }).whatHappened.length === 4000 && MOODS.length === 3);
check('feedback: the log in the file is at most 200 lines', buildFeedback({ version: 'v', log: Array.from({ length: 500 }, (_, i) => 'l' + i), text: 'x', mood: 'worked' }).log.length === 200);

console.log(`Eval (alpha extras): ${total - fails} of ${total} checks passed.`);
process.exit(fails ? 1 : 0);
