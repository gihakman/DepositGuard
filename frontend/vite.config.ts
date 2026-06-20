import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { nodePolyfills } from "vite-plugin-node-polyfills";

// Relative base so the build works on any static host (Cloudflare Pages, etc.).
// web3 dependencies (genlayer-js, Privy) expect Node globals in the browser, so
// we polyfill Buffer / global / process.
export default defineConfig({
  base: "./",
  plugins: [
    react(),
    nodePolyfills({
      globals: { Buffer: true, global: true, process: true },
    }),
  ],
  build: {
    target: "es2020",
    sourcemap: false,
  },
});
