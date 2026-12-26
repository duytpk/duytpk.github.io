/* ── Lunar calendar page ────────────────────────────────────────────────────── */

(function () {

/* ── Calendar maths ───────────────────────────────────────────────────────────
   Ho Ngoc Duc's method, after Meeus, "Astronomical Algorithms" (1998).
   Days are Julian day numbers (jd); a day starts at midnight in time zone TZ.
──────────────────────────────────────────────────────────────────────────────── */
var TZ         = 7;                  // Vietnam. China uses 8, so a few dates differ
var SYNODIC    = 29.530588853;       // mean length of a lunar month, in days
var JD_1900    = 2415021.076998695;  // a new moon near 1 January 1900
var RAD        = Math.PI / 180;

function toJd(d, m, y) {
  var a = Math.floor((14 - m) / 12);
  var yy = y + 4800 - a;
  var mm = m + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy +
    Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
}

function fromJd(jd) {
  var a = jd + 32044;
  var b = Math.floor((4 * a + 3) / 146097);
  var c = a - Math.floor(b * 146097 / 4);
  var d = Math.floor((4 * c + 3) / 1461);
  var e = c - Math.floor(1461 * d / 4);
  var m = Math.floor((5 * e + 2) / 153);
  return {
    d: e - Math.floor((153 * m + 2) / 5) + 1,
    m: m + 3 - 12 * Math.floor(m / 10),
    y: b * 100 + d - 4800 + Math.floor(m / 10),
  };
}

/* The day on which the k-th new moon after 1 January 1900 falls */
function newMoonDay(k) {
  var T = k / 1236.85, T2 = T * T, T3 = T2 * T;
  var jd = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3 +
    0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * RAD);
  var M   = (359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3) * RAD;    // sun's mean anomaly
  var Mpr = (306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3) * RAD;   // moon's mean anomaly
  var F   = (21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3) * RAD;    // moon's argument of latitude
  var C = (0.1734 - 0.000393 * T) * Math.sin(M) + 0.0021 * Math.sin(2 * M) -
    0.4068 * Math.sin(Mpr) + 0.0161 * Math.sin(2 * Mpr) - 0.0004 * Math.sin(3 * Mpr) +
    0.0104 * Math.sin(2 * F) - 0.0051 * Math.sin(M + Mpr) - 0.0074 * Math.sin(M - Mpr) +
    0.0004 * Math.sin(2 * F + M) - 0.0004 * Math.sin(2 * F - M) - 0.0006 * Math.sin(2 * F + Mpr) +
    0.0010 * Math.sin(2 * F - Mpr) + 0.0005 * Math.sin(2 * Mpr + M);
  var deltaT = -0.000278 + 0.000265 * T + 0.000262 * T2;
  return Math.floor(jd + C - deltaT + 0.5 + TZ / 24);
}

/* The sun's apparent longitude in degrees (0–360) at the start of a day */
function sunLongitude(day) {
  var T = (day - 0.5 - TZ / 24 - 2451545) / 36525, T2 = T * T;
  var M = (357.52910 + 35999.05030 * T - 0.0001559 * T2 - 0.00000048 * T * T2) * RAD;
  var L = 280.46645 + 36000.76983 * T + 0.0003032 * T2 +
    (1.914600 - 0.004817 * T - 0.000014 * T2) * Math.sin(M) +
    (0.019993 - 0.000101 * T) * Math.sin(2 * M) + 0.000290 * Math.sin(3 * M) -
    0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * T) * RAD);
  return ((L % 360) + 360) % 360;
}

/* First day of lunar month 11, the month that holds the winter solstice, of a solar year */
function month11(year) {
  var k = Math.floor((toJd(31, 12, year) - 2415021) / SYNODIC);
  var start = newMoonDay(k);
  return Math.floor(sunLongitude(start) / 30) >= 9 ? newMoonDay(k - 1) : start;
}

