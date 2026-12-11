# Sprint 2 UI Specification

| Item | Value |
|---|---|
| Sprint | 2 (F-06 … F-11) |
| Version | v0.2 |
| Date | 2026-12-11 |
| Status | **Draft** |
| Authors | Student A (Worapol360), Student B (aranedlek) |
| Related | `feature-specs.md`, `api-spec.md`, `tests.md` (this folder); `../../system-sds.md` §5 (shared routes, navbar, guards, loading/empty/error states) |

Shared conventions are inherited from `../../system-sds.md` §5 and the Sprint 1 `../sprint-1/ui-spec.md`: navbar with current user + Logout, `/login` redirect for anonymous users, "not allowed" page for cross-role routes, **loading / empty / error states on every data screen** (NFR-09), inline validation next to the field, hidden/disabled controls are convenience only — the backend enforces authorization. Lab 7 note: the client still clears the user only on the mount-time `GET /api/auth/me`; a mid-session 401 (idle ≥ 30 min or absolute ≥ 8 h) renders the page's error state until a full reload (known gap from CHG-03 §11) — Sprint 2 screens follow the same pattern (error state + Retry; no new redirect logic).

Stable testids follow the Sprint 1 pattern (`summary-*`, `option-count-{optionId}`, …); Sprint 2 adds `testid`s listed per screen below. Responsive rule (from AC-F05-12/13): usable at 375 px and 1280 px, long labels wrap (`overflow-wrap: anywhere`), no horizontal page scroll.

---

## F-06 Draft survey management

| Screen / element | Behaviour |
|---|---|
| `/owner/surveys/:id` (detail) | Draft status adds three controls: **Edit** (link to `/owner/surveys/:id/edit`), **Duplicate**, **Delete**. For `published`/`closed` surveys the controls are hidden/disabled (convenience only — API still returns 409). Duplicate → POST, button shows loading text, on 201 navigate to the new draft detail; on 409/404 show error banner. |
| `/owner/surveys/:id` (list row) | Adds a **Duplicate** action per row for drafts (same states as above). |
| `/owner/surveys/:id/edit` (new screen) | Same form as `/owner/surveys/new` pre-filled with the persisted survey; **Save** (PUT) and **Cancel**. While saving: button disabled + loading text. Invalid input: inline field errors from server `fields[]` (nothing lost — the original structure stays). Success: toast/banner "Saved" + redirect to detail. 409 (no longer draft) → error banner with a link to the detail page; 404 → "not found" state. |
| Delete confirmation | Modal: "Delete draft «title»? Questions and options are removed permanently." Confirm → DELETE (loading on button); success → redirect to `/owner/surveys` with the row gone; 409/404 → error banner; Cancel sends no request. |
| States | All three screens: loading skeletons/spinners, empty owner list ("No surveys yet" — existing), error state with Retry for network/5xx (no Retry for 401/403/404 — same rule as `summary-retry`). |
| Responsive | Edit form stacks single-column under 600 px; buttons wrap; no horizontal scroll at 375 px. |

Testids: `survey-edit`, `survey-duplicate`, `survey-delete`, `survey-delete-confirm`, `survey-save`, `survey-form-error`.

## F-07 Additional question types

| Screen / element | Behaviour |
|---|---|
| `/owner/surveys/new` and `/owner/surveys/:id/edit` | Type selector offers four types: `single_choice`, `rating`, **`free_text`**, **`multi_select`**. `free_text`: no options editor. `multi_select`: options editor (2–10, as single_choice) plus optional `minSelections` / `maxSelections` numeric inputs (defaults shown as placeholders 1 / option count); client-side check `1 ≤ min ≤ max ≤ options` with inline error before submit. Existing single_choice/rating UI unchanged. |
| `/surveys/:id` (answer form) | `free_text` renders a text area with a character counter at 1000 (block + inline error beyond); `multi_select` renders a checkbox group (at least one required by default; disabled Submit while saving). Validation errors highlighted per question, from server `fields[]`. Already-answered/disabled-form behaviour unchanged. |
| `/owner/surveys/:id/summary` | `multi_select` questions render like single_choice rows (label, count, percent) with testids `ms-count-{optionId}` / `ms-percent-{optionId}` — percent shown to 1 decimal, **no** "sums to 100" claim in UI. `free_text` questions render a single row "N answers" with testid `ft-answer-count-{questionId}`; **no raw text** is ever rendered here. All other summary behaviour (testids, Refresh/Retry, `no-store`) unchanged. |
| States | Loading/empty/error states on create/edit, answer and summary screens (existing patterns). Empty summary with only free_text questions still shows "No responses yet". |
| Responsive | Checkbox groups and text areas full-width; counter does not overflow at 375 px. |

Testids: `q-type-{index}`, `q-mmin-{index}`, `q-mmax-{index}`, `answer-text-{questionId}`, `answer-ms-{questionId}`, `ms-count-{optionId}`, `ms-percent-{optionId}`, `ft-answer-count-{questionId}`.

## F-08 Close survey

| Screen / element | Behaviour |
|---|---|
| `/owner/surveys/:id` (detail) | For `published` surveys adds **Close** button (testid `survey-close`), styled as a destructive action. Confirmation dialog (testid `survey-close-confirm`): "Close «title»? No new responses will be accepted; existing responses and the summary remain." Confirm → POST close (loading state); success → status badge becomes `closed`, `closedAt` shown, Close control hidden; 409 → error banner ("already closed or not published"); 404 → "not found"; Cancel sends no request. |
| Status badge | Third visual state `closed` (distinct from draft/published) wherever badges render (owner list, detail, summary header). |
| `/surveys` (respondent) | No change — closed surveys disappear from the list automatically (existing F-03 behaviour). |
| States | Loading (button), error banner (409/403/404), success via badge update; empty/error states on detail unchanged. |
| Responsive | Buttons wrap under 600 px; dialog fits 375 px without scroll. |

