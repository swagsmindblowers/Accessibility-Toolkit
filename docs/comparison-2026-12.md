# Side-by-side comparison: this toolkit, axe-core and WAVE (December 2026)

**Read this first.** This is one run on a small set of pages, by me, with no accessibility expert judging the findings. It shows where the tools
agree, where they differ, and what I found when I looked closely at a sample of the differences. It does not show which tool is "better".
Nothing was repeated, so run-to-run variation is unknown.

## What was and was not run
| Tool | Run? | How |
|---|---|---|
| This toolkit (version 0.7.0) | Yes | `runAudit` on a list of pages, as the app's Standard check would (reading on, closer look at 3 pages, no AI, no speech) |
| axe-core on its own (4.14.1) | Yes | `@axe-core/playwright`, same rule tags as the toolkit (`wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa, best-practice`) |
| WAVE (WebAIM extension 3.3.4.0) | Yes | The real extension, loaded into Chrome 159 under a virtual display, started on each page through its own start function (what clicking its icon does), results read from the object it builds in the page |
| ARC Toolkit (TPGi) | **No** | It lives in the browser's developer tools and I found no way to drive it from a script |
| Siteimprove extension | **No** | Needs an account and a developer-tools panel; not automatable here |

Important: **the toolkit uses axe-core for its rule checks**, so "toolkit versus axe-core" is partly a comparison of the toolkit with its own engine.
The differences that matter are what the toolkit adds, and what it moves aside (findings inside third-party widgets).

## Pages
- **Planted faults** (20 pages of our own test site). Biased: we planted faults our own checks look for. Useful for "does each tool find the basics", not for "who is better".
- **W3C "Before and After Demonstration"** (4 pages each): the same small site, first with deliberate barriers and then repaired. Public, built for testing.
- **Deque "Mars Commuter" demo** (1 page, the home page): public demo built for testing tools. The other pages I guessed at do not exist and were excluded for every tool.
- **Derbyshire Law Centre** (30 pages from the earlier 100 page audit): a real site you are authorised to test. Run politely (half a second between pages).
Pages that answered with an error were excluded for every tool.

## Headlines (what I think the data supports)
1. **On the basics the tools agree closely.** Missing picture descriptions, missing page language, empty buttons, unlabelled form boxes, missing titles and the other
   core problems were found by axe-core, the toolkit and WAVE alike (for example 122, 122 and 125 picture-description problems on the W3C "before" site). There is no sign
   that any of them misses a common basic problem that another finds.
2. **The toolkit's axe part equals axe-core alone, except it sets aside problems inside third-party widgets** (embedded maps, players, social boxes, reCAPTCHA). On the Derbyshire
   site that moved ARIA problems from a Google widget out of the main list. WAVE and axe-core alone count those as the site's own problems.
3. **The toolkit reports many things neither other tool reports** (rows labelled "Only this toolkit reports"). I read a sample (below); most were real, a few were not.
4. **WAVE finds things the toolkit does not**, and I have to take them seriously:
   - **Script that breaks keyboard use.** On the W3C "before" site every link has `onfocus="blur()"`, so a keyboard user can never keep focus on it. I confirmed in a browser that
     focus does not stay on such a link. WAVE flagged it (as a "JavaScript event handler" alert, 19 times). **axe-core and the toolkit did not report it at all.** That is a serious miss for us.
   - **Text styled to look like a heading but not marked up as one** (WAVE: "possible heading", 11 on the "before" site, 30 on the Derbyshire pages).
   - **Layout tables, menus that navigate on change ("jump menus"), groups of radio buttons or checkboxes with no fieldset and legend, labels that point at nothing, `noscript`, small text.** WAVE has alerts for these; we have nothing.
   - **Colour contrast it decides where axe-core says "needs a person".** On the Derbyshire pages axe-core and the toolkit report 18 contrast failures on 10 pages; WAVE reports 144 elements on 29 pages.
     I checked three of WAVE's items on one page by my own calculation: one clearly fails (3.1 to 1 for text that needs 4.5 to 1) and two sit right at the 4.5 to 1 line. So WAVE's contrast decisions look at least partly right,
     and the toolkit's large "needs a person" pile (1,800 items on the earlier 100 page audit) is something WAVE gives an answer on. How accurate that answer is, I did not establish.