/* In a 13-month year the leap month is the first one after month 11 without a major solar term */
function leapOffset(a11) {
  var k = Math.floor((a11 - JD_1900) / SYNODIC + 0.5);
  var i = 1, last, arc = Math.floor(sunLongitude(newMoonDay(k + 1)) / 30);
  do {
    last = arc;
    i++;
    arc = Math.floor(sunLongitude(newMoonDay(k + i)) / 30);
  } while (arc !== last && i < 14);
  return i - 1;
}

/* jd → { d, m, y, leap, length }; length is the number of days in that lunar month */
function toLunar(jd) {
  var k = Math.floor((jd - JD_1900) / SYNODIC) + 1;
  while (newMoonDay(k) > jd) k--;
  var start = newMoonDay(k);
  var solarYear = fromJd(jd).y;
  var a11 = month11(solarYear), b11, year;
  if (a11 > start) {
    b11 = a11; a11 = month11(solarYear - 1); year = solarYear;
  } else {
    b11 = month11(solarYear + 1); year = solarYear + 1;
  }
  var diff = Math.floor((start - a11) / 29);
  var month = diff + 11, leap = false;
  if (b11 - a11 > 365) {
    var offset = leapOffset(a11);
    if (diff >= offset) { month = diff + 10; leap = diff === offset; }
  }
  if (month > 12) month -= 12;
  if (month >= 11 && diff < 4) year--;
  return { d: jd - start + 1, m: month, y: year, leap: leap, length: newMoonDay(k + 1) - start };
}

/* Lunar date → jd, or null when that date does not exist */
function fromLunar(d, m, y, leap) {
  var a11 = month11(m < 11 ? y - 1 : y);
  var k = Math.floor(0.5 + (a11 - JD_1900) / SYNODIC);
  var offset = (m + 1) % 12;   // months since month 11
  for (var i = offset; i <= offset + 1; i++) {   // +1 when a leap month came before, or is the one asked for
    var jd = newMoonDay(k + i) + d - 1;
    var l = toLunar(jd);
    if (l.d === d && l.m === m && l.y === y && l.leap === leap) return jd;
  }
  return null;
}

/* ── Names ──────────────────────────────────────────────────────────────────── */
var CAN = ['Giáp', 'Ất', 'Bính', 'Đinh', 'Mậu', 'Kỷ', 'Canh', 'Tân', 'Nhâm', 'Quý'];
var CHI = ['Tý', 'Sửu', 'Dần', 'Mão', 'Thìn', 'Tỵ', 'Ngọ', 'Mùi', 'Thân', 'Dậu', 'Tuất', 'Hợi'];

function canChiYear(y)     { return CAN[(y + 6) % 10] + ' ' + CHI[(y + 8) % 12]; }
function canChiMonth(m, y) { return CAN[(y * 12 + m + 3) % 10] + ' ' + CHI[(m + 1) % 12]; }
function canChiDay(jd)     { return CAN[(jd + 9) % 10] + ' ' + CHI[(jd + 1) % 12]; }

/* Solar terms by the sun's longitude, 15° each, from 0° */
var TERMS = [
  'Xuân phân', 'Thanh minh', 'Cốc vũ', 'Lập hạ', 'Tiểu mãn', 'Mang chủng',
  'Hạ chí', 'Tiểu thử', 'Đại thử', 'Lập thu', 'Xử thử', 'Bạch lộ',
  'Thu phân', 'Hàn lộ', 'Sương giáng', 'Lập đông', 'Tiểu tuyết', 'Đại tuyết',
  'Đông chí', 'Tiểu hàn', 'Đại hàn', 'Lập xuân', 'Vũ thủy', 'Kinh trập',
];

/* A day belongs to the term in force when it ends, so the day a term begins already carries its name */
function termIndex(jd) { return Math.floor(sunLongitude(jd + 1) / 15); }

function solarTerm(jd) {
  var i = termIndex(jd), since = jd;
  while (termIndex(since - 1) === i) since--;
  return { name: TERMS[i], since: since };
}

/* Auspicious hours: one flag per two-hour period from Tý, by the day's chi (repeats every 6) */
var GOOD_HOURS = ['110100101100', '001101001011', '110011010010', '101100110100', '001011001101', '010010110011'];

