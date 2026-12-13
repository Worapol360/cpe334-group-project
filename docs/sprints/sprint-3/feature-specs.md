# Sprint 3 Feature Specifications

| Item | Value |
|---|---|
| Sprint | 3 (F-12 and F-13 only) |
| Version | v0.1 |
| Date | 2026-12-13 |
| Status | **Draft** |
| Authors | Student A (Worapol360), Student B (aranedlek) |
| Related | `api-spec.md`, `ui-spec.md`, `tests.md` (this folder); `../../srs.md`, `../../features.md`, `../../system-sds.md`, `../../traceability.md` |

This contract covers only F-12 and F-13. Requirement IDs refer to `../../srs.md`. Sprint 1 and Sprint 2 contracts remain authoritative except for the explicit F-12 changes to F-05, F-10 and F-11 behavior described here.

## Decisions (summary)

| ID | Decision | Reason (one line) |
|---|---|---|
| D-26 | Extend `surveys.mode` additively from `identified` to `identified \| anonymous`; existing surveys remain identified. | Preserves current records and the Sprint 2 default. |
| D-27 | New surveys accept optional `mode` (default `identified`); owners change it on an existing draft with `PATCH /api/owner/surveys/{id}/mode`. | Makes anonymous mode explicit without changing the existing full-definition contract. |
| D-28 | Mode changes are draft-only; attempts after publish return 409 `INVALID_STATE_TRANSITION`. | Prevents changing the privacy promise after respondents can submit. |
| D-29 | Keep identified `responses`/`answers` unchanged and add separate anonymous response/answer tables with no respondent or participation foreign key, column, or join. | A separate schema path makes accidental identity joins structurally unavailable. |
| D-30 | `participations(survey_id, respondent_id)` has a unique key; anonymous submission creates participation and anonymous answers atomically. | Database uniqueness and one transaction prevent duplicate or partial submissions. |
| D-31 | A duplicate anonymous submission returns 409 `DUPLICATE_RESPONSE` and writes no new participation or answer data. | Preserves BR-01 without putting identity on answer rows. |
| D-32 | Anonymous response data has no submission timestamp; participation time is captured separately using the application clock. | Removes response timing that could be correlated to participation. |
| D-33 | Anonymous response IDs are random opaque UUIDs, never shared with participation; anonymous viewer rows use this random key order and expose no response ID. | Avoids an identity or row-order mapping through IDs or chronological sorting. |
| D-34 | F-10 may show anonymous answers to the owning Owner only after publish/close, with no identity or participation time; it never joins users or participations. | Extends the viewer without weakening F-12 separation. |
| D-35 | F-11 lists anonymous participation date and survey title but no answer detail; anonymous detail requests return 404 `NOT_FOUND`. | Lets respondents verify participation without creating an identity-to-answer lookup. |
| D-36 | F-05 counts identified and anonymous submissions together; anonymous answer aggregates are computed without loading identity-bearing rows. | Keeps the existing summary count truthful across modes. |
| D-37 | CSV is UTF-8 with BOM, CRLF, RFC 4180 quoting, and formula-prefix neutralization; only identified exports contain F-10 identity columns. | Makes spreadsheet output interoperable and prevents executable cell formulas. |
| D-38 | Export is available only to the owning Owner for published/closed surveys; draft uses F-10's 409 `INVALID_STATE_TRANSITION`. | Reuses the established raw-data lifecycle and error policy. |
| D-39 | Every new or displayed timestamp uses an application-created `new Date()` value and ISO/UTC or UTC date-only serialization; no feature timestamp uses database `CURRENT_TIMESTAMP`. | Keeps persisted and rendered time independent of database and host time zones. |

**TO CONFIRM:** CHG-06's Sprint 2 respondents-list decision remains marked pending in `../../traceability.md`; this F-12/F-13 contract does not depend on that endpoint. Confirm the Sprint 3 decisions and their implementation feasibility with the team before implementation.

---

## F-12 Anonymous mode with identity/answer separation

| Item | Value |
|---|---|
| Feature | F-12 |
| Issue | #87 |
| Linked requirements | FR-18, BR-01, BR-02, BR-04, BR-05, BR-06, BR-07, BR-08, BR-12, NFR-03, NFR-05, NFR-07, NFR-09, NFR-12 |
| Depends on | F-04 (submission), F-05 (summary), F-10 (raw viewer), F-11 (history) |
| Status | Draft contract; not implemented |

### Feature design

