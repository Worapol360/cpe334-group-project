# System-Level Software Design Specification (SDS)

Version v0.6 – 2026-12-13. Stack recorded in §2 (Q-01 resolved); Lab 7 / CHG-03 session policy in §4, §8, §9; Sprint 2 additions in §3.2, §4.2, §6.1, §7, §8; Sprint 3/CHG-12 additions in §3.3, §4.3, §6.1, §7, §8, §9. CHG-06 respondents-list contract remains pending teammate confirmation.

## 1. Overview

FeedbackLoop is a modular monolith: a web UI, an HTTP/JSON API with an application/domain layer, and a relational database. All business rules live in the domain layer and are backed by database constraints.

## 2. Technology stack (recorded; Q-01 resolved)

| Layer | Choice | Reason |
|---|---|---|
| Language/runtime | Node.js | Starter-kit runtime; one language across API, UI and tests |
| UI | React + Vite (SPA) | Starter-kit UI; fast dev server, simple build into one static image |
| API framework | Express | Minimal HTTP layer; easy middleware for auth, validation and error mapping |
| ORM / migration tool | Prisma (migrations + ORM) | Versioned forward-only migrations, typed queries, CLI migrate/seed |
| Database | PostgreSQL 16 | Unique/check/FK constraints and transactions; matches Cloud SQL plan |
| Password hashing library | bcryptjs (cost 10, pure JS) | No native build step; per-password salt; meets cost ≥ 10 rule |
| Unit / API tests | Vitest + Supertest | Fast runner shared with Vite tooling; Supertest drives the real Express app |
| E2E tests | Playwright | Real browser journeys through UI → API → DB |

**Stack requirements** (any stack must satisfy): server-side sessions with HttpOnly cookies; DB transactions; DB unique/check/foreign-key constraints; a way to run migrations and seed from the command line; a test runner that can start the API against a test database; configuration from environment variables; buildable into one container image.

**Adaptation note:** the Lab 5 starter kit assumes Node 24, React, Express, PostgreSQL and Prisma. If the group stack differs, only §2 and the Lab 5 files change.

## 3. Architecture

```mermaid
flowchart LR
  B[Browser UI] -- HTTPS JSON + session cookie --> A[API layer<br/>routing, auth middleware,<br/>validation, error mapping]
  A --> D[Domain/service layer<br/>business rules BR-01..BR-10<br/>pure functions + use cases]
  D --> R[Persistence layer<br/>repositories, transactions]
  R --> DB[(Relational database<br/>constraints, migrations)]
```

| Component | Responsibility |
|---|---|
| UI | Screens, client-side validation (convenience only), route guards (convenience only), calls the API |
| API layer | Parse request, authenticate session, authorize role/ownership, validate shape, call use case, map errors to the error envelope |
| Domain layer | Rules: survey validity (BR-05), state transitions (BR-03/04), response validity (BR-06), aggregation (FR-11). Free of HTTP and DB code, so it is unit-testable |
| Persistence | Queries and transactions; maps DB constraint violations (e.g. duplicate response) to domain errors |
| Database | Source of truth; last line of defence for integrity (unique, FK, check) |

### 3.1 Where rules are enforced

