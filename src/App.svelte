<script>
  import { onDestroy, onMount } from "svelte";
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
  import Icon from "./lib/Icon.svelte";
  import StartPage from "./lib/StartPage.svelte";
  import Sidebar from "./lib/Sidebar.svelte";
  import TabOverview from "./lib/TabOverview.svelte";
  import { displayTitle, favorites, hostOf } from "./lib/favorites.js";
  import { siteCompatPlugin } from "./lib/site-compat.js";

  const READING_KEY = "safari-proxy:reading-list";
  const wispUrl =
    import.meta.env.VITE_WISP_URL ||
    (typeof location !== "undefined"
      ? `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/wisp/`
      : "");

  function makeId() {
    return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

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

  let sidebarOpen = $state(false);
  let overviewOpen = $state(false);
  let shareOpen = $state(false);
  let privacyOpen = $state(false);
  let addressFocused = $state(false);
  let loading = $state(false);

  let toastMessage = $state("");
  let toastCounter = $state(0);
  let tabMenu = $state(null);
  let bootFailed = $state(false);
  let toastTimer;
  let loadTimer;
  let bootTimer;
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

  let activeTab = $derived(tabs?.getActiveTab() ?? null);
  let activeId = $derived(activeTab?.id ?? "");
  let activeUrl = $derived(activeTab?.url ?? "");
  let showStart = $derived(!activeUrl);
  let tabList = $derived(tabs?.getTabs() ?? []);
  let historyList = $derived(tabs?.getHistory() ?? []);
  let activeInReading = $derived(
    Boolean(activeUrl) && readingList.some((item) => item.url === activeUrl),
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
  });

  $effect(() => {
    if (ready) {
      bootFailed = false;
      clearTimeout(bootTimer);
    }
  });

  $effect(() => {
    if (activeId !== lastActiveId) {
      lastActiveId = activeId;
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

  onDestroy(() => {
    clearTimeout(toastTimer);
    clearTimeout(loadTimer);
    clearTimeout(bootTimer);
    window.removeEventListener("safari-proxy-blocked", handleProxyBlocked);
  });

  function showToast(message) {
    toastMessage = message;
    toastCounter += 1;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastMessage = "";
    }, 2600);
  }

  function closeTransient() {
    sidebarOpen = false;
    overviewOpen = false;
    shareOpen = false;
    privacyOpen = false;
    tabMenu = null;
  }

  function closePopovers() {
    shareOpen = false;
    privacyOpen = false;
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
    privacyOpen = next;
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
        image: "/favicon.svg",
      });
    } else {
      add({
        url: raw,
        title: raw,
        description: "Search with DuckDuckGo",
        image: "/favicon.svg",
      });
    }

    for (const favorite of favorites) {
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
          image: entry.favicon || "/favicon.svg",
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
          image: tab.favicon || "/favicon.svg",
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
          image: entry.favicon || "/favicon.svg",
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

  function handleGlobalKeydown(event) {
    if (
      event.key === "Escape" &&
      (shareOpen || privacyOpen || overviewOpen || sidebarOpen || tabMenu)
    ) {
      event.preventDefault();
      closeTransient();
    }
  }
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<Chemical
  bind:this={chemical}
  bind:ready
  wisp={wispUrl}
  adblock={makeAdblock}
  plugins={[siteCompatPlugin]}
/>

<Tabs
  bind:this={tabs}
  {chemical}
  {ready}
  persist
  searchEngine={searchEngines.duckduckgo}
  onchange={handleTabChange}
>
  <div class="safari" data-loading={loading || undefined}>
    <header class="chrome">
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
        </div>
      </div>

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

      <div class="load-bar" aria-hidden="true"><span></span></div>
    </header>

    {#if shareOpen || privacyOpen}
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

    <main class="workspace">
      <div class="viewport">
        <TabFrame class="frames" onload={handleFrameLoad} />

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
            {favorites}
            blocked={adblockStats.blocked}
            {readingList}
            onnavigate={navigate}
            onremoveReading={removeReading}
            onretry={retryProxy}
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
          {favorites}
          history={historyList}
          onnavigate={navigate}
          onremove={removeHistory}
          onclear={clearHistory}
          onclose={() => (sidebarOpen = false)}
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
          <div class="toast" role="status">
            <span class="toast-icon"><Icon name="check" size={11} stroke={2.6} /></span>
            <span>{toastMessage}</span>
          </div>
        {/key}
      {/if}
    </main>
  </div>
</Tabs>