**Purpose.** Let an Owner publish an explicitly anonymous survey while preventing the stored answers from being linked to the Respondent who participated.

**Actors.** Owning Owner (configures mode and may view anonymous raw answers without identity); Respondent (submits once and sees only that they participated); anonymous visitor (cannot submit).

**Preconditions.** Owner is authenticated and owns a `draft` survey to change its mode. Submission requires an authenticated eligible Respondent and a `published` survey. Existing identified surveys retain Sprint 2 behavior.

**Main flow.**
1. Owner creates a survey with `mode: "anonymous"` or changes the mode of an owned draft.
2. Owner publishes the survey. Mode is then immutable.
3. Before answering, the respondent UI states that the survey is anonymous and explains that answers are stored separately from participation identity.
4. Respondent submits valid answers. One transaction inserts the participation record and anonymous response/answer rows; answer data has no respondent or participation link and no submission timestamp.
5. Owner's F-05 summary includes the response count and aggregates. F-10 can show answers without any identity or participation time. The Respondent's F-11 history shows survey title and participation date without a detail link.

**Alternate flows.**
* Existing/new survey with omitted mode remains `identified`.
* Invalid mode or invalid answers → 422 `VALIDATION_ERROR` with `fields[]`; no writes.
* Mode change after publish → 409 `INVALID_STATE_TRANSITION`.
* Duplicate submission, including concurrent attempts → 409 `DUPLICATE_RESPONSE`; one participation and one anonymous response at most.
* Ineligible or unknown survey → 404 `NOT_FOUND`; unpublished/closed survey → 409 `SURVEY_NOT_OPEN`.
* Anonymous response detail request → 404 `NOT_FOUND`, including when the requester was the participant.
* F-10 on an anonymous draft → 409 `INVALID_STATE_TRANSITION`; published/closed anonymous surveys return answers without identity.

**Permissions.** Mode management and F-10 are owning-Owner-only: anonymous → 401, Respondent → 403, other Owner → 404. Submission and F-11 list are Respondent-only: anonymous → 401, Owner → 403. Identity and role are derived from Lab 7's authenticated session only.

### Data model changes

Add a forward-only migration. Preserve the existing `responses` and `answers` relations for identified mode and all Sprint 2 rows.

| Table | Contract |
|---|---|
| `surveys` | Extend the mode check additively to `identified` and `anonymous`; retain default `identified`. |
| `participations` | `survey_id` FK, `respondent_id` FK, `participated_at TIMESTAMP(3)`; primary/unique key `(survey_id, respondent_id)`. No answer/response ID, answer FK, or join to answer tables. |
| `anonymous_responses` | Random UUID primary key, `survey_id` FK, random UUID `display_order_key`; no `respondent_id`, participation key, user FK, or submission timestamp. |
| `anonymous_answers` | Anonymous response FK, question FK, answer fields for single choice/rating/free text; unique `(anonymous_response_id, question_id)`. No respondent/participation ID or relation. |
| `anonymous_answer_options` | Anonymous answer and option FKs for multi-select; unique `(anonymous_answer_id, option_id)`. No respondent/participation ID or relation. |

Do not add a `respondent_id` or participation foreign key to any anonymous response or answer table. Do not copy participation IDs, respondent IDs, timestamps, sequence values, or ordered positions into anonymous answer rows. A schema/query test must verify no answer-to-user or answer-to-participation join exists. Anonymous response rows are ordered by the independently generated random display key, not by submission/participation time. Existing identified table constraints remain effective for identified rows.

### API endpoints

See `api-spec.md` §F-12 for full examples, field validation, and error envelopes.

| Method & path | Auth | Purpose |
|---|---|---|
| `POST /api/owner/surveys` | Owner | Create draft; optional `mode`, default `identified`. |
| `PATCH /api/owner/surveys/{id}/mode` | Owning Owner | Set `identified` or `anonymous` while draft. |
| `POST /api/surveys/{id}/responses` | Respondent | Existing endpoint; atomically submit to either mode with mode-specific persistence. |
| `GET /api/owner/surveys/{id}/responses` | Owning Owner | Existing F-10 endpoint; anonymous answers have no identity, timestamp, or public response ID. |
| `GET /api/responses` | Respondent | Existing F-11 list includes identified response rows and anonymous participation entries. |
| `GET /api/responses/{id}` | Respondent | Identified detail unchanged; anonymous response IDs return 404 `NOT_FOUND`. |

### Validation, boundaries, permissions, concurrency

