# Sprint 3 API Specification

| Item | Value |
|---|---|
| Sprint | 3 (F-12 and F-13 only) |
| Version | v0.1 |
| Date | 2026-12-13 |
| Status | **Draft** |
| Authors | Student A (Worapol360), Student B (aranedlek) |
| Related | `feature-specs.md`, `ui-spec.md`, `tests.md` (this folder); `../../system-sds.md` §6 (conventions/error envelope/status policy), §7 (role matrix) |

All routes use the Sprint 2 error envelope: `{ "error": { "code": "...", "message": "...", "fields": [...]? } }`. Status policy: 401 `UNAUTHENTICATED`, 403 `FORBIDDEN`, 404 `NOT_FOUND`, 409 `DUPLICATE_RESPONSE` / `SURVEY_NOT_OPEN` / `INVALID_STATE_TRANSITION`, 422 `VALIDATION_ERROR` with `fields[]`, 500 `INTERNAL_ERROR`. Identity and role come only from the Lab 7 session. Session policy remains `SESSION_IDLE_MINUTES` default 30 and `SESSION_ABSOLUTE_MINUTES` default 480; deprecated `SESSION_TTL_MINUTES` is ignored. All newly written timestamps come from application `new Date()`, not SQL `CURRENT_TIMESTAMP`.

ID ranges: AC-F12-01..11, AC-F13-01..12; see `tests.md` for the one-to-one STS mapping.

---

## F-12 Anonymous mode with identity/answer separation

### `POST /api/owner/surveys` — create with optional mode

Owner creates a draft. Request reuses the Sprint 2 survey definition and adds optional `mode`.

```json
{
  "title": "Course feedback",
  "description": null,
  "mode": "anonymous",
  "questions": [
    { "position": 1, "text": "How was the course?", "type": "single_choice",
      "options": [{ "position": 1, "label": "Good" }, { "position": 2, "label": "Needs work" }] }
  ]
}
```

Omitted mode defaults to `identified`. Success remains `201 { "survey": { "id": 31, "status": "draft", "mode": "anonymous", ... } }`. Unknown mode/type or otherwise invalid definition → 422 `VALIDATION_ERROR` with `fields[]`. Authentication/role: anonymous 401; Respondent 403.

### `PATCH /api/owner/surveys/{id}/mode` — set mode on a draft

```json
{ "mode": "anonymous" }
```

| Method & path | Auth | Success | Errors |
|---|---|---|---|
| `PATCH /api/owner/surveys/{id}/mode` | Owner, own survey, status `draft` | 200 `{ "survey": { "id": 31, "status": "draft", "mode": "anonymous" } }` | 401; 403 (role); 404 (non-numeric, unknown, other Owner); 409 `INVALID_STATE_TRANSITION` (published/closed); 422 `VALIDATION_ERROR` with `fields[]` (missing/invalid mode) |

Mode values are exactly `identified` and `anonymous`. The conditional update must include `status='draft'`; concurrent publish wins by locking/transition serialization and a losing mode update returns 409. No caller-supplied owner, respondent, status or role is trusted.

### `POST /api/surveys/{id}/responses` — mode-specific submission

This is the existing F-04 endpoint. Request answer shape and BR-05/BR-06 validation do not change. Example:

```json
{
  "answers": [
    { "questionId": 81, "optionId": 91 },
    { "questionId": 82, "ratingValue": 4 },
    { "questionId": 83, "text": "More examples" },
    { "questionId": 84, "optionIds": [95, 96] }
  ]
}
```

| Survey mode | Success | Persistence |
|---|---|---|
| `identified` | Existing F-04 success body/confirmation, unchanged | Existing `responses` + `answers`; respondent FK and precise `submittedAt` remain. |
| `anonymous` | 201 `{ "message": "Response submitted", "mode": "anonymous" }`; no response/participation identifier | One transaction inserts `participations` and anonymous response/answer rows; no respondent or participation link in those answer tables; response data has no submitted timestamp. |

Errors: 401 `UNAUTHENTICATED`; 403 `FORBIDDEN` for Owner role; 404 `NOT_FOUND` for unknown/ineligible survey; 409 `SURVEY_NOT_OPEN` for draft/closed and `DUPLICATE_RESPONSE` for a repeat; 422 `VALIDATION_ERROR` with `fields[]`; 500 `INTERNAL_ERROR` on an unexpected failure, with full rollback. Submission validates answers before persistence. Database uniqueness on participation is authoritative for duplicate prevention.

### `GET /api/owner/surveys/{id}/responses` — F-10 mode projection

Paging remains `page` (integer ≥1, default 1), `limit` (integer 1–100, default 20). Draft → 409 `INVALID_STATE_TRANSITION`; published/closed are available. Anonymous → 401, Respondent → 403, unknown/non-numeric/other Owner → 404. Invalid paging → 422 `VALIDATION_ERROR` with `fields[]`; out-of-range page → 200 empty list with total.

