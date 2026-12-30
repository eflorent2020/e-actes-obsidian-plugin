import { ButtonComponent, Modal, Notice, Platform, Setting, requestUrl } from "obsidian";
import type AlexPlugin from "./main";
import { avocatFile, avocatNames, createPerson } from "./annuaire";
import { EnableBackupModal } from "./backup/ui";
import { ficheFromAccount } from "./billing-sync";
import type { AccountOffer } from "./auth";
import { executeCommand } from "./core/obsidian-internals";
import { COPILOT_DEP, isEnabled } from "./dependencies";
import { autoSetup, renderAssistantCheck } from "./ui/assistant-panel";
import { mailTestLines, testMail } from "./mail-test";
import { MAIL_PRESETS, entrepriseUrl, mailFromOf, parseEntreprise, presetForEmail, sirenOf, tvaFromSiren } from "./onboarding-data";

/**
 * Assistant de configuration initiale, dans le plugin (fenêtres classiques) : le seul chemin de configuration (l'assistant
 * IA n'y prend aucune part). Legal design : une étape par écran, une frise des étapes, une phrase qui dit pourquoi,
 * l'action principale mise en avant, « Plus tard » partout. Il suit l'offre du compte (AccountOffer : abonnement,
 * assistant IA, sauvegarde) : ce qui n'est pas inclus est dit, avec le lien pour l'ajouter.
 *
 *   1. coffre neuf ou restauration d'une sauvegarde ;
 *   2. connexion au compte alex-app.fr ; pour une restauration, jonction de la sauvegarde (EnableBackupModal) : les
 *      fiches, modèles et réglages du cabinet reviennent (src/shared-settings.ts) ;
 *   3. cabinet : fiche de l'avocat par défaut et identité du cabinet, en un écran. Coffre neuf : la fiche est créée,
 *      nommée d'après la raison sociale (à défaut « Me Prénom Nom ») ; identité reprise du compte alex-app.fr si le
 *      poste est connecté (raison sociale, adresse, SIRET, TVA, courriel : GET /desktop/v1/account), sinon recherche
 *      par SIREN / SIRET dans l'annuaire des entreprises (données publiques, seul le numéro est envoyé) ; vérifiée et
 *      complétée à la main ; Standard.docx et la signature des courriels sont remplis ensuite. Fiches déjà là : l'une
 *      d'elles peut être choisie (restauration : étape passée si l'avocat par défaut revient avec son SIRET) ;
 *   4. messagerie : Outlook sur ce poste (Windows) ou IMAP / SMTP (préréglages des messageries courantes) ;
 *   5. assistant IA : choix de l'agent (modèle proposé par Alex, ou le sien : src/ui/assistant-panel.ts), bouton
 *      principal « Tout configurer » (Copilot, OpenCode, outils juridiques), puis « Continuer » une fois prêt ; la
 *      liste de vérification (src/assistant-check.ts) reste dans les réglages ;
 *   6. fin : récapitulatif (offre comprise), premier dossier proposé ; en quittant cet écran, l'assistant est ouvert
 *      (s'il est installé) puis la configuration marquée terminée.
 *
 * Le mot de passe des copies anonymisées n'est jamais demandé : il est tiré au hasard (src/onboarding-data.ts,
 * Onboarding.ensureAnonymisationPassword) et revient avec les réglages du cabinet à la restauration.
 * Chaque étape peut être passée (« Plus tard ») ; l'assistant se rouvre par la commande « Configuration initiale… ».
 */

type Mode = "neuf" | "restauration";

/** Frise des étapes. */
const STEPS = ["Départ", "Compte", "Cabinet", "Messagerie", "Assistant"];

