import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApp } from '../src/index.js';
import { resolveEffectiveTone } from '../src/tone.js';

async function startTestServer(overrides: Parameters<typeof createApp>[0] = {}) {
  const { app, config, store } = createApp({ port: 0, host: '127.0.0.1', ...overrides });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind test server');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return { server, baseUrl, config, store };
}

test('Smoke 1: Clean start without key completes Demo review -> editable action -> check-in -> dashboard and survives restart', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'keepgoing-smoke1-'));
  const dataFile = path.join(tmpDir, 'keepgoing.json');

  const s1 = await startTestServer({
    dataFile,
    liveDeepSeekEnabled: false,
    deepSeekApiKeyConfigured: false,
    deepSeekApiKey: '',
    liveGeminiEnabled: false,
    geminiApiKeyConfigured: false,
    geminiApiKey: '',
  });

  try {
    const healthRes = await fetch(`${s1.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { mode: string; liveGeminiEnabled: boolean };
    assert.equal(health.mode, 'demo_only');
    assert.equal(health.liveGeminiEnabled, false);

    // Save user goal (v2)
    const goalRes = await fetch(`${s1.baseUrl}/api/goal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        goalText: 'Build steady upper-body strength with 2 weekly sessions.',
        trainerInstructions: 'Keep warm-ups light.',
        exerciseRoutine: 'Tue/Fri 30-min push/pull.',
        trainerCues: 'Stop if shoulder pinches.',
      }),
    });
    assert.equal(goalRes.status, 201);

    // Request Demo meal guidance
    const form = new FormData();
    form.append('mealDescription', 'Chicken rice bowl with greens');
    form.append('mealTiming', 'already_eaten');
    form.append('useLiveGemini', 'false');
    form.append('localDate', '2026-12-10');
    const draftRes = await fetch(`${s1.baseUrl}/api/reviews/meal`, {
      method: 'POST',
      body: form,
    });
    assert.equal(draftRes.status, 200);
    const draft = (await draftRes.json()) as {
      source: string;
      goalPlanSnapshot: { versionNumber: number };
      guidance: { suggestedNextAction: string };
      localDate: string;
      effectiveTone: string;
      toneOverrideUsed: string;
      coachIntro: string;
      inputSummary: string;
      reviewType: string;
    };
    assert.equal(draft.source, 'demo_template');
    assert.equal(draft.goalPlanSnapshot.versionNumber, 2);

    // Edit action & commit review
    const commitRes = await fetch(`${s1.baseUrl}/api/reviews/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...draft,
        selectedActionText: 'Drink water and add greens at dinner.',
        helpfulnessRating: 'helpful',
      }),
    });
    assert.equal(commitRes.status, 201);

    // Evening check-in
    const ciRes = await fetch(`${s1.baseUrl}/api/checkins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        movementOutcome: 'workout',
        motivationRating: 4,
        eveningNote: 'Felt steady.',
        localDate: '2026-12-10',
      }),
    });
    assert.equal(ciRes.status, 201);
  } finally {
    await new Promise<void>((resolve) => s1.server.close(() => resolve()));
  }

  // Simulate server restart reading the same JSON file
  const s2 = await startTestServer({ dataFile });
  try {
    const stateRes = await fetch(`${s2.baseUrl}/api/state?localDate=2026-12-10`);
    assert.equal(stateRes.status, 200);
    const state = (await stateRes.json()) as {
      currentGoal: { versionNumber: number; isExample: boolean };
      reviews: Array<{ helpfulnessRating: string; source: string }>;
      actions: Array<{ text: string; category: string }>;
      checkIns: Array<{ movementOutcome: string; motivationRating: number }>;
    };
    assert.equal(state.currentGoal.versionNumber, 2);
    assert.equal(state.currentGoal.isExample, false);
    assert.equal(state.reviews.length, 1);
    assert.equal(state.reviews[0].source, 'demo_template');
    assert.equal(state.reviews[0].helpfulnessRating, 'helpful');
    assert.equal(state.actions[0].text, 'Drink water and add greens at dinner.');
    assert.equal(state.actions[0].category, 'meal');
    assert.equal(state.checkIns[0].movementOutcome, 'workout');
    assert.equal(state.checkIns[0].motivationRating, 4);
  } finally {
    await new Promise<void>((resolve) => s2.server.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Smoke 2: Uncertain meal clarification & Demo photo never pretends automatic recognition; HEIC rejected cleanly', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'keepgoing-smoke2-'));
  const dataFile = path.join(tmpDir, 'keepgoing.json');
  const s = await startTestServer({ dataFile });

  try {
    // Photo in Demo mode without confirmed foods asks user to confirm and states photo analysis is not running
    const form = new FormData();
    form.append('mealDescription', '');
    form.append('mealTiming', 'already_eaten');
    form.append('photo', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }), 'meal.jpg');
    const photoRes = await fetch(`${s.baseUrl}/api/reviews/meal`, { method: 'POST', body: form });
    assert.equal(photoRes.status, 200);
    const photoDraft = (await photoRes.json()) as {
      guidance: { clarificationQuestions: string[]; uncertainties: string[] };
    };
    assert.ok(
      photoDraft.guidance.clarificationQuestions.some((q) =>
        q.includes('Photo analysis is not running in Demo mode')
      )
    );

    // Confirm foods manually + optional mealSlot
    const confirmedForm = new FormData();
    confirmedForm.append('mealDescription', 'Takeout box');
    confirmedForm.append('confirmedFoods', 'Tofu, brown rice, bok choy');
    confirmedForm.append('mealTiming', 'already_eaten');
    confirmedForm.append('mealSlot', 'tea_time');
    const confirmedRes = await fetch(`${s.baseUrl}/api/reviews/meal`, {
      method: 'POST',
      body: confirmedForm,
    });
    assert.equal(confirmedRes.status, 200);
    const confirmedDraft = (await confirmedRes.json()) as {
      inputSummary: string;
      guidance: { observedFoods: string[] };
    };
    assert.deepEqual(confirmedDraft.guidance.observedFoods, ['Tofu', 'brown rice', 'bok choy']);
    assert.ok(confirmedDraft.inputSummary.startsWith('[Tea time]'));

    // HEIC file rejected with macOS/iPhone conversion guidance
    const heicForm = new FormData();
    heicForm.append('mealDescription', 'Lunch');
    heicForm.append('photo', new Blob([Buffer.from('fakeheic')], { type: 'image/heic' }), 'IMG_001.HEIC');
    const heicRes = await fetch(`${s.baseUrl}/api/reviews/meal`, { method: 'POST', body: heicForm });
    assert.equal(heicRes.status, 400);
    const heicErr = (await heicRes.json()) as { error: string };
    assert.ok(heicErr.error.includes('Preview'));
  } finally {
    await new Promise<void>((resolve) => s.server.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Smoke 3: Coach tone preserves factual feedback/action and daily override expires on next local day', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'keepgoing-smoke3-'));
  const dataFile = path.join(tmpDir, 'keepgoing.json');
  const s = await startTestServer({ dataFile });

  try {
    // Set default = supportive_bestie and aligned today override = tough_coach for 2026-12-10
    await fetch(`${s.baseUrl}/api/coach-tone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        defaultTone: 'supportive_bestie',
        dailyOverride: 'tough_coach',
        localDate: '2026-12-10',
      }),
    });

    const todayForm = new FormData();
    todayForm.append('demoScenarioId', 'chicken_rice_bowl');
    todayForm.append('localDate', '2026-12-10');
    const todayDraft = (await (
      await fetch(`${s.baseUrl}/api/reviews/meal`, { method: 'POST', body: todayForm })
    ).json()) as {
      effectiveTone: string;
      guidance: { suggestedNextAction: string; fitsGoal: string[]; uncertainties: string[] };
    };
    assert.equal(todayDraft.effectiveTone, 'tough_coach');

    // Controlled date check: next local day 2026-12-11 expires override back to supportive_bestie
    const nextDayForm = new FormData();
    nextDayForm.append('demoScenarioId', 'chicken_rice_bowl');
    nextDayForm.append('localDate', '2026-12-11');
    const nextDayDraft = (await (
      await fetch(`${s.baseUrl}/api/reviews/meal`, { method: 'POST', body: nextDayForm })
    ).json()) as {
      effectiveTone: string;
      guidance: { suggestedNextAction: string; fitsGoal: string[]; uncertainties: string[] };
    };
    assert.equal(nextDayDraft.effectiveTone, 'supportive_bestie');
    // Factual feedback and next action are identical across tones
    assert.equal(
      todayDraft.guidance.suggestedNextAction,
      nextDayDraft.guidance.suggestedNextAction
    );
    assert.deepEqual(todayDraft.guidance.fitsGoal, nextDayDraft.guidance.fitsGoal);
    assert.deepEqual(todayDraft.guidance.uncertainties, nextDayDraft.guidance.uncertainties);

    const directCheck = resolveEffectiveTone(
      {
        defaultTone: 'balanced',
        dailyOverride: { choice: 'be_gentle', localDate: '2026-12-10' },
      },
      '2026-12-11'
    );
    assert.equal(directCheck.effectiveTone, 'balanced');
    assert.equal(directCheck.overrideActive, false);
  } finally {
    await new Promise<void>((resolve) => s.server.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Smoke 4: Pain flag triggers non-movement professional-follow-up route and keeps missing outcomes unknown', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'keepgoing-smoke4-'));
  const dataFile = path.join(tmpDir, 'keepgoing.json');
  const s = await startTestServer({ dataFile });

  try {
    const res = await fetch(`${s.baseUrl}/api/reviews/exercise`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        exerciseRoutine: 'Squats and lunges',
        trainerCues: 'Keep knees aligned',
        scheduleNotes: 'Mon/Thu',
        painStatus: 'new_or_worsening_pain',
        painNote: 'Sharp knee pain going down stairs',
        localDate: '2026-12-10',
      }),
    });
    assert.equal(res.status, 200);
    const draft = (await res.json()) as {
      guidance: {
        painSafetyTriggered: boolean;
        requiresProfessionalFollowUp: boolean;
        suggestedNextAction: string;
      };
      reviewType: string;
      source: string;
      localDate: string;
      effectiveTone: string;
      toneOverrideUsed: string;
      coachIntro: string;
      goalPlanSnapshot: unknown;
      inputSummary: string;
    };
    assert.equal(draft.guidance.painSafetyTriggered, true);
    assert.equal(draft.guidance.requiresProfessionalFollowUp, true);
    assert.ok(draft.guidance.suggestedNextAction.includes('Pause'));

    // Commit and verify initial action outcome is not_recorded (unknown)
    const commitRes = await fetch(`${s.baseUrl}/api/reviews/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...draft,
        selectedActionText: draft.guidance.suggestedNextAction,
        helpfulnessRating: null,
      }),
    });
    assert.equal(commitRes.status, 201);
    const committed = (await commitRes.json()) as { action: { outcome: string; category: string } };
    assert.equal(committed.action.outcome, 'not_recorded');
    assert.equal(committed.action.category, 'movement');
  } finally {
    await new Promise<void>((resolve) => s.server.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Smoke 5: Missing/invalid API configuration keeps Demo mode usable with truthful labels', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'keepgoing-smoke5-'));
  const dataFile = path.join(tmpDir, 'keepgoing.json');
  const s = await startTestServer({
    dataFile,
    liveDeepSeekEnabled: false,
    deepSeekApiKeyConfigured: false,
    deepSeekApiKey: '',
    liveGeminiEnabled: false,
    geminiApiKeyConfigured: false,
    geminiApiKey: '',
  });

  try {
    // Attempting to request live Gemini when disabled returns clear error without pretending to call Gemini
    const form = new FormData();
    form.append('mealDescription', 'Oatmeal and berries');
    form.append('useLiveGemini', 'true');
    const liveAttempt = await fetch(`${s.baseUrl}/api/reviews/meal`, {
      method: 'POST',
      body: form,
    });
    assert.equal(liveAttempt.status, 400);
    const errBody = (await liveAttempt.json()) as { error: string };
    assert.ok(errBody.error.includes('Demo mode'));

    // Demo mode continues cleanly
    const demoForm = new FormData();
    demoForm.append('mealDescription', 'Oatmeal and berries');
    demoForm.append('useLiveGemini', 'false');
    const demoOk = await fetch(`${s.baseUrl}/api/reviews/meal`, {
      method: 'POST',
      body: demoForm,
    });
    assert.equal(demoOk.status, 200);
    const demoBody = (await demoOk.json()) as { source: string; model: string | null };
    assert.equal(demoBody.source, 'demo_template');
    assert.equal(demoBody.model, null);
  } finally {
    await new Promise<void>((resolve) => s.server.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
