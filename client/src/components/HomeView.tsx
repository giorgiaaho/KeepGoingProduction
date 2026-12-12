import { useCallback, useEffect, useState } from 'react';
import {
  createQuickAction,
  fetchDailyInsight,
  getBrowserLocalDate,
  saveCoachTone,
  updateActionOutcome,
} from '../api';
import type {
  ActionOutcome,
  AppStateResponse,
  DailyInsightResponse,
  EffectiveTone,
  MovementOutcome,
  NextActionRecord,
} from '../types';
import {
  ActivityIcon,
  CheckIcon,
  ChevronRightIcon,
  MessageCircleIcon,
  MoonIcon,
  PlusIcon,
  RefreshIcon,
  SparklesIcon,
  SunIcon,
  TargetIcon,
  UtensilsIcon,
} from './Icons';
import { ProgressRing } from './ProgressRing';
import { WeeklyProgressChart } from './WeeklyProgressChart';

export interface HomeNavigationRequest {
  page: 'home' | 'today' | 'dashboard' | 'plan' | 'coach';
  todayTab?: 'meals' | 'movement';
  mealSlot?: string;
  focusSection?: 'checkin';
}

interface HomeViewProps {
  state: AppStateResponse;
  onRefresh: () => Promise<void>;
  onNavigate: (req: HomeNavigationRequest) => void;
}

const TONE_META: Record<
  EffectiveTone,
  { label: string; bannerNote: string; coachPrompt: string }
> = {
  balanced: {
    label: 'Balanced',
    bannerNote: 'One calm, repeatable choice today keeps your momentum steady.',
    coachPrompt:
      'Want a quick check on a meal or workout plan? Share a brief note and we will pick one realistic next step together.',
  },
  tough_coach: {
    label: 'Tough coach',
    bannerNote: 'Skip perfection—lock in one clear step and follow through today.',
    coachPrompt:
      'Keep your routine sharp. Drop in your next meal or training plan and let us lock down one concrete action.',
  },
  supportive_bestie: {
    label: 'Supportive bestie',
    bannerNote: 'Small steps count just as much as big ones—meet yourself where you are today.',
    coachPrompt:
      'Checking in is already a win. Tell me what you are eating or planning today for a gentle, pressure-free next step.',
  },
};

const MOVEMENT_LABELS: Record<MovementOutcome, string> = {
  workout: 'Workout done',
  planned_rest: 'Planned rest',
  agreed_alternative: 'Alternative',
  discomfort_pause: 'Discomfort pause',
  not_completed: 'Not completed',
  not_recorded: 'Not recorded',
};

const MEAL_CATEGORIES = [
  {
    id: 'breakfast',
    label: 'Breakfast',
    prefix: '[Breakfast]',
    subtitle: 'Start steady',
    image: '/images/meal-breakfast.jpg',
    alt: 'Oatmeal bowl with fresh berries and mint on warm ceramic',
  },
  {
    id: 'lunch',
    label: 'Lunch',
    prefix: '[Lunch]',
    subtitle: 'Midday fuel',
    image: '/images/meal-lunch.jpg',
    alt: 'Balanced grain and greens bowl with chicken on warm linen',
  },
  {
    id: 'dinner',
    label: 'Dinner',
    prefix: '[Dinner]',
    subtitle: 'Evening nourish',
    image: '/images/meal-dinner.jpg',
    alt: 'Roasted salmon with quinoa and broccoli on stoneware plate',
  },
  {
    id: 'snacks',
    label: 'Snacks & Tea',
    prefix: '[Snacks]',
    altPrefix: '[Tea time]',
    subtitle: 'Light bites',
    image: '/images/meal-snack.jpg',
    alt: 'Yogurt bowl with figs, nuts, apple slices, and green tea',
  },
] as const;

function addDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return getBrowserLocalDate(dt);
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function formatFriendlyDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

