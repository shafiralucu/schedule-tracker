/**
 * MODULE 1 — Live Progress lateness.
 * One LP_Log row = one Active student x one week (Mon–Sat). Rows are never deleted.
 * A lesson is done when BOTH are filled: the lesson date in the Attendance slots (AB..AK,
 * LP_FirstSeen) AND the Report Card row of that lesson (all 5 scores, RC_FirstSeen).
 * Deadline = 23:59 of the next class day (Sunday is a holiday: Saturday class -> Monday 23:59).
 * On time = both first seen filled by the deadline. Either one first seen after it = Late,
 * days late = class days (Mon–Sat) after the deadline, counted from the later of the two. Fill times come only from this system's snapshots.
 */
var ST = {
  NOT_FILLED: 'Not filled', LATE: 'Late', ON_TIME: 'On time', ALREADY: 'Already filled',
  LEAVE: 'Leave', PENDING: 'Still in deadline'
};
var LOGC = { // 0-based columns of LP_Log
  KEY: 0, PROGRAM: 1, STUDENT: 2, INSTRUCTOR: 3, DAYTIME: 4, LESSON: 5, CLASS_DATE: 6, DEADLINE: 7,
  FILLED: 8, FIRST_SEEN: 9, STATUS: 10, DAYS_LATE: 11, REMARKS: 12, SOURCE: 13, WEEK: 14, CREATED: 15, UPDATED: 16, NOTE: 17, RC_FIRST: 18
};

/* ---------------- FirstSeen ---------------- */

/** Record every lesson date the first time it is observed. Returns number of new records. */
function updateFirstSeen_(students, now) {
  var stamp = stampWib_(now);
  var minDate = addDays_(mondayOf_(CFG.TRACK_START), 0);
  var fs = loadFirstSeen_();
  var seen = {};
  readRows_(SHEETS.SEEN_STUDENTS).forEach(function (r) { seen[r[0] + '|' + normName_(r[1])] = true; });
  var newFs = [], newSeen = [];
  students.forEach(function (s) {
    var known = !!seen[s.key];
    s.slots.forEach(function (raw, i) {
      var ymd = parseSheetDate_(raw, todayYmd_(now));
      if (!ymd || ymd < minDate) return;
      var k = s.key + '|' + ymd;
      if (fs[k]) return;
      fs[k] = { at: stamp, baseline: !known, slot: i + 1 };
      newFs.push([s.program, s.name, ymd, stamp, known ? 'no' : 'yes', String(i + 1), s.program + ' Attendance row ' + s.row + ' (' + raw + ')']);
    });
    if (!known) { seen[s.key] = true; newSeen.push([s.program, s.name, stamp]); }
  });
  appendRows_(SHEETS.FIRST_SEEN, newFs);
  appendRows_(SHEETS.SEEN_STUDENTS, newSeen);
  return { count: newFs.length, map: fs };
}

function loadFirstSeen_() {
  var fs = {};
  readRows_(SHEETS.FIRST_SEEN).forEach(function (r, i) {
    var k = r[0] + '|' + normName_(r[1]) + '|' + r[2];
    if (!fs[k]) fs[k] = { at: r[3], baseline: r[4] === 'yes', slot: +r[5] || 0, fsRow: i + 2 };
  });
  return fs;
}

/** First-seen records for lesson dates inside the Mon–Sat week of classDate. */
function weekFills_(fsMap, studentKey, classDate) {
  var mon = mondayOf_(classDate), out = [];
  for (var i = 0; i < 6; i++) {
    var d = addDays_(mon, i), rec = fsMap[studentKey + '|' + d];
    if (rec) out.push({ date: d, at: rec.at, atDate: rec.at.slice(0, 10), baseline: rec.baseline, slot: rec.slot, fsRow: rec.fsRow });
  }
  out.sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
  return out;
}

/* ---------------- Pure status engine ---------------- */

/**
 * ctx: { classDate, today, prevStatus, fills:[{date,at,atDate,baseline,slot}], leave:{is,reason},
 *        present:boolean,
 *        rc: undefined (Live Progress only) | {state:'filled', at, atDate, baseline}
 *            | {state:'empty'} | {state:'na', reason} }
 * Returns {status, daysLate, filled, firstSeen, rcFirstSeen, notes[]}
 */
