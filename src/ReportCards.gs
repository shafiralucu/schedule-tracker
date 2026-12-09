/**
 * MODULE 3 — Report card completion (Kinder + Junior). Weekly (Monday) audit + manual run.
 * Report cards are per-student spreadsheets linked from Attendance col AX ("Link Student Report").
 * Tab = level from Attendance "Term" (K1 -> "Kinder 1", JF2 -> "Junior Foundation 2", ...).
 * Rows 13..22 = Lesson 1..10; scores in D..H (0 = empty).
 * A taught lesson = Attendance slot k has a date. It must be scored (all 5 > 0) by end of H+1.
 * Student "assessed" = no taught lesson past H+1 left unscored.
 * "Achieved target" = assessed AND average of scored lessons >= CFG.RC_TARGET_AVG.
 * Results are appended to RC_Audit (one row per student per audit). Never deleted.
 */
function runRcAudit() { return rcAuditStep_(true); }
function continueRcAudit() { return rcAuditStep_(false); }

function rcAuditStep_(fresh) {
  var lock = LockService.getUserLock(); // separate from the snapshot lock: the audit never blocks snapshots
  if (!lock.tryLock(25000)) { scheduleRcContinue_(); return 'busy, rescheduled'; }
  var t0 = Date.now(), now = new Date();
  try {
    var st = propJson_('rc:active');
    if (fresh || !st) {
      st = { id: 'RC' + fmtTz_(now, 'yyyyMMdd-HHmm'), started: stampWib_(now), auditDay: todayYmd_(now), cursor: 0 };
      appendRows_(SHEETS.RC_RUNS, [[st.id, st.started, '', '', 'started']]);
    }
    var students = readAttendance_('Kinder').concat(readAttendance_('Junior'))
      .filter(function (s) { return /^active$/i.test(s.status); });
    var out = [];
    while (st.cursor < students.length && Date.now() - t0 < CFG.RC_MAX_MS) {
      out.push(rcRowFor_(st, students[st.cursor], now));
      st.cursor++;
      if (out.length >= 25) { appendRows_(SHEETS.RC_AUDIT, out); out = []; prop_('rc:active', st); }
    }
    appendRows_(SHEETS.RC_AUDIT, out);
    if (st.cursor >= students.length) {
      appendRows_(SHEETS.RC_RUNS, [[st.id, st.started, stampWib_(new Date()), students.length, 'finished']]);
      prop_('rc:active', null);
      prop_('RC_LAST', st.id);
      clearRcContinue_();
      return 'finished ' + st.id;
    }
    prop_('rc:active', st);
    scheduleRcContinue_();
    return 'continuing ' + st.id + ' at ' + st.cursor + '/' + students.length;
  } finally { lock.releaseLock(); }
}

/** Read-only. Opens a student's report file: {tab, vals: 10 rows (Lesson 1..10) x A..L} or {tab, na: reason}. */
function rcOpenRows_(s) {
  var m = String(s.reportLink).match(/\/d\/([a-zA-Z0-9_-]{20,})/);
  var tab = CFG.RC_TAB_BY_TERM[s.term] || '';
  if (!m) return { tab: tab, na: 'No report link' };
  if (!tab) return { tab: '', na: 'Unknown term "' + s.term + '"' };
  try {
    var sh = SpreadsheetApp.openById(m[1]).getSheetByName(tab); // read-only
    if (!sh) return { tab: tab, na: 'Report tab not found' };
    return { tab: tab, vals: sh.getRange(CFG.RC_FIRST_ROW, 1, 10, 12).getDisplayValues() };
  } catch (e) {
    return { tab: tab, na: 'Cannot open (no access?)' };
  }
}

/** Instructor of the student's latest class in the Weekly Schedule (column F, Lesson Arrange), within 2 weeks. */
function scheduleInstructorOf_(s, today) {
  var wd = weekdayFromText_(s.day);
  if (!wd) return '';
  for (var i = 0; i < 14; i++) {
    var D = addDays_(today, -i);
    if (weekdayName_(D) !== wd) continue;
    var arr = arrangeInstructor_(schedFor_(scheduleRowsFor_(D), s.name));
    if (arr) return arr.instructor;
  }
  return '';
}

function rcRowFor_(st, s, now) {
  var due = rcDueLessons_(s.slots, st.auditDay);
  var base = [st.id, stampWib_(now), s.program, s.name, scheduleInstructorOf_(s, st.auditDay) || instructorOf_(s.instructor) || s.instructor, s.term];
  var link = s.reportLink;
  var o = rcOpenRows_(s), tab = o.tab;
  if (o.na) return base.concat([tab, due.length, '', rcMissingText_(due), o.na, '', 'No', link, s.program + ' Attendance row ' + s.row]);
  var vals = o.vals;
  var ev = evalReportCard_(vals, due);
  return base.concat([tab, due.length, ev.scoredDue, rcMissingText_(ev.missing), ev.status, ev.avg === null ? '' : ev.avg,
    ev.achieved ? 'Yes' : 'No', link, s.program + ' Attendance row ' + s.row]);
}

