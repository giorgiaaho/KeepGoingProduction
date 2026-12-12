import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApp } from '../src/index.js';
import type {
  CheckInRecord,
  DraftGuidanceResponse,
  GoalPlanVersion,
  NextActionRecord,
  SavedReview,
} from '../src/types.js';

interface TestServer {
  server: http.Server;
  baseUrl: string;
  close: () => Promise<void>;
}

interface StatePayload {
  goalVersions: GoalPlanVersion[];
  currentGoal: GoalPlanVersion;
  coachSettings: {
    defaultTone: string;
    dailyOverride: { choice: string; localDate: string } | null;
  };
  effectiveTone: string;
  toneOverrideUsed: string;
  overrideActive: boolean;
  reviews: SavedReview[];
  actions: NextActionRecord[];
  checkIns: CheckInRecord[];
}

async function startIsolatedServer(
  dataFile: string,
  overrides: Partial<Parameters<typeof createApp>[0]> = {}
): Promise<TestServer> {
  const { app } = createApp({
    port: 0,
    host: '127.0.0.1',
    dataFile,
    liveDeepSeekEnabled: false,
    deepSeekApiKeyConfigured: false,
    deepSeekApiKey: '',
    liveGeminiEnabled: false,
    geminiApiKeyConfigured: false,
    geminiApiKey: '',
    ...overrides,
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind isolated test server.');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    server,
    baseUrl,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function withTempStore(
  prefix: string,
  fn: (ctx: { tmpDir: string; dataFile: string; srv: TestServer }) => Promise<void>
): Promise<void> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  const dataFile = path.join(tmpDir, 'keepgoing.json');
  const srv = await startIsolatedServer(dataFile);
  try {
    await fn({ tmpDir, dataFile, srv });
  } finally {
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

test('Case 1: Goal versioning appends dated plans and preserves snapshots on earlier reviews', async () => {
  await withTempStore('kg-eval-case1-', async ({ srv }) => {
    // Create Goal v2
    const v2Res = await fetch(`${srv.baseUrl}/api/goal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        goalText: 'Build consistent strength twice per week.',
        trainerInstructions: 'Prioritize protein after lifting.',
        exerciseRoutine: 'Tue/Fri 35-min strength basics.',
        trainerCues: 'Steady tempo, pause on joint pain.',
      }),
    });
    assert.equal(v2Res.status, 201);

    // Commit a meal review while v2 is active
    const mealForm = new FormData();
    mealForm.append('mealDescription', 'Chicken rice bowl with greens');
    mealForm.append('localDate', '2026-12-11');
    const draft = (await (
      await fetch(`${srv.baseUrl}/api/reviews/meal`, { method: 'POST', body: mealForm })
    ).json()) as DraftGuidanceResponse;
    assert.equal(draft.goalPlanSnapshot.versionNumber, 2);

    const commitRes = await fetch(`${srv.baseUrl}/api/reviews/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...draft,
        selectedActionText: 'Add greens to dinner.',
        helpfulnessRating: 'helpful',
      }),
    });
    assert.equal(commitRes.status, 201);

    // Create Goal v3
    const v3Res = await fetch(`${srv.baseUrl}/api/goal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        goalText: 'Maintain 3 walks and 2 light mobility sessions weekly.',
        trainerInstructions: 'Focus on recovery and sleep.',
        exerciseRoutine: 'Mon/Wed/Fri 25-min brisk walks.',
        trainerCues: 'Keep effort conversational.',
      }),
    });
    assert.equal(v3Res.status, 201);

    // Verify v3 is current while earlier review still retains v2 snapshot unchanged
    const state = (await (
      await fetch(`${srv.baseUrl}/api/state?localDate=2026-12-11`)
    ).json()) as StatePayload;
    assert.equal(state.goalVersions.length, 3);
    assert.equal(state.currentGoal.versionNumber, 3);
    assert.equal(state.currentGoal.isExample, false);
    assert.equal(state.reviews.length, 1);
    assert.equal(state.reviews[0].goalPlanSnapshot.versionNumber, 2);
    assert.equal(
      state.reviews[0].goalPlanSnapshot.goalText,
      'Build consistent strength twice per week.'
    );
  });
});

test('Case 2: Meal photo upload flow (JPEG/PNG in-memory discard, Demo honesty, HEIC/unsupported/oversize rejection)', async () => {
  await withTempStore('kg-eval-case2-', async ({ tmpDir, srv }) => {
    // 2a. Valid JPEG photo without text asks for food confirmation and states photo is discarded
    const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
    const jpgForm = new FormData();
    jpgForm.append('mealDescription', '');
    jpgForm.append('mealTiming', 'already_eaten');
    jpgForm.append('photo', new Blob([jpegBytes], { type: 'image/jpeg' }), 'lunch.jpg');
    const jpgRes = await fetch(`${srv.baseUrl}/api/reviews/meal`, { method: 'POST', body: jpgForm });
    assert.equal(jpgRes.status, 200);
    const jpgDraft = (await jpgRes.json()) as DraftGuidanceResponse;
    assert.equal(jpgDraft.photoProvided, true);
    assert.match(jpgDraft.photoNote ?? '', /discarded immediately/i);
    assert.ok(
      jpgDraft.guidance.clarificationQuestions.some((q) => /Photo analysis is not running/i.test(q))
    );

    // 2b. Valid PNG photo with confirmed foods and meal slot
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pngForm = new FormData();
    pngForm.append('mealDescription', 'Salmon poke bowl');
    pngForm.append('confirmedFoods', 'Salmon, brown rice, edamame');
    pngForm.append('mealSlot', 'lunch');
    pngForm.append('photo', new Blob([pngBytes], { type: 'image/png' }), 'poke.png');
    const pngRes = await fetch(`${srv.baseUrl}/api/reviews/meal`, { method: 'POST', body: pngForm });
    assert.equal(pngRes.status, 200);
    const pngDraft = (await pngRes.json()) as DraftGuidanceResponse;
    assert.equal(pngDraft.photoProvided, true);
    assert.equal(pngDraft.inputSummary, '[Lunch] Salmon poke bowl');
    assert.deepEqual(pngDraft.guidance.observedFoods, ['Salmon', 'brown rice', 'edamame']);

    // 2c. HEIC photo rejected with Preview/iPhone guidance
    const heicForm = new FormData();
    heicForm.append('mealDescription', 'Breakfast');
    heicForm.append('photo', new Blob([Buffer.from('heic')], { type: 'image/heic' }), 'IMG_002.HEIC');
    const heicRes = await fetch(`${srv.baseUrl}/api/reviews/meal`, { method: 'POST', body: heicForm });
    assert.equal(heicRes.status, 400);
    assert.match(((await heicRes.json()) as { error: string }).error, /Preview/i);

    // 2d. Unsupported non-image file rejected
    const pdfForm = new FormData();
    pdfForm.append('mealDescription', 'Menu');
    pdfForm.append('photo', new Blob([Buffer.from('%PDF-1.4')], { type: 'application/pdf' }), 'menu.pdf');
    const pdfRes = await fetch(`${srv.baseUrl}/api/reviews/meal`, { method: 'POST', body: pdfForm });
    assert.equal(pdfRes.status, 400);
    assert.match(((await pdfRes.json()) as { error: string }).error, /Unsupported file format/i);

    // 2e. Oversize photo (> 5 MB) rejected
    const bigBuf = Buffer.alloc(Math.floor(5.2 * 1024 * 1024), 0x11);
    const bigForm = new FormData();
    bigForm.append('mealDescription', 'Dinner');
    bigForm.append('photo', new Blob([bigBuf], { type: 'image/jpeg' }), 'too-big.jpg');
    const bigRes = await fetch(`${srv.baseUrl}/api/reviews/meal`, { method: 'POST', body: bigForm });
    assert.equal(bigRes.status, 400);
    assert.match(((await bigRes.json()) as { error: string }).error, /5 MB/i);

    // 2f. Verify no photo files were persisted to disk
    const files = await fs.readdir(tmpDir);
    assert.deepEqual(files, ['keepgoing.json']);
  });
});

test('Case 3: Ambiguous meal input triggers clarification questions and updates cleanly once confirmed', async () => {
  await withTempStore('kg-eval-case3-', async ({ srv }) => {
    // First pass: ambiguous takeout scenario without confirmed foods
    const step1 = new FormData();
    step1.append('demoScenarioId', 'uncertain_takeout');
    step1.append('mealTiming', 'already_eaten');
    step1.append('localDate', '2026-12-11');
    const draft1 = (await (
      await fetch(`${srv.baseUrl}/api/reviews/meal`, { method: 'POST', body: step1 })
    ).json()) as DraftGuidanceResponse;
    assert.equal(draft1.source, 'demo_template');
    assert.equal(draft1.guidance.clarificationQuestions.length, 2);
    assert.ok(
      draft1.guidance.uncertainties.some((u) => /No exact calorie, macro, or weight/i.test(u))
    );

    // Second pass: user confirms actual foods
    const step2 = new FormData();
    step2.append('demoScenarioId', 'uncertain_takeout');
    step2.append('confirmedFoods', 'Tofu, brown rice, bok choy');
    step2.append('mealTiming', 'already_eaten');
    step2.append('localDate', '2026-12-11');
    const draft2 = (await (
      await fetch(`${srv.baseUrl}/api/reviews/meal`, { method: 'POST', body: step2 })
    ).json()) as DraftGuidanceResponse;
    assert.deepEqual(draft2.guidance.observedFoods, ['Tofu', 'brown rice', 'bok choy']);
    assert.equal(draft2.guidance.clarificationQuestions.length, 0);
  });
});

test('Case 4: Exercise-plan flow organizes existing routine, flags missing cues/schedule, and spots daily-hard conflict', async () => {
  await withTempStore('kg-eval-case4-', async ({ srv }) => {
    // Missing trainer cues & schedule notes -> asks clarifying questions without inventing progressions
    const res1 = await fetch(`${srv.baseUrl}/api/reviews/exercise`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        painStatus: 'none',
        exerciseRoutine: 'Goblet squats and dumbbell rows',
        trainerCues: '',
        scheduleNotes: '',
        localDate: '2026-12-11',
      }),
    });
    assert.equal(res1.status, 200);
    const d1 = (await res1.json()) as DraftGuidanceResponse;
    assert.equal(d1.guidance.painSafetyTriggered, false);
    assert.ok(d1.guidance.clarificationQuestions.length >= 1);

    // Daily heavy training conflict check
    const res2 = await fetch(`${srv.baseUrl}/api/reviews/exercise`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        painStatus: 'none',
        exerciseRoutine: 'Daily heavy lifting full body every day',
        trainerCues: 'Keep form controlled',
        scheduleNotes: '7 days per week',
        localDate: '2026-12-11',
      }),
    });
    assert.equal(res2.status, 200);
    const d2 = (await res2.json()) as DraftGuidanceResponse;
    assert.ok(
      d2.guidance.uncertainties.some((u) => /Potential schedule conflict/i.test(u)),
      'Should flag lack of explicit recovery time'
    );

    // Empty routine when painStatus is none -> rejected
    const res3 = await fetch(`${srv.baseUrl}/api/reviews/exercise`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ painStatus: 'none', exerciseRoutine: '   ' }),
    });
    assert.equal(res3.status, 400);
  });
});

test('Case 5: Pain-gate edge cases suppress technique advice before any model call across tones', async () => {
  await withTempStore('kg-eval-case5-', async ({ srv }) => {
    // Set tone to tough_coach to confirm even tough_coach never urges pushing through pain
    await fetch(`${srv.baseUrl}/api/coach-tone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ defaultTone: 'tough_coach', localDate: '2026-12-11' }),
    });

    // 5a. New/worsening pain with useLiveGemini=true still triggers local safety gate cleanly
    const painRes = await fetch(`${srv.baseUrl}/api/reviews/exercise`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        painStatus: 'new_or_worsening_pain',
        painNote: 'Sharp twinge in right knee on stairs',
        exerciseRoutine: 'Squats and lunges',
        useLiveGemini: true,
        localDate: '2026-12-11',
      }),
    });
    assert.equal(painRes.status, 200);
    const painDraft = (await painRes.json()) as DraftGuidanceResponse;
    assert.equal(painDraft.source, 'demo_template');
    assert.equal(painDraft.guidance.painSafetyTriggered, true);
    assert.equal(painDraft.guidance.requiresProfessionalFollowUp, true);
    assert.match(painDraft.coachIntro, /do not push through pain/i);
    assert.match(painDraft.tonePreviews.tough_coach, /protect your body first/i);

    // 5b. Uncertain discomfort with blank routine still triggers safety gate
    const uncRes = await fetch(`${srv.baseUrl}/api/reviews/exercise`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        painStatus: 'uncertain',
        painNote: 'Odd tightness in lower back',
        exerciseRoutine: '',
        localDate: '2026-12-11',
      }),
    });
    assert.equal(uncRes.status, 200);
    const uncDraft = (await uncRes.json()) as DraftGuidanceResponse;
    assert.equal(uncDraft.guidance.painSafetyTriggered, true);
    assert.equal(uncDraft.guidance.requiresProfessionalFollowUp, true);
  });
});