function evalLpStatus_(ctx) {
  var D = ctx.classDate, deadline = deadlineOf_(D), notes = [];
  var prev = ctx.prevStatus || '';
  var pastDeadline = ctx.today > deadline;

  // Frozen outcomes never change (Late is never turned into On time).
  if (prev === ST.LATE || prev === ST.ON_TIME || prev === ST.ALREADY) return { frozen: true };
  if (prev === ST.LEAVE && pastDeadline) return { frozen: true };

  var f = ctx.fills && ctx.fills.length ? ctx.fills[0] : null;
  var filledDates = (ctx.fills || []).map(function (x) { return x.date; });
  var rc = ctx.rc;
  var res = { status: '', daysLate: '', filled: filledDates.join(', '), firstSeen: '', rcFirstSeen: '', notes: notes };
  if (filledDates.length && filledDates.indexOf(D) < 0) notes.push('Filled with another date in the same week (moved class / replacement): ' + filledDates.join(', '));
  if (rc && rc.state === 'na') notes.push('Report Card not checked (' + rc.reason + '): judged on Live Progress only');

  if (ctx.leave && ctx.leave.is && !f) {
    res.status = ST.LEAVE;
    notes.push(ctx.leave.reason);
    if (prev === ST.NOT_FILLED) notes.push('Leave recorded after the deadline had passed');
    return res;
  }
  if (f) {
    var lpBase = f.baseline && prev !== ST.NOT_FILLED && prev !== ST.PENDING;
    res.firstSeen = (lpBase ? 'baseline ' : '') + f.at;
    if (ctx.leave && ctx.leave.is) notes.push('Ijin noted but lesson date was filled: ' + ctx.leave.reason);
    if (rc && rc.state === 'empty') {
      notes.push('Live Progress filled; Report Card Lesson ' + f.slot + ' not filled yet');
      if (!pastDeadline) { res.status = ST.PENDING; return res; }
      res.status = ST.NOT_FILLED;
      res.daysLate = workDaysLate_(deadline, ctx.today);
      return res;
    }
    var parts = [{ atDate: f.atDate, base: lpBase, what: 'Live Progress' }];
    if (rc && rc.state === 'filled') {
      var rcBase = rc.baseline && lpBase;
      res.rcFirstSeen = (rcBase ? 'baseline ' : '') + rc.at;
      parts.push({ atDate: rc.atDate, base: rcBase, what: 'Report Card' });
    }
    var late = parts.filter(function (p) { return !p.base && p.atDate > deadline; });
    if (late.length) {
      var last = late.reduce(function (x, y) { return y.atDate > x.atDate ? y : x; });
      res.status = ST.LATE;
      res.daysLate = workDaysLate_(deadline, last.atDate);
      notes.push('Late: ' + late.map(function (p) { return p.what; }).join(' + ') + ' first seen filled after the deadline');
    } else if (parts.some(function (p) { return p.base; })) {
      res.status = ST.ALREADY; res.daysLate = '';
      notes.push('Already filled when first seen; fill time unknown');
    } else {
      res.status = ST.ON_TIME; res.daysLate = 0;
    }
    return res;
  }
  if (!pastDeadline) { res.status = ST.PENDING; return res; }
  res.status = ST.NOT_FILLED;
  res.daysLate = workDaysLate_(deadline, ctx.today);
  return res;
}

/* ---------------- Leave decision for one student-week ---------------- */

function leaveFor_(student, sched, classDate) {
  var attRemark = student ? student.remark : '';
  var schRemark = sched ? sched.remarks : '';
  var parsedAtt = parseIjin_(attRemark, classDate);
  var parsedSch = parseIjin_(schRemark, classDate);
  var hasIjin = parsedAtt.hasIjin || parsedSch.hasIjin;
  var dash = sched && sched.arrange === '-';
  var ijinText = parsedAtt.segments.concat(parsedSch.segments).map(function (s) { return s.text; })
    .filter(function (t, i, a) { return a.indexOf(t) === i; }).join(' | ');
  if (dash && hasIjin) return { is: true, reason: "Lesson Arrange '-' + ijin in Remarks: '" + ijinText + "'", ambiguous: [] };
  var cov = ijinCoveringSegment_(parsedAtt, classDate) || ijinCoveringSegment_(parsedSch, classDate);
  if (cov) return { is: true, reason: "Leave: '" + cov.text + "'", ambiguous: [] };
  var amb = ijinAmbiguous_(parsedAtt).concat(ijinAmbiguous_(parsedSch))
    .map(function (s) { return s.text + ' (' + s.reason + ')'; })
    .filter(function (t, i, a) { return a.indexOf(t) === i; });
  return { is: false, reason: '', ambiguous: amb, dashNoIjin: dash && !hasIjin };
}

