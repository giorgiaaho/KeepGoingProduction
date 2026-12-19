import type {
  ActionCategory,
  ActionOutcome,
  AppStateResponse,
  AssistantAskResponse,
  CoachDailyOverrideChoice,
  CoachDefaultTone,
  DailyInsightResponse,
  DraftGuidanceResponse,
  FeedbackSource,
  HealthStatus,
  HelpfulnessRating,
  MovementOutcome,
  PainStatus,
  PlanAlignmentResponse,
  ProgressReflectionResponse,
  WeeklySchedule,
} from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

function apiUrl(routePath: string): string {
  return `${API_BASE}${routePath}`;
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function getBrowserLocalDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function fetchHealth(): Promise<HealthStatus> {
  const res = await fetch(apiUrl('/api/health'));
  return parseJson<HealthStatus>(res);
}

export async function fetchAppState(localDate = getBrowserLocalDate()): Promise<AppStateResponse> {
  const res = await fetch(apiUrl(`/api/state?localDate=${encodeURIComponent(localDate)}`));
  return parseJson<AppStateResponse>(res);
}

export async function saveGoalPlan(payload: {
  goalText: string;
  trainerInstructions: string;
  exerciseRoutine: string;
  trainerCues: string;
  weeklySchedule?: WeeklySchedule;
}) {
  const res = await fetch(apiUrl('/api/goal'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function saveCoachTone(payload: {
  defaultTone?: CoachDefaultTone;
  dailyOverride?: CoachDailyOverrideChoice;
  localDate?: string;
}) {
  const res = await fetch(apiUrl('/api/coach-tone'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      localDate: payload.localDate || getBrowserLocalDate(),
    }),
  });
  return parseJson(res);
}

export async function requestMealReview(payload: {
  mealDescription: string;
  confirmedFoods: string;
  mealTiming: 'already_eaten' | 'planned_meal';
  mealSlot: string;
  demoScenarioId: string;
  photo: File | null;
  useLiveGemini: boolean;
  useLiveDeepSeek?: boolean;
}): Promise<DraftGuidanceResponse> {
  const form = new FormData();
  form.append('mealDescription', payload.mealDescription);
  form.append('confirmedFoods', payload.confirmedFoods);
  form.append('mealTiming', payload.mealTiming);
  form.append('mealSlot', payload.mealSlot);
  form.append('demoScenarioId', payload.demoScenarioId);
  form.append('useLiveGemini', String(payload.useLiveGemini));
  if (payload.useLiveDeepSeek !== undefined) {
    form.append('useLiveDeepSeek', String(payload.useLiveDeepSeek));
  }
  form.append('localDate', getBrowserLocalDate());
  if (payload.photo) {
    form.append('photo', payload.photo);
  }

  const res = await fetch(apiUrl('/api/reviews/meal'), {
    method: 'POST',
    body: form,
  });
  return parseJson<DraftGuidanceResponse>(res);
}

export async function requestExerciseReview(payload: {
  exerciseRoutine: string;
  trainerCues: string;
  scheduleNotes: string;
  painStatus: PainStatus;
  painNote: string;
  useLiveGemini: boolean;
  useLiveDeepSeek?: boolean;
}): Promise<DraftGuidanceResponse> {
  const res = await fetch(apiUrl('/api/reviews/exercise'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      localDate: getBrowserLocalDate(),
    }),
  });
  return parseJson<DraftGuidanceResponse>(res);
}

export async function commitReviewAndAction(payload: {
  draft: DraftGuidanceResponse;
  selectedActionText: string;
  helpfulnessRating: HelpfulnessRating;
}) {
  const res = await fetch(apiUrl('/api/reviews/commit'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      reviewType: payload.draft.reviewType,
      source: payload.draft.source,
      model: payload.draft.model,
      localDate: payload.draft.localDate,
      effectiveTone: payload.draft.effectiveTone,
      toneOverrideUsed: payload.draft.toneOverrideUsed,
      coachIntro: payload.draft.coachIntro,
      goalPlanSnapshot: payload.draft.goalPlanSnapshot,
      guidance: payload.draft.guidance,
      inputSummary: payload.draft.inputSummary,
      photoProvided: payload.draft.photoProvided,
      photoNote: payload.draft.photoNote,
      selectedActionText: payload.selectedActionText,
      helpfulnessRating: payload.helpfulnessRating,
    }),
  });
  return parseJson(res);
}

