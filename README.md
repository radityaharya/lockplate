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
# 1. Start local OpenBao + PostgreSQL
bun run bao:up

# 2. Seed sample KV v2 apps, versions, custom_metadata, Transit, PKI, Database & ACL policies
bun run bao:seed

# 3. Install & run the UI
bun install
bun run dev
```

Open `http://localhost:5173` and sign in with `dev-root-token` (or the `developer-standard` token printed by `bun run bao:seed`).

## Production Architecture

Serve the static `dist/` bundle via Nginx or Caddy (`docker/nginx.conf`, `docker/Caddyfile`, `Dockerfile`) with `/v1/*` proxied directly to upstream OpenBao and `/legacy-ui/*` routed to OpenBao's native `/ui/*` admin escape hatch.

## Verification

```bash
bun run verify
```
