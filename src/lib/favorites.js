export const favorites = [
  { label: "Apple", url: "https://www.apple.com", icon: "/icons/apple.png" },
  { label: "Wikipedia", url: "https://www.wikipedia.org", icon: "/icons/wikipedia.png" },
  { label: "GitHub", url: "https://github.com", icon: "/icons/github.png" },
  { label: "YouTube", url: "https://www.youtube.com", icon: "/icons/youtube.png" },
  { label: "Reddit", url: "https://www.reddit.com", icon: "/icons/reddit.png" },
  { label: "Google", url: "https://www.google.com", icon: "/icons/google.png" },
  { label: "DuckDuckGo", url: "https://duckduckgo.com", icon: "/icons/duckduckgo.png" },
  { label: "Bing", url: "https://www.bing.com", icon: "/icons/bing.png" },
  { label: "X", url: "https://x.com", icon: "/icons/x.png" },
  { label: "Netflix", url: "https://www.netflix.com", icon: "/icons/netflix.png" },
  { label: "Amazon", url: "https://www.amazon.com", icon: "/icons/amazon.png" },
  { label: "Spotify", url: "https://open.spotify.com", icon: "/icons/spotify.png" },
];

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function displayTitle(title, url) {
  const text = typeof title === "string" ? title.trim() : "";
  if (!text || /^https?:\/\//i.test(text)) {
    return hostOf(url) || text || "Untitled";
  }
  return text;
}
