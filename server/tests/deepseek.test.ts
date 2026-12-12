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
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await mock.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
