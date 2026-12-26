# Plan — aligning the plugin with *.alex-app.fr (DPoP accounts)

Contract: `DESIGN.md` §1 of the account API (desktop client), `../mcp.alex-app.fr/docs/MCP.md`,
`../ocr.alex-app.fr/backend/README.md` (section on authorization).

## Decisions

- **No PISTE any more.** The PISTE credentials (`pisteClientId`, `pisteClientSecret`) and every PISTE call are
  removed from the plugin. Légifrance / Judilibre are reached only through `mcp.alex-app.fr`.
- **No rewiring of PISTE-based features (former T9 dropped).** The features that called PISTE directly are
  **removed** in the cleanup (T0), not ported: reference checking (`references/` verify + report, `verifier_references`
  tool), delay foundations check (`references/delais*`), case-law notes from Judilibre / Conseil d'État
  (`jurisprudence/` fiche, `creer_fiche_jurisprudence`, `jurisprudence_locale`). They may come back later on top of
  Alex services; out of scope here.
- **Sign-in:** loopback + PKCE + system browser (the only flow the API allows today). Desktop only.
- **No proxy for Claudian.** Claudian (Claude Code) connects to `mcp.alex-app.fr` directly and signs in by itself
  with the standard MCP authorization (OAuth 2.1 + PKCE, `Bearer`), which needs changes on the API and on mcp
  (see « Changes outside the plugin »). The plugin's DPoP session serves OCR only.

## Current state → target

| Area | Today | Target |
|---|---|---|
| OCR (`src/ocr.ts`) | `Authorization: Bearer <ocrApiKey>` | `Authorization: DPoP <token>` + `DPoP` proof (`htu=https://ocr.alex-app.fr/v1/convert`) |
| MCP (`src/mcp/`) | local Légifrance/Judilibre server, PISTE credentials, declared in `.mcp.json` | removed; Claudian connects to `https://mcp.alex-app.fr/mcp` itself (T8) |
| Account | none | OAuth PKCE + DPoP key, `client_id=alex-desktop`, one device per vault |

## Sign-in options (for the record)

1. **Loopback + PKCE, system browser** — chosen. `127.0.0.1:<random>/callback`, `shell.openExternal`.
2. `obsidian://` protocol handler — would work on mobile, but the API forbids custom schemes.
3. Device code (RFC 8628) — good for mobile / firewalls; needs a new grant on the API.
4. Manual code paste — fallback if loopback is blocked; needs a page on the site.
5. Embedded BrowserWindow — forbidden by the contract.

UI: settings section « Compte alex-app.fr » (status: account, device, scopes; Se connecter / Se déconnecter) +
the same two commands in the palette.

## Tasks

### T0 — Cleanup (first, its own PR; independent of the auth work) ✅

Removes the local MCP server, PISTE and everything depending on it. OCR keeps working with its API key until T6.

Code to delete:
- the whole `src/mcp/` directory (server, transport, protocol, tools, Légifrance / Judilibre clients, PISTE OAuth,
  SQLite cache) except the `.mcp.json` merge helper (`mergeMcpConfig`, reused by T8 — move it to `vault-init/`);
- PISTE-dependent features: `src/references/` (verify, report, delais, index; keep `parse` only if something else
  uses it), `src/jurisprudence/` (fiche, local, index), their commands in `actions/commands.ts` and menu entries;
- `src/main.ts`: `DroitMcp` import, `droitMcp` field and `register()` call;
- tests: `test/mcp`, `test/references`, `test/references-verify`, `test/jurisprudence`; PISTE fixtures
  (`test/fixtures/piste/`); check `test/backup` (mentions PISTE);
- `scripts/smoke-piste` and the `smoke-piste` script in `package.json`.

Settings and state (`src/settings.ts`, `src/core/store.ts`):
- remove `pisteClientId`, `pisteClientSecret`, `mcpEnabled`, `mcpPort` (interface, defaults, « API PISTE » section and
  « Serveur MCP pour Claudian » toggle / port in the settings tab) and `state.mcpToken`;
- **load-time migration** (once): delete those keys from `data.json` (the PISTE secret was stored in clear), remove
  the former local server entry from the vault's `.mcp.json` (other servers untouched, unreadable file never overwritten;
  T8 adds the new entry),
  delete `piste-cache.sqlite*` / `piste-cache.json` from the plugin folder;
- `.gitignore`: drop the `piste-cache*` lines.

Vault templates (`src/vault-init/templates/`):
- `AGENTS.md` rule 5 and `AGENTS-bac-a-sable.md`: no more local-server tools, `verifier_references`,
  `jurisprudence_locale`, `creer_fiche_jurisprudence`; point to the remote server name chosen in T8;
- skill `critique-conclusions`: remove or rewrite (it relies on the removed tools and on PISTE quotas);
- `vault-init/claude-permissions.ts`: drop rules about the removed tools, if any.

