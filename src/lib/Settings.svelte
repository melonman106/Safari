<script>
  import { onDestroy, onMount } from "svelte";
  import Icon from "./Icon.svelte";
  import FavoritesEditor from "./FavoritesEditor.svelte";
  import {
    BACKGROUND_PRESETS,
    backgroundSwatch,
    imageFileToBackground,
    normalizeWispUrl,
    savePreferences,
  } from "./preferences.js";

  let {
    section = "appearance",
    preferences = $bindable(),
    favorites = $bindable(),
    defaultFavorites = [],
    onclose = () => {},
  } = $props();

  let active = $state(
    section === "newtab" || section === "sidebar" || section === "network"
      ? section
      : "appearance",
  );
  let wispDraft = $state(preferences.wispUrl || "");
  let fileInput;
  let panel;
  let previousFocus = null;
  let uploading = $state(false);
  let note = $state("");
  let noteTimer;

  const tabs = [
    { id: "appearance", label: "Appearance", icon: "sun" },
    { id: "newtab", label: "New Tab", icon: "image" },
    { id: "sidebar", label: "Sidebar", icon: "sidebar" },
    { id: "network", label: "Network", icon: "globe" },
  ];

  const themes = [
    { id: "light", label: "Light", hint: "Bright and clear", icon: "sun" },
    { id: "dark", label: "Dark", hint: "Dim and calm", icon: "moon" },
    { id: "system", label: "Auto", hint: "Match this device", icon: "monitor" },
  ];

  let isUpload = $derived(
    typeof preferences.newTab.background === "string" &&
      preferences.newTab.background.startsWith("data:image/"),
  );

  function notify(text) {
    note = text;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => {
      note = "";
    }, 3000);
  }

  function setTheme(theme) {
    preferences = { ...preferences, theme };
  }

  function updateNewTab(patch) {
    preferences = { ...preferences, newTab: { ...preferences.newTab, ...patch } };
  }

  function updateSidebar(patch) {
    preferences = { ...preferences, sidebar: { ...preferences.sidebar, ...patch } };
  }

  async function pickBackground(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    uploading = true;
    try {
      const dataUrl = await imageFileToBackground(file);
      const nextPreferences = {
        ...preferences,
        newTab: { ...preferences.newTab, background: dataUrl },
      };
      if (!savePreferences(nextPreferences)) {
        notify("Not enough browser storage for that image. Pick a smaller image.");
        return;
      }
      preferences = nextPreferences;
      notify("New Tab background updated");
    } catch (error) {
      notify(
        error?.message === "too-large"
          ? "That image is too large. Pick a smaller image."
          : "Could not use that image. Pick a PNG, JPG, or WebP file.",
      );
    } finally {
      uploading = false;
    }
  }

  function removeUpload() {
    updateNewTab({ background: "default" });
    notify("Background reset to Default");
  }

  function saveWisp() {
    const raw = wispDraft.trim();
    const clean = raw ? normalizeWispUrl(raw) : "";
    if (raw && !clean) {
      notify(
        typeof location !== "undefined" && location.protocol === "https:"
          ? "Use a wss:// address, for example wss://wisp.example.com/."
          : "Use a ws:// or wss:// address, for example wss://wisp.example.com/.",
      );
      return;
    }
    if (preferences.wispUrl === clean) {
      notify(clean ? "This Wisp server is already saved." : "Wisp is already off.");
      return;
    }
    const next = { ...preferences, wispUrl: clean };
    if (!savePreferences(next)) {
      notify("Could not save the Wisp server on this device.");
      return;
    }
    preferences = next;
    location.reload();
  }

  function handlePanelKeydown(event) {
    if (event.key !== "Tab" || !panel) return;
    const focusable = [
      ...panel.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    ].filter((element) => !element.disabled && element.getClientRects().length > 0);
    if (!focusable.length) {
      event.preventDefault();
      panel.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || active === panel || !panel.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !panel.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  onMount(() => {
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel?.focus({ preventScroll: true });
  });

  onDestroy(() => {
    clearTimeout(noteTimer);
    const target = previousFocus;
    if (target && target.isConnected && typeof target.focus === "function") {
      setTimeout(() => {
        try {
          target.focus({ preventScroll: true });
        } catch {
          // The control may be hidden or gone.
        }
      }, 0);
    }
  });
</script>

{#snippet toggleRow(label, hint, checked, onchange)}
  <button
    type="button"
    class="toggle-row"
    role="switch"
    aria-checked={checked}
    onclick={() => onchange(!checked)}
  >
    <span class="toggle-text">
      <span class="toggle-label">{label}</span>
      <span class="toggle-hint">{hint}</span>
    </span>
    <span class="switch" class:on={checked} aria-hidden="true">
      <span class="switch-knob"></span>
    </span>
  </button>
{/snippet}

<div class="settings-overlay">
  <button
    type="button"
    class="settings-scrim"
    tabindex="-1"
    aria-label="Close settings"
    onclick={onclose}
  ></button>

  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <section
    class="settings-panel"
    bind:this={panel}
    tabindex="-1"
    role="dialog"
    aria-modal="true"
    aria-label="Settings"
    onkeydown={handlePanelKeydown}
  >
    <header class="settings-head">
      <div class="settings-title">
        <span class="settings-title-icon"><Icon name="settings" size={17} stroke={1.9} /></span>
        <div>
          <h2>Settings</h2>
          <p>Make Safari feel like yours.</p>
        </div>
      </div>
      <button
        type="button"
        class="round-button settings-close"
        onclick={onclose}
        aria-label="Close settings"
        title="Close"
      >
        <Icon name="x" size={13} stroke={2.2} />
      </button>
    </header>

    <nav class="settings-tabs" role="tablist" aria-label="Settings sections">
      {#each tabs as tab}
        <button
          type="button"
          role="tab"
          class="settings-tab"
          class:active={active === tab.id}
          aria-selected={active === tab.id}
          onclick={() => (active = tab.id)}
        >
          <Icon name={tab.icon} size={15} stroke={1.9} /> {tab.label}
        </button>
      {/each}
    </nav>

    <div class="settings-body">
      {#if note}
        <div class="settings-note" role="status">{note}</div>
      {/if}

      {#if active === "appearance"}
        <section class="settings-section">
          <div class="setting-copy">
            <h3>Appearance</h3>
            <p>Choose how Safari looks. Auto follows this device’s light or dark setting.</p>
          </div>
          <div class="theme-options" role="radiogroup" aria-label="Appearance">
            {#each themes as option}
              <button
                type="button"
                role="radio"
                aria-checked={preferences.theme === option.id}
                class="theme-option"
                class:selected={preferences.theme === option.id}
                onclick={() => setTheme(option.id)}
              >
                <span class="theme-preview" data-theme-preview={option.id} aria-hidden="true">
                  <span class="theme-preview-bar"><i></i><i></i><i></i></span>
                  <span class="theme-preview-page"></span>
                </span>
                <span class="theme-option-text">
                  <span class="theme-option-name">
                    <Icon name={option.icon} size={14} stroke={1.9} /> {option.label}
                  </span>
                  <span class="theme-option-hint">{option.hint}</span>
                </span>
                {#if preferences.theme === option.id}
                  <span class="theme-check" aria-hidden="true">
                    <Icon name="check" size={11} stroke={2.6} />
                  </span>
                {/if}
              </button>
            {/each}
          </div>
        </section>
      {:else if active === "newtab"}
        <section class="settings-section">
          <div class="setting-copy">
            <h3>Background</h3>
            <p>Pick a look for your New Tab page, or use your own photo.</p>
          </div>
          <div class="bg-grid" role="radiogroup" aria-label="New Tab background">
            {#each BACKGROUND_PRESETS as preset}
              <button
                type="button"
                role="radio"
                aria-checked={!isUpload && preferences.newTab.background === preset.id}
                class="bg-swatch"
                class:selected={!isUpload && preferences.newTab.background === preset.id}
                onclick={() => updateNewTab({ background: preset.id })}
                aria-label={preset.label}
                title={preset.label}
              >
                <span class="bg-thumb" style:background={backgroundSwatch(preset.id)}></span>
                <span class="bg-label">{preset.label}</span>
                {#if !isUpload && preferences.newTab.background === preset.id}
                  <span class="bg-check" aria-hidden="true">
                    <Icon name="check" size={10} stroke={2.6} />
                  </span>
                {/if}
              </button>
            {/each}

            {#if isUpload}
              <button
                type="button"
                role="radio"
                aria-checked="true"
                class="bg-swatch selected"
                aria-label="Your photo"
                title="Your photo"
              >
                <span class="bg-thumb" style:background={backgroundSwatch(preferences.newTab.background)}></span>
                <span class="bg-label">Your photo</span>
                <span class="bg-check" aria-hidden="true">
                  <Icon name="check" size={10} stroke={2.6} />
                </span>
              </button>
            {/if}

            <button
              type="button"
              class="bg-swatch bg-upload"
              onclick={() => fileInput?.click()}
              disabled={uploading}
              title="Upload image"
              aria-label="Upload image"
            >
              <span class="bg-thumb bg-upload-thumb">
                <Icon name="upload" size={20} stroke={1.9} />
              </span>
              <span class="bg-label">{uploading ? "Adding…" : "Upload"}</span>
            </button>
          </div>
          <input
            bind:this={fileInput}
            class="file-input"
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
            aria-hidden="true"
            tabindex="-1"
            onchange={pickBackground}
          />
          {#if isUpload}
            <div class="bg-upload-actions">
              <button type="button" class="soft-button" onclick={removeUpload}>
                <Icon name="trash" size={14} /> Remove photo
              </button>
            </div>
          {/if}
          <p class="setting-hint">Photos stay on this device. Large images are scaled down to fit.</p>
        </section>

        <section class="settings-section">
          <div class="setting-copy">
            <h3>Greeting</h3>
            <p>Show a short message at the top of your New Tab page.</p>
          </div>
          <input
            class="text-field settings-greeting"
            type="text"
            maxlength="40"
            placeholder="For example: Good morning"
            aria-label="New Tab greeting"
            value={preferences.newTab.greeting}
            oninput={(event) => updateNewTab({ greeting: event.currentTarget.value })}
          />
        </section>

        <section class="settings-section">
          <div class="setting-copy">
            <h3>Sections</h3>
            <p>Choose what appears on your New Tab page.</p>
          </div>
          <div class="toggle-list">
            {@render toggleRow(
              "Favorites",
              "Shortcut icons at the top",
              preferences.newTab.showFavorites,
              (value) => updateNewTab({ showFavorites: value }),
            )}
            {@render toggleRow(
              "Privacy Report",
              "Trackers blocked in this session",
              preferences.newTab.showPrivacy,
              (value) => updateNewTab({ showPrivacy: value }),
            )}
            {@render toggleRow(
              "Reading List",
              "Pages saved for later",
              preferences.newTab.showReading,
              (value) => updateNewTab({ showReading: value }),
            )}
            {@render toggleRow(
              "Status bar",
              "Proxy status at the bottom",
              preferences.newTab.showTip,
              (value) => updateNewTab({ showTip: value }),
            )}
          </div>
        </section>

        <section class="settings-section">
          <div class="setting-copy">
            <h3>Favorites</h3>
            <p>These shortcuts appear on your New Tab page and in the sidebar.</p>
          </div>
          <FavoritesEditor bind:favorites {defaultFavorites} onnotify={notify} />
        </section>
      {:else if active === "sidebar"}
        <section class="settings-section">
          <div class="setting-copy">
            <h3>Sidebar sections</h3>
            <p>Choose what shows in the sidebar.</p>
          </div>
          <div class="toggle-list">
            {@render toggleRow(
              "Favorites",
              "Your shortcut grid",
              preferences.sidebar.showFavorites,
              (value) => updateSidebar({ showFavorites: value }),
            )}
            {@render toggleRow(
              "History",
              "Pages you visited recently",
              preferences.sidebar.showHistory,
              (value) => updateSidebar({ showHistory: value }),
            )}
          </div>
        </section>

        <section class="settings-section">
          <div class="setting-copy">
            <h3>Favorites</h3>
            <p>Add, remove, or reorder shortcuts in the sidebar and on New Tab.</p>
          </div>
          <FavoritesEditor bind:favorites {defaultFavorites} onnotify={notify} />
        </section>
      {:else}
        <section class="settings-section">
          <div class="setting-copy">
            <h3>Wisp server</h3>
            <p>Send Discord traffic through a Wisp server when Workers VPC is not set.</p>
          </div>
          <div class="wisp-row">
            <input
              class="text-field settings-wisp"
              type="url"
              spellcheck="false"
              autocapitalize="off"
              autocomplete="off"
              placeholder="wss://wisp.example.com/"
              aria-label="Wisp server URL"
              bind:value={wispDraft}
              onkeydown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                saveWisp();
              }}
            />
            <button type="button" class="soft-button" onclick={saveWisp}>Save and reload</button>
          </div>
          <p class="setting-hint">
            Discord domains use this Wisp server. On a Cloudflare Worker site, other sites stay
            on the Worker relay. The server must run outside Cloudflare and allow WebSocket
            connections. Saving an empty field turns Wisp off, even when VITE_WISP_URL is set.
            Use wss:// on HTTPS sites.
          </p>
        </section>
      {/if}
    </div>
  </section>
</div>
