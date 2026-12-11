# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two primary audiences, weighted equally (confirmed):

- **App engineers** at the company, editing their own application's secrets across development, staging and production several times a week: adding keys, fixing a wrong value in one env, copying config into a local `.env`, checking why prod differs from staging.
- **Platform / SRE engineers** who own the OpenBao cluster: managing KV mounts, ACL policies, token/auth, Transit keys, the internal PKI, and dynamic database credentials, and answering "who can touch what".

Both are technical and keyboard-fluent. They use it on laptops and external monitors at work, often alongside a terminal and an editor; occasionally from a phone to check a value during an incident.

## Product Purpose

OpenBao Studio is a company-internal web UI for a stock, unmodified OpenBao server. It exists so the company can **replace Infisical** with OpenBao without losing the day-to-day developer experience Infisical provides. Success means engineers stop asking for Infisical back: managing an app's secrets across environments is as fast and legible as Infisical/Phase, and platform work that previously required the legacy OpenBao UI or the CLI is done here.

## Positioning

A static SPA talking straight to OpenBao's `/v1` API behind a reverse proxy: no fork, no extra backend, no database, no sync service. Everything it shows (versions, metadata, capabilities, leases) is OpenBao's own state, so there is no second source of truth to drift from the vault. The stock OpenBao UI stays reachable at `/legacy-ui/` as an escape hatch.

## Operating Context

- Secrets live in KV v2 as `<mount>/<app>/<env>` (default mount `secret`); environment names are typically `development`, `staging`, `production`.
- Auth via OIDC/SSO, token, or userpass; token held in memory/sessionStorage only.
- Day-to-day loop: open app → scan env matrix → edit/stage → review diff → commit with check-and-set → copy/export `.env`.
- Platform loop: inspect token & policies → test capabilities on a path → operate Transit / PKI / Database engines → renew/revoke leases.
- Audit logs live in the company's log pipeline (not in the UI). Pushing secrets to GitHub/AWS is done by existing CI / External Secrets Operator, not by this product.

## Capabilities and Constraints

- Multi-env KV v2 matrix with masking, reveal, copy, inline edit, staged changes, CAS commits and conflict recovery; per-key metadata (description, tags, type) stored in KV v2 `custom_metadata` (flat string map, ≤64 keys, ≤512 chars per value).
- Version history, diff and rollback; cross-env diff and promote; `.env`/JSON import and export; secret generator; health scan (missing/drift/weak values); activity derived from KV metadata timestamps; connect snippets (CLI, env, K8s ESO, SDKs).
- Generic KV browser for paths outside the app/env convention.
- Access inspector (token, policies, capabilities tester, ACL HCL, mounts), Transit workbench, PKI issue/browse/revoke, Database dynamic creds with lease renew/revoke.
- Capability-aware: anything the token can't do is shown locked, never hidden silently.
- Infisical parity gaps that OpenBao cannot provide without a backend (approval workflows, secret rotation scheduling, native audit-log viewer, push integrations) are out of scope unless added later; do not fake them in the UI.
- Stack (existing): Bun, Vite 8, React 19, TypeScript strict, Tailwind v4, shadcn on Base UI, TanStack Router/Query/Table v9/Virtual/Form/Hotkeys/Pacer, Zod v4.

## Brand Commitments

- Name: "OpenBao Studio" (product), wordmark may read "OpenBao".
- Binding visual reference: the Phase Enterprise secrets matrix screenshot at `docs/design/reference-phase.png`. Dark-first; light theme is supported but secondary.
- Voice: plain, technical, sentence case, no marketing language, no exclamation marks.

## Evidence on Hand

- Local stack: Docker OpenBao 2.7.3 + PostgreSQL seeded by `docker/seed.ts` with apps `auth-service`, `core-web`, `data-pipeline`, `payments-api` across three envs, Transit keys, PKI roles/certs, DB roles, userpass users.
- No customer quotes, metrics or testimonials exist; do not invent any.

## Product Principles

1. **The vault is the source of truth.** Show OpenBao's real state and capabilities; never imply a feature the server doesn't have.
2. **Fast at the daily job.** The env matrix is the product; every other screen is secondary to finding, comparing and safely changing a value.
3. **Safe by default.** Values masked until asked, prod changes confirmed, writes check-and-set, conflicts shown not overwritten.
4. **Familiar over clever.** Patterns engineers already know from Infisical, Phase, Linear and GitHub beat novel ones.
5. **Dense but calm.** Lots of information on screen with very little visual noise.

## Accessibility & Inclusion

- WCAG 2.2 AA required: text contrast ≥4.5:1 (≥3:1 large), visible focus on every control, full keyboard operation of the matrix, dialogs and menus, no information carried by colour alone (env colour always paired with the env name; status dots paired with text or tooltip).
- Respect `prefers-reduced-motion`.
- Usable at phone width for read/copy during incidents (sidebar collapses, matrix scrolls horizontally with sticky key column).
