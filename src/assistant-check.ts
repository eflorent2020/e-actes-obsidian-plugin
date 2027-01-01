import type { AssistantMcpStatus } from "./assistant-mcp";

/**
 * Liste de vérification de l'assistant (plugin Copilot), affichée par l'assistant de configuration initiale
 * (src/onboarding-wizard.ts) et les réglages (src/ui/assistant-panel.ts), selon l'agent choisi (réglage
 * `assistantAgent`) :
 *  - « claude » : Claude Code (compte Claude) ;
 *  - « opencode » : OpenCode, avec un modèle compatible OpenAI (Mistral Large, ou tout fournisseur au format OpenAI)
 *    configuré dans Copilot avec la clé API du cabinet.
 * Sans « obsidian » : fonctions pures, testées (test/assistant-check.test.ts).
 *
 * Le mode Auto (élément « mode ») et Plaud sont facultatifs : ils ne comptent pas pour « prêt ». OpenCode (élément
 * « programme ») est téléchargé par le plugin (src/opencode-install.ts) ; tant qu'il manque, les outils juridiques ne
 * peuvent pas être connectés : l'assistant n'est pas prêt.
 * Ordre : chaque élément dépend des précédents (programme introuvable : ni compte ni outils juridiques vérifiables).
 */

export type Agent = "claude" | "opencode";

export interface AssistantState {
  agent: Agent;
  /** Plugin Copilot : « missing », « disabled », « ready » (src/dependencies.ts). */
  copilot: "missing" | "disabled" | "ready";
  /** Programme de l'agent (`claude` ou `opencode`) trouvé (chemin), ou null. */
  cli: string | null;
  /** Claude : connecté à un compte Claude ; null : inconnu. Sans objet pour OpenCode. */
  claudeSignedIn: boolean | null;
  /** OpenCode : modèles activés pour l'agent dans Copilot (« Mistral · Mistral Large »). */
  models: string[];
  /** Agent choisi dans Copilot (« claude », « opencode »…), "" si inconnu. */
  backend: string;
  /** Mode de départ des conversations de cet agent dans Copilot (« default » = Safe, « plan », « auto »), "" si non réglé. */
  mode: string;
  /** Outils juridiques activés dans les réglages du plugin. */
  mcpEnabled: boolean;
  /** Connexion aux outils juridiques (src/assistant-mcp.ts, src/opencode-mcp.ts). */
  mcp: AssistantMcpStatus;
  /** Enregistreur Plaud activé (réglage `plaudMcp`) et état de sa connexion. */
  plaudEnabled?: boolean;
  plaud?: AssistantMcpStatus;
  /** Copilot Plus : fonctions actives qui envoient des données à Brevilabs (src/copilot.ts, plusSharing). */
  plusSharing?: string[];
}

export type CheckState = "ok" | "todo" | "warn" | "blocked" | "off";

/** Action proposée pour un élément (bouton). */
export type CheckAction = "install-copilot" | "enable-copilot" | "install-claude" | "install-opencode" | "copilot-settings" | "copilot-agent" | "copilot-auto" | "connect-mcp" | "connect-plaud" | null;

export interface CheckRow {
  id: "copilot" | "programme" | "compte" | "agent" | "mode" | "outils" | "plaud" | "plus";
  label: string;
  state: CheckState;
  detail: string;
  action: CheckAction;
}

export const AGENT_NAMES: Record<Agent, string> = { claude: "Claude Code", opencode: "OpenCode" };

/** Commande d'installation de Claude Code (installateur officiel), selon le système. (fonction pure, testée) */
export function claudeInstallCommand(platform: "win32" | "darwin" | "linux"): string {
  return platform === "win32" ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash";
}

/** Élément « programme de l'agent ». */
function programRow(s: AssistantState, copilotOk: boolean): CheckRow {
  if (s.agent === "claude")
    return {
      id: "programme",
      label: "Claude Code",
      state: s.cli ? "ok" : "todo",
      detail: s.cli ? `Trouvé : ${s.cli}` : "Le programme qui fait travailler l'assistant dans le coffre. À installer une fois sur ce poste (commande ci-dessous), puis « Vérifier à nouveau ».",
      action: s.cli ? null : "install-claude",
    };
  return {
    id: "programme",
    label: "OpenCode",
    state: s.cli ? "ok" : !copilotOk ? "blocked" : "todo",
    detail: s.cli
      ? `Trouvé : ${s.cli}`
      : !copilotOk
        ? "Après l'installation de Copilot."
        : "Le programme qui fait travailler l'assistant dans le coffre (environ 250 Mo, téléchargé une fois pour ce poste).",
    action: s.cli || !copilotOk ? null : "install-opencode",
  };
}

/** Élément « compte » : compte Claude, ou modèle compatible OpenAI configuré dans Copilot. */
function accountRow(s: AssistantState, copilotOk: boolean): CheckRow {
  if (s.agent === "claude")
    return {
      id: "compte",
      label: "Compte Claude",
      state: !s.cli ? "blocked" : s.claudeSignedIn === true ? "ok" : s.claudeSignedIn === false ? "todo" : "warn",
      detail: !s.cli
        ? "Après l'installation de Claude Code."
        : s.claudeSignedIn === true
          ? "Claude Code est connecté à votre compte Claude."
          : s.claudeSignedIn === false
            ? "À connecter (abonnement Claude Pro ou Max) : Paramètres → Copilot → Agents → Claude → Sign in."
            : "État inconnu : vérifiez dans Paramètres → Copilot → Agents → Claude.",
      action: s.cli && s.claudeSignedIn !== true ? "copilot-settings" : null,
    };
  const ok = s.models.length > 0;
  return {
    id: "compte",
    label: "Modèle (Mistral ou compatible OpenAI)",
    state: !copilotOk ? "blocked" : ok ? "ok" : "todo",
    detail: !copilotOk
      ? "Après l'installation de Copilot."
      : ok
        ? `Activé pour OpenCode : ${s.models.join(", ")}.`
        : "Paramètres → Copilot → Models : ajoutez le fournisseur « Mistral » avec votre clé API (console.mistral.ai → API Keys) et choisissez Mistral Large ; autre fournisseur compatible OpenAI : « OpenAI Format » avec son adresse (…/v1) et sa clé. Puis activez le modèle pour OpenCode.",
    action: copilotOk && !ok ? "copilot-settings" : null,
  };
}

