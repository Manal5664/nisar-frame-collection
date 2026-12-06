# Hostinger Node.js release: product uploads and persistent images

The Node app writes new uploads to `MEDIA_DIRECTORY/mern-uploads` and serves them at `/media/mern-uploads/<filename>`. Existing database image URLs such as `/media/products/<filename>` are unchanged; their files must exist under `MEDIA_DIRECTORY/products/`. Never point `MEDIA_DIRECTORY` at the temporary release directory.

## Hostinger environment

In the Hostinger Node.js app environment settings, retain the existing production MongoDB URI, JWT secret, and SMTP settings. Set or confirm:

```text
NODE_ENV=production
WEB_ORIGIN=https://nisarframecollection.com
MEDIA_DIRECTORY=/home/u715533195/domains/nisarframecollection.com/nisarframe_media
TRUST_PROXY_HOPS=1
```

`TRUST_PROXY_HOPS=1` trusts one reverse proxy hop rather than every forwarded address. Change it only if Hostinger confirms a different fixed proxy topology. The persistent media directory must be readable and writable by the Node app user.

Keep `https://nisarframecollection.com` as the canonical `WEB_ORIGIN`. The API accepts both the configured hostname and its `www` alias, so its origin checks work on either hostname. Configure a permanent `www` to apex redirect at the hosting layer as described below. The frontend builds API URLs from the current page origin, and session cookies are secure, HttpOnly, SameSite=Strict and host-only; redirecting pages before they load keeps the cart and session on the canonical hostname.

The browser builds API URLs from the current page origin and sends them to `/api`; do not configure a `VITE_API_URL` or hard-code an API hostname. `WEB_ORIGIN` is the server-side allowed origin, not a frontend API base URL.

## Non-destructive copy of existing product images

In Hostinger SSH, change directory to the directory that contains the existing relative path `hbuilds/current/nodejs/media/products/`. Then run the following Bash commands. They copy without moving or overwriting source files or existing target files, and stop if a same-named target file differs:

```bash
set -euo pipefail
SOURCE="$PWD/hbuilds/current/nodejs/media/products"
TARGET="/home/u715533195/domains/nisarframecollection.com/nisarframe_media/products"
test -d "$SOURCE"
mkdir -p "$TARGET"
cp -an "$SOURCE/." "$TARGET/"
while IFS= read -r -d '' file; do
  relative="${file#"$SOURCE"/}"
  test -f "$TARGET/$relative"
  cmp -s "$file" "$TARGET/$relative" || {
    printf 'Image differs at persistent target; no overwrite was performed: %s\n' "$relative" >&2
    exit 1
  }
done < <(find "$SOURCE" -type f -print0)
printf 'Existing product images copied and verified.\n'
```

If `test -d "$SOURCE"` fails, stop and locate the exact directory containing the given `hbuilds/current/nodejs/media/products/` path before copying. Do not guess, delete, rename, or move production files. Resolve any reported same-name conflict from a verified backup before continuing.

## One additional administrator account

The `create-admin` command is an operator-run, interactive setup tool; it does not expose a public registration route and must not be run as part of deployment or startup. To create one account, an authorized operator should:

1. Confirm the intended email with the site owner and verify that the operator is authorized to grant administrator access.
2. From a trusted terminal with the project dependencies installed, run `npm run create-admin`. Do not pass the Atlas URI, email, or password as command-line arguments or put secrets in shell history.
3. Enter the Atlas URI only at the hidden prompt. The command checks that it targets Atlas `Cluster0` and the `nisars_frame` database; it never prints the URI. If Atlas network access does not permit the operator's connection, stop and have the database owner authorize the operator's IP through the normal approved process.
4. Enter the new email and confirm the exact `CREATE <email>` prompt. The tool checks for an existing account before proceeding and again immediately before insertion; a duplicate email stops without changing that account.
5. Enter a unique password at the hidden prompt (10–128 characters). The tool hashes it with the application's bcrypt cost 12 helper, creates one active `admin` account, and verifies its role and password hash against Atlas. It also checks that all accounts present before creation remain.
6. Confirm the final `ADMIN_SETUP_RESULT` reports `role=admin`, `authentication=verified`, and the existing-account count preserved. Then sign in once through the normal admin login page and confirm access. Never share the password or terminal session output.

The tool only inserts the confirmed account. If post-insert verification fails, it reports the failure and deliberately does not delete or alter records automatically; stop and have an authorized database operator investigate before retrying. Do not run it against a local or production database except for this explicitly authorized one-account operation.

