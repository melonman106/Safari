// Cast panel rendered inside the active page frame.
//
// Browsers open the device picker (Remote Playback or AirPlay) only when the
// click comes from a frame with user activation. The shell toolbar is outside
// the page frame, so a Cast button there cannot start casting. This panel
// lives in the page's own document (in a shadow root) so its Cast buttons run
// with the page frame's user activation. Styles are inlined in the shadow root
// because the shell stylesheet does not apply inside the page frame.

import {
  canCastElement,
  castErrorMessage,
  collectMedia,
  formatDuration,
  mediaId,
  playbackState,
  startCast,
} from "./casting.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const CAST_ICON =
  "M17.11 19.91C17.5 19.91 17.65 19.51 17.4 19.23L12.36 13.52C12.17 13.31 11.84 13.31 11.65 13.52L6.61 19.23C6.36 19.51 6.51 19.91 6.9 19.91ZM19.6 4.09H4.4C3.07 4.09 2.25 4.91 2.25 6.23V14.65C2.25 15.98 3.07 16.8 4.4 16.8H7.24L8.42 15.45H4.42C3.9 15.45 3.59 15.14 3.59 14.63V6.26C3.59 5.74 3.9 5.43 4.42 5.43H19.58C20.1 5.43 20.41 5.74 20.41 6.26V14.63C20.41 15.14 20.1 15.45 19.58 15.45H15.59L16.77 16.8H19.6C20.93 16.8 21.75 15.98 21.75 14.65V6.23C21.75 4.91 20.93 4.09 19.6 4.09Z";

const FALLBACK = {
  surfaceCard: "#ffffff",
  surfaceGrouped: "#f5f5f7",
  surfaceMuted: "#ececef",
  surfaceHover: "#e4e4e8",
  borderSoft: "#e6e6ea",
  borderStrong: "#c7c7cc",
  text: "#1d1d1f",
  textSecondary: "#636368",
  textTertiary: "#6e6e73",
  accent: "#007aff",
  accentHover: "#0069d9",
  accentSoft: "#e3f0ff",
  accentInk: "#0062cc",
  amberSoft: "#fff3d6",
  amberInk: "#8a5a00",
  shadowMenu: "0 8px 24px rgba(0, 0, 0, 0.14), 0 1px 3px rgba(0, 0, 0, 0.08)",
  fontUi:
    '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Helvetica Neue", "Segoe UI", Roboto, sans-serif',
};

const TOKEN_NAMES = {
  surfaceCard: "--surface-card",
  surfaceGrouped: "--surface-grouped",
  surfaceMuted: "--surface-muted",
  surfaceHover: "--surface-hover",
  borderSoft: "--border-soft",
  borderStrong: "--border-strong",
  text: "--text",
  textSecondary: "--text-secondary",
  textTertiary: "--text-tertiary",
  accent: "--accent",
  accentHover: "--accent-hover",
  accentSoft: "--accent-soft",
  accentInk: "--accent-ink",
  amberSoft: "--amber-soft",
  amberInk: "--amber-ink",
  shadowMenu: "--shadow-menu",
  fontUi: "--font-ui",
};

function readTokens() {
  const tokens = { ...FALLBACK };
  try {
    const style = getComputedStyle(document.documentElement);
    for (const [key, name] of Object.entries(TOKEN_NAMES)) {
      const value = style.getPropertyValue(name).trim();
      if (value) tokens[key] = value;
    }
  } catch {
    // Keep the light palette when the shell styles cannot be read.
  }
  return tokens;
}

