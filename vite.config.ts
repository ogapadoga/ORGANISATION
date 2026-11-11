import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  server: { port: 1420, strictPort: true },
  test: {
    // Application tests live in src; archived copies and generated trees are not suites.
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: false,
    // Bound jsdom processes so full-app assertions do not time out from
    // resource contention when many suites initialize simultaneously.
    maxWorkers: 4,
  },
});