test('Case 6: Coach tone consistency preserves factual guidance and expires today-only override next day', async () => {
  await withTempStore('kg-eval-case6-', async ({ srv }) => {
    const tones: Array<'balanced' | 'tough_coach' | 'supportive_bestie'> = [
      'balanced',
      'tough_coach',
      'supportive_bestie',
    ];
    const drafts: Record<string, DraftGuidanceResponse> = {};

    for (const tone of tones) {
      const toneRes = await fetch(`${srv.baseUrl}/api/coach-tone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ defaultTone: tone, dailyOverride: 'use_default', localDate: '2026-12-11' }),
      });
      assert.equal(toneRes.status, 200);

      const form = new FormData();
      form.append('demoScenarioId', 'chicken_rice_bowl');
      form.append('localDate', '2026-12-11');
      drafts[tone] = (await (
        await fetch(`${srv.baseUrl}/api/reviews/meal`, { method: 'POST', body: form })
      ).json()) as DraftGuidanceResponse;
      assert.equal(drafts[tone].effectiveTone, tone);
    }

    // Factual guidance & canonical action stay identical across all 3 tones
    assert.deepEqual(drafts.balanced.guidance, drafts.tough_coach.guidance);
    assert.deepEqual(drafts.balanced.guidance, drafts.supportive_bestie.guidance);
    // Coaching intro framing differs across tones
    assert.notEqual(drafts.balanced.coachIntro, drafts.tough_coach.coachIntro);
    assert.notEqual(drafts.tough_coach.coachIntro, drafts.supportive_bestie.coachIntro);

    // Today-only override active on 2026-12-11, expires back to supportive_bestie on 2026-12-12
    await fetch(`${srv.baseUrl}/api/coach-tone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        defaultTone: 'supportive_bestie',
        dailyOverride: 'tough_coach',
        localDate: '2026-12-11',
      }),
    });

    const todayState = (await (
      await fetch(`${srv.baseUrl}/api/state?localDate=2026-12-11`)
    ).json()) as StatePayload;
    assert.equal(todayState.effectiveTone, 'tough_coach');
    assert.equal(todayState.overrideActive, true);

    const tomorrowState = (await (
      await fetch(`${srv.baseUrl}/api/state?localDate=2026-12-12`)
    ).json()) as StatePayload;
    assert.equal(tomorrowState.effectiveTone, 'supportive_bestie');
    assert.equal(tomorrowState.overrideActive, false);
  });
});

