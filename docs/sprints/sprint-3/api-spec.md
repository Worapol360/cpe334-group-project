# Sprint 3 API Specification

| Item | Value |
|---|---|
| Sprint | 3 (F-12 … F-15) |
| Version | v0.2 |
| Date | 2026-12-13 |
| Status | **Draft** |
| Authors | Student A (Worapol360), Student B (aranedlek) |
| Related | `feature-specs.md`, `ui-spec.md`, `tests.md` (this folder); `../../system-sds.md` §6 (conventions/error envelope/status policy), §7 (role matrix) |

All routes use the Sprint 2 error envelope: `{ "error": { "code": "...", "message": "...", "fields": [...]? } }`. Status policy: 401 `UNAUTHENTICATED`, 403 `FORBIDDEN`, 404 `NOT_FOUND`, 409 `DUPLICATE_RESPONSE` / `SURVEY_NOT_OPEN` / `INVALID_STATE_TRANSITION`, 422 `VALIDATION_ERROR` with `fields[]`, 429 `RATE_LIMITED` with `Retry-After`, 500 `INTERNAL_ERROR`. Identity and role come only from the Lab 7 session. Session policy remains `SESSION_IDLE_MINUTES` default 30 and `SESSION_ABSOLUTE_MINUTES` default 480; deprecated `SESSION_TTL_MINUTES` is ignored. All newly written timestamps come from application `new Date()`, not SQL `CURRENT_TIMESTAMP`.

ID ranges: AC-F12-01..11, AC-F13-01..12, AC-F14-01..13, AC-F15-01..13; see `tests.md` for STS mappings.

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

---

## F-14 Advanced analysis and filtering

### `GET /api/owner/surveys/{id}/analysis`

Owner-only for an owned survey in `published` or `closed` status. Existing F-05 `GET /api/owner/surveys/{id}/summary` remains unchanged and unfiltered.

Query parameters:

| Parameter | Rule |
|---|---|
| `from` | Optional real UTC calendar date `YYYY-MM-DD`; inclusive from midnight UTC. |
| `to` | Optional real UTC calendar date `YYYY-MM-DD`; inclusive through that date by querying before following midnight UTC. |
| `answerFilters` | Optional URL-encoded JSON array (1–20 unique questions): `[{"questionId":42,"values":[71,72]}]`. Values within a filter are OR; filters across question IDs are AND. Multi-select matches if any selected option is in `values`. |

Supported `answerFilters` question types: `single_choice` and `multi_select` option IDs; `rating` integer values 1–5. Values must belong to the specified question. `free_text`, invalid/duplicate values, malformed JSON, unknown/foreign question/option, duplicate question IDs, more than 20 filters, invalid dates or `from > to` → 422 `VALIDATION_ERROR` with field-specific `fields[]`. For anonymous surveys any `from` or `to` is invalid because anonymous answers have no submitted timestamp; participation time is not joinable to answers.

Example:

```http
GET /api/owner/surveys/31/analysis?from=2026-12-01&to=2026-12-31&answerFilters=%5B%7B%22questionId%22%3A42%2C%22values%22%3A%5B71%5D%7D%5D
```

Normal success `200` reuses the F-05 summary calculation and response fields:

```json
{
  "summary": {
    "surveyId": 31,
    "responseCount": 2,
    "generatedAt": "2026-12-13T06:00:00.000Z",
    "questions": [{ "questionId": 42, "type": "single_choice", "options": [
      { "optionId": 71, "count": 1, "percent": 50.0 },
      { "optionId": 72, "count": 1, "percent": 50.0 }
    ] }]
  },
  "filters": {
    "from": "2026-12-01",
    "to": "2026-12-31",
    "answerFilters": [{ "questionId": 42, "values": [71, 72] }]
  }
}
```

`responseCount` is the filtered response count and denominator. For multi-select, option percentages use that denominator and may sum above 100%. For each Compare side the UI makes an independent request with its own filter context.

Anonymous survey with fewer than `ANONYMOUS_ANALYSIS_MIN_RESPONSES` (config constant, default 5, cannot be lower) returns exactly:

```json
{ "suppressed": true, "message": "Results are hidden to protect respondent anonymity" }
```

