require("dotenv").config();

const crypto = require("node:crypto");
const path = require("node:path");
const { promisify } = require("node:util");
const express = require("express");
const session = require("express-session");
const connectPgSimple = require("connect-pg-simple");
const rateLimit = require("express-rate-limit");
const { Pool } = require("pg");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const PASSWORD_LENGTH = 64;
const scrypt = promisify(crypto.scrypt);
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const PgSessionStore = connectPgSimple(session);
const isProduction = process.env.NODE_ENV !== "development";

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  throw new Error("SESSION_SECRET must contain at least 32 characters.");
}

const products = [
  {
    id: "angels-share",
    name: "Angels' Share",
    brand: "Jouir Nuage",
    category: "Unisex",
    price: 300,
    tag: "BESTSELLER",
    images: ["assets/angels-share.jpg"],
    notes: "Cognac, cinnamon, oak, tonka bean, praline, and vanilla",
    profile: "Boozy · spicy · gourmand · warm woods",
    sizes: "250 ml",
    description:
      "A rich, indulgent scent that blends cognac warmth with sweet pastry notes and smooth woods.",
    stock: 10,
  },
  {
    id: "emporio-armani",
    name: "Emporio Armani",
    brand: "Jouir Nuage",
    category: "Men's Perfume",
    price: 280,
    tag: "SIGNATURE",
    images: ["assets/emporio-armani.jpg"],
    notes: "Bergamot, aromatic lavender, iris, tonka bean, and warm woods",
    profile: "Fresh · aromatic · smooth · woody",
    sizes: "250 ml",
    description:
      "A polished aromatic scent that opens fresh, softens into elegant florals, and settles into warm woods.",
    stock: 10,
  },
  {
    id: "baccarat-rouge",
    name: "Baccarat Rouge 540",
    brand: "Jouir Nuage",
    category: "Unisex",
    price: 300,
    tag: "ICONIC",
    images: ["assets/baccarat-rouge.jpg"],
    notes: "Saffron, jasmine, amberwood, ambergris accord, fir resin, and cedar",
    profile: "Amber · woody · airy · luminous",
    sizes: "250 ml",
    description:
      "A radiant blend of airy florals and warm woods with a distinctive mineral-amber trail.",
    stock: 10,
  },
  {
    id: "good-girl",
    name: "Good Girl",
    brand: "Jouir Nuage",
    category: "Women's Perfume",
    price: 290,
    tag: "POPULAR",
    images: ["assets/good-girl.jpg"],
    notes: "Almond, coffee, tuberose, jasmine, tonka bean, and cacao",
    profile: "Floral · gourmand · warm · bold",
    sizes: "250 ml",
    description:
      "A confident contrast of creamy white florals, roasted sweetness, and a deep, warm finish.",
    stock: 10,
  },
  {
    id: "vanilla-lace",
    name: "Vanilla Lace",
    brand: "Jouir Nuage",
    category: "Women's Perfume",
    price: 250,
    tag: "SOFT",
    images: ["assets/vanilla-lace.jpg"],
    notes: "Vanilla and soft cashmere musk",
    profile: "Sweet · creamy · cozy · soft",
    sizes: "250 ml",
    description:
      "A soft, comforting vanilla scent wrapped in smooth musk for an easy everyday wear.",
    stock: 10,
  },
  {
    id: "v-valaya",
    name: "Valaya",
    brand: "Jouir Nuage",
    category: "Women's Perfume",
    price: 295,
    tag: "ELEGANT",
    images: ["assets/valaya.jpg"],
    notes: "Bergamot, mandarin, white peach, orange blossom, musk, and woods",
    profile: "Fresh · airy · floral · musky",
    sizes: "250 ml",
    description:
      "A luminous composition of crisp citrus, delicate white florals, and a clean, soft musk finish.",
    stock: 10,
  },
  {
    id: "eau-de-parfum",
    name: "Eau De Parfum",
    brand: "Jouir Nuage",
    category: "Unisex",
    price: 275,
    tag: "EVERYDAY",
    images: ["assets/eau-de-parfum.jpg"],
    notes: "Bergamot, jasmine, amber, and soft musk",
    profile: "Fresh · floral · warm · balanced",
    sizes: "250 ml",
    description:
      "A versatile Jouir Nuage scent that pairs bright citrus with soft florals and a warm amber-musk finish.",
    stock: 10,
  },
];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    firstName: user.first_name,
    lastName: user.last_name,
    phone: user.phone,
    role: user.role,
  };
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scrypt(password, salt, PASSWORD_LENGTH, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 128 * 1024 * 1024,
  });
  return `${salt.toString("hex")}:${Buffer.from(derived).toString("hex")}`;
}

