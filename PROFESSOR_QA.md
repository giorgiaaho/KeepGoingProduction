# KeepGoing — Professor Q&A (Week 7)

## 1. What problem does KeepGoing solve?
Between occasional trainer or clinician appointments, it is hard to stay consistent with meals and movement without burning out on detailed calorie/macro logging. KeepGoing gives low-effort, goal-aligned check-ins, one editable next action, an evening reflection, and a simple dashboard that treats rest and pauses honestly.

## 2. Who is the first user and proposed payer?
- **First user:** Hsin Yu Ho (me), building sustainable strength and wellness habits between professional appointments.
- **Proposed payer / business model:** Direct-to-consumer subscription (conceptual only—no pricing validation, payments, or revenue exists in Week 7).

## 3. What did the agents do and what did I decide?
- **My decisions:** Selected the Week 7 scope, confirmed `hello.txt` preflight, chose Demo-first without billing or live Gemini dependency, verified the running app hands-on, and own final product/scope choices and interview explanations.
- **Builder agent:** Installed user-local Node.js `v26.15.0`, scaffolded React/Vite + Express/TypeScript + `data/keepgoing.json`, implemented Checkpoint 1–3 features, ran `npm test` and `npm run build`, exercised the UI with the browser verifier, and maintained `notes/BUILDER_LOG.md`.
- **Chief of Staff (separate chat):** Owns `PROJECT_LOG.md`, scope/budget review, and cumulative transcript ZIP packaging.

## 4. Why this architecture?
A single TypeScript repository with **React + Vite** in the browser and **Express** on `127.0.0.1` keeps frontend presentation separated from validation, secret handling, AI provider calls, and file storage. Plain CSS and a single server-side JSON file (`data/keepgoing.json`) avoid premature database, auth, or deployment complexity while keeping the Week 7 budget focused on a working end-to-end loop.

## 5. Where does AI actually happen?
Only behind `FeedbackProvider` on the Express server (`server/src/adapters/`). In **Demo mode** (the default), `DemoFeedbackAdapter` generates clearly labelled `Demo template` responses locally without any AI call. When optional live Gemini is configured and explicitly selected, `GeminiFeedbackAdapter` calls `@google/genai` on the server and validates the structured JSON response before showing it to the user for confirmation.

## 6. Why is the key server-side?
Any key placed in browser code or `VITE_` environment variables is shipped to the browser and visible to anyone inspecting network requests or source files. Keeping `GEMINI_API_KEY` in a gitignored server `.env` file ensures only the local Express server can read it, and only after running input caps and the pain gate.

## 7. What is working, templated, experimental, or deferred?
- **Working locally:** Loopback Express + Vite proxy (`npm run dev`), built static serving (`npm start`), dated goal/plan versioning with snapshot preservation, meal photo format/size/HEIC validation (bytes discarded), pain safety gate, coach default + local-date daily override, evening check-ins with pre-feedback motivation rating, 7/14/30-day Dashboard with explicit denominators, per-record deletion, and two-step reset.
- **Templated / Faked:** Meal and exercise-plan feedback in Demo mode (`demoAdapter.ts`), clearly labelled `Demo template`.
- **Experimental / Disabled:** Movement-video posture area (`Today -> Movement`) is an explicit disabled placeholder with zero upload or analysis.
- **Not run / Disabled:** Live Gemini API integration (`NOT RUN`—Hong Kong is outside the supported AI Studio Developer API region list, and no key/billing was configured).
- **Deferred:** Combined health scores, weight/strength charts, multi-user authentication, encrypted DB, deployment, payments, and Week 8's 10-case failure evaluation.

## 8. Where is data stored?
In `data/keepgoing.json` on the local filesystem (outside `public`/static folders and excluded from Git). Writes are serialized and atomic (`tmp` file + rename). It is **not encrypted production health-data storage**, and single-user no-login access is acceptable only because the server binds to `127.0.0.1` localhost.

## 9. What have I tested?
- `npm run build` (TypeScript server + Vite client production bundle).
- `npm test` (`server/tests/smoke.test.ts`): all 5 Week 7 smoke checks passed (Demo loop + restart persistence, meal clarification/Demo photo honesty/HEIC rejection, coach tone preservation + next-day override expiry, pain gate + `not_recorded` unknown status, missing-key Demo fallback).
- Live browser check on `http://127.0.0.1:5173` exercising Plan -> Today (Meals, Movement pain gate, Video placeholder, Evening check-in) -> Dashboard -> Coach, plus personal hands-on testing.

## 10. What remains for Week 8?
Designing and running the structured **10-case evaluation** and failure counting across meal inputs, ambiguity, pain-gate edge cases, tone consistency, and dashboard accuracy—plus deciding whether an eligible non-HK environment or alternative approved setup is needed if live AI testing is required later.
