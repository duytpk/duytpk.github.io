#!/usr/bin/env node
/**
 * fetch-news.js — builds `src/data/news.json`.
 *
 *  - RSS categories: items from SOURCES merged with the stored history, newest
 *    first, capped per source so one busy site cannot crowd out the others.
 *  - CVE category: NVD (new CVEs) + CISA KEV (exploited in the wild), latest 24
 *    hours first, most notable first within them. Titles come from the CVE records at cve.org.
 *
 * Runs locally (`npm run fetch-news`) and in CI (.github/workflows/update-news.yml).
 *
 * Resilient by design:
 *  - a failing feed is skipped and its stored items stay;
 *  - if NVD or KEV fails, the previous CVE list and stats stay;
 *  - if everything fails, nothing is written and the run exits 1.
 */
import Parser from 'rss-parser'
import { writeFile, readFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT = resolve(__dirname, '../src/data/news.json')

// RSS categories. Each key must match a data-tab in index.html.
const CATEGORIES = ['security', 'ai', 'virtualization', 'hardware']

// `keep` = how many stories of this source the site holds at most.
const SOURCES = [
  // ---- Security ----
  { category: 'security', name: 'BleepingComputer',   keep: 40, url: 'https://www.bleepingcomputer.com/feed/' },
  { category: 'security', name: 'SecurityWeek',       keep: 30, url: 'https://www.securityweek.com/feed/' },
  { category: 'security', name: 'Krebs on Security',  keep: 10, url: 'https://krebsonsecurity.com/feed/' },

  // ---- AI ----
  { category: 'ai', name: 'OpenAI',                    keep: 20, url: 'https://openai.com/news/rss.xml' },
  { category: 'ai', name: 'Ars Technica',              keep: 20, url: 'https://arstechnica.com/ai/feed/' },
  { category: 'ai', name: 'Google AI Blog',            keep: 15, url: 'https://blog.google/technology/ai/rss/' },
  { category: 'ai', name: 'Latent Space',              keep: 15, url: 'https://www.latent.space/feed' },
  { category: 'ai', name: 'Google DeepMind',           keep: 10, url: 'https://deepmind.google/blog/rss.xml' },
  { category: 'ai', name: "Simon Willison's Weblog",   keep: 10, url: 'https://simonwillison.net/atom/entries/' },
  { category: 'ai', name: 'AWS Machine Learning Blog', keep: 10, url: 'https://aws.amazon.com/blogs/machine-learning/feed/' },

  // ---- Virtualization ----
  { category: 'virtualization', name: 'Virtualization HowTo', keep: 20, url: 'https://www.virtualizationhowto.com/feed/' },
  { category: 'virtualization', name: 'Kubernetes Blog',      keep: 15, url: 'https://kubernetes.io/feed.xml' },
  { category: 'virtualization', name: 'William Lam',          keep: 15, url: 'https://williamlam.com/feed' },
  { category: 'virtualization', name: 'CNCF',                 keep: 10, url: 'https://www.cncf.io/feed/' },
  { category: 'virtualization', name: 'XCP-ng',               keep: 10, url: 'https://xcp-ng.org/blog/rss/' },
  { category: 'virtualization', name: 'Yellow Bricks',        keep: 10, url: 'https://www.yellow-bricks.com/feed/' },
  { category: 'virtualization', name: 'Vladan.fr',            keep: 10, url: 'https://www.vladan.fr/feed/' },
  { category: 'virtualization', name: 'Cormac Hogan',         keep: 10, url: 'https://www.cormachogan.com/feed/' },

  // ---- Hardware ----
  { category: 'hardware', name: 'ServeTheHome',      keep: 20, url: 'https://www.servethehome.com/feed/' },
  { category: 'hardware', name: 'StorageReview',     keep: 20, url: 'https://www.storagereview.com/feed' },
  { category: 'hardware', name: 'The Next Platform', keep: 20, url: 'https://www.nextplatform.com/feed/' },
  { category: 'hardware', name: 'Blocks & Files',    keep: 20, url: 'https://blocksandfiles.com/feed/' },
  { category: 'hardware', name: "Tom's Hardware",    keep: 10, url: 'https://www.tomshardware.com/feeds.xml' },
  { category: 'hardware', name: 'Chips and Cheese',  keep: 10, url: 'https://chipsandcheese.com/feed' },
]

// Sponsored white papers that The Next Platform mixes into its feed
const SKIP_LINK = /^https:\/\/intelligence\.theregister\.com\//

const MAX_AGE_DAYS      = 60    // RSS stories older than this are dropped
const CVE_WINDOW_DAYS   = 3     // how far back NVD is queried; survives long gaps between runs
const KEV_WINDOW_DAYS   = 14    // how long an exploited CVE stays on the page
const CVE_MAX           = 800   // a safety limit: three days are about 600
const SNIPPET_MAX_CHARS = 280
const TITLE_MAX_CHARS   = 200
const CONCURRENCY       = 8
const MS_DAY            = 86_400_000

const NVD_API  = 'https://services.nvd.nist.gov/rest/json/cves/2.0'
// cisa.gov answers 403 to some networks, so CISA's own GitHub copy is the fallback
const KEV_URL  = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json'
const KEV_COPY = 'https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json'
const CVE_API  = 'https://cveawg.mitre.org/api/cve/'

// A browser-like UA reduces 403s from sites that block unknown bots.
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'

const parser = new Parser({
  timeout: 20000,
  headers: {
    'User-Agent': USER_AGENT,
    Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
  },
  customFields: {
    item: [
      ['media:content', 'mediaContent', { keepArray: true }],
      ['media:thumbnail', 'mediaThumbnail', { keepArray: true }],
    ],
  },
})

/* ── Helpers ──────────────────────────────────────────────────────────────── */
const daysAgo = (n) => new Date(Date.now() - n * MS_DAY)
const sleep   = (ms) => new Promise((done) => setTimeout(done, ms))

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…',
  ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
}
function decodeEntities(text) {
  return text.replace(/&(?:#(\d{1,6})|#x([\da-f]{1,5})|(\w+));/gi, (all, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all
    return String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16))
  })
}