async function verifyPassword(password, storedHash) {
  const [saltHex, hashHex] = String(storedHash || "").split(":");
  if (!/^[a-f0-9]{32}$/i.test(saltHex || "") || !/^[a-f0-9]{128}$/i.test(hashHex || "")) {
    return false;
  }
  const derived = await scrypt(
    password,
    Buffer.from(saltHex, "hex"),
    PASSWORD_LENGTH,
    { N: 16384, r: 8, p: 1, maxmem: 128 * 1024 * 1024 },
  );
  return crypto.timingSafeEqual(Buffer.from(hashHex, "hex"), Buffer.from(derived));
}

function requireSessionUser(request, response, next) {
  if (!request.session.userId) {
    return next(new HttpError(401, "Please log in to continue."));
  }
  pool
    .query(
      `SELECT id, email, first_name, last_name, phone, role
       FROM app_users WHERE id = $1`,
      [request.session.userId],
    )
    .then(({ rows }) => {
      if (!rows[0]) {
        return next(new HttpError(401, "Please log in to continue."));
      }
      request.user = publicUser(rows[0]);
      next();
    })
    .catch(next);
}

function requireCustomer(request, response, next) {
  requireSessionUser(request, response, (error) => {
    if (error) return next(error);
    if (request.user.role !== "customer") {
      return next(new HttpError(403, "A customer account is required."));
    }
    next();
  });
}

function requireAdmin(request, response, next) {
  requireSessionUser(request, response, (error) => {
    if (error) return next(error);
    if (request.user.role !== "admin") {
      return next(new HttpError(403, "Administrator access is required."));
    }
    next();
  });
}

function regenerateSession(request) {
  return new Promise((resolve, reject) => {
    request.session.regenerate((error) => (error ? reject(error) : resolve()));
  });
}

async function createSession(request, userId) {
  await regenerateSession(request);
  request.session.userId = userId;
  await new Promise((resolve, reject) => {
    request.session.save((error) => (error ? reject(error) : resolve()));
  });
}

function validateEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, "Enter a valid email address.");
  }
  return email;
}

function validateText(value, label, maxLength, required = true) {
  if (value === undefined || value === null) {
    if (!required) return "";
    throw new HttpError(400, `${label} is required.`);
  }
  if (typeof value !== "string") {
    throw new HttpError(400, `${label} must be text.`);
  }
  const text = value.trim();
  if ((required && !text) || text.length > maxLength) {
    throw new HttpError(400, `${label} is required and must be under ${maxLength} characters.`);
  }
  return text;
}

function orderQuery(whereClause) {
  return `SELECT o.id, o.customer_id AS "customerId",
                 o.customer_name AS "customerName", o.email, o.phone,
                 o.pickup_slot AS "pickupSlot",
                 o.pickup_slot_label AS "pickupSlotLabel",
                 o.pickup_location AS "pickupLocation", o.total, o.status,
                 o.created_at AS "createdAt",
                 COALESCE(
                   json_agg(json_build_object(
                     'productId', oi.product_id,
                     'name', oi.name,
                     'brand', oi.brand,
                     'quantity', oi.quantity,
                     'unitPrice', oi.unit_price,
                     'image', oi.image
                   ) ORDER BY oi.name) FILTER (WHERE oi.order_id IS NOT NULL),
                   '[]'::json
                 ) AS items
          FROM orders o
          LEFT JOIN order_items oi ON oi.order_id = o.id
          ${whereClause}
          GROUP BY o.id
          ORDER BY o.created_at DESC`;
}