Docs: `DESIGN.md` module map (`mcp/`, `references/`, `jurisprudence/` lines), `GUIDE_UTILISATEUR.md`,
`CHANGELOG.md`.

Done when: `npm run build` passes, PISTE is only named by the migration code, an old `data.json` loads cleanly.

### T1 — Pure auth core, `src/auth/` (no `obsidian` import, tested) ✅
- base64url, RFC 7638 thumbprint (`{"crv","kty","x","y"}` in that order), `ath`, DPoP proof build + ES256 sign with
  WebCrypto (signature already raw `r||s`). No new dependency.
- PKCE verifier / challenge, `state`, authorize URL with both `resource=` parameters.
- Tests against a fixed key; every function with cognitive complexity > 5 is tested (`./bin/cccc`).

### T2 — Key and refresh-token storage ✅
- `src/auth/credentials.ts`: `DeviceCredentials` (key created once at sign-in, refresh token replaced on every
  rotation, `clear()` on sign-out / `invalid_grant`), stores injected (memory stores for tests).
- `src/auth/storage.ts`: DPoP key = non-extractable `CryptoKey` in IndexedDB; refresh token in Obsidian's public
  `app.secretStorage` (1.11.4+), else in IndexedDB next to the key (Obsidian 1.9.0 compatible; the token is
  DPoP-bound, useless without the key, and whoever reads one reads the other). After an Obsidian update the token
  moves from IndexedDB to the secret storage on first read (`MigratingSecretStore`). No Electron internals.
  Both named by `state.authDeviceId` (random, data.json): one device per vault, since the `app://obsidian.md`
  origin is shared by all vaults.
- Access tokens: memory only (T4). `minAppVersion` stays 1.9.0.

### T3 — Sign-in ✅ (manual test in Obsidian pending)
- `src/auth/token-client.ts`: token endpoint (code exchange, refresh, revoke), DPoP proof with `htu` = token
  endpoint, `DPoP-Nonce` kept, one retry on `use_dpop_nonce`; checked against production (proof accepted).
- `src/auth/loopback.ts`: `127.0.0.1:<free port>/callback`, 5 min, one answer then closed; page shown in the browser.
- `src/auth/index.ts` (`Account`): sign-in (key, PKCE, `state`, consent page opened with `window.open` → system
  browser, callback checked, code exchanged for the ocr resource, refresh token stored), cancel, sign-out (revoke +
  clear), status. Settings section « Compte alex-app.fr »; commands `compte-se-connecter` / `compte-se-deconnecter`.
- T7 done early: `authEnvironment` (`production` / `local`) in `data.json` only (DEVELOPER.md).

### T4 — Token manager: one DPoP access token per app ✅
- `src/auth/session.ts` `ServiceTokens`: one access token per resource in memory; renewed lazily (30 s before
  expiry, or forced after a 401); every refresh goes through ONE queue (rotation: never two in parallel), callers
  for the same resource share the refresh in flight; the new refresh token is stored before use; `invalid_grant`
  → credentials cleared, `AuthError("sign_in_required")`; network failure → `unavailable`, nothing cleared.
- The ocr token from the code exchange is seeded; `Account.keepAlive()` refreshes once at startup (14 days idle).

### T5 — `Account.fetch(service, path, req)` ✅
- `ServiceClient`: `Authorization: DPoP` + fresh proof (`htm`, `htu` without query, `ath`, `jti`, `iat`, nonce per
  service origin); 401 `use_dpop_nonce` with a new nonce → one retry; other 401 → one retry with a fresh token,
  a second 401 → `AuthError("rejected")` (clock); 403 `insufficient_scope` → `AuthError("forbidden")`; any other
  status is returned to the caller (402 quota, 413…).

### T6 — OCR on the new auth ✅ (manual test in Obsidian pending)
- `convertToMarkdown` → `account.fetch("ocr", "/v1/convert")` (DPoP); `AuthError` messages surface as is;
  `INVALID_TOKEN` / `INSUFFICIENT_SCOPE` translated; batch stops on an `AuthError` or the quota.
- `ocrApiKey` removed (setting, UI; deleted from `data.json` by the obsolete-keys migration). « API key set » became
  « signed in ». New setting `ocrAuto` (default on): automatic OCR of new exhibits; off = on demand only.

### T7 — Development environment ✅ (with T3)
- Hidden setting production / local: issuer `http://localhost:8085/api` (token, revoke, JWKS, consent page follow)
  and MCP `http://localhost:8090/mcp`.

### T8 — Claudian access to mcp.alex-app.fr (no proxy) ✅ (tested on Linux; macOS / Windows sign-in untested)
Findings (Claude Code docs): no DPoP, and `headersHelper` runs once per connection (a proof is per request), so
bearer tokens; a preset client id is supported (`oauth.clientId`); callback `http://localhost:<port>/callback`;
`oauth.authServerMetadataUrl` skips discovery; `resource=` not documented (the API defaults it).

