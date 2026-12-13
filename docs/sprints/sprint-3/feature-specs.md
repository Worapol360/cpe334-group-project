# Sprint 3 Feature Specifications

| Item | Value |
|---|---|
| Sprint | 3 (F-12 … F-15) |
| Version | v0.2 |
| Date | 2026-12-13 |
| Status | **Draft** |
| Authors | Student A (Worapol360), Student B (aranedlek) |
| Related | `api-spec.md`, `ui-spec.md`, `tests.md` (this folder); `../../srs.md`, `../../features.md`, `../../system-sds.md`, `../../traceability.md` |

This contract covers only F-12 through F-15. Requirement IDs refer to `../../srs.md`. Sprint 1 and Sprint 2 contracts remain authoritative except for the explicit F-12 changes to F-05, F-10 and F-11 behavior and F-15 race/status clarifications described here.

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
| D-40 | Date filters use strict UTC calendar dates, inclusive at both ends; anonymous surveys reject all date filters because anonymous answers have no submitted time. | Produces stable boundaries independent of database/session timezone and participation identity. |
| D-41 | Across different answer-filtered question IDs predicates are ANDed; within one question's selected values predicates are ORed, and multi-select matches any selected option. | Gives a deterministic and explainable response-level filter. |
| D-42 | Filtered summaries use filtered-response count as denominator; multi-select option percentages may sum above 100%. | Preserves F-05 calculations without misrepresenting multi-select totals. |
| D-43 | `ANONYMOUS_ANALYSIS_MIN_RESPONSES` is a named config constant defaulting to 5 and never lower than 5; anonymous results below it return 200 `{suppressed:true}` without counts or rows. | Prevents re-identification through stacked filters while giving the UI a safe state. |
| D-44 | Compare mode runs two independent filter contexts and applies suppression independently to each anonymous result. | Keeps comparison behavior explicit and prevents one visible group from revealing a suppressed group. |
| D-45 | Login limiter keys failures by normalized account plus client IP; after five failures in 15 minutes, further attempts return 429 until a failure expires; success clears that pair. | Limits brute-force attempts without locking the account or disclosing account existence. |
| D-46 | State-changing requests require allowed Origin, or allowed Referer when Origin is absent; absent both is accepted only when Fetch Metadata is also absent (non-browser client). | Blocks cross-origin browser mutations while retaining non-browser API and existing E2E use. |
| D-47 | A conditional mutation miss re-reads the resource: missing → 404, wrong owner follows the endpoint's existing policy, wrong state → 409, and an unexplained same-state miss → safe 500. | Reports the committed concurrent outcome instead of a stale status. |
| D-48 | F-15 is limited to login throttling, Origin/Referer validation, six conditional-mutation race paths, and Sprint 3 permission/regression checks; account-lockout UI, reset, 2FA and pagination changes are excluded. | Keeps the hardening increment testable and bounded. |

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

## F-14 Advanced analysis and filtering

| Item | Value |
|---|---|
| Feature | F-14 |
| Issue | #87 |
| Linked requirements | FR-20, BR-07, BR-08, BR-13, BR-14, NFR-03, NFR-07, NFR-09, NFR-11, NFR-12 |
| Depends on | F-05 (aggregate calculations), F-07 (question types), F-10 (owner raw-data policy), F-12 (anonymous separation) |
| Status | Draft contract; not implemented |

### Feature design

**Purpose.** Let an owning Owner filter and compare aggregate results by submitted-date range and selected answers without exposing raw rows or weakening anonymous privacy.

**Actors.** Owning Owner only; Respondents, anonymous visitors, and other Owners cannot access analysis.

**Preconditions.** Valid Owner session; survey exists, belongs to that Owner and is published or closed. The F-05 aggregate shape and calculations are reused.

**Main flow.**
1. Owner opens `/owner/surveys/:id/analysis` and optionally selects an inclusive date range and one or more question answer filters.
2. The API returns F-05 aggregate fields calculated only from responses matching the filter.
3. Optional Compare mode submits two independent filter contexts and displays their summaries side by side.

