# Accessibility audit: https://www.derbyshirelawcentre.org.uk

Run: 2026-11-21 10:28 UTC. Pages scanned: 30. Pages that failed to load: 1.

> This is an automated and heuristic audit. It finds a portion of real problems. It does not show the site is accessible or compliant, and the result must not be used to claim conformance. See "What this cannot tell you".

## How much of the site was covered

- Followed links on the same site (a www and non-www address count as one site). Limit: 30 pages.
- Sitemap used: https://derbyshirelawcentre.org.uk/wp-sitemap.xml, listing 154 addresses.
- Stopped at the limit with 142 more page(s) known but not scanned. Raise --max-pages to cover them.
- 5 address(es) that differ only by their query string (the part after "?") were counted as the same page and not scanned separately. Use --keep-query to scan each one.
- Could not scan https://derbyshirelawcentre.org.uk/about-us/housing-law-practitioners-group/: HTTP 404

## Summary

| Severity | Distinct issues |
|---|---|
| Critical | 1 |
| High | 5 |
| Medium | 5 |
| Low | 1 |
| Advisory | 3 |

**Issues by group affected** (issues can affect more than one group): blind 9, motor 8, cognitive 4, low-vision 4

8 further issue(s) sit inside third-party widgets and are listed separately under "Third-party widgets". They are not counted above.

## Issues, most serious first

### Critical

**Select element must have an accessible name** (axe rule `select-name`)
- Affects: blind, cognitive, motor. WCAG: 4.1.2.
- Found on 2 page(s), 2 element(s).
- How to fix: https://dequeuniversity.com/rules/axe/4.14/select-name?application=playwright
- Where:
  - https://derbyshirelawcentre.org.uk/google-maps/140/
    - Selector: `#directionsTo`
    - HTML: `<select name="directionsTo" id="directionsTo" class="margin-bottom-20">`
  - https://derbyshirelawcentre.org.uk/contact-us/find-us/
    - Selector: `#directionsTo`
    - HTML: `<select name="directionsTo" id="directionsTo" class="margin-bottom-20">`

### High

**Elements with no visible focus change** (custom check `no-focus-indicator`)
- Affects: motor, low-vision, blind. WCAG: 2.4.7.
- Found on 30 page(s), 886 element(s).
- Where:
  - https://derbyshirelawcentre.org.uk/
    - Selector: `#site-logo-link`
    - HTML: `<a id="site-logo-link" rel="home" title="Derbyshire Law Centre®" href="/"> <img src="https://derbyshirelawcentre.org.uk/wp-content/themes/dlc-custom/images/dlc-logo.png" srcset="https://derbyshirelawc`
  - https://derbyshirelawcentre.org.uk/
    - Selector: `div.hide_mobile.hide_tablet:nth-of-type(1) > a:nth-of-type(1)`
    - HTML: `<a href="https://twitter.com/DerbyshireLC" title="Follow us on Twitter" target="_blank"> <img src="https://derbyshirelawcentre.org.uk/wp-content/themes/dlc-custom/images/icon-twitter.png " style="back`
  - https://derbyshirelawcentre.org.uk/
    - Selector: `div.hide_mobile.hide_tablet:nth-of-type(1) > a:nth-of-type(2)`
    - HTML: `<a href="https://www.facebook.com/derbyshirelawcentre" title="Follow us on Facebook" target="_blank"> <img src="https://derbyshirelawcentre.org.uk/wp-content/themes/dlc-custom/images/icon-facebook.png`
  - https://derbyshirelawcentre.org.uk/
    - Selector: `div.mobile-tel.free-phone:nth-of-type(2) > a.mobile-tel-num.highlight-text-color`
    - HTML: `<a class="mobile-tel-num highlight-text-color" href="tel:+44-800-707-6990">0800 707 6990</a>`
  - https://derbyshirelawcentre.org.uk/
    - Selector: `div.mobile-tel.mobile-clear:nth-of-type(3) > a.mobile-tel-num.highlight-text-color`
    - HTML: `<a class="mobile-tel-num highlight-text-color" href="tel:+44-1246-550-674">01246 550 674</a>`
  - ...and 881 more element(s). results.json holds up to 5 per page.

