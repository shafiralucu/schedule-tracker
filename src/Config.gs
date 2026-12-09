/**
 * The Lab Gading Serpong — Branch Transparency System
 * CONFIG. Source spreadsheets are READ-ONLY: the code only ever calls
 * getDisplayValues() on them (see Sources.gs). All writes go to the bound
 * storage spreadsheet (see Store.gs), which refuses any other target.
 */
var CFG = {
  TZ: 'Asia/Jakarta',

  SOURCES: {
    KINDER_LP: '1_FB-tUI9ST7yssCMVKC4OyhDe0LAZ7lvCyOtilnGoSw',
    JUNIOR_LP: '1qJHhOnKJMK59NLk04gkYrSMl7pT0gyDh3RVR8f2e7WM',
    SCHEDULE:  '1iTm301prmyoyxrFoGQ8xI2c5mM2sRXTqWWmO8SPH0u0',
    OLD_TRACKER: '1DrTfTVEPNLSG48XZHo6Y8dtAcxVDcTKlfG5AwUylI50' // one-time import only
  },

  ATTENDANCE_TAB: 'Attendance',
  DAY_TABS: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],

  // Module 1 tracking period start (Wednesday 2 Dec 2026)
  TRACK_START: '2026-12-02',

  // Attendance columns (0-based). Verified 9 Dec 2026 against both sheets.
  // Header row 3 / 4 labels are re-checked on every run (see Sources.gs).
  ATT: {
    NAME: 1,        // B  Full Name
    INSTRUCTOR: 2,  // C  Instructor
    DAY: 3,         // D  Day ("1. Monday")
    TIME: 4,        // E  Time
    PROGRAM: 5,     // F  Program
    STATUS: 13,     // N  Current Status
    REMARK: 22,     // W  Manual Remark
    TERM: 24,       // Y  Term (K1, KF2, J4, JF1 ...)
    LESSON_INSTR: 25, // Z  Lesson Instructor ("8, Christina")
    ASSIST: 26,     // AA Assist Instructor
    SLOT_FIRST: 27, // AB lesson-date slot 1
    SLOT_COUNT: 10, // AB..AK
    MERGED: 37,     // AL Merging Lesson Arrange ("K2.8, Christina")
    REPORT_LINK: 49 // AX Link Student Report
  },

  // Weekly Schedule per-day tab columns (0-based). NOTE: these differ from the
  // "Summary All" tab. Located by header name each run, these are fallbacks.
  SCH: { DAY: 0, TIME: 1, PIC: 2, TERM: 3, STUDENT: 4, ARRANGE: 5, ASSIST: 6, REMARKS: 7, PROGRAM: 8 },
  SCH_HEADERS: {
    TIME: 'time', PIC: 'main inst/pic', TERM: 'term-branch', STUDENT: 'student name',
    ARRANGE: 'lesson arrange date', ASSIST: 'assist instructor', REMARKS: 'remarks', PROGRAM: 'program'
  },

  // Module 2 — the 9 tracked instructors and spellings seen in the sheets.
  INSTRUCTORS: ['Christian', 'Christina', 'Cici', 'Felix', 'Muhajir', 'Shafira', 'Sugi', 'Vivi', 'Zidan'],
  ALIASES: {
    'christian': 'Christian', 'mr christian': 'Christian', 'ian': 'Christian', 'mr ian': 'Christian',
    'christina': 'Christina', 'ms christina': 'Christina', 'miss christina': 'Christina',
    'cici': 'Cici', 'miss cici': 'Cici', 'ms cici': 'Cici',
    'felix': 'Felix', 'mr felix': 'Felix',
    'muhajir': 'Muhajir', 'muha': 'Muhajir', 'mr muha': 'Muhajir', 'mr muhajir': 'Muhajir',
    'shafira': 'Shafira', 'fira': 'Shafira', 'miss shafira': 'Shafira',
    'sugi': 'Sugi', 'sugih': 'Sugi', 'mr sugi': 'Sugi', 'mr sugih': 'Sugi',
    'vivi': 'Vivi', 'miss vivi': 'Vivi', 'ms vivi': 'Vivi',
    'zidan': 'Zidan', 'mr zidan': 'Zidan'
  },
  SENIOR_MEETING: ['Christian', 'Shafira'], // "All Senior Instructor"

  // Report cards (Module 3)
  RC_FIRST_ROW: 13,      // "Lesson 1" row in each level tab
  RC_SCORE_COLS: [3, 4, 5, 6, 7], // D..H (0-based within A..L)
  RC_TARGET_AVG: 3,      // achieved target = filled AND average >= this
  RC_TAB_BY_TERM: {
    KF1: 'Kinder Foundation 1', KF2: 'Kinder Foundation 2',
    K1: 'Kinder 1', K2: 'Kinder 2', K3: 'Kinder 3', K4: 'Kinder 4',
    JF1: 'Junior Foundation 1', JF2: 'Junior Foundation 2',
    J1: 'Junior 1', J2: 'Junior 2', J3: 'Junior 3', J4: 'Junior 4'
  },
  RC_MAX_MS: 4.5 * 60 * 1000,   // stay under the 6-min Apps Script limit, continue in a follow-up run

  // A page view re-reads the sources if the last check is older than this.
  FRESH_MS: 10 * 60 * 1000,
  // Per-run time budget for checking Report Card rows of lessons (opens one file per student).
  RC_LESSON_BUDGET_MS: { trigger: 150 * 1000, page: 40 * 1000 }
};