/** Strip HTML, feed boilerplate and extra whitespace; clamp length. */
function clean(value, max = SNIPPET_MAX_CHARS) {
  return decodeEntities(String(value || '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .replace(/\s*The post .{1,300} appeared first on .*$/, '')
    .trim()
    .slice(0, max)
}

/** Feeds are untrusted: only let web URLs through (no javascript: etc.). */
const webUrl = (url) => (/^https?:\/\//i.test(url || '') ? url : null)

/** Map over items with at most CONCURRENCY calls in flight. */
async function mapPool(items, fn) {
  const queue = [...items.entries()]
  const out = []
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    for (let next; (next = queue.shift()); ) out[next[0]] = await fn(next[1])
  }))
  return out
}

async function getJSON(url, { tries = 3, timeout = 45_000 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeout) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.json()
    } catch (err) {
      if (attempt >= tries) throw err
      await sleep(6_000 * attempt) // NVD rate limit: 5 requests per 30 s
    }
  }
}

/* ── RSS categories ───────────────────────────────────────────────────────── */
function feedImage(item) {
  const media = [...(item.mediaContent || []), ...(item.mediaThumbnail || [])]
    .map((m) => m?.$ || {})
    .filter((m) => m.url && (!m.medium || m.medium === 'image') && !/^(video|audio)/.test(m.type || ''))
    .sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0))
  const enclosure = /^image\//.test(item.enclosure?.type || '') ? item.enclosure.url : null
  return webUrl(media[0]?.url || enclosure)
}

