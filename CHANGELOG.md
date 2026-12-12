# Changelog

All notable changes to Lockplate are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). The release process itself is
documented in [docs/RELEASING.md](docs/RELEASING.md).

## [Unreleased]

## [0.2.0] - 2026-12-12

### Added

- **Deployment theming.** The image links an empty `/theme.css` alongside the app stylesheet, so an
  operator can white-label colours, fonts, and radii with a single read-only mount
  (`-v ./theme.css:/usr/share/nginx/html/theme.css:ro`) — no rebuild, no backend, no state. Token
  reference and examples in [public/theme.css](public/theme.css) and the README.

## [0.1.1] - 2026-12-12

### Changed

- Container base image updated from `nginx:1.27-alpine-slim` to `nginx:1.31-alpine-slim`; the
  runtime is still unprivileged (UID `101`) on port `8080`.
- GitHub Actions bumped to their current majors (checkout v7, cache v6, setup-buildx v4,
  build-push v7, login v4, metadata v6, upload-artifact v7, attest-build-provenance v4).

## [0.1.0] - 2026-12-12

First public release. Lockplate is an independent, dark-mode control plane for OpenBao: a static
SPA that talks to `/v1/*` through the `X-Vault-Token` header, served by a thin non-root nginx proxy
so stock upstream OpenBao stays untouched.

### Added

- **Multi-environment KV v2 matrix** — side-by-side `Development` / `Staging` / `Production`
  spreadsheets with masking, reveal-on-hover, inline editing, filtering, sorting, key pinning, and
  a staged-changes dock that commits atomically with per-environment CAS.
- **Shared secret bundles** — inherit a `shared/<bundle>/<env>` layer into any app, override single
  keys locally, revert to shared, and see which apps consume each bundle.
- **Cross-environment compare & promote** — diff two environments and promote missing or changed
  keys with a single review step.
- **Version history, diff, and rollback** for every KV v2 path, plus custom metadata editing.
- **One-time secret sharing** — create `/unwrap#token=...` links that resolve in the browser via
  response wrapping and are consumed on first read.
- **Access & policy management** — token inspection and renewal, capabilities tester, ACL policy
  CRUD, identities, auth methods, and mounts.
- **Secrets engine consoles** — Transit (encrypt, decrypt, HMAC, sign, verify, rewrap, rotate), PKI
  (issue, inspect, revoke, CA and CRL visibility), and Database (dynamic PostgreSQL credentials with
  lease renew and revoke).
- **Authentication** — token, userpass, LDAP, AppRole, and OIDC, with namespace switching and
  short-lived in-memory sessions.
- **`.env` workflows** — import/export, parser/serializer, variable expansion, and health insights
  for weak, duplicated, or drifting values.
- **Command palette** (`⌘K` / `Ctrl+K`), keyboard shortcuts, and dark/light themes.
- **Version surface** — the running UI version is shown in the account menu.

### Changed

- Container runtime is `nginxinc/nginx-unprivileged` on port `8080` (UID `101`), 22.7 MB image,
  runtime `OPENBAO_UPSTREAM` plus `NGINX_RESOLVER` for Compose/Swarm DNS, and `/healthz`.
- Multi-arch (`linux/amd64`, `linux/arm64`) GHCR images with SPDX SBOMs and signed build provenance
  attestations; zero-QEMU builds via a Bun build stage on `$BUILDPLATFORM`.
- Docker Swarm stack template with `start-first` rolling updates and rollback.

### Fixed

- Signing out froze the app with `Maximum update depth exceeded`.
- Bottom-right toasts covered the staged-changes `Commit` button.

### Security

- Public repository hardened with secret scanning, push protection, private vulnerability
  reporting, read-only default workflow token, SHA-pinned Actions, and branch/tag rulesets.

### Testing

- Offline unit tests, live OpenBao + PostgreSQL API integration tests, Playwright browser E2E tests
  (also run against the production nginx container), and an OpenBao `2.2` / `2.5` / `latest`
  compatibility matrix on a weekly schedule.

[Unreleased]: https://github.com/radityaharya/lockplate/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/radityaharya/lockplate/releases/tag/v0.2.0
[0.1.1]: https://github.com/radityaharya/lockplate/releases/tag/v0.1.1
[0.1.0]: https://github.com/radityaharya/lockplate/releases/tag/v0.1.0
