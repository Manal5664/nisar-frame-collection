# Nisar's Frame — Premium Home Decor & Mirror E-Commerce

🌐 **Live:** [https://www.nisarframecollection.com/](https://www.nisarframecollection.com/)

Existing Django e-commerce platform for **Nisar's Frame Collection**, with a Windows development workflow and production deployment templates. Public launch requires the owner to configure a custom domain, HTTPS, SMTP and production PostgreSQL.

## Featured Projects

</div>

### EarthScape Climate Intelligence Platform

Full-stack climate intelligence and Big Data analytics platform for climate data processing, visualization, anomaly monitoring, and machine learning-based weather forecasting.

**Tech:** Python, FastAPI, React, MongoDB, Redis, Celery, Docker, Scikit-learn, Pandas, NumPy

The project demonstrates Hadoop/HDFS concepts through a simulated HDFS implementation.

<a href="https://github.com/Manal5664/Earthscape-climate-intelligence">
  <img src="https://img.shields.io/badge/View%20Repository-181717?style=for-the-badge&logo=github&logoColor=white"/>
</a>

<br/><br/>

> **Important Business Clarification:**  
> Tahir's Frame is strictly a **home-decor framing and architectural mirror business**. It is **not** an optical/eyewear or spectacles shop.

## MERN application (new, alongside Django)

The original Django project, PostgreSQL database and `media/` files remain in place. The React/Express application lives alongside them and migrates from PostgreSQL using read-only queries; it does not run Django migrations or update PostgreSQL.

### Start locally on Windows

1. Keep the existing `.env` PostgreSQL settings. Set a private `JWT_SECRET` there (the MERN API refuses to start in production without one). In development, the API is the sole owner that may start the local single-node MongoDB replica set on `MONGO_DEV_PORT` (default `50879`); data persists under `server/.data`. It reuses an already-running instance rather than starting another process on the same files. Set `MONGO_URI` only when connecting to a MongoDB replica set you control.
2. Install Node dependencies and build the React app:

   ```powershell
   npm install
   npm run build
   ```

3. Import existing store data (safe to re-run; imported rows are identified by their legacy Django IDs):

   ```powershell
   npm run migrate:postgres
   ```

   PostgreSQL is opened with a read-only transaction. Products, categories, uploaded media paths, account/profile fields, order snapshots/history and store settings are copied to MongoDB. Django password hashes are not selected or copied. Imported accounts use the password-reset flow. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, and `SMTP_SECURE` for email delivery. Without SMTP, non-production development stores a short-lived reset email preview locally under `server/.data/email-previews`; the token is not returned by the API or logged. The current Django catalog has 16 products, 6 categories, 32 product images and no separate variation records; each size/finish in the source is descriptive data on a distinct product SKU.

4. Start the API first so it owns (or reuses) the development MongoDB. In one terminal:

   ```powershell
   npm run dev:api
   ```

5. In a second interactive terminal, create an administrator or reset the password for an existing administrator. The password prompt does not echo the password. Existing non-admin accounts cannot be promoted by this script:

   ```powershell
   npm run create-admin
   ```

   This utility only connects to the already-running database; it never starts a second MongoDB process. If MongoDB is stopped, start `npm run dev:api` and wait for its database-connected message before running the utility.
   To check that connection without changing an account, run `npm run create-admin -- --check-connection`.

6. Start the storefront in another terminal:

   ```powershell
   npm run dev:web
   ```

   - Storefront: `http://127.0.0.1:5173/`
   - API: `http://127.0.0.1:4000/api/health`
   - Admin panel: `http://127.0.0.1:5173/admin/login`

Product and category management, image uploads, account registration/sign-in, the browser cart, COD checkout, stock reservation, order tracking/history, customer management, order processing, shipping and homepage settings are connected to the Express API. Product image uploads accept JPEG, PNG or WebP up to 8 MB each (maximum 8 per request); new files are kept under the ignored `media/mern-uploads/` folder. Order placement and cancellation use MongoDB transactions, so a production `MONGO_URI` must point to a replica set.

Do not delete `server/.data` if you want to keep the local MongoDB data. The API owns the embedded MongoDB process and shuts it down when the API exits normally. Do not start a second API process against the same data directory. The existing Django server remains independently available using `START_WEBSITE.bat`.

---

## 1. Technology Stack

- **Backend:** Python 3.11+, Django 5.2
- **Database:** PostgreSQL (with `psycopg2-binary`)
- **Frontend:** Django Templates, Tailwind CSS (editorial palette), Alpine.js (reactive interactivity)
- **Typography:** Cormorant Garamond (Editorial Serif) & Plus Jakarta Sans (Clean Modern Sans)
- **Currency & Payments:** Pakistani Rupee (`PKR` / `Rs. X,XXX`) with Cash on Delivery (COD)
- **Image Processing:** Python Pillow for high-resolution product photography and thumbnails

---

## 2. System Architecture

The project consists of three integrated areas sharing a single PostgreSQL database:

```
tahirs_frame_django/
├── config/                  # Django project root (settings, urls, asgi, wsgi)
├── core/                    # Global StoreSettings singleton, static pages, context processor, tags
├── catalog/                 # Products, Categories, ProductImages, multi-attribute filter, sitemaps
├── cart/                    # Session cart manager with live DB pricing & stock validation
├── orders/                  # Orders, immutable snapshots, status history, atomic stock deduction
├── accounts/                # Customer authentication, profile management, order privacy
├── store_admin/             # Protected staff control panel (/admin-panel/)
├── templates/               # 40 responsive editorial templates
├── static/                  # Static assets (custom icons, stylesheets, scripts)
├── media/                   # Uploaded product and category imagery
└── requirements.txt         # Production Python dependencies
```

### Core Areas
1. **Public Storefront:**
   - **Home (`/`):** Hero section, Shop by Category, Featured Frames, Featured Mirrors, New Arrivals, Best Sellers, Workshop Story, Why Tahir's Frame, and WhatsApp CTA.
   - **Catalog Browsing:** `/shop/` (all products), `/frames/` (dedicated frames view), `/mirrors/` (dedicated mirrors view), `/category/<slug>/`.
   - **Multi-Attribute Filters:** Filter by Category, Shape (Rectangle, Square, Round, Arch, Oval, Irregular), Material, Price Range (PKR), In-Stock Only, and Sort (Featured, Newest, Price Low/High, Best Sellers).
   - **Product Details (`/product/<slug>/`):** Image gallery, specifications (materials, moulding width, glass type, dimensions, hanging orientation), stock badges, WhatsApp quote button, and related products.
   - **Search (`/search/`):** Instant search indexing title, SKU, category, materials, and descriptions.
   - **Shopping Cart (`/cart/`):** Dynamic session cart recalculating real-time database prices and enforcing available stock limits. Free delivery threshold progress bar.
   - **Checkout (`/checkout/`):** Cash on Delivery checkout with atomic stock locking (`select_for_update`) to prevent overselling.
   - **Order Tracking (`/track-order/`):** Secure self-service tracking requiring both Order Number and matching Phone/Email. Interactive visual 6-stage delivery stepper.
   - **Content & Policy Pages:** `/about-us/`, `/contact/`, `/faq/`, `/shipping-policy/`, `/return-policy/`, `/privacy-policy/`, `/terms-and-conditions/`.

2. **Customer Account Portal (`/account/`):**
   - **Dashboard (`/account/dashboard/`):** Customer overview, recent orders, default shipping address.
   - **Order History (`/account/orders/`):** Detailed breakdown of all customer orders.
   - **Order Detail (`/account/orders/<order_number>/`):** Authorized view with strict customer ownership enforcement (`customer=request.user`) to prevent IDOR attacks.
   - **Profile & Address Edit (`/account/profile/`):** Manage default shipping address, phone, and city.
   - **Password Change (`/account/password/`):** Secure password update preserving active sessions.

3. **Business Staff Admin Panel (`/admin-panel/`):**
   - **Dashboard (`/admin-panel/`):** Daily sales metrics, today's order count, total revenue, pending orders alert, and low-stock warnings.
   - **Products CRUD (`/admin-panel/products/`):** Create, update, publish/draft toggle, image upload with primary image selection, and safe deletion.
   - **Categories CRUD (`/admin-panel/categories/`):** Create, edit, and organize home-decor categories.
   - **Orders Management (`/admin-panel/orders/`):** Filter by order status, update fulfillment status (Pending -> Confirmed -> Processing -> Packed -> Shipped -> Delivered -> Cancelled), record internal staff notes, and automatic inventory restoration on order cancellation.
   - **Inventory Management (`/admin-panel/inventory/`):** Real-time stock overview with one-click inline stock quantity updates.
   - **Customer Directory (`/admin-panel/customers/`):** Directory of registered customers with lifetime orders and total spend.
   - **Store Settings (`/admin-panel/settings/`):** Live editing of store name, phone, WhatsApp number, workshop address, delivery fees, free delivery threshold, and announcement bar.

---

## 3. Quickstart & Local Setup

### Step 1: Clone or Navigate to Project
```bash
cd tahirs_frame_django
```

### Step 2: Set Up Virtual Environment & Dependencies
```bash
python -m venv venv
# Windows:
.\venv\Scripts\activate
# Linux/macOS:
source venv/bin/activate

pip install -r requirements.txt
npm ci
npm run build
```

### Step 3: Configure Environment Variables
Copy `.env.example` to `.env` if this is a new checkout:
```bash
cp .env.example .env
```

Set a private Django `SECRET_KEY` and the PostgreSQL app credentials in `.env`:
```env
DEBUG=True
SECRET_KEY=your-production-secret-key
DB_NAME=tahirs_frame_db
DB_USER=tahirs_frame_app
DB_PASSWORD=your-generated-app-password
DB_HOST=127.0.0.1
DB_PORT=5432
ALLOWED_HOSTS=localhost,127.0.0.1,testserver
```

### Step 4: Run Database Migrations
```bash
python manage.py migrate
```

### Step 5: Seed Demo Catalog Data
A realistic seed command is pre-configured with home-decor wall frames, gallery sets, and architectural mirrors:
```bash
python manage.py seed_store
```

This seeds catalog and sample store data. It does not create an administrator or assign a default password. Create the first administrator explicitly with `python manage.py createsuperuser`; use a unique password and keep it private.
- 6 Decor Categories (Wall Frames, Photo Frames, Gallery Sets, Architectural Mirrors, Minimalist Metal, Vintage Ornate)
- 16 Realistic frame and mirror products with high-resolution image assets
- Store settings singleton and initial sample order

### Step 6: Start the Development Server
```bash
START_WEBSITE.bat
```
Visit:
- **Storefront:** [http://127.0.0.1:8001/](http://127.0.0.1:8001/)
- **Staff Control Panel:** [http://127.0.0.1:8001/admin-panel/](http://127.0.0.1:8001/admin-panel/)
- **Standard Django Admin:** [http://127.0.0.1:8001/admin/](http://127.0.0.1:8001/admin/)

---

## 4. Running Automated Tests

Run the complete Django test suite across all applications:
```bash
python manage.py test
```

Run the end-to-end full lifecycle verification script:
```bash
python ..\brain\<conversation-id>\scratch\e2e_verification.py
```

---

## 5. Security & Production Highlights

- **Anti-IDOR:** Customer order lookup checks `customer=request.user`. Tracking page checks both order number and contact detail.
- **Race Condition Prevention:** Checkout transactions use `select_for_update()` to prevent overselling on flash sales.
- **Cart Price Integrity:** Client prices are strictly ignored; prices and totals are dynamically recalculated from PostgreSQL.
- **Open-Redirect Hardening:** Login and cart redirects validate that `next` parameters are strictly relative URLs.
- **Production SSL/HSTS:** Automatic enforcement of `SECURE_SSL_REDIRECT`, `SESSION_COOKIE_SECURE`, `CSRF_COOKIE_SECURE`, and `SECURE_HSTS_SECONDS` when `DEBUG=False`.

## Windows Setup for This Computer

- Start the existing PostgreSQL 17 service, then run `START_WEBSITE.bat` from this folder. The script uses `.venv\Scripts\python.exe` or `venv\Scripts\python.exe` when present, otherwise it uses the installed `python` command. It keeps the server console open and opens the storefront when ready.
- Storefront: `http://127.0.0.1:8001/`. Admin dashboard: `http://127.0.0.1:8001/admin-panel/`.
- Customers and staff use the same `/account/login/` page. Staff accounts must have `is_staff=True`; public registration never grants staff access.
- The local database is `tahirs_frame_db` on `127.0.0.1:5432`, using the restricted `tahirs_frame_app` role. Credentials live only in the ignored `.env` file.
- To access it in pgAdmin 4, register a server with any display name, host `127.0.0.1`, port `5432`, maintenance database `tahirs_frame_db`, username `tahirs_frame_app`, and the password stored in this project's `.env`. Choose “Save password” only on this private computer. The database tree is under Servers → your server → Databases → `tahirs_frame_db` → Schemas → public → Tables.
- In pgAdmin 4, register the server using the values above and enter the password from `.env` when prompted. The local `pgadmin_servers.json` is excluded from the source ZIP because it contains connection settings.
- Change an administrator password from this folder with `python manage.py changepassword <admin-username>`. This prompts securely; it does not print or store the new password in source files. You may also sign in and use Account → Password.
- Password reset links use the console email backend while `DEBUG=True`; copy the link from the server console. Configure the `EMAIL_*` values in `.env` for delivery by your mail provider before using reset links with `DEBUG=False`.
- SQLite fallback is available by setting `DB_ENGINE=django.db.backends.sqlite3` and `DB_NAME=db.sqlite3` in `.env`. The pre-change SQLite backup for this execution is `backups\pre-change-20261126-232747\db.sqlite3`.
- A source-only archive, `tahirs_frame_source.zip`, includes the existing app, templates, static files and media, while omitting credentials, SQLite data, customer data exports, backups, and virtual environments.

## Production material

- Production settings and custom-domain/TLS steps: [docs/PRODUCTION_DEPLOYMENT.md](docs/PRODUCTION_DEPLOYMENT.md)
- Security audit and remaining rollout items: [docs/SECURITY_AUDIT.md](docs/SECURITY_AUDIT.md)
- Backups and isolated restore instructions: [docs/BACKUP_RESTORE.md](docs/BACKUP_RESTORE.md)
- Isolated synthetic Locust tests: [docs/LOAD_TESTING.md](docs/LOAD_TESTING.md)
- Measured local load results: [docs/LOAD_TEST_RESULTS.md](docs/LOAD_TEST_RESULTS.md)
- Browser responsive sweep: [docs/BROWSER_VERIFICATION.md](docs/BROWSER_VERIFICATION.md)
- The Windows `START_WEBSITE.bat` command and Django `runserver` are development-only. The production templates use Gunicorn behind nginx.
