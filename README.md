# OpenBao Studio (`openbao-ui`)

A dark-first, Phase.dev / Infisical-inspired secrets control plane for **stock upstream OpenBao** — zero Go fork required.

## Stack

- **Runtime & Toolchain**: Bun 1.4.5 (`bun test`, `bun check`, `bun fmt`, `bun i`, `oxlint`)
- **Build**: Vite 8 (Rolldown) + React 19 + TypeScript (strict)
- **Styling & UI**: Tailwind CSS v4 + shadcn/ui on Base UI (`@base-ui/react`) + Lucide + Sonner
- **Validation**: Zod v4 across all OpenBao REST API responses, forms, metadata, and URL search params
- **TanStack Suite**: Router (file-based), Query v5, Table v9, Virtual, Form v1, Hotkeys, Pacer, Devtools

## Quick Start

```bash
bun install
bun dev
```

`bun dev` starts OpenBao + PostgreSQL in Docker (waits for healthchecks), seeds demo data
when the vault is empty (apps, versions, metadata, Transit, PKI, Database, ACL policies), then runs Vite.
Open `http://localhost:5173` and sign in with `dev-root-token`.

| Command               | What it does                                                       |
| --------------------- | ------------------------------------------------------------------ |
| `bun dev --seed`      | Force a re-seed even if data exists                                |
| `bun dev --no-seed`   | Start the stack without seeding                                    |
| `bun dev --no-docker` | Skip Docker; use your own OpenBao (`OPENBAO_URL`, `OPENBAO_TOKEN`) |
| `bun dev --port 5174` | Extra args go straight to Vite                                     |
| `bun run dev:web`     | Vite only                                                          |
| `bun run bao:down`    | Stop the stack and wipe its data                                   |

The dev OpenBao is in-memory: `bao:down` (or recreating the container) clears it, and the next
`bun dev` seeds it again. `bun run bao:seed` prints a scoped `developer-standard` token if you
want to test non-root permissions.

## Production Architecture

Serve the static `dist/` bundle via Nginx or Caddy (`docker/nginx.conf`, `docker/Caddyfile`, `Dockerfile`) with `/v1/*` proxied directly to upstream OpenBao and `/legacy-ui/*` routed to OpenBao's native `/ui/*` admin escape hatch.

## Verification

```bash
bun run verify
```
