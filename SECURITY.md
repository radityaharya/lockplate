# Security Policy

## Reporting a Vulnerability

Please report security vulnerabilities privately using [GitHub Private Vulnerability Reporting](https://github.com/radityaharya/openbao-ui/security/advisories/new). Do not open public issues for undisclosed security bugs.

## Security Architecture

- **Zero backend:** OpenBao Studio is a static SPA that talks directly to upstream OpenBao over `/v1/*` via your reverse proxy.
- **Session storage:** Authentication tokens are kept in browser `sessionStorage` (cleared when the tab closes), never `localStorage` or URL query strings. One-time `/unwrap` links pass wrapping tokens only in the URL fragment (`#token=...`) so they stay out of proxy and server logs.
- **Hardened container:** Published GHCR images run non-root (`nginxinc/nginx-unprivileged`, UID 101) with strict CSP headers (`default-src 'self'`, `frame-ancestors 'none'`), SBOMs, and signed GitHub build provenance attestations.
