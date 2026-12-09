# The Lab Gading Serpong: Branch Transparency System

This is one dashboard with three modules:

1. **Live Progress Lateness** (Kinder + Junior)
2. **Teaching Hours** (all 9 instructors)
3. **Report Card Completion** (Kinder + Junior)

It runs entirely on Google: an Apps Script web app bound to its own storage spreadsheet.

---

## 1. How the sync works (why the data can't go stale)

The old page broke in two ways:

- Its data was baked into the HTML, so a manual publish was needed for any update.
- Its sync button tried to fetch Google Sheets from the phone's browser, and the browser blocked that (CORS/JSONP).

The new system has neither problem:

| | Old system | New system |
|---|---|---|
| Where the data lives | Embedded in the page | In the system's own storage spreadsheet (Google) |
| Who reads the source sheets | The visitor's browser (blocked) | Apps Script on Google's servers (`SpreadsheetApp`), so no CORS is involved |
| How it updates | Someone presses publish | Time-based triggers run by themselves (hourly, plus about 07:00 and about 23:30 WIB) |
| What a page view shows | The snapshot from the last publish | `getData()` runs on the server at that moment. If the last check is more than 10 minutes old, it first re-reads the source sheets, then returns the result |
| Publishing | Needed for every data change | Never needed for data. Only a code change needs a new deployment version, and the URL stays the same |

The page has no data inside it. Every time it opens, and every 10 minutes while it stays open, it asks the server for the current numbers. The **Re-check sheets** button doesn't fetch anything from the browser: it asks the server to re-read the sheets immediately. The time of the last snapshot is always shown at the top. If the last run failed, that line turns red and shows the error.

---

## 2. Read-only guarantee

- `Sources.gs` is the only file that opens the source sheets (both Live Progress sheets, the Weekly Schedule, and the per-student report card files). It only calls `getDisplayValues()`.
- `Revisions.gs` (used once, during setup) reads the Live Progress sheets' **saved versions** from Google Drive: a list of versions and a CSV download of the Attendance tab. Both are read-only requests (scope `drive.readonly`).
- Every write goes through `Store.gs`. That code resolves the storage spreadsheet and **stops with an error** if the target turns out to be a source sheet.
- The tests run the full system against mocked source sheets that throw on any write. All runs pass.
- Logs are append-only. The one in-place update is in `LP_Log`: its status columns can move forward (Not filled → Late, Days Late growing). Rows are never removed, and the `Lead Note` column is never touched.

---

## 3. Deployment (about 15 minutes)

Use the Google account that can **view** all of these: both Live Progress sheets, the Weekly Schedule, the old tracker sheet, and the students' report card files. The system reads everything with that account's access.

1. **Create the storage sheet.** In Google Drive, create a new blank spreadsheet. Name it, for example, `GS Transparency – Storage`.
2. **Open Apps Script.** In that sheet, go to **Extensions → Apps Script**.
3. **Add the code.**
   - Delete the default `Code.gs`.
   - For each file in `src/`, click **+ → Script**. Use the same name without the extension (for example `Config`), then paste the file's contents:
     `Config.gs, Util.gs, Leave.gs, Store.gs, Sources.gs, Main.gs, LiveProgress.gs, Hours.gs, ReportCards.gs, Revisions.gs, Setup.gs, WebApp.gs`
   - Click **+ → HTML**, name it `Index`, and paste `src/Index.html`.
   - Under **Project Settings** (gear icon), tick **Show "appsscript.json" manifest file**. Open it and replace its contents with `src/appsscript.json`. This sets the timezone to Asia/Jakarta.
   - Click **Save**.
4. **Run setup.**
   - Reload the storage spreadsheet. A **Transparency System** menu appears.
   - Choose **1. Setup**, then accept the authorization prompts.
   - Setup does four things:
     - creates all the storage tabs
     - imports the old tracker's `Log` once, read-only (the 196 rows since 2 Dec 2026), and re-judges its Late / Not filled rows from the Live Progress sheets' saved versions
     - installs the triggers
     - takes the first snapshot

     It ends with a message showing how many rows were imported.
