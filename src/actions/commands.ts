import { Command, Notice } from "obsidian";
import { importDesktopFiles } from "../desktop-inbox";
import { ImportDepartementModal } from "../juridictions/import";
import { isActive } from "../agenda";
import { importMails, mailImportAvailable } from "../import";
import { resolveBundle, startClassement } from "../classer";
import { canSendBySmtp, sendBySmtp } from "../smtp";
import { openReply, replyTarget } from "../reply";
import { AttachPiecesModal, canAttachPieces, NewMailModal, checkSent, isOutgoingEmail, isSent, localOutlookEnabled, prepareInOutlook } from "../mail";
import { NewCaseModal } from "../dossier";
import { FixLinksModal } from "../checks";
import { syncOutlookCalendar } from "../outlook-calendar";
import { isRotatable, rotateWithNotice } from "../image-rotate";
import { NewCourtModal, NewPersonModal, peopleSubfolderOf } from "../annuaire";
import { NewBordereauModal, acteOfPath } from "../bordereau";
import { acteNoteOf, NewModeleModal, openActeWizard, updateModeleViews } from "../modeles";
import { exportActe } from "../export";
import { draftInvoiceOf, emitInvoice, invoiceUnbilledTime } from "../facturation-emission";
import { NewPaymentModal, SettleModal, emittedInvoiceOf, remindInvoice, unpaidInvoiceOf } from "../facturation-reglements";
import { ExportModal } from "../facturation-export";
import { einvoiceTargetOf, generateCii } from "../facturx";
import { CreditNoteModal, ProvisionModal, creditableInvoiceOf, provisionTargetOf } from "../facturation-avoirs";
import { caseNoteOf, noteTypeOf, openFieldChooser, openPropertySuggest, suggestFields } from "../person-picker";
import { pdfAvailable } from "../export/pdf";
import { NewMeetingNoteModal } from "../notes";
import { NewProcedureModal, updateProcedureViews } from "../procedure";
import type AlexPlugin from "../main";
import { pickAction } from "../action-picker";
import { PerfModal } from "../ui/perf-modal";
import { CATALOGUES, catalogueOf, openCreate, openRemove, updateLinkedViews } from "../catalogues";
import { activeCase, activeItem, addEcheanceElement, confirmDate, markDone, newAudience, newEcheance, renvoi } from "./agenda-actions";

/**
 * Commandes de la palette (Ctrl+P), par thème. Les identifiants (`id`) ne doivent pas changer : les raccourcis
 * clavier de l'utilisateur y sont attachés. Commandes ajoutées ailleurs : pause (ui/index.ts), repli des propriétés
 * (ui/properties-fold.ts), diagnostic (ui/diagnostic.ts), structure du coffre (vault-init/).
 */

/** Commande disponible seulement si `when()` renvoie une valeur (sinon grisée dans la palette). */
function when<T>(id: string, name: string, test: () => T | null | false | undefined, run: (v: T) => void): Command {
  return {
    id,
    name,
    checkCallback: (checking) => {
      const v = test();
      if (!v) return false;
      if (!checking) run(v);
      return true;
    },
  };
}

