# Deploying THE LUMINARIES

GitHub Pages only serves static files, so it cannot run this app's Express backend (`server.ts`) or SQLite database (`luminaries.sqlite`). Keep your code on GitHub and deploy the full-stack app to **Render** or **Railway** instead.

## Before you deploy

1. **Push your latest code to GitHub** (`https://github.com/matusalemraphaelvincente-design/TLECLUB.git`):
   ```bash
   git add .
   git commit -m "Add Render and Railway deployment config"
   git push origin main
   ```
   Never commit `.env.local`, database files (`*.sqlite`), or passwords.

2. **Choose strong admin credentials:**
   - `ADMIN_USERNAME`: 3–32 lowercase letters, numbers, dots, underscores, or hyphens (e.g., `admin`).
   - `ADMIN_PASSWORD`: **at least 12 characters** (required by `server.ts`).

---

## Option 1: Deploy on Render (recommended)

This repository includes [render.yaml](render.yaml) and [.node-version](.node-version) (Node.js 24, required for `node:sqlite`).

1. Sign in to [Render](https://render.com) with your GitHub account.
2. Click **New → Blueprint** and select `matusalemraphaelvincente-design/TLECLUB`.
3. Render reads `render.yaml` automatically:
   - **Build Command:** `npm ci --include=dev && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
   - **Persistent Disk:** `1 GB` mounted at `/var/data` (stores `luminaries.sqlite` and uploaded `website-media/`)
   - **Plan:** `starter` (Render free web services do **not** support persistent disks and wipe local files on every redeploy)
4. When prompted for secret environment variables, set:
   - `ADMIN_USERNAME`
   - `ADMIN_PASSWORD` (at least 12 characters)
5. Click **Apply** and wait for the build to finish.
6. Verify your live site:
   - Public site: `https://<your-service>.onrender.com/`
   - Health check: `https://<your-service>.onrender.com/api/health` → `{"ok":true}`
   - Admin portal: `https://<your-service>.onrender.com/admin`

---

## Option 2: Deploy on Railway

This repository includes [railway.json](railway.json) and [.node-version](.node-version) (Node.js 24).

1. Sign in to [Railway](https://railway.com) with your GitHub account.
2. Click **New Project → Deploy from GitHub repo** and select `matusalemraphaelvincente-design/TLECLUB`.
3. Add a persistent volume so your database and uploads survive redeploys:
   - Open your service → **Volumes** (or **Add Volume**), mount path: `/data`.
4. Open your service → **Variables** and add:
   - `NODE_ENV=production`
   - `DATABASE_PATH=/data/luminaries.sqlite`
   - `ADMIN_USERNAME=<your-admin-username>`
   - `ADMIN_PASSWORD=<unique-password-at-least-12-chars>`
5. Railway uses `railway.json` to run `npm run build`, start with `npm start`, and check `/api/health`.
6. Under **Settings → Networking**, click **Generate Domain** to get your public `https://...up.railway.app` URL.
7. Open `/admin` on that URL to sign in with your configured administrator account.

---

## Important notes

- **Node.js 24+ is required** because `server/localDatabase.ts` uses the built-in `node:sqlite` module.
- **Persistent storage:** Keep `DATABASE_PATH` inside your mounted disk/volume (`/var/data/luminaries.sqlite` on Render, `/data/luminaries.sqlite` on Railway). Uploaded images and 3D models are automatically stored beside the database in `website-media/`.
- **HTTPS & cookies:** Production session cookies use `Secure; HttpOnly; SameSite=Lax`, and POST requests check the `Origin` header against the incoming `Host`. Both Render and Railway terminate HTTPS and pass proxy headers, which `app.set('trust proxy', 1)` in `server.ts` already handles.
- **Data backups:** Back up the mounted volume / `luminaries.sqlite` file regularly if the site stores important organizational records.
- **Updating the live site:** Push to `main` on GitHub and Render/Railway will automatically rebuild and redeploy.