**Links must be distinguishable without relying on color** (axe rule `link-in-text-block`)
- Affects: low-vision. WCAG: 1.4.1.
- Found on 30 page(s), 61 element(s).
- How to fix: https://dequeuniversity.com/rules/axe/4.14/link-in-text-block?application=playwright
- Where:
  - https://derbyshirelawcentre.org.uk/
    - Selector: `.esplink > a[target="_blank"]`
    - HTML: `<a href="https://espprojects.co.uk/web-design/" target="_blank">ESP Projects</a>`
  - https://derbyshirelawcentre.org.uk/advice-category/housing-repair-advice-service/
    - Selector: `.esplink > a[target="_blank"]`
    - HTML: `<a href="https://espprojects.co.uk/web-design/" target="_blank">ESP Projects</a>`
  - https://derbyshirelawcentre.org.uk/projects/
    - Selector: `.esplink > a[target="_blank"]`
    - HTML: `<a href="https://espprojects.co.uk/web-design/" target="_blank">ESP Projects</a>`
  - https://derbyshirelawcentre.org.uk/news-events/employment-tribunal-fees-update/
    - Selector: `.esplink > a[target="_blank"]`
    - HTML: `<a href="https://espprojects.co.uk/web-design/" target="_blank">ESP Projects</a>`
  - https://derbyshirelawcentre.org.uk/contact-us/
    - Selector: `.esplink > a[target="_blank"]`
    - HTML: `<a href="https://espprojects.co.uk/web-design/" target="_blank">ESP Projects</a>`
  - ...and 56 more element(s). results.json holds up to 5 per page.

**Elements must meet minimum color contrast ratio thresholds** (axe rule `color-contrast`)
- Affects: low-vision, cognitive. WCAG: 1.4.3.
- Found on 10 page(s), 18 element(s).
- How to fix: https://dequeuniversity.com/rules/axe/4.14/color-contrast?application=playwright
- Where:
  - https://derbyshirelawcentre.org.uk/news-events/employment-tribunal-fees-update/
    - Selector: `time`
    - HTML: `<time datetime="2017-08-30T15:58:56+01:00"> Wednesday 30th August 2017 </time>`
  - https://derbyshirelawcentre.org.uk/advice-link/gov-uk-visas-immigration/
    - Selector: `time`
    - HTML: `<time datetime="2015-04-09T16:03:59+01:00"> Thursday 9th April 2015 </time>`
  - https://derbyshirelawcentre.org.uk/testimonial/anonymous/
    - Selector: `time`
    - HTML: `<time datetime="2015-04-10T10:07:25+01:00"> Friday 10th April 2015 </time>`
  - https://derbyshirelawcentre.org.uk/forms/contact-us/
    - Selector: `time`
    - HTML: `<time datetime="2015-03-24T15:40:51+00:00"> Tuesday 24th March 2015 </time>`
  - https://derbyshirelawcentre.org.uk/google-map-locations/derbyshire-law-centre/
    - Selector: `time`
    - HTML: `<time datetime="2026-03-31T11:46:48+01:00"> Tuesday 31st March 2026 </time>`
  - ...and 13 more element(s). results.json holds up to 5 per page.

**Horizontal scrolling at 320px wide (400% zoom equivalent)** (custom check `reflow-320`)
- Affects: low-vision, motor. WCAG: 1.4.10.
- Found on 3 page(s), 3 element(s).
- Where:
  - https://derbyshirelawcentre.org.uk/contact-us/
    - Selector: `div.g-recaptcha > div`
    - HTML: `<div style="width: 304px; height: 78px;"><div><iframe title="reCAPTCHA" width="304" height="78" role="presentation" name="a-3wift5jnuv5u" frameborder="0" scrolling="no" sandbox="allow-forms allow-popu`
  - https://derbyshirelawcentre.org.uk/forms/contact-us/
    - Selector: `div.g-recaptcha > div`
    - HTML: `<div style="width: 304px; height: 78px;"><div><iframe title="reCAPTCHA" width="304" height="78" role="presentation" name="a-aj4g5e3mw3qp" frameborder="0" scrolling="no" sandbox="allow-forms allow-popu`
  - https://derbyshirelawcentre.org.uk/volunteer-contact-form/
    - Selector: `div.g-recaptcha > div`
    - HTML: `<div style="width: 304px; height: 78px;"><div><iframe title="reCAPTCHA" width="304" height="78" role="presentation" name="a-ws4ajdhzpyug" frameborder="0" scrolling="no" sandbox="allow-forms allow-popu`

**ARIA hidden element must not be focusable or contain focusable elements** (axe rule `aria-hidden-focus`)
- Affects: blind, motor. WCAG: 4.1.2.
- Found on 1 page(s), 2 element(s).
- How to fix: https://dequeuniversity.com/rules/axe/4.14/aria-hidden-focus?application=playwright
- Where:
  - https://derbyshirelawcentre.org.uk/
    - Selector: `li[aria-hidden="true"]:nth-child(2)`
    - HTML: `<li aria-hidden="true"><button type="button" data-role="none">2</button></li>`
  - https://derbyshirelawcentre.org.uk/
    - Selector: `li[aria-hidden="true"]:nth-child(3)`
    - HTML: `<li aria-hidden="true"><button type="button" data-role="none">3</button></li>`

### Medium

