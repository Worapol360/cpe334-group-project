# Sprint 3 – Tests (STS), Definition of Done, Consistency Check and Evidence Log

| Item | Value |
|---|---|
| Sprint | 3 (F-12 … F-15) |
| Version | v0.4 |
| Date | 2026-12-13 |
| Status | **Draft** |
| Authors | Student A (Worapol360), Student B (aranedlek) |
| Related | `feature-specs.md`, `api-spec.md`, `ui-spec.md` (this folder); `../sprint-1/tests.md`, `../sprint-2/tests.md` |

AC ranges continue from Sprint 2: F-12 `AC-F12-01..11`; F-13 `AC-F13-01..12`; F-14 `AC-F14-01..13`; F-15 `AC-F15-01..13`. Feature test ranges are `TC-F12-01..12`, `TC-F13-01..12`, `TC-F14-01..13`, and `TC-F15-01..14`. Existing system-test ranges are through `TC-INT-20`, `TC-E2E-12`, and `TC-MAN-03`; no new global ID is assigned here.

## 1. Conventions

| Item | Rule |
|---|---|
| IDs | AC: `AC-Fxx-nn`; feature tests: `TC-Fxx-nn`; existing system/E2E/manual sequences are not reused. |
| Levels | Unit (no DB/HTTP); API/DB integration (real API + separate test DB); E2E (browser→API→DB); Manual (supplement only). |
| Database | Use the separate test database only; reset fixtures between test cases. Do not read `.env`, request secrets, or run a DB-backed suite for this docs-only contract task. |
| Error format | `{error:{code,message,fields[]?}}`; status policy 401/403/404/409/422. |
| Time | Assert application-created `new Date()` values and UTC serialization; never use database `CURRENT_TIMESTAMP` for new feature timestamps. |
| Evidence | Record test name/file, command, pass/fail/skip counts, and tested commit when implementation is performed. |

## 2. Counts (planned)

| Feature | AC | Tests |
|---|---:|---:|
| F-12 | 11 | 12 |
| F-13 | 12 | 12 |
| F-14 | 13 | 13 |
| F-15 | 13 | 14 |
| **Total** | **49** | **51** |

These are planned counts, not executed results.

## 3. Definition of Done (Sprint 3 contract scope)

- [ ] All four Sprint 3 contract documents are reviewed and any `TO CONFIRM` items are resolved or explicitly accepted.
- [ ] Every acceptance criterion maps to at least one test in §§4–7 and every test maps to an existing acceptance criterion.
- [ ] Implementation verifies anonymous schema/query separation, concurrency, transaction rollback, and all CSV format/security requirements.
- [ ] Existing Sprint 1, Sprint 2, and Lab 7 regression tests listed in `feature-specs.md` remain passing.
- [ ] Test outputs and review evidence are recorded after implementation; planned tests are not represented as executed.
- [ ] No secrets are read, requested, added, or committed.

## 4. F-12 test specification (STS)

