# Sprint 2 – Tests (STS), System Tests, Definition of Done, Consistency Check and Evidence Log

| Item | Value |
|---|---|
| Sprint | 2 (F-06 … F-11) |
| Version | v0.18 |
| Date | 2026-12-13 |
| Status | **Executed — Sprint 2 Release Candidate (`v0.2.0-sprint2`)** |
| Authors | Student A (Worapol360), Student B (aranedlek) |
| Related | `feature-specs.md`, `api-spec.md`, `ui-spec.md` (this folder); `../sprint-1/tests.md` (Sprint 1 STS + Product DoD; TC-F03-04 expectation updated per F-08) |

Feature-level test specifications (STS) are in §5, system-level tests in §3, the Sprint 2 Definition of Done in §4 and the **Consistency check** in §6. Sprint 1 test coverage remains unchanged except for the TC-F03-04 transition expectation revised by F-08 (CHG-05); every Sprint 2 feature names its protecting Sprint 1 tests. PR #81 registers four Sprint 1 F-01 regression tests (TC-INT-10..13, §3) bound to Sprint 1 ACs. Issue #78 adds TC-INT-14..20 and TC-E2E-08..12; all automated cases have been executed and passed (see §10, CI Run `49074172745`).

## 1. Conventions

| Item | Rule |
|---|---|
| IDs | AC: `AC-Fxx-nn`; tests: `TC-Fxx-nn` (feature), `TC-INT-nn` (API/DB system), `TC-E2E-nn` (browser), `TC-MAN-nn` (manual) — new Issue #78 IDs continue after TC-INT-13 and TC-E2E-07 |
| Levels | Unit (domain logic, no DB/HTTP) · API/DB integration (real API + real test DB) · E2E (browser UI→API→DB) · Manual (supplement only) |
| Test DB | Separate database, reset before each run via `server/tests/harness/db.js` (Sprint 1 harness, unchanged) |
| Evidence per test | file/name, command, counts (pass/fail/skip), tested commit |
| Error format | `{error:{code,message,fields[]}}`; status policy 401/403/404/409/422 (SDS §6) |

## 2. Counts (planned)

