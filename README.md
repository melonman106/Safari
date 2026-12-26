# Safari Proxy

A Safari-style web browser and proxy built with [ChemicalJS](https://chemicaljs.github.io/).
It uses Scramjet and the Chemical tab system, wrapped in a macOS Safari-style interface.

## Features

- Real proxied browsing in tabs, with back, forward, reload, and search
- Safari-style toolbar and start page with Favorites, Privacy Report, and Reading List
- Sidebar with Favorites and History
- Tab Overview with tab cards, close buttons, and a New Tab tile
- Share menu with Copy Link, Reading List, and Open in New Tab
- Ad and tracker blocking with a live blocked-request count
- Drag-to-reorder tabs, a right-click tab menu for pinning, duplicating, and closing tabs, and saved sessions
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

## Deploy on Cloudflare

The repo is set up as one Cloudflare Worker. It serves the built site and a Wisp
WebSocket tunnel at `/wisp/`, which the proxy needs to reach websites.

**Deploy from the command line:**

```shell
npx wrangler login
npm run deploy
```

`npm run deploy` builds the site and deploys the Worker. To test the Cloudflare
Worker locally, run `npm run preview:worker` and open the printed URL.

**Deploy from GitHub:**

In the Cloudflare dashboard, go to **Workers & Pages**, create a Worker, and
connect this GitHub repo. Use these settings:

- Build command: `npm run build`
- Deploy command: `npx wrangler deploy`

The Worker reads `wrangler.jsonc`. Static files come from `dist/`, and the Worker
script in `worker/index.js` handles `/wisp/`.

**Cloudflare Pages:** a Pages site only serves the static files from `dist/`. It
does not run the tunnel. To use Pages, deploy this Worker (or another Wisp
server) and set `VITE_WISP_URL` to its URL, for example
`wss://safari-proxy.example.workers.dev/wisp/`. `VITE_WISP_URL` is a build-time
variable. Set it in the Pages build settings, not in a committed file. If a
separate Worker serves the tunnel for a Pages site, set the `ALLOWED_ORIGINS`
variable on that Worker to the Pages origin, for example
`https://safari.pages.dev`.

**Tunnel limits:**

- The Worker relay allows only web ports 80, 443, 8080, and 8443.
- The relay requires an `Origin` from the same site, or one listed in
  `ALLOWED_ORIGINS`. It blocks loopback, private, and local host names.
- A Worker cannot open UDP connections. It allows up to 64 streams per
  connection.
- The Workers free plan allows 6 outbound sockets at once per request. Some
  sites may fail to load through the Worker tunnel.

For full browsing support, run `npm start` on a Node host, or set
`VITE_WISP_URL` to a Wisp server outside Cloudflare.

## Stack

- [ChemicalJS](https://github.com/chemicaljs/chemical) 3.4
- Svelte 5 and Vite
- [@cryosleep/wisp](https://cryosleep.dev/docs/wisp/) for the Cloudflare Workers tunnel

Search uses DuckDuckGo because Google blocks automated proxy searches. Autocomplete
sends no keystrokes to Google or any other search service.

## Licenses

ChemicalJS and Scramjet are AGPL-3.0-only. See
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for license texts and credits.
