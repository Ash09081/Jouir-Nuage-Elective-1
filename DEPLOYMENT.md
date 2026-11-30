# Deploying the shared store on Render

The server stores the product catalog, admin-managed storefront settings, customer accounts, carts, submitted pickup orders, and customer conversations in PostgreSQL. Browser storage is only used as a cache and for temporary session/UI state; it is not the shared source of truth. Customers must sign up and log in; an order appears in the admin dashboard after checkout.

1. Create a PostgreSQL database in Render. Check the current plan and pricing, then copy its **Internal Database URL**.
2. Create or update the web service for this repository. Use `npm install` as the build command and `npm start` as the start command. Keep the root directory blank.
3. Add these environment variables to the web service:

   - `DATABASE_URL`: the PostgreSQL Internal Database URL.
   - `NODE_ENV`: `production`.
   - `SESSION_SECRET`: a private random value of at least 32 characters. Generate one with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
   - `ADMIN_EMAIL`: the email address you will use to log in as the store administrator.
   - `ADMIN_PASSWORD`: a unique password of at least 12 characters.
   - `PUBLIC_APP_URL`: the public HTTPS address of the deployed store.
   - `GOOGLE_CLIENT_ID`: the OAuth 2.0 Web Client ID from Google Cloud Console.
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM`: SMTP settings used to send password-reset emails. Configure these to enable the forgot-password feature.

4. Deploy the service. Customers create their own accounts on the public site. Log in with the configured admin email and password to review submitted orders.

Do not commit `.env` files, database URLs, or passwords to GitHub. Set secrets only in Render's environment-variable settings. The server creates the required database tables at startup. Existing browser-only product edits, store settings, accounts, carts, orders, and conversations are not imported; the database's current catalog and default settings remain authoritative. Customers must sign in to send contact enquiries or chat about a submitted pickup order; conversations are then visible to that customer and the administrator on their respective devices.
