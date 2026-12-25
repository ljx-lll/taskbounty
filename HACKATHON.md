# Pi Next Hackathon — Submission Checklist

Prize pool 200,000 USDT. Deadline: **Tue Jan 5, 2027, 11:59 PM PST (Wed Jan 6, 07:59 UTC)**.
Register and submit through the **Developer Web Console** → Hackathon tab (https://developers.minepi.com).
Every team member must register. Only one member submits. Up to 3 apps per team.

## Official requirements

- Submit through Developer Web Console (Hackathon tab)
- App must follow Mainnet Listing Guidelines, integrate Pi Authentication and Pi payments
- Each app needs: English name, accurate English description, logo (Pi trademark-compliant), preview images, **PiNet integration**, **privacy policy**, team member list
- A **demo video ≤ 3 minutes**, public (YouTube or similar), covering: what the app does, feature walkthrough, target users, problem solved, and how Pi is integrated (sign-in/payments)
- Optional midpoint submission (details emailed to registrants)

## Status

| Item | Status | Notes |
|------|--------|-------|
| Pi account + KYC | Done | |
| App registered in Developer Console | Done | Testnet app ID `6b0678cd2727c8f7a7463ced`, name "TaskBounty" |
| Register for Pi Next (all members) | **You do** | Hackathon tab in Developer Console |
| English name + description | Done | Set on the app; can refine in listing |
| Pi Authentication | Done | Integrated and tested in Sandbox |
| Pi Payments (U2A + A2U) | Done | Full on-chain verified on Testnet |
| Privacy policy | Done | Page at `/privacy`; link on login screen. Set public URL in Console when deployed |
| Deploy to public HTTPS URL | **You do** | Required — Sandbox/localhost not acceptable for judging |
| PiNet integration | **Blocked on deployment** | After domain verification, Console provisions `https://<slug>.pinet.com`; app already shares links from `pi_url` |
| App logo | **To do** | Generate 1024×1024 PNG/JPG; set via Developer Console (listing) |
| Preview images / screenshots | Done (desktop) | 8 images in `assets/previews/`; replace with phone screenshots from Pi Browser if possible |
| Demo video (≤3 min) | **To do** | Script below |
| Re-enter Pi secrets | **You do** | `PI_NETWORK_API_KEY` + `PI_WALLET_SEED` were cleared from `.env`; regenerate/restore before payment testing |

## Why deployment is unavoidable

Judges need a working demo link. A Pi app is a web app in Pi Browser; it must be served from a public HTTPS URL. Pi does not host hand-written code. Any Node host works (Railway/Render/VPS) — the project is a single process (`npm run build && npm start`) serving frontend + API + uploads on one port.

## Demo video script (~3 min)

1. **0:00–0:20** Hook: "A task & bounty marketplace for Pioneers. Post a task, pay in Pi, workers complete it, deposit auto-refunds."
2. **0:20–0:45** Sign in with Pi — show Pi wallet approval, then the app reads language automatically (zh/en).
3. **0:45–1:30** Post a task: choose real-world (map check-in / store visit / photo / POI / errand / delivery) or online (moderation / UI / game test / community / translation / image-text); pick submission modes (location+photo, screenshot, video, file...); set bounty; see 25% deposit.
4. **1:30–2:10** Payment: Pi.createPayment for bounty+deposit; show on-chain confirmation (Pi Blockexplorer Testnet).
5. **2:10–2:40** Worker side: reputation-based auto-assignment to the highest scorer; submit proof (location + photo/video/file).
6. **2:40–3:00** Complete: poster accepts, worker paid in Pi, deposit refunded; show leaderboard, feedback, expired-task auto-cancel.

## Preview images

`assets/previews/` contains eight captured screens (login, task hall in zh/en, post-task form, task detail with applicants, leaderboard, feedback). They were taken in a local **demo mode** (`DEMO_MODE=true` plus a dev-only "Demo preview" button) because Pi sign-in needs Pi Browser. The demo mode is off by default and the button is stripped from production builds. For the submission, real phone screenshots from Pi Browser are preferable if you can capture them.

## Notes

- Testnet apps cannot be listed in the Ecosystem directory, but that is fine for the hackathon — judging is on utility/completeness/innovation aligned with Mainnet guidelines.
- A2U payouts on Mainnet require an Outgoing Wallet approval; not needed for a Testnet hackathon demo.
