# Security review snapshot

## Verification (2026-11-27)

- `manage.py check` and `makemigrations --check --dry-run` passed against the configured PostgreSQL database. The complete 38-test suite passed on a fresh temporary SQLite database. Running the test suite against PostgreSQL was blocked because the application role cannot create a disposable test database.
- `check --deploy` with production settings and non-secret staging placeholders exited successfully with two deliberate HSTS warnings: include-subdomains and preload remain disabled until the real hostnames and all subdomains have verified HTTPS.
- `pip-audit -r requirements.txt` and `npm audit` previously reported no known vulnerabilities in the locked project dependencies at the time of the audit.
- The source ZIP was checked to exclude `.env`, pgAdmin connection settings, SQLite databases, PostgreSQL dumps and customer-data exports.

## Controls implemented

- Production settings are separate, require PostgreSQL, explicit hosts, HTTPS origins, a long secret, and an HTTPS canonical URL. Secure session/CSRF cookies, no-sniff, frame denial, connection timeouts, persistent PostgreSQL connections, conservative HSTS rollout and a CSP report-only header are configured.
- Sensitive POST routes have per-host application rate limits; nginx examples also limit login, registration and checkout. Configure equivalent limits at any CDN/load balancer. The local file cache is single-host only.
- Checkout recalculates prices from locked database rows, locks products in primary-key order, validates stock and quantity, creates order/items/history and decrements inventory in one transaction. A unique checkout token prevents repeated submissions. Order success now checks account ownership or the guest checkout session.
- Django templates retain autoescaping; mutations use POST/CSRF. Product image signatures and decodable content are validated by Pillow, with JPEG/PNG/WebP, 10 MB per file, 50 MB per request, 20 images per request and a 40 MP pixel limit.
- Pillow is constrained to the patched 13.x line. The initial feed audit found advisories against 12.3.0; the project's 13.0.0 release notes list the security fixes, so the lower bound was raised before release.
- Health checks return generic status only. Local and unconfigured environments emit noindex and disallow crawling. Password reset and production SMTP remain environment-configured.
- The storefront now uses locally built Tailwind CSS and a locally vendored Alpine runtime instead of development CDN scripts. The CSP stays report-only because Alpine uses inline expressions; review production reports and tighten the policy before enabling enforcement.
- Nginx logs omit query strings to avoid recording contact/order-tracking parameters. No customer database dump or `.env` is included in the source archive.

## Still required before public launch

- Replace the example domain, set secrets via a secret manager, configure SMTP, DNS, TLS, firewalling and private PostgreSQL access.
- The app cache/rate counter is file-based on one host. Use a shared authenticated cache or enforce rate limits at the edge before horizontal scaling.
- Dependency audit results depend on a fresh vulnerability feed; run `pip-audit -r requirements.txt` in CI/release. Existing media originals are preserved; responsive image derivatives have not been generated.
- HSTS is intentionally off by default until the actual hostnames and TLS are verified. Do not claim public readiness before the deploy check passes with the real environment.