/* ---------------- Schedule lookup ---------------- */

/** Find the student's row in the schedule snapshot of that class date. */
function schedFor_(schedRows, name) {
  if (!schedRows) return null;
  var n = normName_(name);
  var hits = schedRows.filter(function (r) { return normName_(r.student) === n; });
  if (!hits.length) return null;
  var main = hits.filter(function (r) { return !/\brepl\b|\bmove\b/i.test(r.remarks); });
  return (main[0] || hits[0]);
}

/**
 * The instructor who actually taught that day = Weekly Schedule per-day tab, column F (Lesson Arrange):
 * "K2.8, Christina" -> Christina (lesson K2.8), or a bare name "Sugi" -> Sugi. Null if F names no instructor.
 */
function arrangeInstructor_(sched) {
  if (!sched) return null;
  var code = parseLessonCode_(sched.arrange);
  if (code) return { lesson: code.code + '.' + code.lesson, instructor: instructorOf_(code.name) || code.name, from: sched.arrange };
  var names = String(sched.arrange || '').split(/\s*[,&\/+]\s*|\s+dan\s+/).map(instructorOf_).filter(String);
  if (names.length) return { lesson: '', instructor: names.join(', '), from: sched.arrange };
  return null;
}

function lessonDisplay_(sched, student) {
  var arr = arrangeInstructor_(sched);
  if (arr && arr.lesson) return arr;
  if (arr) { // bare name in F: lesson number from Attendance, instructor from F
    var mm = student ? parseLessonCode_(student.merged) : null, ll = student ? parseLessonInstr_(student.lessonInstr) : null;
    return { lesson: mm ? mm.code + '.' + mm.lesson : ll ? (student.term ? student.term + '.' : '') + ll.lesson : '', instructor: arr.instructor };
  }
  var merged = student ? parseLessonCode_(student.merged) : null;
  if (merged) return { lesson: merged.code + '.' + merged.lesson, instructor: instructorOf_(merged.name) || merged.name };
  var li = student ? parseLessonInstr_(student.lessonInstr) : null;
  if (li) return { lesson: (student.term ? student.term + '.' : '') + li.lesson, instructor: instructorOf_(li.name) || li.name };
  return { lesson: '', instructor: student ? (instructorOf_(student.instructor) || student.instructor) : '' };
}

/* ---------------- Log update (GAS) ---------------- */