/** og:image (or null) and og:description of a story page. Never throws. */
async function pageMeta(link) {
  const none = { image: null, text: '' }
  try {
    const res = await fetch(link, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return none
    const html = await res.text()
    const og = (name) => {
      const tag = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']og:${name}["'][^>]*>`, 'i'))?.[0]
      return decodeEntities(tag?.match(/content=(["'])(.*?)\1/is)?.[2] || '')
    }
    return { image: webUrl(og('image')), text: clean(og('description')) }
  } catch {
    return none
  }
}

async function fetchFeed(src) {
  const feed = await parser.parseURL(src.url)
  return (feed.items || []).map((item) => {
    const image = feedImage(item)
    const text = clean(item.contentSnippet || item.summary || item.content)
    return {
      title: clean(item.title, TITLE_MAX_CHARS) || 'Untitled',
      link: webUrl(item.link),
      source: src.name,
      isoDate: item.isoDate || null,
      ...(text && { contentSnippet: text }),
      ...(image && { image }),
    }
  }).filter((item) => item.link && !SKIP_LINK.test(item.link))
}

/** Fresh + stored items: dedupe by link, drop old ones, cap per source, newest first. */
function mergeItems(fresh, stored) {
  const known   = new Map(stored.map((item) => [item.link, item]))
  const byLink  = new Map(known)
  for (const item of fresh) byLink.set(item.link, { ...known.get(item.link), ...item })

  const room = new Map(SOURCES.map((src) => [src.name, src.keep]))
  return [...byLink.values()]
    .filter((item) => !item.isoDate || new Date(item.isoDate) > daysAgo(MAX_AGE_DAYS))
    .sort((a, b) => new Date(b.isoDate || 0) - new Date(a.isoDate || 0))
    .filter((item) => {
      const left = room.get(item.source) || 0 // 0 also drops sources no longer listed
      room.set(item.source, left - 1)
      return left > 0
    })
}

/* ── CVE category ─────────────────────────────────────────────────────────── */
function severityOf(score) {
  if (score == null) return 'NA'
  if (score >= 9) return 'CRITICAL'
  if (score >= 7) return 'HIGH'
  if (score >= 4) return 'MEDIUM'
  return 'LOW'
}

function nvdScore(cve) {
  for (const kind of ['cvssMetricV31', 'cvssMetricV40', 'cvssMetricV30', 'cvssMetricV2']) {
    const list = cve.metrics?.[kind]
    if (list?.length) return (list.find((m) => m.type === 'Primary') || list[0]).cvssData.baseScore
  }
  return null
}

async function fetchNVD() {
  const stamp = (date) => date.toISOString().slice(0, 23)
  const range = `pubStartDate=${stamp(daysAgo(CVE_WINDOW_DAYS))}&pubEndDate=${stamp(new Date())}`
  const cves = []
  for (let total = 1; cves.length < total; ) {
    const page = await getJSON(`${NVD_API}?${range}&resultsPerPage=2000&startIndex=${cves.length}`)
    if (!page.vulnerabilities?.length) break
    cves.push(...page.vulnerabilities.map((v) => v.cve))
    total = page.totalResults
  }
  if (!cves.length) throw new Error('NVD returned no CVEs')
  return cves.filter((cve) => cve.vulnStatus !== 'Rejected').map((cve) => ({
    id: cve.id,
    isoDate: `${cve.published}Z`,
    text: cve.descriptions.find((d) => d.lang === 'en')?.value,
    score: nvdScore(cve),
  }))
}

async function fetchKEV() {
  const { vulnerabilities } = await getJSON(KEV_URL, { tries: 1 }).catch(() => getJSON(KEV_COPY))
  return vulnerabilities
    .filter((v) => new Date(v.dateAdded) > daysAgo(KEV_WINDOW_DAYS))
    .map((v) => ({
      id: v.cveID,
      isoDate: new Date(v.dateAdded).toISOString(),
      text: v.shortDescription,
      title: v.vulnerabilityName,
      exploited: true,
    }))
}

/** Title and score from the CVE record; both may be missing. Never throws. */
async function cveRecord(id) {
  try {
    const { containers } = await getJSON(CVE_API + id, { tries: 2, timeout: 15_000 })
    const metrics = [containers.cna, ...(containers.adp || [])].flatMap((c) => c.metrics || [])
    const cvss = metrics.map((m) => m.cvssV3_1 || m.cvssV4_0 || m.cvssV3_0).find(Boolean)
    return { title: containers.cna.title, score: cvss?.baseScore }
  } catch {
    return {}
  }
}

/**
 * Latest 24 hours first, then the 24 hours before, and so on. Within each: exploited,
 * Critical, High, not scored; newest first. Without the 24-hour steps, exploited CVEs
 * up to KEV_WINDOW_DAYS old would push every new CVE down the page.
 */
const CVE_LEVELS = ['CRITICAL', 'HIGH', 'NA']
function sortCVEs(items) {
  const now = Date.now()
  const key = (item) => {
    const time = new Date(item.isoDate).getTime()
    // CISA gives a date without a time: count from the end of that day
    const age = now - (item.exploited ? Math.min(now, time + MS_DAY) : time)
    return { day: Math.floor(age / MS_DAY), rank: item.exploited ? -1 : CVE_LEVELS.indexOf(item.cveSeverity), time }
  }
  return items.map((item) => ({ item, ...key(item) }))
    .sort((a, b) => a.day - b.day || a.rank - b.rank || b.time - a.time)
    .map(({ item }) => item)
}

const cveIdOf = (item) => item.title.match(/^CVE-\d+-\d+/)?.[0]

async function fetchCVEs(stored) {
  const [nvd, kev] = await Promise.all([fetchNVD(), fetchKEV()])

  const lastDay = nvd.filter((cve) => new Date(cve.isoDate) > daysAgo(1))
  const stats = { total: lastDay.length, exploited: kev.length, exploitedDays: KEV_WINDOW_DAYS }
  for (const level of ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'NA']) {
    stats[level] = lastDay.filter((cve) => severityOf(cve.score) === level).length
  }

  // Which CVEs to keep. Those without a score yet are listed too: some turn out to be serious.
  const nvdById   = new Map(nvd.map((cve) => [cve.id, cve]))
  const exploited = new Set(kev.map((cve) => cve.id))
  const newest    = (a, b) => new Date(b.isoDate) - new Date(a.isoDate)
  const level     = (name) => nvd.filter((c) => !exploited.has(c.id) && severityOf(c.score) === name).sort(newest)
  const picked    = [...kev.sort(newest), ...CVE_LEVELS.flatMap(level)].slice(0, CVE_MAX)

  const known = new Map(stored.map((item) => [cveIdOf(item), item]))
  const items = await mapPool(picked, async (cve) => {
    const old = known.get(cve.id)
    let title = cve.title || old?.title.replace(/^CVE-\d+-\d+\s*-\s*/, '')
    let score = cve.score ?? nvdById.get(cve.id)?.score ?? old?.cveScore
    if (!title || score == null) {
      const record = await cveRecord(cve.id)
      title ||= record.title
      score ??= record.score
    }
    // No title anywhere: use the first sentence of the description
    title ||= clean(cve.text, TITLE_MAX_CHARS).split(/(?<=[a-z)])\. /)[0]
    return {
      title: `${cve.id} - ${clean(title, TITLE_MAX_CHARS)}`,
      link: `https://nvd.nist.gov/vuln/detail/${cve.id}`,
      source: 'NVD',
      isoDate: cve.isoDate,
      contentSnippet: clean(cve.text),
      cveScore: score ?? null,
      cveSeverity: severityOf(score),
      ...(cve.exploited && { exploited: true }),
    }
  })
  // cve.org may have scored a CVE that NVD had not, as Medium or Low
  const listed = items.filter((item) => item.exploited || CVE_LEVELS.includes(item.cveSeverity))
  return { items: sortCVEs(listed), stats }
}

