import { defineConfig } from "vite";
import { cspPlugin } from "../shared/vite/csp";

// Standalone build of the user manual, served under /manuals of the frontend
export default defineConfig({
  plugins: [
    cspPlugin({
      "font-src": ["https://fonts.scalar.com"],
      "frame-src": ["https://www.youtube-nocookie.com"],
    }),
  ],
  base: process.env.USER_DOCS_BASE || "/",
  build: {
    outDir: "build",
    emptyOutDir: true,
    // Scalar is a single large bundle, nothing to gain from splitting it
    chunkSizeWarningLimit: 4000,
  },
  server: {
    port: 3008,
  },
});
