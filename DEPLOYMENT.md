# Deploying the shared store on Render

The storefront stores customer accounts, carts, and submitted pickup orders in PostgreSQL. Customers must sign up and log in; an order appears in the admin dashboard after checkout.

1. Create a PostgreSQL database in Render. Check the current plan and pricing, then copy its **Internal Database URL**.
2. Create or update the web service for this repository. Use `npm install` as the build command and `npm start` as the start command. Keep the root directory blank.
3. Add these environment variables to the web service:

   - `DATABASE_URL`: the PostgreSQL Internal Database URL.
   - `NODE_ENV`: `production`.
   - `SESSION_SECRET`: a private random value of at least 32 characters. Generate one with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
   - `ADMIN_EMAIL`: the email address you will use to log in as the store administrator.
   - `ADMIN_PASSWORD`: a unique password of at least 12 characters.

4. Deploy the service. Customers create their own accounts on the public site. Log in with the configured admin email and password to review submitted orders.

Do not commit `.env` files, database URLs, or passwords to GitHub. Set secrets only in Render's environment-variable settings. Existing browser-only accounts, carts, and orders are not migrated to PostgreSQL.
