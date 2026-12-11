require("dotenv").config();

const crypto = require("node:crypto");
const path = require("node:path");
const { promisify } = require("node:util");
const express = require("express");
const session = require("express-session");
const connectPgSimple = require("connect-pg-simple");
const rateLimit = require("express-rate-limit");
const { Pool } = require("pg");
const nodemailer = require("nodemailer");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const PAGES_ROOT = path.join(ROOT, "pages");
const SCRIPTS_ROOT = path.join(ROOT, "scripts");
const STYLES_ROOT = path.join(ROOT, "styles");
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

const defaultStoreSettings = {
  homepage: {
    heroEyebrow: "THE ART OF A LASTING IMPRESSION",
    heroHeadline: "You deserve a scent",
    heroHighlight: "lingers.",
    heroDescription:
      "Signature fragrances in matte black and gold, thoughtfully chosen to become part of your story.",
    heroCaption: "01 / SIGNATURE COLLECTION",
    bannerEyebrow: "THE JOUIR NUAGE TOUCH",
    bannerHeadline: "Every bottle comes\ngift-ready in black.",
    bannerDescription:
      "Make every unboxing feel special. Your fragrance arrives with our signature velvet pouch and matte black gift bag.",
  },
  shop: {
    storeName: "Jouir Nuage",
    email: "hello@jouirnuage.com",
    phone: "",
    address: "",
    hours: "Monday–Saturday · 10:00 AM–5:00 PM",
    pickupSchedule: {
      days: [1, 2, 3, 4, 5, 6],
      openTime: "10:00",
      closeTime: "17:00",
    },
  },
  customization: {
    accent: "#c5a46d",
    accentDark: "#a98750",
  },
};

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

function validateImageSource(value) {
  const source = validateText(value, "Image", 500, false);
  if (!source) return "";
  if (
    /^assets\/[A-Za-z0-9._/-]+$/.test(source) &&
    !source.split("/").includes("..")
  ) {
    return source;
  }
  let url;
  try {
    url = new URL(source);
  } catch {
    throw new HttpError(400, "Image must be an assets path or an HTTP(S) URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new HttpError(400, "Image must be an assets path or an HTTP(S) URL.");
  }
  return source;
}

function validateProduct(product) {
  if (!product || typeof product !== "object" || Array.isArray(product)) {
    throw new HttpError(400, "Product details must be an object.");
  }
  const id = validateText(product.id, "Product ID", 100);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
    throw new HttpError(400, "Product ID must contain lowercase letters, numbers, and hyphens.");
  }
  const category = validateText(product.category, "Category", 40);
  if (!["Unisex", "Men's Perfume", "Women's Perfume"].includes(category)) {
    throw new HttpError(400, "Choose a valid product category.");
  }
  const price = Number(product.price);
  if (!Number.isFinite(price) || price < 250 || price > 300) {
    throw new HttpError(400, "Price must be between 250 and 300.");
  }
  const stock = Number(product.stock);
  if (!Number.isInteger(stock) || stock < 0 || stock > 100000) {
    throw new HttpError(400, "Stock must be a whole number between 0 and 100000.");
  }
  if (!Array.isArray(product.images)) {
    throw new HttpError(400, "Product images must be provided as a list.");
  }
  const images = product.images;
  if (images.length > 5) throw new HttpError(400, "A product can have up to 5 images.");

  return {
    id,
    name: validateText(product.name, "Product name", 80),
    brand: "Jouir Nuage",
    category,
    price,
    stock,
    tag: validateText(product.tag, "Tag", 24, false) || "NEW",
    images: images.map(validateImageSource).filter(Boolean),
    notes: validateText(product.notes, "Fragrance notes", 120, false),
    profile: validateText(product.profile, "Fragrance profile", 200, false),
    sizes: validateText(product.sizes, "Size", 100, false),
    description: validateText(product.description, "Description", 300, false),
  };
}

