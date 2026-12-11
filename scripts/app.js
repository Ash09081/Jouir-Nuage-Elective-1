const pageLoader = document.createElement("div");
pageLoader.className = "page-loader";
pageLoader.setAttribute("role", "status");
pageLoader.setAttribute("aria-live", "polite");
pageLoader.innerHTML =
  '<span class="page-loader-spinner" aria-hidden="true"></span><span>LOADING JOUIR NUAGE</span>';
document.body.prepend(pageLoader);
document.body.setAttribute("aria-busy", "true");

async function apiRequest(url, options = {}) {
  const headers = new Headers(options.headers || {});
  const requestOptions = {
    ...options,
    headers,
    credentials: "same-origin",
  };
  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
    requestOptions.body = JSON.stringify(options.body);
  }

  const response = await fetch(url, requestOptions);
  const responseText = await response.text();
  let result = null;
  if (responseText) {
    try {
      result = JSON.parse(responseText);
    } catch {
      result = { error: "The server returned an invalid response." };
    }
  }
  if (!response.ok) {
    const error = new Error(result?.error || "The request could not be completed.");
    error.status = response.status;
    throw error;
  }
  return result;
}

const storeSettingStorageKeys = {
  homepage: "jouirHomepage",
  shop: "jouirShopInfo",
  customization: "jouirCustomization",
};
let serverPollingStarted = false;
let orderRefreshRequestId = 0;
let contactRefreshRequestId = 0;

async function refreshProducts() {
  const products = await apiRequest("/api/products");
  const normalizedProducts = products.map((product) => ({
    ...product,
    price: Number(product.price),
  }));
  localStorage.setItem("jouirProducts", JSON.stringify(normalizedProducts));
  window.dispatchEvent(new Event("server-products-updated"));
  return normalizedProducts;
}

async function refreshStoreSettings() {
  const settings = await apiRequest("/api/store-settings");
  Object.entries(storeSettingStorageKeys).forEach(([settingKey, storageKey]) => {
    localStorage.setItem(storageKey, JSON.stringify(settings[settingKey]));
  });
  window.dispatchEvent(new Event("server-store-settings-updated"));
  return settings;
}

async function saveStoreSetting(settingKey, value) {
  const result = await apiRequest(
    `/api/admin/store-settings/${encodeURIComponent(settingKey)}`,
    { method: "PUT", body: { value } },
  );
  const storageKey = storeSettingStorageKeys[settingKey];
  localStorage.setItem(storageKey, JSON.stringify(result.value));
  window.dispatchEvent(new Event("server-store-settings-updated"));
  return result.value;
}

async function refreshOrderCache() {
  const requestId = ++orderRefreshRequestId;
  const endpoint =
    localStorage.getItem("jouirAdminSession") === "true"
      ? "/api/admin/orders"
      : "/api/orders";
  const orders = await apiRequest(endpoint);
  if (requestId === orderRefreshRequestId) {
    const serializedOrders = JSON.stringify(orders);
    if (localStorage.getItem("jouirPickupOrders") !== serializedOrders) {
      localStorage.setItem("jouirPickupOrders", serializedOrders);
      window.dispatchEvent(new Event("server-orders-updated"));
    }
  }
  return orders;
}

async function refreshContactThreads() {
  const requestId = ++contactRefreshRequestId;
  const endpoint =
    localStorage.getItem("jouirAdminSession") === "true"
      ? "/api/admin/contact-threads"
      : "/api/contact-threads";
  const threads = await apiRequest(endpoint);
  if (requestId === contactRefreshRequestId) {
    const serializedThreads = JSON.stringify(threads);
    if (localStorage.getItem("jouirSharedMessages") !== serializedThreads) {
      localStorage.setItem("jouirSharedMessages", serializedThreads);
      window.dispatchEvent(new Event("server-contact-threads-updated"));
    }
  }
  return threads;
}

async function syncServerUser(user) {
  localStorage.removeItem("jouirAdminSession");
  localStorage.removeItem("jouirDemoUser");
  localStorage.removeItem("jouirCustomerAccounts");
  localStorage.removeItem("jouirSharedMessages");

  if (user?.role === "admin") {
    localStorage.setItem("jouirAdminSession", "true");
  } else if (user?.role === "customer") {
    localStorage.setItem("jouirDemoUser", user.email);
    localStorage.setItem(
      "jouirCustomerAccounts",
      JSON.stringify([
        {
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          phone: user.phone,
        },
      ]),
    );
  }

  await Promise.all([refreshProducts(), refreshStoreSettings()]);

  if (user?.role === "customer") {
    const [cart, orders] = await Promise.all([
      apiRequest("/api/cart"),
      apiRequest("/api/orders"),
    ]);
    await refreshContactThreads();
    localStorage.setItem(
      `jouirCart:${encodeURIComponent(user.email.trim().toLowerCase())}`,
      JSON.stringify(
        cart.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
        })),
      ),
    );
    localStorage.setItem("jouirPickupOrders", JSON.stringify(orders));
  } else if (user?.role === "admin") {
    await Promise.all([refreshOrderCache(), refreshContactThreads()]);
  } else {
    localStorage.removeItem("jouirPickupOrders");
    localStorage.removeItem("jouirSharedMessages");
  }

  if (
    !serverPollingStarted &&
    (user?.role === "customer" || user?.role === "admin")
  ) {
    serverPollingStarted = true;
    const refreshContactData = async () => {
      try {
        await refreshContactThreads();
      } catch (error) {
        console.error("Could not refresh contact conversations.", error);
      }
    };
    const refreshOrderData = async () => {
      try {
        await refreshOrderCache();
      } catch (error) {
        console.error("Could not refresh pickup orders.", error);
      }
    };
    window.setInterval(refreshContactData, 5000);
    window.setInterval(refreshOrderData, 10000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        refreshContactData();
        refreshOrderData();
      }
    });
  }
}

function addCustomerNavigationLinks() {
  document.querySelectorAll(".nav-links").forEach((navigation) => {
    [
      ["my-orders.html", "My Orders"],
      ["account-settings.html", "Account Settings"],
    ].forEach(([href, label]) => {
      if (navigation.querySelector(`a[href="${href}"]`)) return;
      const link = document.createElement("a");
      link.href = href;
      link.textContent = label;
      if (window.location.pathname.toLowerCase().endsWith(`/${href}`)) {
        link.classList.add("active");
      }
      navigation.appendChild(link);
    });
  });
}

function setupAccountSettings(user) {
  const content = document.getElementById("account-settings-content");
  if (!content) return;

  const loginRequired = document.getElementById("account-settings-login-required");
  if (user?.role !== "customer") {
    loginRequired.hidden = false;
    return;
  }

  content.hidden = false;
  const emailInput = document.getElementById("account-email");
  emailInput.value = user.email;

  const emailForm = document.getElementById("change-email-form");
  emailForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = emailForm.querySelector('button[type="submit"]');
    const status = document.getElementById("change-email-status");
    const currentPassword = document.getElementById("email-current-password");
    submitButton.disabled = true;
    status.textContent = "";
    try {
      const { user: updatedUser } = await apiRequest("/api/auth/account/email", {
        method: "PATCH",
        body: {
          email: emailInput.value.trim().toLowerCase(),
          currentPassword: currentPassword.value,
        },
      });
      emailInput.value = updatedUser.email;
      currentPassword.value = "";
      document.querySelectorAll(".account-email").forEach((accountEmail) => {
        accountEmail.textContent = updatedUser.email;
      });
      try {
        await syncServerUser(updatedUser);
        status.textContent = "Email address updated successfully.";
      } catch (error) {
        console.error("Email changed, but account data could not be refreshed.", error);
        status.textContent = `Email updated, but account data could not be refreshed: ${error.message}`;
      }
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submitButton.disabled = false;
    }
  });

  const passwordForm = document.getElementById("change-password-form");
  const confirmation = document.getElementById("confirm-new-password");
  confirmation.addEventListener("input", () => {
    confirmation.setCustomValidity("");
  });
  passwordForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const currentPassword = document.getElementById("password-current-password");
    const newPassword = document.getElementById("new-password");
    const submitButton = passwordForm.querySelector('button[type="submit"]');
    const status = document.getElementById("change-password-status");
    if (newPassword.value !== confirmation.value) {
      confirmation.setCustomValidity("Passwords do not match.");
      passwordForm.reportValidity();
      return;
    }
    confirmation.setCustomValidity("");
    submitButton.disabled = true;
    status.textContent = "";
    try {
      await apiRequest("/api/auth/account/password", {
        method: "PATCH",
        body: {
          currentPassword: currentPassword.value,
          newPassword: newPassword.value,
        },
      });
      passwordForm.reset();
      status.textContent = "Password updated successfully.";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submitButton.disabled = false;
    }
  });
}