export function registerCommands(plugin: AlexPlugin): void {
  const p = plugin;
  const active = () => p.app.workspace.getActiveFile();
  const commands: Command[] = [
    // dossiers, procédures, annuaire
    { id: "nouveau-dossier", name: "Nouveau dossier", callback: () => new NewCaseModal(p).open() },
    { id: "configuration-initiale", name: "Configuration initiale…", callback: () => p.onboarding.openWizard() },
    { id: "nouvelle-procedure", name: "Nouvelle procédure", callback: () => new NewProcedureModal(p, activeCase(p)).open() },
    {
      id: "nouvelle-personne",
      name: "Nouvelle personne",
      callback: () => {
        const f = active();
        new NewPersonModal(p, f ? peopleSubfolderOf(f.path, p.settings) : null).open();
      },
    },
    { id: "nouvelle-juridiction", name: "Nouvelle juridiction", callback: () => new NewCourtModal(p).open() },
    { id: "importer-juridictions-departement", name: "Importer les juridictions d'un département (annuaire officiel)", callback: () => new ImportDepartementModal(p).open() },
    { id: "nouveau-modele", name: "Nouveau modèle d'acte", callback: () => new NewModeleModal(p).open() },
    when("nouveau-bordereau", "Communiquer des pièces (bordereau de l'acte)", () => { const f = active(); return f && acteOfPath(p.app, p.settings, f.path); }, (acte) => new NewBordereauModal(p, acte).open()),
    when("appliquer-modele", "Appliquer un modèle à l'acte (remplace le corps)", () => { const f = active(); return f && acteNoteOf(p.app, p.settings, f); }, (f) => openActeWizard(p, f)),
    when("exporter-acte-docx", "Exporter l'acte en Word (.docx)", () => { const f = active(); return f && acteNoteOf(p.app, p.settings, f); }, (f) => exportActe(p, f, "docx")),
    when("exporter-acte-pdf", "Exporter l'acte en PDF", () => { const f = active(); return f && pdfAvailable(p.settings.sofficePath) && acteNoteOf(p.app, p.settings, f); }, (f) => exportActe(p, f, "pdf")),
    // autocomplétion d'une propriété de la note active (aussi bouton du panneau Propriétés, ui/person-picker-buttons.ts)
    when("choisir-valeur", "Choisir une valeur… (autocomplétion d'une propriété)", () => { const f = active(); const t = f && noteTypeOf(p.app, f); return t && suggestFields(t).length ? { f, t } : null; }, ({ f, t }) => openFieldChooser(p, f!, suggestFields(t))),
    // anciennes commandes « Dossier : choisir … » (mêmes identifiants : raccourcis gardés), depuis n'importe quelle note de l'affaire
    ...suggestFields("dossier").map((field) =>
      when(`dossier-choisir-${field.key}`, `Dossier : choisir ${field.label.toLowerCase()}…`, () => { const f = active(); return f && caseNoteOf(p.app, p, f.path); }, (note) => openPropertySuggest(p, note, field))
    ),
    when("acte-choisir-commissaire", "Acte : choisir le commissaire de justice…", () => { const f = active(); return f && noteTypeOf(p.app, f) === "acte" ? f : null; }, (f) => openPropertySuggest(p, f, suggestFields("acte").find((x) => x.key === "commissaire_justice")!)),
    when("emettre-facture", "Émettre la facture (numéro, PDF, registre)", () => { const f = active(); return f && pdfAvailable(p.settings.sofficePath) && draftInvoiceOf(p, f.path); }, (f) => void emitInvoice(p, f)),
    when("facturer-temps", "Facturer le temps non facturé du dossier", () => activeCase(p), (c) => void invoiceUnbilledTime(p, c)),
    when("nouveau-reglement", "Nouveau règlement (dossier, ou facture ouverte)", () => activeCase(p), (c) => { const f = active(); new NewPaymentModal(p, c, f ? emittedInvoiceOf(p, f.path) : null).open(); }),
    when("relancer-facture", "Relancer le client (facture impayée)", () => { const f = active(); return f && unpaidInvoiceOf(p, f.path); }, (f) => void remindInvoice(p, f)),
    when("facture-electronique", "Générer la Factur-X d'une facture déjà émise (copie PDF avec XML)", () => { const f = active(); return f && einvoiceTargetOf(p, f.path); }, (f) => void generateCii(p, f)),
    { id: "exporter-livre-recettes", name: "Exporter le livre des recettes et le journal des factures (CSV)", callback: () => new ExportModal(p).open() },
    when("annuler-par-avoir", "Annuler la facture par un avoir", () => { const f = active(); return f && creditableInvoiceOf(p, f.path); }, (f) => new CreditNoteModal(p, f).open()),
    when("solder-facture", "Solder la facture sans règlement (créance abandonnée)", () => { const f = active(); return f && unpaidInvoiceOf(p, f.path); }, (f) => new SettleModal(p, f).open()),
    when("deduire-provisions", "Déduire des provisions (brouillon de facture)", () => { const f = active(); return f && provisionTargetOf(p, f.path); }, (f) => new ProvisionModal(p, f).open()),
    when("nouveau-compte-rendu", "Nouveau compte rendu de rendez-vous", () => activeCase(p), (c) => new NewMeetingNoteModal(p, c).open()),
    {
      id: "mettre-a-jour-vues-liees",
      name: "Mettre à jour les vues liées (personnes, juridictions, matières, actes des procédures, modèles)",
      callback: async () => {
        const r = await updateLinkedViews(p);
        const q = await updateProcedureViews(p);
        const m = await updateModeleViews(p);
        new Notice(`Vues liées : ${r.changed + q.changed + m.changed} note(s) mise(s) à jour sur ${r.total + q.total + m.total}.`);
      },
    },
    // catalogues (actions, délais, personnes, juridictions : src/catalogues.ts)
    ...CATALOGUES.flatMap((def) => [
      { id: def.commandIds.create, name: `${def.newLabel} (${def.title.toLowerCase()})`, callback: () => openCreate(p, def) },
      when(def.commandIds.remove, `${def.deleteLabel} (${def.title.toLowerCase()})`, () => { const f = active(); return f && catalogueOf(p.app, p.settings, f) === def && f; }, (f) => openRemove(p, def, f)),
    ]),
    { id: "corriger-liens", name: "Corriger les propriétés des notes", callback: () => new FixLinksModal(p).open() },

    // agenda
    { id: "nouvelle-echeance", name: "Nouvelle action", callback: () => newEcheance(p) }, // id gardé (raccourcis attribués)
    { id: "nouvelle-audience", name: "Nouvelle audience", callback: () => newAudience(p) },
    when("marquer-fait", "Marquer l'échéance comme faite / l'audience comme tenue", () => { const it = activeItem(p); return it && isActive(it) && it; }, (it) => void markDone(p, it)),
    when("choisir-action", "Choisir l'action de l'échéance", () => { const it = activeItem(p); return it && it.kind === "echeance" && it; }, (it) => void pickAction(p, it.file)),
    when("ajouter-correspondance-echeance", "Ajouter une correspondance à l'échéance", () => { const it = activeItem(p); return it && it.kind === "echeance" && !!it.caseFolder && it; }, (it) => addEcheanceElement(p, it, "correspondance")),
    when("ajouter-piece-echeance", "Ajouter une pièce à l'échéance", () => { const it = activeItem(p); return it && it.kind === "echeance" && !!it.caseFolder && it; }, (it) => addEcheanceElement(p, it, "piece")),
    when("confirmer-date", "Confirmer la date calculée", () => { const it = activeItem(p); return it && it.aVerifier && it; }, (it) => void confirmDate(p, it)),
    when("renvoyer-audience", "Renvoyer l'audience (créer la suivante)", () => { const it = activeItem(p); return it && it.kind === "audience" && isActive(it) && it; }, (it) => renvoi(p, it)),
    { id: "verifier-rappels", name: "Vérifier les rappels maintenant", callback: () => void p.sync.run(true) },
    { id: "mesures-performance", name: "Mesures de performance…", callback: () => new PerfModal(p.app).open() },
    { id: "ouvrir-aujourdhui", name: "Ouvrir l'agenda (tableau de bord)", callback: () => void p.activateView() },
    { id: "exporter-ics", name: "Exporter l'agenda (.ics)", callback: () => void p.sync.exportIcs(true) },
    when("synchroniser-outlook-agenda", "Synchroniser l'agenda avec Outlook", () => localOutlookEnabled(p), () => void syncOutlookCalendar(p, true)),

    // courriels (Outlook : envoi par l'utilisateur seulement, règle 10)
    { id: "importer-fichiers-bureau", name: "Importer les fichiers du dossier du Bureau", callback: () => void importDesktopFiles(p, true) },
    { id: "nouveau-courriel", name: "Nouveau courriel", callback: () => new NewMailModal(p, activeCase(p)).open() },
    when("nouvelle-correspondance-acte", "Nouvelle correspondance pour l'acte…", () => { const f = active(); return f && acteOfPath(p.app, p.settings, f.path); }, (a) => new NewMailModal(p, a.caseFolder, "email", null, a).open()),
    when("preparer-envoi-outlook", "Préparer l'envoi dans Outlook", () => { const f = active(); return localOutlookEnabled(p) && f && isOutgoingEmail(p.app, f) && !isSent(p.app, f) && f; }, (f) => void prepareInOutlook(p, f)),
    when("envoyer-courriel-smtp", "Envoyer le courriel (SMTP)…", () => { const f = active(); return canSendBySmtp(p, f) && f; }, (f) => void sendBySmtp(p, f)),
    when("joindre-pieces-courriel", "Ajouter une pièce jointe au courriel…", () => { const f = active(); return canAttachPieces(p, f) && f; }, (f) => new AttachPiecesModal(p, f).open()),
    when("repondre-courriel", "Répondre au courriel…", () => replyTarget(p, active()), (f) => void openReply(p, f, false)),
    when("repondre-tous-courriel", "Répondre à tous…", () => replyTarget(p, active()), (f) => void openReply(p, f, true)),
    when("verifier-envois-outlook", "Vérifier les envois Outlook", () => localOutlookEnabled(p), () => void checkSent(p, true)),
    // id historique conservé (raccourcis clavier) : Outlook ou IMAP selon les réglages
    when("importer-outlook", "Importer les courriels de la messagerie dans la boîte de réception", () => mailImportAvailable(p), () => void importMails(p)),
    when("classer-courriel", "Classer ce courriel dans un dossier…", () => { const f = active(); return f && resolveBundle(p, f); }, (b) => void startClassement(p, [b])),

    // images
    ...[true, false].map((clockwise) =>
      when(
        clockwise ? "pivoter-image-horaire" : "pivoter-image-antihoraire",
        clockwise ? "Pivoter l'image de 90° (sens horaire)" : "Pivoter l'image de 90° (sens antihoraire)",
        () => { const f = active(); return f && isRotatable(f, p.settings) && f; },
        (f) => void rotateWithNotice(p, f, clockwise)
      )
    ),

    // compte alex-app.fr (src/auth/) : aussi dans les réglages
    when("compte-se-connecter", "Se connecter au compte alex-app.fr", () => p.account.available && !p.account.inProgress, () => void p.account.signIn()),
    { id: "compte-se-deconnecter", name: "Se déconnecter du compte alex-app.fr", callback: () => void p.account.signOut() },
    when("assistant-connecter-outils-juridiques", "Connecter l'assistant aux outils juridiques (Légifrance, Judilibre)", () => p.assistantMcp.available && p.settings.assistantMcp && !p.assistantMcp.busy, () => void p.assistantMcp.login()),
  ];
  for (const c of commands) p.addCommand(c);
}