| Test | AC | Level | Preconditions | Input / action | Expected |
|---|---|---|---|---|---|
| TC-F12-01 | 01 | API/DB | Owner session; valid survey definition | Create with mode omitted and create with `identified` | Both 201; persisted mode is `identified`; response shape matches Sprint 2. |
| TC-F12-02 | 02 | API/DB | Owner session; valid draft definition | Create anonymous; create with invalid mode | 201 anonymous; invalid mode 422 `VALIDATION_ERROR` with `fields[]`; no invalid survey persisted. |
| TC-F12-03 | 03 | API/DB | Owned anonymous draft and published survey | Change draft mode, publish, PATCH published survey | Draft change succeeds; published PATCH returns 409 `INVALID_STATE_TRANSITION`; persisted mode unchanged. |
| TC-F12-04 | 04 | API/DB | Eligible Respondent; published anonymous survey with all question types | Submit valid answers; query participation and anonymous tables | Success; one participation and complete anonymous answer set; no response ID in success; no respondent/participation key or timestamp on answers. |
| TC-F12-05 | 05 | API/DB | Existing participation; then a second Respondent session submits concurrently as same account | Repeat and race identical submission requests | One participation/answer set; duplicate attempts return 409 `DUPLICATE_RESPONSE`; no duplicate or partial rows. |
| TC-F12-06 | 06 | API | Owned and other-owner surveys; sessions for anonymous, respondent and owner | Call mode update, submission, F-10, F-11 list with each actor and unknown IDs | Exact matrix: anonymous 401, role mismatch 403, other Owner/unknown 404; no private data in denied bodies. |
| TC-F12-07 | 07 | API/DB | Published anonymous survey with required questions | Submit missing, extra, invalid-option and out-of-range answers | Each returns 422 with `fields[]`; participation, response, answer and answer-option tables unchanged. |
| TC-F12-08 | 08 | API/DB | Respondent with identified and anonymous history rows | GET history; GET anonymous detail as participant; scan body | History identifies anonymous participation by title/date only; no answer or response ID; detail 404 `NOT_FOUND`. |
| TC-F12-09 | 09 | API/DB | Anonymous published/closed survey with known answers; draft survey | GET F-05, F-10 and draft F-10 | Summary count matches DB; viewer includes answers and omits identity/time/id; draft 409. |
| TC-F12-10 | 10 | API/DB schema/query | Migrated schema and anonymous answer fixture | Inspect schema metadata and execute captured anonymous projection/query; recursively scan table/query projection | No respondent/participation column, FK, shared identifier, or join path in anonymous answer tables/query; identified schema path still supports its existing user relation. |
| TC-F12-11 | 11 | API/DB | Application clock fixed to UTC instant; DB connection/session timezone set differently; transaction failure injector | Persist participation, read UTC date, inject failure after participation and answer insert | UTC date is independent of DB timezone; timestamps originate from application `new Date()`; failure rolls back every related row. |
| TC-F12-12 | 04, 05 | API/DB | Five concurrent valid submissions from one Respondent to one anonymous survey | Submit simultaneously | Exactly one accepted submission and one participation; remaining requests are 409 `DUPLICATE_RESPONSE`; no identity in anonymous tables. |

## 5. F-13 test specification (STS)

| Test | AC | Level | Preconditions | Input / action | Expected |
|---|---|---|---|---|---|
| TC-F13-01 | 01 | API/DB | Identified published survey; responses across question types | GET export; inspect raw bytes and parse CSV | 200; UTF-8 BOM, CRLF, four identity columns then ordered question columns; data equals identified DB answers. |
| TC-F13-02 | 02 | API/DB | Anonymous published survey with participation and answers | GET export; scan headers and all cells | No identity, participation, timestamp, or respondent-linked field; answers only; CSV uses anonymous tables with no user/participation join. |
| TC-F13-03 | 03 | API/DB | Published and closed surveys with zero responses | GET export | Each body has one complete header row, zero data rows, valid BOM and CRLF. |
| TC-F13-04 | 04 | API/DB | Answers contain Thai text, comma, quotes, CR/LF and multi-select values | Export and decode using UTF-8 CSV parser | Thai text is preserved; RFC 4180 escaping is valid; multi-select uses `; ` in option order. |
| TC-F13-05 | 05 | API/DB | Header and value fixtures beginning with formula prefixes, with and without leading spaces/tabs | Export and inspect parsed logical cells | Prefix apostrophe is applied to matching cells before CSV quoting; values not matching remain unchanged. |
| TC-F13-06 | 06 | API/DB | Quiescent survey with known DB responses and summary | Export; query DB count/answer values; GET F-05 | CSV row count equals DB count and F-05 `responseCount`; all values reconcile to stored answers and summary distributions. |
| TC-F13-07 | 07 | API | Owning/other Owner, Respondent, anonymous sessions; owned, other-owned and unknown IDs | GET export as each actor | Owner success; other Owner/unknown 404; Respondent 403; anonymous 401; errors contain no CSV or private data. |
| TC-F13-08 | 08 | API/DB | Owned draft, published and closed surveys; unknown/non-numeric/other-owner IDs | GET export for each | Draft 409 `INVALID_STATE_TRANSITION`; published/closed 200; unknown/non-numeric/other owner 404. |
| TC-F13-09 | 09 | Unit | CSV encoder and formula-protection helper | Encode cells with comma, quote, CR/LF and formulas after spaces/tabs; parse output | RFC parser recovers exact cells except required leading safety apostrophe; no injected columns or records. |
| TC-F13-10 | 10 | API/DB | One response per question type, including multiple multi-select options | Export and count logical CSV records/columns | Exactly one row per response; all four types use correct cell representation; multi-select does not multiply rows. |
| TC-F13-11 | 11 | API/DB | Application clock and DB timezone differ; identified response timestamp and anonymous participation date available | Persist via application clock and export/read values | Identified timestamp is ISO UTC; participation UTC date stable across timezone settings; no `CURRENT_TIMESTAMP` write. |
| TC-F13-12 | 12 | API | Owned published survey; no query parameters are supported | GET export with `?page=0` | 422 `VALIDATION_ERROR` with `fields[]`; no CSV content is returned. |