function validateStoreSetting(settingKey, value) {
  if (!Object.prototype.hasOwnProperty.call(defaultStoreSettings, settingKey)) {
    throw new HttpError(404, "Store setting not found.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, "Store setting must be an object.");
  }

  if (settingKey === "homepage") {
    const limits = {
      heroEyebrow: 60,
      heroHeadline: 70,
      heroHighlight: 35,
      heroDescription: 180,
      heroCaption: 80,
      bannerEyebrow: 60,
      bannerHeadline: 80,
      bannerDescription: 220,
    };
    return Object.fromEntries(
      Object.entries(limits).map(([field, limit]) => [
        field,
        validateText(value[field], field, limit, false),
      ]),
    );
  }

  if (settingKey === "customization") {
    const accent = validateText(value.accent, "Primary accent", 7);
    const accentDark = validateText(value.accentDark, "Secondary accent", 7);
    if (!/^#[a-f0-9]{6}$/i.test(accent) || !/^#[a-f0-9]{6}$/i.test(accentDark)) {
      throw new HttpError(400, "Accent colors must be six-digit hexadecimal colors.");
    }
    return { accent, accentDark };
  }

  const shop = value;
  const emailInput = validateText(shop.email, "Email", 100, false);
  const pickupSchedule = shop.pickupSchedule;
  if (!pickupSchedule || typeof pickupSchedule !== "object") {
    throw new HttpError(400, "Choose a valid pickup schedule.");
  }
  const days = pickupSchedule.days;
  const isTime = (time) => {
    if (typeof time !== "string" || !/^\d{2}:\d{2}$/.test(time)) return false;
    const [hour, minute] = time.split(":").map(Number);
    return hour <= 23 && minute <= 59;
  };
  if (
    !Array.isArray(days) ||
    !days.length ||
    days.some((day) => !Number.isInteger(day) || day < 0 || day > 6) ||
    new Set(days).size !== days.length ||
    !isTime(pickupSchedule.openTime) ||
    !isTime(pickupSchedule.closeTime) ||
    pickupSchedule.openTime >= pickupSchedule.closeTime
  ) {
    throw new HttpError(400, "Choose valid pickup days and opening hours.");
  }
  return {
    storeName: validateText(shop.storeName, "Store name", 60),
    email: emailInput ? validateEmail(emailInput) : "",
    phone: validateText(shop.phone, "Phone", 40, false),
    address: validateText(shop.address, "Address", 160, false),
    hours: validateText(shop.hours, "Hours", 100, false),
    pickupSchedule: {
      days,
      openTime: pickupSchedule.openTime,
      closeTime: pickupSchedule.closeTime,
    },
  };
}

function orderQuery(whereClause) {
  return `SELECT o.id, o.customer_id AS "customerId",
                 o.customer_name AS "customerName", o.email, o.phone,
                 o.pickup_slot AS "pickupSlot",
                 o.pickup_slot_label AS "pickupSlotLabel",
                 o.pickup_location AS "pickupLocation", o.total, o.status,
                 o.created_at AS "createdAt",
                 o.collected_at AS "collectedAt",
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
                 ) AS items,
                 COALESCE(
                   (
                     SELECT json_agg(json_build_object(
                       'id', om.id,
                       'sender', om.sender,
                       'text', om.message,
                       'createdAt', om.created_at,
                       'readByAdmin', om.read_by_admin
                     ) ORDER BY om.created_at, om.id)
                     FROM order_messages om
                     WHERE om.order_id = o.id
                   ),
                   '[]'::json
                 ) AS messages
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
    messages: order.messages || [],
  }));
}

function contactThreadQuery(whereClause) {
  return `SELECT ct.id,
                 concat_ws(' ', u.first_name, u.last_name) AS name,
                 u.email, ct.subject, ct.product_name AS "productName",
                 ct.message, ct.created_at AS "createdAt",
                 ct.read_by_admin AS "read",
                 COALESCE(
                   (
                     SELECT json_agg(json_build_object(
                       'id', reply.id,
                       'sender', reply.sender,
                       'text', reply.message,
                       'createdAt', reply.created_at
                     ) ORDER BY reply.created_at, reply.id)
                     FROM contact_thread_replies reply
                     WHERE reply.thread_id = ct.id
                   ),
                   '[]'::json
                 ) AS replies
          FROM contact_threads ct
          JOIN app_users u ON u.id = ct.customer_id
          ${whereClause}
          ORDER BY ct.created_at DESC`;
}

function formatContactThreads(rows) {
  return rows.map((thread) => ({
    ...thread,
    replies: thread.replies || [],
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
app.use("/api/auth/forgot-password", loginLimiter);
app.use("/api/auth/account", loginLimiter);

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

app.patch("/api/auth/account/email", requireCustomer, async (request, response, next) => {
  try {
    const email = validateEmail(request.body.email);
    const currentPassword = String(request.body.currentPassword || "");
    const { rows: accountRows } = await pool.query(
      "SELECT password_hash FROM app_users WHERE id = $1",
      [request.user.id],
    );
    if (
      !accountRows[0] ||
      !(await verifyPassword(currentPassword, accountRows[0].password_hash))
    ) {
      throw new HttpError(401, "Your current password is incorrect.");
    }

    try {
      const { rows } = await pool.query(
        `UPDATE app_users SET email = $1
         WHERE id = $2
         RETURNING id, email, first_name, last_name, phone, role`,
        [email, request.user.id],
      );
      if (!rows[0]) throw new HttpError(401, "Please log in to continue.");
      response.json({ user: publicUser(rows[0]) });
    } catch (error) {
      if (error.code === "23505") {
        throw new HttpError(409, "An account already uses this email.");
      }
      throw error;
    }
  } catch (error) {
    next(error);
  }
});

app.patch("/api/auth/account/password", requireCustomer, async (request, response, next) => {
  try {
    const currentPassword = String(request.body.currentPassword || "");
    const newPassword = String(request.body.newPassword || "");
    if (newPassword.length < 8 || newPassword.length > 200) {
      throw new HttpError(400, "Password must be at least 8 characters.");
    }
    const { rows } = await pool.query(
      "SELECT password_hash FROM app_users WHERE id = $1",
      [request.user.id],
    );
    if (!rows[0] || !(await verifyPassword(currentPassword, rows[0].password_hash))) {
      throw new HttpError(401, "Your current password is incorrect.");
    }

    const passwordHash = await hashPassword(newPassword);
    await pool.query("UPDATE app_users SET password_hash = $1 WHERE id = $2", [
      passwordHash,
      request.user.id,
    ]);
    response.json({ message: "Password updated successfully." });
  } catch (error) {
    next(error);
  }
});

app.get("/api/contact-threads", requireCustomer, async (request, response, next) => {
  try {
    const { rows } = await pool.query(
      contactThreadQuery("WHERE ct.customer_id = $1"),
      [request.user.id],
    );
    response.json(formatContactThreads(rows));
  } catch (error) {
    next(error);
  }
});

app.post("/api/contact-threads", requireCustomer, async (request, response, next) => {
  try {
    const subject = validateText(request.body.subject, "Subject", 100);
    const message = validateText(request.body.message, "Message", 500);
    const productId = validateText(request.body.productId, "Product", 100, false);
    let productName = "";
    if (productId) {
      const { rows: productRows } = await pool.query(
        "SELECT name FROM products WHERE id = $1",
        [productId],
      );
      if (!productRows[0]) throw new HttpError(404, "Product not found.");
      productName = productRows[0].name;
    }

    const id = crypto.randomUUID();
    const { rows } = await pool.query(
      `INSERT INTO contact_threads
         (id, customer_id, subject, product_name, message)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING created_at`,
      [id, request.user.id, subject, productName, message],
    );
    response.status(201).json({
      id,
      name: [request.user.firstName, request.user.lastName]
        .filter(Boolean)
        .join(" "),
      email: request.user.email,
      subject,
      productName,
      message,
      createdAt: rows[0].created_at,
      read: false,
      replies: [],
    });
  } catch (error) {
    next(error);
  }
});

app.post(
  "/api/contact-threads/:threadId/messages",
  requireCustomer,
  async (request, response, next) => {
    let client;
    let transactionStarted = false;
    try {
      const message = validateText(request.body.message, "Message", 500);
      client = await pool.connect();
      await client.query("BEGIN");
      transactionStarted = true;
      const thread = await client.query(
        `SELECT id FROM contact_threads
         WHERE id = $1 AND customer_id = $2 FOR UPDATE`,
        [request.params.threadId, request.user.id],
      );
      if (!thread.rowCount) throw new HttpError(404, "Conversation not found.");
      const { rows } = await client.query(
        `INSERT INTO contact_thread_replies (thread_id, sender, message)
         VALUES ($1, 'customer', $2)
         RETURNING id, sender, message AS text, created_at AS "createdAt"`,
        [request.params.threadId, message],
      );
      await client.query(
        "UPDATE contact_threads SET read_by_admin = FALSE WHERE id = $1",
        [request.params.threadId],
      );
      await client.query("COMMIT");
      transactionStarted = false;
      response.status(201).json(rows[0]);
    } catch (error) {
      if (client && transactionStarted) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          console.error("Could not roll back customer reply:", rollbackError.message);
        }
      }
      next(error);
    } finally {
      if (client) client.release();
    }
  },
);

app.delete(
  "/api/contact-threads/:threadId",
  requireCustomer,
  async (request, response, next) => {
    try {
      await pool.query(
        "DELETE FROM contact_threads WHERE id = $1 AND customer_id = $2",
        [request.params.threadId, request.user.id],
      );
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  },
);

app.get(
  "/api/admin/contact-threads",
  requireAdmin,
  async (request, response, next) => {
    try {
      const { rows } = await pool.query(contactThreadQuery(""));
      response.json(formatContactThreads(rows));
    } catch (error) {
      next(error);
    }
  },
);

app.post(
  "/api/admin/contact-threads/:threadId/messages",
  requireAdmin,
  async (request, response, next) => {
    let client;
    let transactionStarted = false;
    try {
      const message = validateText(request.body.message, "Message", 500);
      client = await pool.connect();
      await client.query("BEGIN");
      transactionStarted = true;
      const thread = await client.query(
        "SELECT id FROM contact_threads WHERE id = $1 FOR UPDATE",
        [request.params.threadId],
      );
      if (!thread.rowCount) throw new HttpError(404, "Conversation not found.");
      const { rows } = await client.query(
        `INSERT INTO contact_thread_replies (thread_id, sender, message)
         VALUES ($1, 'admin', $2)
         RETURNING id, sender, message AS text, created_at AS "createdAt"`,
        [request.params.threadId, message],
      );
      await client.query(
        "UPDATE contact_threads SET read_by_admin = TRUE WHERE id = $1",
        [request.params.threadId],
      );
      await client.query("COMMIT");
      transactionStarted = false;
      response.status(201).json(rows[0]);
    } catch (error) {
      if (client && transactionStarted) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          console.error("Could not roll back administrator reply:", rollbackError.message);
        }
      }
      next(error);
    } finally {
      if (client) client.release();
    }
  },
);

app.patch(
  "/api/admin/contact-threads/:threadId",
  requireAdmin,
  async (request, response, next) => {
    try {
      if (typeof request.body.read !== "boolean") {
        throw new HttpError(400, "Read status must be true or false.");
      }
      const result = await pool.query(
        `UPDATE contact_threads SET read_by_admin = $1
         WHERE id = $2 RETURNING id`,
        [request.body.read, request.params.threadId],
      );
      if (!result.rowCount) throw new HttpError(404, "Conversation not found.");
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  },
);

app.delete(
  "/api/admin/contact-threads/:threadId",
  requireAdmin,
  async (request, response, next) => {
    try {
      await pool.query("DELETE FROM contact_threads WHERE id = $1", [
        request.params.threadId,
      ]);
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  },
);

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

app.post("/api/auth/forgot-password", async (request, response, next) => {
  try {
    if (!process.env.SMTP_HOST || !process.env.SMTP_FROM) {
      throw new HttpError(503, "Password recovery email is not configured. Please contact the store.");
    }
    const email = validateEmail(request.body.email);
    const { rows } = await pool.query(
      "SELECT id, email FROM app_users WHERE email = $1",
      [email],
    );

    if (rows[0]) {
      const token = crypto.randomBytes(32).toString("hex");
      const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      await pool.query(
        `INSERT INTO password_reset_tokens (token_hash, user_id, expires_at)
         VALUES ($1, $2, $3)`,
        [tokenHash, rows[0].id, expiresAt],
      );
      const configuredBase = process.env.PUBLIC_APP_URL || `${request.protocol}://${request.get("host")}`;
      const resetUrl = `${configuredBase.replace(/\/$/, "")}/login.html?resetToken=${encodeURIComponent(token)}`;
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT) || 587,
        secure: process.env.SMTP_SECURE === "true",
        auth: process.env.SMTP_USER
          ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
          : undefined,
      });
      await transporter.sendMail({
        from: process.env.SMTP_FROM,
        to: email,
        subject: "Reset your Jouir Nuage password",
        text: `Reset your password within one hour:\n${resetUrl}`,
        html: `<p>Reset your password within one hour:</p><p><a href="${resetUrl}">Reset password</a></p>`,
      });
    }

    response.json({
      message: "If an account exists for that email, password reset instructions have been sent.",
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/reset-password", async (request, response, next) => {
  let client;
  try {
    const token = String(request.body.token || "");
    const password = String(request.body.password || "");
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      throw new HttpError(400, "Invalid or expired reset link.");
    }
    if (password.length < 8 || password.length > 200) {
      throw new HttpError(400, "Password must be at least 8 characters.");
    }
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    client = await pool.connect();
    await client.query("BEGIN");
    const { rows } = await client.query(
      `SELECT user_id FROM password_reset_tokens
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
       FOR UPDATE`,
      [tokenHash],
    );
    if (!rows[0]) throw new HttpError(400, "Invalid or expired reset link.");

    const passwordHash = await hashPassword(password);
    await client.query("UPDATE app_users SET password_hash = $1 WHERE id = $2", [
      passwordHash,
      rows[0].user_id,
    ]);
    await client.query(
      "UPDATE password_reset_tokens SET used_at = NOW() WHERE token_hash = $1",
      [tokenHash],
    );
    await client.query("COMMIT");
    response.json({ message: "Password updated successfully." });
  } catch (error) {
    try {
      if (client) await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Could not roll back password reset:", rollbackError.message);
    }
    next(error);
  } finally {
    if (client) client.release();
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

app.get("/api/store-settings", async (request, response, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT setting_key, value FROM store_settings",
    );
    const settings = JSON.parse(JSON.stringify(defaultStoreSettings));
    rows.forEach(({ setting_key: settingKey, value }) => {
      if (settingKey === "shop") {
        settings.shop = {
          ...settings.shop,
          ...value,
          pickupSchedule: {
            ...settings.shop.pickupSchedule,
            ...value.pickupSchedule,
          },
        };
      } else if (settings[settingKey]) {
        settings[settingKey] = { ...settings[settingKey], ...value };
      }
    });
    response.json(settings);
  } catch (error) {
    next(error);
  }
});

