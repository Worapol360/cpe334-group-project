# F-01 — Owner account is not blocked by the frontend route guard on /surveys (received from TD_QMS)

Source: https://github.com/Worapol360/cpe334-group-project/issues/59
Reporter team: TD_QMS. Date received: 2026-11-28.
Outcome notified to reporter: not yet sent.

The report below is stored verbatim as received.

---

Summary: Owner account is not blocked by the frontend route guard when navigating
directly to the Respondent /surveys page (UAT-05 Step 7).
Environment: repo Worapol360/cpe334-group-project; tag v0.1.2-sprint1-exercise
(46b77562cda8fd15963a47eb5fca9f03e995e57e); test case UAT-05 (Step 7).
Severity (reporter): Medium / High (Frontend Role-Based Access Control / Route
Guard bypass).
Steps: 1. Reset and seed the database according to README.md, then start the
stack (http://localhost:5173). 2. Sign in as owner2@example.test (Owner Two,
owner). 3. Enter http://localhost:5173/surveys in the address bar and press Enter.
Expected: The frontend route guard blocks the Owner account and shows the Not
Allowed page because /surveys is restricted to Respondent accounts.
Actual: The frontend does not block the route. The /surveys page renders the
Respondent "Published surveys" view for Owner Two, then shows an API permission
error ("You do not have permission to perform this action") instead of the Not
Allowed page.
Evidence: screenshot (EV-C-00).