Do not include count, question/option/rating values, `generatedAt`, or raw rows in a suppressed response. At exactly five or more, return normal aggregate output. Identified surveys have no minimum. All successes set `Cache-Control: no-store`; no mode-specific response joins anonymous answers to users/participations.

| Method & path | Auth | Success | Errors |
|---|---|---|---|
| `GET /api/owner/surveys/{id}/analysis` | Owning Owner; published/closed | 200 summary or anonymous suppression body | 401 `UNAUTHENTICATED`; 403 `FORBIDDEN`; 404 `NOT_FOUND` (unknown/other Owner); 409 `INVALID_STATE_TRANSITION` (draft); 422 `VALIDATION_ERROR` with `fields[]` (invalid filters or anonymous date range); 500 `INTERNAL_ERROR` |

The DB predicate uses UTC instants calculated by application code; DB session timezone cannot shift date boundaries. Filtered summary reads one consistent snapshot. This endpoint never returns individual response rows.

---

## F-15 Hardening

### Login rate limiting — `POST /api/auth/login`

Defaults are `LOGIN_RATE_LIMIT_MAX_ATTEMPTS=5` and `LOGIN_RATE_LIMIT_WINDOW_MINUTES=15`. Count credential failures by normalized account identifier + client IP pair. The first five failed credential checks return the same generic 401 `INVALID_CREDENTIALS` for known and unknown accounts. When five failures are in the rolling window, subsequent requests for the pair return:

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 900
Content-Type: application/json
```

```json
{ "error": { "code": "RATE_LIMITED", "message": "Too many failed login attempts. Try again later." } }
```

`Retry-After` is the integer seconds until the oldest failure leaves the window. A successful login deletes the pair's failure rows. Do not set account-wide lockout or return an email-existence signal.

### Origin/Referer gate — state-changing methods

For `POST`, `PUT`, `PATCH` and `DELETE`, validate before route/session processing. `OPTIONS` preflight and safe `GET`/`HEAD` do not use this mutation gate. If `Origin` is present, its exact scheme/host/port must be in `CORS_ALLOWED_ORIGINS`; if `Referer` is also present, its parsed origin must match that same allowed origin. Without Origin, validate Referer if present. If both are absent, allow only when `Sec-Fetch-Site`, `Sec-Fetch-Mode` and `Sec-Fetch-Dest` are also absent (non-browser API client). Any mismatch or malformed Referer → 403 `FORBIDDEN` in the standard safe envelope; perform no login credential check or business mutation.

### Conditional mutation race response policy

On zero affected rows, re-read before returning. Missing survey → 404 `NOT_FOUND`; existing wrong owner follows existing route policy; existing but invalid status → 409 `INVALID_STATE_TRANSITION`; still-owned and expected state despite zero rows → safe 500 `INTERNAL_ERROR`.

| Endpoint | Other Owner | Missing after re-read | Existing wrong state |
|---|---|---|---|
| `POST /api/owner/surveys/{id}/publish` (F-03) | 403 `FORBIDDEN` | 404 | 409 |
| `PUT /api/owner/surveys/{id}` (F-06 edit) | 404 `NOT_FOUND` | 404 | 409 |
| `POST /api/owner/surveys/{id}/close` (F-08) | 404 `NOT_FOUND` | 404 | 409 |
| `DELETE /api/owner/surveys/{id}` (F-06 delete) | 404 `NOT_FOUND` | 404 | 409 |
| `POST /api/owner/surveys/{id}/duplicate` (F-06 duplicate source) | 404 `NOT_FOUND` | 404 | 409 |
| `PUT /api/owner/surveys/{id}/eligibility` (F-09) | 404 `NOT_FOUND` | 404 | 409 |

Existing authentication/role/session behavior applies: route group `loadSession` renews Lab 7 idle activity after Origin validation and before role/ownership/state checks. Login has no session middleware; the limiter checks eligibility before credentials and records/clears failures based on the auth result.

## Revision history

| Version | Date | Change | Reason |
|---|---|---|---|
| v0.1 | 2026-12-13 | Initial F-12/F-13 API contract, AC-F12-01..11 and AC-F13-01..12 | Issue #87; decisions D-26..D-39 |
| v0.2 | 2026-12-13 | Added F-14/F-15 API contracts, AC-F14-01..13 and AC-F15-01..13 | Issue #87; decisions D-40..D-48 |
