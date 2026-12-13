# Sprint 3 – Tests (STS), Definition of Done, Consistency Check and Evidence Log

| Item | Value |
|---|---|
| Sprint | 3 (F-12 and F-13 only) |
| Version | v0.1 |
| Date | 2026-12-13 |
| Status | **Draft** |
| Authors | Student A (Worapol360), Student B (aranedlek) |
| Related | `feature-specs.md`, `api-spec.md`, `ui-spec.md` (this folder); `../sprint-1/tests.md`, `../sprint-2/tests.md` |

AC ranges continue from Sprint 2: F-12 `AC-F12-01..11`; F-13 `AC-F13-01..12`. Feature test ranges start at `TC-F12-01` and `TC-F13-01`. Existing system-test ranges are through `TC-INT-20`, `TC-E2E-12`, and `TC-MAN-03`; no new global ID is assigned here. System tests remain planned for implementation planning.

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
| **Total** | **23** | **24** |

These are planned counts, not executed results.

## 3. Definition of Done (Sprint 3 contract scope)

- [ ] All four Sprint 3 contract documents are reviewed and any `TO CONFIRM` items are resolved or explicitly accepted.
- [ ] Every acceptance criterion maps to at least one test in §5 and every test maps to an existing acceptance criterion.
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

## 6. Consistency check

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

## 7. Unchanged Sprint 1–2 and Lab 7 regression protection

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

## 8. Open confirmations

| Item | Status |
|---|---|
| CHG-06 respondents-list decision from Sprint 2 | **TO CONFIRM**; marked pending in `../../traceability.md`, not required by these features. |
| Review and acceptance of D-26..D-39, including separate anonymous tables and F-10/F-11 projections | **TO CONFIRM** with feature reviewers before implementation. |
| Lab 7 owner confirmation of current session environment-variable names/policy and whether login rate limiting/CSRF are F-15-only | **TO CONFIRM**; no secret values requested or read. |
| Any additional AC/TC/CHG numbering assigned after the observed Sprint 2 files | **TO CONFIRM** at review; this draft continues from F-11 AC-09, F-11 TC-11, highest seen global TC-INT-20 / TC-E2E-12 / TC-MAN-03, and CHG-11. |

## 9. Execution and evidence log

No tests were run for this documentation-only task. Do not use production credentials or run DB-backed suites without an approved test environment.

| Test | Result | Commit / evidence |
|---|---|---|
| Planned TC-F12-01..12 | Not run (contract draft) | |
| Planned TC-F13-01..12 | Not run (contract draft) | |

## Revision history

| Version | Date | Change | Reason |
|---|---|---|---|
| v0.1 | 2026-12-13 | Initial Sprint 3 STS for F-12/F-13; 23 AC / 24 planned tests | Issue #87 |
