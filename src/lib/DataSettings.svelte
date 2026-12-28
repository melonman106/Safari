<script>
  import Icon from "./Icon.svelte";
  import {
    IMPORT_NOTE_KEY,
    applySiteData,
    downloadSiteData,
    parseSiteData,
    siteDataSummary,
  } from "./site-data.js";

  let { onnotify = () => {}, onerror = () => {} } = $props();

  let summary = $state(siteDataSummary());
  let importInput;
  let pending = $state(null);
  let importing = $state(false);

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