## Homepage rendering and product administration

The homepage response contains the designed storefront shell and safe JSON bootstrap data before JavaScript runs. React starts from that same settings/category/product data instead of replacing a plain SEO-only page or showing a loading placeholder. Route-specific metadata, canonical URLs, JSON-LD, product/category SEO mappings, and sitemap generation remain server-rendered.

Product creation requires only a name, category, and nonnegative selling price. Slugs and missing SKUs are generated uniquely; stock defaults to zero. Editing uses partial updates so unchanged fields and image references remain intact. Products are archived by setting `isActive` false; orders and media files are retained, and archived products are omitted from public listings and the sitemap.

Run the local checks before release:

```powershell
node --test server/scripts/security-origin.test.js
node --test server/scripts/config.test.js
node --test frontend/src/api.test.js
npm run test:seo
npm run test:seo:http
npm run test:api:product-upload
npm run build
$env:MEDIA_DIRECTORY = Join-Path $env:TEMP 'nisars-frame-workflow-media'
npm run test:workflows
Remove-Item Env:MEDIA_DIRECTORY
```

The product integration suite uses a disposable MongoDB replica set and temporary media directory. Never point it at Atlas or a production media directory.

## Release

Release archive: `deploy/nisar-frame-hostinger-final-verified.zip`. The archive root contains `server.js`, `package.json`, `package-lock.json`, `server/src/`, and the compiled `dist/` storefront assets. It also contains the hosting redirect rule snippet and `release-manifest.json` with the release ID, Node engine, runtime dependencies, and per-file SHA-256 values. No enclosing project folder is required. It excludes environment files, credentials, `node_modules`, local databases, backups, development caches, tests, uploaded media, and previous ZIPs.

1. In hPanel, open the existing Node.js application, review its latest deployment/runtime logs, and note the deployed version for rollback. Use Redeploy to upload this ZIP with the existing settings. Hostinger expects `server.js` directly at the archive/application root; do not place the ZIP contents inside another project-named folder.
2. Keep the production MongoDB URI, JWT secret, SMTP settings, and persistent `MEDIA_DIRECTORY` unchanged. Confirm `NODE_ENV=production`, `WEB_ORIGIN=https://nisarframecollection.com`, and `TRUST_PROXY_HOPS=1`. Never upload `.env`, a local database, or local media. This release does not run migrations or modify existing database records.
3. If hPanel does not install dependencies during deployment, run `npm ci --omit=dev` from the application root. The archive includes the compiled frontend in `dist/`.
4. Configure a permanent `www.nisarframecollection.com` to `https://nisarframecollection.com` redirect at the hosting layer. For path-preserving behavior, add the rules from `deploy/hostinger-www-to-apex.htaccess.rules.txt` near the top of the existing `/home/<account>/domains/nisarframecollection.com/public_html/.htaccess`, immediately after `RewriteEngine On`. Do not replace Hostinger's generated routing rules. Hostinger documents that public_html `.htaccess` redirect rules persist across redeploys.
5. Restart/redeploy the existing Node.js app. Verify `https://www.nisarframecollection.com/a/path?x=1` permanently redirects to `https://nisarframecollection.com/a/path?x=1`, the apex serves the site, `/api/health` reports `database: connected` and the expected `release` from `release-manifest.json`, and the page loads the asset in this release. Hostinger may run separate processes for apex and `www`; verify the redirect before treating `www` as covered.
6. After those checks pass, perform the live customer acceptance journey with a unique test email and an in-stock product. Verify registration, login, logout, second login, cart, checkout, saved order, admin listing, tracking, and existing admin/customer access. Record the created customer/order IDs, then delete only those test records and restore only the stock consumed by that test. Never run local integration tests against Atlas or production media.

The release ZIP and local tests do not verify Hostinger permissions, the hosting redirect, Atlas connectivity, SMTP delivery, legacy media, proxy topology, or production runtime behavior. Live acceptance tests are required before calling the issue resolved.

## Rollback

Before deployment, open the Node.js application's Deployments page and note the last known-good deployment ID and release ID. If health checks or customer/admin acceptance tests fail after deployment, use **Deployments → Roll back**, select that last known-good deployment, and confirm. Do not restore or modify the database as part of code rollback; this release makes no schema changes. Recheck the apex health endpoint, redirect, and storefront after rollback. Hostinger currently retains up to two earlier builds for instant rollback while disk and inode usage stay below its limit; download a copy of this release ZIP and manifest for longer retention.
