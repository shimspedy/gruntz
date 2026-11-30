# Gruntz website redesign — November 17, 2026

Dark, photographic redesign in the spirit of joinladder.com, plus a first set of search content.

## Direction

- **Product:** today's military-style workout, a set-by-set log and PT-test tracking for all six branches.
- **Character:** disciplined, gritty, dry-humoured.
- **World:** 0500 PT. Olive-tinted near-black surfaces, one accent (Gruntz blue, matching the app screens), paper for the FAQ section.
- **Moments:** one full-bleed photograph behind the hero, and the real app screens at large size.
- **Signature:** mono mission stamps (`0500 · Today's mission`) and the ticker of the seven tests under the hero.
- **Type:** Archivo, expanded and heavy in uppercase for headlines, normal width for body. JetBrains Mono for stamps.

## Photos

Listed with credits in `src/data/photos.ts`. Rule: U.S. Department of Defense photos (public domain) are used only where nobody is recognizable, and the footer carries the DoD non-endorsement line. Portraits with faces come from Unsplash under its commercial license. Neither source provides model releases.

## Search content

`/fitness-tests/` (hub plus seven test guides) and `/training/` (hub plus six guides). Each guide has a title of 60 characters or fewer, a meta description of 155 or fewer, Article, BreadcrumbList and FAQPage structured data, a "last verified" date, official sources and the non-affiliation line.

Fact rules for the test guides, also at the top of `src/data/guides/tests.ts`: no age or sex score tables are reproduced, anything not confirmed from an official release points to the official chart instead of stating a number, and Gruntz is never described as giving an official score. Most .mil pages refuse automated fetches, so a person should open the linked official charts and confirm each guide before it is promoted.

## Free tools, reference and heritage (November 18, 2026)

`/tools/` (calculators and hubs), `/reference/` (ranks, pay chart, phonetic alphabet, bases, jobs, ribbons) and `/heritage/` (history, leaders, notable members, equipment) for all six branches.

- **Rule change, tools only:** the founder decided on November 18 that `/tools/` may reproduce the official score and standards tables. Every result is labelled an unofficial estimate, each page lists its official sources and a last-checked date, and anything not yet confirmed sits in the data file's `provenance.unverified` (the page stamp then says "Some values awaiting confirmation"). The guides and the app keep the old rule.
- **Data:** `src/data/tools/` (types and fact rules in `types.ts`). Pages exist only where data exists (`catalog.ts`), so nothing is linked before it is filled.
- **Original work:** built to cover what Marine-focused reference sites offer, written fresh from official sources. Nothing is copied from those sites.
- **Search:** each page has its own title (60 characters max) and description (155 max), BreadcrumbList, FAQPage, and WebApplication data on calculators; charts are real HTML tables so they can be indexed. Checked by `tests/website-tools.test.cjs`.
- **Interactive parts** are React islands mounted by `src/scripts/islands.tsx` (fitness, body composition, phonetic speller, ribbon rack); each loads only its own chart.

## Medals, pay by rank, Army jobs and dictionary (November 30, 2026)

Covers the page types found on military-ranks.org through search results. That site blocks automated visits, so its full URL list was not read, and no text or images were taken from it.

- **Medals** (`/reference/medals/`, by type, by branch, and devices): `reference/medals.ts` and `reference/devices.ts`. Army and joint criteria come from the July 1, 2008 edition of 32 CFR Part 578 (GovInfo), which is no longer in the current CFR. Anything not from that text is listed in `unverified`. The regulation has errors of its own; the two we avoid are noted at the top of `medals.ts`.
- **Medal pictures:** `medal-images.ts` and `public/medals/`. Public domain only, according to each file's Wikimedia Commons record, and each one looked at by a person or agent before use. Do not match pictures by file name alone: `GoodConduct1.jpg` is not the Army Good Conduct Medal. Pictures sit on a white panel in both themes because many have white backgrounds. A medal without a picture shows its ribbon, if its pattern is known.
- **Pay:** always read a grade's steps with `paySteps()` in `reference/pay.ts`. JavaScript puts the `under2` key last, which once made starting pay wrong.
- **Jobs in every branch** (`/reference/jobs/<branch>/<code>-<title>/`): addresses and lookups are in `job-pages.ts`, write-ups in `reference/job-details/`. Match by category **and** code: the Army uses 15B, 15C and 15D for two jobs each, and other codes have been reused over time. Coast Guard officers have no codes, so they have no pages.
  - **Facts:** Army enlisted and some officer jobs use the current DA Pam 611-21 chapters, and Air Force jobs use the 2025 directories (`src` names the manual). `earlier` means the facts came from the founder's other site, mosroadmap.com. Those pages say "Some values awaiting confirmation". The marines.mil and mynavyhr.navy.mil manuals refuse automated downloads.
  - **Requirements** (`facts`) are copied by script, only from DA Pam 611-21 Chapter 10C. A score appears only when the section has exactly one aptitude rule. Never take scores or training lengths from mosroadmap's Army pages: some are placeholders.
  - **Marines** now come from NAVMC 1200.1M (`src: 'navmc'`). See the section below. `earlier` still applies to the Navy, Coast Guard, Space Force and some Army jobs.
  - **Wording:** all rewritten. No 7 words in a row match the source used, and 13 of the 1,207 jobs compared with mosroadmap share a short phrase, mostly official names.
  - **No page yet:** 273 finished write-ups were held back. Their source described another job, was marked obsolete, was about one line, had no job facts, or was shared by three or more jobs (for example, all 68 Marine linguist jobs). An Army job with a goarmy.com summary shows that as a credited quote instead.
  - **Parsing the Air Force directories:** changed lines start with a private symbol (U+F0EA). Remove it first, or the newest entries are skipped.
