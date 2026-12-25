import { Notice, normalizePath } from "obsidian";
import type AlexPlugin from "./main";
import onboardingTemplate from "./vault-init/templates/AGENT-onboarding.md";
import { ONBOARDING_PATH, claudianReglagesValides } from "./onboarding-checklist";
import { onboardingAllowRules } from "./vault-init/claude-permissions";
import { avocatFile } from "./annuaire";
import { fillPresentationDocx, fillSignatureNote, identiteFromFiche } from "./presentation-identite";
import { STANDARD_PRESENTATION } from "./vault-init";
import { OnboardingWizard } from "./onboarding-wizard";
import { needsAnonymisationPassword, randomAnonymisationPassword } from "./onboarding-data";
import { ANON_NOTE } from "./anonymisation/core";
import { inFolder } from "./agenda";

/**
 * Configuration initiale du cabinet (onboarding) : assistant du plugin (src/onboarding-wizard.ts, fenêtres classiques,
 * ouvert au démarrage tant qu'elle n'est pas terminée, ou par la commande « Configuration initiale… »). Claudian peut
 * aussi la mener (facultatif), avec les instructions ci-dessous.
 *
 * Tant que `state.onboardingDone` est faux (coffre neuf, ou coffre existant dont la liste n'est pas complète,
 * src/onboarding-checklist.ts) :
 *  - la restriction de Claudian au bac à sable est suspendue, et des règles `allow` lui permettent de lire les
 *    instructions et de modifier data.json sans demande de permission (src/vault-init/claude-permissions.ts) ;
 *  - les instructions sont écrites dans `.claude/AGENT-onboarding.md` (caché : dossier non indexé par Obsidian) et
 *    AGENTS.md y renvoie (src/vault-init/agents.ts) ;
 *  - au démarrage, le panneau de Claudian est placé dans la zone principale (comme une note) et ouvert.
 *
 * L'assistant enregistre les réglages directement dans data.json : Obsidian appelle alors `onExternalSettingsChange`
 * (main.ts), le plugin relit le fichier (Store.reload) puis `afterExternalChange` applique les conséquences. Quand
 * l'assistant écrit `state.onboardingDone: true`, la restriction est rétablie, les instructions supprimées et le
 * panneau replacé à son emplacement d'avant. Le réglage « Configuration initiale terminée » fait de même (ou relance
 * la configuration). Fermer le panneau de Claudian ouvert pour la configuration la termine aussi (`watchPanel`) :
 * la restriction ne reste pas suspendue parce que l'assistant n'a pas écrit `onboardingDone`.
 */

/**
 * Panneau de l'assistant fermé pendant la configuration : la terminer ? Seulement si la surveillance est armée (panneau
 * ouvert par le plugin, hors déplacement du panneau par le plugin lui-même). (fonction pure, testée)
 */
export const endsOnboarding = (armed: boolean, pending: boolean, panelPresent: boolean): boolean => armed && pending && !panelPresent;

/** Instructions de la configuration initiale, avec le chemin de data.json du plugin. (fonction pure, testée) */
export function onboardingInstructions(pluginDir: string): string {
  return onboardingTemplate.split("{{dataPath}}").join(normalizePath(`${pluginDir}/data.json`));
}

export class Onboarding {
  /** Surveillance de la fermeture du panneau : armée une fois le panneau ouvert par le plugin. */
  private armed = false;

  constructor(private plugin: AlexPlugin) {}

  /** À l'enregistrement du plugin : fermeture du panneau de Claudian pendant la configuration → configuration terminée. */
  watchPanel(): void {
    this.plugin.registerEvent(
      this.plugin.app.workspace.on("layout-change", () => {
        if (!endsOnboarding(this.armed, this.pending, this.plugin.claudian.present)) return;
        this.armed = false;
        void this.finishOnPanelClose();
      })
    );
  }

  private async finishOnPanelClose(): Promise<void> {
    const p = this.plugin;
    p.state.onboardingDone = true;
    await p.saveSettings();
    await p.log("info", "onboarding", "panneau de l'assistant fermé : configuration initiale terminée");
    new Notice("Panneau de l'assistant fermé : configuration initiale considérée comme terminée. Pour la reprendre : Paramètres → alex-app.fr → Claudian, « Configuration initiale terminée ».", 15000);
    await this.changed();
  }

  /**
   * Configuration menée par Claudian (facultatif, depuis l'assistant du plugin) : panneau ouvert comme une note ; la
   * surveillance de sa fermeture est armée s'il est bien là.
   */
  async openClaudianForOnboarding(): Promise<void> {
    this.armed = false; // le déplacement du panneau (claudianToMain) le ferme puis le rouvre
    await this.claudianToMain();
    await this.plugin.claudian.openPanel();
    this.armed = this.plugin.claudian.present;
  }

  get pending(): boolean {
    return !this.plugin.state.onboardingDone;
  }

  /** Restriction effective au bac à sable : réglage actif ET configuration initiale terminée. */
  get restricted(): boolean {
    return this.plugin.settings.claudianSandboxOnly && !this.pending;
  }

  private get pluginDir(): string {
    return this.plugin.manifest.dir ?? ".obsidian/plugins/alex";
  }

  /** Règles allow de .claude/settings.json : seulement pendant la configuration initiale. */
  get allowRules(): string[] {
    return this.pending ? onboardingAllowRules(this.pluginDir, ONBOARDING_PATH, this.plugin.settings.peopleFolder) : [];
  }