/** Identité du cabinet, saisie à l'étape « Cabinet » (propriétés de la fiche de l'avocat). */
const IDENTITE: [key: string, label: string, hint?: string][] = [
  ["cabinet", "Raison sociale", "À défaut, le nom de l'avocat"],
  ["adresse", "Adresse", "Numéro et rue"],
  ["code_postal", "Code postal"],
  ["ville", "Ville"],
  ["siret", "SIRET", "14 chiffres"],
  ["barreau", "Barreau", "Ex. Lyon"],
  ["telephone", "Téléphone"],
  ["email", "Courriel"],
  ["site_internet", "Site internet"],
  ["tva_intracommunautaire", "N° de TVA intracommunautaire", "Obligatoire pour facturer avec TVA"],
  ["iban", "IBAN", "Facultatif : imprimé sur les factures"],
  ["bic", "BIC", "Facultatif"],
];
/** Propriétés de la fiche de l'avocat saisies à l'étape « Cabinet » : prénom, nom, puis l'identité du cabinet. */
const FICHE_KEYS = ["prenom", "nom", ...IDENTITE.map(([k]) => k)];

export class OnboardingWizard extends Modal {
  private mode: Mode = "neuf";
  /** Étape affichée (rouverte au même endroit après la jonction de la sauvegarde). */
  private step: () => void | Promise<void> = () => this.stepStart();
  /** Propriétés de la fiche en cours de saisie. */
  private fiche: Record<string, string> = {};
  /** Écran de fin affiché : en le quittant, l'assistant est ouvert puis la configuration marquée terminée. */
  private atEnd = false;
  private ended = false;
  /** Identité reprise du compte alex-app.fr (coffre neuf, poste connecté) : signalée à l'étape « Cabinet ». */
  private fromAccount = false;
  /** Premier dossier à ouvrir une fois la configuration terminée. */
  private openDossier = false;
  /** Fiche de l'avocat choisie à l'étape « Cabinet » ("" : nouvelle fiche, créée à l'enregistrement). */
  private chosen = "";
  /** Champs de l'étape « Cabinet » déjà préparés (fiche choisie, compte alex-app.fr). */
  private cabinetLoaded = false;
  /** Offre du compte, lue à l'étape « Compte » (null : pas encore lue). */
  private offer: AccountOffer | null = null;

  constructor(private plugin: AlexPlugin) {
    super(plugin.app);
  }

  onOpen(): void {
    this.titleEl.setText("Configuration du cabinet");
    this.modalEl.addClass("lcm-onboarding-wizard");
    void this.step();
  }

  onClose(): void {
    this.contentEl.empty();
    if (this.atEnd && !this.ended) void this.end();
  }

  /** Affiche une étape (et la retient pour une réouverture). */
  private go(step: () => void | Promise<void>): void {
    this.step = step;
    this.contentEl.empty();
    void step();
  }

  /** Frise des étapes (l'étape `n` en cours), titre et phrase « pourquoi ». */
  private intro(n: number, title: string, why?: string): HTMLElement {
    const el = this.contentEl;
    const steps = el.createEl("ol", { cls: "lcm-wizard-steps", attr: { "aria-label": `Étape ${n} sur ${STEPS.length}` } });
    STEPS.forEach((label, i) => {
      const li = steps.createEl("li", { text: label, cls: i + 1 < n ? "is-done" : i + 1 === n ? "is-current" : "" });
      if (i + 1 === n) li.setAttr("aria-current", "step");
    });
    el.createEl("h3", { text: title });
    if (why) el.createEl("p", { cls: "lcm-wizard-why", text: why });
    return el;
  }

  /** Lien vers la page d'abonnement du compte (navigateur). */
  private subscribeButton(s: Setting, label: string): void {
    s.addButton((b) => b.setButtonText(label).onClick(() => window.open(`${this.plugin.account.endpoints.accountPage}/abonnement`)));
  }

  /** Ce que comprend l'offre du compte : une ligne par service, ✓ inclus ou « non inclus ». */
  private renderOffer(el: HTMLElement, offer: AccountOffer): void {
    const box = el.createDiv({ cls: "lcm-wizard-offer" });
    if (!offer.subscribed) {
      box.createEl("p", { text: "Votre compte n'a pas encore d'abonnement. Le cabinet fonctionne sans (dossiers, agenda, factures, courriels) ; l'abonnement ajoute les services ci-dessous, avec 30 jours d'essai gratuit." });
    }
    const ul = box.createEl("ul");
    const line = (on: boolean, text: string) => ul.createEl("li", { cls: on ? "is-on" : "is-off", text: `${on ? "✓" : "—"} ${text}${on ? "" : " : non inclus"}` });
    line(offer.subscribed, "Reconnaissance du texte des pièces");
    line(offer.subscribed, "Outils juridiques de l'assistant (Légifrance, Judilibre)");
    line(offer.backup, "Sauvegarde chiffrée et postes reliés");
    line(offer.ia, "Assistant IA (Mistral AI, hébergé en Europe)");
    if (!offer.subscribed || !offer.ia) this.subscribeButton(new Setting(box), offer.subscribed ? "Ajouter l'assistant IA" : "Choisir une offre");
  }

