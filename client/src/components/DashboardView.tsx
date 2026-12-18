import { useEffect, useRef, useState } from 'react';
import {
  createQuickAction,
  deleteRecord,
  fetchDailyInsight,
  fetchProgressReflection,
  getBrowserLocalDate,
  resetLocalData,
  toggleDemoSamples,
  updateReviewHelpfulness,
} from '../api';
import type {
  ActionCategory,
  ActionOutcome,
  AppStateResponse,
  EffectiveTone,
  FeedbackSource,
  HealthStatus,
  HelpfulnessRating,
  MovementOutcome,
} from '../types';
import {
  ActivityIcon,
  BarChartIcon,
  CalendarIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  MoonIcon,
  PlusIcon,
  RefreshIcon,
  SparklesIcon,
  TargetIcon,
  UtensilsIcon,
} from './Icons';
import {
  ProgressActionsChart,
  ProgressMotivationChart,
  type ProgressRangeDays,
} from './ProgressCharts';
import { ProgressRing } from './ProgressRing';

interface DashboardViewProps {
  state: AppStateResponse;
  health: HealthStatus | null;
  onRefresh: () => Promise<void>;
  onGoToPlan?: () => void;
}

interface UnifiedInsight {
  headline: string;
  summary: string;
  patterns: string[];
  suggestedStep: string;
  actionCategory: ActionCategory;
  source: FeedbackSource;
  model: string | null;
  fallbackUsed: boolean;
  aiError?: string;
}

interface TimelineMilestone {
  id: string;
  date: string;
  sortKey: string;
  kind: 'action_done' | 'workout' | 'recovery' | 'goal_update';
  categoryLabel: string;
  title: string;
  detail?: string;
}

const MOVEMENT_LABELS: Record<MovementOutcome, string> = {
  workout: 'Workout',
  planned_rest: 'Planned rest',
  agreed_alternative: 'Agreed alternative',
  discomfort_pause: 'Discomfort pause',
  not_completed: 'Not completed',
  not_recorded: 'Not recorded',
};

const ACTION_OUTCOME_LABELS: Record<ActionOutcome, string> = {
  done: 'Done',
  not_today: 'Skipped',
  not_recorded: 'Pending',
};

const TONE_LABELS: Record<EffectiveTone, string> = {
  balanced: 'Balanced',
  tough_coach: 'Tough coach',
  supportive_bestie: 'Supportive bestie',
};

const RANGE_OPTIONS: Array<{ days: ProgressRangeDays; label: string }> = [
  { days: 1, label: 'Daily' },
  { days: 7, label: 'Weekly' },
  { days: 14, label: '14 Days' },
  { days: 30, label: 'Monthly' },
];

function addDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return getBrowserLocalDate(dt);
}

function formatReadableRange(startDate: string, endDate: string, rangeDays: ProgressRangeDays) {
  if (rangeDays === 1) {
    const [y, m, d] = endDate.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    });
  }
  return `${startDate} — ${endDate}`;
}

function formatDelta(current: number, previous: number, unit = ''): { text: string; tone: 'up' | 'down' | 'flat' } {
  const diff = current - previous;
  if (diff === 0) return { text: `Same as prev${unit ? ` ${unit}` : ''}`, tone: 'flat' };
  const sign = diff > 0 ? '+' : '';
  return {
    text: `${sign}${diff}${unit ? ` ${unit}` : ''} vs prev`,
    tone: diff > 0 ? 'up' : 'down',
  };
}

