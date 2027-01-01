import { defineConfig } from "vite";
import { cspPlugin } from "../shared/vite/csp";

// Standalone build of the API documentation, deployed separately from the app
export default defineConfig({
  plugins: [
    cspPlugin({
      "connect-src": ["https://api.linventaire.app"], // Requests tried from the documentation
      "font-src": ["https://fonts.scalar.com"],
    }),
  ],
  base: process.env.API_DOCS_BASE || "/",
  build: {
    outDir: "build",
    emptyOutDir: true,
    // Scalar is a single large bundle, nothing to gain from splitting it
    chunkSizeWarningLimit: 4000,
  },
  server: {
    port: 3007,
  },
});