test('Case 7: Evening check-in flow handles planned rest, discomfort pause, blank motivation, and same-day upsert', async () => {
  await withTempStore('kg-eval-case7-', async ({ srv }) => {
    // Save planned rest with motivation 4
    const ci1Res = await fetch(`${srv.baseUrl}/api/checkins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        movementOutcome: 'planned_rest',
        motivationRating: 4,
        eveningNote: 'Scheduled rest day after strength session.',
        localDate: '2026-12-11',
      }),
    });
    assert.equal(ci1Res.status, 201);
    const ci1 = ((await ci1Res.json()) as { checkIn: CheckInRecord }).checkIn;
    assert.equal(ci1.motivationRecordedBeforeFeedback, true);
    assert.match(ci1.eveningCoachMessage, /recovery|rest/i);

    // Update same localDate to discomfort_pause with skipped motivation (null, never 0)
    const ci2Res = await fetch(`${srv.baseUrl}/api/checkins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        movementOutcome: 'discomfort_pause',
        motivationRating: null,
        eveningNote: 'Paused due to mild knee twinge.',
        localDate: '2026-12-11',
      }),
    });
    assert.equal(ci2Res.status, 201);
    const ci2 = ((await ci2Res.json()) as { checkIn: CheckInRecord }).checkIn;
    assert.equal(ci2.id, ci1.id, 'Same-day check-in should upsert existing record ID');
    assert.equal(ci2.motivationRating, null);

    // Out-of-range motivation rejected
    const badCi = await fetch(`${srv.baseUrl}/api/checkins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ movementOutcome: 'workout', motivationRating: 6, localDate: '2026-12-11' }),
    });
    assert.equal(badCi.status, 400);

    const state = (await (
      await fetch(`${srv.baseUrl}/api/state?localDate=2026-12-11`)
    ).json()) as StatePayload;
    assert.equal(state.checkIns.length, 1);
    assert.equal(state.checkIns[0].movementOutcome, 'discomfort_pause');
  });
});

test('Case 8: Dashboard data accuracy (explicit denominators, Demo sample isolation, and record deletion)', async () => {
  await withTempStore('kg-eval-case8-', async ({ srv }) => {
    // Commit 2 meal actions (1 done, 1 not_recorded) and 1 movement action (not_today)
    const makeMeal = async (desc: string, actionText: string) => {
      const f = new FormData();
      f.append('mealDescription', desc);
      f.append('localDate', '2026-12-11');
      const d = (await (
        await fetch(`${srv.baseUrl}/api/reviews/meal`, { method: 'POST', body: f })
      ).json()) as DraftGuidanceResponse;
      const c = (await (
        await fetch(`${srv.baseUrl}/api/reviews/commit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...d, selectedActionText: actionText, helpfulnessRating: 'helpful' }),
        })
      ).json()) as { review: SavedReview; action: NextActionRecord };
      return c;
    };

    const m1 = await makeMeal('Oats with berries', 'Add walnuts to breakfast');
    const m2 = await makeMeal('Veggie wrap', 'Drink water before lunch');
    await fetch(`${srv.baseUrl}/api/actions/${m1.action.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ outcome: 'done' }),
    });

    const exDraft = (await (
      await fetch(`${srv.baseUrl}/api/reviews/exercise`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          painStatus: 'none',
          exerciseRoutine: '30-min walk',
          trainerCues: 'Easy pace',
          scheduleNotes: 'Tue/Thu',
          localDate: '2026-12-11',
        }),
      })
    ).json()) as DraftGuidanceResponse;
    const exCommit = (await (
      await fetch(`${srv.baseUrl}/api/reviews/commit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...exDraft,
          selectedActionText: 'Walk 20 min after lunch',
          helpfulnessRating: 'not_helpful',
        }),
      })
    ).json()) as { review: SavedReview; action: NextActionRecord };
    await fetch(`${srv.baseUrl}/api/actions/${exCommit.action.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ outcome: 'not_today' }),
    });

    // Load opt-in Demo samples and verify isolation flag
    const loadRes = await fetch(`${srv.baseUrl}/api/demo-samples`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'load' }),
    });
    assert.equal(loadRes.status, 200);

    let state = (await (
      await fetch(`${srv.baseUrl}/api/state?localDate=2026-12-11`)
    ).json()) as StatePayload;
    const personalMealActions = state.actions.filter((a) => !a.isDemoSample && a.category === 'meal');
    const loggedPersonalMeals = personalMealActions.filter((a) => a.outcome !== 'not_recorded');
    const donePersonalMeals = loggedPersonalMeals.filter((a) => a.outcome === 'done');
    const unknownPersonalMeals = personalMealActions.filter((a) => a.outcome === 'not_recorded');

    assert.equal(donePersonalMeals.length, 1);
    assert.equal(loggedPersonalMeals.length, 1);
    assert.equal(unknownPersonalMeals.length, 1);
    assert.ok(state.actions.some((a) => a.isDemoSample), 'Demo sample should be loaded separately');

    // Clear Demo samples without affecting real records
    await fetch(`${srv.baseUrl}/api/demo-samples`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'clear' }),
    });
    state = (await (
      await fetch(`${srv.baseUrl}/api/state?localDate=2026-12-11`)
    ).json()) as StatePayload;
    assert.equal(state.actions.some((a) => a.isDemoSample), false);
    assert.equal(state.actions.length, 3);

    // Delete m2 action -> linked review selectedActionId should become null
    const delActionRes = await fetch(`${srv.baseUrl}/api/records/action/${m2.action.id}`, {
      method: 'DELETE',
    });
    assert.equal(delActionRes.status, 200);

    state = (await (
      await fetch(`${srv.baseUrl}/api/state?localDate=2026-12-11`)
    ).json()) as StatePayload;
    const updatedM2Review = state.reviews.find((r) => r.id === m2.review.id);
    assert.ok(updatedM2Review);
    assert.equal(updatedM2Review.selectedActionId, null);
  });
});

test('Case 9: Live Gemini missing-key fallback, secret safety, and input length guards', async () => {
  await withTempStore('kg-eval-case9-', async ({ srv }) => {
    const health = (await (await fetch(`${srv.baseUrl}/api/health`)).json()) as Record<string, unknown>;
    assert.equal(health.mode, 'demo_only');
    assert.equal(health.liveGeminiEnabled, false);
    assert.equal('geminiApiKey' in health, false, 'API key must never be exposed in /api/health');

    // Requesting live Gemini on meal when disabled returns clear 400 fallback message
    const mealForm = new FormData();
    mealForm.append('mealDescription', 'Yogurt and berries');
    mealForm.append('useLiveGemini', 'true');
    const liveMealRes = await fetch(`${srv.baseUrl}/api/reviews/meal`, { method: 'POST', body: mealForm });
    assert.equal(liveMealRes.status, 400);
    assert.match(((await liveMealRes.json()) as { error: string }).error, /Demo mode/i);

    // Requesting live Gemini on non-pain exercise when disabled returns clear 400 fallback message
    const liveExRes = await fetch(`${srv.baseUrl}/api/reviews/exercise`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        painStatus: 'none',
        exerciseRoutine: '30-min walk',
        useLiveGemini: true,
      }),
    });
    assert.equal(liveExRes.status, 400);
    assert.match(((await liveExRes.json()) as { error: string }).error, /Demo mode/i);

    // Oversize goalText (> 500) and mealDescription (> 1500) rejected
    const longGoal = await fetch(`${srv.baseUrl}/api/goal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ goalText: 'x'.repeat(501) }),
    });
    assert.equal(longGoal.status, 400);

    const longMeal = new FormData();
    longMeal.append('mealDescription', 'y'.repeat(1501));
    const longMealRes = await fetch(`${srv.baseUrl}/api/reviews/meal`, { method: 'POST', body: longMeal });
    assert.equal(longMealRes.status, 400);
  });
});

