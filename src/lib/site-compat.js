// Small compatibility fixes injected into proxied pages:
//
// 1. FedCM (navigator.credentials.get with `identity`/`federated`) checks the
//    page's real origin. Every proxied page runs on the proxy's origin, so
//    FedCM sign-in (Google Identity Services and others) cannot finish and its
//    browser popup gets stuck. Turning those calls off makes the sign-in
//    library use its normal OAuth popup or redirect flow through the proxy.
//    Passkeys and password credentials are left alone.
// 2. ChemicalJS turns window.open popups into in-app tabs, which removes
//    window.opener. Google sign-in popups post the result back to the opener,
//    so they stay real popups (proxied by Scramjet) instead.
// 3. Keys inside proxied pages go to the Safari shell: the backtick key
//    hides or shows the toolbar, and Escape shows it when hidden.
// 4. Media elements played without staying in the DOM (new Audio().play(),
//    shadow-root players) are recorded for extension tab capture and the
//    tab's audible flag.

import { trackPageMedia } from "./page-media.js";

const FEDCM_FALLBACK = `(function () {
  try {
    var credentials = navigator.credentials;
    if (!credentials || typeof credentials.get !== "function") return;
    var nativeGet = credentials.get;
    var fallback = function get(options) {
      if (
        options &&
        typeof options === "object" &&
        ("identity" in options || "federated" in options)
      ) {
        return Promise.reject(
          new DOMException("FedCM is not available in this browser.", "NotSupportedError")
        );
      }
      return nativeGet.call(this, options);
    };
    Object.defineProperty(credentials, "get", {
      configurable: true,
      writable: true,
      value: fallback,
    });
  } catch (error) {}
})();`;

function findElement(node, name) {
  if (!node) return null;
  if (node.type === "tag" && node.name === name) return node;
  const children = node.children;
  if (!children) return null;
  for (let i = 0; i < children.length; i += 1) {
    const found = findElement(children[i], name);
    if (found) return found;
  }
  return null;
}

function injectDocumentScript(root, source) {
  if (!root || !root.children) return;
  const head = findElement(root, "head");
  const html = findElement(root, "html");
  const parent = head || html || root;
  if (!parent || !parent.children) return;

  const text = { type: "text", data: source, parent: null };
  const script = {
    type: "tag",
    name: "script",
    attribs: {},
    children: [text],
    parent: null,
  };
  text.parent = script;

  if (typeof parent.prepend === "function") parent.prepend([script]);
  else parent.children.unshift(script);
}

function isGoogleAuthURL(rawUrl, base) {
  if (typeof rawUrl !== "string" && !(rawUrl instanceof URL)) return false;
  if (!rawUrl) return false;
  try {
    const url = new URL(String(rawUrl), base || undefined);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    return host === "accounts.google.com" || host.endsWith(".accounts.google.com");
  } catch {
    return false;
  }
}

// Keyed by the Scramjet client so a reload gets a fresh entry. A window proxy
// survives navigation, but each document has its own native window.open and
// must be patched again.
const guardStates = new WeakMap();

function captureWindowOpen(context) {
  const win = context?.window;
  const client = context?.client;
  if (!win || !client || guardStates.has(client)) return;
  try {
    guardStates.set(client, {
      open: win.open,
      protoOpen: win.Window?.prototype?.open,
      patched: false,
    });
  } catch {
    // A window that does not allow reads keeps its own behavior.
  }
}

function notifyPopupBlocked(win) {
  try {
    const shell = win.top || window;
    shell.dispatchEvent(new shell.Event("safari-popup-blocked"));
  } catch {
    try {
      window.dispatchEvent(new CustomEvent("safari-popup-blocked"));
    } catch {
      // The shell may not be reachable from this frame.
    }
  }
}

