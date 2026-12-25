# TaskBounty

A task & bounty marketplace that runs inside Pi Browser. All users sign in with Pi. Bounties are paid in Pi; posters lock a 25% deposit that is refunded on completion. Workers earn reputation points by task type and review quality, and multi-worker tasks are auto-assigned to the highest-reputation applicant.

## Features

- **Two task categories**: real-world (map check-in, store visit, photo shooting, POI collection, errand, local delivery) and online (content moderation, UI assets, game level testing, community ops, translation, image/text organizing).
- **Submission modes**: posters choose how workers prove completion — real tasks support location+photo, location+video, photo, video, text; online tasks support screenshot, video, file, text. Workers must satisfy at least one selected mode.
- **Attachments**: posters can attach files to a task; workers attach proof (photos/videos/files) and can capture GPS location; feedback accepts photos/videos/files too. Uploads are stored in `data/uploads/` and served at `/uploads/*` (max 10 MB each).
- **Mandatory Pi sign-in** — every API (except health/config) verifies the Pi access token against `api.minepi.com/v2/me` on the backend.
- **Deposit mechanism** — 25% of the bounty is held when posting, refunded on completion or cancellation.
- **Reputation scoring** — points from task difficulty, on-time submission and reviewer rating; a leaderboard ranks top workers.
- **Auto-expiry** — open tasks past their deadline are automatically cancelled and fully refunded by a 30-second sweep (`POST /api/tasks/expire` triggers it manually).
- **Auto-assignment** — when several workers apply, the task goes to the applicant with the highest reputation.
- **Compliance check** — posted content is screened for length and blocked prohibited terms.
- **Feedback channel** — suggestions, bug reports and complaints for user governance and periodic improvement.
- **Multilingual UI** — English and Chinese; the language is read at Pi sign-in and saved per user, with manual switching.

## Run locally

```sh
npm install
cp .env.example .env   # adjust HTTPS_PROXY for your machine
npm run dev
```

- Frontend: `http://localhost:5173` — this is the Pi Sandbox `development_url`.
- Backend: `http://localhost:3001`

`npm run build` builds the production frontend to `dist/`.

## Deploying on Render (free tier)

The app is a single Node process: it serves the built React frontend, the API, and uploaded files together on one port. `render.yaml` is included, so Render can deploy it directly from a GitHub repository.

```sh
npm install --include=dev
npm run build      # produces dist/
npm start          # serves dist/ + /api + /uploads on $PORT
```

Frontend and API are same-origin: `src/api.js` uses relative `/api` and `/uploads` paths, so no API-base configuration is needed.

Free-tier notes:

- **Ephemeral disk**: Render free web services have no persistent disk. `data/db.json` and `data/uploads/` reset on restart. On startup the server calls `seedIfEmpty()`, which fills an empty dataset with a curated demo (10 tasks, 4 users, 2 feedback entries) so the Task Hall is never blank. Uploaded files are lost on restart — acceptable for a demo.
- **Cold start**: free services sleep after ~15 minutes idle and take ~30–60s to wake. Use a free uptime monitor (e.g. UptimeRobot, a 5-minute HTTP check on `/api/health`) to keep it warm.
- **Health check**: `/api/health`.

Set these in Render's Environment (never commit them):

- `PI_NETWORK_API_KEY` — generate in Pi Developers → app → Settings → API key
- `PI_WALLET_SEED` — the wallet private key you saved at wallet setup (A2U payouts)
- `PI_NETWORK=testnet` (default) or `mainnet`
- `DEMO_MODE` must stay unset/false in production.

## Pi app

- App ID: `6b0678cd2727c8f7a7463ced` (Staging / Testnet)
- Developers: https://developers.minepi.com/devconsole/my-apps/6b0678cd2727c8f7a7463ced
- Sandbox: https://sandbox.minepi.com/mobile-app-ui/app/pi-task-bounty-ya9c

Vite dev server sends the CSP required by Pi Sandbox and never sends `X-Frame-Options`.

## Payments

- **U2A**: posting a task calls `Pi.createPayment` for bounty + 25% deposit. The backend validates the completed payment before creating the task.
- **A2U**: on completion, the bounty is paid to the worker and the deposit refunded to the poster. Cancelling an unpaid task refunds the full bounty + deposit. All payouts are idempotent and recorded in `data/db.json`.
- A2U is implemented directly with `undici` fetch (Pi Platform API) plus a signed Stellar transaction submitted to Pi Horizon, so it works behind a local proxy (`HTTPS_PROXY`). The payment memo is always the Pi payment identifier.
- Pre-flight validation (`POST /api/tasks/validate`) runs before any payment so invalid drafts never trigger a payment. A completed-but-unbound payment can be refunded via `POST /api/payments/refund`.
- Configure the app wallet in Pi Developers and generate `PI_NETWORK_API_KEY` there — never paste secrets into chat or commit them. `PI_WALLET_SEED` is the wallet private key you saved during wallet setup; enter it only in the server's secret manager.