/** Pure. Taught lessons whose H+1 deadline has passed on auditDay: [{lesson, date}] */
function rcDueLessons_(slots, auditDay) {
  var out = [];
  slots.forEach(function (raw, i) {
    var d = parseSheetDate_(raw, auditDay);
    if (d && auditDay > deadlineOf_(d)) out.push({ lesson: i + 1, date: d });
  });
  return out;
}
function rcMissingText_(list) { return list.map(function (x) { return 'L' + x.lesson + ' (' + x.date + ')'; }).join(', '); }

/** Pure. A report-card lesson row counts as filled when all 5 scores (D..H) are > 0. */
function rcRowScored_(row) {
  return CFG.RC_SCORE_COLS.every(function (c) { var n = parseFloat(String((row || [])[c]).replace(',', '.')); return n > 0; });
}

/** Pure. vals = 10 rows (Lesson 1..10) x columns A..L. */
function evalReportCard_(vals, due) {
  var scored = rcRowScored_;
  var missing = due.filter(function (d) { return !scored(vals[d.lesson - 1] || []); });
  var sum = 0, cnt = 0;
  vals.forEach(function (row) {
    if (!scored(row)) return;
    CFG.RC_SCORE_COLS.forEach(function (c) { sum += parseFloat(String(row[c]).replace(',', '.')); cnt++; });
  });
  var avg = cnt ? round2_(sum / cnt) : null;
  var status = !due.length ? 'Nothing due yet' : (missing.length ? 'Empty past H+1' : 'Complete');
  var assessed = !missing.length;
  return { scoredDue: due.length - missing.length, missing: missing, status: status, avg: avg,
    achieved: assessed && due.length > 0 && avg !== null && avg >= CFG.RC_TARGET_AVG };
}

function scheduleRcContinue_() {
  clearRcContinue_();
  ScriptApp.newTrigger('continueRcAudit').timeBased().after(60 * 1000).create();
}
function clearRcContinue_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'continueRcAudit') ScriptApp.deleteTrigger(t); });
}

/* ---------------- Per-lesson Report Card timing (part of the Live Progress lateness rule) ---------------- */

/** RC_FirstSeen map: program|student|lessonNo|lessonDate -> {at, atDate, baseline} */
function loadRcFirstSeen_() {
  var m = {};
  readRows_(SHEETS.RC_FIRST_SEEN).forEach(function (r) {
    var k = r[0] + '|' + normName_(r[1]) + '|' + r[2] + '|' + r[3];
    if (!m[k]) m[k] = { at: r[4], atDate: String(r[4]).slice(0, 10), baseline: r[5] === 'yes' };
  });
  return m;
}
function rcLessonKey_(sKey, slot, date) { return sKey + '|' + slot + '|' + date; }

/**
 * Read-only check of the Report Card row of each candidate lesson.
 * cands: [{sKey, s (attendance student), slot, date, deadline, baseline}]
 * Opens each student's file once; most urgent first (deadline today, then past, then future).
 * Returns {added: n, na: {sKey: reason}, unchecked: {rcKey: true}} and updates rcMap in place.
 */
function rcLessonCheck_(cands, rcMap, now, budgetMs) {
  var t0 = Date.now(), today = todayYmd_(now), stamp = stampWib_(now);
  var rank = function (c) { return c.deadline === today ? 0 : c.deadline < today ? 1 : 2; };
  var byStudent = {}, order = [];
  cands.forEach(function (c) {
    if (!byStudent[c.sKey]) { byStudent[c.sKey] = []; order.push(c.sKey); }
    byStudent[c.sKey].push(c);
  });
  order.sort(function (a, b) {
    var ra = Math.min.apply(null, byStudent[a].map(rank)), rb = Math.min.apply(null, byStudent[b].map(rank));
    return ra - rb;
  });
  var out = [], na = {}, unchecked = {};
  order.forEach(function (sKey) {
    var list = byStudent[sKey];
    if (Date.now() - t0 > budgetMs) { list.forEach(function (c) { unchecked[rcLessonKey_(sKey, c.slot, c.date)] = true; }); return; }
    var o = rcOpenRows_(list[0].s);
    if (o.na) { na[sKey] = o.na; return; }
    list.forEach(function (c) {
      if (!rcRowScored_(o.vals[c.slot - 1])) return;
      var k = rcLessonKey_(sKey, c.slot, c.date);
      rcMap[k] = { at: stamp, atDate: today, baseline: !!c.baseline };
      out.push([c.s.program, c.s.name, String(c.slot), c.date, stamp, c.baseline ? 'yes' : 'no', o.tab,
        c.s.program + ' Attendance row ' + c.s.row + ' -> report link, tab ' + o.tab + ', Lesson ' + c.slot + ' row ' + (CFG.RC_FIRST_ROW + c.slot - 1)]);
    });
  });
  appendRows_(SHEETS.RC_FIRST_SEEN, out);
  return { added: out.length, na: na, unchecked: unchecked };
}
