# Plan — aligning the plugin with *.e-actes.app (DPoP accounts)

Contract: `../e-actes.app/DESIGN.md` §1 (desktop client), `../mcp.e-actes.app/docs/MCP.md`,
`../ocr.e-actes.app/backend/README.md` (section on authorization).

## Decisions

- **No PISTE any more.** The PISTE credentials (`pisteClientId`, `pisteClientSecret`) and every PISTE call are
  removed from the plugin. Légifrance / Judilibre are reached only through `mcp.e-actes.app`.
- **No rewiring of PISTE-based features (former T9 dropped).** The features that called PISTE directly are
  **removed** in the cleanup (T0), not ported: reference checking (`references/` verify + report, `verifier_references`
  tool), delay foundations check (`references/delais*`), case-law notes from Judilibre / Conseil d'État
  (`jurisprudence/` fiche, `creer_fiche_jurisprudence`, `jurisprudence_locale`). They may come back later on top of
  e-actes services; out of scope here.
- **Sign-in:** loopback + PKCE + system browser (the only flow the API allows today). Desktop only.
- **No proxy for Claudian.** Claudian (Claude Code) connects to `mcp.e-actes.app` directly and signs in by itself
  with the standard MCP authorization (OAuth 2.1 + PKCE, `Bearer`), which needs changes on the API and on mcp
  (see « Changes outside the plugin »). The plugin's DPoP session serves OCR only.

## Current state → target

| Area | Today | Target |
|---|---|---|
| OCR (`src/ocr.ts`) | `Authorization: Bearer <ocrApiKey>` | `Authorization: DPoP <token>` + `DPoP` proof (`htu=https://ocr.e-actes.app/v1/convert`) |
| MCP (`src/mcp/`) | local Légifrance/Judilibre server, PISTE credentials, declared in `.mcp.json` | removed; Claudian connects to `https://mcp.e-actes.app/mcp` itself (T8) |
| Account | none | OAuth PKCE + DPoP key, `client_id=eactes-desktop`, one device per vault |

## Sign-in options (for the record)

1. **Loopback + PKCE, system browser** — chosen. `127.0.0.1:<random>/callback`, `shell.openExternal`.
2. `obsidian://` protocol handler — would work on mobile, but the API forbids custom schemes.
3. Device code (RFC 8628) — good for mobile / firewalls; needs a new grant on the API.
4. Manual code paste — fallback if loopback is blocked; needs a page on the site.
5. Embedded BrowserWindow — forbidden by the contract.

UI: settings section « Compte e-actes.app » (status: account, device, scopes; Se connecter / Se déconnecter) +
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
  the `e-actes-droit` entry from the vault's `.mcp.json` (other servers untouched, unreadable file never overwritten;
  T8 adds the new entry),
  delete `piste-cache.sqlite*` / `piste-cache.json` from the plugin folder;
- `.gitignore`: drop the `piste-cache*` lines.

Vault templates (`src/vault-init/templates/`):
- `AGENTS.md` rule 5 and `AGENTS-bac-a-sable.md`: no more `e-actes-droit` tools, `verifier_references`,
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
  clear), status. Settings section « Compte e-actes.app »; commands `compte-se-connecter` / `compte-se-deconnecter`.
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

### T8 — Claudian access to mcp.e-actes.app (no proxy)
Blocked by the API / mcp changes below; until then Claudian has no legal tools.
- Declare the server in the vault's `.mcp.json` with no header and no secret:
  `{"mcpServers": {"e-actes": {"type": "http", "url": "https://mcp.e-actes.app/mcp"}}}` (local environment:
  `http://localhost:8090/mcp`, T7). Same merge rules as today (other servers untouched, unreadable file kept).
- Claudian signs in on its own: first use → `/mcp` in Claudian → system browser → consent on www.e-actes.app.
  Tokens are kept by Claude Code, never seen by the plugin. Guide: explain this second sign-in (one device for the
  plugin, one for Claudian; both listed in the account's devices).
- Templates: AGENTS.md rule 5 names the `e-actes` server and its tools (`legifrance_rechercher`,
  `legifrance_consulter`, `judilibre_rechercher`, `judilibre_decision`, `judilibre_citant_article`,
  `jurisprudence_question`, `judilibre_taxonomie`); `vault-init/claude-permissions.ts` allows `mcp__e-actes__*`
  if needed.
- Before the API work: confirm in Claude Code's documentation that it has no DPoP support and how it registers
  (dynamic client registration or preset client id), and which redirect URI it uses.

### T9 — dropped (see Decisions)

### T10 — Docs and templates
- `DESIGN.md` (new `auth/` module), `GUIDE_UTILISATEUR.md` (sign-in), `CHANGELOG.md`, AGENTS templates (T8 server).

### T11 — Tests
- T1/T4/T5 with a fake transport: nonce, 401 → refresh → retry, `invalid_grant`, concurrent refreshes.
- `scripts/smoke-auth` against the local `docker compose` stack.

## Changes outside the plugin

Detailed in each repository's `TODO-claude-code-oauth.md`.

- **API (`../e-actes.app`)**: authorization-server metadata (RFC 8414); a public client for Claude Code (preset or
  dynamic registration, RFC 7591) allowed only `resource=https://mcp.e-actes.app` / `mcp:tools`, with a
  `http://localhost:<port>/callback` redirect; tokens for that client **not** DPoP-bound (no `cnf.jkt`), same 5 min
  lifetime, refresh rotation and device revocation.
- **mcp (`../mcp.e-actes.app`)**: protected-resource metadata (RFC 9728) and `resource_metadata` in the `401`
  challenge; accept `Authorization: Bearer` **only** for tokens whose `client_id` is the Claude Code client; DPoP
  stays mandatory for `eactes-desktop`.
- **ocr (`../ocr.e-actes.app`)**: nothing — only the plugin calls it, with DPoP.

## Order

T0 (cleanup PR) → T1 → T2 → T3 → T4/T5 → T6 (first end-to-end call) → T7 → T10 → T11 (tests along the way).
T8 when the API and mcp changes are deployed.

## Open questions

1. Mobile: out of scope (desktop only, as today)?
2. Claude Code client registration: preset client id or dynamic registration (depends on what Claude Code supports)?
