# AGENTS.md

Guidance for anyone (human or coding agent) changing this repository. Read it before you touch
releases, CI, or the secrets flow.

## What this project is

**Lockplate** is a dark-mode control plane for stock upstream OpenBao. There is no application
backend, no database, and no OpenBao fork: a static React SPA calls `/v1/*` with `X-Vault-Token`, and
a thin non-root nginx proxy in front of it serves the assets and forwards `/v1/*` to the cluster.

Design constraints that must not be broken:

- Stock upstream OpenBao stays untouched. Never require a patched OpenBao or a companion service.
- No secrets at rest in the browser. Tokens live in memory/`sessionStorage` with short TTLs.
- The container stays unprivileged (UID `101`, port `8080`) and keeps `/healthz`.
- Everything works through the same origin; no CORS-specific server code.

## Layout

| Path                | Contents                                                               |
| ------------------- | ---------------------------------------------------------------------- |
| `src/routes/`       | TanStack Router file routes (`_authenticated.tsx` is the shell)        |
| `src/features/`     | One folder per screen (kv-matrix, kv-browser, engines, access, auth…)  |
| `src/lib/openbao/`  | Typed client, queries, schemas, metadata helpers                       |
| `src/components/`   | App shell, layout primitives, Base UI wrappers                         |
| `docker/`           | nginx/Caddy configs, dev + prod Compose, Swarm stack, demo seed        |
| `deploy.sh`         | Interactive single-host production deploy (see README)                 |
| `install.sh`        | `curl \| bash` bootstrap: clones the latest release, runs `deploy.sh`  |
| `e2e/`              | Playwright specs against a live OpenBao                                |
| `scripts/`          | `dev.ts` (local stack), `release.ts` (release tooling)                 |
| `docs/RELEASING.md` | Release policy and runbook — the authority for anything release-shaped |

## Commands

Bun only. Do not introduce npm/pnpm/node-based scripts.

| Command                    | Use                                                                |
| -------------------------- | ------------------------------------------------------------------ |
| `bun install`              | Install dependencies                                               |
| `bun dev`                  | Docker OpenBao + Postgres + seed + Vite                            |
| `bun run verify`           | Routes gen → typecheck → lint → format check → tests → build       |
| `bun run test:unit`        | Fast offline unit tests                                            |
| `bun run test:integration` | Live OpenBao + Postgres API tests (needs `bun run bao:up`)         |
| `bun run test:e2e`         | Playwright (starts `vite preview`; `E2E_BASE_URL` for a container) |
| `bun run release <bump>`   | Documented release (see below)                                     |

`bun run verify` must pass before you call any work finished. It is exactly what CI runs on `main`.

## Releases: only release when it is proper

A release is a published promise: an immutable tag, a GitHub Release, a changelog entry, and a
multi-arch image. Treat it as a production incident if you get it wrong.

**Do not create a tag, push a tag, or run `bun run release` unless the user explicitly asked for a
release in this conversation.** "Ship it", "make it live", "publish" are requests; "finish the
feature" is not. When in doubt, ask.

A release is **proper** only when all of the following are true:

1. **The user asked for a release**, and the work it contains is finished and merged to `main`.
2. **Required checks are green on the exact commit being tagged:** `verify`,
   `Browser E2E (Production Docker Container)`, and the three `OpenBao … API Integration` jobs.
   `bun run release` enforces this; never bypass it with `--skip-ci-check` to publish.
3. **`CHANGELOG.md` has operator-facing bullets under `## [Unreleased]`.** Written for the person
   running the container: what changed, why it matters, what they must do. Add `### Upgrade notes`
   when behaviour, env vars, ports, or the supported OpenBao range changed.
4. **Docs match reality.** Update `README.md` (env vars, tags, compatibility table) and
   `docs/RELEASING.md` when the contract changes.
5. **The version is bumped only by `bun run release`.** Never hand-edit `package.json`'s version,
   never `git tag` directly, never `gh release create` by hand.
6. **A minor/major release was smoke-tested** from the published image (`docker pull …:<version>`,
   `/healthz`, one sign-in), not just from a local build.

If any of those is missing: **stop and report exactly what is missing.** Do not improvise a release.

Hard rules, no exceptions:

- Tags are immutable. Never move, re-point, or delete `v*` tags — cut a new patch instead.
- Pre-releases (`X.Y.Z-rc.N`) are never marked latest and never receive `:latest`.
- Never force-push `main` and never rewrite published history.
- Never publish a release whose notes were not generated from the tagged `CHANGELOG.md`.
- `:latest` moves only on stable releases; `main` builds stay on `:main` and `:sha-*`.

How it works:

```bash
# 1. document the change (same commit or PR as the change)
$EDITOR CHANGELOG.md
git add CHANGELOG.md && git commit -m "Document ..." && git push

# 2. preview, then release (the script waits for green CI, bumps, tags, pushes)
bun run release patch --dry-run
bun run release patch
```

The script refuses a dirty tree, a wrong branch, an out-of-sync remote, an existing tag, an empty
changelog section, a failing `bun run verify`, and any red or missing required check. The `Release`
workflow then re-validates the tag against `package.json`, `main` ancestry, and the changelog before
publishing notes; `Publish Container Image` builds `linux/amd64` + `linux/arm64` with SBOM and
provenance. Run `bun run release check` to exercise the same gate on `HEAD` without releasing. Full
details: [docs/RELEASING.md](docs/RELEASING.md).

## Changing code

- Add or update tests for behaviour changes. Unit tests live next to the module; live API tests in
  `src/lib/openbao/client.integration.test.ts`; browser journeys in `e2e/`.
- Every user-visible change gets a `CHANGELOG.md` bullet under `## [Unreleased]`, in the same PR.
- Prefer editing existing features over adding new abstraction layers. Match the surrounding naming,
  file layout, and TanStack patterns (`useQuery` + `baoQueries`, file routes, Base UI wrappers).
- Keep TypeScript strict-clean: no `any` escapes, no unused locals, no `@ts-expect-error` without a
  comment explaining why.
- UI work: dark-first, 4/8px spacing rhythm, no new color literals outside the token layer, and run
  the app or the E2E suite to verify — not just the typechecker.
- Never commit `dist/`, `playwright-report/`, `test-results/`, or credentials. `.env.local` files are
  ignored; keep it that way.

## CI and supply chain

- Pin every GitHub Action to a full commit SHA with a `# vX.Y.Z` comment (Dependabot proposes bumps).
- Keep `permissions: {}` at the workflow level and grant the minimum per job.
- Pin container base images by tag **and** digest; Dependabot updates both.
- Do not weaken the CSP, the non-root runtime, `server_tokens off`, or the security headers in
  `docker/nginx.conf`.
- Do not add `pull_request_target` or `workflow_run` handlers without a security review.
- Dependency PRs: run `bun run verify` locally, then rely on the browser E2E + compatibility matrix.
  Review release notes for majors before merging (the 2026 Actions majors were Node 24 bumps; a
  `checkout` v7 change only affects `pull_request_target`, which we do not use).
- Update `docs/RELEASING.md` when you change a workflow, tag rule, or required check.

## Definition of done

1. `bun run verify` passes locally.
2. New behaviour has tests; UI changes were exercised in a browser.
3. `CHANGELOG.md` (and docs, if the contract moved) are updated.
4. No debug leftovers, no secrets, no generated artifacts in the diff.
5. Your summary states what changed, what you verified, and whether a release is required — not just
   "done".
