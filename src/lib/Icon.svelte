<script>
  let { name, size = 18, stroke = 1.8, class: className = "" } = $props();
</script>

<svg
  class={className}
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width={stroke}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
  focusable="false"
>
  {#if name === "back"}
    <path d="M14.5 5.5 8 12l6.5 6.5" />
  {:else if name === "forward"}
    <path d="M9.5 5.5 16 12l-6.5 6.5" />
  {:else if name === "sidebar"}
    <rect x="3.25" y="4.25" width="17.5" height="15.5" rx="3.25" />
    <path d="M9.25 4.75v14.5" />
    <path d="M5.8 8.2h1.1M5.8 11h1.1M5.8 13.8h1.1" />
  {:else if name === "shield"}
    <path
      d="M12 2.9 19 5.6v5.7c0 4.45-2.95 8.15-7 9.8-4.05-1.65-7-5.35-7-9.8V5.6L12 2.9Z"
      fill="currentColor"
      fill-opacity=".12"
    />
    <path
      d="M12 2.9 19 5.6v5.7c0 4.45-2.95 8.15-7 9.8-4.05-1.65-7-5.35-7-9.8V5.6L12 2.9Z"
    />
    <path d="m9.1 11.9 2.05 2.05 3.8-4.1" />
  {:else if name === "reload"}
    <path d="M19.75 12a7.75 7.75 0 1 1-2.27-5.48" />
    <path d="M19.75 4.25v4.5h-4.5" />
  {:else if name === "share"}
    <path d="M12 14.5V3.75" />
    <path d="M8.4 7.35 12 3.75l3.6 3.6" />
    <path d="M6.25 10.75v7.5a2.25 2.25 0 0 0 2.25 2.25h7a2.25 2.25 0 0 0 2.25-2.25v-7.5" />
  {:else if name === "plus"}
    <path d="M12 5.25v13.5M5.25 12h13.5" />
  {:else if name === "tabs"}
    <rect x="3.5" y="6.75" width="12" height="12" rx="3" />
    <path d="M7.75 3.75h8.75a3.75 3.75 0 0 1 3.75 3.75v8.75" />
  {:else if name === "x"}
    <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />
  {:else if name === "globe"}
    <circle cx="12" cy="12" r="8.75" />
    <path d="M3.25 12h17.5" />
    <path d="M12 3.25c2.45 2.4 3.75 5.35 3.75 8.75S14.45 18.35 12 20.75c-2.45-2.4-3.75-5.35-3.75-8.75S9.55 5.65 12 3.25Z" />
  {:else if name === "grid"}
    <rect x="3.75" y="3.75" width="7" height="7" rx="2" />
    <rect x="13.25" y="3.75" width="7" height="7" rx="2" />
    <rect x="3.75" y="13.25" width="7" height="7" rx="2" />
    <rect x="13.25" y="13.25" width="7" height="7" rx="2" />
  {:else if name === "book"}
    <path d="M5 5.25A2.75 2.75 0 0 1 7.75 2.5H19.5v15.25H7.75A2.75 2.75 0 0 0 5 20.5V5.25Z" />
    <path d="M5 20.5a2.75 2.75 0 0 1 2.75-2.75H19.5v3.75H7.75A2.75 2.75 0 0 1 5 20.5Z" />
  {:else if name === "lock"}
    <rect x="4.5" y="10.25" width="15" height="10.25" rx="3" />
    <path d="M8 10.25V8a4 4 0 0 1 8 0v2.25" />
    <circle cx="12" cy="15.35" r="1.2" fill="currentColor" stroke="none" />
  {:else if name === "copy"}
    <rect x="8.75" y="8.75" width="11.5" height="11.5" rx="2.75" />
    <path d="M15.25 8.75V6.5a2.25 2.25 0 0 0-2.25-2.25H5.75A2.25 2.25 0 0 0 3.5 6.5v7.25A2.25 2.25 0 0 0 5.75 16h3" />
  {:else if name === "plus-square"}
    <rect x="3.75" y="3.75" width="16.5" height="16.5" rx="4.25" />
    <path d="M12 8.5v7M8.5 12h7" />
  {:else if name === "pin"}
    <path d="M9 3.5h6l-.7 5.1 3.2 3.15v1.75H6.5v-1.75L9.7 8.6 9 3.5Z" />
    <path d="M12 13.5v7" />
  {:else if name === "check"}
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  {:else if name === "clock"}
    <circle cx="12" cy="12" r="8.75" />
    <path d="M12 7.4V12l3.1 2" />
  {:else if name === "compass"}
    <circle cx="12" cy="12" r="8.75" />
    <path
      d="m15.75 8.25-2.15 5.35-5.35 2.15 2.15-5.35 5.35-2.15Z"
      fill="currentColor"
      stroke="none"
    />
  {:else if name === "trash"}
    <path d="M4.5 7h15M9.5 7V4.75h5V7M6.75 7l.8 12.25h8.9L17.25 7M10 10.5V16M14 10.5V16" />
  {:else if name === "settings"}
    <path d="M4 7h8.5M17.5 7H20M4 12h3.5M12.5 12H20M4 17h10.5M19.5 17H20" />
    <circle cx="15" cy="7" r="2.2" />
    <circle cx="10" cy="12" r="2.2" />
    <circle cx="17" cy="17" r="2.2" />
  {:else if name === "pencil"}
    <path d="M4 20l1-4.2L16.6 4.2a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.2 19 4 20Z" />
    <path d="m14.8 6 3.2 3.2" />
  {:else if name === "image"}
    <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
    <circle cx="8.6" cy="9.4" r="1.5" />
    <path d="m4.5 17.2 4.7-4.7 3.6 3.3 2.7-2.4 4 3.8" />
  {:else if name === "sun"}
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.8v2.2M12 19v2.2M4.95 4.95l1.55 1.55M17.5 17.5l1.55 1.55M2.8 12H5M19 12h2.2M4.95 19.05l1.55-1.55M17.5 6.5l1.55-1.55" />
  {:else if name === "moon"}
    <path d="M19.6 14.7A8 8 0 0 1 9.3 4.4a8 8 0 1 0 10.3 10.3Z" />
  {:else if name === "monitor"}
    <rect x="3.5" y="4.5" width="17" height="11.5" rx="2.5" />
    <path d="M9 20h6M12 16v4" />
  {:else if name === "up"}
    <path d="m6.5 14.5 5.5-5.5 5.5 5.5" />
  {:else if name === "down"}
    <path d="m6.5 9.5 5.5 5.5 5.5-5.5" />
  {:else if name === "search"}
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4.2 4.2" />
  {:else if name === "fullscreen"}
    <path d="M9 4.5H4.5V9M15 4.5h4.5V9M9 19.5H4.5V15M15 19.5h4.5V15" />
  {:else if name === "fullscreen-exit"}
    <path d="M4.5 9H9V4.5M19.5 9H15V4.5M4.5 15H9v4.5M19.5 15H15v4.5" />
  {:else if name === "upload"}
    <path d="M12 15V4.5M8.4 8 12 4.4 15.6 8" />
    <path d="M5 14.75v3.5A2.25 2.25 0 0 0 7.25 20.5h9.5A2.25 2.25 0 0 0 19 18.25v-3.5" />
  {/if}
</svg>
