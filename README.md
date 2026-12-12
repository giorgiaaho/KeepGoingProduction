# KeepGoing — Week 7 Prototype

KeepGoing is a one-user, local general-wellness prototype built for Hsin Yu Ho (`Week 7: "It runs. Everything else is faked."`). It helps keep meals and movement aligned with changing goals and existing professional/trainer instructions between appointments—without heavy logging, medical advice, or posture claims.

## Requirements & Local Node Setup

- **Node.js:** `v26.15.0` LTS (macOS ARM64), installed user-locally at `~/.local/node` and added to `~/.zshrc` so fresh terminals find `node` and `npm`.
- **Fallback wrapper:** If a shell does not load `~/.zshrc`, run commands through `./scripts/with-node.sh <command>` (for example, `./scripts/with-node.sh npm run dev`).

## Exact Commands

Run all commands from `/Users/giorgiaho/Desktop/KeepGoing`:

- **Install dependencies (already done):**
  ```bash
  npm install
  ```
- **Start development servers (Vite UI + Express API together):**
  ```bash
  npm run dev
  ```
  - **Open in browser:** `http://127.0.0.1:5173`
  - Vite proxies `/api/*` to Express on `http://127.0.0.1:3001`. Both bind strictly to loopback (`127.0.0.1`), not the public network.
  - **Stop:** Press `Ctrl+C` in the terminal running `npm run dev`.
- **Build production bundles (TypeScript server + Vite client):**
  ```bash
  npm run build
  ```
- **Run the built app locally (single Express server serving `dist/` + `/api`):**
  ```bash
  npm start
  ```
  - **Open in browser:** `http://127.0.0.1:3001`
  - **Stop:** Press `Ctrl+C` in that terminal.
- **Run automated Week 7 smoke checks:**
  ```bash
  npm test
  ```

## Demo Mode vs. Optional Live Gemini

- **Demo mode is the default** and requires **no API key, no internet, and no billing**. All responses in Demo mode come from deterministic templates in `server/src/adapters/demoAdapter.ts` and are labelled `Demo template`.
- **Optional live Gemini (`server/src/adapters/geminiAdapter.ts`):**
  1. **Check eligibility first:** As checked on 10 December 2026, Hong Kong is **not** on Google AI Studio / Gemini Developer API's supported-region list. If your location or account is ineligible, leave Gemini disabled and use Demo mode.
  2. If you have eligible access, copy `.env.example` to `.env`:
     ```bash
     cp .env.example .env
     ```
  3. Edit `.env` locally (never paste your key into chat, browser `VITE_` variables, screenshots, or submission ZIPs):
     ```env
     KEEPGOING_LIVE_GEMINI=true
     GEMINI_API_KEY=your_key_here
     GEMINI_MODEL=gemini-2.5-flash
     ```
  4. When enabled, live mode still stays **off per request** unless you check the opt-in box in **Today -> Meals**, preview the non-personal fields to be sent, and submit. Do not send real health history or identifiable footage on the free tier.

## Local Data Storage & Deletion

- **Location:** `data/keepgoing.json` (server-side, outside public static folders, gitignored).
- **Deletion:** Delete individual reviews, actions, or check-ins from **Dashboard -> Saved Reviews & Actions in Range**, or use the two-step **Reset all local data...** button at the bottom of **Dashboard**.
- **Uploaded photos:** Validated in memory (`JPEG` or `PNG`, max `5 MB`; `HEIC`/`HEIF` rejected with Preview/iPhone conversion instructions) and **discarded immediately** after the request—photo bytes are never persisted.

## Known Limitations

- **Not encrypted production storage:** `data/keepgoing.json` is plain local JSON for one user on `127.0.0.1`. Do not publish this app or expose it on a shared network.
- **Not medical, nutrition, or posture advice:** No calorie/gram/weight inference from images, no exercise progression, and pain/discomfort flags suppress technique guidance before any model call.
- **Experimental movement video is disabled:** The movement-video panel is an explicit Week 7 placeholder with zero upload or analysis.
- **Live Gemini integration is `NOT RUN`:** Kept disabled in this build because Hong Kong is outside the supported AI Studio Developer API region list and no eligible key/billing was configured.
