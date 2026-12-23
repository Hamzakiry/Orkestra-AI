// Les suggestions restent la source du texte affiché, même après classement SAP.
function candidates(rows) {
  return rows
    .filter((r) => r.decision === "pending" && r.suggestion && r.ID)
    .sort(
      (a, b) =>
        Number(a.simulation) - Number(b.simulation) ||
        { error: 0, partial: 1, success: 2 }[a.state] -
          { error: 0, partial: 1, success: 2 }[b.state] ||
        b.runDate.localeCompare(a.runDate) ||
        a.ID.localeCompare(b.ID),
    );
}
function similarity(a, b) {
  if (a.simulation !== b.simulation) return 0;
  const tokens = (s) =>
    new Set(
      s
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(
          (x) =>
            x &&
            ![
              "le",
              "la",
              "les",
              "du",
              "de",
              "des",
              "a",
              "et",
              "pour",
              "un",
              "une",
              "sur",
            ].includes(x),
        ),
    );
  const x = tokens(a.suggestion),
    y = tokens(b.suggestion);
  const common = [...x].filter((t) => y.has(t)).length;
  return (2 * common) / (x.size + y.size || 1);
}
function similarPair(rows, merges) {
  const linked = new Set(merges.flatMap((m) => [m.primaryID, m.secondaryID]));
  const pool = candidates(rows).filter((r) => !linked.has(r.ID));
  for (let i = 0; i < pool.length; i++) {
    const other = pool.slice(i + 1).find((r) => similarity(pool[i], r) >= 0.75);
    if (other) return [pool[i], other];
  }
  return [];
}
function priority(rows, ids) {
  const pool = candidates(rows);
  if (
    Array.isArray(ids) &&
    ids.length > 0 &&
    ids.length <= 3 &&
    new Set(ids).size === ids.length
  ) {
    const selected = ids.map((id) => pool.find((r) => r.ID === id));
    if (selected.every(Boolean))
      return { mode: "SAP AI Core", items: selected };
  }
  return { mode: "Règles locales", items: pool.slice(0, 3) };
}
if (typeof module !== "undefined")
  module.exports = { candidates, priority, similarity, similarPair };