**All page content should be contained by landmarks** (axe rule `region`)
- Affects: motor, blind. WCAG: n/a.
- Found on 30 page(s), 402 element(s).
- How to fix: https://dequeuniversity.com/rules/axe/4.14/region?application=playwright
- Where:
  - https://derbyshirelawcentre.org.uk/
    - Selector: `#site-information`
    - HTML: `<div id="site-information" class="column-group clear-row h-spacing-0 v-spacing-0 desktop-table-group tablet-table-group mobile-width-1of1 custom-v-align-bottom block-spacing-40 mobile-block-spacing-20`
  - https://derbyshirelawcentre.org.uk/
    - Selector: `a[rel="privacy-policy"]`
    - HTML: `<a rel="privacy-policy" href="https://derbyshirelawcentre.org.uk/" aria-current="page">Get Help</a>`
  - https://derbyshirelawcentre.org.uk/
    - Selector: `#menu-item-114 > a`
    - HTML: `<a href="https://derbyshirelawcentre.org.uk/about-us/">About Us</a>`
  - https://derbyshirelawcentre.org.uk/
    - Selector: `#menu-item-23`
    - HTML: `<li id="menu-item-23" class="menu-item menu-item-type-post_type menu-item-object-page menu-item-23"><a href="https://derbyshirelawcentre.org.uk/news-events/">News &amp; Events</a></li>`
  - https://derbyshirelawcentre.org.uk/
    - Selector: `#menu-item-310 > a`
    - HTML: `<a href="https://derbyshirelawcentre.org.uk/projects/">Projects</a>`
  - ...and 397 more element(s). results.json holds up to 5 per page.

**No skip-to-content link as first tab stop** (custom check `no-skip-link`)
- Affects: blind, motor. WCAG: 2.4.1.
- Found on 30 page(s), 30 element(s).
- Where:
  - https://derbyshirelawcentre.org.uk/
    - Selector: `#site-logo-link`
    - HTML: `<a id="site-logo-link" rel="home" title="Derbyshire Law Centre®" href="/"> <img src="https://derbyshirelawcentre.org.uk/wp-content/themes/dlc-custom/images/dlc-logo.png" srcset="https://derbyshirelawc`
  - https://derbyshirelawcentre.org.uk/advice-category/housing-repair-advice-service/
    - Selector: `#site-logo-link`
    - HTML: `<a id="site-logo-link" rel="home" title="Derbyshire Law Centre®" href="/"> <img src="https://derbyshirelawcentre.org.uk/wp-content/themes/dlc-custom/images/dlc-logo.png" srcset="https://derbyshirelawc`
  - https://derbyshirelawcentre.org.uk/projects/
    - Selector: `#site-logo-link`
    - HTML: `<a id="site-logo-link" rel="home" title="Derbyshire Law Centre®" href="/"> <img src="https://derbyshirelawcentre.org.uk/wp-content/themes/dlc-custom/images/dlc-logo.png" srcset="https://derbyshirelawc`
  - https://derbyshirelawcentre.org.uk/news-events/employment-tribunal-fees-update/
    - Selector: `#site-logo-link`
    - HTML: `<a id="site-logo-link" rel="home" title="Derbyshire Law Centre®" href="/"> <img src="https://derbyshirelawcentre.org.uk/wp-content/themes/dlc-custom/images/dlc-logo.png" srcset="https://derbyshirelawc`
  - https://derbyshirelawcentre.org.uk/contact-us/
    - Selector: `#site-logo-link`
    - HTML: `<a id="site-logo-link" rel="home" title="Derbyshire Law Centre®" href="/"> <img src="https://derbyshirelawcentre.org.uk/wp-content/themes/dlc-custom/images/dlc-logo.png" srcset="https://derbyshirelawc`
  - ...and 25 more element(s). results.json holds up to 5 per page.

**Heading levels should only increase by one** (axe rule `heading-order`)
- Affects: blind, cognitive. WCAG: n/a.
- Found on 14 page(s), 15 element(s).
- How to fix: https://dequeuniversity.com/rules/axe/4.14/heading-order?application=playwright
- Where:
  - https://derbyshirelawcentre.org.uk/advice-category/housing-repair-advice-service/
    - Selector: `.widget-title`
    - HTML: `<h3 class="widget-title">Our Services</h3>`
  - https://derbyshirelawcentre.org.uk/projects/
    - Selector: `.background-color_0 > .v-align-group-middle.v-spacing-0.clear-row > .v-align-content.responsive.column > .column-container > h3`
    - HTML: `<h3>Step Into Work</h3>`
  - https://derbyshirelawcentre.org.uk/contact-us/
    - Selector: `#page-loop > h3`
    - HTML: `<h3>Send a Message</h3>`
  - https://derbyshirelawcentre.org.uk/about-us/
    - Selector: `h3:nth-child(2)`
    - HTML: `<h3>Our Story</h3>`
  - https://derbyshirelawcentre.org.uk/support-dlc/volunteering-at-the-law-centre/
    - Selector: `h3:nth-child(2)`
    - HTML: `<h3 style="text-align: left;">Do you want to volunteer with us?</h3>`
  - ...and 10 more element(s). results.json holds up to 5 per page.