function patchWindowOpen(context) {
  const win = context?.window;
  const client = context?.client;
  const state = client ? guardStates.get(client) : null;
  if (!win || !state || state.patched) return;

  let base;
  try {
    base = context.client?.url ? String(context.client.url) : undefined;
  } catch {
    base = undefined;
  }

  const guardOpen = (host, blockedOpen, popupOpen) => {
    if (!host || typeof blockedOpen !== "function" || typeof popupOpen !== "function") {
      return;
    }
    const guarded = function open(url, target, features) {
      if (isGoogleAuthURL(url, base)) {
        // Google's popup must stay a real popup so it keeps window.opener.
        // Return null if it cannot open, so Google reports the failure instead
        // of loading a tab that cannot finish sign-in.
        let popup = null;
        try {
          popup = popupOpen.apply(this, arguments);
        } catch {
          popup = null;
        }
        if (!popup) notifyPopupBlocked(win);
        return popup;
      }
      return blockedOpen.apply(this, arguments);
    };
    // Keep ChemicalJS's marker so a later init hook does not replace this guard.
    guarded.__chemicalPatched = true;
    try {
      Object.defineProperty(host, "open", {
        configurable: true,
        writable: true,
        value: guarded,
      });
    } catch {
      try {
        host.open = guarded;
      } catch {
        // The window does not allow changes.
      }
    }
  };

  guardOpen(win, win.open, state.open);
  if (win.Window?.prototype) {
    guardOpen(
      win.Window.prototype,
      win.Window.prototype.open,
      state.protoOpen || state.open,
    );
  }
  state.patched = true;
}

// Forward right-clicks inside proxied pages to the browser shell so it can
// show its own menu. Text fields keep the browser's native edit menu.
const contextWindows = new WeakSet();

function addFrameListener(win, client, type, handler, capture) {
  try {
    if (client?.native?.EventTarget) {
      const target = new client.native.EventTarget(win);
      target.addEventListener(type, handler, capture);
      return;
    }
  } catch {
    // Fall back to the window's own listener below.
  }
  try {
    win.addEventListener(type, handler, capture);
  } catch {
    // The frame does not allow listeners.
  }
}

function eventTargetElement(event) {
  const raw = event?.target;
  if (!raw) return null;
  if (raw.nodeType === 3) return raw.parentElement;
  return raw.nodeType === 1 ? raw : null;
}

export function isEditableTarget(target) {
  if (!target || typeof target.closest !== "function") return false;
  if (target.isContentEditable) return true;
  return Boolean(
    target.closest(
      "input, textarea, select, [contenteditable=''], [contenteditable='true'], [contenteditable='plaintext-only']",
    ),
  );
}

function realWebUrl(client, raw) {
  if (!raw) return "";
  let value = String(raw);
  try {
    if (typeof client?.unrewriteUrl === "function") {
      value = client.unrewriteUrl(value);
    }
  } catch {
    // Keep the raw address when it cannot be decoded.
  }
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    return url.href;
  } catch {
    return "";
  }
}

function installContextMenu(context) {
  const win = context?.window;
  if (!win || contextWindows.has(win)) return;
  contextWindows.add(win);

  // Some browsers clear the text selection on right-click before the
  // contextmenu event fires. Keep a copy taken at mousedown when the click
  // lands inside the selected text.
  let pendingSelection = "";
  let pendingTarget = null;

  const rememberSelection = (event) => {
    pendingSelection = "";
    pendingTarget = null;
    if (event?.button !== 2) return;
    try {
      const selection = win.getSelection?.();
      const text = String(selection?.toString?.() || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 140);
      if (!text) return;
      const target = eventTargetElement(event);
      const anchor = selection.anchorNode;
      if (!target || !anchor) return;
      const anchorElement = anchor.nodeType === 1 ? anchor : anchor.parentElement;
      if (target.contains(anchor) || (anchorElement && target.contains(anchorElement))) {
        pendingSelection = text;
        pendingTarget = target;
        setTimeout(() => {
          if (pendingTarget === target) {
            pendingSelection = "";
            pendingTarget = null;
          }
        }, 1000);
      }
    } catch {
      pendingSelection = "";
      pendingTarget = null;
    }
  };

  const handler = (event) => {
    try {
      if (event.defaultPrevented) return;
      // Only take over when the page runs inside the Safari shell.
      if (typeof window === "undefined" || !window.__safariShell) return;
      const target = eventTargetElement(event);
      if (isEditableTarget(target)) return;

      let link = "";
      const anchor = target?.closest?.("a[href]");
      if (anchor) {
        link =
          realWebUrl(context.client, anchor.href) ||
          realWebUrl(context.client, anchor.getAttribute("href"));
      }

      let image = "";
      const img = target?.closest?.("img");
      if (img) {
        image = realWebUrl(
          context.client,
          img.currentSrc || img.src || img.getAttribute("src") || "",
        );
      }

      let selection = "";
      try {
        selection = String(win.getSelection?.()?.toString?.() || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 140);
      } catch {
        selection = "";
      }
      if (
        !selection &&
        pendingSelection &&
        pendingTarget &&
        target &&
        (pendingTarget === target ||
          pendingTarget.contains(target) ||
          target.contains(pendingTarget))
      ) {
        selection = pendingSelection;
      }
      pendingSelection = "";
      pendingTarget = null;

      // The event's coordinates are relative to its frame. Add the offset of
      // every frame up to the browser shell so the menu opens at the pointer.
      let x = Number(event.clientX) || 0;
      let y = Number(event.clientY) || 0;
      let cursor = win;
      let guard = 0;
      while (cursor && cursor !== window && guard < 12) {
        let frameElement = null;
        try {
          frameElement = cursor.frameElement;
        } catch {
          frameElement = null;
        }
        if (!frameElement) break;
        let rect;
        try {
          rect = frameElement.getBoundingClientRect();
        } catch {
          break;
        }
        x += rect.left;
        y += rect.top;
        let parent = null;
        try {
          parent = cursor.parent;
        } catch {
          parent = null;
        }
        if (!parent || parent === cursor) break;
        cursor = parent;
        guard += 1;
      }

      event.preventDefault();
      const EventType = window.CustomEvent;
      window.dispatchEvent(
        new EventType("safari-context-menu", {
          detail: { x, y, link, image, selection },
        }),
      );
    } catch {
      // Leave the native browser menu when anything goes wrong.
    }
  };

  addFrameListener(win, context.client, "mousedown", rememberSelection, true);
  addFrameListener(win, context.client, "contextmenu", handler, false);
}

