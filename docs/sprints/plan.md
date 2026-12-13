# Three-Sprint Plan

Version v0.3 – 2026-12-13 (Sprint 3 contracts and work allocation added, issue #87; prior v0.2 – 2026-12-09).

## 1. Sprint overview

| Sprint | Goal | Features | Dependencies | Completion outcome | Checkpoint |
|---|---|---|---|---|---|
| **1** | Small working domain slice with authentication, permissions and persistence: create → publish → respond → summarise an *identified* survey | DOC-01, F-01, F-02, F-03, F-04, F-05, TEST-01 | DOC-01 → F-01 → F-02 → F-03 → F-04 → F-05 → TEST-01 | Release on `main` with tag; all Sprint 1 AC verified; local setup documented | Deliverable 1 (extended to 15 Nov, with Lab 5) |
| **2** | Core expansion: complete survey lifecycle and richer questions | F-06, F-07, F-08, F-09, F-10, F-11 (+ Lab 5 SYS-03 maintained) | Sprint 1 release; F-08 before F-09; F-10 before Sprint 3 | Deployed integrated increment; contracts + tests for each feature | Deliverable 2 (29 Nov) |
| **3** | Remaining features, integration and hardening | F-12, F-13, F-14, F-15 | F-10 before F-12/F-13; then F-12 → F-13 → F-14 → F-15 | Complete product, regression suite passing, remaining-work list empty or disclosed | Progress 29 Nov, complete by 13 Dec |

## 2. Sprint 1 scope

**Included:** authentication with two roles and seeded accounts; draft survey creation (single-choice, rating); publication; response submission with duplicate prevention and validation; own-response retrieval; owner aggregate summary; backend authorization; unit, API/DB and E2E tests; local setup docs.

**Excluded from Sprint 1 (and why):**

| Deferred item | Sprint | Reason |
|---|---|---|
| Edit/delete/duplicate drafts | 2 | Not needed for the vertical slice; BR-04 guard is in place |
| Close survey, eligibility lists | 2 | Need new state transition and policy; closed handled by seed |
| Free-text, multi-select | 2 | Aggregation is harder; two types suffice |
| Raw data view | 2 | Access policy must be designed first |
| Anonymous mode | 3 | Needs privacy design; risk of mislabelling (DEC-07) |
| CSV export, advanced analysis | 3 | Depend on raw-data policy |

**Feasibility:** 5 features, ~51 AC, 66 feature tests plus 13 system tests. Work is parallel after F-01 (F-02/F-03 and F-04 tests/specs can start together using seed surveys).

## 3. Sprint 2 scope, owners and order (F-06 … F-11)

**Contracts:** all four Sprint 2 contract documents (`sprints/sprint-2/feature-specs.md`, `api-spec.md`, `ui-spec.md`, `tests.md`) plus the system-doc updates (srs, features, system-sds, traceability, this plan) are committed on `docs/issue-74-sprint2-contracts` **before any Sprint 2 implementation branch starts** (same rule as §6 below).

**Issue and branch map (Sprint 2, confirmed):**

| Order | Issue | Branch | Purpose | Owner → Reviewer | Labels |
|---|---|---|---|---|---|
| 0 | S2-01 #74 Contracts for Sprint 2 features (F-06..F-11) | `docs/issue-74-sprint2-contracts` | Baseline Sprint 2 contracts and system docs (committed first) | A + B (pair) | `sprint2`, `docs` |
| 1 | S2-02 #75 F-06 Draft management + F-07 Free-text & multi-select questions | `feat/issue-75-f06-f07` | Edit/delete/duplicate; new question types | B → A | `sprint2`, `feature` |
| 2 | S2-03 #76 F-08 Close survey + F-09 Respondent eligibility | `feat/issue-76-f08-f09` | Close transition; eligibility control | A → B | `sprint2`, `feature` |
| 3 | S2-04 #77 F-10 Raw-response access policy & viewer + F-11 Respondent response history | `feat/issue-77-f10-f11` | Raw-response viewer; respondent history | F-10: A → B; F-11: B → A | `sprint2`, `feature` |
| 4 | S2-05 #78 Sprint 2 system tests (cross-feature, permission matrix, regression, E2E) | `test/issue-78-sprint2-system` | TC-INT-08/09, TC-E2E-06/07, TC-MAN-03 | A + B (pair) | `sprint2`, `test` |
| 5 | S2-06 #79 Release sprint2-staging → main, deploy, evidence, Sprint 1 continuity, change/defect register | `chore/issue-79-sprint2-release` | Release and evidence package | A + B (pair) | `sprint2`, `chore` |

**Included:** draft management edit/delete/duplicate (F-06); `free_text` and `multi_select` question types with summary extension (F-07); close survey with `closed_at` and race-safe transition (F-08); respondent eligibility control replacing BR-10 (F-09); raw-response viewer under the revised BR-07 policy with pagination (F-10); respondent response history with pagination (F-11); Sprint 2 STS, system tests (TC-INT-08/09, TC-E2E-06/07, TC-MAN-03) and the consistency check.

**Excluded from Sprint 2:** anonymous mode, CSV export, advanced analysis, hardening (F-12..F-15, Sprint 3); eligibility import/CSV; raw-viewer filtering/sorting beyond newest-first paging; client mid-session 401 redirect fix (Lab 7 known gap, CHG-03 §11).

**Owners and reviewers (no permanent roles; author never approves own PR):**

| Feature | Owner (contract + code + tests) | Reviewer |
|---|---|---|
| F-06 Draft management | Student B (aranedlek) | Student A (Worapol360) |
| F-07 Additional question types | Student B (aranedlek) | Student A (Worapol360) |
| F-08 Close survey | Student A (Worapol360) | Student B (aranedlek) |
| F-09 Eligibility control | Student A (Worapol360) | Student B (aranedlek) |
| F-10 Raw-response viewer | Student A (Worapol360) | Student B (aranedlek) |
| F-11 Response history | Student B (aranedlek) | Student A (Worapol360) |

**Order and dependencies:**

```
#74 contracts (this section)
   ├─► F-06 (B) ─┐
   ├─► F-07 (B) ─┼─► Sprint 2 integration branch ─► TC-INT-08/09 ─► Deliverable 2
   ├─► F-08 (A) ─► F-09 (A) ─┘
   ├─► F-10 (A)   (after F-04, F-05)
   └─► F-11 (B)   (after F-04; parallel)
```

* F-08 before F-09 (eligibility locks with the same draft/publish discipline; close interacts with submit).
* F-06 and F-07 (Student B) run in parallel with F-08 (Student A); F-11 (Student B) can start any time after Sprint 1 (depends only on F-04); F-10 (Student A) after F-04/F-05 contracts are fixed.
* Shared integrations (F-07 summary touches F-05 code; F-09 touches F-04 submit path) are merged through the Sprint 2 integration branch; TC-INT-08/09 run there.
* Timeline: contracts committed 2026-12-09 on `docs/issue-74-sprint2-contracts` (#74); implementation/test/release work follows the issue map above (#75–#79). **Sprint 2 revised completion target: 13 December 2026** (aligned with the final project completion deadline in §1 Sprint 3). The historical Deliverable 2 checkpoint recorded in §1 (29 Nov) is preserved as written and is superseded by this revised target.

**Contract-before-code rule (unchanged from §6):** contracts committed first; then per feature failing tests (`test:`), implementation (`feat:`), docs/evidence — contract changes after the fact are new revision rows, never silent edits (CHG rows in `traceability.md`).

## 4. Issue and branch map (Sprint 1)

Branch flow: `main` (release) ← `sprint1-staging` (integration, from `main`) ← feature branches (from `sprint1-staging`). Feature PRs target `sprint1-staging`; when Sprint 1 is accepted, a release PR `sprint1-staging → main` is opened, reviewed, merged and tagged `v0.1.0-sprint1`.

| Order | Issue | Branch | Purpose | Owner → Reviewer | Labels |
|---|---|---|---|---|---|
| 0 | #01 [DOC-01] Sprint 1 Specification & Planning | `docs/issue-01-sprint1-specification` | Baseline docs and contracts (committed first) | A + B (pair) | `sprint1`, `docs` |
| 1 | #02 [F-01] Authentication, Session and Role-Based Access | `feature/issue-02-sprint1-auth` | Login, logout, current user, roles | A → B | `sprint1`, `feature` |
| 2 | #03 [F-02] Survey Creation with Questions | `feature/issue-03-sprint1-survey-create` | Create survey, questions | B → A | `sprint1`, `feature` |
| 3 | #04 [F-03] Survey Publication | `feature/issue-04-sprint1-survey-publish` | Publish, visibility | A → B | `sprint1`, `feature` |
| 4 | #05 [F-04] Response Submission with Duplicate Prevention | `feature/issue-05-sprint1-response-submit` | Respond, validate, no duplicates | B → A (pair on tests) | `sprint1`, `feature` |
| 5 | #06 [F-05] Owner Aggregate Summary | `feature/issue-06-sprint1-summary` | Summary | A → B | `sprint1`, `feature` |
| 6 | #07 [TEST-01] Sprint 1 Integration & E2E Testing | `test/issue-07-sprint1-integration-e2e` | Cross-feature and E2E tests | A + B (pair) | `sprint1`, `test` |

Lab 5 issues and PRs additionally carry the `lab5` label.

Sequencing:

```
DOC-01 ─► F-01 ─► F-02 ─► F-03 ─► F-04 ─► F-05 ─► TEST-01 ─► release PR
                   └─ F-03 spec/tests can start in parallel with F-02 using seed data
                                   └─ F-04 tests can be written (failing) while F-03 is in review
```

## 5. Work sharing (no permanent roles)

| Area | Student A | Student B |
|---|---|---|
| Documents | SRS (Part A), SDS auth/roles/config | Features + traceability (Part B), SDS data model/API |
| Pair | Sprint plan (Part D), cross-review of all documents | same |
| Features | F-01, F-03, F-05 (spec + tests + code) | F-02, F-04 (spec + tests + code) |
| Review | Reviews F-02, F-04 | Reviews F-01, F-03, F-05 |
| Pair work | F-04 tests (BR-01/concurrency), TEST-01, release PR, PDF assembly | same |

Each owner writes the feature's contract and failing tests first; the reviewer reviews contract, tests and diff. Authors never approve their own PRs; each review records a specific check or finding.

## 6. Spec-first history rule

1. Commit all contracts, STS and DoD on `docs/issue-01-sprint1-specification` and merge into `sprint1-staging` before any implementation branch starts.
2. In each feature branch: commit failing tests (`test: …`), then implementation (`feat: …`), then docs/evidence update. Keep commit IDs for Part F.
3. Contract changes after this point are new revision rows, never silent edits.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Stack undecided (Q-01) | Decide before F-01; record in `system-sds.md` §2 |
| Lab 5 due same day as Deliverable 1 | Finish TEST-01 early; Lab 5 starts from tagged release |
| F-04 is the heaviest feature | Pair on its tests; B owns, A co-writes |

## 8. Sprint 3 scope, owners and order (F-12 … F-15)

**Contracts first.** The four feature contracts and the five system-level documents listed in issue #87 are committed before Sprint 3 tests, then implementation. Each feature follows the sequence contract review → failing tests → implementation → regression evidence. Do not start a later feature's implementation before its dependencies have passed their relevant gates.

| Order | Feature | Owner | Reviewer | Dependencies / gate |
|---:|---|---|---|---|
| 0 | Sprint 3 contracts and system-doc updates (#87) | Student A | Student B | Commit both documentation batches before Sprint 3 tests or code. |
| 1 | F-12 Anonymous mode and identity/answer separation | Student A | Student B | F-04/F-10; migration, duplicate/rollback and schema/query privacy gate. |
| 2 | F-13 CSV export | Student A | Student B | F-10 and F-12; export encoding/injection and DB/F-05 consistency gate. |
| 3 | F-14 Advanced analysis and filtering | Student A | Student B | F-05/F-07/F-12; UTC/filter/anonymity behavior and NFR-11 performance gate. |
| 4 | F-15 Hardening | Student A | Student B | F-12..F-14 plus F-03/F-06/F-08/F-09; rate-limit, Origin, six race regressions and full permission matrix. |

**Execution order:** `contracts + system docs → F-12 tests → F-12 code → F-13 tests → F-13 code → F-14 tests → F-14 code → F-15 tests → F-15 code → final Sprint 3 regression`. F-14 depends on anonymous mode for threshold/no-time behavior; F-15 is last because it validates and hardens the complete Sprint 3 endpoint set.

**Bounded F-15 exclusions:** account-lockout UI, password reset/recovery, 2FA, CAPTCHA and pagination changes are not Sprint 3 hardening deliverables.

## 9. Revision history

| Version | Date | Author | Change |
|---|---|---|---|
| v0.1 | 2026-11-10 | `<A>`, `<B>` | Initial plan |
| v0.2 | 2026-12-09 | Worapol360, aranedlek | Added §3 Sprint 2 scope, owners (A: F-08/F-09/F-10; B: F-06/F-07/F-11), order/dependencies and contract-before-code rule for issue #74; renumbered former §3–§7 to §4–§8 (content unchanged) |
| v0.3 | 2026-12-13 | Worapol360 | Added ordered Sprint 3 allocation, owners, dependencies and contract→tests→code rule for issue #87 |
