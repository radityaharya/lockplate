# OpenBao Studio

A fast, zero-fork web UI for **stock upstream OpenBao** — multi-environment KV v2 secret matrices, shared secret bundles, one-time wrapped secret sharing, Transit, PKI, dynamic Database credentials, and ACL / Identity management directly over `/v1/*`.

## Features

- **Multi-Environment KV v2 Matrix:** Side-by-side environment editing, inline staged diffs with atomic CAS commits, version history & rollback, cross-environment compare/promote, health insights, and full `.env` / JSON / shell import & export.
- **Shared Secret Bundles:** Virtual multi-path inheritance (`secret/shared/<bundle>/<env>`) with per-app local overrides, consumer tracking, optional materialized copies, and merged CLI / K8s ESO / SDK snippets.
- **One-Time Secret Sharing:** Create single-use OpenBao response-wrapping links unwrapped directly in the browser at `/unwrap#token=...` (keeping the token out of server logs).
- **Cryptographic & Dynamic Engines:** Transit encrypt/decrypt/sign/verify/HMAC/rewrap, PKI leaf issuance & revocation, and dynamic PostgreSQL credentials with live lease renewal and revocation.
- **Authentication & Governance:** OIDC/SSO, Token, Userpass, LDAP, and AppRole login, live namespace switching, path capabilities testing, ACL policy editor, and Identity entities/groups.

## Stack

- **Runtime & Toolchain:** Bun (`bun test`, `bun check`, `bun fmt`, `oxlint`)
- **Frontend:** Vite 8 + React 19 + TypeScript (strict) + Tailwind CSS v4 + Base UI
- **Data & Routing:** TanStack Router, Query, Table, Virtual, Form, Hotkeys, Pacer + Zod v4

## Quick Start

```bash
bun install
bun dev
```

`bun dev` starts OpenBao + PostgreSQL in Docker, seeds demo data when the vault is empty, and starts Vite at `http://localhost:5173`. Sign in with `dev-root-token` (or userpass `admin` / `openbao-admin`, `engineer` / `openbao-dev`).

| Command               | What it does                                                       |
| --------------------- | ------------------------------------------------------------------ |
| `bun dev --seed`      | Force a re-seed even if data exists                                |
| `bun dev --no-seed`   | Start the stack without seeding                                    |
| `bun dev --no-docker` | Skip Docker; use your own OpenBao (`OPENBAO_URL`, `OPENBAO_TOKEN`) |
| `bun dev --port 5174` | Extra args go straight to Vite                                     |
| `bun run dev:web`     | Vite only                                                          |
| `bun run bao:down`    | Stop the stack and wipe its data                                   |

## Production Deployment

Prebuilt multi-arch images (`linux/amd64`, `linux/arm64`) are published to GHCR on every push to `main` and `v*.*.*` tag:

```bash
docker run -d \
  -p 8080:8080 \
  -e OPENBAO_UPSTREAM=http://openbao:8200 \
  ghcr.io/radityaharya/openbao-ui:latest
```

The container runs non-root (`nginxinc/nginx-unprivileged`, UID 101) on port `8080` with dynamic DNS resolution (`NGINX_RESOLVER`, defaulting to Docker's `127.0.0.11`). For Docker Swarm, see [docker/docker-stack.yml](docker/docker-stack.yml). You can also serve `dist/` directly via Nginx or Caddy (`docker/nginx.conf`, `docker/Caddyfile`, `Dockerfile`).

## Verification

```bash
bun run verify
```
