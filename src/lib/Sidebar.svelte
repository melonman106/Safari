<script>
  import Icon from "./Icon.svelte";
  import { displayTitle, hostOf } from "./favorites.js";

  let {
    favorites = [],
    history = [],
    onnavigate = () => {},
    onremove = () => {},
    onclear = () => {},
    onclose = () => {},
  } = $props();

  let recent = $derived(history.slice(0, 60));
</script>

<aside class="sidebar" aria-label="Sidebar">
  <header class="sidebar-head">
    <div class="sidebar-title">
      <span class="sidebar-title-icon"><Icon name="sidebar" size={15} stroke={1.9} /></span>
      <h2>Sidebar</h2>
    </div>
    <button type="button" class="round-button" onclick={onclose} aria-label="Close sidebar" title="Close Sidebar">
      <Icon name="x" size={12} stroke={2.2} />
    </button>
  </header>

  <div class="sidebar-scroll">
    <section class="sidebar-section">
      <div class="sidebar-section-title">
        <h3>Favorites</h3>
      </div>
      <div class="side-favs">
        {#each favorites as favorite (favorite.url)}
          <button
            type="button"
            class="side-fav"
            onclick={() => onnavigate(favorite.url)}
            title={favorite.url}
            aria-label={`Open ${favorite.label}`}
          >
            <span class="side-fav-icon">
              <img
                src={favorite.icon}
                alt=""
                width="26"
                height="26"
                draggable="false"
                onerror={(event) => {
                  event.currentTarget.style.display = "none";
                }}
              />
            </span>
            <span class="side-fav-label">{favorite.label}</span>
          </button>
        {/each}
      </div>
    </section>

    <section class="sidebar-section">
      <div class="sidebar-section-title">
        <h3>History</h3>
        {#if recent.length}
          <button type="button" class="text-button" onclick={onclear}>Clear</button>
        {/if}
      </div>

      {#if recent.length}
        <ul class="history-list">
          {#each recent as item (item.id)}
            <li class="history-item">
              <button
                type="button"
                class="history-link"
                onclick={() => onnavigate(item.url)}
                title={item.url}
              >
                <span class="history-icon">
                  <Icon name="globe" size={15} stroke={1.9} />
                  {#if item.favicon}
                    <img
                      src={item.favicon}
                      alt=""
                      draggable="false"
                      onerror={(event) => {
                        event.currentTarget.remove();
                      }}
                    />
                  {/if}
                </span>
                <span class="history-text">
                  <span class="history-title">{displayTitle(item.title, item.url)}</span>
                  <span class="history-url">{hostOf(item.url)}</span>
                </span>
              </button>
              <button
                type="button"
                class="history-remove"
                onclick={() => onremove(item.id)}
                aria-label={`Remove ${displayTitle(item.title, item.url)} from History`}
                title="Remove from History"
              >
                <Icon name="x" size={11} stroke={2.2} />
              </button>
            </li>
          {/each}
        </ul>
      {:else}
        <div class="sidebar-empty">
          <span class="sidebar-empty-icon"><Icon name="clock" size={20} stroke={1.7} /></span>
          <p>No history yet</p>
          <span>Pages you visit will show up here.</span>
        </div>
      {/if}
    </section>
  </div>
</aside>