| Rule | Domain layer | API layer | Database |
|---|---|---|---|
| BR-01 duplicate | pre-check | maps to 409 | `UNIQUE(survey_id, respondent_id)` (authoritative) |
| BR-02 published only | check status | 409 / 404 | – |
| BR-03 publish | transition table, ownership | 403 / 409 | – |
| BR-04 structure | `canModifyStructure` guard | (Sprint 2) | – |
| BR-05 survey validity | validator | 422 | FK, `UNIQUE(survey_id, position)` |
| BR-06 response validity | validator | 422 | `CHECK` on answer shape, FK, `UNIQUE(response_id, question_id)` |
| BR-07/08 visibility, roles | – | role guard + ownership check | FK ownership columns |
| BR-09 identified mode | – | – | `CHECK (mode = 'identified')`, `respondent_id NOT NULL` |
| BR-10 eligibility (Sprint 2, F-09) | eligibility predicate | list/detail/submit filter → 404 | `eligibility_mode` CHECK, `UNIQUE(survey_id, respondent_id)` |
| BR-11 close (Sprint 2, F-08) | transition table | 409 / conditional update | `UPDATE … WHERE status='published'` |
| BR-12 anonymity (Sprint 3, F-12) | separate persistence/projection paths | answer-only viewer; participation uniqueness | distinct anonymous tables, no user/participation join |
| BR-13/14 filtered analysis (F-14) | UTC filter predicate, filtered aggregation, threshold guard | 422 / suppression body | existing timestamp/answer relations; no anonymous time join |
| BR-15 Origin/Referer (F-15) | global mutation middleware | mismatch → 403 before handler | exact allowed origin comparison |
| BR-16 conditional races (F-15) | conditional mutation + re-read | missing 404 / wrong state 409 | affected-row count and fresh owner/status read |

### 3.2 Sprint 2 module responsibilities (F-06..F-11, contracts in `sprints/sprint-2/`)

| Layer | Module (proposed) | Responsibility |
|---|---|---|
| Domain | `domain/draft.js` (new) | Edit/delete/duplicate rules: draft-only guard (BR-04), definition re-validation (BR-05), copy semantics (no responses) |
| Domain | `domain/survey.js` (extend) | Validation for `free_text` and `multi_select` definitions (D-05/D-06) |
| Domain | `domain/response.js` (extend) | Answer validation for free-text (trim, ≤ 1000) and multi-select (bounds, unique/known options) |
| Domain | `domain/publication.js` (extend) | Close transition `published → closed` alongside publish |
| Domain | `domain/eligibility.js` (new) | Eligibility modes, id-list validation (role/size/uniqueness), membership predicate |
| Domain | `domain/summary.js` (extend) | multi_select count/percent (need not sum to 100) and free_text `answerCount` (D-08) |
| API | `routes/ownerSurveys.js` (extend) | PUT/DELETE/duplicate, close, eligibility GET/PUT, raw-response viewer |
| API | `routes/surveys.js` (extend) | Eligibility filtering on list/detail/submit (status re-check inside the submit transaction, D-12) |
| API | `routes/responses.js` (extend) | `GET /api/responses` own-history list with paging |
| Persistence | `persistence/surveys.js`, `eligibility.js` (new), `responses.js` (extend) | Conditional updates/guards, eligibility joins, paginated projections |
| Tests | `tests/harness/db.js` (unchanged) | Same reset/seed; `resetAndSeed` clears new tables in FK order (add `survey_eligibilities`, `answer_options` deletes) |

### 3.3 Sprint 3 module responsibilities (F-12..F-15, contracts in `sprints/sprint-3/`)

| Layer | Module (proposed) | Responsibility |
|---|---|---|
| Domain | `domain/analysis.js` (new) | UTC date bounds, answer-filter validation/matching, filtered F-05 aggregation, anonymous threshold suppression |
| API | `routes/ownerSurveys.js` (extend) | Draft-only mode PATCH, CSV export and filtered analysis endpoints |
| Persistence | `persistence/anonymousResponses.js` (new) | Atomic participation + anonymous answer writes and identity-free answer reads |
| Middleware | `middleware/origin.js` and login rate-limit guard (new) | Validate mutation Origin/Referer before session/route; enforce login failure window |
| Persistence | `persistence/loginAttempts.js` (new) | Pair-keyed failure window and success reset; bounded retention |
| API / persistence | Existing publish, draft, close and eligibility mutation paths | Re-read after zero-row conditional writes and map current state to 404/409/403 |
| Tests | Existing unit/API/DB/E2E suites | STS, performance measurement and full Sprint 3 endpoint × caller matrix; no global TC IDs assigned in contracts |

## 4. Data model

