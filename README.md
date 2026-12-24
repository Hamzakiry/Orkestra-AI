# Orkestra AI

**A personal planner built with SAP CAP, OData V4 and a Python MCP server.**

I built Orkestra to answer a question I face every morning. Which tasks need my attention, and which suggestions should I accept? The planner puts overdue work first and keeps new proposals separate from confirmed appointments.

![Four scheduled tasks and two simulated suggestions in the daily planner](docs/day.png)

**Current status** — The application runs locally with SQLite. The screenshots show the real French interface with fictional tasks and simulated Muse and Codex reports. SAP BTP deployment is pending access to the environment. Live Muse synchronization has not been verified.

## A morning in Orkestra

At 9 am, a 30-minute sprint review needs a slot before a 9:30 testing session. The planner finds the gap and preserves the 11 am project meeting. The user reviews the change before it reaches the calendar.

| Before and after | Mobile task list |
| --- | --- |
| ![Proposed 9 am slot highlighted in green](docs/preview.png) | ![Mobile view with deadlines, sources and durations](docs/mobile.png) |

The monthly view shows open work across the month. Selecting a date reveals its tasks and high priorities.

![Monthly calendar and selected day](docs/month.png)

## Run the application

Use Node.js 24 and npm. The local app starts with an empty database and two isolated demo profiles.

~~~sh
npm ci
npm start
~~~

1. Open [the local agenda](http://127.0.0.1:4108/). Use **Changer de profil** to switch to the test profile.
2. Add a fixed appointment. Under **Synthèse du matin**, choose **Importer deux simulations**.
3. Compare the suggestions and decide whether they represent the same task. The test profile displays simulated proposals in the daily view. The primary profile keeps them in the reports section.
4. Choose **Organiser ma journée**, review available slots and confirm or reject the preview. Select **Mois** to inspect another day.

[Compare suggestions](docs/compare.png) · [Report history](docs/sources.png) · [Weekly review](docs/week.png)

## Engineering decisions

| Problem | Implementation |
| --- | --- |
| A report arrives twice | [CAP import action](srv/reports.js) checks the owner, source and run ID. An identical retry creates zero records. Changed content with the same ID returns HTTP 409. |
| Two assistants suggest the same work | Both reports remain traceable. The user can [compare and merge](app/morning.js) suggestions. |
| A suggestion could overwrite a meeting | The [scheduler](srv/planner.js) checks availability, fixed slots, deadlines and breaks. [CDS actions](srv/agenda.cds) separate a proposed plan from approval. |
| A task stays open overnight | The [daily view](app/work.js) keeps overdue work visible and orders upcoming tasks by priority and time in Africa/Casablanca. |
| An assistant needs limited access | The [Python MCP pilot](mcp-server/README.md) forwards simulated Muse reports to CAP. The pilot role cannot read the agenda or change task status. |
| A daily report needs a repeatable import | The [local helper](tools/daily.js) checks paused sources and existing daily receipts. Scheduling and upstream data collection are external to this repository. |

Ranking works locally using rules. The optional SAP AI integration is separate from the tested local workflow. No cloud inference is required.

## Verify and reproduce

The full test suite uses Chrome, Python 3.13 and the packages below. Run from the repository root with the Python environment active.

~~~sh
python -m pip install -r mcp-server/requirements.txt
python -B -m unittest discover -s mcp-server/tests
node --test --test-concurrency=2 test/*.test.js
node --test test/screenshots.js
~~~

The [MCP integration test](test/sprint10.test.js) starts temporary services and checks real OData responses against a disposable SQLite database. OAuth renewal is simulated. The [screenshot script](test/screenshots.js) uses a fixed browser date and synthetic fixtures at 1280 and 390 CSS pixels.

## Deployment boundary

Development accounts are public fixtures for loopback testing. Keep both local servers private and use synthetic data. The [BTP descriptor](btp/mtad.yaml) and [XSUAA scopes](xs-security.json) prepare a later pilot. Cloud deployment, a restricted read role, and a scheduled end-to-end Muse trial remain to be validated. The optional interoperability scripts for the earlier Muse prototype require its separate archive.
