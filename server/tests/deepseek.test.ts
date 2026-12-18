import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApp } from '../src/index.js';

async function startMockDeepSeek(
  handler: (body: Record<string, unknown>, authHeader: string | undefined) => {
    status: number;
    payload: unknown;
  }
) {
  let calls = 0;
  const server = http.createServer(async (req, res) => {
    if (req.method === 'POST' && req.url === '/chat/completions') {
      calls += 1;
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.from(chunk));
      }
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      const result = handler(parsed, req.headers.authorization);
      res.writeHead(result.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result.payload));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Mock DeepSeek bind failed');
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    getCalls: () => calls,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test('DeepSeek integration: meal & exercise reviews succeed, pain gate blocks API call, key stays hidden', async () => {
  const mock = await startMockDeepSeek((reqBody, authHeader) => {
    assert.equal(authHeader, 'Bearer sk-test-deepseek-key');
    assert.equal(reqBody.model, 'deepseek-chat');
    return {
      status: 200,
      payload: {
        choices: [
          {
            message: {
              content: JSON.stringify({
                observedFoods: ['Salmon', 'quinoa', 'broccoli'],
                clarificationQuestions: [],
                fitsGoal: ['Balanced protein and vegetables aligned with steady strength habits.'],
                uncertainties: ['Exact portions and preparation details remain unverified.'],
                suggestedNextAction: 'Pair dinner with a glass of water and prep tomorrow breakfast.',
                requiresProfessionalFollowUp: false,
                painSafetyTriggered: false,
              }),
            },
          },
        ],
      },
    };
  });

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kg-deepseek-'));
  const dataFile = path.join(tmpDir, 'keepgoing.json');
  const { app } = createApp({
    port: 0,
    host: '127.0.0.1',
    dataFile,
    liveDeepSeekEnabled: true,
    deepSeekApiKeyConfigured: true,
    deepSeekApiKey: 'sk-test-deepseek-key',
    deepSeekModel: 'deepseek-chat',
    deepSeekBaseUrl: mock.baseUrl,
    liveGeminiEnabled: false,
    geminiApiKeyConfigured: false,
    geminiApiKey: '',
  });
  const srv = http.createServer(app);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const addr = srv.address();
  if (!addr || typeof addr === 'string') throw new Error('Test server bind failed');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Health reports DeepSeek active without leaking the secret key
    const health = (await (await fetch(`${baseUrl}/api/health`)).json()) as Record<string, unknown>;
    assert.equal(health.activeAiProvider, 'deepseek');
    assert.equal(health.liveDeepSeekEnabled, true);
    assert.equal(health.deepSeekModel, 'deepseek-chat');
    assert.equal('deepSeekApiKey' in health, false);

    // 2. Meal review via DeepSeek + commit preserves source='deepseek'
    const form = new FormData();
    form.append('mealDescription', 'Salmon, quinoa, and roasted broccoli');
    form.append('useLiveDeepSeek', 'true');
    form.append('localDate', '2026-12-12');
    const mealRes = await fetch(`${baseUrl}/api/reviews/meal`, { method: 'POST', body: form });
    assert.equal(mealRes.status, 200);
    const draft = (await mealRes.json()) as {
      source: string;
      model: string;
      guidance: { suggestedNextAction: string };
    };
    assert.equal(draft.source, 'deepseek');
    assert.equal(draft.model, 'deepseek-chat');
    assert.equal(mock.getCalls(), 1);

    const commitRes = await fetch(`${baseUrl}/api/reviews/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...draft,
        selectedActionText: draft.guidance.suggestedNextAction,
        helpfulnessRating: 'helpful',
      }),
    });
    assert.equal(commitRes.status, 201);
    const committed = (await commitRes.json()) as { review: { source: string }; action: { source: string } };
    assert.equal(committed.review.source, 'deepseek');
    assert.equal(committed.action.source, 'deepseek');

    // 3. Pain-flagged exercise request NEVER calls DeepSeek
    const painRes = await fetch(`${baseUrl}/api/reviews/exercise`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        painStatus: 'new_or_worsening_pain',
        painNote: 'Knee twinge',
        exerciseRoutine: 'Squats',
        useLiveDeepSeek: true,
        localDate: '2026-12-12',
      }),
    });
    assert.equal(painRes.status, 200);
    const painBody = (await painRes.json()) as {
      source: string;
      guidance: { painSafetyTriggered: boolean };
    };
    assert.equal(painBody.source, 'demo_template');
    assert.equal(painBody.guidance.painSafetyTriggered, true);
    assert.equal(mock.getCalls(), 1, 'Pain gate must prevent DeepSeek API call');
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await mock.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('DeepSeek integration: 402 Insufficient Balance returns clear actionable error', async () => {
  const mock = await startMockDeepSeek(() => ({
    status: 402,
    payload: {
      error: {
        message: 'Insufficient Balance',
        code: 'insufficient_balance_error',
      },
    },
  }));

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kg-deepseek-402-'));
  const dataFile = path.join(tmpDir, 'keepgoing.json');
  const { app } = createApp({
    port: 0,
    host: '127.0.0.1',
    dataFile,
    liveDeepSeekEnabled: true,
    deepSeekApiKeyConfigured: true,
    deepSeekApiKey: 'sk-test-empty-balance',
    deepSeekBaseUrl: mock.baseUrl,
  });
  const srv = http.createServer(app);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const addr = srv.address();
  if (!addr || typeof addr === 'string') throw new Error('Test server bind failed');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const form = new FormData();
    form.append('mealDescription', 'Oatmeal and berries');
    form.append('useLiveDeepSeek', 'true');
    const res = await fetch(`${baseUrl}/api/reviews/meal`, { method: 'POST', body: form });
    assert.equal(res.status, 402);
    const body = (await res.json()) as { error: string };
    assert.match(body.error, /Insufficient Balance/i);

    // Daily insights gracefully falls back to deterministic local insight with clear error metadata
    const insightRes = await fetch(`${baseUrl}/api/insights/daily`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ localDate: '2026-12-12', useLiveDeepSeek: true }),
    });
    assert.equal(insightRes.status, 200);
    const insight = (await insightRes.json()) as {
      source: string;
      fallbackUsed: boolean;
      aiError?: string;
      aiErrorStatus?: number;
      headline: string;
      suggestedAction: string;
    };
    assert.equal(insight.source, 'demo_template');
    assert.equal(insight.fallbackUsed, true);
    assert.equal(insight.aiErrorStatus, 402);
    assert.match(insight.aiError ?? '', /Insufficient Balance/i);
    assert.ok(insight.headline.length > 0);
    assert.ok(insight.suggestedAction.length > 0);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await mock.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('DeepSeek integration: daily insights & contextual meal reviews pass real saved user history and allow quick action save', async () => {
  const capturedPayloads: Array<Record<string, unknown>> = [];

  const mock = await startMockDeepSeek((reqBody) => {
    const messages = reqBody.messages as Array<{ role: string; content: string }>;
    const userJson = JSON.parse(messages[1].content) as Record<string, unknown>;
    capturedPayloads.push(userJson);

    if (userJson.task === 'personalized_daily_wellness_insight') {
      return {
        status: 200,
        payload: {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  headline: 'Build on your workout momentum tonight',
                  summary:
                    'You logged breakfast and a workout day—pair dinner with a simple vegetable side.',
                  observations: [
                    '1 meal already logged today.',
                    '1 workout recorded in the past 7 days.',
                  ],
                  suggestedAction: 'Add one roasted vegetable side to dinner tonight.',
                  actionCategory: 'meal',
                }),
              },
            },
          ],
        },
      };
    }

    return {
      status: 200,
      payload: {
        choices: [
          {
            message: {
              content: JSON.stringify({
                observedFoods: ['Grilled chicken', 'brown rice', 'greens'],
                clarificationQuestions: [],
                fitsGoal: ['Complements your earlier breakfast and supports recovery after training.'],
                uncertainties: ['Exact portion sizes remain unverified.'],
                suggestedNextAction: 'Drink a full glass of water with lunch.',
                requiresProfessionalFollowUp: false,
                painSafetyTriggered: false,
              }),
            },
          },
        ],
      },
    };
  });

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kg-deepseek-ctx-'));
  const dataFile = path.join(tmpDir, 'keepgoing.json');
  const { app } = createApp({
    port: 0,
    host: '127.0.0.1',
    dataFile,
    liveDeepSeekEnabled: true,
    deepSeekApiKeyConfigured: true,
    deepSeekApiKey: 'sk-test-context-key',
    deepSeekBaseUrl: mock.baseUrl,
    liveGeminiEnabled: false,
    geminiApiKeyConfigured: false,
    geminiApiKey: '',
  });
  const srv = http.createServer(app);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const addr = srv.address();
  if (!addr || typeof addr === 'string') throw new Error('Test server bind failed');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // Seed a saved check-in and one breakfast review
    await fetch(`${baseUrl}/api/checkins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        movementOutcome: 'workout',
        motivationRating: 4,
        eveningNote: 'Felt strong after squats.',
        localDate: '2026-12-12',
      }),
    });

    const bfForm = new FormData();
    bfForm.append('mealDescription', 'Oatmeal with berries');
    bfForm.append('mealSlot', 'breakfast');
    bfForm.append('localDate', '2026-12-12');
    const bfDraft = (await (
      await fetch(`${baseUrl}/api/reviews/meal`, { method: 'POST', body: bfForm })
    ).json()) as Record<string, unknown>;
    await fetch(`${baseUrl}/api/reviews/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...bfDraft,
        selectedActionText: 'Hydrate mid-morning',
        helpfulnessRating: 'helpful',
      }),
    });

    // 1. Daily insight receives real context (1 meal today, 1 workout in 7d)
    const insightRes = await fetch(`${baseUrl}/api/insights/daily`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ localDate: '2026-12-12', useLiveDeepSeek: true }),
    });
    assert.equal(insightRes.status, 200);
    const insight = (await insightRes.json()) as {
      source: string;
      fallbackUsed: boolean;
      headline: string;
      suggestedAction: string;
      actionCategory: string;
      contextHighlights: string[];
    };
    assert.equal(insight.source, 'deepseek');
    assert.equal(insight.fallbackUsed, false);
    assert.equal(insight.headline, 'Build on your workout momentum tonight');
    assert.ok(insight.contextHighlights.some((h) => h.includes('1 meal today')));

    // Save suggested action via POST /api/actions
    const quickActionRes = await fetch(`${baseUrl}/api/actions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: insight.actionCategory,
        text: insight.suggestedAction,
        source: insight.source,
        localDate: '2026-12-12',
      }),
    });
    assert.equal(quickActionRes.status, 201);

    // 2. Contextual lunch review sends today's breakfast & workout history to DeepSeek
    const lunchForm = new FormData();
    lunchForm.append('mealDescription', 'Grilled chicken, brown rice, and greens');
    lunchForm.append('mealSlot', 'lunch');
    lunchForm.append('useLiveDeepSeek', 'true');
    lunchForm.append('localDate', '2026-12-12');
    const lunchRes = await fetch(`${baseUrl}/api/reviews/meal`, { method: 'POST', body: lunchForm });
    assert.equal(lunchRes.status, 200);
    const lunchDraft = (await lunchRes.json()) as {
      source: string;
      contextHighlights: string[];
    };
    assert.equal(lunchDraft.source, 'deepseek');
    assert.ok(lunchDraft.contextHighlights.some((h) => h.includes('1 workout')));

    const mealPayload = capturedPayloads.find(
      (p) => p.task === 'contextual_general_wellness_meal_review'
    );
    assert.ok(mealPayload, 'Expected contextual meal payload to reach DeepSeek');
    const savedCtx = mealPayload.savedUserContext as {
      mealsAlreadyLoggedToday: string[];
      movementLast7Days: { workouts: number };
    };
    assert.ok(
      savedCtx.mealsAlreadyLoggedToday.some((m) => m.includes('Oatmeal with berries')),
      'DeepSeek meal review must receive earlier meals logged today'
    );
    assert.equal(savedCtx.movementLast7Days.workouts, 1);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await mock.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('DeepSeek integration: progress reflection & plan alignment endpoints work and include real context', async () => {
  const mock = await startMockDeepSeek((reqBody) => {
    const messages = reqBody.messages as Array<{ role: string; content: string }>;
    const payload = JSON.parse(messages[1].content) as Record<string, unknown>;

    if (payload.task === 'progress_window_wellness_reflection') {
      return {
        status: 200,
        payload: {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  headline: 'Steady 7-day consistency',
                  summary: 'You recorded 1 workout and honest check-ins this week.',
                  patterns: ['1 workout logged over the 7-day window.'],
                  suggestedAdjustment: 'Keep your planned rest days visible next week.',
                  actionCategory: 'movement',
                }),
              },
            },
          ],
        },
      };
    }

    return {
      status: 200,
      payload: {
        choices: [
          {
            message: {
              content: JSON.stringify({
                headline: 'Clear, realistic strength routine',
                summary: 'Your goal and cues align cleanly with your recent training week.',
                alignmentNotes: ['Trainer stop-signals are clearly written.'],
                practicalTip: 'Keep two planned rest days noted between strength sessions.',
              }),
            },
          },
        ],
      },
    };
  });

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kg-deepseek-more-'));
  const dataFile = path.join(tmpDir, 'keepgoing.json');
  const { app } = createApp({
    port: 0,
    host: '127.0.0.1',
    dataFile,
    liveDeepSeekEnabled: true,
    deepSeekApiKeyConfigured: true,
    deepSeekApiKey: 'sk-test-key',
    deepSeekBaseUrl: mock.baseUrl,
    liveGeminiEnabled: false,
    geminiApiKeyConfigured: false,
    geminiApiKey: '',
  });
  const srv = http.createServer(app);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const addr = srv.address();
  if (!addr || typeof addr === 'string') throw new Error('Test server bind failed');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const progRes = await fetch(`${baseUrl}/api/insights/progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rangeDays: 7, localDate: '2026-12-12', useLiveDeepSeek: true }),
    });
    assert.equal(progRes.status, 200);
    const prog = (await progRes.json()) as {
      source: string;
      rangeDays: number;
      fallbackUsed: boolean;
      headline: string;
    };
    assert.equal(prog.source, 'deepseek');
    assert.equal(prog.rangeDays, 7);
    assert.equal(prog.fallbackUsed, false);

    const planRes = await fetch(`${baseUrl}/api/insights/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        goalText: 'Build consistent strength twice per week.',
        trainerInstructions: 'Protein after sessions.',
        exerciseRoutine: 'Tue/Sat strength.',
        trainerCues: 'Pause on joint pain.',
        localDate: '2026-12-12',
        useLiveDeepSeek: true,
      }),
    });
    assert.equal(planRes.status, 200);
    const plan = (await planRes.json()) as {
      source: string;
      fallbackUsed: boolean;
      practicalTip: string;
    };
    assert.equal(plan.source, 'deepseek');
    assert.equal(plan.fallbackUsed, false);
    assert.ok(plan.practicalTip.length > 0);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await mock.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('DeepSeek integration: Insights Q&A sends saved context with dates and enforces pre-model medical/pain safety gate', async () => {
  let calls = 0;
  let capturedPayload: Record<string, unknown> | null = null;
  const mock = await startMockDeepSeek((reqBody) => {
    calls += 1;
    const messages = reqBody.messages as Array<{ role: string; content: string }>;
    capturedPayload = JSON.parse(messages[1].content) as Record<string, unknown>;
    return {
      status: 200,
      payload: {
        choices: [
          {
            message: {
              content: JSON.stringify({
                headline: 'Your planned rest day supports steady consistency',
                answer:
                  'On 2026-12-18 you logged a planned rest day and rated motivation 4/5, which fits your sustainable weekly rhythm.',
                recordedFacts: [
                  {
                    date: '2026-12-18',
                    category: 'checkin',
                    detail: 'Planned rest day with motivation rated 4/5.',
                  },
                ],
                goingWell: ['Honoring planned rest keeps recovery sustainable.'],
                couldImprove: ['Add one simple meal review to connect nutrition with your plan.'],
                recommendations: [
                  {
                    text: 'Log one balanced weekday lunch in Nutrition.',
                    category: 'meal',
                    rationale: 'Connects food patterns with your saved energy notes.',
                  },
                ],
                followUpQuestions: ['What small habit fits my plan tomorrow?'],
                safetyNotice: null,
              }),
            },
          },
        ],
      },
    };
  });

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kg-deepseek-ask-'));
  const dataFile = path.join(tmpDir, 'keepgoing.json');
  const { app } = createApp({
    port: 0,
    host: '127.0.0.1',
    dataFile,
    liveDeepSeekEnabled: true,
    deepSeekApiKeyConfigured: true,
    deepSeekApiKey: 'sk-test-ask-key',
    deepSeekBaseUrl: mock.baseUrl,
    liveGeminiEnabled: false,
    geminiApiKeyConfigured: false,
    geminiApiKey: '',
  });
  const srv = http.createServer(app);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const addr = srv.address();
  if (!addr || typeof addr === 'string') throw new Error('Test server bind failed');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    await fetch(`${baseUrl}/api/checkins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        movementOutcome: 'planned_rest',
        motivationRating: 4,
        eveningNote: 'Honored rest day cleanly.',
        localDate: '2026-12-18',
      }),
    });

    const askRes = await fetch(`${baseUrl}/api/insights/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'What has been going well in my logs?',
        localDate: '2026-12-18',
        useLiveDeepSeek: true,
      }),
    });
    assert.equal(askRes.status, 200);
    const askJson = (await askRes.json()) as {
      source: string;
      fallbackUsed: boolean;
      safetyTriggered: boolean;
      recordedFacts: Array<{ date: string }>;
      recommendations: Array<{ text: string }>;
    };
    assert.equal(askJson.source, 'deepseek');
    assert.equal(askJson.fallbackUsed, false);
    assert.equal(askJson.safetyTriggered, false);
    assert.equal(askJson.recordedFacts[0]?.date, '2026-12-18');
    assert.equal(askJson.recommendations.length, 1);
    assert.equal(calls, 1);
    assert.ok(capturedPayload && 'savedWellnessRecords' in capturedPayload);

    // Pre-model health safety gate MUST block DeepSeek API call
    const safeRes = await fetch(`${baseUrl}/api/insights/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'Can you diagnose my sharp pain and tell me if I should push through pain?',
        localDate: '2026-12-18',
        useLiveDeepSeek: true,
      }),
    });
    assert.equal(safeRes.status, 200);
    const safeJson = (await safeRes.json()) as {
      source: string;
      safetyTriggered: boolean;
      safetyNotice: string | null;
    };
    assert.equal(safeJson.safetyTriggered, true);
    assert.equal(safeJson.source, 'demo_template');
    assert.ok(safeJson.safetyNotice);
    assert.equal(calls, 1, 'Safety gate must block external DeepSeek call');
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await mock.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
