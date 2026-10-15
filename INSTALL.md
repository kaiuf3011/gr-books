# Putting GR Sheet on a Mac

GR Sheet is a set of static files (the folder `dist`, about 2.8 MB). It needs no server code. To install it as an app it has
to be served from **https** (or from `localhost`); a file opened from disk cannot be installed.

## 1. Put `dist` on any static host

```bash
npm install
npm run build        # writes dist/
```

Upload `dist/` to a static host: Netlify, Cloudflare Pages, Vercel, GitHub Pages, or your own web server. The files
`public/_headers` (Netlify, Cloudflare Pages) and `vercel.json` (Vercel) are copied/used as they are and keep `index.html`,
`sw.js` and the manifest from being cached, so that a new version is noticed. On other hosts, set `Cache-Control: no-cache`
for those three files yourself and serve `.webmanifest` as `application/manifest+json`.

Nothing is sent to the host while you use the app: it only serves the files once.

To try it on this Mac first: `npm run build && npm run preview`, then open http://localhost:4173 in Chrome.

## 2. Install it

- **Chrome or Edge:** open the address, then the install icon in the address bar (or the “Install app” button inside GR Sheet).
  It appears in Applications and the Dock. Only these browsers let the app handle files (below).
- **Safari (macOS Sonoma or later):** File ▸ Add to Dock. It opens as an app and works offline. Safari does not support
  file handling, so Finder cannot open .xlsx files with it directly; use Open inside the app, or drag a file onto the window.

## 3. Make it the default for .xlsx and .csv (Chrome/Edge installs)

A web app cannot set this itself. In Finder: select an .xlsx file ▸ File ▸ Get Info ▸ **Open with** ▸ choose “GR Sheet”
▸ **Change All…**. Do the same for .csv. After that, double-clicking a file opens it in GR Sheet.

## 4. Updates

When you publish a new build, installed copies find it (when the app is opened, and once an hour while it stays open),
download it in the background, and show “A new version of GR Sheet is ready”. Nothing reloads until you choose **Reload now**.

## What has and has not been checked

Checked in tests: the manifest, icons, file-handler entries, the offline copy, and the update prompt (in Chromium).
Also run in **WebKit** (the engine of Safari, through Playwright): all the app's browser tests pass there except the two that make a PDF, which only Chromium can do in a test (`ALL_BROWSERS=1 npx playwright test --project=webkit`). That is the engine, not Safari itself: Safari's own install menu and storage rules are not covered.
Large files: a test workbook of 1,000,000 cells (100,000 rows × 10 columns, a third of them formulas) saved in about 1 s and opened in about 2 s in Node; in the browser the worker does the same work off the page.
Not checked: Firefox (its test build would not start on this Mac), an installed copy on a real Mac, or the default-app steps above, because that needs a hosted copy and a Mac session.