(async function startStorefront() {
  try {
    const { user } = await apiRequest("/api/auth/session");
    await syncServerUser(user);
    if (user?.role === "customer") addCustomerNavigationLinks();
    setupAccountSettings(user);
  } catch (error) {
    console.error("Could not initialize the secure storefront session.", error);
    const notice = document.createElement("p");
    notice.setAttribute("role", "alert");
    notice.textContent =
      "The store could not connect to its server. Please refresh the page or contact the store owner.";
    notice.style.cssText =
      "position:fixed;z-index:9999;inset:1rem 1rem auto;padding:1rem;background:#7d1d1d;color:white;text-align:center;border-radius:8px";
    document.body.prepend(notice);
    document.body.classList.add("app-ready");
    document.body.setAttribute("aria-busy", "false");
    return;
  }

const defaultProducts = [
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
      "A rich, indulgent scent that blends a cognac warmth with sweet pastry notes and smooth woods.",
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

defaultProducts.forEach((product) => {
  product.stock = 10;
});

const products = JSON.parse(localStorage.getItem("jouirProducts") || "null") || defaultProducts;
const escapeHTML = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
const money = (price) => "₱" + price.toLocaleString("en-PH");
const lowStockThreshold = 3;
function reservedQuantity(
  productId,
  orders = readStoredObject("jouirPickupOrders", []),
) {
  return orders
    .filter(
      (order) => order.status !== "Cancelled" && order.status !== "Collected",
    )
    .reduce(
      (total, order) =>
        total +
        (order.items || [])
          .filter((item) => item.productId === productId)
          .reduce((quantity, item) => quantity + Number(item.quantity || 0), 0),
      0,
    );
}
function availableStock(product, orders) {
  return Math.max(
    0,
    Number(product.stock ?? 10) - reservedQuantity(product.id, orders),
  );
}
function productUrl(product) {
  return `product-details.html?product=${encodeURIComponent(product.id)}`;
}
function card(product) {
  const image = product.images[0]
    ? `<img src="${escapeHTML(product.images[0])}" alt="${escapeHTML(product.name)}" loading="lazy">`
    : "";
  const imageClass = product.images.length ? "" : " image-empty";
  const outOfStock = availableStock(product) <= 0;
  return `<article class="product-card"><a class="product-image${imageClass}" href="${productUrl(product)}" aria-label="View ${escapeHTML(product.name)} details">${image}<span class="product-tag">${escapeHTML(product.tag)}</span></a><div class="product-info"><span class="product-brand">${escapeHTML(product.brand)}</span><h3><a href="${productUrl(product)}">${escapeHTML(product.name)}</a></h3><div class="product-meta"><b>${money(product.price)}</b><a class="view-link" href="${productUrl(product)}">VIEW DETAILS ↗</a></div><button class="cart-action" type="button" data-add-to-cart="${escapeHTML(product.id)}"${outOfStock ? " disabled" : ""}>${outOfStock ? "OUT OF STOCK" : "ADD TO CART"}</button></div></article>`;
}

const featured = document.getElementById("featured-products");
if (featured) featured.innerHTML = products.slice(0, 4).map(card).join("");

const shopGrid = document.getElementById("shop-products");
if (shopGrid) {
  const search = document.getElementById("search-input");
  const min = document.getElementById("min-price");
  const max = document.getElementById("max-price");
  const range = document.getElementById("price-range");
  const sort = document.getElementById("sort-select");
  const priceCeiling = Math.max(500, ...products.map((product) => product.price));
  min.min = "0";
  min.value = "0";
  max.min = "0";
  max.max = String(priceCeiling);
  max.value = String(priceCeiling);
  range.min = "0";
  range.max = String(priceCeiling);
  range.value = String(priceCeiling);
  document.getElementById("price-value").textContent =
    priceCeiling.toLocaleString("en-PH");
  const apply = () => {
    let list = [...products];
    const query = search.value.trim().toLowerCase();
    const categories = [
      ...document.querySelectorAll(".category-filter:checked"),
    ].map((input) => input.value);
    if (query) {
      list = list.filter((product) =>
        (product.name + " " + product.brand).toLowerCase().includes(query),
      );
    }
    if (categories.length) {
      list = list.filter((product) => categories.includes(product.category));
    }
    list = list.filter(
      (product) =>
        product.price >= Number(min.value || 0) &&
        product.price <= Number(max.value || 500),
    );
    if (sort.value === "low") list.sort((a, b) => a.price - b.price);
    if (sort.value === "high") list.sort((a, b) => b.price - a.price);
    if (sort.value === "az") list.sort((a, b) => a.name.localeCompare(b.name));
    shopGrid.innerHTML = list.map(card).join("");
    document.getElementById("empty-state").hidden = !!list.length;
    document.getElementById("result-count").textContent =
      `Showing ${list.length} fragrance${list.length === 1 ? "" : "s"}`;
  };
  document.getElementById("apply-filters").addEventListener("click", apply);
  document.getElementById("search-btn").addEventListener("click", apply);
  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter") apply();
  });
  sort.addEventListener("change", apply);
  document
    .querySelectorAll(".category-filter")
    .forEach((input) => input.addEventListener("change", apply));
  range.addEventListener("input", () => {
    max.value = range.value;
    document.getElementById("price-value").textContent = Number(
      range.value,
    ).toLocaleString("en-PH");
  });
  max.addEventListener("input", () => {
    range.value = Math.max(0, Math.min(priceCeiling, Number(max.value) || 0));
    document.getElementById("price-value").textContent = Number(
      max.value || 0,
    ).toLocaleString("en-PH");
  });
  document.getElementById("clear-filters").addEventListener("click", () => {
    search.value = "";
    min.value = 0;
    max.value = priceCeiling;
    range.value = priceCeiling;
    document
      .querySelectorAll(".category-filter")
      .forEach((input) => (input.checked = false));
    sort.value = "featured";
    document.getElementById("price-value").textContent =
      priceCeiling.toLocaleString("en-PH");
    apply();
  });
  apply();
}

const productName = document.getElementById("product-name");
if (productName) {
  const requestedId = new URLSearchParams(window.location.search).get(
    "product",
  );
  const product =
    products.find((item) => item.id === requestedId) || products[0];
  const mainImage = document.getElementById("product-main-image");
  document.getElementById("product-breadcrumb-name").textContent = product.name;
  document.title = `${product.name} — Jouir Nuage`;
  productName.textContent = product.name;
  document.getElementById("product-brand").textContent = product.brand;
  document.getElementById("product-brand-fact").textContent = product.brand;
  document.getElementById("product-price").textContent = money(product.price);
  document.getElementById("product-notes").textContent = product.notes;
  document.getElementById("product-profile").textContent = product.profile;
  document.getElementById("product-sizes").textContent = product.sizes;
  document.getElementById("product-description").textContent =
    product.description;
  const stockCount = availableStock(product);
  const stockStatus = document.getElementById("product-stock");
  stockStatus.textContent =
    stockCount > 0 ? `${stockCount} in stock` : "Out of stock";
  stockStatus.classList.toggle("out-of-stock", stockCount <= 0);
  const addButton = document.getElementById("product-add-to-cart");
  addButton.dataset.addToCart = product.id;
  addButton.disabled = stockCount <= 0;
  if (stockCount <= 0) addButton.textContent = "OUT OF STOCK";
  const orderNowButton = document.getElementById("product-order-now");
  orderNowButton.dataset.orderNow = product.id;
  orderNowButton.disabled = stockCount <= 0;
  if (stockCount <= 0) orderNowButton.textContent = "OUT OF STOCK";
  document.getElementById("product-inquiry-link").href =
    `contact.html?product=${encodeURIComponent(product.id)}`;
  mainImage.alt = `${product.name} by ${product.brand}`;
  const thumbnails = document.getElementById("product-thumbnails");
  if (product.images.length) {
    mainImage.src = product.images[0];
    thumbnails.innerHTML = product.images
      .map(
        (image, index) =>
          `<button class="product-thumbnail${index === 0 ? " active" : ""}" type="button" aria-label="Show product image ${index + 1}" aria-pressed="${index === 0}"><img src="${image}" alt="" loading="lazy"></button>`,
      )
      .join("");
    thumbnails
      .querySelectorAll(".product-thumbnail")
      .forEach((button, index) => {
        button.addEventListener("click", () => {
          mainImage.src = product.images[index];
          thumbnails
            .querySelectorAll(".product-thumbnail")
            .forEach((thumbnail) => {
              const active = thumbnail === button;
              thumbnail.classList.toggle("active", active);
              thumbnail.setAttribute("aria-pressed", String(active));
            });
        });
      });
  } else {
    mainImage.parentElement.classList.add("image-empty");
    mainImage.hidden = true;
    thumbnails.hidden = true;
  }
}

document.querySelectorAll(".menu-toggle").forEach((button) => {
  button.addEventListener("click", () => {
    const navigation = button.parentElement.querySelector(".nav-links");
    const isOpen = navigation.classList.toggle("open");
    button.setAttribute("aria-expanded", String(isOpen));
  });
});

const toggle = document.getElementById("toggle-password");
if (toggle) {
  toggle.addEventListener("click", () => {
    const password = document.getElementById("password");
    password.type = password.type === "password" ? "text" : "password";
    toggle.textContent = password.type === "password" ? "Show" : "Hide";
  });
}

function toast(message) {
  document.querySelector(".toast")?.remove();
  const element = document.createElement("div");
  element.className = "toast";
  element.setAttribute("role", "status");
  element.textContent = message;
  document.body.appendChild(element);
  setTimeout(() => element.remove(), 3500);
}

function getCustomerAccounts() {
  const accounts = JSON.parse(
    localStorage.getItem("jouirCustomerAccounts") || "[]",
  );
  return Array.isArray(accounts) ? accounts : [];
}

function findCustomerAccount(email) {
  const normalizedEmail = email.trim().toLowerCase();
  return getCustomerAccounts().find(
    (account) => account.email === normalizedEmail,
  );
}

const activeCustomerEmail = localStorage.getItem("jouirDemoUser");
if (activeCustomerEmail && !findCustomerAccount(activeCustomerEmail)) {
  localStorage.removeItem("jouirDemoUser");
}

function cartStorageKey(email) {
  return `jouirCart:${encodeURIComponent(email.trim().toLowerCase())}`;
}

function readCart(email = localStorage.getItem("jouirDemoUser")) {
  if (!email) return [];
  const cart = JSON.parse(localStorage.getItem(cartStorageKey(email)) || "[]");
  if (!Array.isArray(cart)) return [];
  return cart
    .filter((item) => item && typeof item.productId === "string")
    .map((item) => ({
      productId: item.productId,
      quantity: Math.max(1, Math.floor(Number(item.quantity) || 1)),
    }));
}

function saveCart(email, cart) {
  localStorage.setItem(cartStorageKey(email), JSON.stringify(cart));
}

function cartItemCount(email = localStorage.getItem("jouirDemoUser")) {
  return readCart(email).reduce((total, item) => total + item.quantity, 0);
}

function updateCartBadge() {
  const count = cartItemCount();
  document.querySelectorAll("[data-cart-count]").forEach((badge) => {
    badge.textContent = count;
  });
}

async function addProductToCart(productId, showSuccess = true) {
  const email = localStorage.getItem("jouirDemoUser");
  if (!email) {
    localStorage.setItem("jouirPendingCartProduct", productId);
    window.location.href = "login.html";
    return false;
  }
  const product = products.find((item) => item.id === productId);
  if (!product) {
    toast("This fragrance is no longer available.");
    return false;
  }
  const stock = availableStock(product);
  const cart = readCart(email);
  const existing = cart.find((item) => item.productId === productId);
  if (stock <= 0 || (existing && existing.quantity >= stock)) {
    toast(stock <= 0 ? "This fragrance is out of stock." : "You have added all available stock.");
    return false;
  }
  const quantity = (existing?.quantity || 0) + 1;
  try {
    await apiRequest(`/api/cart/items/${encodeURIComponent(productId)}`, {
      method: "PUT",
      body: { quantity },
    });
    if (existing) existing.quantity = quantity;
    else cart.push({ productId, quantity });
    saveCart(email, cart);
    updateCartBadge();
    if (showSuccess) toast(`${product.name} added to your cart.`);
    return true;
  } catch (error) {
    toast(error.message);
    return false;
  }
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-add-to-cart]");
  if (!button || button.disabled) return;
  void addProductToCart(button.dataset.addToCart);
});

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-order-now]");
  if (!button || button.disabled) return;
  button.disabled = true;
  if (await addProductToCart(button.dataset.orderNow, false)) {
    window.location.href = "cart.html";
    return;
  }
  button.disabled = false;
});

