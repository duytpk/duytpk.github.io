# DuyTPK's hub

Personal news page at **[duytpk.me](https://duytpk.me)**: the latest CVEs plus AI, virtualization
and hardware stories. Plain HTML, CSS and JavaScript, no build step.

## Run locally

```bash
python3 -m http.server      # http://localhost:8000
```

Refresh the feed:

```bash
npm ci
npm run fetch-news          # writes src/data/news.json
cp src/data/news.json news.json
```

## How it works

```
update-news.yml (scheduled) → scripts/fetch-news.js → src/data/news.json
  → copied to news.json, committed → deploy.yml → GitHub Pages
```

RSS sources live in `SOURCES` in `scripts/fetch-news.js`. Architecture, design system and code
conventions: [CLAUDE.md](CLAUDE.md).
