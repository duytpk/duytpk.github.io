/* ── News page ──────────────────────────────────────────────────────────────── */

(function () {

var MS_HOUR     = 3600000;
var REFRESH_MS  = 5 * 60 * 1000;
var SNIPPET_MAX = 280;   // same as SNIPPET_MAX_CHARS in scripts/fetch-news.js
var PAGE_SIZE   = 40;    // feed rows per "Show more" step
var VISIT_GAP   = 30 * 60 * 1000;   // a longer break than this starts a new visit
var VISIT_KEY   = 'duytpk-hub:visit';

/* Headline-only stories beside the lead; a lead with a picture is taller */
var SIDE_COUNT       = 3;
var SIDE_COUNT_IMAGE = 4;

var SEVERITY = {
  CRITICAL: { cls: 'sev-critical', label: 'Critical' },
  HIGH:     { cls: 'sev-high',     label: 'High' },
  MEDIUM:   { cls: 'sev-medium',   label: 'Medium' },
  LOW:      { cls: 'sev-low',      label: 'Low' },
};

var CVE_SORTS = [['notable', 'Most notable'], ['date', 'Newest first'], ['score', 'Highest CVSS']];
var CVE_SHOWS = [['', 'All'], ['exploited', 'Exploited'], ['CRITICAL', 'Critical'], ['HIGH', 'High']];

/* ── State ──────────────────────────────────────────────────────────────────── */
var news         = null;     // parsed news.json
var currentTab   = 'cve';
var cveSort      = 'notable';
var cveShow      = '';
var sourceFilter = {};       // tab key → selected source; missing = all
var query        = '';
var rowLimit     = PAGE_SIZE;
var lastVisit    = null;     // updatedAt of the feed at the previous visit

var listEl    = document.getElementById('news-list');
var statsEl   = document.getElementById('cve-stats');
var searchEl  = document.getElementById('search');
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

function newestFirst(a, b) { return new Date(b.isoDate || 0) - new Date(a.isoDate || 0); }

function isNew(item) { return !!lastVisit && !!item.added && item.added > lastVisit; }

/* Remember which feed the reader saw last. Reloads within VISIT_GAP belong to the same visit. */
function trackVisit(updatedAt) {
  var now = Date.now();
  try {
    var saved = JSON.parse(localStorage.getItem(VISIT_KEY)) || {};
    if (!lastVisit) lastVisit = (now - saved.at > VISIT_GAP ? saved.seen : saved.since) || null;
    localStorage.setItem(VISIT_KEY, JSON.stringify({ since: lastVisit, seen: updatedAt, at: now }));
  } catch (_) { /* private mode or damaged entry: no "new" marks */ }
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
      ? '<span class="cve-id">' + esc(cve.id) + '</span>' + severityLabel(item) +
        (item.exploited ? '<span class="sev sev-critical">Exploited</span>' : '')
      : '<span>' + esc(item.source) + '</span>') +
      (isNew(item) ? '<span class="new">New</span>' : '') + '</div>',
    title: '<h2><a ' + link + '>' + esc(title) + '</a></h2>',
    text:  '<p class="snippet">' + esc(snippet(item.contentSnippet)) + '</p>' +
      /* aria-label adds the headline, so 100 links do not all read the same */
      '<a class="read-on" ' + link + ' aria-label="' + esc(cta + ': ' + title) + '">' + esc(cta) + '</a>',
    time:  renderTime(item.isoDate),
  };
}

function renderLead(item) {
  var p = storyParts(item);
  return '<article class="story lead">' + p.label + p.title +
    (item.image ? '<img src="' + esc(item.image) + '" alt="" referrerpolicy="no-referrer" />' : '') +
    p.text + p.time + '</article>';
}

function renderSide(item) {
  var p = storyParts(item);
  return '<article class="story">' + p.label + p.title + p.time + '</article>';
}

function renderRow(item) {
  var p = storyParts(item);
  /* Only the small copies made at deploy time: originals run to several MB */
  var thumb = item.thumb ? '<img src="' + esc(item.thumb) + '" alt="" loading="lazy" />' : '';
  return '<article class="story row">' + p.label +
    '<div class="body"><div class="text">' + p.title + p.text + '</div>' + thumb + '</div>' + p.time + '</article>';
}

function visibleItems() {
  var isCVE  = currentTab === 'cve';
  var source = sourceFilter[currentTab];
  var words  = query.toLowerCase().split(/\s+/).filter(Boolean);

  var items = itemsOf(currentTab).filter(function(item) {
    if (isCVE && cveShow && (cveShow === 'exploited' ? !item.exploited : item.cveSeverity !== cveShow)) return false;
    if (!isCVE && source && item.source !== source) return false;
    var text = (item.title + ' ' + item.contentSnippet + ' ' + item.source).toLowerCase();
    return words.every(function(w) { return text.indexOf(w) !== -1; });
  });

  /* fetch-news.js already sorts: CVEs by notability, everything else newest first */
  if (isCVE && cveSort === 'date')  items.sort(newestFirst);
  if (isCVE && cveSort === 'score') items.sort(function(a, b) { return (b.cveScore || 0) - (a.cveScore || 0); });
  return items;
}

