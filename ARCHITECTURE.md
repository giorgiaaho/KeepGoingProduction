# KeepGoing — Architecture (Week 7)

## Folder Tree

```text
KeepGoing/
├── package.json
├── .env.example
├── .gitignore
├── hello.txt                          # Preflight check file
├── scripts/
│   └── with-node.sh                   # Ensures ~/.local/node/bin is on PATH
├── notes/
│   └── BUILDER_LOG.md                 # Builder timestamps, checks, and handover notes
├── data/
│   └── keepgoing.json                 # Runtime local JSON store (outside static/public)
├── client/                            # React + TypeScript + Vite browser UI
│   ├── index.html
│   ├── tsconfig.json
│   ├── vite.config.ts                 # Dev proxy: /api -> http://127.0.0.1:3001
│   └── src/
│       ├── main.tsx
│       ├── App.tsx                    # Shell, Demo badge, 4 views (Dashboard/Today/Plan/Coach)
│       ├── api.ts                     # Fetch wrapper for /api/*
│       ├── types.ts
│       ├── styles.css                 # Plain CSS
│       └── components/
│           ├── DashboardView.tsx      # 7/14/30d stats, explicit denominators, delete/reset
│           ├── TodayView.tsx          # Meals tab, Movement tab, Video placeholder, Check-in
│           ├── PlanView.tsx           # Dated goal & trainer instruction versions
│           └── CoachView.tsx          # Saved default tone + local-date daily override
└── server/                            # Node.js + TypeScript + Express local server
    ├── tsconfig.json
    ├── tests/
    │   └── smoke.test.ts              # Automated checks for Week 7 Done Criteria 1-5
    └── src/
        ├── index.ts                   # Loopback HTTP server (127.0.0.1:3001) + static dist
        ├── config.ts                  # Loads .env safely on server only
        ├── types.ts                   # Store & structured guidance types
        ├── validation.ts              # Input limits, photo/HEIC checks, pain gate, schema check
        ├── tone.ts                    # Deterministic coaching intros & local-date expiry
        ├── storage.ts                 # Serialized atomic JSON file store (tmp + rename)
        ├── adapters/
        │   ├── types.ts               # FeedbackProvider interface
        │   ├── demoAdapter.ts         # Clearly labelled Demo template provider
        │   └── geminiAdapter.ts       # Optional @google/genai server adapter
        └── routes/
            └── api.ts                 # REST API endpoints under /api/*
```

## Request Data Flow

```mermaid
flowchart LR
    UI["React Form (TodayView.tsx)"] -->|"POST /api/reviews/meal (via Vite /api proxy)"| API["Express Route (server/src/routes/api.ts)"]
    API -->|"Validate text, 5MB JPEG/PNG, pain gate"| VAL["validation.ts"]
    VAL -->|"Default / Demo"| DEMO["DemoFeedbackAdapter (demoAdapter.ts)"]
    VAL -->|"Optional opt-in if key configured"| GEM["GeminiFeedbackAdapter (geminiAdapter.ts)"]
    DEMO --> SCHEMA["validateStructuredGuidance (validation.ts)"]
    GEM --> SCHEMA
    SCHEMA -->|"DraftGuidanceResponse + 3 tone previews"| REVIEW["Browser Confirmation & Edit (TodayView.tsx)"]
    REVIEW -->|"POST /api/reviews/commit"| STORE["JsonFileStore atomic write (storage.ts)"]
    STORE --> FILE["data/keepgoing.json"]
    FILE -->|"GET /api/state"| DASH["DashboardView.tsx"]
```

## Frontend vs. Backend Responsibilities

- **Frontend (`client/`):** Renders the four areas (**Dashboard**, **Today**, **Plan**, **Coach**), displays the **Demo mode** badge, validates file extension/size client-side for immediate HEIC/5 MB feedback, lets the user confirm/correct foods or edit the suggested action before saving, and never holds secrets or writes files directly.
- **Backend (`server/`):** Bound strictly to `127.0.0.1`. Reads `.env` server-side (`server/src/config.ts`), validates every payload (`server/src/validation.ts`), runs the pain gate **before** any model call, wraps provider calls behind `FeedbackProvider` (`server/src/adapters/types.ts`), validates structured guidance JSON, applies deterministic coaching tone framing (`server/src/tone.ts`), and persists confirmed data atomically (`server/src/storage.ts`).