  // ---------------------------------------------------------------- 1. neuf ou restauration

  private stepStart(): void {
    const el = this.intro(1, "Bienvenue dans alex-app.fr", "Cinq minutes pour préparer le cabinet. Chaque étape peut attendre : Ctrl+P → « Configuration initiale… » la rouvre.");
    new Setting(el)
      .setName("Ce coffre est nouveau")
      .setDesc("Premier poste du cabinet, ou nouveau départ.")
      .addButton((b) => b.setButtonText("Coffre neuf").setCta().onClick(() => ((this.mode = "neuf"), this.go(() => this.stepAccount()))));
    new Setting(el)
      .setName("Retrouver un coffre sauvegardé")
      .setDesc("Nouvel ordinateur, poste remplacé, réinstallation : la sauvegarde alex-app.fr ramène dossiers, fiches, modèles et réglages.")
      .addButton((b) => b.setButtonText("Restaurer").onClick(() => ((this.mode = "restauration"), this.go(() => this.stepAccount()))));
    new Setting(el).addButton((b) => b.setButtonText("Plus tard").onClick(() => this.close()));
  }

  // ---------------------------------------------------------------- 2. compte (et sauvegarde)

  private async stepAccount(): Promise<void> {
    const p = this.plugin;
    const restore = this.mode === "restauration";
    const el = this.intro(
      2,
      "Compte alex-app.fr",
      restore
        ? "Pour retrouver votre coffre : connectez ce poste à votre compte, puis rejoignez la sauvegarde."
        : "Pour reconnaître le texte des pièces, donner les outils juridiques à l'assistant et sauvegarder le cabinet."
    );
    const status = el.createEl("p", { text: "Vérification…" });
    const signedIn = await p.account.isSignedIn();
    status.setText(signedIn ? "✅ Ce poste est connecté au compte." : "Ce poste n'est pas encore connecté.");
    if (signedIn) {
      this.offer = await p.account.offer();
      this.renderOffer(el, this.offer);
    }
    if (!signedIn) {
      new Setting(el)
        .setName("Se connecter")
        .setDesc("La page d'autorisation s'ouvre dans votre navigateur : connectez-vous, acceptez, puis revenez ici.")
        .addButton((b) =>
          b.setButtonText("Se connecter").setCta().onClick(async () => {
            b.setDisabled(true);
            await p.account.signIn();
            this.go(() => this.stepAccount());
          })
        );
    }
    const noBackup = restore && signedIn && !this.offer?.backup;
    if (noBackup) {
      const s = new Setting(el)
        .setName("La sauvegarde n'est pas incluse dans votre offre")
        .setDesc("Sans elle, le coffre ne peut pas être retrouvé. Ajoutez-la, ou partez d'un coffre neuf.");
      this.subscribeButton(s, "Voir les offres");
      s.addButton((b) => b.setButtonText("Coffre neuf").onClick(() => ((this.mode = "neuf"), this.go(() => this.stepCabinet()))));
    }
    if (restore && signedIn && !noBackup) {
      el.createEl("p", { text: p.backup.active ? "✅ La sauvegarde est rejointe : la réception se poursuit (barre d'état)." : "Rejoignez la sauvegarde : par appairage avec un poste déjà relié (le plus simple), ou avec la phrase de récupération (12 mots)." });
      if (!p.backup.active)
        new Setting(el).addButton((b) =>
          b.setButtonText("Rejoindre la sauvegarde…").setCta().onClick(() => {
            this.close();
            new EnableBackupModal(p, () => this.open()).open();
          })
        );
    }
    const next = restore ? () => this.stepRestored() : () => this.stepCabinet();
    new Setting(el)
      .addButton((b) => b.setButtonText("Retour").onClick(() => this.go(() => this.stepStart())))
      .addButton((b) => b.setButtonText(signedIn ? "Continuer" : "Plus tard").setCta().onClick(() => this.go(next)));
  }

