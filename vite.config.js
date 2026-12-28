import { copyFileSync, cpSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { ChemicalVitePlugin } from "chemicaljs";

const require = createRequire(import.meta.url);

function packageDir(id) {
  return path.dirname(require.resolve(id));
}

// The Chemical dev server normally serves these files. Copy them into dist so
// static hosts such as Cloudflare can serve the proxy runtime too.
function copyProxyRuntime(outDir) {
  const chemicalDir = packageDir("chemicaljs");
  const controllerDir = packageDir("@mercuryworkshop/scramjet-controller");
  const scramjetDir = packageDir("@mercuryworkshop/scramjet");
  const files = [
    [path.join(chemicalDir, "sw.js"), "sw.js"],
    [path.join(controllerDir, "controller.api.js"), "controller/controller.api.js"],
    [path.join(controllerDir, "controller.inject.js"), "controller/controller.inject.js"],
    [path.join(controllerDir, "controller.sw.js"), "controller/controller.sw.js"],
    [path.join(scramjetDir, "scramjet.js"), "scramjet/scramjet.js"],
    [path.join(scramjetDir, "scramjet.wasm"), "scramjet/scramjet.wasm"],
  ];

  for (const [from, to] of files) {
    const target = path.join(outDir, to);
    mkdirSync(path.dirname(target), { recursive: true });
    copyFileSync(from, target);
  }

  // Chrome DevTools frontend (Chii) and the in-page protocol agent (chobitsu)
  // for the built-in Developer Tools panel.
  const chiiDir = path.join(packageDir("chii/package.json"), "public", "front_end");
  cpSync(chiiDir, path.join(outDir, "chii"), { recursive: true });
  const chobitsuDir = path.join(outDir, "chobitsu");
  mkdirSync(chobitsuDir, { recursive: true });
  copyFileSync(require.resolve("chobitsu"), path.join(chobitsuDir, "chobitsu.js"));
}

function chemicalStaticRuntime() {
  return {
    name: "chemical-static-runtime",
    apply: "build",
    writeBundle(options) {
      copyProxyRuntime(path.resolve(options.dir ?? "dist"));
    },
  };
}

const epoxyTransportPath = fileURLToPath(import.meta.resolve("@mercuryworkshop/epoxy-transport"));
const safariTransportPath = fileURLToPath(new URL("./src/lib/proxy-transport.js", import.meta.url));

export default defineConfig({
  plugins: [ChemicalVitePlugin(), svelte(), chemicalStaticRuntime()],
  resolve: {
    alias: [
      { find: "@safari-proxy/epoxy-real", replacement: epoxyTransportPath },
      {
        find: /^@mercuryworkshop\/epoxy-transport$/,
        replacement: safariTransportPath,
      },
    ],
  },
  optimizeDeps: {
    // ChemicalJS ships its extension engine as source. Pre-bundle its zip
    // reader so the CommonJS build gets a default export in dev.
    include: ["jszip"],
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
  },
  preview: {
    host: "0.0.0.0",
    port: 4173,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
