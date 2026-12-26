<script>
  import Icon from "./Icon.svelte";
  import { displayTitle, hostOf } from "./favorites.js";
  import { backgroundCss } from "./preferences.js";

  let {
    favorites = [],
    newTab = {},
    ready = false,
    failed = false,
    blocked = 0,
    readingList = [],
    onnavigate = () => {},
    onremoveReading = () => {},
    onretry = () => {},
    onsettings = () => {},
  } = $props();

  let background = $derived(backgroundCss(newTab.background));
  let greeting = $derived(typeof newTab.greeting === "string" ? newTab.greeting.trim() : "");
  let showFavorites = $derived(newTab.showFavorites !== false);
  let showPrivacy = $derived(newTab.showPrivacy !== false);
  let showReading = $derived(newTab.showReading !== false);
  let showTip = $derived(newTab.showTip !== false);
  let showCards = $derived(showPrivacy || showReading);
  let nothingShown = $derived(!showFavorites && !showCards && !showTip && !greeting);

  function initialOf(favorite) {
    const text = String(favorite?.label || hostOf(favorite?.url) || "").trim();
    return text ? text.slice(0, 1).toUpperCase() : "★";
  }
</script>

<div class="start-page" style:background={background || null}>
  <div class="start-inner">
    {#if greeting}
      <h1 class="start-greeting">{greeting}</h1>
    {/if}

    {#if showFavorites}
      <section class="favorites-section" aria-label="Favorites">
        <header class="start-heading">
          <span class="start-heading-icon"><Icon name="grid" size={14} stroke={1.9} /></span>
          <h2>Favorites</h2>
        </header>

        {#if favorites.length}
          <div class="favorites-grid">
            {#each favorites as favorite}
              <button
                type="button"
                class="favorite"
                onclick={() => onnavigate(favorite.url)}
                title={favorite.url}
                aria-label={`Open ${favorite.label}`}
                data-context-kind="favorite"
                data-context-url={favorite.url}
                data-context-label={favorite.label}
              >
                <span class="fav-icon">
                  <span class="fav-fallback" aria-hidden="true">{initialOf(favorite)}</span>
                  {#if favorite.icon}
                    <img
                      src={favorite.icon}
                      alt=""
                      width="36"
                      height="36"
                      draggable="false"
                      onerror={(event) => {
                        event.currentTarget.remove();
                      }}
                    />
                  {/if}
                </span>
                <span class="fav-label">{favorite.label}</span>
              </button>
            {/each}
          </div>
        {:else}
          <button type="button" class="start-empty-favorites" onclick={onsettings}>
            <strong>Add your favorite sites</strong>
            <span>Choose shortcuts for this page in Settings.</span>
          </button>
        {/if}
      </section>
    {/if}

    {#if showCards}
      <div class="start-cards" class:single={showPrivacy !== showReading}>
        {#if showPrivacy}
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
        {/if}

        {#if showReading}
          <section class="start-card reading-card" aria-label="Reading List">
            <header class="card-head">
              <span class="card-icon book"><Icon name="book" size={16} stroke={1.9} /></span>
              <h3>Reading List</h3>
              <span class="card-badge">{readingList.length}</span>
            </header>

            {#if readingList.length}
              <ul class="reading-list">
                {#each readingList as item (item.id)}
                  <li
                    class="reading-item"
                    data-context-kind="reading"
                    data-context-url={item.url}
                    data-context-id={item.id}
                  >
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
        {/if}
      </div>
    {/if}

    {#if showTip}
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
    {/if}

    {#if nothingShown}
      <div class="start-empty-all">
        <p>Your New Tab page is empty</p>
        <span>Choose a background, greeting, and sections in Settings.</span>
        <button type="button" class="soft-button start-customize-button" onclick={onsettings}>
          <Icon name="image" size={15} stroke={1.9} /> Customize New Tab
        </button>
      </div>
    {/if}
  </div>
</div>