/** Storage sheet names and headers. Logs are append-only (rows never deleted). */
var SHEETS = {
  LOG: { name: 'LP_Log', header: ['Key', 'Program', 'Student', 'Instructor', 'Day / Time', 'Lesson No.', 'Class Date', 'Deadline', 'Lesson Date Filled', 'First Seen Filled', 'Status', 'Days Late', 'Remarks', 'Source', 'Week Start', 'Created At', 'Updated At', 'Lead Note', 'Report Card First Seen Filled'] },
  FIRST_SEEN: { name: 'LP_FirstSeen', header: ['Program', 'Student', 'Lesson Date', 'First Seen At', 'Baseline', 'Slot', 'Source Row'] },
  SEEN_STUDENTS: { name: 'LP_SeenStudents', header: ['Program', 'Student', 'First Seen At'] },
  RC_FIRST_SEEN: { name: 'RC_FirstSeen', header: ['Program', 'Student', 'Lesson No.', 'Lesson Date', 'First Seen Filled At', 'Baseline', 'Report Tab', 'Source'] },
  LATE_LOG: { name: 'LP_LateLog', header: ['Key', 'Program', 'Student', 'Instructor', 'Lesson No.', 'Class Date', 'Deadline', 'Live Progress First Seen Filled', 'Report Card First Seen Filled', 'Filled Late', 'Days Late', 'Week Start', 'Recorded At', 'Source'] },
  DATE_ISSUES: { name: 'LP_DateIssues', header: ['Key', 'Program', 'Student', 'Instructor', 'Class Date', 'Date Written', 'Issue', 'First Seen', 'Source', 'Recorded At'] },
  MANUAL: { name: 'LP_ManualCheck', header: ['Key', 'Program', 'Student', 'Instructor', 'Class Date', 'Reason', 'Remarks Text', 'First Logged At'] },
  ATT_ARCHIVE: { name: 'Archive_Attendance', header: ['Snapshot At', 'Program', 'Label', 'Rows', 'Data 1', 'Data 2', 'Data 3', 'Data 4'] },
  SCH_ARCHIVE: { name: 'Archive_Schedule', header: ['Snapshot ID', 'Snapshot At', 'Date', 'Tab', 'Row No', 'Day', 'Time', 'PIC', 'Term-Branch', 'Student', 'Lesson Arrange', 'Assist', 'Remarks', 'Program', 'Hash'] },
  HOURS_DAILY: { name: 'TH_DailyLog', header: ['Date', 'Weekday', 'Instructor', 'Class h', 'UC h', 'Meeting h', 'Total h', 'Classes', '1PM Classes', 'Snapshot ID', 'Revision', 'Logged At', 'Reason'] },
  HOURS_SESSIONS: { name: 'TH_Sessions', header: ['Date', 'Instructor', 'Type', 'Start', 'End', 'Hours', 'Role', 'Slot PIC', 'Students', 'Program/Term', 'Source Rows', 'Snapshot ID', 'Revision', 'Logged At'] },
  HOURS_WEEKLY: { name: 'TH_WeeklyTotals', header: ['Week Start', 'Instructor', 'Class h', 'UC h', 'Meeting h', 'Total h', '1PM Counter (Mon-Fri)', '3-Class Days (Mon-Fri)', 'Days Logged', 'Revision', 'Logged At'] },
  HOURS_SKIPPED: { name: 'TH_SkippedRows', header: ['Date', 'Snapshot ID', 'Row No', 'Time', 'PIC', 'Student', 'Lesson Arrange', 'Reason', 'Logged At'] },
  CANCELLED: { name: 'TH_Cancelled', header: ['Date (yyyy-mm-dd)', 'Start (e.g. 13:00)', 'End (e.g. 14:30)', 'Reason', 'Instructor (optional)', 'Added By', 'Added At'] },
  TRAINEES: { name: 'Settings_Staff', header: ['Name (trainee / non-tracked staff)', 'Note'] },
  RC_AUDIT: { name: 'RC_Audit', header: ['Audit ID', 'Audit At', 'Program', 'Student', 'Instructor', 'Term', 'Report Tab', 'Lessons Due', 'Lessons Scored', 'Missing Lessons (past H+1)', 'Status', 'Avg Score', 'Achieved Target', 'Report Link', 'Attendance Row'] },
  RC_RUNS: { name: 'RC_Runs', header: ['Audit ID', 'Started At', 'Finished At', 'Students', 'State'] },
  RUNS: { name: 'System_Runs', header: ['Run At', 'Trigger', 'Kinder Rows', 'Junior Rows', 'Schedule Tab', 'New First-Seen', 'Log Rows', 'Duration s', 'Result'] }
};