**Document should have one main landmark** (axe rule `landmark-one-main`)
- Affects: blind. WCAG: n/a.
- Found on 1 page(s), 1 element(s).
- How to fix: https://dequeuniversity.com/rules/axe/4.14/landmark-one-main?application=playwright
- Where:
  - https://derbyshirelawcentre.org.uk/
    - Selector: `html`
    - HTML: `<html class="js" lang="en-GB" style="height: 100%;">`

**Links with vague text ("click here", "read more")** (custom check `generic-link-text`)
- Affects: blind, cognitive, motor. WCAG: 2.4.4.
- Found on 1 page(s), 1 element(s).
- Where:
  - https://derbyshirelawcentre.org.uk/advice-link/
    - Selector: `a.read-more.button`
    - HTML: `<a href="https://derbyshirelawcentre.org.uk/advice-link/employment-tribunal/" class="read-more button">Read More</a>`

### Low

**Headings should not be empty** (axe rule `empty-heading`)
- Affects: blind, motor. WCAG: n/a.
- Found on 2 page(s), 2 element(s).
- How to fix: https://dequeuniversity.com/rules/axe/4.14/empty-heading?application=playwright
- Where:
  - https://derbyshirelawcentre.org.uk/about-us/
    - Selector: `h3:nth-child(27)`
    - HTML: `<h3></h3>`
  - https://derbyshirelawcentre.org.uk/advice-link/
    - Selector: `.entry-summary > h4`
    - HTML: `<h4></h4>`

### Advisory

**Main text reads above a lower-secondary level** (custom check `reading-level`)
- Affects: cognitive, language. WCAG: 3.1.5.
- Found on 8 page(s), 8 element(s). Advisory: needs human judgement.
- Where:
  - https://derbyshirelawcentre.org.uk/advice-category/housing-repair-advice-service/
    - Selector: `body.archive.tax-advice-link_category`
    - HTML: `<body class="archive tax-advice-link_category term-housing-repair-advice-service term-40 nav-id-2685 parent-nav-id-24 root-nav-id-24 site-id-1" style="position: relative; min-height: 100%; top: 0px;">` (starts: "Working to protect your legal rights Housing Repair Advice Service Hou...")
  - https://derbyshirelawcentre.org.uk/about-us/
    - Selector: `body.page-template-default.page`
    - HTML: `<body class="page-template-default page page-id-25 page-parent nav-id-114 root-nav-id-114 site-id-1" style="position: relative; min-height: 100%; top: 0px;"></body>` (starts: "Working to protect your legal rights Housing Repair Advice Service Hou...")
  - https://derbyshirelawcentre.org.uk/support-dlc/volunteering-at-the-law-centre/
    - Selector: `body.page-template-default.page`
    - HTML: `<body class="page-template-default page page-id-53 page-child parent-pageid-1649 nav-id-116 parent-nav-id-1686 root-nav-id-1686 site-id-1" style="position: relative; min-height: 100%; top: 0px;"></bod` (starts: "Working to protect your legal rights Housing Repair Advice Service Hou...")
  - https://derbyshirelawcentre.org.uk/support-dlc/become-a-member/
    - Selector: `body.page-template-default.page`
    - HTML: `<body class="page-template-default page page-id-2462 page-child parent-pageid-1649 nav-id-2465 parent-nav-id-1686 root-nav-id-1686 site-id-1" style="position: relative; min-height: 100%; top: 0px;"></` (starts: "Working to protect your legal rights Housing Repair Advice Service Hou...")
  - https://derbyshirelawcentre.org.uk/advice-category/housing-and-homelessness/
    - Selector: `body.archive.tax-advice-link_category`
    - HTML: `<body class="archive tax-advice-link_category term-housing-and-homelessness term-9 nav-id-2686 parent-nav-id-24 root-nav-id-24 site-id-1" style="position: relative; min-height: 100%; top: 0px;"></body` (starts: "Working to protect your legal rights Housing Repair Advice Service Hou...")
  - ...and 3 more element(s). results.json holds up to 5 per page.