  /** Restauration : attendre que les fiches et les réglages soient revenus. */
  private stepRestored(): void {
    const p = this.plugin;
    const el = this.intro(2, "Reconstitution du coffre", "Les notes arrivent d'abord, puis les pièces ; l'avancement est dans la barre d'état. Les réglages du cabinet (avocat par défaut, messagerie…) reviennent avec la sauvegarde.");
    const n = avocatNames(p.app, p.settings).length;
    el.createEl("p", { text: n ? `✅ ${n} fiche(s) d'avocat reçue(s).` : "Aucune fiche d'avocat reçue pour l'instant : patientez, puis « Actualiser »." });
    new Setting(el)
      .addButton((b) => b.setButtonText("Actualiser").onClick(() => this.go(() => this.stepRestored())))
      .addButton((b) => b.setButtonText("Continuer").setCta().onClick(() => this.go(() => (this.restoredCabinet() ? this.stepMail() : this.stepCabinet()))));
  }

  /** Restauration : avocat par défaut revenu, avec l'identité du cabinet (SIRET) dans sa fiche ? */
  private restoredCabinet(): boolean {
    const f = avocatFile(this.plugin.app, this.plugin.settings);
    return !!f && !!this.plugin.app.metadataCache.getFileCache(f)?.frontmatter?.siret;
  }

  // ---------------------------------------------------------------- 3. cabinet (avocat par défaut et identité)

  /**
   * Fiche de l'avocat par défaut et identité du cabinet, en un écran. Coffre neuf : la fiche est créée à
   * l'enregistrement, nommée d'après la raison sociale (à défaut : « Me Prénom Nom »). Fiches déjà là (restauration,
   * réouverture) : l'une d'elles peut être choisie, son identité est alors reprise et complétée.
   */
  private async stepCabinet(): Promise<void> {
    const p = this.plugin;
    const names = avocatNames(p.app, p.settings);
    if (!this.cabinetLoaded) {
      this.cabinetLoaded = true;
      this.chosen = names.includes(p.settings.avocatParDefaut) ? p.settings.avocatParDefaut : "";
      this.loadFiche();
      if (this.mode === "neuf") await this.provisionFromAccount();
    }
    const el = this.intro(3, "Votre cabinet", "L'avocat qui suit les nouveaux dossiers, et l'identité imprimée sur les factures, l'en-tête des documents Word et la signature des courriels.");
    if (this.fromAccount) el.createEl("p", { text: "✅ Reprise de votre compte alex-app.fr : vérifiez-la, complétez-la, puis « Enregistrer »." });
    if (names.length)
      new Setting(el)
        .setName("Fiche de l'avocat")
        .setDesc("Une fiche existante, ou une nouvelle, nommée d'après la raison sociale.")
        .addDropdown((d) => {
          d.addOption("", "Nouvelle fiche");
          for (const n of names) d.addOption(n, n);
          d.setValue(this.chosen).onChange((v) => {
            this.chosen = v;
            this.loadFiche();
            this.go(() => this.stepCabinet());
          });
        });
    const fields = new Map<string, (v: string) => void>();
    const field = (key: string, label: string, hint?: string, focus = false) =>
      new Setting(el).setName(label).addText((t) => {
        t.setPlaceholder(hint ?? "").setValue(this.fiche[key] ?? "").onChange((v) => (this.fiche[key] = v));
        fields.set(key, (v) => {
          this.fiche[key] = v;
          t.setValue(v);
        });
        if (focus) window.setTimeout(() => t.inputEl.focus(), 0);
      });
    field("prenom", "Votre prénom", undefined, !this.chosen && !this.fiche.prenom);
    field("nom", "Votre nom");
    let numero = this.fiche.siret;
    new Setting(el)
      .setName("SIREN ou SIRET")
      .setDesc("Remplit la raison sociale, l'adresse, le SIRET et le n° de TVA depuis l'annuaire des entreprises (données publiques ; seul ce numéro est envoyé).")
      .addText((t) => t.setPlaceholder("9 ou 14 chiffres").setValue(numero).onChange((v) => (numero = v)))
      .addButton((b) =>
        b.setButtonText("Rechercher").onClick(async () => {
          const siren = sirenOf(numero);
          if (!siren) return void new Notice("Indiquez un SIREN (9 chiffres) ou un SIRET (14 chiffres).");
          b.setDisabled(true);
          try {
            const r = await requestUrl({ url: entrepriseUrl(siren), throw: false });
            const found = r.status === 200 ? parseEntreprise(r.json, siren) : null;
            if (!found) return void new Notice("Aucune entreprise trouvée pour ce numéro : complétez à la main.");
            for (const [k, v] of Object.entries(found)) if (v && !this.fiche[k]) fields.get(k)?.(v);
            new Notice("Identité reprise de l'annuaire des entreprises : vérifiez-la.");
          } catch (e) {
            new Notice(`Annuaire des entreprises injoignable (${(e as Error).message}) : complétez à la main.`);
          } finally {
            b.setDisabled(false);
          }
        })
      );
    for (const [key, label, hint] of IDENTITE) field(key, label, hint);
    new Setting(el)
      .addButton((b) => b.setButtonText("Retour").onClick(() => this.go(() => this.stepAccount())))
      .addButton((b) => b.setButtonText("Plus tard").onClick(() => this.go(() => this.stepMail())))
      .addButton((b) => b.setButtonText("Enregistrer").setCta().onClick(() => void this.saveCabinet()));
  }