## 6. F-14 test specification (STS)

| Test | AC | Level | Preconditions | Input / action | Expected |
|---|---|---|---|---|---|
| TC-F14-01 | 01 | API/DB | Published identified survey with known answers | GET analysis without filters; compare F-05 | F-05 calculation, response count and privacy match for the same fixture. |
| TC-F14-02 | 02 | API/DB | Identified responses at UTC date boundaries; DB timezone different | Query inclusive date range | Include both edge days, exclude outside records; results invariant under DB timezone. |
| TC-F14-03 | 03 | API/DB | Survey with single_choice, multi_select, rating and free_text | Apply each supported filter type | Correct matching responses; multi-select any-value rule; free_text not filterable; no raw rows. |
| TC-F14-04 | 04 | API/DB | Known two-question and date fixture, including multi-select | Apply combined filters; inspect responseCount and percentages | AND across questions, OR within values; filtered denominator; multi-select percentages may exceed 100%. |
| TC-F14-05 | 05 | API | Owned published survey | Send malformed/reversed dates, bad JSON, invalid/duplicate/foreign values, >20 filters | Each invalid input returns 422 with `fields[]`; no aggregate payload. |
| TC-F14-06 | 06 | API | Survey owned by owner1 | Call with no session, Respondent, owner1 and owner2 | 401 / 403 / 200 / 404; denied bodies contain no summary counts. |
| TC-F14-07 | 07 | API | Owned draft, published and closed surveys; unknown and owner2 survey | Call analysis on each | Draft 409; published/closed 200; unknown/other Owner 404. |
| TC-F14-08 | 08 | API/DB | Anonymous result fixtures with 0, 1 and 4 matches | Query unfiltered and stacked filters | HTTP 200 suppression body only; no count, per-option numbers, raw rows or precise time. |
| TC-F14-09 | 09 | API/DB | Anonymous fixture with exactly 5 matches; identified fixture with fewer than 5 | Query each | Anonymous summary visible at 5; identified summary is not threshold-suppressed. |
| TC-F14-10 | 10 | API | Anonymous published survey | Supply `from`, `to`, then both | 422 `VALIDATION_ERROR` with `fields[]`; no query joins participation to answers. |
| TC-F14-11 | 11 | API | Survey has identity-bearing and free-text data | Query analysis; recursive response-key scan | No response rows, free text, identities, participation keys, session or credential data. |
| TC-F14-12 | 12 | E2E | Owner analysis screen, supported filters, compare fixtures; intercept success/empty/500 | Load, filter, compare, clear, retry at 375 px | Loading, empty, error+Retry and success states; separate comparisons; suppressed panel shows no count; no horizontal overflow. |
| TC-F14-13 | 13 | Performance (API/DB) | Local fixture of exactly 500 responses × 10 questions; warmed test environment | Warm up 10 calls; time 100 unfiltered analysis calls; compute nearest-rank p95, excluding fixture setup | p95 < 2,000 ms on local environment, as required by NFR-11. |

