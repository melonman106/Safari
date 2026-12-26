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

const capturedOpen = new WeakMap();
const patchedWindows = new WeakSet();

function captureWindowOpen(context) {
  const win = context?.window;
  if (!win || capturedOpen.has(win)) return;
  try {
    capturedOpen.set(win, {
      open: win.open,
      protoOpen: win.Window?.prototype?.open,
    });
  } catch {
    // A window that does not allow reads keeps its own behavior.
  }
}

function patchWindowOpen(context) {
  const win = context?.window;
  if (!win || patchedWindows.has(win)) return;
  const saved = capturedOpen.get(win);
  if (!saved) return;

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
        try {
          return popupOpen.apply(this, arguments);
        } catch {
          // If the popup cannot open, use the normal in-app tab handler.
        }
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

  guardOpen(win, win.open, saved.open);
  if (win.Window?.prototype) {
    guardOpen(win.Window.prototype, win.Window.prototype.open, saved.protoOpen);
  }
  patchedWindows.add(win);
}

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

    // Capture Scramjet's popup-capable window.open before ChemicalJS replaces
    // it, then let Google sign-in URLs use it again. Other popups keep opening
    // as Safari tabs. User plugins register after ChemicalJS's own init hooks,
    // so the patch already runs after `chemical-window-open`. Do not name that
    // plugin in both taps: both taps share one plugin name, and a before/after
    // pair would make a dependency loop that drops the whole hook list.
    plugin.tap(frame.hooks.init.post, captureWindowOpen, {
      before: ["chemical-window-open"],
    });
    plugin.tap(frame.hooks.init.post, patchWindowOpen);
  },
};
