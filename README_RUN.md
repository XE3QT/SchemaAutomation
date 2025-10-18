1) Install:
   npm ci

2) Put your pages into urls.txt (10-15 recommended).
   Or if you want a single domain, put it in urls.txt.

3) Set .env with OPENAI_API_KEY, WP_SITE, WP_USER, WP_APP_PASSWORD, GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY.

4) Create a Google service account and share the target spreadsheet (if existing) to the service account email OR let script create a sheet (it will). Ensure Drive & Sheets APIs are enabled for the project.

5) Run full pipeline:
   node run-full-pipeline.js

6) Check:
   - audit.json and generated-schemas.json (local)
   - backups/ for saved pre-update HTML
   - before-after.log
   - Google Sheet link printed to console and saved in sheet-id.txt
   - Visit a sample page and view source to confirm <script type="application/ld+json"> blocks exist.

7) Verification: use Google's Rich Results Test (URL) to confirm.