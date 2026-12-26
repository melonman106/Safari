<script>
  import Icon from "./Icon.svelte";
  import { displayTitle, hostOf } from "./favorites.js";

  let {
    items = [],
    activeId = "",
    onselect = () => {},
    onclose = () => {},
    onnewtab = () => {},
    ondone = () => {},
  } = $props();

  function tabLabel(tab) {
    return tab.url ? displayTitle(tab.title, tab.url) : "Start Page";
  }

  function tabHost(tab) {
    return tab.url ? hostOf(tab.url) : "New Tab";
  }
</script>

<div class="overview-overlay" role="dialog" aria-modal="true" aria-label="Tab Overview">
  <header class="overview-head">
    <div class="overview-heading">
      <h2>Tab Overview</h2>
      <span>{items.length} {items.length === 1 ? "tab" : "tabs"}</span>
    </div>
    <button type="button" class="done-button" onclick={ondone}>Done</button>
  </header>

  <div class="overview-scroll">
    <div class="overview-grid">
      {#each items as tab, index (tab.id)}
        <div class={["overview-item", tab.id === activeId && "active"]}>
          <button
            type="button"
            class="overview-card"
            onclick={() => onselect(tab.id)}
            aria-label={`Switch to ${tabLabel(tab)}`}
            aria-current={tab.id === activeId ? "page" : undefined}
          >
            <span class="mini-chrome" aria-hidden="true">
              <span class="mini-dots"><i></i><i></i><i></i></span>
              <span class="mini-url">{tabHost(tab)}</span>
            </span>
            {#if tab.url}
              <span class="mini-page" data-tone={index % 5} aria-hidden="true">
                <span class="mini-site-icon">
                  <Icon name="globe" size={23} stroke={1.7} />
                  {#if tab.favicon}
                    <img
                      src={tab.favicon}
                      alt=""
                      draggable="false"
                      onerror={(event) => {
                        event.currentTarget.remove();
                      }}
                    />
                  {/if}
                </span>
                <span class="mini-title">{tabLabel(tab)}</span>
                <span class="mini-host">{hostOf(tab.url)}</span>
              </span>
            {:else}
              <span class="mini-page blank" aria-hidden="true">
                <span class="mini-compass"><Icon name="compass" size={34} stroke={1.4} /></span>
                <span class="mini-title">Start Page</span>
              </span>
            {/if}
          </button>

          <div class="overview-meta">
            <div class="overview-caption">
              <span class="overview-title">{tabLabel(tab)}</span>
              <span class="overview-url">{tabHost(tab)}</span>
            </div>
            <button
              type="button"
              class="overview-close"
              onclick={() => onclose(tab.id)}
              aria-label={`Close ${tabLabel(tab)}`}
              title="Close tab"
            >
              <Icon name="x" size={12} stroke={2.2} />
            </button>
          </div>
        </div>
      {/each}

      <div class="overview-item new-item">
        <button type="button" class="overview-new" onclick={onnewtab}>
          <span class="plus-circle"><Icon name="plus" size={18} stroke={2} /></span>
          <span>New Tab</span>
        </button>
      </div>
    </div>
  </div>
</div>
