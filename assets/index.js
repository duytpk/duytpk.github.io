/* ── News page ──────────────────────────────────────────────────────────────── */

(function () {

var MS_HOUR     = 3600000;
var REFRESH_MS  = 5 * 60 * 1000;
var SNIPPET_MAX = 280;   // same as SNIPPET_MAX_CHARS in scripts/fetch-news.js
var SIDE_COUNT  = 3;     // headline-only stories beside the lead

var SEVERITY = {
  CRITICAL: { cls: 'sev-critical', label: 'Critical' },
  HIGH:     { cls: 'sev-high',     label: 'High' },
  MEDIUM:   { cls: 'sev-medium',   label: 'Medium' },
  LOW:      { cls: 'sev-low',      label: 'Low' },
};

/* ── State ──────────────────────────────────────────────────────────────────── */
var news         = null;     // parsed news.json
var currentTab   = 'cve';
var cveSortBy    = 'date';   // 'date' | 'score'
var sourceFilter = {};       // tab key → selected source; missing = 'all'

var listEl    = document.getElementById('news-list');
var controlEl = document.getElementById('control-bar');
var statusEl  = document.getElementById('status-line');
var syncBtn   = document.getElementById('sync-btn');
var tabEls    = document.querySelectorAll('.tab');

/* ── Helpers ────────────────────────────────────────────────────────────────── */
function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fmtDate(iso) {
  return new Date(iso).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

function timeAgo(iso) {
  var h = Math.floor((Date.now() - new Date(iso)) / MS_HOUR);
  if (h < 1)  return 'Just now';
  if (h < 24) return h + 'h ago';
  var d = Math.floor(h / 24);
  return d < 7 ? d + 'd ago' : Math.floor(d / 7) + 'w ago';
}

/* fetch-news.js hard-cuts snippets at SNIPPET_MAX; drop the broken last word */
function snippet(text) {
  text = text || '';
  return text.length < SNIPPET_MAX ? text : text.replace(/\s+\S*$/, '') + '…';
}

/* "CVE-2026-1234 - Some title" → { id, title } so the headline reads like a headline */
function splitCVETitle(title) {
  var m = /^(CVE-\d+-\d+)\s*[-–—:]\s*(.+)$/.exec(title || '');
  return m ? { id: m[1], title: m[2] } : { id: '', title: title };
}

function itemsOf(tab) { return (news && news.feeds && news.feeds[tab]) || []; }

/* ── Story rendering ────────────────────────────────────────────────────────── */
function severityLabel(item) {
  var sev = SEVERITY[item.cveSeverity];
  if (!sev) return '<span class="sev sev-none">Not scored</span>';
  var score = item.cveScore > 0 ? ' ' + item.cveScore.toFixed(1) : '';
  return '<span class="sev ' + sev.cls + '">' + sev.label + score + '</span>';
}

function renderTime(iso) {
  if (!iso || isNaN(new Date(iso))) return '<time class="meta">Undated</time>';
  return '<time class="meta" datetime="' + esc(iso) + '" title="' + fmtDate(iso) + '">' + timeAgo(iso) + '</time>';
}

function storyParts(item) {
  var cve   = currentTab === 'cve' ? splitCVETitle(item.title) : null;
  var title = cve ? cve.title : item.title;
  var cta   = 'Read on ' + (item.source || 'the source site');
  var link  = 'href="' + esc(item.link) + '" target="_blank" rel="noreferrer"';
  return {
    label: '<div class="label meta">' + (cve
      ? '<span class="cve-id">' + esc(cve.id) + '</span>' + severityLabel(item)
      : '<span>' + esc(item.source) + '</span>') + '</div>',
    title: '<h2><a ' + link + '>' + esc(title) + '</a></h2>',
    text:  '<p class="snippet">' + esc(snippet(item.contentSnippet)) + '</p>' +
      /* aria-label adds the headline, so 100 links do not all read the same */
      '<a class="read-on" ' + link + ' aria-label="' + esc(cta + ': ' + title) + '">' + esc(cta) + '</a>',
    time:  renderTime(item.isoDate),
  };
}

function renderLead(item) {
  var p = storyParts(item);
  return '<article class="story lead">' + p.label + p.title + p.text + p.time + '</article>';
}

function renderSide(item) {
  var p = storyParts(item);
  return '<article class="story">' + p.label + p.title + p.time + '</article>';
}

function renderRow(item) {
  var p = storyParts(item);
  return '<article class="story row">' + p.label + '<div class="body">' + p.title + p.text + '</div>' + p.time + '</article>';
}

function visibleItems() {
  var items = itemsOf(currentTab);   // newest first, sorted by fetch-news.js
  if (currentTab === 'cve') {
    return cveSortBy === 'date' ? items
      : items.slice().sort(function(a, b) { return (b.cveScore || 0) - (a.cveScore || 0); });
  }
  var source = sourceFilter[currentTab];
  return source ? items.filter(function(item) { return item.source === source; }) : items;
}

function renderList() {
  var items = visibleItems();
  if (!items.length) {
    listEl.innerHTML = '<p class="message">No stories here right now.</p>';
    return;
  }
  var side = items.slice(1, 1 + SIDE_COUNT);
  var rest = items.slice(1 + SIDE_COUNT);
  listEl.innerHTML =
    '<div class="front' + (side.length ? ' has-side' : '') + '">' + renderLead(items[0]) +
      (side.length ? '<div class="front-side">' + side.map(renderSide).join('') + '</div>' : '') +
    '</div>' +
    (rest.length ? '<div class="feed">' + rest.map(renderRow).join('') + '</div>' : '');
}

/* ── Sort / source control ──────────────────────────────────────────────────── */
function renderControl() {
  var isCVE = currentTab === 'cve';
  var options, selected;

  if (isCVE) {
    options  = [['date', 'Newest first'], ['score', 'Highest CVSS']];
    selected = cveSortBy;
  } else {
    var sources = new Set(itemsOf(currentTab).map(function(item) { return item.source; }));
    selected = sourceFilter[currentTab] || '';
    if (!sources.has(selected)) selected = sourceFilter[currentTab] = '';   // source left the feed
    options = [['', 'All sources']].concat(Array.from(sources, function(s) { return [s, s]; }));
  }

  controlEl.innerHTML =
    '<label for="control-select">' + (isCVE ? 'Sort' : 'Source') + '</label>' +
    '<select id="control-select" class="select">' +
    options.map(function(o) {
      return '<option value="' + esc(o[0]) + '"' + (o[0] === selected ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('') +
    '</select>';
}

function renderNews() {
  renderControl();
  renderList();
}

/* ── Fetch ──────────────────────────────────────────────────────────────────── */
function loadNews() {
  syncBtn.textContent = 'Refreshing…';

  /* no-cache = revalidate: an unchanged feed costs a 304, not a full download */
  fetch('news.json', { cache: 'no-cache' })
    .then(function(res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })
    .then(function(json) {
      statusEl.textContent = 'Updated ' + fmtDate(json.updatedAt);
      if (news && news.updatedAt === json.updatedAt) return;   // nothing new, keep the page as is
      news = json;
      tabEls.forEach(function(btn) {
        btn.querySelector('.tab-count').textContent = itemsOf(btn.dataset.tab).length;
      });
      renderNews();
    })
    .catch(function() {
      if (news) {
        statusEl.textContent = 'Could not refresh, showing stories from ' + fmtDate(news.updatedAt);
      } else {
        statusEl.textContent = 'Could not load the news.';
        listEl.innerHTML = '<p class="message">The news feed is not reachable. Press Refresh to try again.</p>';
      }
    })
    .finally(function() { syncBtn.textContent = 'Refresh'; });
}

/* ── Init ───────────────────────────────────────────────────────────────────── */
tabEls.forEach(function(btn) {
  btn.addEventListener('click', function() {
    if (btn.dataset.tab === currentTab) return;
    currentTab = btn.dataset.tab;
    tabEls.forEach(function(el) { el.setAttribute('aria-selected', String(el === btn)); });
    if (news) renderNews();
  });
});

controlEl.addEventListener('change', function(e) {
  if (currentTab === 'cve') cveSortBy = e.target.value;
  else sourceFilter[currentTab] = e.target.value;
  renderList();
});

syncBtn.addEventListener('click', loadNews);

loadNews();
var refreshTimer = setInterval(loadNews, REFRESH_MS);
window.addEventListener('beforeunload', function() { clearInterval(refreshTimer); });

}());