async function continueAsCustomer(email, successMessage) {
  localStorage.setItem("jouirDemoUser", email);
  const pendingProduct = localStorage.getItem("jouirPendingCartProduct");
  if (pendingProduct) {
    localStorage.removeItem("jouirPendingCartProduct");
    if (await addProductToCart(pendingProduct, false)) {
      window.location.href = "cart.html";
      return;
    }
    setTimeout(() => {
      window.location.href = "shop.html";
    }, 1200);
    return;
  }
  toast(successMessage);
  setTimeout(() => {
    window.location.href = "shop.html";
  }, 1200);
}

const loginForm = document.getElementById("login-form");
if (loginForm) {
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = document.getElementById("email").value.trim().toLowerCase();
    const password = document.getElementById("password").value;
    localStorage.removeItem("jouirAdminSession");
    localStorage.removeItem("jouirDemoUser");
    const submitButton = loginForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      const { user } = await apiRequest("/api/auth/login", {
        method: "POST",
        body: { email, password },
      });
      await syncServerUser(user);
      if (user.role === "admin") {
        localStorage.removeItem("jouirPendingCartProduct");
        window.location.href = "admin.html";
        return;
      }
      await continueAsCustomer(user.email, "Welcome back!");
    } catch (error) {
      console.error("Could not log in.", error);
      toast(error.message);
    } finally {
      submitButton.disabled = false;
    }
  });
}

document.getElementById("forgot-link")?.addEventListener("click", async (event) => {
  event.preventDefault();
  const email = window.prompt("Enter the email address for your account:");
  if (!email) return;
  try {
    await apiRequest("/api/auth/forgot-password", {
      method: "POST",
      body: { email: email.trim().toLowerCase() },
    });
    toast("If that account exists, password reset instructions have been sent.");
  } catch (error) {
    toast(error.message);
  }
});

const resetToken = new URLSearchParams(window.location.search).get("resetToken");
if (resetToken && document.getElementById("login-form")) {
  const resetPassword = window.prompt("Enter a new password (at least 8 characters):");
  if (resetPassword) {
    apiRequest("/api/auth/reset-password", {
      method: "POST",
      body: { token: resetToken, password: resetPassword },
    })
      .then(() => {
        toast("Password updated successfully. You can now log in.");
        window.history.replaceState({}, "", "login.html");
      })
      .catch((error) => toast(error.message));
  }
}
document.getElementById("signup-link")?.addEventListener("click", (event) => {
  event.preventDefault();
  window.location.href = "signup.html";
});

const signupForm = document.getElementById("signup-form");
if (signupForm) {
  signupForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = document.getElementById("signup-password").value;
    const confirmation = document.getElementById("confirm-password").value;
    if (password !== confirmation) {
      document
        .getElementById("confirm-password")
        .setCustomValidity("Passwords do not match.");
      signupForm.reportValidity();
      return;
    }
    document.getElementById("confirm-password").setCustomValidity("");
    const email = document.getElementById("signup-email").value.trim().toLowerCase();
    const submitButton = signupForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      const formData = new FormData(signupForm);
      const { user } = await apiRequest("/api/auth/register", {
        method: "POST",
        body: {
          email,
          password,
          firstName: String(formData.get("firstName")).trim(),
          lastName: String(formData.get("lastName")).trim(),
          phone: String(formData.get("phone") || "").trim(),
        },
      });
      await syncServerUser(user);
      await continueAsCustomer(user.email, "Account created. Welcome!");
    } catch (error) {
      console.error("Could not create the customer account.", error);
      toast(error.message);
    } finally {
      submitButton.disabled = false;
    }
  });
  document
    .getElementById("confirm-password")
    .addEventListener("input", (event) => event.target.setCustomValidity(""));
}

const storageDefaults = {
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

function readStoredObject(key, fallback) {
  return JSON.parse(localStorage.getItem(key) || "null") || fallback;
}

function getPickupSchedule(
  shop = readStoredObject("jouirShopInfo", storageDefaults.shop),
) {
  const saved = shop.pickupSchedule || storageDefaults.shop.pickupSchedule;
  const days = Array.isArray(saved.days)
    ? [
        ...new Set(
          saved.days
            .map(Number)
            .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6),
        ),
      ]
    : storageDefaults.shop.pickupSchedule.days;
  const isValidTime = (value) => {
    if (!/^\d{2}:\d{2}$/.test(value)) return false;
    const [hour, minute] = value.split(":").map(Number);
    return hour <= 23 && minute <= 59;
  };
  let openTime = isValidTime(saved.openTime)
    ? saved.openTime
    : storageDefaults.shop.pickupSchedule.openTime;
  let closeTime = isValidTime(saved.closeTime)
    ? saved.closeTime
    : storageDefaults.shop.pickupSchedule.closeTime;
  if (closeTime <= openTime) {
    openTime = storageDefaults.shop.pickupSchedule.openTime;
    closeTime = storageDefaults.shop.pickupSchedule.closeTime;
  }
  return { days, openTime, closeTime };
}

function formatPickupHours(schedule) {
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const days = [...schedule.days].sort((first, second) => first - second);
  if (!days.length) return "No regular pickup days";
  const timeFormat = (value) => {
    if (!/^\d{2}:\d{2}$/.test(value)) return "—";
    const [hour, minute] = value.split(":").map(Number);
    if (hour > 23 || minute > 59) return "—";
    const date = new Date();
    date.setHours(hour, minute, 0, 0);
    return date.toLocaleTimeString("en-PH", {
      hour: "numeric",
      minute: "2-digit",
    });
  };
  const weekdaySet = days.join(",");
  const dayLabel =
    weekdaySet === "1,2,3,4,5,6"
      ? "Monday–Saturday"
      : days.map((day) => dayNames[day]).join(", ");
  return `${dayLabel} · ${timeFormat(schedule.openTime)}–${timeFormat(
    schedule.closeTime,
  )}`;
}

function getPickupSlots(schedule, now = new Date()) {
  const openMinutes = Number(schedule.openTime.slice(0, 2)) * 60 +
    Number(schedule.openTime.slice(3, 5));
  const closeMinutes = Number(schedule.closeTime.slice(0, 2)) * 60 +
    Number(schedule.closeTime.slice(3, 5));
  if (!schedule.days.length || closeMinutes <= openMinutes) return [];

  const dateFormat = new Intl.DateTimeFormat("en-PH", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const timeFormat = new Intl.DateTimeFormat("en-PH", {
    hour: "numeric",
    minute: "2-digit",
  });
  const slots = [];
  for (let offset = 0; offset < 14; offset += 1) {
    const date = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + offset,
    );
    if (!schedule.days.includes(date.getDay())) continue;
    for (
      let startMinutes = openMinutes;
      startMinutes + 60 <= closeMinutes;
      startMinutes += 60
    ) {
      const start = new Date(date);
      start.setHours(Math.floor(startMinutes / 60), startMinutes % 60, 0, 0);
      if (start <= now) continue;
      const end = new Date(start.getTime() + 60 * 60 * 1000);
      slots.push({
        value: start.toISOString(),
        label: `${dateFormat.format(start)} · ${timeFormat.format(start)}–${timeFormat.format(end)}`,
      });
    }
  }
  return slots;
}

function pickupChatMarkup(order, viewer) {
  const messages = Array.isArray(order.messages) ? order.messages : [];
  const renderedMessages = messages.length
    ? messages
        .map((message) => {
          const isAdmin = message.sender === "admin";
          const label = isAdmin
            ? "Jouir Nuage"
            : viewer === "admin"
              ? "Customer"
              : "You";
          const timestamp = new Date(message.createdAt);
          const createdAt = Number.isNaN(timestamp.getTime())
            ? ""
            : timestamp.toLocaleString();
          return `<li class="pickup-chat-message ${isAdmin ? "is-admin" : "is-customer"}"><span>${label}</span><p>${escapeHTML(message.text || "").replace(/\n/g, "<br>")}</p><time>${escapeHTML(createdAt)}</time></li>`;
        })
        .join("")
    : '<li class="pickup-chat-empty">No messages yet. Send a message about pickup.</li>';
  const label = viewer === "admin" ? "Reply to customer" : "Message the shop";
  const buttonLabel = viewer === "admin" ? "SEND REPLY" : "SEND MESSAGE";

  return `<section class="pickup-chat" aria-label="Pickup order chat"><h3>Pickup chat</h3><ol class="pickup-chat-messages" aria-live="polite">${renderedMessages}</ol><form class="pickup-chat-form" data-pickup-chat-form data-order-id="${escapeHTML(order.id)}"><label>${label}<textarea name="message" rows="3" maxlength="500" required></textarea></label><button class="pickup-chat-submit" type="submit">${buttonLabel}</button></form><button class="pickup-chat-delete" type="button" data-delete-pickup-chat="${escapeHTML(order.id)}">DELETE CHAT</button></section>`;
}

function contactChatMarkup(thread, viewer) {
  const replies = Array.isArray(thread.replies) ? thread.replies : [];
  const conversation = [
    {
      sender: "customer",
      text: thread.message,
      createdAt: thread.createdAt,
    },
    ...replies,
  ];
  const renderedMessages = conversation
    .map((message) => {
      const isAdmin = message.sender === "admin";
      const label = isAdmin
        ? "Jouir Nuage"
        : viewer === "admin"
          ? "Customer"
          : "You";
      const timestamp = new Date(message.createdAt);
      const createdAt = Number.isNaN(timestamp.getTime())
        ? ""
        : timestamp.toLocaleString();
      return `<li class="pickup-chat-message ${isAdmin ? "is-admin" : "is-customer"}"><span>${label}</span><p>${escapeHTML(message.text || "").replace(/\n/g, "<br>")}</p><time>${escapeHTML(createdAt)}</time></li>`;
    })
    .join("");
  const label = viewer === "admin" ? "Reply to customer" : "Message the shop";
  const buttonLabel = viewer === "admin" ? "SEND REPLY" : "SEND MESSAGE";

  return `<section class="pickup-chat" aria-label="Contact chat"><h3>Contact chat</h3><ol class="pickup-chat-messages" aria-live="polite">${renderedMessages}</ol><form class="pickup-chat-form" data-contact-chat-form data-thread-id="${escapeHTML(thread.id)}"><label>${label}<textarea name="message" rows="3" maxlength="500" required></textarea></label><button class="pickup-chat-submit" type="submit">${buttonLabel}</button></form></section>`;
}