/* ── Main ─────────────────────────────────────────────────────────────────── */
async function loadPrevious() {
  try {
    return JSON.parse(await readFile(OUT, 'utf8'))
  } catch {
    return { feeds: {} }
  }
}

/** `added` = when the site first listed an item; the browser marks new ones with it. */
function stampAdded(items, stored, keyOf, now, previousRun) {
  const known = new Map(stored.map((item) => [keyOf(item), item.added || previousRun]))
  return items.map((item) => ({ ...item, added: known.get(keyOf(item)) || now }))
}

async function main() {
  const previous = await loadPrevious()
  const storedOf = (cat) => previous.feeds?.[cat] || []
  const now = new Date().toISOString()
  const feeds = {}
  let cveStats = previous.cveStats
  let succeeded = 0

  const fresh = Object.fromEntries(CATEGORIES.map((c) => [c, []]))
  const cveJob = fetchCVEs(storedOf('cve'))
    .then(({ items, stats }) => {
      feeds.cve = stampAdded(items, storedOf('cve'), cveIdOf, now, previous.updatedAt)
      cveStats = stats
      succeeded++
      console.log(`  ✓ [cve] ${items.length} items, ${stats.total} new in 24h, ${stats.exploited} exploited`)
    })
    .catch((err) => {
      feeds.cve = storedOf('cve')
      console.error(`  ✗ [cve] failed: ${err.message}`)
    })

  await Promise.all([cveJob, ...SOURCES.map(async (src) => {
    try {
      const items = await fetchFeed(src)
      fresh[src.category].push(...items)
      succeeded++
      console.log(`  ✓ [${src.category}] ${src.name}: ${items.length} items`)
    } catch (err) {
      console.error(`  ✗ [${src.category}] ${src.name} failed: ${err.message}`)
    }
  })])

  if (!succeeded) throw new Error('every source failed, keeping the previous news.json')

  for (const cat of CATEGORIES) {
    const merged = mergeItems(fresh[cat], storedOf(cat))
    feeds[cat] = stampAdded(merged, storedOf(cat), (item) => item.link, now, previous.updatedAt)
    console.log(`→ ${cat}: ${feeds[cat].length} items`)
  }

  // Fill in a missing image or summary from the story page, once per story:
  // null / '' are stored and mean "looked, none found".
  const partial = CATEGORIES.flatMap((cat) => feeds[cat])
    .filter((item) => item.image === undefined || item.contentSnippet === undefined)
  await mapPool(partial, async (item) => {
    const meta = await pageMeta(item.link)
    item.image ??= meta.image
    item.contentSnippet ??= meta.text
  })
  console.log(`→ story pages: ${partial.length} looked up`)

  const output = { updatedAt: now, cveStats, feeds }
  await mkdir(dirname(OUT), { recursive: true })
  await writeFile(OUT, JSON.stringify(output, null, 2) + '\n', 'utf8')
  console.log(`✓ wrote ${OUT}`)
}

main()
  // rss-parser can leave keep-alive HTTP sockets open, which stops Node from
  // exiting on its own and makes the CI step hang. Force a clean exit.
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