## 7. F-15 test specification (STS)

| Test | AC | Level | Preconditions | Input / action | Expected |
|---|---|---|---|---|---|
| TC-F15-01 | 01 | API/DB | Config defaults; isolated account+IP pair | Send five invalid logins sequentially and concurrently, then another; inspect `Retry-After`; advance to expiry boundary | At most five credential failures pass in the rolling window; later serialized attempts return 429 `RATE_LIMITED`; integer retry seconds; attempt allowed when oldest failure expires. |
| TC-F15-02 | 02 | API/DB | One limited pair and one clean pair | Successfully log in for limited pair; login normally for clean pair | Success clears only the matching pair; normal logins before threshold are unaffected. |
| TC-F15-03 | 03 | API | Existing and unknown emails, same IP | Submit wrong password for each and compare 401/429 bodies | Same generic 401 body; failures counted by account+IP; no account existence difference. |
| TC-F15-04 | 04 | API/DB | Existing state-changing route with valid and invalid Origin/Referer | Send allowed origin, disallowed origin, and disallowed Referer | Allowed proceeds; mismatches return 403 standard envelope before any business write. |
| TC-F15-05 | 05 | API + E2E | Request contexts with allowed Origin/Referer, no Origin for non-browser, and missing browser Origin with Fetch Metadata | Mutate via API and run existing browser journey | Allowed cases proceed; browser-like missing Origin is 403; absent all browser metadata is allowed; E2E configured origin remains usable. |
| TC-F15-06 | 06 | API/DB | F-03 owner draft; deterministic delete/publish/state race fixtures | Force publish conditional update to affect zero rows for missing, foreign, and published rows | 404 missing; 403 other Owner; 409 wrong state; no success-shaped response. |
| TC-F15-07 | 07 | API/DB | F-06 owner draft and other-owner draft | Force PUT edit conditional miss for deleted, foreign and published survey | 404 missing/other Owner; 409 existing non-draft; no partial definition replacement. |
| TC-F15-08 | 08 | API/DB | F-08 published survey and ownership/state fixtures | Force close conditional miss for deleted, foreign and draft/closed survey | 404 missing/other Owner; 409 existing wrong state; success only when close transition commits. |
| TC-F15-09 | 09 | API/DB | F-06 owned draft | Force DELETE conditional miss for missing, foreign and published survey | 404 missing/other Owner; 409 existing non-draft; no incorrect 204. |
| TC-F15-10 | 10 | API/DB | F-06 owned draft and deletion/publication race fixtures | Force duplicate source lookup/conditional miss | 404 missing/other Owner; 409 existing non-draft; no copy created on failure. |
| TC-F15-11 | 11 | API/DB | F-09 selected-eligibility draft and ownership/state fixtures | Force eligibility PUT conditional miss for deleted, foreign and published survey | 404 missing/other Owner; 409 existing non-draft; prior eligibility remains atomic. |
| TC-F15-12 | 12 | API/DB | Two Owners, Respondent, anonymous caller; fixtures for every Sprint 3 endpoint | Run endpoint × caller matrix below | Every status matches the matrix; denied response contains no feature data. |
| TC-F15-13 | 13 | API | Rate-limited login, Origin rejection, race 4xx/5xx and injected handler error | Recursively inspect error bodies and compare business rows before/after | Standard safe envelope, `Retry-After` on 429, no stack/SQL/path/secret/data leak; rejection causes no business write. |
| TC-F15-14 | 02, 05 | E2E | Existing login and state-changing browser journeys using configured origins | Log in successfully, submit an allowed mutation, then exercise a blocked-origin request | Normal UI flows work; blocked request gets safe error; no lockout/recovery/pagination UI is added. |

#### TC-F15-12 endpoint × caller matrix

