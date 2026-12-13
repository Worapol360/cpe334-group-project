# Sprint 2 Feature Specifications

| Item | Value |
|---|---|
| Sprint | 2 (F-06 … F-11) |
| Version | v0.3 |
| Date | 2026-12-12 |
| Status | **Draft** |
| Authors | Student A (Worapol360), Student B (aranedlek) |
| Related | `api-spec.md`, `ui-spec.md`, `tests.md` (this folder); `../../srs.md`, `../../features.md`, `../../system-sds.md`, `../../traceability.md` |

Feature design, decisions, data changes, acceptance criteria (AC), Definition of Done, completion evidence and revision history for F-06 … F-11. Detailed API contracts with examples are in `api-spec.md`, UI behaviour in `ui-spec.md`, test specification (STS) and the Consistency check in `tests.md`. Requirement IDs refer to `../../srs.md`. Sprint 1 contracts (`../sprint-1/feature-specs.md`) are unchanged; every "unchanged" claim below is protected by the listed Sprint 1 tests.

---

## Decisions (summary)

| ID | Decision | Reason (one line) |
|---|---|---|
| D-01 | Edit, delete and duplicate are allowed only while the survey is `draft`; any other status → 409 `INVALID_STATE_TRANSITION`. | BR-04: question structure is modifiable only in `draft`. |
| D-02 | Duplicate copies survey + questions + options into a **new `draft`** with **no responses**; the new title is `<original title> (copy)` (truncated/validated against the 200-char title limit, BR-05); the original is untouched. | Responses belong to the original survey; BR-01 uniqueness is per `(survey, respondent)`. |
| D-03 | On the new F-06 endpoints: other Owner → **404**, Respondent → 403, anonymous → 401. Existing Sprint 1 owner GET stays 403 (TC-F02-09). | Hides the existence of other owners' drafts from non-owners without changing tested Sprint 1 behaviour. |
| D-04 | Edit **replaces the whole question set atomically** (single transaction) and re-applies BR-05 to the new set before writing. | Avoids partial/positional structures; keeps `UNIQUE(survey_id, position)` simple. |
| D-05 | `free_text` answer: required, trimmed, non-empty, ≤ 1000 chars. | Matches free-text survey practice and bounds F-10 payload size. |
| D-06 | `multi_select`: 2–10 options; `minSelections`/`maxSelections` default `1` and option count; duplicate or unknown option IDs → 422. | Mirrors BR-05 single-choice bounds with an explicit selection-count rule. |
| D-07 | `single_choice` and `rating` validation is unchanged. | Regression safety for TC-F02-*, TC-F04-*, BR-05/BR-06 Sprint 1 tests. |
| D-08 | F-05 summary extension: `multi_select` → count and percent of respondents who answered each option (percent = `count / responseCount × 100`, 1 decimal; **need not sum to 100**); `free_text` → answer count only; raw text never appears in the summary. | BR-07 keeps summaries aggregate-only; multi-select answers overlap so percents legitimately exceed 100 in total. |
| D-09 | `mode` stays `identified` only; the `CHECK (mode='identified')` constraint is not touched. | DEC-07; anonymous mode is F-12 (Sprint 3). |
| D-10 | Close = owning Owner only, `published → closed` via **conditional update** (`WHERE status='published'`) that sets `closed_at`. | Atomic transition: a concurrent second close loses the race and gets 409. |
| D-11 | Close: draft or already-closed → 409 `INVALID_STATE_TRANSITION`; other Owner → 404; Respondent → 403; anonymous → 401. | Same visibility/role rationale as D-03, consistent with DEC-05 status policy. |
| D-12 | Closed surveys reject new submissions with **no row written** (409 `SURVEY_NOT_OPEN`), keep existing responses, and still allow the summary; the submit path checks status **inside its transaction**. | Closes the check-then-insert race between close and submit (BR-02, BR-11). |
| D-13 | Eligibility = `all respondents` (default) or `selected respondents` with a list of respondent user IDs, **max 200 IDs** (confirmed; 201+ IDs → 422 `VALIDATION_ERROR`). | A-02 assumes small surveys; a plain list is simple to validate and test. |
| D-14 | Eligibility is editable only while `draft`; any change attempt after publish → 409 `INVALID_STATE_TRANSITION`. | Eligibility is part of the survey definition, so BR-04 applies. |
| D-15 | An ineligible respondent does not see the survey in `GET /api/surveys` and gets **404** on detail and on submit (nothing stored). | No existence leak, consistent with F-03's draft/closed → 404 rule. |
| D-16 | Eligibility IDs that are unknown or not role `respondent` → 422 `VALIDATION_ERROR` with `fields[]`. | BR-05-style field validation; owners can never be respondents (BR-08). |
| D-17 | Raw viewer (F-10) = owning Owner only, only `published`/`closed` surveys in `identified` mode; rows expose respondent `displayName`, `email` (username) and `submittedAt` plus answers; **never** `password_hash`, token hashes or session data; draft → 409. | FR-16 under the revised BR-07 policy; least data needed to identify who answered. |
| D-18 | Pagination for F-10 and F-11: `page` starts at 1, default `limit` 20, max 100; `limit > 100` → 422; out-of-range `page` → 200 with an empty list and correct `total`; both lists are newest-`submittedAt` first. | Bounded payloads, deterministic empty-page behaviour, one paging rule to test twice. |
| D-19 | F-10 access errors: other Owner → 404, Respondent → 403, anonymous → 401. | D-03 role split plus NFR-01 401 for anonymous. |
| D-20 | At least one AC verifies that the F-10 row count equals the F-05 summary `responseCount` for the same survey. | One source of truth (`responses` table) keeps viewer and aggregate consistent. |
| D-21 | F-11 history returns only `{responseId, surveyId, title, submittedAt}` for the session respondent, newest first, paged like D-18. | Minimal fields, consistent paging, no answer payload in the list. |
| D-22 | F-11 detail = own response only; other Respondent → 403, Owner → 403, anonymous → 401 (unchanged from F-04). | BR-07/BR-08 and AC-F04-10 must keep passing. |
| D-23 | F-11 empty state: `200 {"responses":[],"total":0}` and UI text "You have not answered any survey yet". | NFR-09 requires an explicit empty state. |
| D-24 | History keeps listing responses whose survey is now `closed`. | History is the respondent's own record, not a visibility grant. |
| D-25 | Deletion stays draft-only (D-01), so published/closed surveys with responses are never deleted and history rows never dangle. | Protects BR-01 records and avoids cascade-delete questions. |

---

## F-06 Draft survey management (edit, delete, duplicate)

