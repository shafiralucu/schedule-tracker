/**
 * MODULE 2 — Teaching hours, built only from the Weekly Schedule per-day tab snapshots
 * this system takes itself (Archive_Schedule). Own logs: TH_DailyLog, TH_Sessions,
 * TH_WeeklyTotals, TH_SkippedRows. Nothing is ever deleted; a recomputation
 * (e.g. a session added to TH_Cancelled later) appends a new Revision.
 */
var TT = { CLASS: 'class', UC: 'UC', MEETING: 'meeting' };

/** Pure. rows = filled-down snapshot rows of date D. opts = {cancelled:[], staff:{normName:true}} */
function classifyDay_(rows, D, opts) {
  opts = opts || {};
  var cancelled = (opts.cancelled || []).filter(function (c) { return c.date === D; });
  var staff = opts.staff || {};
  var sessions = [], skipped = [];
  var skip = function (r, why) { skipped.push({ rowNo: r.rowNo, time: r.time, pic: r.pic, student: r.student, arrange: r.arrange, reason: why }); };
  var isStaff = function (n) { var t = normName_(n).replace(/\./g, ''); return !!instructorOf_(t) || !!staff[t]; };
  var splitNames = function (s) { return String(s || '').split(/,|&|\/|\+|\band\b|\bdan\b/i).map(cleanName_).filter(String); };
  var tracked = function (list) { return list.map(instructorOf_).filter(String); };

  rows.forEach(function (r) {
    if (!r.student) return;
    var arr = r.arrange || '', arrLow = arr.toLowerCase(), rem = r.remarks || '', stu = r.student;
    var code = parseLessonCode_(arr);
    var dated = code ? null : parseSheetDate_(arr, D);
    if (arr === '-') return skip(r, "Lesson Arrange '-' (leave / no class)");
    if (dated && dated !== D) return skip(r, 'Dated row for ' + dated);
    if (/\brepl\b/i.test(rem) && !dated) return skip(r, "'Repl' in Remarks and Lesson Arrange is not a date");
    if (/^all\b/i.test(stu) && !/all senior instructor/i.test(stu)) return skip(r, 'All-instructor row (not counted)');
    var tr = parseTimeRange_(r.time);
    if (!tr || tr.end === null) return skip(r, "Time not readable: '" + r.time + "'");

    var picNames = splitNames(r.pic);
    // Who teaches (Lesson Arrange decides)
    var teacher = [];
    if (code) teacher = [code.name];
    else if (instructorOf_(arr)) teacher = [arr];
    else if (!dated && /^[a-z][a-z.\s]{1,20}$/i.test(arr) && !/weekly|^(monday|tuesday|wednesday|thursday|friday|saturday)$/i.test(arr)) teacher = [arr]; // non-tracked person
    else teacher = picNames;

    var type, people = []; // [{name, role}]
    var add = function (names, role) { tracked(names).forEach(function (n) { if (!people.some(function (p) { return p.name === n; })) people.push({ name: n, role: role }); }); };
    var parts = splitNames(stu);
    if (/all senior instructor/i.test(stu)) {
      type = TT.MEETING; add(CFG.SENIOR_MEETING, 'Senior meeting'); add(picNames, 'PIC');
    } else if (/\b(meeting|rapat|fgd|training|briefing)\b/i.test(rem + ' ' + stu)) {
      type = TT.MEETING; add(picNames, 'PIC'); add(parts, 'Participant');
    } else if (parts.length && parts.every(isStaff)) {
      type = TT.UC; add(picNames, 'PIC'); add(parts, 'Checked');
    } else if (/update\s*(confirm|offer)/i.test(rem) && !/update\s*sched/i.test(rem)) {
      type = TT.MEETING; add(teacher, 'Parent update');
    } else {
      var ij = parseIjin_(rem, D);
      if (ijinCovers_(ij, D)) return skip(r, "Leave in Remarks: '" + ijinCoveringSegment_(ij, D).text + "'");
      type = TT.CLASS;
      add(teacher, code || instructorOf_(arr) ? 'Teacher' : 'Teacher (PIC)');
      if (r.assist && r.assist !== '-') add(splitNames(r.assist), 'Assistant');
      var obs = rem.split('|').filter(function (s) { return /observ/i.test(s); }).join(' ');
      if (obs) add(obs.split(/[\s,]+/), 'Observer');
    }
    // cancelled sessions (own exclusion list)
    var kept = people.filter(function (p) {
      var c = cancelled.filter(function (c) {
        return tr.start >= c.start && tr.end <= c.end && (!c.instructor || c.instructor === p.name);
      })[0];
      if (c) skip(r, 'Cancelled (' + p.name + '): ' + c.reason);
      return !c;
    });
    if (!kept.length) { if (!people.length) skip(r, 'No tracked instructor involved'); return; }
    kept.forEach(function (p) {
      sessions.push({ date: D, instructor: p.name, type: type, start: tr.start, end: tr.end, role: p.role,
        slotPic: r.pic, student: stu, term: r.term || r.program, rowNo: r.rowNo, snapId: r.snapId || '' });
    });
  });
  return { sessions: mergeSessions_(sessions), skipped: skipped };
}