**Alternate flows.**
* No matching responses on an identified survey → 200 F-05 empty summary.
* Invalid date, unsupported question type/value, duplicate question filter, or reversed range → 422 `VALIDATION_ERROR` with `fields[]`.
* Anonymous survey with date filters → 422; there is no precise answer submission time and participation time is not joinable to answers.
* Anonymous filtered result with fewer than five responses → 200 `{suppressed:true}` only; no response count, option/rating numbers or raw rows.
* Draft → 409 `INVALID_STATE_TRANSITION`; unknown or other Owner → 404; Respondent → 403; anonymous visitor → 401.

**Permissions.** Owning Owner only: anonymous 401, Respondent 403, other Owner 404. Only `published` and `closed` surveys are analyzable.

### Data model changes

No new table or column. Use existing question/answer structures and indexes; identified dates use `responses.submitted_at`. Anonymous answer filters query the separate F-12 answer tables and never join `participations` or `users`. Keep anonymous date filtering unavailable.

### API endpoints

See `api-spec.md` §F-14 for query grammar, exact response examples and errors.

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /api/owner/surveys/{id}/analysis` | Owning Owner | Return aggregate summary for one filter context. |

### Validation, boundaries, permissions, concurrency

* Optional `from` and `to` must be real ISO calendar dates (`YYYY-MM-DD`). Interpret each date as a UTC calendar day, independent of DB timezone: `from` is inclusive at `00:00:00.000Z`; `to` is inclusive by querying `< midnight UTC on the following day`. If both exist, `from <= to`.
* `answerFilters` is an encoded JSON array of 1–20 unique question filters. Each has a valid `questionId` from this survey and 1–10 distinct values. Only `single_choice`, `multi_select`, and `rating` are filterable. Choice values are option IDs belonging to that question; rating values are integers 1–5. Malformed JSON, wrong shape, unsupported/free-text questions, foreign/unknown IDs, invalid/duplicate values or >20 filters return 422 with `fields[]`.
* Across question IDs every filter must match (AND). Within one filter, any listed value may match (OR); for multi-select, a response matches if it selected at least one listed option.
* F-05 calculations are applied after filtering. `responseCount` is the denominator for single-choice/rating percentages and all displayed percentages. Multi-select percentages may sum above 100% because one response may select multiple options. Use F-05 largest-remainder rounding for ordinary exclusive distributions, rating distribution/average as-is, and existing zero-response behavior.
* For anonymous surveys apply the minimum to the final filtered set for each compare side independently. `ANONYMOUS_ANALYSIS_MIN_RESPONSES` defaults to 5 and cannot be configured below 5. At 0–4 responses the body contains only `{ "suppressed": true, "message": "Results are hidden to protect respondent anonymity" }`; no response count, per-option/rating values, `generatedAt` or raw rows. At 5 and above return normal aggregates. Identified surveys have no minimum.
* Anonymous date filters are invalid and return 422 with a `fields[]` entry for each supplied date parameter. Never use participation timestamps as answer timestamps.
* Read-only endpoint uses a consistent read snapshot; no response/answer writes. Set `Cache-Control: no-store`; calculations and outputs include no per-response rows, respondent identifiers or sessions. Each Compare request is an independent snapshot.
* NFR-11 performance is measured on local test environment with exactly 500 responses × 10 questions: warm up 10 calls, time 100 unfiltered analysis calls (exclude fixture setup), compute nearest-rank p95; p95 must be < 2,000 ms.

### Acceptance criteria

| AC | Given | When | Then |
|---|---|---|---|
| AC-F14-01 | Owner's published identified survey with known answers | GET analysis without filters | 200 F-05 aggregate shape; counts, distributions, percentages, averages and `responseCount` match F-05 for the same snapshot. |
| AC-F14-02 | Identified responses exactly at and immediately outside `from`/`to` UTC boundaries; DB timezone differs | Request `from=2026-12-01&to=2026-12-03` | Include both endpoint dates and exclude before/after; query uses UTC instants independent of database timezone. |
| AC-F14-03 | Survey contains single-choice, multi-select, rating and free-text questions | Filter valid single-choice option, multi-select option and rating value | Return only rows matching supported answer predicates; multi-select matches any selected requested option; no free-text values or raw rows are returned. |
| AC-F14-04 | Two answer-filter questions plus date range; one response has multiple multi-select selections | Apply filters and compare returned fields to matching fixture | Filters across questions are ANDed; values within a question are ORed; `responseCount` is filtered count and denominator; multi-select percentages may exceed 100%. |
| AC-F14-05 | Invalid date, reversed range, malformed JSON, unknown question/option, free-text question, duplicate filter/value or invalid rating | GET analysis | 422 `VALIDATION_ERROR` with field-specific `fields[]`; no partial aggregate data. |
| AC-F14-06 | Anonymous, Respondent, owning Owner, and other Owner call analysis | GET analysis on owned survey | 401 `UNAUTHENTICATED`, 403 `FORBIDDEN`, owner 200 if published/closed, other Owner 404 `NOT_FOUND`; denied bodies contain no counts. |
| AC-F14-07 | Owned draft, published, closed, missing and other-owner survey | GET analysis | Draft 409 `INVALID_STATE_TRANSITION`; published/closed 200; unknown/other Owner 404 `NOT_FOUND`. |
| AC-F14-08 | Anonymous survey has 0–4 matches after filters | GET analysis | 200 suppression body only; no response count, option/rating numbers, raw rows or precise times. |
| AC-F14-09 | Anonymous survey has exactly 5 matches; identified survey has 0–4 | GET analysis | Anonymous result is visible at 5; identified survey returns ordinary F-05 summary even below 5. |
| AC-F14-10 | Anonymous survey has at least 5 responses and caller supplies either/both date parameters | GET analysis | 422 `VALIDATION_ERROR` with `fields[]`; no participation date is joined to answer rows. |
| AC-F14-11 | Owned published/closed survey contains private answer data and filters match | GET analysis and recursively inspect body | Summary-only projection; no response row, free-text answer, respondent identity, participation ID, session or credential data. |
| AC-F14-12 | Owner uses filters, Compare mode, zero matching results, and an injected 5xx | Open analysis UI and compare two filter contexts | Loading, empty, error+Retry and success states work; each comparison is independent; suppressed anonymous side shows no count; responsive at 375 px without horizontal scroll. |
| AC-F14-13 | Local fixture contains 500 responses × 10 questions | Run the NFR-11 measurement protocol | Across 100 warmed analysis calls, nearest-rank p95 is under 2,000 ms; fixture setup is excluded from timing. |

### Unchanged Sprint 1–2 and Lab 7 behaviour (protecting tests)

F-05 unfiltered aggregate math, freshness and privacy remain unchanged (TC-F05-01..22, TC-INT-07); F-10 raw viewer continues its own identity policy and never exposes credentials (TC-F10-01..17); F-12 answer/participation separation remains intact (TC-F12-10); eligibility and ownership filtering remain unchanged (TC-F09-01..16); Lab 7 session expiry/renewal remains unchanged (TC-F01-16..23, TC-INT-17). TC-F14-02/10/11 protect UTC and anonymous non-join behavior.

### Definition of Done (feature)

- [ ] F-05 calculations are reused without changing unfiltered results.
- [ ] `TC-F14-01..13` pass, including the NFR-11 measured p95 target.
- [ ] Anonymous suppression and no-date-filter rules pass at 4/5 boundaries and in both compare contexts.
- [ ] UI loading/empty/error/success states and 375 px layout pass.
- [ ] Existing Sprint 1–2 and Lab 7 protections above pass unchanged.
- [ ] Contract review findings and test evidence are recorded; no secrets are read or committed.

---

## F-15 Hardening: bounded security and concurrency

| Item | Value |
|---|---|
| Feature | F-15 |
| Issue | #87 |
| Linked requirements | FR-21, BR-15, BR-16, NFR-03, NFR-07, NFR-09, NFR-13, NFR-14, NFR-15, NFR-16 |
| Depends on | F-01 (login/session), F-03 (publish), F-06 (draft management), F-08 (close), F-09 (eligibility), F-12..F-14 (Sprint 3 endpoint matrix) |
| Status | Draft contract; not implemented |

### Feature design

**Purpose.** Harden login and browser state-changing requests, resolve documented race-status mismatches, and run a complete Sprint 3 permission/regression matrix. No broad security rewrite.

**Actors.** Anonymous login caller; authenticated Owner and Respondent; browser UI; non-browser API client.

**Preconditions.** Lab 7 `loadSession` and role middleware remain active. `CORS_ALLOWED_ORIGINS` is configured with the UI origins. Rate-limit settings use valid positive integer values or defaults.

**Main flow.**
1. State-changing request passes the global Origin/Referer guard before route mutation/authentication.
2. Login route checks the account+IP failure window before credential verification; failed credentials are counted; success clears the pair.
3. Protected routes use existing `loadSession` → role guard → ownership/status checks.
4. On a zero-row conditional mutation, the handler re-reads and returns the status representing the committed state.
5. Run the final endpoint-by-caller permission matrix, E2E, safe-error and existing regression checks.

**Alternate flows.**
* Fifth failure records the limit; subsequent attempt while five failures remain in the rolling 15-minute window → 429 with `Retry-After`.
* Invalid/mismatched browser Origin/Referer → 403 `FORBIDDEN`; no business mutation or login attempt is processed.
* After a conditional write loses to deletion, re-read yields 404; wrong owner follows the route's established policy; still-existing wrong state yields 409.

**Permissions and existing-owner policy.** Login and Origin guard are not role-specific. In the race handlers, F-03 publish retains other-Owner 403; F-06 edit/PUT, delete and duplicate return other-Owner 404; close and eligibility update retain their owner-only 404 policy. Respondent/anonymous results remain the existing endpoint policy.

### Data model changes

* Add a bounded `login_rate_limit_attempts` store with `account_ip_key_hash` and `failed_at TIMESTAMP(3)` plus an index by pair/time. Store only a one-way hash of normalized account identifier + client IP; do not persist passwords, raw credentials or session tokens. Prune expired rows so only the 15-minute window is needed. Failure timestamps use application `new Date()`.
* No survey/response schema changes for race handling. Existing transaction/conditional-update patterns are retained.
* No new schema change is required for Origin validation.

### API endpoints

F-15 adds middleware, not a public API route; it hardens the existing login and mutation endpoints:

| Method & path | Auth | New behavior |
|---|---|---|
| `POST /api/auth/login` | Public | Account+IP rolling failure limit; 429 envelope and `Retry-After` once threshold is reached. |
| State-changing `POST`, `PUT`, `PATCH`, `DELETE` API requests | Existing route auth | Global Origin/Referer gate before route/session processing. |
| `POST /api/owner/surveys/{id}/publish` | Owner | Re-read after conditional miss; retain 403 for other Owner. |
| `PUT /api/owner/surveys/{id}` | Owning Owner | Re-read after conditional miss; other Owner 404. |
| `POST /api/owner/surveys/{id}/close` | Owning Owner | Re-read after conditional miss; other Owner 404. |
| `DELETE /api/owner/surveys/{id}` | Owning Owner | Re-read after conditional miss; other Owner 404. |
| `POST /api/owner/surveys/{id}/duplicate` | Owning Owner | Re-read source after conditional/transactional miss; other Owner 404. |
| `PUT /api/owner/surveys/{id}/eligibility` | Owning Owner | Re-read after conditional miss; other Owner 404. |

### Validation, boundaries, permissions, concurrency

* Defaults: `LOGIN_RATE_LIMIT_MAX_ATTEMPTS=5`, `LOGIN_RATE_LIMIT_WINDOW_MINUTES=15`. Reject invalid/non-positive settings at startup. Count failed credential checks on a normalized account + IP pair; first five failed credential responses remain the generic 401 `INVALID_CREDENTIALS`; once five are recorded, further attempts are 429 `RATE_LIMITED` until the oldest failure exits the rolling window. `Retry-After` is a positive integer number of seconds until retry is permitted. A successful login deletes that pair's failures. Unknown account and wrong password have the same generic 401 body and both count. No account lockout or account-existence signal.
* Origin guard applies to POST/PUT/PATCH/DELETE (including login); OPTIONS preflight and safe GET/HEAD are not blocked by this guard. If Origin is present, its exact scheme/host/port must be allowed; if Referer is also present, its parsed origin must also be allowed. If Origin is absent but Referer exists, validate Referer origin. If both are absent, allow only when Fetch Metadata headers (`Sec-Fetch-Site`, `Sec-Fetch-Mode`, `Sec-Fetch-Dest`) are absent, classifying the caller as non-browser; otherwise return 403. A mismatch returns standard `{error:{code:"FORBIDDEN",message}}` with no internal origin details and performs no mutation.
* Browser E2E requests must use an allowed configured UI origin; non-browser API tests may omit Origin and Fetch Metadata. Existing CORS preflight behavior remains available.
* Rate-limit check/credential verification/failure-or-success update are serialized atomically per account+IP key in the shared store. Concurrent invalid requests cannot lose increments or bypass the threshold; a request reaching credential verification before five failures are recorded may return the same generic 401, while later serialized requests receive 429.
* For each listed conditional write returning count zero, re-read inside/after the transaction. Missing row → 404 `NOT_FOUND`. Existing row owned by another user → preserve path-specific policy above. Existing row in wrong status → 409 `INVALID_STATE_TRANSITION`. A row still owned and in expected status despite zero affected rows is an unexpected failure → safe 500, never success-shaped response.
* F-03 publish retains established other-owner 403; F-06 edit/delete/duplicate retain 404; close and eligibility update retain 404. Invalid eligibility payload remains 422 with `fields[]`.
* Lab 7's session policy is unchanged: Origin guard first; login limiter only on login (no session yet); protected request then `loadSession` validates/renews idle activity and absolute expiry, followed by role, ownership and conditional state checks.
* Explicitly out of scope: account lockout UI, password reset/recovery, 2FA, pagination changes, password-policy redesign, CAPTCHA, broad CSRF-token redesign, and unrelated concurrency/status changes.

### Acceptance criteria

| AC | Given | When | Then |
|---|---|---|---|
| AC-F15-01 | One account+IP pair has fewer than five failed attempts in the prior 15 minutes | Submit invalid credentials up to five times, then attempt again | Each of the first five returns generic 401 `INVALID_CREDENTIALS`; the next request is 429 `RATE_LIMITED` with integer `Retry-After`; no session is created. |
| AC-F15-02 | Pair is rate limited; another pair has no failures | Wait until one failure expires or login successfully on the limited pair; try valid normal login on the other pair | Retry is allowed at correct rolling-window boundary; successful login clears only its pair; normal logins are unaffected before limit. |
| AC-F15-03 | Existing and unknown emails are submitted with wrong passwords | Compare repeated login failure responses | Both use the same 401 code/message/body shape; both count by normalized account+IP; limiter 429 does not disclose account existence. |
| AC-F15-04 | State-changing request has an allowed Origin, mismatched Origin, or mismatched Referer | Send request | Allowed origins proceed through normal auth/business rules; either mismatch returns 403 `FORBIDDEN` in standard envelope before any business write. |
| AC-F15-05 | Browser request omits Origin, a non-browser request omits Origin/Referer/Fetch Metadata, or a request supplies an allowed Referer | Send state-changing request / run existing E2E | Browser-with-Fetch-Metadata and no Origin/Referer is rejected 403; non-browser absent headers are allowed; allowed Referer is accepted; configured browser E2E origins continue to work. |
| AC-F15-06 | F-03 publish conditional update loses to concurrent delete, another Owner, or a concurrent publish | Re-read after zero affected rows | Missing → 404; other Owner → existing 403; existing non-draft → 409 `INVALID_STATE_TRANSITION`; no incorrect 200. |
| AC-F15-07 | F-06 edit/PUT loses to concurrent delete, ownership mismatch or publish | Re-read after zero affected rows | Missing/other Owner → 404; existing non-draft → 409; no data is partially replaced. |
| AC-F15-08 | Close loses to concurrent delete, ownership mismatch or another state transition | Re-read after zero affected rows | Missing/other Owner → 404; existing non-published state → 409; successful close stays 200. |
| AC-F15-09 | Delete loses to concurrent delete, ownership mismatch or publish | Re-read after zero affected rows | Missing/other Owner → 404; existing non-draft → 409; successful delete remains 204. |
| AC-F15-10 | Duplicate loses to concurrent delete, ownership mismatch or source state change | Re-read source before copying/after miss | Missing/other Owner → 404; existing non-draft → 409; no duplicate is created on failure. |
| AC-F15-11 | Eligibility PUT loses to concurrent delete, ownership mismatch or publish | Re-read after zero affected rows | Missing/other Owner → 404; existing non-draft → 409; no partial eligibility rows change. |
| AC-F15-12 | Every Sprint 3 endpoint is called by anonymous, Respondent, owning Owner and other Owner as applicable | Run endpoint × caller matrix in tests.md | Every result matches the documented matrix; denied responses contain no resource or private data. |
| AC-F15-13 | Rate limit, Origin rejection, race 4xx/5xx and injected handler error occur | Recursively inspect error bodies and writes | Standard safe error envelope; rate limit includes `Retry-After`; no stack/SQL/path/secret or feature data; denied/rejected calls do not mutate business rows. |

### Unchanged Sprint 1–2, Lab 7 and Sprint 3 behavior (protecting tests)

Lab 7 idle+absolute expiry, session renewal and cookie policy are unchanged (TC-F01-16..23, TC-INT-17); normal login/session behavior remains unchanged (TC-F01-01..15); all F-06/F-08/F-09/F-12..F-14 paths preserve their established permission and validation behavior except the explicitly defined race result (TC-INT-14/17/18, TC-F12-06, TC-F13-07, TC-F14-06/07). Keep login UI generic and normal Playwright/API test origins allowed. F-15 race tests explicitly protect the 403/404/409 endpoint policy.

### Definition of Done (feature)

- [ ] Rate limit defaults, rolling boundary, reset, retry header and generic error parity are verified.
- [ ] Origin/Referer guard runs before mutation and allowed browser E2E/non-browser calls remain functional.
- [ ] One regression TC passes for publish, edit/PUT, close, delete, duplicate and eligibility update races.
- [ ] Final Sprint 3 endpoint × caller permission matrix and safe-error scan pass.
- [ ] Existing Sprint 1–3 and Lab 7 protections above pass unchanged.
- [ ] Account-lockout UI, password reset, 2FA and pagination changes remain out of scope.
- [ ] Contract review findings and test evidence are recorded; no secrets are read or committed.

## Revision history

| Version | Date | Change | Reason |
|---|---|---|---|
| v0.1 | 2026-12-13 | Initial F-12/F-13 contract | Issue #87 |
| v0.2 | 2026-12-13 | Appended F-14/F-15, decisions D-40..D-48, and AC-F14-01..13 / AC-F15-01..13 | Issue #87 |

---

## F-13 CSV export

| Item | Value |
|---|---|
| Feature | F-13 |
| Issue | #87 |
| Linked requirements | FR-19, BR-07, BR-08, BR-12, NFR-03, NFR-07, NFR-09 |
| Depends on | F-05 (summary), F-10 (raw access policy), F-12 (anonymous separation) |
| Status | Draft contract; not implemented |

### Feature design

**Purpose.** Let the owning Owner download a spreadsheet-compatible CSV for a published or closed survey, with exactly the permitted identity fields for its mode.

**Actors.** Owning Owner only. Respondents, anonymous visitors, and other Owners cannot export the survey.

**Preconditions.** Valid Owner session; survey exists, belongs to session Owner, and status is `published` or `closed`.

**Main flow.**
1. Owner selects Export CSV on the survey detail page.
2. `GET /api/owner/surveys/{id}/export.csv` returns a complete UTF-8 CSV with BOM and CRLF.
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
