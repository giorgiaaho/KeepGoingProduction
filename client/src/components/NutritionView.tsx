import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  commitReviewAndAction,
  createQuickAction,
  deleteRecord,
  fetchDailyInsight,
  getBrowserLocalDate,
  requestMealReview,
  updateActionOutcome,
  updateActionText,
  updateReviewHelpfulness,
} from '../api';
import type {
  ActionOutcome,
  AppStateResponse,
  DailyInsightResponse,
  DraftGuidanceResponse,
  EffectiveTone,
  HealthStatus,
  HelpfulnessRating,
  NextActionRecord,
} from '../types';
import {
  CheckIcon,
  ChevronRightIcon,
  MessageCircleIcon,
  PlusIcon,
  RefreshIcon,
  SparklesIcon,
  TargetIcon,
  UtensilsIcon,
} from './Icons';
import { ProgressRing } from './ProgressRing';

interface NutritionViewProps {
  state: AppStateResponse;
  health: HealthStatus | null;
  onRefresh: () => Promise<void>;
  onGoToDashboard: () => void;
  initialMealSlot?: string;
  navNonce?: number;
}

const TONE_LABELS: Record<EffectiveTone, string> = {
  balanced: 'Balanced',
  tough_coach: 'Tough coach',
  supportive_bestie: 'Supportive bestie',
};

const MEAL_SLOTS = [
  {
    id: 'breakfast',
    label: 'Breakfast',
    prefix: '[Breakfast]',
    tagline: 'Morning rhythm',
    placeholder: 'e.g., Warm oatmeal with blueberries, Greek yogurt, and a cup of tea',
    image: '/images/meal-breakfast.jpg',
    alt: 'Oatmeal bowl with berries and mint on warm stoneware',
  },
  {
    id: 'lunch',
    label: 'Lunch',
    prefix: '[Lunch]',
    tagline: 'Midday balance',
    placeholder: 'e.g., Grilled chicken bowl with brown rice, steamed greens, and sesame dressing',
    image: '/images/meal-lunch.jpg',
    alt: 'Grain bowl with grilled chicken, greens, and brown rice',
  },
  {
    id: 'dinner',
    label: 'Dinner',
    prefix: '[Dinner]',
    tagline: 'Evening nourish',
    placeholder: 'e.g., Roasted salmon with quinoa, broccoli, and a squeeze of lemon',
    image: '/images/meal-dinner.jpg',
    alt: 'Roasted salmon with quinoa and broccoli on ceramic plate',
  },
  {
    id: 'snacks',
    label: 'Snacks',
    prefix: '[Snacks]',
    altPrefix: '[Tea time]',
    tagline: 'Light bites & tea',
    placeholder: 'e.g., Greek yogurt with figs, walnuts, apple slices, and green tea',
    image: '/images/meal-snack.jpg',
    alt: 'Greek yogurt with figs, walnuts, apple slices, and green tea',
  },
] as const;

type MealSlotId = (typeof MEAL_SLOTS)[number]['id'];

function addDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return getBrowserLocalDate(dt);
}

function cleanScenarioLabel(label: string): string {
  return label.replace(/\s*\(Demo scenario\)\s*/gi, '').trim();
}

function normalizeSlot(slot?: string): MealSlotId {
  if (slot === 'breakfast' || slot === 'lunch' || slot === 'dinner' || slot === 'snacks') {
    return slot;
  }
  if (slot === 'tea_time') return 'snacks';
  const hour = new Date().getHours();
  if (hour < 11) return 'breakfast';
  if (hour < 15) return 'lunch';
  if (hour < 21) return 'dinner';
  return 'snacks';
}

function slotMetaForSummary(summary: string) {
  for (const slot of MEAL_SLOTS) {
    if (
      summary.startsWith(slot.prefix) ||
      ('altPrefix' in slot && summary.startsWith(slot.altPrefix))
    ) {
      return slot;
    }
  }
  return null;
}

