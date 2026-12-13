# Security Policy

## Reporting a Vulnerability

Please report security vulnerabilities privately using [GitHub Private Vulnerability Reporting](https://github.com/radityaharya/lockplate/security/advisories/new). Do not open public issues for undisclosed security bugs.

## Security Architecture & Trust Model

Lockplate handles live credentials and has not been independently audited. Review the code and container configuration, pin a release tag or image digest, serve it only over TLS, and use least-privilege OpenBao policies.

- **No application backend or database:** Lockplate is a static React SPA. The bundled `nginx` container serves the built assets and reverse-proxies `/v1/*` directly to upstream OpenBao; tokens and secret payloads pass through that proxy, so the proxy container is part of your trusted path.
- **Session storage:** Authentication tokens are stored in browser `sessionStorage` (cleared when the tab closes), never in `localStorage` or URL query strings. As with any browser SPA, `sessionStorage` does not protect against XSS in the same origin.
- **One-time `/unwrap` links:** Wrapping tokens are passed in the URL fragment (`#token=...`) and stripped from `window.location` immediately on load so they stay out of proxy and server logs.
- **Request path logging:** Standard reverse-proxy access logs record request URLs (which contain secret mount and key paths, though not secret values or `X-Vault-Token` headers). Disable or restrict `/v1/` access logging if secret path names are sensitive in your environment.
- **Opt-in `/legacy-ui/` route:** Disabled by default (the proxy returns `404`). When enabled with `LEGACY_UI=true` it proxies OpenBao's built-in UI on the same origin as Lockplate, so any script flaw in the legacy UI could read Lockplate's `sessionStorage` token. Enable it only if you need the escape hatch.
- **Credential guessing and source-IP spoofing:** `…/auth/*/login` requests are rate-limited per client IP (`LOGIN_RATE_LIMIT`, default `30r/m`). `X-Forwarded-For` from clients is discarded; only a peer inside `TRUSTED_PROXY_CIDR` may assert a client IP.
- **Well-known credentials are development-only:** the demo seed and dev compose stack create known tokens and passwords. The seed refuses non-loopback targets, the dev stack binds to `127.0.0.1`, and the UI warns when a session uses a root or well-known token.
- **Hardened container & CSP:** Published GHCR images run non-root (`nginxinc/nginx-unprivileged`, UID `101`) with `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `frame-ancestors 'none'`, self-hosted fonts/scripts (`script-src 'self'`), SBOMs, and signed GitHub build provenance attestations. Note that `style-src` currently permits `'unsafe-inline'` for dynamic positioning/runtime styles.
- **No telemetry:** Lockplate makes zero outbound network requests to third-party domains; all requests go exclusively to `/v1/*` on the same origin.