app.put(
  "/api/admin/store-settings/:settingKey",
  requireAdmin,
  async (request, response, next) => {
    try {
      const settingKey = request.params.settingKey;
      const value = validateStoreSetting(settingKey, request.body.value);
      const { rows } = await pool.query(
        `INSERT INTO store_settings (setting_key, value)
         VALUES ($1, $2)
         ON CONFLICT (setting_key) DO UPDATE SET value = EXCLUDED.value
         RETURNING setting_key, value`,
        [settingKey, JSON.stringify(value)],
      );
      response.json({ settingKey: rows[0].setting_key, value: rows[0].value });
    } catch (error) {
      next(error);
    }
  },
);

app.post(
  "/api/admin/products",
  requireAdmin,
  async (request, response, next) => {
    try {
      const product = validateProduct(request.body);
      const { rows: orderRows } = await pool.query(
        "SELECT COALESCE(MIN(sort_order), 0) - 1 AS sort_order FROM products",
      );
      const { rows } = await pool.query(
        `INSERT INTO products
           (id, name, brand, category, price, tag, images, notes, profile,
            sizes, description, stock, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         ON CONFLICT (id) DO NOTHING
         RETURNING id, name, brand, category, price, tag, images, notes,
                   profile, sizes, description, stock`,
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
          orderRows[0].sort_order,
        ],
      );
      if (!rows[0]) throw new HttpError(409, "A product already uses that ID.");
      response.status(201).json(rows[0]);
    } catch (error) {
      next(error);
    }
  },
);

