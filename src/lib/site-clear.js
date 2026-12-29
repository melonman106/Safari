// Clear the cookies, storage, databases, and cache stored for one website.
//
// The proxy keeps website data on this browser's own origin:
// - Cookies live in the controller's CookieJar and in IndexedDB
//   (__scramjet_controller / state / cookies) as a JSON cookie dump.
// - localStorage, sessionStorage, IndexedDB, and Cache Storage entries are
//   prefixed with the site origin and "@" (for example
//   "https://www.example.com@settings" or "https://example.com@cache-name").
// - Proxied HTTP responses can live in the "scramjet-http-cache-v2" cache,
//   keyed by the real URL inside a fake sj-cache.invalid address.
// Every removal is matched by host, so other websites keep their data.
// Cookies set for a parent domain (for example .example.com when clearing
// www.example.com) are removed too, because the browser sends them to the site.

const COOKIE_DB = "__scramjet_controller";
const COOKIE_STORE = "state";
const COOKIE_KEY = "cookies";
const HTTP_CACHE = "scramjet-http-cache-v2";
const HTTP_CACHE_HOST = "sj-cache.invalid";

function cleanHost(hostname) {
  let host = String(hostname || "").trim().toLowerCase();
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    return end > 0 ? host.slice(0, end + 1) : "";
  }
  host = host.replace(/:\d+$/, "");
  return host.replace(/^\.+|\.+$/g, "");
}

// Keep the exact hostname. Stripping "www." would turn "www.gov.uk" into the
// public suffix "gov.uk" and clearing it could erase unrelated sites.
export function siteKeyFromHost(hostname) {
  return cleanHost(hostname);
}

function looksLikeHost(host) {
  if (!host || host.length > 253) return false;
  if (host.startsWith("[")) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  if (!host.includes(".")) return false;
  return host
    .split(".")
    .every((label) => label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label));
}

// Accept "example.com", "www.example.com/path", or a full http(s) URL.
export function siteFromInput(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    const host = cleanHost(url.hostname);
    return looksLikeHost(host) ? siteKeyFromHost(host) : "";
  } catch {
    return "";
  }
}

// True for the site itself, its "www." host, and any subdomain of the site.
export function hostMatchesSite(hostname, site) {
  const host = cleanHost(hostname);
  if (!host || !site) return false;
  return host === site || host.endsWith(`.${site}`);
}

export function urlMatchesSite(url, site) {
  if (!site) return false;
  try {
    return hostMatchesSite(new URL(url).hostname, site);
  } catch {
    return false;
  }
}

function originFromPrefixed(name) {
  if (typeof name !== "string") return "";
  const at = name.indexOf("@");
  if (at <= 0) return "";
  const origin = name.slice(0, at);
  return /^https?:\/\//i.test(origin) ? origin : "";
}

function hostFromOrigin(origin) {
  try {
    return new URL(origin).hostname;
  } catch {
    return "";
  }
}

function prefixedMatchesSite(name, site) {
  const origin = originFromPrefixed(name);
  return Boolean(origin) && hostMatchesSite(hostFromOrigin(origin), site);
}

function prefixedSiteKey(name) {
  const origin = originFromPrefixed(name);
  const host = origin ? hostFromOrigin(origin) : "";
  return host ? siteKeyFromHost(host) : "";
}

function safeStorage(kind) {
  try {
    return typeof globalThis[kind] !== "undefined" ? globalThis[kind] : null;
  } catch {
    return null;
  }
}

function storageKeys(storage) {
  const keys = [];
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key !== null) keys.push(key);
    }
  } catch {
    // Storage is unavailable.
  }
  return keys;
}

function parseCookieDump(dump) {
  try {
    const cookies = JSON.parse(dump || "{}");
    return cookies && typeof cookies === "object" ? cookies : {};
  } catch {
    return {};
  }
}

function cookieDomain(cookie) {
  return cleanHost(cookie?.domain || "");
}

function isIpv4(host) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
}

function cookieMatchesSite(cookie, site) {
  const domain = cookieDomain(cookie);
  if (!domain) return false;
  if (hostMatchesSite(domain, site)) return true;
  // Only domain cookies reach subdomains. A host-only cookie for a parent
  // domain is never sent to this site, so it must stay.
  return cookie?.hostOnly === false && !isIpv4(site) && site.endsWith(`.${domain}`);
}

