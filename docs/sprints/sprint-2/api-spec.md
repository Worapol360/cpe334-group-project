# Sprint 2 API Specification

| Item | Value |
|---|---|
| Sprint | 2 (F-06 … F-11) |
| Version | v0.3 |
| Date | 2026-12-11 |
| Status | **Draft** |
| Authors | Student A (Worapol360), Student B (aranedlek) |
| Related | `feature-specs.md`, `ui-spec.md`, `tests.md` (this folder); `../../system-sds.md` §6 (conventions, error envelope, status policy, endpoint catalogue), §7 (role matrix) |

Conventions, error envelope and HTTP status policy are inherited from `../../system-sds.md` §6 (updated for Sprint 2): success `200/201/204`; errors `{ "error": { "code", "message", "fields"? } }` with `401 UNAUTHENTICATED|INVALID_CREDENTIALS`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 DUPLICATE_RESPONSE|SURVEY_NOT_OPEN|INVALID_STATE_TRANSITION`, `422 VALIDATION_ERROR`, `500 INTERNAL_ERROR`. **No new error codes are introduced in Sprint 2.** Identity and role always come from the session (Lab 7 policy: `SESSION_IDLE_MINUTES` sliding idle + `SESSION_ABSOLUTE_MINUTES` absolute ceiling, both enforced by `loadSession`, which renews `last_activity_at` on every successful authenticated request); client-sent `ownerId`, `respondentId`, `role`, `status`, `mode` are ignored.

ID ranges: AC-F06-01..10, AC-F07-01..12, AC-F08-01..09, AC-F09-01..09, AC-F10-01..10, AC-F11-01..09 (59 total).

---

## F-06 Draft survey management (edit, delete, duplicate)

### PUT /api/owner/surveys/{id} — replace a draft definition

```json
{ "title": "Course CPE334 feedback (week 11)",
  "description": "Revised",
  "questions": [
    { "text": "Pick the best topic", "type": "single_choice", "options": ["Git", "Testing", "CI/CD"] },
    { "text": "Rate the lab", "type": "rating" } ] }
```

Success `200`:

```json
{ "survey": { "id": 12, "title": "Course CPE334 feedback (week 11)", "status": "draft",
    "mode": "identified", "publishedAt": null,
    "questions": [ { "id": 91, "position": 1, "text": "...", "type": "single_choice",
                     "options": [ { "id": 301, "position": 1, "label": "Git" } ] } ] } }
```

| Method & path | Auth | Request | Success | Errors |
|---|---|---|---|---|
| `PUT /api/owner/surveys/{id}` | owner (own, `draft`) | full definition (above) | 200 `{survey}` (questions replaced atomically, BR-05 re-applied) | 401; 403 (role); 404 (unknown / other owner / non-numeric); 409 `INVALID_STATE_TRANSITION` (not draft); 422 `VALIDATION_ERROR` with `fields[]` — nothing stored |

### DELETE /api/owner/surveys/{id}

| Method & path | Auth | Request | Success | Errors |
|---|---|---|---|---|
| `DELETE /api/owner/surveys/{id}` | owner (own, `draft`) | – | `204` (survey + questions + options removed) | 401; 403; 404; 409 (not draft) |

### POST /api/owner/surveys/{id}/duplicate

Success `201` (new draft copy, no responses; title becomes `<original title> (copy)`, truncated/validated against the 200-char title limit — confirmed D-02):

```json
{ "survey": { "id": 34, "title": "Course CPE334 feedback (copy)", "status": "draft",
    "publishedAt": null, "questions": [ { "id": 95, "position": 1, "type": "single_choice",
    "options": [ { "id": 310, "position": 1, "label": "Git" } ] } ] } }
```

| Method & path | Auth | Success | Errors |
|---|---|---|---|
| `POST /api/owner/surveys/{id}/duplicate` | owner (own, `draft`) | 201 `{survey}` (original unchanged) | 401; 403; 404; 409 (not draft) |

Notes: status guard and write run in one transaction (D-01/D-04); concurrent publish vs edit/delete/duplicate → exactly one winner, loser gets 409. Implementation note: `server/src/app.js` CORS `Allow-Methods` must gain `PUT, DELETE` for split-origin dev only (production is same-origin).

---

## F-07 Additional question types (free-text, multi-select)

No new paths — three existing endpoints accept/return the new shapes.

### POST /api/owner/surveys (and PUT /api/owner/surveys/{id}) — new question types

```json
{ "title": "Mid-term feedback",
  "questions": [
    { "text": "What should we improve?", "type": "free_text" },
    { "text": "Which topics did you like?", "type": "multi_select",
      "options": ["Git", "Testing", "CI/CD"], "minSelections": 1, "maxSelections": 2 } ] }
