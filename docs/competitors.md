# How this compares with Axe, WAVE, ARC Toolkit and Siteimprove

Read this first: the facts about the four products below come from their own public pages, read on 8 December 2026. I did not install or run any of them, so there are **no speed or accuracy measurements** for them or for this tool against them. Where a page said nothing, this table says "not stated". Marketing pages are not evidence of accuracy.

## What the products say about themselves
| | Axe (Deque) | WAVE (WebAIM) | ARC Toolkit (TPGi, now under Vispero) | Siteimprove extension |
|---|---|---|---|---|
| How you run it | Browser extensions, open-source axe-core, mobile tools, MCP server for coding agents, hosted Monitor and Auditor | Browser extension (Chrome, Firefox, Edge); separate API and site-wide tools | Browser extension in developer tools (Chrome, Firefox) | Browser extension (Chrome, Edge, Firefox, Opera) |
| Scope of the free tool | One page at a time in the extension; site-wide scanning is the paid Monitor | One rendered page at a time | One page on demand; site-wide is paid ARC monitoring | One page, including pages behind a login and dynamic content |
| Price | Free extensions and core; paid platform, no prices stated | Not stated on the page | Free; monitoring quoted by scope | Free extension; platform not priced |
| What it checks | WCAG rules engine; page does not give a rule count | Not listed on the page | WCAG A and AA, tab order, colour contrast, "possible issues" kept apart from errors | Highlights issues with explanations; criteria not listed |
| Stated limits | "Up to 80%" of issues found; manual testing needed for the rest | Not stated | "Automated tools can check only part of WCAG"; ARC's monitoring page says 30% of WCAG criteria can be checked by automation alone | Not stated |
| AI or guided testing | AI assistant; Intelligent Guided Tests and guided manual testing in paid tools | Not stated | Not stated | Not stated for the extension |
| Accuracy claims | "Zero false positives" approach; no measured rate | None | None; "needs a person" alerts separated | None |

Note the gap between "up to 80%" (Axe) and "30%" (ARC) for what automation can find. They measure different things and neither can be checked from the pages, so treat both with caution.

## Where this tool is different (by design, from our own code and tests)
- **Whole-site by default.** It crawls a sample of a site (Quick, Standard, Thorough), groups findings into shared causes and ranks "the three things that matter most". The free extensions above are one-page tools.
- **Runs without technical knowledge.** A desktop app with plain-English wording. The extensions are aimed at people who read developer tools.
- **It uses axe-core itself** for the rule checks, so it inherits axe's rules and its limits. It adds checks axe does not make: contrast over images, text inside pictures against alt text, reading order, label in name, tap target size, caption comparison by speech recognition, flashing, and screen reader style transcripts.
- **Honesty labels.** Every finding says if it was found by a rule, a heuristic, an AI opinion or needs a person.
- **A guided human test** is built from each site's results.
- **Optional AI** with any provider, consent and a spending cap. Untested live.

## Where it is weaker (be honest)
- **Not proven.** Its heuristics have been tested only on our planted-fault pages and one real site. Axe's rules have years of use across a very large number of sites. WAVE and Siteimprove have long track records. We have none.
- **Slower.** A whole-site crawl with extra senses takes minutes to an hour. A browser extension answers about one page in seconds. This tool is polite by design (a half-second gap between requests).
- **Narrower reach.** No login journeys, no PDFs, no mobile apps, English only, Windows only, unsigned.
- **No monitoring over time** beyond comparing with your last check, and no team features, integrations, dashboards or API.
- **False positives are likely in the heuristics.** We found and fixed several on the way (keyboard trap in a video frame, reading level on lists), and there will be more.
- **The AI part has never made a real call.**

## What this suggests we do (not done yet)
1. **Measure, do not claim.** Run this tool, axe-core on its own, WAVE and ARC Toolkit on the same 3 to 5 sites, and on our planted-fault pages, and compare what each finds, what each misses and what each gets wrong. Someone with accessibility audit skills should judge the findings. Until then, do not say we are better.
2. **Keep the one-page, in-browser use case out of scope.** The free extensions do it well. Our value is the owner who runs a whole-site check and gets a plain plan.
3. **Borrow ideas worth testing:** ARC's separation of "errors" from "possible issues that need a person" (we have this as method labels), and a quick single-page mode for speed.
4. **Do not copy the "zero false positives" or "80%" style of claim.** We have no data to support either.

## What we did about it (8 December 2026)
After this review we added: owner wording for all 91 axe rules we run (it was 34), numbered boxes on the page for the most serious problems and a Tab-order picture, ready-to-paste ticket text and a CSV, a "links that did not work" section with the page that linked to each, and a counts-only history of past checks. Added on 26 December 2026: one-element guided questions (contrast, links in text, alt text) with a small picture, saved answers and a report section. Still not done: keyboard focus and AI-opinion questions in that style, optional AAA and experimental axe rules, and anything that needs a login or a particular page state. None of this has been compared with the other tools on real sites.
