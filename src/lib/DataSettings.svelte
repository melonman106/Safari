<script>
  import { onMount } from "svelte";
  import Icon from "./Icon.svelte";
  import {
    IMPORT_NOTE_KEY,
    applySiteData,
    downloadSiteData,
    parseSiteData,
    siteDataSummary,
  } from "./site-data.js";
  import { clearSiteData, describeSiteData, listSiteData, siteFromInput } from "./site-clear.js";

  let {
    onnotify = () => {},
    onerror = () => {},
    getcontroller = () => null,
    oncleared = async () => {},
  } = $props();

  let summary = $state(siteDataSummary());
  let importInput;
  let pending = $state(null);
  let importing = $state(false);
  let sites = $state([]);
  let sitesLoading = $state(true);
  let siteInput = $state("");
  let pendingSite = $state("");
  let clearingSite = $state(false);

  async function refreshSites() {
    try {
      sites = await listSiteData({ controller: getcontroller() });
    } catch {
      sites = [];
    } finally {
      sitesLoading = false;
    }
  }

  function requestClear(raw) {
    const site = siteFromInput(raw);
    if (!site) {
      onerror("Enter a website name like example.com.");
      return;
    }
    pendingSite = site;
  }

  function cancelClear() {
    if (!clearingSite) pendingSite = "";
  }

  async function confirmClear() {
    if (!pendingSite || clearingSite) return;
    const site = pendingSite;
    clearingSite = true;
    try {
      const result = await clearSiteData(site, { controller: getcontroller() });
      pendingSite = "";
      siteInput = "";
      onnotify(result.total ? `Cleared site data for ${site}` : `No site data found for ${site}`);
      if (result.total) {
        try {
          await oncleared(site);
        } catch {
          // Reloading open tabs is optional.
        }
      }
    } catch (error) {
      pendingSite = "";
      onerror(
        error?.message === "not-ready"
          ? "Safari is still starting. Try again in a moment."
          : "Could not clear site data.",
      );
    } finally {
      clearingSite = false;
      await refreshSites();
    }
  }

  onMount(() => {
    void refreshSites();
  });

  function describe(counts) {
    const favorites = `${counts.favorites} ${counts.favorites === 1 ? "favorite" : "favorites"}`;
    const reading = `${counts.readingList} Reading List ${counts.readingList === 1 ? "item" : "items"}`;
    const history = `${counts.history} history ${counts.history === 1 ? "item" : "items"}`;
    const tabs = `${counts.tabs} open ${counts.tabs === 1 ? "tab" : "tabs"}`;
    return `${favorites}, ${reading}, ${history}, and ${tabs}`;
  }

  function exportData() {
    try {
      const { filename } = downloadSiteData();
      summary = siteDataSummary();
      onnotify(`Site data exported to ${filename}`);
    } catch {
      onerror("Could not export site data.");
    }
  }

  async function pickImport(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (file.size > 16 * 1024 * 1024) {
      pending = null;
      onerror("That file is too large to be a site data export.");
      return;
    }
    try {
      const parsed = parseSiteData(await file.text());
      pending = { name: file.name || "site data", ...parsed };
    } catch (error) {
      pending = null;
      if (error?.message === "newer") {
        onerror("That export comes from a newer version of Safari.");
      } else if (error?.message === "too-large") {
        onerror("That file is too large to be a site data export.");
      } else {
        onerror("That file is not a Safari site data export.");
      }
    }
  }

  function cancelImport() {
    pending = null;
  }

  function confirmImport() {
    if (!pending || importing) return;
    importing = true;
    try {
      applySiteData(pending.storage);
    } catch (error) {
      importing = false;
      pending = null;
      onerror(
        error?.name === "QuotaExceededError"
          ? "Not enough browser storage space for this import."
          : "Could not import site data.",
      );
      return;
    }
    try {
      sessionStorage.setItem(IMPORT_NOTE_KEY, "Site data imported");
    } catch {
      // The toast after the reload is optional.
    }
    location.reload();
  }
</script>