export function DashboardView({ state, health, onRefresh, onGoToPlan }: DashboardViewProps) {
  const [rangeDays, setRangeDays] = useState<ProgressRangeDays>(7);
  const [compareEnabled, setCompareEnabled] = useState(false);
  const [includeSamples, setIncludeSamples] = useState(false);
  const [logTab, setLogTab] = useState<'timeline' | 'records'>('timeline');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  // DeepSeek insight state
  const [insight, setInsight] = useState<UnifiedInsight | null>(null);
  const [insightLoading, setInsightLoading] = useState(false);
  const [insightError, setInsightError] = useState<string | null>(null);
  const [dismissedStep, setDismissedStep] = useState(false);
  const [editingStep, setEditingStep] = useState(false);
  const [stepDraft, setStepDraft] = useState('');
  const [savingStep, setSavingStep] = useState(false);
  const [stepSaved, setStepSaved] = useState(false);
  const requestSeqRef = useRef(0);

  const liveDeepSeekAvailable = Boolean(
    health?.liveDeepSeekEnabled && health?.deepSeekApiKeyConfigured
  );

  // Active & previous date windows (100% deterministic)
  const endDate = state.localDate;
  const startDate = addDays(endDate, -(rangeDays - 1));
  const prevEndDate = addDays(startDate, -1);
  const prevStartDate = addDays(prevEndDate, -(rangeDays - 1));

  const inRange = (d: string) => d >= startDate && d <= endDate;
  const inPrevRange = (d: string) => d >= prevStartDate && d <= prevEndDate;

  const hasSamples =
    state.reviews.some((r) => r.isDemoSample) ||
    state.actions.some((a) => a.isDemoSample) ||
    state.checkIns.some((c) => c.isDemoSample);

  const filterSample = <T extends { isDemoSample?: boolean }>(items: T[]) =>
    includeSamples ? items : items.filter((item) => !item.isDemoSample);

  const allReviews = filterSample(state.reviews);
  const allActions = filterSample(state.actions);
  const allCheckIns = filterSample(state.checkIns);

  // Current window records
  const goalChangesInRange = state.goalVersions.filter((g) => inRange(g.localDate));
  const reviewsInRange = allReviews.filter((r) => inRange(r.localDate));
  const actionsInRange = allActions.filter((a) => inRange(a.localDate));
  const checkInsInRange = allCheckIns.filter((c) => inRange(c.localDate));

  // Previous window records (for period comparison)
  const prevReviews = allReviews.filter((r) => inPrevRange(r.localDate));
  const prevActions = allActions.filter((a) => inPrevRange(a.localDate));
  const prevCheckIns = allCheckIns.filter((c) => inPrevRange(c.localDate));
  const hasPrevData =
    prevReviews.length > 0 || prevActions.length > 0 || prevCheckIns.length > 0;

  // Deterministic Nutrition metrics
  const mealActions = actionsInRange.filter((a) => a.category === 'meal');
  const mealLoggedOpportunities = mealActions.filter((a) => a.outcome !== 'not_recorded');
  const mealDone = mealActions.filter((a) => a.outcome === 'done');
  const mealUnknown = mealActions.filter((a) => a.outcome === 'not_recorded');
  const mealReviewsCount = reviewsInRange.filter((r) => r.reviewType === 'meal').length;

  // Deterministic Activity metrics
  const movementActions = actionsInRange.filter((a) => a.category === 'movement');
  const moveLoggedOpportunities = movementActions.filter((a) => a.outcome !== 'not_recorded');
  const moveDone = movementActions.filter((a) => a.outcome === 'done');
  const moveUnknown = movementActions.filter((a) => a.outcome === 'not_recorded');
  const exerciseReviewsCount = reviewsInRange.filter((r) => r.reviewType === 'exercise_plan').length;

  const movementCounts: Record<MovementOutcome, number> = {
    workout: 0,
    planned_rest: 0,
    agreed_alternative: 0,
    discomfort_pause: 0,
    not_completed: 0,
    not_recorded: 0,
  };
  for (const ci of checkInsInRange) {
    movementCounts[ci.movementOutcome] += 1;
  }

  const healthyMovementDays =
    movementCounts.workout +
    movementCounts.planned_rest +
    movementCounts.agreed_alternative +
    movementCounts.discomfort_pause;

  // Deterministic Habits & Overall metrics
  const totalActionsPlanned = actionsInRange.length;
  const totalActionsDone = actionsInRange.filter((a) => a.outcome === 'done').length;
  const totalActionsSkipped = actionsInRange.filter((a) => a.outcome === 'not_today').length;
  const totalActionsPending = actionsInRange.filter((a) => a.outcome === 'not_recorded').length;

  const prevActionsDone = prevActions.filter((a) => a.outcome === 'done').length;

  const ratedCheckIns = checkInsInRange.filter((c) => c.motivationRating !== null);
  const avgMotivationNum =
    ratedCheckIns.length > 0
      ? ratedCheckIns.reduce((sum, c) => sum + (c.motivationRating ?? 0), 0) / ratedCheckIns.length
      : null;

  const prevRatedCheckIns = prevCheckIns.filter((c) => c.motivationRating !== null);
  const prevAvgMotivationNum =
    prevRatedCheckIns.length > 0
      ? prevRatedCheckIns.reduce((sum, c) => sum + (c.motivationRating ?? 0), 0) /
        prevRatedCheckIns.length
      : null;

  const helpfulCount = reviewsInRange.filter((r) => r.helpfulnessRating === 'helpful').length;
  const notHelpfulCount = reviewsInRange.filter((r) => r.helpfulnessRating === 'not_helpful').length;
  const unratedCount = reviewsInRange.filter((r) => r.helpfulnessRating === null).length;

  const linkedActionIds = new Set(
    reviewsInRange.map((r) => r.selectedActionId).filter((id): id is string => Boolean(id))
  );
  const standaloneActions = actionsInRange.filter((a) => !linkedActionIds.has(a.id));

  // Build Milestones & Achievements Timeline strictly from saved data
  const timelineMilestones: TimelineMilestone[] = [
    ...actionsInRange
      .filter((a) => a.outcome === 'done')
      .map((a): TimelineMilestone => ({
        id: `act-${a.id}`,
        date: a.localDate,
        sortKey: a.createdAt,
        kind: 'action_done',
        categoryLabel: a.category === 'meal' ? 'Nutrition step completed' : 'Activity step completed',
        title: a.text,
      })),
    ...checkInsInRange
      .filter(
        (c) =>
          c.movementOutcome === 'workout' ||
          c.movementOutcome === 'planned_rest' ||
          c.movementOutcome === 'agreed_alternative'
      )
      .map((c): TimelineMilestone => ({
        id: `ci-${c.id}`,
        date: c.localDate,
        sortKey: c.createdAt,
        kind: c.movementOutcome === 'workout' ? 'workout' : 'recovery',
        categoryLabel:
          c.movementOutcome === 'workout'
            ? 'Workout check-in'
            : c.movementOutcome === 'planned_rest'
              ? 'Planned recovery honored'
              : 'Flexible alternative completed',
        title: MOVEMENT_LABELS[c.movementOutcome],
        detail: c.eveningNote || (c.motivationRating ? `Tomorrow motivation rated ${c.motivationRating}/5` : undefined),
      })),
    ...goalChangesInRange.map((g): TimelineMilestone => ({
      id: `goal-${g.id}`,
      date: g.localDate,
      sortKey: g.createdAt,
      kind: 'goal_update',
      categoryLabel: `Goal Plan v${g.versionNumber}`,
      title: g.goalText,
      detail: g.exerciseRoutine || undefined,
    })),
  ].sort((a, b) => (a.sortKey < b.sortKey ? 1 : -1));

  // Load DeepSeek Progress Analytics Interpretation
  async function loadInterpretation(useLive: boolean, targetRange: ProgressRangeDays = rangeDays) {
    const reqId = ++requestSeqRef.current;
    setInsightLoading(true);
    setInsightError(null);
    setDismissedStep(false);
    setEditingStep(false);
    setStepSaved(false);

    try {
      if (targetRange === 1) {
        const res = await fetchDailyInsight({
          localDate: state.localDate,
          useLiveDeepSeek: useLive,
        });
        if (reqId !== requestSeqRef.current) return;
        setInsight({
          headline: res.headline,
          summary: res.summary,
          patterns: res.observations,
          suggestedStep: res.suggestedAction,
          actionCategory: res.actionCategory,
          source: res.source,
          model: res.model,
          fallbackUsed: res.fallbackUsed,
          aiError: res.aiError,
        });
        setStepDraft(res.suggestedAction);
      } else {
        const res = await fetchProgressReflection({
          rangeDays: targetRange,
          localDate: state.localDate,
          useLiveDeepSeek: useLive,
        });
        if (reqId !== requestSeqRef.current) return;
        setInsight({
          headline: res.headline,
          summary: res.summary,
          patterns: res.patterns,
          suggestedStep: res.suggestedAdjustment,
          actionCategory: res.actionCategory,
          source: res.source,
          model: res.model,
          fallbackUsed: res.fallbackUsed,
          aiError: res.aiError,
        });
        setStepDraft(res.suggestedAdjustment);
      }
    } catch (err) {
      if (reqId !== requestSeqRef.current) return;
      setInsightError(
        err instanceof Error ? err.message : 'Unable to generate progress interpretation right now.'
      );
    } finally {
      if (reqId === requestSeqRef.current) {
        setInsightLoading(false);
      }
    }
  }

  useEffect(() => {
    void loadInterpretation(liveDeepSeekAvailable, rangeDays);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeDays, state.localDate, liveDeepSeekAvailable]);

  async function handleAcceptStep() {
    if (!insight) return;
    const text = (editingStep ? stepDraft : insight.suggestedStep).trim();
    if (!text) return;
    setSavingStep(true);
    setInsightError(null);
    try {
      await createQuickAction({
        category: insight.actionCategory,
        text,
        source: insight.source,
        localDate: state.localDate,
      });
      setStepSaved(true);
      setEditingStep(false);
      await onRefresh();
    } catch (err) {
      setInsightError(err instanceof Error ? err.message : 'Could not save next step.');
    } finally {
      setSavingStep(false);
    }
  }

  async function handleSampleAction(action: 'load' | 'clear') {
    setBusy(true);
    setStatusError(null);
    try {
      await toggleDemoSamples(action);
      setIncludeSamples(action === 'load');
      await onRefresh();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not update sample entries.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(kind: 'review' | 'action' | 'checkin', id: string) {
    setBusy(true);
    setStatusError(null);
    try {
      await deleteRecord(kind, id);
      await onRefresh();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not delete record.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRateReview(id: string, rating: HelpfulnessRating) {
    setStatusError(null);
    try {
      await updateReviewHelpfulness(id, rating);
      await onRefresh();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not save helpfulness rating.');
    }
  }

  async function handleReset() {
    setBusy(true);
    setStatusError(null);
    try {
      await resetLocalData();
      setConfirmResetOpen(false);
      await onRefresh();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not reset local data.');
    } finally {
      setBusy(false);
    }
  }

  const actionsDelta = formatDelta(totalActionsDone, prevActionsDone);
  const checkInsDelta = formatDelta(checkInsInRange.length, prevCheckIns.length, 'days');
  const reviewsDelta = formatDelta(reviewsInRange.length, prevReviews.length);

  return (
    <div className="pr-layout wl-animate-in">
      {/* 1. Editorial Wellness Analytics Header */}
      <section className="wl-card pr-header-card">
        <div className="pr-header-top">
          <div>
            <div className="pr-kicker">
              <BarChartIcon size={14} />
              <span>Personal Wellness Analytics</span>
              <span className="wl-dot-sep">·</span>
              <span>Plan v{state.currentGoal.versionNumber}</span>
            </div>
            <h2 className="pr-title">Your progress at a calm glance</h2>
            <p className="pr-subtitle">
              <CalendarIcon size={14} />
              <span>{formatReadableRange(startDate, endDate, rangeDays)}</span>
              <span className="wl-dot-sep">·</span>
              <span>Deterministic counts from your saved meals, activities, and check-ins</span>
            </p>
          </div>

          <div className="pr-controls">
            <div className="hb-filter-tabs" role="tablist" aria-label="Progress time period">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.days}
                  type="button"
                  role="tab"
                  aria-selected={rangeDays === opt.days}
                  className={`hb-tab-btn ${rangeDays === opt.days ? 'active' : ''}`}
                  onClick={() => setRangeDays(opt.days)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className={`pr-compare-btn ${compareEnabled ? 'active' : ''}`}
              aria-pressed={compareEnabled}
              onClick={() => setCompareEnabled((prev) => !prev)}
            >
              <span>Compare previous {rangeDays === 1 ? 'day' : `${rangeDays}d`}</span>
            </button>
          </div>
        </div>

        {/* Period Comparison Strip (only shows deltas when real prior data exists) */}
        {compareEnabled && (
          <div className="pr-compare-panel" role="region" aria-label="Period comparison">
            {!hasPrevData ? (
              <div className="pr-compare-empty">
                Not enough history in the previous window ({prevStartDate} — {prevEndDate}) to
                compare yet. Keep logging naturally and comparison trends will appear automatically.
              </div>
            ) : (
              <div className="pr-compare-grid">
                <div className="pr-compare-item">
                  <span className="pr-compare-label">Completed Actions</span>
                  <div className="pr-compare-vals">
                    <strong>{totalActionsDone}</strong>
                    <span className={`pr-delta tone-${actionsDelta.tone}`}>
                      {actionsDelta.text} ({prevActionsDone})
                    </span>
                  </div>
                </div>
                <div className="pr-compare-item">
                  <span className="pr-compare-label">Check-Ins Saved</span>
                  <div className="pr-compare-vals">
                    <strong>{checkInsInRange.length}</strong>
                    <span className={`pr-delta tone-${checkInsDelta.tone}`}>
                      {checkInsDelta.text} ({prevCheckIns.length})
                    </span>
                  </div>
                </div>
                <div className="pr-compare-item">
                  <span className="pr-compare-label">Meal &amp; Activity Reviews</span>
                  <div className="pr-compare-vals">
                    <strong>{reviewsInRange.length}</strong>
                    <span className={`pr-delta tone-${reviewsDelta.tone}`}>
                      {reviewsDelta.text} ({prevReviews.length})
                    </span>
                  </div>
                </div>
                <div className="pr-compare-item">
                  <span className="pr-compare-label">Average Motivation</span>
                  <div className="pr-compare-vals">
                    <strong>
                      {avgMotivationNum !== null ? `${avgMotivationNum.toFixed(1)}/5` : 'Not rated'}
                    </strong>
                    <span className="pr-delta tone-flat">
                      {prevAvgMotivationNum !== null
                        ? `Prev: ${prevAvgMotivationNum.toFixed(1)}/5`
                        : 'Prev: Not rated'}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {statusError && (
        <div className="wl-alert wl-alert-error" role="alert">
          {statusError}
        </div>
      )}

      {/* 2. Three-Pillar Consistency Cards (Nutrition, Activity, Habits) */}
      <section className="pr-pillars-grid" aria-label="Consistency across Nutrition, Activity, and Habits">
        <article className="wl-card pr-pillar-card">
          <div className="pr-pillar-info">
            <div className="pr-pillar-kicker">
              <UtensilsIcon size={14} />
              <span>Nutrition</span>
            </div>
            <div className="pr-pillar-stat">
              {mealLoggedOpportunities.length > 0
                ? `${mealDone.length} / ${mealLoggedOpportunities.length}`
                : `${mealDone.length} / ${mealActions.length}`}
            </div>
            <p className="pr-pillar-sub">
              {mealLoggedOpportunities.length > 0
                ? 'Meal actions completed of logged'
                : 'Meal actions completed'}
            </p>
            <div className="pr-pillar-chips">
              <span className="pr-mini-chip">{mealReviewsCount} meal reviews</span>
              <span className="pr-mini-chip">{mealUnknown.length} pending</span>
            </div>
          </div>
          <ProgressRing
            value={mealDone.length}
            max={Math.max(mealActions.length, 1)}
            size={84}
            strokeWidth={7}
            color="#87B94A"
            centerText={`${mealDone.length}/${mealActions.length}`}
            centerSubtext="done"
            label="Nutrition"
          />
        </article>

        <article className="wl-card pr-pillar-card">
          <div className="pr-pillar-info">
            <div className="pr-pillar-kicker">
              <ActivityIcon size={14} />
              <span>Activity</span>
            </div>
            <div className="pr-pillar-stat">
              {moveLoggedOpportunities.length > 0
                ? `${moveDone.length} / ${moveLoggedOpportunities.length}`
                : `${moveDone.length} / ${movementActions.length}`}
            </div>
            <p className="pr-pillar-sub">
              {movementCounts.workout} workout{movementCounts.workout === 1 ? '' : 's'} ·{' '}
              {movementCounts.planned_rest + movementCounts.agreed_alternative} planned rest/alt
            </p>
            <div className="pr-pillar-chips">
              <span className="pr-mini-chip">{exerciseReviewsCount} routine checks</span>
              <span className="pr-mini-chip">{moveUnknown.length} pending</span>
            </div>
          </div>
          <ProgressRing
            value={moveDone.length}
            max={Math.max(movementActions.length, 1)}
            size={84}
            strokeWidth={7}
            color="#183D32"
            centerText={`${moveDone.length}/${movementActions.length}`}
            centerSubtext="done"
            label="Activity"
          />
        </article>

        <article className="wl-card pr-pillar-card">
          <div className="pr-pillar-info">
            <div className="pr-pillar-kicker">
              <MoonIcon size={14} />
              <span>Habits &amp; Check-Ins</span>
            </div>
            <div className="pr-pillar-stat">
              {checkInsInRange.length} / {rangeDays}
            </div>
            <p className="pr-pillar-sub">
              Days checked in ·{' '}
              {avgMotivationNum !== null
                ? `Avg motivation ${avgMotivationNum.toFixed(1)}/5`
                : 'Motivation not rated'}
            </p>
            <div className="pr-pillar-chips">
              <span className="pr-mini-chip">{totalActionsDone} total done</span>
              <span className="pr-mini-chip">{totalActionsSkipped} skipped</span>
            </div>
          </div>
          <ProgressRing
            value={checkInsInRange.length}
            max={rangeDays}
            size={84}
            strokeWidth={7}
            color="#5C8F36"
            centerText={`${Math.round((checkInsInRange.length / rangeDays) * 100)}%`}
            centerSubtext="days"
            label="Check-Ins"
          />
        </article>
      </section>

      {/* 3. Interactive Visual Charts (Completed vs Planned + Motivation Trend) */}
      <section className="pr-charts-grid">
        <ProgressActionsChart
          rangeDays={rangeDays}
          endDate={endDate}
          actions={actionsInRange}
          checkIns={checkInsInRange}
          reviews={reviewsInRange}
        />
        <ProgressMotivationChart
          rangeDays={rangeDays}
          endDate={endDate}
          checkIns={checkInsInRange}
        />
      </section>

      {/* 4. DeepSeek Personal Wellness Interpretation */}
      <section className="pr-ai-card" aria-label="DeepSeek progress interpretation">
        <div className="pr-ai-top">
          <div>
            <div className="hb-ai-kicker">
              <SparklesIcon size={13} />
              <span>
                {insight?.source === 'deepseek'
                  ? `DeepSeek Interpretation (${insight.model ?? 'deepseek-chat'})`
                  : insight?.fallbackUsed
                    ? 'Local Progress Reflection (Fallback)'
                    : 'Progress Interpretation'}
              </span>
              <span className="wl-dot-sep">·</span>
              <span>{rangeDays === 1 ? 'Daily' : `${rangeDays}-Day Window`}</span>
            </div>
            <h3 className="pr-ai-title">What’s improving &amp; where to focus gently</h3>
          </div>

          <button
            type="button"
            className="hb-ai-ghost-btn"
            disabled={insightLoading}
            onClick={() => void loadInterpretation(liveDeepSeekAvailable, rangeDays)}
          >
            <RefreshIcon size={13} className={insightLoading ? 'spinning' : ''} />
            <span style={{ marginLeft: 6 }}>
              {insightLoading ? 'Analyzing…' : 'Refresh insight'}
            </span>
          </button>
        </div>

        {insightLoading ? (
          <div className="hb-ai-skeleton" aria-label="Analyzing progress with DeepSeek">
            <div className="hb-sk-line wide" />
            <div className="hb-sk-line" />
            <div className="hb-sk-line short" />
          </div>
        ) : insightError ? (
          <div className="hb-ai-error-box" role="alert">
            <p>{insightError}</p>
            <div className="wl-btn-group">
              <button
                type="button"
                className="hb-ai-light-btn"
                onClick={() => void loadInterpretation(liveDeepSeekAvailable, rangeDays)}
              >
                Retry DeepSeek
              </button>
              <button
                type="button"
                className="hb-ai-ghost-btn"
                onClick={() => void loadInterpretation(false, rangeDays)}
              >
                Use local reflection
              </button>
            </div>
          </div>
        ) : insight ? (
          <div className="pr-ai-grid">
            <div className="pr-ai-narrative">
              {insight.fallbackUsed && insight.aiError && (
                <div className="hb-ai-fallback-pill" style={{ marginBottom: 8 }}>
                  DeepSeek unavailable ({insight.aiError}) — showing deterministic local reflection.
                </div>
              )}
              <h4 className="hb-ai-headline">{insight.headline}</h4>
              <p className="hb-ai-summary">{insight.summary}</p>
              {insight.patterns.length > 0 && (
                <ul className="hb-ai-bullets">
                  {insight.patterns.map((p, idx) => (
                    <li key={idx}>{p}</li>
                  ))}
                </ul>
              )}
              <p className="pr-ai-disclaimer">
                All numbers above are calculated deterministically from your saved records; AI is
                used only to interpret patterns and suggest next steps.
              </p>
            </div>

            <div className="pr-ai-action-col">
              {!dismissedStep && insight.suggestedStep ? (
                <div className="hb-ai-suggestion" style={{ marginTop: 0 }}>
                  <span className="hb-ai-sug-label">
                    Achievable {insight.actionCategory} next step
                  </span>
                  {editingStep ? (
                    <div className="hb-ai-edit-wrap">
                      <textarea
                        rows={3}
                        className="hb-ai-edit-input"
                        value={stepDraft}
                        onChange={(e) => setStepDraft(e.target.value)}
                        maxLength={240}
                        aria-label="Edit suggested next step"
                      />
                    </div>
                  ) : (
                    <p className="hb-ai-sug-text">{insight.suggestedStep}</p>
                  )}

                  {stepSaved ? (
                    <div className="hb-ai-saved-pill" role="status">
                      <CheckCircleIcon size={14} />
                      <span>Added to Today&apos;s Plan</span>
                    </div>
                  ) : (
                    <div className="hb-ai-sug-actions">
                      <button
                        type="button"
                        className="hb-ai-light-btn"
                        disabled={savingStep || (editingStep && !stepDraft.trim())}
                        onClick={() => void handleAcceptStep()}
                      >
                        <PlusIcon size={13} />
                        <span>{savingStep ? 'Saving…' : 'Accept & Save'}</span>
                      </button>
                      <button
                        type="button"
                        className="hb-ai-ghost-btn"
                        onClick={() => {
                          if (!editingStep) setStepDraft(insight.suggestedStep);
                          setEditingStep(!editingStep);
                        }}
                      >
                        {editingStep ? 'Cancel' : 'Edit'}
                      </button>
                      <button
                        type="button"
                        className="hb-ai-ghost-btn"
                        onClick={() => setDismissedStep(true)}
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="hb-ai-dismissed">
                  <span>Next-step suggestion dismissed.</span>
                  <button
                    type="button"
                    className="hb-ai-link-btn"
                    onClick={() => setDismissedStep(false)}
                  >
                    Show again
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </section>

      {/* 5. Bottom Analytics Workspace: Timeline / Records + Goal History & Outcome Breakdown */}
      <div className="pr-bottom-grid">
        {/* Left: Achievements Timeline & Full Activity Log */}
        <section className="wl-card">
          <div className="wl-card-head">
            <div>
              <h3 className="wl-card-title">
                {logTab === 'timeline'
                  ? 'Achievements & Completed Timeline'
                  : 'Complete Activity Log'}
              </h3>
              <p className="wl-card-sub">
                {logTab === 'timeline'
                  ? 'Completed actions, workouts, honored recovery days, and plan milestones'
                  : 'Manage individual saved reviews, actions, and check-ins'}
              </p>
            </div>
            <div className="hb-filter-tabs" role="tablist" aria-label="Progress history mode">
              <button
                type="button"
                role="tab"
                aria-selected={logTab === 'timeline'}
                className={`hb-tab-btn ${logTab === 'timeline' ? 'active' : ''}`}
                onClick={() => setLogTab('timeline')}
              >
                Timeline ({timelineMilestones.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={logTab === 'records'}
                className={`hb-tab-btn ${logTab === 'records' ? 'active' : ''}`}
                onClick={() => setLogTab('records')}
              >
                All Records ({reviewsInRange.length + actionsInRange.length + checkInsInRange.length})
              </button>
            </div>
          </div>

          {logTab === 'timeline' ? (
            timelineMilestones.length === 0 ? (
              <div className="wl-empty">
                No completed actions, workout/recovery check-ins, or goal milestones in this{' '}
                {rangeDays === 1 ? 'day' : `${rangeDays}-day window`} yet. Check off a habit or log
                a recovery day to populate your timeline.
              </div>
            ) : (
              <ol className="pr-timeline">
                {timelineMilestones.map((item) => (
                  <li key={item.id} className={`pr-tl-item kind-${item.kind}`}>
                    <span className="pr-tl-dot" aria-hidden="true" />
                    <div className="pr-tl-body">
                      <div className="pr-tl-meta">
                        <strong>{item.date}</strong>
                        <span className={`pr-tl-badge kind-${item.kind}`}>
                          {item.categoryLabel}
                        </span>
                      </div>
                      <p className="pr-tl-title">{item.title}</p>
                      {item.detail && <p className="pr-tl-detail">{item.detail}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            )
          ) : reviewsInRange.length === 0 &&
            standaloneActions.length === 0 &&
            checkInsInRange.length === 0 ? (
            <div className="wl-empty">
              No reviews, actions, or check-ins saved in this date range yet.
            </div>
          ) : (
            <div className="pr-records-stack">
              {reviewsInRange
                .slice()
                .reverse()
                .map((rev) => {
                  const linkedAction = actionsInRange.find((a) => a.id === rev.selectedActionId);
                  return (
                    <article key={rev.id} className="hb-history-item">
                      <div className="hb-history-top">
                        <div className="badge-row">
                          <strong>{rev.localDate}</strong>
                          <span className="badge badge-accent">
                            {rev.reviewType === 'meal' ? 'Meal' : 'Exercise plan'}
                          </span>
                          <span className="badge badge-tone">
                            {TONE_LABELS[rev.effectiveTone]}
                          </span>
                          <span className="badge badge-subtle">
                            Goal v{rev.goalPlanSnapshot.versionNumber}
                          </span>
                          {rev.isDemoSample && <span className="badge badge-subtle">Sample</span>}
                        </div>
                        <button
                          type="button"
                          className="hb-mini-btn danger"
                          disabled={busy}
                          onClick={() => void handleDelete('review', rev.id)}
                        >
                          Delete
                        </button>
                      </div>

                      <p className="hb-history-note">{rev.inputSummary}</p>

                      {linkedAction && (
                        <div className="pr-linked-action">
                          <div>
                            <span className="hb-field-note">Next action: </span>
                            <strong>{linkedAction.text}</strong>{' '}
                            <span className="badge badge-tone">
                              {ACTION_OUTCOME_LABELS[linkedAction.outcome]}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="hb-mini-btn danger"
                            disabled={busy}
                            onClick={() => void handleDelete('action', linkedAction.id)}
                          >
                            Remove
                          </button>
                        </div>
                      )}

                      <div className="pr-rate-row">
                        <span className="hb-field-note">Guidance helpful?</span>
                        <button
                          type="button"
                          className={`hb-mini-btn ${rev.helpfulnessRating === 'helpful' ? 'active' : ''}`}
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
                          className={`hb-mini-btn ${rev.helpfulnessRating === 'not_helpful' ? 'active' : ''}`}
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
                    </article>
                  );
                })}

              {standaloneActions.length > 0 && (
                <div className="pr-record-group">
                  <h4>Saved Habit &amp; Action Steps</h4>
                  {standaloneActions
                    .slice()
                    .reverse()
                    .map((action) => (
                      <article key={action.id} className="hb-history-item">
                        <div className="hb-history-top">
                          <div className="badge-row">
                            <strong>{action.localDate}</strong>
                            <span className="badge badge-accent">
                              {action.category === 'meal' ? 'Meal' : 'Movement'}
                            </span>
                            <span className="badge badge-tone">
                              {ACTION_OUTCOME_LABELS[action.outcome]}
                            </span>
                            {action.isDemoSample && (
                              <span className="badge badge-subtle">Sample</span>
                            )}
                          </div>
                          <button
                            type="button"
                            className="hb-mini-btn danger"
                            disabled={busy}
                            onClick={() => void handleDelete('action', action.id)}
                          >
                            Delete
                          </button>
                        </div>
                        <p className="hb-history-note">{action.text}</p>
                      </article>
                    ))}
                </div>
              )}

              {checkInsInRange.length > 0 && (
                <div className="pr-record-group">
                  <h4>Evening Check-Ins</h4>
                  {checkInsInRange
                    .slice()
                    .reverse()
                    .map((ci) => (
                      <article key={ci.id} className="hb-history-item">
                        <div className="hb-history-top">
                          <div className="badge-row">
                            <strong>{ci.localDate}</strong>
                            <span className="badge badge-tone">
                              {MOVEMENT_LABELS[ci.movementOutcome]}
                            </span>
                            <span className="hb-field-note">
                              Motivation:{' '}
                              {ci.motivationRating !== null
                                ? `${ci.motivationRating}/5`
                                : 'Skipped'}
                            </span>
                            {ci.isDemoSample && <span className="badge badge-subtle">Sample</span>}
                          </div>
                          <button
                            type="button"
                            className="hb-mini-btn danger"
                            disabled={busy}
                            onClick={() => void handleDelete('checkin', ci.id)}
                          >
                            Delete
                          </button>
                        </div>
                        {ci.eveningNote && <p className="hb-history-note">{ci.eveningNote}</p>}
                      </article>
                    ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Right: Goal Evolution, Movement/Helpfulness Breakdown & Data/Privacy */}
        <aside className="pr-side-stack">
          {/* Historical Goal Progress */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Goal Progress History</h3>
                <p className="wl-card-sub">
                  {state.goalVersions.length} plan version
                  {state.goalVersions.length === 1 ? '' : 's'} saved
                </p>
              </div>
              {onGoToPlan && (
                <button type="button" className="wl-link-btn" onClick={onGoToPlan}>
                  <span>My Plan</span>
                  <ChevronRightIcon size={14} />
                </button>
              )}
            </div>

            <div className="pr-goal-list">
              {state.goalVersions
                .slice()
                .reverse()
                .map((ver) => {
                  const isActive = ver.id === state.currentGoal.id;
                  const verReviews = allReviews.filter(
                    (r) => r.goalPlanSnapshot.versionId === ver.id
                  ).length;
                  const verActions = allActions.filter((a) => a.goalPlanVersionId === ver.id);
                  const verDone = verActions.filter((a) => a.outcome === 'done').length;

                  return (
                    <article
                      key={ver.id}
                      className={`pr-goal-item ${isActive ? 'is-active' : ''}`}
                    >
                      <div className="pr-goal-head">
                        <div className="badge-row">
                          <span className="pr-goal-ver">
                            <TargetIcon size={13} />
                            <span>v{ver.versionNumber}</span>
                          </span>
                          {isActive && <span className="badge badge-accent">Active</span>}
                          {ver.isExample && <span className="badge badge-subtle">Starter</span>}
                        </div>
                        <span className="hb-field-note">{ver.localDate}</span>
                      </div>
                      <p className="pr-goal-text">{ver.goalText}</p>
                      <div className="pr-goal-metrics">
                        <span>
                          {verDone}/{verActions.length} actions done
                        </span>
                        <span>·</span>
                        <span>
                          {verReviews} review{verReviews === 1 ? '' : 's'}
                        </span>
                      </div>
                    </article>
                  );
                })}
            </div>
          </section>

          {/* Movement Outcomes & Guidance Helpfulness */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Outcome Breakdown</h3>
                <p className="wl-card-sub">
                  Check-in outcomes &amp; guidance ratings in this window
                </p>
              </div>
            </div>

            {checkInsInRange.length === 0 ? (
              <div className="wl-empty" style={{ marginBottom: 14 }}>
                No check-ins recorded in this window yet.
              </div>
            ) : (
              <div className="pr-breakdown-list">
                {(Object.keys(MOVEMENT_LABELS) as MovementOutcome[])
                  .filter((k) => movementCounts[k] > 0)
                  .map((key) => {
                    const count = movementCounts[key];
                    const pct = Math.round((count / checkInsInRange.length) * 100);
                    return (
                      <div key={key} className="pr-breakdown-row">
                        <div className="pr-breakdown-top">
                          <span>{MOVEMENT_LABELS[key]}</span>
                          <strong>
                            {count} ({pct}%)
                          </strong>
                        </div>
                        <div className="pr-breakdown-bar">
                          <div
                            className={`pr-breakdown-fill tone-${key}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                <p className="pr-chart-footnote" style={{ marginTop: 4 }}>
                  {healthyMovementDays} of {checkInsInRange.length} check-ins were workouts,
                  planned rest, alternatives, or safe discomfort pauses.
                </p>
              </div>
            )}

            <div className="pr-helpfulness-box">
              <span className="hb-plan-label">Guidance Helpfulness ({reviewsInRange.length})</span>
              {reviewsInRange.length === 0 ? (
                <p className="hb-field-note" style={{ margin: '4px 0 0' }}>
                  No saved reviews in this window yet.
                </p>
              ) : (
                <div className="pr-helpfulness-pills">
                  <span className="badge badge-accent">Helpful: {helpfulCount}</span>
                  <span className="badge badge-tone">Not helpful: {notHelpfulCount}</span>
                  <span className="badge badge-subtle">Unrated: {unratedCount}</span>
                </div>
              )}
            </div>

            {totalActionsPending > 0 && (
              <p className="pr-chart-footnote" style={{ marginTop: 10 }}>
                {totalActionsPending} planned action{totalActionsPending === 1 ? '' : 's'} remain
                unrecorded in this window (counted separately rather than marked failed).
              </p>
            )}
          </section>

          {/* Data & Privacy Controls (Preserved) */}
          <section className="wl-card">
            <h3 className="wl-card-title">Data &amp; Privacy</h3>
            <p className="wl-card-sub" style={{ marginTop: 4 }}>
              Your goals, reflections, and check-ins stay local on this device. Meal photos are
              processed in memory only and never saved to disk.
            </p>

            <div className="pr-privacy-actions">
              {hasSamples ? (
                <>
                  <label className="pr-checkbox-row">
                    <input
                      type="checkbox"
                      checked={includeSamples}
                      onChange={(e) => setIncludeSamples(e.target.checked)}
                    />
                    <span>Include sample entries in totals</span>
                  </label>
                  <button
                    type="button"
                    className="wl-btn wl-btn-outline wl-btn-sm"
                    disabled={busy}
                    onClick={() => void handleSampleAction('clear')}
                  >
                    Clear sample entries
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="wl-btn wl-btn-outline wl-btn-sm"
                  disabled={busy}
                  onClick={() => void handleSampleAction('load')}
                >
                  Preview with sample entry
                </button>
              )}

              {!confirmResetOpen && (
                <button
                  type="button"
                  className="hb-mini-btn danger"
                  onClick={() => setConfirmResetOpen(true)}
                >
                  Reset all data…
                </button>
              )}
            </div>

            {confirmResetOpen && (
              <div className="wl-alert wl-alert-error" style={{ marginTop: 12, marginBottom: 0 }}>
                <div>
                  <strong>Confirm data reset:</strong> Permanently removes all saved goals, reviews,
                  actions, and check-ins from this device.
                </div>
                <div className="wl-btn-group" style={{ marginTop: 10 }}>
                  <button
                    type="button"
                    className="btn btn-small btn-danger"
                    disabled={busy}
                    onClick={() => void handleReset()}
                  >
                    Yes, reset all data
                  </button>
                  <button
                    type="button"
                    className="wl-btn wl-btn-outline wl-btn-sm"
                    onClick={() => setConfirmResetOpen(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