  /** Champs de l'écran « cabinet » repris de la fiche choisie (vides pour une nouvelle fiche). */
  private loadFiche(): void {
    const f = this.chosen ? avocatFile(this.plugin.app, this.plugin.settings, this.chosen) : null;
    const fm = (f && this.plugin.app.metadataCache.getFileCache(f)?.frontmatter) || {};
    this.fiche = Object.fromEntries(FICHE_KEYS.map((k) => [k, String(fm[k] ?? "")]));
    this.fromAccount = false;
  }

  /**
   * Coffre neuf, poste connecté : l'identité du cabinet est reprise du compte alex-app.fr (raison sociale, adresse,
   * SIRET, TVA, courriel) dans les champs encore vides ; l'avocat la vérifie puis l'enregistre.
   */
  private async provisionFromAccount(): Promise<void> {
    const account = await this.plugin.account.readAccount();
    if (!account) return;
    let filled = 0;
    for (const [k, v] of Object.entries(ficheFromAccount(account))) {
      if (!this.fiche[k]) {
        this.fiche[k] = v;
        filled++;
      }
    }
    this.fromAccount = filled > 0;
    if (filled) await this.plugin.log("info", "onboarding", `identité du cabinet reprise du compte (${filled} champ(s))`);
  }

  /** Fiche de l'avocat créée (ou celle choisie), identité enregistrée, avocat par défaut réglé. */
  private async saveCabinet(): Promise<void> {
    const p = this.plugin;
    const v = Object.fromEntries(Object.entries(this.fiche).map(([k, x]) => [k, (x ?? "").trim()]));
    try {
      let f = this.chosen ? avocatFile(p.app, p.settings, this.chosen) : null;
      if (!f) {
        // nouvelle fiche : nommée d'après la raison sociale (à défaut « Me Prénom Nom ») ; propriétés écrites ci-dessous
        if (!v.cabinet && !(v.prenom && v.nom)) return void new Notice("Indiquez la raison sociale, ou votre prénom et votre nom.");
        f = await createPerson(p, { name: v.cabinet || `${v.prenom} ${v.nom}`, exactName: !!v.cabinet, role: "avocat", values: { civilite: "Maître" } });
        this.chosen = f.basename;
      }
      if (!v.tva_intracommunautaire && sirenOf(v.siret)) v.tva_intracommunautaire = tvaFromSiren(v.siret);
      const written: Record<string, unknown> = {};
      await p.app.fileManager.processFrontMatter(f, (fm: Record<string, unknown>) => {
        for (const key of FICHE_KEYS) if (v[key]) fm[key] = v[key]; // code postal, SIRET : chaînes (zéros de tête gardés)
        Object.assign(written, fm);
      });
      p.settings.avocatParDefaut = f.basename;
      await p.saveSettings();
      await p.onboarding.fillCabinetTemplates(written);
      await p.log("info", "onboarding", `cabinet enregistré dans ${f.path} (avocat par défaut)`);
      this.go(() => this.stepMail());
    } catch (e) {
      new Notice((e as Error).message);
    }
  }

