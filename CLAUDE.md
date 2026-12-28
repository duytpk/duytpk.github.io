# CLAUDE.md

Guidance for working in this repository.

## Project

**DuyTPK's hub** — a newspaper-style static news page (green ink on cream, or cream on green-black in dark mode) with tabs
**CVE**, **Security**, **AI**, **Virtualization**, **Hardware**. It fetches `news.json` at runtime and
refreshes every 5 min. A second page, `lunar.html`, is a Vietnamese lunar calendar (Vietnamese text only). Deployed to **GitHub Pages** (Actions source) on **duytpk.me**.

The browser side has no dependencies and no build step: plain HTML, one stylesheet, a few
plain scripts, Google Fonts. Serve it with `python3 -m http.server` (`file://` cannot fetch `news.json`).

## File layout

```
index.html                # News page
lunar.html                # Lunar calendar
404.html                  # Uses <base href="/">, because Pages serves it at any path depth
news.json                 # What the browser fetches; copy of src/data/news.json
assets/theme.css          # All styles
assets/index.js           # Fetch, tabs, search, filters, story rendering
assets/lunar.js           # Lunar calendar: maths, month view, day details, converters
assets/masthead.js        # Header + menu bar shared by every page; add new pages to PAGES
assets/theme.js           # Light/dark switch; loaded in <head> on every page
public/                   # favicon.svg, CNAME, .nojekyll
src/data/news.json        # Authoritative feed; the workflow writes here first
scripts/fetch-news.js     # Builds the feed from RSS, NVD and CISA KEV (Node 20+, only dependency: rss-parser)
scripts/build-images.js   # Deploy only: WebP copies of story pictures (uses sharp)
.github/workflows/
  update-news.yml         # Scheduled: fetch-news → commit both news.json files → dispatch deploy
  deploy.yml              # Assembles _site/ from static files, resizes pictures → Pages
```

`masthead.js` must be a plain `<script>` first in `<body>`: it inserts the markup while the page is parsed,
so nothing jumps. The footer and `<head>` are duplicated in the HTML pages on purpose.

---

## Design system — Newsprint

Colours are CSS variables in `assets/theme.css :root`, each written as `light-dark(<light>, <dark>)`.
Change both values together and keep text at WCAG AA contrast against `--page` in both themes.

- **Structure comes from thin rules and whitespace.** No filled cards, rounded corners, pills or shadows.
- **Colours** (light / dark): `--page` `#fdfbf0` / `#121c16`, `--ink` `#1f3a2c` / `#e6e9d8`,
  `--ink-soft` `#456050` / `#a7b5a2`, `--line` `#d8dcc6` / `#2f3d34`, `--accent` `#2c6a41` / `#82c493`.
  Non-green colours carry meaning only: `--sev-*` for severity text, `--bar-*` for the severity bar
  (one hue, because severity is ordered; Critical has the most contrast with the page).
- **Type**: Prata for headlines, logo and page titles. It has one weight, so it is thickened with
  `-webkit-text-stroke`, never bold. It draws 1 like an l, so the lunar page's date headings use Literata.
  Literata for everything else: 16px for body text and form fields (iOS zooms in on smaller fields), 14px at the
  smallest. The fallback is Times New Roman, not Georgia, which breaks Vietnamese accents apart (ấ, ằ). IBM Plex Mono only for CVE IDs (`.cve-id`). Sentence case, no all-caps labels.
- **News layout**: `.front` (lead + secondary stories), then `.feed` with one `.row` per story.
  Headlines are always links; lead and feed stories also get a "Read more…" link (`.read-on`).
  Secondary stories stay headline-only so that column roughly matches the lead's height
  (`SIDE_COUNT`, or `SIDE_COUNT_IMAGE` when the lead has a picture).
- **Pictures**: the lead and the feed rows show one; the secondary stories and the CVE tab do not. Rows only
  use `thumb`, the small copy made at deploy time, never the original (some are over 4 MB). In a row the picture
  sits on the left, the time top right and the source bottom right. Rows without a picture keep the empty column,
  so headlines line up; on phones the text takes that space.
- **Header and menu bar**: the header (logo, theme button) scrolls away, only the menu bar is sticky. They must
  stay siblings, or the menu scrolls away too. The current page is styled from `aria-current`.
- **Tabs** are underlined, styled from `aria-selected` — JS only sets the attribute, never classes.
- **Dark mode** follows the system through CSS alone. The ☀/☾ button in the header (`assets/theme.js`)
  sets `data-theme` on `<html>` and saves it in `localStorage` key `duytpk-hub:theme`; picking the theme the
  system already uses clears the key. In dark mode the severity bar runs bright to dark (Critical brightest)
  and pictures are dimmed. The button is `hidden` until the script shows it, so it is absent without JS.

