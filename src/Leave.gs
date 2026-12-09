/**
 * Leave (ijin) parser. Only the "|"-segments containing "ijin"/"izin" are read.
 * Auto-exclusion only for clear dates:
 *   explicit date / list of days ("Ijin 23,30 nov dan 7 des 2026"),
 *   date range ("Ijin 10 Desember 2026 - 1 Januari 2027"),
 *   "selama <month>" / "bulan <month> dan <month>" (whole months),
 *   "mulai dari 7 November , Desember mulai masuk" (7..30 Nov).
 * Ambiguous (never auto-excluded, flagged for manual check):
 *   "Ijin sampai <month/date>" (no start date), open-ended "mulai ...", no date at all.
 */
function parseIjin_(text, refYmd) {
  var out = { hasIjin: false, segments: [] };
  if (!text) return out;
  String(text).split('|').forEach(function (raw) {
    var seg = raw.replace(/\s+/g, ' ').trim();
    var low = seg.toLowerCase();
    var k = low.search(/\b(ijin|izin)\b/);
    if (k < 0) return;
    out.hasIjin = true;
    var body = low.slice(k).replace(/^(ijin|izin)\s*/, '');
    out.segments.push(parseIjinBody_(seg, body, refYmd));
  });
  return out;
}

function parseIjinBody_(original, s, refYmd) {
  var seg = { text: original, kind: 'ambiguous', ranges: [], reason: '' };
  var range = function (a, b) { if (a && b && a <= b) seg.ranges.push([a, b]); };
  s = s.replace(/–|—/g, '-').replace(/\s+/g, ' ').trim();

  // 1) "sampai ..." without a start => ambiguous
  if (/\bsampai\b|\bsmp\b|\bhingga\b/.test(s) && !/\bmulai\b/.test(s) && !/\d{1,2}\s*[a-z]*\s*\d{0,4}\s*(-|s\/d)\s*\d/.test(s)) {
    seg.reason = 'no start date ("sampai")';
    return seg;
  }

  // 2) "mulai (dari) D Month [Y] ... <Month> mulai masuk" => D..day before the resume month
  var mStart = s.match(/\bmulai(?:\s+dari)?\s+(?:tgl\.?\s*|tanggal\s+)?(\d{1,2})\s+([a-z]+)\.?(?:\s+(\d{4}))?/);
  if (mStart && monthFromToken_(mStart[2])) {
    var mo = monthFromToken_(mStart[2]);
    var start = mStart[3] ? mkYmd_(+mStart[3], mo, +mStart[1]) : inferYear_(mo, +mStart[1], refYmd);
    var rest = s.slice(mStart.index + mStart[0].length);
    var mRes = rest.match(/([a-z]+)\.?(?:\s+(\d{4}))?\s+(?:mulai\s+)?(?:masuk|aktif|les)\b/) ||
               rest.match(/\b(?:masuk|aktif)(?:\s+(?:lagi|les|kembali))?\s+([a-z]+)\.?(?:\s+(\d{4}))?/);
    if (start && mRes && monthFromToken_(mRes[1])) {
      var rm = monthFromToken_(mRes[1]);
      var ry = mRes[2] ? +mRes[2] : (+start.slice(0, 4) + (rm < mo ? 1 : 0));
      range(start, addDays_(mkYmd_(ry, rm, 1), -1));
      seg.kind = 'range';
      return seg;
    }
    seg.reason = 'open-ended ("mulai" without return date)';
    return seg;
  }

  // 3) Whole months: "selama Desember", "bulan November dan Desember 2026"
  var mMon = s.match(/\b(selama|bulan|sebulan)\b\s*(.*)$/);
  if (mMon) {
    var toks = mMon[2].split(/[\s,]+/), months = [], year = null;
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i]; if (!t) continue;
      if (t === 'dan' || t === '&' || t === 'bulan') continue;
      if (/^\d{4}$/.test(t)) { year = +t; continue; }
      var mm = monthFromToken_(t);
      if (mm) { months.push(mm); continue; }
      break;
    }
    if (months.length) {
      months.forEach(function (m) {
        var first = year ? mkYmd_(year, m, 1) : inferYear_(m, 15, refYmd).slice(0, 8) + '01';
        var y = +first.slice(0, 4);
        range(first, addDays_(m === 12 ? mkYmd_(y + 1, 1, 1) : mkYmd_(y, m + 1, 1), -1));
      });
      seg.kind = 'months';
      return seg;
    }
  }

  // 4) Range "D [Month] [Y] - D Month [Y]"
  var mR = s.match(/(\d{1,2})\s*([a-z]+)?\.?\s*(\d{4})?\s*(?:-|s\/d|sd|sampai|hingga)\s*(\d{1,2})\s*([a-z]+)\.?\s*(\d{4})?/);
  if (mR && monthFromToken_(mR[5]) && (!mR[2] || monthFromToken_(mR[2]))) {
    var m2 = monthFromToken_(mR[5]), m1 = mR[2] ? monthFromToken_(mR[2]) : m2;
    var y2 = mR[6] ? +mR[6] : null, y1 = mR[3] ? +mR[3] : null;
    var b = y2 ? mkYmd_(y2, m2, +mR[4]) : inferYear_(m2, +mR[4], refYmd);
    var a = y1 ? mkYmd_(y1, m1, +mR[1]) : (b ? mkYmd_(+b.slice(0, 4) - (m1 > m2 ? 1 : 0), m1, +mR[1]) : null);
    if (a && b && a <= b) { range(a, b); seg.kind = 'range'; return seg; }
  }

  // 5) List of days with months: "23,30 nov dan 7 des 2026", "2 dan 9 des 2026", "9 des 2026"
  var tokens = s.replace(/,/g, ' , ').split(/\s+/), pendingDays = [], dated = [], yearless = [];
  for (var j = 0; j < tokens.length; j++) {
    var tk = tokens[j];
    if (!tk || tk === ',' || tk === 'dan' || tk === '&' || tk === 'tgl' || tk === 'tanggal') continue;
    if (/^\d{4}$/.test(tk)) { yearless.forEach(function (d) { d.y = +tk; }); yearless = []; continue; }
    if (/^\d{1,2}$/.test(tk)) { pendingDays.push(+tk); continue; }
    var mo3 = monthFromToken_(tk);
    if (mo3 && pendingDays.length) {
      pendingDays.forEach(function (d) { var o = { d: d, m: mo3, y: null }; dated.push(o); yearless.push(o); });
      pendingDays = [];
      continue;
    }
    if (dated.length || pendingDays.length) break; // stop at first unrelated word after dates started
  }
  if (dated.length) {
    dated.forEach(function (o) {
      var ymd = o.y ? mkYmd_(o.y, o.m, o.d) : inferYear_(o.m, o.d, refYmd);
      if (ymd) range(ymd, ymd);
    });
    if (seg.ranges.length) { seg.kind = 'dates'; return seg; }
  }
  seg.reason = 'no clear date';
  return seg;
}

function ijinCovers_(parsed, ymd) {
  return parsed.segments.some(function (sg) {
    return sg.kind !== 'ambiguous' && sg.ranges.some(function (r) { return ymd >= r[0] && ymd <= r[1]; });
  });
}
function ijinAmbiguous_(parsed) {
  return parsed.segments.filter(function (sg) { return sg.kind === 'ambiguous'; });
}
function ijinCoveringSegment_(parsed, ymd) {
  for (var i = 0; i < parsed.segments.length; i++) {
    var sg = parsed.segments[i];
    if (sg.kind !== 'ambiguous' && sg.ranges.some(function (r) { return ymd >= r[0] && ymd <= r[1]; })) return sg;
  }
  return null;
}
