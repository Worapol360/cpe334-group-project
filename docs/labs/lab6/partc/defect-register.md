# Lab 6 Part C — Defect Register (Product Team)

Product: **FeedbackLoop** (repository Worapol360/cpe334-group-project).
Product Team: Worapol Saeku (aranedlek).

Versions under test:

| Role | Version | Commit |
|---|---|---|
| Baseline / accepted UAT release | `v0.1.1-sprint1-uat` | `8d2f8d0c9b36588e04b05e18ee1aea42cfec95d0` |
| Exercise build under test | `v0.1.2-sprint1-exercise` | `46b77562cda8fd15963a47eb5fca9f03e995e57e` |

Partner tester team: **TD_QMS**.

Context: this finding comes from the **TA-approved controlled defect exercise**
(TA procedure: the developer team reintroduces one defect on sprint staging; the
independent UAT team finds it). Findings received from the partner are triaged
here by the Product Team.

---

## Received findings

| Finding ID | Reporter | Date | Tested version/commit | Linked case & step | Linked requirement/contract | Preconditions & data | Steps | Expected | Actual | Reporter severity | Our severity & user-impact reason | Evidence | Our reproduction (date, tester, result) | Classification | Reason tied to the contract | Owner | Fix status | Fix Issue/PR | Disposition | Outcome notified to reporter (date/channel) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| F-01 | Team TD_QMS (Issue #59, https://github.com/Worapol360/cpe334-group-project/issues/59) | 2026-11-28 (received) | `v0.1.2-sprint1-exercise` (`46b77562cda8fd15963a47eb5fca9f03e995e57e`) | UAT-05, Step 7 (`docs/labs/lab6/uat-cases.md:208`) | UAT-05 step 7 expected result; shared UI behaviour `docs/system-sds.md:112`; route guard row `docs/sprints/sprint-1/ui-spec.md:12`; API role-guard rule `AC-F01-07` (`docs/sprints/sprint-1/feature-specs.md:52`). The contract states this case only in UAT-05 step 7, the shared "not allowed" behaviour and the API 403 rule — there is no separate frontend AC for this direction, none invented here. | Database reset and seeded per `README.md`; stack running at `http://localhost:5173`; signed in as `owner2@example.test` (Owner Two, owner) | 1. Reset and seed the database according to README.md, then start the stack (`http://localhost:5173`). 2. Sign in as `owner2@example.test`. 3. Enter `http://localhost:5173/surveys` in the address bar and press Enter | Frontend route guard blocks the Owner account and shows the Not Allowed page, because `/surveys` is restricted to Respondent accounts | Frontend does not block the route: `/surveys` renders the Respondent "Published surveys" view for Owner Two, then shows an API permission error ("You do not have permission to perform this action") instead of the Not Allowed page | Medium / High (Frontend Role-Based Access Control / Route Guard bypass) | **Minor** — the backend still returned 403 and no survey data was shown or changed, so data was protected; the user sees a respondent page and a confusing permission error instead of the not-allowed page. Severity may be revised if reproduction had shown disclosed data; it did not (no survey items listed), so the Major trigger does not apply | EV-C-00, EV-C-01, EV-C-02, EV-C-03 (`docs/labs/lab6/partc/evidence/`) | 2026-11-29, tester Worapol Saeku: on `v0.1.2-sprint1-exercise` (`46b77562cda8fd15963a47eb5fca9f03e995e57e`), as `owner2@example.test`, `http://localhost:5173/surveys` rendered the "Published surveys" page with red error banner "You do not have permission to perform this action" instead of redirecting to Not Allowed; no survey items were listed. API: `GET /api/surveys` as owner2 → 403 `FORBIDDEN`. Baseline `v0.1.1-sprint1-uat` (`8d2f8d0`) redirected to the "Not allowed" page | accepted defect | UAT-05 step 7 (`docs/labs/lab6/uat-cases.md:208`) requires a "not allowed" page ("owners cannot use the respondent area") and `docs/system-sds.md:112` says users on a screen of another role see a "not allowed" page; the exercise build renders the respondent screen instead, so stated contract behaviour fails. The API still met its own 403 rule (`AC-F01-07`), which is why the severity is Minor | Worapol Saeku | open | not yet created | fix and re-test with the partner (as part of the controlled exercise, Part D) | not yet sent |

Note on severity revision: if a reproduction had shown disclosed survey data,
the severity would be raised to **Major** because protected data would have left
the intended audience. Our reproduction showed no survey items listed and the
API returned 403, so the finding stays **Minor**.

---

## Classification rules used

| Classification | Rule (one line) |
|---|---|
| accepted defect | The behaviour contradicts stated contract text (UAT case, spec AC, or shared UI behaviour) and is in scope. |
| duplicate | The same underlying defect is already recorded under another finding ID. |
| not-defect | The observed behaviour matches the contract, or is listed as a known limitation / out-of-scope item in `docs/labs/lab6/handoff.md`. |
| enhancement | A request for behaviour that is not in the Sprint 1 contract (never used to relabel a failing acceptance criterion). |

Duplicates: none. Not-defect: none. Enhancement: none.

---

## Outgoing findings (Part B)

Our findings reported to the partner; source of truth:
`docs/labs/lab6/partb/findings-reported.md` (unchanged here).

| Finding ID | Type | Status |
|---|---|---|
| UATF-01 | environment incident (not a product-logic defect) | Fixed by the partner on 2026-11-25, before the main test run on 2026-11-26; the full round was then executed on commit `e304cd9` |
| UATF-02 | handoff gap (documentation / test design) | not recorded (retest result: not recorded) |

---

## Version map

| Item | Value |
|---|---|
| Sprint 1 baseline | `cd3374869785089ed90546b00212d65ada054dfb` |
| Accepted UAT release | `v0.1.1-sprint1-uat` = `8d2f8d0c9b36588e04b05e18ee1aea42cfec95d0` |
| Exercise commit (tip of `v0.1.1-sprint1-uat..v0.1.2-sprint1-exercise`) | `46b77562cda8fd15963a47eb5fca9f03e995e57e` |
| Exercise tag | `v0.1.2-sprint1-exercise` = `46b77562cda8fd15963a47eb5fca9f03e995e57e` (verified equal to the exercise commit) |
| Test commit | not yet |
| Fix commit | not yet |
| Corrected release | not yet |

---

## Baseline statement

`v0.1.1-sprint1-uat` is unaffected: the same navigation as owner2 redirected to
the "Not allowed" page ("You do not have permission to view this page.").
Evidence: EV-C-03 (`docs/labs/lab6/partc/evidence/EV-C-03_baseline-v011-not-allowed.png`).
