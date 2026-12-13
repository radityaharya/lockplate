# Lockplate

**A multi-environment secrets console for stock upstream OpenBao.**

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/radityaharya/lockplate?display_name=tag&sort=semver)](https://github.com/radityaharya/lockplate/releases)
[![CI](https://github.com/radityaharya/lockplate/actions/workflows/ci.yml/badge.svg)](https://github.com/radityaharya/lockplate/actions/workflows/ci.yml)
[![Publish Container Image](https://github.com/radityaharya/lockplate/actions/workflows/publish.yml/badge.svg)](https://github.com/radityaharya/lockplate/actions/workflows/publish.yml)

Lockplate pairs a fast React SPA with a lightweight non-root `nginx` reverse proxy in front of **untouched upstream OpenBao** — giving teams side-by-side KV v2 environment matrices, staged CAS commits, shared secret bundles, one-time response-wrapped share links, cryptographic/dynamic engine workbenches, and ACL governance directly over `/v1/*`.

> [!NOTE]
> **Lockplate is an independent, community-built project. It is not affiliated with, endorsed by, or sponsored by OpenBao, OpenSSF, LF Projects, LLC, or The Linux Foundation.** OpenBao is a trademark of its respective owner and is used here only to describe compatibility.

![Lockplate multi-environment KV v2 secret matrix with staged inline diff and commit dock](docs/screenshots/kv-matrix.png)

---

## Architecture

No application backend, no database, and no fork of OpenBao. Lockplate ships static assets plus an `nginx` reverse proxy that forwards `/v1/*` directly to your OpenBao cluster:

```text
                        TLS (your ingress / load balancer)
                                       │
┌───────────────────────────┐          ▼          ┌──────────────────────────────────────────────┐
│ Browser                   │                     │ Trusted Internal Network                     │
│  · Lockplate static SPA   │ ─── / & /v1/* ────▶ │  ┌────────────────────┐      ┌────────────┐  │
│  · Token in sessionStorage│                     │  │ Lockplate (nginx)  │─/v1─▶│  OpenBao   │  │
└───────────────────────────┘                     │  │ non-root :8080     │      │  upstream  │  │
                                                  │  └────────────────────┘      └────────────┘  │
                                                  └──────────────────────────────────────────────┘
```

---

## Security Model

> [!WARNING]
> Lockplate handles live credentials and has **not been independently audited**. Review the source and proxy configuration, pin a release tag or image digest, serve it only over TLS, and enforce least-privilege OpenBao ACL policies.

- **Proxy is part of the trust path:** There is no application backend or database, but all `/v1/*` API traffic (including `X-Vault-Token` headers and secret payloads) passes through the bundled `nginx` reverse proxy. Run it inside your trusted network behind TLS termination.
- **Session storage:** Auth tokens live in browser `sessionStorage` (cleared when the tab closes), never `localStorage` or URL query strings. As with any browser SPA, `sessionStorage` does not protect against same-origin XSS.
- **One-time `/unwrap` links:** Response-wrapping tokens are passed in the URL fragment (`/unwrap#token=...`) and stripped from `window.location` on load so they never reach server or proxy logs.
- **Proxy logs:** Standard reverse-proxy access logs record request URLs (which include secret mount and key paths, though not secret values or headers). Restrict or disable `/v1/` access logging if path names are sensitive.
- **Opt-in `/legacy-ui/` route:** Off by default (the proxy returns `404`). With `LEGACY_UI=true` it proxies OpenBao's built-in UI on the same origin as an admin escape hatch; because it shares an origin with Lockplate, a script flaw in the legacy UI could read Lockplate's `sessionStorage` token. Leave it off unless you need it.
- **Credential guessing & spoofing:** Login endpoints (`…/auth/*/login`) are rate-limited per client IP, and a client-supplied `X-Forwarded-For` is never forwarded to OpenBao unless it comes from `TRUSTED_PROXY_CIDR`, so audit-log source IPs can't be forged.
- **Risky sessions are flagged in-app:** a banner appears when you are signed in with a root-policy token, a well-known default token (e.g. `dev-root-token`), or over plain HTTP on a non-loopback host.
- **Container hardening & CSP:** Published images run non-root (`nginxinc/nginx-unprivileged:1.27-alpine-slim`, UID `101`, port `8080`, ~23 MB) with self-hosted scripts and fonts (`script-src 'self'`, `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`). `style-src` currently permits `'unsafe-inline'` for runtime positioning styles.
- **Zero telemetry:** Lockplate makes no outbound network requests to third-party domains.

See [SECURITY.md](SECURITY.md) for vulnerability reporting and full details.

---

## Key Features

### Multi-Environment KV v2 Matrix & Shared Bundles

- Side-by-side environment editing (`development`, `staging`, `production`, or custom environments) with instant filter, sort, boolean toggles, multiline/JSON editing, and mask/reveal controls.
- **Staged diffs with atomic CAS commits:** Edit multiple keys across environments, review the full diff in the floating dock, and commit atomically with OpenBao `check-and-set` protection.
- **Shared secret bundles:** Link virtual bundles (`secret/shared/<bundle>/<env>`) to applications with inherited badges, per-app local overrides, consumer tracking, and merged CLI / Kubernetes ESO / SDK snippets.
- **Version history, health insights & `.env` I/O:** Compare any two KV v2 versions, roll back safely, detect cross-environment drift, and import/export `.env`, JSON, or shell exports.

### Cross-Environment Compare & Promote

Diff any two environments side-by-side, inspect missing or drifted keys, and stage selective promotions into the target environment for review before committing.

![Compare and promote secrets across environments](docs/screenshots/compare-promote.png)

### Access Control, ACL Policies & Identities

Inspect the active token lease, test path capabilities (`/v1/sys/capabilities-self`), author and edit HCL ACL policies with syntax highlighting, manage Identity entities/groups, and switch namespaces live (`X-Vault-Namespace`).

![Access control and HCL ACL policy editor](docs/screenshots/access-policies.png)

### One-Time Wrapped Secret Sharing

Generate single-use OpenBao response-wrapping links (`sys/wrapping/wrap`) with custom TTLs. Recipients inspect envelope metadata and unwrap the payload once in the browser at `/unwrap#token=...` without needing an OpenBao account.

![One-time secret unwrap page](docs/screenshots/unwrap.png)

### Cryptographic & Dynamic Engines

- **Transit:** Create/rotate keys and run encrypt, decrypt, sign, verify, HMAC, and rewrap operations.
- **PKI:** Browse issued certificates, issue leaf certificates from configured roles, inspect CA chains, and revoke certificates.
- **Database:** Generate dynamic PostgreSQL credentials on demand with live lease countdowns, renewal, and revocation.
- **Authentication:** Sign in with OIDC/SSO, Token, Userpass, LDAP, or AppRole.

---

## One-command production deploy

`./deploy.sh` stands up a single-host production stack: **PostgreSQL** (OpenBao's storage backend),
**OpenBao**, and **Lockplate**, with every byte of state under `./data` (gitignored).

```bash
curl -fsSL https://raw.githubusercontent.com/radityaharya/lockplate/main/install.sh | bash
```

[`install.sh`](install.sh) clones the latest release into `./lockplate` and starts `./deploy.sh`. The
setup questions are read from your terminal, so the pipe is safe. Add `-s -- --yes` after `bash` for
a prompt-free run, set `LOCKPLATE_DIR` / `LOCKPLATE_REF` to choose where and which tag, or pin the
installer itself by replacing `main` in the URL with a release tag. Prefer to read it first? It is
short, and the manual route is the same thing:

```bash
git clone https://github.com/radityaharya/lockplate.git && cd lockplate
./deploy.sh
```

It asks a few questions (port, bind address, whether you are behind a proxy, image source, legacy
UI), then:

- generates a random database password and writes the OpenBao config (PostgreSQL storage, audit log
  to container stdout, no UI unless you opted in);
- starts the stack on an internal network: only Lockplate publishes a port (loopback by default);
  PostgreSQL and OpenBao have none and no outbound access; containers are non-root-friendly,
  read-only where possible, with capabilities dropped;
- initialises OpenBao and shows the unseal keys and root token **once**;
- optionally enables KV v2 at `secret/`, creates an admin user with a revocable policy, and revokes
  the root token.

| Command              | What it does                                                                     |
| -------------------- | -------------------------------------------------------------------------------- |
| `./deploy.sh`        | Setup, or re-apply the saved settings (safe to re-run)                           |
| `./deploy.sh unseal` | Unseal OpenBao. Required after **every** restart or reboot                       |
| `./deploy.sh backup` | `pg_dump` to `data/backups/` (keep it away from the unseal keys)                 |
| `./deploy.sh status` | Container health and seal state                                                  |
| `./deploy.sh down`   | Stop the stack; data is kept                                                     |
| `./deploy.sh --yes`  | No prompts: defaults, overridable via env (`PUBLIC_PORT=9000 ./deploy.sh --yes`) |

`DATA_DIR=/srv/lockplate ./deploy.sh` moves the state elsewhere. With no admin user configured,
`--yes` leaves the root token in `data/openbao-init.txt` (0600): move it somewhere safe and delete
the file.

> [!IMPORTANT]
> OpenBao uses manual (Shamir) unsealing, so it is sealed after every restart until someone runs
> `./deploy.sh unseal`. Lockplate shows "Sealed" on the sign-in page meanwhile. Serve the published
> port over **HTTPS** (put your own reverse proxy or load balancer in front); the internal
> Lockplate ↔ OpenBao hop is plain HTTP on a private Docker network.

The stack definition is [docker/compose.prod.yml](docker/compose.prod.yml) if you want to read or
adapt it; `deploy.sh` only writes the env file and OpenBao config it consumes. To restore a backup
into a fresh database: `docker compose … exec -T postgres pg_restore -U openbao -d openbao --clean --if-exists < data/backups/<file>.dump`.

---

## Quick Start (Production, Lockplate only)

Already run OpenBao? Run just the Lockplate image against it:

Multi-arch images (`linux/amd64`, `linux/arm64`) are published to GHCR on pushes to `main` and on `v*.*.*` release tags.

> [!TIP]
> Pin a release tag (e.g. `v0.1.0`) or an immutable digest (`@sha256:...`) in production. `:latest` always points at the newest **stable release**; `:main` tracks every push to `main` and may contain unreleased work.

```bash
docker run -d \
  --name lockplate \
  -p 8080:8080 \
  --read-only --tmpfs /tmp:mode=1777 --tmpfs /etc/nginx/conf.d:mode=1777 \
  --cap-drop ALL --security-opt no-new-privileges \
  -e OPENBAO_UPSTREAM=http://openbao:8200 \
  ghcr.io/radityaharya/lockplate:latest
```

The `--read-only` / `--cap-drop` flags are optional but supported: the runtime only writes to `/tmp`
and the rendered `/etc/nginx/conf.d`.

| Environment Variable | Default               | Purpose                                                                                 |
| -------------------- | --------------------- | --------------------------------------------------------------------------------------- |
| `OPENBAO_UPSTREAM`   | `http://openbao:8200` | Upstream OpenBao base URL proxied at `/v1/*` (supports HTTPS with SNI)                  |
| `NGINX_RESOLVER`     | `127.0.0.11`          | DNS resolver for dynamic upstream lookup (Docker/Swarm default `127.0.0.11`)            |
| `LEGACY_UI`          | `false`               | `true` exposes OpenBao's built-in UI at `/legacy-ui/` (same origin; see Security Model) |
| `LOGIN_RATE_LIMIT`   | `30r/m`               | Login attempts per client IP before `429` (burst of 10 allowed)                         |
| `TRUSTED_PROXY_CIDR` | `127.0.0.1`           | CIDR of the load balancer whose `X-Forwarded-For` is trusted for client IPs             |

- **Docker Swarm:** Ready-to-deploy stack file in [docker/docker-stack.yml](docker/docker-stack.yml) (2 replicas, `start-first` rolling updates, `64M` memory cap, `/healthz` healthcheck).
- **Custom Reverse Proxy:** Serve the compiled `dist/` bundle directly with [docker/nginx.conf](docker/nginx.conf) or [docker/Caddyfile](docker/Caddyfile).

### Production hardening checklist

- **Never run `-dev` mode.** [docker/docker-compose.yml](docker/docker-compose.yml) is a development
  fixture (in-memory storage, auto-unseal, the well-known token `dev-root-token`, a known Postgres
  password). Use a real OpenBao: TLS listener, persistent storage (e.g. Raft), an enabled audit
  device, and a documented unseal/auto-unseal setup.
- **Retire the root token.** Use the initial root token only to bootstrap, create scoped policies and
  identities, then revoke it (`bao token revoke -self`). Lockplate warns while you are signed in with one.
- **Never run the demo seed against a real cluster.** `docker/seed.ts` creates well-known users
  (`admin` / `openbao-admin`, `engineer` / `openbao-dev`) and refuses non-loopback targets.
- **Terminate TLS in front of Lockplate** and forward `X-Forwarded-Proto: https` (enables HSTS).
  Set `TRUSTED_PROXY_CIDR` to your load balancer so rate limits and audit logs see real client IPs.
- **Keep `LEGACY_UI` off** unless you need the escape hatch.
- **Pin the image** to an exact tag or digest, run it read-only with capabilities dropped (see the
  `docker run` example and [docker/docker-stack.yml](docker/docker-stack.yml)), and keep OpenBao
  reachable only from the proxy's network.

### Verify Image Provenance

Published images include SPDX SBOMs and signed GitHub build provenance attestations:

```bash
gh attestation verify oci://ghcr.io/radityaharya/lockplate:latest \
  --owner radityaharya
```

License and third-party notices are shipped inside the container at `/usr/share/licenses/lockplate/` and served at `/THIRD_PARTY_NOTICES.txt`.

---

## Theming

The UI is styled entirely through CSS custom properties in [src/index.css](src/index.css). The image
ships an empty [`theme.css`](public/theme.css) that is linked next to the app stylesheet, so a
deployment can override any token without rebuilding the SPA or keeping state anywhere:

```bash
docker run -d \
  --name lockplate \
  -p 8080:8080 \
  -e OPENBAO_UPSTREAM=http://openbao:8200 \
  -v "$PWD/theme.css:/usr/share/nginx/html/theme.css:ro" \
  ghcr.io/radityaharya/lockplate:latest
```

```css
/* theme.css — only the tokens you set change; the rest stay stock. */
html:root {
  --brand-accent: oklch(0.72 0.16 250);
  --brand-accent-soft: oklch(0.72 0.16 250 / 0.12);
  --brand-accent-fg: oklch(0.18 0.04 250);
  --font-sans: 'Inter', ui-sans-serif, system-ui, sans-serif;
}

html.light {
  --brand-accent: oklch(0.55 0.16 250);
  --brand-accent-soft: oklch(0.55 0.16 250 / 0.1);
}
```

- `html:root` / `html.light` outrank the built-in `:root, .dark` and `.light` blocks, so the override
  wins no matter what order the browser loads the files in.
- Fonts and images resolve from the same origin; drop them next to `theme.css` and reference them by
  path (the CSP allows `font-src 'self'` and `img-src 'self'`).
- Docker Swarm: create a [config](https://docs.docker.com/engine/swarm/configs/) and mount it at
  `/usr/share/nginx/html/theme.css`; the commented block in [docker/docker-stack.yml](docker/docker-stack.yml)
  shows the wiring.
- The light/dark toggle keeps working; a custom theme only decides what each mode looks like.

---

## Releases

Every release is a git tag, a documented [GitHub Release](https://github.com/radityaharya/lockplate/releases), a [CHANGELOG.md](CHANGELOG.md) entry, and the container image built from the same commit. Versioning follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html); the release runbook (and what a release promises) lives in [docs/RELEASING.md](docs/RELEASING.md).

| Channel     | Image tag     | Notes                                                              |
| ----------- | ------------- | ------------------------------------------------------------------ |
| Stable      | `X.Y.Z`       | Recommended for production. Also moves `X.Y`, `X`, and `latest`.   |
| Pre-release | `X.Y.Z-rc.N`  | Published as a GitHub pre-release; never receives `latest`.        |
| Edge        | `main`        | Tip of `main`, built on every push, may be unreleased or unstable. |
| Immutable   | `sha-<short>` | Exact commit, useful for bisecting and support.                    |

The running app reports its own version in the account menu (bottom-left avatar → **Lockplate vX.Y.Z**), which is the quickest way to confirm what a deployment is running. Release tags are protected by a ruleset, and the `Release` workflow refuses tags whose `package.json` version or changelog section do not match.

---

## OpenBao Compatibility

| OpenBao |      KV v2       |     Transit      |       PKI        |     Database     | Auth (`token`, `userpass`, `oidc`, `ldap`, `approle`) |
| ------- | :--------------: | :--------------: | :--------------: | :--------------: | :---------------------------------------------------: |
| `2.7.x` | Tested (`2.7.3`) | Tested (`2.7.3`) | Tested (`2.7.3`) | Tested (`2.7.3`) |                   Tested (`2.7.3`)                    |

Compatibility is verified locally against pinned `ghcr.io/openbao/openbao:2.7.3` via [src/lib/openbao/client.integration.test.ts](src/lib/openbao/client.integration.test.ts) (API integration) and Playwright E2E tests. GitHub Actions runs typechecking, linting, formatting, unit tests, and production builds on every push and pull request, the browser E2E suite against the built nginx container, and a scheduled `2.2` / `2.5` / `latest` API compatibility matrix.

---

## Local Development

Requires [Bun](https://bun.sh) and Docker (optional if bringing your own OpenBao instance).

```bash
bun install
bun dev
```

`bun dev` starts OpenBao `2.7.3` + PostgreSQL 17 in Docker, seeds realistic demo apps, shared bundles, policies, Transit keys, PKI roles, and Database roles when OpenBao is empty, and launches Vite at `http://localhost:5173`. Sign in with `dev-root-token` (or userpass `admin` / `openbao-admin`, `engineer` / `openbao-dev`). These credentials are well known, so the dev stack only listens on `127.0.0.1` and the seed refuses non-local targets.

| Command                    | What it does                                                                           |
| -------------------------- | -------------------------------------------------------------------------------------- |
| `bun dev`                  | Start Docker OpenBao + PostgreSQL, seed if empty, start Vite                           |
| `bun dev --seed`           | Force a re-seed even if data exists                                                    |
| `bun dev --no-docker`      | Skip Docker; point at your own OpenBao (`OPENBAO_URL`, `OPENBAO_TOKEN`)                |
| `bun run bao:down`         | Stop local Docker stack and wipe its volumes                                           |
| `bun run verify`           | Run route gen, TypeScript check, `oxlint`, format check, tests, and build              |
| `bun run test:unit`        | Run fast offline unit tests                                                            |
| `bun run test:integration` | Run live OpenBao + PostgreSQL API integration tests                                    |
| `bun run test:e2e`         | Run Playwright real-browser E2E suite (set `E2E_BASE_URL` for Docker)                  |
| `bun run release patch`    | Document, verify, tag, and push a release (see [docs/RELEASING.md](docs/RELEASING.md)) |

### Tech Stack

- **Toolchain:** Bun (`bun test`, `bun check`, `bun fmt`, `oxlint`)
- **Frontend:** Vite 8 + React 19 + TypeScript (strict) + Tailwind CSS v4 + Base UI
- **Data & Routing:** TanStack Router, Query, Table, Virtual, Form, Hotkeys, Pacer + Zod v4

---

## Contributing

Read [AGENTS.md](AGENTS.md) for the repo map, house rules, and the release policy before opening a
PR. In short: `bun run verify` must pass, user-visible changes need a [CHANGELOG.md](CHANGELOG.md)
bullet, and releases are cut only through [docs/RELEASING.md](docs/RELEASING.md) once the required
checks are green on the tagged commit.

---

## License

Licensed under the [Apache License, Version 2.0](LICENSE). See [NOTICE](NOTICE) for project attribution and [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) for bundled library and font licenses (including SIL Open Font License 1.1 for IBM Plex Sans and JetBrains Mono).