* `mode` is exactly `identified` or `anonymous`; missing on create means `identified`; other values and wrong JSON types return 422 with `fields[]`.
* Mode can be set only while `status=draft`. The publish transition locks the mode along with the survey definition.
* Preserve F-04 question and answer validation (BR-05/BR-06). Validation occurs before insertion; any invalid field means no participation, response, or answer rows are written.
* On anonymous submit, lock the survey row and check existence/eligibility/status before checking participation. Insert participation and anonymous response/answer rows in a single transaction. Unique `(survey_id, respondent_id)` is authoritative under concurrent submit; uniqueness conflict maps to 409 `DUPLICATE_RESPONSE`.
* Transaction rollback removes both participation and all anonymous answer rows after any injected insert failure. Do not put an application-generated timestamp on anonymous response/answer rows. Set `participated_at` from `new Date()` in application code.
* Identified submit retains Sprint 2's `Response.respondent_id`, unique survey/respondent constraint, precise submittedAt, detail, and duplicate behavior.
* F-10 anonymous viewer reads only anonymous answer tables, questions/options, and survey; it must not query or join `users` or `participations`. F-05 may query both identified and anonymous tables for aggregate values/counts only.
* Lab 7 session environment remains `SESSION_IDLE_MINUTES` (default 30) and `SESSION_ABSOLUTE_MINUTES` (default 480); `SESSION_TTL_MINUTES` remains deprecated and ignored.

### Acceptance criteria

| AC | Given | When | Then |
|---|---|---|---|
| AC-F12-01 | Owner creates a valid survey without `mode` | `POST /api/owner/surveys` | 201 draft with `mode:"identified"`; existing Sprint 2 create behavior is unchanged. |
| AC-F12-02 | Owner creates a valid survey with `mode:"anonymous"` | POST create | 201 draft with anonymous mode; an invalid mode returns 422 `VALIDATION_ERROR` and `fields[]`, with no survey rows. |
| AC-F12-03 | Owning Owner has an anonymous draft | PATCH mode to identified/anonymous, then publish | Draft updates succeed; after publish a mode PATCH returns 409 `INVALID_STATE_TRANSITION`, and stored mode is unchanged. |
| AC-F12-04 | Eligible Respondent submits valid answers to a published anonymous survey | POST responses | Success confirmation; exactly one participation and corresponding anonymous answer set commit atomically; neither answer nor anonymous response identifies the Respondent or carries a precise submission time. |
| AC-F12-05 | Respondent already participated or two identical submissions race | Submit again/concurrently | One participation and answer set remain; duplicate request returns 409 `DUPLICATE_RESPONSE`; no identity is added to anonymous answer data. |
| AC-F12-06 | Protected F-12/F-10/F-11 operations called by anonymous, wrong role, owner of another survey, or unknown id | Request each operation | Anonymous → 401 `UNAUTHENTICATED`; Respondent on Owner operation / Owner on submit or history → 403 `FORBIDDEN`; other Owner and unknown survey → 404 `NOT_FOUND`; denied bodies contain no feature data. |
| AC-F12-07 | Anonymous survey has missing, extra, malformed, or out-of-range answer data | Submit | 422 `VALIDATION_ERROR` with relevant `fields[]`; transaction leaves participation, anonymous response and answer tables unchanged. |
| AC-F12-08 | Respondent has an anonymous participation and requests history/detail | GET history and `GET /api/responses/{anonymousResponseId}` | History contains title and UTC participation date but no response ID or answers; detail returns 404 `NOT_FOUND` with no response data. |
| AC-F12-09 | Published/closed anonymous survey has responses | Owner opens F-05 and F-10 | F-05 counts equal persisted submissions; F-10 shows question answers only, with no respondent fields or precise time; draft F-10 returns 409 `INVALID_STATE_TRANSITION`. |
| AC-F12-10 | Anonymous schema and query paths are inspected with an answer fixture | Run schema/query privacy assertion | Anonymous response/answer tables have no respondent or participation key/FK; no query joins anonymous answers to users/participations; identified records and joins remain available only on identified paths. |
| AC-F12-11 | A transaction fails after participation or an answer insert; application and DB host use different time zones | Inject failure and persist/read participation date | Rollback leaves no partial rows; participation timestamp comes from application `new Date()` and its UTC date is stable; no DB `CURRENT_TIMESTAMP` supplies a Sprint 3 timestamp. |

### Unchanged Sprint 1–2 and Lab 7 behaviour (protecting tests)