function unreadPickupChatCount(orders = readStoredObject("jouirPickupOrders", [])) {
  return orders.filter(
    (order) =>
      order.status !== "Collected" &&
      Array.isArray(order.messages) &&
      order.messages.some(
        (message) =>
          message.sender === "customer" && message.readByAdmin !== true,
      ),
  ).length;
}

const cartContent = document.getElementById("cart-content");
if (cartContent) {
  const loginRequired = document.getElementById("cart-login-required");
  const emptyCart = document.getElementById("cart-empty");
  const cartItems = document.getElementById("cart-items");
  const pickupForm = document.getElementById("pickup-reservation-form");
  const pickupSlotSelect = document.getElementById("pickup-slot");
  const pickupSlotHelp = document.getElementById("pickup-slot-help");
  const confirmation = document.getElementById("pickup-confirmation");
  const cartEmail = document.getElementById("cart-account-email");
  const pickupLocation = document.getElementById("pickup-location");
  const cartSubtotal = document.getElementById("cart-subtotal");
  const checkoutButton = pickupForm.querySelector('button[type="submit"]');

  const renderCart = () => {
    const email = localStorage.getItem("jouirDemoUser");
    if (!email) {
      loginRequired.hidden = false;
      emptyCart.hidden = true;
      cartContent.hidden = true;
      cartEmail.textContent = "Log in to reserve items for pickup.";
      return;
    }

    loginRequired.hidden = true;
    cartEmail.textContent = `Signed in as ${email}`;
    const savedCart = readCart(email);
    const availableProducts = readStoredObject("jouirProducts", products);
    const activeOrders = readStoredObject("jouirPickupOrders", []);
    const currentProducts = new Map(
      availableProducts.map((product) => [product.id, product]),
    );
    const validCart = savedCart.filter((item) =>
      currentProducts.has(item.productId),
    );
    if (validCart.length !== savedCart.length) saveCart(email, validCart);
    if (!validCart.length) {
      cartContent.hidden = true;
      emptyCart.hidden = false;
      return;
    }

    emptyCart.hidden = true;
    cartContent.hidden = false;
    const lineProducts = validCart.map((item) => ({
      item,
      product: currentProducts.get(item.productId),
    }));
    const shop = readStoredObject("jouirShopInfo", storageDefaults.shop);
    const slots = getPickupSlots(getPickupSchedule(shop));
    const selectedSlot = pickupSlotSelect.value;
    pickupSlotSelect.replaceChildren(new Option("Choose a pickup time", ""));
    slots.forEach((slot) => {
      pickupSlotSelect.add(new Option(slot.label, slot.value));
    });
    if (slots.some((slot) => slot.value === selectedSlot)) {
      pickupSlotSelect.value = selectedSlot;
    }
    pickupSlotSelect.disabled = !slots.length;
    pickupSlotHelp.textContent = slots.length
      ? `One-hour slots are available during ${formatPickupHours(
          getPickupSchedule(shop),
        )}.`
      : "No pickup slots are available in the next 14 days. Please contact the shop.";
    const itemCount = validCart.reduce(
      (count, item) => count + item.quantity,
      0,
    );
    const subtotal = lineProducts.reduce(
      (total, line) => total + Number(line.product.price) * line.item.quantity,
      0,
    );
    let hasUnavailableItems = false;
    cartItems.innerHTML = lineProducts
      .map(({ item, product }) => {
        const stock = Math.max(0, availableStock(product, activeOrders));
        const unavailable = stock <= 0 || item.quantity > stock;
        if (unavailable) hasUnavailableItems = true;
        const image = product.images?.[0]
          ? `<img src="${escapeHTML(product.images[0])}" alt="${escapeHTML(product.name)}">`
          : `<div class="cart-image-placeholder" aria-hidden="true">JN</div>`;
        return `<article class="cart-item"><a class="cart-item-image" href="${productUrl(product)}">${image}</a><div class="cart-item-main"><span class="product-brand">${escapeHTML(product.brand)}</span><a class="cart-item-name" href="${productUrl(product)}">${escapeHTML(product.name)}</a><p>${money(Number(product.price))} each</p>${unavailable ? '<p class="cart-stock-warning">Not enough stock is available. Remove this item or contact the shop.</p>' : ""}<div class="cart-quantity-controls"><button type="button" data-cart-decrease="${escapeHTML(item.productId)}" aria-label="Decrease quantity" ${item.quantity <= 1 || stock <= 0 ? "disabled" : ""}>−</button><span>${item.quantity}</span><button type="button" data-cart-increase="${escapeHTML(item.productId)}" aria-label="Increase quantity" ${item.quantity >= stock || stock <= 0 ? "disabled" : ""}>+</button><button type="button" class="cart-remove" data-cart-remove="${escapeHTML(item.productId)}" aria-label="Remove ${escapeHTML(product.name)} from cart">REMOVE</button></div></div><strong class="cart-item-total">${money(Number(product.price) * item.quantity)}</strong></article>`;
      })
      .join("");
    document.getElementById("cart-line-count").textContent =
      `${itemCount} item${itemCount === 1 ? "" : "s"}`;
    cartSubtotal.textContent = money(subtotal);
    checkoutButton.disabled = hasUnavailableItems || !slots.length;
    pickupLocation.textContent =
      shop.address || "The shop will confirm the pickup location with you.";
  };

  cartItems.addEventListener("click", async (event) => {
    const removeButton = event.target.closest("[data-cart-remove]");
    const decreaseButton = event.target.closest("[data-cart-decrease]");
    const increaseButton = event.target.closest("[data-cart-increase]");
    const productId =
      removeButton?.dataset.cartRemove ||
      decreaseButton?.dataset.cartDecrease ||
      increaseButton?.dataset.cartIncrease;
    if (!productId) return;
    const email = localStorage.getItem("jouirDemoUser");
    if (!email) return;
    let cart = readCart(email);
    try {
      if (removeButton) {
        await apiRequest(`/api/cart/items/${encodeURIComponent(productId)}`, {
          method: "DELETE",
        });
        cart = cart.filter((item) => item.productId !== productId);
      } else {
        const item = cart.find((entry) => entry.productId === productId);
        const product = readStoredObject("jouirProducts", products).find(
          (entry) => entry.id === productId,
        );
        if (!item || !product) return;
        const activeOrders = readStoredObject("jouirPickupOrders", []);
        const stock = availableStock(product, activeOrders);
        if (decreaseButton && item.quantity > 1) item.quantity -= 1;
        if (increaseButton && item.quantity < stock) item.quantity += 1;
        await apiRequest(`/api/cart/items/${encodeURIComponent(productId)}`, {
          method: "PUT",
          body: { quantity: item.quantity },
        });
      }
      saveCart(email, cart);
      updateCartBadge();
      renderCart();
    } catch (error) {
      toast(error.message);
    }
  });

  pickupForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = localStorage.getItem("jouirDemoUser");
    if (!email) {
      window.location.href = "login.html";
      return;
    }
    const cart = readCart(email);
    const currentProducts = readStoredObject("jouirProducts", products);
    const currentOrders = readStoredObject("jouirPickupOrders", []);
    const shop = readStoredObject("jouirShopInfo", storageDefaults.shop);
    const selectedSlot = pickupSlotSelect.value;
    const availableSlots = getPickupSlots(getPickupSchedule(shop));
    const lineProducts = cart.map((item) => ({
      item,
      product: currentProducts.find((product) => product.id === item.productId),
    }));
    if (
      !cart.length ||
      lineProducts.some(
        ({ item, product }) =>
          !product || availableStock(product, currentOrders) < item.quantity,
      ) ||
      !availableSlots.some((slot) => slot.value === selectedSlot)
    ) {
      toast(
        "Pickup availability has changed. Please review your cart and pickup time.",
      );
      renderCart();
      return;
    }

    const formData = new FormData(pickupForm);
    const selectedPickupSlot = availableSlots.find(
      (slot) => slot.value === selectedSlot,
    );
    checkoutButton.disabled = true;
    try {
      const order = await apiRequest("/api/orders", {
        method: "POST",
        body: {
          customerName: String(formData.get("customerName")).trim(),
          phone: String(formData.get("phone")).trim(),
          pickupSlot: selectedPickupSlot.value,
          pickupSlotLabel: selectedPickupSlot.label,
        },
      });
      await refreshOrderCache();
      saveCart(email, []);
      updateCartBadge();
      cartContent.hidden = true;
      emptyCart.hidden = true;
      confirmation.hidden = false;
      document.getElementById("pickup-order-number").textContent = order.id;
      document.getElementById("pickup-confirmation-location").textContent =
        `Pickup location: ${order.pickupLocation}`;
      document.getElementById("pickup-confirmation-time").textContent =
        `Requested pickup: ${order.pickupSlotLabel}`;
      document.getElementById("pickup-chat-link").href =
        `my-orders.html?order=${encodeURIComponent(order.id)}`;
    } catch (error) {
      toast(error.message);
      renderCart();
    } finally {
      checkoutButton.disabled = false;
    }
  });

  window.addEventListener("storage", (event) => {
    if (
      !event.key ||
      ["jouirPickupOrders", "jouirProducts", "jouirShopInfo"].includes(event.key)
    ) {
      renderCart();
    }
  });
  renderCart();
}