Identified response shape remains as in Sprint 2, including respondent identity and `submittedAt`. Anonymous response rows contain **only** question answer data, with no `responseId`, respondent, participation, submitted time, or identity fields:

```json
{
  "responses": [
    { "answers": [
      { "questionId": 81, "questionText": "How was the course?", "type": "single_choice", "optionLabel": "Good" }
    ] }
  ],
  "page": 1,
  "limit": 20,
  "total": 1
}
```

Anonymous rows are paged in random `display_order_key` order. This endpoint must not query or join `users` or `participations` for anonymous rows. F-05 summary count includes both modes, but this raw endpoint returns no identity or timestamp for anonymous mode.

### `GET /api/responses` and `GET /api/responses/{id}` — F-11 history policy

List remains respondent-only, own session identity only; paging remains Sprint 2 policy (default page 1, limit 20, max 100). A mixed history list returns identified rows in their existing shape and anonymous participation entries with no response key:

```json
{
  "responses": [
    { "responseId": 55, "surveyId": 31, "title": "Identified survey",
      "submittedAt": "2026-12-12T09:10:00.000Z" },
    { "surveyId": 32, "title": "Anonymous survey", "participatedOn": "2026-12-13",
      "mode": "anonymous", "detailAvailable": false }
  ],
  "page": 1,
  "limit": 20,
  "total": 2
}
```

`participatedOn` is UTC `YYYY-MM-DD` from `participated_at`; no response identifier is exposed in the history. `GET /api/responses/{id}` for an anonymous response returns 404 `{ "error": { "code": "NOT_FOUND", "message": "Response not found" } }`, even for its submitter. No answers are returned. Existing identified response detail is unchanged. Anonymous visitor → 401; Owner on history/detail → 403; another Respondent's identified detail → existing 403.

---

## F-13 CSV export

### `GET /api/owner/surveys/{id}/export.csv`

No supported query parameters. An unsupported query parameter (for example `?page=0`) returns 422 `VALIDATION_ERROR` with `fields[]` and no CSV. Allowed only for the owning Owner on `published` or `closed` surveys. Anonymous → 401; Respondent → 403; unknown, non-numeric or other Owner → 404 `NOT_FOUND`; draft → 409 `INVALID_STATE_TRANSITION`.

Success response headers:

```http
HTTP/1.1 200 OK
Content-Type: text/csv; charset=utf-8
Content-Disposition: attachment; filename="survey-31-results.csv"
Cache-Control: no-store
```

Body begins with UTF-8 BOM bytes `EF BB BF`. Records use CRLF. Filename is based only on numeric survey ID, never raw title.

**Column order.** Identified: `respondent_id, respondent_name, respondent_email, submitted_at`, then one column per question ordered by `questions.position`. Anonymous: no identity/time columns, then one per question in the same order. Question text is used as the question column header. Header is present for every export, including no responses.

**Cell values.** One row per response. Single-choice is the option label; rating is the integer; free text is its stored text; multi-select is option labels in option position order joined by literal `; `. Empty/null is an empty cell. Anonymous export queries only anonymous response/answer tables and questions/options; never users or participations.

Identified example (the actual body begins with the UTF-8 BOM; records are CRLF-terminated):

```csv
respondent_id,respondent_name,respondent_email,submitted_at,How was the course?,Rating,What should change?,Topics
14,Student One,respondent1@example.test,2026-12-12T09:10:00.000Z,Good,4,More examples,"Git; CI/CD"
```

Anonymous example:

```csv
How was the course?,Rating,What should change?,Topics
Good,4,More examples,"Git; CI/CD"
```

**Escaping and formula protection.**
1. Before CSV escaping, inspect the first non-space/tab character. If it is `=`, `+`, `-`, or `@`, prefix the entire cell with a single quote (`'`). Do not trim/change the original cell value.
2. Apply RFC 4180 escaping: quote cells containing comma, double quote, CR, or LF; double each embedded quote. Separate fields with comma; terminate records with CRLF.
3. Encode as UTF-8 and prepend the BOM.

Build the complete CSV snapshot before sending response headers/body so an error cannot leave a partial success-shaped download. If reading fails, return the standard safe 500 error envelope (no SQL/path/stack). Response row count equals `responseCount` in F-05 for a quiescent survey.

| Method & path | Auth | Success | Errors |
|---|---|---|---|
| `GET /api/owner/surveys/{id}/export.csv` | Owning Owner; published/closed; no query parameters | 200 CSV as defined above | 401 `UNAUTHENTICATED`; 403 `FORBIDDEN`; 404 `NOT_FOUND`; 409 `INVALID_STATE_TRANSITION` (draft); 422 `VALIDATION_ERROR` with `fields[]` (unsupported query parameter); 500 `INTERNAL_ERROR` |

## Revision history

| Version | Date | Change | Reason |
|---|---|---|---|
| v0.1 | 2026-12-13 | Initial F-12/F-13 API contract, AC-F12-01..11 and AC-F13-01..12 | Issue #87; decisions D-26..D-39 |
