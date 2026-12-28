<script>
  import { sfIcons } from "./sf-icons.js";

  let { name, size = 18, class: className = "" } = $props();
  let path = $derived(sfIcons[name] || sfIcons.globe);
</script>

<svg
  class={className}
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="currentColor"
  aria-hidden="true"
  focusable="false"
>
  <path d={path} />
</svg>