  // ---------------------------------------------------------------- 4. messagerie

  private stepMail(): void {
    const p = this.plugin;
    const s = p.settings;
    const el = this.intro(4, "Messagerie", "Pour envoyer les courriels depuis les dossiers et importer ceux que vous recevez.");
    const restored = s.mailBackend === "imap" && !!s.smtpHost && !!s.mailPassword;
    if (restored) el.createEl("p", { text: `✅ Messagerie revenue avec les réglages du cabinet : ${s.mailUser} (${s.smtpHost}).` });
    const choose = new Setting(el).setName("Votre messagerie");
    if (Platform.isWin)
      choose.addButton((b) =>
        b.setButtonText("Outlook sur ce poste").onClick(async () => {
          s.mailBackend = "outlook";
          await p.saveSettings();
          this.go(() => this.stepAssistant());
        })
      );
    choose.addButton((b) => b.setButtonText(restored ? "Garder" : "Autre messagerie (IMAP / SMTP)").setCta().onClick(() => (restored ? void this.useImap() : this.go(() => this.stepImap()))));
    if (restored) choose.addButton((b) => b.setButtonText("Modifier").onClick(() => this.go(() => this.stepImap())));
    new Setting(el)
      .addButton((b) => b.setButtonText("Retour").onClick(() => this.go(() => this.stepCabinet())))
      .addButton((b) => b.setButtonText("Plus tard").onClick(() => this.go(() => this.stepAssistant())));
  }

  private async useImap(): Promise<void> {
    this.plugin.settings.mailBackend = "imap";
    await this.plugin.saveSettings();
    this.go(() => this.stepAssistant());
  }

