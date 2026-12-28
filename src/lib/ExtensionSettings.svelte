<script>
  import {
    ExtensionIcon,
    ExtensionInstall,
    ExtensionList,
    ExtensionName,
  } from "chemicaljs/extensions";
  import Icon from "./Icon.svelte";

  let { onopenurl = () => {} } = $props();
</script>

<section class="settings-section">
  <div class="setting-copy">
    <h3>Chrome extensions</h3>
    <p>Install an extension from the Chrome Web Store, or from a .crx or .zip file.</p>
  </div>
  <div class="data-actions">
    <ExtensionInstall class="soft-button data-button primary">
      {#snippet children(installing)}
        <Icon name="upload" size={15} />
        {installing ? "Installing…" : "Install from File…"}
      {/snippet}
    </ExtensionInstall>
    <button
      type="button"
      class="soft-button data-button"
      onclick={() => onopenurl("https://chromewebstore.google.com/")}
    >
      <Icon name="external" size={15} /> Open Chrome Web Store
    </button>
  </div>
  <p class="setting-hint">
    Extensions run inside this browser and are not sandboxed like in Chrome. An extension can read
    this browser’s saved data and proxied pages. Install only extensions you trust.
  </p>
</section>

<section class="settings-section">
  <div class="setting-copy">
    <h3>Installed extensions</h3>
    <p>Turn an extension on or off, open it, or remove it.</p>
  </div>

  <ExtensionList class="ext-list">
    {#snippet empty()}
      <div class="ext-empty">
        <span class="ext-empty-icon"><Icon name="extensions" size={20} /></span>
        <strong>No extensions installed</strong>
        <span>
          Install a Chrome extension from a file or from the Chrome Web Store. Store pages open
          through the proxy, so Add to Chrome works here.
        </span>
      </div>
    {/snippet}
    {#snippet children(extension, actions)}
      <div class="ext-row" data-enabled={extension.enabled || undefined}>
        <span class="ext-row-icon"><ExtensionIcon /></span>
        <div class="ext-row-main">
          <div class="ext-row-title">
            <ExtensionName />
            {#if extension.version}
              <span class="ext-row-version">Version {extension.version}</span>
            {/if}
          </div>
          {#if extension.description}
            <p class="ext-row-desc">{extension.description}</p>
          {/if}
          <div class="ext-row-actions">
            {#if extension.hasPopup || extension.actionEnabled}
              <button
                type="button"
                class="ext-link"
                onclick={(event) => actions.trigger(event.currentTarget)}
              >
                {extension.hasPopup ? "Open" : "Run"}
              </button>
            {/if}
            {#if extension.optionsUrl}
              <button type="button" class="ext-link" onclick={() => onopenurl(extension.optionsUrl)}>
                Options
              </button>
            {/if}
            <button type="button" class="ext-link danger" onclick={() => actions.uninstall()}>
              Remove
            </button>
          </div>
        </div>
        <button
          type="button"
          class="ext-toggle"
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

  <p class="setting-hint">Extensions stay in this browser. Site data export does not include them.</p>
</section>
