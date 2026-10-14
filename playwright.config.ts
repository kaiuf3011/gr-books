import { defineConfig } from "@playwright/test";

// End-to-end checks of the built site in a real browser. Run `npm run build` first (`npm run check` does).
// One-time setup on a new machine: npx playwright install chromium
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  workers: 1,
  reporter: "list",
  use: { headless: true, acceptDownloads: true, baseURL: "http://localhost:4173" },
  webServer: { command: "npx vite preview --port 4173 --strictPort", url: "http://localhost:4173", reuseExistingServer: false, timeout: 30_000 },
});
