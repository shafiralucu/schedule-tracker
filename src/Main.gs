/**
 * The automatic snapshot. Runs from time-driven triggers (hourly + ~07:00 + ~23:30 WIB)
 * and, when data is older than CFG.FRESH_MS, from a page view. Server-side only.
 */
function runSnapshot(e) { return runSnapshot_(e && e.triggerUid ? 'trigger' : 'manual'); }
function runSnapshotAm() { return runSnapshot_('07:00', 'AM'); }
function runSnapshotPm() { return runSnapshot_('23:30', 'PM'); }

function runSnapshot_(trigger, forceArchive) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return { skipped: 'another run in progress' };
  var t0 = Date.now(), now = new Date(), res = { trigger: trigger };
  try {
    var kinder = readAttendance_('Kinder');
    var junior = readAttendance_('Junior');
    var students = kinder.concat(junior);
    res.kinder = kinder.length; res.junior = junior.length;

    res.schedule = snapshotScheduleToday_(now);

    var fs = updateFirstSeen_(students, now);
    res.newFirstSeen = fs.count;

    var label = archiveLabel_(now, forceArchive);
    if (label) archiveAttendance_(students, now, label);

    var lg = updateLpLog_(students, fs.map, now, { rcBudgetMs: /^page/.test(trigger) ? CFG.RC_LESSON_BUDGET_MS.page : CFG.RC_LESSON_BUDGET_MS.trigger });
    res.log = lg;

    res.hours = finalizeHours_(now);
    res.ok = true;
    prop_('LAST_RUN', stampWib_(now));
    prop_('LAST_RUN_RESULT', 'OK');
  } catch (err) {
    res.ok = false; res.error = String(err && err.stack || err);
    prop_('LAST_RUN_RESULT', 'ERROR: ' + String(err && err.message || err));
  } finally {
    try {
      appendRows_(SHEETS.RUNS, [[stampWib_(now), trigger, res.kinder || '', res.junior || '',
        res.schedule ? res.schedule.tab + ' ' + res.schedule.state : '', res.newFirstSeen || 0,
        res.log ? res.log.total + ' (new ' + res.log.created + ', upd ' + res.log.updated + ', report card checked ' + res.log.rcChecked + ', newly filled ' + res.log.rcNewFilled + ', late logged ' + res.log.lateLogged + ', date issues ' + res.log.dateIssues + ')' : '',
        ((Date.now() - t0) / 1000).toFixed(1), res.ok ? 'OK' : res.error]]);
    } catch (e2) { /* ignore logging failure */ }
    lock.releaseLock();
  }
  return res;
}

/* ------------- Schedule (today's per-day tab) ------------- */

function snapshotScheduleToday_(now) {
  var today = todayYmd_(now), tab = weekdayName_(today);
  if (CFG.DAY_TABS.indexOf(tab) < 0) return { tab: tab, state: 'no class day' };
  var data = readScheduleTab_(tab);
  if (!data) return { tab: tab, state: 'tab missing' };
  if (!data.rows.length) return { tab: tab, state: 'tab empty (kept previous snapshot)' };
  var hash = simpleHash_(JSON.stringify(data.rows));
  var ptr = propJson_('sch:' + today);
  if (ptr && ptr.hash === hash) return { tab: tab, state: 'unchanged ' + ptr.id };
  var id = 'S' + fmtTz_(now, 'yyyyMMdd-HHmm');
  var sh = storeSheet_(SHEETS.SCH_ARCHIVE);
  var start = sh.getLastRow() + 1, stamp = stampWib_(now);
  appendRows_(SHEETS.SCH_ARCHIVE, data.rows.map(function (r) {
    return [id, stamp, today, tab, r.rowNo, r.day, r.time, r.pic, r.term, r.student, r.arrange, r.assist, r.remarks, r.program, hash];
  }));
  prop_('sch:' + today, { id: id, at: stamp, row: start, n: data.rows.length, hash: hash });
  delete _schedCache[today];
  return { tab: tab, state: 'new ' + id };
}

var _schedCache = {};
/** Filled-down rows of the latest snapshot taken ON that date (null if none). */
function scheduleRowsFor_(ymd) {
  if (_schedCache[ymd] !== undefined) return _schedCache[ymd];
  var ptr = propJson_('sch:' + ymd);
  if (!ptr) return (_schedCache[ymd] = null);
  var v = storeSheet_(SHEETS.SCH_ARCHIVE).getRange(ptr.row, 1, ptr.n, 14).getDisplayValues();
  var rows = v.map(function (x) {
    return { snapId: x[0], rowNo: +x[4], day: x[5], time: x[6], pic: x[7], term: x[8], student: x[9], arrange: x[10], assist: x[11], remarks: x[12], program: x[13] };
  });
  var filled = fillDownSchedule_(rows).map(function (r) { r.snapId = ptr.id; return r; });
  return (_schedCache[ymd] = filled);
}

/* ------------- Attendance archive (~07:00 and ~23:30) ------------- */

function archiveLabel_(now, forced) {
  var h = hourWib_(now), today = todayYmd_(now);
  var slot = forced || ((h >= 6 && h < 12) ? 'AM' : (h >= 22 ? 'PM' : ''));
  if (!slot || prop_('arch:' + today + ':' + slot)) return '';
  return slot;
}

function archiveAttendance_(students, now, label) {
  var today = todayYmd_(now);
  ['Kinder', 'Junior'].forEach(function (p) {
    var data = students.filter(function (s) { return s.program === p; }).map(function (s) {
      return [s.row, s.name, s.status, s.instructor, s.day, s.time, s.term, s.lessonInstr, s.merged, s.slots.join(';'), s.remark];
    });
    var json = JSON.stringify(data), chunks = [];
    for (var i = 0; i < json.length; i += 45000) chunks.push(json.slice(i, i + 45000));
    appendRows_(SHEETS.ATT_ARCHIVE, [[stampWib_(now), p, label, data.length].concat(chunks)]);
  });
  prop_('arch:' + today + ':' + label, stampWib_(now));
}
