import { defineConfig, devices } from "@playwright/test";

// End-to-end checks of the built site in a real browser. Run `npm run build` first (`npm run check` does).
// One-time setup on a new machine: npx playwright install chromium
// To try Safari's engine too: npx playwright install webkit, then ALL_BROWSERS=1 npx playwright test --project=webkit
// (Firefox: FIREFOX=1 ... --project=firefox; its test build did not start on the macOS version used here, so it is not checked.)
const more = [...(process.env.ALL_BROWSERS ? [{ name: "webkit", use: { ...devices["Desktop Safari"] } }] : []), ...(process.env.FIREFOX ? [{ name: "firefox", use: { ...devices["Desktop Firefox"] } }] : [])];
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  workers: 1,
  reporter: "list",
  use: { headless: true, acceptDownloads: true, baseURL: "http://localhost:4173" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }, ...more],
  webServer: { command: "npx vite preview --port 4173 --strictPort", url: "http://localhost:4173", reuseExistingServer: false, timeout: 30_000 },
});