| Endpoint | Anonymous | Respondent | Owner (own) | Owner (other) |
|---|---|---|---|---|
| `POST /api/auth/login` | 200 valid / 401 invalid / 429 limited | same | same | same |
| `POST /api/owner/surveys` | 401 | 403 | 201 | n/a |
| `PATCH /api/owner/surveys/{id}/mode` | 401 | 403 | 200 draft / 409 other state | 404 |
| `POST /api/surveys/{id}/responses` | 401 | 201 valid / 404 ineligible / 409 duplicate or closed | 403 | 403 |
| `GET /api/owner/surveys/{id}/responses` | 401 | 403 | 200 published/closed / 409 draft | 404 |
| `GET /api/responses` | 401 | 200 own list | 403 | 403 |
| `GET /api/responses/{id}` | 401 | 200 own identified / 403 another Respondent / 404 anonymous | 403 | 403 |
| `GET /api/owner/surveys/{id}/export.csv` | 401 | 403 | 200 published/closed / 409 draft | 404 |
| `GET /api/owner/surveys/{id}/analysis` | 401 | 403 | 200 published/closed / 409 draft | 404 |

The mutation Origin gate is checked before the endpoint matrix; an invalid browser Origin/Referer returns 403 before authentication/business handling. Owner create has no “other survey” scope. Existing F-03/F-06/F-08/F-09 mutation ownership cases are covered by TC-F15-06..11.

## 8. F-12/F-13 consistency check

**Rule A:** each AC maps to at least one TC. **Rule B:** every TC maps to an AC defined in `feature-specs.md`. **Rule C:** ranges and counts match §2.

| AC | Planned TC(s) |
|---|---|
| AC-F12-01 | TC-F12-01 |
| AC-F12-02 | TC-F12-02 |
| AC-F12-03 | TC-F12-03 |
| AC-F12-04 | TC-F12-04, TC-F12-12 |
| AC-F12-05 | TC-F12-05, TC-F12-12 |
| AC-F12-06 | TC-F12-06 |
| AC-F12-07 | TC-F12-07 |
| AC-F12-08 | TC-F12-08 |
| AC-F12-09 | TC-F12-09 |
| AC-F12-10 | TC-F12-10 |
| AC-F12-11 | TC-F12-11 |
| AC-F13-01 | TC-F13-01 |
| AC-F13-02 | TC-F13-02 |
| AC-F13-03 | TC-F13-03 |
| AC-F13-04 | TC-F13-04 |
| AC-F13-05 | TC-F13-05, TC-F13-09 |
| AC-F13-06 | TC-F13-06 |
| AC-F13-07 | TC-F13-07 |
| AC-F13-08 | TC-F13-08 |
| AC-F13-09 | TC-F13-09 |
| AC-F13-10 | TC-F13-10 |
| AC-F13-11 | TC-F13-11 |
| AC-F13-12 | TC-F13-12 |

Counts: F-12 = 11 AC / 12 tests; F-13 = 12 AC / 12 tests; total = 23 AC / 24 tests. All tests are planned, not run.

## 9. Unchanged Sprint 1–2 and Lab 7 regression protection

| Existing behavior | Protecting tests |
|---|---|
| Identified submit, duplicate prevention, response detail and atomic persistence | TC-F04-01..17; TC-INT-05/16 |
| F-05 aggregate-only response count/privacy | TC-F05-01..22; TC-INT-07 |
| F-10 identified raw response fields and permissions | TC-F10-01..07, TC-F10-11..17 |
| F-11 identified history and own-detail authorization | TC-F11-01..11 |
| Survey role/ownership guards and safe errors | TC-INT-14/18 |
| Lab 7 idle + absolute session expiry/renewal | TC-F01-16..23; TC-INT-17 |
| Session timestamps, login rate limiting and CSRF scope | Existing CHG-03/Lab 7 evidence; confirm with Lab 7 owner before adding or changing tests. |

F-12 tests TC-F12-10/11 and F-13 tests TC-F13-02/06/09/11 add new privacy, consistency, format and timezone coverage; they do not replace the listed regressions.

