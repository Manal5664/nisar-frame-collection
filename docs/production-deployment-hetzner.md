# Production deployment: Hetzner Cloud + MongoDB Atlas

This deployment keeps the existing React/Vite storefront and Express API in one Node service. Express serves the built `dist/` files and `/api` from the same HTTPS origin, so the browser uses relative API URLs and the auth cookie remains first-party. MongoDB Atlas stores application records; a persistent VPS directory stores uploaded and migrated media.

No hosting account, database, domain, or secret is provisioned by this guide.

## Required accounts and credentials

- Hetzner Cloud account with billing enabled, an Ubuntu 24.04 VPS, and SSH-key access.
- Domain registrar/DNS access for the storefront hostname.
- MongoDB Atlas project and replica-set cluster; a database user with `readWrite` on the target database and the VPS public IP in the Atlas network access list.
- Authenticated SMTP relay credentials and an approved sender address.
- One existing administrator email, or an operator-chosen new admin email and password.
- A protected copy of the local MongoDB archive and the local `media/` directory during migration.

Do not put real values in the repository or deployment ZIP. Keep the production environment file root-owned with mode `0600`.

## Production settings and security

Copy [mern.env.example](../deploy/mern.env.example) to `/etc/nisars-frame/mern.env` on the host and replace every placeholder privately. The application fails fast in production if MongoDB, HTTPS origin, persistent media path, a 32-character JWT secret, or complete SMTP settings are missing.

Set:

- `NODE_ENV=production`
- `MONGO_URI` to the Atlas replica-set URI. Use the `test` database when restoring the current local archive; do not include a password in shell command arguments.
- `WEB_ORIGIN` to the exact HTTPS origin, without a path. This controls CORS and password-reset links.
- `JWT_SECRET` to a generated, stable random value. Example generation on a trusted machine: `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`. Store it only in the protected environment file.
- `MEDIA_DIRECTORY=/srv/nisars-frame/media`; this path must be on persistent host storage and writable by the service account.
- `API_PORT=4000`, `HOST=127.0.0.1`, and `TRUST_PROXY_HOPS=1`. This trusts exactly one reverse-proxy hop; do not use an unrestricted trust-proxy setting. Set the value to match the actual fixed proxy topology.
- All `SMTP_*` settings. Port 587 normally uses `SMTP_SECURE=false` (STARTTLS); use the values supplied by the email provider. Production intentionally does not write reset links to local preview files.

The Node service uses HTTP only on loopback behind Nginx TLS. Production auth cookies are `Secure`, `HttpOnly`, and `SameSite=Strict`. Keep API and storefront on the same origin. Do not expose port 4000 or MongoDB publicly. Restrict Atlas network access to the VPS's static IP; do not use `0.0.0.0/0`.

`frontend/src/api.js` uses relative `/api` requests, so no `VITE_API_URL` is needed for this single-origin layout. The service uses the Node version pinned in `.node-version`.

## Prepare the host

1. Provision an Ubuntu 24.04 VPS in a region near the Atlas cluster. Start with at least 2 vCPU and 4 GB RAM, then size from real traffic and memory monitoring.
2. Add the operator's SSH public key. Configure the host firewall to allow SSH only from trusted admin addresses where practical, plus ports 80 and 443. Do not open 4000, 50879, or MongoDB's default port.
3. Point the domain A records to the VPS static IPv4. Install Node.js 24, Nginx, Certbot, and MongoDB Database Tools. Do not install or run a second MongoDB server on the VPS.
4. Create a dedicated service user and directories:

   ```sh
   sudo useradd --system --home /srv/nisars-frame --shell /usr/sbin/nologin nisars-frame
   sudo install -d -o nisars-frame -g nisars-frame /srv/nisars-frame/app /srv/nisars-frame/media
   sudo install -d -o root -g root -m 700 /etc/nisars-frame
   ```

5. Copy/clone the source to `/srv/nisars-frame/app`, then build the SPA and remove development dependencies:

   ```sh
   cd /srv/nisars-frame/app
   npm ci --include=dev
   npm run build:web
   npm prune --omit=dev
   ```

   `mongodb-memory-server` is development-only and dynamically imported only for local development. The production process requires `MONGO_URI` and will not start the embedded database.

## Non-destructive MongoDB and media migration

Take a fresh source manifest immediately before migration; the counts previously observed are only a baseline and can change. Run the read-only verifier locally while the existing development API/MongoDB is running:

```powershell
npm run verify:database
```

The verifier prints collection and product-image counts and confirms that every database URL under `/media/` resolves to a local file. Save the output privately for comparison.

Install MongoDB Database Tools on the Windows workstation. Create a compressed archive of the existing local `test` database; this reads the existing replica set and does not stop or modify it:

```powershell
$archive = "$env:USERPROFILE\Documents\nisars-mongo-$(Get-Date -Format yyyyMMdd-HHmmss).archive.gz"
mongodump --uri "mongodb://127.0.0.1:50879/?directConnection=true" --db test --archive="$archive" --gzip
```

Keep the archive in encrypted/private storage. Transfer it to the VPS using SSH/SCP. Restore only into a new, empty Atlas database; never use `--drop`:

```sh
mongorestore \
  --uri="mongodb+srv://<cluster-host>/test?retryWrites=true&w=majority&authSource=admin" \
  --username "<atlas-database-user>" \
  --password \
  --archive="/secure/path/nisars-mongo.archive.gz" \
  --gzip \
  --nsInclude="test.*"
```

The database tool prompts for the password. Do not put credentials in the URI, command history, logs, or repository. If the destination database is not empty, stop and use a fresh database/cluster or plan an explicit merge; do not overwrite existing records.

Transfer the complete local `media/` directory (not only the current product images), because historical product URLs retain the `/media/...` prefix. For example, transfer a private archive over SCP, extract it into the initially empty `/srv/nisars-frame/media/`, and set ownership to `nisars-frame`. Keep the local database and media untouched. Do not enable customer writes until the restored record counts match the source manifest and `npm run verify:database` on the VPS reports zero missing media files.

## Configure and start the application

1. Install the protected environment file:

   ```sh
   sudo install -o root -g root -m 600 /path/to/mern.env.example /etc/nisars-frame/mern.env
   sudoedit /etc/nisars-frame/mern.env
   ```

2. Copy [nisars-mern.service.example](../deploy/nisars-mern.service.example) to `/etc/systemd/system/nisars-mern.service`. Confirm the Node executable path with `command -v node` and update `ExecStart` if needed.
3. Copy [nisars-mern-nginx.conf.example](../deploy/nisars-mern-nginx.conf.example) to Nginx's sites-available directory. Replace the hostname and certificate paths. Obtain a TLS certificate with Certbot, run `nginx -t`, then reload Nginx.
4. Enable and start the service:

   ```sh
   sudo systemctl daemon-reload
   sudo systemctl enable --now nisars-mern
   sudo systemctl status nisars-mern
   curl --fail https://store.example.com/api/health
   ```

   The health response must report `{"status":"ok","database":"connected"}`. Use `journalctl -u nisars-mern` for application logs; never log environment variables.
5. Run the database/media verifier under the same production environment, then compare its counts with the saved source manifest. Verify the site, product photos, account login, admin dashboard, and password-reset email over HTTPS.
6. Run checkout/order tests against a staging copy first. Do not create fake orders in the live customer database. Keep the original local services available until production verification and backups are complete.

## Cutover and operational requirements

- Preserve the original local PostgreSQL and MongoDB data. The migration is a copy; do not delete `server/.data`, local `media/`, or the migration archive.
- Enable Atlas automated backups and test a restore. Back up `/srv/nisars-frame/media` separately and regularly; a VPS disk is persistent storage, not a backup.
- Keep one Node instance when using local disk uploads. Multi-instance scaling requires moving uploads to shared object storage and adapting the storage layer first.
- Monitor disk usage, Atlas alerts, Nginx/systemd health, SMTP delivery, and failed checkout/order logs. Apply security updates and rotate secrets through the protected service environment.
- Rollback by stopping the Node service and restoring DNS/proxy traffic to the previous site. Leave the Atlas copy and local source intact until the owner approves a later cleanup.

## Pre-deployment verification performed in this workspace

- `npm run build:web` completed successfully, and `npm audit --omit=dev` reported zero production dependency vulnerabilities.
- `npm run test:workflows` passed locally, covering admin/customer login, password reset, product uploads, inventory, cart checkout, order tracking/processing, and fixture cleanup. This is not a production checkout test; run it against a disposable/staging database, never live customer data.
- `npm run verify:database` passed after the workflow tests against the local `test` replica set. The latest snapshot contained 16 products, 32 product images, 6 categories, 2 customers, 4 admins, 1 order, and 32 media references, with zero missing media files. Counts can change as local data changes.
- A production-mode smoke test against the local replica set passed for health and SPA routes, product/media access, admin login, secure auth-cookie settings, and the admin dashboard. It does not validate Atlas, SMTP, DNS, TLS, or production checkout.
- The local API on port 4000 and Vite frontend on port 5173 returned HTTP 200; no temporary smoke-test listener remained on port 4001.
- This preparation does not prove a real SMTP provider, Atlas credentials, DNS, TLS, or a production checkout. Those require the hosting credentials and staging environment listed above.
