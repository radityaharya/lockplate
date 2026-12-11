# Critique round 2 — independent review (target 9.6 every page, none pass yet)

Round-1 list: CRITIQUE-1.md (done). Already fixed centrally after round 2 (don't redo): `EmptyState` always shows an icon (default Inbox; pass a specific one); `PageTabsList` scrolls the active tab into view and fades its right edge on phones; toasts offset 16px from viewport. Devtools badge gone. Flash check passes.

## Per screen (score → remaining defects → fix)

- **01-login 9.3** — "Fill" reads as a label: 24px ghost button with hairline border. Column centre ~25px above viewport centre: nudge down.
- **02-home 9.0** — Environments cells repeat env names every row: three narrow count columns, header = env dot + name, cell = key count. "Issues" mostly "—": drop column, show drift as a small badge next to the app name. Recent changes "Change" column leaves ~500px empty: size to content.
- **03-secrets 9.2** — Always-on 11px legend row adds chrome: move into a "?" popover beside the key count (or KEY header hover). "#" glyph cryptic: 12px note icon (lucide `StickyNote`/`FileText`) with tooltip.
- **04-compare 8.9** — "Stage 6 changes to staging" looks disabled while rows are selected: make it the primary (green tint), place it in the filter row right side, replacing "Reveal" there (Reveal → ghost icon). AUDIT_STREAM_URL "Target only" shown red: neutral (nothing missing in target).
- **05-history 9.2** — "current" and "base" badges render differently: same neutral 4px badge. Versions list selected state too faint: ink text + hairline-strong row/bg-surface-hover.
- **06-activity 8.4** — No actor column: add "by" (token display name / entity when derivable from metadata; else omit the column entirely — never an empty column). Rows float without shell: use `TableShell`. "Today" header indented 8px past content edge: align to content edge.
- **07-insights 8.9** — Row heights jump 40↔53px and group rows look like data rows: group rows with elevated header fill; findings fixed 52px rows, 2-line clamp. Action column 22px dead gutter: right-align to 12px.
- **08-settings 9.1** — Danger zone spans both columns while others use label column: put "Danger zone" in left label column, description + button right. Two save buttons: one sticky "Save changes" bar that appears only when dirty.
- **09-browse 8.8** — Six buttons at rest, Delete red border: Delete + Versions into a "…" menu. Breadcrumb row indented 4px (x=276): align to 272. "Reveal all" toggle floats between boxes: move into the table header next to "Value".
- **10-transit 9.2** — "Keys" title and "app-pii" heading on different baselines: align. Selected key row barely distinct: bg-surface-hover + ink text.
- **11-pki 9.2** — Not sorted: sort by expiry ascending by default. Serial column 50% width: middle-truncate to ~24 chars, full on expand.
- **11b-pki-issue 9.0** — Empty state lacks icon (now default; pass `FileBadge`). Role meta line floats: render as 12px helper text under the Role select.
- **12-database 8.9** — Table capped at max-w-4xl (1040px) while other tables are full width: remove cap. Header "Generate credentials" duplicates Credentials-tab button: remove from Roles header (keep row action/jump).
- **12b-database-creds 8.9** — Button 6px lower than select: bottom-align (items-end, same h-8). Empty state icon.
- **13-access 9.3** — "Revoke this token" red-bordered dominates: ghost with red text, or into "…" menu on the property box.
- **13b-capabilities 9.2** — Input 600px then button then 460px nothing: cap the whole form at max-w-2xl (640px) or fill width; pick fill-to-button.
- **13c-auth 9.1** — Filter for 3 items is chrome: show filters only when ≥8 rows. No row affordance: hover bg + chevron if rows expand/clickable, else no hover.
- **14-policies 8.9** — Table capped at 1040px while sibling tabs are full width: full width.
- **15-identities 8.7** — Entities table 943px vs Groups empty state full width: both full width.
- **16-staged 9.4** — Staged dot at cell's far right is detached from value: drop the dot (tint already signals) or place right after value.
- **17-row-detail 8.8** — With per-env actions hidden each env block has 48px dead space: collapse so divider sits 16px under input. (Toast offset fixed centrally.)
- **20-m-home 8.6** — "New application" full-width row alone: put next to title as 32px icon+label. Env list 2 lines per card: "3 envs · 6 keys" on mobile.
- **21-m-secrets 7.8** — **BUG: every key shows "No read access" with root token** on the mobile stacked view — fix capability lookup/value source for the mobile list. Legend wraps 2 lines (moves to popover anyway). Description breaks at hyphen ("payments-/platform"): `hyphens: none`, wrap whole words. Tabs clipped (fixed centrally).
- **22-m-access 9.0** — tab clipping (fixed centrally).

## Cross-cutting

1. Tables are always full content width (no max-w caps).
2. One `EmptyState` (with icon) everywhere.
3. Filters only when a list has ≥8 rows.
4. Activity into `TableShell`.
5. One primary per view; destructive actions into "…" menus.
