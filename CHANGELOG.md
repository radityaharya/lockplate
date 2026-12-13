# Changelog

All notable changes to Lockplate are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). The release process itself is
documented in [docs/RELEASING.md](docs/RELEASING.md).

## [Unreleased]

### Added

- **One-line install.** `curl -fsSL https://raw.githubusercontent.com/radityaharya/lockplate/main/install.sh | bash`
  clones the latest release and runs the interactive `./deploy.sh` (questions are read from the
  terminal, so piping is safe). `--yes`, `LOCKPLATE_DIR`, and `LOCKPLATE_REF` are supported; see the
  README section "One-command production deploy".

## [0.3.0] - 2026-12-13

### Security

- **The OpenBao legacy UI (`/legacy-ui/`) is now opt-in.** It shares an origin with Lockplate's
  session token, so it is off by default: the proxy returns `404` and the "legacy UI" links are
  hidden. Set `LEGACY_UI=true` on the container to turn it back on.
- **Login brute-force throttling.** The proxy rate-limits `POST`/`PUT` to `…/auth/*/login` per client
  IP (default `30r/m`, burst 10, then `429`). Tune it with `LOGIN_RATE_LIMIT`; other API traffic is
  never throttled.
- **Spoof-proof client IPs.** The proxy no longer forwards a client-supplied `X-Forwarded-For` to
  OpenBao, so audit-log source addresses can't be forged. Set `TRUSTED_PROXY_CIDR` to your load
  balancer's CIDR to keep seeing real client IPs behind it.
- **More security headers:** `Permissions-Policy`, `Cross-Origin-Opener-Policy`,
  `Cross-Origin-Resource-Policy`, and `Strict-Transport-Security` (only when
  `X-Forwarded-Proto: https`), plus a 4 MB request-body cap. `docker/Caddyfile` has the same set.
- **In-app warnings** when you are signed in with a root-policy token, with a well-known default
  token such as `dev-root-token`, or over plain HTTP on a non-loopback host. Dismissible per tab.
- **The demo seed refuses non-local targets.** `docker/seed.ts` (and so `bun run bao:seed`) now
  exits unless `OPENBAO_URL` is loopback, because it creates well-known credentials. Override with
  `LOCKPLATE_ALLOW_REMOTE_SEED=1` for a throwaway instance only.
- The dev `docker/docker-compose.yml` binds OpenBao (`8200`) and Postgres (`5439`) to `127.0.0.1`
  and is labelled development-only. `docker/docker-stack.yml` now runs the container read-only
  with all capabilities dropped and pins the `0.3` release line instead of `:latest`.

### Added

- **`./deploy.sh`: interactive single-host production deploy.** One script prepares a PostgreSQL-backed
  OpenBao and Lockplate with all state in a gitignored `./data`, on an internal Docker network where
  only Lockplate publishes a port. It initialises OpenBao (showing the unseal keys once), can create
  an admin user and revoke the root token, and ships `unseal`, `backup`, `status`, and `down`
  subcommands. OpenBao must be unsealed after every restart (`./deploy.sh unseal`). See the README
  section "One-command production deploy" and `docker/compose.prod.yml`.
- `/runtime-config.json`, rendered by the proxy from environment variables, tells the SPA which
  optional deployment features are enabled (currently `legacyUi`). It defaults to everything off.

### Upgrade notes

- If you use the legacy UI, set `LEGACY_UI=true`; it is disabled by default from this release.
- If Lockplate sits behind a load balancer, every user now shares one login-rate bucket unless you
  set `TRUSTED_PROXY_CIDR` to the balancer's CIDR (or raise `LOGIN_RATE_LIMIT`).
- If you mount your own nginx config instead of using the image's, port the `/runtime-config.json`
  location (the legacy UI link stays hidden without it) and the `X-Forwarded-For` change.
- The Swarm stack file now needs the two `tmpfs` volumes shown in it (`/tmp`,
  `/etc/nginx/conf.d`) because the root filesystem is read-only.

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

[Unreleased]: https://github.com/radityaharya/lockplate/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/radityaharya/lockplate/releases/tag/v0.3.0
[0.2.0]: https://github.com/radityaharya/lockplate/releases/tag/v0.2.0
[0.1.1]: https://github.com/radityaharya/lockplate/releases/tag/v0.1.1
[0.1.0]: https://github.com/radityaharya/lockplate/releases/tag/v0.1.0
