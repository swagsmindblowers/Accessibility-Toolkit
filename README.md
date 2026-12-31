# a11y-toolkit

Audit-to-remediation toolkit for charity websites. It wraps free open source scanners and adds the checks they lack.

## For website owners
No technical knowledge needed: see [docs/for-website-owners.md](docs/for-website-owners.md). The Windows installer is built by the workflow in `.github/workflows/build.yml` (see "Desktop app" below). Testers: [docs/alpha-tester-guide.md](docs/alpha-tester-guide.md). The app has a Send feedback button that saves one small file (no page content, no results, no keys) to send back, and a Help screen. The workflow installs the built installer silently on Windows, runs the app test against the installed copy, and uninstalls it; a hand-started run with a tag creates a draft pre-release (never public).

## What it does
- Crawls a site (same site only, www and non-www treated as one, 500 ms delay, identifiable user agent, honours robots.txt) and runs **axe-core** (WCAG 2.0 to 2.2 A and AA plus best practice) on each page.
- Adds checks axe does not make: keyboard journey (tab order, focus visibility, traps, skip link), reflow at 320px, text-spacing clipping, vague link text, placeholder-only form labels, video without captions track, autoplay media, motion handling, rough reading level, PDF links.
- Triages each issue by who it affects and how severe it is, and writes `report.md` and `results.json`. Every custom finding names the page, a CSS selector and a short HTML snippet for up to 5 elements.
- Keeps problems inside third-party widgets (embedded Google Maps, other sites' iframes) in their own "Third-party widgets" section, out of the main priority list.
- Lists what axe could not decide ("needs a person to check") and what the audit cannot tell you.

## What it does not do
It does not show that a site is accessible or compliant. It misses a large share of real problems, including screen reader experience, caption accuracy, plain-language quality and document accessibility. Use `templates/manual-checklist.md`.

## Run it
Needs Node 18 or later and Google Chrome installed.

    npm install
    node scanners/audit.mjs https://www.example.org --max-pages 15 --out audit-1
    # open audit-1/report.md

Options:

| Flag | What it does |
|---|---|
| `--max-pages N` | Stop after N pages (default 12). |
| `--sitemap` | Also queue pages from `/sitemap.xml`, or the sitemaps named in `robots.txt`. Sitemap indexes are followed. Pages are spread across top-level sections so a small limit still samples every section. |
| `--urls file.txt` | Scan exactly the URLs in the file (one per line, `#` for comments). Nothing is crawled and nothing is collapsed. All listed pages are scanned unless `--max-pages` is also given. |
| `--keep-query` | Scan pages that differ only by query string separately. By default they count as one page and the first one found is scanned. |
| `--delay ms` | Pause between page loads (default 500). |
| `--concurrency N` | Scan up to N pages at once (default 1, maximum 4). Page loads still start no closer together than `--delay`, so the load on the site stays polite. |
| `--sight N` | Give the first N pages scanned the heavier visual pass: 8 renders (normal, 200% zoom, 320px, Windows High Contrast, dark, greyscale, two colour blindness simulations), contrast over pictures and gradients, form box edges, phone tap targets, and reading words inside pictures. Needs `--screenshots` to put the pictures in the report. Default 0. The screen reader transcript and its checks run on every page. |
| `--hearing N` | Give the first N pages scanned the deep hearing pass: a 3 second screen capture to watch for flashing, and listening to the media the page itself plays (offline speech recognition) to compare it with its captions. Default 0. The media inventory and the autoplay checks run on every page. |
| `--media N` | At most N media files are transcribed in the whole run (default 3, first 3 minutes of each, 40 MB limit). |
| `--debug` | Log every link found on every page and why it was queued or skipped (other site, skipped extension, already seen, query variant, robots.txt). Use this when coverage looks too low. |

Reading level is only worked out when a page has at least 300 words of main text, and the word count is shown next to the score.

Only run it on sites you own or have permission to test.

## Desktop app
    npm install
    npm run fetch-models   # downloads the speech model (about 41 MB, checked against pinned hashes). Needed before npm run eval, the app, or a build
    npm run app            # run the app from source
    npm run eval:app       # drive the real app: keyboard only, axe on every screen, 200% and 400% zoom, a full check, PDF, human session
    npm run dist:win       # build the Windows installer (run this on Windows; it needs Wine anywhere else)
    npm run dist:linux     # build a Linux AppImage (used for testing)

Windows is the first supported platform. The installer is not signed unless `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD` are set (see the workflow), so Windows will show a "protected your PC" screen on first run. The app does not bundle a browser: it uses Google Chrome or Microsoft Edge, which Windows 10 and 11 include. Set `A11Y_APP_BINARY` to test a built app with `npm run eval:app`.

Results are saved to `Documents/Accessibility Checks/<site>-<date>/`: `report.html`, `report.md`, `results.json`, `session.json` (the human-testing steps and answers) and `screenshots/`.

## What each sense checks
- **Reading** (every page): a transcript of what a screen reader would announce, built from Chrome's accessibility tree; links with the same name going to different places; controls whose spoken name leaves out their visible label (voice control); reading order that differs from visual order; keyboard focus jumping back up the page.
- **Sight** (pages chosen by `--sight`): renders in 8 modes; text over pictures and gradients measured from the pixels (settles most of axe's "needs a person" contrast list); useless alt text; form boxes whose edge cannot be seen; tap targets under 24 px at phone width; words inside pictures compared with their alt text (offline OCR, English).
- **Hearing** (every page): an inventory of audio, video, embedded players and media links with their captions, transcripts, description tracks and autoplay (the `autoplay` attribute, `play()` calls recorded before the page loads, and `autoplay=1` in an embed address). Checks: `audio-autoplay`, `autoplay-motion`, `audio-no-transcript`, `audio-description-check`. **Hearing, deep pass** (pages chosen by `--hearing`): media the page itself plays is fetched politely, decoded by Chrome and transcribed offline with Whisper `tiny.en` (a worker thread, time limits, never fetched from the network), then compared with the caption file: `captions-mismatch`, `captions-missing-parts`. Draft `.vtt` and `.txt` transcripts are saved in `transcripts/`. A video with speech and no captions gets a note saying what is said, and a silent one is dropped from that finding. Flashing: a 3 second capture judged by an approximation of WCAG 2.3.1 (`flashing-content`); Chrome's screen capture tops out near 15 frames a second, so fast flashing can be undercounted and quick changes below the line are passed to a person.
- All of these are labelled heuristics where they can be wrong. None of it replaces a real screen reader or real users. Colour-only meaning is not judged by the tool: the greyscale and colour blindness renders go into the report and the human-testing session.

- **Optional AI judging** (`--ai`, needs `--sight`): off by default and never run without `--ai-consent`. Provider-agnostic: `anthropic` (official SDK), `openai-compatible` (OpenAI, Google Gemini, Mistral, OpenRouter, Azure, Groq, LM Studio and others), `custom` (own base URL and header), or `ollama` (a model on this computer; the app can list vision models and download one with progress, leaving out Ollama's cloud models). Requests adapt to services that reject `max_tokens` or `response_format`. In the app, keys are saved per service and address, never used for another, and never for a local model; prices left empty mean the cost is unknown and the request limit applies. The key comes from the environment variable `A11Y_AI_KEY` only. Four judges (alt text, colour-only meaning, plain language, visible focus) with fixed JSON replies validated against a schema; page text is wrapped as untrusted data; form fields are blanked in pictures and emails and phone numbers are masked in text; a hard cost cap, a call limit and a result cache apply; any failure becomes "not available" and the audit carries on. Findings are labelled `ai` and never count toward the top three. **Tested against a stand-in server only; no live provider call has been made by this project, so the live path is unverified.**

## Use the engine from your own code
The command line is a thin wrapper around `engine/index.mjs`, which the desktop app and any hosted service will use too.

    import { runAudit } from './engine/index.mjs';
    import { writeResults } from './engine/output.mjs';
    const results = await runAudit({ target: 'https://www.example.org', maxPages: 30, sitemap: true, concurrency: 2 },
      (event) => console.log(event.type, event.url || event.message || ''));
    await writeResults('audit-1', results);

It never prints, reads `process.argv` or exits the process. Cancel with an `AbortSignal` in `config.signal`. Every finding in `results.json` (schema 2) carries `method` (rule, heuristic, ai, needs-person), `confidence`, a stable `fingerprint` per element, and each issue has a `scope` (site-wide, repeated, page).

## Test it
First run `npm run fetch-models` (once). The tests use the real speech model.

    npm run eval

Runs the scanner against `evals/broken-site` and checks it finds a list of known planted issues (`evals/expected.json`). It also checks crawling (a www link, a query-string duplicate, a sitemap-only page, a URL list), evidence on every custom finding, third-party separation, the focus-indicator test and the 300-word reading-level rule. This measures recall on planted problems only. It does not measure false positives on real sites. Add real-world cases to `evals/` as you find them.

## Use the agent
`.claude/agents/a11y-auditor.md` is a Claude Code subagent that runs the scan, triages, fixes, re-tests and drafts the statement. Open this folder in Claude Code and ask: "Use the a11y-auditor to audit <url>".

## Layout
    app/        Electron desktop app (main, preload, ui/)
session/    human-testing session: generate.mjs, store.mjs
report/     html.mjs (the report owners open)
engine/     index.mjs (runAudit), enrich.mjs (method, confidence, scope), output.mjs
scanners/   audit.mjs (command line), crawl.mjs (link, sitemap and URL rules), checks.mjs (custom checks),
            evidence.mjs (selectors, snippets, third-party detection), triage.mjs, report.mjs
    templates/  manual-checklist.md, accessibility-statement.md
    evals/      broken-site and the eval runner
    .claude/agents/a11y-auditor.md

## Licences
axe-core (MPL 2.0), Playwright (Apache 2.0). Check current licences before commercial distribution.