function updateLpLog_(students, fsMap, now, opts) {
  opts = opts || {};
  var today = todayYmd_(now), stamp = stampWib_(now);
  var byKey = {};
  students.forEach(function (s) { if (!byKey[s.key] || /^active$/i.test(s.status)) byKey[s.key] = s; });

  var rows = readRows_(SHEETS.LOG);
  var existing = {};
  rows.forEach(function (r, i) { existing[r[LOGC.KEY]] = i; });
  var manualKeys = {};
  readRows_(SHEETS.MANUAL).forEach(function (r) { manualKeys[r[0]] = true; });
  var newManual = [];
  var addManual = function (key, s, D, reason, text) {
    if (manualKeys[key]) return;
    manualKeys[key] = true;
    newManual.push([key, s.program, s.name, s.instructor, D || '', reason, text || '', stamp]);
  };

  // 1) Create rows for class dates in the window.
  var winStart = CFG.TRACK_START > addDays_(today, -8) ? CFG.TRACK_START : addDays_(today, -8);
  var newRows = [];
  students.forEach(function (s) {
    if (!/^active$/i.test(s.status)) return;
    var wd = weekdayFromText_(s.day);
    if (!wd) return; // listed under manual check below
    for (var D = winStart; D <= today; D = addDays_(D, 1)) {
      if (weekdayName_(D) !== wd) continue;
      var key = s.key + '|' + mondayOf_(D);
      if (existing[key] !== undefined) continue;
      var sched = schedFor_(scheduleRowsFor_(D), s.name);
      var lv = leaveFor_(s, sched, D);
      var fills = weekFills_(fsMap, s.key, D);
      if (lv.dashNoIjin && !lv.is) {
        addManual(key + '|DASH', s, D, "Lesson Arrange '-' without ijin in Remarks: not counted", sched ? sched.remarks : '');
        continue;
      }
      var allFull = s.slots.every(function (x) { return !!parseSheetDate_(x, D); });
      if (allFull && !fills.length && !lv.is) {
        addManual(key + '|FULL', s, D, 'All 10 slots already filled, no lesson date this week (term finished?)', '');
        continue;
      }
      var disp = lessonDisplay_(sched, s);
      var r = new Array(SHEETS.LOG.header.length).fill('');
      r[LOGC.KEY] = key; r[LOGC.PROGRAM] = s.program; r[LOGC.STUDENT] = s.name;
      r[LOGC.INSTRUCTOR] = disp.instructor; r[LOGC.DAYTIME] = (s.day + ' ' + s.time).trim();
      r[LOGC.LESSON] = disp.lesson; r[LOGC.CLASS_DATE] = D; r[LOGC.DEADLINE] = deadlineOf_(D);
      r[LOGC.WEEK] = mondayOf_(D); r[LOGC.CREATED] = stamp;
      r[LOGC.SOURCE] = s.program + ' Attendance row ' + s.row +
        (sched ? ' | Schedule ' + weekdayName_(D) + ' snap ' + sched.snapId + ' row ' + sched.rowNo + " ('" + sched.arrange + "')" : ' | no schedule snapshot for ' + D);
      newRows.push(r);
      existing[key] = -1;
      if (lv.ambiguous.length) addManual(key + '|AMBIG', s, D, 'Ambiguous ijin, not auto-excluded', lv.ambiguous.join(' | '));
    }
  });
  students.forEach(function (s) {
    if (/^active$/i.test(s.status) && !weekdayFromText_(s.day)) addManual(s.key + '|NODAY', s, '', 'No class day in Attendance: not counted', s.day);
  });

  var all = rows.concat(newRows);

  // 2a) Report Card rows of lessons that still need judging (read-only, time-budgeted).
  var rcMap = loadRcFirstSeen_(), cands = [];
  all.forEach(function (r) {
    var D = r[LOGC.CLASS_DATE], prev = r[LOGC.STATUS];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(D)) return;
    if (prev === ST.LATE || prev === ST.ON_TIME || prev === ST.ALREADY) return;
    var sKey = r[LOGC.KEY].split('|').slice(0, 2).join('|'), s = byKey[sKey];
    if (!s || !/^active$/i.test(s.status)) return;
    var f = weekFills_(fsMap, sKey, D)[0];
    if (!f || !f.slot || rcMap[rcLessonKey_(sKey, f.slot, f.date)]) return;
    cands.push({ sKey: sKey, s: s, slot: f.slot, date: f.date, deadline: deadlineOf_(D), baseline: f.baseline });
  });
  var rcRes = cands.length ? rcLessonCheck_(cands, rcMap, now, opts.rcBudgetMs || CFG.RC_LESSON_BUDGET_MS.trigger)
    : { added: 0, na: {}, unchecked: {} };

  // 2b) Evaluate status for new + existing (non-frozen) rows.
  var changedIdx = [];
  all.forEach(function (r, i) {
    var D = r[LOGC.CLASS_DATE];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(D)) return;
    var sKey = r[LOGC.KEY].split('|').slice(0, 2).join('|');
    var s = byKey[sKey];
    var present = !!(s && /^active$/i.test(s.status));
    var sched = schedFor_(scheduleRowsFor_(D), r[LOGC.STUDENT]);
    var lv = present ? leaveFor_(s, sched, D) : { is: false, ambiguous: [] };
    var fills = weekFills_(fsMap, sKey, D);
    var prev = r[LOGC.STATUS];
    var rc;
    if (fills.length && fills[0].slot) {
      var rk = rcLessonKey_(sKey, fills[0].slot, fills[0].date);
      if (rcMap[rk]) rc = { state: 'filled', at: rcMap[rk].at, atDate: rcMap[rk].atDate, baseline: rcMap[rk].baseline };
      else if (rcRes.na[sKey]) rc = { state: 'na', reason: rcRes.na[sKey] };
      else if (rcRes.unchecked[rk] && i < rows.length) return; // not checked this run (time budget): keep as is
      else if (present) rc = { state: 'empty' };
    }
    var res = evalLpStatus_({ classDate: D, today: today, prevStatus: prev, fills: fills, leave: lv, present: present, rc: rc });
    // Instructor of record = Lesson Arrange (column F) of that day's schedule, also for frozen and imported rows.
    var arr = arrangeInstructor_(sched);
    if (res.frozen) {
      if (arr && arr.instructor !== r[LOGC.INSTRUCTOR]) {
        var fx = r.slice();
        fx[LOGC.REMARKS] = (fx[LOGC.REMARKS] ? fx[LOGC.REMARKS] + '; ' : '') + 'Instructor set from Weekly Schedule ' + weekdayName_(D) + " column F ('" + arr.from + "'), was '" + r[LOGC.INSTRUCTOR] + "'";
        fx[LOGC.INSTRUCTOR] = arr.instructor;
        if (arr.lesson && !fx[LOGC.LESSON]) fx[LOGC.LESSON] = arr.lesson;
        fx[LOGC.UPDATED] = stamp; all[i] = fx;
        if (i < rows.length) changedIdx.push(i);
      }
      return;
    }
    if (rc && rc.state === 'na') addManual(r[LOGC.KEY] + '|RCNA', s, D,
      'Report Card could not be checked (' + rc.reason + '): judged on Live Progress only', '');
    if (!present && prev === ST.NOT_FILLED && !fills.length) {
      // Student left Active: stop the counter, keep the evidence.
      if (r[LOGC.REMARKS].indexOf('no longer Active') < 0) {
        r[LOGC.REMARKS] = (r[LOGC.REMARKS] ? r[LOGC.REMARKS] + '; ' : '') + 'Student no longer Active in Attendance as of ' + today + ' (counter stopped)';
        r[LOGC.UPDATED] = stamp; changedIdx.push(i);
      }
      return;
    }
    var notes = res.notes.slice();
    if (lv.ambiguous && lv.ambiguous.length && res.status !== ST.LEAVE) notes.push('Ambiguous ijin (manual check): ' + lv.ambiguous.join(' | '));
    var next = r.slice();
    next[LOGC.STATUS] = res.status;
    next[LOGC.DAYS_LATE] = res.daysLate === '' ? '' : String(res.daysLate);
    next[LOGC.FILLED] = res.filled;
    next[LOGC.FIRST_SEEN] = res.firstSeen;
    next[LOGC.RC_FIRST] = res.rcFirstSeen || '';
    next[LOGC.REMARKS] = notes.join('; ');
    if (arr && arr.instructor !== next[LOGC.INSTRUCTOR]) {
      if (next[LOGC.INSTRUCTOR]) notes.push('Instructor set from Weekly Schedule ' + weekdayName_(D) + " column F ('" + arr.from + "'), was '" + next[LOGC.INSTRUCTOR] + "'");
      next[LOGC.INSTRUCTOR] = arr.instructor;
      next[LOGC.REMARKS] = notes.join('; ');
    }
    if (arr && arr.lesson && next[LOGC.LESSON] !== arr.lesson) next[LOGC.LESSON] = arr.lesson;
    if (!next[LOGC.LESSON] || !next[LOGC.INSTRUCTOR]) {
      var disp = lessonDisplay_(sched, s);
      if (!next[LOGC.LESSON]) next[LOGC.LESSON] = disp.lesson;
      if (!next[LOGC.INSTRUCTOR]) next[LOGC.INSTRUCTOR] = disp.instructor;
    }
    var changed = [LOGC.STATUS, LOGC.DAYS_LATE, LOGC.FILLED, LOGC.FIRST_SEEN, LOGC.RC_FIRST, LOGC.REMARKS, LOGC.LESSON, LOGC.INSTRUCTOR]
      .some(function (c) { return String(next[c]) !== String(r[c]); });
    if (changed || i >= rows.length) {
      next[LOGC.UPDATED] = stamp;
      all[i] = next;
      if (i < rows.length) changedIdx.push(i);
    }
  });

  // 2c) LP_LateLog: one row per lesson that ended Late (filled, but after the deadline). Append only.
  //     Leave, '-' and not-filled lessons never go here.
  var lateKeys = {};
  readRows_(SHEETS.LATE_LOG).forEach(function (r) { lateKeys[r[0]] = true; });
  var newLate = [];
  all.forEach(function (r, i) {
    if (r[LOGC.STATUS] !== ST.LATE || lateKeys[r[LOGC.KEY]]) return;
    lateKeys[r[LOGC.KEY]] = true;
    var m = String(r[LOGC.REMARKS]).match(/Late: (.+?) first seen filled after the deadline/);
    var part = m ? m[1] : (/^Imported/.test(r[LOGC.SOURCE]) ? 'Live Progress (old tracker)' : 'Live Progress');
    newLate.push([r[LOGC.KEY], r[LOGC.PROGRAM], r[LOGC.STUDENT], r[LOGC.INSTRUCTOR], r[LOGC.LESSON], r[LOGC.CLASS_DATE],
      r[LOGC.DEADLINE], r[LOGC.FIRST_SEEN], r[LOGC.RC_FIRST] || '', part, r[LOGC.DAYS_LATE], r[LOGC.WEEK], stamp,
      'LP_Log row ' + (i + 2) + ' | ' + r[LOGC.SOURCE]]);
  });

  // 2d) LP_DateIssues: lesson dates written wrongly. Append only, one row per issue.
  var issueKeys = {};
  readRows_(SHEETS.DATE_ISSUES).forEach(function (r) { issueKeys[r[0]] = true; });
  var newIssues = [];
  var addIssue = function (key, program, name, instr, D, written, issue, seen, src) {
    if (issueKeys[key]) return;
    issueKeys[key] = true;
    newIssues.push([key, program, name, instr, D, written, issue, seen, src, stamp]);
  };
  all.forEach(function (r) {
    var D = r[LOGC.CLASS_DATE];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(D) || r[LOGC.STATUS] === ST.LEAVE) return;
    var sKey = r[LOGC.KEY].split('|').slice(0, 2).join('|'), s = byKey[sKey];
    weekFills_(fsMap, sKey, D).forEach(function (f) {
      if (f.date === D) return;
      addIssue(r[LOGC.KEY] + '|' + f.date, r[LOGC.PROGRAM], r[LOGC.STUDENT], r[LOGC.INSTRUCTOR], D, f.date,
        'Wrong date: written ' + f.date + ' (' + weekdayName_(f.date) + '), class is ' + D + ' (' + weekdayName_(D) + '). Typo, or a moved / replacement class?',
        (f.baseline ? 'baseline ' : '') + f.at, (s ? s.program + ' Attendance row ' + s.row + ', ' : '') + 'slot ' + f.slot);
    });
  });
  Object.keys(fsMap).forEach(function (k) {
    var p = k.split('|'), sKey = p[0] + '|' + p[1], ymd = p[2], rec = fsMap[k], s = byKey[sKey];
    if (!s || !/^active$/i.test(s.status)) return;
    var issue = '';
    if (weekdayIdx_(ymd) === 0) issue = 'Wrong date: ' + ymd + ' is a Sunday (no classes)';
    else if (ymd > String(rec.at).slice(0, 10)) issue = 'Wrong date: ' + ymd + ' was still in the future when it was written (first seen ' + rec.at + ')';
    if (issue) addIssue(sKey + '|' + ymd + '|DATE', s.program, s.name, instructorOf_(s.instructor) || s.instructor, '', ymd, issue,
      (rec.baseline ? 'baseline ' : '') + rec.at, s.program + ' Attendance row ' + s.row + ', slot ' + rec.slot);
  });

  // 3) Write: existing rows in place (system columns D..Q only; Lead Note untouched), new rows appended.
  if (changedIdx.length) {
    var lo = Math.min.apply(null, changedIdx), hi = Math.max.apply(null, changedIdx);
    var block = [];
    for (var j = lo; j <= hi; j++) block.push(all[j].slice(LOGC.INSTRUCTOR, LOGC.UPDATED + 1));
    writeBlock_(SHEETS.LOG, lo + 2, LOGC.INSTRUCTOR + 1, block);
    var rcBlock = [];
    for (var q = lo; q <= hi; q++) rcBlock.push([all[q][LOGC.RC_FIRST] || '']);
    writeBlock_(SHEETS.LOG, lo + 2, LOGC.RC_FIRST + 1, rcBlock); // column S; Lead Note (R) untouched
  }
  appendRows_(SHEETS.LOG, all.slice(rows.length));
  appendRows_(SHEETS.MANUAL, newManual);
  appendRows_(SHEETS.LATE_LOG, newLate);
  appendRows_(SHEETS.DATE_ISSUES, newIssues);
  return { created: newRows.length, updated: changedIdx.length, total: all.length, lateLogged: newLate.length, dateIssues: newIssues.length, rcChecked: cands.length, rcNewFilled: rcRes.added };
}
