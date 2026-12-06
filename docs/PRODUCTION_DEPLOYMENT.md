# Production deployment guide

This project remains Django + PostgreSQL. The Windows `START_WEBSITE.bat` / `runserver` workflow is for local development only; Django explicitly says to use a production WSGI/ASGI server and run `check --deploy` before launch ([Django deployment checklist](https://docs.djangoproject.com/en/5.2/howto/deployment/checklist/)).

## Before provisioning a host

The owner must supply and verify the custom domain, DNS provider, a Linux host, SMTP credentials if password-reset email is needed, and the production PostgreSQL endpoint/credentials. No public deployment or paid service was provisioned by this work. Keep the database on a private network and use the least-privileged application role. Do not open PostgreSQL to the public internet.

## Initial staging size

The local Windows run produced 4.4-second mean and 7.1-second P95 responses at 100 browse users, with system CPU already averaging 91% and about 1 GB free RAM. That host is noisy and used SQLite for the isolated load test, so it cannot establish production capacity. As a provisional staging floor, use a 4-vCPU/8-GiB application host and a separate PostgreSQL service with at least 2 vCPU/4 GiB; keep 2 GiB free for test headroom. Measure the actual PostgreSQL-backed staging deployment before deciding production worker counts or increasing traffic. These are starting resources for a repeatable benchmark, not a supported-customer estimate.

## Host and domain setup

1. Choose a Linux VM/container host whose region and privacy terms suit the business. Use a separate managed PostgreSQL instance or a private PostgreSQL service, automated encrypted snapshots, and persistent media storage. Set DNS `A`/`AAAA` for the apex to the host and a `CNAME` for `www` to the chosen canonical hostname. Confirm propagation before enabling redirects.
2. Install Python 3.11 or newer (Pillow 13 requires it), a supported Django 5.2 patch release, PostgreSQL client libraries, nginx, and the project requirements in a virtual environment. Deploy source to `/srv/nisars-frame/app`; run the service as a dedicated non-root user.
3. Copy `.env.example` to a secret-managed file such as `/etc/nisars-frame/production.env`, set `DJANGO_SETTINGS_MODULE=config.settings_production`, replace every domain placeholder, set `DEBUG=False`, use a fresh unique 50+ character `SECRET_KEY`, and provide the PostgreSQL application credentials. Restrict the environment file to the service account. Configure `CSRF_TRUSTED_ORIGINS` for both HTTPS hostnames.
4. Initially keep `SEARCH_INDEXING_ENABLED=False`. Set `TRUST_PROXY_SSL_HEADER=True` only when nginx is the direct trusted proxy and passes `X-Forwarded-Proto`. The example proxy overwrites `X-Real-IP`; only set `RATE_LIMIT_TRUST_PROXY_IP=True` behind a proxy that does the same. Leave HSTS at zero until HTTPS is verified on every hostname; then roll out a short duration (for example, one hour), then one day, then longer. Enable `includeSubDomains` or preload only after every subdomain is permanently HTTPS.
5. Set `MEDIA_ROOT` to a persistent volume mounted read/write by the app user. Copy the existing `media/` tree while preserving paths and permissions. Set `STATIC_ROOT` to a separate deploy directory served read-only by nginx. Never put media or environment files in the source release.
6. Configure the TLS certificate with the host's certificate tool, replace the placeholders in `deploy/nginx.conf.example`, validate with `nginx -t`, and enable the site. The example redirects `www` to the apex. It also rate-limits login, registration and checkout and logs paths without query strings.
7. Use `deploy/nisars-frame.service.example` as a starting point. Set the worker count only after staging measurements. Start/restart with `systemctl`, not Django's development server. Keep nginx access logs and application logs private and rotated.

## Release and rollback

Before each release, create a PostgreSQL custom dump and media archive with `scripts/backup_postgres.ps1` on Windows or `scripts/backup_postgres.sh` on Linux. Verify both files and copy them to encrypted off-host storage. Deploy the release, collect static assets, run `python manage.py check --deploy --settings=config.settings_production`, run `python manage.py migrate --plan`, back up, then apply migrations and restart. Monitor `/healthz/`, 5xx logs, database connections, disk and backup completion. For rollback, switch the service symlink to the prior code and restart; do not reverse schema migrations automatically. Restore database/media only into a new disposable environment first, compare, and plan a forward repair or controlled recovery window.

## Static, media, email and search

Run `python manage.py collectstatic --noinput` during each release. Nginx serves fingerprinted static files from `STATIC_ROOT`; public catalog media is served from persistent `MEDIA_ROOT`. Configure a CDN only if useful and keep private responses out of shared caches. Original uploads remain stored; no image derivatives have been generated yet. Configure SMTP before advertising password reset. Once DNS/TLS, canonical redirects and storefront metadata are verified, set `PUBLIC_SITE_URL=https://<canonical-domain>` and `SEARCH_INDEXING_ENABLED=True`, then submit `/sitemap.xml` in Google Search Console and complete its domain ownership verification.

## Windows local workflow

Use `START_WEBSITE.bat` with the local `.env` and PostgreSQL service. It is a development server and is not suitable for public traffic. Run the tests and local deployment checks before packaging a release. Keep `.env`, backups, database exports and uploaded customer data outside the source ZIP.