function formatOrders(rows) {
  return rows.map((order) => ({
    ...order,
    total: Number(order.total),
    messages: [],
  }));
}

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(express.json({ limit: "32kb" }));
app.use((request, response, next) => {
  if (request.body === undefined) request.body = {};
  next();
});
app.use((request, response, next) => {
  if (request.path.startsWith("/api/")) {
    response.setHeader("Cache-Control", "no-store");
  }
  next();
});
app.use(
  session({
    name: "jouir.sid",
    store: new PgSessionStore({
      pool,
      tableName: "user_sessions",
      createTableIfMissing: true,
    }),
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: isProduction,
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    },
  }),
);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api/auth/login", loginLimiter);
app.use("/api/auth/register", loginLimiter);

app.get("/api/health", (request, response) => {
  response.json({ status: "ok", name: "Jouir Nuage" });
});

app.get("/api/auth/me", requireSessionUser, (request, response) => {
  response.json({ user: request.user });
});

app.get("/api/auth/session", (request, response) => {
  if (!request.session.userId) return response.json({ user: null });
  pool
    .query(
      `SELECT id, email, first_name, last_name, phone, role
       FROM app_users WHERE id = $1`,
      [request.session.userId],
    )
    .then(({ rows }) => {
      if (!rows[0]) return response.json({ user: null });
      response.json({ user: publicUser(rows[0]) });
    })
    .catch((error) => response.status(500).json({ error: "Unable to load session." }));
});

