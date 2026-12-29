import { Notice, normalizePath } from "obsidian";
import type AlexPlugin from "./main";
import { avocatFile } from "./annuaire";
import { fillPresentationDocx, fillSignatureNote, identiteFromFiche } from "./presentation-identite";
import { STANDARD_PRESENTATION } from "./vault-init";
import { OnboardingWizard } from "./onboarding-wizard";
import { needsAnonymisationPassword, randomAnonymisationPassword } from "./onboarding-data";
import { ANON_NOTE } from "./anonymisation/core";
import { inFolder } from "./agenda";

/**
 * Configuration initiale du cabinet : assistant du plugin (src/onboarding-wizard.ts, fenêtres classiques), ouvert au
 * démarrage tant qu'elle n'est pas terminée (`state.onboardingDone`), ou par la commande « Configuration initiale… ».
 * L'assistant IA n'y prend aucune part, et sa restriction au bac à sable (active par défaut) n'est jamais suspendue.
 */
export class Onboarding {
  constructor(private plugin: AlexPlugin) {}

  get pending(): boolean {
    return !this.plugin.state.onboardingDone;
  }

  /** Démarrage (interface prête, dépendances vérifiées) : assistant de configuration ouvert si besoin. Jamais d'exception. */
  async startup(): Promise<void> {
    try {
      await this.openAtStartup();
    } catch (e) {
      await this.plugin.log("error", "onboarding", "démarrage de la configuration initiale", e);
    }
  }

  private async openAtStartup(): Promise<void> {
    await this.ensureAnonymisationPassword();
    if (this.pending) this.openWizard();
  }

  /**
   * Assistant de configuration du cabinet (fenêtres du plugin : src/onboarding-wizard.ts), ouvert seulement quand
   * aucune autre fenêtre n'est ouverte : deux fenêtres superposées (ex. « Dépendances requises » au démarrage, ou une
   * fenêtre d'accueil de Copilot) et celle du dessous garde le clavier : les champs de l'assistant ne prennent jamais
   * le focus.
   */
  openWizard(): void {
    void this.whenNoModal().then(() => new OnboardingWizard(this.plugin).open());
  }

  /** Attend qu'aucune fenêtre (modal) ne soit ouverte ; 10 minutes au plus. */
  private async whenNoModal(): Promise<void> {
    const open = () => activeDocument.querySelector(".modal-container") !== null;
    for (let waited = 0; open() && waited < 600_000; waited += 500) await new Promise((r) => window.setTimeout(r, 500));
  }

  /**
   * Mot de passe des copies anonymisées : tiré au hasard, jamais montré, s'il est vide ou encore « 1234 » et qu'aucune
   * copie n'existe (elles en dépendent pour revenir au dossier). Partagé entre les postes par la sauvegarde.
   */
  async ensureAnonymisationPassword(): Promise<void> {
    const p = this.plugin;
    const copies = p.app.vault.getFiles().some((f) => f.name === ANON_NOTE && inFolder(f.path, p.settings.sandboxFolder));
    if (!needsAnonymisationPassword(p.settings.anonymisationPassword, copies)) return;
    p.settings.anonymisationPassword = randomAnonymisationPassword();
    await p.saveSettings();
    await p.log("info", "onboarding", "mot de passe des copies anonymisées créé (aléatoire)");
  }

  /** Configuration terminée ou relancée (réglage « Configuration initiale terminée ») : assistant rouvert si relancée. */
  async changed(): Promise<void> {
    if (this.pending) return this.openWizard();
    await this.plugin.log("info", "onboarding", "configuration initiale terminée");
    new Notice("Configuration du cabinet terminée.", 8000);
  }

  /**
   * Standard.docx et signature des courriels remplis avec l'identité du cabinet : propriétés `fm` données (fiche tout
   * juste écrite, l'index n'est peut-être pas à jour), sinon celles de la fiche de l'avocat par défaut. Un modèle déjà
   * personnalisé n'est pas modifié. Jamais d'exception.
   */
  async fillCabinetTemplates(given?: Record<string, unknown>): Promise<void> {
    const p = this.plugin;
    const path = normalizePath(`${p.settings.presentationsFolder}/${STANDARD_PRESENTATION}`);
    try {
      const fiche = avocatFile(p.app, p.settings);
      const fm = given ?? (fiche ? p.app.metadataCache.getFileCache(fiche)?.frontmatter : null);
      if (!fm) return void (await p.log("warn", "onboarding", `${path} non rempli : pas de fiche de l'avocat par défaut`));
      await this.fillSignature(fm);
      const file = p.app.vault.getFileByPath(path);
      if (!file) return void (await p.log("warn", "onboarding", `${path} absent : modèle de présentation non rempli`));
      const out = await fillPresentationDocx(await p.app.vault.readBinary(file), identiteFromFiche(fm));
      if (!out) return void (await p.log("info", "onboarding", `${path} déjà personnalisé : non modifié`));
      await p.app.vault.modifyBinary(file, out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer);
      await p.log("info", "onboarding", `${path} rempli avec l'identité du cabinet (${fiche?.basename})`);
      new Notice(`Modèle de présentation « ${STANDARD_PRESENTATION} » rempli avec l'identité du cabinet.`, 8000);
    } catch (e) {
      await p.log("error", "onboarding", `${path} : remplissage de l'identité du cabinet`, e);
    }
  }

  /** Signature des courriels remplie depuis la fiche, si elle est encore générique. Jamais d'exception. */
  private async fillSignature(fm: Record<string, unknown>): Promise<void> {
    const p = this.plugin;
    const path = normalizePath(p.settings.mailSignature);
    try {
      const file = p.app.vault.getFileByPath(path);
      if (!file) return void (await p.log("warn", "onboarding", `${path} absent : signature non remplie`));
      let filled = false;
      await p.app.vault.process(file, (text) => {
        const out = fillSignatureNote(text, fm);
        filled = out !== null;
        return out ?? text;
      });
      await p.log("info", "onboarding", filled ? `${path} rempli avec l'identité du cabinet` : `${path} déjà personnalisé : non modifié`);
      if (filled) new Notice("Signature des courriels remplie avec l'identité du cabinet.", 8000);
    } catch (e) {
      await p.log("error", "onboarding", `${path} : remplissage de la signature`, e);
    }
  }
}
