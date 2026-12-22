#!/usr/bin/env node
/**
 * build-images.js — makes small WebP copies of the story pictures at deploy time.
 *
 *   node scripts/build-images.js <site dir>
 *
 * Reads <site>/news.json, writes <site>/images/ and points each story at its copies:
 * `image` (lead size) and `thumb` (feed size). deploy.yml caches <site>/images, so
 * only new pictures are downloaded; copies of stories that left the feed are deleted.
 *
 * A picture that fails leaves its story untouched: the page then shows no thumbnail.
 * Needs `sharp`, which deploy.yml installs; it is not in package.json.
 */
import sharp from 'sharp'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const LEAD_WIDTH   = 800
const THUMB_WIDTH  = 320    // shown at up to 160px, doubled for sharp screens
const QUALITY      = 72
const MAX_BYTES    = 20 * 1024 * 1024
const MAX_PIXELS   = 60_000_000
const TIMEOUT_MS   = 15_000
const CONCURRENCY  = 8
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'

const site = process.argv[2]
if (!site) {
  console.error('Usage: node scripts/build-images.js <site dir>')
  process.exit(1)
}
const feedFile = join(site, 'news.json')
const imageDir = join(site, 'images')

async function download(url) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const chunks = []
  let size = 0
  for await (const chunk of res.body) {
    size += chunk.length
    if (size > MAX_BYTES) throw new Error('file too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

const resize = (input, width) =>
  sharp(input, { limitInputPixels: MAX_PIXELS })
    .rotate()   // apply the camera orientation before the metadata is dropped
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: QUALITY })
    .toBuffer()

await mkdir(imageDir, { recursive: true })
const news = JSON.parse(await readFile(feedFile, 'utf8'))
const existing = new Set(await readdir(imageDir))
const used = new Set()

// Several stories can share one picture
const byUrl = new Map()
for (const item of Object.values(news.feeds).flat()) {
  if (!/^https?:\/\//.test(item.image || '')) continue
  if (!byUrl.has(item.image)) byUrl.set(item.image, [])
  byUrl.get(item.image).push(item)
}

let made = 0
let failed = 0

async function build([url, items]) {
  const id = createHash('sha256').update(url).digest('hex').slice(0, 16)
  const lead = `${id}-${LEAD_WIDTH}.webp`
  const thumb = `${id}-${THUMB_WIDTH}.webp`
  try {
    if (!existing.has(lead) || !existing.has(thumb)) {
      const input = await download(url)
      const [big, small] = await Promise.all([resize(input, LEAD_WIDTH), resize(input, THUMB_WIDTH)])
      await writeFile(join(imageDir, lead), big)
      await writeFile(join(imageDir, thumb), small)
      made++
    }
    used.add(lead).add(thumb)
    for (const item of items) {
      item.image = `images/${lead}`
      item.thumb = `images/${thumb}`
    }
  } catch (err) {
    failed++
    console.warn(`  ✗ ${url} — ${err.message}`)
  }
}

const queue = [...byUrl]
await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  while (queue.length) await build(queue.shift())
}))

const stale = [...existing].filter((name) => !used.has(name))
await Promise.all(stale.map((name) => unlink(join(imageDir, name))))
await writeFile(feedFile, JSON.stringify(news))

let bytes = 0
for (const name of used) bytes += (await readFile(join(imageDir, name))).length
console.log(`${byUrl.size} pictures: ${made} new, ${byUrl.size - made - failed} reused, ${failed} failed, ${stale.length} old files deleted`)
console.log(`${used.size} files, ${(bytes / 1024 / 1024).toFixed(1)} MB`)
process.exit(0)   // do not wait for keep-alive sockets
