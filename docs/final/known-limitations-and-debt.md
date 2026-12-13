# Known Limitations, Defects, and Technical Debt

Project: FeedbackLoop (CPE 334, Theme 10) | Version: Final Delivery | Date: 2026-12-13
- Assessed commit: `4882c0d9468f4704e192fdd31a99f3303c8486d3` (includes `origin/main` `0d3d742` / `v0.2.0-sprint2`)

## 1. Definitions

- **Defect:** Known behavior or deployment state that is incorrect or missing against the released contract or requirements.
- **Technical debt:** A design or implementation compromise that makes future work harder. It is not a label for unfinished required features; those are listed as INCOMPLETE scope.
- **Incomplete scope:** A required or planned feature not delivered in this release.

## 2. Register

| ID | Type | Item | Impact | Severity | Status / Next Action |
|---|---|---|---|---|---|
| INC-01 | Incomplete scope (F-15) | No login rate limiting | Repeated password guessing is not throttled | High | INCOMPLETE. Cut due to time constraints. Next: throttle after 5 failures per account+IP per 15 min with `429` and `Retry-After` per Sprint 3 contract. |
| INC-02 | Incomplete scope (F-15) | No Origin/CSRF check on state-changing requests | Only `SameSite=Lax` cookies protect against cross-site requests | Medium | INCOMPLETE. Cut due to time constraints. Next: verify `Origin` against `CORS_ALLOWED_ORIGINS` for `POST/PUT/PATCH/DELETE`. |
| DEF-01 | Defect | Concurrent-delete race on `edit/PUT`, `close`, `delete`, `duplicate`, and `eligibility` update returns `409` instead of `404` when the survey is deleted between the existence check and conditional update | Wrong HTTP status code under a race condition; no data corruption observed or expected | Low | Open. Publish endpoint was fixed earlier (`TC-INT-16`, commit `ae9de703` and follow-up `404` fix). Next: re-read the row when conditional update count is `0` (`404` if missing, `409` if wrong state) with regression tests per endpoint. |
| DEF-02 | Defect (Deployment) | GitHub Actions run `49132534183` failed at Cloud Run migration job `s3ed50763-migrate-fxjfn` (`prisma migrate deploy`); the Cloud Run service revision was not updated | Final release is not confirmed running on Cloud Run (`v1.0.0-final` verified via local test suite and container build only) | High | Open. Job log inspection in GCP Console pending (`gcloud` CLI not installed on local workstation at submission time). Next: inspect `s3ed50763-migrate-fxjfn` logs in GCP Console, resolve DB/migration blocker, re-run `deploy.yml`, and verify `GET /api/health`. |
| DEBT-01 | Technical debt | Login runs `bcrypt.compare` only when the user exists, so response timing can reveal registered email addresses | Potential account enumeration via response timing | Low | Open (pre-existing since Sprint 1). Next: compare against a dummy bcrypt hash when user lookup returns null. |
| DEBT-02 | Technical debt | Same "update count `0` maps to `409`" pattern may exist in other conditional updates | Same class of status-code mismatch as `DEF-01` | Low | Open. Audit and unify conditional update handlers alongside `DEF-01`. |
| DEBT-03 | Technical debt | Several E2E tests use "fail only the first request" interception in `f05.spec.js` (`TC-F05-17`, `21a`, `21b`) | Potentially fragile under React StrictMode double-invocations | Low | Open. All pass in final `npm test` run; convert to state-flag interception if flakiness occurs. |
| DEBT-04 | Technical debt | Owner survey list endpoints lack pagination controls | Response payload and UI rendering may slow down for owners with large survey counts | Low | Open. Add offset/cursor pagination in a future maintenance release. |
| LIM-01 | Limitation | Independent UAT re-test was not performed on the final release | End-user acceptance on the final revision is not independently signed off | High | Open. Recorded honestly in `definition-of-done-review.md`; pending independent tester execution. |
| LIM-02 | Limitation | No peer review on the final release PR; Student A (`Worapol360`) implemented F-11, F-12..F-14, release tasks, and final documentation alone as Student B (`aranedlek`) was unavailable late in the project | Reduced peer review coverage and uneven team contribution in the final phase | Medium | Recorded transparently in release PR, DoD review, and project contribution records. Earlier Sprint 1–3 PRs include teammate reviews. |
| LIM-03 | Limitation | `CHG-06` (respondents list endpoint and create-time eligibility editor) remains unconfirmed in writing by teammate | Contract expansion lacks formal two-party sign-off | Low | Open. Status remains pending written teammate confirmation. |

## 3. Notes

- Defects and debt above reflect all known issues at submission time, based on Sprint 2 and Sprint 3 PR reviews, system tests (`#78`), deployment run `49132534183`, and the local `npm test` run on commit `4882c0d` (`320` passed, `0` failed, `0` skipped).
- Passing automated tests do not cover unimplemented F-15 requirements (`INC-01`, `INC-02`, `DEF-01`).