```

* `free_text`: no `options` key (or empty → 422). Bounds: text ≤ 500 chars (question), answer ≤ 1000 (D-05).
* `multi_select`: `options` 2–10, labels non-empty ≤ 200; `minSelections` default 1, `maxSelections` default = option count; must satisfy `1 ≤ min ≤ max ≤ optionCount` else 422 (D-06).
* `single_choice` / `rating` unchanged (D-07); `mode`/`status` client values ignored (D-09).
* Success `201 {survey}` / `200 {survey}`; errors: 401, 403, 404, 409 (F-06 PUT), 422.

### POST /api/surveys/{id}/responses — new answer shapes

```json
{ "answers": [
    { "questionId": 41, "text": "More worked examples" },
    { "questionId": 42, "optionIds": [71, 73] } ] }
```

| Method & path | Success | Errors |
|---|---|---|
| `POST /api/surveys/{id}/responses` | 201 `{response}` (unchanged envelope); one `answers` row per question; multi_select selections stored in `answer_options` | 401; 403; 404; 409 `SURVEY_NOT_OPEN` / `DUPLICATE_RESPONSE`; 422 `VALIDATION_ERROR` (`fields[]` names the question) for: empty/whitespace text, text > 1000 chars, duplicate `optionIds`, unknown/foreign option id, selection count < min or > max, missing answer for a question |

Submission check order: authenticate → role → survey exists (selected under `FOR UPDATE`) → eligibility → status published → duplicate → validation → insert in one transaction. Unknown and ineligible surveys both return the same `404 NOT_FOUND` body, so checking existence first has no observable difference and does not reveal survey data.

### GET /api/owner/surveys/{id}/summary — extended shapes

```json
{ "summary": { "surveyId": 12, "responseCount": 3, "generatedAt": "…",
  "questions": [
    { "questionId": 42, "type": "multi_select",
      "options": [ { "optionId": 71, "label": "Git", "count": 2, "percent": 66.7 },
                   { "optionId": 72, "label": "Testing", "count": 1, "percent": 33.3 },
                   { "optionId": 73, "label": "CI/CD", "count": 0, "percent": 0.0 } ] },
    { "questionId": 41, "type": "free_text", "answerCount": 3 } ] } }
```

* multi_select `percent = count / responseCount × 100`, rounded to 1 decimal; **need not sum to 100** (answers overlap) — D-08. Zero-vote options listed (as F-05).
* free_text: `answerCount` only; **no** text values, no respondent data (BR-07).
* Unchanged: `generatedAt`, `Cache-Control: no-store`, largest-remainder rule for `single_choice`, rating distribution/average. Errors: 401, 403, 404.

---

## F-08 Close survey (BR-11)

### POST /api/owner/surveys/{id}/close

Success `200`:

```json
{ "survey": { "id": 12, "status": "closed", "publishedAt": "2026-12-01T10:00:00.000Z",
    "closedAt": "2026-12-09T08:30:00.000Z" } }
