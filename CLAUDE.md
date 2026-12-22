# CLAUDE.md

Guidance for working in this repository.

## Project

**DuyTPK's hub** — a light, newspaper-style static news page (green ink on cream) with tabs
**CVE**, **AI**, **Virtualization**, **Hardware**. It fetches `news.json` at runtime and
refreshes every 5 min. Deployed to **GitHub Pages** (Actions source) on **duytpk.me**.

The browser side has no dependencies and no build step: plain HTML, one stylesheet, one script,
Google Fonts. Serve it with `python3 -m http.server` (`file://` cannot fetch `news.json`).

## File layout

```
index.html                # News page
404.html                  # Uses <base href="/">, because Pages serves it at any path depth
news.json                 # What the browser fetches; copy of src/data/news.json
assets/theme.css          # All styles
assets/index.js           # Fetch, tabs, sort/filter, story rendering
public/                   # favicon.svg, CNAME, .nojekyll
src/data/news.json        # Authoritative feed; the workflow writes here first
scripts/fetch-news.js     # RSS aggregator (Node 20+, run by CI, only dependency: rss-parser)
.github/workflows/
  update-news.yml         # Scheduled: fetch-news → commit both news.json files → dispatch deploy
  deploy.yml              # Assembles _site/ from static files → Pages
```

The masthead, footer and `<head>` are duplicated in the two HTML pages on purpose: sharing them
would need a build step or JS injection.

---

## Design system — Newsprint

Light theme only. Colours are CSS variables in `assets/theme.css :root`.

- **Structure comes from thin rules and whitespace.** No filled cards, rounded corners, pills or shadows.
- **Colours**: `--page` `#fdfbf0`, `--ink` `#1f3a2c`, `--ink-soft` `#456050`, `--line` `#d8dcc6`, `--accent` `#2c6a41`.
  Non-green colours carry meaning only: `--sev-*` for severity text.
- **Type**: Prata for headlines, logo and page titles. It has one weight, so it is thickened with
  `-webkit-text-stroke`, never bold. EB Garamond for everything else; it runs small, keep text at
  16px or larger. IBM Plex Mono only for CVE IDs (`.cve-id`). Sentence case, no all-caps labels.
- **News layout**: `.front` (lead + `SIDE_COUNT` secondary stories), then `.feed` with one `.row` per story.
  Headlines are always links; lead and feed stories also get a "Read on <source>" link (`.read-on`).
  Secondary stories stay headline-only so that column matches the lead's height.
- **Tabs** are underlined, styled from `aria-selected` — JS only sets the attribute, never classes.

---

## How data flows

- `scripts/fetch-news.js` writes `src/data/news.json`; `update-news.yml` copies it to the root
  `news.json` and commits both; `deploy.yml` copies it into `_site/`.
- To change RSS sources, edit `SOURCES` in the script. Each entry needs `{ category, name, url, limit }`.
  A new category also needs an entry in `CATEGORIES` and a `data-tab` button in `index.html`.
- Each category keeps its newest `MAX_ITEMS` stories. The browser relies on that newest-first order.
- One failing feed is skipped. If every feed fails, nothing is written and the run exits 1.
- The script forces `process.exit(0)` at the end — keep this; `rss-parser` leaves keep-alive
  sockets open which would hang CI.

### CVE feed specifics

- The `cve` category uses a **single source**: `https://cvefeed.io/rssfeed/latest.xml` with `limit: 50`.
- CVE items carry two extra fields beyond the standard schema:
  - `cveScore` — CVSS as a float (e.g. `9.8`), or `null` if not yet scored.
  - `cveSeverity` — severity string: `CRITICAL` / `HIGH` / `MEDIUM` / `LOW` / `NA`.
- `parseCVEFields()` in `fetch-news.js` uses a primary regex + fallback pattern + CVSS threshold
  derivation to extract these fields. If none match, it logs a debug sample to stdout so CI can
  diagnose format changes from cvefeed.io.
- Items without a publish date get `isoDate: null` and sort to the bottom (not the top).

### CVE severity (browser)

`SEVERITY` in `assets/index.js` maps the level to a `.sev-*` text colour and label. `NA` shows
"Not scored".

---

## Automation / deploy

- `update-news.yml` is scheduled hourly, but GitHub delays or skips many runs (gaps of several hours are normal).
- `deploy.yml` copies `*.html`, `assets/`, `public/`, `CNAME` and the feed into `_site/`. New HTML pages
  at the repo root need no workflow change.
- One-time setup: **Settings → Pages → Source = GitHub Actions**. No extra secrets needed.

## Git workflow

The bot commits to `origin/main`, so the local branch often diverges. Do not use `git pull`
(it creates a merge commit):

```bash
git fetch origin && git rebase origin/main
```

---

## Code patterns

- `assets/index.js` is one IIFE; do not add globals.
- Feed content is untrusted: pass every value through `esc()` before it goes into `innerHTML`.
  The feed script only lets `http(s)` links through.
- Any `setInterval` must be stored and cleared on `beforeunload`.
- `renderList()` redraws stories only; `renderNews()` also redraws the sort/source control. A refresh
  that brings the same `updatedAt` does not touch the page.
- Named constants for magic numbers: `MS_HOUR`, `REFRESH_MS`, `SNIPPET_MAX`, `SIDE_COUNT`.
