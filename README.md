# a11y-toolkit

Audit-to-remediation toolkit for charity websites. It wraps free open source scanners and adds the checks they lack.

## What it does
- Crawls a site (same domain, polite delay) and runs **axe-core** (WCAG 2.0 to 2.2 A and AA plus best practice) on each page.
- Adds checks axe does not make: keyboard journey (tab order, focus visibility, traps, skip link), reflow at 320px, text-spacing clipping, vague link text, placeholder-only form labels, video without captions track, autoplay media, motion handling, rough reading level, PDF links.
- Triages each issue by who it affects and how severe it is, and writes `report.md` and `results.json`.
- Lists what axe could not decide ("needs a person to check") and what the audit cannot tell you.

## What it does not do
It does not show that a site is accessible or compliant. It misses a large share of real problems, including screen reader experience, caption accuracy, plain-language quality and document accessibility. Use `templates/manual-checklist.md`.

## Run it
Needs Node 18 or later and Google Chrome installed.

    npm install
    node scanners/audit.mjs https://www.example.org --max-pages 15 --out audit-1
    # open audit-1/report.md

Only run it on sites you own or have permission to test.

## Test it
    npm run eval

Runs the scanner against `evals/broken-site` and checks it finds a list of known planted issues (`evals/expected.json`). This measures recall on planted problems only. It does not measure false positives on real sites. Add real-world cases to `evals/` as you find them.

## Use the agent
`.claude/agents/a11y-auditor.md` is a Claude Code subagent that runs the scan, triages, fixes, re-tests and drafts the statement. Open this folder in Claude Code and ask: "Use the a11y-auditor to audit <url>".

## Layout
    scanners/   audit.mjs (crawler and runner), checks.mjs (custom checks), triage.mjs, report.mjs
    templates/  manual-checklist.md, accessibility-statement.md
    evals/      broken-site and the eval runner
    .claude/agents/a11y-auditor.md

## Licences
axe-core (MPL 2.0), Playwright (Apache 2.0). Check current licences before commercial distribution.