const shortcutWindows = new WeakSet();

function installFullscreenShortcut(context) {
  const win = context?.window;
  if (!win || shortcutWindows.has(win)) return;
  shortcutWindows.add(win);

  const notifyShell = (name) => {
    try {
      const shell = win.top || window;
      shell.dispatchEvent(new shell.Event(name));
    } catch {
      // The shell may not be reachable from this frame.
    }
  };

  const handler = (event) => {
    if (!event || event.repeat) return;
    const altDevtoolsShortcut =
      event.altKey &&
      event.shiftKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      event.code === "KeyD" &&
      !isEditableTarget(eventTargetElement(event));
    const devtoolsShortcut =
      altDevtoolsShortcut ||
      event.key === "F12" ||
      ((event.ctrlKey || event.metaKey) && event.shiftKey && event.code === "KeyI") ||
      (event.metaKey && event.altKey && event.code === "KeyI");
    if (devtoolsShortcut) {
      try {
        event.preventDefault();
      } catch {
        // Keep going so the shell still toggles developer tools.
      }
      notifyShell("safari-toggle-devtools");
      return;
    }
    if (event.key === "`" || event.code === "Backquote") {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey ||
        isEditableTarget(eventTargetElement(event))
      ) {
        return;
      }
      try {
        event.preventDefault();
      } catch {
        // Keep going so the shell still toggles the toolbar.
      }
      notifyShell("safari-toggle-fullscreen");
      return;
    }
    if (event.key === "Escape") notifyShell("safari-frame-escape");
  };

  addFrameListener(win, context.client, "keydown", handler, true);
}

export const popupCapturePlugin = {
  name: "safari-popup-capture",
  dependencies: [],
  install(frame, plugin) {
    // Save Scramjet's popup-capable window.open before ChemicalJS replaces it.
    plugin.tap(frame.hooks.init.post, captureWindowOpen, {
      before: ["chemical-window-open"],
    });
  },
};

export const siteCompatPlugin = {
  name: "safari-site-compat",
  dependencies: [],
  install(frame, plugin) {
    const htmlHooks = frame.fetchHandler?.hooks?.rewriter?.html;
    if (htmlHooks) {
      plugin.tap(htmlHooks.pre, (context) => {
        try {
          if (!context?.htmlcontext?.loadScripts) return;
          injectDocumentScript(context.root, FEDCM_FALLBACK);
        } catch {
          // Leave the document unchanged when the tree has an unexpected shape.
        }
      });
    }

    // Run after ChemicalJS's in-app tab handler so Google sign-in URLs use the
    // saved popup window.open again. Other popups keep opening as Safari tabs.
    plugin.tap(frame.hooks.init.post, patchWindowOpen, {
      after: ["chemical-window-open"],
    });
    plugin.tap(frame.hooks.init.post, installContextMenu);
    plugin.tap(frame.hooks.init.post, installFullscreenShortcut);
    plugin.tap(frame.hooks.init.post, (context) => trackPageMedia(context?.window));
  },
};

// Keep both plugins together: their order is what makes the popup guard work.
export const siteCompatPlugins = [popupCapturePlugin, siteCompatPlugin];