**PDF documents linked: accessibility of the files is not tested here** (custom check `pdf-links`)
- Affects: blind, cognitive. WCAG: n/a.
- Found on 4 page(s), 12 element(s). Advisory: needs human judgement.
- Where:
  - https://derbyshirelawcentre.org.uk/about-us/
    - Selector: `p:nth-of-type(17) > a`
    - HTML: `<a href="https://derbyshirelawcentre.org.uk/wp-content/uploads/2026/01/Derbyshire-Law-Centre-2025-Accounts.pdf">Derbyshire Law Centre 2025 – Accounts</a>`
  - https://derbyshirelawcentre.org.uk/support-dlc/volunteering-at-the-law-centre/
    - Selector: `p:nth-of-type(4) > a:nth-of-type(1)`
    - HTML: `<a href="https://derbyshirelawcentre.org.uk/wp-content/uploads/2023/11/Assessor-Role-Description-and-Person-Spec-2023.pdf">Assessment</a>`
  - https://derbyshirelawcentre.org.uk/support-dlc/volunteering-at-the-law-centre/
    - Selector: `p:nth-of-type(4) > a:nth-of-type(2)`
    - HTML: `<a href="https://derbyshirelawcentre.org.uk/wp-content/uploads/2023/11/Feedback-and-Evaluation-Role-Description-and-Person-Spec-2023.pdf">Feedback and Evaluation</a>`
  - https://derbyshirelawcentre.org.uk/support-dlc/volunteering-at-the-law-centre/
    - Selector: `p:nth-of-type(4) > a:nth-of-type(3)`
    - HTML: `<a href="https://derbyshirelawcentre.org.uk/wp-content/uploads/2023/11/Comms-and-Events-Role-Description-and-Person-Spec-2023.pdf">Communication and Events</a>`
  - https://derbyshirelawcentre.org.uk/support-dlc/volunteering-at-the-law-centre/
    - Selector: `p:nth-of-type(4) > a:nth-of-type(4)`
    - HTML: `<a href="https://derbyshirelawcentre.org.uk/wp-content/uploads/2023/11/Administrator-Role-Description-and-Person-Spec-2023.pdf">Administration</a>`
  - ...and 7 more element(s). results.json holds up to 5 per page.

**Embedded video/audio: captions and transcript need checking by a person** (custom check `embedded-media-captions`)
- Affects: deaf. WCAG: 1.2.1, 1.2.2.
- Found on 2 page(s), 3 element(s). Advisory: needs human judgement.
- Where:
  - https://derbyshirelawcentre.org.uk/advice-category/housing-and-homelessness/
    - Selector: `div.responsive-video > iframe`
    - HTML: `<iframe title="YouTube video player" src="https://www.youtube.com/embed/jcjHUF_BCC8?wmode=transparent&amp;theme=light&amp;modestbranding=1&amp;rel=0" width="864" height="486" frameborder="0" allowfull`
  - https://derbyshirelawcentre.org.uk/advice-category/employment/
    - Selector: `p:nth-of-type(4) > div.responsive-video-wrapper > div.responsive-video > iframe`
    - HTML: `<iframe title="YouTube video player" src="https://www.youtube.com/embed/vzCJxnVsUgE?wmode=transparent&amp;theme=light&amp;modestbranding=1&amp;rel=0" width="864" height="486" frameborder="0" allowfull`
  - https://derbyshirelawcentre.org.uk/advice-category/employment/
    - Selector: `p:nth-of-type(7) > div.responsive-video-wrapper > div.responsive-video > iframe`
    - HTML: `<iframe title="YouTube video player" src="https://www.youtube.com/embed/3yXJxwCDdFc?start=0?wmode=transparent&amp;theme=light&amp;modestbranding=1&amp;rel=0" width="560" height="315" frameborder="0" a`

## Third-party widgets

These problems are inside content supplied by another company, such as an embedded Google Map, a video player or a social media feed. They are kept out of the main list because you usually cannot change that code. You can still choose a different widget, check its settings, report the problem to the supplier, and make sure the same information (for example your address and opening hours) is also available as plain text on the page.

**Elements must only use supported ARIA attributes** (axe rule `aria-allowed-attr`, Critical)
- Found on 2 page(s), 3 element(s).
- About this rule: https://dequeuniversity.com/rules/axe/4.14/aria-allowed-attr?application=playwright
- Where:
  - https://derbyshirelawcentre.org.uk/advice-category/housing-and-homelessness/
    - Selector: `iframe[title="YouTube video player"] .ytmVideoInfoVideoTitle`
    - HTML: `<a class="ytmVideoInfoVideoTitle" aria-level="2" href="https://www.youtube.com/watch?v=jcjHUF_BCC8"><span class="ytAttributedStringHost ytmVideoInfoLink ytAttributedStringWhiteSpaceNoWrap" style="">Ho`
  - https://derbyshirelawcentre.org.uk/advice-category/employment/
    - Selector: `iframe[width="864"] .ytmVideoInfoVideoTitle`
    - HTML: `<a class="ytmVideoInfoVideoTitle" aria-level="2" href="https://www.youtube.com/watch?v=vzCJxnVsUgE"><span class="ytAttributedStringHost ytmVideoInfoLink ytAttributedStringWhiteSpaceNoWrap" style="">Em`
  - https://derbyshirelawcentre.org.uk/advice-category/employment/
    - Selector: `iframe[width="560"] .ytmVideoInfoVideoTitle`
    - HTML: `<a class="ytmVideoInfoVideoTitle" aria-level="2" href="https://www.youtube.com/watch?v=3yXJxwCDdFc"><span class="ytAttributedStringHost ytmVideoInfoLink ytAttributedStringWhiteSpaceNoWrap" style="">Ac`