```mermaid
erDiagram
  USERS ||--o{ SESSIONS : has
  USERS ||--o{ SURVEYS : owns
  USERS ||--o{ RESPONSES : submits
  USERS ||--o{ PARTICIPATIONS : participates
  SURVEYS ||--|{ QUESTIONS : contains
  QUESTIONS ||--o{ QUESTION_OPTIONS : offers
  SURVEYS ||--o{ RESPONSES : receives
  RESPONSES ||--|{ ANSWERS : contains
  QUESTIONS ||--o{ ANSWERS : answered_by
  QUESTION_OPTIONS ||--o{ ANSWERS : chosen_in
  SURVEYS ||--o{ ANONYMOUS_RESPONSES : receives
  ANONYMOUS_RESPONSES ||--|{ ANONYMOUS_ANSWERS : contains
  QUESTIONS ||--o{ ANONYMOUS_ANSWERS : answered_by
  ANONYMOUS_ANSWERS ||--o{ ANONYMOUS_ANSWER_OPTIONS : selects
```

| Table | Fields | Constraints / notes |
|---|---|---|
| `users` | id PK, email, password_hash, display_name, role (`owner`/`respondent`), created_at | `UNIQUE(email)`, `CHECK role IN (...)`, hash never exposed |
| `sessions` | id PK, token_hash, user_id FK, created_at, last_activity_at, expires_at, revoked_at NULL | `UNIQUE(token_hash)`; token stored hashed (SHA-256); `last_activity_at` (CHG-03) tracks sliding activity with backfill `last_activity_at = created_at` |
| `surveys` | id PK, owner_id FK→users, title, description NULL, status (`draft`/`published`/`closed`), mode, created_at, published_at NULL | `CHECK status IN (...)`, Sprint 1–2 default `identified`; CHG-12 check allows `identified` or `anonymous`; ownership link = owner_id |
| `questions` | id PK, survey_id FK, position, text, type (`single_choice`/`rating`) | `UNIQUE(survey_id, position)`, `CHECK type IN (...)` |
| `question_options` | id PK, question_id FK, position, label | `UNIQUE(question_id, position)` |
| `responses` | id PK, survey_id FK, respondent_id FK→users, submitted_at | Identified mode only; **`UNIQUE(survey_id, respondent_id)`** (BR-01); ownership link = respondent_id |
| `answers` | id PK, response_id FK, question_id FK, option_id FK NULL, rating_value INT NULL | `UNIQUE(response_id, question_id)`; `CHECK` exactly one of option_id/rating_value is non-null; `CHECK rating_value BETWEEN 1 AND 5` |

Primary-key type (integer or UUID) is a stack decision. Rating scale is fixed 1–5 in Sprint 1.

### 4.1 Migrations and seed

* Migrations are versioned, forward-only and additive. Each feature adds its own migration (F-01: users, sessions; F-02: surveys, questions, question_options; F-04: responses, answers).
* Commands (names finalised with the stack): `db:migrate`, `db:seed`, `db:reset` (dev/test only).
* Local DB: `docker compose --env-file server/.env up -d db`; the container listens on host port **5433** (`5433:5432`, because a local PostgreSQL service may already own 5432), so `DATABASE_URL` / `DATABASE_URL_TEST` use `localhost:5433`; `db/init/01-create-test-db.sh` creates the separate `<POSTGRES_DB>_test` database on first start; tests run only against `DATABASE_URL_TEST` and refuse to run if it is missing or equals `DATABASE_URL`.
* Seed is idempotent and synthetic:

| Seed item | Detail |
|---|---|
| Users | `owner1@example.test`, `owner2@example.test` (role owner); `respondent1@example.test`, `respondent2@example.test` (role respondent). Password = env `SEED_PASSWORD`, hashed on insert |
| `S-DRAFT` | owner1, draft, 1 single_choice (3 options) + 1 rating |
| `S-PUB` | owner1, published, same shape |
| `S-CLOSED` | owner1, closed, same shape (BR-02 test, DEC-08) |
| `S-OWNER2-DRAFT` | owner2, draft (ownership tests) |

### 4.2 Sprint 2 data model changes (F-06..F-11)

Additive, forward-only migrations (SDS §4.1), one per feature group:

| Migration | Feature | Change |
|---|---|---|
| `006_question_types` | F-07 | `questions.type` CHECK extended to `('single_choice','rating','free_text','multi_select')`; `answers.text_value TEXT NULL` with a new `CHECK` requiring exactly one of `option_id` / `rating_value` / `text_value`; new join table `answer_options (answer_id, option_id)` with `UNIQUE(answer_id, option_id)` for multi-select selections (single_choice keeps `answers.option_id`) |
| `007_surveys_closed_at` | F-08 | `surveys.closed_at TIMESTAMP(3) NULL`, set only by the close transition (`WHERE status='published'`) |
| `008_survey_eligibility` | F-09, F-11 | `surveys.eligibility_mode VARCHAR NOT NULL DEFAULT 'all'` with `CHECK IN ('all','selected')`; join table `survey_eligibilities (survey_id, respondent_id)` with `UNIQUE(survey_id, respondent_id)` (rows only when `selected`); indexes `responses(respondent_id, submitted_at)` and `responses(survey_id, submitted_at)` (F-10/F-11 lists) |

Unchanged: `users`, `sessions` (Lab 7 `last_activity_at` from migration `005_sessions_last_activity_at`), identified `responses` uniqueness, and `UNIQUE(response_id, question_id)` on identified `answers`. No existing survey/response data is rewritten; seed gains `eligibility_mode='all'` for all seed surveys.

### 4.3 Sprint 3 data model changes (F-12..F-15)

Forward-only additive migrations. CHG-12 supersedes the Sprint 2 `mode='identified'` constraint; old surveys remain `identified`.

| Table / feature | Fields and constraints |
|---|---|
| `surveys` (F-12) | Widen mode check to `identified` / `anonymous`; retain default `identified`; mode is mutable only in `draft`. |
| `participations` (F-12) | `survey_id` FK, `respondent_id` FK, application-written `participated_at TIMESTAMP(3)`; unique `(survey_id, respondent_id)`. This table has no answer/response FK or shared response key. |
| `anonymous_responses` (F-12) | Random UUID PK, `survey_id` FK and independent random `display_order_key`; no respondent, participation, user FK or submitted timestamp. |
| `anonymous_answers` (F-12) | FK to anonymous response and question; one answer per question; answer fields support single-choice, rating and free text. No respondent or participation ID/FK. |
| `anonymous_answer_options` (F-12) | FKs to anonymous answer and question option for multi-select; no respondent or participation ID/FK. |
| `login_rate_limit_attempts` (F-15) | `account_ip_key_hash`, application-written `failed_at TIMESTAMP(3)`, indexed by key/time; retain only the configured 15-minute window. Store no raw email, IP, password, token or session value. |
| F-13 / F-14 | No additional schema changes; CSV and filters use mode-appropriate relations and existing summary data. |

No anonymous answer table has a column, FK, shared identifier or ordered position linking it to a Respondent or participation. `ANONYMOUS_ANALYSIS_MIN_RESPONSES` is an application config constant defaulting to 5; it cannot be lowered below 5.

## 5. UI design

| Route | Screen | Role |
|---|---|---|
| `/login` | Login form | anonymous |
| `/owner/surveys` | My surveys list | owner |
| `/owner/surveys/new` | Create survey form | owner |
| `/owner/surveys/:id` | Survey detail + Publish button | owner (own) |
| `/owner/surveys/:id/summary` | Aggregate summary | owner (own) |
| `/surveys` | Published surveys list (with "answered" marker) | respondent |
| `/surveys/:id` | Answer form | respondent |
| `/responses/:id` | Confirmation / my response | respondent (own) |

**Shared behaviour:** navbar shows current user (from `GET /api/auth/me`) and Logout; unauthenticated users are redirected to `/login`; users on a screen of another role see a "not allowed" page. Every data screen has **loading**, **empty** and **error** states (NFR-09). Validation errors display next to the field; server field errors are mapped to fields. Route guards are a convenience; the backend enforces access.

## 6. API conventions

* Base path `/api`, JSON bodies, `Content-Type: application/json`, UTF-8, ISO-8601 UTC timestamps.
* Success: 200 (read/transition), 201 (create), 204 (logout).
* Error envelope for every non-2xx:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Safe human message",
             "fields": [ { "field": "title", "message": "Title is required" } ] } }
