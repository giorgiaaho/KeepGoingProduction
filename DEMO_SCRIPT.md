# KeepGoing — 3-Minute Demo Script (Week 7)

## Pre-Demo Setup (No Internet / No Key Required)

1. Open Terminal in `/Users/giorgiaho/Desktop/KeepGoing` and run:
   ```bash
   npm run dev
   ```
   *(If `npm` is not on PATH, run `./scripts/with-node.sh npm run dev`.)*
2. Open `http://127.0.0.1:5173` in your browser.
3. Point out the **Demo mode** badge in the top-right header: **no API key or internet connection is required**.

## 3-Minute Walkthrough

### 1. Goal & Versioned Plan (0:00–0:30)
- Point out the initial banner: `Example goal — edit in Plan`.
- Click **Plan**, change the goal to `"Build a consistent strength routine twice a week"`, and click **Save New Goal / Plan Version**.
- Point out **Version 2** in **Dated Goal & Plan History** (older versions stay intact so past reviews are never rewritten).

### 2. Meal Confirmation, Guidance & Editable Next Action (0:30–1:25)
- Click **Today** -> **Meals**.
- Choose **"Mixed takeout box — needs confirmation (Demo scenario)"** and click **Get Demo Meal Guidance**.
- Show the two clarification questions and explain: *"In Demo mode, KeepGoing asks me to confirm uncertain foods and never pretends to analyze photos or infer calories/grams."*
- Enter `Tofu, rice, bok choy` in **Correct or confirm foods** and click **Re-check with confirmed foods**.
- Point out the `Source: Demo template` badge, **What appears to fit your goal**, **What is uncertain or missing**, and the **Same action across all 3 coaching styles** box.
- Edit the **One practical next action** field, click **Helpful**, and click **Save Next Action & Review**.

### 3. Exercise-Plan Pain Gate & Experimental Video Placeholder (1:25–2:05)
- Switch to **Today** -> **Movement**.
- Scroll briefly to show **Movement video — experimental, not implemented in Week 7** with its disabled button (*honest placeholder—nothing is uploaded or analyzed*).
- In **Pain or discomfort check**, select **"New or worsening pain during/after movement"**, type `"Knee twinge on stairs"`, and click **Review Exercise Plan (Demo)**.
- Point out that automated technique coaching is suppressed and the next action is a non-movement **pause & contact a professional** step. Discard or save as preferred.

### 4. Evening Check-In & Motivation Order (2:05–2:30)
- Scroll to **Evening Check-In** on **Today**.
- Select **Planned rest day** (note: rest and pauses are not counted as failed workouts), click motivation **4** (*explicitly recorded before reading tonight's coaching message*), and click **Save Evening Check-In**.
- Show the evening coaching message that appears afterward.

### 5. Dashboard & Coach Tone (2:30–3:00)
- Click **Dashboard**: point out the explicit **7 days** local date range, separate **Meal actions** vs **Movement actions** with explicit denominators (`logged opportunities`), **Not recorded (unknown)** counts, dated motivation list with honest gaps, and **Guidance Usefulness Counts**.
- Click **Coach**: show the saved default (`Balanced`) vs today-only override (`Balanced (today only)` / `Tough coach (today only)` / `Supportive bestie (today only)`) stored with today's local date, and click **Check next-day expiration logic** to show tomorrow reverts to the saved default.
- Close with the honest summary: **What runs live locally** (versioned goals, Demo meal/exercise loop, pain gate, tone framing, check-ins, JSON persistence, 5 MB/HEIC photo validation) vs **what is templated/unimplemented** (Demo template responses, experimental movement video disabled, optional Gemini disabled in HK / no key configured).

## No-Internet / No-Key Fallback

Everything in Steps 1–5 runs 100% offline in Demo mode (`demo_only`). If someone enables `KEEPGOING_LIVE_GEMINI=true` with a missing or invalid key and requests Gemini, the UI shows the server error in plain English with a **Continue in Demo mode** button.