**Buttons must have discernible text** (axe rule `button-name`, Critical)
- Found on 2 page(s), 2 element(s).
- About this rule: https://dequeuniversity.com/rules/axe/4.14/button-name?application=playwright
- Where:
  - https://derbyshirelawcentre.org.uk/advice-category/housing-and-homelessness/
    - Selector: `iframe[title="YouTube video player"] .ytmVideoInfoChannelAvatar`
    - HTML: `<button class="ytmVideoInfoLink ytmVideoInfoChannelAvatar"><img class="ytCoreImageHost ytmVideoInfoChannelLogo ytCoreImageFillParentHeight ytCoreImageFillParentWidth ytCoreImageContentModeScaleAspectF`
  - https://derbyshirelawcentre.org.uk/advice-category/employment/
    - Selector: `iframe[width="560"] .ytmVideoInfoChannelAvatar`
    - HTML: `<button class="ytmVideoInfoLink ytmVideoInfoChannelAvatar"><img class="ytCoreImageHost ytmVideoInfoChannelLogo ytCoreImageFillParentHeight ytCoreImageFillParentWidth ytCoreImageContentModeScaleAspectF`

**Elements with no visible focus change** (custom check `no-focus-indicator`, High)
- Found on 2 page(s), 20 element(s).
- Where:
  - https://derbyshirelawcentre.org.uk/google-maps/140/
    - Selector: `div.gm-style:nth-of-type(3) > div:nth-of-type(1) > div:nth-of-type(2) > div > div:nth-of-type(3) > div:nth-of-type(1)`
    - HTML: `<div title="" role="button" style="width: 22px; height: 40px; overflow: hidden; position: absolute; cursor: pointer; touch-action: none; left: -316px; top: -140px; z-index: -100;" tabindex="0"><img al`
  - https://derbyshirelawcentre.org.uk/google-maps/140/
    - Selector: `button.gm-ui-hover-effect`
    - HTML: `<button draggable="false" aria-label="Close" title="Close" type="button" class="gm-ui-hover-effect" style="background: none; display: block; border: 0px; margin: 0px; padding: 0px; text-transform: non`
  - https://derbyshirelawcentre.org.uk/google-maps/140/
    - Selector: `button.gm-control-active.gm-fullscreen-control`
    - HTML: `<button draggable="false" aria-label="Toggle fullscreen view" title="Toggle fullscreen view" type="button" aria-pressed="false" class="gm-control-active gm-fullscreen-control" style="background: none `
  - https://derbyshirelawcentre.org.uk/google-maps/140/
    - Selector: `gmp-internal-camera-control.gmnoprint > button.gm-control-active`
    - HTML: `<button draggable="false" aria-label="Map camera controls" title="Map camera controls" type="button" class="gm-control-active" aria-expanded="false" aria-controls="2211C8D1-22AF-4F0C-955F-5ACE63F84AC5`
  - https://derbyshirelawcentre.org.uk/google-maps/140/
    - Selector: `div.gmnoprint:nth-of-type(2) > div > button.gm-control-active:nth-of-type(1)`
    - HTML: `<button draggable="false" aria-label="Zoom in" title="Zoom in" type="button" class="gm-control-active" style="background: none rgb(255, 255, 255); display: block; border: 0px; margin: 0px; padding: 0p`
  - ...and 15 more element(s). results.json holds up to 5 per page.

**ARIA commands must have an accessible name** (axe rule `aria-command-name`, High)
- Found on 2 page(s), 8 element(s).
- About this rule: https://dequeuniversity.com/rules/axe/4.14/aria-command-name?application=playwright
- Where:
  - https://derbyshirelawcentre.org.uk/google-maps/140/
    - Selector: `div[title=""][role="button"]:nth-child(3)`
    - HTML: `<div title="" role="button" style="width: 22px; height: 40px; overflow: hidden; position: absolute; cursor: pointer; touch-action: none; left: -316px; top: -140px; z-index: -100;" tabindex="0">`
  - https://derbyshirelawcentre.org.uk/google-maps/140/
    - Selector: `div[title=""][role="button"]:nth-child(4)`
    - HTML: `<div title="" role="button" style="width: 22px; height: 40px; overflow: hidden; position: absolute; cursor: pointer; touch-action: none; left: -667px; top: -165px; z-index: -125;" tabindex="-1">`
  - https://derbyshirelawcentre.org.uk/google-maps/140/
    - Selector: `div[title=""][role="button"]:nth-child(5)`
    - HTML: `<div title="" role="button" style="width: 22px; height: 40px; overflow: hidden; position: absolute; cursor: pointer; touch-action: none; left: -300px; top: 86px; z-index: 126;" tabindex="-1">`
  - https://derbyshirelawcentre.org.uk/google-maps/140/
    - Selector: `div[title=""][role="button"]:nth-child(6)`
    - HTML: `<div title="" role="button" style="width: 22px; height: 40px; overflow: hidden; position: absolute; cursor: pointer; touch-action: none; left: -227px; top: 182px; z-index: 222;" tabindex="-1">`
  - https://derbyshirelawcentre.org.uk/contact-us/find-us/
    - Selector: `div[title=""][role="button"]:nth-child(3)`
    - HTML: `<div title="" role="button" style="width: 22px; height: 40px; overflow: hidden; position: absolute; cursor: pointer; touch-action: none; left: -171px; top: -50px; z-index: -10;" tabindex="0">`
  - ...and 3 more element(s). results.json holds up to 5 per page.