```

| HTTP | `code` | When |
|---|---|---|
| 401 | `UNAUTHENTICATED` / `INVALID_CREDENTIALS` | no/invalid/expired session; bad login (generic) |
| 403 | `FORBIDDEN` | wrong role or not owner of the record |
| 404 | `NOT_FOUND` | unknown id or resource not visible (e.g. draft to a respondent) |
| 409 | `DUPLICATE_RESPONSE`, `SURVEY_NOT_OPEN`, `INVALID_STATE_TRANSITION` | rule conflicts |
| 422 | `VALIDATION_ERROR` | malformed or rule-invalid input |
| 429 | `RATE_LIMITED` | login failure threshold reached; includes `Retry-After` |
| 500 | `INTERNAL_ERROR` | unexpected; no internals leaked |

* Identity and role always come from the session. Client-sent `ownerId`, `respondentId`, `role`, `status` are ignored.

### 6.1 Endpoint catalogue (details in feature contracts)

| Method & path | Feature | Role |
|---|---|---|
| `GET /api/health` | F-01 | public |
| `POST /api/auth/login` | F-01; F-15 login limiter | public |
| `POST /api/auth/logout` | F-01 | authenticated |
| `GET /api/auth/me` | F-01 | authenticated |
| `POST /api/owner/surveys` | F-02 | owner |
| `GET /api/owner/surveys` | F-02 | owner (own) |
| `GET /api/owner/surveys/{id}` | F-02 | owner (own) |
| `POST /api/owner/surveys/{id}/publish` | F-03 | owner (own) |
| `GET /api/surveys` | F-03 (+F-04 flag) | respondent |
| `GET /api/surveys/{id}` | F-03 | respondent |
| `POST /api/surveys/{id}/responses` | F-04 | respondent |
| `GET /api/responses/{id}` | F-04 | respondent (own) |
| `GET /api/owner/surveys/{id}/summary` | F-05 | owner (own) |
| `PUT /api/owner/surveys/{id}` | F-06 | owner (own, draft) |
| `DELETE /api/owner/surveys/{id}` | F-06 | owner (own, draft) |
| `POST /api/owner/surveys/{id}/duplicate` | F-06 | owner (own, draft) |
| `POST /api/owner/surveys/{id}/close` | F-08 | owner (own, published) |
| `GET /api/owner/surveys/{id}/eligibility` | F-09 | owner (own) |
| `GET /api/owner/surveys/respondents` | F-09 | owner only (any Owner) |
| `PUT /api/owner/surveys/{id}/eligibility` | F-09 | owner (own, draft) |
| `GET /api/owner/surveys/{id}/responses` | F-10; F-12 anonymous projection | owner (own, published/closed; identified identity projection, anonymous answer-only projection) |
| `GET /api/responses` | F-11 | respondent (own) |
| `PATCH /api/owner/surveys/{id}/mode` | F-12 | owner (own, draft) |
| `GET /api/owner/surveys/{id}/export.csv` | F-13 | owner (own, published/closed) |
| `GET /api/owner/surveys/{id}/analysis` | F-14 | owner (own, published/closed) |

**F-09 owner respondents list (CHG-06, pending teammate confirmation):** `GET /api/owner/surveys/respondents` is owner-only. Success: `200 {"respondents":[{"id":4,"displayName":"Student One","email":"respondent1@example.test"}]}`; errors: `401 UNAUTHENTICATED`; `403 FORBIDDEN`. The response contains only respondent `id`, `displayName`, and `email`; it never includes passwords or hashes, roles, session data, or tokens.

Sprint 2 behavior remains as above. Sprint 3 extends `POST /api/owner/surveys` with optional mode (default identified), adds the draft-only mode PATCH, writes anonymous submissions atomically to separate tables, extends F-05 counts/F-10 answer-only viewer/F-11 participation history, adds CSV export and filtered analysis. F-14 date ranges are UTC inclusive dates for identified surveys only; anonymous result sets below five are suppressed. F-15 adds login 429 and a global state-changing Origin/Referer guard; see §8/§9. Paging contracts are unchanged.

## 7. Role / permission matrix

| Operation | Anonymous | Respondent | Owner (own survey) | Owner (other's survey) |
|---|---|---|---|---|
| Health | ✔ | ✔ | ✔ | ✔ |
| Login | ✔ | ✔ | ✔ | ✔ |
| Logout, current user | ✘ 401 | ✔ | ✔ | ✔ |
| Create survey | ✘ 401 | ✘ 403 | ✔ | n/a |
| List/open own surveys | ✘ 401 | ✘ 403 | ✔ | ✘ 403 (open by id) |
| Publish survey | ✘ 401 | ✘ 403 | ✔ (draft only) | ✘ 403 |
| List/open published surveys | ✘ 401 | ✔ | ✘ 403 | ✘ 403 |
| Submit response | ✘ 401 | ✔ (published, once) | ✘ 403 | ✘ 403 |
| View a response | ✘ 401 | ✔ own only (other's ✘ 403) | ✘ 403 (no raw data) | ✘ 403 |
| View aggregate summary | ✘ 401 | ✘ 403 | ✔ | ✘ 403 |
| Edit / delete / duplicate draft (F-06) | ✘ 401 | ✘ 403 | ✔ (draft only; else 409) | ✘ 404 |
| Close survey (F-08) | ✘ 401 | ✘ 403 | ✔ (published only; else 409) | ✘ 404 |
| View / set eligibility (F-09) | ✘ 401 | ✘ 403 | ✔ (set: draft only; else 409) | ✘ 404 |
| List respondents (F-09, `GET /api/owner/surveys/respondents`) | ✘ 401 | ✘ 403 | ✔ 200 (any Owner; `id`, `displayName`, `email` only) | ✔ 200 (any Owner; `id`, `displayName`, `email` only) |
| View raw responses (F-10/F-12) | ✘ 401 | ✘ 403 | ✔ (published/closed; identified identity fields, anonymous answers only; draft 409) | ✘ 404 |
| List own responses (F-11) | ✘ 401 | ✔ (own rows only) | ✘ 403 | n/a |
| Set survey mode (F-12) | ✘ 401 | ✘ 403 | ✔ (draft only; otherwise 409) | ✘ 404 |
| Submit anonymous response (F-12) | ✘ 401 | ✔ (eligible, published, once; answer identity separated) | ✘ 403 | ✘ 403 |
| Export CSV (F-13) | ✘ 401 | ✘ 403 | ✔ (published/closed) | ✘ 404 |
| Filter/compare analysis (F-14) | ✘ 401 | ✘ 403 | ✔ (published/closed) | ✘ 404 |

Sprint 2 note (F-09): for a survey with `eligibility_mode='selected'`, a respondent **not** in the eligibility list gets 404 (not 403) on `GET /api/surveys/{id}` and `POST /api/surveys/{id}/responses`, and the survey is absent from `GET /api/surveys` — indistinguishable from a non-existent survey (D-15).

F-12 details: anonymous owner raw viewing returns answers without identity or precise time; Respondent history shows participation title/date but no answer detail; anonymous response-detail request is 404 `NOT_FOUND`. F-15 race paths preserve endpoint-specific other-Owner behavior (publish 403; F-06 edit/delete/duplicate, close and eligibility update 404). Origin validation may return 403 before the role matrix for a mismatched browser mutation request.

## 8. Authentication design

| Topic | Design |
|---|---|
| Credentials | email + password; accounts seeded in Sprint 1 |
| Password storage | argon2id or bcrypt (cost ≥ 10), per-password salt; never logged or returned |
| Login | Verify hash; on success create session: 32-byte random token; store SHA-256 of token in `sessions` with `created_at = now`, `last_activity_at = now`, `expires_at = now + SESSION_ABSOLUTE_MINUTES`; set cookie `sid` (`HttpOnly; SameSite=Lax; Path=/; Secure; Max-Age = SESSION_ABSOLUTE_MINUTES * 60`) (Secure off only for local HTTP) |
| Failure | Same 401 `INVALID_CREDENTIALS` and similar response for unknown email and wrong password |
| F-15 login limiter | Serialize the per-account+IP threshold check, credential verification and failure-or-success update atomically in the shared store. Before credential lookup, block when five failures remain in the rolling 15-minute window; success deletes that pair; 429 `RATE_LIMITED` includes integer `Retry-After`. No account lockout or account-existence signal. |
| Current user | Middleware loads session by hashed token; rejects missing, unknown, expired (idle >= SESSION_IDLE_MINUTES or age >= SESSION_ABSOLUTE_MINUTES) or revoked sessions with 401; on successful request updates `last_activity_at = now`; exposes `{id, displayName, role}` |
| Logout | Sets `revoked_at`, clears cookie; subsequent use of the token → 401 |
| Expiry | Two-part policy (CHG-03): sliding idle timeout (`SESSION_IDLE_MINUTES`, default 30 min) renewed on every authenticated request, and absolute maximum ceiling (`SESSION_ABSOLUTE_MINUTES`, default 480 min = 8 hours). `SESSION_TTL_MINUTES` is deprecated and ignored. Startup validates positive values and `idle <= absolute`. |
| F-15 request order | CORS preflight handling first; state-changing Origin/Referer gate before login limiter/auth or protected route session loading; login limiter check before credential lookup; on protected routes `loadSession` (Lab 7 validation/renewal) → role guard → ownership/status/conditional write. Origin rejection returns 403 without reaching business mutation. |
| Sprint 2/3 protected endpoints (Lab 7 note) | Every F-06..F-14 protected route keeps `loadSession` → role guard → ownership/status checks; F-15's Origin gate is earlier and does not bypass session expiry or renewal. Client mid-session 401 behavior remains unchanged (CHG-03 §11 gap). |
| CSRF / Origin | SameSite=Lax remains. F-15 additionally requires allowed `Origin`, or allowed `Referer` when Origin is absent, for POST/PUT/PATCH/DELETE. If both are absent, accept only requests with no Fetch Metadata headers (non-browser clients). This is not a CSRF-token redesign. |
| Login rate-limit history | No login rate limiting in Sprint 1/Lab 7 baseline; F-15 adds the bounded account+IP failure window. |

## 9. Configuration

| Variable | Secret? | Purpose | Example (placeholder only) |
|---|---|---|---|
| `APP_ENV` | no | `development` / `test` / `production` | `development` |
| `PORT` | no | HTTP port | `8080` |
| `LOG_LEVEL` | no | logging verbosity | `info` |
| `APP_VERSION` | no | commit SHA exposed by `/api/health` | `dev` (set at build) |
| `CORS_ALLOWED_ORIGINS` | no | allowed UI origins; F-15 also validates Origin/Referer on state-changing requests | `http://localhost:5173` |
| `SESSION_IDLE_MINUTES` | no | sliding idle session timeout in minutes (default 30, CHG-03) | `30` |
| `SESSION_ABSOLUTE_MINUTES` | no | absolute maximum session lifetime in minutes (default 480 / 8h, CHG-03) | `480` |
| `SESSION_TTL_MINUTES` | no | *(deprecated & ignored)* replaced by `SESSION_IDLE_MINUTES` and `SESSION_ABSOLUTE_MINUTES` | `60` |
| `LOGIN_RATE_LIMIT_MAX_ATTEMPTS` | no | failed login attempts in the account+IP rolling window (default 5) | `5` |
| `LOGIN_RATE_LIMIT_WINDOW_MINUTES` | no | rolling failure window in minutes (default 15) | `15` |
| `COOKIE_SECURE` | no | set `true` behind HTTPS | `false` locally |
| `POSTGRES_USER` | no | local DB superuser (docker compose) | `feedbackloop` |
| `POSTGRES_PASSWORD` | **yes** | local DB password (docker compose) | `<set locally>` |
| `POSTGRES_DB` | no | local database name (test DB = `<POSTGRES_DB>_test`) | `feedbackloop` |
| `DATABASE_URL` | **yes** | app DB connection string | `<set locally / Secret Manager>` |
| `DATABASE_URL_TEST` | **yes** | test DB connection string; tests refuse to run if missing or equal to `DATABASE_URL` | `<set locally>` |
| `SEED_PASSWORD` | **yes** | password for seeded demo users (local/test) | `<shared privately>` |