```

| Method & path | Auth | Request | Success | Errors |
|---|---|---|---|---|
| `POST /api/owner/surveys/{id}/close` | owner (own, `published`) | – | 200 `{survey}` — conditional update `WHERE status='published'` sets `status='closed'`, `closed_at=now` (D-10) | 401; 403 (role); 404 (unknown / other owner / non-numeric); 409 `INVALID_STATE_TRANSITION` (draft or already closed; concurrent loser) |

Notes: closed surveys reject new submissions with 409 `SURVEY_NOT_OPEN` and **no row** (status re-checked inside the submit transaction, D-12); existing responses and the owner summary are unaffected (AC-F08-06/07).

---

## F-09 Respondent eligibility control

### GET /api/owner/surveys/{id}/eligibility

Success `200`:

```json
{ "eligibility": { "mode": "selected", "respondentIds": [4, 5] } }
```

Errors: 401, 403, 404.

### GET /api/owner/surveys/respondents

**Contract revision (v0.3, 2026-12-11).** The owner needs a respondent list to choose eligible users, and eligibility must be settable when creating a survey.

**Status: pending teammate confirmation.**

| Method & path | Auth | Success | Errors |
|---|---|---|---|
| `GET /api/owner/surveys/respondents` | owner only | `200 {"respondents":[{"id":4,"displayName":"Student One","email":"respondent1@example.test"}]}` | 401 `UNAUTHENTICATED`; 403 `FORBIDDEN` |

The response contains only respondent `id`, `displayName`, and `email`; it never includes passwords or hashes, roles, session data, or tokens.

### PUT /api/owner/surveys/{id}/eligibility

```json
{ "mode": "selected", "respondentIds": [4, 5] }      // or { "mode": "all", "respondentIds": [] }
```

| Method & path | Auth | Success | Errors |
|---|---|---|---|
| `PUT /api/owner/surveys/{id}/eligibility` | owner (own, **`draft`**) | 200 `{eligibility}` (stored in one transaction with status guard) | 401; 403; 404; 409 `INVALID_STATE_TRANSITION` (published/closed — D-14); 422 `VALIDATION_ERROR` with `fields[]` for: unknown id, non-`respondent` role id, duplicate id, non-numeric id, `mode='selected'` with 0 or > 200 ids (D-13, D-16) |

`GET /api/owner/surveys/{id}` also returns `survey.eligibility` as `{ mode, respondentIds }`. F-06 duplicate creates a draft with the default `{ mode: "all", respondentIds: [] }`.

### Behaviour changes to existing respondent endpoints

| Method & path | Change | Errors |
|---|---|---|
| `GET /api/surveys` | items filtered by eligibility (mode `all` ⇒ all published, as Sprint 1; `selected` ⇒ only lists containing the session respondent) | 401, 403 (owner) unchanged |
| `GET /api/surveys/{id}` | eligible → 200 as before; **ineligible → 404 `NOT_FOUND`, body without survey data** (D-15) | + 404 for ineligible |
| `POST /api/surveys/{id}/responses` | after the survey row is locked and found, eligibility is checked before status/duplicate/insert, inside the same transaction; **ineligible → 404, zero rows written** | + 404 for ineligible; other codes unchanged |

Example ineligible detail error:

```json
{ "error": { "code": "NOT_FOUND", "message": "Survey not found" } }
```

---

## F-10 Raw-response access policy and viewer

### GET /api/owner/surveys/{id}/responses

Query: `page` (integer ≥ 1, default 1), `limit` (integer 1–100, default 20).

Success `200` (newest `submittedAt` first; D-17/D-18):

```json
{ "responses": [
    { "responseId": 55, "submittedAt": "2026-12-08T09:15:00.000Z",
      "respondent": { "id": 4, "displayName": "Student One", "email": "respondent1@example.test" },
      "answers": [
        { "questionId": 41, "text": "More worked examples" },
        { "questionId": 42, "type": "multi_select", "optionIds": [71, 73], "optionLabels": ["Git", "CI/CD"] },
        { "questionId": 32, "type": "rating", "ratingValue": 4 },
        { "questionId": 31, "type": "single_choice", "optionId": 72, "optionLabel": "Testing" } ] } ],
  "page": 1, "limit": 20, "total": 3 }
```

| Method & path | Auth | Success | Errors |
|---|---|---|---|
| `GET /api/owner/surveys/{id}/responses` | owner (own; status ∈ {`published`,`closed`}; `mode='identified'`) | 200 as above | 401; 403 (role); 404 (unknown / **other owner** / non-numeric); 409 `INVALID_STATE_TRANSITION` (draft or non-identified mode, D-17); 422 `VALIDATION_ERROR` (`limit > 100` or `page < 1`, D-18); out-of-range `page` → **200 `{responses:[], page, limit, total}`** |

Notes: response is built from an explicit projection — never `password_hash`, token hashes, `sid`, `revoked_at`, `last_activity_at` or any session field (AC-F10-02). `total` equals the F-05 summary `responseCount` for the same survey (AC-F10-03).

---

## F-11 Respondent response history

### GET /api/responses — list own responses

Query: `page` (default 1), `limit` (default 20, max 100) — identical rules to F-10 (D-18).

Success `200` (newest first):

```json
{ "responses": [
    { "responseId": 55, "surveyId": 12, "title": "Course CPE334 feedback",
      "submittedAt": "2026-12-08T09:15:00.000Z" } ],
  "page": 1, "limit": 20, "total": 1 }
```

| Method & path | Auth | Success | Errors |
|---|---|---|---|
| `GET /api/responses` | respondent | 200 as above; rows = session respondent's responses only (query/client `respondentId` ignored) | 401; **403 (owner role)**; 422 (`limit > 100`, `page < 1`); out-of-range page → 200 empty list with `total` |
| `GET /api/responses/{id}` (F-04, unchanged) | respondent (own) | 200 `{response}` unchanged | 401; 403 (other respondent, **owner**); 404 unchanged |

Empty state: `200 { "responses": [], "page": 1, "limit": 20, "total": 0 }` (D-23). Responses to `closed` surveys remain listed (D-24); surveys can only be deleted while `draft` (D-25), so listed rows always resolve.

---

## Revision history

| Version | Date | Author | Change |
|---|---|---|---|
| v0.1 | 2026-12-09 | Worapol360, aranedlek | Initial Sprint 2 API contract for F-06..F-11 (issue #74) |
| v0.2 | 2026-12-11 | Worapol360 | Align response-submission check order with the implementation; unknown and ineligible surveys remain indistinguishable as the same 404 response |
| v0.3 | 2026-12-11 | Worapol360 | Contract revision: detail owner-only respondents endpoint fields/errors and the create-time eligibility picker; Status: pending teammate confirmation |