export async function fetchDailyInsight(payload: {
  localDate?: string;
  useLiveDeepSeek?: boolean;
} = {}): Promise<DailyInsightResponse> {
  const res = await fetch(apiUrl('/api/insights/daily'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      localDate: payload.localDate || getBrowserLocalDate(),
      useLiveDeepSeek: payload.useLiveDeepSeek ?? true,
    }),
  });
  return parseJson<DailyInsightResponse>(res);
}

export async function fetchProgressReflection(payload: {
  rangeDays: 7 | 14 | 30;
  localDate?: string;
  useLiveDeepSeek?: boolean;
}): Promise<ProgressReflectionResponse> {
  const res = await fetch(apiUrl('/api/insights/progress'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      rangeDays: payload.rangeDays,
      localDate: payload.localDate || getBrowserLocalDate(),
      useLiveDeepSeek: payload.useLiveDeepSeek ?? true,
    }),
  });
  return parseJson<ProgressReflectionResponse>(res);
}

export async function fetchPlanAlignment(payload: {
  goalText: string;
  trainerInstructions: string;
  exerciseRoutine: string;
  trainerCues: string;
  weeklySchedule?: WeeklySchedule;
  clarificationAnswer?: string;
  localDate?: string;
  useLiveDeepSeek?: boolean;
}): Promise<PlanAlignmentResponse> {
  const res = await fetch(apiUrl('/api/insights/plan'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      localDate: payload.localDate || getBrowserLocalDate(),
      useLiveDeepSeek: payload.useLiveDeepSeek ?? true,
    }),
  });
  return parseJson<PlanAlignmentResponse>(res);
}

export async function askWellnessAssistant(payload: {
  question: string;
  localDate?: string;
  useLiveDeepSeek?: boolean;
  recentTurns?: Array<{ question: string; headline: string; answer: string }>;
}): Promise<AssistantAskResponse> {
  const res = await fetch(apiUrl('/api/insights/ask'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question: payload.question,
      localDate: payload.localDate || getBrowserLocalDate(),
      useLiveDeepSeek: payload.useLiveDeepSeek ?? true,
      recentTurns: payload.recentTurns ?? [],
    }),
  });
  return parseJson<AssistantAskResponse>(res);
}

export async function createQuickAction(payload: {
  category: ActionCategory;
  text: string;
  source: FeedbackSource;
  localDate?: string;
}) {
  const res = await fetch(apiUrl('/api/actions'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      localDate: payload.localDate || getBrowserLocalDate(),
    }),
  });
  return parseJson(res);
}

export async function updateActionOutcome(id: string, outcome: ActionOutcome) {
  const res = await fetch(apiUrl(`/api/actions/${encodeURIComponent(id)}`), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ outcome }),
  });
  return parseJson(res);
}

export async function updateActionText(id: string, text: string) {
  const res = await fetch(apiUrl(`/api/actions/${encodeURIComponent(id)}`), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  return parseJson(res);
}

export async function updateReviewHelpfulness(id: string, helpfulnessRating: HelpfulnessRating) {
  const res = await fetch(apiUrl(`/api/reviews/${encodeURIComponent(id)}/helpfulness`), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ helpfulnessRating }),
  });
  return parseJson(res);
}

export async function saveEveningCheckIn(payload: {
  movementOutcome: MovementOutcome;
  motivationRating: 1 | 2 | 3 | 4 | 5 | null;
  eveningNote: string;
}) {
  const res = await fetch(apiUrl('/api/checkins'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      localDate: getBrowserLocalDate(),
    }),
  });
  return parseJson<{ checkIn: { eveningCoachMessage: string } }>(res);
}

export async function deleteRecord(kind: 'review' | 'action' | 'checkin', id: string) {
  const res = await fetch(apiUrl(`/api/records/${kind}/${encodeURIComponent(id)}`), {
    method: 'DELETE',
  });
  return parseJson(res);
}

export async function toggleDemoSamples(action: 'load' | 'clear') {
  const res = await fetch(apiUrl('/api/demo-samples'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  });
  return parseJson(res);
}

export async function resetLocalData() {
  const res = await fetch(apiUrl('/api/reset'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirmReset: 'RESET_LOCAL_DATA' }),
  });
  return parseJson(res);
}
