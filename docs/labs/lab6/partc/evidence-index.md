# Lab 6 Part C — Evidence Index

Screenshot timestamps are not recorded in any text note, so the Time column is
"not recorded" and will be filled in by a human.

| Evidence ID | Action | Expected | Actual | Time | Version | File |
|---|---|---|---|---|---|---|
| EV-C-00 | Reporter TD_QMS screenshot of their run of UAT-05 step 7 on the exercise build (received with Issue #59) | Owner account is blocked by the frontend route guard and the Not Allowed page is shown | Not Allowed page not shown; the respondent "Published surveys" view renders and then an API permission error appears (per the received report) | not recorded | `v0.1.2-sprint1-exercise` (`46b77562cda8fd15963a47eb5fca9f03e995e57e`, per the received report) | docs/labs/lab6/partc/evidence/EV-C-00_received-QMS-screenshot.png |
| EV-C-01 | Our reproduction: as `owner2@example.test`, open `http://localhost:5173/surveys` on the exercise build | Redirect to the Not Allowed page | "Published surveys" page rendered with the red error banner "You do not have permission to perform this action"; no survey items listed | not recorded | `v0.1.2-sprint1-exercise` (`46b77562cda8fd15963a47eb5fca9f03e995e57e`) | docs/labs/lab6/partc/evidence/EV-C-01_repro-exercise-surveys-page.png |
| EV-C-02 | Our reproduction: API check `GET /api/surveys` as `owner2@example.test` | 403 `FORBIDDEN` (backend still protects data) | 403 `FORBIDDEN` with body `{"error":{"code":"FORBIDDEN","message":"You do not have permission to perform this action"}}` | not recorded | `v0.1.2-sprint1-exercise` (`46b77562cda8fd15963a47eb5fca9f03e995e57e`) | docs/labs/lab6/partc/evidence/EV-C-02_repro-exercise-api-403.png |
| EV-C-03 | Baseline check: as `owner2@example.test`, open `http://localhost:5173/surveys` on `v0.1.1-sprint1-uat` | Redirect to the "Not allowed" page | "Not allowed" page shown ("You do not have permission to view this page.") — baseline unaffected | not recorded | `v0.1.1-sprint1-uat` (`8d2f8d0c9b36588e04b05e18ee1aea42cfec95d0`) | docs/labs/lab6/partc/evidence/EV-C-03_baseline-v011-not-allowed.png |

All four evidence files named in the received report (EV-C-00 .. EV-C-03) exist
under `docs/labs/lab6/partc/evidence/`; no mismatches and no renames.