  /** Instructions cachées : écrites (à jour) pendant la configuration, supprimées ensuite. Jamais d'exception. */
  async writeInstructions(): Promise<void> {
    const a = this.plugin.app.vault.adapter;
    const content = this.pending ? onboardingInstructions(this.pluginDir) : null;
    try {
      const current = (await a.exists(ONBOARDING_PATH)) ? await a.read(ONBOARDING_PATH) : null;
      if (current === content) return;
      if (content === null) return await a.remove(ONBOARDING_PATH);
      if (!(await a.exists(".claude"))) await a.mkdir(".claude");
      await a.write(ONBOARDING_PATH, content);
    } catch (e) {
      await this.plugin.log("warn", "onboarding", `${ONBOARDING_PATH} non écrit`, e);
    }
  }

  /** Démarrage (interface prête, dépendances vérifiées) : panneau de Claudian ouvert dans la zone principale. Jamais d'exception. */
  async startup(): Promise<void> {
    try {
      await this.openAtStartup();
    } catch (e) {
      await this.plugin.log("error", "onboarding", "démarrage de la configuration initiale", e);
    }
  }

  private async openAtStartup(): Promise<void> {
    await this.ensureAnonymisationPassword();
    await this.applyClaudianReglages();
    await this.applyPresentation();
    if (!this.pending) return;
    await this.recordClaudianOutils();
    this.openWizard();
  }

  /** Assistant de configuration du cabinet (fenêtres du plugin, sans Claudian : src/onboarding-wizard.ts). */
  openWizard(): void {
    new OnboardingWizard(this.plugin).open();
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

  /** data.json relu après une modification extérieure : `wasPending` / `wasRestricted` = état d'avant la relecture. */
  async afterExternalChange(wasPending: boolean, wasRestricted: boolean): Promise<void> {
    await this.applyClaudianReglages();
    await this.applyPresentation();
    await this.applyConnecterClaudian();
    if (wasPending !== this.pending || wasRestricted !== this.restricted) await this.changed();
  }

  /** Configuration terminée ou relancée (assistant, réglage) : permissions, AGENTS.md, instructions, panneau. */
  async changed(): Promise<void> {
    const p = this.plugin;
    this.armed = false;
    await p.vaultInit.applyClaudeRestriction(false);
    if (this.pending) {
      this.openWizard();
      return;
    }
    const before = p.state.claudianPlacementBefore;
    if (before) {
      await p.claudian.setPlacement(before);
      p.state.claudianPlacementBefore = "";
      await p.saveSettings();
    }
    await p.log("info", "onboarding", "configuration initiale terminée");
    new Notice("Configuration du cabinet terminée.", 8000);
  }

  /** Panneau de Claudian dans la zone principale ; l'emplacement d'avant est retenu pour la fin. */
  private async claudianToMain(): Promise<void> {
    const p = this.plugin;
    const current = p.claudian.placement;
    if (!current || current === "main-tab") return;
    if (await p.claudian.setPlacement("main-tab")) {
      p.state.claudianPlacementBefore = current;
      await p.saveSettings();
    }
  }

  /** Réglages de Claudian demandés par l'assistant (state.claudianReglages) : appliqués puis vidés. */
  private async applyClaudianReglages(): Promise<void> {
    const p = this.plugin;
    const asked = p.state.claudianReglages;
    if (!Object.keys(asked).length) return;
    const values = claudianReglagesValides(asked);
    if (Object.keys(values).length && !(await p.claudian.applySettings(values))) return; // Claudian absent : réessayé plus tard
    const ignored = Object.keys(asked).filter((k) => !(k in values));
    p.state.claudianReglages = {};
    await p.saveSettings();
    await p.log("info", "onboarding", `réglages de Claudian appliqués : ${Object.keys(values).join(", ") || "aucun"}${ignored.length ? ` ; ignorés : ${ignored.join(", ")}` : ""}`);
  }

  /**
   * Connexion de Claudian aux outils juridiques demandée par l'assistant (state.connecterClaudian) : la demande est
   * vidée, puis la même connexion que le bouton « Connecter Claudian » (page de consentement dans le navigateur,
   * src/claudian-mcp.ts) ; l'état obtenu est écrit dans state.claudianOutils, que l'assistant relit. Jamais d'exception.
   */
  private async applyConnecterClaudian(): Promise<void> {
    const p = this.plugin;
    if (!p.state.connecterClaudian) return;
    p.state.connecterClaudian = false;
    await p.saveSettings();
    try {
      await p.claudianMcp.login();
    } catch (e) {
      await p.log("warn", "onboarding", "connexion de Claudian demandée par l'assistant", e);
    }
    await this.recordClaudianOutils();
  }

  /** État de la connexion de Claudian aux outils juridiques, écrit dans state.claudianOutils s'il a changé. */
  private async recordClaudianOutils(): Promise<void> {
    const p = this.plugin;
    try {
      const status = await p.claudianMcp.status();
      if (p.state.claudianOutils === status) return;
      p.state.claudianOutils = status;
      await p.saveSettings();
    } catch (e) {
      await p.log("warn", "onboarding", "état de la connexion de Claudian", e);
    }
  }

  /**
   * Modèle de présentation Standard.docx et signature des courriels (Modèles/Courriels/Signature.md) remplis avec
   * l'identité du cabinet (fiche de l'avocat par défaut), demandé par l'assistant (state.remplirPresentation) :
   * appliqué puis la demande vidée. Un modèle déjà personnalisé n'est pas modifié. Jamais d'exception.
   */
  private async applyPresentation(): Promise<void> {
    const p = this.plugin;
    if (!p.state.remplirPresentation) return;
    p.state.remplirPresentation = false;
    await p.saveSettings();
    await this.fillCabinetTemplates();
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
