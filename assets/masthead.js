/* ── Shared header + menu bar ───────────────────────────────────────────────────
   Every page loads this with a plain <script> as the first thing in <body>. It
   writes the markup right where the script tag sits while the page is still being
   parsed, so nothing moves or flashes. The ☀/☾ button is wired up by theme.js.
   The two are siblings, not nested: a sticky menu inside the header would scroll
   away with it. To add a page to the menu, add it to PAGES.
──────────────────────────────────────────────────────────────────────────────── */

(function () {

var PAGES = [
  { file: 'index.html', label: 'News',    lang: 'en' },
  { file: 'lunar.html', label: 'Lunar',   lang: 'en' },
];

/* GitHub Pages serves "/", "/index.html" and "/index" as the same page */
function normal(path) {
  return path.replace(/\/$/, '/index').replace(/\.html$/, '');
}

var here = normal(location.pathname);

var links = PAGES.map(function(p) {
  var path = new URL(p.file, document.baseURI).pathname;
  return '<a href="' + p.file + '" lang="' + p.lang + '"' +
    (normal(path) === here ? ' aria-current="page"' : '') + '>' + p.label + '</a>';
}).join('');

document.currentScript.insertAdjacentHTML('beforebegin',
  '<header class="masthead"><div class="wrap">' +
    '<a href="index.html" class="logo">DuyTPK\'s hub</a>' +
    '<button id="theme-btn" type="button" class="theme-btn" hidden></button>' +
  '</div></header>' +
  '<nav class="menubar" aria-label="Menu"><div class="wrap">' + links + '</div></nav>');

}());
