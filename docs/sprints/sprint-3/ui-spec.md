# Sprint 3 UI Specification

| Item | Value |
|---|---|
| Sprint | 3 (F-12 and F-13 only) |
| Version | v0.1 |
| Date | 2026-12-13 |
| Status | **Draft** |
| Authors | Student A (Worapol360), Student B (aranedlek) |
| Related | `feature-specs.md`, `api-spec.md`, `tests.md` (this folder); `../../system-sds.md` §5; `../sprint-1/ui-spec.md`, `../sprint-2/ui-spec.md` |

Shared conventions remain unchanged: navbar/session behavior, role guards, inline `fields[]` validation, loading/empty/error states on data screens, and responsive use at 375 px and 1280 px. Hidden/disabled controls are convenience only; backend authorization remains authoritative. No secrets or environment values are displayed.

## F-12 Anonymous mode

| Screen / element | Behaviour |
|---|---|
| `/owner/surveys/new` and `/owner/surveys/:id/edit` — mode selector | Add a clearly labeled `Identified` / `Anonymous` selector (testid `survey-mode`). New survey defaults to Identified. Anonymous helper text explains answers are stored separately from participation identity and that the Owner can see answers but not respondent identity. |
| Mode validation | Invalid server `fields[]` is shown beside the selector. During save the control is disabled and displays loading feedback. Existing draft edit/save error handling is retained. |
| `/owner/surveys/:id` (draft) | Show current mode. Owner may change it while draft; save success updates the badge. Loading, error, success and empty behavior follow existing survey detail patterns. |
| `/owner/surveys/:id` (published/closed) | Show immutable mode badge. No mode edit control; explain "Survey mode is locked after publishing." API still returns 409 for stale clients. |
| `/surveys/:id` (anonymous respondent form) | Before any submit control, show persistent notice: **"This survey is anonymous. Your answers are stored separately from your participation record; your identity is not shown with your answers."** The notice appears before the respondent can submit, including on narrow screens. Do not claim anonymity for an identified survey. |
| Submit action | Button loading/disabled during submit. Success uses a generic confirmation and does not display a response ID. Validation `422` displays field errors and keeps answers. 409 duplicate/open-state uses a clear error banner. 401/403/404 use existing auth/not-found handling; retry is offered only for transient network/5xx errors. |
| `/owner/surveys/:id/responses` (F-10) for anonymous | Render answer-only cards/table without respondent, email, participation date, submitted time, or response ID. Empty state "No responses yet"; loading skeleton; error banner with Retry only for network/5xx; 401/403/404/409 are not retried. |
| `/responses` (F-11) | Identified rows remain unchanged. Anonymous participation rows show survey title, **participation date** and an "Anonymous — no response detail" badge; no detail link or answer preview. Loading, empty ("You have not answered any survey yet"), error + Retry for transient failures, and existing pagination are retained. |
| `/responses/:id` | Existing identified detail remains unchanged. If an anonymous response ID is requested, display the existing not-found screen from 404 `NOT_FOUND`; do not reveal survey participation or answer content. |
| Responsive/accessibility | Keep 375 px usable without horizontal page scroll; wrap notice and helper text; mode selector and notice have accessible labels and are keyboard reachable. |

**Anonymous wording rule.** Render or document the word "anonymous" only when the survey's persisted mode is `anonymous` and the separation contract is implemented and protected by schema/query privacy tests. Never infer anonymity from missing identity fields or a failed identity lookup.

## F-13 CSV export

| Screen / element | Behaviour |
|---|---|
| `/owner/surveys/:id` | Show **Export CSV** for owned published/closed surveys only. For draft, hide/disable with hint "Export is available after publishing"; backend still enforces 409. |
| Download | Click calls `GET /api/owner/surveys/:id/export.csv`; show a busy state and prevent duplicate clicks while starting download. Browser downloads server-provided `survey-{id}-results.csv`; do not construct filename from title. On success retain survey page and show a success announcement. |
| States | Detail loading/error states follow existing F-10/F-11 patterns. For download network/5xx show `export-error` and Retry; 401/403/404/409 show safe role/not-found/draft messaging with no automatic retry. No response body or error page is treated as a successful CSV download. |
| Privacy | UI does not generate CSV client-side or fetch participation data. Anonymous export has no identity/time fields; identified export follows the F-10 identity policy. |
| Accessibility | Export button has a descriptive accessible name; loading and download success/error are announced through the existing status/alert pattern. |

Testids: `survey-mode`, `anonymous-notice`, `anonymous-confirmation`, `anonymous-history-{surveyId}`, `export-csv`, `export-loading`, `export-error`, `export-retry`.

## Revision history

| Version | Date | Change | Reason |
|---|---|---|---|
| v0.1 | 2026-12-13 | Initial F-12/F-13 UI contract | Issue #87 |