## 10. Open confirmations

| Item | Status |
|---|---|
| CHG-06 respondents-list decision from Sprint 2 | **TO CONFIRM**; marked pending in `../../traceability.md`, not required by these features. |
| Review and acceptance of D-26..D-39, including separate anonymous tables and F-10/F-11 projections | **TO CONFIRM** with feature reviewers before implementation. |
| Review and acceptance of D-40..D-48, including UTC/filter semantics, threshold behavior, Origin policy, rate limiting, race status mapping and bounded scope | **TO CONFIRM** with feature reviewers before implementation. |
| Lab 7 owner confirmation of current session environment-variable names/policy and F-15 login-rate-limit/Origin/CSRF scope | **TO CONFIRM**; no secret values requested or read. |
| Deployment confirmation that each browser/E2E origin is listed in `CORS_ALLOWED_ORIGINS` and the two rate-limit environment defaults are acceptable | **TO CONFIRM** before implementation/deployment. |
| Any additional AC/TC/CHG numbering assigned after the observed Sprint 2 files | **TO CONFIRM** at review; this draft continues from F-11 AC-09, F-11 TC-11, highest seen global TC-INT-20 / TC-E2E-12 / TC-MAN-03, and CHG-11. |

## 11. Execution and evidence log

F-13 is recorded from an executed run; F-12, F-14 and F-15 results remain unrecorded here. Do not use production credentials or run DB-backed suites without an approved test environment.

| Test | Result | Commit / evidence |
|---|---|---|
| Planned TC-F12-01..12 | Not run (contract draft) | |
| TC-F13-01..12 | Executed — Pass | Commit `72030d3`, `npm test` (unit 48/0/0, API+integration 202/0/0, E2E 49/0/0), 2026-12-13 |
| Planned TC-F14-01..13 | Not run (contract draft) | |
| Planned TC-F15-01..14 | Not run (contract draft) | |

## 12. Superseded test expectations (CHG-13, 2026-12-13)

F-12 widens `mode` from identified-only to identified/anonymous. The following legacy expectations are superseded; the Sprint 1/2 test history remains unchanged:

| Test | Old expectation | F-12 expectation | What stays unchanged |
|---|---|---|---|
| TC-F02-11 | Create with client-sent anonymous mode stores `identified` | Create honors and stores `anonymous` | Owner and role still come from the session; client-sent status is ignored and the created survey is draft. |
| TC-F07-11 | Create with anonymous mode stores `identified` | Create honors and stores `anonymous` | Client-sent status is ignored and the created survey is draft; owner comes from the session. |
| TC-F10-08 | Anonymous-mode raw viewer returns 409 | Published anonymous raw viewer returns 200 answer-only rows | No identity, participation time, submitted time, or response ID is exposed; draft remains 409. |
| TC-F10-13 | Simulated anonymous mode returns 409 | Simulated anonymous mode returns answer-only viewer output | Non-numeric and other-owner 404 assertions and no-identity guarantee remain. |
| TC-F10-11 | Owner cannot view anonymous mode | Owner may view anonymous mode when published/closed | Draft, unsupported modes, other owners, and wrong roles remain denied. |

These updates implement D-26/D-27 and D-34: anonymous mode is now a supported mode, and F-10 exposes anonymous answer data only, separated from identity.

## Revision history

| Version | Date | Change | Reason |
|---|---|---|---|
| v0.1 | 2026-12-13 | Initial Sprint 3 STS for F-12/F-13; 23 AC / 24 planned tests | Issue #87 |
| v0.2 | 2026-12-13 | Added F-14/F-15 STS and full Sprint 3 consistency table; 49 AC / 51 planned tests | Issue #87 |
| v0.3 | 2026-12-13 | Recorded CHG-13 superseding the create-mode and anonymous-viewer expectations in five Sprint 1/2 tests | Issue #88 |
| v0.4 | 2026-12-13 | Recorded F-13 execution results for commit `72030d3`: `npm test` (unit 48/0/0, API+integration 202/0/0, E2E 49/0/0), TC-F13-01..12 pass | Issue #89 |

