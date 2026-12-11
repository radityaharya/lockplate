# OpenBao Studio — Redesign Spec (per screen)

Normative system: `/DESIGN.md` (tokens, type, components, do/don't). Product truth: `/PRODUCT.md`.
This file says **what each screen becomes**. It was written after walking every live screen.

Quality bar: every page must score ≥ 9.6/10 on a strict design critique. That means: nothing
decorative, nothing misaligned, no orphan styles, every state designed (loading, empty, error,
locked, long values, 1 item, 500 items), keyboard reachable, no flash of wrong/stale content.

---

## 0. Global rules (apply everywhere)

### 0.1 Building blocks — use these, don't re-invent

- `src/components/layout/page.tsx`: `Page`, `PageWide`, `PageHeader`, `PageTabsList`/`PageTabsTrigger`/`PageTabsPanel`
  (use with the `Tabs` root from `@/components/ui/tabs`), `Section`, `PropertyList`, `TableShell`/`Table`/`THead`/`Th`/`Tr`/`Td`,
  `RowActions`, `EmptyState`, `EnvLabel`, `Dot`, `envDotClass`, `envRuleClass`, `envTone`.
- `src/components/ui/*` are already restyled. Button variants: `default` (= primary, green outline+tint),
  `secondary`, `outline`, `ghost`, `destructive`, `link`, `pill`. Sizes: `sm`, `default`, `lg`, `icon`, `icon-sm`.
- Tokens: only token classes (`bg-canvas bg-sidebar bg-surface bg-surface-elevated bg-surface-hover bg-row bg-row-hover
border-hairline border-hairline-strong text-fg text-fg-muted text-fg-subtle text-accent bg-accent-soft text-danger
text-warning text-success text-info bg-env-* border-t-env-* shadow-float`). Type scale: `text-2xs`(11) `text-xs`(12)
  `text-sm`(13, default) `text-base`(14) `text-lg`(16) `text-xl`(20) `text-2xl`(24).

### 0.2 Banned (delete on sight)

Gradients · glows · `backdrop-blur` · translucent surfaces (`bg-x/80`) · `shadow-sm|md|lg|xl|2xl` (only `shadow-float` on
menus/popovers/dialogs/toasts/floating dock) · `rounded-xl|2xl|3xl` · `font-bold` · arbitrary px (`text-[10px]`, `h-[37px]`) ·
`uppercase tracking-*` micro-labels (sole exception: matrix KEY header) · eyebrow/kicker pills above titles ("Control Plane",
"Governance", "Transit Engine") · icon in a tinted rounded square · KPI tiles (big number + label + icon) · score gauges,
progress bars/rings, sparklines · card-in-card · coloured bar down one side of a box (`border-l-2 border-accent` etc.) ·
marketing subtitles ("Encryption-as-a-service for envelope encryption…") · emoji/sparkle icons · solid green buttons ·
badges for type labels (`URL`, `BOOL`, `JSON`, `MULTI`) or for restating counts.

### 0.3 Overlays budget — sheets and modals are the exception

- **Inline first.** Prefer: a page tab, an inline expanding row, an inline form section, or a popover.
- **Dialog allowed only for:** destructive/irreversible confirmations (revoke, delete, rollback, commit to production),
  file import (.env drop), and "create X" forms with ≤4 fields when there is no natural inline place.
- **Sheets (side drawers): none by default.** The previous drawers (Versions, Promote, Activity, Health, Metadata)
  become page tabs or inline panels (see §2).

### 0.4 Data loading — no flash, no stale

- Every route gets a `loader` that prefetches its primary queries:
  `loader: ({ context, params }) => { const c = getOpenBaoClient(context.queryClient); return context.queryClient.ensureQueryData(baoQueries.x(c, ...)) }`
  (`getOpenBaoClient` from `@/features/auth/auth-store`). Await the primary data only; kick secondary queries with
  `prefetchQuery` without awaiting. Router defaults already set: `defaultPreload: 'intent'`, `defaultPendingMs: 150`,
  `defaultPendingMinMs: 300`, query `staleTime: 15s`.
- Give every route a `pendingComponent` that is a **layout-faithful skeleton** of that page (same header, same table
  frame, skeleton bars where text goes). Never a centred spinner. Never "Loading…" text in the content area.
- In components, render from `query.data`; use `isPending` (not `isLoading`/`isFetching`) for first-load skeletons.
  Background refetches never blank content — show at most a tiny inline spinner next to a refresh control.
- Filters/search/tab switches that change a query key use `placeholderData: keepPreviousData` so the table doesn't
  collapse to empty between keys.
- Derived values (counts, drift, health) must not render `0` / "All synced" / "100%" while their inputs are pending —
  render a skeleton for that value instead. (The old Home showed "0 envs · — keys" and "Key parity 100%" while loading.)
- Never conditionally mount a list item set only after data arrives if it shifts layout — reserve space with skeleton rows.

### 0.5 Copy

Sentence case. Short. No "Live", "Real-time", "Zero-fork", "seamless", "control plane". Buttons name the action
("Commit 4 changes", "Issue certificate", "Generate credentials"). Errors say what failed and what to do.

### 0.6 Page anatomy

```
Page (px-8 pt-7)
  PageHeader  title (24/600) [+ context like `secret /` in mono subtle]          [pill actions] [one primary]
              optional one-line description (13 muted) — only if the title isn't enough
  PageTabsList (full-bleed hairline, underline tabs)         ← only if the page has sub-views
  content: Sections separated by 32px; tables full width; forms max-w-2xl
```

---

## 1. Shell (done — `app-shell.tsx`)

Sidebar 240/56, wordmark + search, Home, Applications tree, Browse KV, Engines group, Organization group, footer with
collapse + shortcuts + account menu (renew, theme, legacy UI, server version, sign out). Mobile: top bar + drawer.
Don't change unless a page needs a new nav entry (then add it in the same style).

---

## 2. Application page `/apps/$mount/$app` — THE product

### 2.1 Frame

```
secret / payments-api                                    (Connect)  (Share)  [⋯]
Core Stripe & ledger settlement service · owner payments-platform      ← from custom_metadata, one muted line; omit if none
──────────────────────────────────────────────────────────────────────────────────
 Secrets   Compare   History   Activity   Insights   Settings                       ← PageTabs, tab in URL search `tab`
```

- Tabs replace every old drawer/dialog: **Secrets** (matrix), **Compare** (was Promote drawer: env-vs-env diff + promote),
  **History** (was Versions drawer: per-env version timeline + diff + rollback), **Activity** (was Activity drawer),
  **Insights** (was Health scanner: findings list), **Settings** (was app metadata editor: description, owner, tags,
  environment order/rename/delete, danger zone). Tab state lives in the URL (`?tab=compare`), default `secrets`.
- `Connect` pill opens a **popover** (not a modal) with underline tabs CLI · .env · Kubernetes · Node · Python · Go and a
  single code block each. `Share` = Infisical-style one-time share: pick env + keys → OpenBao response-wrapping
  (`POST /v1/sys/wrapping/wrap` with TTL) → shows the wrapping token + unwrap curl; popover or small dialog.
- `⋯` menu: Import .env (dialog), Export (.env / JSON / shell) submenu, Add environment, Delete application (confirm).

### 2.2 Secrets tab layout

```
[All environments ▾]  [~/ path ▾]                                                     ← scope row, text-buttons
[🔍 Search keys or values        ] [Filter ▾] [Sort: Key ↑ ▾]          [Mask ◉ Reveal on hover]  [+ New secret | ▾]
┌──────┬─────────────────────────┬────────────────────────┬────────────────────────┬────────────────────────┬───┐
│  #   │ KEY                     │ ✓ development       ▾ │ ✓ staging           ▾ │ ✓ production        ▾ │ + │  ← 2px env rule on top
├──────┼─────────────────────────┼────────────────────────┼────────────────────────┼────────────────────────┼───┤
│  ›   │ 📁 aws                  │        0 · 3 keys      │        0 · 3 keys      │        0 · 3 keys      │   │  ← folder rows (sub-paths)
│  1   │ DATABASE_URL       ● #  │ ••••••••••••           │ ••••••••••••           │ ••••••••••••           │   │
│  2   │ DEBUG_BILLING      ●    │ [◉] true               │ [○] false              │ [○] false              │   │
│  3   │ AUDIT_STREAM_URL   ●    │ —                      │ ••••••••••••           │ —                      │   │  ← missing = em dash, subtle
└──────┴─────────────────────────┴────────────────────────┴────────────────────────┴────────────────────────┴───┘
```

- Single `TableShell`. Header `h-10 bg-surface-elevated`. Rows `h-10`, **fixed height** — never grow for description/tags.
- `#` col 48px, right-aligned tabular subtle. `KEY` col 280px sticky; key in mono 13 ink; to its right up to two 6px
  status dots with tooltip: red = values differ across envs, amber = missing in some env; plus a `#` glyph in
  `text-accent` when the key has a description/tags (tooltip shows description + tags). No type/status badges.
- Env header cell: `border-t-2 envRuleClass(env)`; status icon (`CircleCheck` success when readable & no staged edits;
  `Lock` subtle when no read; `CircleDot` warning when it has staged edits); env name 13/500; version `v5` in mono
  2xs subtle; chevron menu (Copy as .env, Download .env, View history → History tab with env preselected, Compare with…,
  Rename, Delete env). Vertical hairlines between env columns.
- Value cell: mono 13, `px-3`, single line truncated. Masked: exactly 12 `•` in `text-fg-subtle`. Reveal: global Mask
  toggle, or reveal-on-hover switch, or `⌘⇧R`. Click a cell → inline single-line editor in place (Enter save to staging,
  Esc cancel, `⇧Enter`/expand icon → inline multi-line editor that expands the row _below_ as a detail panel, not a
  modal). Booleans: `Switch` + `true/false` mono label, toggling stages a change. Missing: `—` subtle; hover shows
  `+ Set` ghost button. Locked (no update): value readable, lock icon appears on hover, no editor.
- Staged cell: `bg-warning/8` tint + 6px amber dot at the cell's right edge. **No left bar.**
- Row hover (`RowActions`, hidden at rest): copy value (env under pointer), history, open detail.
- **Row detail (replaces Metadata drawer):** clicking the key (or `Enter` on a focused row) expands an inline panel
  under the row spanning all columns: description, tags (editable chips), value type (auto/override), per-env full
  values with reveal/copy/edit (multi-line textarea for PEM/JSON with JSON validation), "Last changed v5 · 46m ago", and
  actions: Generate value (popover generator), Duplicate to env…, Delete key (confirm). Only one open at a time.
- **New secret:** primary split button inserts an **inline draft row at the top** of the table (key input focused,
  one value input per env, env checkboxes in header cells, generator icon per input). Enter stages it. Dropdown:
  Import .env…, Add environment…, Generate secret. No "Add Secret" modal.
- **Add environment:** small popover from the trailing `+` header cell: name input + "copy keys from" select. No modal.
- Folder rows: chevron + folder icon (`text-fg-subtle`) + name; env cells centred `2 folders · 3 keys` 2xs subtle; click
  navigates `~/path` scope (breadcrumb in scope row).
- Bulk: a checkbox appears in `#` cell on hover; selecting ≥1 shows a bulk bar in the floating dock slot: Copy keys,
  Export selected, Delete from env…, Move to path….
- Empty app: `EmptyState` inside the table frame: "No secrets yet" · "Add your first secret or import a .env file." ·
  [New secret] [Import .env].
- Filter menu: Show only — Differs, Missing somewhere, Has staged changes, Tagged…; Columns — env visibility checkboxes.
- Footer: nothing (no legend, no kbd hints row). Shortcuts live in the `?` dialog.
- **Staged changes dock** (floating, bottom-centre of the main pane, `bg-surface-elevated border-hairline-strong
rounded-lg shadow-float h-12 px-3`): `● 4 changes · staging, production` · [Review] secondary · [Discard] ghost ·
  [Commit ⌘S] primary. Review expands the dock upward into a panel (max-h 60vh) listing per-env diffs (mono, `-` red
  /`+` green line tint 10%). Committing to production asks for confirmation (dialog — allowed). CAS conflict →
  the dock shows the conflict inline with "Reload & reapply" / "Overwrite".
- Loading: header + toolbar render immediately; table frame renders with env header skeletons and 8 skeleton rows of
  fixed height. Never render the "No secrets yet" empty state while queries are pending (bug in current build on first
  client-side navigation — the matrix stayed empty although cache had data; ensure derived rows recompute from query
  results, e.g. use `useQueries({ combine })` instead of memoizing on the unstable results array).

### 2.3 Compare tab (was Promote drawer)

Two selects `development → production` with a swap button; summary line "3 only in development · 2 differ · 9 same";
segmented filter (Differs · Missing · Same · All); table: checkbox, KEY, source value, target value (masked with
reveal), status dot. Selection → primary "Stage 5 changes to production" (stages into the Secrets tab dock and switches
tab). Production target shows a muted warning line above the action, not a banner.

### 2.4 History tab (was Versions drawer)

Env segmented control (development · staging · production). Left: version list table (v5 mono, created relative +
absolute on hover, "deleted"/"destroyed" badge only when true, "current" badge on latest). Right: diff of selected
version vs previous (or two chosen via checkboxes): key-level rows Added / Removed / Changed with values masked + reveal.
Actions: "Restore v3" (destructive-outline → confirm dialog: writes v3's data as new version with CAS).
Two-pane collapses to stacked under 1024px.

### 2.5 Activity tab

Chronological list (newest first) grouped by day headers (13/500 muted). Row: time (mono xs subtle, 64px), env dot +
env, "v5 written" / "metadata updated" / "version deleted", keys changed when derivable (+2 −1 ~3), link "View diff" →
History tab preselected. No cards, no timeline rail with big dots; a single hairline left guide is fine.

### 2.6 Insights tab (was Health scanner)

No score, no gauge, no severity KPI boxes. One line summary ("2 issues · 0 critical"). Grouped list by severity
(section titles "High", "Medium", "Low"; omit empty groups). Each finding is a table row: severity dot, key (mono),
finding text, envs affected (EnvLabels), action button (ghost) e.g. "Set in production" → jumps to Secrets tab with
the cell editor open. Checks: missing in some env, differs where usually equal (e.g. same in 2/3 envs), weak/short
secrets (entropy), dev-looking values in production (`localhost`, `test`, `sk_test_`), duplicate values across keys,
`DEBUG=true` in production, unencrypted URLs (`http://`) in production.

### 2.7 Settings tab (was metadata editor)

Sections with left label column (240px) and right controls (Linear-settings style): General (name read-only, description,
owner), Tags (chip editor), Environments (ordered list with drag handle or up/down, rename, delete — delete confirms),
Danger zone (hairline box with red title text, "Delete application" destructive). Save button per section (primary,
disabled until dirty).

---

## 3. Home `/`

No hero, no KPI tiles, no drift banner box, no eyebrow pills, no marketing description.

```
Home                                                          [Browse KV] (pill)  [+ New application]
──
Applications  (4)                                                    [🔍 Filter applications]
┌──────────────────┬───────────────────────────────┬──────┬───────────┬──────────┬───┐
│ Name             │ Environments                  │ Keys │ Issues    │ Updated  │   │
│ payments-api     │ ● development ● staging ● prod│ 11   │ ● 2 drift │ 46m ago  │ › │
│ auth-service     │ ● development ● staging ● prod│ 6    │ —         │ 1h ago   │ › │
└──────────────────┴───────────────────────────────┴──────┴───────────┴──────────┴───┘
(second line under name, 12 muted: description from metadata, truncated) — keep row h-12 if description shown, else h-10

Recent changes                                                            View all activity
  10:42  payments-api  ● development  v5 written                                   (list, 8 items, h-9 rows)

Engines
  transit/   Transit    3 keys        ›
  pki/       PKI        2 roles · 12 certificates   ›
  database/  Database   2 roles       ›

Server   (PropertyList, 3 cols): Version v2.7.3 · Cluster vault-cluster-d851bb5c · Status Unsealed (● success) · Signed in as token (root)
```

Loading: each section shows its own skeleton rows; counts skeleton until computed.

## 4. Browse KV `/kv/$mount/browse`

Header `secret / Browse` ; breadcrumb path row in mono (`secret / payments-api / development`) with each segment a link.
Two-pane: left tree list (folders first, then secrets; h-9 rows; folder icon subtle, secret icon `KeyRound` subtle);
right: selected secret → PropertyList (version, created, updated, versions kept, CAS required) + key/value table (mono,
masked with reveal per row + Reveal all) + actions (Copy as JSON, Edit → inline editable table with Save (CAS), Delete
version, Destroy versions (confirm), View versions as an inline list below). Empty folder → EmptyState. If path matches
`<app>/<env>`, show a subtle link "Open in application view →".

## 5. Login `/login` and `/auth/callback`

Centred column 360px on plain canvas, vertically ~30% from top. BrandMark (from app-shell) 24px + "OpenBao Studio"
16/600. `h1` "Sign in" 20/500. One muted line: server address in mono + status dot (sealed/unsealed). Segmented control
SSO · Token · Username. Form fields, full-width primary button. Below, 12px subtle: "Local dev? Use token `dev-root-token`"
only when `import.meta.env.DEV` (plain text + "Fill" link button). Footer 12px subtle: "OpenBao v2.7.3 · Open legacy UI ↗".
No card, no feature tiles, no glow, no tagline. Proper heading order (h1 only). Errors inline under the form in red 13.
Callback: same centred column, small spinner + "Completing sign-in…", error state with "Back to sign in".

## 6. Access `/access` (Organization → Access control)

Header "Access control". Tabs: **Token** · **Policies** · **Capabilities** · **Identities** · **Auth methods** · **Mounts**.

- Token: PropertyList (display name, accessor mono + copy, policies as plain mono list, created, TTL remaining mono,
  renewable yes/no, uses). Actions row: Renew (secondary, disabled if not renewable), Revoke this token (destructive → confirm).
  No giant "∞ Non-expiring".
- Policies: table (name mono, rules lines count, "root/default" badge). Click → inline expanded row with HCL in a code
  block (read-only; edit with Save if `sys/policies/acl/<name>` update capability; create policy button opens inline
  editor section at top). Delete with confirm.
- Capabilities: input path (mono) + "Check" → result row chips (plain text list: read, list, create… in mono; denied in
  red). Keep a session history table of checked paths.
- Identities (new, Infisical parity "Members/Identities"): `identity/entity/id?list=true` table (name, policies, aliases
  count, disabled); `identity/group/id?list=true` table. Read-only unless capabilities allow.
- Auth methods (new): `sys/auth` table (path mono, type, description, default lease TTL).
- Mounts: `sys/mounts` table (path mono, type, version, description).

## 7. Transit `/engines/transit/$mount`

Header `transit / Transit` + primary "Create key" (inline form section expanding under header, not a dialog).
Two-pane: left keys table (name mono, type subtle, latest version) with filter; right selected key: PropertyList
(type, latest version, min decrypt, min encrypt, exportable, deletion allowed, supports: encryption/signing/derivation as
plain comma list) + Rotate (secondary, confirm). Below: underline tabs Encrypt · Decrypt · Sign · Verify · HMAC · Rewrap;
each = input textarea (mono) + options row + primary action + result code block. No tinted capability chips.

## 8. PKI `/engines/pki/$mount`

Header `pki / PKI`. Tabs: **Certificates** (table: serial mono truncated, common name, expires relative + colour only
if <30d amber / expired red, revoked badge; row expand → PEM code block + Revoke) · **Issue** (form: role select, CN,
alt names, IP SANs, TTL; result: cert / private key (masked) / CA chain code blocks + Download bundle) · **Roles**
(table, expand row to PropertyList of role config) · **CA** (issuer PropertyList + PEM + CRL link).

## 9. Database `/engines/database/$mount`

Header `database / Database`. Tabs: **Roles** (table: name mono, connection, default TTL, max TTL; expand → creation
statements code block) · **Credentials** (generate: role select + primary "Generate credentials"; issued leases table:
role, username mono, lease id mono truncated, TTL remaining mono tabular — amber <20%, red <5% — renew/revoke row
actions; expand a lease row → username/password (masked) /DSN code blocks). Credentials are memory-only; one muted line
says so. No green "1 live" chips, no progress bar.

## 10. Global UI

- Command palette (⌘K): groups Applications, Secrets (search keys across apps — fetched lazily from cached app data),
  Engines, Actions (New application, Renew token, Toggle theme, Shortcuts, Sign out). Each item h-9, right-aligned hint.
- Shortcuts dialog: two-column list, `Kbd` chips, grouped (Global, Secrets table, Navigation).
- Root error and 404 pages: centred column like login, plain text, one primary action. No icon tiles.
- Toasts: sonner `richColors` off; neutral elevated toast, coloured icon only.

## 11. Infisical feature parity checklist (must exist somewhere)

Multi-env matrix ✓ · folders/paths ✓ · tags & descriptions ✓ · secret versions & rollback (History) ✓ · env compare &
promote (Compare) ✓ · import/export .env/JSON ✓ · secret generator ✓ · secret sharing (response wrapping) **new** ·
insights/secret scanning (Insights) ✓ · activity (from KV metadata) ✓ · bulk actions **new** · access control (policies,
identities, auth methods) — identities/auth methods **new** · integrations/connect snippets ✓ · dynamic secrets (Database)
✓ · PKI ✓ · KMS (Transit) ✓ · app settings & environment management (Settings tab) **new**.
Not possible without a backend (don't fake): approval workflows, scheduled rotation, audit-log viewer, push sync.

## 12. Acceptance per worker

1. `bun run check` passes for the whole project (ignore errors only in files another worker owns and is mid-edit).
2. `bunx oxlint <your files>` 0 errors. `bun fmt --no-script <your files>`. `bun test` still passes.
3. `.claude/skills/impeccable/scripts/impeccable detect <your files>` → 0 findings.
4. `grep -nE "gradient|backdrop-blur|rounded-(xl|2xl|3xl)|font-bold|shadow-(sm|md|lg|xl|2xl)|text-\[[0-9]+px\]|tracking-wider|tracking-widest|bg-accent text-accent-fg|border-l-2" <your files>` → nothing.
5. No `Sheet` imports in your files unless the spec above explicitly keeps one (it doesn't).
