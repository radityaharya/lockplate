# Releasing Lockplate

Every release is a **git tag**, a **GitHub Release with hand-written notes**, a **CHANGELOG entry**,
and a **multi-arch container image** published to GHCR. This document is the source of truth for how
those pieces are produced and what they promise.

Related: [CHANGELOG.md](../CHANGELOG.md) · [Releases](https://github.com/radityaharya/lockplate/releases) ·
[Container package](https://github.com/radityaharya/lockplate/pkgs/container/lockplate)

---

## TL;DR

```bash
git switch main && git pull
# 1. document what changed
$EDITOR CHANGELOG.md          # add bullets under ## [Unreleased]
git add CHANGELOG.md && git commit -m "Document ..." && git push
# 2. wait for CI to finish, then cut the release (the script refuses until it is green)
bun run release patch         # or: minor | major | 0.2.0 | 0.2.0-rc.1
```

Preview without touching anything:

```bash
bun run release minor --dry-run
```

That is the whole process. Everything below explains the rules and what happens after the tag lands.

---

## Versioning policy

Lockplate follows [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html). Because the
project ships a UI plus a documented deployment contract, "breaking" is defined in operator terms:

| Change                                                                                                                                             | Bump      |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| Bug fix, perf, copy, styling — no operator action needed                                                                                           | **Patch** |
| New screen, engine console, auth method, keyboard shortcut, additive API/env var                                                                   | **Minor** |
| Removed/renamed env var, changed default port, changed URL routes, dropped OpenBao range, changed token storage or auth behaviour, removed feature | **Major** |

While the project is `0.x`, minor releases may still contain breaking changes — they are always
called out under a `### Changed` or `### Removed` heading, and `CHANGELOG.md` is the authority. The
first stable contract will be `1.0.0`.

Pre-releases use `-rc.N` (for example `v0.2.0-rc.1`). They are published as GitHub pre-releases and
are **never** given the `:latest` container tag.

### What a release promises

- The image can be deployed with the documented env vars (`OPENBAO_UPSTREAM`, `NGINX_RESOLVER`) and
  serves `/healthz`.
- The tagged commit is on `main`, has a green `verify` run, and its `package.json` version matches the
  tag (enforced by `.github/workflows/release.yml`).
- The release notes match `CHANGELOG.md` for that version, byte for byte.
- The image carries an SBOM and a signed build provenance attestation.
- OpenBao versions listed in the release's compatibility table are the ones exercised in CI.

---

## Changelog rules

`CHANGELOG.md` follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Rules:

1. **Every user-visible change gets a bullet under `## [Unreleased]`** in the same pull request that
   makes the change. If a change needs no changelog entry, say so in the PR description.
2. Use the standard headings only: `Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, `Security`,
   plus `Upgrade notes` when operators must act.
3. Write for the person running the container, not for the diff: what changed, why it matters, what
   they must do. Link issues/PRs at the end of a bullet when useful.
4. Keep bullets short (one or two lines). Group related work instead of listing every commit.
5. `bun run release` refuses to run when `## [Unreleased]` has no bullets.

`docs/`, `e2e/`, and CI-only changes still deserve a bullet under `Changed` or `Testing` if they
affect contributors' workflow.

---

## Release runbook

1. **Land the changes on `main`.** CI (`verify`) must be green; E2E + OpenBao compatibility must be
   green for anything touching the client, engines, or auth. These are required checks, so a PR
   cannot merge without them.
2. **Update `CHANGELOG.md`.** Move nothing around — just add bullets under `## [Unreleased]`. Use
   `### Upgrade notes` for anything an operator must do. Commit and push it, because the release gate
   inspects CI on the commit you are about to tag.
3. **Check the compatibility table** in [README.md](../README.md#openbao-compatibility) if the
   supported OpenBao versions changed.
4. **Cut the release:**

   ```bash
   bun run release patch          # or minor / major / explicit X.Y.Z
   ```

   The script is intentionally strict and will stop on: a dirty tree, the wrong branch, being out of
   sync with `origin/main`, a tag that already exists (locally or on the remote), an empty
   `[Unreleased]` section, a failing `bun run verify`, **or any required check that is red or did not
   run on that commit**. It waits up to 15 minutes for queued checks and reports which ones it is
   waiting on. On verify failure it reverts `package.json` and `CHANGELOG.md` for you.

   Flags: `--dry-run`, `--no-verify`, `--skip-ci-check` (offline drills only), `--ci-timeout <sec>`,
   `--no-push`, `--allow-branch <name>`.

   To inspect the gate without releasing: `bun run release check` waits for the same checks on `HEAD`
   and exits.

5. **Watch the automation** (all triggered by the tag push):
   - `Release` → validates the tag, re-verifies the tagged tree, creates the GitHub Release from the
     changelog section.
   - `Publish Container Image` → builds and pushes `linux/amd64` + `linux/arm64`, SBOM, attestation.
6. **Smoke test the published artifact** (recommended for minor/major):

   ```bash
   docker run --rm -p 8080:8080 -e OPENBAO_UPSTREAM=http://openbao:8200 \
     ghcr.io/radityaharya/lockplate:0.2.0
   curl -fsS localhost:8080/healthz
   ```

7. **Announce** if it is a minor/major: link the GitHub Release, mention upgrade notes.

> Tags are protected by a ruleset: only repository admins can create, move, or delete `v*` tags.
> Never move a published tag — cut a new patch release instead.

---

## What the automation does

### `bun run release` gate (local, before the tag exists)

A release only leaves your machine once the commit it tags has already proven itself in CI. The
script refuses to continue unless these check runs are green on that exact SHA, waiting up to 15
minutes for queued jobs (`--ci-timeout`):

| Check run                                   | Proves                                                |
| ------------------------------------------- | ----------------------------------------------------- |
| `verify`                                    | Typecheck, lint, format, unit tests, production build |
| `Browser E2E (Production Docker Container)` | Real browser journeys against the built nginx image   |
| `OpenBao 2.2 API Integration`               | Oldest supported OpenBao server                       |
| `OpenBao 2.5 API Integration`               | Previous supported OpenBao server                     |
| `OpenBao latest API Integration`            | Current upstream OpenBao                              |

A missing or red check stops the release. The same five contexts are required status checks on the
`Protect main` ruleset, so a pull request cannot merge without them either. `--skip-ci-check` exists
for offline rehearsals on a throwaway clone and must never be used to publish.

### `Release` workflow (`.github/workflows/release.yml`)

Runs on `v*.*.*` tags and fails loudly instead of publishing something wrong:

| Check                           | Failure mode                                               |
| ------------------------------- | ---------------------------------------------------------- |
| Tag matches `vX.Y.Z[-pre]`      | `Tag ... is not a release tag`                             |
| `package.json` == tag           | Tells you to use `bun run release` instead of hand-tagging |
| Commit is an ancestor of `main` | Refuses to release off-branch commits                      |
| `verify` job on the tagged tree | Typecheck, lint, format, unit tests, production build      |
| Changelog section exists        | `CHANGELOG.md has no "## [X.Y.Z]" section`                 |

It then creates (or updates) the GitHub Release, marks `-rc.N` tags as pre-releases, marks stable tags
as **Latest**, and appends the container-image instructions and provenance-verification command.

### `Publish Container Image` workflow (`.github/workflows/publish.yml`)

Builds the same image for every push to `main` and every release tag. Because the CHANGELOG and the
image come from the same commit, `vX.Y.Z` always resolves to the tree described in the release notes.

---

## Container tags

| Tag           | Moves when                          | Use it for                                    |
| ------------- | ----------------------------------- | --------------------------------------------- |
| `X.Y.Z`       | never                               | Production. This is the release.              |
| `X.Y`         | a patch release of that minor lands | "Latest patch of the line I certified."       |
| `X`           | any release of that major lands     | "Latest release of the major I'm on."         |
| `sha-<short>` | never                               | Debugging a specific commit.                  |
| `latest`      | a **stable** release is published   | Trying the newest release, never pre-release. |
| `main`        | any push to `main`                  | Edge builds; may be unreleased and unstable.  |

Release-tag builds never inherit `latest` from `main`; `main` builds are only `:main` and `:sha-*`.
Pre-releases (`-rc.N`) publish `X.Y.Z-rc.N` only — never `latest`.

For maximum reproducibility pin the digest:

```bash
docker pull ghcr.io/radityaharya/lockplate:0.2.0
docker inspect --format '{{index .RepoDigests 0}}' ghcr.io/radityaharya/lockplate:0.2.0
# ghcr.io/radityaharya/lockplate@sha256:...
```

Package visibility is public. If a newly created package ever comes up private, set it under
**GitHub → Packages → lockplate → Package settings → Change visibility**.

---

## Verifying a release

```bash
# Signed build provenance (needs `gh auth login`)
gh attestation verify oci://ghcr.io/radityaharya/lockplate:0.2.0 --owner radityaharya

# Or from inside the image
docker run --rm ghcr.io/radityaharya/lockplate:0.2.0 cat /usr/share/licenses/lockplate/NOTICE
```

The running app shows its own version in the account menu (bottom-left avatar → **Lockplate vX.Y.Z**),
which is the fastest way to confirm what a user is actually seeing.

---

## Hotfixes

A hotfix is a normal patch release from `main`:

```bash
git switch main && git pull
# apply the fix + changelog bullet under "### Fixed", open a PR, merge
bun run release patch
```

There are no long-lived release branches. If `main` contains unrelated unreleased work, revert or
feature-flag it, release, then re-land — or cut the hotfix from a temporary branch with
`bun run release patch --allow-branch hotfix/x`. That last option still requires the tagged commit to
be on `main` for the release workflow to accept it, so merge the branch back first.

## Fixing a bad release

- **Wrong notes / missing notes:** edit the GitHub Release. If the changelog is wrong, fix it in a PR
  and use `gh release edit vX.Y.Z --notes-file <file>`; never rewrite a tag under someone's feet.
- **Broken image:** publish a new patch release. Delete the GHCR tag only if it must not be pulled
  (`gh api -X DELETE /user/packages/container/lockplate/versions/<id>`); the release notes stay up so
  people can see what happened.
- **Wrong version in `package.json`:** the release workflow already refuses this. If a bad _release_
  exists, fix or delete it (`gh release delete vX.Y.Z --yes`) and publish a new patch version. Tags
  are immutable — never move `vX.Y.Z` to a different commit.

---

## Troubleshooting

| Symptom                                                           | Cause / fix                                                                                                        |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `Tag vX.Y.Z already exists`                                       | Bump the version; tags are immutable. Delete a local-only tag with `git tag -d vX.Y.Z`.                            |
| `HEAD is not in sync with origin/main`                            | `git pull --rebase`, then re-run.                                                                                  |
| `CHANGELOG.md "## [Unreleased]" has no bullet entries`            | Document the release. The changelog is the release notes.                                                          |
| `CI is red on <sha>` / `Timed out ... waiting for CI`             | Let the required checks finish (or fix them) on `main`, then re-run. `--skip-ci-check` is only for offline drills. |
| Release workflow says `package.json is at ... but the tag is ...` | The tag was created by hand; delete it and use `bun run release`.                                                  |
| `verify` job fails on the tag                                     | Fix on `main`, delete the tag and the draft release, re-release with a new patch version.                          |
| GHCR package is private                                           | GitHub → Packages → lockplate → Package settings → Change visibility → Public.                                     |