function goodHours(jd) {
  var flags = GOOD_HOURS[(jd + 1) % 6];
  return CHI.map(function(name, i) {
    return { name: name, from: (i * 2 + 23) % 24, to: i * 2 + 1, good: flags[i] === '1' };
  }).filter(function(h) { return h.good; });
}

/* ── Holidays: "day/month" ──────────────────────────────────────────────────── */
var SOLAR_DAYS = {
  '1/1':   'Tết Dương lịch',
  '14/2':  'Lễ tình nhân',
  '27/2':  'Ngày Thầy thuốc Việt Nam',
  '8/3':   'Quốc tế Phụ nữ',
  '30/4':  'Ngày Giải phóng miền Nam',
  '1/5':   'Quốc tế Lao động',
  '19/5':  'Ngày sinh Chủ tịch Hồ Chí Minh',
  '1/6':   'Quốc tế Thiếu nhi',
  '27/7':  'Ngày Thương binh Liệt sĩ',
  '2/9':   'Quốc khánh',
  '20/10': 'Ngày Phụ nữ Việt Nam',
  '20/11': 'Ngày Nhà giáo Việt Nam',
  '22/12': 'Ngày thành lập Quân đội Nhân dân Việt Nam',
  '25/12': 'Lễ Giáng sinh',
};
var LUNAR_DAYS = {
  '1/1':   'Tết Nguyên đán',
  '2/1':   'Mùng 2 Tết',
  '3/1':   'Mùng 3 Tết',
  '15/1':  'Rằm tháng Giêng',
  '3/3':   'Tết Hàn thực',
  '10/3':  'Giỗ Tổ Hùng Vương',
  '15/4':  'Lễ Phật đản',
  '5/5':   'Tết Đoan ngọ',
  '15/7':  'Lễ Vu Lan',
  '15/8':  'Tết Trung thu',
  '23/12': 'Ông Công ông Táo',
};

function holidays(jd, lunar) {
  var s = fromJd(jd), names = [];
  var solarName = SOLAR_DAYS[s.d + '/' + s.m];
  /* Festivals are kept in the regular month, not repeated in the leap one */
  var lunarName = lunar.leap ? '' : LUNAR_DAYS[lunar.d + '/' + lunar.m];
  if (lunarName) names.push(lunarName);
  if (solarName) names.push(solarName);
  /* Last day of the year, whether that month has 29 or 30 days */
  if (lunar.m === 12 && lunar.d === lunar.length) names.push('Giao thừa');
  return names;
}

/* ── Page ───────────────────────────────────────────────────────────────────── */
var YEAR_MIN = 1900, YEAR_MAX = 2100;
var JD_MIN = toJd(1, 1, YEAR_MIN), JD_MAX = toJd(31, 12, YEAR_MAX);
var WEEKDAYS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật'];   // jd % 7

function $(id) { return document.getElementById(id); }

var gridEl  = $('cal-grid');
var monthEl = $('cal-month');
var yearEl  = $('cal-year');

var view;       // { m, y }: the month on screen
var selected;   // jd of the day shown in the detail column

function todayJd() {
  var now = new Date();
  return toJd(now.getDate(), now.getMonth() + 1, now.getFullYear());
}

function solarText(jd) { var s = fromJd(jd); return s.d + '/' + s.m + '/' + s.y; }

function monthText(l) { return 'tháng ' + l.m + (l.leap ? ' nhuận' : ''); }

function lunarText(l) { return 'ngày ' + l.d + ' ' + monthText(l) + ' năm ' + canChiYear(l.y); }

function monthRange() {
  var first = toJd(1, view.m, view.y);
  var next  = view.m === 12 ? toJd(1, 1, view.y + 1) : toJd(1, view.m + 1, view.y);
  return { first: first, last: next - 1 };
}

