<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# THE LUMINARIES

This project uses username/password accounts with server-managed sessions and a local SQLite database. It does not require Google sign-in, email verification, Firebase, or a cloud database.

## Run locally

**Prerequisites:** Node.js 24 or newer.

1. Install dependencies:
   `npm install`
2. Copy `.env.example` to `.env.local`; set an administrator username and a unique `ADMIN_PASSWORD` (at least 12 characters).
3. Optionally set `DATABASE_PATH` to choose a SQLite database path. By default, the database is stored in the current user's local application data directory.
4. Run the app with:
   `npm run dev`

The server stores scrypt password hashes, opaque expiring sessions, and application data in SQLite. Session cookies are HttpOnly and SameSite; the browser never receives an authentication token. Members can register with a username and password and still require administrator approval. The administrator can reset member passwords in the Membership workspace.

Server endpoints perform authentication, authorization, input checks, and atomic writes. Keep `ADMIN_USERNAME` and `ADMIN_PASSWORD` private. Do not put secrets in `VITE_*` variables, source files, or chat messages.

The administration portal is available at `/admin` on the same deployment (for local development, open `http://localhost:3000/admin`). It is restricted to the single server-provisioned principal account; account creation is disabled on this portal.

Existing Firebase accounts and Firestore records are not automatically copied. The local SQLite database starts empty except for the administrator account; existing cloud data requires a separate export/import before it will appear locally.
