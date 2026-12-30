# Safari Proxy

A Safari-style web browser and proxy built with [ChemicalJS](https://chemicaljs.github.io/).
It uses Scramjet and the Chemical tab system, wrapped in a macOS Safari-style interface.

## Features

- Real proxied browsing in tabs, with back, forward, reload, and search
- Safari-style toolbar, error page with Try Again and Search the Web, and start page with Favorites, Privacy Report, and Reading List
- Sidebar with Favorites and History
- Tab Overview with tab cards, close buttons, and a New Tab tile
- Share menu with Copy Link, Reading List, and Open in New Tab
- Fullscreen button (top bar only): press the backtick key, click the fullscreen button, or use the right-click menu to hide the toolbar and tab bar; press the backtick key or Esc to show them again. This hides the top bar without changing the browser window.
- Chrome DevTools on the active proxied page: click the DevTools button in the toolbar, right-click the page or frame, or press Alt+Shift+D. F12, Ctrl+Shift+I, and Cmd+Opt+I also work when the browser passes those reserved keys to the page. The docked panel uses the Chrome DevTools frontend through Chii and chobitsu; drag its left edge to resize, and click its close button to hide it.
- Flat, solid-color interface with a translucent Liquid Glass search bar: solid toolbar, tabs, start page, sidebar, overview, settings, and menus in light and dark mode, with increased contrast, reduced transparency, and reduced motion fallbacks. New Tab background presets are solid colors.
- Toolbar and page icons use SF Symbols glyph outlines extracted from Apple's SF Symbols 27 font, with no icon font download needed at runtime. The browser favicon and touch icon use the Safari Golden Gate Preview app icon extracted from Apple's Safari Technology Preview 27.0 disk image.
- Ad and tracker blocking with a live blocked-request count
- Proxy cache: proxied pages and files are stored in this browser's cache between visits, so sites load with fewer requests. Clear Website Data removes the cached files for that site too.
- Chrome extensions: install from a .crx or .zip file, or from the Chrome Web Store, in Settings → Extensions (or the toolbar Extensions menu). Open, enable, disable, and remove extensions there; extension popups open in a flat popup panel. Extensions run inside this browser and are not sandboxed, so install only extensions you trust. Content scripts and chrome.scripting can change proxied pages, and chrome.tabCapture can process a tab's audio (for example volume boosters like Volume Master). Site data export does not include installed extensions.
- Casting: the toolbar Cast button (or More → Cast… on narrow windows) lists the videos and audio on the active page. Each Cast button opens the browser's own Cast or AirPlay picker through the Remote Playback API or Safari AirPlay; no Cast SDK is used. A player inside an embedded frame needs its own Cast or AirPlay button.
- Site data export and import: Settings → Data saves settings, Favorites, Reading List, history, and open tabs to a JSON file, and imports a file on another browser or device. Import replaces the current site data and reloads the page. Installed extensions and the proxy cache are not included.
- Clear website data for one site: Settings → Data → Clear Website Data removes cookies, local storage, session storage, IndexedDB databases, and cache for one website only. Choose a site from the list or type its address, then confirm. The Privacy Report button next to the address bar also clears the current site. Open tabs for that site reload; other websites keep their data. When you clear a subdomain such as www.example.com, cookies set for its parent domain (.example.com) are removed too, because that subdomain sends them.
- Start Page on launch: a new Safari tab opens on the Start Page, while history, Favorites, and site data stay saved. Reloading the page keeps your open tabs. Drag-to-reorder tabs, and use the right-click tab menu to pin, duplicate, or close tabs.
- Private, local-only autocomplete from Favorites, open tabs, Reading List, and History

## Run

Use Node.js 22.12 or newer.

```shell
npm install
npm run dev
```

Open `http://localhost:3000`.

For a production build served by the Chemical server:

```shell
npm run build
npm start
```

Set `PORT` to change the port used by `npm start`.

## Run on a Chromebook

Do not open `index.html` directly from the Files app. A `file://` page cannot start
the proxy tunnel or the service worker. The app needs a local web server.

A Chromebook with the Linux development environment can run the proxy locally.
Local runs do not use Cloudflare Workers, so sites that block Worker requests,
such as Discord, can load there. You need at least 3 GB of free space, an
internet connection, and Node.js 22.12 or newer.

1. Open **Settings → About ChromeOS → Developers → Linux development environment**
   and select **Turn on**. Follow the steps to set up the Linux terminal.
2. Open the Linux terminal and install Node.js 22 and `unzip`:

   ```shell
   sudo apt update
   sudo apt install -y curl unzip
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt install -y nodejs
   node -v
   ```

   `node -v` must show `v22.12.0` or newer.
3. Download the project ZIP and move it into the **Linux files** folder, or clone
   the repository in the Linux terminal. Extract the ZIP and open the project
   folder:

   ```shell
   cd ~
   unzip safari-proxy.zip
   cd safari-proxy
   ```

   The ZIP contains a folder named `safari-proxy`. If you use a different ZIP or
   `git clone`, use that folder name in place of `safari-proxy`.
4. Install the packages and start the local proxy:

   ```shell
   npm install
   npm run dev
   ```
5. Open `http://localhost:3000` in Chrome.

Keep the Linux terminal open while you use the proxy. Press `Ctrl+C` in the
terminal to stop it. To start it again later, run
`cd ~/safari-proxy && npm run dev`.

If your Chromebook does not support Linux, you cannot run the proxy locally. Use
**Open Directly** for blocked sites, or run `npm install`, `npm run build`, and
`npm start` on a Node host outside Cloudflare.

## Deploy on Cloudflare

The repo is set up as one Cloudflare Worker. It serves the built site and two
same-origin proxy relays:

- `/__safari/fetch` sends HTTP(S) requests through the Worker `fetch()` API.
- `/__safari/ws` bridges WebSocket connections.

Cloudflare Workers cannot open raw TCP sockets to Cloudflare IP ranges. The app
checks for `/__safari/fetch` at startup and uses the Worker relays when they are
available. Local Vite development, `npm start`, and static Pages sites fall back
to the stock Epoxy/Wisp transport, and the Worker also serves a Wisp tunnel at
`/wisp/` for that fallback.

**Deploy from the command line:**

```shell
npx wrangler login
npm run deploy
```

`npm run deploy` builds the site and deploys the Worker. To test the Cloudflare
Worker locally, run `npm run preview:worker` and open the printed URL.

**Deploy from GitHub:**

In the Cloudflare dashboard, go to **Workers & Pages**, create a Worker named
`safari`, and connect this GitHub repo. Use these settings:

- Build command: `npm run build`
- Deploy command: `npx wrangler deploy`

The Worker reads `wrangler.jsonc`. Static files come from `dist/`, and the Worker
script in `worker/index.js` handles `/__safari/*` and `/wisp/`.

**Cloudflare Pages:** a Pages site only serves the static files from `dist/`. It
does not run the relays or the Wisp tunnel. To use Pages, deploy this Worker (or
another Wisp server) and set `VITE_WISP_URL` to its Wisp URL, for example
`wss://safari.example.workers.dev/wisp/`. `VITE_WISP_URL` is a build-time
variable. Set it in the Pages build settings, not in a committed file. If a
separate Worker serves the tunnel for a Pages site, set the `ALLOWED_ORIGINS`
variable on that Worker to the Pages origin, for example
`https://safari.pages.dev`.

**Relay and tunnel limits:**

- The relays and the Wisp tunnel allow only web ports 80, 443, 8080, and 8443.
- Relay requests and WebSocket connections require an `Origin` from the same
  site, or one listed in `ALLOWED_ORIGINS`. They block loopback, private, and
  local host names.
- The HTTP relay uses Worker `fetch()`, so ordinary pages, cookies, redirects,
  forms, and uploads work. A Worker cannot open UDP connections.
- Discord rejects requests for `/assets/` files that come from a Worker. When a
  `GET` request to a Discord `/assets/` file gets `400 Bad Worker Origin`, the
  Worker loads the same file from `static.discord.com`, then
  `static-edge.discord.com`. This lets `discord.com` and `discord.com/login`
  load.
- The Wisp tunnel uses raw TCP sockets. Cloudflare blocks those sockets to
  Cloudflare IP ranges, so the tunnel cannot reach every site when it runs on
  Cloudflare. The Workers free plan also limits simultaneous outbound sockets.

For full raw-socket browsing support, run `npm start` on a Node host, or set
`VITE_WISP_URL` to a Wisp server outside Cloudflare.

## Limits

**Sites that block Cloudflare Workers:** Some sites reject requests that come
from a Cloudflare Worker. Discord is one example: it answers the Worker with
`400 Bad Worker Origin` for `/assets/` files and some API calls, and it
rate-limits sign-in requests (`/api/v9/auth/login` and the QR ticket exchange
`/api/v9/users/@me/remote-auth/login`) from Cloudflare Workers' shared address
with `429` and Cloudflare error 1015. The Worker loads Discord `/assets/`
files from `static.discord.com` and `static-edge.discord.com` instead, so
`discord.com` and `discord.com/login` load. Email and password sign-in does
not work, and QR code sign-in can fail at the last step when Discord
rate-limits the ticket exchange; the QR code then shows a new code. Safari
shows a message with an **Open Directly** button when it sees that rate limit.
The QR code shows on `discord.com/login` in a desktop-width browser window; a
narrow window hides it. In QR code sign-in, the phone contacts Discord
directly, but the browser's ticket exchange goes through the Worker. Account
registration and attachment downloads can also fail. Discord voice chat uses
UDP, so it does not work through the proxy. When a page request itself is
blocked, Safari shows a message with an **Open Directly** button instead of a
white page. When only a script or an API call is blocked, the loaded page
stays visible, but some parts of the site may not work. Local `npm run dev`
does not send the Worker header, so Discord can load there.

**Google sign-in:** Google checks the page origin and browser during sign-in.
The proxy turns off the browser's FedCM sign-in path in pages and keeps
Google's sign-in popup open with its opener, so the Google sign-in page loads
through the proxy. Google can still stop the sign-in with a CAPTCHA or a risk
message. This app does not create local or fake accounts.

Search uses DuckDuckGo because Google blocks automated proxy searches.
Autocomplete sends no keystrokes to Google or any other search service.

## Stack

- [ChemicalJS](https://github.com/chemicaljs/chemical) 3.4, with [JSZip](https://github.com/Stuk/jszip) 3.10 for extension packages
- [Chii](https://github.com/liriliri/chii) and [chobitsu](https://github.com/liriliri/chobitsu) for embedded Chrome DevTools
- Svelte 5 and Vite
- [@cryosleep/wisp](https://cryosleep.dev/docs/wisp/) for the Cloudflare Workers tunnel

## Licenses

ChemicalJS and Scramjet are AGPL-3.0-only. Chii and chobitsu are MIT. JSZip is
MIT or GPL-3.0-or-later (used under MIT). SF Symbols is an Apple trademark and
its glyphs are subject to Apple's SF Symbols license. The Safari Golden Gate
Preview app icon is Apple artwork, and Safari is an Apple trademark. See
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for license texts and credits.