function panelCSS(t) {
  return `
:host {
  all: initial !important;
  position: fixed !important;
  top: 10px !important;
  right: 10px !important;
  z-index: 2147483646 !important;
  display: flex !important;
  flex-direction: column !important;
  box-sizing: border-box !important;
  width: 320px !important;
  max-width: calc(100vw - 20px) !important;
  max-height: calc(100vh - 20px) !important;
  overflow: hidden !important;
  padding: 14px !important;
  border: 1px solid ${t.borderStrong} !important;
  border-radius: 14px !important;
  background: ${t.surfaceCard} !important;
  box-shadow: ${t.shadowMenu} !important;
  color: ${t.text} !important;
  font-family: ${t.fontUi} !important;
  font-size: 13px !important;
  font-weight: 400 !important;
  font-style: normal !important;
  line-height: 1.35 !important;
  letter-spacing: normal !important;
  text-align: left !important;
  text-transform: none !important;
  text-decoration: none !important;
  direction: ltr !important;
  visibility: visible !important;
  opacity: 1 !important;
  pointer-events: auto !important;
}
*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }
button {
  margin: 0;
  appearance: none;
  -webkit-appearance: none;
  font-family: inherit;
  font-size: inherit;
  line-height: inherit;
  letter-spacing: normal;
  text-transform: none;
  cursor: pointer;
}
button:focus-visible { outline: 2px solid ${t.accent}; outline-offset: 1px; }
svg { display: block; flex-shrink: 0; }
.cast-head { display: flex; align-items: center; flex-shrink: 0; gap: 10px; margin-bottom: 12px; }
.cast-badge { display: grid; place-items: center; flex-shrink: 0; width: 32px; height: 32px; border-radius: 8px; background: ${t.accent}; color: #fff; }
.cast-heading { display: flex; flex: 1; flex-direction: column; min-width: 0; }
.cast-heading strong { color: ${t.text}; font-size: 13px; font-weight: 650; }
.cast-heading span { color: ${t.textSecondary}; font-size: 11.5px; line-height: 1.3; }
.cast-close { display: grid; place-items: center; flex-shrink: 0; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 7px; background: transparent; color: ${t.textTertiary}; }
.cast-close:hover { background: ${t.surfaceHover}; color: ${t.text}; }
.cast-list { display: flex; flex-direction: column; gap: 6px; min-height: 0; margin: 0; padding: 0; overflow-y: auto; list-style: none; }
.cast-row { display: flex; align-items: center; flex-shrink: 0; gap: 8px; padding: 8px 9px; border: 1px solid ${t.borderSoft}; border-radius: 10px; background: ${t.surfaceGrouped}; }
.cast-row-icon { display: grid; place-items: center; flex-shrink: 0; width: 28px; height: 28px; border-radius: 7px; background: ${t.surfaceMuted}; color: ${t.textSecondary}; }
.cast-row-text { display: flex; flex: 1; flex-direction: column; gap: 1px; min-width: 0; }
.cast-row-text strong { overflow: hidden; color: ${t.text}; font-size: 12.5px; font-weight: 550; text-overflow: ellipsis; white-space: nowrap; }
.cast-row-text span { overflow: hidden; color: ${t.textSecondary}; font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
.cast-button { flex-shrink: 0; padding: 5px 10px; border: 0; border-radius: 7px; background: ${t.accent}; color: #fff; font-size: 11.5px; font-weight: 600; }
.cast-button:hover { background: ${t.accentHover}; }
.cast-button.on, .cast-button.on:hover { background: ${t.accentSoft}; color: ${t.accentInk}; }
.cast-na { flex-shrink: 0; color: ${t.textTertiary}; font-size: 10.5px; }
.cast-empty { display: flex; flex-direction: column; flex-shrink: 0; gap: 2px; padding: 12px; border: 1.5px dashed ${t.borderStrong}; border-radius: 10px; background: ${t.surfaceGrouped}; text-align: center; }
.cast-empty strong { color: ${t.text}; font-size: 12.5px; font-weight: 600; }
.cast-empty span { color: ${t.textSecondary}; font-size: 11.5px; line-height: 1.4; }
.cast-note { flex-shrink: 0; margin: 9px 0 0; padding: 7px 9px; border: 1px solid ${t.borderSoft}; border-radius: 8px; background: ${t.amberSoft}; color: ${t.amberInk}; font-size: 11.5px; line-height: 1.4; }
.cast-foot { display: flex; align-items: center; justify-content: space-between; flex-shrink: 0; gap: 8px; margin-top: 10px; padding-top: 9px; border-top: 1px solid ${t.borderSoft}; color: ${t.textTertiary}; font-size: 11px; }
.cast-foot span { min-width: 0; line-height: 1.3; }
.cast-rescan { flex-shrink: 0; padding: 3px 7px; border: 0; border-radius: 6px; background: transparent; color: ${t.accentInk}; font-size: 11.5px; font-weight: 550; }
.cast-rescan:hover { background: ${t.accentSoft}; }
@media (max-width: 680px) {
  :host { top: 8px !important; right: 8px !important; left: 8px !important; width: auto !important; }
}
`;
}

function targetFromProxySrc(src) {
  try {
    const path = new URL(src, "https://safari.invalid/").pathname;
    const match = path.match(/\/~\/sj\/[^/]+\/[^/]+\/(.+)$/);
    if (!match) return "";
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  } catch {
    return "";
  }
}