5. **WAVE's counts can be inflated by things a site owner cannot act on.** On the Derbyshire pages WAVE reports 213 "missing label" elements and 30 "empty button" elements. I looked at one page: 5 of 7 missing-label items are
   hidden inputs from Google Translate's own widget, and the "empty button" is a submit button with no text, which browsers label "Submit" by default. The toolkit and axe-core did not report these. WAVE also gives 210 "accesskey" alerts
   and 88 "redundant title" alerts on those 30 pages, which are mostly noise for an owner.
6. **Speed.** Per page, on the planted pages and the Derbyshire pages (the cleanest timings): axe-core alone and WAVE took about 1 to 3 seconds; the toolkit took 2.5 to 6.6 seconds, because it also reads the page, takes pictures of 3 pages, and checks more. All were polite on remote sites. The "per page" figures printed in the tables for the W3C and Mars sets are overstated, because each time also includes the pages that answered 404 and were then excluded.
   The toolkit is slower and does more. I did not measure what part of the time each extra costs.

## What I found when I read a sample of the toolkit-only findings
This is my own reading of the page and its code, not an expert audit. I looked at about 16 findings on the W3C and Deque pages.
- **Clearly right (checked):** "click here" links; two "Read More..." links to different pages; a 343 character picture description; "picture of ..." in a description; a picture description that is a file name ("icecream.jpg"); search boxes labelled only by placeholder text; no skip link; the page does not fit a 320 pixel wide screen (I measured: the page is 800 pixels wide at a 320 pixel window, on both the "before" and the repaired "after" W3C pages).
- **Plausible, not checked in detail:** clipped carousel text, missing keyboard focus marks on 7 links, tab order jumps, text inside carousel pictures.
- **Borderline or wrong:** one "poor description" where the description ("Mars Lander") matches the picture's file name but is a sensible description (false positive); two "contrast over picture" results at 4.2 and 4.3 to 1, an estimate within measurement error of the 4.5 line; target-size warnings on 94 by 20 pixel links (defensible, minor).
So roughly: most reviewed findings right, about one clearly wrong, a few uncertain. That is a small sample, so it does not give a false-positive rate.
I did not review WAVE's or axe-core's unique findings except the ones described above.

## Planted faults (biased, for completeness)
All six faults we planted for axe-class checks (`image-alt`, `label`, `color-contrast`, `html-has-lang`, `document-title`, `button-name`) were found by axe-core, the toolkit and WAVE.
Of the eight we planted for the toolkit's own checks, the toolkit found all eight (by construction), axe-core none, and WAVE some as advisory alerts (for example suspicious links, video and audio present) but not others
(no 320 pixel reflow test, no focus indicator test, no text spacing test, no reading level).

## What this suggests we do (not done)
1. **Add a check for script that breaks keyboard use** (`onfocus="blur()"` and similar, and menus that navigate on change). This is the most important gap and WAVE shows it is real.
2. **Add fake headings, missing fieldset and legend groups, orphaned labels and layout tables** as advisories. Cheap, and WAVE users will expect them.
3. **Decide contrast where axe-core defers**, or at least test the toolkit's own pixel measurement against WAVE's answers on the same elements. Our "needs a person" pile is a weakness while WAVE answers it.
4. **Mark hidden, third-party and default-labelled items as the toolkit already does**, and say so in the report, because this is where we are quieter than WAVE and an owner would otherwise be confused by differing numbers.
5. **Run ARC Toolkit and Siteimprove by hand** on the same pages (the pages are in `compare/pages.mjs`) and have someone with accessibility audit skills judge a sample of every tool's unique findings. Until then, treat this as "different", not "better".

## Limits
One run; one machine; 4 sets of pages (only 30 real pages); WAVE started through its own code rather than a mouse click (I believe equivalent, not proven); no repeat runs; no expert judging; ARC and Siteimprove not run;
element counts across tools are not like for like (WAVE counts items, axe-core counts nodes, our grouping differs) so the tables show pages and elements side by side without ranking them.
Raw results and the scripts are in `compare/` so the run can be repeated.

