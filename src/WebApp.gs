/**
 * Web app. The page is served by Google; its data comes from getData(), which runs on
 * Google's servers (google.script.run), reads the storage spreadsheet, and — when the last
 * snapshot is older than CFG.FRESH_MS — first re-reads the source sheets. No browser-side
 * fetch to Google Sheets, no embedded data, no publish step.
 */
function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('The Lab GS — Transparency')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

function getData(opts) {
  opts = opts || {};
  var now = new Date();
  var last = prop_('LAST_RUN');
  var age = last ? (now.getTime() - Date.parse(last.replace(' ', 'T') + '+07:00')) : Infinity;
  var refreshed = null;
  if (opts.force || age > CFG.FRESH_MS) refreshed = runSnapshot_(opts.force ? 'page (re-check)' : 'page view');
  return buildPayload_(new Date(), refreshed);
}

function buildPayload_(now, refreshed) {
  var today = todayYmd_(now);
  var lp = readRows_(SHEETS.LOG).map(function (r, i) { var o = r.slice(0, SHEETS.LOG.header.length); o.push(i + 2); return o; });
  var manual = readRows_(SHEETS.MANUAL);

  var daily = latestDaily_();
  var horizon = addDays_(today, -7 * 26);
  var latestRev = {};
  daily.forEach(function (r) { latestRev[r[0]] = Math.max(latestRev[r[0]] || 0, +r[10]); });
  var sessions = readRows_(SHEETS.HOURS_SESSIONS).filter(function (r) { return r[0] >= horizon && +r[12] === latestRev[r[0]]; });
  var skipped = readRows_(SHEETS.HOURS_SKIPPED).filter(function (r) { return r[0] >= addDays_(today, -14); });
  var weeklyBest = {};
  readRows_(SHEETS.HOURS_WEEKLY).forEach(function (r) { var k = r[0] + '|' + r[1]; if (!weeklyBest[k] || +r[9] > +weeklyBest[k][9]) weeklyBest[k] = r; });

  // Today = provisional (day not closed yet), computed live from today's snapshot.
  var prov = null;
  try {
    var td = computeDay_(today, loadCancelled_(), loadStaff_());
    if (td) prov = {
      date: today, snapId: td.snapId,
      daily: CFG.INSTRUCTORS.map(function (n) { var o = td.summary[n]; return [today, weekdayName_(today), n, o.classH, o.ucH, o.meetH, o.totalH, o.classes, o.pm1, td.snapId, 'provisional']; }),
      sessions: td.sessions.map(function (s) { return [today, s.instructor, s.type, minToHhmm_(s.start), minToHhmm_(s.end), round2_((s.end - s.start) / 60), s.roles.join(', '), s.pics.join(', '), s.students.join(', '), s.terms.join(', '), s.rows.join(', '), s.snapId, 'provisional']; }),
      skipped: td.skipped.map(function (k) { return [today, td.snapId, k.rowNo, k.time, k.pic, k.student, k.arrange, k.reason]; })
    };
  } catch (e) { prov = { error: String(e) }; }

  var rcRows = readRows_(SHEETS.RC_AUDIT);
  var rcLast = prop_('RC_LAST');
  var rcActive = propJson_('rc:active');
  var rcHist = {};
  rcRows.forEach(function (r) {
    var h = rcHist[r[0]] = rcHist[r[0]] || { id: r[0], at: r[1], Kinder: [0, 0], Junior: [0, 0] };
    if (!h[r[2]]) return;
    h[r[2]][1]++;
    if (r[10] === 'Complete' || r[10] === 'Nothing due yet') h[r[2]][0]++;
  });

  return {
    now: stampWib_(now), today: today,
    lastRun: prop_('LAST_RUN'), lastResult: prop_('LAST_RUN_RESULT'), refreshed: refreshed ? !!refreshed.ok : null,
    instructors: CFG.INSTRUCTORS, trackStart: CFG.TRACK_START, rcTarget: CFG.RC_TARGET_AVG,
    lp: { header: SHEETS.LOG.header.concat(['Sheet Row']), rows: lp, manual: manual,
      lateLog: readRows_(SHEETS.LATE_LOG), dateIssues: readRows_(SHEETS.DATE_ISSUES) },
    th: { daily: daily, sessions: sessions, skipped: skipped, weekly: Object.keys(weeklyBest).map(function (k) { return weeklyBest[k]; }),
      today: prov, cancelled: readRows_(SHEETS.CANCELLED) },
    rc: { header: SHEETS.RC_AUDIT.header, rows: rcLast ? rcRows.filter(function (r) { return r[0] === rcLast; }) : [],
      last: rcLast, running: rcActive ? rcActive.id + ' (' + rcActive.cursor + ' done)' : '',
      history: Object.keys(rcHist).map(function (k) { return rcHist[k]; }),
      reference: [{ id: 'Manual audit', at: '2026-12-07', Kinder: [85, 104], Junior: [87, 107] }] }
  };
}

/** Drill-down evidence for one student: every first-seen record and the archive snapshots that hold them. */
function getStudentEvidence(program, name) {
  var n = normName_(name);
  var fs = readRows_(SHEETS.FIRST_SEEN).filter(function (r) { return r[0] === program && normName_(r[1]) === n; });
  return { header: SHEETS.FIRST_SEEN.header, rows: fs };
}

/** Raw schedule snapshot rows behind a teaching-hours session (traceability). */
function getScheduleRows(date, snapId, rowNos) {
  var want = {}; String(rowNos || '').split(/\s*,\s*/).forEach(function (x) { if (x) want[x] = true; });
  var ptr = propJson_('sch:' + date);
  var sh = storeSheet_(SHEETS.SCH_ARCHIVE);
  var rows = [];
  if (ptr && ptr.id === snapId) rows = sh.getRange(ptr.row, 1, ptr.n, SHEETS.SCH_ARCHIVE.header.length).getDisplayValues();
  else rows = readRows_(SHEETS.SCH_ARCHIVE).filter(function (r) { return r[0] === snapId; });
  return { header: SHEETS.SCH_ARCHIVE.header, rows: rows.filter(function (r) { return want[r[4]]; }) };
}