function castLabel(element, kind, index, total, pageTitle) {
  let title = "";
  try {
    title = (element.getAttribute("title") || element.getAttribute("aria-label") || "").trim();
  } catch {
    title = "";
  }
  if (title) return title.length > 58 ? `${title.slice(0, 55)}…` : title;
  let source = "";
  try {
    const raw = element.currentSrc || element.getAttribute("src") || "";
    if (raw && !raw.startsWith("blob:") && !raw.startsWith("data:")) {
      const target = targetFromProxySrc(raw) || raw;
      const url = new URL(target, "https://safari.invalid/");
      const base = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() || "");
      if (base && base.length <= 44) source = base;
    }
  } catch {
    source = "";
  }
  if (source) return source;
  if (total === 1 && pageTitle) {
    return pageTitle.length > 58 ? `${pageTitle.slice(0, 55)}…` : pageTitle;
  }
  return `${kind === "video" ? "Video" : "Audio"} ${index + 1}`;
}

function statusLine(item) {
  let status = item.kind === "video" ? "Video" : "Audio";
  if (item.time) status += ` · ${item.time}`;
  if (item.state === "connected") status += " · Casting";
  else if (item.state === "connecting") status += " · Connecting…";
  else status += item.playing ? " · Playing" : " · Paused";
  return status;
}

