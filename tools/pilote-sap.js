const { rank } = require("../srv/brief");
const rows = require("../app/exemples/comparaison.json").map((r) => ({
  ...r,
  ID: r.runId,
  decision: "pending",
  runDate: r.date,
  suggestion: r.suggestion.title,
  duration: r.suggestion.duration,
}));
rank(rows, process.argv.includes("--confirm-sap") ? process.env : {}).then(
  (result) =>
    console.log(
      result.mode,
      result.items.map((r) => [r.ID, r.suggestion]),
    ),
);