5. **Deploy the web app.** In Apps Script, go to **Deploy → New deployment → type: Web app**.
   - *Execute as:* **Me**
   - *Who has access:* **Anyone within thelab.id**. If some instructors use personal Gmail accounts, choose **Anyone with a Google account** instead.
   - Click **Deploy** and copy the `/exec` URL. That URL is the dashboard; share it with the instructors. It works in a phone browser (instructors must be signed in to Google).
6. **Turn off the old tracker**, so the two systems don't run in parallel: open the old tracker's Apps Script and go to **Triggers**, then delete its triggers.
7. **Check it's running.** The `System_Runs` tab gets a new row every hour.

**After a code change:** go to **Deploy → Manage deployments → ✎ → Version: New version → Deploy**. The URL stays the same. Data changes never need this step.

### Optional: clasp
If you use [clasp](https://github.com/google/clasp), set `rootDir` to `src/` and run `clasp push` instead of step 3.

---

## 4. Storage tabs (system-owned)

| Tab | What it holds | Changes |
|---|---|---|
| `LP_Log` | One row per Active student × week (Mon–Sat): lesson, class date, deadline, date filled, first seen filled, status, days late, remarks, **source** (Attendance row and schedule snapshot row) | Append. Status columns can move forward. `Lead Note` is free for you to write in |
| `LP_FirstSeen` | The first moment each lesson date appeared in the Attendance slots AB–AK. This is the evidence that lateness is judged from | Append only |
| `RC_FirstSeen` | The first moment the Report Card row of each lesson had all 5 scores. Second half of the lateness evidence | Append only |
| `LP_SeenStudents` | When each student was first observed (used to mark the baseline) | Append only |
| `LP_LateLog` | **Only lessons filled after the deadline** (no Leave, no `-`, no not-filled). One row per lesson, with instructor, days late and which part was late. Used for "who is late most often" | Append only |
| `LP_DateIssues` | Lesson dates written wrongly: another day than the class day, a Sunday, or a date still in the future when written | Append only |
| `LP_ManualCheck` | Ambiguous ijin, `-` without ijin, no class day, all 10 slots full | Append only |
| `Archive_Attendance` | Full Attendance snapshot about 07:00 and about 23:30 WIB (stored as JSON) | Append only |
| `Archive_Schedule` | Each per-day tab, snapshotted on its own day, every time it changes | Append only |
| `TH_DailyLog`, `TH_Sessions`, `TH_SkippedRows` | Teaching hours per instructor per day, every counted session with its source rows, and every row not counted with the reason | Append. A recomputation adds a new **Revision** |
| `TH_WeeklyTotals` | Weekly totals and counters (1PM classes, 3-class days, Mon–Fri) | Append. A new revision is added if a day changes |
| `TH_Cancelled` | **You maintain this.** Cancelled ("gajadi") sessions: date, start, end, reason, optional instructor | Edit freely |
| `Settings_Staff` | **You maintain this.** Trainees and non-tracked staff names, used to detect UC rows (for example "Zidan, Faiza") | Edit freely |
| `RC_Audit`, `RC_Runs` | One row per student per report card audit | Append only |
| `System_Runs` | Every run: time, trigger, rows read, result | Append only |

---

## 5. Rules implemented

### Module 1: Live Progress lateness
- **Tracking period:** from Wed 2 Dec 2026. Only students with *Current Status = Active* are counted. One row = one student × one week, and the class date is the weekday in Attendance column D.
- **Filled:** a lesson date in AB–AK that falls inside that Mon–Sat week. If the date is on a different day of the same week, the lesson still counts as filled, and it is listed under **Wrong Dates** (`LP_DateIssues`) to be checked: a typo, or a moved / replacement class.
- **A lesson is done when both are filled** (your rule of 9 Dec 2026): the lesson date in Live Progress **and** the Report Card row of that lesson (Lesson *k* = Attendance slot *k*, all 5 scores > 0).
- **Deadline** = 23:59 WIB of the next class day, for both. **Sunday is a holiday**: a Saturday class is due Monday 23:59 (your rule of 9 Dec 2026).
- **First seen** = the first snapshot in which each part appeared. The Report Card row is checked every run for lessons whose Live Progress is filled and whose Report Card is not yet seen.
- **Statuses:**
  - **On time:** both first seen by the deadline.
  - **Late:** either one first seen after the deadline. Days late = class days (Mon–Sat; Sundays not counted) after the deadline, up to the later of the two. A Late row is never changed back, and it is copied once to `LP_LateLog`.
  - **Not filled:** past the deadline and Live Progress or the Report Card is still empty. Days late = class days after the deadline up to today, and it grows every class day. Remarks says which one is missing.
  - If the Report Card file cannot be opened (no link, no access, unknown term, tab not found), that lesson is judged on Live Progress only, noted in Remarks, and listed under **Needs manual check**.
  - **Already filled:** the date was already there the first time the system looked. This does not mean on time.
  - **Leave:** see the ijin rules below.
  - **Still in deadline:** not filled yet, deadline not passed.
- **Ijin:** only the `|` segments of the Remarks that contain *ijin* or *izin* are read (Attendance column W, plus that day's schedule Remarks).
  - Auto-excluded: explicit dates, lists, ranges, `selama <month>`, `bulan X dan Y`, `mulai dari 7 November, Desember mulai masuk`.
  - Not auto-excluded: `Ijin sampai …`, open-ended phrases, or a segment with no date. These are flagged in Remarks and listed under **Needs manual check**.
  - Lesson Arrange `-` plus *ijin* in the Remarks counts as **Leave**, even when the ijin date is for a different day.
  - Lesson Arrange `-` **without** ijin is not counted and goes to **Needs manual check** (your decision).
- **Instructor = Weekly Schedule column F (Lesson Arrange) of that day**, the person who actually taught: `K2.8, Christina` → Christina, or a bare name `Sugi` → Sugi. It is re-applied on every run, also to frozen and imported rows (Remarks notes the old name). Only when F names nobody (`-`, or no schedule snapshot for that day) does it fall back to Attendance AL / Z / Instructor column.
- **Imported rows** from the old tracker are re-judged once, during setup, from the Live Progress sheet's saved versions (the old tracker missed whole days, e.g. no check at all on Sun 6 Dec 2026):
  - first, the Sunday rule: an old Late row whose first-seen date is on or before the new deadline (e.g. Saturday class seen Monday) → **On time**; otherwise its days are re-counted without Sundays
  - lesson date already present in the last version saved before the deadline → **On time**
  - empty in a version saved after the deadline and filled in a later one → **Late**, days from that version
  - anything that cannot be proven → old status kept and listed under **Needs manual check**
  - old *Ijin* rows whose ijin text has no clear date (e.g. `Ijin sampai desember`) are recomputed by this system's rules and listed under Needs manual check
  - Report Card timing cannot be recovered for imported rows. The old status, row number and what was re-judged are recorded in **Source** and **Remarks**.

### Module 2: Teaching hours
Source: the Weekly Schedule per-day tabs only, snapshotted on their own day. In those tabs the columns are B = Time, C = PIC, E = Student, F = Lesson Arrange, G = Assist, H = Remarks. They are found by header name, because they differ from the letters in the Summary All tab.

- **Who teaches**, decided by Lesson Arrange:
  - `CODE, Name` → Name teaches.
  - A bare instructor name → that instructor teaches.
  - A date, `weekly`, or empty → the PIC teaches.
  - `-` → leave, the row is skipped.
- **Assistant** (column G) gets class hours. So does an **observer** named in Remarks next to "observ…".
- **UC:** every name in the student cell is an instructor or a staff/trainee name. Counts for the PIC and each person checked.
- **Meeting:** Remarks or the student cell mention meeting/rapat/FGD/training. Counts for the PIC and the named participants. "All Senior Instructor" = a meeting for Christian + Shafira.
- **Parent meetings:** a row whose Remarks say "Update Confirm" or "Update Offer" without "Update Scheduled" is a parent meeting, not a class. "Update Scheduled | Update Offer …" on a real class stays a class.
- **Skipped rows** (each logged with its reason in `TH_SkippedRows`):
  - dated rows for another date
  - "Repl" in Remarks when Lesson Arrange is not a date
  - `All Instructor…` rows (your decision)
  - students whose ijin covers that date
  - unreadable times (`11.00-done`)
  - sessions listed in `TH_Cancelled`
- **Hours:** one session per instructor per time slot, however many students are in it. Overlaps are merged, so the same hour is never counted twice.
- **1PM counter** = classes starting at 13:00 sharp. **3-class days** = days with 3 or more distinct class slots. Both count Mon–Fri only.
- **Today** is shown as *provisional*. A day is written to the log once it has closed.

### Module 3: Report cards
- The report cards are **separate per-student files**, linked from Attendance **AX "Link Student Report"** (or the "Rep" column when AX is empty).
- The tab is chosen from the Attendance **Term** column (K1 → `Kinder 1`, JF2 → `Junior Foundation 2`, …). Rows 13–22 are Lesson 1–10, with scores in **D–H** (0 = empty).
- Every taught lesson (Attendance slot *k* has a date) whose H+1 has passed must have all 5 scores. **Assessed** = none are missing.
- **Achieved target** = assessed and the average of the scored lessons is ≥ 3 (`CFG.RC_TARGET_AVG`).
- Runs every Monday at 09:00 WIB, and from the menu. The audit runs in chunks of about 4.5 minutes and continues by itself, because opening about 210 files can take longer than Apps Script's 6-minute limit.

---

## 6. Known limits

- **Timing resolution.** Snapshots run every hour, at about 23:30, and on page views. A lesson filled between the last evening snapshot and midnight of H+1 can first be seen after midnight, and would then count as 1 day late. Opening the dashboard late in the evening also triggers a fresh check.
- **History starts at deployment.** Before that day there are no schedule snapshots, so teaching hours start on the first day the system runs. Lateness history before that comes from the imported old Log.
- **Matching is by student name** (case and spacing ignored). If a student is renamed in Attendance, a new row history starts.
- **Report card access.** Students whose report file can't be opened (no access) appear under **"Could not check"**, and are included in the total. Their lessons are judged on Live Progress only.
- **Report card checks take time.** Each run opens one file per student with a lesson still waiting (up to 2.5 minutes per hourly run, 40 seconds on a page view), most urgent deadline first. A file not reached in one run is checked in the next.
- **Instructor attribution.** All modules use Weekly Schedule column F. Report cards use the student's latest class in the last 2 weeks (falls back to the Attendance Instructor column if none). Weeks before deployment have no schedule snapshots, so imported rows keep the old tracker's instructor.

---

## 7. Tests

```
node test/run.js
```

There are 42 checks:
- date, time and ijin parsing on real remark text from the sheets
- teaching hours computed on the real Wednesday 9 Dec, Thursday 10 Dec and Friday 11 Dec schedule rows, with the expected hours worked out by hand
- the status engine
- report card scoring, and the Live Progress + Report Card lateness rule (unit tests and a multi-day simulation with a mocked report file)
- the one-time re-judging of old tracker rows against mocked saved versions of the sheet
- a multi-day simulation (Wed 07:10 → Fri 11:00) that runs the real code against mocked read-only sources

`test/preview.js` builds a local copy of the dashboard from the simulated data.
# schedule-tracker
