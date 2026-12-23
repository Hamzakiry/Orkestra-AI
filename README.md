# Orkestra AI

A personal planning app built with SAP Cloud Application Programming Model (CAP), Node.js, OData V4 and SQLite.

Two assistants can suggest the same review, one for 20 minutes and one for 30. Orkestra lets you compare both reports, keep the useful suggestion and preview a schedule around existing appointments. You decide what goes on the calendar.

![Report history for simulated Muse and Codex inputs](docs/sources.png)

## Try it locally

Tested with Node.js 24, npm and Google Chrome. The interface is in French.

~~~sh
npm ci
npm start
~~~

1. Open http://127.0.0.1:4108/ and use the demo profile. The local server initializes a new SQLite file on first start.
2. Under **Synthèse du matin**, choose **Importer deux simulations**. Repeating an import does not duplicate the suggestions.
3. Choose **Comparer deux suggestions proches** to review the durations and decide whether to merge.
4. Open **Organiser ma journée**. Review the preview before accepting or editing the proposed slots.
5. Open **Bilan de la semaine** to compare completed, pending and deferred work.

| Compare suggestions | Preview the day |
| --- | --- |
| ![Compare two durations](docs/compare.png) | ![Preview around an appointment](docs/plan.png) |

![Weekly review with demo data](docs/week.png)

## How it works

- [Report intake](srv/reports.js) validates the payload and tracks each run ID. A repeated identical report returns zero new imports. A different report with the same ID returns HTTP 409.
- [Morning summary](srv/brief.js) supports local rule-based ranking. The optional SAP AI integration is not required to run the demo.
- [Scheduler](srv/planner.js) checks time windows and availability. [Service definitions](srv/agenda.cds) describe the actions and data exposed to the UI.
- [Pilot](app/pilot.js) stores trial measurements in this browser only. The SQLite backup does not include them.

## Verification

~~~sh
node --test --test-concurrency=2 test/*.test.js
~~~

28 tests passed on Windows with Chrome, including mobile viewport and keyboard flows, role checks, import conflicts and scheduling. The sample reports are synthetic. The five-morning user pilot remains open.

## Boundaries

This is a local prototype. It imports reports, does not read private chats, and has no live assistant sync. Development accounts in package.json are public demo fixtures for loopback use only. Do not expose the local server or use real personal data. The BTP files are preparation for a separate deployment, not a running cloud service. The optional Muse interoperability scripts require the separate prototype archive and are outside the standard test suite.