/** Éléments de la liste, dans l'ordre. (fonction pure, testée) */
export function assistantChecklist(s: AssistantState): CheckRow[] {
  const copilotOk = s.copilot === "ready";
  const name = AGENT_NAMES[s.agent];
  const agentOk = s.backend === s.agent;
  const protections =
    s.agent === "claude"
      ? "Les protections du cabinet (bac à sable, AGENTS.md) et les outils juridiques s'appliquent."
      : "Protections du cabinet (.opencode/opencode.json) : lecture refusée hors bac à sable ; une écriture hors bac à sable vous est au moins demandée.";
  return [
    {
      id: "copilot",
      label: "Plugin Copilot",
      state: copilotOk ? "ok" : "todo",
      detail: copilotOk ? "Installé et activé." : s.copilot === "disabled" ? "Installé, mais désactivé." : "À installer depuis la boutique des plugins d'Obsidian (gratuit).",
      action: copilotOk ? null : s.copilot === "disabled" ? "enable-copilot" : "install-copilot",
    },
    programRow(s, copilotOk),
    accountRow(s, copilotOk),
    {
      id: "agent",
      label: `Copilot utilise ${name}`,
      state: !copilotOk ? "blocked" : agentOk ? "ok" : "todo",
      detail: !copilotOk
        ? "Après l'installation de Copilot."
        : agentOk
          ? protections
          : `Agent actuel : ${s.backend || "inconnu"}. Avec un autre agent que Claude Code ou OpenCode, la restriction au bac à sable NE s'applique PAS. Le bouton règle Copilot (rechargé).`,
      action: copilotOk && !agentOk ? "copilot-agent" : null,
    },
    {
      id: "mode",
      label: "Mode Auto (moins de demandes de permission)",
      state: !copilotOk ? "blocked" : s.mode === "auto" ? "ok" : "warn",
      detail: !copilotOk
        ? "Après l'installation de Copilot."
        : s.mode === "auto"
          ? "Les conversations démarrent en mode Auto : l'assistant agit sans demander à chaque action ; les refus du cabinet (bac à sable) restent appliqués."
          : "Facultatif. En mode Safe (par défaut), Copilot demande la permission avant chaque écriture ou commande. En mode Auto, l'assistant agit seul ; les refus du cabinet (bac à sable) restent appliqués. Copilot est rechargé (conversations ouvertes fermées).",
      action: copilotOk && s.mode !== "auto" ? "copilot-auto" : null,
    },
    {
      id: "outils",
      label: "Outils juridiques (Légifrance, Judilibre)",
      state: !s.mcpEnabled ? "off" : !s.cli ? "blocked" : s.mcp === "connected" ? "ok" : "todo",
      detail: !s.mcpEnabled
        ? "Désactivés dans les réglages du plugin."
        : !s.cli
          ? `Après l'installation de ${name}.`
          : s.mcp === "connected"
            ? "Connectés à votre compte alex-app.fr."
            : "À connecter : la page d'autorisation alex-app.fr s'ouvre dans le navigateur.",
      action: s.mcpEnabled && s.cli && s.mcp !== "connected" ? "connect-mcp" : null,
    },
    ...(s.plaudEnabled
      ? [
          {
            id: "plaud" as const,
            label: "Enregistreur Plaud",
            state: (!s.cli ? "blocked" : s.plaud === "connected" ? "ok" : "todo") as CheckState,
            detail: !s.cli
              ? `Après l'installation de ${name}.`
              : s.plaud === "connected"
                ? "Connecté à votre compte Plaud : l'assistant lit vos enregistrements et transcriptions (non anonymisés)."
                : "À connecter : la page de connexion Plaud s'ouvre dans le navigateur.",
            action: (s.cli && s.plaud !== "connected" ? "connect-plaud" : null) as CheckAction,
          },
        ]
      : []),
    ...plusRow(s),
  ];
}

/**
 * Avertissement Copilot Plus : fonctions qui envoient des données à Brevilabs (secret professionnel), réactivées
 * d'office par Copilot 4.2.1. Facultatif : ne compte pas pour « prêt ». (fonction pure, testée)
 */
function plusRow(s: AssistantState): CheckRow[] {
  const on = s.plusSharing ?? [];
  if (!on.length) return [];
  return [
    {
      id: "plus",
      label: "Copilot Plus : envois à Brevilabs",
      state: "warn",
      detail: `Actif : ${on.join(" ; ")}. Ces fonctions envoient ces données à Brevilabs (éditeur de Copilot) : à couper dans l'onglet « Plus » des réglages de Copilot pour respecter le secret professionnel.`,
      action: "copilot-settings",
    },
  ];
}

/** L'assistant est-il prêt (tout est fait, outils juridiques compris s'ils sont activés) ? (fonction pure, testée) */
export const assistantReady = (rows: CheckRow[]): boolean => rows.every((r) => r.id === "mode" || r.id === "plaud" || r.id === "plus" || r.state === "ok" || r.state === "off");

export const CHECK_ICONS: Record<CheckState, string> = { ok: "✅", todo: "⬜", warn: "⚠️", blocked: "⏳", off: "⏭" };
