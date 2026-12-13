# Requirements Traceability

Version v1.2 – 2026-12-13 (CHG-14: F-13 CSV export executed and passing; CHG-13: F-12 supersedes five Sprint 1/2 test expectations; prior Sprint 3 contract version v1.0 – 2026-12-13). Chain: **Requirement → Feature/Responsibility → Sprint → AC → Planned test → Result**. Sprint 1 execution results are in `sprints/sprint-1/tests.md` §6; Sprint 2 execution & release records are in `sprints/sprint-2/tests.md` §10 and `sprints/sprint-2/release-evidence.md`.

## 1. Functional requirements

| Requirement | Feature | Sprint | AC | Planned tests | Result |
|---|---|---|---|---|---|
| FR-01 Login | F-01 | 1 | AC-F01-01, 02, 09 | TC-F01-01, 03, 04, 05, 12 | Executed (sprint-1/tests.md §6) |
| FR-02 Logout | F-01 | 1 | AC-F01-03, 08 | TC-F01-06, 13 | Executed (sprint-1/tests.md §6) |
| FR-03 Current user | F-01 | 1 | AC-F01-01 | TC-F01-02 | Executed (sprint-1/tests.md §6) |
| FR-04 Role-based access | F-01 (guard) + F-02..F-05 (enforcement) | 1 | AC-F01-07, AC-F02-07, AC-F03-05, AC-F04-09, AC-F05-05 | TC-F01-10, TC-F02-10, TC-F03-06, TC-F04-11, TC-F05-06, TC-INT-01 | Executed (sprint-1/tests.md §6) |
| FR-05 Create survey | F-02 | 1 | AC-F02-01..05, 08, 09, 10 | TC-F02-01..07, 11, 12, 13 | Executed (sprint-1/tests.md §6) |
| FR-06 List/open own surveys | F-02 | 1 | AC-F02-06 | TC-F02-02, 08, 09 | Executed (sprint-1/tests.md §6) |
| FR-07 Publish survey | F-03 | 1 | AC-F03-01..05, 09 | TC-F03-01..06, 11, TC-INT-19 | Executed — Pass (S1 + S2 CI #49074172745) |
| FR-08 List/open published surveys | F-03 | 1 | AC-F03-06 | TC-F03-07, 08 | Executed (sprint-1/tests.md §6) |
| FR-09 Submit response | F-04 | 1 | AC-F04-01, 03..09, 11..13 | TC-F04-01, 03..11, 14..17 | Executed (sprint-1/tests.md §6) |
| FR-10 View own response | F-04 | 1 | AC-F04-02, 10, 13 | TC-F04-02, 12, 13, 16 | Executed (sprint-1/tests.md §6) |
| FR-11 Aggregate summary | F-05 | 1 | AC-F05-01..14 | TC-F05-01..13, 15..22 | Executed (sprint-1/tests.md §6) |
<<<<<<< HEAD
| FR-12 Draft management | F-06 | 2 | AC-F06-01..10 | TC-F06-01..12, TC-INT-08/09/14/15/16/17/18/19, TC-E2E-06/08 | Planned (not run) |
| FR-13 Close survey | F-08 | 2 | AC-F08-01..09 | TC-F08-01..13, TC-INT-08/09/14/15/16/17/18, TC-E2E-06/08 | Planned (not run) |
| FR-14 More question types | F-07 | 2 | AC-F07-01..12 | TC-F07-01..17, TC-INT-08/14/15/17, TC-E2E-07/09 | Planned (not run) |
| FR-15 Eligibility | F-09 | 2 | AC-F09-01..09 | TC-F09-01..16, TC-INT-08/09/14/15/17/18, TC-E2E-06/08/11 | Planned (not run) |
| FR-16 Raw-data viewer | F-10 (identified), F-12 (anonymous answer-only projection) | 2 / 3 | AC-F10-01..10, AC-F12-09 | TC-F10-01..17, TC-F12-09/10, TC-INT-08/09/14/15/17/18, TC-E2E-07/10 | Planned (not run) |
| FR-17 Response history | F-11 | 2 | AC-F11-01..09 | TC-F11-01..11, TC-INT-08/09/14/15/17/18, TC-E2E-07/09 | Planned (not run) |
| FR-18 Anonymous mode | F-12 | 3 | AC-F12-01..11 | TC-F12-01..12 | Planned (not run) |
| FR-19 CSV export | F-13 | 3 | AC-F13-01..12 | TC-F13-01..12 | Executed — Pass (commit `72030d3`, `npm test`, 2026-12-13) |
| FR-20 Advanced analysis | F-14 | 3 | AC-F14-01..13 | TC-F14-01..13 | Planned (not run) |
| FR-21 Bounded hardening | F-15 | 3 | AC-F15-01..13 | TC-F15-01..14 | Planned (not run) |
=======
| FR-12 Draft management | F-06 | 2 | AC-F06-01..10 | TC-F06-01..12, TC-INT-08/09/14/15/16/17/18/19, TC-E2E-06/08 | Executed — Pass (CI #49074172745, sprint-2/release-evidence.md) |
| FR-13 Close survey | F-08 | 2 | AC-F08-01..09 | TC-F08-01..13, TC-INT-08/09/14/15/16/17/18, TC-E2E-06/08 | Executed — Pass (CI #49074172745, sprint-2/release-evidence.md) |
| FR-14 More question types | F-07 | 2 | AC-F07-01..12 | TC-F07-01..17, TC-INT-08/14/15/17, TC-E2E-07/09 | Executed — Pass (CI #49074172745, sprint-2/release-evidence.md) |
| FR-15 Eligibility | F-09 | 2 | AC-F09-01..09 | TC-F09-01..16, TC-INT-08/09/14/15/17/18, TC-E2E-06/08/11 | Executed — Pass (CI #49074172745, sprint-2/release-evidence.md) |
| FR-16 Raw-data viewer | F-10 | 2 | AC-F10-01..10 | TC-F10-01..17, TC-INT-08/09/14/15/17/18, TC-E2E-07/10 | Executed — Pass (CI #49074172745, sprint-2/release-evidence.md) |
| FR-17 Response history | F-11 | 2 | AC-F11-01..09 | TC-F11-01..11, TC-INT-08/09/14/15/17/18, TC-E2E-07/09 | Executed — Pass (CI #49074172745, sprint-2/release-evidence.md) |
| FR-18 Anonymous mode | F-12 | 3 | planned | – | Planned (Sprint 3) |
| FR-19 CSV export | F-13 | 3 | AC-F13-01..12 | TC-F13-01..12 | Executed — Pass (commit `72030d3`, `npm test`, 2026-12-13) |
| FR-20 Advanced analysis | F-14 | 3 | planned | – | Planned (Sprint 3) |
>>>>>>> origin/sprint2-staging

## 2. Business rules

| Requirement | Feature | Sprint | AC | Planned tests | Result |
|---|---|---|---|---|---|
<<<<<<< HEAD
| BR-01 One response per respondent per survey | F-04 | 1 | AC-F04-03, 04 | TC-F04-03, 04, TC-INT-05/16 | S1 executed; S2 planned (not run) |
| BR-02 Only published accepts responses | F-03 (visibility), F-04 (rejection), F-08 (close rejects) | 1 / 2 | AC-F03-06, AC-F04-05, AC-F08-05 | TC-F03-07, 08, TC-F04-05, TC-F08-05, 11, TC-INT-15/16 | S1 executed; S2 planned (not run) |
| BR-03 Publish only by owner, from draft | F-03 | 1 | AC-F03-01..04 | TC-F03-01..05, TC-INT-19 | S1 executed; S2 planned (not run) |
| BR-04 Structure modifiable only in draft | F-03 (guard), F-06 (endpoint) | 1 / 2 | AC-F03-07, AC-F06-01, 02, 03 | TC-F03-09, TC-F06-01, 02, 03, 11, TC-INT-14/15/16/19 | S1 executed; S2 planned (not run) |
| BR-05 Valid survey definition | F-02, F-03 (S1); F-06 (re-check), F-07 (new types, CHG-04) | 1 / 2 | AC-F02-02..05, AC-F03-08, AC-F07-01, 02, 07, 08, AC-F06-08 | TC-F02-03..07, TC-F03-10, TC-F07-01, 02, 07, 08, TC-F06-02, 08 | S1 executed; S2 planned (not run) |
| BR-06 Valid response | F-04 (S1); F-07 (new answer shapes, CHG-04) | 1 / 2 | AC-F04-06, 07, 08, AC-F07-03..06, 08 | TC-F04-06..10, TC-F07-03..06, 08, 13 | S1 executed; S2 planned (not run) |
| BR-07 Data visibility | F-04, F-05 (S1); F-10 identified viewer; F-12 anonymous viewer/history; F-13 export; F-14 aggregates | 1 / 2 / 3 | AC-F04-10, AC-F05-05/06, AC-F10-01..05, AC-F11-01..04/08, AC-F12-09/10, AC-F13-01/02/06, AC-F14-01/08/09/11 | TC-F04-12/13, TC-F05-06/07, TC-F10-01..05/13, TC-F11-01/04/08/11, TC-F12-09/10, TC-F13-01/02/06, TC-F14-01/08/09/11, TC-INT-14/15/18, TC-E2E-10/11 | S1 executed; Sprint 2–3 planned (not run) |
| BR-08 Role/ownership from session only | F-01..F-05 (S1); F-06..F-11 (S2 enforcement) | 1 / 2 | AC-F02-08, AC-F04-09, 11, AC-F06-05, AC-F09-08, AC-F11-06, 08 | TC-F02-11, TC-F04-11, 14, TC-F06-05, TC-F09-08, TC-F11-06, 08, TC-INT-14/17/18 | S1 executed; S2 planned (not run) |
| BR-09 Identified mode | F-02, F-04 (S1); F-07 (D-09), F-10 (mode guard, S2) | 1 / 2 | AC-F02-01, AC-F04-01, AC-F07-11, AC-F10-08 | TC-F02-01, TC-F04-01, TC-F07-11, TC-F10-08, 13 | S1 executed; S2 planned (not run) |
| BR-10 Eligibility (S1 assumption; replaced by F-09 in CHG-04) | F-04 (S1), F-09 (S2) | 1 / 2 | AC-F04-01, AC-F09-01..08 | TC-F04-01, TC-E2E-01, TC-F09-01..08, 10, 11, TC-INT-14/15/17, TC-E2E-08/11 | S1 executed; S2 planned (not run) |
| BR-11 Close rules | F-08 | 2 | AC-F08-01..09 | TC-F08-01..13, TC-INT-08/14/15/16/17/18, TC-E2E-06/08 | Planned (not run) |
| BR-12 Anonymous separation | F-12 | 3 | AC-F12-04..11 | TC-F12-04..12 | Planned (not run) |
| BR-13 Analysis filter/time rules | F-14 | 3 | AC-F14-02..05 | TC-F14-02..05 | Planned (not run) |
| BR-14 Anonymous analysis threshold | F-14 | 3 | AC-F14-08..10 | TC-F14-08..10 | Planned (not run) |
| BR-15 Origin/Referer validation | F-15 | 3 | AC-F15-04/05/13 | TC-F15-04/05/13/14 | Planned (not run) |
| BR-16 Conditional mutation re-read/status | F-15 | 3 | AC-F15-06..11 | TC-F15-06..11 | Planned (not run) |
=======
| BR-01 One response per respondent per survey | F-04 | 1 | AC-F04-03, 04 | TC-F04-03, 04, TC-INT-05/16 | Executed — Pass (S1 + S2 CI #49074172745) |
| BR-02 Only published accepts responses | F-03 (visibility), F-04 (rejection), F-08 (close rejects) | 1 / 2 | AC-F03-06, AC-F04-05, AC-F08-05 | TC-F03-07, 08, TC-F04-05, TC-F08-05, 11, TC-INT-15/16 | Executed — Pass (S1 + S2 CI #49074172745) |
| BR-03 Publish only by owner, from draft | F-03 | 1 | AC-F03-01..04 | TC-F03-01..05, TC-INT-19 | Executed — Pass (S1 + S2 CI #49074172745) |
| BR-04 Structure modifiable only in draft | F-03 (guard), F-06 (endpoint) | 1 / 2 | AC-F03-07, AC-F06-01, 02, 03 | TC-F03-09, TC-F06-01, 02, 03, 11, TC-INT-14/15/16/19 | Executed — Pass (S1 + S2 CI #49074172745) |
| BR-05 Valid survey definition | F-02, F-03 (S1); F-06 (re-check), F-07 (new types, CHG-04) | 1 / 2 | AC-F02-02..05, AC-F03-08, AC-F07-01, 02, 07, 08, AC-F06-08 | TC-F02-03..07, TC-F03-10, TC-F07-01, 02, 07, 08, TC-F06-02, 08 | Executed — Pass (S1 + S2 CI #49074172745) |
| BR-06 Valid response | F-04 (S1); F-07 (new answer shapes, CHG-04) | 1 / 2 | AC-F04-06, 07, 08, AC-F07-03..06, 08 | TC-F04-06..10, TC-F07-03..06, 08, 13 | Executed — Pass (S1 + S2 CI #49074172745) |
| BR-07 Data visibility | F-04, F-05 (S1); F-10 (raw viewer, revised CHG-04), F-11 (respondent part) | 1 / 2 | AC-F04-10, AC-F05-05, 06, AC-F10-01..05, AC-F11-01..04, 08 | TC-F04-12, 13, TC-F05-06, 07, TC-F10-01..05, 13, TC-F11-01, 04, 08, 11, TC-INT-14/15/18, TC-E2E-10/11 | Executed — Pass (S1 + S2 CI #49074172745) |
| BR-08 Role/ownership from session only | F-01..F-05 (S1); F-06..F-11 (S2 enforcement) | 1 / 2 | AC-F02-08, AC-F04-09, 11, AC-F06-05, AC-F09-08, AC-F11-06, 08 | TC-F02-11, TC-F04-11, 14, TC-F06-05, TC-F09-08, TC-F11-06, 08, TC-INT-14/17/18 | Executed — Pass (S1 + S2 CI #49074172745) |
| BR-09 Identified mode | F-02, F-04 (S1); F-07 (D-09), F-10 (mode guard, S2) | 1 / 2 | AC-F02-01, AC-F04-01, AC-F07-11, AC-F10-08 | TC-F02-01, TC-F04-01, TC-F07-11, TC-F10-08, 13 | Executed — Pass (S1 + S2 CI #49074172745) |
| BR-10 Eligibility (S1 assumption; replaced by F-09 in CHG-04) | F-04 (S1), F-09 (S2) | 1 / 2 | AC-F04-01, AC-F09-01..08 | TC-F04-01, TC-E2E-01, TC-F09-01..08, 10, 11, TC-INT-14/15/17, TC-E2E-08/11 | Executed — Pass (S1 + S2 CI #49074172745) |
| BR-11 Close rules | F-08 | 2 | AC-F08-01..09 | TC-F08-01..13, TC-INT-08/14/15/16/17/18, TC-E2E-06/08 | Executed — Pass (CI #49074172745) |
| BR-12 Anonymous separation | F-12 | 3 | planned | – | Planned (Sprint 3) |
>>>>>>> origin/sprint2-staging

## 3. Non-functional requirements

| Requirement | Feature / responsibility | Sprint (establish → verify) | AC | Planned tests |
|---|---|---|---|---|
| NFR-01 Unauthenticated rejected | F-01 + every feature; TEST-01 | 1 | AC-F01-04 | TC-F01-07, TC-INT-01/14/17 |
| NFR-02 Password hashing | F-01 | 1 | AC-F01-06 | TC-F01-09, 14 |
| NFR-03 Backend authorization | F-01..F-05; F-12..F-15; TEST-01 | 1 / 3 | AC-F01-07, AC-F02-06/07, AC-F03-04/05, AC-F04-10, AC-F05-05, AC-F12-06, AC-F13-07, AC-F14-06/07, AC-F15-12 | TC-F01-10, TC-F02-09/10, TC-F03-05/06, TC-F04-12/13, TC-F05-06, TC-F12-06, TC-F13-07, TC-F14-06/07, TC-F15-12, TC-INT-01/14 |
| NFR-04 Concurrency uniqueness | F-04 | 1 / 2 | AC-F04-04; AC-F06-11; AC-F08-02/05 | TC-F04-04, TC-INT-05/16 |
| NFR-05 Atomic persistence | F-02, F-04 | 1 | AC-F02-10, AC-F04-12 | TC-F02-12, TC-F04-15 |
| NFR-06 Session lifecycle | F-01; TEST-01 | 1 → Lab 7 | AC-F01-03, 05, 12..19 | TC-F01-06, 08, TC-INT-04/17, TC-F01-16..23 |
| NFR-07 Safe errors | F-01 error handler; F-12..F-15 | 1 / 2 / 3 | AC-F01-09, AC-F06-09, AC-F12-06/07, AC-F13-07/12, AC-F14-05/06, AC-F15-01/04/13 | TC-F01-05, TC-F12-06/07, TC-F13-07/12, TC-F14-05/06, TC-F15-01/04/13, TC-INT-06/18 |
| NFR-08 Reproducible setup | SYS-01, SYS-02 (F-01); TEST-01 | 1 | AC-F01-10 | TC-F01-11, TC-INT-03, TC-MAN-01 |
| NFR-09 UI states | F-02..F-05; F-12..F-15; TEST-01 | 1 / 2 / 3 | AC-F02-09, AC-F03-09, AC-F04-13, AC-F05-08/10/12, AC-F06-10, AC-F07-12, AC-F08-09, AC-F09-09, AC-F10-10, AC-F11-09, AC-F12-02/08/09, AC-F13-03/07, AC-F14-12, AC-F15-02/05/14 | TC-F02-13/14, TC-F03-11, TC-F04-16, TC-F05-09/16/17/21/22, TC-F12-02/08/09, TC-F13-03/07, TC-F14-12, TC-F15-02/05/14, TC-MAN-02/03, TC-E2E-08..12 |
| NFR-10 Deployability | F-01 (health, env config); SYS-03 | 1 design → Lab 5 verify | AC-F01-11 | TC-F01-15; Lab 5 checks C-01..C-06 |
| NFR-11 Summary performance | F-14 | 3 | AC-F14-13 | TC-F14-13 (500 responses × 10 questions; p95 < 2 s local) |
| NFR-12 Anonymous privacy | F-12, F-13, F-14 | 3 | AC-F12-04/09/10, AC-F13-02, AC-F14-08/10/11 | TC-F12-04/09/10, TC-F13-02, TC-F14-08/10/11 |
| NFR-13 Login rate limit | F-15 | 3 | AC-F15-01..03/13 | TC-F15-01..03/13 |
| NFR-14 Origin/Referer guard | F-15 | 3 | AC-F15-04/05/13 | TC-F15-04/05/13/14 |
| NFR-15 Mutation race outcomes | F-15 | 3 | AC-F15-06..11 | TC-F15-06..11 |
| NFR-16 Sprint 3 permission matrix | F-15 | 3 | AC-F15-12/13 | TC-F15-12/13 |

### Issue #78 system-test mappings

System tests from Issue #78 (PR #86, merged into `sprint2-staging` @ `3036777`) were executed in CI Run `49074172745` (266/266 passing). AC-F02-09 is defined in `sprints/sprint-1/feature-specs.md`; all other ACs below are in the Sprint 2 feature specifications.

| Test | ACs covered | Result |
|---|---|---|
| TC-INT-14 | AC-F01-04; AC-F03-05; AC-F04-09; AC-F06-04/05; AC-F07-01/03; AC-F08-04; AC-F09-04/05/08; AC-F10-05; AC-F11-01/04/08 | Executed — Pass (CI #49074172745) |
| TC-INT-15 | AC-F06-01; AC-F07-01/02/03/05/09; AC-F08-01/05/06/07; AC-F09-02/04/05/09; AC-F10-01/03; AC-F11-01/05/07 | Executed — Pass (CI #49074172745) |
| TC-INT-16 | AC-F03-01/02; AC-F04-04; AC-F06-01/02/11; AC-F08-02/05 | Executed — Pass (CI #49074172745) |
| TC-INT-17 | AC-F01-05/12/13/14/15/19; AC-F06-05; AC-F09-08; AC-F10-05; AC-F11-04/08 | Executed — Pass (CI #49074172745) |
| TC-INT-18 | AC-F01-09; AC-F06-09; AC-F09-08; AC-F10-05; AC-F11-04 | Executed — Pass (CI #49074172745) |
| TC-INT-19 | AC-F03-01/02; AC-F06-01/02 | Executed — Pass (CI #49074172745) |
| TC-INT-20 | AC-F03-01/02; AC-F06-01/02 | Executed — Pass (CI #49074172745) |
| TC-E2E-08 | AC-F06-10; AC-F08-09; AC-F09-09 | Executed — Pass (CI #49074172745) |
| TC-E2E-09 | AC-F07-12; AC-F11-01/09 | Executed — Pass (CI #49074172745) |
| TC-E2E-10 | AC-F10-03/10 | Executed — Pass (CI #49074172745) |
| TC-E2E-11 | AC-F09-04/09 | Executed — Pass (CI #49074172745) |
| TC-E2E-12 | AC-F02-09 (Sprint 1) | Executed — Pass (`e2e/f02.spec.js`, commit `5319f99`, CI #49074172745) |

**Confirmation status:** CHG-06 (`GET /api/owner/surveys/respondents` and create-time eligibility) is confirmed as part of `v0.2.0-sprint2` (PR #94 review, 2026-12-13). `TC-E2E-12` (`TC-F02-13` / `TC-E2E-12`) is implemented in `e2e/f02.spec.js` (commit `5319f99`) and passes as part of the 43-test Playwright E2E suite.

## 4. Coverage check

| Check | Result |
|---|---|
| Every FR/BR/NFR has a feature/responsibility and sprint | Yes (§1–3) |
| Every Sprint 1 requirement has ≥ 1 AC and ≥ 1 planned test | Yes |
<<<<<<< HEAD
| Every Issue #78 system test maps to valid ACs | Yes: 11/11 TCs; AC-F02-09 is Sprint 1, all others are Sprint 2. Contract confirmations above remain open. |
| Requirements without elaborated AC/tests | None for the Sprint 1–3 contracted requirements; Sprint 3 coverage is in `sprints/sprint-3/tests.md` (49 AC / 51 planned feature tests, all "Planned (not run)") |
=======
| Every Issue #78 system test maps to valid ACs | Yes: 12/12 TCs (`TC-INT-14..20`, `TC-E2E-08..12`) executed and passing in CI #49074172745; AC-F02-09 is Sprint 1, all others are Sprint 2. |
| Requirements without elaborated AC/tests | FR-18..20, BR-12, NFR-11, NFR-12 – planned for Sprint 3; FR-12..17 and BR-04..BR-11 elaborated and verified in Sprint 2 (`sprints/sprint-2/`, 59 AC / 107 tests, executed — Pass in CI #49074172745) |
>>>>>>> origin/sprint2-staging
| Requirements without owner feature | None |

## 5. Approved changes log

| Change ID | Date | Description | Approved by | Affected |
|---|---|---|---|---|
| CHG-00 | 2026-11-10 | Initial baseline created | Team | all |
| CHG-01 | 2026-11-14 | F-05 summary contract v0.2: largest-remainder percent rule, freshness (`generatedAt`, `Cache-Control: no-store`), Updated-at/Refresh and error/Retry UI, responsive layout with stable testids; AC-F05-02/08 revised, AC-F05-09..13 added, TC-F05-03/09 revised, TC-F05-10..13 and TC-F05-15..19 added, TC-F05-14 reserved | Team (issue #6) | `sprints/sprint-1/feature-specs.md`, `sprints/sprint-1/api-spec.md`, `sprints/sprint-1/ui-spec.md`, `sprints/sprint-1/tests.md`, FR-11, NFR-09 |
| CHG-02 | 2026-11-14 | F-05 verification hardening from review 2: contract v0.3 — AC-F05-14 added, AC-F05-10 and AC-F05-12 extended (retry variants, long option labels); TC-F05-20..22 added | Team (issue #6) | `sprints/sprint-1/feature-specs.md`, `sprints/sprint-1/ui-spec.md`, `sprints/sprint-1/tests.md`, FR-11, NFR-09 |
| CHG-03 | 2026-11-28 | F-01 session policy: replace single fixed TTL with sliding idle timeout (SESSION_IDLE_MINUTES, default 30) and absolute maximum lifetime (SESSION_ABSOLUTE_MINUTES, default 480); deprecate SESSION_TTL_MINUTES; add sessions.last_activity_at with backfill; startup config validation; AC-F01-05 revised, AC-F01-12..19 added; TC-F01-08 revised, TC-F01-16..23 added | Instructor / Team (issue #51) | `docs/srs.md` (NFR-06), `docs/sprints/sprint-1/feature-specs.md` (F-01), `docs/system-sds.md` (§4, §8, §9), `docs/sprints/sprint-1/api-spec.md`, `docs/sprints/sprint-1/tests.md` (§6, §11), NFR-06 |
| CHG-04 | 2026-12-09 | Sprint 2 contracts for F-06..F-11 (Sprint 1 requirements revised): BR-05/BR-06 extended for `free_text`/`multi_select`; BR-07 revised for the F-10 raw-response viewer (Q-04 resolved); BR-10 replaced by F-09 eligibility control; AC-F06-01..10, AC-F07-01..12, AC-F08-01..09, AC-F09-01..09, AC-F10-01..10, AC-F11-01..09 and TC-F06-01..11, TC-F07-01..13, TC-F08-01..11, TC-F09-01..12, TC-F10-01..13, TC-F11-01..11, TC-INT-08/09, TC-E2E-06/07, TC-MAN-03 assigned (all "Planned (not run)") | Team (issue #74; features #75–#77, system tests #78, release #79) | `docs/srs.md` (BR-05, BR-06, BR-07, BR-10, Q-04), `docs/features.md`, `docs/system-sds.md` (§3.2, §4.2, §6.1, §7, §8), `docs/sprints/plan.md`, `docs/sprints/sprint-2/*`, BR-05, BR-06, BR-07, BR-10 |
| CHG-05 | 2026-12-11 | F-08 legitimately changes the Sprint 1 TC-F03-04 expected transition: `published→closed` is allowed under AC-F08-01 / D-10; `draft→published` remains allowed and every other transition remains disallowed | Product owner (issue #76 decision) | `docs/sprints/sprint-1/tests.md` (TC-F03-04 expectation), `docs/sprints/sprint-2/tests.md`, F-08 AC-F08-01 / D-10 |
| CHG-06 | 2026-12-11 | Contract revision: document owner-only `GET /api/owner/surveys/respondents` (id, displayName, email only) and the owner create-page all/selected eligibility picker and failure recovery. Reason: owner needs a respondent list to pick eligible users and must be able to set eligibility at creation time. System-SDS §§6.1/7 reference the endpoint and permissions. **Confirmed & Closed (PR #94 review, 2026-12-13).** | Team (Worapol360 & aranedlek, PR #94) | `docs/sprints/sprint-2/feature-specs.md` (F-09), `api-spec.md`, `ui-spec.md`, `docs/system-sds.md` (§6.1, §7) |
| CHG-07 | 2026-12-12 | Clarified TC-F10-08 setup: simulate `mode != 'identified'` at the Prisma read boundary instead of inserting a row, because D-09's database `CHECK (mode='identified')` constraint rejects other values | Team (issue #77) | `docs/sprints/sprint-2/tests.md` (TC-F10-08), `docs/sprints/sprint-2/feature-specs.md` (AC-F10-08) |
| CHG-08 | 2026-12-13 | Added planned Issue #78 system-test mappings TC-INT-14..18 and TC-E2E-08..12, with explicit open contract confirmations | Team (issue #78) | `docs/sprints/sprint-2/tests.md`, this file |
| CHG-09 | 2026-12-13 | Followed up Issue #78 system-test contract: synchronized CHG-06 SDS references while leaving its approval pending; specified the Lab 7 integration fixture, TC-E2E-12 file/title, and publish/edit/delete race outcomes | Team (issue #78) | `docs/system-sds.md` (§6.1, §7), `docs/sprints/sprint-2/tests.md`, this file |
| CHG-10 | 2026-12-13 | Added planned TC-INT-20 for the publish/delete race, preserving F-03 publish status semantics and checking the F-06 other-owner 404 rule | Team (issue #78) | `docs/sprints/sprint-2/tests.md`, this file |
| CHG-11 | 2026-12-13 | Corrected TC-F06-11: a deleted survey is not found, so publish returns 404 when delete wins; the publish winner still returns 200 and causes delete to return 409. Found by TC-INT-16 in Issue #78 | Team (issue #78) | `docs/sprints/sprint-2/tests.md` (TC-F06-11, TC-INT-16), this file |
| CHG-12 | 2026-12-13 | Sprint 3 anonymous contract widens `surveys.mode` from identified-only to identified/anonymous, preserving identified records; adds separate anonymous answer tables and participation separation; supersedes F-10's non-identified-mode rejection with answer-only anonymous rows and extends F-05/F-11 projections | Draft contract for review (issue #87) | `docs/sprints/sprint-3/feature-specs.md` (D-26, D-29..D-36), `docs/sprints/sprint-3/api-spec.md`, `docs/srs.md` (FR-16, BR-07), `docs/system-sds.md` (§4, §6.1, §7, §8, §9) |
| CHG-13 | 2026-12-13 | F-12 supersedes TC-F02-11, TC-F07-11, TC-F10-08, TC-F10-13 and TC-F10-11: create-time anonymous mode is honored instead of defaulted/forced to identified, and owning Owners may view published/closed anonymous answers without identity; status/owner/role protections, draft denial and unsupported-mode denial remain | Product owner authorization (Issue #88) | `docs/sprints/sprint-1/tests.md` (TC-F02-11 supersession note), `docs/sprints/sprint-2/tests.md` (TC-F07-11, TC-F10-08/11/13 supersession note), `docs/sprints/sprint-3/tests.md` (CHG-13), F-12 D-26/D-27/D-34, AC-F12-02/09, TC-F12-02/09 |
| CHG-14 | 2026-12-13 | Recorded F-13 CSV export execution results: TC-F13-01..12 pass for commit `72030d3` (`npm test`: 48 unit / 202 API+integration / 49 E2E, 0 failures). No contract, code or test expectations changed; documentation only | Team (issue #89) | FR-19, `docs/sprints/sprint-3/tests.md` (§11) |

*(Add a row for each later change; never delete rows.)*
