// Export and import of the browser data kept in localStorage:
// settings, favorites, Reading List, open tabs, and history.
// Installed extensions live in IndexedDB, and the extension menu state lives
// under its own keys, so neither is part of this file.

export const SITE_DATA_FORMAT = "safari-proxy-site-data";
export const SITE_DATA_VERSION = 1;
export const IMPORT_NOTE_KEY = "safari-proxy:import-note";
const MAX_FILE_CHARS = 16 * 1024 * 1024;

// Only these keys are exported, replaced on import, and restored when an
// import fails. Extension keys and other app state stay untouched.
const SITE_DATA_KEYS = [
  "safari-proxy:preferences",
  "safari-proxy:favorites",
  "safari-proxy:reading-list",
  "chemical:tabs",
];

export function isExportableKey(key) {
  return typeof key === "string" && SITE_DATA_KEYS.includes(key);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function cleanString(value, limit) {
  return typeof value === "string" ? value.slice(0, limit) : "";
}

function isWebUrl(value) {
  if (typeof value !== "string" || !value || value.length > 4096) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

// Tab and tab-history URLs may be empty for the Start Page.
function cleanPageUrl(value) {
  if (value === "") return "";
  return isWebUrl(value) ? value : null;
}

function cleanFavicon(value) {
  const text = cleanString(value, 120000);
  if (!text) return "";
  if (/^data:(image\/|,)/i.test(text)) return text;
  if (/^\/icons\/[a-z0-9._-]+\.png$/i.test(text)) return text;
  if (/^https?:\/\//i.test(text) && text.length <= 4096) return text;
  return "";
}

function cleanFavorite(item) {
  if (!isPlainObject(item)) return null;
  const label = cleanString(item.label, 30).trim();
  const rawUrl = cleanString(item.url, 2048).trim();
  if (!isWebUrl(rawUrl)) return null;
  const entry = { label: label || rawUrl, url: rawUrl };
  const icon = cleanString(item.icon, 200);
  if (/^\/icons\/[a-z0-9._-]+\.png$/i.test(icon)) entry.icon = icon;
  return entry;
}

function cleanReadingItem(item) {
  if (!isPlainObject(item)) return null;
  const url = cleanString(item.url, 4096).trim();
  if (!isWebUrl(url)) return null;
  const entry = {
    url,
    title: cleanString(item.title, 300),
    favicon: cleanFavicon(item.favicon),
  };
  if (typeof item.id === "string" && item.id) entry.id = item.id.slice(0, 80);
  return entry;
}

function cleanTabs(value) {
  if (!isPlainObject(value)) return undefined;
  const tabs = [];
  if (Array.isArray(value.tabs)) {
    for (const tab of value.tabs) {
      if (tabs.length >= 50) break;
      if (!isPlainObject(tab)) continue;
      const url = cleanPageUrl(tab.url);
      if (url === null) continue;
      const history = [];
      if (Array.isArray(tab.history)) {
        for (const item of tab.history) {
          if (history.length >= 500) break;
          const clean = cleanPageUrl(item);
          if (clean !== null) history.push(clean);
        }
      }
      const entry = {
        title: cleanString(tab.title, 300),
        url,
        favicon: cleanFavicon(tab.favicon),
        pinned: Boolean(tab.pinned),
        history,
      };
      if (typeof tab.id === "string" && tab.id) entry.id = tab.id.slice(0, 80);
      if (Number.isInteger(tab.historyIndex) && tab.historyIndex >= 0 && history.length) {
        entry.historyIndex = Math.min(tab.historyIndex, history.length - 1);
      }
      tabs.push(entry);
    }
  }
  if (!tabs.length) return undefined;
  const history = [];
  if (Array.isArray(value.history)) {
    for (const item of value.history) {
      if (history.length >= 500) break;
      if (!isPlainObject(item) || !isWebUrl(item.url)) continue;
      const entry = {
        url: item.url,
        title: cleanString(item.title, 300),
        favicon: cleanFavicon(item.favicon),
        timestamp:
          typeof item.timestamp === "number" && Number.isFinite(item.timestamp)
            ? item.timestamp
            : Date.now(),
      };
      if (typeof item.id === "string" && item.id) entry.id = item.id.slice(0, 80);
      history.push(entry);
    }
  }
  return {
    activeId: typeof value.activeId === "string" ? value.activeId.slice(0, 80) : undefined,
    tabs,
    history,
  };
}

function cleanStoredValue(key, value) {
  if (key === "safari-proxy:preferences") {
    return isPlainObject(value) ? value : undefined;
  }
  if (key === "safari-proxy:favorites") {
    if (!Array.isArray(value)) return undefined;
    return value
      .map(cleanFavorite)
      .filter(Boolean)
      .slice(0, 50);
  }
  if (key === "safari-proxy:reading-list") {
    if (!Array.isArray(value)) return undefined;
    return value
      .map(cleanReadingItem)
      .filter(Boolean)
      .slice(0, 50);
  }
  if (key === "chemical:tabs") return cleanTabs(value);
  return undefined;
}

export function summarizeStorage(storage) {
  const favorites = Array.isArray(storage?.["safari-proxy:favorites"])
    ? storage["safari-proxy:favorites"].filter((item) => isPlainObject(item) && (item.label || item.url))
        .length
    : 0;
  const readingList = Array.isArray(storage?.["safari-proxy:reading-list"])
    ? storage["safari-proxy:reading-list"].filter((item) => isPlainObject(item) && item.url).length
    : 0;
  const session = isPlainObject(storage?.["chemical:tabs"]) ? storage["chemical:tabs"] : null;
  const tabs = Array.isArray(session?.tabs) ? session.tabs.length : 0;
  const history = Array.isArray(session?.history) ? session.history.length : 0;
  return { favorites, readingList, history, tabs };
}

export function collectSiteData() {
  const storage = {};
  if (typeof localStorage !== "undefined") {
    for (const key of SITE_DATA_KEYS) {
      try {
        const raw = localStorage.getItem(key);
        if (raw === null) continue;
        storage[key] = JSON.parse(raw);
      } catch {
        // Skip keys that are missing or do not hold JSON.
      }
    }
  }
  return {
    format: SITE_DATA_FORMAT,
    version: SITE_DATA_VERSION,
    app: "Safari Proxy",
    exportedAt: new Date().toISOString(),
    storage,
  };
}

export function siteDataSummary() {
  return summarizeStorage(collectSiteData().storage);
}

export function siteDataFilename(date = new Date()) {
  const day = date.toISOString().slice(0, 10);
  return `safari-site-data-${day}.json`;
}

export function parseSiteData(text) {
  if (typeof text !== "string" || !text.trim()) throw new Error("invalid");
  if (text.length > MAX_FILE_CHARS) throw new Error("too-large");
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("invalid");
  }
  if (!isPlainObject(raw) || raw.format !== SITE_DATA_FORMAT) throw new Error("invalid");
  if (!Number.isInteger(raw.version) || raw.version < 1) throw new Error("invalid");
  if (raw.version > SITE_DATA_VERSION) throw new Error("newer");
  if (!isPlainObject(raw.storage)) throw new Error("invalid");
  const storage = {};
  for (const [key, value] of Object.entries(raw.storage)) {
    if (!isExportableKey(key)) continue;
    const cleaned = cleanStoredValue(key, value);
    if (cleaned !== undefined) storage[key] = cleaned;
  }
  if (!Object.keys(storage).length) throw new Error("invalid");
  return {
    storage,
    summary: summarizeStorage(storage),
    exportedAt: typeof raw.exportedAt === "string" ? raw.exportedAt : "",
  };
}

export function applySiteData(storage) {
  if (typeof localStorage === "undefined") throw new Error("unavailable");
  // Keep the current values so a failed write (for example, the storage quota)
  // puts everything back instead of leaving the browser half erased.
  const previous = new Map();
  for (const key of SITE_DATA_KEYS) {
    try {
      const value = localStorage.getItem(key);
      if (value !== null) previous.set(key, value);
    } catch {
      previous.clear();
      break;
    }
  }
  try {
    for (const key of SITE_DATA_KEYS) localStorage.removeItem(key);
    for (const [key, value] of Object.entries(storage || {})) {
      if (isExportableKey(key)) localStorage.setItem(key, JSON.stringify(value));
    }
  } catch (error) {
    if (previous.size) {
      try {
        for (const key of SITE_DATA_KEYS) localStorage.removeItem(key);
        for (const [key, value] of previous) localStorage.setItem(key, value);
      } catch {
        // Keep the original error; the old data could not be restored.
      }
    }
    throw error;
  }
  return summarizeStorage(storage);
}

export function downloadSiteData() {
  const payload = collectSiteData();
  const filename = siteDataFilename();
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { filename, summary: summarizeStorage(payload.storage) };
}
