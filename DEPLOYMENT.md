# Deploying THE LUMINARIES

GitHub Pages only serves static files, so it cannot run this app's Express backend (`server.ts`). Keep your code on GitHub and deploy the full-stack app to **Render** (free tier) with **Supabase** (free permanent Postgres + file storage).

## Permanent free database with Supabase (recommended for Render Free)

Without `DATABASE_URL`, the server uses a local SQLite file (`luminaries.sqlite`). On Render's Free plan, local files reset on every restart/redeploy. Setting `DATABASE_URL` automatically switches the server to **Supabase Postgres**, and setting `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` stores uploaded images and 3D models in a **private** Supabase Storage bucket (`luminaries-media`, auto-created on startup).

### 1. Create your free Supabase project
1. Sign in to [Supabase](https://supabase.com) and click **New Project**.
2. Choose a name, a strong database password (save it!), and the region closest to your Render service. Wait for setup to finish.
3. Click **Connect** (top bar) → **Connection String** → **Session pooler** (port `5432`, URI format).
   - **Important:** Use the **Session pooler** URI (`...pooler.supabase.com:5432/postgres`), **not** the Direct connection URI, because Render Free uses IPv4 and Supabase direct connections are IPv6-only.
   - Replace `[YOUR-PASSWORD]` with your database password.
4. *(Recommended for uploaded images/3D models)* Go to **Project Settings → API** (or **API Keys**) and copy:
   - **Project URL** (`https://<project-ref>.supabase.co`)
   - **service_role** secret key (keep this **private**—server-side only, never use in `VITE_*` variables or client code).
   - *(If you omit these two keys while `DATABASE_URL` is set, uploads are stored in Postgres' `media_assets` table instead of Storage.)*

### 2. Add the variables in Render
In your Render Web Service → **Environment**, add these variables and click **Save Changes** (Render will redeploy automatically):

| Key | Value |
| --- | --- |
| `DATABASE_URL` | Your Supabase **Session pooler** URI |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Your Supabase `service_role` secret key |

Keep your existing `NODE_ENV=production`, `NODE_VERSION=24`, `ADMIN_USERNAME`, and `ADMIN_PASSWORD` variables.

Check the Render **Logs** tab after redeploy—you should see:
`THE LUMINARIES server listening on port ... (Supabase Postgres + Storage).`

The server automatically creates the required tables (`documents`, `auth_credentials`, `auth_sessions`, `system_config`, `media_assets`) and the private `luminaries-media` Storage bucket on first startup.

> **Note on Supabase Free inactivity:** Supabase pauses free projects after 7 days with zero database activity. Visit your site regularly or unpause it from the Supabase dashboard—your data is preserved while paused.

---

## Deploying a fresh service on Render

This repository includes [render.yaml](render.yaml) and [.node-version](.node-version) (Node.js 24).

1. Sign in to [Render](https://render.com) with your GitHub account.
2. Click **New → Blueprint** and select `matusalemraphaelvincente-design/TLECLUB`.
3. Fill in the secret environment variables (`ADMIN_USERNAME`, `ADMIN_PASSWORD`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`).
4. Click **Apply** and verify:
   - Public site: `https://<your-service>.onrender.com/`
   - Health check: `https://<your-service>.onrender.com/api/health` → `{"ok":true}`
   - Admin portal: `https://<your-service>.onrender.com/admin`

---

## Alternative: Railway (with persistent volume)

If you prefer SQLite on a mounted volume instead of Supabase:

1. Sign in to [Railway](https://railway.com) → **New Project → Deploy from GitHub repo** → `matusalemraphaelvincente-design/TLECLUB`.
2. Add a Volume mounted at `/data`.
3. Set `NODE_ENV=production`, `DATABASE_PATH=/data/luminaries.sqlite`, `ADMIN_USERNAME`, and `ADMIN_PASSWORD` (at least 12 characters). Do **not** set `DATABASE_URL`.
4. Under **Settings → Networking**, click **Generate Domain**.

---

## Local development

Local development and `npm run test:security` continue to use local SQLite automatically whenever `DATABASE_URL` is not set in `.env.local`. Never commit `.env.local`, database files (`*.sqlite`), or service keys.