Client `alex-assistant` (named after the role, not a vendor: any MCP client with a preset client id, PKCE and a
loopback callback; Claudian runs Claude Code whatever the model): mcp only, bearer tokens (no `cnf`), localhost
callback. API + site: eflorent2020/e-actes.app#31; mcp: eflorent2020/legi.e-actes.app#38.

Plugin, first try: entry in the vault's `.mcp.json` → in Claudian (non-interactive Claude Code) the server stays
« Pending approval » and `/mcp` sign-in is impossible; a project cannot approve its own servers
(`enabledMcpjsonServers` in `.claude/settings.json` is ignored). Fix (`src/assistant-mcp.ts`, formerly claudian-mcp.ts; the assistant is now Copilot + Claude Code): declare it in Claude
Code's LOCAL scope for the vault folder (`claude mcp add-json --scope local`, no approval), sign in with a
« Connecter Claudian » button (`claude mcp login Alex`, browser), status from `claude mcp get`; the `claude`
program comes from Claudian's settings (`.claudian/claudian-settings.json`) or PATH; `.cmd` on Windows via cmd.exe
with checked quoting. The `.mcp.json` entry is removed. `claude mcp login` needs a terminal (« stdin isn't a terminal »):
Linux / macOS run it under a pseudo-terminal (`script`) with `--no-browser`, the plugin reads the authorization URL
and opens it; Windows opens a console window (`start /wait`) where Claude Code opens the browser. Tested on Linux;
macOS and Windows untested. Original description, kept for the entry itself:
- Declare the server in the vault's `.mcp.json`, no header, no secret:
  `{"mcpServers": {"Alex": {"type": "http", "url": "https://mcp.alex-app.fr/mcp", "oauth": {"clientId":
  "alex-assistant", "scopes": "mcp:tools", "authServerMetadataUrl":
  "https://api.alex-app.fr/.well-known/oauth-authorization-server"}}}}` (local environment: localhost URLs, T7).
  Same merge rules as today (`mergeMcpConfig`: other servers untouched, unreadable file kept).
- Claudian signs in on its own: `/mcp` → system browser → `/autoriser` (« Assistant IA … ») → second device.
- Templates: AGENTS.md / skill already name the `Alex` server and its tools.

### T9 — dropped (see Decisions)

### T10 — Docs and templates ✅
- Done along the way: `DESIGN.md` (`auth/`, `vault-init/mcp-config.ts`), `GUIDE_UTILISATEUR.md` (« Compte
  alex-app.fr », OCR, « Légifrance et Judilibre dans Claudian »), README, `DEVELOPER.md`, `CHANGELOG.md`; AGENTS.md
  and the `critique-conclusions` skill name the `Alex` server and its tools.

### T11 — Tests ✅
- Unit tests (`test/auth.test.ts`, `test/vault-init.test.ts`, `test/core.test.ts`, `test/ocr.test.ts`): JOSE / PKCE
  vectors, credentials, token client, loopback, token manager (rotation, no parallel refresh, `invalid_grant`),
  service client (nonce, 401, 403), `.mcp.json` entry, migrations of `data.json`.
- `npm run smoke-auth` (`scripts/smoke-auth.mjs`, the plugin's real `src/auth/` code, no account needed): API
  metadata and JWKS, DPoP proof accepted, `alex-assistant` client, `/autoriser`, mcp / ocr challenges.
- Manual: sign-in, OCR (done); `/mcp` in Claudian (after the 1.5.0 / 0.2.0 deployments).

## Changes outside the plugin

- **API + site (account API repository, PR #31)**: clients list (`alex-desktop` DPoP; `alex-assistant` bearer, mcp
  only, localhost callback), default resource, `https://mcp.alex-app.fr/mcp` alias, `token_type` DPoP / Bearer,
  `V4__oauth_assistant.sql`; `/autoriser` without `dpop_jkt` / `resource`.
- **mcp (`../mcp.alex-app.fr`, PR #38)**: `Authorization: Bearer` only for `alex-assistant` tokens without `cnf`
  (`LEGI_AUTH_BEARER_CLIENT_IDS`), second `WWW-Authenticate: Bearer` challenge.
- **ocr**: nothing — only the plugin calls it, with DPoP.

## Order

T0 (cleanup PR) → T1 → T2 → T3 → T4/T5 → T6 (first end-to-end call) → T7 → T10 → T11 (tests along the way).
T8 when the API and mcp changes are deployed.

## Open questions

1. Mobile: out of scope (desktop only, as today)?
2. Claude Code client registration: preset client id or dynamic registration (depends on what Claude Code supports)?
