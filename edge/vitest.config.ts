import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export const BACKEND_PORT = 4501;

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.test.jsonc" },
      miniflare: {
        bindings: { EDGE_SECRET: "test-secret", BACKEND_ORIGIN: `http://127.0.0.1:${BACKEND_PORT}` },
      },
    }),
  ],
  test: { globalSetup: ["./test/fake-backend.ts"] },
});