  private stepImap(): void {
    const s = this.plugin.settings;
    const el = this.intro(4, "Messagerie IMAP / SMTP");
    const v = { email: s.mailUser, password: s.mailPassword, preset: presetForEmail(s.mailUser), imapHost: s.imapHost, smtpHost: s.smtpHost };
    let provider: { setValue: (x: string) => unknown } | null = null;
    const hosts = el.createDiv();
    const renderHosts = () => {
      hosts.empty();
      const pr = MAIL_PRESETS[v.preset];
      if (pr?.note) hosts.createEl("p", { cls: "mod-warning", text: pr.note });
      if (pr) return void hosts.createEl("p", { cls: "setting-item-description", text: `Serveurs : ${pr.imapHost} (réception), ${pr.smtpHost} (envoi).` });
      new Setting(hosts).setName("Serveur de réception (IMAP)").addText((t) => t.setPlaceholder("imap.exemple.fr").setValue(v.imapHost).onChange((x) => ((v.imapHost = x.trim()), refresh())));
      new Setting(hosts).setName("Serveur d'envoi (SMTP)").addText((t) => t.setPlaceholder("smtp.exemple.fr").setValue(v.smtpHost).onChange((x) => ((v.smtpHost = x.trim()), refresh())));
      hosts.createEl("p", { cls: "setting-item-description", text: "Ports et sécurité : 993 (TLS) et 465 (TLS) ; à changer si besoin dans les réglages, section Messagerie." });
    };
    new Setting(el).setName("Adresse de courriel").addText((t) =>
      t.setValue(v.email).onChange((x) => {
        v.email = x.trim();
        refresh();
        const guess = presetForEmail(v.email);
        if (guess && guess !== v.preset) {
          v.preset = guess;
          provider?.setValue(guess);
          renderHosts();
        }
      })
    );
    new Setting(el).setName("Mot de passe").addText((t) => {
      t.inputEl.type = "password";
      t.setValue(v.password).onChange((x) => ((v.password = x), refresh()));
    });
    new Setting(el).setName("Fournisseur").addDropdown((d) => {
      d.addOption("", "Autre (serveurs à indiquer)");
      for (const [k, pr] of Object.entries(MAIL_PRESETS)) d.addOption(k, pr.label);
      d.setValue(v.preset).onChange((x) => {
        v.preset = x;
        renderHosts();
        refresh();
      });
      provider = d;
    });
    el.appendChild(hosts);
    renderHosts();
    // réglages saisis (préréglage du fournisseur appliqué), ou null s'il manque quelque chose
    const entered = () => {
      const pr = MAIL_PRESETS[v.preset];
      const imapHost = pr?.imapHost ?? v.imapHost;
      const smtpHost = pr?.smtpHost ?? v.smtpHost;
      if (!v.email || !v.password || !imapHost || !smtpHost) return null;
      return {
        mailUser: v.email,
        mailPassword: v.password,
        imapHost,
        smtpHost,
        imapPort: pr?.imapPort ?? s.imapPort,
        imapSecurity: pr?.imapSecurity ?? s.imapSecurity,
        smtpPort: pr?.smtpPort ?? s.smtpPort,
        smtpSecurity: pr?.smtpSecurity ?? s.smtpSecurity,
      };
    };
    let tester: ButtonComponent | null = null;
    const result = el.createDiv({ cls: "lcm-mail-test" });
    function refresh(): void {
      tester?.setDisabled(!entered());
      result.empty();
    }
    new Setting(el)
      .addButton((b) => b.setButtonText("Retour").onClick(() => this.go(() => this.stepMail())))
      .addButton((b) => {
        tester = b;
        b.setButtonText("Tester")
          .setTooltip("Vérifie la connexion aux serveurs de réception et d'envoi, sans rien envoyer")
          .onClick(async () => {
            const c = entered();
            if (!c) return;
            b.setDisabled(true).setButtonText("Test en cours…");
            result.empty();
            try {
              for (const line of mailTestLines(await testMail(c))) result.createEl("p", { text: `${line.ok ? "✅" : "❌"} ${line.text}`, cls: line.ok ? "" : "mod-warning" });
            } catch (e) {
              result.createEl("p", { cls: "mod-warning", text: `❌ Test impossible : ${(e as Error).message}` });
            } finally {
              b.setButtonText("Tester").setDisabled(!entered());
            }
          });
      })
      .addButton((b) =>
        b.setButtonText("Enregistrer").setCta().onClick(async () => {
          const c = entered();
          if (!c) return void new Notice("Adresse, mot de passe et serveurs sont nécessaires.");
          Object.assign(s, {
            mailBackend: "imap",
            ...c,
            mailFrom: s.mailFrom || mailFromOf(this.fiche.prenom ?? "", this.fiche.nom ?? "", v.email),
          });
          await this.plugin.saveSettings();
          this.go(() => this.stepAssistant());
        })
      );    refresh(); // « Tester » actif quand tout est rempli
  }

  // ---------------------------------------------------------------- 5. assistant IA