## Consistency check

**Rule A:** every AC below has at least one TC. **Rule B:** every TC listed in §§4–7 maps to an AC defined in `feature-specs.md`. **Rule C:** counts match §2. All tests are planned, not run.

| Feature | AC | Planned TC(s) |
|---|---|---|
| F-12 | AC-F12-01 | TC-F12-01 |
| F-12 | AC-F12-02 | TC-F12-02 |
| F-12 | AC-F12-03 | TC-F12-03 |
| F-12 | AC-F12-04 | TC-F12-04, TC-F12-12 |
| F-12 | AC-F12-05 | TC-F12-05, TC-F12-12 |
| F-12 | AC-F12-06 | TC-F12-06 |
| F-12 | AC-F12-07 | TC-F12-07 |
| F-12 | AC-F12-08 | TC-F12-08 |
| F-12 | AC-F12-09 | TC-F12-09 |
| F-12 | AC-F12-10 | TC-F12-10 |
| F-12 | AC-F12-11 | TC-F12-11 |
| F-13 | AC-F13-01 | TC-F13-01 |
| F-13 | AC-F13-02 | TC-F13-02 |
| F-13 | AC-F13-03 | TC-F13-03 |
| F-13 | AC-F13-04 | TC-F13-04 |
| F-13 | AC-F13-05 | TC-F13-05, TC-F13-09 |
| F-13 | AC-F13-06 | TC-F13-06 |
| F-13 | AC-F13-07 | TC-F13-07 |
| F-13 | AC-F13-08 | TC-F13-08 |
| F-13 | AC-F13-09 | TC-F13-09 |
| F-13 | AC-F13-10 | TC-F13-10 |
| F-13 | AC-F13-11 | TC-F13-11 |
| F-13 | AC-F13-12 | TC-F13-12 |
| F-14 | AC-F14-01 | TC-F14-01 |
| F-14 | AC-F14-02 | TC-F14-02 |
| F-14 | AC-F14-03 | TC-F14-03 |
| F-14 | AC-F14-04 | TC-F14-04 |
| F-14 | AC-F14-05 | TC-F14-05 |
| F-14 | AC-F14-06 | TC-F14-06 |
| F-14 | AC-F14-07 | TC-F14-07 |
| F-14 | AC-F14-08 | TC-F14-08 |
| F-14 | AC-F14-09 | TC-F14-09 |
| F-14 | AC-F14-10 | TC-F14-10 |
| F-14 | AC-F14-11 | TC-F14-11 |
| F-14 | AC-F14-12 | TC-F14-12 |
| F-14 | AC-F14-13 | TC-F14-13 |
| F-15 | AC-F15-01 | TC-F15-01 |
| F-15 | AC-F15-02 | TC-F15-02, TC-F15-14 |
| F-15 | AC-F15-03 | TC-F15-03 |
| F-15 | AC-F15-04 | TC-F15-04 |
| F-15 | AC-F15-05 | TC-F15-05, TC-F15-14 |
| F-15 | AC-F15-06 | TC-F15-06 |
| F-15 | AC-F15-07 | TC-F15-07 |
| F-15 | AC-F15-08 | TC-F15-08 |
| F-15 | AC-F15-09 | TC-F15-09 |
| F-15 | AC-F15-10 | TC-F15-10 |
| F-15 | AC-F15-11 | TC-F15-11 |
| F-15 | AC-F15-12 | TC-F15-12 |
| F-15 | AC-F15-13 | TC-F15-13 |

| Feature | AC count | TC count | Mapping |
|---|---:|---:|---|
| F-12 | 11 | 12 | Complete |
| F-13 | 12 | 12 | Complete |
| F-14 | 13 | 13 | Complete; includes NFR-11 performance measurement |
| F-15 | 13 | 14 | Complete; includes six endpoint-specific race regression TCs |
| **Total** | **49** | **51** | **Every AC and TC mapped** |