Testids: `survey-close`, `survey-close-confirm`, `status-badge` value `closed`.

## F-09 Respondent eligibility control

| Screen / element | Behaviour |
|---|---|
| `/owner/surveys/new` and `/owner/surveys/:id/edit` — eligibility section | Radio pair: **All respondents** (default) / **Selected respondents** (testid `elig-mode-all`, `elig-mode-selected`). Choosing "Selected" reveals an account picker loaded from `GET /api/owner/surveys/respondents` (owner-only; only id, display name, email; testid `elig-picker`, rows `elig-option-{userId}`) with inline error for empty selection. Creating with default `all` sends no eligibility PUT; selected mode creates the draft then saves eligibility. If that PUT fails, navigate to the created draft's edit page and show an alert that the survey was created but eligibility was not saved (`eligibility-save-error`); saving edits there does not create another survey. On edit, Save eligibility sends PUT; server `fields[]` errors (unknown/duplicate/owner id, > 200 ids) render inline. When the survey is not `draft`, the whole section is disabled with hint "Eligibility is locked after publishing" (convenience only — API returns 409). |
| `/owner/surveys/:id` (detail) | Shows current eligibility as a badge/text: "All respondents" or "Selected: N respondents". |
| `/surveys` and `/surveys/:id` (respondent) | No visible change for eligible respondents. An ineligible respondent simply never sees the item; opening an ineligible URL directly renders the existing **"not found"** state (404 — no existence leak). Submitting an ineligible survey (stale tab) shows the existing not-found/error state and the form stays disabled. |
| States | Loading (picker data), empty ("No respondent accounts available" if seed empty), error + Retry for network/5xx, inline validation errors; list/detail loading/empty/error unchanged. |
| Responsive | Picker scrolls vertically inside its section; single column under 600 px; no horizontal scroll at 375 px. |

Testids: `elig-mode-all`, `elig-mode-selected`, `elig-picker`, `elig-option-{userId}`, `elig-save`, `elig-error`, `elig-locked-hint`, `eligibility-save-error`.

**Contract revision (v0.2, 2026-12-11).** The owner needs a respondent list to choose eligible users, and eligibility must be settable at creation time. The owner create page therefore exposes the all/selected picker and the selected-mode recovery state described above.

**Status: pending teammate confirmation.**

## F-10 Raw-response access policy and viewer

| Screen / element | Behaviour |
|---|---|
| `/owner/surveys/:id/responses` (new screen; link "View raw responses" on `/owner/surveys/:id`, visible for published/closed surveys) | Table columns: **Respondent** (display name; email as secondary line), **Submitted** (ISO local time), **Answers** (question text + answer: option label(s), rating value, or free-text paragraph). Newest first. Pagination footer (testid `raw-page`, `raw-prev`, `raw-next`, `raw-total`) showing "Page X of Y · N responses" using `page/limit/total`. |
| States | Loading: spinner/skeleton rows. Empty: "No responses yet" (testid `raw-empty`). Error: `raw-error` with Retry for network/5xx; 403 → "not allowed", 404 → "not found", 409 → "raw responses are available after publishing" — **no Retry** for 401/403/404/409. |
| Validation | `limit`/`page` are not user-editable beyond prev/next, so the 422 boundary (`limit>100`) is enforced by the API and covered in tests, not reachable from the UI. |
| Privacy | The screen never renders password/session material (it is not returned by the API). Free-text answers render as plain text (wrapped, not truncated). |
| Responsive | Under 768 px the table stacks into respondent/submitted header + answer cards (no horizontal scroll at 375 px); long free-text wraps; at 1280 px full table. |

Testids: `raw-page`, `raw-prev`, `raw-next`, `raw-total`, `raw-empty`, `raw-error`, `raw-retry`, `raw-respondent-{responseId}`.

## F-11 Respondent response history

| Screen / element | Behaviour |
|---|---|
| `/responses` (new screen; navbar item for respondents — "My responses") | List rows: survey **title**, **submitted time**, link to `/responses/:id`. Newest first; pagination identical to F-10 (`hist-page`, `hist-prev`, `hist-next`, `hist-total`). |
| Empty state | "You have not answered any survey yet" (testid `hist-empty`) with a link to `/surveys`. |
| States | Loading skeleton; `hist-error` + Retry for network/5xx (no Retry for 401/403); 403 for owners → the existing "not allowed" page (owners should not open this route; guard is convenience only). |
| `/responses/:id` (existing F-04 detail) | Unchanged; rows link here. Responses to closed surveys remain listed and openable (D-24). |
| Responsive | Single-column list under 600 px; title wraps; no horizontal scroll at 375 px. |

Testids: `hist-page`, `hist-prev`, `hist-next`, `hist-total`, `hist-empty`, `hist-error`, `hist-retry`, `hist-item-{responseId}`.

---

## Revision history

| Version | Date | Author | Change |
|---|---|---|---|
| v0.1 | 2026-12-09 | Worapol360, aranedlek | Initial Sprint 2 UI contract for F-06..F-11 (issue #74) |
| v0.2 | 2026-12-11 | Worapol360 | Contract revision: owner respondents list and create-time eligibility picker/recovery; Status: pending teammate confirmation |