Rules: all settings come from the environment; `.env` is git-ignored; `.env.example` has placeholders only; no real secrets in Git, images, logs or PDFs.

## 10. Test strategy

| Level | Scope | Where |
|---|---|---|
| Unit | Domain validators, transition table, aggregation, role guard | per feature |
| API/DB integration | Real API + real test DB: persistence, permissions, constraints, concurrency, rollback | per feature + TEST-01 |
| E2E | Browser journeys through UI → API → DB | TEST-01 (+1 per feature) |
| Manual | Clean-clone setup, UI-state checklist | TEST-01 |

TDD for BR-01, BR-02, BR-03, BR-06 and the authorization rules: commit failing test, then fix, keep both commit IDs as evidence.

## 11. Deployment plan (design now, executed in Lab 5)

| Component | Plan |
|---|---|
| Packaging | One Docker image (multi-stage), config only via env, listens on `PORT` |
| Local | `docker-compose` with app + database for fresh-clone check |
| GCP (reference) | Artifact Registry (image tagged with full commit SHA) → Cloud Run (min instances 0) → Cloud SQL PostgreSQL (data + sessions persist) ; Secret Manager for `DATABASE_URL` |
| CI/CD | GitHub Actions: PR → build + migrate + tests; required check blocks merge; deploy only from `main` |
| Migrations | Run as a separate step before the new revision receives traffic; additive only |
| Release identification | Tag/commit SHA exposed via `GET /api/health` (`APP_VERSION`) |
| Cost | Budget alert first, smallest DB tier, pause/teardown when idle |

