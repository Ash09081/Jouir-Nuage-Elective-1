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
  const [home, login, health] = await Promise.all([
    fetch(`${baseUrl}/`),
    fetch(`${baseUrl}/login.html`),
    fetch(`${baseUrl}/api/health`),
  ]);

  assert.equal(home.status, 200);
  assert.equal(login.status, 200);
  assert.deepEqual(await health.json(), {
    status: "ok",
    name: "Jouir Nuage",
  });
});

test("password storage uses salted hashes and verifies the password", async () => {
  const hash = await hashPassword("test-password-with-sufficient-length");

  assert.notEqual(hash, "test-password-with-sufficient-length");
  assert.equal(await verifyPassword("test-password-with-sufficient-length", hash), true);
  assert.equal(await verifyPassword("incorrect-password", hash), false);
});