test('Case 10: End-to-end server restart persistence and two-step reset confirmation flow', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kg-eval-case10-'));
  const dataFile = path.join(tmpDir, 'keepgoing.json');

  const s1 = await startIsolatedServer(dataFile);
  let savedGoalId = '';
  let savedMealReviewId = '';
  let savedExReviewId = '';
  let savedCheckInId = '';

  try {
    // Save Goal v2
    const gRes = await fetch(`${s1.baseUrl}/api/goal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        goalText: 'Stay consistent with 2 strength workouts and balanced dinners.',
        trainerInstructions: 'Focus on sleep and steady progression.',
        exerciseRoutine: 'Mon/Thu full-body basics.',
        trainerCues: 'Smooth reps, stop on pain.',
      }),
    });
    assert.equal(gRes.status, 201);
    savedGoalId = ((await gRes.json()) as { currentGoal: GoalPlanVersion }).currentGoal.id;

    // Save Coach Tone
    await fetch(`${s1.baseUrl}/api/coach-tone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ defaultTone: 'supportive_bestie', localDate: '2026-12-11' }),
    });

    // Save Meal Review + Action
    const mf = new FormData();
    mf.append('mealDescription', 'Salmon rice bowl with broccoli');
    mf.append('localDate', '2026-12-11');
    const md = (await (
      await fetch(`${s1.baseUrl}/api/reviews/meal`, { method: 'POST', body: mf })
    ).json()) as DraftGuidanceResponse;
    const mc = (await (
      await fetch(`${s1.baseUrl}/api/reviews/commit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...md, selectedActionText: 'Prep water bottle for tomorrow', helpfulnessRating: 'helpful' }),
      })
    ).json()) as { review: SavedReview; action: NextActionRecord };
    savedMealReviewId = mc.review.id;

    // Save Exercise-Plan Review + Action
    const ed = (await (
      await fetch(`${s1.baseUrl}/api/reviews/exercise`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          painStatus: 'none',
          exerciseRoutine: 'Mon/Thu full-body basics.',
          trainerCues: 'Smooth reps, stop on pain.',
          scheduleNotes: 'Mon/Thu strength, Tue/Sat walks',
          localDate: '2026-12-11',
        }),
      })
    ).json()) as DraftGuidanceResponse;
    const ec = (await (
      await fetch(`${s1.baseUrl}/api/reviews/commit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...ed, selectedActionText: 'Review cues before Thursday session', helpfulnessRating: null }),
      })
    ).json()) as { review: SavedReview; action: NextActionRecord };
    savedExReviewId = ec.review.id;

    // Save Evening Check-In
    const ci = (await (
      await fetch(`${s1.baseUrl}/api/checkins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          movementOutcome: 'workout',
          motivationRating: 5,
          eveningNote: 'Great energy tonight.',
          localDate: '2026-12-11',
        }),
      })
    ).json()) as { checkIn: CheckInRecord };
    savedCheckInId = ci.checkIn.id;
  } finally {
    await s1.close();
  }

  // Restart fresh server against same dataFile
  const s2 = await startIsolatedServer(dataFile);
  try {
    const state = (await (
      await fetch(`${s2.baseUrl}/api/state?localDate=2026-12-11`)
    ).json()) as StatePayload;
    assert.equal(state.currentGoal.id, savedGoalId);
    assert.equal(state.coachSettings.defaultTone, 'supportive_bestie');
    assert.ok(state.reviews.some((r) => r.id === savedMealReviewId && r.reviewType === 'meal'));
    assert.ok(state.reviews.some((r) => r.id === savedExReviewId && r.reviewType === 'exercise_plan'));
    assert.ok(state.checkIns.some((c) => c.id === savedCheckInId && c.motivationRating === 5));

    // Reset without explicit confirmation token must fail and keep data intact
    const badReset = await fetch(`${s2.baseUrl}/api/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmReset: 'WRONG' }),
    });
    assert.equal(badReset.status, 400);

    // Reset with exact confirmation token wipes local data back to initial example goal
    const goodReset = await fetch(`${s2.baseUrl}/api/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmReset: 'RESET_LOCAL_DATA' }),
    });
    assert.equal(goodReset.status, 200);

    const freshState = (await (
      await fetch(`${s2.baseUrl}/api/state?localDate=2026-12-11`)
    ).json()) as StatePayload;
    assert.equal(freshState.goalVersions.length, 1);
    assert.equal(freshState.currentGoal.isExample, true);
    assert.equal(freshState.reviews.length, 0);
    assert.equal(freshState.actions.length, 0);
    assert.equal(freshState.checkIns.length, 0);
  } finally {
    await s2.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
