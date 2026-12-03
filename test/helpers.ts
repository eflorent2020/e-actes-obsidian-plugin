import type { AgendaItem } from "../src/agenda";
import type { TFile } from "obsidian";

/** Élément d'agenda de test : valeurs neutres, à surcharger. */
export function agendaItem(over: Partial<AgendaItem> & { path?: string }): AgendaItem {
  const { path = "10 Dossiers/2026-014 Dupont c. Dupont/Agenda/x.md", ...rest } = over;
  return {
    file: { path } as unknown as TFile,
    kind: "echeance",
    date: null,
    titre: "Titre",
    statut: "",
    criticite: "importante",
    nature: "",
    rappels: [],
    caseFolder: "2026-014 Dupont c. Dupont",
    caseLabel: "2026-014",
    procedure: "",
    heure: "",
    juridiction: "",
    salle: "",
    fondement: "",
    aVerifier: false,
    debutAlerte: null,
    prochainRappel: null,
    ...rest,
  };
}
