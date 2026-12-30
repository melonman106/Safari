<script>
  import { onDestroy, onMount, tick } from "svelte";
  import Chemical from "chemicaljs/Chemical";
  import {
    AddressBar,
    Autocomplete,
    Tab,
    TabBar,
    TabClose,
    TabFavicon,
    TabFrame,
    Tabs,
  } from "chemicaljs/tabs";
  import searchEngines from "chemicaljs/searchEngines";
  import {
    ExtensionBadge,
    ExtensionIcon,
    ExtensionList,
    ExtensionName,
    Extensions,
    ExtensionsMenu,
    ExtensionsTrigger,
  } from "chemicaljs/extensions";
  import Icon from "./lib/Icon.svelte";
  import ExtensionPopupHost from "./lib/ExtensionPopupHost.svelte";
  import StartPage from "./lib/StartPage.svelte";
  import Sidebar from "./lib/Sidebar.svelte";
  import TabOverview from "./lib/TabOverview.svelte";
  import Settings from "./lib/Settings.svelte";
  import { displayTitle, hostOf } from "./lib/favorites.js";
  import {
    defaultFavorites,
    isWebUrl,
    loadFavorites,
    loadPreferences,
    saveFavorites,
    savePreferences,
  } from "./lib/preferences.js";
  import { isEditableTarget, siteCompatPlugins } from "./lib/site-compat.js";
  import { installExtensionPowers } from "./lib/extension-powers.js";
  import { IMPORT_NOTE_KEY } from "./lib/site-data.js";
  import { clearSiteData, siteFromInput, urlMatchesSite } from "./lib/site-clear.js";
  import { castingSupport } from "./lib/casting.js";
  import { openCastPanel } from "./lib/cast-panel.js";

  const READING_KEY = "safari-proxy:reading-list";
  const SESSION_KEY = "safari-proxy:session-open";
  const wispUrl =
    import.meta.env.VITE_WISP_URL ||
    (typeof location !== "undefined"
      ? `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/wisp/`
      : "");

  function makeId() {
    return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  // A new app tab starts on the Start Page. History stays saved, but old tabs
  // are not reopened. Reloading in the same tab keeps the current tabs, and a
  // site data import keeps its imported tabs.
  function prepareSessionTabs() {
    try {
      if (sessionStorage.getItem(SESSION_KEY)) return;
      sessionStorage.setItem(SESSION_KEY, "1");
      if (sessionStorage.getItem(IMPORT_NOTE_KEY)) return;
      const raw = JSON.parse(localStorage.getItem("chemical:tabs") || "null");
      if (!raw || !Array.isArray(raw.tabs) || !raw.tabs.length) return;
      const tab = {
        id: makeId(),
        title: "New Tab",
        url: "",
        favicon: "",
        pinned: false,
        history: [""],
        historyIndex: 0,
      };
      const history = Array.isArray(raw.history) ? raw.history : [];
      localStorage.setItem(
        "chemical:tabs",
        JSON.stringify({ activeId: tab.id, tabs: [tab], history }),
      );
    } catch {
      // Keep the saved tabs when storage is unavailable.
    }
  }

  prepareSessionTabs();

  function loadReadingList() {
    if (typeof localStorage === "undefined") return [];
    try {
      const raw = JSON.parse(localStorage.getItem(READING_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw
        .filter((item) => item && typeof item.url === "string" && item.url)
        .slice(0, 50)
        .map((item) => ({
          id: typeof item.id === "string" && item.id ? item.id : makeId(),
          url: item.url,
          title: typeof item.title === "string" ? item.title : "",
          favicon: typeof item.favicon === "string" ? item.favicon : "",
        }));
    } catch {
      return [];
    }
  }

  let chemical = $state();
  let ready = $state(false);
  let tabs = $state();

  let adblockStats = $state({ blocked: 0 });
  let readingList = $state(loadReadingList());
  let preferences = $state(loadPreferences());
  let favorites = $state(loadFavorites());
  let settingsOpen = $state(false);
  let settingsSection = $state("appearance");
  let contextMenu = $state(null);
  let contextMenuEl;
  let contextReturnFocus = null;
  let systemDark = $state(
    typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-color-scheme: dark)")?.matches),
  );

  let sidebarOpen = $state(false);
  let overviewOpen = $state(false);
  let shareOpen = $state(false);
  let privacyOpen = $state(false);
  let privacyClear = $state("");
  let privacyClearing = $state(false);
  let castOpen = $state(false);
  let moreOpen = $state(false);
  let castSupported = $state(false);
  let extensionsUi = $state();
  let extensionsAnchor = $state();
  let importNote = $state("");
  let castPanel = null;
  let addressFocused = $state(false);
  let loading = $state(false);
  let fullscreen = $state(false);

  let toastMessage = $state("");
  let toastCounter = $state(0);
  let toastAction = $state(null);
  let toastLong = $state(false);
  let tabMenu = $state(null);
  let bootFailed = $state(false);
  let toastTimer;
  let signInToastAt = 0;
  let loadTimer;
  let bootTimer;
  let darkQuery;
  let lastActiveId = "";
  let pendingTarget = "";
  let lastFrameLoadAt = 0;
  let navError = $state(null);
  const tabErrors = new Map();

  function setNavError(error) {
    navError = error;
    if (activeId) {
      if (error) tabErrors.set(activeId, error);
      else tabErrors.delete(activeId);
    }
  }

  let extensionPowersEngine = null;
  let extensionPowersCleanup = null;

  let activeTab = $derived(tabs?.getActiveTab() ?? null);
  let activeId = $derived(activeTab?.id ?? "");
  let activeUrl = $derived(activeTab?.url ?? "");
  let activeSite = $derived(activeUrl ? siteFromInput(activeUrl) : "");
  let showStart = $derived(!activeUrl);
  let devtoolsOpen = $derived(Boolean(tabs?.isDevtoolsOpen?.(activeId)));
  let tabList = $derived(tabs?.getTabs() ?? []);
  let historyList = $derived(tabs?.getHistory() ?? []);
  let activeInReading = $derived(
    Boolean(activeUrl) && readingList.some((item) => item.url === activeUrl),
  );
  let visibleFavorites = $derived(
    favorites.filter(
      (item) =>
        item && typeof item.label === "string" && item.label.trim() && isWebUrl(item.url),
    ),
  );
  let menuTab = $derived(
    tabMenu ? (tabList.find((tab) => tab.id === tabMenu.id) ?? null) : null,
  );

  function makeAdblock({ AdblockPlugin }) {
    return new AdblockPlugin({
      defaultRules: true,
      onBlock: () => {
        adblockStats.blocked += 1;
      },
    });
  }

  onMount(() => {
    bootTimer = setTimeout(() => {
      if (!ready) bootFailed = true;
    }, 15000);
    window.addEventListener("safari-proxy-blocked", handleProxyBlocked);
    window.addEventListener("safari-signin-blocked", handleSignInBlocked);
    window.addEventListener("safari-popup-blocked", handlePopupBlocked);
    window.__safariShell = true;
    // Ask the browser to keep site data and the proxy cache between visits.
    navigator.storage?.persist?.().catch(() => {});
    darkQuery = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (darkQuery) {
      systemDark = darkQuery.matches;
      darkQuery.addEventListener?.("change", handleSchemeChange);
    }
    window.addEventListener("safari-context-menu", handleFrameContextMenu);
    window.addEventListener("safari-toggle-fullscreen", toggleFullscreen);
    window.addEventListener("safari-toggle-devtools", toggleDevtools);
    window.addEventListener("safari-frame-escape", handleFrameEscape);
    window.addEventListener("resize", dismissContextMenu);
    window.addEventListener("blur", dismissContextMenu);
    castSupported = castingSupport().supported;
    try {
      const note = sessionStorage.getItem(IMPORT_NOTE_KEY);
      if (note) {
        sessionStorage.removeItem(IMPORT_NOTE_KEY);
        importNote = note;
      }
    } catch {
      // The toast after an import is optional.
    }
  });

  $effect(() => {
    if (ready) {
      bootFailed = false;
      clearTimeout(bootTimer);
    }
  });

  $effect(() => {
    const engine = ready ? chemical?.extensions : null;
    if (!engine || engine === extensionPowersEngine) return;
    extensionPowersEngine = engine;
    extensionPowersCleanup?.();
    extensionPowersCleanup = installExtensionPowers(engine);
  });

  $effect(() => {
    if (ready && importNote) {
      const message = importNote;
      importNote = "";
      showToast(message);
    }
  });

  $effect(() => {
    if (activeId !== lastActiveId) {
      lastActiveId = activeId;
      closeCast();
      stopLoading();
      const remembered = tabErrors.get(activeId) ?? null;
      navError = remembered;
      pendingTarget = remembered?.target || activeUrl;
      lastFrameLoadAt = 0;
      if (!remembered && iframeFailure(activeIframe())) failNavigation();
    }
  });

  $effect(() => {
    if (typeof document === "undefined") return;
    const title = activeTab?.title;
    document.title =
      title && title !== "New Tab" && title !== activeUrl ? `${title} — Safari` : "Safari";
  });

  $effect(() => {
    try {
      localStorage.setItem(READING_KEY, JSON.stringify(readingList));
    } catch {
      // Storage can be unavailable in private windows. Keep the list in memory.
    }
  });

  $effect(() => {
    savePreferences($state.snapshot(preferences));
  });

  $effect(() => {
    saveFavorites($state.snapshot(favorites));
  });

  $effect(() => {
    if (typeof document === "undefined") return;
    const theme =
      preferences.theme === "dark" || (preferences.theme === "system" && systemDark)
        ? "dark"
        : "light";
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "dark" ? "#1e1e20" : "#f2f2f0");
  });

  onDestroy(() => {
    extensionPowersCleanup?.();
    clearTimeout(toastTimer);
    clearTimeout(loadTimer);
    clearTimeout(bootTimer);
    window.removeEventListener("safari-proxy-blocked", handleProxyBlocked);
    window.removeEventListener("safari-signin-blocked", handleSignInBlocked);
    window.removeEventListener("safari-popup-blocked", handlePopupBlocked);
    window.removeEventListener("safari-context-menu", handleFrameContextMenu);
    window.removeEventListener("safari-toggle-fullscreen", toggleFullscreen);
    window.removeEventListener("safari-toggle-devtools", toggleDevtools);
    window.removeEventListener("safari-frame-escape", handleFrameEscape);
    window.removeEventListener("resize", dismissContextMenu);
    window.removeEventListener("blur", dismissContextMenu);
    try {
      darkQuery?.removeEventListener?.("change", handleSchemeChange);
    } catch {
      // The media query is gone with the page.
    }
    window.__safariShell = false;
  });

  function handlePopupBlocked() {
    showToast("Allow popups to sign in with Google");
  }

  function handleSignInBlocked(event) {
    const now = performance.now();
    if (now - signInToastAt < 3000) return;
    signInToastAt = now;
    // "qr" is the flow value from discordSignInBlock() in lib/proxy-transport.js.
    const qr = event?.detail?.flow === "qr";
    showToast(
      qr
        ? "Discord is blocking QR sign-in from Cloudflare. Scan the new code, or select Open Directly."
        : "Discord is blocking email and password sign-in from Cloudflare.",
      8000,
      { action: { label: "Open Directly", run: openDirect }, long: true },
    );
  }

  function runToastAction() {
    const action = toastAction;
    clearTimeout(toastTimer);
    toastMessage = "";
    toastAction = null;
    action?.run?.();
  }

  function showToast(message, duration = 2600, options = {}) {
    toastMessage = message;
    toastAction = options.action || null;
    toastLong = Boolean(options.long);
    toastCounter += 1;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastMessage = "";
      toastAction = null;
    }, duration);
  }

  function closeTransient() {
    sidebarOpen = false;
    overviewOpen = false;
    shareOpen = false;
    privacyOpen = false;
    privacyClear = "";
    closeCast();
    moreOpen = false;
    tabMenu = null;
    contextMenu = null;
    contextReturnFocus = null;
    extensionsUi?.closeMenu?.();
    chemical?.extensions?.closeAllPopups?.();
  }

  function handleSchemeChange(event) {
    systemDark = Boolean(event?.matches);
  }

  function closePopovers() {
    shareOpen = false;
    privacyOpen = false;
    privacyClear = "";
    moreOpen = false;
  }

  function openSettings(section = "appearance") {
    overviewOpen = false;
    shareOpen = false;
    privacyOpen = false;
    privacyClear = "";
    closeCast();
    moreOpen = false;
    tabMenu = null;
    contextMenu = null;
    contextReturnFocus = null;
    extensionsUi?.closeMenu?.();
    chemical?.extensions?.closeAllPopups?.();
    settingsSection = ["newtab", "sidebar", "data", "extensions"].includes(section)
      ? section
      : "appearance";
    settingsOpen = true;
  }

  function openContextMenu(x, y, items) {
    if (!items.length) return;
    const returnFocus =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    // Keep the sidebar or tab overview open behind the menu.
    shareOpen = false;
    privacyOpen = false;
    tabMenu = null;
    contextReturnFocus = returnFocus;
    const width = 244;
    const height = Math.min(
      window.innerHeight - 16,
      items.reduce((total, item) => total + (item.separator ? 11 : 34), 14),
    );
    contextMenu = {
      x: Math.round(Math.max(8, Math.min(x, window.innerWidth - width - 8))),
      y: Math.round(Math.max(8, Math.min(y, window.innerHeight - height - 8))),
      items,
    };
    tick().then(() => {
      if (!contextMenu) return;
      const first = contextMenuEl?.querySelector(".popover-item:not(:disabled)");
      first?.focus({ preventScroll: true });
    });
  }

  function closeContextMenu(restoreFocus = false) {
    const target = restoreFocus ? contextReturnFocus : null;
    contextMenu = null;
    contextReturnFocus = null;
    if (target && target.isConnected && typeof target.focus === "function") {
      try {
        target.focus({ preventScroll: true });
      } catch {
        // The control may be gone.
      }
    }
  }

  function dismissContextMenu() {
    contextMenu = null;
    contextReturnFocus = null;
  }

  function runContextItem(item) {
    closeContextMenu(true);
    try {
      item.action?.();
    } catch {
      // Keep the browser usable when an action fails.
    }
  }

  function handleContextMenuKeydown(event) {
    const menu = contextMenuEl;
    if (!menu) return;
    if (event.key === "Tab") {
      event.preventDefault();
      return;
    }
    const items = [...menu.querySelectorAll(".popover-item:not(:disabled)")];
    if (!items.length) return;
    const index = items.indexOf(document.activeElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[index < 0 ? 0 : (index + 1) % items.length].focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length].focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0].focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1].focus();
    }
  }

  function fullscreenMenuItem() {
    return {
      label: fullscreen ? "Show Top Bar" : "Hide Top Bar",
      icon: fullscreen ? "fullscreen-exit" : "fullscreen",
      action: () => toggleFullscreen(),
    };
  }

  function devtoolsMenuItem() {
    return {
      label: devtoolsOpen ? "Hide Developer Tools" : "Show Developer Tools",
      icon: "devtools",
      disabled: !activeUrl,
      action: () => toggleDevtools(),
    };
  }

  function handleAppContextMenu(event) {
    if (event.defaultPrevented || settingsOpen) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("input, textarea, select, [contenteditable='true']")) {
      return;
    }
    event.preventDefault();
    let x = Number(event.clientX) || 0;
    let y = Number(event.clientY) || 0;
    if (!x && !y && target) {
      try {
        const rect = target.getBoundingClientRect();
        x = rect.left + Math.min(rect.width / 2, 24);
        y = rect.top + rect.height / 2;
      } catch {
        // Keep the pointer position.
      }
    }

    const contextItem = target?.closest("[data-context-url]");
    const url = contextItem?.dataset.contextUrl || "";
    if (url) {
      const kind = contextItem.dataset.contextKind || "";
      const id = contextItem.dataset.contextId || "";
      const inSidebar = Boolean(contextItem.closest(".sidebar"));
      const items = [
        { label: "Open", icon: "globe", action: () => navigate(url) },
        {
          label: "Open in New Tab",
          icon: "plus-square",
          action: () => tabs?.newTab(url),
        },
        {
          label: "Copy Link",
          icon: "copy",
          action: () => copyText(url, "Link copied"),
        },
      ];
      if (kind === "favorite") {
        items.push({ separator: true });
        items.push({
          label: "Edit Favorites…",
          icon: "pencil",
          action: () => openSettings(inSidebar ? "sidebar" : "newtab"),
        });
      } else if (kind === "reading" && id) {
        items.push({ separator: true });
        items.push({
          label: "Remove from Reading List",
          icon: "trash",
          action: () => removeReading(id),
        });
      } else if (kind === "history" && id) {
        items.push({ separator: true });
        items.push({
          label: "Remove from History",
          icon: "trash",
          action: () => removeHistory(id),
        });
      }
      items.push({ separator: true });
      items.push(devtoolsMenuItem());
      items.push(fullscreenMenuItem());
      openContextMenu(x, y, items);
      return;
    }

    const items = [{ label: "New Tab", icon: "plus", action: () => openNewTab() }];
    if (activeUrl) {
      items.push({ label: "Reload Page", icon: "reload", action: () => reloadPage() });
    }
    items.push({ separator: true });
    items.push(devtoolsMenuItem());
    items.push(fullscreenMenuItem());
    items.push({
      label: "Customize New Tab…",
      icon: "image",
      action: () => openSettings("newtab"),
    });
    items.push({ label: "Edit Sidebar…", icon: "pencil", action: () => openSettings("sidebar") });
    items.push({
      label: "Settings…",
      icon: "settings",
      action: () => openSettings("appearance"),
    });
    openContextMenu(x, y, items);
  }

  function handleFrameContextMenu(event) {
    const detail = event?.detail;
    if (!detail || typeof detail !== "object") return;
    const link = typeof detail.link === "string" ? detail.link : "";
    const image = typeof detail.image === "string" ? detail.image : "";
    const selection =
      typeof detail.selection === "string" ? detail.selection.trim().slice(0, 140) : "";
    const items = [];
    const push = (item) => items.push(item);
    const press = (action) => () => action();

    if (link) {
      push({
        label: "Open Link in New Tab",
        icon: "plus-square",
        action: press(() => tabs?.newTab(link)),
      });
      push({
        label: "Copy Link",
        icon: "copy",
        action: press(() => copyText(link, "Link copied")),
      });
      push({ separator: true });
    }
    if (image) {
      push({
        label: "Open Image in New Tab",
        icon: "image",
        action: press(() => tabs?.newTab(image)),
      });
      push({
        label: "Copy Image Address",
        icon: "copy",
        action: press(() => copyText(image, "Image address copied")),
      });
      push({ separator: true });
    }
    if (selection) {
      push({
        label: "Copy",
        icon: "copy",
        action: press(() => copyText(selection, "Copied")),
      });
      push({
        label: "Search the Web",
        icon: "search",
        action: press(() =>
          navigate(`https://duckduckgo.com/?q=${encodeURIComponent(selection)}`),
        ),
      });
      push({ separator: true });
    }
    push({ label: "Back", icon: "back", disabled: !tabs?.canBack(), action: press(goBack) });
    push({
      label: "Forward",
      icon: "forward",
      disabled: !tabs?.canForward(),
      action: press(goForward),
    });
    push({ label: "Reload", icon: "reload", action: press(reloadPage) });
    if (activeUrl) {
      push({ separator: true });
      push({
        label: activeInReading ? "Remove from Reading List" : "Add to Reading List",
        icon: activeInReading ? "check" : "book",
        action: press(toggleReadingList),
      });
      push({
        label: "Copy Page Link",
        icon: "copy",
        action: press(() => copyText(activeUrl, "Link copied")),
      });
    }
    push({ separator: true });
    push(devtoolsMenuItem());
    push(fullscreenMenuItem());
    while (items.length && items[items.length - 1].separator) items.pop();
    if (!items.length) return;
    openContextMenu(Number(detail.x) || 0, Number(detail.y) || 0, items);
  }

  function stopLoading() {
    clearTimeout(loadTimer);
    loading = false;
  }

  const IFRAME_ERROR_PATTERN =
    /this site can[’']t be reached|might be temporarily down|it may have moved permanently|err_(?:connection|name|internet|address|timed|empty|ssl|proxy|cert|http2|quic|dns)/i;

  function activeIframe() {
    if (!activeId) return null;
    return document.getElementById(`chemical-panel-${activeId}`)?.querySelector("iframe") ?? null;
  }

  function iframeFailure(iframe, timedOut = false) {
    if (!iframe) return false;
    const src = iframe.getAttribute("src") || "";
    if (!src || src === "about:blank") return false;
    try {
      const doc = iframe.contentDocument;
      if (!doc) return true;
      // A load event can arrive while the proxied page is still being built.
      // Treat it as a failure only when the page stays empty until the timeout.
      if (doc.readyState === "loading") return timedOut;
      if (!doc.body) return timedOut;
      const text = (doc.body.innerText || "").replace(/\s+/g, " ").trim();
      return text.length < 1200 && IFRAME_ERROR_PATTERN.test(text);
    } catch {
      return true;
    }
  }

  function targetFromProxySrc(src) {
    try {
      const path = new URL(src, location.origin).pathname;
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

  function displayTarget(target) {
    const value = String(target || "").trim();
    if (!value) return "this page";
    try {
      if (/^https?:\/\//i.test(value)) {
        const url = new URL(value);
        const label = `${url.host}${url.pathname === "/" ? "" : url.pathname}${url.search}`;
        return label.length > 96 ? `${label.slice(0, 93)}…` : label;
      }
    } catch {
      // Show the raw text when it is not a complete URL.
    }
    return value.length > 96 ? `${value.slice(0, 93)}…` : value;
  }

  function startLoading() {
    loading = true;
    clearTimeout(loadTimer);
    loadTimer = setTimeout(() => {
      if (loading && iframeFailure(activeIframe(), true)) failNavigation();
      else stopLoading();
    }, 12000);
  }

  function failNavigation() {
    const iframe = activeIframe();
    const failingSrc = iframe?.getAttribute("src") || "";
    const target = targetFromProxySrc(failingSrc) || pendingTarget || activeUrl;
    if (!target) return;
    stopLoading();
    setNavError({ target, display: displayTarget(target), reason: "failed" });
  }

  function handleProxyBlocked(event) {
    const detail = event?.detail;
    if (!detail?.host) return;
    let currentHost = "";
    try {
      currentHost = new URL(activeUrl).hostname.toLowerCase();
    } catch {
      return;
    }
    if (!currentHost) return;
    const blockedHost = String(detail.host).toLowerCase();
    const related =
      blockedHost === currentHost ||
      (currentHost.endsWith(`.${blockedHost}`) || blockedHost.endsWith(`.${currentHost}`));
    if (!related) return;
    if (navError?.reason === "blocked" && navError?.target === activeUrl) return;
    stopLoading();
    pendingTarget = activeUrl;
    setNavError({ target: activeUrl, display: displayTarget(activeUrl), reason: "blocked" });
  }

  function handleTabChange(url, tab) {
    if (tab?.id && tab.id !== activeId) return;
    closeTransient();
    if (!url) {
      pendingTarget = "";
      setNavError(null);
      stopLoading();
      return;
    }
    if (navError && (url === navError.target || url === pendingTarget)) {
      stopLoading();
      return;
    }
    pendingTarget = url;
    setNavError(null);
    if (performance.now() - lastFrameLoadAt < 2000) {
      stopLoading();
      return;
    }
    if (!loading) startLoading();
  }

  function handleFrameLoad(event) {
    const iframe = event?.currentTarget;
    const panel = iframe?.closest?.('[role="tabpanel"]');
    if (!panel || panel.id !== `chemical-panel-${activeId}`) return;
    lastFrameLoadAt = performance.now();
    if (iframeFailure(iframe)) {
      failNavigation();
      return;
    }
    if (navError?.reason === "blocked" && navError.target === activeUrl) {
      stopLoading();
      return;
    }
    setNavError(null);
    stopLoading();
  }

  function navigate(url) {
    if (!url) return;
    closeTransient();
    pendingTarget = url;
    setNavError(null);
    startLoading();
    tabs?.go(url);
  }

  function goBack() {
    if (!tabs?.canBack()) return;
    setNavError(null);
    pendingTarget = "";
    startLoading();
    tabs.back();
  }

  function goForward() {
    if (!tabs?.canForward()) return;
    setNavError(null);
    pendingTarget = "";
    startLoading();
    tabs.forward();
  }

  function reloadPage() {
    if (navError) {
      retryNavigation();
      return;
    }
    if (!activeUrl) return;
    pendingTarget = activeUrl;
    startLoading();
    tabs?.reload();
  }

  function retryNavigation() {
    const target = navError?.target || pendingTarget || activeUrl;
    setNavError(null);
    if (!target) {
      window.location.reload();
      return;
    }
    pendingTarget = target;
    startLoading();
    if (target === activeUrl && tabs?.reload) tabs.reload();
    else tabs?.go(target);
  }

  function openDirect() {
    const target = navError?.target || activeUrl;
    if (!target) return;
    window.open(target, "_blank", "noopener,noreferrer");
  }

  function searchFromError() {
    const target = navError?.target || pendingTarget || activeUrl || "web";
    let query = target;
    try {
      if (/^https?:\/\//i.test(target)) {
        const url = new URL(target);
        if (/(^|\.)duckduckgo\.com$/i.test(url.hostname) && url.searchParams.get("q")) {
          query = url.searchParams.get("q");
        }
      }
    } catch {
      // Keep the raw target as the search query.
    }
    const next = `https://duckduckgo.com/?q=${encodeURIComponent(query)}`;
    setNavError(null);
    pendingTarget = next;
    startLoading();
    tabs?.go(next);
  }

  function openNewTab() {
    closeTransient();
    tabs?.newTab();
  }

  function toggleSidebar() {
    const next = !sidebarOpen;
    closeTransient();
    sidebarOpen = next;
  }

  function toggleOverview() {
    const next = !overviewOpen;
    closeTransient();
    overviewOpen = next;
  }

  function toggleShare() {
    if (!activeUrl) return;
    const next = !shareOpen;
    closeTransient();
    shareOpen = next;
  }

  function togglePrivacy() {
    const next = !privacyOpen;
    closeTransient();
    privacyClear = "";
    privacyOpen = next;
  }

  function getSiteController() {
    return chemical?.extensions?.controller ?? null;
  }

  function reloadTabsForSite(site) {
    if (!site || !tabs) return;
    for (const tab of tabs.getTabs()) {
      if (urlMatchesSite(tab.url, site)) tabs.reload(tab.id);
    }
  }

  async function clearDataForSite(site) {
    const result = await clearSiteData(site, { controller: getSiteController() });
    if (result.total) reloadTabsForSite(result.site);
    return result;
  }

  async function confirmClearCurrentSite() {
    if (!activeSite || privacyClearing) return;
    const site = activeSite;
    privacyClearing = true;
    try {
      const result = await clearDataForSite(site);
      privacyOpen = false;
      privacyClear = "";
      showToast(
        result.total ? `Cleared site data for ${site}` : `No site data found for ${site}`,
      );
    } catch (error) {
      showToast(
        error?.message === "not-ready"
          ? "Safari is still starting. Try again."
          : "Could not clear site data.",
      );
    } finally {
      privacyClearing = false;
    }
  }

  function closeCast() {
    const panel = castPanel;
    castPanel = null;
    castOpen = false;
    try {
      panel?.close?.();
    } catch {
      // The page went away with the panel.
    }
  }

  function toggleCast() {
    if (!activeUrl) return;
    const wasOpen = castOpen && Boolean(castPanel?.isConnected?.());
    closeTransient();
    if (wasOpen) return;
    const doc = castRootDocument();
    if (!doc || !doc.documentElement) return;
    let panel = null;
    panel = openCastPanel(doc, {
      supported: castSupported,
      onClose: () => {
        if (castPanel === panel) {
          castPanel = null;
          castOpen = false;
        }
      },
    });
    if (!panel) return;
    castPanel = panel;
    castOpen = true;
  }

  function toggleMore() {
    const next = !moreOpen;
    closeTransient();
    moreOpen = next;
  }

  function castRootDocument() {
    const iframe = activeIframe();
    if (!iframe) return null;
    try {
      return iframe.contentDocument;
    } catch {
      return null;
    }
  }

  function extensionErrorText(error) {
    const message = String(error?.message || "");
    if (/no manifest\.json/i.test(message)) return "That file has no manifest.json.";
    if (/invalid manifest/i.test(message)) return "That extension has an invalid manifest.";
    if (/zip|crx|central directory|end of data|signature/i.test(message)) {
      return "That file is not a valid .crx or .zip extension.";
    }
    return "The extension action did not finish.";
  }

  function openExtensionPage(url) {
    if (!url) return;
    settingsOpen = false;
    closeTransient();
    tabs?.newTab(url);
  }

  function selectTab(id) {
    tabs?.select(id);
    overviewOpen = false;
  }

  function closeTab(id) {
    if (id === activeId) stopLoading();
    tabs?.close(id);
  }

  function newTabFromOverview() {
    overviewOpen = false;
    tabs?.newTab();
  }

  function openTabMenu(event, tab) {
    event.preventDefault();
    const wasSelected = activeId === tab.id;
    closeTransient();
    if (!wasSelected) tabs?.select(tab.id);
    const width = 228;
    const height = 278;
    const x = Math.max(8, Math.min(event.clientX, window.innerWidth - width - 8));
    const y = Math.max(8, Math.min(event.clientY, window.innerHeight - height - 8));
    tabMenu = { id: tab.id, x, y };
  }

  function togglePinTab(id) {
    tabMenu = null;
    tabs?.togglePin(id);
  }

  function duplicateTab(id) {
    stopLoading();
    tabMenu = null;
    tabs?.duplicate(id);
  }

  function canCloseOthers(id) {
    return tabList.some((tab) => tab.id !== id && !tab.pinned);
  }

  function canCloseRight(id) {
    const index = tabList.findIndex((tab) => tab.id === id);
    return index !== -1 && tabList.slice(index + 1).some((tab) => !tab.pinned);
  }

  function closeOtherTabs(id) {
    if (id !== activeId) stopLoading();
    tabMenu = null;
    tabs?.closeOthers(id);
  }

  function closeTabsRight(id) {
    const index = tabList.findIndex((tab) => tab.id === id);
    const closesActive =
      index !== -1 && tabList.slice(index + 1).some((tab) => tab.id === activeId);
    if (closesActive) stopLoading();
    tabMenu = null;
    tabs?.closeToRight(id);
  }

  function closeMenuTab(id) {
    tabMenu = null;
    closeTab(id);
  }

  function removeHistory(id) {
    tabs?.removeHistory(id);
  }

  function clearHistory() {
    tabs?.clearHistory();
    showToast("History cleared");
  }

  function resetBlocked() {
    adblockStats.blocked = 0;
    showToast("Privacy count reset");
  }

  function removeReading(id) {
    readingList = readingList.filter((item) => item.id !== id);
    showToast("Removed from Reading List");
  }

  function toggleReadingList() {
    if (!activeUrl) return;
    if (activeInReading) {
      readingList = readingList.filter((item) => item.url !== activeUrl);
      showToast("Removed from Reading List");
    } else {
      const title =
        activeTab?.title && activeTab.title !== "New Tab" && activeTab.title !== activeUrl
          ? activeTab.title
          : activeUrl;
      readingList = [
        {
          id: makeId(),
          url: activeUrl,
          title,
          favicon: activeTab?.favicon || "",
        },
        ...readingList,
      ].slice(0, 50);
      showToast("Added to Reading List");
    }
    shareOpen = false;
  }

  function suggestionValue(item) {
    return item.url;
  }

  function localSuggestions(query) {
    const raw = String(query ?? "").trim();
    if (!raw) return [];

    const lower = raw.toLowerCase();
    const seen = new Set();
    const results = [];

    function add(entry) {
      if (!entry?.url || results.length >= 7 || seen.has(entry.url)) return;
      seen.add(entry.url);
      results.push({
        type: "rich",
        url: entry.url,
        data: {
          title: entry.title,
          description: entry.description,
          ...(entry.image ? { image: entry.image } : {}),
        },
      });
    }

    const looksLikeUrl =
      /^https?:\/\//i.test(raw) || (raw.includes(".") && !/\s/.test(raw));
    if (looksLikeUrl) {
      let host = raw;
      try {
        host =
          new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.replace(
            /^www\./,
            "",
          ) || raw;
      } catch {
        // Keep the typed value when it is not a complete URL.
      }
      add({
        url: raw,
        title: `Go to ${host}`,
        description: "Open website",
        image: "/safari-golden-gate.png",
      });
    } else {
      add({
        url: raw,
        title: raw,
        description: "Search with DuckDuckGo",
        image: "/safari-golden-gate.png",
      });
    }

    for (const favorite of visibleFavorites) {
      if (
        favorite.label.toLowerCase().includes(lower) ||
        hostOf(favorite.url).includes(lower)
      ) {
        add({
          url: favorite.url,
          title: favorite.label,
          description: hostOf(favorite.url),
          image: favorite.icon,
        });
      }
    }

    for (const entry of readingList) {
      const title = displayTitle(entry.title, entry.url);
      if (title.toLowerCase().includes(lower) || hostOf(entry.url).includes(lower)) {
        add({
          url: entry.url,
          title,
          description: `Reading List · ${hostOf(entry.url)}`,
          image: entry.favicon || "/safari-golden-gate.png",
        });
      }
    }

    for (const tab of tabList) {
      if (!tab.url) continue;
      const title = displayTitle(tab.title, tab.url);
      if (title.toLowerCase().includes(lower) || hostOf(tab.url).includes(lower)) {
        add({
          url: tab.url,
          title,
          description: `Open tab · ${hostOf(tab.url)}`,
          image: tab.favicon || "/safari-golden-gate.png",
        });
      }
    }

    for (const entry of historyList) {
      const title = displayTitle(entry.title, entry.url);
      const host = hostOf(entry.url);
      if (
        title.toLowerCase().includes(lower) ||
        host.includes(lower) ||
        entry.url.toLowerCase().includes(lower)
      ) {
        add({
          url: entry.url,
          title,
          description: host,
          image: entry.favicon || "/safari-golden-gate.png",
        });
      }
    }

    return results;
  }

  function retryProxy() {
    window.location.reload();
  }

  function openInNewTab() {
    const url = activeUrl;
    closeTransient();
    if (url) tabs?.newTab(url);
  }

  function legacyCopy(text) {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.top = "-1000px";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }

  async function copyLink() {
    const url = activeUrl;
    if (!url) return;
    let copied = false;
    try {
      await navigator.clipboard.writeText(url);
      copied = true;
    } catch {
      copied = legacyCopy(url);
    }
    shareOpen = false;
    showToast(copied ? "Link copied" : "Could not copy the link");
  }

  async function copyText(text, message) {
    if (!text) return;
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      copied = legacyCopy(text);
    }
    showToast(copied ? message : "Could not copy");
  }

  function toggleFullscreen() {
    fullscreen = !fullscreen;
    closePopovers();
    dismissContextMenu();
    tabMenu = null;
  }

  function handleFrameEscape() {
    if (castOpen) closeCast();
    if (fullscreen) fullscreen = false;
  }

  function toggleDevtools() {
    if (!tabs?.toggleDevtools || !activeId || !activeUrl) return;
    closePopovers();
    dismissContextMenu();
    tabMenu = null;
    tabs.toggleDevtools(activeId);
  }

  function handleGlobalKeydown(event) {
    const altDevtoolsShortcut =
      event.altKey &&
      event.shiftKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      event.code === "KeyD" &&
      !isEditableTarget(event.target);
    const devtoolsShortcut =
      altDevtoolsShortcut ||
      event.key === "F12" ||
      ((event.ctrlKey || event.metaKey) && event.shiftKey && event.code === "KeyI") ||
      (event.metaKey && event.altKey && event.code === "KeyI");
    if (devtoolsShortcut && !event.repeat) {
      event.preventDefault();
      toggleDevtools();
      return;
    }
    if (event.key === "`" || event.code === "Backquote") {
      if (
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey ||
        settingsOpen ||
        isEditableTarget(event.target)
      ) {
        return;
      }
      event.preventDefault();
      toggleFullscreen();
      return;
    }
    if (event.key !== "Escape") return;
    if (contextMenu) {
      event.preventDefault();
      closeContextMenu(true);
      return;
    }
    if (settingsOpen) {
      event.preventDefault();
      settingsOpen = false;
      return;
    }
    if (shareOpen || privacyOpen || castOpen || moreOpen || overviewOpen || sidebarOpen || tabMenu) {
      event.preventDefault();
      closeTransient();
      return;
    }
    if (fullscreen) {
      event.preventDefault();
      fullscreen = false;
    }
  }
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<Chemical
  bind:this={chemical}
  bind:ready
  wisp={wispUrl}
  adblock={makeAdblock}
  plugins={siteCompatPlugins}
  extensions
/>

<Tabs
  bind:this={tabs}
  {chemical}
  {ready}
  persist
  searchEngine={searchEngines.duckduckgo}
  onchange={handleTabChange}
>
  <Extensions
    bind:this={extensionsUi}
    persist="safari-proxy:extensions"
    oninstall={() => showToast("Extension installed")}
    onuninstall={() => showToast("Extension removed")}
    ontoggle={({ enabled }) => showToast(enabled ? "Extension enabled" : "Extension disabled")}
    onerror={(error) => showToast(extensionErrorText(error))}
  >
  <div
    class="safari"
    class:fullscreen={fullscreen}
    data-loading={loading || undefined}
    oncontextmenu={handleAppContextMenu}
  >
    <header class="chrome" inert={settingsOpen || undefined}>
      <div class="toolbar">
        <div class="toolbar-left">
          <div class="traffic-lights" aria-hidden="true">
            <span class="traffic red">×</span>
            <span class="traffic yellow">−</span>
            <span class="traffic green">+</span>
          </div>

          <button
            type="button"
            class={["tool-icon", "sidebar-toggle", sidebarOpen && "active"]}
            onclick={toggleSidebar}
            aria-label="Show sidebar"
            aria-pressed={sidebarOpen}
            title="Show Sidebar"
          >
            <Icon name="sidebar" size={19} />
          </button>

          <div class="nav-group">
            <button
              type="button"
              class="tool-icon"
              onclick={goBack}
              disabled={!tabs?.canBack()}
              aria-label="Back"
              title="Back"
            >
              <Icon name="back" size={19} stroke={2} />
            </button>
            <button
              type="button"
              class="tool-icon"
              onclick={goForward}
              disabled={!tabs?.canForward()}
              aria-label="Forward"
              title="Forward"
            >
              <Icon name="forward" size={19} stroke={2} />
            </button>
          </div>
        </div>

        <div class="address-area">
          <div class={["address-shell", addressFocused && "focused"]}>
            <button
              type="button"
              class="privacy-button"
              onclick={togglePrivacy}
              aria-label="Privacy Report"
              aria-expanded={privacyOpen}
              title="Privacy Report"
            >
              <Icon name="shield" size={16} stroke={1.7} />
            </button>

            <AddressBar
              class="address-input"
              placeholder="Search or enter website name"
              aria-label="Address and search"
              autocapitalize="off"
              autocorrect="off"
              onfocus={() => {
                addressFocused = true;
                shareOpen = false;
                privacyOpen = false;
              }}
              onblur={() => {
                addressFocused = false;
              }}
              onkeydown={(event) => {
                if (event.key !== "Enter" || event.isComposing) return;
                const value = String(event.currentTarget.value || "").trim();
                if (!value) return;
                pendingTarget = value;
                setNavError(null);
                startLoading();
              }}
            />

            <Autocomplete
              class="suggestions"
              search={localSuggestions}
              getValue={suggestionValue}
              debounce={60}
              limit={7}
            />

            <button
              type="button"
              class="reload-button"
              onclick={reloadPage}
              disabled={!activeUrl && !navError}
              aria-label="Reload page"
              title="Reload page"
            >
              <Icon name="reload" size={15} stroke={2} />
            </button>
          </div>

          {#if privacyOpen}
            <div class="popover privacy-popover" role="dialog" aria-label="Privacy Report">
              <div class="privacy-head">
                <span class="privacy-badge"><Icon name="shield" size={18} stroke={1.8} /></span>
                <div>
                  <strong>Privacy Report</strong>
                  <span>
                    {ready
                      ? "Protection is active"
                      : bootFailed
                        ? "Protection did not start"
                        : "Starting protection…"}
                  </span>
                </div>
              </div>

              <div class="privacy-metric">
                <strong>{adblockStats.blocked}</strong>
                <span>
                  {adblockStats.blocked === 1 ? "tracker" : "trackers"} prevented in this session
                </span>
              </div>

              <div class="privacy-row">
                <span><Icon name="lock" size={14} /> Proxied connection</span>
                <b class={bootFailed ? "off" : ""}>
                  {ready ? "On" : bootFailed ? "Off" : "Starting"}
                </b>
              </div>
              <div class="privacy-row">
                <span><Icon name="shield" size={14} /> Ad blocking</span>
                <b class={bootFailed ? "off" : ""}>
                  {ready ? "On" : bootFailed ? "Off" : "Starting"}
                </b>
              </div>

              {#if activeSite}
                <div class="popover-sep"></div>
                {#if privacyClear}
                  <div class="privacy-clear" role="group" aria-label="Confirm clear site data">
                    <p class="privacy-clear-title">Clear data for “{privacyClear}”?</p>
                    <p class="privacy-clear-text">
                      Cookies, storage, databases, and cache for this site will be removed.
                      Cookies shared with a parent domain are removed too. Other sites keep their
                      data. Tabs for this site reload.
                    </p>
                    <div class="privacy-clear-actions">
                      <button
                        type="button"
                        class="privacy-clear-button danger"
                        onclick={confirmClearCurrentSite}
                        disabled={privacyClearing}
                      >
                        {privacyClearing ? "Clearing…" : "Clear Site Data"}
                      </button>
                      <button
                        type="button"
                        class="privacy-clear-button"
                        onclick={() => (privacyClear = "")}
                        disabled={privacyClearing}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                {:else}
                  <button
                    type="button"
                    class="privacy-clear-link"
                    onclick={() => (privacyClear = activeSite)}
                  >
                    <Icon name="trash" size={14} /> Clear Site Data for This Site…
                  </button>
                {/if}
              {/if}

              <div class="privacy-foot">
                <span>Chemical Proxy</span>
                {#if bootFailed}
                  <button type="button" onclick={retryProxy}>Reload proxy</button>
                {:else}
                  <button type="button" onclick={resetBlocked}>Reset count</button>
                {/if}
              </div>
            </div>
          {/if}
        </div>

        <div class="toolbar-right">
          <div class="popover-anchor">
            <button
              type="button"
              class={["tool-icon", shareOpen && "active"]}
              onclick={toggleShare}
              disabled={!activeUrl}
              aria-label="Share"
              aria-expanded={shareOpen}
              title={activeUrl ? "Share" : "Share (open a page first)"}
            >
              <Icon name="share" size={18} />
            </button>

            {#if shareOpen}
              <div class="popover share-popover" role="menu" aria-label="Share options">
                <button type="button" class="popover-item" role="menuitem" onclick={copyLink}>
                  <Icon name="copy" size={16} /> Copy Link
                </button>
                <button
                  type="button"
                  class="popover-item"
                  role="menuitem"
                  onclick={toggleReadingList}
                >
                  <Icon name={activeInReading ? "check" : "book"} size={16} />
                  {activeInReading ? "Remove from Reading List" : "Add to Reading List"}
                </button>
                <div class="popover-sep"></div>
                <button type="button" class="popover-item" role="menuitem" onclick={openInNewTab}>
                  <Icon name="plus-square" size={16} /> Open in New Tab
                </button>
              </div>
            {/if}
          </div>

          <button
            type="button"
            class={["tool-icon", "cast-toggle", castOpen && "active"]}
            onclick={toggleCast}
            disabled={!activeUrl}
            aria-label="Cast"
            aria-expanded={castOpen}
            title={activeUrl ? "Cast" : "Cast (open a page first)"}
          >
            <Icon name="cast" size={18} />
          </button>

          <div
            class="popover-anchor extensions-anchor"
            bind:this={extensionsAnchor}
            onpointerdown={closePopovers}
          >
            <ExtensionsTrigger
              class={["tool-icon", "extensions-toggle"]}
              aria-label="Extensions"
              title="Extensions"
            >
              <Icon name="extensions" size={18} />
            </ExtensionsTrigger>

            <ExtensionsMenu class="popover extensions-menu" aria-label="Extensions">
              <div class="ext-menu-head">Extensions</div>
              <ExtensionList>
                {#snippet empty()}
                  <p class="ext-menu-empty">No extensions installed.</p>
                {/snippet}
                {#snippet children(extension, actions)}
                  <div class="ext-menu-row">
                    <button
                      type="button"
                      class="ext-menu-main"
                      onclick={() => actions.trigger(extensionsAnchor)}
                      title={extension.title || extension.name}
                    >
                      <span class="ext-menu-icon"><ExtensionIcon /></span>
                      <span class="ext-menu-text">
                        <ExtensionName />
                        <span class="ext-menu-sub">
                          {extension.version ? `Version ${extension.version}` : "Extension"}{extension.enabled
                            ? ""
                            : " · Off"}
                        </span>
                      </span>
                      <ExtensionBadge class="ext-menu-badge" />
                    </button>
                    <button
                      type="button"
                      class="ext-menu-switch"
                      role="switch"
                      aria-checked={extension.enabled}
                      aria-label={extension.enabled
                        ? `Disable ${extension.name}`
                        : `Enable ${extension.name}`}
                      onclick={() => actions.toggleEnabled()}
                    >
                      <span class="switch" class:on={extension.enabled} aria-hidden="true">
                        <span class="switch-knob"></span>
                      </span>
                    </button>
                  </div>
                {/snippet}
              </ExtensionList>
              <div class="popover-sep"></div>
              <button
                type="button"
                class="popover-item"
                onclick={() => {
                  extensionsUi?.closeMenu();
                  extensionsUi?.openFilePicker();
                }}
              >
                <Icon name="upload" size={16} /> Install from File…
              </button>
              <button
                type="button"
                class="popover-item"
                onclick={() => {
                  extensionsUi?.closeMenu();
                  openSettings("extensions");
                }}
              >
                <Icon name="extensions" size={16} /> Manage Extensions…
              </button>
            </ExtensionsMenu>
          </div>

          <div class="popover-anchor more-anchor">
            <button
              type="button"
              class={["tool-icon", "tool-more", moreOpen && "active"]}
              onclick={toggleMore}
              aria-label="More"
              aria-expanded={moreOpen}
              title="More"
            >
              <Icon name="more" size={18} />
            </button>

            {#if moreOpen}
              <div class="popover more-popover" role="menu" aria-label="More options">
                <button
                  type="button"
                  class="popover-item"
                  role="menuitem"
                  disabled={!activeUrl}
                  onclick={() => {
                    moreOpen = false;
                    toggleCast();
                  }}
                >
                  <Icon name="cast" size={16} /> Cast…
                </button>
                <button
                  type="button"
                  class="popover-item"
                  role="menuitem"
                  onclick={() => {
                    moreOpen = false;
                    openSettings("extensions");
                  }}
                >
                  <Icon name="extensions" size={16} /> Extensions…
                </button>
                <button
                  type="button"
                  class="popover-item"
                  role="menuitem"
                  disabled={!activeUrl}
                  onclick={() => {
                    moreOpen = false;
                    toggleDevtools();
                  }}
                >
                  <Icon name="devtools" size={16} /> {devtoolsOpen
                    ? "Hide Developer Tools"
                    : "Show Developer Tools"}
                </button>
                <button
                  type="button"
                  class="popover-item"
                  role="menuitem"
                  onclick={() => {
                    moreOpen = false;
                    toggleFullscreen();
                  }}
                >
                  <Icon name={fullscreen ? "fullscreen-exit" : "fullscreen"} size={16} />
                  {fullscreen ? "Show Top Bar" : "Hide Top Bar"}
                </button>
              </div>
            {/if}
          </div>

          <button
            type="button"
            class="tool-icon"
            onclick={openNewTab}
            aria-label="New Tab"
            title="New Tab"
          >
            <Icon name="plus" size={19} stroke={1.9} />
          </button>

          <button
            type="button"
            class={["tool-icon", overviewOpen && "active"]}
            onclick={toggleOverview}
            aria-label="Tab Overview"
            aria-expanded={overviewOpen}
            title="Tab Overview"
          >
            <Icon name="tabs" size={18} />
          </button>

          <button
            type="button"
            class="tool-icon fullscreen-toggle"
            onclick={toggleFullscreen}
            aria-label="Fullscreen"
            aria-pressed={fullscreen}
            title={fullscreen ? "Show top bar (`)" : "Hide top bar (`)"}
          >
            <Icon name="fullscreen" size={17} stroke={1.9} />
          </button>

          <button
            type="button"
            class={["tool-icon", "devtools-toggle", devtoolsOpen && "active"]}
            onclick={toggleDevtools}
            disabled={!activeUrl}
            aria-label="Developer Tools"
            aria-pressed={devtoolsOpen}
            title={!activeUrl
              ? "Developer Tools (open a page first)"
              : devtoolsOpen
                ? "Hide Developer Tools (Alt+Shift+D)"
                : "Developer Tools (Alt+Shift+D)"}
          >
            <Icon name="devtools" size={18} />
          </button>

          <button
            type="button"
            class={["tool-icon", settingsOpen && "active"]}
            onclick={() => openSettings("appearance")}
            aria-label="Settings"
            aria-expanded={settingsOpen}
            title="Settings"
          >
            <Icon name="settings" size={18} stroke={1.9} />
          </button>
        </div>
      </div>

      {#if tabList.length > 1}
        <div class="tabbar">
          <TabBar class="tab-strip" orientation="horizontal">
            <Tab
              class="safari-tab"
              oncontextmenu={(event) => {
                const id = event.currentTarget.closest("[data-tab-id]")?.dataset.tabId;
                const tab = tabList.find((item) => item.id === id);
                if (tab) openTabMenu(event, tab);
              }}
            >
              {#snippet children(tab)}
                <TabFavicon class="tab-favicon">
                  <Icon name="globe" size={13} stroke={2} />
                </TabFavicon>
                <span class="tab-title" data-tab-title="">
                  {tab.url ? tab.title || tab.url : "Start Page"}
                </span>
                <TabClose class="tab-close" aria-label="Close tab">
                  <Icon name="x" size={10} stroke={2.5} />
                </TabClose>
              {/snippet}
            </Tab>
          </TabBar>
        </div>
      {/if}

      <div class="load-bar" aria-hidden="true"><span></span></div>
    </header>

    {#if shareOpen || privacyOpen || moreOpen}
      <button
        type="button"
        class="popover-backdrop"
        tabindex="-1"
        aria-label="Close menu"
        onclick={closePopovers}
      ></button>
    {/if}

    {#if tabMenu && menuTab}
      <button
        type="button"
        class="context-backdrop"
        tabindex="-1"
        aria-label="Close tab menu"
        onclick={() => (tabMenu = null)}
        oncontextmenu={(event) => {
          event.preventDefault();
          tabMenu = null;
        }}
      ></button>
      <div
        class="popover tab-menu"
        role="menu"
        aria-label="Tab options"
        style:left={`${tabMenu.x}px`}
        style:top={`${tabMenu.y}px`}
      >
        <button
          type="button"
          class="popover-item"
          role="menuitem"
          onclick={() => togglePinTab(menuTab.id)}
        >
          <Icon name="pin" size={16} />
          {menuTab.pinned ? "Unpin Tab" : "Pin Tab"}
        </button>
        <button
          type="button"
          class="popover-item"
          role="menuitem"
          onclick={() => duplicateTab(menuTab.id)}
        >
          <Icon name="copy" size={16} /> Duplicate Tab
        </button>
        <div class="popover-sep"></div>
        <button
          type="button"
          class="popover-item"
          role="menuitem"
          disabled={!canCloseOthers(menuTab.id)}
          onclick={() => closeOtherTabs(menuTab.id)}
        >
          <Icon name="tabs" size={16} /> Close Other Tabs
        </button>
        <button
          type="button"
          class="popover-item"
          role="menuitem"
          disabled={!canCloseRight(menuTab.id)}
          onclick={() => closeTabsRight(menuTab.id)}
        >
          <Icon name="x" size={16} /> Close Tabs to the Right
        </button>
        <div class="popover-sep"></div>
        <button
          type="button"
          class="popover-item"
          role="menuitem"
          disabled={tabList.length <= 1}
          onclick={() => closeMenuTab(menuTab.id)}
        >
          <Icon name="trash" size={16} /> Close Tab
        </button>
      </div>
    {/if}

    {#if contextMenu}
      <button
        type="button"
        class="context-backdrop"
        tabindex="-1"
        aria-label="Close menu"
        onclick={() => closeContextMenu(true)}
        oncontextmenu={(event) => {
          event.preventDefault();
          closeContextMenu(true);
        }}
      ></button>
      <div
        class="popover context-menu"
        role="menu"
        aria-label="Context menu"
        tabindex="-1"
        bind:this={contextMenuEl}
        onkeydown={handleContextMenuKeydown}
        style:left={`${contextMenu.x}px`}
        style:top={`${contextMenu.y}px`}
      >
        {#each contextMenu.items as item}
          {#if item.separator}
            <div class="popover-sep"></div>
          {:else}
            <button
              type="button"
              class="popover-item"
              role="menuitem"
              disabled={item.disabled}
              onclick={() => runContextItem(item)}
            >
              <Icon name={item.icon} size={16} /> {item.label}
            </button>
          {/if}
        {/each}
      </div>
    {/if}

    <main class="workspace" inert={settingsOpen || undefined}>
      <div class="viewport">
        <TabFrame class="frames" cache={true} onload={handleFrameLoad} />

        {#if navError}
          <div class="nav-error" role="alert">
            <div class="nav-error-inner">
              <div class="nav-error-icon">
                <Icon name="compass" size={34} stroke={1.5} />
              </div>
              <h2>Safari Can’t Open the Page</h2>
              {#if navError.reason === "blocked"}
                <p class="nav-error-text">
                  Safari can’t open the page “{navError.display}” because the site blocks
                  requests from Cloudflare Workers. This proxy is hosted on Cloudflare
                  Workers. Open the site directly, or run the proxy on a server outside
                  Cloudflare Workers.
                </p>
                <div class="nav-error-actions">
                  <button type="button" class="nav-error-button primary" onclick={openDirect}>
                    Open Directly
                  </button>
                  <button type="button" class="nav-error-button" onclick={retryNavigation}>
                    Try Again
                  </button>
                </div>
              {:else}
                <p class="nav-error-text">
                  Safari can’t open the page “{navError.display}” because the server stopped
                  responding or the address is not reachable.
                </p>
                <div class="nav-error-actions">
                  <button type="button" class="nav-error-button primary" onclick={retryNavigation}>
                    Try Again
                  </button>
                  <button type="button" class="nav-error-button" onclick={searchFromError}>
                    Search the Web
                  </button>
                </div>
              {/if}
            </div>
          </div>
        {/if}

        {#if showStart}
          <StartPage
            {ready}
            failed={bootFailed}
            favorites={visibleFavorites}
            newTab={preferences.newTab}
            blocked={adblockStats.blocked}
            {readingList}
            onnavigate={navigate}
            onremoveReading={removeReading}
            onretry={retryProxy}
            onsettings={() => openSettings("newtab")}
          />
        {/if}
      </div>

      {#if sidebarOpen}
        <button
          type="button"
          class="sidebar-scrim"
          tabindex="-1"
          aria-label="Close sidebar"
          onclick={() => (sidebarOpen = false)}
        ></button>
        <Sidebar
          favorites={visibleFavorites}
          history={historyList}
          showFavorites={preferences.sidebar.showFavorites}
          showHistory={preferences.sidebar.showHistory}
          onnavigate={navigate}
          onremove={removeHistory}
          onclear={clearHistory}
          onclose={() => (sidebarOpen = false)}
          onedit={() => openSettings("sidebar")}
        />
      {/if}

      {#if overviewOpen}
        <TabOverview
          items={tabList}
          {activeId}
          onselect={selectTab}
          onclose={closeTab}
          onnewtab={newTabFromOverview}
          ondone={() => (overviewOpen = false)}
        />
      {/if}

      {#if toastMessage}
        {#key toastCounter}
          <div class="toast" class:toast-long={toastLong} role="status">
            <span class="toast-icon"><Icon name="check" size={11} stroke={2.6} /></span>
            <span>{toastMessage}</span>
            {#if toastAction}
              <button type="button" class="toast-action" onclick={runToastAction}>
                {toastAction.label}
              </button>
            {/if}
          </div>
        {/key}
      {/if}
    </main>

    {#if settingsOpen}
      <Settings
        section={settingsSection}
        bind:preferences
        bind:favorites
        defaultFavorites={defaultFavorites}
        onopenurl={openExtensionPage}
        getcontroller={getSiteController}
        oncleared={reloadTabsForSite}
        onclose={() => (settingsOpen = false)}
      />
    {/if}

    <ExtensionPopupHost />
  </div>
  </Extensions>
</Tabs>
