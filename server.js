const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const DATA_FILE = path.join(ROOT, "data", "store.json");

app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));

function defaultStore() {
  return {
    products: [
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
        description: "A rich, indulgent scent that blends cognac warmth with sweet pastry notes and smooth woods.",
        stock: 10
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
        description: "A polished aromatic scent that opens fresh, softens into elegant florals, and settles into warm woods.",
        stock: 10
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
        description: "A radiant blend of airy florals and warm woods with a distinctive mineral-amber trail.",
        stock: 10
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
        description: "A confident contrast of creamy white florals, roasted sweetness, and a deep, warm finish.",
        stock: 10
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
        description: "A soft, comforting vanilla scent wrapped in smooth musk for an easy everyday wear.",
        stock: 10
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
        description: "A luminous composition of crisp citrus, delicate white florals, and a clean, soft musk finish.",
        stock: 10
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
        description: "A versatile Jouir Nuage scent that pairs bright citrus with soft florals and a warm amber-musk finish.",
        stock: 10
      }
    ],
    accounts: [],
    carts: {},
    orders: [],
    messages: [],
    homepage: {},
    shopInfo: {
      storeName: "Jouir Nuage",
      email: "hello@jouirnuage.com",
      phone: "",
      address: "",
      hours: "Monday–Saturday · 10:00 AM–5:00 PM",
      pickupSchedule: { days: [1, 2, 3, 4, 5, 6], openTime: "10:00", closeTime: "17:00" }
    },
    customization: { accent: "#c5a46d", accentDark: "#a98750" }
  };
}

function ensureDataFile() {
  if (!fs.existsSync(path.dirname(DATA_FILE))) {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(defaultStore(), null, 2));
  }
}

ensureDataFile();

function readStore() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch (error) {
    console.error("Failed to read store data:", error);
    return defaultStore();
  }
}

function writeStore(store) {
  const temporaryFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify(store, null, 2));
  fs.renameSync(temporaryFile, DATA_FILE);
}

function updateStore(updater) {
  const store = readStore();
  updater(store);
  writeStore(store);
  return store;
}

function slugId(value) {
  const base = String(value || "item")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${base}-${crypto.randomBytes(3).toString("hex")}`;
}

app.get("/api/health", (request, response) => {
  response.json({ status: "ok", name: "Jouir Nuage", timestamp: new Date().toISOString() });
});

app.get("/api/state", (request, response) => {
  response.json(readStore());
});

app.get("/api/products", (request, response) => {
  response.json(readStore().products);
});

app.post("/api/products", (request, response) => {
  const product = request.body;
  if (!product.name || !Number.isFinite(Number(product.price))) {
    return response.status(400).json({ error: "Product name and price are required" });
  }
  const created = {
    ...product,
    id: slugId(product.name),
    brand: "Jouir Nuage",
    price: Number(product.price),
    stock: Number(product.stock) || 0,
    images: Array.isArray(product.images) ? product.images : product.image ? [product.image] : []
  };
  updateStore((store) => store.products.push(created));
  response.status(201).json(created);
});

app.put("/api/products/:id", (request, response) => {
  let updated;
  updateStore((store) => {
    const index = store.products.findIndex((product) => product.id === request.params.id);
    if (index === -1) return;
    updated = { ...store.products[index], ...request.body, id: request.params.id };
    updated.price = Number(updated.price);
    updated.stock = Number(updated.stock) || 0;
    store.products[index] = updated;
  });
  if (!updated) return response.status(404).json({ error: "Product not found" });
  response.json(updated);
});

app.delete("/api/products/:id", (request, response) => {
  let removed = false;
  updateStore((store) => {
    const index = store.products.findIndex((product) => product.id === request.params.id);
    if (index !== -1) {
      store.products.splice(index, 1);
      removed = true;
    }
  });
  if (!removed) return response.status(404).json({ error: "Product not found" });
  response.status(204).end();
});

for (const collection of ["accounts", "orders", "messages"]) {
  app.get(`/api/${collection}`, (request, response) => {
    response.json(readStore()[collection]);
  });
  app.post(`/api/${collection}`, (request, response) => {
    const item = { ...request.body, id: request.body.id || slugId(collection) };
    updateStore((store) => store[collection].push(item));
    response.status(201).json(item);
  });
}

app.post("/api/auth/admin", (request, response) => {
  const { email, password } = request.body;
  if (email?.toLowerCase() !== "admin@jouirnuage.com" || password !== "admin123") {
    return response.status(401).json({ error: "Invalid administrator credentials" });
  }
  response.json({ role: "admin", email: "admin@jouirnuage.com" });
});

for (const key of ["homepage", "shopInfo", "customization"]) {
  app.get(`/api/${key}`, (request, response) => {
    response.json(readStore()[key]);
  });
  app.put(`/api/${key}`, (request, response) => {
    let value;
    updateStore((store) => {
      value = { ...store[key], ...request.body };
      store[key] = value;
    });
    response.json(value);
  });
}

app.use("/assets", express.static(path.join(ROOT, "assets"), { fallthrough: false }));
app.use(express.static(ROOT, {
  extensions: ["html"],
  index: "index.html",
  setHeaders(response, filePath) {
    if (filePath.endsWith(".html")) response.setHeader("Cache-Control", "no-cache");
  }
}));

app.use((request, response) => {
  response.status(404).send("Not found");
});

app.listen(PORT, () => {
  console.log(`Jouir Nuage server listening at http://localhost:${PORT}`);
});