## Key API Routes (`server/src/routes/api.ts`)

- `GET /api/health` — Server mode (`demo_only` vs `live_optional_available`), active model (never the API key), timezone, upload limit, and `dataFile` path.
- `GET /api/state?localDate=YYYY-MM-DD` — Full state, latest goal version, effective tone for the local day, and Demo meal scenarios.
- `POST /api/goal` — Appends a new dated `GoalPlanVersion` without mutating prior versions or saved reviews.
- `POST /api/coach-tone` — Updates `defaultTone` or today's date-stamped `dailyOverride`.
- `POST /api/reviews/meal` — Accepts multipart form (`photo` in memory, discarded immediately after request) or text/Demo scenario; returns unpersisted `DraftGuidanceResponse`.
- `POST /api/reviews/exercise` — Runs pain gate first; returns non-movement follow-up route if pain or uncertainty is flagged, otherwise organizes existing routine/cues.
- `POST /api/reviews/commit` — Persists user-confirmed review (with `goalPlanSnapshot`) and editable `NextActionRecord`.
- `PATCH /api/actions/:id`, `PATCH /api/reviews/:id/helpfulness`, `POST /api/checkins`, `DELETE /api/records/:kind/:id`, `POST /api/demo-samples`, `POST /api/reset`.

## Step-by-Step Trace: One Button Click to Stored Action

1. User clicks **Get Demo Meal Guidance** in [TodayView.tsx](file:///Users/giorgiaho/Desktop/KeepGoing/client/src/components/TodayView.tsx), which calls `requestMealReview()` in [api.ts](file:///Users/giorgiaho/Desktop/KeepGoing/client/src/api.ts).
2. In dev, Vite (`client/vite.config.ts`) forwards `POST /api/reviews/meal` to Express (`127.0.0.1:3001`).
3. [api.ts](file:///Users/giorgiaho/Desktop/KeepGoing/server/src/routes/api.ts) runs `validateUploadedMealPhoto()` and `cleanText()` ([validation.ts](file:///Users/giorgiaho/Desktop/KeepGoing/server/src/validation.ts)), reads the current goal snapshot from [storage.ts](file:///Users/giorgiaho/Desktop/KeepGoing/server/src/storage.ts), resolves today's effective tone ([tone.ts](file:///Users/giorgiaho/Desktop/KeepGoing/server/src/tone.ts)), and calls `DemoFeedbackAdapter.reviewMeal()` ([demoAdapter.ts](file:///Users/giorgiaho/Desktop/KeepGoing/server/src/adapters/demoAdapter.ts)).
4. Express returns `DraftGuidanceResponse` (nothing is written to disk yet). The user can clarify foods, edit the action text, and optionally mark `Helpful` / `Not helpful`.
5. Clicking **Save Next Action & Review** sends `POST /api/reviews/commit` -> `JsonFileStore.update()` queues the mutation, writes a temp file (`keepgoing.json.<pid>.<uuid>.tmp`), and atomically renames it over `data/keepgoing.json`.
6. **Dashboard** reads `/api/state` and computes counts directly from the saved JSON records.

## Secret Handling & Storage Trade-Offs

- **Secrets:** `GEMINI_API_KEY` is read only by `server/src/config.ts` from `.env`, never exposed in `/api/health`, never bundled into Vite (`VITE_*` is unused), and never written to `keepgoing.json` or logs.
- **Why JSON is sufficient now:** Week 7 is a single-user prototype running locally on `127.0.0.1`. Serialized atomic writes prevent concurrent save corruption without database setup overhead.
- **What changes for multiple users:** Authentication/session management, per-user tenant isolation in a real database (such as PostgreSQL/SQLite with migrations), encryption at rest and HTTPS/TLS in transit, rate limiting, and proper cloud secret management.