function renderList() {
  var items = visibleItems();
  if (!items.length) {
    listEl.innerHTML = '<p class="message">' + (query ? 'No stories match “' + esc(query) + '”.' : 'No stories here right now.') + '</p>';
    return;
  }
  var sideEnd = 1 + (items[0].image ? SIDE_COUNT_IMAGE : SIDE_COUNT);
  var side = items.slice(1, sideEnd);
  var rest = items.slice(sideEnd, sideEnd + rowLimit);
  var left = items.length - sideEnd - rest.length;
  listEl.innerHTML =
    '<div class="front' + (side.length ? ' has-side' : '') + '">' + renderLead(items[0]) +
      (side.length ? '<div class="front-side">' + side.map(renderSide).join('') + '</div>' : '') +
    '</div>' +
    (rest.length ? '<div class="feed">' + rest.map(renderRow).join('') + '</div>' : '') +
    (left > 0 ? '<button type="button" class="btn more">Show more (' + left + ' left)</button>' : '');
}

/* ── Filters ────────────────────────────────────────────────────────────────── */
function selectHTML(name, label, options, selected) {
  return '<label>' + label + ' <select name="' + name + '" class="field">' +
    options.map(function(o) {
      return '<option value="' + esc(o[0]) + '"' + (o[0] === selected ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('') + '</select></label>';
}

function renderControl() {
  if (currentTab === 'cve') {
    controlEl.innerHTML = selectHTML('show', 'Show', CVE_SHOWS, cveShow) + selectHTML('sort', 'Sort', CVE_SORTS, cveSort);
    return;
  }
  var sources = Array.from(new Set(itemsOf(currentTab).map(function(item) { return item.source; }))).sort();
  if (sources.indexOf(sourceFilter[currentTab]) === -1) sourceFilter[currentTab] = '';   // source left the feed
  controlEl.innerHTML = selectHTML('source', 'Source',
    [['', 'All sources']].concat(sources.map(function(s) { return [s, s]; })), sourceFilter[currentTab]);
}

/* ── CVE numbers ────────────────────────────────────────────────────────────── */
function renderStats() {
  var stats = news.cveStats;
  statsEl.hidden = currentTab !== 'cve' || !stats;
  if (statsEl.hidden) return;

  var parts = Object.keys(SEVERITY).concat('NA').map(function(level) {
    return { cls: 'bar-' + level.toLowerCase(), label: level === 'NA' ? 'Not scored' : SEVERITY[level].label, n: Number(stats[level]) || 0 };
  }).filter(function(p) { return p.n; });

  statsEl.innerHTML =
    '<p><strong>' + Number(stats.total) + '</strong> new CVEs in the last 24 hours. ' +
      '<strong>' + Number(stats.exploited) + '</strong> added to the CISA list of exploited vulnerabilities in the last ' +
      Number(stats.exploitedDays) + ' days.</p>' +
    '<div class="bar" aria-hidden="true">' + parts.map(function(p) {
      return '<span class="' + p.cls + '" style="flex-grow:' + p.n + '" title="' + p.label + ': ' + p.n + '"></span>';
    }).join('') + '</div>' +
    '<ul class="legend">' + parts.map(function(p) {
      return '<li><span class="swatch ' + p.cls + '"></span>' + p.label + ' <strong>' + p.n + '</strong></li>';
    }).join('') + '</ul>';
}

function renderNews() {
  renderControl();
  renderStats();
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
      if (news && news.updatedAt === json.updatedAt) return;   // nothing new, keep the page as is
      trackVisit(json.updatedAt);
      news = json;
      var fresh = Object.keys(news.feeds).reduce(function(n, tab) { return n + itemsOf(tab).filter(isNew).length; }, 0);
      statusEl.textContent = 'Updated ' + fmtDate(json.updatedAt) + (fresh ? ', ' + fresh + ' new since your last visit' : '');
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
    rowLimit = PAGE_SIZE;
    if (news) renderNews();
  });
});

controlEl.addEventListener('change', function(e) {
  if (e.target.name === 'sort')        cveSort = e.target.value;
  else if (e.target.name === 'show')   cveShow = e.target.value;
  else sourceFilter[currentTab] = e.target.value;
  rowLimit = PAGE_SIZE;
  renderList();
});

searchEl.addEventListener('input', function() {
  query = searchEl.value.trim();
  rowLimit = PAGE_SIZE;
  if (news) renderList();
});

listEl.addEventListener('click', function(e) {
  if (!e.target.closest('.more')) return;
  var shown = listEl.querySelectorAll('.row').length;
  rowLimit += PAGE_SIZE;
  renderList();
  listEl.querySelectorAll('.row')[shown].querySelector('a').focus({ preventScroll: true });
});

/* Publishers sometimes block or remove a picture: drop it (error events do not bubble) */
listEl.addEventListener('error', function(e) {
  if (e.target.tagName === 'IMG') e.target.remove();
}, true);

syncBtn.addEventListener('click', loadNews);

loadNews();
var refreshTimer = setInterval(loadNews, REFRESH_MS);
window.addEventListener('beforeunload', function() { clearInterval(refreshTimer); });

}());