/** Merge rows of the same slot: one session per instructor+type+start+end. */
function mergeSessions_(list) {
  var m = {}, out = [];
  list.forEach(function (s) {
    var k = [s.instructor, s.type, s.start, s.end].join('|');
    if (!m[k]) { m[k] = { date: s.date, instructor: s.instructor, type: s.type, start: s.start, end: s.end, roles: [], pics: [], students: [], terms: [], rows: [], snapId: s.snapId }; out.push(m[k]); }
    var o = m[k];
    if (o.roles.indexOf(s.role) < 0) o.roles.push(s.role);
    if (s.slotPic && o.pics.indexOf(s.slotPic) < 0) o.pics.push(s.slotPic);
    if (o.students.indexOf(s.student) < 0) o.students.push(s.student);
    if (s.term && o.terms.indexOf(s.term) < 0) o.terms.push(s.term);
    o.rows.push(s.rowNo);
  });
  return out;
}

/** Pure. Per-instructor day summary from merged sessions. */
function summarizeDay_(sessions, D) {
  var out = {};
  CFG.INSTRUCTORS.forEach(function (n) { out[n] = { date: D, instructor: n, classH: 0, ucH: 0, meetH: 0, totalH: 0, classes: 0, pm1: 0 }; });
  CFG.INSTRUCTORS.forEach(function (n) {
    var mine = sessions.filter(function (s) { return s.instructor === n; });
    var iv = function (t) { return mine.filter(function (s) { return !t || s.type === t; }).map(function (s) { return [s.start, s.end]; }); };
    var o = out[n];
    o.classH = round2_(unionMinutes_(iv(TT.CLASS)) / 60);
    o.ucH = round2_(unionMinutes_(iv(TT.UC)) / 60);
    o.meetH = round2_(unionMinutes_(iv(TT.MEETING)) / 60);
    o.totalH = round2_(unionMinutes_(iv(null)) / 60);
    var slots = {};
    mine.filter(function (s) { return s.type === TT.CLASS; }).forEach(function (s) { slots[s.start + '-' + s.end] = s.start; });
    o.classes = Object.keys(slots).length;
    o.pm1 = Object.keys(slots).filter(function (k) { return slots[k] === 13 * 60; }).length;
  });
  return out;
}

/* ---------------- GAS glue ---------------- */

function loadCancelled_() {
  return readRows_(SHEETS.CANCELLED).map(function (r) {
    var d = parseSheetDate_(r[0], todayYmd_());
    var s = hhmmToMin_(r[1]), e = hhmmToMin_(r[2]);
    if (!d || s === null || e === null) return null;
    return { date: d, start: s, end: e, reason: r[3] || 'cancelled', instructor: instructorOf_(r[4]) || '' };
  }).filter(Boolean);
}
function loadStaff_() {
  var m = {};
  readRows_(SHEETS.TRAINEES).forEach(function (r) { var n = normName_(r[0]); if (n) m[n] = true; });
  return m;
}

function computeDay_(D, cancelled, staff) {
  var rows = scheduleRowsFor_(D);
  if (!rows) return null;
  var res = classifyDay_(rows, D, { cancelled: cancelled, staff: staff });
  res.summary = summarizeDay_(res.sessions, D);
  res.snapId = rows.length ? rows[0].snapId : '';
  return res;
}

