# Sprint 2 – Tests (STS), System Tests, Definition of Done, Consistency Check and Evidence Log

| Item | Value |
|---|---|
| Sprint | 2 (F-06 … F-11) |
| Version | v0.7 |
| Date | 2026-12-12 |
| Status | **Draft** |
| Authors | Student A (Worapol360), Student B (aranedlek) |
| Related | `feature-specs.md`, `api-spec.md`, `ui-spec.md` (this folder); `../sprint-1/tests.md` (Sprint 1 STS + Product DoD; TC-F03-04 expectation updated per F-08) |

Feature-level test specifications (STS) are in §5, system-level tests in §3, the Sprint 2 Definition of Done in §4 and the **Consistency check** in §6. Sprint 1 test coverage remains unchanged except for the TC-F03-04 transition expectation revised by F-08 (CHG-05); every Sprint 2 feature names its protecting Sprint 1 tests. PR #81 registers four Sprint 1 F-01 regression tests (TC-INT-10..13, §3) bound to Sprint 1 ACs.

## 1. Conventions

| Item | Rule |
|---|---|
| IDs | AC: `AC-Fxx-nn`; tests: `TC-Fxx-nn` (feature), `TC-INT-nn` (API/DB system), `TC-E2E-nn` (browser), `TC-MAN-nn` (manual) — continuing from Sprint 1 (last used: AC-F05-14, TC-F05-22, TC-INT-07, TC-E2E-05, TC-MAN-02) |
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
| System (Sprint 2 extension of TEST-01 + PR #81 Sprint 1 F-01 regression) | – | 9 |
| **Total** | **59** | **95** |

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

## 4. Definition of Done (Sprint 2)

Sprint 2 (or a feature in it) is **Done** only when all hold:

- [ ] Contract implemented exactly as specified in `feature-specs.md` / `api-spec.md` / `ui-spec.md` (UI, API, data).
- [ ] All planned tests for the feature executed; meaningful tests passing; failed/skipped tests disclosed.
- [ ] Negative, boundary, concurrency and role/ownership tests included and passing (401/403/404/409/422 per feature).
- [ ] Persistence verified through the real test database (not mock-only).
- [ ] TDD evidence kept for rule work (failing → passing, commit IDs).
- [ ] Sprint 1 protecting tests (listed per feature) still pass on the feature branch.
- [ ] PR reviewed by the teammate with a specific check/finding; author did not approve own PR.
- [ ] Feature merged into the Sprint 2 integration branch; TC-INT-08/09 pass there.
- [ ] `traceability.md`, `system-sds.md`, `features.md` and this file updated with executed results.
- [ ] No secrets in Git; synthetic data only; no Sprint 3 (F-12..F-15) code or contracts touched.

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
| TC-F06-11 | 02, 07 | API/DB | draft; publish and delete sent in parallel | race | exactly one succeeds, loser 409; no partial rows |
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
| System | – | 9 | – | 9/9 (TC-INT-08 → AC-F06-01, AC-F07-05, AC-F08-01, AC-F09-05, AC-F10-03, AC-F11-07; TC-INT-09 → AC-F06-04/05, AC-F08-04, AC-F09-08, AC-F10-05, AC-F11-04/08; TC-E2E-06 → AC-F06-10, AC-F08-09, AC-F09-09; TC-E2E-07 → AC-F07-12, AC-F10-10, AC-F11-09; TC-MAN-03 → AC-F06-10, AC-F07-12, AC-F08-09, AC-F09-09, AC-F10-10, AC-F11-09; TC-INT-10 → AC-F01-02; TC-INT-11 → AC-F01-04; TC-INT-12 → AC-F01-02, AC-F01-06; TC-INT-13 → AC-F01-04, AC-F01-07) | none |
| **Total** | **59** | **95** | **59/59** | **95/95** | **none** |

The four AC-F01 rows above are Sprint 1 ACs (in `../sprint-1/feature-specs.md`) covered by the PR #81 regression tests; they are not counted in the 59 Sprint 2 ACs.

Gaps found and fixed while writing this file: none outstanding — every AC was assigned ≥ 1 TC and every TC was assigned AC IDs that exist in `feature-specs.md` (TC-INT-10..13 → Sprint 1 AC-F01-02/04/06/07 in `../sprint-1/feature-specs.md`); no orphan TCs remain (the AC↔TC table above is the authoritative mapping).

## 7. Execution and evidence rules

Unchanged from Sprint 1 (`../sprint-1/tests.md` §4): run the full suite on the release commit and save counts; never disable/weaken tests; TDD evidence = failing commit + output → passing commit + output; inspect assertions yourself; manual checks supplement only; no secrets in screenshots/logs/PDF/Git.

## 8. Known limitations (Sprint 2 initial)

Eligibility cap of 200 ids (D-13, confirmed); no eligibility import/CSV; raw viewer has no filtering/sorting beyond newest-first paging (F-14 territory); no CSV export (F-13); free_text answers are not analysed (F-14); client 401 mid-session redirect gap from Lab 7 remains open (CHG-03 §11). Login may reveal which emails exist: `bcrypt.compare` runs only when a user record is found, so unknown emails fail slightly faster (pre-existing since Sprint 1, out of scope for Sprint 2). Development databases that used the removed guest preview may still contain a `user guest@example.test` row and old guest sessions; reset them if encountered.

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