## The tables
Each row is a problem more than one tool can test for. "not found" means that tool reported none on those pages. "no matching WAVE item" means WAVE has no check I could match to that axe rule.

### planted (20 pages)

Time: this toolkit: 50 s (2.5 s per page); axe-core alone: 19 s (0.9 s per page); WAVE extension: 22 s (1.1 s per page).

Problems that more than one tool can test for (same thing, matched by hand):

| What | axe-core alone | this toolkit (its axe part) | WAVE |
|---|---|---|---|
| target-size | 2 pages, 29 elements | 2 pages, 29 elements | no matching WAVE item |
| region | 1 pages, 9 elements | 1 pages, 9 elements | not found |
| color-contrast | 1 pages, 1 elements | 1 pages, 1 elements | 2 pages, 2 elements |
| label | 1 pages, 1 elements | 1 pages, 1 elements | 1 pages, 2 elements |
| document-title | 1 pages, 1 elements | 1 pages, 1 elements | 1 pages, 1 elements |
| heading-order | 1 pages, 1 elements | 1 pages, 1 elements | 1 pages, 1 elements |
| html-has-lang | 1 pages, 1 elements | 1 pages, 1 elements | 1 pages, 1 elements |
| image-alt | 1 pages, 1 elements | 1 pages, 1 elements | 1 pages, 1 elements |
| button-name | 1 pages, 1 elements | 1 pages, 1 elements | 1 pages, 1 elements |
| landmark-one-main | 1 pages, 1 elements | 1 pages, 1 elements | no matching WAVE item |
| image-redundant-alt | 1 pages, 1 elements | 1 pages, 1 elements | no matching WAVE item |
| aria-command-name | 1 pages, 1 elements | not found | no matching WAVE item |
| aria-dialog-name | 1 pages, 1 elements | not found | no matching WAVE item |
| label-content-name-mismatch | 1 pages, 1 elements | 1 pages, 1 elements | no matching WAVE item |

Only this toolkit reports (its own checks, not axe rules): no-skip-link (8 pages), reflow-320 (6 pages), poor-alt-text (3 pages), video-no-captions-track (2 pages), no-focus-indicator (2 pages), audio-description-check (2 pages), generic-link-text (1 pages), placeholder-only-label (1 pages), pdf-links (1 pages), target-size-small (1 pages), text-in-image-not-in-alt (1 pages), text-spacing-clipping (1 pages), input-boundary-contrast (1 pages), reading-level (1 pages), embedded-media-captions (1 pages), audio-autoplay (1 pages), autoplay-motion (1 pages), audio-no-transcript (1 pages), link-purpose-duplicate (1 pages), label-in-name (1 pages), reading-order-mismatch (1 pages).

Inside third-party widgets, kept apart by this toolkit: axe:aria-command-name (1 pages), axe:aria-dialog-name (1 pages), custom:reflow-320 (1 pages).

WAVE items with no axe rule to match: none. WAVE alerts (advisory) with no match: link_suspicious (1), link_pdf (1), event_handler (1), html5_video_audio (12), alt_redundant (1), alt_suspicious (3), alt_long (1), link_redundant (4), audio_video (1), youtube_video (2).

### w3c-bad-before (4 pages)

Time: this toolkit: 25 s (6.4 s per page); axe-core alone: 10 s (2.5 s per page); WAVE extension: 9 s (2.3 s per page).

Problems that more than one tool can test for (same thing, matched by hand):

| What | axe-core alone | this toolkit (its axe part) | WAVE |
|---|---|---|---|
| image-alt | 4 pages, 122 elements | 4 pages, 122 elements | 4 pages, 125 elements |
| region | 4 pages, 54 elements | 4 pages, 54 elements | 4 pages, 4 elements |
| link-name | 4 pages, 19 elements | 4 pages, 19 elements | not found |
| color-contrast | 2 pages, 11 elements | 2 pages, 11 elements | 2 pages, 11 elements |
| label | 1 pages, 11 elements | 1 pages, 11 elements | 1 pages, 11 elements |
| target-size | 4 pages, 8 elements | 4 pages, 8 elements | no matching WAVE item |
| select-name | 4 pages, 5 elements | 4 pages, 5 elements | 4 pages, 5 elements |
| html-has-lang | 4 pages, 4 elements | 4 pages, 4 elements | 4 pages, 4 elements |
| landmark-one-main | 4 pages, 4 elements | 4 pages, 4 elements | no matching WAVE item |
| empty-table-header | 1 pages, 1 elements | 1 pages, 1 elements | 1 pages, 1 elements |