- **Rank to GS:** from an archived 2004 Marine Corps page, which says the table is for Geneva Convention purposes only. The page says so too.
- **Dictionary:** original plain-language definitions on one page, readable without JavaScript. Search only hides entries. The job lists use the same filter, `ListFilter.tsx`.

## Signature card and deeper pages (November 30, 2026)

- **The ticket is the brand signature** (founder's decision). `components/Ticket.astro` opens every page about one thing: ranks, pay by rank, medals, ribbon devices and jobs. Use the shared component, never a copy. Lists, hubs and calculators keep the plain header. It allows up to three figures (the first in `--color-figure`) and four stub facts, and nothing below it competes. Job pages use plain line icons (`job-icons.ts`) because the official branch emblems are protected.
- **Stress test:** 54 of the hardest real pages (longest titles and words, missing pictures) at 320, 390, 768, 1024 and 1440 px. The tightest width is 1024, where the stub appears, so the large figure sizes start at `xl`. Still open: with browser text size at 200% on a phone, the site header (not the ticket) overflows by about 78 px on every page.
- **Extra job content** (`reference/job-more.ts`): Army skill levels, OPAT minimums, skill identifiers, school and security eligibility; Air Force knowledge, training and level codes; related civilian jobs for Marines and the Coast Guard; and related Marine jobs. Numbers, codes and names are copied by script, and only the explanations are written. OPAT scores are left out for 22 jobs where they do not match a physical demands level, or the manual gives none. Text the writers flagged as wrong, garbled, cut off or generic is dropped. Skill levels have no ranks beside them, because the manual text did not give a clear match.
- **Extra medal content:** `reference/medal-more.ts` (2008 rules, always dated), ribbon stripes (shown only when every color and width can be named exactly) and order of wear (`medal-order.ts`). The plain name "Distinguished Service Medal" means a different medal in each service, so only the Army's is linked.

## Marine MOS pages from NAVMC 1200.1M (November 30, 2026)

The founder supplied the PDF (FY2027 MOS Manual, in effect from October 1, 2026). It is posted on marines.mil and its settings allow text copying. This copy has no distribution statement.

- **Parsing:** use `pdftotext -layout`. Plain mode puts some lines out of order, which can change a requirement. Remove page headers, footers and change marks. All 868 entries match our list by chapter and code.
- **Copied by script** (`mos` in `job-more.ts`): MOS type, ranks, required primary MOSs, clearance, citizenship, color vision, civilian jobs, related MOSs and ASVAB scores. A score is copied only when the whole rule is a plain score, or scores joined by "or". Other rules are written out in `need`, and the writers' checker requires every score and waiver.
- **Pay** on Marine pages is for the lowest rank that can hold the MOS, not always E-1.
- **Fitness standards:** the Initial Strength Test (17 MOSs) and MOS Classification Standards (24 MOSs) come from the glossary (page xii), and a test checks both lists. The 1833 and 2141 entries require both standards but are missing from both lists, so their pages say the manual disagrees with itself.
- **Later changes:** the founder supplied the full text of MARADMIN 296/26 (new MOS 0315, and 0315 added to 0369 and 0913), 470/26 (0557) and 518/26 (6053). Those five pages include the changes by hand, use `mos.updated` and link to the message. Regenerating from the PDF would undo them. Use `mos.changed` when a message is known but its text isn't: it hides the old rules. MARADMIN 470/26 made 0557 a primary MOS from October 1, 2026 (469/26 is about training course dates). Its page uses the message's courses, not the manual's. Its clearance rule is in `need`, not `clearance`, because the message only lists it for Marines selected after that date. The page links to the MARADMINs list until a direct link is found. The 0315 background (`about`) is from the Marine Corps announcement. **Search for newer MARADMINs before each update.**
- **Left out:** 36 obsolete MOSs (labelled in the list, `mos-status.ts`), 179 entries in near-identical groups of 8 or more (linguists, musicians, school instructors, regional specialists), and any section whose source was garbled, contradictory or only pointed to another publication. The manual's "SF-86" in the driving rules for 0313 and 1834 looks like a typo, so the form number is left out.
- **Redirects:** 24 removed pages go to the Marine list (`public/_redirects`). Do not match old and new pages by code or similar title: 8056 is both an officer and an enlisted MOS.

## Homepage directory, and no more comics (November 30, 2026)

The founder asked to remove comics completely and to make everything on the site easy to find from the homepage.

- **Comics:** the reader, its menu links and `public/comics/` are gone, and a test keeps them out. The ad source files in `marketing/` were kept. The October 30 notes below describe the old homepage.
- **Directory** (`components/Explore.astro`, right after the hero): search, 14 topics, then one link per branch. It is also linked from the hero, header and footer. Each branch page (`/tools/<branch>/`) lists everything for that branch, including its ranks, pay, medals, bases and test guides (`branchExtras()`). It uses plain ruled lists, so the photographs stay the bright moments. Without JavaScript the search box is hidden and every link still works.
- **One job per section** (founder's request): the hero makes the promise, gives the trial terms and carries the former-Marine line. The directory holds the links. "Who Gruntz is for" covers people, not features. Only the app section explains features. The founder section says why the app exists. The FAQ has the details (price, tests, affiliation), and the last section only has the download button. "Field manual" was removed because it repeated the directory. Before adding a section, check that its links and claims are not already on the page.
- **Links and search** come from `data/tools/explore.ts`, so new catalog, job, rank, medal, device, term and guide data appears on its own. A new kind of page must be added there. Search covers every page except the homepages, admin, team invites, privacy and terms. Jobs without a page lead to their branch's list.
- **Search** (`SiteSearch.tsx`) uses cmdk with our own ranking (`search.ts`). It loads `/search-index.json` (about 45 KB compressed) on first use, so the first page load doesn't include it, and works with the current CSP. Results are real links, and only addresses on this site are accepted. Nothing typed is sent anywhere.

## Every address has a page (November 30, 2026)

- **Parent pages:** `/reference/`, `/heritage/`, `/reference/awards/`, `/reference/medals/branch/`, `/reference/medals/class/` and `/reference/rank-lists/` had pages below them but none of their own. Each now has one, with content built from existing data. They are listed in `PARENT_PAGES` (`catalog.ts`). A test fails if a folder has no page.
- **Breadcrumbs follow the address**, one step per folder, and every step opens a page. `ToolPage.astro` uses one list for the visible trail and the Google data, and stops the build if it doesn't match the address. Don't send a step to a "better" page, and link related pages elsewhere.
- **Leader titles** in the heritage data are plurals. Use `oneLeader()` for one person.

## Page not found, and links with a final slash (November 30, 2026)

- **`pages/404.astro`** has the homepage search box (shared words in `i18n/search.ts`) and the main sections. Netlify shows it at any missing address, in English with a link to the Spanish homepage. Every link must start with `/`. `noindex` on `BaseLayout` adds the robots tag and leaves out the canonical and `og:url` tags.
- **Internal page links end with `/`**, and so do redirect targets. Without it, Netlify adds a redirect. A test checks links written directly in the code, and redirect targets.

## Earlier notes (October 30, 2026)

The homepage connects the six-branch comic campaign to Gruntz's daily training plans, workout log, test-event progress, and XP/ranks. The visual direction uses cream editorial paper, dark training panels, the existing Gruntz blue, original comics, and genuine app captures.

## Marketing guidance applied

Used Corey Haines' [marketingskills](https://github.com/coreyhaines31/marketingskills) product-marketing, copywriting, and CRO skills. The product context is `.agents/product-marketing.md` at the repository root. Changes prioritize matching the ads, a clear app-download action, proof through real screens, specific feature copy, and answers to purchase objections. No testimonials, customer counts, pass guarantees, or injury-reduction claims were invented.

## Screens and artwork

- `train-current.webp`, `ranks-current.webp`, and `test-current.webp` are genuine October 27 app captures.
- Existing workout-log, planner, and exercise-detail captures remain authentic earlier app screens.
- `/comics/` contains optimized original campaign art. HTML dialogue has English/Spanish text, transcripts, keyboard controls, and mobile panel navigation.
- The icon and favicon use the current app icon from `assets/icon.png`.

## Validation

An additional editorial pass removed decorative graph grids, fake volume/issue labels, a decorative star, repeated motivational slogans, and the oversized floating app-icon treatment. About and download sections now use specific product information and the real Gruntz icon.

Production Astro build, static asset/route audit, and browser checks at 320, 390, 768, and 1440 px. Checked all six comic selections, mobile panel navigation, keyboard arrows, feature screenshot changes, FAQ disclosure, language navigation, App Store destinations, and browser console. No page-level horizontal overflow found.

## Deployment

Existing Netlify project `gruntz`, site `5c3d76ec-d753-47ba-aa76-3e2787ca1088`, serves `https://gruntzfit.com`. Git continuous deployment targets `main`, runs `npm run build` from `website`, and publishes `website/dist`. The redesigned source and its local assets are versioned together so subsequent Git deployments preserve the comic reader and app previews. Manual production deployments should use the same built directory. Vite is explicitly bound to `website/tsconfig.json` so website-only builds do not inspect the parent mobile app’s Expo configuration. Verified with the root tsconfig present and only website dependencies installed.