const customerOrdersList = document.getElementById("customer-orders-list");
if (customerOrdersList) {
  const minimizedContactThreadIds = new Set();
  const renderCustomerOrders = () => {
    const expandedCollectedOrderIds = new Set(
      Array.from(
        customerOrdersList.querySelectorAll(
          "details[data-collected-order][open]",
        ),
        (details) => details.dataset.collectedOrder,
      ),
    );
    const activeElement = document.activeElement;
    const activeChatForm =
      activeElement instanceof HTMLTextAreaElement
        ? activeElement.closest("[data-pickup-chat-form], [data-contact-chat-form]")
        : null;
    const activeChatDraft = activeChatForm
      ? {
          orderId: activeChatForm.dataset.orderId,
          threadId: activeChatForm.dataset.threadId,
          value: activeElement.value,
          selectionStart: activeElement.selectionStart,
          selectionEnd: activeElement.selectionEnd,
        }
      : null;
    const email = localStorage.getItem("jouirDemoUser");
    const loginRequired = document.getElementById("my-orders-login-required");
    const emptyState = document.getElementById("my-orders-empty");
    if (!email) {
      loginRequired.hidden = false;
      emptyState.hidden = true;
      customerOrdersList.hidden = true;
      return;
    }

    loginRequired.hidden = true;
    const customerOrders = readStoredObject("jouirPickupOrders", [])
      .filter(
        (order) =>
          String(order.email || "").toLowerCase() === email.toLowerCase(),
      )
      .sort(
        (first, second) =>
          new Date(second.createdAt).getTime() -
          new Date(first.createdAt).getTime(),
      );
    const contactThreads = readStoredObject("jouirSharedMessages", [])
      .filter(
        (thread) =>
          String(thread.email || "").toLowerCase() === email.toLowerCase(),
      )
      .sort(
        (first, second) =>
          new Date(second.createdAt).getTime() -
          new Date(first.createdAt).getTime(),
      );
    const currentContactThreadIds = new Set(
      contactThreads.map((thread) => thread.id),
    );
    minimizedContactThreadIds.forEach((id) => {
      if (!currentContactThreadIds.has(id)) minimizedContactThreadIds.delete(id);
    });
    const hasConversations = customerOrders.length > 0 || contactThreads.length > 0;
    emptyState.hidden = hasConversations;
    customerOrdersList.hidden = !hasConversations;
    const orderMarkup = customerOrders
      .map((order) => {
        const createdAt = new Date(order.createdAt).toLocaleString();
        const orderId = escapeHTML(order.id);
        const items = (order.items || [])
          .map(
            (item) =>
              `<li>${escapeHTML(item.name)} × ${Number(item.quantity)} <span>${money(Number(item.unitPrice) * Number(item.quantity))}</span></li>`,
          )
          .join("");
        const cancelAction =
          order.status === "Pending"
            ? `<div class="customer-order-actions"><button class="customer-order-cancel" type="button" data-cancel-customer-order="${escapeHTML(order.id)}">CANCEL ORDER</button></div>`
            : "";
        const orderDetails = `<div class="pickup-order-heading"><div><span class="admin-message-subject">PICKUP ORDER · ${escapeHTML(order.status)}</span><strong>${escapeHTML(order.customerName)}</strong><span>${escapeHTML(createdAt)}</span></div><div><b>${money(Number(order.total))}</b></div></div><p class="pickup-order-meta">Order ${orderId} · Pickup: ${escapeHTML(order.pickupSlotLabel || order.pickupPreference || "To be scheduled")} · Pay at pickup</p><p class="pickup-order-meta">Pickup location: ${escapeHTML(order.pickupLocation)}</p>${cancelAction}<ul class="pickup-order-items">${items}</ul>${pickupChatMarkup(order, "customer")}`;
        if (order.status === "Collected") {
          return `<details class="pickup-order-card pickup-order-card-collected" id="pickup-order-${orderId}" data-collected-order="${orderId}"${expandedCollectedOrderIds.has(order.id) ? " open" : ""}><summary class="pickup-order-compact-summary"><span class="pickup-order-compact-status">PICKUP ORDER · COLLECTED</span><span class="pickup-order-compact-meta">Order ${orderId} · ${escapeHTML(createdAt)}</span><strong>${money(Number(order.total))}</strong><span class="pickup-order-compact-toggle">VIEW DETAILS</span></summary><div class="pickup-order-collected-details">${orderDetails}</div></details>`;
        }
        return `<article class="pickup-order-card" id="pickup-order-${orderId}">${orderDetails}</article>`;
      })
      .join("");
    const contactMarkup = contactThreads
      .map((thread) => {
        const createdAt = new Date(thread.createdAt).toLocaleString();
        const id = escapeHTML(thread.id);
        const minimized = minimizedContactThreadIds.has(thread.id);
        return `<article class="pickup-order-card customer-contact-card" id="contact-thread-${id}"><div class="pickup-order-heading"><div><span class="admin-message-subject">CONTACT · ${escapeHTML(thread.subject)}</span><strong>${escapeHTML(thread.name)}</strong></div><div class="customer-contact-controls"><time>${escapeHTML(createdAt)}</time><button type="button" class="customer-contact-control" data-minimize-contact-chat="${id}" aria-expanded="${!minimized}" aria-label="${minimized ? "Expand" : "Minimize"} chat" title="${minimized ? "Expand" : "Minimize"} chat">${minimized ? "+" : "−"}</button><button type="button" class="customer-contact-control customer-contact-delete" data-delete-contact-chat="${id}" aria-label="Delete chat" title="Delete chat">×</button></div></div><div class="customer-contact-content"${minimized ? " hidden" : ""}>${thread.productName ? `<p class="pickup-order-meta">Regarding: ${escapeHTML(thread.productName)}</p>` : ""}${contactChatMarkup(thread, "customer")}</div></article>`;
      })
      .join("");
    customerOrdersList.innerHTML = `${customerOrders.length ? '<h2 class="customer-conversations-heading">Pickup orders</h2>' : ""}${orderMarkup}${contactThreads.length ? '<h2 class="customer-conversations-heading">Contact chats</h2>' : ""}${contactMarkup}`;

    if (activeChatDraft) {
      const selector = activeChatDraft.threadId
        ? "[data-contact-chat-form]"
        : "[data-pickup-chat-form]";
      const form = Array.from(customerOrdersList.querySelectorAll(selector)).find(
        (candidate) =>
          candidate.dataset.orderId === activeChatDraft.orderId &&
          candidate.dataset.threadId === activeChatDraft.threadId,
      );
      const textarea = form?.querySelector('textarea[name="message"]');
      if (textarea) {
        textarea.value = activeChatDraft.value;
        textarea.focus({ preventScroll: true });
        textarea.setSelectionRange(
          activeChatDraft.selectionStart,
          activeChatDraft.selectionEnd,
        );
      }
    }

    const requestedOrder = new URLSearchParams(window.location.search).get("order");
    const requestedContact = new URLSearchParams(window.location.search).get("contact");
    const requestedThread = requestedOrder
      ? document.getElementById(`pickup-order-${requestedOrder}`)
      : requestedContact
        ? document.getElementById(`contact-thread-${requestedContact}`)
        : null;
    if (requestedThread) {
      requestedThread.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  customerOrdersList.addEventListener("submit", async (event) => {
    const pickupForm = event.target.closest("[data-pickup-chat-form]");
    const contactForm = event.target.closest("[data-contact-chat-form]");
    if (!pickupForm && !contactForm) return;
    event.preventDefault();
    const form = pickupForm || contactForm;
    const formData = new FormData(form);
    try {
      if (pickupForm) {
        await apiRequest(
          `/api/orders/${encodeURIComponent(pickupForm.dataset.orderId)}/messages`,
          { method: "POST", body: { message: formData.get("message") } },
        );
        pickupForm.querySelector('textarea[name="message"]').value = "";
        await refreshOrderCache();
      } else {
        await apiRequest(
          `/api/contact-threads/${encodeURIComponent(contactForm.dataset.threadId)}/messages`,
          { method: "POST", body: { message: formData.get("message") } },
        );
        contactForm.querySelector('textarea[name="message"]').value = "";
        await refreshContactThreads();
      }
      renderCustomerOrders();
    } catch (error) {
      toast(`Unable to send your message: ${error.message}`);
    }
  });

  customerOrdersList.addEventListener("click", async (event) => {
    const minimizeContactButton = event.target.closest(
      "[data-minimize-contact-chat]",
    );
    if (minimizeContactButton) {
      const threadId = minimizeContactButton.dataset.minimizeContactChat;
      const contactContent = minimizeContactButton
        .closest(".customer-contact-card")
        ?.querySelector(".customer-contact-content");
      if (!contactContent) return;
      const minimized = !contactContent.hidden;
      contactContent.hidden = minimized;
      if (minimized) minimizedContactThreadIds.add(threadId);
      else minimizedContactThreadIds.delete(threadId);
      minimizeContactButton.textContent = minimized ? "+" : "−";
      minimizeContactButton.setAttribute("aria-expanded", String(!minimized));
      minimizeContactButton.setAttribute(
        "aria-label",
        `${minimized ? "Expand" : "Minimize"} chat`,
      );
      minimizeContactButton.title = `${minimized ? "Expand" : "Minimize"} chat`;
      return;
    }

    const cancelOrderButton = event.target.closest("[data-cancel-customer-order]");
    if (cancelOrderButton) {
      if (
        !window.confirm(
          "Cancel this pending order? It will remain in your order history as Cancelled.",
        )
      ) {
        return;
      }

      cancelOrderButton.disabled = true;
      try {
        await apiRequest(
          `/api/orders/${encodeURIComponent(cancelOrderButton.dataset.cancelCustomerOrder)}/cancel`,
          { method: "POST" },
        );
        await refreshOrderCache();
        toast("Your order was cancelled.");
      } catch (error) {
        toast(`Unable to cancel this order: ${error.message}`);
      } finally {
        if (cancelOrderButton.isConnected) cancelOrderButton.disabled = false;
      }
      return;
    }

    const pickupButton = event.target.closest("[data-delete-pickup-chat]");
    const contactButton = event.target.closest("[data-delete-contact-chat]");
    if (!pickupButton && !contactButton) return;
    if (
      !window.confirm(
        "Delete this entire chat for both you and the shop? This cannot be undone.",
      )
    ) {
      return;
    }

    try {
      if (pickupButton) {
        await apiRequest(
          `/api/orders/${encodeURIComponent(pickupButton.dataset.deletePickupChat)}/messages`,
          { method: "DELETE" },
        );
        await refreshOrderCache();
      } else {
        await apiRequest(
          `/api/contact-threads/${encodeURIComponent(contactButton.dataset.deleteContactChat)}`,
          { method: "DELETE" },
        );
        await refreshContactThreads();
      }
      renderCustomerOrders();
      toast("The entire chat was deleted.");
    } catch (error) {
      toast(`Unable to delete this chat: ${error.message}`);
    }
  });

  window.addEventListener("server-orders-updated", renderCustomerOrders);
  window.addEventListener("server-contact-threads-updated", renderCustomerOrders);

  window.addEventListener("storage", (event) => {
    if (
      !event.key ||
      event.key === "jouirPickupOrders" ||
      event.key === "jouirSharedMessages"
    ) {
      renderCustomerOrders();
    }
  });
  renderCustomerOrders();
}

function applyStorefrontSettings() {
  const homepage = readStoredObject("jouirHomepage", storageDefaults.homepage);
  const shop = readStoredObject("jouirShopInfo", storageDefaults.shop);
  const customization = readStoredObject(
    "jouirCustomization",
    storageDefaults.customization,
  );
  const validColor = /^#[0-9a-f]{6}$/i;
  if (validColor.test(customization.accent)) {
    document.documentElement.style.setProperty("--gold", customization.accent);
  }
  if (validColor.test(customization.accentDark)) {
    document.documentElement.style.setProperty(
      "--gold2",
      customization.accentDark,
    );
  }
  if (shop.storeName) {
    document.querySelectorAll(".brand b").forEach((brand) => {
      brand.textContent = shop.storeName.toUpperCase();
    });
  }
  const setText = (id, value) => {
    const element = document.getElementById(id);
    if (element && value) element.textContent = value;
  };
  setText("home-hero-eyebrow", homepage.heroEyebrow);
  setText("home-hero-headline", homepage.heroHeadline);
  setText("home-hero-highlight", homepage.heroHighlight);
  setText("home-hero-description", homepage.heroDescription);
  setText("home-hero-caption", homepage.heroCaption);
  setText("home-banner-eyebrow", homepage.bannerEyebrow);
  const banner = document.getElementById("home-banner-headline");
  if (banner && homepage.bannerHeadline) {
    const lines = homepage.bannerHeadline.split("\n");
    banner.replaceChildren(document.createTextNode(lines[0]));
    if (lines[1]) {
      banner.appendChild(document.createElement("br"));
      banner.appendChild(document.createTextNode(lines[1]));
    }
  }
  setText("home-banner-description", homepage.bannerDescription);
  const email = document.getElementById("contact-email");
  if (email) {
    email.textContent = shop.email || "Email not provided";
    email.href = shop.email ? `mailto:${shop.email}` : "#";
  }
  const phone = document.getElementById("contact-phone");
  if (phone) {
    phone.textContent = shop.phone || "Add your phone number";
    phone.href = shop.phone ? `tel:${shop.phone.replace(/[^\d+]/g, "")}` : "#";
  }
  setText("contact-address", shop.address || "Store details coming soon");
  setText("contact-hours", formatPickupHours(getPickupSchedule(shop)));
  setText("about-hours", formatPickupHours(getPickupSchedule(shop)));
  if (email && shop.storeName) document.title = `Contact — ${shop.storeName}`;
}

applyStorefrontSettings();

const contactProductId = new URLSearchParams(window.location.search).get(
  "product",
);
const contactProduct = products.find((product) => product.id === contactProductId);
const inquiryCard = document.getElementById("contact-product-inquiry");
if (contactProduct && inquiryCard) {
  inquiryCard.hidden = false;
  document.getElementById("contact-product-name").textContent =
    contactProduct.name;
  document.getElementById("contact-product-brand").textContent =
    contactProduct.brand;
  document.getElementById("contact-product-price").textContent = money(
    contactProduct.price,
  );
  document.getElementById("contact-product-link").href = productUrl(contactProduct);
  document.getElementById("contact-product-id").value = contactProduct.id;
  document.getElementById("contact-subject").value = "Product question";
  document.getElementById("contact-message").value =
    `Hello, I'm interested in ${contactProduct.name}. Could you confirm its current availability and share more details before I decide whether to place a pickup order?`;
}

const contactForm = document.getElementById("contact-form");
if (contactForm) {
  const signedInEmail = localStorage.getItem("jouirDemoUser");
  if (signedInEmail) {
    const account = findCustomerAccount(signedInEmail);
    document.getElementById("contact-customer-email").value = signedInEmail;
    if (account) {
      document.getElementById("contact-name").value = [
        account.firstName,
        account.lastName,
      ]
        .filter(Boolean)
        .join(" ");
    }
  }

  contactForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!signedInEmail || localStorage.getItem("jouirAdminSession") === "true") {
      toast("Please log in or sign up as a customer before sending an inquiry.");
      return;
    }

    const formData = new FormData(contactForm);
    try {
      const thread = await apiRequest("/api/contact-threads", {
        method: "POST",
        body: {
          subject: formData.get("subject"),
          productId: formData.get("productId"),
          message: formData.get("message"),
        },
      });
      await refreshContactThreads();
      contactForm.reset();
      window.location.href = `my-orders.html?contact=${encodeURIComponent(thread.id)}`;
    } catch (error) {
      toast(`Unable to send your inquiry: ${error.message}`);
    }
  });
}

