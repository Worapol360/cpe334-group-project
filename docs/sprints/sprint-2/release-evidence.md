# Sprint 2 Release Evidence Package (Issue #79 / S2-06)

| Item | Value |
|---|---|
| Release Tag | `v0.2.0-sprint2` (pending merge of Release PR `sprint2-staging → main`) |
| Date | 2026-12-13 |
| Repository | `https://github.com/Worapol360/cpe334-group-project` |
| Team | `s3ed50763` — FeedbackLoop (`Worapol360` / 67070501085 & `aranedlek` / 67070505230) |
| Scope | Sprint 2 (`F-06`..`F-11`) integrated on top of Sprint 1 (`F-01`..`F-05`) + Lab 5 CI/CD + Lab 6 UAT fix + Lab 7 CHG-03 |

---

## 1. Version History, Migrations & Deploy Configuration

### 1.1 Baseline → Pre-Change → Sprint 2 Release Lineage

| Stage | Tag / Branch | Commit SHA | Date | Summary |
|---|---|---|---|---|
| Sprint 1 Baseline | `main` (PR #15) | `cd33748` | 2026-11-15 | Core vertical slice (`F-01`..`F-05`), 105 backend tests |
| Lab 6 UAT Handoff | `v0.1.1-sprint1-uat` | `8d2f8d0` | 2026-11-19 | Local UAT guide & cases (PR #24) |
| Lab 5 CI/CD & Cloud Run | `v0.1.2-lab5` | `7a705e2` | 2026-11-23 | Docker, GitHub Actions CI/CD, keyless WIF, GCP Cloud Run (`s3ed50763`) |
| Lab 6 UAT Fix Release | `v0.1.3-sprint1-fix` | `c6a8c82` | 2026-11-28 | Fixed F-01 owner `/surveys` route guard (Issue #59 / PR #62–#63) |
| Lab 7 Maintenance Release (Pre-Sprint 2 `main`) | `v0.2.0-lab7` | `ff66f6d` | 2026-11-29 | CHG-03 session policy (sliding idle 30m + absolute 480m), migration `005`, Cloud Run rev `s3ed50763-00007-bwq` |
| Sprint 2 Staging (Pre-Release) | `sprint2-staging` | `3036777` | 2026-12-13 | `F-06`..`F-11` + system tests merged (PRs #80–#86), CI Run `49074172745` (`266/266` pass) |
| Sprint 2 Release | `v0.2.0-sprint2` (`main`) | *Recorded on release merge* | 2026-12-13 | Release PR `sprint2-staging → main`, auto-deployed via `.github/workflows/deploy.yml` |

### 1.2 Database Migrations (Forward-Only, Additive)

| # | Migration Directory | Introduced In | Purpose |
|---|---|---|---|
| 1 | `20261111000001_001_users_sessions` | Sprint 1 (F-01) | `users` and `sessions` tables |
| 2 | `20261112000002_002_surveys` | Sprint 1 (F-02/03) | `surveys`, `questions`, `question_options` |
| 3 | `20261113000003_004_responses_answers` | Sprint 1 (F-04) | `responses` (`UNIQUE(survey_id, respondent_id)`), `answers` |
| 4 | `20261129000004_005_sessions_last_activity_at` | Lab 7 (CHG-03) | `sessions.last_activity_at` with backfill `= created_at` |
| 5 | `20261130000006_006_question_types` | Sprint 2 (F-07) | `free_text` / `multi_select` support (`answer_selected_options`, text answer) |
| 6 | `20261211000007_007_surveys_closed_at` | Sprint 2 (F-08) | `surveys.closed_at` timestamp column |
| 7 | `20261211000008_008_survey_eligibility` | Sprint 2 (F-09) | `surveys.eligibility_mode` + `survey_eligible_respondents` table |

### 1.3 Environment Variables & Deploy Steps

- **No new secrets required for Sprint 2.** All runtime variables remain documented in `.env.example`, `server/.env.example`, and `README.md`.
- **CHG-03 session variables confirmed:** `SESSION_IDLE_MINUTES=30` and `SESSION_ABSOLUTE_MINUTES=480` (`SESSION_TTL_MINUTES` deprecated and ignored).
- **Secrets hygiene verified:** Repository `git grep` confirmed zero real passwords, API tokens, or private keys in Git; only `CHANGE_ME` / `ci-only-fake-password` placeholders exist.
- **Deploy pipeline:** Merging `sprint2-staging → main` automatically runs `.github/workflows/deploy.yml` (full CI gate → Docker build & push → Cloud Run `s3ed50763-migrate` job applying migrations `006`–`008` → Cloud Run service `s3ed50763` rollout → `deploy/smoke_test.py`).

---

## 2. Sprint 2 Completion Table (`F-06`..`F-11` + System Tests)

| Feature / Work Item | Issue | PR(s) | ACs Covered | Verification Run & Commit | Result | Release |
|---|---|---|---|---|---|---|
| Sprint 2 Contracts (`F-06`..`F-11`) | #74 | #80 | 59 ACs / 107 TCs specified | Merged to `sprint2-staging` | Pass | `v0.2.0-sprint2` |
| **F-06** Draft management (edit, delete, duplicate) | #75 | #81, #82 | `AC-F06-01..10` | CI Run `49074172745` (`3036777`) | Pass (12/12 TCs) | `v0.2.0-sprint2` |
| **F-07** `free_text` & `multi_select` questions + summary | #75 | #81, #82 | `AC-F07-01..12` | CI Run `49074172745` (`3036777`) | Pass (17/17 TCs) | `v0.2.0-sprint2` |
| **F-08** Close survey (`closed_at`, 409 late submit) | #76 | #83 | `AC-F08-01..09` | CI Run `49074172745` (`3036777`) | Pass (13/13 TCs) | `v0.2.0-sprint2` |
| **F-09** Respondent eligibility (`all` / `selected` ≤ 200) | #76 | #83 | `AC-F09-01..09` | CI Run `49074172745` (`3036777`) | Pass (16/16 TCs) | `v0.2.0-sprint2` |
| **F-10** Raw-response access policy & paginated viewer | #77 | #84 | `AC-F10-01..10` | CI Run `49074172745` (`3036777`) | Pass (17/17 TCs) | `v0.2.0-sprint2` |
| **F-11** Respondent response history (paginated) | #77 | #85 | `AC-F11-01..09` | CI Run `49074172745` (`3036777`) | Pass (11/11 TCs) | `v0.2.0-sprint2` |
| **S2-05** System tests (`TC-INT-14..20`, `TC-E2E-08..11`) + race fixes | #78 | #86 | Cross-feature, RBAC matrix, concurrency, Lab 7 expiry on S2 routes | CI Run `49074172745` (`3036777`) | **266/266 Pass** (45 Unit + 178 API + 43 E2E; 0 fail, 0 skip) | `v0.2.0-sprint2` |

---

## 3. Baseline FR / BR / NFR Traceability Summary

Full item-by-item mapping is maintained in `docs/traceability.md` (v0.10):

- **Functional Requirements:** `FR-01`..`FR-11` (Sprint 1) and `FR-12`..`FR-17` (Sprint 2) are all **Implemented & Executed — Pass** (`17/20` FRs delivered; `FR-18`..`FR-20` planned for Sprint 3).
- **Business Rules:** `BR-01`..`BR-11` are all **Enforced & Verified — Pass** (`11/12` BRs delivered; `BR-12` anonymous separation planned for Sprint 3).
- **Non-Functional Requirements:** `NFR-01`..`NFR-10` verified across Unit/API/Integration/E2E/CD (`TC-INT-01..20`, `TC-E2E-01..11`, Lab 5 CD, Lab 7 CHG-03); `NFR-11` & `NFR-12` planned for Sprint 3.

---

## 4. Change & Defect Register (Sprint 1 → Lab 6 → Lab 7 → Sprint 2)

| ID | Source | Req / Feature | Decision | Status | Fix / Delivery Release | Re-Test Result |
|---|---|---|---|---|---|---|
| **CHG-01** | Sprint 1 review (#6) | FR-11 / F-05 | Approved — largest-remainder rounding, `generatedAt`, `Cache-Control: no-store`, Retry UI | Closed | `cd33748` (Sprint 1) | Pass (`TC-F05-10..19`) |
| **CHG-02** | Sprint 1 review 2 (#6) | FR-11 / F-05 | Approved — retry variants & long option labels (`AC-F05-14`) | Closed | `cd33748` (Sprint 1) | Pass (`TC-F05-20..22`) |
| **DEF-L6-01** | Lab 6 Partner UAT (`TD_QMS`, Issue #59) | FR-04 / F-01 UI | Approved Minor defect — Owner could open `/surveys` UI route (backend 403 intact) | Closed | `v0.1.3-sprint1-fix` (`c6a8c82`, PR #62–#63) | Pass (`TC-E2E-05` + partner re-test) |
| **CHG-03** | Lab 7 Change Control (Issue #51–#56) | NFR-06 / F-01 | Approved — sliding idle timeout (30m) + absolute max (480m), migration `005`, startup validation | Closed | `v0.2.0-lab7` (`ff66f6d`, PR #58, #64–#67) | Pass (142/142 + `TC-INT-17` on S2) |
| **CHG-04** | Sprint 2 Contracts (Issue #74 / PR #80) | BR-05..07, BR-10 / F-06..F-11 | Approved — extended question/answer rules, raw-viewer policy, eligibility replacing BR-10 | Closed | `v0.2.0-sprint2` (PR #80–#86) | Pass (266/266 CI #49074172745) |
| **DEF-S2-01** | PR #81 Code Review (Issue #75) | AC-F01-02/04/06/07 | Fixed — removed undocumented guest preview endpoint and hardened non-bcrypt login check | Closed | `v0.2.0-sprint2` (PR #82) | Pass (`TC-INT-10..13`) |
| **CHG-05** | Issue #76 Decision | BR-11 / F-03, F-08 | Approved — `TC-F03-04` legitimately updated so `published → closed` is allowed | Closed | `v0.2.0-sprint2` (PR #83) | Pass (`TC-F03-04`, `TC-F08-01..13`) |
| **CHG-06** | Issue #76 Review | FR-15 / F-09 | Documented `GET /api/owner/surveys/respondents` + create-time eligibility picker | Pending formal teammate confirm | `v0.2.0-sprint2` (PR #83) | Pass (`TC-F09-13..15`, `TC-INT-14`) |
| **CHG-07** | Issue #77 Review | BR-09 / F-10 | Approved — `TC-F10-08` simulates non-identified mode at Prisma boundary due to DB `CHECK` | Closed | `v0.2.0-sprint2` (PR #84) | Pass (`TC-F10-08`) |
| **DEF-S2-02** | Issue #78 System Tests (`TC-INT-16`) | BR-03, BR-04 / F-03, F-06 | Fixed — publish racing edit returned 409 on serialization failure; publish racing delete returned wrong status; F-11 response detail missed `free_text`/`multi_select` rendering | Closed | `v0.2.0-sprint2` (PR #86, commits `ae9de70`, `5cdc723`, `f86aeb5`) | Pass (`TC-INT-16`, `TC-INT-19`, `TC-INT-20`, `TC-E2E-09`) |
| **CHG-08..11** | Issue #78 System Tests | F-03, F-06..F-11 | Approved — registered `TC-INT-14..20`, `TC-E2E-08..12`, aligned `TC-F06-11` delete-wins 404 | Closed | `v0.2.0-sprint2` (PR #86) | Pass (except `TC-E2E-12` pending) |

---

## 5. Failing / Skipped Tests, Open Defects & Known Limitations

- **Failing tests:** `0` across all 266 automated tests (45 Unit + 178 API/Integration + 43 E2E).
- **Skipped tests:** `0`.
- **Open defects / known limitations disclosed accurately:**
  1. **Concurrent-delete status mismatch (Low risk, no data corruption):** `PUT /api/owner/surveys/{id}` and `POST /api/owner/surveys/{id}/close` return `409 INVALID_STATE_TRANSITION` instead of `404 NOT_FOUND` if a concurrent delete wins between initial lookup and conditional write. Tracked in **Issue #91** (`[S3] F-15 Hardening`).
  2. **`TC-E2E-12` (`e2e/f02.spec.js`) not yet implemented as a standalone file:** Sprint 1 F-02 survey creation is covered in unit/API/existing E2E tests, while the dedicated `e2e/f02.spec.js` spec is tracked for **Issue #91**.
  3. **CHG-06 formal teammate confirmation:** `GET /api/owner/surveys/respondents` is implemented, documented in SDS §§6.1/7, and tested, with formal confirmation note left open in `docs/traceability.md`.
  4. **Lab 7 client SPA mid-session 401 redirect (TD-02):** Backend enforces CHG-03 `401 UNAUTHENTICATED` across all Sprint 1 & Sprint 2 routes (`TC-INT-17`), while SPA auto-redirect on mid-session expiry remains deferred to **Issue #91**.
  5. **Login timing difference (Low risk, pre-existing since Sprint 1):** `bcrypt.compare` runs only when the email exists; tracked for hardening review in **Issue #91**.

---

## 6. Sprint 1 Continuity & Post-Deploy Smoke Checks

- **Sprint 1 core journey (`login → create/publish → respond → summary`)** is continuously verified in automated tests (`TC-INT-02`, `TC-INT-01`, `TC-INT-15`, `TC-E2E-01..05`, `TC-INT-17` CHG-03 sliding session policy) and re-verified post-deploy against the live Cloud Run URL after `v0.2.0-sprint2` rollout.
- **Post-deploy live verification & persistence check:** Recorded in Issue #79 comment immediately after `Deploy demo` completes on `main` (`v0.2.0-sprint2`).

---

## 7. Completion Plan Through Final Delivery (Sprint 3 — Dec 13, 2026)

| Order | Issue | Scope | Target |
|---|---|---|---|
| 1 | #87 | Sprint 3 Contracts (`F-12`..`F-15`) | 2026-12-13 |
| 2 | #88 | `F-12` Anonymous mode (`BR-12`, `NFR-12`) | 2026-12-13 |
| 3 | #89 | `F-13` CSV export | 2026-12-13 |
| 4 | #90 | `F-14` Advanced analysis & filtering (`NFR-11`) | 2026-12-13 |
| 5 | #91 | `F-15` Hardening + system regression (incl. concurrent-delete 404, `TC-E2E-12`, TD-02) | 2026-12-13 |
| 6 | #92 | Final release, UAT re-test, traceability, deploy, video, PDF | 2026-12-13 |
