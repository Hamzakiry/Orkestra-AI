let merges = [];
function partner(r) {
  const link = merges?.find((m) => [m.primaryID, m.secondaryID].includes(r.ID));
  return (
    link &&
    reports.find(
      (row) =>
        row.ID !== r.ID && [link.primaryID, link.secondaryID].includes(row.ID),
    )
  );
}
function drawBrief() {
  const panel = $("morning"),
    { mode, items } = priority(reports);
  const pair = merges ? similarPair(reports, merges) : [];
  panel.innerHTML =
    "<h2>Synthèse du matin</h2><small>" +
    mode +
    " · " +
    items.length +
    '/3 priorités</small><p class="briefHint">Tous jours confondus · Rapports réels en premier, puis tri par état et par date.</p>' +
    (!merges || unavailable.length
      ? "<p>Sources incomplètes. Actualise pour réessayer.</p>"
      : "") +
    (pair.length
      ? '<p><button class="outline" id="compare">Comparer deux suggestions proches</button></p>'
      : "");
  if (pair.length) $("compare").onclick = () => comparePair(pair);
}
function comparePair(pair) {
  modal(
    "Quelle proposition garder ?",
    '<p>Choisis le titre et la durée à conserver. Les deux rapports resteront accessibles. Aucun créneau ne sera réservé.</p><div class="pairs">' +
      pair
        .map(
          (r, i) =>
            '<article><button class="link" id="read' +
            i +
            '">' +
            r.source +
            " ↗</button><small>" +
            localTime(r.runDate).format("DD/MM · HH:mm") +
            (r.simulation ? " · Simulation" : "") +
            "</small><p>" +
            esc(r.summary) +
            '</p><label><input type="radio" name="chosen" value="' +
            i +
            '"> ' +
            esc(r.suggestion) +
            " · " +
            r.duration +
            " min</label></article>",
        )
        .join("") +
      '</div><div class="flex"><button id="confirmMerge" class="primary" disabled>Confirmer la fusion</button><button class="outline" onclick="box.close()">Annuler</button></div>',
  );
  pair.forEach((r, i) => ($("read" + i).onclick = () => review(r)));
  box.querySelectorAll("[name=chosen]").forEach(
    (el) =>
      (el.onchange = () => {
        const i = Number(el.value);
        $("confirmMerge").disabled = false;
        $("confirmMerge").onclick = () =>
          send("merge", { primaryID: pair[i].ID, secondaryID: pair[1 - i].ID });
      }),
  );
}
