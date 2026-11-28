# Litera 2050
Desktop EPUB/PDF reader (React + Vite PWA). Scans local folders via the File System Access API (Chrome/Edge).

## Run
npm install && npm run dev

## Deploy (GitHub Pages)
1. Push to a repo's `main` branch.
2. Repo Settings → Pages → Source: **GitHub Actions**.
3. Open the Pages URL in Chrome/Edge → install icon in the address bar → installs as a desktop app.

## Stack
motion (motiondivision/motion) · foliate-js (EPUB/PDF engine, vendored in src/vendor) · lucide-react · idb-keyval
