import { favorites as defaultFavorites } from "./favorites.js";

export { defaultFavorites };

export const PREFS_KEY = "safari-proxy:preferences";
export const FAVORITES_KEY = "safari-proxy:favorites";
export const MAX_FAVORITES = 24;

export const BACKGROUND_PRESETS = [
  { id: "default", label: "Default", style: "" },
  {
    id: "dawn",
    label: "Dawn",
    style: "linear-gradient(160deg, #f9d9c8 0%, #eeb7c9 38%, #b3b9e8 72%, #8ea5d8 100%)",
  },
  {
    id: "ocean",
    label: "Ocean",
    style: "linear-gradient(160deg, #a7e3f4 0%, #65abd9 42%, #2d5a8c 100%)",
  },
  {
    id: "forest",
    label: "Forest",
    style: "linear-gradient(160deg, #d6eccb 0%, #8bc29a 45%, #2f5f53 100%)",
  },
  {
    id: "sunset",
    label: "Sunset",
    style: "linear-gradient(160deg, #ffd9a0 0%, #f39a7f 42%, #7a4a8c 100%)",
  },
  {
    id: "blossom",
    label: "Blossom",
    style: "linear-gradient(160deg, #fde2ef 0%, #e8b7e0 45%, #a58ad8 100%)",
  },
  {
    id: "graphite",
    label: "Graphite",
    style: "linear-gradient(160deg, #e3e5e9 0%, #b1b6c0 48%, #6c7280 100%)",
  },
];

function validHostname(hostname) {
  if (!hostname || hostname.length > 253 || !hostname.includes(".")) return false;
  if (hostname.startsWith("[") && hostname.endsWith("]")) {
    return /^\[[0-9a-f:.]+\]$/i.test(hostname);
  }
  const labels = hostname.split(".");
  if (labels.at(-1).length < 2) return false;
  return labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

export function isWebUrl(value) {
  if (typeof value !== "string") return false;
  const text = value.trim();
  if (!text || /\s/.test(text)) return false;
  try {
    const url = new URL(text);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      validHostname(url.hostname)
    );
  } catch {
    return false;
  }
}

export function normalizeWebUrl(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  if (!isWebUrl(candidate)) return "";
  try {
    return new URL(candidate).href;
  } catch {
    return "";
  }
}

export function normalizeWispUrl(value) {
  const text = String(value ?? "").trim();
  if (!text || text.length > 2048 || /\s/.test(text)) return "";
  try {
    const url = new URL(text);
    if (url.protocol !== "wss:" && url.protocol !== "ws:") return "";
    if (
      url.protocol === "ws:" &&
      typeof location !== "undefined" &&
      location.protocol === "https:"
    ) {
      return "";
    }
    if (!url.hostname) return "";
    return url.href;
  } catch {
    return "";
  }
}

export function urlKey(value) {
  const normalized = normalizeWebUrl(value);
  if (!normalized) return "";
  try {
    const url = new URL(normalized);
    const path = url.pathname.replace(/\/+$/, "");
    return `${url.protocol}//${url.hostname.toLowerCase()}${url.port ? `:${url.port}` : ""}${path}${url.search}`;
  } catch {
    return normalized.replace(/\/+$/, "").toLowerCase();
  }
}

export function backgroundCss(value) {
  if (typeof value === "string" && value.startsWith("data:image/")) {
    return `url("${value}") center / cover no-repeat`;
  }
  const preset = BACKGROUND_PRESETS.find((item) => item.id === value);
  return preset?.style || "";
}

export function backgroundSwatch(value) {
  if (typeof value === "string" && value.startsWith("data:image/")) {
    return `url("${value}") center / cover no-repeat`;
  }
  if (!value || value === "default") {
    return `url("/assets/start-wallpaper.png") center / cover no-repeat`;
  }
  return backgroundCss(value);
}

function readStored(key) {
  if (typeof localStorage === "undefined") return null;
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}