// Read the cookie store without a controller (for example, before boot ends).
function openCookieDb() {
  return new Promise((resolve, reject) => {
    let request;
    try {
      request = indexedDB.open(COOKIE_DB, 1);
    } catch (error) {
      reject(error);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(COOKIE_STORE)) db.createObjectStore(COOKIE_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("cookie-db"));
  });
}

async function readPersistedCookieState() {
  if (typeof indexedDB === "undefined") return null;
  let db;
  try {
    db = await openCookieDb();
  } catch {
    return null;
  }
  try {
    const state = await new Promise((resolve, reject) => {
      const tx = db.transaction(COOKIE_STORE, "readonly");
      const request = tx.objectStore(COOKIE_STORE).get(COOKIE_KEY);
      let value;
      request.onsuccess = () => {
        value = request.result;
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(tx.error);
    });
    if (!state || typeof state.cookies !== "string") return { updatedAt: 0, cookies: "{}" };
    return { updatedAt: Number(state.updatedAt) || 0, cookies: state.cookies };
  } catch {
    return null;
  } finally {
    try {
      db.close();
    } catch {
      // Already closed.
    }
  }
}

async function readCookies(controller) {
  if (controller?.cookieJar?.dump) {
    try {
      return parseCookieDump(controller.cookieJar.dump());
    } catch {
      // Fall back to the saved copy below.
    }
  }
  const state = await readPersistedCookieState();
  return state ? parseCookieDump(state.cookies) : {};
}

function realUrlFromCacheRequest(request) {
  try {
    const url = new URL(typeof request === "string" ? request : request.url);
    if (url.hostname !== HTTP_CACHE_HOST) return "";
    return decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  } catch {
    return "";
  }
}

function hostOfUrl(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

function deleteSiteDatabase(name) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    let request;
    try {
      request = indexedDB.deleteDatabase(name);
    } catch {
      finish(false);
      return;
    }
    request.onsuccess = () => finish(true);
    request.onerror = () => finish(false);
    // A page still has the database open. Deletion finishes after it closes,
    // which happens when the open tabs of this site reload.
    request.onblocked = () => finish(false);
    setTimeout(() => finish(false), 1200);
  });
}

export async function listSiteData({ controller = null } = {}) {
  const sites = new Map();
  const entry = (site) => {
    let item = sites.get(site);
    if (!item) {
      item = {
        site,
        cookies: 0,
        storageItems: 0,
        storageBytes: 0,
        databases: 0,
        caches: 0,
        httpCacheEntries: 0,
      };
      sites.set(site, item);
    }
    return item;
  };

  try {
    await controller?.loadSavedCookies?.(true);
  } catch {
    // Use the local jar when the saved copy cannot be read.
  }

  for (const cookie of Object.values(await readCookies(controller))) {
    const site = siteKeyFromHost(cookieDomain(cookie));
    if (site) entry(site).cookies += 1;
  }

  for (const storage of [safeStorage("localStorage"), safeStorage("sessionStorage")]) {
    if (!storage) continue;
    for (const key of storageKeys(storage)) {
      const site = prefixedSiteKey(key);
      if (!site) continue;
      let value = "";
      try {
        value = storage.getItem(key) ?? "";
      } catch {
        // Keep counting the key even when its value cannot be read.
      }
      const item = entry(site);
      item.storageItems += 1;
      item.storageBytes += (key.length + value.length) * 2;
    }
  }

  try {
    if (typeof indexedDB !== "undefined" && typeof indexedDB.databases === "function") {
      for (const info of (await indexedDB.databases()) || []) {
        const site = prefixedSiteKey(info?.name);
        if (site) entry(site).databases += 1;
      }
    }
  } catch {
    // Database names are optional in some browsers.
  }

  try {
    if (typeof caches !== "undefined") {
      const names = await caches.keys();
      for (const name of names) {
        if (name === HTTP_CACHE) continue;
        const site = prefixedSiteKey(name);
        if (site) entry(site).caches += 1;
      }
      if (names.includes(HTTP_CACHE)) {
        const cache = await caches.open(HTTP_CACHE);
        for (const request of await cache.keys()) {
          const site = siteKeyFromHost(hostOfUrl(realUrlFromCacheRequest(request)));
          if (site) entry(site).httpCacheEntries += 1;
        }
      }
    }
  } catch {
    // Cache Storage may be blocked.
  }

  return [...sites.values()]
    .filter(
      (item) =>
        item.cookies ||
        item.storageItems ||
        item.databases ||
        item.caches ||
        item.httpCacheEntries,
    )
    .sort((a, b) => a.site.localeCompare(b.site));
}

