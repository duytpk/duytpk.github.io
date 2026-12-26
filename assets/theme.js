/* ── Light / dark theme ─────────────────────────────────────────────────────────
   Loaded in <head> without defer, so the saved theme is applied before the first
   paint (no light flash). Without a saved choice the page follows the system
   through CSS alone; data-theme is only set when the reader picks a theme.
   Choosing the theme the system already uses clears the choice again.
──────────────────────────────────────────────────────────────────────────────── */

(function () {

var THEME_KEY = 'duytpk-hub:theme';
var root      = document.documentElement;
var LABELS    = root.lang === 'vi'
  ? { light: 'Chuyển sang nền sáng', dark: 'Chuyển sang nền tối' }
  : { light: 'Switch to light theme', dark: 'Switch to dark theme' };
var systemDark = window.matchMedia('(prefers-color-scheme: dark)');

function saved() {
  try {
    var v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch (e) { return null; }
}

function current() {
  return root.getAttribute('data-theme') || (systemDark.matches ? 'dark' : 'light');
}

function apply(theme) {
  if (theme) root.setAttribute('data-theme', theme);
  else root.removeAttribute('data-theme');
}

/* Button label and browser bar colour follow whatever theme is showing */
function sync() {
  var dark = current() === 'dark';
  var btn  = document.getElementById('theme-btn');
  if (btn) {
    btn.textContent = dark ? '\u2600\uFE0E' : '\u263E';   // ☀ (text, not emoji) / ☾
    btn.setAttribute('aria-label', dark ? LABELS.light : LABELS.dark);
    btn.title = btn.getAttribute('aria-label');
  }
  if (document.body) {
    var bg = getComputedStyle(document.body).backgroundColor;
    document.querySelectorAll('meta[name="theme-color"]').forEach(function(m) {
      m.setAttribute('content', bg);
    });
  }
}

function toggle() {
  var next = current() === 'dark' ? 'light' : 'dark';
  var following = next === (systemDark.matches ? 'dark' : 'light');
  apply(following ? null : next);
  try {
    if (following) localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, next);
  } catch (e) { /* private mode: the choice lasts for this page only */ }
  sync();
}

apply(saved());

document.addEventListener('DOMContentLoaded', function() {
  var btn = document.getElementById('theme-btn');
  if (btn) {
    btn.hidden = false;   // the button needs JS, so it stays hidden without it
    btn.addEventListener('click', toggle);
  }
  sync();
});

systemDark.addEventListener('change', sync);

}());
