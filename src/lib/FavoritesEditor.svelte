<script>
  import Icon from "./Icon.svelte";
  import { MAX_FAVORITES, isWebUrl, normalizeWebUrl, urlKey } from "./preferences.js";

  let {
    favorites = $bindable([]),
    defaultFavorites = [],
    onnotify = () => {},
  } = $props();

  const defaultIcons = new Map(
    defaultFavorites.map((item) => [urlKey(item.url), item.icon]),
  );

  function iconFor(url) {
    return defaultIcons.get(urlKey(url)) || "";
  }

  function addFavorite() {
    if (favorites.length >= MAX_FAVORITES) {
      onnotify(`You can have up to ${MAX_FAVORITES} favorites`);
      return;
    }
    favorites = [...favorites, { label: "New Favorite", url: "", icon: "" }];
  }

  function removeFavorite(index) {
    favorites = favorites.filter((_, itemIndex) => itemIndex !== index);
  }

  function moveFavorite(index, direction) {
    const target = index + direction;
    if (target < 0 || target >= favorites.length) return;
    const next = [...favorites];
    [next[index], next[target]] = [next[target], next[index]];
    favorites = next;
  }

  function updateLabel(index, value) {
    const item = favorites[index];
    if (!item) return;
    const next = [...favorites];
    next[index] = { ...item, label: value.slice(0, 30) };
    favorites = next;
  }

  function updateUrl(index, raw) {
    const item = favorites[index];
    if (!item) return;
    const typed = String(raw ?? "").trim();
    const normalized = normalizeWebUrl(typed);
    const next = [...favorites];
    next[index] = normalized
      ? { ...item, url: normalized, icon: iconFor(normalized) }
      : { ...item, url: typed, icon: "" };
    favorites = next;
  }

  function resetFavorites() {
    favorites = defaultFavorites.map((item) => ({ ...item }));
    onnotify("Favorites reset to the defaults");
  }

  function initialOf(item) {
    const text = String(item.label || "").trim();
    return text ? text.slice(0, 1).toUpperCase() : "★";
  }
</script>

<div class="fav-editor">
  {#if favorites.length}
    <div class="fav-edit-list">
      {#each favorites as item, index (index)}
        <div class="fav-edit-row" class:invalid={item.url.trim() !== "" && !isWebUrl(item.url)}>
          <span class="fav-edit-preview" aria-hidden="true">
            {#if item.icon && isWebUrl(item.url)}
              <img
                src={item.icon}
                alt=""
                draggable="false"
                onerror={(event) => {
                  event.currentTarget.remove();
                }}
              />
            {:else}
              <span>{initialOf(item)}</span>
            {/if}
          </span>

          <div class="fav-edit-fields">
            <input
              class="text-field fav-edit-label"
              type="text"
              value={item.label}
              maxlength="30"
              placeholder="Name"
              aria-label="Favorite name"
              autocomplete="off"
              oninput={(event) => updateLabel(index, event.currentTarget.value)}
            />
            <input
              class="text-field fav-edit-url"
              type="url"
              value={item.url}
              placeholder="https://example.com"
              aria-label="Favorite address"
              inputmode="url"
              spellcheck="false"
              autocomplete="off"
              onchange={(event) => updateUrl(index, event.currentTarget.value)}
              onkeydown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
            />
            {#if item.url.trim() !== "" && !isWebUrl(item.url)}
              <span class="fav-edit-error">Use a full web address, like https://example.com</span>
            {/if}
          </div>

          <div class="fav-edit-actions">
            <button
              type="button"
              class="icon-button"
              onclick={() => moveFavorite(index, -1)}
              disabled={index === 0}
              aria-label={`Move ${item.label || "favorite"} up`}
              title="Move up"
            >
              <Icon name="up" size={15} stroke={2} />
            </button>
            <button
              type="button"
              class="icon-button"
              onclick={() => moveFavorite(index, 1)}
              disabled={index === favorites.length - 1}
              aria-label={`Move ${item.label || "favorite"} down`}
              title="Move down"
            >
              <Icon name="down" size={15} stroke={2} />
            </button>
            <button
              type="button"
              class="icon-button danger"
              onclick={() => removeFavorite(index)}
              aria-label={`Remove ${item.label || "favorite"}`}
              title="Remove favorite"
            >
              <Icon name="trash" size={15} />
            </button>
          </div>
        </div>
      {/each}
    </div>
  {:else}
    <p class="fav-edit-empty">No favorites yet. Add one to see it here and on New Tab.</p>
  {/if}

  <div class="fav-edit-foot">
    <button
      type="button"
      class="soft-button"
      onclick={addFavorite}
      disabled={favorites.length >= MAX_FAVORITES}
    >
      <Icon name="plus" size={14} stroke={2} /> Add Favorite
    </button>
    <button type="button" class="soft-button" onclick={resetFavorites}>
      <Icon name="reload" size={14} stroke={2} /> Reset Defaults
    </button>
    <span class="fav-edit-count">{favorites.length}/{MAX_FAVORITES}</span>
  </div>
</div>
