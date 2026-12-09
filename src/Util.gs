/** Pure helpers (no Apps Script services except tzNow_/fmtTz_). Dates are 'yyyy-mm-dd' strings in WIB. */

var WEEKDAYS_ = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function fmtTz_(d, pattern) {
  if (typeof Utilities !== 'undefined') return Utilities.formatDate(d, CFG.TZ, pattern);
  // Node test fallback (WIB = UTC+7, no DST)
  var w = new Date(d.getTime() + 7 * 3600 * 1000);
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  return pattern
    .replace('yyyy', w.getUTCFullYear()).replace('MM', p(w.getUTCMonth() + 1)).replace('dd', p(w.getUTCDate()))
    .replace('HH', p(w.getUTCHours())).replace('mm', p(w.getUTCMinutes())).replace('ss', p(w.getUTCSeconds()));
}
function todayYmd_(now) { return fmtTz_(now || new Date(), 'yyyy-MM-dd'); }
function stampWib_(now) { return fmtTz_(now || new Date(), 'yyyy-MM-dd HH:mm:ss'); }
function hourWib_(now) { return Number(fmtTz_(now || new Date(), 'HH')); }

function ymdToUtc_(ymd) { var p = ymd.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
function utcToYmd_(t) {
  var d = new Date(t), p = function (n) { return (n < 10 ? '0' : '') + n; };
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
}
function addDays_(ymd, n) { return utcToYmd_(ymdToUtc_(ymd) + n * 86400000); }
function diffDays_(a, b) { return Math.round((ymdToUtc_(a) - ymdToUtc_(b)) / 86400000); } // a - b
function weekdayIdx_(ymd) { return new Date(ymdToUtc_(ymd)).getUTCDay(); }
function weekdayName_(ymd) { return WEEKDAYS_[weekdayIdx_(ymd)]; }
/** Deadline = end (23:59) of the next class day after D. Sunday is a holiday: Saturday class -> Monday. */
function deadlineOf_(D) { var d = addDays_(D, 1); return weekdayIdx_(d) === 0 ? addDays_(d, 1) : d; }
/** Days late = class days (Mon–Sat, Sundays not counted) after the deadline, up to and including ymd. */
function workDaysLate_(deadline, ymd) {
  var n = 0;
  for (var d = addDays_(deadline, 1); d <= ymd; d = addDays_(d, 1)) if (weekdayIdx_(d) !== 0) n++;
  return n;
}
function mondayOf_(ymd) { var w = weekdayIdx_(ymd); return addDays_(ymd, w === 0 ? -6 : 1 - w); }
function prettyDate_(ymd) {
  if (!ymd) return '';
  var m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var p = ymd.split('-');
  return WEEKDAYS_[weekdayIdx_(ymd)].slice(0, 3) + ' ' + (+p[2]) + ' ' + m[+p[1] - 1];
}

/** Month token (English / Indonesian / common typos) -> 1..12 or 0. */
function monthFromToken_(tok) {
  var t = String(tok || '').toLowerCase().replace(/[^a-z]/g, '');
  if (t.length < 3) return 0;
  if (/sember$/.test(t) || /^de[sc]/.test(t)) return 12;
  var map = { jan: 1, feb: 2, peb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, agt: 8, aug: 8,
    sep: 9, okt: 10, oct: 10, nov: 11, nop: 11 };
  var k = t.slice(0, 3);
  if (!map[k]) return 0;
  // reject common non-month words that share a prefix
  if (/^(mari|mart|mars|juna|aprx)/.test(t)) return 0;
  return map[k];
}

function pad2_(n) { return (n < 10 ? '0' : '') + n; }
function mkYmd_(y, m, d) {
  if (!(y > 1900) || !(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return null;
  var t = Date.UTC(y, m - 1, d), dt = new Date(t);
  if (dt.getUTCMonth() !== m - 1) return null;
  return utcToYmd_(t);
}
/** Pick the year (ref-1, ref, ref+1) that puts m/d closest to refYmd. */
function inferYear_(m, d, refYmd) {
  var ry = +refYmd.slice(0, 4), best = null, bestDiff = 1e9;
  [ry - 1, ry, ry + 1].forEach(function (y) {
    var s = mkYmd_(y, m, d); if (!s) return;
    var df = Math.abs(diffDays_(s, refYmd));
    if (df < bestDiff) { bestDiff = df; best = s; }
  });
  return best;
}
function normYear_(y) { y = +y; return y < 100 ? 2000 + y : y; }

/**
 * Parse a date as typed in the sheets: 31/08/2026, 12/10/26, 7/12/2026, 2026-12-03,
 * "9 Nov 26", "3 December 2026", "Feb 8, 2021", "10 Dec". Day-first for slashes.
 */
function parseSheetDate_(s, refYmd) {
  if (s === null || s === undefined) return null;
  s = String(s).trim();
  if (!s) return null;
  var m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return mkYmd_(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/))) return mkYmd_(normYear_(m[3]), +m[2], +m[1]);
  if ((m = s.match(/^(\d{1,2})\s*[\-\s]\s*([A-Za-z]{3,})\.?[\s\-,]*(\d{2,4})?$/))) {
    var mo = monthFromToken_(m[2]); if (!mo) return null;
    if (m[3]) return mkYmd_(normYear_(m[3]), mo, +m[1]);
    return refYmd ? inferYear_(mo, +m[1], refYmd) : null;
  }
  if ((m = s.match(/^([A-Za-z]{3,})\.?\s+(\d{1,2}),?\s*(\d{2,4})?$/))) {
    var mo2 = monthFromToken_(m[1]); if (!mo2) return null;
    if (m[3]) return mkYmd_(normYear_(m[3]), mo2, +m[2]);
    return refYmd ? inferYear_(mo2, +m[2], refYmd) : null;
  }
  return null;
}

/** "1.00-2.30pm" -> {start:780,end:870}; "11.00-done" -> {start:660,end:null}. Minutes from midnight. */
function parseTimeRange_(s) {
  if (!s) return null;
  var t = String(s).toLowerCase().replace(/\s+/g, '').replace(/–/g, '-');
  var parts = t.split('-');
  if (parts.length < 2) return null;
  var left = parseClock_(parts[0]), right = parseClock_(parts.slice(1).join('-'));
  if (!left) return null;
  var sMin = toMinutes_(left, right && right.suf);
  var eMin = right ? toMinutes_(right, null) : null;
  if (eMin !== null && eMin <= sMin) eMin = null; // cannot tell the end: treated as unparseable
  return { start: sMin, end: eMin };
}
function parseClock_(tok) {
  var m = String(tok).match(/^0*(\d{1,2})(?:[.:](\d{2}))?(am|pm)?$/);
  if (!m) return null;
  var h = +m[1], mi = m[2] ? +m[2] : 0;
  if (h > 23 || mi > 59) return null;
  return { h: h, m: mi, suf: m[3] || '' };
}
function toMinutes_(c, otherSuf) {
  var h = c.h;
  if (c.suf === 'pm') { if (h < 12) h += 12; }
  else if (c.suf === 'am') { if (h === 12) h = 0; }
  else if (h >= 1 && h <= 7) h += 12; // school hours: 1-7 without suffix are afternoon
  return h * 60 + c.m;
}
function minToHhmm_(m) { return m === null || m === undefined ? '' : pad2_(Math.floor(m / 60)) + ':' + pad2_(m % 60); }
function hhmmToMin_(s) {
  var m = String(s || '').trim().match(/^(\d{1,2})[:.](\d{2})\s*(am|pm)?$/i);
  if (!m) { var r = parseClock_(String(s || '').toLowerCase().replace(/\s+/g, '')); return r ? toMinutes_(r) : null; }
  var h = +m[1]; var suf = (m[3] || '').toLowerCase();
  if (suf === 'pm' && h < 12) h += 12; if (suf === 'am' && h === 12) h = 0;
  return h * 60 + (+m[2]);
}

function normName_(s) {
  return String(s || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}
function cleanName_(s) { return String(s || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim(); }

/** Map a token like "Mr. Muha" / "Sugih" to a tracked instructor, or ''. */
function instructorOf_(tok) {
  var t = normName_(tok).replace(/\./g, '').replace(/^(mr|ms|mrs|miss|kak|bu|pak)\s+/, '').trim();
  return CFG.ALIASES[t] || '';
}

/** "K2.8, Christina" / "JF1.10, Cici" -> {code:'K2', lesson:8, name:'Christina'} */
function parseLessonCode_(s) {
  var m = String(s || '').trim().match(/^([A-Za-z]{1,3}\d{0,2})\.(\d{1,2})\s*,\s*(.+?)\s*$/);
  if (!m) return null;
  return { code: m[1].toUpperCase(), lesson: +m[2], name: cleanName_(m[3]) };
}
/** Attendance Lesson Instructor "8, Christina" -> {lesson:8, name:'Christina'} */
function parseLessonInstr_(s) {
  var m = String(s || '').trim().match(/^(\d{1,2})\s*,\s*(.+?)\s*$/);
  return m ? { lesson: +m[1], name: cleanName_(m[2]) } : null;
}

/** "1. Monday" -> 'Monday' */
function weekdayFromText_(s) {
  var t = String(s || '').toLowerCase();
  for (var i = 1; i <= 6; i++) if (t.indexOf(WEEKDAYS_[i].toLowerCase()) >= 0) return WEEKDAYS_[i];
  var id = { senin: 1, selasa: 2, rabu: 3, kamis: 4, jumat: 5, sabtu: 6 };
  for (var k in id) if (t.indexOf(k) >= 0) return WEEKDAYS_[id[k]];
  return '';
}

function simpleHash_(s) {
  var h = 0; s = String(s);
  for (var i = 0; i < s.length; i++) { h = ((h << 5) - h + s.charCodeAt(i)) | 0; }
  return (h >>> 0).toString(16);
}
function round2_(x) { return Math.round(x * 100) / 100; }

/** Union length (minutes) of [start,end] intervals. */
function unionMinutes_(iv) {
  var a = iv.filter(function (x) { return x[1] !== null && x[1] > x[0]; })
    .map(function (x) { return [x[0], x[1]]; }).sort(function (p, q) { return p[0] - q[0]; });
  var tot = 0, cs = null, ce = null;
  a.forEach(function (x) {
    if (cs === null) { cs = x[0]; ce = x[1]; }
    else if (x[0] <= ce) { ce = Math.max(ce, x[1]); }
    else { tot += ce - cs; cs = x[0]; ce = x[1]; }
  });
  if (cs !== null) tot += ce - cs;
  return tot;
}