function cleanBackground(value) {
  if (typeof value !== "string") return "default";
  if (value.startsWith("data:image/")) {
    return value.length <= 4000000 ? value : "default";
  }
  if (BACKGROUND_PRESETS.some((item) => item.id === value)) return value;
  return "default";
}

function cleanIcon(value) {
  if (typeof value !== "string") return "";
  if (value.startsWith("/icons/") && value.endsWith(".png")) return value;
  return "";
}

export function loadPreferences() {
  const raw = readStored(PREFS_KEY);
  const hasWispUrl =
    Boolean(raw) && typeof raw === "object" && Object.prototype.hasOwnProperty.call(raw, "wispUrl");
  const theme =
    raw?.theme === "light" || raw?.theme === "dark" || raw?.theme === "system"
      ? raw.theme
      : "system";
  const newTab = raw?.newTab && typeof raw.newTab === "object" ? raw.newTab : {};
  const sidebar = raw?.sidebar && typeof raw.sidebar === "object" ? raw.sidebar : {};
  return {
    theme,
    // null means no saved choice, so VITE_WISP_URL can apply.
    // "" means the user turned Wisp off, even when VITE_WISP_URL is set.
    wispUrl: !hasWispUrl || raw.wispUrl === null ? null : normalizeWispUrl(raw.wispUrl),
    newTab: {
      background: cleanBackground(newTab.background),
      greeting: typeof newTab.greeting === "string" ? newTab.greeting.slice(0, 40) : "",
      showFavorites: newTab.showFavorites !== false,
      showPrivacy: newTab.showPrivacy !== false,
      showReading: newTab.showReading !== false,
      showTip: newTab.showTip !== false,
    },
    sidebar: {
      showFavorites: sidebar.showFavorites !== false,
      showHistory: sidebar.showHistory !== false,
    },
  };
}

export function savePreferences(preferences) {
  if (typeof localStorage === "undefined") return false;
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(preferences));
    return true;
  } catch {
    return false;
  }
}

export function loadFavorites() {
  const raw = readStored(FAVORITES_KEY);
  if (!Array.isArray(raw)) return defaultFavorites.map((item) => ({ ...item }));
  return raw
    .slice(0, MAX_FAVORITES)
    .map((item) => ({
      label: typeof item?.label === "string" ? item.label.slice(0, 30) : "",
      url: typeof item?.url === "string" ? item.url.slice(0, 2048) : "",
      icon: cleanIcon(item?.icon),
    }))
    .filter((item) => item.label.trim() || item.url.trim());
}

export function saveFavorites(list) {
  if (typeof localStorage === "undefined") return false;
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(list.slice(0, MAX_FAVORITES)));
    return true;
  } catch {
    return false;
  }
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("read-failed"));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("decode-failed"));
    image.src = src;
  });
}

export async function imageFileToBackground(file) {
  if (!file || !String(file.type).startsWith("image/")) throw new Error("not-image");
  if (file.size > 25 * 1024 * 1024) throw new Error("too-large");
  const dataUrl = await readFileAsDataUrl(file);
  if (!dataUrl.startsWith("data:image/")) throw new Error("not-image");
  let image;
  try {
    image = await loadImageElement(dataUrl);
  } catch {
    throw new Error("not-image");
  }
  const width = Math.max(1, Number(image.naturalWidth) || 1);
  const height = Math.max(1, Number(image.naturalHeight) || 1);
  const scale = Math.min(1, 1600 / width, 1100 / height);
  const outWidth = Math.max(1, Math.round(width * scale));
  const outHeight = Math.max(1, Math.round(height * scale));
  let output = dataUrl;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = outWidth;
    canvas.height = outHeight;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#f2f0ec";
      ctx.fillRect(0, 0, outWidth, outHeight);
      ctx.drawImage(image, 0, 0, outWidth, outHeight);
      output = canvas.toDataURL("image/jpeg", 0.82);
    }
  } catch {
    output = dataUrl;
  }
  if (output.length > 2000000) throw new Error("too-large");
  return output;
}