Identified survey submission/detail, duplicate protection and ownership remain unchanged (TC-F04-01..17, TC-INT-01/05); F-05 aggregate-only response privacy and counts remain intact (TC-F05-01..22, TC-INT-07); F-10 identified-only identity projection remains intact (TC-F10-01/02/03); F-11 identified history/detail stays own-only (TC-F11-01/04/06/08); role enforcement and session renewal/expiry remain unchanged (TC-INT-14/17, TC-F01-16..23). TC-F12-10 and TC-F12-11 protect the new schema and timestamp boundary.

### Definition of Done (feature)

- [ ] Contract reviewed with a specific review finding recorded; all open confirmations in the Sprint 3 documents resolved or explicitly accepted.
- [ ] Every `TC-F12-*` passes against a separate test database; privacy schema/query and transaction rollback evidence retained.
- [ ] Anonymous notice is visible before submit; history and F-10 never expose identity or response timing.
- [ ] Sprint 1–2 protecting tests above pass unchanged.
- [ ] Migration is additive, preserves identified data and is tested from the preceding schema.
- [ ] No secrets are read, added, or committed.

---

## F-13 CSV export

| Item | Value |
|---|---|
| Feature | F-13 |
| Issue | #87 |
| Linked requirements | FR-19, BR-07, BR-08, BR-12, NFR-03, NFR-07 |
| Depends on | F-05 (summary), F-10 (raw access policy), F-12 (anonymous separation) |
| Status | Draft contract; not implemented |

### Feature design

**Purpose.** Let the owning Owner download a spreadsheet-compatible CSV for a published or closed survey, with exactly the permitted identity fields for its mode.

**Actors.** Owning Owner only. Respondents, anonymous visitors, and other Owners cannot export the survey.

**Preconditions.** Valid Owner session; survey exists, belongs to session Owner, and status is `published` or `closed`.

**Main flow.**
1. Owner selects Export CSV on the survey detail page.
2. `GET /api/owner/surveys/{id}/export.csv` streams a complete UTF-8 CSV with BOM and CRLF.
3. Header columns are identity columns for identified mode, followed by one column per question in question order. Anonymous mode has no identity columns or submitted-time column.
4. Each response contributes exactly one row. Cells are escaped per RFC 4180 and formula-neutralized before CSV quoting.

**Alternate flows.**
* Zero responses → successful CSV containing the header row only.
* Draft → same 409 `INVALID_STATE_TRANSITION` used by F-10.
* Anonymous / Respondent / other Owner → 401 / 403 / 404 respectively.
* Invalid/non-numeric/unknown survey id → 404 `NOT_FOUND`.

**Permissions.** Owning Owner only; mode does not change authorization. No response data is sent on an error.

### Data model changes

No additional F-13 schema change beyond F-12. Export uses identified `responses/answers` plus permitted user projection, or the anonymous response/answer tables without any user/participation join. It must not read raw passwords, session values, or participation rows.

### API endpoints

See `api-spec.md` §F-13 for response headers, CSV cell rules, examples, and error cases.

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /api/owner/surveys/{id}/export.csv` | Owning Owner | Download all results of an owned published/closed survey as CSV. |

### Validation, boundaries, permissions, concurrency

* There are no client-controlled CSV query parameters; export includes every persisted response at the selected snapshot. Non-numeric, unsafe, missing, or other-owner survey IDs return 404.
* Draft returns 409 `INVALID_STATE_TRANSITION`; anonymous visitor 401; Respondent 403; other Owner 404.
* UTF-8 BOM bytes `EF BB BF`; CRLF between records; RFC 4180 cells quote values containing comma, double quote, CR or LF and double embedded quotes.
* Before RFC quoting, if the first non-space/tab character is `=`, `+`, `-`, or `@`, prefix the entire cell with `'`. Apply to headers and all values. Do not trim or otherwise alter the original value.
* Multi-select labels are joined in question-option position order with the literal separator `; `; free text is included unchanged except formula neutralization and CSV escaping. Null/empty answer values serialize as an empty cell.
* Header always exists, including zero responses. Base identity columns for identified mode, in order: `respondent_id`, `respondent_name`, `respondent_email`, `submitted_at`; no identity/time columns for anonymous mode. Then one column per question, using question text as its header, in persisted question position order.
* A single repeatable-read/read-only snapshot is used for survey mode, question order, response rows and answers. F-05 summary cross-check uses a quiescent survey: CSV data-row count equals DB response count and F-05 `responseCount`; choice/rating/multi-select values reconcile with F-05 distributions. No partial CSV is returned if the read fails.
* `Content-Disposition` filename is `survey-{numericId}-results.csv`; do not interpolate the survey title. Set `Content-Type: text/csv; charset=utf-8` and `Cache-Control: no-store`.

