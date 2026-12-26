<script>
  import Icon from "./Icon.svelte";
  import { displayTitle, hostOf } from "./favorites.js";

  let {
    favorites = [],
    ready = false,
    failed = false,
    blocked = 0,
    readingList = [],
    onnavigate = () => {},
    onremoveReading = () => {},
    onretry = () => {},
  } = $props();
</script>

<div class="start-page">
  <div class="start-inner">
    <section class="favorites-section" aria-label="Favorites">
      <header class="start-heading">
        <span class="start-heading-icon"><Icon name="grid" size={14} stroke={1.9} /></span>
        <h2>Favorites</h2>
      </header>

      <div class="favorites-grid">
        {#each favorites as favorite (favorite.url)}
          <button
            type="button"
            class="favorite"
            onclick={() => onnavigate(favorite.url)}
            title={favorite.url}
            aria-label={`Open ${favorite.label}`}
          >
            <span class="fav-icon">
              <span class="fav-fallback" aria-hidden="true">{favorite.label.slice(0, 1)}</span>
              <img
                src={favorite.icon}
                alt=""
                width="36"
                height="36"
                draggable="false"
                onerror={(event) => {
                  event.currentTarget.style.display = "none";
                }}
              />
            </span>
            <span class="fav-label">{favorite.label}</span>
          </button>
        {/each}
      </div>
    </section>

    <div class="start-cards">
      <section class="start-card privacy-card" aria-label="Privacy Report">
        <header class="card-head">
          <span class="card-icon shield"><Icon name="shield" size={16} stroke={1.9} /></span>
          <h3>Privacy Report</h3>
          <span class="card-status" data-ready={ready} data-failed={failed || undefined}>
            <span class="status-dot"></span>
            {ready ? "Protected" : failed ? "Unavailable" : "Starting…"}
          </span>
        </header>

        <div class="privacy-main">
          <div class="privacy-count">{blocked}</div>
          <div class="privacy-copy">
            <strong>{blocked === 1 ? "tracker" : "trackers"} prevented</strong>
            <span>in this browsing session</span>
          </div>
        </div>

        <p class="privacy-note">
          Ad blocking runs in every tab. Known ad and tracker requests never reach the page.
        </p>

        <footer class="privacy-footer">
          <span><Icon name="lock" size={13} stroke={1.9} /> Proxied connection</span>
          <i aria-hidden="true"></i>
          <span>Ad blocking {ready ? "on" : failed ? "off" : "starting"}</span>
        </footer>
      </section>

      <section class="start-card reading-card" aria-label="Reading List">
        <header class="card-head">
          <span class="card-icon book"><Icon name="book" size={16} stroke={1.9} /></span>
          <h3>Reading List</h3>
          <span class="card-badge">{readingList.length}</span>
        </header>

        {#if readingList.length}
          <ul class="reading-list">
            {#each readingList as item (item.id)}
              <li class="reading-item">
                <button
                  type="button"
                  class="reading-link"
                  onclick={() => onnavigate(item.url)}
                  title={displayTitle(item.title, item.url)}
                >
                  <span class="reading-icon">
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
                  <span class="reading-text">
                    <span class="reading-title">{displayTitle(item.title, item.url)}</span>
                    <span class="reading-domain">{hostOf(item.url)}</span>
                  </span>
                </button>
                <button
                  type="button"
                  class="reading-remove"
                  onclick={() => onremoveReading(item.id)}
                  aria-label={`Remove ${displayTitle(item.title, item.url)} from Reading List`}
                  title="Remove from Reading List"
                >
                  <Icon name="x" size={11} stroke={2.2} />
                </button>
              </li>
            {/each}
          </ul>
        {:else}
          <div class="empty-reading">
            <span class="empty-reading-icon"><Icon name="book" size={21} stroke={1.7} /></span>
            <p>Save pages for later</p>
            <span>Use the Share button to add a page.</span>
          </div>
        {/if}
      </section>
    </div>

    <div class="start-tip" role="status" data-ready={ready} data-failed={failed || undefined}>
      {#if ready}
        <span class="tip-dot ready" aria-hidden="true"></span>
        <span>Secure proxy ready. Type a website or search above.</span>
      {:else if failed}
        <span class="tip-dot error" aria-hidden="true"></span>
        <span>The secure proxy did not start. Check your connection and try again.</span>
        <button type="button" class="retry-button" onclick={onretry}>Try again</button>
      {:else}
        <span class="tip-dot" aria-hidden="true"></span>
        <span>Starting the secure proxy…</span>
      {/if}
    </div>
  </div>
</div>