<section class="settings-section">
  <div class="setting-copy">
    <h3>Site Data</h3>
    <p>
      Move your settings, favorites, Reading List, history, and open tabs to another browser or
      device.
    </p>
  </div>

  <div class="data-stats" aria-label="Saved data on this device">
    <div class="data-stat">
      <strong>{summary.favorites}</strong>
      <span>Favorites</span>
    </div>
    <div class="data-stat">
      <strong>{summary.readingList}</strong>
      <span>Reading List</span>
    </div>
    <div class="data-stat">
      <strong>{summary.history}</strong>
      <span>History</span>
    </div>
    <div class="data-stat">
      <strong>{summary.tabs}</strong>
      <span>Open Tabs</span>
    </div>
  </div>

  <div class="data-actions">
    <button type="button" class="soft-button data-button primary" onclick={exportData}>
      <Icon name="export" size={15} /> Export Site Data
    </button>
    <button type="button" class="soft-button data-button" onclick={() => importInput?.click()}>
      <Icon name="import" size={15} /> Import Site Data
    </button>
  </div>
  <input
    bind:this={importInput}
    class="file-input"
    type="file"
    accept=".json,application/json"
    aria-hidden="true"
    tabindex="-1"
    onchange={pickImport}
  />

  {#if pending}
    <div class="data-confirm" role="group" aria-label="Confirm import">
      <p class="data-confirm-title">Import “{pending.name}”?</p>
      <p class="data-confirm-text">
        This replaces your current settings, favorites, Reading List, history, and open tabs with
        {describe(pending.summary)}. Safari reloads after the import.
      </p>
      <div class="data-actions">
        <button
          type="button"
          class="soft-button data-button primary"
          onclick={confirmImport}
          disabled={importing}
        >
          {importing ? "Importing…" : "Replace Site Data"}
        </button>
        <button
          type="button"
          class="soft-button data-button"
          onclick={cancelImport}
          disabled={importing}
        >
          Cancel
        </button>
      </div>
    </div>
  {/if}

  <p class="setting-hint">
    Export saves a JSON file on this device. Installed extensions and the proxy cache are not
    included.
  </p>
</section>

<section class="settings-section">
  <div class="setting-copy">
    <h3>Clear Website Data</h3>
    <p>
      Remove cookies, storage, databases, and cache for one website. A base address like
      example.com also covers its subdomains. Other websites keep their data.
    </p>
  </div>

  <form
    class="site-clear-form"
    onsubmit={(event) => {
      event.preventDefault();
      requestClear(siteInput);
    }}
  >
    <input
      class="text-field site-clear-input"
      type="text"
      placeholder="example.com"
      aria-label="Website to clear"
      autocapitalize="off"
      autocorrect="off"
      spellcheck="false"
      bind:value={siteInput}
    />
    <button
      type="submit"
      class="soft-button data-button"
      disabled={clearingSite || !siteInput.trim()}
    >
      <Icon name="trash" size={14} /> Clear…
    </button>
  </form>

  {#if pendingSite}
    <div class="data-confirm" role="group" aria-label="Confirm clear site data">
      <p class="data-confirm-title">Clear data for “{pendingSite}”?</p>
      <p class="data-confirm-text">
        This removes cookies, storage, databases, and cache for this website only. Cookies shared
        with a parent domain are removed too. Open tabs for this site reload. Other websites are
        not affected.
      </p>
      <div class="data-actions">
        <button
          type="button"
          class="soft-button data-button danger"
          onclick={confirmClear}
          disabled={clearingSite}
        >
          {clearingSite ? "Clearing…" : "Clear Site Data"}
        </button>
        <button
          type="button"
          class="soft-button data-button"
          onclick={cancelClear}
          disabled={clearingSite}
        >
          Cancel
        </button>
      </div>
    </div>
  {/if}

  <div class="site-data-head">
    <span>Websites with data</span>
    <button
      type="button"
      class="site-data-refresh"
      onclick={refreshSites}
      aria-label="Refresh website list"
      title="Refresh"
    >
      <Icon name="reload" size={13} stroke={2} />
    </button>
  </div>

  {#if sitesLoading}
    <p class="setting-hint">Checking saved website data…</p>
  {:else if !sites.length}
    <p class="setting-hint">No website data is stored.</p>
  {:else}
    <ul class="site-data-list" aria-label="Websites with stored data">
      {#each sites as entry (entry.site)}
        <li class="site-data-row">
          <span class="site-data-text">
            <span class="site-data-name">{entry.site}</span>
            <span class="site-data-meta">{describeSiteData(entry)}</span>
          </span>
          <button
            type="button"
            class="soft-button site-data-clear"
            onclick={() => requestClear(entry.site)}
            disabled={clearingSite}
            aria-label={`Clear data for ${entry.site}`}
          >
            Clear
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</section>