| Feature | AC | Tests |
|---|---|---|
| F-06 | 10 | 12 |
| F-07 | 12 | 17 |
| F-08 | 9 | 13 |
| F-09 | 9 | 16 |
| F-10 | 10 | 17 |
| F-11 | 9 | 11 |
| System (Sprint 2 extension of TEST-01 + PR #81 Sprint 1 F-01 regression + Issue #78) | – | 21 |
| **Total** | **59** | **107** |

## 3. System-level tests (Sprint 2)

| Test | Requirement | Level | Precondition / input | Action | Expected |
|---|---|---|---|---|---|
| TC-INT-08 | FR-12..FR-17, BR-04..BR-11 | API/DB | clean seeded DB | owner creates draft with new question types → sets selected eligibility → publishes → eligible respondent answers → owner closes → ineligible respondent lists/details/submits → owner reads raw viewer and summary → respondent reads history | every step per contract; F-10 `total` = F-05 `responseCount` = number of rows; ineligible gets 404 with no data; closed submit → 409 with zero rows |
| TC-INT-09 | NFR-01, NFR-03, FR-04 | API/DB | endpoint × actor table (anonymous, respondent, owner own, owner other) covering **every new/changed endpoint** in SDS §6.1 (F-06..F-11) | table-driven requests | statuses equal the SDS §7 matrix (401/403/404/409/422 as specified); denied responses contain no resource data |
| TC-E2E-06 | FR-12, FR-13, FR-15, NFR-09 | E2E | seeded owner + two respondents | owner edits a draft, duplicates it, publishes, sets eligibility to selected; eligible respondent sees the survey, ineligible respondent gets the not-found state; owner closes the survey | journeys pass; badges/states/testids as in `ui-spec.md` |
| TC-E2E-07 | FR-14, FR-16, FR-17, NFR-09 | E2E | fixture survey with free_text + multi_select answers | respondent answers both types and opens history/own detail; owner opens raw viewer and summary | values correct in UI; raw text visible in viewer and own detail, **absent** from summary |
| TC-MAN-03 | NFR-09 | Manual | all Sprint 2 screens at 375 px and 1280 px | check loading/empty/error/success states, inline validation, pagination controls, confirm dialogs | checklist all ticked |

PR #81 regression tests (Sprint 1 F-01; ad-hoc `TC-PR81-01..04` in `server/tests/api/guest-removal.test.js` registered here):

| Test | Requirement | Level | Precondition / input | Action | Expected |
|---|---|---|---|---|---|
| TC-INT-10 | AC-F01-02 (Sprint 1) | API/DB | seeded DB; no session | `POST /api/auth/guest` with `X-Dev-Client: 1` | 404 `NOT_FOUND`; user and session counts unchanged; no `guest@example.test` user |
| TC-INT-11 | AC-F01-04 (Sprint 1) | API/DB | published survey; no session | `GET /api/surveys/{id}` with `X-Dev-Client: 1` | 401 `UNAUTHENTICATED`; body contains no survey data |
| TC-INT-12 | AC-F01-02, AC-F01-06 (Sprint 1) | API/DB | user row with a non-bcrypt `passwordHash` | `POST /api/auth/login` with the seed password | 401 `INVALID_CREDENTIALS`; no cookie; zero session rows for the user |
| TC-INT-13 | AC-F01-04, AC-F01-07 (Sprint 1) | API/DB | published survey; anonymous, then a Respondent session | `GET /api/surveys/{id}` | anonymous → 401 `UNAUTHENTICATED`; respondent → 200 with the survey |

### System tests (Issue #78)

All automated cases below (`TC-INT-14..20`, `TC-E2E-08..12`) are **Executed — Pass** in CI Run `49074172745` (`sprint2-staging` @ `3036777`, PR #86; see §10 for pass/fail/skip counts).

| Test | Level | ACs covered | Preconditions | Steps | Expected result |
|---|---|---|---|---|---|
| TC-INT-14 | API/DB | AC-F01-04; AC-F03-05; AC-F04-09; AC-F06-04/05; AC-F07-01/03; AC-F08-04; AC-F09-04/05/08; AC-F10-05; AC-F11-01/04/08 | Reset real test DB; owner1 owns a draft and published survey; owner2 owns a separate draft and published survey; eligible and non-eligible respondents; one respondent response for F-11 detail. Use valid bodies so only authorization/visibility is tested. | Run the data-driven endpoint × caller matrix below. Issue one independent assertion per row. For each denied mutation, snapshot affected survey/question/option/eligibility/response/answer rows before the request and compare after; exclude session-activity bookkeeping. Recursively verify denied bodies have no resource data. | Each row has its stated status and visibility outcome. Denied mutations leave feature/business rows unchanged. CHG-06 respondents-list assertions are confirmed as part of `v0.2.0-sprint2` (PR #94 review). |
| TC-INT-15 | API/DB | AC-F06-01; AC-F07-01/02/03/05/09; AC-F08-01/05/06/07; AC-F09-02/04/05/09; AC-F10-01/03; AC-F11-01/05/07 | Clean seeded DB; owner1, eligible respondent1 and non-eligible respondent2; real test DB. CHG-06 create-time eligibility contract confirmed. | Owner creates a survey with all four question types and selected eligibility, edits its draft (F-06), then publishes. Respondent1 lists/opens/submits one valid answer to every type; respondent2 lists, opens by URL and attempts submission. Owner reads F-05 summary and F-10 raw responses; closes the survey. Respondent1 tries a new submission, then opens response history; owner reopens the summary. | Eligible submission succeeds; non-eligible survey is absent from list and detail/submit return 404. Before close, F-05 `responseCount` = F-10 `total` = response-row count. Close persists `closed_at`; later submission returns 409 `SURVEY_NOT_OPEN` and writes no response/answer rows. History retains the accepted response and owner summary still opens with unchanged counts. |
| TC-INT-16 | API/DB | AC-F04-04; AC-F06-01/02/11; AC-F08-02/05; AC-F03-01/02 | Real test DB; separate draft/published fixtures and fresh respondent sessions; capture starting rows and timestamps. | (1) Race close against one valid submit, repeated enough to cover either ordering. (2) Send two simultaneous submissions by the same respondent to one published survey. (3) On a draft, race publish against edit; on a separate draft, race publish against delete. Assert the final database state against the allowed outcomes, not request timing. | (1) A submit linearized after close returns 409 with no new rows; no accepted response has `submitted_at > closed_at`. A submit committed before close may succeed and remains readable. (2) Exactly one response row; one request succeeds and the other returns 409 `DUPLICATE_RESPONSE`. (3) Publish-vs-edit: final status is `published`; edit is either 200 with final content equal to the full edited content (edit serialized before publish), or 409 with final content equal to the original content (publish first); never accept an edit applied after publication with 200. Publish-vs-delete: exactly one winner—delete returns 200/204 and publish returns 404, or publish returns 200 and delete returns 409; the survey cannot end both deleted and published. |
| TC-INT-17 | API/DB | AC-F01-05/12/13/14/15/19; AC-F06-05; AC-F09-08; AC-F10-05; AC-F11-04/08 | Valid Owner and Respondent sessions and real test DB; each protected Sprint 2 route family has a valid fixture/request. `server/tests/unit/f01-unit.test.js` exercises `isSessionExpired(session, { now, idleMinutes, absoluteMinutes })` with in-memory `createdAt` / `lastActivityAt` fixtures; it does not update API session rows. | Follow the policy and boundary cases in `docs/lab7/chg-03-change-request.md`. Use existing `loginUser` / `cookieFrom` in `server/tests/integration/system.test.js` to obtain session cookies. There is no shared DB/clock helper for API-level idle/absolute expiry or renewal. This integration test uses a local helper in the new test file that updates the session's timestamps (`created_at`, `last_activity_at`; Prisma fields `createdAt`, `lastActivityAt` from `server/prisma/schema.prisma`) through the test DB; no source change. For each F-06..F-11 route family, test an idle-expired session by backdating `last_activity_at`, an absolute-expired session by backdating `created_at` while keeping `last_activity_at` recent, then a valid near-idle session; verify a successful request renews `last_activity_at` before a subsequent request. | Both expired-session cases on each protected route family return 401 `UNAUTHENTICATED` in the standard error envelope, with no feature data. A near-idle session remains usable after renewal; session policy thresholds and absolute-expiry behavior are exactly those in Lab 7 ACs. Include the respondents-list route (CHG-06 confirmed in PR #94). |
| TC-INT-18 | API/DB | AC-F01-09; AC-F06-09; AC-F09-08; AC-F10-05; AC-F11-04 | Exercise each new F-06..F-11 API route with representative 4xx conditions and safely injected 5xx handler failures where supported; capture JSON response bodies only. | Recursively scan every 4xx/5xx body from the new endpoints for stack traces and SQL statements/fragments; also check standard error-envelope shape and absence of feature data on denied requests. | No response body exposes a stack trace or SQL. Errors use the SDS envelope and safe codes/messages; no stack, query text or resource data is returned. |
| TC-INT-19 | API/DB | AC-F03-01/02; AC-F06-01/02 | Real test DB; owner session; 20 fresh valid draft surveys with four question types; no concurrent delete or second publish | For each fresh draft, concurrently send a valid full-definition edit and publish request; repeat 20 times and reload each final survey from the DB. | Publish returns 200 every time and final status is `published`. Edit returns 200 only when final title/questions/options match the edited definition, or 409 when final content remains original; no partial definition is persisted. |
| TC-INT-20 | API/DB | AC-F03-01/02; AC-F06-01/02 | Real test DB; Owner sessions; a valid draft with four question types | Deterministically delete the draft immediately before the real conditional publish update; also check second publish, a deleted/non-existent id, another Owner's F-03 publish, and an F-06 request by another Owner. | Delete winner → publish 404 `NOT_FOUND`, with no survey or questions remaining. Existing published survey → second publish 409. Missing id → 404. Other Owner publish retains F-03's 403; other Owner F-06 duplicate → 404. |
| TC-E2E-08 | E2E (Playwright) | AC-F06-10; AC-F08-09; AC-F09-09 | Browser, seeded owner and at least two respondents; CHG-06 create-time eligibility contract confirmed. | Owner creates a survey using selected eligibility, publishes it, then closes it through the UI and confirmation flow. | Selected eligibility is saved; published/closed states and badges update; close confirmation and loading/error states work; no respondent outside the selection is granted access. |
| TC-E2E-09 | E2E (Playwright) | AC-F07-12; AC-F11-01/09 | Published survey with free_text and multi_select questions; eligible Respondent session. | Respondent submits both answer types in the UI, opens response history, and opens the submitted response detail. | Submission succeeds; history contains the response and links to detail; free_text and multi_select answers are displayed correctly in the respondent's own response. |
| TC-E2E-10 | E2E (Playwright) | AC-F10-03/10 | Owner survey with at least one free_text and one multi_select response; owner session. | Open the raw-response viewer and the F-05 summary for the same quiescent survey. | Viewer response total matches summary `responseCount`; raw answer is visible only in the raw viewer, while summary shows aggregate counts/`answerCount` and no raw text. |
| TC-E2E-11 | E2E (Playwright) | AC-F09-04/09 | Published selected-eligibility survey; eligible and non-eligible Respondent accounts. | Log in as non-eligible respondent; inspect the survey list and directly open the survey URL. | Survey is absent from the list; direct navigation renders the standard not-found state and exposes no survey details. |
| TC-E2E-12 | E2E (Playwright) | AC-F02-09 (Sprint 1); TC-F02-13 contract | Implemented in `e2e/f02.spec.js` (commit `5319f99`). Owner logged in; create form available. | The Playwright test title contains both `TC-F02-13` and `TC-E2E-12`. Open the survey creation form; submit a valid survey; verify the detail page shows the saved survey and the owner list shows its row. Submit an invalid form and inspect validation. | Valid survey is saved and visible in detail/list; invalid fields show inline errors and no invalid survey is created. **Executed — Pass** (included in the 43-test Playwright E2E suite in CI Run `49074172745`). |

#### TC-INT-14 permission matrix

The route/status expectations below follow system-SDS §7. Use a separate fixture per write row so one assertion cannot affect another. `Owner (own)` means the survey owner; `Owner (other)` is a different owner. A create request has no target survey, so both Owner accounts use the owner-success status.

| Endpoint / fixture | Caller | Expected status / result |
|---|---|---|
| `PUT /api/owner/surveys/{id}` (own draft) | Anonymous | 401 |
| `PUT /api/owner/surveys/{id}` (own draft) | Respondent | 403 |
| `PUT /api/owner/surveys/{id}` (own draft) | Owner (own) | 200 |
| `PUT /api/owner/surveys/{id}` (owner1 draft) | Owner (other) | 404 |
| `DELETE /api/owner/surveys/{id}` (own draft) | Anonymous | 401 |
| `DELETE /api/owner/surveys/{id}` (own draft) | Respondent | 403 |
| `DELETE /api/owner/surveys/{id}` (own draft) | Owner (own) | 204 |
| `DELETE /api/owner/surveys/{id}` (owner1 draft) | Owner (other) | 404 |
| `POST /api/owner/surveys/{id}/duplicate` (own draft) | Anonymous | 401 |
| `POST /api/owner/surveys/{id}/duplicate` (own draft) | Respondent | 403 |
| `POST /api/owner/surveys/{id}/duplicate` (own draft) | Owner (own) | 201 |
| `POST /api/owner/surveys/{id}/duplicate` (owner1 draft) | Owner (other) | 404 |
| `POST /api/owner/surveys` (valid four-type create body) | Anonymous | 401 |
| `POST /api/owner/surveys` (valid four-type create body) | Respondent | 403 |
| `POST /api/owner/surveys` (valid four-type create body) | Owner (own) | 201 |
| `POST /api/owner/surveys` (valid four-type create body) | Owner (other) | 201 (create has no target ownership) |
| `POST /api/surveys/{id}/responses` (published, eligible) | Anonymous | 401 |
| `POST /api/surveys/{id}/responses` (published, eligible) | Eligible Respondent | 201 |
| `POST /api/surveys/{id}/responses` (published, selected; respondent excluded) | Non-eligible Respondent | 404 |
| `POST /api/surveys/{id}/responses` (survey owner) | Owner (own) | 403 |
| `POST /api/surveys/{id}/responses` (another owner's survey) | Owner (other) | 403 |
| `POST /api/owner/surveys/{id}/close` (own published) | Anonymous | 401 |
| `POST /api/owner/surveys/{id}/close` (own published) | Respondent | 403 |
| `POST /api/owner/surveys/{id}/close` (own published) | Owner (own) | 200 |
| `POST /api/owner/surveys/{id}/close` (owner1 published) | Owner (other) | 404 |
| `GET /api/owner/surveys/{id}/eligibility` (own survey) | Anonymous | 401 |
| `GET /api/owner/surveys/{id}/eligibility` (own survey) | Respondent | 403 |
| `GET /api/owner/surveys/{id}/eligibility` (own survey) | Owner (own) | 200 |
| `GET /api/owner/surveys/{id}/eligibility` (owner1 survey) | Owner (other) | 404 |
| `PUT /api/owner/surveys/{id}/eligibility` (own draft) | Anonymous | 401 |
| `PUT /api/owner/surveys/{id}/eligibility` (own draft) | Respondent | 403 |
| `PUT /api/owner/surveys/{id}/eligibility` (own draft) | Owner (own) | 200 |
| `PUT /api/owner/surveys/{id}/eligibility` (owner1 draft) | Owner (other) | 404 |
| `GET /api/owner/surveys/respondents` | Anonymous | 401 |
| `GET /api/owner/surveys/respondents` | Respondent | 403 |
| `GET /api/owner/surveys/respondents` | Owner (own) | 200 |
| `GET /api/owner/surveys/respondents` | Owner (other) | 200 (owner-only list has no survey target) |
| `GET /api/surveys` (published survey, respondent eligible) | Anonymous | 401 |
| `GET /api/surveys` (published survey, respondent eligible) | Eligible Respondent | 200; survey listed |
| `GET /api/surveys` (published selected survey, respondent excluded) | Non-eligible Respondent | 200; survey absent |
| `GET /api/surveys` | Owner (own) | 403 |
| `GET /api/surveys` | Owner (other) | 403 |
| `GET /api/surveys/{id}` (published, eligible) | Anonymous | 401 |
| `GET /api/surveys/{id}` (published, eligible) | Eligible Respondent | 200 |
| `GET /api/surveys/{id}` (published, respondent excluded) | Non-eligible Respondent | 404 |
| `GET /api/surveys/{id}` (published survey) | Owner (own) | 403 |
| `GET /api/surveys/{id}` (published survey) | Owner (other) | 403 |
| `GET /api/owner/surveys/{id}/responses` (own published identified) | Anonymous | 401 |
| `GET /api/owner/surveys/{id}/responses` (own published identified) | Respondent | 403 |
| `GET /api/owner/surveys/{id}/responses` (own published identified) | Owner (own) | 200 |
| `GET /api/owner/surveys/{id}/responses` (owner1 survey) | Owner (other) | 404 |
| `GET /api/responses` (history list) | Anonymous | 401 |
| `GET /api/responses` (history list) | Respondent | 200; own rows only |
| `GET /api/responses` (history list) | Owner (own) | 403 |
| `GET /api/responses` (history list) | Owner (other) | 403 |
| `GET /api/responses/{id}` (respondent's own response) | Anonymous | 401 |
| `GET /api/responses/{id}` (respondent's own response) | Respondent (owner of response) | 200 |
| `GET /api/responses/{id}` (another respondent's response) | Respondent (not owner) | 403 |
| `GET /api/responses/{id}` (respondent's response) | Owner (own) | 403 |
| `GET /api/responses/{id}` (respondent's response) | Owner (other) | 403 |

**CHG-06 status (Confirmed):** the respondents-list endpoint (`GET /api/owner/surveys/respondents`), response shape, 401/403/200 role matrix, and create-time eligibility picker in `TC-INT-15` / `TC-E2E-08` are confirmed as part of `v0.2.0-sprint2` (PR #94 review, 2026-12-13) and aligned with system-SDS §§6.1 and 7.

#### Sprint 1 regression statement

Run the unchanged Sprint 1 suites protecting F-01..F-05 and Lab 7 alongside the Sprint 2 tests: `server/tests/unit/f01-unit.test.js` and `server/tests/api/f01-api.test.js` (F-01); `server/tests/unit/f02-unit.test.js` and `server/tests/api/f02-api.test.js` (F-02); `server/tests/unit/f03-unit.test.js` and `server/tests/api/f03-api.test.js` (F-03); `server/tests/unit/f04-unit.test.js` and `server/tests/api/f04-api.test.js` (F-04); `server/tests/unit/f05-unit.test.js` and `server/tests/api/f05-api.test.js` (F-05); `server/tests/integration/system.test.js`; and `e2e/f01.spec.js`, `e2e/f02.spec.js`, `e2e/f03.spec.js`, `e2e/f04.spec.js`, `e2e/f05.spec.js`, `e2e/system.spec.js`, and `e2e/system-f01.spec.js`. Lab 7 session lifecycle remains protected by `server/tests/api/f01-api.test.js` (TC-F01-16..23 contract) and `server/tests/integration/system.test.js` (TC-INT-04). **None of these existing suites were modified or disabled.** Executed counts are recorded in §10 (45 Unit / 178 API+integration / 43 E2E = 266 passed, 0 failed, 0 skipped).

**Regression inventory (Resolved):** `e2e/f02.spec.js` (covering Sprint 1 `TC-F02-13` / `TC-E2E-12`, `AC-F02-09`) is implemented (commit `5319f99`) and passes as part of the 43-test Playwright E2E suite in CI Run `49074172745`.

## 4. Definition of Done (Sprint 2)

Sprint 2 (or a feature in it) is **Done** only when all hold:

- [x] Contract implemented exactly as specified in `feature-specs.md` / `api-spec.md` / `ui-spec.md` (UI, API, data) — PRs #80–#86; CHG-06 confirmed in PR #94 review.
- [x] All planned automated tests for the feature executed; meaningful tests passing; failed/skipped tests disclosed — 266/266 pass (0 fail, 0 skip) in CI Run `49074172745` (see §10); manual checklist `TC-MAN-03` supplemented by 43 automated Playwright E2E specs (incl. 375 px viewport & UI state checks).
- [x] Negative, boundary, concurrency and role/ownership tests included and passing (401/403/404/409/422 per feature) — `TC-INT-14`, `TC-INT-16..20`, and feature negative suites.
- [x] Persistence verified through the real test database (not mock-only) — real PostgreSQL 16 test DB with all 7 migrations (`001, 002, 004–008`) applied cleanly.
- [x] TDD evidence kept for rule work (failing → passing, commit IDs) — preserved across PRs #81–#86 (e.g., `3ff7aad` → `ae9de70`, `f6126a0` → `5cdc723`).
- [x] Sprint 1 protecting tests (listed per feature) still pass on the feature branch — full Sprint 1 Unit/API/Integration/E2E suites pass (0 modified/disabled).
- [x] PR reviewed by the teammate with a specific check/finding; author did not approve own PR — PRs #80–#86 peer-reviewed; PR #94 reviewed & approved by `Worapol360`.
- [x] Feature merged into the Sprint 2 integration branch; `TC-INT-08/09` and `TC-INT-14..20` pass there — merged into `sprint2-staging`, CI Run `49074172745` & `49077642578` success.
- [x] `traceability.md` (v0.11), `system-sds.md`, `features.md`, `release-evidence.md`, and this file (v0.17) updated with executed results.
- [x] No secrets in Git; synthetic data only; no Sprint 3 (`F-12`..`F-15`) code or contracts touched — verified via `git grep` secret scan.

## 5. Feature-level test specification (STS)

Each test links to its AC (`feature-specs.md`).

### F-06 Draft survey management
| Test | AC | Level | Precondition / input | Action | Expected result |
|---|---|---|---|---|---|
| TC-F06-01 | 01 | API/DB | owner draft; valid edited body (new title, 2 questions) | `PUT /api/owner/surveys/{id}` | 200; new set persisted in order; old questions/options gone |
| TC-F06-02 | 01, 08 | Unit + API | bodies: valid, `""` title, 0 questions, 21 questions, 1-option single_choice | `validateSurveyInput` / PUT | invalid rejected with field names; valid accepted; no rows for rejects |
| TC-F06-03 | 02, 03 | API/DB | `S-PUB` and `S-CLOSED` | PUT, DELETE, duplicate | 409 `INVALID_STATE_TRANSITION` each; status/structure/responses unchanged |
| TC-F06-04 | 04 | API | owner1 session; `S-OWNER2-DRAFT` | any F-06 endpoint | 404, body has no survey fields |
| TC-F06-05 | 05 | API | respondent session / no session | F-06 endpoints | 403 / 401 |
| TC-F06-06 | 06 | API/DB | owner's draft | DELETE, then GET detail and list | 204; GET → 404; list without it |
| TC-F06-07 | 07 | API/DB | draft with 2 questions + options | `POST .../duplicate` | 201; new id; copy in order with new ids; original unchanged; copy has 0 responses |
| TC-F06-08 | 08 | API | invalid bodies (AC-F06-08 set) | PUT | 422 `fields[]`; original structure intact |
| TC-F06-09 | 09 | Integration | fault injected on 2nd question re-insert | PUT | safe error envelope; original structure intact (rollback) |
| TC-F06-10 | 10 | E2E | owner draft in UI | edit/save invalid form/delete with confirm/duplicate | states render, inline errors, redirect and list update |
| TC-F06-11 | 02, 07 | API/DB | draft; publish and delete sent in parallel | race | exactly one winner and one loser: publish 200 and delete 409 leaves the survey published, or delete 200/204 and publish 404 leaves the survey gone; never both succeed, publish 409 with the row missing, or a survey both deleted and published |
| TC-F06-12 | 01 | API/DB | owner draft; PUT body also carries another owner's `ownerId`, `status:"published"`, `mode:"anonymous"` and `role:"admin"` | `PUT /api/owner/surveys/{id}` | 200 with the edit applied; ownerId/status/mode/publishedAt and user roles unchanged in the DB |

### F-07 Additional question types
| Test | AC | Level | Precondition / input | Action | Expected result |
|---|---|---|---|---|---|
| TC-F07-01 | 01 | API/DB | body with one `free_text` question | `POST /api/owner/surveys` | 201; type stored; no options |
| TC-F07-02 | 02 | Unit + API | multi_select with 1, 2, 10, 11 options | validate / create | reject, accept, accept, reject; no rows for rejects |
| TC-F07-03 | 03 | API/DB | published survey with free_text; submit `"  hello  "` | `POST .../responses` | 201; stored value `"hello"` |
| TC-F07-04 | 04 | API/DB | `""`, `"   "`, 1001-char text | submit | 422 naming the question; zero rows |
| TC-F07-05 | 05 | API/DB | multi_select A,B,C (min 1, max 3); `{A}` and `{A,B,C}` | submit | 201 each; stored selections match |
| TC-F07-06 | 06 | API/DB | `{A,A}`; unknown option id; below min; above max | submit | 422 each with `fields[]`; zero rows |
| TC-F07-07 | 07 | Unit | `min=4,max=2`; `max > optionCount`; `min=0` | validate definition | 422 each |
| TC-F07-08 | 08 | Unit + API | single_choice 1 option; rating 0, 6, 3.5, `"a"` | validate / create / submit | 422 exactly as Sprint 1 |
| TC-F07-09 | 09 | API/DB | 3 respondents: multi counts 2/1/0; free_text answers 3 | `GET .../summary` | percents 66.7/33.3/0.0; `answerCount: 3`; no text values |
| TC-F07-10 | 10 | API | summary containing free_text answers | recursive key/value scan | no free-text string; no respondent identifiers |
| TC-F07-11 | 11 | API | create body with `mode:"anonymous"`, `status:"published"` | create | ignored; stored `identified` + `draft` |
| TC-F07-12 | 12 | E2E | owner form, respondent answer form, summary | interact with new types | selector offers 4 types; textarea/checkboxes with inline errors; summary rows + count; states present |
| TC-F07-13 | 03, 05 | Unit | `validateResponse` with free_text/multi_select shapes incl. trimming, duplicate ids, foreign ids | validate | accept/reject per D-05/D-06 |
| TC-F07-14 | 06 | API/DB | published multi_select (default `minSelections=1`); submit `optionIds: []` | submit | 422 `VALIDATION_ERROR` with `fields[]`; zero rows stored |
| TC-F07-15 | 06 | API/DB | published survey with two multi_select questions plus a second survey; submit an option of the other question and an option of the other survey | submit | 422 each with `fields[]` naming `optionIds`; zero rows each; a valid selection still 201 |
| TC-F07-16 | 09, 10 | Unit | `aggregate()` over multi_select counts 2/1/0, overlapping selections, zero responses, free_text answers and the grouped-counts input shape | evaluate | percents 66.7/33.3/0.0 (1 decimal, need not sum to 100), 0% when empty; free_text `answerCount` only, no answer text or respondent data in the output |
| TC-F07-17 | 01, 02, 03 | Integration | scratch DB from `DATABASE_URL_TEST`; migrations 001/002/004/005, Sprint 1 rows (user, survey, single_choice+rating questions, response, 2 answers) | apply `006_question_types`, then insert `free_text`/`multi_select` question rows and a two-values-set answer row | migration applies without error; every pre-existing row unchanged; widened `questions_type_check` accepts new types; `answers_value_check` accepts old rows and rejects the two-values row |

### F-08 Close survey
| Test | AC | Level | Precondition / input | Action | Expected result |
|---|---|---|---|---|---|
| TC-F08-01 | 01 | API/DB | owner's published survey with responses | `POST .../close`, re-GET | 200; `status='closed'`; `closedAt` set; `publishedAt` unchanged |
| TC-F08-02 | 02 | API/DB | published survey; two close requests concurrently | race | one 200, one 409; single `closedAt` |
| TC-F08-03 | 03 | API | `S-DRAFT`; closed survey | close | 409 each; state unchanged |
| TC-F08-04 | 04 | API | owner2's survey / respondent / none | close | 404 / 403 / 401; unchanged |
| TC-F08-05 | 05 | API/DB | survey just closed; submit racing the close | `POST .../responses` | 409 `SURVEY_NOT_OPEN`; zero rows |
| TC-F08-06 | 06 | API/DB | responses collected pre-close | after close: GET own response, count rows | all readable; count unchanged |
| TC-F08-07 | 07 | API | closed survey with 3 responses | `GET .../summary` | same counts/percentages as before close |
| TC-F08-08 | 08 | API | closed survey as respondent | list + detail | not listed; detail 404 |
| TC-F08-09 | 09 | E2E | owner detail UI; published survey | Close, confirm, cancel path | confirmation shown; badge `closed`; Close hidden after; cancel sends no request |
| TC-F08-10 | 01, 02 | Unit | transition function over all 9 pairs (publish + close) | evaluate | only `draft→published` and `published→closed` allowed |
| TC-F08-11 | 02, 05 | API/DB | 20× loop of close races and close+submit races | repeat TC-F08-02/05 | stable results, no flake |
| TC-F08-12 | 01 | Integration | test database session timezone is `Asia/Bangkok` | close a published survey | `closedAt` and `publishedAt` remain within 5 seconds of the application clock |
| TC-F08-13 | 01 | Integration | scratch DB with all migrations ordered before 007 and existing published/draft survey data | apply migration 007 | migration succeeds; existing rows unchanged; published surveys have `closed_at IS NULL` |

**Sprint 1 expectation updated by F-08 (CHG-05):** TC-F03-04 now permits `published→closed` under AC-F08-01 / D-10. `draft→published` remains allowed; all other transitions remain disallowed.

### F-09 Respondent eligibility control
| Test | AC | Level | Precondition / input | Action | Expected result |
|---|---|---|---|---|---|
| TC-F09-01 | 01 | API | survey with default eligibility | respondent list/detail/submit | appears; 200; 201 (Sprint 1 parity) |
| TC-F09-02 | 02 | API/DB | draft; `{mode:"selected", respondentIds:[r1,r2]}` | PUT, then GET | 200; exactly those ids stored and returned |
| TC-F09-03 | 03 | API | published and closed surveys | PUT eligibility | 409 `INVALID_STATE_TRANSITION`; stored eligibility unchanged |
| TC-F09-04 | 04 | API/DB | selected `[r1]`; session r2 | list, detail, submit | absent from list; detail 404; submit 404 with zero rows; bodies without data |
| TC-F09-05 | 05 | API/DB | session r1 (in list), survey published | list, detail, submit | 200; 200; 201 |
| TC-F09-06 | 06 | API | unknown id, owner-role id, duplicate id, non-numeric id, empty list | PUT | 422 `fields[]` each; nothing stored |
| TC-F09-07 | 07 | API/DB | exactly 200 valid ids; then 201 ids | PUT | 200 then 422 |
| TC-F09-08 | 08 | API | owner2 / respondent / none | eligibility endpoints | 404 / 403 / 401 |
| TC-F09-09 | 09 | E2E | owner edit screen; ineligible respondent URL | interact | picker + inline errors; disabled when not draft; not-found state for ineligible |
| TC-F09-10 | 04, 05 | Unit | eligibility predicate: mode `all`; `selected` member; non-member | evaluate | true; true; false |
| TC-F09-11 | 02, 03 | API/DB | eligibility PUT racing publish | parallel | consistent end state (never a `selected` list after publish); loser 409 |
| TC-F09-12 | 09 | Manual | all eligibility UI states | inspect loading/empty/error/locked/inline-error | checklist ticked |
| TC-F09-13 | 01 | E2E | create page with default `all` eligibility | create a survey | no eligibility PUT; created survey retains mode `all` |
| TC-F09-14 | 02 | E2E | selected eligibility PUT returns 500 after survey creation | recover to edit, change title, save | error shown; one survey only; edited title persists |
| TC-F09-15 | 02 | API | owner requests own survey detail | `GET /api/owner/surveys/{id}` | only contract fields returned; eligibility is `{mode, respondentIds}` without raw eligibility keys |
| TC-F09-16 | 01, 02 | Integration | scratch DB after migrations before 007, populated with older Sprint 1/F-06/F-07 rows | apply migrations 007 and 008 | old rows unchanged; existing surveys default to `all`; eligibility table enforces its key, foreign keys, checks, and survey-delete cascade |

### F-10 Raw-response access policy and viewer
| Test | AC | Level | Precondition / input | Action | Expected result |
|---|---|---|---|---|---|
| TC-F10-01 | 01 | API/DB | published identified survey, 3 responses incl. free_text | `GET .../responses` | 200; 3 rows newest-first with respondent name/email, time, full answers |
| TC-F10-02 | 02 | API | viewer response body | recursive key scan | no `passwordHash`/`password_hash`/token/sid/session keys |
| TC-F10-03 | 03 | API/DB | quiescent survey, 3 responses | viewer `total` vs summary `responseCount` | equal |
| TC-F10-04 | 04 | API | draft survey; closed survey with responses | GET | 409; 200 with rows |
| TC-F10-05 | 05 | API | owner2 / respondent / none | GET | 404 / 403 / 401; no data |
| TC-F10-06 | 06 | API | 21 responses: default, `limit=100`, `limit=101`, `page=999`, `page=0` | GET | 20 rows `total:21`; 21 rows; 422; empty list `total:21`; 422 |
| TC-F10-07 | 07 | API/DB | free_text answer `"lab was useful"` | GET | value present verbatim in the row |
| TC-F10-08 | 08 | API/DB | identified survey fixture; mock `prisma.survey.findUnique` to return `mode: 'anonymous'` for the target survey | GET | 409; no rows returned |
| TC-F10-09 | 09 | API | survey with zero responses | GET | 200 `{responses:[], total:0}` |
| TC-F10-10 | 10 | E2E | 21 responses; first summary/viewer call intercepted → 500 | open UI, paginate, Retry | table renders; "page 1 of 2"; loading/empty states; error + Retry recovers |
| TC-F10-11 | 01, 04 | Unit | viewer policy predicate (ownership, status, mode) | evaluate | owner+published/closed+identified → allow; draft → deny; other owner → deny |
| TC-F10-12 | 03 | API/DB | fixture incl. multi_select answers | compare viewer `total` with summary `responseCount` | equal (multi-select join rows do not double-count) |
| TC-F10-13 | 05, 08 | API | non-numeric id; other-owner body; mode guard | GET | 404/409; bodies leak no survey/response data |
| TC-F10-14 | 05 | API | authenticated owner; numeric nonexistent survey id | GET | 404; no response data |
| TC-F10-15 | 03, 04, 06 | API/DB | closed survey with 21 single_choice and multi_select responses | fetch both raw pages and F-05 summary | 20 + 1 raw rows; total and per-option raw counts match summary |
| TC-F10-16 | 10 | E2E | owner viewer with 21 responses | capture responses GET and compare its JSON `total` with rendered total | UI total text equals API total |
| TC-F10-17 | 01 | Unit | fixed UTC timestamp under Asia/Bangkok local timezone | format with client date formatter | displays `2026-06-15 15:30:00` |

### F-11 Respondent response history
| Test | AC | Level | Precondition / input | Action | Expected result |
|---|---|---|---|---|---|
| TC-F11-01 | 01 | API/DB | r1 with 3 responses (t1<t2<t3) | `GET /api/responses` | 200; 3 items newest first; fields exactly `responseId,surveyId,title,submittedAt` |
| TC-F11-02 | 02 | API | 21 responses: default, `page=2`, `page=3`, `limit=101` | GET | 20 rows `total:21`; 1 row; 0 rows `total:21`; 422 |
| TC-F11-03 | 03 | API + E2E | respondent with no responses | GET + open `/responses` | 200 empty `total:0`; UI shows "You have not answered any survey yet" |
| TC-F11-04 | 04 | API | r1's response id as r2 / as owner / no session | `GET /api/responses/{id}` | 403 / 403 / 401; bodies without answers |
| TC-F11-05 | 05 | API/DB | response to a survey later closed | list own responses | row present with title |
| TC-F11-06 | 06 | API | `?respondentId=<other>` and body field `respondentId` | list | ignored; only session-owned rows |
| TC-F11-07 | 07 | API/DB | list before and after one submission | GET | empty, then exactly 1 row newest first |
| TC-F11-08 | 08 | API | owner session | `GET /api/responses` | 403 `FORBIDDEN`, no response data |
| TC-F11-09 | 09 | E2E | 0 / 1 / 21 responses; one call intercepted → 500 | open `/responses`, paginate, Retry | empty state; single row; paginated list; loading; error + Retry; no h-scroll at 375 px |
| TC-F11-10 | 01, 06 | Unit | history projection function over rows | evaluate | newest-first ordering; own rows only; field subset exact |
| TC-F11-11 | 04, 08 | API | owner list call; other respondent detail; 403 body key scan | GET | 403/403; no answer payload in any denied body |

## 6. Consistency check

**Rule A — every AC maps to ≥ 1 TC; Rule B — every TC maps to ≥ 1 valid AC (IDs exist in `feature-specs.md`; for the PR #81 regression tests, Sprint 1 AC IDs from `../sprint-1/feature-specs.md` are valid); Rule C — counts match §2.**

| AC | Planned TC(s) |
|---|---|
| AC-F01-02 | TC-INT-10, TC-INT-12 |
| AC-F01-04 | TC-INT-11, TC-INT-13 |
| AC-F01-06 | TC-INT-12 |
| AC-F01-07 | TC-INT-13 |
| AC-F06-01 | TC-F06-01, TC-F06-02, TC-F06-12 |
| AC-F06-02 | TC-F06-03, TC-F06-11 |
| AC-F06-03 | TC-F06-03 |
| AC-F06-04 | TC-F06-04 |
| AC-F06-05 | TC-F06-05 |
| AC-F06-06 | TC-F06-06 |
| AC-F06-07 | TC-F06-07, TC-F06-11 |
| AC-F06-08 | TC-F06-02, TC-F06-08 |
| AC-F06-09 | TC-F06-09 |
| AC-F06-10 | TC-F06-10 |
| AC-F07-01 | TC-F07-01, TC-F07-17 |
| AC-F07-02 | TC-F07-02, TC-F07-17 |
| AC-F07-03 | TC-F07-03, TC-F07-13, TC-F07-17 |
| AC-F07-04 | TC-F07-04 |
| AC-F07-05 | TC-F07-05, TC-F07-13 |
| AC-F07-06 | TC-F07-06, TC-F07-14, TC-F07-15 |
| AC-F07-07 | TC-F07-07 |
| AC-F07-08 | TC-F07-08 |
| AC-F07-09 | TC-F07-09, TC-F07-16 |
| AC-F07-10 | TC-F07-10, TC-F07-16 |
| AC-F07-11 | TC-F07-11 |
| AC-F07-12 | TC-F07-12 |
| AC-F08-01 | TC-F08-01, TC-F08-10, TC-F08-12, TC-F08-13 |
| AC-F08-02 | TC-F08-02, TC-F08-10, TC-F08-11 |
| AC-F08-03 | TC-F08-03 |
| AC-F08-04 | TC-F08-04 |
| AC-F08-05 | TC-F08-05, TC-F08-11 |
| AC-F08-06 | TC-F08-06 |
| AC-F08-07 | TC-F08-07 |
| AC-F08-08 | TC-F08-08 |
| AC-F08-09 | TC-F08-09 |
| AC-F09-01 | TC-F09-01, TC-F09-16 |
| AC-F09-02 | TC-F09-02, TC-F09-11, TC-F09-15, TC-F09-16 |
| AC-F09-03 | TC-F09-03, TC-F09-11 |
| AC-F09-04 | TC-F09-04, TC-F09-10 |
| AC-F09-05 | TC-F09-05, TC-F09-10 |
| AC-F09-06 | TC-F09-06 |
| AC-F09-07 | TC-F09-07 |
| AC-F09-08 | TC-F09-08 |
| AC-F09-09 | TC-F09-09, TC-F09-12, TC-F09-13, TC-F09-14 |
| AC-F10-01 | TC-F10-01, TC-F10-11, TC-F10-17 |
| AC-F10-02 | TC-F10-02 |
| AC-F10-03 | TC-F10-03, TC-F10-12, TC-F10-15 |
| AC-F10-04 | TC-F10-04, TC-F10-11, TC-F10-15 |
| AC-F10-05 | TC-F10-05, TC-F10-13, TC-F10-14 |
| AC-F10-06 | TC-F10-06, TC-F10-15 |
| AC-F10-07 | TC-F10-07 |
| AC-F10-08 | TC-F10-08, TC-F10-13 |
| AC-F10-09 | TC-F10-09 |
| AC-F10-10 | TC-F10-10, TC-F10-16 |
| AC-F11-01 | TC-F11-01, TC-F11-10 |
| AC-F11-02 | TC-F11-02 |
| AC-F11-03 | TC-F11-03 |
| AC-F11-04 | TC-F11-04, TC-F11-11 |
| AC-F11-05 | TC-F11-05 |
| AC-F11-06 | TC-F11-06, TC-F11-10 |
| AC-F11-07 | TC-F11-07 |
| AC-F11-08 | TC-F11-08, TC-F11-11 |
| AC-F11-09 | TC-F11-09 |

Counts per feature (AC / TC) and coverage:

| Feature | AC | TC | AC covered by ≥1 TC | TC bound to valid AC | Gaps |
|---|---|---|---|---|---|
| F-06 | 10 | 12 | 10/10 | 12/12 | none |
| F-07 | 12 | 17 | 12/12 | 17/17 | none |
| F-08 | 9 | 13 | 9/9 | 13/13 | none |
| F-09 | 9 | 16 | 9/9 | 16/16 | none |
| F-10 | 10 | 17 | 10/10 | 17/17 | none |
| F-11 | 9 | 11 | 9/9 | 11/11 | none |
| System | – | 21 | – | 21/21 (prior TC-INT-08..13, TC-E2E-06/07, TC-MAN-03 mappings retained; TC-INT-14 → AC-F01-04, AC-F03-05, AC-F04-09, AC-F06-04/05, AC-F07-01/03, AC-F08-04, AC-F09-04/05/08, AC-F10-05, AC-F11-01/04/08; TC-INT-15 → AC-F06-01, AC-F07-01/02/03/05/09, AC-F08-01/05/06/07, AC-F09-02/04/05/09, AC-F10-01/03, AC-F11-01/05/07; TC-INT-16 → AC-F03-01/02, AC-F04-04, AC-F06-01/02/11, AC-F08-02/05; TC-INT-17 → AC-F01-05/12/13/14/15/19, AC-F06-05, AC-F09-08, AC-F10-05, AC-F11-04/08; TC-INT-18 → AC-F01-09, AC-F06-09, AC-F09-08, AC-F10-05, AC-F11-04; TC-INT-19 → AC-F03-01/02, AC-F06-01/02; TC-INT-20 → AC-F03-01/02, AC-F06-01/02; TC-E2E-08 → AC-F06-10, AC-F08-09, AC-F09-09; TC-E2E-09 → AC-F07-12, AC-F11-01/09; TC-E2E-10 → AC-F10-03/10; TC-E2E-11 → AC-F09-04/09; TC-E2E-12 → Sprint 1 AC-F02-09) | none (CHG-06 confirmed; `TC-E2E-12` implemented in `e2e/f02.spec.js` and passing) |
| **Total** | **59** | **107** | **59/59** | **107/107** | **none** |

The four AC-F01 rows above are Sprint 1 ACs (in `../sprint-1/feature-specs.md`) covered by the PR #81 regression tests; AC-F02-09 for TC-E2E-12 is also a Sprint 1 AC. These Sprint 1 ACs are not counted in the 59 Sprint 2 ACs.

Gaps/status: CHG-06 is confirmed (PR #94 review, 2026-12-13) and `e2e/f02.spec.js` (`TC-F02-13` / `TC-E2E-12`) is implemented (commit `5319f99`) and passing in CI Run `49074172745`. No feature AC gap remains: every TC is mapped to an existing Sprint 2 AC or Sprint 1 AC (`AC-F01-*`, `AC-F02-09`), and all listed AC IDs are valid. The AC↔TC table above is the authoritative mapping.

## 7. Execution and evidence rules

Unchanged from Sprint 1 (`../sprint-1/tests.md` §4): run the full suite on the release commit and save counts; never disable/weaken tests; TDD evidence = failing commit + output → passing commit + output; inspect assertions yourself; manual checks supplement only; no secrets in screenshots/logs/PDF/Git.

## 8. Known limitations (Sprint 2 initial)

Eligibility cap of 200 ids (D-13, confirmed); no eligibility import/CSV; raw viewer has no filtering/sorting beyond newest-first paging (F-14 territory); no CSV export (F-13); free_text answers are not analysed (F-14); client 401 mid-session redirect gap from Lab 7 remains open (CHG-03 §11). Login may reveal which emails exist: `bcrypt.compare` runs only when a user record is found, so unknown emails fail slightly faster (pre-existing since Sprint 1, out of scope for Sprint 2). Development databases that used the removed guest preview may still contain a `user guest@example.test` row and old guest sessions; reset them if encountered.

### Known limitations / follow-up: concurrent-delete status mismatch

If a survey is deleted after the route's initial ownership check but before its conditional write, these operations can report a state conflict even though the survey no longer exists:

| Endpoint | Current outcome when the survey is gone at the conditional write | Desired outcome |
|---|---|---|
| `PUT /api/owner/surveys/{id}` | `409 INVALID_STATE_TRANSITION` | `404 NOT_FOUND` |
| `POST /api/owner/surveys/{id}/close` | `409 INVALID_STATE_TRANSITION` | `404 NOT_FOUND` when missing; retain 409 when the survey still exists in a non-published state |

Risk: **low** — the conditional write makes no change; this is only an incorrect status code, with no data corruption.

The related `DELETE /api/owner/surveys/{id}` and `PUT /api/owner/surveys/{id}/eligibility` paths re-check for a missing survey and return 404. `POST /api/owner/surveys/{id}/duplicate` returns 404 when its transactional source lookup finds the survey missing; a delete after that read is outside this status-only follow-up.

Disposition: tracked in Issue #91 (`[S3] F-15 Hardening + system regression`), target: Sprint 3 hardening (F-15)

### F-12 supersession note (2026-12-13)

CHG-13 supersedes four F-12-affected Sprint 2 expectations while retaining their historical test rows:

| Test | Superseded expectation | F-12 expectation | Unchanged |
|---|---|---|---|
| TC-F07-11 | Create-time `mode: "anonymous"` is ignored and stored as `identified` | Mode is honored and stored as `anonymous` | Client-supplied status remains ignored; new survey remains draft. |
| TC-F10-08 | Anonymous mode returns 409 with no rows | Published/closed anonymous viewer returns 200 with answer-only rows | No identity, participation time, submitted time, or response ID is exposed; draft remains 409. |
| TC-F10-13 | Simulated anonymous mode returns 409 | Simulated anonymous mode returns the answer-only viewer result | Non-numeric/other-owner 404 behavior and no-identity assertion remain. |
| TC-F10-11 | Anonymous mode is denied by the viewer policy | Anonymous mode is allowed for the owning Owner on published/closed surveys | Draft and unsupported-mode denial remain; owner and role restrictions remain. |

## 9. Revision history

| Version | Date | Change | Reason |
|---|---|---|---|
| v0.1 | 2026-12-09 | Initial Sprint 2 test specification: 59 AC / 76 TC, system tests TC-INT-08..09, TC-E2E-06..07, TC-MAN-03, Consistency check | Issue #74 |
| v0.2 | 2026-12-11 | Added TC-F06-12 (PUT ignores client-sent owner/status/role), TC-F07-14/15 (empty and foreign multi_select selections), TC-F07-16 (aggregate unit), TC-F07-17 (migration 006 on Sprint 1 data): 59 AC / 81 TC, counts and consistency check updated | Issue #81 |
| v0.3 | 2026-12-11 | Registered PR #81 guest-removal regression tests as TC-INT-10..13 bound to Sprint 1 AC-F01-02/04/06/07 (formerly ad-hoc TC-PR81-01..04): 59 AC / 85 TC, counts and consistency check updated; known-limitations notes added | PR #81 review round 2 |
| v0.4 | 2026-12-11 | Recorded F-08's changed expected result for Sprint 1 TC-F03-04: `published→closed` is now allowed; other transitions remain unchanged | CHG-05, issue #76 |
| v0.5 | 2026-12-11 | Registered TC-F09-15 (owner-detail contract) and TC-F08-13/TC-F09-16 (migrations 007/008 on older data); updated AC mappings and counts to 59 AC / 91 TC | Issue #76 review |
| v0.6 | 2026-12-12 | Corrected TC-F10-08 to simulate unsupported mode at the Prisma read boundary; direct insertion conflicts with the database `CHECK (mode='identified')` constraint | CHG-07, issue #77 |
| v0.7 | 2026-12-12 | Added TC-F10-14..17 for numeric unknown IDs, closed multi-page F-05 consistency, UI/API total equality and client timestamp formatting; updated AC mappings and planned counts to 59 AC / 95 TC | PR #84 review audit |
| v0.8 | 2026-12-13 | Added Issue #78 system-test contract TC-INT-14..18 and TC-E2E-08..12; documented Sprint 1 regression suites, TO CONFIRM gaps, traceability and planned counts of 59 AC / 105 TC | Issue #78 |
| v0.9 | 2026-12-13 | Closed Issue #78 contract gaps: aligned respondents-list permission with SDS while retaining CHG-06 pending status; specified TC-E2E-12 path/title, Lab 7 DB timestamp setup, and allowed publish/edit/delete race outcomes | Issue #78 follow-up |
| v0.10 | 2026-12-13 | Added TC-INT-19 for the concurrent publish/edit regression and updated system/total planned counts to 20 system tests and 106 total tests | Issue #78 |
| v0.11 | 2026-12-13 | Added TC-INT-20 for publish/delete race handling and updated system/total planned counts to 21 system tests and 107 total tests | Issue #78 follow-up |
| v0.12 | 2026-12-13 | Corrected TC-F06-11 publish/delete race outcomes: a delete winner means the publish loser returns 404, not 409 | CHG-11, found by TC-INT-16 in Issue #78 |
| v0.13 | 2026-12-13 | Registered the concurrent-delete status mismatch for survey edit and close, including current/desired outcomes and Sprint 3 follow-up | PR #78 review evidence |
| v0.14 | 2026-12-13 | Replaced the follow-up issue placeholder with `Issue #<N>` for the concurrent-delete race limitation | PR #78 review follow-up |
| v0.15 | 2026-12-13 | Recorded Sprint 2 execution summary (266/266 automated tests passing in CI Run `49074172745` on `sprint2-staging` @ `3036777`), linked concurrent-delete follow-up to Issue #91, and cross-referenced `release-evidence.md` | Issue #79 (S2-06 release) |
| v0.16 | 2026-12-13 | Addressed PR #94 review findings: marked `TC-E2E-12` (`e2e/f02.spec.js`, commit `5319f99`) as implemented/passing, confirmed CHG-06, and corrected migration list to 7 migrations (`001, 002, 004–008`) | PR #94 review |
| v0.17 | 2026-12-13 | Addressed PR #94 re-review: updated §2 counts to 21/107, updated §3 Issue #78 status from Planned to Executed — Pass, and checked off §4 Definition of Done with evidence references | PR #94 re-review |
| v0.18 | 2026-12-13 | Recorded F-12 supersession notes for TC-F07-11 and TC-F10-08/11/13 without rewriting Sprint 2 test history | CHG-13, Issue #88 |

## 10. Sprint 2 execution summary (`v0.2.0-sprint2`)

- **Verified staging commit:** `3036777` (`sprint2-staging`, PR #86 merged) · **CI Run:** `49074172745` (completed `success`, 2026-12-13T05:57Z)
- **Unit (`npm run test:unit`):** 13 files — **45 passed / 0 failed / 0 skipped** (`565ms`)
- **API & Integration (`npm run test:api`):** 27 files — **178 passed / 0 failed / 0 skipped** (`58.95s`)
- **Browser E2E (`npx playwright test`):** **43 passed / 0 failed / 0 skipped** (`40.2s`, including `TC-F02-13` / `TC-E2E-12` in `e2e/f02.spec.js`)
- **Total automated suite:** **266 passed / 0 failed / 0 skipped** (all 7 migrations `001, 002, 004–008` applied cleanly; Docker image built cleanly)
- **Disclosed open items:** Concurrent-delete 409-vs-404 status mismatch on survey edit/close is tracked in Issue #91 (`[S3] F-15 Hardening`); Lab 7 client mid-session 401 redirect (TD-02) is also deferred to Issue #91. Full release, deploy, smoke, and continuity records are in `docs/sprints/sprint-2/release-evidence.md`.