export function NutritionView({
  state,
  health,
  onRefresh,
  onGoToDashboard,
  initialMealSlot,
  navNonce = 0,
}: NutritionViewProps) {
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  // Selected meal slot & conversational composer state
  const [selectedSlot, setSelectedSlot] = useState<MealSlotId>(() =>
    normalizeSlot(initialMealSlot)
  );
  const [mealTiming, setMealTiming] = useState<'already_eaten' | 'planned_meal'>('already_eaten');
  const [mealDescription, setMealDescription] = useState('');
  const [confirmedFoods, setConfirmedFoods] = useState('');
  const [demoScenarioId, setDemoScenarioId] = useState('');
  const [useLiveDeepSeek, setUseLiveDeepSeek] = useState<boolean>(
    Boolean(health?.liveDeepSeekEnabled)
  );

  // Guidance draft state
  const [draft, setDraft] = useState<DraftGuidanceResponse | null>(null);
  const [editableAction, setEditableAction] = useState('');
  const [isEditingDraftAction, setIsEditingDraftAction] = useState(false);
  const [draftHelpfulness, setDraftHelpfulness] = useState<HelpfulnessRating>(null);
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // History filter & optimistic action states
  const [historyTab, setHistoryTab] = useState<'today' | 'week'>('today');
  const [optimisticOutcomes, setOptimisticOutcomes] = useState<Record<string, ActionOutcome>>({});
  const [editingActionId, setEditingActionId] = useState<string | null>(null);
  const [editingActionText, setEditingActionText] = useState('');
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  // Daily AI insight card state
  const [insight, setInsight] = useState<DailyInsightResponse | null>(null);
  const [insightLoading, setInsightLoading] = useState(true);
  const [insightError, setInsightError] = useState<string | null>(null);
  const [addingInsightAction, setAddingInsightAction] = useState(false);
  const [insightAdded, setInsightAdded] = useState(false);

  useEffect(() => {
    if (health?.liveDeepSeekEnabled) {
      setUseLiveDeepSeek(true);
    }
  }, [health?.liveDeepSeekEnabled]);

  useEffect(() => {
    if (navNonce > 0 && initialMealSlot) {
      setSelectedSlot(normalizeSlot(initialMealSlot));
      requestAnimationFrame(() => composerRef.current?.focus());
    }
  }, [navNonce, initialMealSlot]);

  useEffect(() => {
    setOptimisticOutcomes({});
  }, [state.actions]);

  const loadInsight = useCallback(
    async (live = true) => {
      setInsightLoading(true);
      setInsightError(null);
      setInsightAdded(false);
      try {
        const res = await fetchDailyInsight({
          localDate: state.localDate,
          useLiveDeepSeek: live,
        });
        setInsight(res);
      } catch (err) {
        setInsightError(err instanceof Error ? err.message : 'Unable to load daily insight.');
      } finally {
        setInsightLoading(false);
      }
    },
    [state.localDate]
  );

  useEffect(() => {
    void loadInsight(true);
  }, [loadInsight, state.effectiveTone, state.currentGoal.id]);

  // Real non-demo records
  const start7d = addDays(state.localDate, -6);
  const realMealReviews = state.reviews.filter(
    (r) => !r.isDemoSample && r.reviewType === 'meal'
  );
  const todayMealReviews = realMealReviews.filter((r) => r.localDate === state.localDate);
  const weekMealReviews = realMealReviews.filter(
    (r) => r.localDate >= start7d && r.localDate <= state.localDate
  );

  const realMealActions: NextActionRecord[] = state.actions
    .filter((a) => !a.isDemoSample && a.category === 'meal')
    .map((a) => (optimisticOutcomes[a.id] ? { ...a, outcome: optimisticOutcomes[a.id] } : a));

  const todayMealActions = realMealActions.filter((a) => a.localDate === state.localDate);
  const todayMealActionsDone = todayMealActions.filter((a) => a.outcome === 'done').length;

  const workouts7d = state.checkIns.filter(
    (c) =>
      !c.isDemoSample &&
      c.localDate >= start7d &&
      c.localDate <= state.localDate &&
      c.movementOutcome === 'workout'
  ).length;

  const filledSlotCount = MEAL_SLOTS.filter((slot) =>
    todayMealReviews.some(
      (r) =>
        r.inputSummary.startsWith(slot.prefix) ||
        ('altPrefix' in slot && r.inputSummary.startsWith(slot.altPrefix))
    )
  ).length;

  const activeSlotMeta = MEAL_SLOTS.find((s) => s.id === selectedSlot) ?? MEAL_SLOTS[0];

  function handleSelectSlot(slotId: MealSlotId) {
    setSelectedSlot(slotId);
    setDemoScenarioId('');
    requestAnimationFrame(() => composerRef.current?.focus());
  }

  function handleQuickPrompt(scenarioId: string) {
    const chosen = state.demoScenarios.find((s) => s.id === scenarioId);
    if (!chosen) return;
    setDemoScenarioId(chosen.id);
    setMealDescription(chosen.mealDescription);
    setConfirmedFoods(chosen.defaultConfirmedFoods.join(', '));
    requestAnimationFrame(() => composerRef.current?.focus());
  }

  async function runGuidance(forceLocal = false) {
    setLoadingDraft(true);
    setReviewError(null);
    setToastMessage(null);
    try {
      const response = await requestMealReview({
        mealDescription,
        confirmedFoods,
        mealTiming,
        mealSlot: selectedSlot,
        demoScenarioId,
        photo: null,
        useLiveGemini: false,
        useLiveDeepSeek: forceLocal
          ? false
          : Boolean(health?.liveDeepSeekEnabled && useLiveDeepSeek),
      });
      setDraft(response);
      setEditableAction(response.guidance.suggestedNextAction);
      setIsEditingDraftAction(false);
      setDraftHelpfulness(null);
      if (
        response.guidance.observedFoods &&
        response.guidance.observedFoods.length > 0 &&
        !confirmedFoods.trim()
      ) {
        setConfirmedFoods(response.guidance.observedFoods.join(', '));
      }
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Unable to generate meal guidance.');
    } finally {
      setLoadingDraft(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    await runGuidance(false);
  }

  async function handleAcceptDraft() {
    if (!draft || !editableAction.trim()) return;
    setSavingDraft(true);
    setReviewError(null);
    try {
      await commitReviewAndAction({
        draft,
        selectedActionText: editableAction.trim(),
        helpfulnessRating: draftHelpfulness,
      });
      await onRefresh();
      setToastMessage(
        `Saved ${activeSlotMeta.label.toLowerCase()} review and added your next action to Today’s Plan.`
      );
      setDraft(null);
      setMealDescription('');
      setConfirmedFoods('');
      setDemoScenarioId('');
      void loadInsight(Boolean(health?.liveDeepSeekEnabled && useLiveDeepSeek));
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Failed to save meal guidance.');
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleToggleOutcome(action: NextActionRecord, nextOutcome: ActionOutcome) {
    setOptimisticOutcomes((prev) => ({ ...prev, [action.id]: nextOutcome }));
    setBusyActionId(action.id);
    try {
      await updateActionOutcome(action.id, nextOutcome);
      await onRefresh();
    } catch {
      setOptimisticOutcomes((prev) => {
        const copy = { ...prev };
        delete copy[action.id];
        return copy;
      });
    } finally {
      setBusyActionId(null);
    }
  }

  async function handleSaveEditedAction(id: string) {
    const trimmed = editingActionText.trim();
    if (!trimmed) return;
    setBusyActionId(id);
    try {
      await updateActionText(id, trimmed);
      setEditingActionId(null);
      await onRefresh();
    } finally {
      setBusyActionId(null);
    }
  }

  async function handleDeleteRecord(kind: 'review' | 'action', id: string) {
    setBusyActionId(id);
    try {
      await deleteRecord(kind, id);
      await onRefresh();
    } finally {
      setBusyActionId(null);
    }
  }

  async function handleRateReview(id: string, rating: HelpfulnessRating) {
    await updateReviewHelpfulness(id, rating);
    await onRefresh();
  }

  async function handleAddInsightAction() {
    if (!insight) return;
    setAddingInsightAction(true);
    try {
      await createQuickAction({
        category: insight.actionCategory,
        text: insight.suggestedAction,
        source: insight.source,
        localDate: state.localDate,
      });
      await onRefresh();
      setInsightAdded(true);
    } finally {
      setAddingInsightAction(false);
    }
  }

  const displayedReviews = (historyTab === 'today' ? todayMealReviews : weekMealReviews)
    .slice()
    .reverse();

  const insightActionAlreadySaved =
    Boolean(insight) &&
    state.actions.some(
      (a) =>
        !a.isDemoSample &&
        a.localDate === state.localDate &&
        a.text.trim().toLowerCase() === insight?.suggestedAction.trim().toLowerCase()
    );

  return (
    <div className="nu-layout wl-animate-in">
      {/* Top Daily Nutrition Rhythm Banner */}
      <section className="nu-summary-bar">
        <div className="nu-summary-left">
          <div className="nu-summary-kicker">
            <UtensilsIcon size={14} />
            <span>Nutrition Companion</span>
            <span className="wl-dot-sep">·</span>
            <span>{state.localDate}</span>
          </div>
          <h2 className="nu-summary-title">Calm, goal-aligned meals—no calorie counting</h2>
          <p className="nu-summary-goal">
            <TargetIcon size={14} />
            <span>{state.currentGoal.goalText}</span>
          </p>
          <div className="nu-context-pills">
            <span className="nu-chip">
              <strong>{todayMealReviews.length}</strong>{' '}
              {todayMealReviews.length === 1 ? 'meal' : 'meals'} logged today
            </span>
            <span className="nu-chip">
              <strong>
                {todayMealActionsDone}/{todayMealActions.length}
              </strong>{' '}
              meal actions done
            </span>
            <span className="nu-chip">
              <strong>{workouts7d}</strong> {workouts7d === 1 ? 'workout' : 'workouts'} (7d)
            </span>
          </div>
        </div>

        <div className="nu-summary-ring">
          <ProgressRing
            value={todayMealActions.length > 0 ? todayMealActionsDone : filledSlotCount}
            max={todayMealActions.length > 0 ? todayMealActions.length : 4}
            size={104}
            strokeWidth={9}
            color="#87B94A"
            centerText={
              todayMealActions.length > 0
                ? `${todayMealActionsDone}/${todayMealActions.length}`
                : `${filledSlotCount}/4`
            }
            centerSubtext={todayMealActions.length > 0 ? 'actions' : 'slots'}
            label={todayMealActions.length > 0 ? 'Meal Actions' : 'Meal Rhythm'}
          />
        </div>
      </section>

      {toastMessage && (
        <div className="alert alert-success" role="status">
          <div className="btn-row" style={{ justifyContent: 'space-between' }}>
            <span>{toastMessage}</span>
            <button type="button" className="btn btn-small" onClick={onGoToDashboard}>
              View Progress
            </button>
          </div>
        </div>
      )}

      <div className="nu-columns">
        {/* Left Main Workspace */}
        <div className="nu-col-main">
          {/* 1. Visual Meal Category Selector */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Today&apos;s Meals</h3>
                <p className="wl-card-sub">
                  Pick a meal to log naturally or review what you&apos;ve already saved today
                </p>
              </div>
              <span className="badge badge-accent">{filledSlotCount} / 4 slots logged</span>
            </div>

            <div className="nu-slot-grid">
              {MEAL_SLOTS.map((slot) => {
                const slotReviews = todayMealReviews.filter(
                  (r) =>
                    r.inputSummary.startsWith(slot.prefix) ||
                    ('altPrefix' in slot && r.inputSummary.startsWith(slot.altPrefix))
                );
                const latest = slotReviews[slotReviews.length - 1];
                const cleanText = latest
                  ? latest.inputSummary.replace(/^\[[^\]]+\]\s*/, '')
                  : null;
                const isSelected = selectedSlot === slot.id;

                return (
                  <button
                    key={slot.id}
                    type="button"
                    className={`nu-slot-card ${isSelected ? 'selected' : ''} ${latest ? 'logged' : ''}`}
                    onClick={() => handleSelectSlot(slot.id)}
                  >
                    <div className="nu-slot-img-wrap">
                      <img src={slot.image} alt={slot.alt} className="nu-slot-img" />
                      <span className={`wl-meal-status ${latest ? 'done' : ''}`}>
                        {latest ? (
                          <>
                            <CheckIcon size={11} /> Logged
                          </>
                        ) : (
                          slot.tagline
                        )}
                      </span>
                    </div>
                    <div className="nu-slot-info">
                      <div className="nu-slot-name-row">
                        <strong>{slot.label}</strong>
                        {slotReviews.length > 1 && (
                          <span className="wl-meal-count">×{slotReviews.length}</span>
                        )}
                      </div>
                      <span className="nu-slot-snippet">
                        {cleanText || 'Tap to describe your meal'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Conversational Natural Meal Composer */}
          <section className="wl-card nu-composer-card">
            <div className="wl-card-head" style={{ marginBottom: 14 }}>
              <div className="nu-composer-heading">
                <img
                  src={activeSlotMeta.image}
                  alt=""
                  aria-hidden="true"
                  className="nu-composer-avatar"
                />
                <div>
                  <h3 className="wl-card-title">Log {activeSlotMeta.label}</h3>
                  <p className="wl-card-sub">
                    Describe what you ate or plan to eat in plain words—DeepSeek adapts to your
                    goal and day
                  </p>
                </div>
              </div>

              <div className="wl-segmented" role="tablist" aria-label="Meal timing">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mealTiming === 'already_eaten'}
                  className={`wl-seg-btn ${mealTiming === 'already_eaten' ? 'active' : ''}`}
                  onClick={() => setMealTiming('already_eaten')}
                >
                  Already eaten
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mealTiming === 'planned_meal'}
                  className={`wl-seg-btn ${mealTiming === 'planned_meal' ? 'active' : ''}`}
                  onClick={() => setMealTiming('planned_meal')}
                >
                  Planned meal
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="nu-input-shell">
                <label htmlFor="nu-meal-input" className="nu-sr-only">
                  Describe your {activeSlotMeta.label.toLowerCase()}
                </label>
                <textarea
                  ref={composerRef}
                  id="nu-meal-input"
                  rows={3}
                  className="nu-natural-input"
                  placeholder={activeSlotMeta.placeholder}
                  value={mealDescription}
                  onChange={(e) => {
                    setMealDescription(e.target.value);
                    if (demoScenarioId) setDemoScenarioId('');
                  }}
                />
                <div className="nu-input-footer">
                  <div className="nu-quick-chips" aria-label="Quick meal ideas">
                    <span className="nu-quick-label">Try an example:</span>
                    {state.demoScenarios.map((sc) => (
                      <button
                        key={sc.id}
                        type="button"
                        className={`nu-example-chip ${demoScenarioId === sc.id ? 'active' : ''}`}
                        onClick={() => handleQuickPrompt(sc.id)}
                      >
                        {cleanScenarioLabel(sc.label).split('—')[0].trim()}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="nu-composer-bar">
                <div className="nu-ai-toggle-wrap">
                  {health?.liveDeepSeekEnabled ? (
                    <label className="nu-ai-switch">
                      <input
                        type="checkbox"
                        checked={useLiveDeepSeek}
                        onChange={(e) => setUseLiveDeepSeek(e.target.checked)}
                      />
                      <SparklesIcon size={14} />
                      <span>
                        <strong>DeepSeek AI</strong> ({health.deepSeekModel ?? 'deepseek-chat'})
                      </span>
                    </label>
                  ) : (
                    <span className="muted">Using structured local guidance</span>
                  )}
                </div>

                <button
                  type="submit"
                  className="wl-btn wl-btn-primary"
                  disabled={loadingDraft || (!mealDescription.trim() && !demoScenarioId)}
                >
                  <SparklesIcon size={15} />
                  <span>
                    {loadingDraft
                      ? health?.liveDeepSeekEnabled && useLiveDeepSeek
                        ? 'Asking DeepSeek...'
                        : 'Preparing guidance...'
                      : health?.liveDeepSeekEnabled && useLiveDeepSeek
                        ? `Get ${activeSlotMeta.label} Guidance`
                        : `Review ${activeSlotMeta.label}`}
                  </span>
                </button>
              </div>
            </form>

            {loadingDraft && (
              <div className="nu-loading-box" role="status" aria-live="polite">
                <div className="nu-loading-bar" style={{ width: '68%' }} />
                <div className="nu-loading-bar" style={{ width: '92%' }} />
                <span className="muted">
                  {health?.liveDeepSeekEnabled && useLiveDeepSeek
                    ? 'DeepSeek AI is reviewing your meal alongside your goal, earlier meals today, and recent workouts...'
                    : 'Generating structured local meal guidance...'}
                </span>
              </div>
            )}

            {reviewError && (
              <div className="alert alert-error" style={{ marginTop: 14, marginBottom: 0 }} role="alert">
                <div>{reviewError}</div>
                {health?.liveDeepSeekEnabled && useLiveDeepSeek && (
                  <button
                    type="button"
                    className="btn btn-small"
                    style={{ marginTop: 10 }}
                    onClick={() => void runGuidance(true)}
                  >
                    Continue with local guidance
                  </button>
                )}
              </div>
            )}
          </section>

          {/* 3. Interactive DeepSeek Guidance & Action Confirmation Card */}
          {draft && (
            <section className="wl-card nu-guidance-card wl-animate-in" aria-label="AI Meal Guidance">
              <div className="wl-card-head">
                <div>
                  <div className="badge-row" style={{ marginBottom: 6 }}>
                    <span
                      className={`badge ${draft.source === 'deepseek' ? 'badge-live' : 'badge-subtle'}`}
                    >
                      {draft.source === 'deepseek'
                        ? `DeepSeek AI · ${draft.model ?? 'deepseek-chat'}`
                        : 'Local guidance'}
                    </span>
                    <span className="badge badge-tone">
                      Coach: {TONE_LABELS[draft.effectiveTone]}
                    </span>
                    <span className="badge badge-subtle">
                      Goal v{draft.goalPlanSnapshot.versionNumber}
                    </span>
                  </div>
                  <h3 className="wl-card-title">Personalized Guidance for {activeSlotMeta.label}</h3>
                </div>
                <button
                  type="button"
                  className="btn btn-small btn-ghost"
                  onClick={() => setDraft(null)}
                >
                  Dismiss
                </button>
              </div>

              <div className="nu-coach-intro">{draft.coachIntro}</div>

              {draft.contextHighlights && draft.contextHighlights.length > 0 && (
                <div className="badge-row" style={{ marginBottom: 14 }}>
                  <span className="muted">Grounded in:</span>
                  {draft.contextHighlights.map((chip, idx) => (
                    <span key={idx} className="badge badge-subtle">
                      {chip}
                    </span>
                  ))}
                </div>
              )}

              {draft.guidance.observedFoods && draft.guidance.observedFoods.length > 0 && (
                <div className="nu-foods-row">
                  <span className="muted">Noted foods:</span>
                  {draft.guidance.observedFoods.map((food, idx) => (
                    <span key={idx} className="wl-tag">
                      {food}
                    </span>
                  ))}
                </div>
              )}

              {/* Follow-up clarification questions */}
              {draft.guidance.clarificationQuestions.length > 0 && (
                <div className="nu-followup-box">
                  <div className="nu-followup-title">
                    <MessageCircleIcon size={15} />
                    <span>Quick follow-up to sharpen this guidance</span>
                  </div>
                  <ul className="clean-list" style={{ marginBottom: 10 }}>
                    {draft.guidance.clarificationQuestions.map((q, idx) => (
                      <li key={idx}>{q}</li>
                    ))}
                  </ul>
                  <div className="nu-followup-input-row">
                    <input
                      type="text"
                      value={confirmedFoods}
                      onChange={(e) => setConfirmedFoods(e.target.value)}
                      placeholder="Confirm main foods or details (e.g., Tofu, rice, bok choy)"
                      aria-label="Confirm foods or details"
                    />
                    <button
                      type="button"
                      className="wl-btn wl-btn-outline wl-btn-sm"
                      disabled={loadingDraft}
                      onClick={() => void runGuidance(false)}
                    >
                      Refine guidance
                    </button>
                  </div>
                </div>
              )}

              <div className="grid-2" style={{ marginBottom: 16 }}>
                <div className="guidance-column">
                  <h4>What fits your goal</h4>
                  <ul className="clean-list">
                    {draft.guidance.fitsGoal.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div className="guidance-column">
                  <h4>Honest uncertainties</h4>
                  <ul className="clean-list">
                    {draft.guidance.uncertainties.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Interactive Action Suggestion Card (Accept / Edit / Dismiss) */}
              <div className="nu-action-suggest">
                <div className="nu-action-suggest-head">
                  <span className="nu-action-kicker">Suggested Next Step</span>
                  <button
                    type="button"
                    className="wl-link-btn"
                    onClick={() => setIsEditingDraftAction((v) => !v)}
                  >
                    {isEditingDraftAction ? 'Done editing' : 'Edit wording'}
                  </button>
                </div>

                {isEditingDraftAction ? (
                  <input
                    type="text"
                    className="nu-action-edit-input"
                    value={editableAction}
                    onChange={(e) => setEditableAction(e.target.value)}
                    aria-label="Edit suggested next action"
                  />
                ) : (
                  <p className="nu-action-suggest-text">{editableAction}</p>
                )}

                <div className="nu-action-footer">
                  <div className="btn-row">
                    <span className="muted">Helpful?</span>
                    <button
                      type="button"
                      className={`btn btn-small ${draftHelpfulness === 'helpful' ? 'btn-primary' : ''}`}
                      onClick={() =>
                        setDraftHelpfulness(draftHelpfulness === 'helpful' ? null : 'helpful')
                      }
                    >
                      Helpful
                    </button>
                    <button
                      type="button"
                      className={`btn btn-small ${draftHelpfulness === 'not_helpful' ? 'btn-primary' : ''}`}
                      onClick={() =>
                        setDraftHelpfulness(
                          draftHelpfulness === 'not_helpful' ? null : 'not_helpful'
                        )
                      }
                    >
                      Not helpful
                    </button>
                  </div>

                  <div className="btn-row">
                    <button
                      type="button"
                      className="wl-btn wl-btn-ghost wl-btn-sm"
                      onClick={() => setDraft(null)}
                    >
                      Dismiss
                    </button>
                    <button
                      type="button"
                      className="wl-btn wl-btn-primary wl-btn-sm"
                      disabled={savingDraft || !editableAction.trim()}
                      onClick={() => void handleAcceptDraft()}
                    >
                      <CheckIcon size={14} />
                      <span>{savingDraft ? 'Saving...' : 'Accept & Save Action'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* 4. Meal History (Today / Last 7 Days) */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Meal History</h3>
                <p className="wl-card-sub">
                  Review saved meals, update linked actions, or remove entries anytime
                </p>
              </div>
              <div className="wl-segmented" role="tablist" aria-label="Meal history window">
                <button
                  type="button"
                  role="tab"
                  aria-selected={historyTab === 'today'}
                  className={`wl-seg-btn ${historyTab === 'today' ? 'active' : ''}`}
                  onClick={() => setHistoryTab('today')}
                >
                  Today ({todayMealReviews.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={historyTab === 'week'}
                  className={`wl-seg-btn ${historyTab === 'week' ? 'active' : ''}`}
                  onClick={() => setHistoryTab('week')}
                >
                  Last 7 days ({weekMealReviews.length})
                </button>
              </div>
            </div>

            {displayedReviews.length === 0 ? (
              <div className="wl-empty">
                {historyTab === 'today'
                  ? 'No meals saved today yet. Select a meal card above and describe what you ate or planned.'
                  : 'No meals logged in the past 7 days yet.'}
              </div>
            ) : (
              <div className="nu-history-list">
                {displayedReviews.map((rev) => {
                  const slotInfo = slotMetaForSummary(rev.inputSummary);
                  const cleanSummary = rev.inputSummary.replace(/^\[[^\]]+\]\s*/, '');
                  const linkedAction = realMealActions.find((a) => a.id === rev.selectedActionId);

                  return (
                    <article key={rev.id} className="nu-history-item">
                      {slotInfo && (
                        <img
                          src={slotInfo.image}
                          alt={slotInfo.label}
                          className="nu-history-thumb"
                        />
                      )}
                      <div className="nu-history-body">
                        <div className="btn-row" style={{ justifyContent: 'space-between' }}>
                          <div className="badge-row">
                            <strong>{slotInfo ? slotInfo.label : 'Meal'}</strong>
                            <span className="badge badge-subtle">{rev.localDate}</span>
                            {rev.source === 'deepseek' && (
                              <span className="badge badge-live">DeepSeek AI</span>
                            )}
                          </div>
                          <button
                            type="button"
                            className="btn btn-small btn-ghost"
                            disabled={busyActionId === rev.id}
                            onClick={() => void handleDeleteRecord('review', rev.id)}
                          >
                            Delete
                          </button>
                        </div>

                        <p className="nu-history-summary">{cleanSummary}</p>

                        {linkedAction && (
                          <div className="nu-history-action-row">
                            <button
                              type="button"
                              className={`wl-task-check ${linkedAction.outcome === 'done' ? 'checked' : ''}`}
                              style={{ width: 22, height: 22 }}
                              disabled={busyActionId === linkedAction.id}
                              onClick={() =>
                                void handleToggleOutcome(
                                  linkedAction,
                                  linkedAction.outcome === 'done' ? 'not_recorded' : 'done'
                                )
                              }
                              aria-label="Toggle linked action completion"
                            >
                              {linkedAction.outcome === 'done' && <CheckIcon size={12} />}
                            </button>
                            <span
                              className={`nu-history-action-text ${linkedAction.outcome === 'done' ? 'done' : ''}`}
                            >
                              {linkedAction.text}
                            </span>
                          </div>
                        )}

                        <div className="btn-row" style={{ marginTop: 8 }}>
                          <button
                            type="button"
                            className={`btn btn-small ${rev.helpfulnessRating === 'helpful' ? 'btn-primary' : ''}`}
                            onClick={() =>
                              void handleRateReview(
                                rev.id,
                                rev.helpfulnessRating === 'helpful' ? null : 'helpful'
                              )
                            }
                          >
                            Helpful
                          </button>
                          <button
                            type="button"
                            className={`btn btn-small ${rev.helpfulnessRating === 'not_helpful' ? 'btn-primary' : ''}`}
                            onClick={() =>
                              void handleRateReview(
                                rev.id,
                                rev.helpfulnessRating === 'not_helpful' ? null : 'not_helpful'
                              )
                            }
                          >
                            Not helpful
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Companion Column */}
        <aside className="nu-col-side">
          {/* DeepSeek Daily Nutrition Insight */}
          <section className="wl-card wl-coach-card-hero" aria-label="Daily Nutrition Insight">
            <div className="wl-coach-top-row">
              <div className="wl-coach-top" style={{ marginBottom: 0 }}>
                <div className="wl-coach-avatar">
                  <SparklesIcon size={18} />
                </div>
                <div>
                  <h3 className="wl-coach-title">Daily Insight</h3>
                  <span className="wl-coach-badge">
                    {insight?.source === 'deepseek'
                      ? `DeepSeek AI · ${TONE_LABELS[state.effectiveTone]}`
                      : insight?.fallbackUsed
                        ? 'Local fallback'
                        : TONE_LABELS[state.effectiveTone]}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className={`wl-coach-refresh ${insightLoading ? 'spinning' : ''}`}
                disabled={insightLoading}
                onClick={() => void loadInsight(Boolean(health?.liveDeepSeekEnabled))}
                aria-label="Refresh daily nutrition insight"
                title="Refresh insight"
              >
                <RefreshIcon size={15} />
              </button>
            </div>

            {insightLoading ? (
              <div className="wl-coach-loading" role="status">
                <div className="wl-coach-shimmer" style={{ width: '74%' }} />
                <div className="wl-coach-shimmer" style={{ width: '96%' }} />
                <span className="wl-coach-loading-text">
                  Checking your meals, goal, and 7-day rhythm...
                </span>
              </div>
            ) : insightError ? (
              <div className="wl-coach-notice error" role="alert">
                <span>{insightError}</span>
                <button
                  type="button"
                  className="wl-tone-pill active"
                  onClick={() => void loadInsight(false)}
                >
                  Use local insight
                </button>
              </div>
            ) : insight ? (
              <div className="wl-insight-body" style={{ marginBottom: 0 }}>
                {insight.fallbackUsed && insight.aiError && (
                  <div className="wl-coach-notice" role="status">
                    <span>
                      <strong>DeepSeek unavailable:</strong> {insight.aiError}
                    </span>
                    <button
                      type="button"
                      className="wl-tone-pill"
                      onClick={() => void loadInsight(true)}
                    >
                      Retry DeepSeek
                    </button>
                  </div>
                )}

                <div className="wl-insight-headline">{insight.headline}</div>
                <p className="wl-coach-message">{insight.summary}</p>

                {insight.observations.length > 0 && (
                  <ul className="wl-insight-list">
                    {insight.observations.map((obs, idx) => (
                      <li key={idx}>{obs}</li>
                    ))}
                  </ul>
                )}

                <div className="wl-insight-action-box">
                  <div className="wl-insight-action-label">Suggested next step</div>
                  <div className="wl-insight-action-text">{insight.suggestedAction}</div>
                  <button
                    type="button"
                    className="wl-btn wl-btn-lime wl-btn-sm wl-btn-full"
                    disabled={addingInsightAction || insightActionAlreadySaved || insightAdded}
                    onClick={() => void handleAddInsightAction()}
                  >
                    {insightActionAlreadySaved || insightAdded ? (
                      <>
                        <CheckIcon size={14} />
                        <span>In Today&apos;s Plan</span>
                      </>
                    ) : addingInsightAction ? (
                      <span>Adding...</span>
                    ) : (
                      <>
                        <PlusIcon size={14} />
                        <span>Add to Today&apos;s Plan</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : null}
          </section>

          {/* Today's Meal Actions (Editable & Interactive) */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Today&apos;s Meal Actions</h3>
                <p className="wl-card-sub">
                  Check off, edit, or mark not today—updates Progress immediately
                </p>
              </div>
              <button
                type="button"
                className="wl-link-btn"
                onClick={onGoToDashboard}
              >
                <span>Progress</span>
                <ChevronRightIcon size={14} />
              </button>
            </div>

            {todayMealActions.length === 0 ? (
              <div className="wl-empty">
                No meal actions saved for today yet. Accept a DeepSeek suggestion to add one here.
              </div>
            ) : (
              <ul className="wl-task-list">
                {todayMealActions.map((action) => {
                  const isDone = action.outcome === 'done';
                  const isSkipped = action.outcome === 'not_today';
                  const isEditing = editingActionId === action.id;
                  const isBusy = busyActionId === action.id;

                  return (
                    <li
                      key={action.id}
                      className={`wl-task-item ${isDone ? 'done' : ''} ${isSkipped ? 'skipped' : ''}`}
                      style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                        <button
                          type="button"
                          className={`wl-task-check ${isDone ? 'checked' : ''}`}
                          disabled={isBusy}
                          onClick={() =>
                            void handleToggleOutcome(action, isDone ? 'not_recorded' : 'done')
                          }
                          aria-label={isDone ? 'Mark not recorded' : 'Mark done'}
                        >
                          {isDone && <CheckIcon size={14} />}
                        </button>

                        <div className="wl-task-content">
                          {isEditing ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                              <input
                                type="text"
                                className="nu-action-edit-input"
                                value={editingActionText}
                                onChange={(e) => setEditingActionText(e.target.value)}
                                aria-label="Edit meal action text"
                              />
                              <div className="btn-row">
                                <button
                                  type="button"
                                  className="btn btn-primary btn-small"
                                  disabled={isBusy || !editingActionText.trim()}
                                  onClick={() => void handleSaveEditedAction(action.id)}
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-small btn-ghost"
                                  onClick={() => setEditingActionId(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="wl-task-text">{action.text}</div>
                              <div className="wl-task-status-label">
                                {isDone
                                  ? 'Completed'
                                  : isSkipped
                                    ? 'Not today'
                                    : 'Open (unrecorded stays neutral)'}
                              </div>
                            </>
                          )}
                        </div>
                      </div>

                      {!isEditing && (
                        <div className="btn-row" style={{ justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className={`wl-pill-action ${isSkipped ? 'active' : ''}`}
                            disabled={isBusy}
                            onClick={() =>
                              void handleToggleOutcome(
                                action,
                                isSkipped ? 'not_recorded' : 'not_today'
                              )
                            }
                          >
                            Not today
                          </button>
                          <button
                            type="button"
                            className="wl-pill-action"
                            disabled={isBusy}
                            onClick={() => {
                              setEditingActionId(action.id);
                              setEditingActionText(action.text);
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="wl-pill-action"
                            disabled={isBusy}
                            onClick={() => void handleDeleteRecord('action', action.id)}
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