function dayCell(jd, first, today) {
  var l = toLunar(jd), names = holidays(jd, l);
  var cls = 'cal-day' + (l.d === 1 || l.d === 15 ? ' cal-key' : '') + (names.length ? ' cal-holiday' : '');
  var label = WEEKDAYS[jd % 7] + ' ' + solarText(jd) + ', âm lịch ' + lunarText(l) +
    (names.length ? ', ' + names.join(', ') : '');
  /* The lunar month is only written where it starts, and on the first cell */
  var small = l.d === 1 || jd === first ? l.d + '/' + l.m + (l.leap ? 'n' : '') : l.d;
  return '<td><button type="button" class="' + cls + '" data-jd="' + jd + '" aria-label="' + label + '"' +
    ' aria-pressed="' + (jd === selected) + '"' + (jd === today ? ' aria-current="date"' : '') + '>' +
    '<span class="cal-solar">' + (jd - first + 1) + '</span>' +
    '<span class="cal-lunar">' + small + '</span></button></td>';
}

function renderMonth() {
  var r = monthRange(), today = todayJd();
  var lead = r.first % 7;   // empty cells before the 1st; weeks start on Monday
  var html = '<tr>', events = '';
  for (var i = 0; i < lead; i++) html += '<td></td>';
  for (var jd = r.first; jd <= r.last; jd++) {
    if (jd > r.first && jd % 7 === 0) html += '</tr><tr>';
    html += dayCell(jd, r.first, today);
    var l = toLunar(jd), names = holidays(jd, l);
    if (names.length) {
      events += '<li><span>' + fromJd(jd).d + '/' + view.m + '</span> ' + names.join(', ') +
        ' <span class="meta">(' + l.d + '/' + l.m + ' âm lịch)</span></li>';
    }
  }
  /* Fill the last week too: the row lines are drawn by the cells */
  for (var end = r.last + 1; end % 7 !== 0; end++) html += '<td></td>';
  gridEl.innerHTML = html + '</tr>';
  monthEl.value = view.m;
  yearEl.value  = view.y;
  $('cal-prev').disabled = view.y === YEAR_MIN && view.m === 1;
  $('cal-next').disabled = view.y === YEAR_MAX && view.m === 12;
  $('events-title').textContent = 'Ngày lễ tháng ' + view.m + '/' + view.y;
  $('events').innerHTML = events || '<li>Không có ngày lễ nào trong tháng này.</li>';
}

function detail(label, value) { return '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>'; }

function renderDay() {
  var s = fromJd(selected), l = toLunar(selected), term = solarTerm(selected), since = fromJd(term.since);
  var names = holidays(selected, l);
  $('day').innerHTML =
    '<p class="meta">' + WEEKDAYS[selected % 7] + ', ' + s.d + ' tháng ' + s.m + ', ' + s.y + '</p>' +
    '<h2>Ngày ' + l.d + ' ' + monthText(l) + '</h2>' +
    (names.length ? '<p class="day-holiday">' + names.join(', ') + '</p>' : '') +
    '<dl>' +
      detail('Năm', canChiYear(l.y)) +
      detail('Tháng', canChiMonth(l.m, l.y) + (l.leap ? ' (nhuận)' : '') + ', ' + (l.length === 30 ? 'đủ 30 ngày' : 'thiếu 29 ngày')) +
      detail('Ngày', canChiDay(selected)) +
      detail('Tiết khí', term.name + ' (từ ' + since.d + '/' + since.m + ')') +
      detail('Giờ hoàng đạo', goodHours(selected).map(function(h) {
        return '<span class="hour">' + h.name + ' (' + h.from + '–' + h.to + 'h)</span>';
      }).join(', ')) +
    '</dl>';
}

function select(jd) {
  selected = jd;
  var s = fromJd(jd);
  view = { m: s.m, y: s.y };
  renderMonth();
  renderDay();
}

/* Changing month selects today if it is in there, otherwise the 1st */
function showMonth(m, y) {
  if (m < 1)  { m = 12; y--; }
  if (m > 12) { m = 1;  y++; }
  if (y < YEAR_MIN || y > YEAR_MAX) return;
  view = { m: m, y: y };
  var r = monthRange(), today = todayJd();
  select(today >= r.first && today <= r.last ? today : r.first);
}

/* ── Converters ─────────────────────────────────────────────────────────────── */
function inRange(jd) { return jd >= JD_MIN && jd <= JD_MAX; }

