# EOD Management 2 — POC Demo Checklist

Mapped to **AC-01 … AC-04** and **Appendix A** with expected results and screenshot slots per step.

---

## AC-01: Control-M XML Upload, Parsing & Dependency Graph

| Step | Action / Fixture | Expected Result | Screenshot Slot |
| :--- | :--- | :--- | :--- |
| **AC-01.1** | Open **EOD Management 2 → Control Run Cockpit** and select target environment (`DEV` / `SIT`). | Cockpit loads with environment selector, Upload XML button (when `EOD_SCHEDULER_UPLOAD` granted), and subtabs (`Overview`, `Flow`, `Timeline`, `History`). | `[Screenshot: AC-01.1 Cockpit Initial View]` |
| **AC-01.2** | Click **Upload XML** and select `FORK_JOIN_XML` (`A → (B ‖ C) → D`). | Preview modal (`WorkflowReviewModal`) opens showing `A` in stage 1, `B` & `C` in parallel in stage 2, and `D` in stage 3. Total jobs = 4, widest parallel = 2. | `[Screenshot: AC-01.2 Fork-Join Preview Graph]` |
| **AC-01.3** | Click **Approve and Import** in the preview modal. | File uploads to backend without auto-approving (`approved === false`). Toast confirms upload and prompts import report review. | `[Screenshot: AC-01.3 Post-Upload Non-Approved State]` |

---

## AC-02: Import Report, Findings & Manual Approval Gate

| Step | Action / Fixture | Expected Result | Screenshot Slot |
| :--- | :--- | :--- | :--- |
| **AC-02.1** | Observe the **Import Report** modal automatically opened after upload. | Displays KPI summary (Folders, Supported, Partial, Unsupported), **Per-Folder Counts** table, **Compatibility Breakdown** (Supported / Partial / Unsupported), and **Findings** list. | `[Screenshot: AC-02.1 Import Report Modal]` |
| **AC-02.2** | Verify **Approve** button state on clean `FORK_JOIN_XML` with `EOD_SCHEDULER_APPROVE` permission. | **Approve** button is enabled. Clicking **Approve** calls `svc.approve(env, digest)` and closes the modal. | `[Screenshot: AC-02.2 Import Report Approved]` |
| **AC-02.3** | Switch active workflow via **Workflow File** dropdown or **Files** modal (`activate`). | Workflow activates with `approved === false` (no auto-approve on activate); `Pending Approval · Import Report` badge appears in header. | `[Screenshot: AC-02.3 Activate Pending Approval]` |
| **AC-02.4** | Attempt to click **Run All Now** while workflow is unapproved (`approved === false`). | Preflight blocks execution (`checkExecutionPreflight` returns `ok: false`) and shows error toast instructing user to approve first. | `[Screenshot: AC-02.4 Preflight Unapproved Block]` |

---

## AC-03: Timed Chain, Cross-Midnight & Execution Controls

| Step | Action / Fixture | Expected Result | Screenshot Slot |
| :--- | :--- | :--- | :--- |
| **AC-03.1** | Upload `AC03_TIMED_CHAIN_XML` (`T1_SNAPSHOT` → `T2_VALUATION` → `T3_REPORT`). | Preview and Import Report show 3 sequential jobs in `AC03_TIMED_BATCH`, 0 unsupported findings; Approve succeeds. | `[Screenshot: AC-03.1 Timed Chain Import Report]` |
| **AC-03.2** | Upload `CROSS_MIDNIGHT_XML` (`FROM_TIME="2200"` `TO_TIME="0400"`). | Import Report flags `CROSS_MIDNIGHT_WINDOW` as a **Partial** finding listing `NIGHT_PREP`, while **Approve** remains enabled. | `[Screenshot: AC-03.2 Cross-Midnight Partial Finding]` |
| **AC-03.3** | Configure schedule via **Schedule** wizard (`ScheduleFormModal`) and trigger **Run All Now** (with mapped & reachable targets). | Preflight passes, run starts without auto-approving, **RUN** dropdown selects the new run, and live status updates in Overview/Flow/Timeline. | `[Screenshot: AC-03.3 Live Batch Run]` |
| **AC-03.4** | Verify **Pause / Resume** and **Cancel Run** during active run. | Visible and enabled only for users with `EOD_SCHEDULER_EXECUTE`; hidden for read-only users. | `[Screenshot: AC-03.4 Pause & Cancel Controls]` |

---

## AC-04: Live Monitoring, Job Drawer & Run History

| Step | Action / Fixture | Expected Result | Screenshot Slot |
| :--- | :--- | :--- | :--- |
| **AC-04.1** | Switch between **Overview**, **Flow**, **Timeline**, and **History** subtabs while selecting a historical run in the **RUN** dropdown. | `resolveCurrentRunId` displays the selected run (or prioritizes an active running run); job statuses and Gantt bars update accordingly. | `[Screenshot: AC-04.1 Timeline & History View]` |
| **AC-04.2** | Click a job row to open `JobDetailDrawer` and inspect **Details** and **Logs**. | Drawer displays target, command, predecessors, and live log output; **Rerun** button is gated by `EOD_SCHEDULER_EXECUTE`. | `[Screenshot: AC-04.2 Job Detail Drawer]` |

---

## Appendix A: Negative Scenarios, Edge Cases & Permission Matrix

| Step | Scenario / Fixture | Expected Result | Screenshot Slot |
| :--- | :--- | :--- | :--- |
| **APP-A.1** | Upload `MISSING_EXTERNAL_CONDITION_XML` (`EXT_UPSTREAM_MARKET_READY`). | Preview flags 1 unresolved external condition; Import Report lists `MISSING_EXTERNAL_CONDITION` under **Partial** with affected job `WAIT_EXT_FEED`. | `[Screenshot: APP-A.1 Missing External Condition]` |
| **APP-A.2** | Upload `CYCLE_XML` (`CYCLE_A → CYCLE_B → CYCLE_C → CYCLE_A`). | Import Report lists `DEPENDENCY_CYCLE` under **Unsupported** with affected jobs `CYCLE_A`, `CYCLE_B`, `CYCLE_C`. **Approve** button is **disabled**. | `[Screenshot: APP-A.2 Cycle Blocked]` |
| **APP-A.3** | Upload `DUPLICATE_JOBNAME_XML` (two `DUP_CALC` jobs). | Import Report lists `DUPLICATE_JOBNAME` under **Unsupported** with affected job `DUP_CALC`. **Approve** button is **disabled**. | `[Screenshot: APP-A.3 Duplicate JOBNAME Blocked]` |
| **APP-A.4** | Attempt to upload `MALFORMED_XML` and `MALICIOUS_XXE_XML`. | `parseControlMJobs` rejects both before upload (`This file is not valid XML` / `Unsafe XML construct detected`); error state shown in review modal. | `[Screenshot: APP-A.4 Malformed & XXE Rejection]` |
| **APP-A.5** | Log in as a user **without** `EOD_SCHEDULER_SETTINGS`, `EOD_SCHEDULER_EXECUTE`, or `EOD_SCHEDULER_APPROVE`. | **Add Job**, **Edit**, **Delete** buttons are hidden; **Pause** and **Cancel Run** are hidden; **Run** & **Rerun** buttons are disabled; **Approve** in Import Report is disabled. | `[Screenshot: APP-A.5 Permission Gating]` |