## 12. Risks

| ID | Risk | Mitigation |
|---|---|---|
| RISK-01 | Stack not yet chosen delays F-01 | Resolve Q-01 on day 1; keep design stack-neutral |
| RISK-02 | Time pressure with Lab 5 due the same day | Spec-first commit today; F-02/F-03/F-04 in parallel after F-01 |
| RISK-03 | Concurrency test flaky | Rely on DB unique constraint; test via parallel requests against real DB |

## 13. Revision history

| Version | Date | Author | Change |
|---|---|---|---|
| v0.1 | 2026-11-10 | `<A>`, `<B>` | Initial baseline |
| v0.2 | 2026-11-11 | `<A>`, `<B>` | Added POSTGRES_* and DATABASE_URL_TEST to §9; documented local DB and test database setup (F-01, Issue #02) |
| v0.3 | 2026-11-28 | Worapol360, aranedlek | CHG-03 session policy: added `last_activity_at` to `sessions` table in §4; updated §8 authentication design with sliding idle timeout (30 min) and absolute max (8 h); updated §9 configuration with `SESSION_IDLE_MINUTES`, `SESSION_ABSOLUTE_MINUTES`, and marked `SESSION_TTL_MINUTES` deprecated |
| v0.4 | 2026-12-09 | Worapol360, aranedlek | Sprint 2 contracts (issue #74): added §3.2 module responsibilities and §4.2 data model changes; extended §6.1 endpoint catalogue and behaviour notes; extended §7 role matrix with F-06..F-11 operations and the F-09 404 rule; added the Lab 7 session-middleware note in §8 |
| v0.5 | 2026-12-13 | Team | Added the CHG-06 `GET /api/owner/surveys/respondents` endpoint to §6.1 and its owner-only 401/403/200 permissions and exact response-field policy to §7; CHG-06 remains pending teammate confirmation |
| v0.6 | 2026-12-13 | Worapol360 | Added Sprint 3 data paths/endpoints/permissions; CHG-12 anonymous mode extension; F-14 UTC analysis and suppression; F-15 Origin/login limiter order, race policy and defaults |