app.post("/api/auth/register", async (request, response, next) => {
  try {
    const email = validateEmail(request.body.email);
    const password = String(request.body.password || "");
    if (password.length < 8 || password.length > 200) {
      throw new HttpError(400, "Password must be at least 8 characters.");
    }
    const firstName = validateText(request.body.firstName, "First name", 80);
    const lastName = validateText(request.body.lastName, "Last name", 80);
    const phone = validateText(request.body.phone, "Phone", 40, false);
    const passwordHash = await hashPassword(password);
    const { rows } = await pool.query(
      `INSERT INTO app_users (email, password_hash, first_name, last_name, phone, role)
       VALUES ($1, $2, $3, $4, $5, 'customer')
       ON CONFLICT (email) DO NOTHING
       RETURNING id, email, first_name, last_name, phone, role`,
      [email, passwordHash, firstName, lastName, phone],
    );
    if (!rows[0]) throw new HttpError(409, "An account already uses this email.");
    await createSession(request, rows[0].id);
    response.status(201).json({ user: publicUser(rows[0]) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/login", async (request, response, next) => {
  try {
    const email = validateEmail(request.body.email);
    const password = String(request.body.password || "");
    const { rows } = await pool.query(
      `SELECT id, email, first_name, last_name, phone, role, password_hash
       FROM app_users WHERE email = $1`,
      [email],
    );
    const user = rows[0];
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      throw new HttpError(401, "Incorrect email or password.");
    }
    await createSession(request, user.id);
    response.json({ user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/logout", (request, response, next) => {
  request.session.destroy((error) => {
    if (error) return next(error);
    response.clearCookie("jouir.sid", {
      httpOnly: true,
      secure: isProduction,
      sameSite: "lax",
    });
    response.status(204).end();
  });
});

app.get("/api/products", async (request, response, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, brand, category, price, tag, images, notes, profile,
              sizes, description, stock
       FROM products ORDER BY sort_order`,
    );
    response.json(rows);
  } catch (error) {
    next(error);
  }
});

app.get("/api/cart", requireCustomer, async (request, response, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT ci.product_id AS "productId", ci.quantity, p.name, p.brand,
              p.price, p.images, p.stock
       FROM cart_items ci
       JOIN products p ON p.id = ci.product_id
       WHERE ci.user_id = $1
       ORDER BY p.name`,
      [request.user.id],
    );
    response.json(rows);
  } catch (error) {
    next(error);
  }
});

app.put(
  "/api/cart/items/:productId",
  requireCustomer,
  async (request, response, next) => {
    try {
      const quantity = Number(request.body.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
        throw new HttpError(400, "Quantity must be between 1 and 10.");
      }
      const { rows } = await pool.query(
        `SELECT id, stock FROM products WHERE id = $1`,
        [request.params.productId],
      );
      if (!rows[0]) throw new HttpError(404, "Product not found.");
      const reserved = await pool.query(
        `SELECT COALESCE(SUM(oi.quantity), 0)::int AS quantity
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE oi.product_id = $1 AND o.status NOT IN ('Cancelled', 'Collected')`,
        [request.params.productId],
      );
      if (quantity > rows[0].stock - reserved.rows[0].quantity) {
        throw new HttpError(409, "There is not enough stock for that quantity.");
      }
      await pool.query(
        `INSERT INTO cart_items (user_id, product_id, quantity)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, product_id)
         DO UPDATE SET quantity = EXCLUDED.quantity, updated_at = NOW()`,
        [request.user.id, request.params.productId, quantity],
      );
      response.json({ productId: request.params.productId, quantity });
    } catch (error) {
      next(error);
    }
  },
);

app.delete(
  "/api/cart/items/:productId",
  requireCustomer,
  async (request, response, next) => {
    try {
      await pool.query(
        "DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2",
        [request.user.id, request.params.productId],
      );
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  },
);

app.post("/api/orders", requireCustomer, async (request, response, next) => {
  const client = await pool.connect();
  try {
    const customerName = validateText(request.body.customerName, "Customer name", 120);
    const phone = validateText(request.body.phone, "Phone", 40);
    const pickupSlot = validateText(request.body.pickupSlot, "Pickup time", 120);
    const pickupDate = new Date(pickupSlot);
    if (
      Number.isNaN(pickupDate.getTime()) ||
      pickupDate.toISOString() !== pickupSlot ||
      pickupDate <= new Date()
    ) {
      throw new HttpError(400, "Choose a valid future pickup time.");
    }
    const pickupSlotLabel = validateText(
      request.body.pickupSlotLabel,
      "Pickup time",
      120,
    );
    await client.query("BEGIN");
    const cart = await client.query(
      `SELECT ci.product_id, ci.quantity, p.name, p.brand, p.price,
              p.stock, p.images
       FROM cart_items ci
       JOIN products p ON p.id = ci.product_id
       WHERE ci.user_id = $1
       ORDER BY p.id
       FOR UPDATE OF p, ci`,
      [request.user.id],
    );
    if (!cart.rows.length) throw new HttpError(400, "Your cart is empty.");
    for (const item of cart.rows) {
      const reserved = await client.query(
        `SELECT COALESCE(SUM(oi.quantity), 0)::int AS quantity
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE oi.product_id = $1 AND o.status NOT IN ('Cancelled', 'Collected')`,
        [item.product_id],
      );
      if (item.quantity > item.stock - reserved.rows[0].quantity) {
        throw new HttpError(409, `${item.name} no longer has enough stock.`);
      }
    }
    const orderId = `JN-${crypto.randomUUID().toUpperCase()}`;
    const total = cart.rows.reduce(
      (sum, item) => sum + Number(item.price) * item.quantity,
      0,
    );
    await client.query(
      `INSERT INTO orders
         (id, customer_id, customer_name, email, phone, pickup_slot,
          pickup_slot_label, pickup_location, total, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Pending')`,
      [
        orderId,
        request.user.id,
        customerName,
        request.user.email,
        phone,
        pickupSlot,
        pickupSlotLabel,
        "The shop will confirm the pickup location.",
        total,
      ],
    );
    for (const item of cart.rows) {
      await client.query(
        `INSERT INTO order_items
           (order_id, product_id, name, brand, quantity, unit_price, image)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          orderId,
          item.product_id,
          item.name,
          item.brand,
          item.quantity,
          item.price,
          Array.isArray(item.images) ? item.images[0] || "" : "",
        ],
      );
    }
    await client.query("DELETE FROM cart_items WHERE user_id = $1", [
      request.user.id,
    ]);
    const orderResult = await client.query(orderQuery("WHERE o.id = $1"), [
      orderId,
    ]);
    await client.query("COMMIT");
    response.status(201).json(formatOrders(orderResult.rows)[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    next(error);
  } finally {
    client.release();
  }
});

app.get("/api/orders", requireCustomer, async (request, response, next) => {
  try {
    const { rows } = await pool.query(orderQuery("WHERE o.customer_id = $1"), [
      request.user.id,
    ]);
    response.json(formatOrders(rows));
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/orders", requireAdmin, async (request, response, next) => {
  try {
    const { rows } = await pool.query(orderQuery(""));
    response.json(formatOrders(rows));
  } catch (error) {
    next(error);
  }
});

app.patch(
  "/api/admin/orders/:orderId",
  requireAdmin,
  async (request, response, next) => {
    const client = await pool.connect();
    try {
      const targetStatus = String(request.body.status || "");
      const transitions = {
        Pending: ["Confirmed", "Cancelled"],
        Confirmed: ["Ready for Pickup", "Cancelled"],
        "Ready for Pickup": ["Collected", "Cancelled"],
      };
      await client.query("BEGIN");
      const orderResult = await client.query(
        "SELECT id, status FROM orders WHERE id = $1 FOR UPDATE",
        [request.params.orderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new HttpError(404, "Order not found.");
      if (!transitions[order.status]?.includes(targetStatus)) {
        throw new HttpError(409, "That order status change is not allowed.");
      }
      if (targetStatus === "Collected") {
        const items = await client.query(
          "SELECT product_id, quantity FROM order_items WHERE order_id = $1",
          [order.id],
        );
        for (const item of items.rows) {
          const updated = await client.query(
            `UPDATE products SET stock = stock - $1
             WHERE id = $2 AND stock >= $1 RETURNING id`,
            [item.quantity, item.product_id],
          );
          if (!updated.rowCount) {
            throw new HttpError(409, "Insufficient stock to mark this order collected.");
          }
        }
      }
      await client.query("UPDATE orders SET status = $1 WHERE id = $2", [
        targetStatus,
        order.id,
      ]);
      const updatedOrder = await client.query(orderQuery("WHERE o.id = $1"), [
        order.id,
      ]);
      await client.query("COMMIT");
      response.json(formatOrders(updatedOrder.rows)[0]);
    } catch (error) {
      await client.query("ROLLBACK");
      next(error);
    } finally {
      client.release();
    }
  },
);

app.delete(
  "/api/admin/orders/:orderId",
  requireAdmin,
  async (request, response, next) => {
    try {
      const result = await pool.query(
        "DELETE FROM orders WHERE id = $1 AND status = 'Cancelled'",
        [request.params.orderId],
      );
      if (!result.rowCount) {
        throw new HttpError(404, "Only cancelled orders can be deleted.");
      }
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  },
);

app.use("/assets", express.static(path.join(ROOT, "assets"), { dotfiles: "deny" }));
app.get("/", (request, response) => {
  response.setHeader("Cache-Control", "no-cache");
  response.sendFile(path.join(ROOT, "index.html"));
});
app.get(/^\/[A-Za-z0-9-]+\.html$/, (request, response, next) => {
  response.setHeader("Cache-Control", "no-cache");
  response.sendFile(path.join(ROOT, request.path.slice(1)), (error) => {
    if (error) next();
  });
});
app.get("/app.js", (request, response) => {
  response.setHeader("Cache-Control", "no-cache");
  response.sendFile(path.join(ROOT, "app.js"));
});
app.get("/styles.css", (request, response) => {
  response.setHeader("Cache-Control", "no-cache");
  response.sendFile(path.join(ROOT, "styles.css"));
});

app.use("/api", (request, response) => {
  response.status(404).json({ error: "API endpoint not found." });
});
app.use((request, response) => {
  response.status(404).send("Not found");
});
app.use((error, request, response, next) => {
  if (response.headersSent) return next(error);
  if (error instanceof HttpError) {
    return response.status(error.status).json({ error: error.message });
  }
  if (error.type === "entity.parse.failed") {
    return response.status(400).json({ error: "Request body must be valid JSON." });
  }
  if (error.type === "entity.too.large") {
    return response.status(413).json({ error: "Request body is too large." });
  }
  console.error("Request failed:", error.message);
  response.status(500).json({ error: "The request could not be completed." });
});

async function initializeDatabase() {
  const required = ["DATABASE_URL", "SESSION_SECRET", "ADMIN_EMAIL", "ADMIN_PASSWORD"];
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }
  if (process.env.SESSION_SECRET.length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 characters.");
  }
  if (process.env.ADMIN_PASSWORD.length < 12) {
    throw new Error("ADMIN_PASSWORD must contain at least 12 characters.");
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_users (
      id BIGSERIAL PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      first_name TEXT NOT NULL DEFAULT '',
      last_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'customer'
        CHECK (role IN ('customer', 'admin')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      brand TEXT NOT NULL,
      category TEXT NOT NULL,
      price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
      tag TEXT NOT NULL,
      images JSONB NOT NULL DEFAULT '[]'::jsonb,
      notes TEXT NOT NULL DEFAULT '',
      profile TEXT NOT NULL DEFAULT '',
      sizes TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
      sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS cart_items (
      user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, product_id)
    );
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      customer_id BIGINT NOT NULL REFERENCES app_users(id),
      customer_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      pickup_slot TEXT NOT NULL,
      pickup_slot_label TEXT NOT NULL,
      pickup_location TEXT NOT NULL,
      total NUMERIC(10, 2) NOT NULL CHECK (total >= 0),
      status TEXT NOT NULL DEFAULT 'Pending'
        CHECK (status IN ('Pending', 'Confirmed', 'Ready for Pickup', 'Collected', 'Cancelled')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS order_items (
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL,
      name TEXT NOT NULL,
      brand TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
      image TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (order_id, product_id)
    );
    CREATE INDEX IF NOT EXISTS orders_customer_created_idx
      ON orders (customer_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status);
  `);

  for (const [sortOrder, product] of products.entries()) {
    await pool.query(
      `INSERT INTO products
         (id, name, brand, category, price, tag, images, notes, profile,
          sizes, description, stock, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (id) DO UPDATE SET sort_order = EXCLUDED.sort_order`,
      [
        product.id,
        product.name,
        product.brand,
        product.category,
        product.price,
        product.tag,
        JSON.stringify(product.images),
        product.notes,
        product.profile,
        product.sizes,
        product.description,
        product.stock,
        sortOrder,
      ],
    );
  }

  const adminEmail = validateEmail(process.env.ADMIN_EMAIL);
  const adminPasswordHash = await hashPassword(process.env.ADMIN_PASSWORD);
  await pool.query(
    `INSERT INTO app_users (email, password_hash, role)
     VALUES ($1, $2, 'admin')
     ON CONFLICT (email)
     DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'admin'`,
    [adminEmail, adminPasswordHash],
  );
}

async function start() {
  await initializeDatabase();
  app.listen(PORT, () => {
    console.log(`Jouir Nuage server listening on port ${PORT}`);
  });
}

if (require.main === module) {
  start().catch((error) => {
    console.error("Server startup failed:", error.message);
    process.exitCode = 1;
  });
}

module.exports = { app, pool, hashPassword, verifyPassword };