app.put(
  "/api/admin/products/:productId",
  requireAdmin,
  async (request, response, next) => {
    let client;
    let transactionStarted = false;
    try {
      const product = validateProduct({
        ...request.body,
        id: request.params.productId,
      });
      client = await pool.connect();
      await client.query("BEGIN");
      transactionStarted = true;
      const currentProduct = await client.query(
        "SELECT id FROM products WHERE id = $1 FOR UPDATE",
        [product.id],
      );
      if (!currentProduct.rowCount) throw new HttpError(404, "Product not found.");
      const { rows: reservedRows } = await client.query(
        `SELECT COALESCE(SUM(oi.quantity), 0)::int AS quantity
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE oi.product_id = $1 AND o.status NOT IN ('Cancelled', 'Collected')`,
        [product.id],
      );
      if (product.stock < reservedRows[0].quantity) {
        throw new HttpError(
          409,
          `Stock must cover the ${reservedRows[0].quantity} units reserved by open pickup orders.`,
        );
      }
      const { rows } = await client.query(
        `UPDATE products
         SET name = $1, brand = $2, category = $3, price = $4, tag = $5,
             images = $6, notes = $7, profile = $8, sizes = $9,
             description = $10, stock = $11
         WHERE id = $12
         RETURNING id, name, brand, category, price, tag, images, notes,
                   profile, sizes, description, stock`,
        [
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
          product.id,
        ],
      );
      await client.query("COMMIT");
      transactionStarted = false;
      response.json(rows[0]);
    } catch (error) {
      if (client && transactionStarted) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          console.error("Could not roll back product update:", rollbackError.message);
        }
      }
      next(error);
    } finally {
      if (client) client.release();
    }
  },
);