### Acceptance criteria

| AC | Given | When | Then |
|---|---|---|---|
| AC-F13-01 | Owning Owner requests an identified published survey with responses | GET export | 200 CSV with BOM, CRLF and identity columns matching F-10, followed by all question columns in question order; row values match stored answers. |
| AC-F13-02 | Owning Owner requests an anonymous published survey with responses | GET export | 200 CSV has header and answer columns only; no respondent, participation, timestamp, or identity value appears. |
| AC-F13-03 | Published or closed survey has no responses | GET export | 200 CSV contains the complete header row and zero data rows. |
| AC-F13-04 | Survey has commas, quotes, CR/LF, Thai text, and multi-select selections | GET export | Values are UTF-8; RFC 4180 quoting/doubled quotes and CRLF are correct; Thai text survives decoding; multi-select labels use `; ` in option order. |
| AC-F13-05 | A header/value begins with `=`, `+`, `-`, or `@`, optionally preceded by spaces/tabs | GET export | An apostrophe is prefixed before the original cell; the remaining cell is RFC-escaped correctly and is not interpreted as a spreadsheet formula. |
| AC-F13-06 | Quiescent survey has known rows and question aggregates | Compare export, DB and F-05 | CSV data-row count equals both DB row count and F-05 `responseCount`; every exported question value reconciles with the stored answer and applicable F-05 distribution. |
| AC-F13-07 | Anonymous, Respondent, other Owner, no session, and owning Owner call export | GET export | 401 `UNAUTHENTICATED`; 403 `FORBIDDEN`; 404 `NOT_FOUND`; 401 `UNAUTHENTICATED`; and 200 respectively; denied responses contain no CSV or private data. |
| AC-F13-08 | Draft, published, closed, missing, non-numeric and other-owner survey IDs | GET export | Draft → 409 `INVALID_STATE_TRANSITION`; published/closed owned → 200; unknown/non-numeric/other owner → 404 `NOT_FOUND`. |
| AC-F13-09 | Header/value contains quote, comma, newline, formula prefix, or leading whitespace/tab before formula prefix | Parse exported CSV using RFC 4180 reader | Correct cell count and exact logical cell values after removing only the required safety apostrophe; no injected extra row/column. |
| AC-F13-10 | Owner exports a survey with all four question types | GET export and compare to persisted rows | Single choice, rating, free text and multi-select each appear in the proper question column; one response remains one CSV row regardless of selection count. |
| AC-F13-11 | Exported identified submitted time or anonymous participation date is rendered under a host timezone different from UTC | Store with application `new Date()` and export/read | Identified time is an ISO UTC value; participation date remains the same UTC calendar date; no database `CURRENT_TIMESTAMP` determines either value. |
| AC-F13-12 | Owner supplies an unsupported query parameter, such as `?page=0`, to the no-query export endpoint | GET export | 422 `VALIDATION_ERROR` with `fields[]`; no CSV body or data is returned. |

### Unchanged Sprint 1–2 and Lab 7 behaviour (protecting tests)

F-05 aggregate values and response count remain authoritative (TC-F05-01..22); F-10 identity visibility remains scoped to the owning Owner and identified data (TC-F10-01..05); F-12 anonymous export contains no identity (TC-F12-10); F-04 duplicate/validation rules and F-08 closed status remain unchanged (TC-F04-03/04/06..09, TC-F08-05); role, safe-error and Lab 7 session policies remain unchanged (TC-INT-14/17/18, TC-F01-16..23). TC-F13-06/07/09 protect data consistency, authorization and CSV structure.

### Definition of Done (feature)

- [ ] Contract reviewed with a specific finding recorded; all open confirmations in the Sprint 3 documents resolved or explicitly accepted.
- [ ] Every `TC-F13-*` passes using a separate test database; no DB-backed production suite is run as part of this docs-only contract task.
- [ ] BOM, CRLF, RFC 4180, formula-prefix neutralization, Thai text, no-response header, all question types and identity mode policy are verified.
- [ ] Quiescent export row count and values are cross-checked against DB and F-05 summary.
- [ ] Sprint 1–2 and F-12 protecting tests above pass unchanged.
- [ ] No secrets are read, added, or committed.
