import { fileURLToPath, URL } from "node:url";
import vue from "@vitejs/plugin-vue";
import { havenBundle } from "mindoodb-app-sdk/vite";
import type { Plugin } from "vite";
import wasm from "vite-plugin-wasm";
import { defineConfig } from "vitest/config";

import { createMemoryStore, handleEnergyApiRequest } from "./src/worker/energyProxy";

/**
 * `LOCAL_MINDOODB=1` (via `pnpm dev:local` / `build:local`) compiles the App SDK from a
 * sibling checkout instead of the published package, for developing against an
 * unreleased SDK. Without the flag everything resolves from the registry, which is what
 * CI and the Cloudflare build do.
 */
function createResolveAliases(): Record<string, string> {
  const aliases: Record<string, string> = {
    "@": fileURLToPath(new URL("./src", import.meta.url)),
  };

  if (process.env.LOCAL_MINDOODB === "1") {
    aliases["mindoodb-app-sdk/testing"] = fileURLToPath(
      new URL("../mindoodb-app-sdk/src/testing/index.ts", import.meta.url),
    );
    aliases["mindoodb-app-sdk/vite"] = fileURLToPath(
      new URL("../mindoodb-app-sdk/src/vite/index.ts", import.meta.url),
    );
    aliases["mindoodb-app-sdk"] = fileURLToPath(
      new URL("../mindoodb-app-sdk/src/index.ts", import.meta.url),
    );
  }

  return aliases;
}

/**
 * `/__haven-test/` frames the app with a mock Haven (see `src/testHost/main.ts`). `vite dev`
 * serves it anyway; a build only includes it with `HAVEN_TEST_HOST=1`, for preview
 * deployments, so the production URL never exposes a mock-data page to end users.
 */
function createBuildInputs(): Record<string, string> {
  const inputs: Record<string, string> = {
    main: fileURLToPath(new URL("./index.html", import.meta.url)),
  };
  if (process.env.HAVEN_TEST_HOST === "1") {
    inputs.havenTest = fileURLToPath(new URL("./__haven-test/index.html", import.meta.url));
  }
  return inputs;
}

/**
 * `/api/*` in `vite dev` and `vite preview`: the same proxy code the Worker runs, with an
 * in-memory day store, so the app is developed against exactly what production answers.
 */
function energyApiProxy(): Plugin {
  const store = createMemoryStore();
  const middleware = (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, next: () => void) => {
    if (!req.url?.startsWith("/api/")) {
      next();
      return;
    }
    void handleEnergyApiRequest(new Request(new URL(req.url, "http://127.0.0.1"), { method: req.method }), {
      fetch,
      store,
    }).then(async (response) => {
      res.statusCode = response.status;
      response.headers.forEach((value, key) => res.setHeader(key, value));
      res.end(Buffer.from(await response.arrayBuffer()));
    }, (error: unknown) => {
      res.statusCode = 500;
      res.end(String(error));
    });
  };
  return {
    name: "energy-api-proxy",
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

// Store images are only read from the app's own origin (landing page, Haven's setup
// wizard); inside the hosted bundle they would only grow every download.
function excludeFromHavenBundle(path: string) {
  return path.startsWith("listing/") || path.startsWith("__haven-test/");
}

export default defineConfig({
  // Relative asset URLs so the same build works from this app's own origin and from
  // Haven's `/__mindoodb_hosted_apps__/<bundleId>/` prefix in hosted mode.
  base: "./",
  // `wasm()` is required because the SDK reaches Automerge, which ships as WebAssembly.
  // `havenBundle()` writes haven-bundle.json + haven-bundle.zip into dist/ so Haven can
  // install this app as a hosted bundle.
  plugins: [wasm(), vue(), havenBundle({ exclude: excludeFromHavenBundle }), energyApiProxy()],
  resolve: {
    alias: createResolveAliases(),
  },
  build: {
    rollupOptions: {
      input: createBuildInputs(),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 4830,
  },
  test: {
    environment: "jsdom",
  },
});