// The Scramjet controller owns the cookie jar and its saved copy, so cookies
// are only cleared through the controller, never by writing its database.
async function clearCookies(site, controller) {
  const jar = controller.cookieJar;
  try {
    await controller.loadSavedCookies?.(true);
  } catch {
    // Filter the jar we have.
  }
  let removed = 0;
  const kept = {};
  for (const [id, cookie] of Object.entries(parseCookieDump(jar.dump()))) {
    if (cookieMatchesSite(cookie, site)) removed += 1;
    else kept[id] = cookie;
  }
  if (removed) {
    jar.load(JSON.stringify(kept));
    try {
      await controller.persistCookies?.();
    } catch {
      // The in-memory jar is already cleared for this window.
    }
  }
  return removed;
}

export async function clearSiteData(target, { controller = null } = {}) {
  const site = siteFromInput(target);
  if (!site) throw new Error("invalid-site");
  if (!controller?.cookieJar?.dump || typeof controller.cookieJar.load !== "function") {
    throw new Error("not-ready");
  }
  const result = {
    site,
    cookies: 0,
    storageItems: 0,
    sessionItems: 0,
    databases: 0,
    caches: 0,
    httpCacheEntries: 0,
    total: 0,
  };

  const local = safeStorage("localStorage");
  if (local) {
    for (const key of storageKeys(local)) {
      if (!prefixedMatchesSite(key, site)) continue;
      try {
        local.removeItem(key);
        result.storageItems += 1;
      } catch {
        // Leave keys that cannot be removed.
      }
    }
  }

  const session = safeStorage("sessionStorage");
  if (session) {
    for (const key of storageKeys(session)) {
      if (!prefixedMatchesSite(key, site)) continue;
      try {
        session.removeItem(key);
        result.sessionItems += 1;
      } catch {
        // Leave keys that cannot be removed.
      }
    }
  }

  result.cookies = await clearCookies(site, controller);

  try {
    if (typeof indexedDB !== "undefined" && typeof indexedDB.databases === "function") {
      for (const info of (await indexedDB.databases()) || []) {
        const name = info?.name;
        if (!name || !prefixedMatchesSite(name, site)) continue;
        result.databases += 1;
        await deleteSiteDatabase(name);
      }
    }
  } catch {
    // Database deletion is best effort.
  }

  try {
    if (typeof caches !== "undefined") {
      const names = await caches.keys();
      for (const name of names) {
        if (name === HTTP_CACHE || !prefixedMatchesSite(name, site)) continue;
        try {
          if (await caches.delete(name)) result.caches += 1;
        } catch {
          // Skip caches that cannot be deleted.
        }
      }
      if (names.includes(HTTP_CACHE)) {
        const cache = await caches.open(HTTP_CACHE);
        for (const request of await cache.keys()) {
          const host = hostOfUrl(realUrlFromCacheRequest(request));
          if (!hostMatchesSite(host, site)) continue;
          try {
            if (await cache.delete(request)) result.httpCacheEntries += 1;
          } catch {
            // Skip entries that cannot be deleted.
          }
        }
      }
    }
  } catch {
    // Cache Storage may be blocked.
  }

  result.total =
    result.cookies +
    result.storageItems +
    result.sessionItems +
    result.databases +
    result.caches +
    result.httpCacheEntries;
  return result;
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

export function describeSiteData(entry) {
  const parts = [];
  if (entry.cookies) {
    parts.push(`${entry.cookies} ${entry.cookies === 1 ? "cookie" : "cookies"}`);
  }
  if (entry.storageItems) {
    parts.push(`${formatBytes(entry.storageBytes)} storage`);
  }
  if (entry.databases) {
    parts.push(`${entry.databases} ${entry.databases === 1 ? "database" : "databases"}`);
  }
  const cached = (entry.caches || 0) + (entry.httpCacheEntries || 0);
  if (cached) parts.push(`${cached} cached ${cached === 1 ? "item" : "items"}`);
  return parts.join(" · ");
}