Only this toolkit reports (its own checks, not axe rules): reflow-320 (4 pages), poor-alt-text (4 pages), generic-link-text (1 pages), link-purpose-duplicate (1 pages), target-size-small (1 pages).

Inside third-party widgets, kept apart by this toolkit: none.

WAVE items with no axe rule to match: none. WAVE alerts (advisory) with no match: alt_suspicious (2), alt_long (4), heading_possible (11), link_suspicious (2), link_redundant (8), noscript (8), event_handler (19), javascript_jumpmenu (4), text_small (4), table_layout (54), table_caption_possible (5), text_justified (1), underline (1), fieldset_missing (2).

Pages a tool could not check: toolkit: https://www.w3.org/WAI/demos/bad/before/learning.html

### w3c-bad-after (4 pages)

Time: this toolkit: 45 s (11.3 s per page); axe-core alone: 9 s (2.3 s per page); WAVE extension: 9 s (2.3 s per page).

Problems that more than one tool can test for (same thing, matched by hand):

| What | axe-core alone | this toolkit (its axe part) | WAVE |
|---|---|---|---|
| region | 4 pages, 65 elements | 4 pages, 65 elements | 4 pages, 4 elements |
| target-size | 4 pages, 8 elements | 4 pages, 8 elements | no matching WAVE item |
| landmark-one-main | 4 pages, 4 elements | 4 pages, 4 elements | no matching WAVE item |
| empty-table-header | 1 pages, 1 elements | 1 pages, 1 elements | 1 pages, 1 elements |
| label-title-only | 1 pages, 1 elements | 1 pages, 1 elements | no matching WAVE item |

Only this toolkit reports (its own checks, not axe rules): reflow-320 (4 pages), reading-level (2 pages), target-size-small (1 pages).

Inside third-party widgets, kept apart by this toolkit: none.

WAVE items with no axe rule to match: none. WAVE alerts (advisory) with no match: link_redundant (10), noscript (4), text_small (4), label_title (1).

Pages a tool could not check: toolkit: https://www.w3.org/WAI/demos/bad/after/learning.html

### deque-mars (1 pages)

Time: this toolkit: 22 s (22.3 s per page); axe-core alone: 12 s (12.3 s per page); WAVE extension: 12 s (11.7 s per page).

Problems that more than one tool can test for (same thing, matched by hand):

| What | axe-core alone | this toolkit (its axe part) | WAVE |
|---|---|---|---|
| region | 1 pages, 42 elements | 1 pages, 38 elements | not found |
| target-size | 1 pages, 23 elements | 1 pages, 23 elements | no matching WAVE item |
| link-name | 1 pages, 8 elements | 1 pages, 8 elements | 1 pages, 7 elements |
| color-contrast | 1 pages, 6 elements | 1 pages, 6 elements | 1 pages, 10 elements |
| image-alt | 1 pages, 4 elements | 1 pages, 4 elements | 1 pages, 4 elements |
| tabindex | 1 pages, 4 elements | 1 pages, 4 elements | no matching WAVE item |
| select-name | 1 pages, 2 elements | 1 pages, 2 elements | 1 pages, 12 elements |
| button-name | 1 pages, 2 elements | 1 pages, 1 elements | 1 pages, 5 elements |
| html-has-lang | 1 pages, 1 elements | 1 pages, 1 elements | 1 pages, 1 elements |
| aria-allowed-attr | 1 pages, 1 elements | not found | no matching WAVE item |
| aria-prohibited-attr | 1 pages, 1 elements | not found | no matching WAVE item |
| frame-title | 1 pages, 1 elements | 1 pages, 1 elements | no matching WAVE item |
| landmark-unique | 1 pages, 1 elements | 1 pages, 1 elements | no matching WAVE item |
| link-in-text-block | 1 pages, 1 elements | 1 pages, 1 elements | no matching WAVE item |
| label | not found | not found | 1 pages, 5 elements |