export function HomeView({ state, onRefresh, onNavigate }: HomeViewProps) {
  const [optimisticOutcomes, setOptimisticOutcomes] = useState<Record<string, ActionOutcome>>({});
  const [savingActionId, setSavingActionId] = useState<string | null>(null);
  const [switchingTone, setSwitchingTone] = useState<EffectiveTone | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [barsReady, setBarsReady] = useState(false);

  // Personalized daily AI insight state
  const [insight, setInsight] = useState<DailyInsightResponse | null>(null);
  const [insightLoading, setInsightLoading] = useState(true);
  const [insightError, setInsightError] = useState<string | null>(null);
  const [addingInsightAction, setAddingInsightAction] = useState(false);
  const [insightAddedNotice, setInsightAddedNotice] = useState(false);

  const loadInsight = useCallback(
    async (useLiveDeepSeek = true) => {
      setInsightLoading(true);
      setInsightError(null);
      setInsightAddedNotice(false);
      try {
        const res = await fetchDailyInsight({
          localDate: state.localDate,
          useLiveDeepSeek,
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

  useEffect(() => {
    const id = requestAnimationFrame(() => setBarsReady(true));
    return () => cancelAnimationFrame(id);
  }, []);

  // Clear optimistic overrides once refreshed state catches up
  useEffect(() => {
    setOptimisticOutcomes({});
  }, [state.actions]);

  const realReviews = state.reviews.filter((r) => !r.isDemoSample);
  const realActions = state.actions.filter((a) => !a.isDemoSample);
  const realCheckIns = state.checkIns.filter((c) => !c.isDemoSample);

  const mergedActions: NextActionRecord[] = realActions.map((a) =>
    optimisticOutcomes[a.id] ? { ...a, outcome: optimisticOutcomes[a.id] } : a
  );

  const todayActions = mergedActions.filter((a) => a.localDate === state.localDate);
  const todayDoneActions = todayActions.filter((a) => a.outcome === 'done').length;
  const todayActionPct =
    todayActions.length > 0 ? Math.round((todayDoneActions / todayActions.length) * 100) : 0;

  const todayMealReviews = realReviews.filter(
    (r) => r.localDate === state.localDate && r.reviewType === 'meal'
  );
  const todayCheckIn = realCheckIns.find((c) => c.localDate === state.localDate) ?? null;

  // Last 7 days metrics (strictly from real saved records)
  const start7d = addDays(state.localDate, -6);
  const in7d = (d: string) => d >= start7d && d <= state.localDate;

  const actions7d = mergedActions.filter((a) => in7d(a.localDate));
  const loggedActions7d = actions7d.filter((a) => a.outcome !== 'not_recorded');
  const doneActions7d = loggedActions7d.filter((a) => a.outcome === 'done');

  const checkIns7d = realCheckIns.filter((c) => in7d(c.localDate));
  const workouts7d = checkIns7d.filter((c) => c.movementOutcome === 'workout').length;
  const restDays7d = checkIns7d.filter(
    (c) => c.movementOutcome === 'planned_rest' || c.movementOutcome === 'agreed_alternative'
  ).length;
  const pauses7d = checkIns7d.filter((c) => c.movementOutcome === 'discomfort_pause').length;

  const activeDaySet = new Set<string>();
  for (const r of realReviews) if (in7d(r.localDate)) activeDaySet.add(r.localDate);
  for (const a of mergedActions) if (in7d(a.localDate)) activeDaySet.add(a.localDate);
  for (const c of checkIns7d) activeDaySet.add(c.localDate);
  const activeDays7d = activeDaySet.size;

  const toneInfo = TONE_META[state.effectiveTone];

  async function handleToggleAction(action: NextActionRecord, nextOutcome: ActionOutcome) {
    setInlineError(null);
    setOptimisticOutcomes((prev) => ({ ...prev, [action.id]: nextOutcome }));
    setSavingActionId(action.id);
    try {
      await updateActionOutcome(action.id, nextOutcome);
      await onRefresh();
    } catch (err) {
      setOptimisticOutcomes((prev) => {
        const copy = { ...prev };
        delete copy[action.id];
        return copy;
      });
      setInlineError(err instanceof Error ? err.message : 'Could not update action status.');
    } finally {
      setSavingActionId(null);
    }
  }

  async function handleQuickToneSwitch(tone: EffectiveTone) {
    if (tone === state.effectiveTone) return;
    setInlineError(null);
    setSwitchingTone(tone);
    try {
      await saveCoachTone({ dailyOverride: tone, localDate: state.localDate });
      await onRefresh();
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Could not switch coaching tone.');
    } finally {
      setSwitchingTone(null);
    }
  }

  async function handleAddInsightAction() {
    if (!insight) return;
    setInlineError(null);
    setAddingInsightAction(true);
    try {
      await createQuickAction({
        category: insight.actionCategory,
        text: insight.suggestedAction,
        source: insight.source,
        localDate: state.localDate,
      });
      await onRefresh();
      setInsightAddedNotice(true);
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Could not add action to Today’s Plan.');
    } finally {
      setAddingInsightAction(false);
    }
  }

  const insightActionAlreadySaved =
    Boolean(insight) &&
    todayActions.some(
      (a) => a.text.trim().toLowerCase() === insight?.suggestedAction.trim().toLowerCase()
    );

  // Primary ring uses today's actions when present, otherwise 7-day logged actions
  const ringUsesToday = todayActions.length > 0;
  const ringDone = ringUsesToday ? todayDoneActions : doneActions7d.length;
  const ringDenom = ringUsesToday ? todayActions.length : loggedActions7d.length;

  return (
    <div className="wl-home">
      {inlineError && (
        <div className="wl-alert wl-alert-error" role="alert">
          {inlineError}
        </div>
      )}

      {/* 1. Welcome Hero Banner */}
      <section className="wl-hero wl-animate-in">
        <img
          src="/images/hero-wellness.jpg"
          alt="Fresh sunlit greens and herbal tea on a warm linen table"
          className="wl-hero-bg"
        />
        <div className="wl-hero-scrim" aria-hidden="true" />
        <div className="wl-hero-content">
          <div className="wl-hero-eyebrow">
            <SunIcon size={15} />
            <span>{formatFriendlyDate(state.localDate)}</span>
            <span className="wl-dot-sep">·</span>
            <span>Plan v{state.currentGoal.versionNumber}</span>
          </div>
          <h2 className="wl-hero-title">{getGreeting()}, let&apos;s keep going.</h2>
          <p className="wl-hero-subtitle">{toneInfo.bannerNote}</p>
          <p className="wl-hero-goal">
            <TargetIcon size={15} />
            <span>{state.currentGoal.goalText}</span>
          </p>
          <div className="wl-hero-actions">
            <button
              type="button"
              className="wl-btn wl-btn-primary"
              onClick={() => onNavigate({ page: 'today', todayTab: 'meals' })}
            >
              <UtensilsIcon size={16} />
              <span>Log a meal</span>
            </button>
            <button
              type="button"
              className="wl-btn wl-btn-surface"
              onClick={() =>
                onNavigate({ page: 'today', todayTab: 'meals', focusSection: 'checkin' })
              }
            >
              <MoonIcon size={16} />
              <span>{todayCheckIn ? 'Update evening check-in' : 'Evening check-in'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* 2. Key Daily Statistics Row */}
      <section className="wl-stats-grid wl-animate-in wl-delay-1" aria-label="Daily overview">
        <div className="wl-stat-card">
          <div className="wl-stat-top">
            <span className="wl-stat-label">Today&apos;s Actions</span>
            <span className="wl-stat-pill">
              {todayActions.length > 0 ? `${todayActionPct}%` : 'Ready'}
            </span>
          </div>
          <div className="wl-stat-figure">
            {todayDoneActions}
            <span className="wl-stat-denom"> / {todayActions.length}</span>
          </div>
          <div className="wl-bar-mini" aria-hidden="true">
            <div
              className="wl-bar-mini-fill"
              style={{ width: `${barsReady ? todayActionPct : 0}%` }}
            />
          </div>
          <div className="wl-stat-foot">
            {todayActions.length > 0
              ? `${todayActions.length - todayDoneActions} remaining today`
              : 'Save a meal or movement step'}
          </div>
        </div>

        <div className="wl-stat-card">
          <div className="wl-stat-top">
            <span className="wl-stat-label">Meals Logged</span>
            <span className="wl-stat-pill soft">Today</span>
          </div>
          <div className="wl-stat-figure">
            {todayMealReviews.length}
            <span className="wl-stat-denom">
              {' '}
              {todayMealReviews.length === 1 ? 'meal' : 'meals'}
            </span>
          </div>
          <div className="wl-bar-mini" aria-hidden="true">
            <div
              className="wl-bar-mini-fill accent-warm"
              style={{
                width: `${barsReady ? Math.min(100, Math.round((todayMealReviews.length / 3) * 100)) : 0}%`,
              }}
            />
          </div>
          <div className="wl-stat-foot">
            {todayMealReviews.length > 0
              ? 'Low-effort check-ins saved'
              : 'Quick log any meal below'}
          </div>
        </div>

        <div className="wl-stat-card">
          <div className="wl-stat-top">
            <span className="wl-stat-label">Evening Check-In</span>
            <span className="wl-stat-pill soft">
              {todayCheckIn?.motivationRating ? `${todayCheckIn.motivationRating}/5` : 'Pending'}
            </span>
          </div>
          <div className="wl-stat-figure compact">
            {todayCheckIn ? MOVEMENT_LABELS[todayCheckIn.movementOutcome] : 'Not yet logged'}
          </div>
          <div className="wl-mini-dots" aria-label="Today's motivation rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <span
                key={n}
                className={`wl-mini-dot ${
                  todayCheckIn?.motivationRating && n <= todayCheckIn.motivationRating
                    ? 'filled'
                    : ''
                }`}
              />
            ))}
          </div>
          <div className="wl-stat-foot">
            {todayCheckIn?.motivationRating
              ? `Motivation rated ${todayCheckIn.motivationRating} of 5`
              : 'Log movement & tomorrow motivation'}
          </div>
        </div>

        <div className="wl-stat-card">
          <div className="wl-stat-top">
            <span className="wl-stat-label">7-Day Rhythm</span>
            <span className="wl-stat-pill">{Math.round((activeDays7d / 7) * 100)}%</span>
          </div>
          <div className="wl-stat-figure">
            {activeDays7d}
            <span className="wl-stat-denom"> / 7 days</span>
          </div>
          <div className="wl-bar-mini" aria-hidden="true">
            <div
              className="wl-bar-mini-fill forest"
              style={{ width: `${barsReady ? Math.round((activeDays7d / 7) * 100) : 0}%` }}
            />
          </div>
          <div className="wl-stat-foot">Days with any saved activity</div>
        </div>
      </section>

      {/* 3. Main Desktop 2-Column Layout */}
      <div className="wl-home-columns wl-animate-in wl-delay-2">
        {/* Left Primary Column */}
        <div className="wl-col-main">
          {/* Today's Meals */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Today&apos;s Meals</h3>
                <p className="wl-card-sub">
                  Choose a meal slot for a calm, goal-aligned check-in—no calorie counting
                </p>
              </div>
              <button
                type="button"
                className="wl-link-btn"
                onClick={() => onNavigate({ page: 'today', todayTab: 'meals' })}
              >
                <span>Open meal log</span>
                <ChevronRightIcon size={16} />
              </button>
            </div>

            <div className="wl-meals-grid">
              {MEAL_CATEGORIES.map((cat) => {
                const matched = todayMealReviews.filter(
                  (r) =>
                    r.inputSummary.startsWith(cat.prefix) ||
                    ('altPrefix' in cat && r.inputSummary.startsWith(cat.altPrefix))
                );
                const latest = matched[matched.length - 1];
                const cleanSummary = latest
                  ? latest.inputSummary.replace(/^\[[^\]]+\]\s*/, '')
                  : null;

                return (
                  <article key={cat.id} className={`wl-meal-card ${latest ? 'logged' : ''}`}>
                    <div className="wl-meal-thumb-wrap">
                      <img src={cat.image} alt={cat.alt} className="wl-meal-thumb" />
                      <span className={`wl-meal-status ${latest ? 'done' : ''}`}>
                        {latest ? (
                          <>
                            <CheckIcon size={12} /> Logged
                          </>
                        ) : (
                          cat.subtitle
                        )}
                      </span>
                    </div>
                    <div className="wl-meal-body">
                      <div className="wl-meal-title-row">
                        <h4>{cat.label}</h4>
                        {matched.length > 1 && (
                          <span className="wl-meal-count">×{matched.length}</span>
                        )}
                      </div>
                      <p className="wl-meal-desc">
                        {cleanSummary || 'Ready for a quick note or photo'}
                      </p>
                      <button
                        type="button"
                        className="wl-meal-log-btn"
                        onClick={() =>
                          onNavigate({ page: 'today', todayTab: 'meals', mealSlot: cat.id })
                        }
                      >
                        <PlusIcon size={14} />
                        <span>{latest ? 'Log another' : `Log ${cat.label.split(' ')[0]}`}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Weekly Progress Chart */}
          <WeeklyProgressChart
            endDate={state.localDate}
            actions={mergedActions}
            reviews={realReviews}
            checkIns={realCheckIns}
          />

          {/* Today's Plan & Actionable Tasks */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Today&apos;s Plan</h3>
                <p className="wl-card-sub">
                  Check off next actions as you complete them—progress updates immediately
                </p>
              </div>
              <div className="wl-btn-group">
                <button
                  type="button"
                  className="wl-btn wl-btn-ghost wl-btn-sm"
                  onClick={() => onNavigate({ page: 'today', todayTab: 'meals' })}
                >
                  <PlusIcon size={14} /> Meal step
                </button>
                <button
                  type="button"
                  className="wl-btn wl-btn-ghost wl-btn-sm"
                  onClick={() => onNavigate({ page: 'today', todayTab: 'movement' })}
                >
                  <PlusIcon size={14} /> Movement
                </button>
              </div>
            </div>

            {state.currentGoal.exerciseRoutine && (
              <div className="wl-routine-strip">
                <div className="wl-routine-icon">
                  <ActivityIcon size={16} />
                </div>
                <div className="wl-routine-text">
                  <span className="wl-routine-kicker">Active routine</span>
                  <span>{state.currentGoal.exerciseRoutine}</span>
                </div>
                <button
                  type="button"
                  className="wl-link-btn"
                  onClick={() => onNavigate({ page: 'plan' })}
                >
                  Edit
                </button>
              </div>
            )}

            {todayActions.length === 0 ? (
              <div className="wl-empty">
                <p style={{ margin: '0 0 12px' }}>
                  No saved actions for today yet. Run a quick meal or exercise-plan review to add
                  one practical step.
                </p>
                <div className="wl-btn-group" style={{ justifyContent: 'center' }}>
                  <button
                    type="button"
                    className="wl-btn wl-btn-primary wl-btn-sm"
                    onClick={() => onNavigate({ page: 'today', todayTab: 'meals' })}
                  >
                    Start meal check-in
                  </button>
                  <button
                    type="button"
                    className="wl-btn wl-btn-outline wl-btn-sm"
                    onClick={() => onNavigate({ page: 'today', todayTab: 'movement' })}
                  >
                    Review movement plan
                  </button>
                </div>
              </div>
            ) : (
              <ul className="wl-task-list">
                {todayActions.map((action) => {
                  const isDone = action.outcome === 'done';
                  const isSkipped = action.outcome === 'not_today';
                  const isBusy = savingActionId === action.id;

                  return (
                    <li
                      key={action.id}
                      className={`wl-task-item ${isDone ? 'done' : ''} ${isSkipped ? 'skipped' : ''}`}
                    >
                      <button
                        type="button"
                        className={`wl-task-check ${isDone ? 'checked' : ''}`}
                        disabled={isBusy}
                        onClick={() =>
                          handleToggleAction(action, isDone ? 'not_recorded' : 'done')
                        }
                        aria-label={isDone ? `Mark "${action.text}" not recorded` : `Mark "${action.text}" done`}
                      >
                        {isDone && <CheckIcon size={14} />}
                      </button>

                      <div className="wl-task-content">
                        <div className="wl-task-text">{action.text}</div>
                        <div className="wl-task-meta">
                          <span className="wl-tag">
                            {action.category === 'meal' ? 'Meal' : 'Movement'}
                          </span>
                          <span className="wl-task-status-label">
                            {isDone
                              ? 'Completed'
                              : isSkipped
                                ? 'Not today'
                                : 'Open (unrecorded stays neutral)'}
                          </span>
                        </div>
                      </div>

                      <div className="wl-task-actions">
                        <button
                          type="button"
                          className={`wl-pill-action ${isSkipped ? 'active' : ''}`}
                          disabled={isBusy}
                          onClick={() =>
                            handleToggleAction(action, isSkipped ? 'not_recorded' : 'not_today')
                          }
                        >
                          Not today
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Right Companion Column */}
        <aside className="wl-col-side">
          {/* Activity Overview with Circular Progress Indicators */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Activity Overview</h3>
                <p className="wl-card-sub">Live indicators from your saved log</p>
              </div>
              <button
                type="button"
                className="wl-link-btn"
                onClick={() => onNavigate({ page: 'dashboard' })}
              >
                Details
              </button>
            </div>

            <div className="wl-rings-row">
              <ProgressRing
                value={ringDone}
                max={ringDenom || 1}
                color="#87B94A"
                centerText={ringDenom > 0 ? `${ringDone}/${ringDenom}` : '0/0'}
                centerSubtext={ringUsesToday ? 'today' : '7d logged'}
                label="Actions Done"
                caption={
                  ringUsesToday
                    ? 'Updates live as you check off tasks'
                    : 'Across logged opportunities (7d)'
                }
              />
              <ProgressRing
                value={activeDays7d}
                max={7}
                color="#183D32"
                centerText={`${activeDays7d}/7`}
                centerSubtext="days"
                label="Weekly Rhythm"
                caption="Days with a saved meal, action, or check-in"
              />
            </div>

            <div className="wl-activity-pills">
              <div className="wl-act-chip">
                <span>Workouts (7d)</span>
                <strong>{workouts7d}</strong>
              </div>
              <div className="wl-act-chip">
                <span>Planned rest</span>
                <strong>{restDays7d}</strong>
              </div>
              <div className="wl-act-chip">
                <span>Discomfort pause</span>
                <strong>{pauses7d}</strong>
              </div>
            </div>

            <button
              type="button"
              className="wl-btn wl-btn-outline wl-btn-full"
              onClick={() => onNavigate({ page: 'today', todayTab: 'movement' })}
            >
              <ActivityIcon size={16} />
              <span>Check movement &amp; routine</span>
            </button>
          </section>

          {/* AI Coach & Personalized Daily Insight Card */}
          <section className="wl-card wl-coach-card-hero" aria-label="Personalized Daily Insight">
            <div className="wl-coach-top-row">
              <div className="wl-coach-top" style={{ marginBottom: 0 }}>
                <div className="wl-coach-avatar">
                  <SparklesIcon size={18} />
                </div>
                <div>
                  <h3 className="wl-coach-title">Daily Wellness Insight</h3>
                  <span className="wl-coach-badge">
                    {insight?.source === 'deepseek'
                      ? `DeepSeek AI · ${toneInfo.label}`
                      : insight?.fallbackUsed
                        ? `Local fallback · ${toneInfo.label}`
                        : `${toneInfo.label}${state.overrideActive ? ' · Today only' : ' · Default'}`}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className={`wl-coach-refresh ${insightLoading ? 'spinning' : ''}`}
                disabled={insightLoading}
                onClick={() => void loadInsight(true)}
                aria-label="Refresh daily insight"
                title="Refresh insight"
              >
                <RefreshIcon size={15} />
              </button>
            </div>

            {insightLoading ? (
              <div className="wl-coach-loading" role="status" aria-live="polite">
                <div className="wl-coach-shimmer" style={{ width: '72%' }} />
                <div className="wl-coach-shimmer" style={{ width: '100%' }} />
                <div className="wl-coach-shimmer" style={{ width: '86%' }} />
                <span className="wl-coach-loading-text">
                  Reviewing your goal, meals, and 7-day log...
                </span>
              </div>
            ) : insightError ? (
              <div className="wl-coach-notice error" role="alert">
                <div>{insightError}</div>
                <div className="wl-btn-group" style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="wl-tone-pill active"
                    onClick={() => void loadInsight(true)}
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    className="wl-tone-pill"
                    onClick={() => void loadInsight(false)}
                  >
                    Use local insight
                  </button>
                </div>
              </div>
            ) : insight ? (
              <div className="wl-insight-body">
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

                {insight.contextHighlights.length > 0 && (
                  <div className="wl-insight-chips" aria-label="Context used">
                    {insight.contextHighlights.map((chip, idx) => (
                      <span key={idx} className="wl-insight-chip">
                        {chip}
                      </span>
                    ))}
                  </div>
                )}

                <div className="wl-insight-action-box">
                  <div className="wl-insight-action-label">
                    Suggested {insight.actionCategory === 'meal' ? 'meal' : 'movement'} step
                  </div>
                  <div className="wl-insight-action-text">{insight.suggestedAction}</div>
                  <button
                    type="button"
                    className="wl-btn wl-btn-lime wl-btn-sm wl-btn-full"
                    disabled={addingInsightAction || insightActionAlreadySaved || insightAddedNotice}
                    onClick={() => void handleAddInsightAction()}
                  >
                    {insightActionAlreadySaved || insightAddedNotice ? (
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

            <div className="wl-coach-switcher">
              <span className="wl-coach-switch-label">Adjust tone for today:</span>
              <div className="wl-tone-pills">
                {(['balanced', 'tough_coach', 'supportive_bestie'] as EffectiveTone[]).map(
                  (tone) => (
                    <button
                      key={tone}
                      type="button"
                      disabled={switchingTone !== null}
                      className={`wl-tone-pill ${state.effectiveTone === tone ? 'active' : ''}`}
                      onClick={() => handleQuickToneSwitch(tone)}
                    >
                      {switchingTone === tone ? '...' : TONE_META[tone].label}
                    </button>
                  )
                )}
              </div>
            </div>

            <div className="wl-coach-actions">
              <button
                type="button"
                className="wl-btn wl-btn-coach-ghost wl-btn-full"
                onClick={() => onNavigate({ page: 'today', todayTab: 'meals' })}
              >
                <MessageCircleIcon size={15} />
                <span>Log a meal with AI guidance</span>
              </button>
              <button
                type="button"
                className="wl-btn wl-btn-coach-ghost wl-btn-full"
                onClick={() => onNavigate({ page: 'coach' })}
              >
                <span>Compare coaching styles</span>
                <ChevronRightIcon size={15} />
              </button>
            </div>
          </section>

          {/* Motivational Botanical Illustration Card */}
          <section className="wl-card wl-motivation-card">
            <div className="wl-motivation-art-wrap">
              <img
                src="/images/botanical-motivation.jpg"
                alt="Botanical eucalyptus and olive leaves illustration"
                className="wl-motivation-art"
              />
            </div>
            <div className="wl-motivation-body">
              <span className="wl-motivation-kicker">Daily Reminder</span>
              <p className="wl-motivation-quote">
                &ldquo;Sustainable wellness isn&apos;t built on perfect days—it grows from honest
                check-ins, planned rest, and one doable step at a time.&rdquo;
              </p>
              <button
                type="button"
                className="wl-link-btn"
                onClick={() => onNavigate({ page: 'plan' })}
              >
                <span>Review my goal &amp; plan</span>
                <ChevronRightIcon size={15} />
              </button>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