export function openCastPanel(frameDocument, { supported = true, onClose = () => {} } = {}) {
  if (!frameDocument || !frameDocument.documentElement) return null;
  const doc = frameDocument;
  let win = null;
  try {
    win = doc.defaultView;
  } catch {
    win = null;
  }

  const host = doc.createElement("div");
  host.setAttribute("data-safari-cast-panel", "");
  host.setAttribute("role", "dialog");
  host.setAttribute("aria-label", "Cast");

  let shadow = null;
  try {
    shadow = host.attachShadow({ mode: "open" });
  } catch {
    return null;
  }

  const make = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };

  const makeIcon = (kind, size) => {
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const path = doc.createElementNS(SVG_NS, "path");
    if (kind === "close") {
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "2.2");
      svg.setAttribute("stroke-linecap", "round");
      path.setAttribute("d", "M6 6l12 12M18 6L6 18");
    } else {
      svg.setAttribute("fill", "currentColor");
      path.setAttribute("d", CAST_ICON);
    }
    svg.appendChild(path);
    return svg;
  };

  const style = doc.createElement("style");
  style.textContent = panelCSS(readTokens());

  const head = make("div", "cast-head");
  const badge = make("span", "cast-badge");
  badge.appendChild(makeIcon("cast", 18));
  const heading = make("div", "cast-heading");
  heading.appendChild(make("strong", "", "Cast"));
  heading.appendChild(
    make(
      "span",
      "",
      supported
        ? "Send video or audio to a TV or speaker"
        : "Casting is not available in this browser",
    ),
  );
  const closeButton = make("button", "cast-close");
  closeButton.type = "button";
  closeButton.title = "Close";
  closeButton.setAttribute("aria-label", "Close Cast");
  closeButton.appendChild(makeIcon("close", 13));
  head.append(badge, heading, closeButton);

  const list = make("ul", "cast-list");
  list.hidden = true;

  const empty = make("div", "cast-empty");
  empty.appendChild(make("strong", "", "No video or audio found"));
  empty.appendChild(make("span", "", "Start a video on this page, then select Rescan."));

  const noteEl = make("p", "cast-note");
  noteEl.setAttribute("role", "status");
  noteEl.hidden = true;

  const foot = make("div", "cast-foot");
  foot.appendChild(
    make(
      "span",
      "",
      supported
        ? "Uses your browser’s Cast or AirPlay picker"
        : "Try Chrome or Safari to cast",
    ),
  );
  const rescanButton = make("button", "cast-rescan", "Rescan");
  rescanButton.type = "button";
  foot.appendChild(rescanButton);

  shadow.append(style, head, list, empty, noteEl, foot);

  let closed = false;
  let targets = new Map();
  let signature = "";
  let timer = 0;

  function setNote(text) {
    const value = String(text || "");
    noteEl.textContent = value;
    noteEl.hidden = !value;
  }

  async function castItem(id) {
    if (closed) return;
    const element = targets.get(id);
    if (!element) {
      setNote(castErrorMessage("missing"));
      refresh(true);
      return;
    }
    setNote("");
    let result = null;
    try {
      result = await startCast(element, { gestureDocument: doc });
    } catch {
      result = { ok: false, reason: "failed" };
    }
    if (closed) return;
    if (!result?.ok && result?.reason !== "aborted") {
      setNote(castErrorMessage(result?.reason));
    }
    refresh(false);
  }

  function renderList(items) {
    list.replaceChildren();
    if (!items.length) {
      list.hidden = true;
      empty.hidden = false;
      setNote("");
      return;
    }
    list.hidden = false;
    empty.hidden = true;
    for (const item of items) {
      const row = make("li", "cast-row");
      const icon = make("span", "cast-row-icon");
      icon.setAttribute("aria-hidden", "true");
      icon.appendChild(makeIcon("cast", 16));
      const text = make("div", "cast-row-text");
      const label = make("strong", "", item.label);
      label.title = item.label;
      text.append(label, make("span", "", statusLine(item)));
      row.append(icon, text);
      if (item.castable) {
        const active = item.state !== "disconnected";
        const button = make("button", "cast-button");
        button.type = "button";
        if (active) button.classList.add("on");
        button.textContent =
          item.state === "connected" ? "Casting" : item.state === "connecting" ? "Connecting" : "Cast";
        button.title = active ? "Change or stop casting" : "Choose a cast device";
        button.setAttribute("aria-label", `${button.textContent}: ${item.label}`);
        button.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          castItem(item.id);
        });
        row.appendChild(button);
      } else {
        row.appendChild(make("span", "cast-na", "Not supported"));
      }
      list.appendChild(row);
    }
  }

  function refresh(deep = false) {
    if (closed) return;
    let found = [];
    try {
      found = collectMedia(doc, { deep });
    } catch {
      found = [];
    }
    const next = new Map();
    for (const element of found) next.set(mediaId(element), element);
    if (!deep) {
      for (const [id, element] of targets) {
        if (next.has(id)) continue;
        try {
          if (element.isConnected) next.set(id, element);
        } catch {
          // The element went away with its page.
        }
      }
    }
    targets = next;
    let pageTitle = "";
    try {
      pageTitle = String(doc.title || "").trim();
    } catch {
      pageTitle = "";
    }
    const entries = [...next.entries()];
    const total = entries.length;
    const snapshot = entries.map(([id, element], index) => {
      const kind = String(element.tagName || "").toLowerCase() === "audio" ? "audio" : "video";
      let playing = false;
      let time = "";
      try {
        playing = !element.paused && !element.ended;
        time = formatDuration(element.duration);
      } catch {
        playing = false;
      }
      return {
        id,
        kind,
        label: castLabel(element, kind, index, total, pageTitle),
        time,
        state: playbackState(element),
        playing,
        castable: canCastElement(element),
      };
    });
    const nextSignature = JSON.stringify(snapshot);
    if (nextSignature === signature) return;
    signature = nextSignature;
    renderList(snapshot);
  }

  function onOutside(event) {
    if (closed) return;
    let path = [];
    try {
      path = event.composedPath ? event.composedPath() : [];
    } catch {
      path = [];
    }
    if (path.includes(host)) return;
    close();
  }

  function onKey(event) {
    if (closed || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }

  function onPageHide() {
    close();
  }

  function stopBubble(event) {
    event.stopPropagation();
  }

  function close() {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    try {
      doc.removeEventListener("pointerdown", onOutside, true);
      doc.removeEventListener("keydown", onKey, true);
    } catch {
      // The document may be gone.
    }
    try {
      win?.removeEventListener("pagehide", onPageHide);
    } catch {
      // The window may be gone.
    }
    try {
      host.remove();
    } catch {
      // The host may already be detached.
    }
    try {
      onClose?.();
    } catch {
      // The shell may be gone.
    }
  }

  closeButton.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    close();
  });
  rescanButton.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    refresh(true);
  });
  for (const type of ["pointerdown", "mousedown", "mouseup", "click", "keydown", "keyup"]) {
    host.addEventListener(type, stopBubble);
  }

  try {
    doc.documentElement.appendChild(host);
  } catch {
    return null;
  }
  if (!host.isConnected) return null;

  try {
    doc.addEventListener("pointerdown", onOutside, true);
    doc.addEventListener("keydown", onKey, true);
    win?.addEventListener("pagehide", onPageHide);
  } catch {
    // Keep the panel usable without extra listeners.
  }

  refresh(true);
  timer = setInterval(() => {
    if (closed) return;
    if (!host.isConnected) {
      close();
      return;
    }
    refresh(false);
  }, 1000);

  return {
    close,
    refresh: () => refresh(true),
    isConnected: () => !closed && host.isConnected,
  };
}