/** Append day logs for closed days (and new revisions when the inputs changed). Then weekly totals. */
function finalizeHours_(now) {
  var today = todayYmd_(now), stamp = stampWib_(now);
  var cancelled = loadCancelled_(), staff = loadStaff_();
  var staffSig = simpleHash_(JSON.stringify(Object.keys(staff).sort()));
  var props = PropertiesService.getScriptProperties().getProperties();
  var dates = Object.keys(props).filter(function (k) { return k.indexOf('sch:') === 0; })
    .map(function (k) { return k.slice(4); }).filter(function (d) { return d < today; }).sort();
  var daily = [], sess = [], skipped = [], touchedWeeks = {};
  dates.forEach(function (D) {
    var cSig = simpleHash_(JSON.stringify(cancelled.filter(function (c) { return c.date === D; })) + staffSig);
    var ptr = props['thd:' + D] ? JSON.parse(props['thd:' + D]) : null;
    if (ptr && ptr.cSig === cSig) return;
    var res = computeDay_(D, cancelled, staff);
    if (!res) return;
    var sig = simpleHash_(JSON.stringify(res.summary) + JSON.stringify(res.sessions));
    if (ptr && ptr.sig === sig) { prop_('thd:' + D, { rev: ptr.rev, sig: sig, cSig: cSig }); return; }
    var rev = ptr ? ptr.rev + 1 : 1;
    var reason = rev === 1 ? 'Day closed' : 'Recomputed: cancelled list / staff list changed';
    CFG.INSTRUCTORS.forEach(function (n) {
      var o = res.summary[n];
      daily.push([D, weekdayName_(D), n, o.classH, o.ucH, o.meetH, o.totalH, o.classes, o.pm1, res.snapId, rev, stamp, reason]);
    });
    res.sessions.forEach(function (s) {
      sess.push([D, s.instructor, s.type, minToHhmm_(s.start), minToHhmm_(s.end), round2_((s.end - s.start) / 60),
        s.roles.join(', '), s.pics.join(', '), s.students.join(', '), s.terms.join(', '), s.rows.join(', '), s.snapId, rev, stamp]);
    });
    if (rev === 1) res.skipped.forEach(function (k) { skipped.push([D, res.snapId, k.rowNo, k.time, k.pic, k.student, k.arrange, k.reason, stamp]); });
    prop_('thd:' + D, { rev: rev, sig: sig, cSig: cSig });
    touchedWeeks[mondayOf_(D)] = true;
  });
  appendRows_(SHEETS.HOURS_DAILY, daily);
  appendRows_(SHEETS.HOURS_SESSIONS, sess);
  appendRows_(SHEETS.HOURS_SKIPPED, skipped);
  var weeks = finalizeWeeks_(today, stamp);
  return { days: daily.length / CFG.INSTRUCTORS.length, sessions: sess.length, weeks: weeks };
}

/** Latest revision of each (date, instructor) daily row. */
function latestDaily_() {
  var best = {};
  readRows_(SHEETS.HOURS_DAILY).forEach(function (r) {
    var k = r[0] + '|' + r[2];
    if (!best[k] || +r[10] > +best[k][10]) best[k] = r;
  });
  return Object.keys(best).map(function (k) { return best[k]; });
}

/** Pure. Weekly totals from latest daily rows of one week. Counters use Mon–Fri only. */
function weeklyFromDaily_(dailyRows, weekStart) {
  var out = {};
  CFG.INSTRUCTORS.forEach(function (n) { out[n] = { classH: 0, ucH: 0, meetH: 0, totalH: 0, pm1: 0, threeDays: 0, days: 0 }; });
  dailyRows.forEach(function (r) {
    if (mondayOf_(r[0]) !== weekStart || !out[r[2]]) return;
    var o = out[r[2]], wd = weekdayIdx_(r[0]);
    o.classH += +r[3]; o.ucH += +r[4]; o.meetH += +r[5]; o.totalH += +r[6]; o.days++;
    if (wd >= 1 && wd <= 5) { o.pm1 += +r[8]; if (+r[7] >= 3) o.threeDays++; }
  });
  Object.keys(out).forEach(function (n) { ['classH', 'ucH', 'meetH', 'totalH'].forEach(function (k) { out[n][k] = round2_(out[n][k]); }); });
  return out;
}

function finalizeWeeks_(today, stamp) {
  var daily = latestDaily_();
  var weeks = {};
  daily.forEach(function (r) { weeks[mondayOf_(r[0])] = true; });
  var rows = [];
  Object.keys(weeks).sort().forEach(function (W) {
    if (addDays_(W, 5) >= today) return; // week not closed yet (Saturday not over)
    var tot = weeklyFromDaily_(daily, W);
    var sig = simpleHash_(JSON.stringify(tot));
    var ptr = propJson_('thw:' + W);
    if (ptr && ptr.sig === sig) return;
    var rev = ptr ? ptr.rev + 1 : 1;
    CFG.INSTRUCTORS.forEach(function (n) {
      var o = tot[n];
      rows.push([W, n, o.classH, o.ucH, o.meetH, o.totalH, o.pm1, o.threeDays, o.days, rev, stamp]);
    });
    prop_('thw:' + W, { rev: rev, sig: sig });
  });
  appendRows_(SHEETS.HOURS_WEEKLY, rows);
  return rows.length / CFG.INSTRUCTORS.length;
}
