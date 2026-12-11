const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");

process.env.SESSION_SECRET ||= "test-session-secret-with-at-least-thirty-two-characters";

const { app, pool, hashPassword, verifyPassword } = require("../server");

let server;
let baseUrl;

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  await pool.end();
});

test("customer and admin order APIs reject unauthenticated requests", async () => {
  const responses = await Promise.all([
    fetch(`${baseUrl}/api/cart`),
    fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerName: "Visitor", phone: "555-0100" }),
    }),
    fetch(`${baseUrl}/api/admin/orders`),
  ]);

  assert.deepEqual(
    responses.map((response) => response.status),
    [401, 401, 401],
  );
});

test("customer and admin conversation APIs reject unauthenticated requests", async () => {
  const requests = [
    ["/api/contact-threads", "GET"],
    ["/api/contact-threads", "POST"],
    ["/api/contact-threads/thread/messages", "POST"],
    ["/api/contact-threads/thread", "DELETE"],
    ["/api/admin/contact-threads", "GET"],
    ["/api/admin/contact-threads/thread/messages", "POST"],
    ["/api/admin/contact-threads/thread", "PATCH"],
    ["/api/admin/products", "POST"],
    ["/api/admin/products/test-product", "PUT"],
    ["/api/admin/products/test-product", "DELETE"],
    ["/api/admin/store-settings/homepage", "PUT"],
    ["/api/orders/order/cancel", "POST"],
    ["/api/orders/order/messages", "POST"],
    ["/api/orders/order/messages", "DELETE"],
    ["/api/admin/orders/order/messages", "POST"],
    ["/api/admin/orders/order/messages/read", "PATCH"],
    ["/api/admin/orders/order/messages", "DELETE"],
    ["/api/auth/account/email", "PATCH"],
    ["/api/auth/account/password", "PATCH"],
  ];
  const responses = await Promise.all(
    requests.map(([path, method]) =>
      fetch(`${baseUrl}${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "GET" || method === "DELETE" ? undefined : "{}",
      }),
    ),
  );

  assert.deepEqual(
    responses.map((response) => response.status),
    requests.map(() => 401),
  );
});

test("private data and server source are not exposed as static files", async () => {
  const responses = await Promise.all([
    fetch(`${baseUrl}/data/store.json`),
    fetch(`${baseUrl}/server.js`),
    fetch(`${baseUrl}/package.json`),
  ]);

  assert.deepEqual(
    responses.map((response) => response.status),
    [404, 404, 404],
  );
});

test("public pages and health checks remain available", async () => {
  const [home, login, accountSettings, health, script, stylesheet, productImage] =
    await Promise.all([
      fetch(`${baseUrl}/`),
      fetch(`${baseUrl}/login.html`),
      fetch(`${baseUrl}/account-settings.html`),
      fetch(`${baseUrl}/api/health`),
      fetch(`${baseUrl}/app.js`),
      fetch(`${baseUrl}/styles.css`),
      fetch(`${baseUrl}/assets/angels-share.jpg`),
    ]);

  assert.equal(home.status, 200);
  assert.equal(login.status, 200);
  assert.equal(accountSettings.status, 200);
  assert.equal(script.status, 200);
  assert.equal(stylesheet.status, 200);
  assert.equal(productImage.status, 200);
  assert.deepEqual(await health.json(), {
    status: "ok",
    name: "Jouir Nuage",
  });
});

test("password recovery reports missing SMTP configuration instead of claiming success", async () => {
  const originalSmtpHost = process.env.SMTP_HOST;
  const originalSmtpFrom = process.env.SMTP_FROM;
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_FROM;

  try {
    const response = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "customer@example.com" }),
    });

    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /email is not configured/i);
  } finally {
    if (originalSmtpHost === undefined) delete process.env.SMTP_HOST;
    else process.env.SMTP_HOST = originalSmtpHost;
    if (originalSmtpFrom === undefined) delete process.env.SMTP_FROM;
    else process.env.SMTP_FROM = originalSmtpFrom;
  }
});

test("password storage uses salted hashes and verifies the password", async () => {
  const hash = await hashPassword("test-password-with-sufficient-length");

  assert.notEqual(hash, "test-password-with-sufficient-length");
  assert.equal(await verifyPassword("test-password-with-sufficient-length", hash), true);
  assert.equal(await verifyPassword("incorrect-password", hash), false);
});