  private stepAssistant(): void {
    const el = this.intro(5, "Assistant IA", "Pour rédiger, résumer et vérifier le droit sans quitter le coffre. Facultatif : le cabinet fonctionne sans.");
    const offer = this.offer;
    if (offer?.ia) {
      el.createEl("p", { text: "✅ Inclus dans votre offre : l'assistant d'alex-app.fr (Mistral AI, hébergé en Europe). « Tout configurer » le règle pour vous." });
    } else {
      const s = new Setting(el)
        .setName(offer?.subscribed ? "Votre offre n'inclut pas l'assistant IA" : "L'assistant IA fait partie de l'offre IA")
        .setDesc("Ajoutez-le à votre abonnement, ou utilisez votre propre fournisseur (Claude Code avec un compte Claude, ou un modèle comme Mistral avec la clé du cabinet).");
      this.subscribeButton(s, offer?.subscribed ? "Ajouter l'assistant IA" : "Voir les offres");
    }
    el.createEl("p", {
      cls: "lcm-wizard-why",
      text: "Secret professionnel : l'assistant ne lit que les copies anonymisées du bac à sable et la documentation.",
    });
    const box = el.createDiv({ cls: "lcm-assistant-check" });
    // bouton principal : « Tout configurer » tant que c'est possible, « Continuer » (écran de fin) une fois prêt ;
    // « Plus tard » à côté tant que l'assistant n'est pas prêt
    let ready = false;
    let later!: ButtonComponent;
    let main!: ButtonComponent;
    const refresh = () =>
      void renderAssistantCheck(this.plugin, box, (isReady, automatable) => {
        ready = isReady;
        main.setButtonText(ready ? "Continuer" : "Tout configurer").setDisabled(false);
        main.buttonEl.toggle(ready || automatable);
        later.buttonEl.toggle(!ready);
      }, true);
    new Setting(el)
      .addButton((b) => b.setButtonText("Retour").onClick(() => this.go(() => this.stepMail())))
      .addButton((b) => (later = b.setButtonText("Plus tard").onClick(() => this.go(() => this.stepEnd()))))
      .addButton((b) => {
        main = b.setCta().onClick(async () => {
          if (ready) return this.go(() => this.stepEnd());
          b.setDisabled(true).setButtonText("Configuration…");
          await autoSetup(this.plugin);
          refresh();
        });
        b.buttonEl.toggle(false);
      });
    refresh();
  }

  // ---------------------------------------------------------------- fin

  private stepEnd(): void {
    const p = this.plugin;
    const el = this.contentEl;
    el.createEl("h3", { text: "Le cabinet est prêt" });
    const s = p.settings;
    const ul = el.createEl("ul");
    ul.createEl("li", { text: s.avocatParDefaut ? `Avocat par défaut : ${s.avocatParDefaut}` : "Avocat par défaut : à choisir (réglages)" });
    ul.createEl("li", { text: s.mailBackend === "outlook" ? "Messagerie : Outlook sur ce poste" : s.smtpHost ? `Messagerie : ${s.mailUser}` : "Messagerie : à configurer (réglages)" });
    ul.createEl("li", { text: "Copies anonymisées : protégées par un mot de passe créé pour vous." });
    if (this.offer)
      ul.createEl("li", {
        text: this.offer.subscribed
          ? `Offre : reconnaissance de texte, outils juridiques${this.offer.backup ? ", sauvegarde" : ""}${this.offer.ia ? ", assistant IA" : ""}.`
          : "Offre : aucun abonnement pour l'instant (Paramètres → alex-app.fr → Compte).",
      });
    ul.createEl("li", {
      text: isEnabled(this.app, COPILOT_DEP.id)
        ? "Assistant : bouton robot en bas à gauche, ou Ctrl+P → « Copilot »."
        : "Assistant : à installer plus tard (Paramètres → alex-app.fr → Assistant).",
    });
    this.atEnd = true;
    new Setting(el)
      .addButton((b) => b.setButtonText("Retour").onClick(() => ((this.atEnd = false), this.go(() => this.stepAssistant()))))
      .addButton((b) => b.setButtonText("Fermer").onClick(() => this.close()))
      .addButton((b) =>
        b.setButtonText("Ouvrir mon premier dossier").setCta().onClick(() => {
          this.openDossier = true;
          this.close();
        })
      );
  }

  /** En quittant l'écran de fin : configuration terminée, assistant ouvert (s'il est installé), puis premier dossier. */
  private async end(): Promise<void> {
    this.ended = true;
    const p = this.plugin;
    try {
      await this.finish();
      if (isEnabled(this.app, COPILOT_DEP.id) && !this.openDossier) await p.copilot.openPanel();
    } catch (e) {
      await p.log("warn", "onboarding", "fin de la configuration initiale", e);
    }
    if (this.openDossier) executeCommand(p.app, `${p.manifest.id}:nouveau-dossier`);
  }

  /** Configuration terminée (Onboarding.changed). */
  private async finish(): Promise<void> {
    const p = this.plugin;
    if (p.state.onboardingDone) return;
    p.state.onboardingDone = true;
    await p.saveSettings();
    await p.onboarding.changed();
  }
}
