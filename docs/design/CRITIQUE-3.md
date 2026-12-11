# Critique round 3 — independent review

PASS (≥9.6): 12b-database-creds, 13b-access-capabilities, 16-staged. Don't regress them.

## Remaining (score → defect → fix)

- **01-login 9.5** — "Fill token" bordered button competes with "Sign in": ghost, muted text, no border.
- **02-home 9.3** — Recent changes Application column ~700px of air: size columns to content (When 96, Application auto, Env 160, Change 140) or put Environment next to Application. "Keys" total column duplicates per-env columns: drop it (or label "Total").
- **03-secrets 9.5** — Green check-circle in every env header carries no information: remove; show an icon only for real state (amber staged, lock no-read).
- **04-compare 9.4** — Unlabelled eye icon: use the standard labelled Reveal control (see cross-cutting 3). Status "Target only" vs filter "Only in staging" wording mismatch: same words in both.
- **05-history 9.4** — Reveal pattern must match the standard. Diff value columns ~350px each: cap value columns at 200px.
- **06-activity 8.9** — No actor: KV v2 doesn't record it → add one muted footer line "Author isn't recorded by KV v2." Action column says "written" on every row: drop the column; fold "current" into the Version cell as a neutral badge; show deleted/destroyed in the Version cell when they occur.
- **07-insights 9.3** — Summary "5 issues · 0 critical" names a severity that isn't shown: "5 issues · 2 high" (count by severities present). Truncated descriptions: native title tooltip + click row to expand full text inline.
- **08-settings 9.4** — Env row Trash/Rename visible at rest: hover/focus-only (`RowActions` pattern). Description textarea 80px for one line: 32px Input.
- **09-browse 9.4** — "Actions" header over empty cells: blank header. "Reveal all" switch inside Value header reads like a sort control: move into the panel toolbar next to "Copy as JSON" as the standard Reveal control.
- **10-transit 9.5** — "Rotate key" 28px vs "Create key" 32px: both 32px (size default). "Supports" alone in last grid row: span both columns.
- **11-pki 9.4** — Amber on 10/11 rows: amber only <24h, red <1h or expired, otherwise muted.
- **11b-pki-issue 9.4** — Form 455px vs result ~650px unrelated: 1:1 grid split.
- **12-database 9.5** — ~320px dead space right of Max TTL: add a "Credentials" column with a visible "Generate →" ghost link per row (move the hover row action there).
- **13-access 9.4** — Ghost "Revoke this token" text inset 12px from content edge: `-ml-3` (or margin equal to padding) so text aligns to the edge.
- **13c-access-auth 9.5** — Type column repeats path ("oidc/" vs "oidc"): merge type as a muted suffix after the path, or show accessor instead.
- **14-access-policies 9.4** — "New policy" alone on a 32px row: move into the page header actions or the tab row right side.
- **15-access-identities 9.5** — Empty-state icon flush with top padding: 24px top padding (this is the shared `EmptyState` — fixed centrally, don't edit page.tsx).
- **17-row-detail 9.2** — Dead "Add"/"Save metadata" buttons: hide until dirty (same model as Settings). "Delete key" red-bordered: ghost red text.
- **20-m-home 9.2** — "· 6 keys" in card meta duplicates Keys: drop one. Recent changes header row on mobile adds nothing: hide <640px.
- **21-m-secrets 9.1** — Masked rows ~16px taller because the eye icon wraps: eye on the value line, right-aligned. "Not set" text + red dot redundant: keep one (keep the text).
- **22-m-access 9.3** — Revoke indent (same fix as 13-access).

## Cross-cutting

1. Ghost buttons used as inline/destructive text actions get a negative left margin equal to their padding so text aligns with content.
2. **Standard Reveal control** = labelled ghost button with Eye/EyeOff icon + "Reveal"/"Mask" text, `size="sm"`, everywhere (Secrets, Compare, History, Browse).
3. Remove anything identical on every row (env-header checks, Activity Action column, Auth Type column, Home Keys column).
4. Row actions hover/focus-only.
5. Save buttons appear only when dirty.