Only this toolkit reports (its own checks, not axe rules): placeholder-only-label (1 pages), embedded-media-captions (1 pages), pdf-links (1 pages), no-skip-link (1 pages), tab-order-jump (1 pages), no-focus-indicator (1 pages), reflow-320 (1 pages), text-spacing-clipping (1 pages), audio-description-check (1 pages), poor-alt-text (1 pages), contrast-over-image (1 pages), target-size-small (1 pages), text-in-image-not-in-alt (1 pages), images-of-text (1 pages).

Inside third-party widgets, kept apart by this toolkit: axe:aria-allowed-attr (1 pages), axe:aria-prohibited-attr (1 pages), axe:button-name (1 pages), axe:region (1 pages).

WAVE items with no axe rule to match: label_multiple (1). WAVE alerts (advisory) with no match: label_orphaned (5), fieldset_missing (3), legend_missing (3), link_redundant (45), link_pdf (2), javascript_jumpmenu (5), tabindex (10), title_redundant (3), table_layout (4), youtube_video (4).

Pages a tool could not check: toolkit: https://dequeuniversity.com/demo/mars/shop; toolkit: https://dequeuniversity.com/demo/mars/contact

### dlc (30 pages)

Time: this toolkit: 197 s (6.6 s per page); axe-core alone: 83 s (2.8 s per page); WAVE extension: 71 s (2.4 s per page).

Problems that more than one tool can test for (same thing, matched by hand):

| What | axe-core alone | this toolkit (its axe part) | WAVE |
|---|---|---|---|
| region | 30 pages, 394 elements | 30 pages, 402 elements | 1 pages, 1 elements |
| link-in-text-block | 30 pages, 61 elements | 30 pages, 61 elements | no matching WAVE item |
| color-contrast | 10 pages, 18 elements | 10 pages, 18 elements | 29 pages, 144 elements |
| heading-order | 16 pages, 17 elements | 14 pages, 15 elements | 16 pages, 17 elements |
| aria-command-name | 2 pages, 8 elements | not found | no matching WAVE item |
| aria-allowed-attr | 2 pages, 3 elements | not found | no matching WAVE item |
| aria-prohibited-attr | 2 pages, 3 elements | not found | no matching WAVE item |
| button-name | 2 pages, 2 elements | not found | 30 pages, 30 elements |
| select-name | 2 pages, 2 elements | 2 pages, 2 elements | 2 pages, 2 elements |
| aria-hidden-focus | 1 pages, 2 elements | 1 pages, 2 elements | no matching WAVE item |
| landmark-one-main | 1 pages, 2 elements | 1 pages, 1 elements | no matching WAVE item |
| empty-heading | 2 pages, 2 elements | 2 pages, 2 elements | no matching WAVE item |
| aria-dialog-name | 2 pages, 2 elements | not found | no matching WAVE item |
| label | not found | not found | 30 pages, 213 elements |

Only this toolkit reports (its own checks, not axe rules): no-skip-link (30 pages), no-focus-indicator (30 pages), poor-alt-text (30 pages), reading-level (7 pages), input-boundary-contrast (6 pages), pdf-links (4 pages), text-in-image-not-in-alt (3 pages), contrast-over-image (2 pages), link-purpose-duplicate (2 pages), embedded-media-captions (2 pages), audio-description-check (2 pages), images-of-text (1 pages), tab-order-jump (1 pages), generic-link-text (1 pages).

Inside third-party widgets, kept apart by this toolkit: axe:landmark-one-main (1 pages), custom:reflow-320 (3 pages), axe:aria-command-name (2 pages), axe:aria-dialog-name (2 pages), axe:heading-order (2 pages), custom:no-focus-indicator (2 pages), axe:aria-allowed-attr (2 pages), axe:aria-prohibited-attr (2 pages), axe:button-name (2 pages).

WAVE items with no axe rule to match: heading_empty (2). WAVE alerts (advisory) with no match: label_orphaned (90), fieldset_missing (30), heading_possible (30), link_redundant (34), accesskey (210), title_redundant (88), link_pdf (12), noscript (2), link_internal_broken (10), text_small (6), table_layout (2), youtube_video (4), link_suspicious (1), underline (3).