---

## How data flows

- `scripts/fetch-news.js` writes `src/data/news.json`; `update-news.yml` copies it to the root
  `news.json` and commits both; `deploy.yml` copies it into `_site/`.
- To change RSS sources, edit `SOURCES`. Each entry needs `{ category, name, url, keep }`; `keep` caps the
  stories held per source so one busy site cannot fill a tab. Removing a source also drops its stored stories.
  A new category also needs an entry in `CATEGORIES` and a `data-tab` button in `index.html`.
- RSS items: `{ title, link, source, isoDate, contentSnippet, image, added }`, newest first, at most
  `MAX_AGE_DAYS` old. A missing image or summary is read once from the story page (`og:` tags).
- `added` is when the site first listed an item. The browser compares it with the previous visit
  (`localStorage` key `duytpk-hub:visit`) to mark stories as new.
- A failing source keeps its stored stories. If everything fails, nothing is written and the run exits 1.
- The script forces `process.exit(0)` at the end — keep this; `rss-parser` leaves keep-alive
  sockets open which would hang CI.

### CVEs

- New CVEs come from the **NVD API**, queried over the last `CVE_WINDOW_DAYS`, so late workflow runs miss nothing.
  Exploited ones come from **CISA KEV** (last `KEV_WINDOW_DAYS`); their date is the day CISA listed them.
- NVD has no titles: they come from KEV or the cve.org record, and are reused from the stored feed on later runs.
- Stored order (`sortCVEs`): latest 24 hours first, then the 24 hours before, and so on; within each: exploited,
  Critical, High, not scored. Exploited CVEs stay 14 days, so listing them all first would hide the new ones.
  Capped at `CVE_MAX`. Medium and Low CVEs are only counted, in `cveStats`.
- cisa.gov answers 403 to some networks; CISA's own GitHub copy of the KEV list is the fallback.
- NVD was compared with cve.org in December 2026: nothing missing over 72 hours, about 40 minutes behind.
- Extra fields: `cveScore` (float or `null`), `cveSeverity` (`CRITICAL`…`LOW`, `NA`), `exploited`.
- EPSS was tried and left out: new CVEs all score about the same.

### CVE severity (browser)

`SEVERITY` in `assets/index.js` maps the level to a `.sev-*` text colour and label. `NA` shows
"Not scored".

---

## Lunar calendar

- Ho Ngoc Duc's algorithm in time zone +7, for 1900–2100. Do not "fix" it against Chinese calendars: they use
  +8, so some months, leap months and even Tết (2007, 2030) differ.
- Checked against a fuller new moon formula: 4 months are a day off, because the new moon falls within two
  minutes of midnight (lunar 5/1944, 6/1967, 11/2072, 10/2077).
- Holidays are the `SOLAR_DAYS` and `LUNAR_DAYS` tables; lunar ones are not repeated in a leap month.
- The lunar to solar converter has no leap month box: when that month is repeated it lists both dates.

---

## Automation / deploy

- `update-news.yml` is scheduled twice an hour, but GitHub delays or skips many runs (gaps of several hours are normal).
- `deploy.yml` copies `*.html`, `assets/`, `public/`, `CNAME` and the feed into `_site/`. New HTML pages
  at the repo root need no workflow change.
- Pictures: `deploy.yml` runs `build-images.js` on `_site/`. It writes `_site/images/` and changes `image` and `thumb`
  in `_site/news.json` only, so the committed feed keeps the original URLs and a local preview has no row thumbnails.
  The folder is kept in the Actions cache, never in git. `sharp` is installed and pinned in `deploy.yml`, not in
  `package.json`. If the step fails, the site deploys without thumbnails.
- One-time setup: **Settings → Pages → Source = GitHub Actions**. No extra secrets needed.

## Git workflow

The bot commits to `origin/main`, so the local branch often diverges. Set this once per clone,
then `git pull` rebases instead of creating a merge commit:

```bash
git config pull.rebase true
git config rebase.autoStash true
```

---

## Code patterns

- `assets/index.js` is one IIFE; do not add globals.
- Feed content is untrusted: pass every value through `esc()` before it goes into `innerHTML`.
  The feed script only lets `http(s)` links through.
- Any `setInterval` must be stored and cleared on `beforeunload`.
- `renderList()` redraws stories only; `renderNews()` also redraws the filters and CVE numbers. A refresh
  that brings the same `updatedAt` does not touch the page.
- Named constants for magic numbers: see the top of `assets/index.js` and `scripts/fetch-news.js`.