const adminPage = document.body.classList.contains("admin-page");
if (adminPage && localStorage.getItem("jouirAdminSession") !== "true") {
  window.location.replace("login.html");
}

if (adminPage && localStorage.getItem("jouirAdminSession") === "true") {
  const messages = () => readStoredObject("jouirSharedMessages", []);
  const homepage = () =>
    readStoredObject("jouirHomepage", storageDefaults.homepage);
  const shopInfo = () => readStoredObject("jouirShopInfo", storageDefaults.shop);
  const customization = () =>
    readStoredObject(
      "jouirCustomization",
      storageDefaults.customization,
    );
  const currentPage = document.body.dataset.adminPage || "dashboard";
  const nav = document.getElementById("admin-navigation");
  const navigationItems = [
    { page: "dashboard", label: "1. Dashboard", href: "admin.html" },
    {
      page: "products",
      label: "2. Manage Products",
      href: "admin-products.html",
    },
    {
      page: "customization",
      label: "3. Website Customization",
      href: "admin-customization.html",
    },
    {
      page: "homepage",
      label: "4. Homepage and Banners",
      href: "admin-homepage.html",
    },
    {
      page: "shop-info",
      label: "5. Shop Information",
      href: "admin-shop-info.html",
    },
    {
      page: "preview",
      label: "6. Preview Website",
      href: "admin-preview.html",
      target: "_blank",
    },
    {
      page: "orders",
      label: "7. Pickup Orders",
      href: "admin-orders.html",
    },
  ];
  navigationItems.forEach((item) => {
    const link = document.createElement("a");
    link.href = item.href;
    link.textContent = item.label;
    if (item.page === currentPage) {
      link.classList.add("active");
      link.setAttribute("aria-current", "page");
    }
    if (item.target) {
      link.target = item.target;
      link.rel = "noopener";
    }
    nav.appendChild(link);
  });
  const messagesLink = document.getElementById("admin-messages-link");
  const updateMessageCount = () => {
    const unreadCount = messages().filter((message) => !message.read).length;
    const badge = document.getElementById("admin-message-count");
    if (badge) badge.textContent = unreadCount;
    if (messagesLink && currentPage === "messages") {
      messagesLink.classList.add("active");
    }
  };
  updateMessageCount();
  document.getElementById("admin-logout").addEventListener("click", async () => {
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
      localStorage.removeItem("jouirAdminSession");
      window.location.href = "login.html";
    } catch (error) {
      toast(`Could not log out: ${error.message}`);
    }
  });

  const productForm = document.getElementById("admin-product-form");
  const productList = document.getElementById("admin-product-list");
  const fillForm = (form, values) => {
    Object.entries(values).forEach(([key, value]) => {
      if (form.elements.namedItem(key)) form.elements.namedItem(key).value = value;
    });
  };
  const dashboardProducts = document.getElementById("dashboard-products");
  if (dashboardProducts) {
    const updateDashboardStats = () => {
      const currentProducts = readStoredObject("jouirProducts", defaultProducts);
      const currentOrders = readStoredObject("jouirPickupOrders", []);
      const currentMessages = messages();
      const collectedOrders = currentOrders.filter(
        (order) => order.status === "Collected",
      );
      const totalSales = collectedOrders.reduce(
        (total, order) => total + Number(order.total),
        0,
      );
      const today = new Date().toDateString();
      const todaysSales = collectedOrders
        .filter(
          (order) =>
            order.collectedAt &&
            new Date(order.collectedAt).toDateString() === today,
        )
        .reduce((total, order) => total + Number(order.total), 0);
      const productsSold = collectedOrders.reduce(
        (total, order) =>
          total +
          (order.items || []).reduce(
            (orderTotal, item) => orderTotal + Number(item.quantity),
            0,
          ),
        0,
      );
      const lowStockProducts = currentProducts
        .map((product) => ({
          product,
          available: availableStock(product, currentOrders),
        }))
        .filter((entry) => entry.available <= lowStockThreshold);
      dashboardProducts.textContent = currentProducts.length;
      document.getElementById("dashboard-messages").textContent =
        currentMessages.length;
      document.getElementById("dashboard-unread").textContent =
        currentMessages.filter((message) => !message.read).length;
      document.getElementById("dashboard-open-orders").textContent =
        currentOrders.filter(
          (order) => order.status !== "Collected" && order.status !== "Cancelled",
        ).length;
      document.getElementById("dashboard-sales").textContent = money(totalSales);
      document.getElementById("dashboard-todays-sales").textContent =
        money(todaysSales);
      document.getElementById("dashboard-products-sold").textContent =
        productsSold.toLocaleString("en-PH");
      document.getElementById("dashboard-unread-pickup").textContent =
        unreadPickupChatCount(currentOrders);
      document.getElementById("dashboard-low-stock").textContent =
        lowStockProducts.length;
      document.getElementById("dashboard-low-stock-list").innerHTML =
        lowStockProducts.length
          ? lowStockProducts
              .map(
                ({ product, available }) =>
                  `<li><span>${escapeHTML(product.name)}</span><strong>${available} available</strong></li>`,
              )
              .join("")
          : "<li>No products are at or below the low-stock threshold.</li>";
    };
    updateDashboardStats();
    window.addEventListener("storage", (event) => {
      if (
        !event.key ||
        ["jouirProducts", "jouirPickupOrders", "jouirSharedMessages"].includes(event.key)
      ) {
        updateDashboardStats();
      }
    });
    window.addEventListener("server-products-updated", updateDashboardStats);
    window.addEventListener("server-orders-updated", updateDashboardStats);
    window.addEventListener(
      "server-contact-threads-updated",
      updateDashboardStats,
    );
  }

  if (productForm && productList) {
    const productInputs = {
      id: document.getElementById("admin-product-id"),
      name: document.getElementById("admin-product-name"),
      brand: document.getElementById("admin-product-brand"),
      category: document.getElementById("admin-product-category"),
      price: document.getElementById("admin-product-price"),
      stock: document.getElementById("admin-product-stock"),
      size: document.getElementById("admin-product-size"),
      tag: document.getElementById("admin-product-tag"),
      image: document.getElementById("admin-product-image"),
      notes: document.getElementById("admin-product-notes"),
      description: document.getElementById("admin-product-description"),
    };
    const renderProducts = () => {
      const currentProducts = readStoredObject("jouirProducts", defaultProducts);
      document.getElementById("admin-product-count").textContent =
        `${currentProducts.length} total`;
      productList.innerHTML = currentProducts
        .map(
          (product) =>
            `<tr><td><strong>${escapeHTML(product.name)}</strong><small>${escapeHTML(product.brand)}</small></td><td>${escapeHTML(product.category)}</td><td>${money(Number(product.price))}</td><td>${Number(product.stock ?? 10)}</td><td><button class="table-action" type="button" data-edit-product="${escapeHTML(product.id)}">Edit</button><button class="table-action danger" type="button" data-delete-product="${escapeHTML(product.id)}">Remove</button></td></tr>`,
        )
        .join("");
    };
    const resetProductForm = () => {
      productForm.reset();
      productInputs.id.value = "";
      document.getElementById("product-form-title").textContent =
        "Add a fragrance";
      document.getElementById("save-product-button").textContent =
        "SAVE PRODUCT ↗";
      document.getElementById("cancel-product-edit").hidden = true;
    };
    productForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const currentProducts = readStoredObject("jouirProducts", defaultProducts);
      const editingId = productInputs.id.value;
      const name = productInputs.name.value.trim();
      const generatedId =
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || `fragrance-${Date.now()}`;
      const product = {
        ...(currentProducts.find((item) => item.id === editingId) || {}),
        id:
          editingId ||
          (currentProducts.some((item) => item.id === generatedId)
            ? `${generatedId}-${Date.now()}`
            : generatedId),
        name,
        brand: "Jouir Nuage",
        category: productInputs.category.value,
        price: Number(productInputs.price.value),
        stock: Number(productInputs.stock.value),
        tag: productInputs.tag.value.trim() || "NEW",
        images: productInputs.image.value.trim()
          ? [productInputs.image.value.trim()]
          : [],
        notes: productInputs.notes.value.trim() || "A distinctive fragrance",
        profile:
          currentProducts.find((item) => item.id === editingId)?.profile ||
          "Discover the fragrance profile",
        sizes: productInputs.size.value.trim(),
        description:
          productInputs.description.value.trim() ||
          "Discover this fragrance from Jouir Nuage.",
      };
      const saveButton = document.getElementById("save-product-button");
      saveButton.disabled = true;
      try {
        if (editingId) {
          await apiRequest(
            `/api/admin/products/${encodeURIComponent(editingId)}`,
            { method: "PUT", body: product },
          );
        } else {
          await apiRequest("/api/admin/products", {
            method: "POST",
            body: product,
          });
        }
        await refreshProducts();
        resetProductForm();
        renderProducts();
        toast(editingId ? "Product updated." : "Product added to your shop.");
      } catch (error) {
        toast(`Unable to save product: ${error.message}`);
      } finally {
        saveButton.disabled = false;
      }
    });
    document
      .getElementById("cancel-product-edit")
      .addEventListener("click", resetProductForm);
    productList.addEventListener("click", async (event) => {
      const editButton = event.target.closest("[data-edit-product]");
      const deleteButton = event.target.closest("[data-delete-product]");
      const currentProducts = readStoredObject("jouirProducts", defaultProducts);
      if (editButton) {
        const product = currentProducts.find(
          (item) => item.id === editButton.dataset.editProduct,
        );
        if (!product) return;
        productInputs.id.value = product.id;
        productInputs.name.value = product.name;
        productInputs.brand.value = product.brand;
        productInputs.category.value = product.category;
        productInputs.price.value = product.price;
        productInputs.stock.value = product.stock ?? 10;
        productInputs.size.value = product.sizes || "250 ml";
        productInputs.tag.value = product.tag;
        productInputs.image.value = product.images[0] || "";
        productInputs.notes.value = product.notes;
        productInputs.description.value = product.description;
        document.getElementById("product-form-title").textContent =
          "Edit fragrance";
        document.getElementById("save-product-button").textContent =
          "UPDATE PRODUCT ↗";
        document.getElementById("cancel-product-edit").hidden = false;
        productForm.scrollIntoView({ behavior: "smooth" });
      }
      if (deleteButton) {
        try {
          await apiRequest(
            `/api/admin/products/${encodeURIComponent(deleteButton.dataset.deleteProduct)}`,
            { method: "DELETE" },
          );
          await refreshProducts();
          renderProducts();
          toast("Product removed from your shop.");
        } catch (error) {
          toast(`Unable to remove product: ${error.message}`);
        }
      }
    });
    renderProducts();
    window.addEventListener("server-products-updated", renderProducts);
  }

  const homepageForm = document.getElementById("homepage-form");
  if (homepageForm) {
    fillForm(homepageForm, homepage());
    homepageForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(homepageForm).entries());
      try {
        await saveStoreSetting("homepage", values);
        toast("Homepage and banner content saved.");
      } catch (error) {
        toast(`Unable to save homepage: ${error.message}`);
      }
    });
  }
  const shopInfoForm = document.getElementById("shop-info-form");
  if (shopInfoForm) {
    const savedShopInfo = shopInfo();
    const schedule = getPickupSchedule(savedShopInfo);
    fillForm(shopInfoForm, savedShopInfo);
    shopInfoForm
      .querySelectorAll('input[name="pickupDay"]')
      .forEach((input) => {
        input.checked = schedule.days.includes(Number(input.value));
      });
    document.getElementById("pickup-open-time").value = schedule.openTime;
    document.getElementById("pickup-close-time").value = schedule.closeTime;
    const updateScheduleSummary = () => {
      const selectedDays = [
        ...shopInfoForm.querySelectorAll('input[name="pickupDay"]:checked'),
      ].map((input) => Number(input.value));
      const selectedSchedule = {
        days: selectedDays,
        openTime: document.getElementById("pickup-open-time").value,
        closeTime: document.getElementById("pickup-close-time").value,
      };
      if (
        !selectedDays.length ||
        !selectedSchedule.openTime ||
        !selectedSchedule.closeTime
      ) {
        document.getElementById("pickup-schedule-summary").textContent =
          "Choose at least one day and valid opening and closing times.";
        return;
      }
      document.getElementById("pickup-schedule-summary").textContent =
        `Customer hours: ${formatPickupHours(selectedSchedule)} · One-hour pickup slots`;
    };
    shopInfoForm.addEventListener("change", updateScheduleSummary);
    updateScheduleSummary();
    shopInfoForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(shopInfoForm).entries());
      delete values.pickupDay;
      const pickupSchedule = {
        days: [
          ...shopInfoForm.querySelectorAll('input[name="pickupDay"]:checked'),
        ].map((input) => Number(input.value)),
        openTime: document.getElementById("pickup-open-time").value,
        closeTime: document.getElementById("pickup-close-time").value,
      };
      if (!pickupSchedule.days.length) {
        toast("Choose at least one pickup day.");
        return;
      }
      if (pickupSchedule.openTime >= pickupSchedule.closeTime) {
        toast("Closing time must be later than opening time.");
        return;
      }
      values.pickupSchedule = pickupSchedule;
      values.hours = formatPickupHours(pickupSchedule);
      try {
        await saveStoreSetting("shop", values);
        updateScheduleSummary();
        toast("Shop information saved.");
      } catch (error) {
        toast(`Unable to save shop information: ${error.message}`);
      }
    });
  }
  const customizationForm = document.getElementById("customization-form");
  if (customizationForm) {
    fillForm(customizationForm, customization());
    const saveCustomization = async () => {
      const values = Object.fromEntries(
        new FormData(customizationForm).entries(),
      );
      await saveStoreSetting("customization", values);
      document.documentElement.style.setProperty("--gold", values.accent);
      document.documentElement.style.setProperty(
        "--gold2",
        values.accentDark,
      );
    };
    customizationForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        await saveCustomization();
        toast("Website colors saved.");
      } catch (error) {
        toast(`Unable to save website colors: ${error.message}`);
      }
    });
    document
      .getElementById("preview-customization")
      .addEventListener("click", async () => {
        try {
          await saveCustomization();
          window.open("admin-preview.html", "_blank", "noopener");
        } catch (error) {
          toast(`Unable to save website colors: ${error.message}`);
        }
      });
  }

  const messageList = document.getElementById("admin-messages-list");
  if (messageList) {
    const minimizedMessageIds = new Set();
    const renderMessages = () => {
      const currentMessages = messages();
      const currentMessageIds = new Set(
        currentMessages.map((message) => message.id),
      );
      minimizedMessageIds.forEach((id) => {
        if (!currentMessageIds.has(id)) minimizedMessageIds.delete(id);
      });
      const unread = currentMessages.filter((message) => !message.read).length;
      const emptyState = document.getElementById("no-messages");
      const messageCount = document.getElementById("message-count");
      if (messageCount) messageCount.textContent = unread;
      if (emptyState) emptyState.hidden = currentMessages.length > 0;
      messageList.innerHTML = currentMessages
        .map((message) => {
          const date = new Date(message.createdAt).toLocaleString();
          const minimized = minimizedMessageIds.has(message.id);
          const id = escapeHTML(message.id);
          return `<article class="admin-message${message.read ? " is-read" : ""}"><div class="admin-message-heading"><div><span class="admin-message-subject">${escapeHTML(message.subject)}</span><strong>${escapeHTML(message.name)}</strong><span class="admin-contact-email">${escapeHTML(message.email)}</span></div><div class="admin-message-card-controls"><time>${escapeHTML(date)}</time><button type="button" class="admin-message-control admin-message-minimize" data-minimize-message="${id}" aria-expanded="${!minimized}" aria-label="${minimized ? "Expand" : "Minimize"} chat" title="${minimized ? "Expand" : "Minimize"} chat">${minimized ? "+" : "−"}</button><button type="button" class="admin-message-control admin-message-delete" data-delete-message="${id}" aria-label="Delete chat" title="Delete chat">×</button></div></div><div class="admin-message-content"${minimized ? " hidden" : ""}>${message.productName ? `<p class="admin-message-product">Regarding: ${escapeHTML(message.productName)}</p>` : ""}${contactChatMarkup(message, "admin")}<div class="admin-message-actions"><button type="button" class="table-action" data-toggle-message="${id}">${message.read ? "Mark unread" : "Mark read"}</button></div></div></article>`;
        })
        .join("");
    };
    messageList.addEventListener("submit", async (event) => {
      const form = event.target.closest("[data-contact-chat-form]");
      if (!form) return;
      event.preventDefault();
      const formData = new FormData(form);
      try {
        await apiRequest(
          `/api/admin/contact-threads/${encodeURIComponent(form.dataset.threadId)}/messages`,
          { method: "POST", body: { message: formData.get("message") } },
        );
        await refreshContactThreads();
      } catch (error) {
        toast(`Unable to send the reply: ${error.message}`);
      }
    });
    messageList.addEventListener("click", async (event) => {
      const minimizeButton = event.target.closest("[data-minimize-message]");
      const toggleButton = event.target.closest("[data-toggle-message]");
      const deleteButton = event.target.closest("[data-delete-message]");
      if (minimizeButton) {
        const messageId = minimizeButton.dataset.minimizeMessage;
        const messageContent = minimizeButton
          .closest(".admin-message")
          ?.querySelector(".admin-message-content");
        if (!messageContent) return;
        const minimized = !messageContent.hidden;
        messageContent.hidden = minimized;
        if (minimized) minimizedMessageIds.add(messageId);
        else minimizedMessageIds.delete(messageId);
        minimizeButton.textContent = minimized ? "+" : "−";
        minimizeButton.setAttribute("aria-expanded", String(!minimized));
        minimizeButton.setAttribute(
          "aria-label",
          `${minimized ? "Expand" : "Minimize"} chat`,
        );
        minimizeButton.title = `${minimized ? "Expand" : "Minimize"} chat`;
        return;
      }
      if (
        deleteButton &&
        !window.confirm(
          "Delete this entire chat for both the customer and the shop? This cannot be undone.",
        )
      ) {
        return;
      }
      try {
        if (toggleButton) {
          const thread = messages().find(
            (message) => message.id === toggleButton.dataset.toggleMessage,
          );
          if (!thread) return;
          await apiRequest(
            `/api/admin/contact-threads/${encodeURIComponent(thread.id)}`,
            { method: "PATCH", body: { read: !thread.read } },
          );
        } else if (deleteButton) {
          await apiRequest(
            `/api/admin/contact-threads/${encodeURIComponent(deleteButton.dataset.deleteMessage)}`,
            { method: "DELETE" },
          );
        } else {
          return;
        }
        await refreshContactThreads();
      } catch (error) {
        toast(`Unable to update the inquiry: ${error.message}`);
      }
    });
    window.addEventListener("server-contact-threads-updated", () => {
      renderMessages();
      updateMessageCount();
    });
    window.addEventListener("storage", (event) => {
      if (!event.key || event.key === "jouirSharedMessages") {
        renderMessages();
        updateMessageCount();
      }
    });
    renderMessages();
  }
  const orderList = document.getElementById("admin-orders-list");
  if (orderList) {
    const orders = () => readStoredObject("jouirPickupOrders", []);
    let markingPickupMessagesRead = false;
    const nextStatus = {
      Pending: "Confirmed",
      Confirmed: "Ready for Pickup",
      "Ready for Pickup": "Collected",
    };
    const renderOrders = () => {
      const currentOrders = orders();
      const unreadOrderIds = currentOrders
        .filter(
          (order) =>
            order.status !== "Collected" &&
            Array.isArray(order.messages) &&
            order.messages.some(
              (message) =>
                message.sender === "customer" && message.readByAdmin !== true,
            ),
        )
        .map((order) => order.id);
      if (unreadOrderIds.length && !markingPickupMessagesRead) {
        markingPickupMessagesRead = true;
        Promise.all(
          unreadOrderIds.map((orderId) =>
            apiRequest(
              `/api/admin/orders/${encodeURIComponent(orderId)}/messages/read`,
              { method: "PATCH" },
            ),
          ),
        )
          .then(() => refreshOrderCache())
          .catch((error) =>
            toast(`Unable to mark pickup messages as read: ${error.message}`),
          )
          .finally(() => {
            markingPickupMessagesRead = false;
          });
      }
      const visibleOrders = currentOrders.filter(
        (order) => order.status !== "Collected",
      );
      const emptyState = document.getElementById("no-pickup-orders");
      if (emptyState) emptyState.hidden = visibleOrders.length > 0;
      orderList.innerHTML = visibleOrders
        .map((order) => {
          const createdAt = new Date(order.createdAt).toLocaleString();
          const items = (order.items || [])
            .map(
              (item) =>
                `<li>${escapeHTML(item.name)} × ${Number(item.quantity)} <span>${money(Number(item.unitPrice) * Number(item.quantity))}</span></li>`,
            )
            .join("");
          const next = nextStatus[order.status];
          const nextActionStyle =
            order.status === "Pending"
              ? "confirm"
              : order.status === "Confirmed"
                ? "ready"
                : "collected";
          const actions =
            order.status === "Cancelled"
              ? `<button type="button" class="table-action danger" data-delete-order="${escapeHTML(order.id)}">Delete cancelled order</button>`
              : next
                ? `<button type="button" class="table-action order-action order-action-${nextActionStyle}" data-advance-order="${escapeHTML(order.id)}">${order.status === "Pending" ? "Confirm order" : order.status === "Confirmed" ? "Mark ready for pickup" : "Mark collected"}</button><button type="button" class="table-action danger order-action order-action-cancel" data-cancel-order="${escapeHTML(order.id)}">${order.stockReserved || order.stockDeducted ? "Cancel and restock" : "Cancel order"}</button>`
              : "";
          return `<article class="pickup-order-card"><div class="pickup-order-heading"><div><span class="admin-message-subject">PICKUP ORDER · ${escapeHTML(order.status)}</span><strong>${escapeHTML(order.customerName)}</strong><a href="mailto:${encodeURIComponent(order.email)}">${escapeHTML(order.email)}</a><span>${escapeHTML(order.phone)}</span></div><div><b>${money(Number(order.total))}</b><time>${escapeHTML(createdAt)}</time></div></div><p class="pickup-order-meta">Order ${escapeHTML(order.id)} · Pickup: ${escapeHTML(order.pickupSlotLabel || order.pickupPreference || "To be scheduled")} · Pay at pickup</p><p class="pickup-order-meta">Pickup location: ${escapeHTML(order.pickupLocation)}</p><ul class="pickup-order-items">${items}</ul><div class="admin-message-actions">${actions}</div>${pickupChatMarkup(order, "admin")}</article>`;
        })
        .join("");
    };

    orderList.addEventListener("submit", async (event) => {
      const form = event.target.closest("[data-pickup-chat-form]");
      if (!form) return;
      event.preventDefault();
      const formData = new FormData(form);
      try {
        await apiRequest(
          `/api/admin/orders/${encodeURIComponent(form.dataset.orderId)}/messages`,
          { method: "POST", body: { message: formData.get("message") } },
        );
        await refreshOrderCache();
      } catch (error) {
        toast(`Unable to send the reply: ${error.message}`);
      }
    });

    orderList.addEventListener("click", async (event) => {
      const deleteChatButton = event.target.closest("[data-delete-pickup-chat]");
      const deleteOrderButton = event.target.closest("[data-delete-order]");
      const advanceButton = event.target.closest("[data-advance-order]");
      const cancelButton = event.target.closest("[data-cancel-order]");
      if (deleteChatButton) {
        if (!window.confirm("Delete this pickup chat for both parties?")) {
          return;
        }
        try {
          await apiRequest(
            `/api/admin/orders/${encodeURIComponent(deleteChatButton.dataset.deletePickupChat)}/messages`,
            { method: "DELETE" },
          );
          await refreshOrderCache();
          toast("The pickup chat was deleted.");
        } catch (error) {
          toast(`Unable to delete the pickup chat: ${error.message}`);
        }
        return;
      }
      if (deleteOrderButton) {
        const orderId = deleteOrderButton.dataset.deleteOrder;
        const order = orders().find((item) => item.id === orderId);
        if (!order || order.status !== "Cancelled") {
          toast("Only cancelled orders can be deleted.");
          return;
        }
        if (
          !window.confirm(
            "Delete this cancelled order and its pickup chat? This cannot be undone.",
          )
        ) {
          return;
        }
        try {
          await apiRequest(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
            method: "DELETE",
          });
          await refreshOrderCache();
          toast("Cancelled order deleted.");
        } catch (error) {
          toast(error.message);
        }
        return;
      }
      if (!advanceButton && !cancelButton) return;
      const orderId =
        advanceButton?.dataset.advanceOrder || cancelButton?.dataset.cancelOrder;
      const order = orders().find((item) => item.id === orderId);
      if (!order) return;
      const status = cancelButton ? "Cancelled" : nextStatus[order.status];
      if (!status) return;
      try {
        await apiRequest(
          `/api/admin/orders/${encodeURIComponent(orderId)}`,
          { method: "PATCH", body: { status } },
        );
        await refreshOrderCache();
      } catch (error) {
        toast(error.message);
      }
    });

    window.addEventListener("storage", (event) => {
      if (!event.key || event.key === "jouirPickupOrders") renderOrders();
    });
    window.addEventListener("server-orders-updated", renderOrders);
    renderOrders();
  }
  const previewFrame = document.getElementById("store-preview-frame");
  if (previewFrame) {
    previewFrame.src = `index.html?preview=${Date.now()}`;
  }
}

