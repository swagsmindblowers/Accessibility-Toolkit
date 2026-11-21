# Derbyshire Law Centre audit, second run: plain-English summary

Run date: 21 November 2026. Pages scanned: 30 (limit 30). Full detail is in `report.md` and `results.json` in this folder. `crawl-debug.log` lists every link the crawler saw and what it did with it.

This is an automated check. It finds some real problems and misses many others. It does not show that the site is accessible or that it meets any standard.

## An important caveat about the comparison

The first run's files (`dlc-audit/report.md` and `results.json`) were not in the files I was given, so I could not compare against them directly. Instead I re-ran the original, unchanged version of the tool against the live site with the same settings (`--max-pages 15`). It gave 8 pages, the same page list, the same "div, div" text-spacing evidence and the same 157-word reading score you described, so it matches your first run closely. All comparisons below are against that re-run, not your original file. If you send the original files I can redo the comparison.

## Why the first run only saw 8 pages

The site redirects `www.derbyshirelawcentre.org.uk` to `derbyshirelawcentre.org.uk`. The tool treated the two as different websites. Every menu link on the site uses the non-www address, so the tool skipped all of them as "another site". The pages it did reach (search, Find Us) were reached only because their links were written without a domain name.

It was not caused by menu links built with JavaScript, and it was not caused by a filter. The menu links are in the page code as soon as the page loads, and the logs show the tool seeing them. I did not add any "wait for the menu" or "hover the menu" code, because there is nothing to wait for.

## Pages now covered

30 pages across 16 parts of the site, including the four you named: About Us (2 pages), Get Help (3 pages under `/advice-category/`), News & Events (2), Projects (2). Also covered: Contact Us and Find Us (the map page), the contact forms, volunteering, advice links, testimonials and the map location pages.

This is still a sample. The sitemap lists 154 addresses, and 142 known pages were not scanned. Raise `--max-pages` to cover more. Pages that differ only by their query string (for example the five Find Us "?location=" pages) are counted as one page by default, so only one was scanned.

One link on the site is broken: `/about-us/housing-law-practitioners-group/` returns "not found". It is linked from `/advice-category/housing-and-homelessness/`.

## Issues found on the way

New in this run (not seen in the first):
- **Horizontal scrolling on a small screen** on the three contact forms. The cause is the reCAPTCHA box, which is a fixed 304 pixels wide.
- **A "Read More" link** with no useful name on `/advice-link/`.
- **Empty headings** on `/about-us/` and `/advice-link/`.
- **PDF links** on 4 pages (12 links). The tool does not test the PDFs themselves, so someone needs to open them.
- **YouTube videos** on 2 pages. Someone needs to check the captions and transcripts.
- **Colour contrast** now shows on 10 pages instead of 1, simply because more pages were scanned.

The biggest finding: **keyboard focus is not visible on almost any link.** 886 of 942 tab stops (about 94 per cent) showed no change when focused. I checked this by eye on three kinds of element (the logo, a phone number and the "Get Help" menu link). The before and after pictures were identical, so people who use the keyboard cannot see where they are. The site's styles switch the focus outline off. Form fields do show a change, because browsers draw their own. This is probably one fix in one stylesheet, not 886 separate problems.

Other things that are real but probably have a single cause: no working skip link (a "Skip Destination" link exists in the page code but keyboard users never reach it, so a keyboard user has to tab through the header first), and the same "ESP Projects" credit link in the footer failing the "links must not rely on colour alone" check (29 of the 61 hits are that one link).

## What disappeared from the first run, and why

- **Google Maps problems** (`aria-command-name`, `aria-dialog-name`): not fixed. They now appear in a separate "Third-party widgets" section, because they sit inside the embedded map. Eight issues are listed there in total, including some in the embedded Facebook box.
- **Text-spacing clipping** on 8 pages: the first run only said "div, div", so I cannot say what those were. The tool now ignores boxes that were already cutting text off before the spacing was changed. The only real hit I saw was the testimonial carousel on the home page, and it appeared in one of my runs and not the other, so treat it as unreliable.
- **Missing field label (`select-name`)** dropped from 6 pages to 2. That is not a fix. The five extra pages were the "?location=" copies of the Find Us page. The unlabelled "directionsTo" drop-down is still on `/contact-us/find-us/` and `/google-maps/140/`.
- **One `landmark-one-main` hit** moved to third-party because it was inside the Facebook box. The home page still has no main landmark.

## What I think are false positives or weak findings

- **Reading level of 21.6** on `/about-us/management-committee/`. It is a list of names and short biographies with few full stops, which makes the sentences look enormously long. Ignore it. In general the score was only worked out for 8 of 30 pages (the others have under 300 words). The scores of 11 to 15 are a rough guide only.
- **Text-spacing on the home page carousel**: unreliable, see above.
- **Horizontal scrolling caused by reCAPTCHA**: the problem is real on a phone, but the cause is Google's box. It sits outside my third-party rules, so it is listed under the site's own problems. Arguably it belongs with the third-party ones.
- **"Region" (402 elements)**: real, but it is the same page layout repeated on every page, so it counts once in practice.
- **Colour contrast**: 18 hits are definite. 626 more elements are in "needs a person to check", where the tool could not decide.

I removed one false positive from my own work during this run: a "keyboard trap" on two advice pages. It was caused by the YouTube player, because the tool cannot see inside a video frame and mistook normal tabbing through its buttons for being stuck. That is fixed and covered by a test, and it is not in these results.

## Not tested

Screen readers, caption accuracy, document accessibility, anything behind a login, and the 142 pages not scanned.