| Item | Value |
|---|---|
| Feature | F-06 |
| Issue / branch | S2-02 (#75) → `feat/issue-75-f06-f07` |
| Owner → reviewer | Student B → Student A |
| Linked requirements | FR-12, BR-04 (+ BR-05 re-check on edit, BR-08 ownership, NFR-03, NFR-05, NFR-09) |
| Depends on | F-02 (create), F-03 (publish guard) |
| Status | Draft contract (v0.1), not implemented |

> UI: `ui-spec.md` · API: `api-spec.md` · Tests (STS): `tests.md` §5 (F-06).

### Feature design
**Purpose.** An owner corrects, removes or clones their own survey **while it is still a draft**.

**Actors.** Owning Owner (all actions). Respondent and anonymous users have no access (D-03).

**Preconditions.** Session valid (Lab 7 two-part session policy, NFR-06); survey exists; caller is role `owner`.

**Main flow (edit).**
1. Owner opens `/owner/surveys/:id/edit`, changes title/description/questions.
2. `PUT /api/owner/surveys/{id}` validates the full definition (BR-05, D-04) in one transaction: delete old questions/options, insert the new set, update title/description.
3. 200 with the updated survey; UI returns to the detail page.

**Main flow (delete).** Owner confirms → `DELETE /api/owner/surveys/{id}` → conditional delete of the draft and its questions/options (cascade) → 204; list refreshes.

**Main flow (duplicate).** Owner activates Duplicate → `POST /api/owner/surveys/{id}/duplicate` → 201 with a new `draft` copy (title becomes `<original title> (copy)`, truncated/validated against the 200-char title limit — confirmed D-02), questions/options copied in order with fresh IDs, `published_at = null`, no responses, eligibility reset to `all` (D-13).

**Alternate flows.**
* Publish/delete race: both run the status guard inside the transaction; the loser gets 409 and no change (D-01).
* Concurrent duplicate: allowed (both copies are independent new rows).
* Invalid edited definition (0 or >20 questions, blank title, bad options) → 422 with `fields[]`, **nothing stored** (old structure preserved).

**Business rules / decisions.** D-01, D-02, D-03, D-04 (see table above). Title ≤ 200 chars, description ≤ 2000, 1–20 questions, per-question rules per BR-05.

**Permissions.** Own draft only: owning Owner ✔; other Owner → 404; Respondent → 403; anonymous → 401 (D-03). Client-sent `ownerId`/`status`/`mode` ignored.

**Failure / boundary cases.** edit published; delete published; duplicate published (all 409); other owner's id (404); respondent (403); no cookie (401); non-numeric id (404); 200-char title ok / 201 rejected; 20 questions ok / 21 rejected; fault mid-transaction (rollback).

### Data model changes
**No schema change needed.** Uses existing `surveys`, `questions`, `question_options` tables and cascade deletes; status guard on `surveys.status`. (Eligibility copy behaviour in duplicate is implemented with F-09's table when it exists.)

### API endpoints
| Method & path | Auth | Request | Success | Errors |
|---|---|---|---|---|
| `PUT /api/owner/surveys/{id}` | owner (own, draft) | `{title, description?, questions:[{text,type,options?,minSelections?,maxSelections?}]}` | 200 `{survey}` | 401; 403 (role); 404 (unknown/other owner/non-numeric); 409 `INVALID_STATE_TRANSITION` (not draft); 422 `VALIDATION_ERROR` |
| `DELETE /api/owner/surveys/{id}` | owner (own, draft) | – | 204 | 401; 403; 404; 409 (not draft) |
| `POST /api/owner/surveys/{id}/duplicate` | owner (own, draft) | – | 201 `{survey}` (new draft copy) | 401; 403; 404; 409 (not draft) |

Examples: `api-spec.md` §F-06. Note for implementation: `server/src/app.js` CORS `Allow-Methods` currently lists `GET, POST, OPTIONS`; adding `PUT, DELETE` is required only for split-origin dev (production serves UI and API same-origin).

### Validation, boundaries, permissions, concurrency
* Exact boundaries: title trim → non-empty, ≤ 200; description ≤ 2000; questions 1–20; BR-05 per question (re-applied by D-04).
* Status boundary: `draft` only (D-01); the status check and the write happen in **one transaction** (conditional update on `status='draft'`), so publish-vs-edit and publish-vs-delete races resolve to exactly one winner (409 for the loser, no partial rows).
* Atomicity (NFR-05): if any question/option write fails, the whole edit rolls back and the previous structure remains.

### Acceptance criteria
| AC | Given | When | Then |
|---|---|---|---|
| AC-F06-01 | Owner's own survey in `draft` with a valid edited body (new title + 2 questions) | `PUT /api/owner/surveys/{id}` | 200; persisted survey has the new title and exactly the new question set in order; old questions/options gone |
| AC-F06-02 | A `published` survey | edit, delete or duplicate called | 409 `INVALID_STATE_TRANSITION` each time; status, structure and response rows unchanged |
| AC-F06-03 | A `closed` survey | edit, delete or duplicate called | 409 `INVALID_STATE_TRANSITION`; nothing changed |
| AC-F06-04 | Another owner's draft | any F-06 endpoint called by the non-owning owner | 404 with no survey data in the body |
| AC-F06-05 | A respondent session / no session | any F-06 endpoint | 403 / 401 respectively; no data |
| AC-F06-06 | Owner's own `draft` | `DELETE /api/owner/surveys/{id}` | 204; survey, its questions and options removed; subsequent GET detail → 404; list no longer shows it |
| AC-F06-07 | Owner's own `draft` with 2 questions | `POST .../duplicate` | 201; new id ≠ original; status `draft`; questions/options copied in order with new ids; original unchanged; the copy has zero responses |
| AC-F06-08 | Edit body violating BR-05 (blank title, 0 questions, 21 questions, single_choice with 1 option) | `PUT` | 422 `VALIDATION_ERROR` naming the field; **no** rows changed (old structure intact) |
| AC-F06-09 | Fault injected during the question re-insert of an edit | `PUT` | safe 500/422 envelope, no stack trace; survey still has its original structure (atomic rollback) |
| AC-F06-10 | Owner opens their draft detail in the UI | use Edit, Delete (with confirmation) and Duplicate controls | loading/success/error states render; validation errors appear next to the field; buttons are hidden or disabled for non-draft surveys (convenience only — backend still returns 409) |

### Unchanged Sprint 1 behaviour (protecting tests)
Create/list/detail (AC-F02-01..10, TC-F02-01..15), publish (AC-F03-01..09, TC-F03-01..11), other-owner **403 on GET detail** (TC-F02-09), role guard 401/403 (TC-F01-07, TC-F01-10, TC-INT-01), atomic create (TC-F02-12).

### Definition of Done (feature)
- [ ] Contract reviewed by Student A with a specific finding recorded.
- [ ] All `TC-F06-*` executed with output kept; AC-F06-01, 06, 07 written failing first (TDD evidence).
- [ ] Negative, boundary and role/ownership cases passing (409/404/403/401/422).
- [ ] Persistence verified through the real test DB, including the race guard (publish vs delete).
- [ ] Sprint 1 protecting tests still pass (TC-F02-*, TC-F03-*, TC-INT-01).
- [ ] `api-spec.md`, `ui-spec.md`, `tests.md` and `traceability.md` rows updated with executed results.
- [ ] No code changes outside the F-06 modules; no secrets in Git.

### Completion evidence
| Item | Value |
|---|---|
| Failing-test commit | |
| Implementation commit | |
| Test command / result / counts | |
| PR link, reviewer, review note | |

### Revision history
| Version | Date | Change | Reason |
|---|---|---|---|
| v0.1 | 2026-12-09 | Initial Sprint 2 contract (D-01..D-04) | Issue #74 |

---

## F-07 Additional question types (free-text, multi-select)

| Item | Value |
|---|---|
| Feature | F-07 |
| Issue / branch | S2-02 (#75) → `feat/issue-75-f06-f07` |
| Owner → reviewer | Student B → Student A |
| Linked requirements | FR-14, BR-05 (extended), BR-06 (extended), BR-02, NFR-03, NFR-09 |
| Depends on | F-02 (definition), F-04 (submission), F-05 (summary) |
| Status | Draft contract (v0.1), not implemented |

> UI: `ui-spec.md` · API: `api-spec.md` · Tests (STS): `tests.md` §5 (F-07).

### Feature design
**Purpose.** Owners ask free-text and multi-select questions; respondents answer them; the summary aggregates the new types.

**Actors.** Owning Owner (definition, summary), Respondent (answering).

**Preconditions.** Valid session; survey exists; for answering the survey is `published` and the respondent eligible (F-09).

**Main flow.**
1. Owner adds a question with type `free_text` (no options) or `multi_select` (2–10 options + optional `minSelections`/`maxSelections`) via create or edit (F-06).
2. Respondent opens `/surveys/:id`, sees a text area (free_text) or checkbox group (multi_select), submits with the rest of the answers.
3. API validates per D-05/D-06 and stores one answer row per question (same `UNIQUE(response_id, question_id)`).
4. Owner opens the summary: `multi_select` shows per-option count + percent, `free_text` shows an answer count.

**Alternate flows.**
* Empty/whitespace free_text or > 1000 chars → 422 naming the question; nothing stored.
* `multi_select` with duplicate option id, unknown option id, fewer than `minSelections` or more than `maxSelections` selections → 422; nothing stored.
* `minSelections > maxSelections > optionCount` at definition time → 422 (create/edit).
* Definition with `single_choice`/`rating` behaves exactly as Sprint 1 (D-07).

**Business rules / decisions.** D-05, D-06, D-07, D-08, D-09. BR-05 extended: `free_text` has no options; `multi_select` has 2–10 options, each label non-empty ≤ 200 chars. BR-06 extended: a free_text answer is a string ≤ 1000 chars (trimmed, non-empty); a multi_select answer is a non-empty set of that question's option ids within the selection-count bounds.

**Permissions.** Definition: owner only (unchanged F-02/F-06 rules). Answering: respondent only, published + eligible. Summary: owning owner only. Free-text raw values are readable **only** through F-10 (never in F-05).

**Failure / boundary cases.** 1000 vs 1001 chars; empty string; options 1 vs 2 vs 10 vs 11; selections 0 when min=1; selections = option count; duplicated id; id of another question; unknown id; rating regression values 0/6/3.5/"a" still 422.

### Data model changes
Migration (additive, forward-only per SDS §4.1) `006_question_types`:
* `questions.type` CHECK extended to `IN ('single_choice','rating','free_text','multi_select')`.
* `answers.text_value TEXT NULL` (free_text) — new CHECK requires **exactly one** of `option_id`, `rating_value`, `text_value` non-null (single-choice/rating rows keep their current shape).
* `multi_select` answers reuse the existing `answers` row with `option_id` for a single selection; **multi-selection is stored in a new join table** `answer_options (answer_id, option_id, UNIQUE(answer_id, option_id))`, with `answers.option_id` kept nullable for single_choice compatibility.
* `mode` unchanged (`CHECK mode='identified'`, D-09).

### API endpoints
| Method & path | Auth | Change | Success | Errors |
|---|---|---|---|---|
| `POST /api/owner/surveys` | owner | accepts `type: "free_text"` / `"multi_select"` (+ `minSelections`/`maxSelections`) | 201 `{survey}` | 401, 403, 422 (bounds above) |
| `PUT /api/owner/surveys/{id}` (F-06) | owner | same question shapes | 200 `{survey}` | as F-06 + 422 |
| `POST /api/surveys/{id}/responses` | respondent | answers may carry `{questionId, text}` or `{questionId, optionIds:[…]}` | 201 `{response}` | 401, 403, 404, 409, 422 (`fields[]` names the question) |
| `GET /api/owner/surveys/{id}/summary` | owner | adds `multi_select` `{optionId,label,count,percent}` (percent = `count/responseCount×100`, 1 decimal, may not sum to 100) and `free_text` `{answerCount}` | 200, `Cache-Control: no-store` | 401, 403, 404 |

No new endpoint paths. Examples: `api-spec.md` §F-07.

### Validation, boundaries, permissions, concurrency
* free_text: trim → non-empty; length measured **after** trim; boundary: 1000 accepted, 1001 rejected (D-05).
* multi_select: options 2–10 (BR-05); default `minSelections=1`, `maxSelections=optionCount`; explicit values must satisfy `1 ≤ min ≤ max ≤ optionCount` else 422; selections unique, each option must belong to that question (D-06).
* Storage is one transaction per submission (unchanged F-04 rule, NFR-05): answer row + `answer_options` rows commit together or not at all.
* Summary reads grouped counts only (TC-F05-12 performance guard still applies).

### Acceptance criteria
| AC | Given | When | Then |
|---|---|---|---|
| AC-F07-01 | Owner session, valid body containing one `free_text` question | `POST /api/owner/surveys` | 201; question stored with `type='free_text'`, no options |
| AC-F07-02 | Body with a `multi_select` question having 2 options | create | 201; persisted with options. With 1 option or 11 options → 422 and nothing stored |
| AC-F07-03 | Published survey with a free_text question; respondent submits `"  hello  "` | submit | 201; stored value trimmed to `"hello"` |
| AC-F07-04 | Same question; submits `""`, `"   "`, or a 1001-char string | submit | 422 naming that question; no rows stored |
| AC-F07-05 | multi_select (options A,B,C; min 1 max 3); submits `{A}`, `{A,B,C}` | submit | 201 each; stored selections match |
| AC-F07-06 | Same question; submits duplicate `{A,A}`, unknown option id, `{A,B}` when `minSelections=3`, 4 selections when `maxSelections=3` | submit | 422 each with `fields[]`; no rows stored |
| AC-F07-07 | Definition with `minSelections=4`, `maxSelections=2` (or `maxSelections > optionCount`) | create or edit | 422; nothing stored |
| AC-F07-08 | Regression: single_choice with 1 option / rating value 0, 6, 3.5, `"a"` | create / submit | 422 exactly as in Sprint 1 (AC-F02-04/05, AC-F04-07 still hold) |
| AC-F07-09 | Summary of 3 respondents, multi_select option counts 2/1/0 and free_text answers 3 | `GET .../summary` | percents `66.7 / 33.3 / 0.0` (= count/3×100, 1 decimal, need not sum to 100); free_text shows `answerCount: 3` and **no** text values |
| AC-F07-10 | Summary JSON for a survey containing free_text answers | inspect body recursively | no key contains a respondent's free-text string; no respondent identifiers (BR-07 intact) |
| AC-F07-11 | Client sends `mode:"anonymous"` or `status:"published"` with a new-type question | create | ignored; stored survey is `identified` + `draft` (D-09, AC-F02-08 regression) |
| AC-F07-12 | UI: create/edit form with the new types; respondent answer form; owner summary | interact | type selector offers `free_text`/`multi_select`; textarea and checkbox group render with inline errors; summary shows multi_select count/% rows and a free_text answer count; loading/empty/error states present |

### Unchanged Sprint 1 behaviour (protecting tests)
single_choice/rating validation (TC-F02-03..07, TC-F04-06..10), summary percent rule for single_choice (TC-F05-03, TC-F05-10, largest-remainder unchanged), summary privacy (TC-F05-07, TC-INT-07), `generatedAt`/`no-store` (TC-F05-11), submission transaction + duplicate guard (TC-F04-03, TC-F04-04, TC-F04-15), role matrix (TC-INT-01).

### Definition of Done (feature)
- [ ] Contract reviewed by Student A with a specific finding recorded.
- [ ] All `TC-F07-*` executed with output kept; AC-F07-04, 06 written failing first (TDD evidence).
- [ ] Migration applies on an empty DB and on top of Sprint 1 + Lab 7 migrations; seed still idempotent.
- [ ] Summary extension covered by unit tests (percent rule for multi_select; free_text count only).
- [ ] Sprint 1 protecting tests still pass (TC-F02-*, TC-F04-*, TC-F05-*, TC-INT-07).
- [ ] Docs updated (`api-spec.md`, `ui-spec.md`, `tests.md`, `traceability.md`) with executed results.
- [ ] No secrets in Git; no Sprint 3 (anonymous mode) code.

### Completion evidence
| Item | Value |
|---|---|
| Failing-test commit | |
| Implementation commit | |
| Test command / result / counts | |
| PR link, reviewer, review note | |

### Revision history
| Version | Date | Change | Reason |
|---|---|---|---|
| v0.1 | 2026-12-09 | Initial Sprint 2 contract (D-05..D-09) | Issue #74 |

---

## F-08 Close survey (BR-11)

| Item | Value |
|---|---|
| Feature | F-08 |
| Issue / branch | S2-03 (#76) → `feat/issue-76-f08-f09` |
| Owner → reviewer | Student A → Student B |
| Linked requirements | FR-13, BR-11, BR-02, BR-03 (transition discipline), NFR-03, NFR-09 |
| Depends on | F-03 (publish) |
| Status | Draft contract (v0.1), not implemented |

> UI: `ui-spec.md` · API: `api-spec.md` · Tests (STS): `tests.md` §5 (F-08).

### Feature design
**Purpose.** The owner stops data collection by moving `published → closed`, completing the state machine (DEC-08) without losing collected data.

**Actors.** Owning Owner (close), Respondent (no longer able to submit), System (keeps existing rows).

**Preconditions.** Valid session; survey exists and is `published`.

**Main flow.**
1. Owner opens `/owner/surveys/:id`, clicks **Close**, confirms the dialog ("new responses will be rejected; existing responses and the summary remain").
2. `POST /api/owner/surveys/{id}/close` performs a conditional update `WHERE status='published'` setting `status='closed'`, `closed_at = now` (D-10).
3. 200 with the updated survey; badge shows `closed`.

**Alternate flows.**
* Draft → close: 409 `INVALID_STATE_TRANSITION` (must publish first).
* Already closed (including a concurrent double close): 409; `closed_at` unchanged.
* Respondent tries to submit after close: 409 `SURVEY_NOT_OPEN`, **no response row** even if the request raced the close (status read inside the submit transaction, D-12).

**Business rules / decisions.** D-10, D-11, D-12. BR-11: owner-only, `published → closed`, closed rejects responses. BR-02: responses accepted only while `published`.

**Permissions.** Close: owning Owner only; other Owner → 404; Respondent → 403; anonymous → 401 (D-11). Summary stays available to the owner for any status (AC-F05 unchanged).

**Failure / boundary cases.** close twice; close draft; close other owner's; close unknown/non-numeric id; two concurrent closes; submit concurrent with close; UI confirm cancel (no request).

### Data model changes
Migration `007_surveys_closed_at`: `surveys.closed_at TIMESTAMP(3) NULL` (set only by the close transition; `published_at` untouched). Status CHECK already allows `closed`.

### API endpoints
| Method & path | Auth | Request | Success | Errors |
|---|---|---|---|---|
| `POST /api/owner/surveys/{id}/close` | owner (own, published) | – | 200 `{survey}` with `status:"closed"`, `closedAt` set | 401; 403 (role); 404 (unknown/other owner/non-numeric); 409 `INVALID_STATE_TRANSITION` (draft or already closed); 422 (only if id malformed rules require) |

Example: `api-spec.md` §F-08.

### Validation, boundaries, permissions, concurrency
* Transition boundary: exactly `published → closed`; `>=` style guards are not needed — the conditional `UPDATE … WHERE id = ? AND status = 'published'` returning 0 rows ⇒ 409 (D-10).
* Concurrency: two simultaneous closes → one 200, one 409, single `closed_at` value. Submit racing close → the submit transaction re-reads status; if it sees `closed`, it aborts with 409 and writes nothing (D-12).
* Performance/concurrency: submission intentionally locks the survey row with `SELECT … FOR UPDATE`, serializing submissions for that survey so a concurrent close cannot let a response through after `closed_at` is set. This queues same-survey submissions behind one another.
* Existing data: no rows are deleted or modified except `surveys.status/closed_at`; `responses`/`answers` untouched (NFR-05 inverse: close is not destructive).

### Acceptance criteria
| AC | Given | When | Then |
|---|---|---|---|
| AC-F08-01 | Owner's own `published` survey with responses | `POST .../close` | 200; `status='closed'`, `closed_at` set (ISO-8601), persisted on re-GET; `published_at` unchanged |
| AC-F08-02 | The same published survey | two close requests sent concurrently | exactly one 200 and one 409; one `closed_at` value; status `closed` |
| AC-F08-03 | A `draft` survey / an already `closed` survey | close called | 409 `INVALID_STATE_TRANSITION` each; status and `closed_at` unchanged |
| AC-F08-04 | Another owner's published survey / respondent session / no session | close called | 404 / 403 / 401 respectively; survey unchanged; no data in body |
| AC-F08-05 | A survey just closed (including a request racing the close) | respondent submits a valid response | 409 `SURVEY_NOT_OPEN`; **zero** new `responses`/`answers` rows |
| AC-F08-06 | Responses collected before close | after close, GET `api/responses/{id}` (own) and count rows | all pre-close responses still readable; row count unchanged |
| AC-F08-07 | Closed survey with 3 responses | owner requests summary | 200 with the same counts/percentages as before close (`responseCount` unchanged) |
| AC-F08-08 | Closed survey | respondent requests `GET /api/surveys` and `GET /api/surveys/{id}` | not listed; detail → 404 (existing F-03 behaviour, AC-F03-06 regression) |
| AC-F08-09 | Owner detail page in the UI | click Close and confirm | confirmation shown; badge updates to `closed`; Close hidden/disabled afterwards; loading/error states present; cancel sends no request |

### Unchanged Sprint 1 behaviour (protecting tests)
Publish transitions (TC-F03-01..05), draft/closed invisibility to respondents (TC-F03-07, TC-F03-08), submit-to-closed rejection (TC-F04-05, which used the seeded `S-CLOSED`), summary any-status rule (TC-F05-05, AC-F05-07 note), role matrix (TC-INT-01), session policy (TC-F01-16..23).

### Definition of Done (feature)
- [ ] Contract reviewed by Student B with a specific finding recorded.
- [ ] All `TC-F08-*` executed with output kept; AC-F08-02 and AC-F08-05 written failing first (TDD evidence for the race guards).
- [ ] Conditional-update guard verified by experiment: removing `WHERE status='published'` fails TC-F08-02/03.
- [ ] Concurrency run repeated ≥ 20× without flake (pattern of TC-F04-04).
- [ ] Sprint 1 protecting tests still pass (TC-F03-*, TC-F04-05, TC-F05-*).
- [ ] Docs updated with executed results; traceability BR-11 row filled.
- [ ] No secrets in Git.

### Completion evidence
| Item | Value |
|---|---|
| Failing-test commit | |
| Implementation commit | |
| Test command / result / counts | |
| PR link, reviewer, review note | |

### Revision history
| Version | Date | Change | Reason |
|---|---|---|---|
| v0.1 | 2026-12-09 | Initial Sprint 2 contract (D-10..D-12) | Issue #74 |

---

## F-09 Respondent eligibility control

| Item | Value |
|---|---|
| Feature | F-09 |
| Issue / branch | S2-03 (#76) → `feat/issue-76-f08-f09` |
| Owner → reviewer | Student A → Student B |
| Linked requirements | FR-15, BR-10 (replaced), BR-04 (draft-only edits), BR-08, NFR-03, NFR-09 |
| Depends on | F-04 (submission), F-08 (close), F-02/F-06 (draft definition) |
| Status | Draft contract (v0.3), not implemented |

> UI: `ui-spec.md` · API: `api-spec.md` · Tests (STS): `tests.md` §5 (F-09).

### Feature design
**Purpose.** Replace the Sprint 1 assumption BR-10 ("any logged-in respondent") with an owner-controlled eligibility policy: **all respondents** (default) or a **selected list** of respondent accounts.

**Contract revision (v0.3, 2026-12-11).** The owner needs a respondent list to choose eligible users, and eligibility must be settable when creating a survey. `GET /api/owner/surveys/respondents` is owner-only and returns only `{respondents:[{id, displayName, email}]}` (401/403; no passwords/hashes, roles, sessions, or tokens). The owner create page includes the same all/selected picker as draft edit.

**Status: pending teammate confirmation.**

**Actors.** Owning Owner (configure), Respondent (visibility depends on eligibility).

**Preconditions.** Valid session; survey exists; for configuration the survey is `draft` (D-14).

**Main flow.**
1. Owner opens `/owner/surveys/new` or a draft's `/owner/surveys/:id/edit`, chooses "All respondents" or "Selected respondents" and, for selected mode, picks accounts from the owner-only respondents list.
2. Creating with default `all` needs no eligibility PUT; selected mode creates the survey, then `PUT /api/owner/surveys/{id}/eligibility` validates ids (D-16) and stores the mode + rows in one transaction, guarded by `status='draft'` (D-14).
3. If the selected-mode PUT fails after creation, the owner is sent to that draft's edit page with an error explaining that creation succeeded but eligibility was not saved.
4. Respondents see the survey in `GET /api/surveys` only if eligible (mode `all`, or their id in the list).

**Alternate flows.**
* Change attempt on published/closed survey → 409, nothing stored.
* Unknown id / owner-role id in the list → 422 with `fields[]`, nothing stored.
* > 200 ids → 422 (D-13).
* Ineligible respondent opens `/surveys/{id}` directly → 404; submits → 404, no rows (D-15).

**Business rules / decisions.** D-13, D-14, D-15, D-16. BR-15 semantics: eligibility is evaluated server-side from the session user, never from the request (BR-08).

**Permissions.** Configure: owning Owner only (other Owner → 404, Respondent → 403, anonymous → 401). Visibility: eligible respondents only; ineligible behaves exactly like a non-existent survey (404, no data).

**Failure / boundary cases.** empty list with mode `selected` (→ 422, must keep ≥ 1 id); 200 vs 201 ids; duplicate ids in the body (de-duplicated or 422 — spec: **422** for duplicates to keep input strict); owner id in list; non-numeric id; eligibility change racing publish (one transaction each, status guard decides).

### Data model changes
Migration `008_survey_eligibility` (additive):
* `surveys.eligibility_mode VARCHAR NOT NULL DEFAULT 'all'` with `CHECK (eligibility_mode IN ('all','selected'))`.
* New table `survey_eligibilities (survey_id INT FK → surveys CASCADE, respondent_id INT FK → users, UNIQUE(survey_id, respondent_id))` — rows exist only when mode = `selected`.
* Index `responses(respondent_id)` (also serves F-11).

### API endpoints
| Method & path | Auth | Request | Success | Errors |
|---|---|---|---|---|
| `GET /api/owner/surveys/respondents` | owner only | – | 200 `{respondents:[{id, displayName, email}]}`; no sensitive account fields | 401; 403 |
| `GET /api/owner/surveys/{id}/eligibility` | owner (own) | – | 200 `{mode, respondentIds:[…]}` | 401, 403, 404 |
| `PUT /api/owner/surveys/{id}/eligibility` | owner (own, draft) | `{mode:"all"|"selected", respondentIds:[int]}` | 200 `{eligibility}` | 401, 403, 404, 409 (not draft), 422 (ids/size/list rules) |
| `GET /api/surveys` (behaviour change) | respondent | – | 200; list filtered by eligibility | 401, 403 (owner) |
| `GET /api/surveys/{id}` (behaviour change) | respondent | – | 200 for eligible; **404** for ineligible | 401, 403, 404 |
| `POST /api/surveys/{id}/responses` (behaviour change) | respondent | – | 201 for eligible; **404** for ineligible (before any write) | as before + 404 for ineligible |

Example: `api-spec.md` §F-09.

### Validation, boundaries, permissions, concurrency
* `mode='selected'` requires 1–200 ids (boundary: 200 ok, 201 → 422; 0 → 422), each unique, existing, and role `respondent`; otherwise 422 with `fields[]` (D-13, D-16).
* Configuration write runs in one transaction with a conditional status guard (`status='draft'`); racing publish → one of them gets 409 and the stored state is consistent (never a `selected` list written after publish).
* Submission checks existence under the survey-row lock before eligibility, then checks status and writes in the same transaction. Unknown and ineligible surveys return the same `404 NOT_FOUND` body, so this implementation order is not observable and still prevents an existence leak.

### Acceptance criteria
| AC | Given | When | Then |
|---|---|---|---|
| AC-F09-01 | Survey with default eligibility (`all`) | any respondent lists surveys | survey appears in `GET /api/surveys`; detail and submit work (Sprint 1 behaviour preserved) |
| AC-F09-02 | Owner's `draft` survey; valid body `{mode:"selected", respondentIds:[r1,r2]}` | `PUT .../eligibility` | 200; persisted mode `selected` with exactly those respondent ids; GET returns them |
| AC-F09-03 | A `published` or `closed` survey | eligibility change attempted | 409 `INVALID_STATE_TRANSITION`; stored eligibility unchanged |
| AC-F09-04 | `mode:"selected"` list containing r1 only; respondent r2 (logged in) | list surveys, open detail, submit | survey absent from the list; detail → 404; submit → 404 with **zero** response rows; body has no survey data |
| AC-F09-05 | Same survey, respondent r1 (in the list), survey `published` | list, detail, submit valid answers | 200 list item; 200 detail; 201 submit |
| AC-F09-06 | Eligibility body with an unknown id, an `owner`-role id, a duplicate id, a non-numeric id, or 201 ids | `PUT .../eligibility` | 422 `VALIDATION_ERROR` with `fields[]` in every case; nothing stored |
| AC-F09-07 | Eligibility body with exactly 200 valid respondent ids | `PUT` | 201-style success (200) and all 200 stored |
| AC-F09-08 | Another owner / respondent session / no session | any eligibility endpoint | 404 / 403 / 401 respectively; nothing stored or returned |
| AC-F09-09 | UI: eligibility editor in owner create/edit screens; respondent list/detail with an ineligible survey URL | interact | radio "All/Selected" + account picker with inline errors; all-mode create sends no eligibility PUT; failed selected-mode save recovers to draft edit with an error; control disabled when not draft (convenience only); respondent hitting an ineligible URL sees the standard "not found" state; loading/empty/error states present |

### Unchanged Sprint 1 behaviour (protecting tests)
Default-all visibility (TC-F03-07, TC-F04-01), publish flow (TC-F03-01..06), duplicate prevention (TC-F04-03/04), role matrix (TC-INT-01), owner isolation (TC-F02-06/09). BR-10's Sprint 1 test rows (TC-F04-01, TC-E2E-01) stay valid because the default mode is `all`.

### Definition of Done (feature)
- [ ] Contract reviewed by Student B with a specific finding recorded.
- [ ] All `TC-F09-*` executed with output kept; AC-F09-04 and AC-F09-06 written failing first (TDD evidence).
- [ ] Migration applies cleanly on top of Sprint 1 + Lab 7 + F-06..F-08 migrations; seed sets `eligibility_mode='all'`.
- [ ] Negative/role/ownership cases passing (404/403/401/409/422).
- [ ] Sprint 1 protecting tests still pass.
- [ ] Docs updated with executed results; `traceability.md` BR-10 row marked replaced-by-F-09.
- [ ] No secrets in Git.

### Completion evidence
| Item | Value |
|---|---|
| Failing-test commit | |
| Implementation commit | |
| Test command / result / counts | |
| PR link, reviewer, review note | |

### Revision history
| Version | Date | Change | Reason |
|---|---|---|---|
| v0.1 | 2026-12-09 | Initial Sprint 2 contract (D-13..D-16) | Issue #74 |
| v0.2 | 2026-12-11 | Align submission check-order description with the implementation; unknown and ineligible surveys retain the same 404 response | Issue #76 review |
| v0.3 | 2026-12-11 | Contract revision: owner respondents list and create-time eligibility picker/recovery; Status: pending teammate confirmation | Owner needs respondent selection and create-time eligibility |

---

## F-10 Raw-response access policy and viewer

| Item | Value |
|---|---|
| Feature | F-10 |
| Issue / branch | S2-04 (#77) → `feat/issue-77-f10-f11` |
| Owner → reviewer | Student A → Student B |
| Linked requirements | FR-16, BR-07 (revised), BR-09, NFR-03, NFR-07, NFR-09 |
| Depends on | F-04 (responses), F-05 (summary consistency), F-07 (free_text display) |
| Status | Draft contract (v0.2), not implemented |

> UI: `ui-spec.md` · API: `api-spec.md` · Tests (STS): `tests.md` §5 (F-10).

### Feature design
**Purpose.** Give the owning owner read access to the **raw** responses of their own surveys under the revised BR-07 policy (Sprint 1: aggregates only), while never exposing credentials or session material.

**Actors.** Owning Owner (viewer), Respondent (data subject; no access to others' rows).

**Preconditions.** Valid session; survey exists; status ∈ {`published`, `closed`} (D-17); `mode = 'identified'`.

**Main flow.**
1. Owner opens `/owner/surveys/{id}/responses` (linked from the detail page).
2. `GET /api/owner/surveys/{id}/responses?page&limit` returns a page of rows: `respondent {id, displayName, email}`, `submittedAt`, and `answers` (`questionId`, `text`, `optionIds`/`optionLabel(s)`, `ratingValue`) — newest first (D-18).
3. UI renders a table with pagination controls, empty/loading/error states.

**Alternate flows.**
* `limit > 100` → 422; `page` beyond the last → 200 `{responses:[], total}` (D-18).
* Draft survey → 409; other owner → 404; respondent → 403; anonymous → 401 (D-17, D-19).
* Survey with `mode != 'identified'` → 409 (guard for F-12; unreachable in Sprint 2, D-09/D-17).

**Business rules / decisions.** D-17, D-18, D-19, D-20. BR-07 (revised): owner sees raw responses **only** through this viewer for their own published/closed identified surveys; respondent still sees only their own response (AC-F04-10 unchanged).

**Permissions.** Owning Owner only; other Owner → 404 (no existence leak), Respondent → 403, anonymous → 401.

**Failure / boundary cases.** zero responses (200 empty + `total:0`); 1 response; exactly 20 (default page), 21 responses with limit 20 → page 2 has 1; `limit=100` ok, `limit=101` → 422; `page=0` → 422 (boundary: page ≥ 1); password/token/session keys absent; free_text present verbatim.

### Data model changes
**No schema change needed.** Reads `responses`, `answers`, `answer_options` (F-07), `question(s)`, `question_options`, `users` (displayName, email only). The index `responses(survey_id, submitted_at)` is added by the F-11 migration (shared).

### API endpoints
| Method & path | Auth | Request | Success | Errors |
|---|---|---|---|---|
| `GET /api/owner/surveys/{id}/responses?page=&limit=` | owner (own; published/closed; identified) | query `page` (default 1), `limit` (default 20, max 100) | 200 `{responses:[{responseId, respondent:{id,displayName,email}, submittedAt, answers:[…]}], page, limit, total}` | 401; 403 (role); 404 (unknown/other owner/non-numeric); 409 (draft or non-identified mode); 422 (`limit>100` or `page<1`) |

Example: `api-spec.md` §F-10.

### Validation, boundaries, permissions, concurrency
* Paging boundaries (D-18): `limit` default 20; 1–100 accepted; 101+ → 422 `VALIDATION_ERROR` with `fields[]`; `page` ≥ 1; out-of-range page → empty list + correct `total` (200).
* Read-only endpoint: no writes, no transactions needed; consistent snapshot from a single request (aggregates vs rows may differ only by concurrent submissions — the consistency AC uses a quiescent survey).
* Data minimisation (NFR-07): response JSON is built from an explicit projection; a recursive key scan finds no `passwordHash`, `tokenHash`, `session`, `revokedAt`, `lastActivityAt`.

### Acceptance criteria
| AC | Given | When | Then |
|---|---|---|---|
| AC-F10-01 | Owner's `published` identified survey with 3 responses (incl. one free_text answer) | `GET .../responses` | 200; 3 rows newest-first; each row has respondent `displayName` and `email`, `submittedAt`, and answers with question text/type, option labels, rating, and the free_text string |
| AC-F10-02 | The same response body | recursive key/value scan | no `passwordHash`, `password_hash`, token hash, `tokenHash`, `sid`, `revokedAt` or session fields anywhere |
| AC-F10-03 | Quiescent survey with 3 responses | compare F-10 `total` with F-05 `responseCount` | equal (3 = 3) — viewer and summary read the same rows (D-20) |
| AC-F10-04 | A `draft` survey / a `closed` survey with responses | viewer called | draft → 409 `INVALID_STATE_TRANSITION`; closed → 200 with its rows (D-17) |
| AC-F10-05 | Another owner's survey / respondent session / no session | viewer called | 404 / 403 / 401 respectively; no response data in any body |
| AC-F10-06 | Survey with 21 responses | `limit` default, then `limit=100`, then `limit=101`, then `page=999` | 20 rows + `total:21`; 21 rows; 422 with `fields[]`; 200 with `responses:[]` and `total:21` |
| AC-F10-07 | Response containing a free_text answer `"lab was useful"` | viewer called | the answer appears verbatim in the row (raw text only here and in the respondent's own detail — never in F-05) |
| AC-F10-08 | Identified survey fixture; mock Prisma `survey.findUnique` to return `mode: 'anonymous'` for the target survey | viewer called | 409; no rows returned (guard for F-12) |
| AC-F10-09 | Survey with zero responses | viewer called | 200 `{responses:[], total:0}` (empty state input) |
| AC-F10-10 | Owner opens the UI viewer with 21 responses | navigate pages, hit an error (intercepted 500) | table renders respondent/time/answers; pagination controls show page 1 of 2; loading and empty states render; error state offers Retry (NFR-09) |

Because D-09's database `CHECK (mode='identified')` constraint prevents persisting another mode, AC-F10-08 simulates the unsupported state at the Prisma read boundary rather than inserting a non-identified row.

### Unchanged Sprint 1 behaviour (protecting tests)
Owner summary privacy (TC-F05-07, TC-INT-07 — summary still has no raw rows), respondent read-own-only (TC-F04-12, TC-F04-13 → 403 for owner on `GET /api/responses/{id}`), role matrix (TC-INT-01), session policy (TC-F01-16..23), summary percent/refresh behaviour (TC-F05-01..22).

### Definition of Done (feature)
- [ ] Contract reviewed by Student B with a specific finding recorded.
- [ ] All `TC-F10-*` executed with output kept; AC-F10-05 and AC-F10-06 written failing first (TDD evidence).
- [ ] Privacy key-scan test passes (AC-F10-02) and is listed in the results table.
- [ ] Consistency check AC-F10-03 automated against F-05 fixtures.
- [ ] Sprint 1 protecting tests still pass (TC-F04-12/13, TC-F05-07, TC-INT-07).
- [ ] Docs updated with executed results; `srs.md` BR-07 and Q-04 recorded as revised/resolved (CHG-04).
- [ ] No secrets in Git; no CSV/anonymous code (Sprint 3).

### Completion evidence
| Item | Value |
|---|---|
| Failing-test commit | |
| Implementation commit | |
| Test command / result / counts | |
| PR link, reviewer, review note | |

### Revision history
| Version | Date | Change | Reason |
|---|---|---|---|
| v0.1 | 2026-12-09 | Initial Sprint 2 contract (D-17..D-20) | Issue #74 |
| v0.2 | 2026-12-12 | Clarified that AC-F10-08 mocks an unsupported mode at the Prisma read boundary because the database constraint permits only `identified` | CHG-07, issue #77 |

---

## F-11 Respondent response history

| Item | Value |
|---|---|
| Feature | F-11 |
| Issue / branch | S2-04 (#77) → `feat/issue-77-f10-f11` |
| Owner → reviewer | Student B → Student A |
| Linked requirements | FR-17, BR-07 (respondent part), BR-08, NFR-03, NFR-09 |
| Depends on | F-04 (responses) |
| Status | Draft contract (v0.1), not implemented |

> UI: `ui-spec.md` · API: `api-spec.md` · Tests (STS): `tests.md` §5 (F-11).

### Feature design
**Purpose.** A respondent can list and re-read the responses they have submitted.

**Actors.** Respondent (own data only); Owner has no access (D-22).

**Preconditions.** Valid session with role `respondent`.

**Main flow.**
1. Respondent opens `/responses` → `GET /api/responses?page&limit`.
2. API filters by the **session** respondent id (client ids ignored), orders by `submittedAt` desc, returns `{responseId, surveyId, title, submittedAt}` per row plus `page/limit/total` (D-18, D-21).
3. Row links to `/responses/:id` (existing F-04 detail, own only).

**Alternate flows.**
* No responses → 200 `{responses:[],total:0}` + UI empty state "You have not answered any survey yet" (D-23).
* Survey later closed → row stays listed (D-24).
* Owner calls the list endpoint → 403; other respondent calls detail → 403 (D-22).
* Draft-only deletion (D-01/D-25) guarantees listed surveys still exist, so titles never dangle.

**Business rules / decisions.** D-18, D-21, D-22, D-23, D-24, D-25. BR-07: respondent sees only their own data. BR-08: identity from session only.

**Permissions.** List/detail: respondent only; Owner → 403 (both endpoints); other respondent on detail → 403; anonymous → 401.

**Failure / boundary cases.** zero/one/21 responses paging; other respondent's detail id; owner calling list; `page=0`/`limit=101` → 422; non-numeric detail id → 404; response of a now-closed survey.

### Data model changes
**No schema change needed.** Migration `008_survey_eligibility` (F-09) also adds `@@index([respondentId, submittedAt])` on `responses` to serve this list; no other new columns.

### API endpoints
| Method & path | Auth | Request | Success | Errors |
|---|---|---|---|---|
| `GET /api/responses?page=&limit=` | respondent | query `page` (default 1), `limit` (default 20, max 100) | 200 `{responses:[{responseId,surveyId,title,submittedAt}], page, limit, total}` (own only, newest first) | 401; 403 (owner role); 422 (`limit>100`, `page<1`) |
| `GET /api/responses/{id}` (existing F-04) | respondent (own) | – | 200 unchanged | 401; 403 (other respondent/owner); 404 unchanged |

Example: `api-spec.md` §F-11.

### Validation, boundaries, permissions, concurrency
* Same paging rules as D-18 (one rule, tested twice).
* Filter is applied in the query from `req.user.id`; a `respondentId` query/body parameter is ignored (BR-08, AC-F04-11 pattern).
* Read-only; no transactions. Ordering ties broken by `id` desc for determinism.

### Acceptance criteria
| AC | Given | When | Then |
|---|---|---|---|
| AC-F11-01 | Respondent r1 with 3 responses (oldest first: t1 < t2 < t3) | `GET /api/responses` | 200; exactly 3 items, newest (`t3`) first; each item has `responseId`, `surveyId`, `title`, `submittedAt` only |
| AC-F11-02 | Respondent with 21 responses | default page, `page=2`, `page=3`, `limit=101` | 20 rows (`total:21`); 1 row; 0 rows with `total:21` (empty page, 200); 422 |
| AC-F11-03 | Respondent with no responses | `GET /api/responses` | 200 `{responses:[],total:0}`; UI shows "You have not answered any survey yet" (D-23) |
| AC-F11-04 | Respondent r1's response id; session of r2 / session of an owner / no session | `GET /api/responses/{id}` | 403 / 403 / 401 respectively, body without answers (D-22, AC-F04-10 regression) |
| AC-F11-05 | Response to a survey that is now `closed` | list own responses | row still present with its title (D-24) |
| AC-F11-06 | Request carrying `?respondentId=<other>` or a body field | `GET /api/responses` | ignored; only session-owned rows returned (BR-08) |
| AC-F11-07 | Fresh respondent who then submits one response | list before and after | before: empty; after: exactly 1 row, newest first (persistence journey) |
| AC-F11-08 | Owner session | `GET /api/responses` | 403 `FORBIDDEN`, no response data |
| AC-F11-09 | UI `/responses` screen | open with 0, 1 and 21 responses; then an intercepted 500 | empty state, single row, paginated list; loading state while fetching; error state with Retry; rows link to `/responses/:id`; no horizontal scroll at 375 px |

### Unchanged Sprint 1 behaviour (protecting tests)
Read-own detail (TC-F04-02, TC-F04-12, TC-F04-13), `myResponseId` marker (TC-F04-17), duplicate guard (TC-F04-03/04), role matrix (TC-INT-01), session policy (TC-F01-16..23), deletion remains draft-only so no cascade risk (AC-F06-06, D-25).

### Definition of Done (feature)
- [ ] Contract reviewed by Student A with a specific finding recorded.
- [ ] All `TC-F11-*` executed with output kept; AC-F11-04 and AC-F11-06 written failing first (TDD evidence).
- [ ] Empty state and pagination verified in E2E (AC-F11-03, AC-F11-09).
- [ ] Sprint 1 protecting tests still pass (TC-F04-02/12/13/17).
- [ ] Docs updated with executed results; `traceability.md` FR-17 row filled.
- [ ] No secrets in Git.

### Completion evidence
| Item | Value |
|---|---|
| Failing-test commit | |
| Implementation commit | |
| Test command / result / counts | |
| PR link, reviewer, review note | |

### Revision history
| Version | Date | Change | Reason |
|---|---|---|---|
| v0.1 | 2026-12-09 | Initial Sprint 2 contract (D-21..D-25) | Issue #74 |