function convertSolar(e) {
  e.preventDefault();
  var p = $('solar-date').value.split('-').map(Number);   // yyyy-mm-dd
  var jd = p.length === 3 ? toJd(p[2], p[1], p[0]) : NaN;
  if (!inRange(jd)) {
    $('solar-result').textContent = 'Chọn một ngày từ năm ' + YEAR_MIN + ' đến ' + YEAR_MAX + '.';
    return;
  }
  var l = toLunar(jd);
  $('solar-result').textContent = 'Âm lịch: ' + lunarText(l) + ' (' + l.d + '/' + l.m + (l.leap ? ' nhuận' : '') + '/' + l.y + ').';
  select(jd);
}

/* A date in a month that is repeated that year has two answers: show both instead of asking which */
function convertLunar(e) {
  e.preventDefault();
  var out = $('lunar-result');
  var d = Number($('lunar-day').value), m = Number($('lunar-month').value), y = Number($('lunar-year').value);
  if (!Number.isInteger(y) || y < YEAR_MIN || y > YEAR_MAX) {
    out.textContent = 'Nhập năm từ ' + YEAR_MIN + ' đến ' + YEAR_MAX + '.';
    return;
  }
  var hasLeap = fromLunar(1, m, y, true) !== null;
  var found = [];
  var lines = (hasLeap ? [false, true] : [false]).map(function(leap) {
    var jd = fromLunar(d, m, y, leap);
    var name = hasLeap ? 'Tháng ' + m + (leap ? ' nhuận' : ' thường') : 'Dương lịch';
    if (jd === null) return (hasLeap ? name : 'Tháng ' + m) + ' năm ' + canChiYear(y) + ' (' + y + ') chỉ có 29 ngày.';
    found.push(jd);
    return name + ': ' + WEEKDAYS[jd % 7] + ', ' + solarText(jd) + '.';
  });
  if (hasLeap) lines.unshift('Năm ' + canChiYear(y) + ' (' + y + ') có 2 tháng ' + m + ':');
  out.textContent = lines.join('\n');
  if (found.length && inRange(found[0])) select(found[0]);   // the end of lunar 2100 falls in 2101, off the calendar
}

/* ── Start ──────────────────────────────────────────────────────────────────── */
function options(count, prefix) {
  var html = '';
  for (var i = 1; i <= count; i++) html += '<option value="' + i + '">' + prefix + i + '</option>';
  return html;
}

monthEl.innerHTML = options(12, 'Tháng ');
$('lunar-day').innerHTML   = options(30, '');
$('lunar-month').innerHTML = options(12, '');

gridEl.addEventListener('click', function(e) {
  var btn = e.target.closest('[data-jd]');
  if (!btn) return;
  select(Number(btn.dataset.jd));
  gridEl.querySelector('[aria-pressed="true"]').focus();   // the redraw replaced the focused button
});
$('cal-prev').addEventListener('click', function() { showMonth(view.m - 1, view.y); });
$('cal-next').addEventListener('click', function() { showMonth(view.m + 1, view.y); });
$('cal-today').addEventListener('click', function() { select(todayJd()); });
monthEl.addEventListener('change', function() { showMonth(Number(monthEl.value), view.y); });
yearEl.addEventListener('change', function() {
  var y = Math.round(Number(yearEl.value)) || view.y;
  showMonth(view.m, Math.min(YEAR_MAX, Math.max(YEAR_MIN, y)));
});
$('solar-form').addEventListener('submit', convertSolar);
$('lunar-form').addEventListener('submit', convertLunar);

var now = fromJd(todayJd()), nowLunar = toLunar(todayJd());
$('today-line').textContent = 'Hôm nay ' + solarText(todayJd()) + ', âm lịch ' + lunarText(nowLunar) + '.';
$('solar-date').value  = now.y + '-' + String(now.m).padStart(2, '0') + '-' + String(now.d).padStart(2, '0');
$('lunar-day').value   = nowLunar.d;
$('lunar-month').value = nowLunar.m;
$('lunar-year').value  = nowLunar.y;
select(todayJd());

}());