app.delete(
  "/api/admin/products/:productId",
  requireAdmin,
  async (request, response, next) => {
    try {
      const result = await pool.query(
        "DELETE FROM products WHERE id = $1 RETURNING id",
        [request.params.productId],
      );
      if (!result.rowCount) throw new HttpError(404, "Product not found.");
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  },
);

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

app.post(
  "/api/orders/:orderId/cancel",
  requireCustomer,
  async (request, response, next) => {
    try {
      const result = await pool.query(
        `UPDATE orders SET status = 'Cancelled'
         WHERE id = $1 AND customer_id = $2 AND status = 'Pending'
         RETURNING id`,
        [request.params.orderId, request.user.id],
      );
      if (!result.rowCount) {
        const order = await pool.query(
          "SELECT status FROM orders WHERE id = $1 AND customer_id = $2",
          [request.params.orderId, request.user.id],
        );
        if (!order.rowCount) throw new HttpError(404, "Order not found.");
        throw new HttpError(409, "Only pending orders can be cancelled.");
      }
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  },
);

app.post(
  "/api/orders/:orderId/messages",
  requireCustomer,
  async (request, response, next) => {
    try {
      const message = validateText(request.body.message, "Message", 500);
      const order = await pool.query(
        "SELECT id FROM orders WHERE id = $1 AND customer_id = $2",
        [request.params.orderId, request.user.id],
      );
      if (!order.rowCount) throw new HttpError(404, "Order not found.");
      const { rows } = await pool.query(
        `INSERT INTO order_messages (order_id, sender, message)
         VALUES ($1, 'customer', $2)
         RETURNING id, sender, message AS text, created_at AS "createdAt",
                   read_by_admin AS "readByAdmin"`,
        [request.params.orderId, message],
      );
      response.status(201).json(rows[0]);
    } catch (error) {
      next(error);
    }
  },
);

app.delete(
  "/api/orders/:orderId/messages",
  requireCustomer,
  async (request, response, next) => {
    try {
      await pool.query(
        `DELETE FROM order_messages AS om USING orders AS o
         WHERE om.order_id = o.id AND o.id = $1 AND o.customer_id = $2`,
        [request.params.orderId, request.user.id],
      );
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  },
);

app.get("/api/admin/orders", requireAdmin, async (request, response, next) => {
  try {
    const { rows } = await pool.query(orderQuery(""));
    response.json(formatOrders(rows));
  } catch (error) {
    next(error);
  }
});

app.post(
  "/api/admin/orders/:orderId/messages",
  requireAdmin,
  async (request, response, next) => {
    try {
      const message = validateText(request.body.message, "Message", 500);
      const order = await pool.query(
        "SELECT id FROM orders WHERE id = $1",
        [request.params.orderId],
      );
      if (!order.rowCount) throw new HttpError(404, "Order not found.");
      const { rows } = await pool.query(
        `INSERT INTO order_messages
           (order_id, sender, message, read_by_admin)
         VALUES ($1, 'admin', $2, TRUE)
         RETURNING id, sender, message AS text, created_at AS "createdAt",
                   read_by_admin AS "readByAdmin"`,
        [request.params.orderId, message],
      );
      response.status(201).json(rows[0]);
    } catch (error) {
      next(error);
    }
  },
);

app.patch(
  "/api/admin/orders/:orderId/messages/read",
  requireAdmin,
  async (request, response, next) => {
    try {
      await pool.query(
        `UPDATE order_messages SET read_by_admin = TRUE
         WHERE order_id = $1 AND sender = 'customer'`,
        [request.params.orderId],
      );
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  },
);

app.delete(
  "/api/admin/orders/:orderId/messages",
  requireAdmin,
  async (request, response, next) => {
    try {
      await pool.query("DELETE FROM order_messages WHERE order_id = $1", [
        request.params.orderId,
      ]);
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  },
);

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
      await client.query(
        `UPDATE orders
         SET status = $1,
             collected_at = CASE WHEN $1 = 'Collected' THEN NOW() ELSE collected_at END
         WHERE id = $2`,
        [targetStatus, order.id],
      );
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
  response.sendFile(path.join(PAGES_ROOT, "index.html"));
});
app.get(/^\/[A-Za-z0-9-]+\.html$/, (request, response, next) => {
  response.setHeader("Cache-Control", "no-cache");
  response.sendFile(path.join(PAGES_ROOT, request.path.slice(1)), (error) => {
    if (error) next();
  });
});
app.get("/app.js", (request, response) => {
  response.setHeader("Cache-Control", "no-cache");
  response.sendFile(path.join(SCRIPTS_ROOT, "app.js"));
});
app.get("/styles.css", (request, response) => {
  response.setHeader("Cache-Control", "no-cache");
  response.sendFile(path.join(STYLES_ROOT, "styles.css"));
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
      password_hash TEXT,
      first_name TEXT NOT NULL DEFAULT '',
      last_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'customer'
        CHECK (role IN ('customer', 'admin')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE app_users ALTER COLUMN password_hash DROP NOT NULL;
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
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
    CREATE TABLE IF NOT EXISTS store_settings (
      setting_key TEXT PRIMARY KEY,
      value JSONB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS app_meta (
      meta_key TEXT PRIMARY KEY,
      value TEXT NOT NULL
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
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS collected_at TIMESTAMPTZ;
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
    CREATE TABLE IF NOT EXISTS order_messages (
      id BIGSERIAL PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      sender TEXT NOT NULL CHECK (sender IN ('customer', 'admin')),
      message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 500),
      read_by_admin BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS order_messages_order_created_idx
      ON order_messages (order_id, created_at);
    CREATE TABLE IF NOT EXISTS contact_threads (
      id TEXT PRIMARY KEY,
      customer_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      product_name TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 500),
      read_by_admin BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS contact_threads_customer_created_idx
      ON contact_threads (customer_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS contact_thread_replies (
      id BIGSERIAL PRIMARY KEY,
      thread_id TEXT NOT NULL REFERENCES contact_threads(id) ON DELETE CASCADE,
      sender TEXT NOT NULL CHECK (sender IN ('customer', 'admin')),
      message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 500),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS contact_thread_replies_thread_created_idx
      ON contact_thread_replies (thread_id, created_at);
    CREATE INDEX IF NOT EXISTS orders_customer_created_idx
      ON orders (customer_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status);
  `);

  const { rows: catalogState } = await pool.query(
    "SELECT value FROM app_meta WHERE meta_key = 'catalog_seeded'",
  );
  if (!catalogState[0]) {
    const { rows: existingProducts } = await pool.query(
      "SELECT EXISTS(SELECT 1 FROM products) AS has_products",
    );
    if (!existingProducts[0].has_products) {
      for (const [sortOrder, product] of products.entries()) {
        await pool.query(
          `INSERT INTO products
             (id, name, brand, category, price, tag, images, notes, profile,
              sizes, description, stock, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           ON CONFLICT (id) DO NOTHING`,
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
    }
    await pool.query(
      `INSERT INTO app_meta (meta_key, value)
       VALUES ('catalog_seeded', 'true')
       ON CONFLICT (meta_key) DO NOTHING`,
    );
  }

  for (const [settingKey, value] of Object.entries(defaultStoreSettings)) {
    await pool.query(
      `INSERT INTO store_settings (setting_key, value)
       VALUES ($1, $2)
       ON CONFLICT (setting_key) DO NOTHING`,
      [settingKey, JSON.stringify(value)],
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