if (localStorage.getItem("jouirAdminSession") !== "true") {
  document.querySelectorAll(".header-actions").forEach((actions) => {
    const email = localStorage.getItem("jouirDemoUser");
    actions.replaceChildren();
    const cartLink = document.createElement("a");
    cartLink.className = "outline-btn cart-link";
    cartLink.href = "cart.html";
    cartLink.appendChild(document.createTextNode("CART "));
    const count = document.createElement("span");
    count.className = "cart-count";
    count.dataset.cartCount = "";
    count.textContent = cartItemCount(email);
    cartLink.appendChild(count);
    actions.appendChild(cartLink);

    if (email) {
      const status = document.createElement("span");
      status.className = "account-status";
      const label = document.createElement("b");
      label.textContent = "ACCOUNT";
      const accountEmail = document.createElement("span");
      accountEmail.className = "account-email";
      accountEmail.textContent = email;
      status.append(label, accountEmail);
      const logout = document.createElement("button");
      logout.className = "account-logout";
      logout.type = "button";
      logout.textContent = "LOG OUT";
      logout.addEventListener("click", async () => {
        try {
          await apiRequest("/api/auth/logout", { method: "POST" });
          localStorage.removeItem("jouirDemoUser");
          window.location.href = "index.html";
        } catch (error) {
          toast(`Could not log out: ${error.message}`);
        }
      });
      actions.append(status, logout);
    } else {
      const login = document.createElement("a");
      login.className = "outline-btn";
      login.href = "login.html";
      const arrow = document.createElement("span");
      arrow.textContent = "↗";
      login.append("Log In ", arrow);
      actions.appendChild(login);
    }
  });
  if (localStorage.getItem("jouirDemoUser")) addCustomerNavigationLinks();
  updateCartBadge();
  window.addEventListener("storage", updateCartBadge);
}

document.body.classList.add("app-ready");
document.body.setAttribute("aria-busy", "false");
})();