**Elements must only use permitted ARIA attributes** (axe rule `aria-prohibited-attr`, High)
- Found on 2 page(s), 3 element(s).
- About this rule: https://dequeuniversity.com/rules/axe/4.14/aria-prohibited-attr?application=playwright
- Where:
  - https://derbyshirelawcentre.org.uk/advice-category/housing-and-homelessness/
    - Selector: `iframe[title="YouTube video player"] #movie_player`
    - HTML: `<div class="html5-video-player ytp-hide-controls ytp-exp-bottom-control-flexbox ytp-modern-caption ytp-livebadge-color unstarted-mode ytp-large-width-mode" tabindex="" id="movie_player" data-version="`
  - https://derbyshirelawcentre.org.uk/advice-category/employment/
    - Selector: `iframe[width="864"] #movie_player`
    - HTML: `<div class="html5-video-player ytp-hide-controls ytp-exp-bottom-control-flexbox ytp-modern-caption ytp-livebadge-color unstarted-mode ytp-large-width-mode" tabindex="" id="movie_player" data-version="`
  - https://derbyshirelawcentre.org.uk/advice-category/employment/
    - Selector: `iframe[width="560"] #movie_player`
    - HTML: `<div class="html5-video-player ytp-hide-controls ytp-exp-bottom-control-flexbox ytp-modern-caption ytp-livebadge-color unstarted-mode" tabindex="" id="movie_player" data-version="/s/player/6b3d0364/pl`

**ARIA dialog and alertdialog nodes should have an accessible name** (axe rule `aria-dialog-name`, High)
- Found on 2 page(s), 2 element(s).
- About this rule: https://dequeuniversity.com/rules/axe/4.14/aria-dialog-name?application=playwright
- Where:
  - https://derbyshirelawcentre.org.uk/google-maps/140/
    - Selector: `.gm-style-iw`
    - HTML: `<div role="dialog" tabindex="-1" class="gm-style-iw gm-style-iw-c" aria-labelledby="B19E2112-AD3A-4D2F-9C24-ABEB20A2ECC9" style="padding-top: 0px; max-width: 648px; max-height: 427px; min-width: 0px;"`
  - https://derbyshirelawcentre.org.uk/contact-us/find-us/
    - Selector: `.gm-style-iw`
    - HTML: `<div role="dialog" tabindex="-1" class="gm-style-iw gm-style-iw-c" aria-labelledby="C5C0E6D9-34C4-4941-98E4-9308BC9502B6" style="padding-top: 0px; max-width: 551px; max-height: 247px; min-width: 0px;"`

**Heading levels should only increase by one** (axe rule `heading-order`, Medium)
- Found on 2 page(s), 2 element(s).
- About this rule: https://dequeuniversity.com/rules/axe/4.14/heading-order?application=playwright
- Where:
  - https://derbyshirelawcentre.org.uk/google-maps/140/
    - Selector: `h5`
    - HTML: `<h5>Derbyshire Law Centre®</h5>`
  - https://derbyshirelawcentre.org.uk/contact-us/find-us/
    - Selector: `h5`
    - HTML: `<h5>Derbyshire Law Centre®</h5>`

**Document should have one main landmark** (axe rule `landmark-one-main`, Medium)
- Found on 1 page(s), 1 element(s).
- About this rule: https://dequeuniversity.com/rules/axe/4.14/landmark-one-main?application=playwright
- Where:
  - https://derbyshirelawcentre.org.uk/
    - Selector: `iframe[name="fd730d242ef3011c7"] #facebook`
    - HTML: `<html lang="en" id="facebook" class="no_svg no_js">`

## Needs a person to check (axe could not decide)

- `color-contrast`: Elements must meet minimum color contrast ratio thresholds. 626 element(s) on 30 page(s).
- `link-in-text-block`: Links must be distinguishable without relying on color. 22 element(s) on 8 page(s).
- `frame-title-unique`: Frames must have a unique title attribute. 2 element(s) on 1 page(s).

(13 further "needs a person" element(s) inside third-party widgets are left out of the list above.)

## Pages

| Page | axe violations | Custom findings | Third-party findings | Reading level (main text) |
|---|---|---|---|---|
| https://derbyshirelawcentre.org.uk/ | 4 | 2 | 1 | not scored (123 words, needs 300) |
| https://derbyshirelawcentre.org.uk/advice-category/housing-repair-advice-service/ | 3 | 3 | 0 | grade 11.9, ease 49.3 (685 words) |
| https://derbyshirelawcentre.org.uk/projects/ | 3 | 2 | 0 | not scored (117 words, needs 300) |
| https://derbyshirelawcentre.org.uk/news-events/employment-tribunal-fees-update/ | 3 | 2 | 0 | not scored (185 words, needs 300) |
| https://derbyshirelawcentre.org.uk/contact-us/ | 3 | 3 | 0 | not scored (203 words, needs 300) |
| https://derbyshirelawcentre.org.uk/about-us/ | 4 | 4 | 0 | grade 13.3, ease 37.3 (677 words) |
| https://derbyshirelawcentre.org.uk/support-dlc/volunteering-at-the-law-centre/ | 3 | 4 | 0 | grade 13.4, ease 38.3 (864 words) |
| https://derbyshirelawcentre.org.uk/support-dlc/become-a-member/ | 3 | 4 | 0 | grade 15.4, ease 27.9 (710 words) |
| https://derbyshirelawcentre.org.uk/lip-service/ | 2 | 2 | 0 | not scored (239 words, needs 300) |
| https://derbyshirelawcentre.org.uk/advice-link/gov-uk-visas-immigration/ | 3 | 2 | 0 | not scored (99 words, needs 300) |
| https://derbyshirelawcentre.org.uk/testimonial/anonymous/ | 3 | 2 | 0 | not scored (122 words, needs 300) |
| https://derbyshirelawcentre.org.uk/forms/contact-us/ | 3 | 3 | 0 | not scored (119 words, needs 300) |
| https://derbyshirelawcentre.org.uk/google-maps/140/ | 3 | 2 | 4 | not scored (105 words, needs 300) |
| https://derbyshirelawcentre.org.uk/google-map-locations/derbyshire-law-centre/ | 3 | 2 | 0 | not scored (99 words, needs 300) |
| https://derbyshirelawcentre.org.uk/testimonial-category/employment/ | 3 | 2 | 0 | not scored (99 words, needs 300) |
| https://derbyshirelawcentre.org.uk/author/connor/ | 3 | 2 | 0 | not scored (99 words, needs 300) |
| https://derbyshirelawcentre.org.uk/advice-category/housing-and-homelessness/ | 3 | 4 | 3 | grade 13.4, ease 37.3 (450 words) |
| https://derbyshirelawcentre.org.uk/volunteer-contact-form/ | 2 | 3 | 0 | not scored (99 words, needs 300) |
| https://derbyshirelawcentre.org.uk/advice-link/ | 5 | 3 | 0 | not scored (189 words, needs 300) |
| https://derbyshirelawcentre.org.uk/projects/home-for-good-a-history-of-social-housing-in-north-eastern-derbyshire/ | 2 | 2 | 0 | not scored (295 words, needs 300) |
| https://derbyshirelawcentre.org.uk/news-events/privacy-notice/ | 3 | 3 | 0 | not scored (114 words, needs 300) |
| https://derbyshirelawcentre.org.uk/contact-us/find-us/ | 3 | 2 | 4 | not scored (125 words, needs 300) |
| https://derbyshirelawcentre.org.uk/about-us/management-committee/ | 3 | 3 | 0 | grade 21.6, ease 7.2 (602 words) |
| https://derbyshirelawcentre.org.uk/lip-service/links/ | 2 | 3 | 0 | grade 11.5, ease 49.7 (744 words) |
| https://derbyshirelawcentre.org.uk/testimonial/anonymous-2/ | 3 | 2 | 0 | not scored (126 words, needs 300) |
| https://derbyshirelawcentre.org.uk/forms/subscribe-to-our-newsletter/ | 3 | 2 | 0 | not scored (111 words, needs 300) |
| https://derbyshirelawcentre.org.uk/google-map-locations/buxton/ | 3 | 2 | 0 | not scored (99 words, needs 300) |
| https://derbyshirelawcentre.org.uk/testimonial-category/housing/ | 3 | 2 | 0 | not scored (99 words, needs 300) |
| https://derbyshirelawcentre.org.uk/author/dlcadmin/ | 3 | 2 | 0 | not scored (99 words, needs 300) |
| https://derbyshirelawcentre.org.uk/advice-category/employment/ | 3 | 4 | 3 | grade 12.3, ease 42.2 (540 words) |

Reading level is only scored when a page has at least 300 words of main text. It is a rough guide, not a plain-language review.

## What this cannot tell you

- Whether alt text, link text and headings are meaningful, or only present.
- How the site sounds in a screen reader (NVDA, JAWS, VoiceOver, TalkBack).
- Whether video and audio have accurate captions or transcripts.
- Whether the content is understandable to people with learning disabilities, dyslexia or limited English. The reading-level check is a rough number, not a plain-language review.
- Anything behind a login, or states that need specific input (error messages, modals, multi-step forms) unless a journey was scripted for them.
- Whether PDFs and other documents are accessible.
- Pages that were not scanned. Only the pages listed above were tested.
- Problems inside third-party widgets such as embedded maps, which are listed apart from the main issues but still affect real visitors.

Use `templates/manual-checklist.md` for the human pass before publishing any accessibility statement.
