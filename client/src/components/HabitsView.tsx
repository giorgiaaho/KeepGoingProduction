import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  createQuickAction,
  deleteRecord,
  fetchDailyInsight,
  fetchProgressReflection,
  getBrowserLocalDate,
  saveEveningCheckIn,
  updateActionOutcome,
  updateActionText,
} from '../api';
import type {
  ActionCategory,
  ActionOutcome,
  AppStateResponse,
  DailyInsightResponse,
  EffectiveTone,
  HealthStatus,
  MovementOutcome,
  NextActionRecord,
  ProgressReflectionResponse,
} from '../types';
import { HabitsWeeklyChart } from './HabitsWeeklyChart';
import {
  ActivityIcon,
  CheckCircleIcon,
  CheckIcon,
  ChevronRightIcon,
  MoonIcon,
  PlusIcon,
  RefreshIcon,
  SparklesIcon,
  SunIcon,
  TargetIcon,
  UtensilsIcon,
} from './Icons';
import { ProgressRing } from './ProgressRing';

interface HabitsViewProps {
  state: AppStateResponse;
  health: HealthStatus | null;
  onRefresh: () => Promise<void>;
  onGoToProgress: () => void;
  onGoToNutrition: () => void;
  onGoToActivity: () => void;
  onGoToPlan: () => void;
}

type HabitFilter = 'all' | 'done' | 'pending' | 'skipped';
type HistoryTab = 'checkins' | 'habits';

const TONE_LABELS: Record<EffectiveTone, string> = {
  balanced: 'Balanced',
  tough_coach: 'Tough coach',
  supportive_bestie: 'Supportive bestie',
};

const MOVEMENT_OUTCOME_OPTIONS: Array<{
  value: MovementOutcome;
  label: string;
  hint: string;
  tone: 'workout' | 'rest' | 'pause' | 'neutral';
}> = [
  {
    value: 'workout',
    label: 'Workout done',
    hint: 'Completed planned movement',
    tone: 'workout',
  },
  {
    value: 'planned_rest',
    label: 'Planned rest',
    hint: 'Intentional recovery day',
    tone: 'rest',
  },
  {
    value: 'agreed_alternative',
    label: 'Light alternative',
    hint: 'Adjusted to fit energy',
    tone: 'rest',
  },
  {
    value: 'discomfort_pause',
    label: 'Discomfort pause',
    hint: 'Listened to body safely',
    tone: 'pause',
  },
  {
    value: 'not_completed',
    label: 'Not completed',
    hint: 'Honest log, fresh start tomorrow',
    tone: 'neutral',
  },
  {
    value: 'not_recorded',
    label: 'Not recorded',
    hint: 'Leave movement status open',
    tone: 'neutral',
  },
];

const MOVEMENT_OUTCOME_LABELS: Record<MovementOutcome, string> = {
  workout: 'Workout completed',
  planned_rest: 'Planned rest day',
  agreed_alternative: 'Agreed alternative',
  discomfort_pause: 'Discomfort pause',
  not_completed: 'Not completed',
  not_recorded: 'Not recorded',
};

const MOTIVATION_SCALE: Array<{ score: 1 | 2 | 3 | 4 | 5; label: string }> = [
  { score: 1, label: 'Very low' },
  { score: 2, label: 'Low' },
  { score: 3, label: 'Steady' },
  { score: 4, label: 'Good' },
  { score: 5, label: 'Strong' },
];

const QUICK_HABIT_IDEAS: Array<{ category: ActionCategory; label: string; text: string }> = [
  {
    category: 'meal',
    label: 'Water with meals',
    text: 'Drink a full glass of water alongside lunch and dinner',
  },
  {
    category: 'meal',
    label: 'Prep tomorrow’s breakfast',
    text: 'Set up one simple, balanced breakfast option for tomorrow morning',
  },
  {
    category: 'movement',
    label: '10-min evening unwind',
    text: 'Do 10 minutes of gentle stretching or mobility before winding down',
  },
  {
    category: 'movement',
    label: 'Short daylight walk',
    text: 'Take a relaxed 15-minute walk outside between tasks',
  },
];

const REFLECTION_PROMPTS = [
  'Energy felt steady — kept routines manageable today',
  'Busy schedule today; focused on one small realistic habit',
  'Took a planned rest day so I can feel fresh tomorrow',
  'Noticed what worked well and what felt too heavy',
];

function addDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return getBrowserLocalDate(dt);
}

function formatReadableDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
}

function getSourceLabel(source: NextActionRecord['source']): string {
  if (source === 'deepseek') return 'DeepSeek AI';
  if (source === 'gemini') return 'AI Coach';
  return 'Personal';
}

export function HabitsView({
  state,
  health,
  onRefresh,
  onGoToProgress,
  onGoToNutrition,
  onGoToActivity,
  onGoToPlan,
}: HabitsViewProps) {
  const habitComposerRef = useRef<HTMLInputElement | null>(null);
  const checkInSectionRef = useRef<HTMLElement | null>(null);

  const realCheckIns = state.checkIns.filter((c) => !c.isDemoSample);
  const realActions = state.actions.filter((a) => !a.isDemoSample);
  const todayCheckIn = realCheckIns.find((c) => c.localDate === state.localDate) ?? null;

  const liveDeepSeekAvailable = Boolean(
    health?.liveDeepSeekEnabled && health?.deepSeekApiKeyConfigured
  );

  // Optimistic habit outcomes & busy states
  const [optimisticOutcomes, setOptimisticOutcomes] = useState<Record<string, ActionOutcome>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Habit filter & quick composer
  const [habitFilter, setHabitFilter] = useState<HabitFilter>('all');
  const [newHabitText, setNewHabitText] = useState('');
  const [newHabitCategory, setNewHabitCategory] = useState<ActionCategory>('movement');
  const [addingHabit, setAddingHabit] = useState(false);

  // Inline habit editing
  const [editingHabitId, setEditingHabitId] = useState<string | null>(null);
  const [editingHabitText, setEditingHabitText] = useState('');

  // Daily check-in state
  const [movementOutcome, setMovementOutcome] = useState<MovementOutcome>(
    todayCheckIn?.movementOutcome ?? 'not_recorded'
  );
  const [motivationRating, setMotivationRating] = useState<1 | 2 | 3 | 4 | 5 | null>(
    todayCheckIn?.motivationRating ?? null
  );
  const [eveningNote, setEveningNote] = useState(todayCheckIn?.eveningNote ?? '');
  const [savingCheckIn, setSavingCheckIn] = useState(false);
  const [checkInSaved, setCheckInSaved] = useState(false);
  const [checkInError, setCheckInError] = useState<string | null>(null);
  const [checkInMessage, setCheckInMessage] = useState<string | null>(
    todayCheckIn?.eveningCoachMessage ?? null
  );

  // History tab
  const [historyTab, setHistoryTab] = useState<HistoryTab>('checkins');

  // DeepSeek Daily Encouragement (POST /api/insights/daily)
  const [dailyInsight, setDailyInsight] = useState<DailyInsightResponse | null>(null);
  const [dailyLoading, setDailyLoading] = useState(false);
  const [dailyError, setDailyError] = useState<string | null>(null);
  const [dailyDismissed, setDailyDismissed] = useState(false);
  const [dailyEditingSuggestion, setDailyEditingSuggestion] = useState(false);
  const [dailySuggestionDraft, setDailySuggestionDraft] = useState('');
  const [dailySavedNotice, setDailySavedNotice] = useState(false);
  const [savingDailySuggestion, setSavingDailySuggestion] = useState(false);

  // DeepSeek 7-Day Consistency Patterns (POST /api/insights/progress)
  const [patternInsight, setPatternInsight] = useState<ProgressReflectionResponse | null>(null);
  const [patternLoading, setPatternLoading] = useState(false);
  const [patternError, setPatternError] = useState<string | null>(null);
  const [patternDismissed, setPatternDismissed] = useState(false);
  const [patternEditingSuggestion, setPatternEditingSuggestion] = useState(false);
  const [patternSuggestionDraft, setPatternSuggestionDraft] = useState('');
  const [patternSavedNotice, setPatternSavedNotice] = useState(false);
  const [savingPatternSuggestion, setSavingPatternSuggestion] = useState(false);

  // Sync check-in form when saved state changes
  useEffect(() => {
    setMovementOutcome(todayCheckIn?.movementOutcome ?? 'not_recorded');
    setMotivationRating(todayCheckIn?.motivationRating ?? null);
    setEveningNote(todayCheckIn?.eveningNote ?? '');
    setCheckInMessage(todayCheckIn?.eveningCoachMessage ?? null);
  }, [
    todayCheckIn?.id,
    todayCheckIn?.createdAt,
    todayCheckIn?.movementOutcome,
    todayCheckIn?.motivationRating,
    todayCheckIn?.eveningNote,
    todayCheckIn?.eveningCoachMessage,
  ]);

  useEffect(() => {
    setOptimisticOutcomes({});
  }, [state.actions]);

  // Derived real data
  const start7d = addDays(state.localDate, -6);
  const checkIns7d = realCheckIns.filter(
    (c) => c.localDate >= start7d && c.localDate <= state.localDate
  );
  const actions7d = realActions.filter(
    (a) => a.localDate >= start7d && a.localDate <= state.localDate
  );

  const todayHabits: NextActionRecord[] = realActions
    .filter((a) => a.localDate === state.localDate)
    .map((a) => (optimisticOutcomes[a.id] ? { ...a, outcome: optimisticOutcomes[a.id] } : a));

  const completedCount = todayHabits.filter((a) => a.outcome === 'done').length;
  const pendingCount = todayHabits.filter((a) => a.outcome === 'not_recorded').length;
  const skippedCount = todayHabits.filter((a) => a.outcome === 'not_today').length;
  const totalToday = todayHabits.length;

  const filteredTodayHabits = todayHabits.filter((a) => {
    if (habitFilter === 'done') return a.outcome === 'done';
    if (habitFilter === 'pending') return a.outcome === 'not_recorded';
    if (habitFilter === 'skipped') return a.outcome === 'not_today';
    return true;
  });

  const pastHabits7d = actions7d
    .slice()
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  // Clear daily completion summary message based strictly on real saved data
  const completionSummaryText = (() => {
    if (totalToday === 0 && !todayCheckIn) {
      return 'No habits or check-in saved for today yet. Add one small, realistic routine below to start gently.';
    }
    if (totalToday === 0 && todayCheckIn) {
      return `Today’s check-in is logged as ${MOVEMENT_OUTCOME_LABELS[todayCheckIn.movementOutcome].toLowerCase()}. Add a meal or movement habit anytime if helpful.`;
    }
    if (completedCount === totalToday) {
      return `All ${totalToday} habit${totalToday === 1 ? '' : 's'} for today are completed${todayCheckIn ? ' and your check-in is logged' : ''}. Sustainable consistency beats intensity.`;
    }
    if (completedCount > 0) {
      const restParts: string[] = [];
      if (pendingCount > 0) restParts.push(`${pendingCount} pending`);
      if (skippedCount > 0) restParts.push(`${skippedCount} skipped`);
      return `${completedCount} of ${totalToday} completed${restParts.length ? ` (${restParts.join(', ')})` : ''}. Skipping a step that doesn’t fit today is part of staying realistic.`;
    }
    if (skippedCount === totalToday) {
      return `All ${totalToday} habit${totalToday === 1 ? '' : 's'} marked "not today." Rest and flexibility keep habits sustainable over the long run.`;
    }
    return `${pendingCount} habit${pendingCount === 1 ? '' : 's'} open for today — pick the smallest one first and check it off when done.`;
  })();

  async function loadDailyEncouragement(useLive: boolean) {
    setDailyLoading(true);
    setDailyError(null);
    setDailyDismissed(false);
    setDailySavedNotice(false);
    setDailyEditingSuggestion(false);
    try {
      const res = await fetchDailyInsight({
        localDate: state.localDate,
        useLiveDeepSeek: useLive,
      });
      setDailyInsight(res);
      setDailySuggestionDraft(res.suggestedAction || '');
    } catch (err) {
      setDailyError(
        err instanceof Error ? err.message : 'Could not load daily encouragement right now.'
      );
    } finally {
      setDailyLoading(false);
    }
  }

  async function loadConsistencyPatterns(useLive: boolean) {
    setPatternLoading(true);
    setPatternError(null);
    setPatternDismissed(false);
    setPatternSavedNotice(false);
    setPatternEditingSuggestion(false);
    try {
      const res = await fetchProgressReflection({
        rangeDays: 7,
        localDate: state.localDate,
        useLiveDeepSeek: useLive,
      });
      setPatternInsight(res);
      setPatternSuggestionDraft(res.suggestedAdjustment || '');
    } catch (err) {
      setPatternError(
        err instanceof Error ? err.message : 'Could not load weekly consistency patterns right now.'
      );
    } finally {
      setPatternLoading(false);
    }
  }

  // Load initial DeepSeek insights once for the current date
  useEffect(() => {
    void loadDailyEncouragement(liveDeepSeekAvailable);
    void loadConsistencyPatterns(liveDeepSeekAvailable);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.localDate, liveDeepSeekAvailable]);

  async function handleAddHabit(e: FormEvent) {
    e.preventDefault();
    const cleaned = newHabitText.trim();
    if (!cleaned) return;
    setAddingHabit(true);
    setActionError(null);
    try {
      await createQuickAction({
        category: newHabitCategory,
        text: cleaned,
        source: 'demo_template',
        localDate: state.localDate,
      });
      setNewHabitText('');
      setHabitFilter('all');
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save habit.');
    } finally {
      setAddingHabit(false);
    }
  }

  async function handleToggleOutcome(action: NextActionRecord, nextOutcome: ActionOutcome) {
    setOptimisticOutcomes((prev) => ({ ...prev, [action.id]: nextOutcome }));
    setBusyId(action.id);
    setActionError(null);
    try {
      await updateActionOutcome(action.id, nextOutcome);
      await onRefresh();
    } catch (err) {
      setOptimisticOutcomes((prev) => {
        const copy = { ...prev };
        delete copy[action.id];
        return copy;
      });
      setActionError(err instanceof Error ? err.message : 'Failed to update habit status.');
    } finally {
      setBusyId(null);
    }
  }

  function startEditHabit(action: NextActionRecord) {
    setEditingHabitId(action.id);
    setEditingHabitText(action.text);
    setActionError(null);
  }

  async function handleSaveHabitEdit(id: string) {
    const cleaned = editingHabitText.trim();
    if (!cleaned) return;
    setBusyId(id);
    setActionError(null);
    try {
      await updateActionText(id, cleaned);
      setEditingHabitId(null);
      setEditingHabitText('');
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update habit wording.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteHabit(id: string) {
    setBusyId(id);
    setActionError(null);
    try {
      await deleteRecord('action', id);
      if (editingHabitId === id) {
        setEditingHabitId(null);
      }
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to remove habit.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveCheckIn(e: FormEvent) {
    e.preventDefault();
    setSavingCheckIn(true);
    setCheckInSaved(false);
    setCheckInError(null);
    try {
      const result = await saveEveningCheckIn({
        movementOutcome,
        motivationRating,
        eveningNote: eveningNote.trim(),
      });
      setCheckInMessage(result.checkIn.eveningCoachMessage);
      setCheckInSaved(true);
      await onRefresh();
    } catch (err) {
      setCheckInError(err instanceof Error ? err.message : 'Failed to save evening check-in.');
    } finally {
      setSavingCheckIn(false);
    }
  }

  async function handleDeleteCheckIn(id: string) {
    setBusyId(id);
    setCheckInError(null);
    try {
      await deleteRecord('checkin', id);
      await onRefresh();
    } catch (err) {
      setCheckInError(err instanceof Error ? err.message : 'Failed to delete check-in.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleAcceptDailySuggestion() {
    if (!dailyInsight) return;
    const text = (dailyEditingSuggestion ? dailySuggestionDraft : dailyInsight.suggestedAction).trim();
    if (!text) return;
    setSavingDailySuggestion(true);
    setDailyError(null);
    try {
      await createQuickAction({
        category: dailyInsight.actionCategory,
        text,
        source: dailyInsight.source,
        localDate: state.localDate,
      });
      setDailySavedNotice(true);
      setDailyEditingSuggestion(false);
      await onRefresh();
    } catch (err) {
      setDailyError(err instanceof Error ? err.message : 'Could not save suggested habit.');
    } finally {
      setSavingDailySuggestion(false);
    }
  }

  async function handleAcceptPatternSuggestion() {
    if (!patternInsight) return;
    const text = (
      patternEditingSuggestion ? patternSuggestionDraft : patternInsight.suggestedAdjustment
    ).trim();
    if (!text) return;
    setSavingPatternSuggestion(true);
    setPatternError(null);
    try {
      await createQuickAction({
        category: patternInsight.actionCategory,
        text,
        source: patternInsight.source,
        localDate: state.localDate,
      });
      setPatternSavedNotice(true);
      setPatternEditingSuggestion(false);
      await onRefresh();
    } catch (err) {
      setPatternError(err instanceof Error ? err.message : 'Could not save suggested adjustment.');
    } finally {
      setSavingPatternSuggestion(false);
    }
  }

  function focusComposer() {
    habitComposerRef.current?.focus();
    habitComposerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function scrollToCheckIn() {
    checkInSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <div className="hb-layout wl-animate-in">
      {/* 1. Serene Habits Hero Banner */}
      <section className="hb-hero">
        <img
          src="/images/hero-habits.jpg"
          alt="Calm morning wellness desk with herbal tea, journal, and eucalyptus"
          className="hb-hero-img"
        />
        <div className="hb-hero-scrim" aria-hidden="true" />
        <div className="hb-hero-content">
          <div className="hb-hero-kicker">
            <SunIcon size={14} />
            <span>Daily Habits &amp; Reflections</span>
            <span className="wl-dot-sep">·</span>
            <span>{formatReadableDate(state.localDate)}</span>
          </div>
          <h2 className="hb-hero-title">Small rhythms you can actually keep</h2>
          <p className="hb-hero-sub">
            Track today&apos;s meal and movement habits, close your evening honestly, and let
            DeepSeek spot sustainable patterns — progress always beats perfection.
          </p>
          <div className="hb-hero-actions">
            <button type="button" className="wl-btn wl-btn-lime" onClick={focusComposer}>
              <PlusIcon size={15} />
              <span>Add Today&apos;s Habit</span>
            </button>
            <button type="button" className="hb-hero-ghost-btn" onClick={scrollToCheckIn}>
              <MoonIcon size={15} />
              <span>{todayCheckIn ? 'Update Check-In' : 'Evening Check-In'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* 2. Daily Completion Summary + Dual Progress Rings */}
      <section className="wl-card hb-summary-card">
        <div className="hb-summary-main">
          <div className="hb-summary-head">
            <div>
              <h3 className="wl-card-title">Today&apos;s Completion Summary</h3>
              <p className="hb-summary-copy">{completionSummaryText}</p>
            </div>
            <span className="badge badge-accent">Coach: {TONE_LABELS[state.effectiveTone]}</span>
          </div>

          <div className="hb-status-strip" role="group" aria-label="Filter today's habits by status">
            <button
              type="button"
              className={`hb-stat-pill tone-done ${habitFilter === 'done' ? 'active' : ''}`}
              onClick={() => setHabitFilter(habitFilter === 'done' ? 'all' : 'done')}
            >
              <span className="hb-stat-value">{completedCount}</span>
              <span className="hb-stat-label">Completed</span>
            </button>

            <button
              type="button"
              className={`hb-stat-pill tone-pending ${habitFilter === 'pending' ? 'active' : ''}`}
              onClick={() => setHabitFilter(habitFilter === 'pending' ? 'all' : 'pending')}
            >
              <span className="hb-stat-value">{pendingCount}</span>
              <span className="hb-stat-label">Pending</span>
            </button>

            <button
              type="button"
              className={`hb-stat-pill tone-skipped ${habitFilter === 'skipped' ? 'active' : ''}`}
              onClick={() => setHabitFilter(habitFilter === 'skipped' ? 'all' : 'skipped')}
            >
              <span className="hb-stat-value">{skippedCount}</span>
              <span className="hb-stat-label">Skipped</span>
            </button>

            <button
              type="button"
              className="hb-stat-pill tone-checkin"
              onClick={scrollToCheckIn}
            >
              <span className="hb-stat-value">{todayCheckIn ? 'Saved' : 'Open'}</span>
              <span className="hb-stat-label">
                {todayCheckIn
                  ? MOVEMENT_OUTCOME_LABELS[todayCheckIn.movementOutcome]
                  : 'Daily check-in'}
              </span>
            </button>
          </div>
        </div>

        <div className="hb-summary-rings">
          <ProgressRing
            value={completedCount}
            max={Math.max(totalToday, 1)}
            size={96}
            strokeWidth={8}
            color="#87B94A"
            centerText={`${completedCount}/${totalToday}`}
            centerSubtext="done"
            label="Today’s Habits"
          />
          <ProgressRing
            value={checkIns7d.length}
            max={7}
            size={96}
            strokeWidth={8}
            color="#183D32"
            centerText={`${checkIns7d.length}/7`}
            centerSubtext="days"
            label="7-Day Check-Ins"
          />
        </div>
      </section>

      {/* 3. Main Two-Column Workspace */}
      <div className="hb-columns">
        {/* Left Column: Today's Habits, Daily Check-In, Weekly Consistency & History */}
        <div className="hb-col-main">
          {/* Today's Habits Manager */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Today&apos;s Habits</h3>
                <p className="wl-card-sub">
                  Check off, adjust wording, or skip habits without guilt — every change saves
                  immediately
                </p>
              </div>
              <div className="hb-filter-tabs" role="tablist" aria-label="Habit status filter">
                {(
                  [
                    ['all', `All (${totalToday})`],
                    ['done', `Completed (${completedCount})`],
                    ['pending', `Pending (${pendingCount})`],
                    ['skipped', `Skipped (${skippedCount})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={habitFilter === key}
                    className={`hb-tab-btn ${habitFilter === key ? 'active' : ''}`}
                    onClick={() => setHabitFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Habit Composer */}
            <form className="hb-composer" onSubmit={handleAddHabit}>
              <div className="hb-composer-row">
                <div className="hb-cat-toggle" role="group" aria-label="Habit category">
                  <button
                    type="button"
                    className={`hb-cat-btn ${newHabitCategory === 'movement' ? 'active' : ''}`}
                    onClick={() => setNewHabitCategory('movement')}
                  >
                    <ActivityIcon size={14} />
                    <span>Movement</span>
                  </button>
                  <button
                    type="button"
                    className={`hb-cat-btn ${newHabitCategory === 'meal' ? 'active' : ''}`}
                    onClick={() => setNewHabitCategory('meal')}
                  >
                    <UtensilsIcon size={14} />
                    <span>Meal</span>
                  </button>
                </div>

                <input
                  ref={habitComposerRef}
                  type="text"
                  className="hb-composer-input"
                  placeholder="Add a realistic habit for today (e.g., 10-min stretch after work)..."
                  value={newHabitText}
                  onChange={(e) => setNewHabitText(e.target.value)}
                  maxLength={240}
                  aria-label="New habit description"
                />

                <button
                  type="submit"
                  className="wl-btn wl-btn-primary wl-btn-sm"
                  disabled={addingHabit || !newHabitText.trim()}
                >
                  <PlusIcon size={14} />
                  <span>{addingHabit ? 'Adding…' : 'Add Habit'}</span>
                </button>
              </div>

              <div className="hb-idea-chips" aria-label="Quick habit ideas">
                <span className="hb-idea-label">Quick ideas:</span>
                {QUICK_HABIT_IDEAS.map((idea) => (
                  <button
                    key={idea.label}
                    type="button"
                    className="hb-chip-btn"
                    onClick={() => {
                      setNewHabitCategory(idea.category);
                      setNewHabitText(idea.text);
                      habitComposerRef.current?.focus();
                    }}
                  >
                    + {idea.label}
                  </button>
                ))}
              </div>
            </form>

            {actionError && (
              <div className="wl-alert wl-alert-error" role="alert" style={{ marginBottom: 14 }}>
                {actionError}
              </div>
            )}

            {/* Today's Habit List */}
            {filteredTodayHabits.length === 0 ? (
              <div className="wl-empty">
                {totalToday === 0 ? (
                  <>
                    <p style={{ margin: '0 0 12px' }}>
                      No habits recorded for today yet. Add one above, accept a DeepSeek suggestion
                      on the right, or log a meal or activity.
                    </p>
                    <div className="wl-btn-group" style={{ justifyContent: 'center' }}>
                      <button
                        type="button"
                        className="wl-btn wl-btn-outline wl-btn-sm"
                        onClick={onGoToNutrition}
                      >
                        Log a Meal
                      </button>
                      <button
                        type="button"
                        className="wl-btn wl-btn-outline wl-btn-sm"
                        onClick={onGoToActivity}
                      >
                        Log Activity
                      </button>
                    </div>
                  </>
                ) : (
                  <p style={{ margin: 0 }}>
                    No habits match the{' '}
                    <strong>
                      {habitFilter === 'done'
                        ? 'Completed'
                        : habitFilter === 'pending'
                          ? 'Pending'
                          : 'Skipped'}
                    </strong>{' '}
                    filter right now.{' '}
                    <button
                      type="button"
                      className="hb-inline-link"
                      onClick={() => setHabitFilter('all')}
                    >
                      Show all ({totalToday})
                    </button>
                  </p>
                )}
              </div>
            ) : (
              <ul className="hb-habit-list">
                {filteredTodayHabits.map((habit) => {
                  const isDone = habit.outcome === 'done';
                  const isSkipped = habit.outcome === 'not_today';
                  const isBusy = busyId === habit.id;
                  const isEditing = editingHabitId === habit.id;

                  return (
                    <li
                      key={habit.id}
                      className={`hb-habit-card ${isDone ? 'is-done' : ''} ${isSkipped ? 'is-skipped' : ''}`}
                    >
                      <button
                        type="button"
                        className={`wl-task-check ${isDone ? 'checked' : ''}`}
                        disabled={isBusy}
                        onClick={() =>
                          void handleToggleOutcome(habit, isDone ? 'not_recorded' : 'done')
                        }
                        aria-label={isDone ? 'Mark habit pending' : 'Mark habit completed'}
                        title={isDone ? 'Mark pending' : 'Mark completed'}
                      >
                        {isDone && <CheckIcon size={13} />}
                      </button>

                      <div className="hb-habit-body">
                        {isEditing ? (
                          <div className="hb-edit-row">
                            <input
                              type="text"
                              className="hb-edit-input"
                              value={editingHabitText}
                              onChange={(e) => setEditingHabitText(e.target.value)}
                              maxLength={240}
                              aria-label="Edit habit wording"
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleSaveHabitEdit(habit.id);
                                } else if (e.key === 'Escape') {
                                  setEditingHabitId(null);
                                }
                              }}
                            />
                            <button
                              type="button"
                              className="wl-btn wl-btn-primary wl-btn-sm"
                              disabled={isBusy || !editingHabitText.trim()}
                              onClick={() => void handleSaveHabitEdit(habit.id)}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className="wl-btn wl-btn-outline wl-btn-sm"
                              onClick={() => setEditingHabitId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <p className="hb-habit-text">{habit.text}</p>
                            <div className="hb-habit-meta">
                              <span
                                className={`hb-status-badge ${
                                  isDone ? 'done' : isSkipped ? 'skipped' : 'pending'
                                }`}
                              >
                                {isDone ? 'Completed' : isSkipped ? 'Skipped' : 'Pending'}
                              </span>
                              <span className="hb-meta-tag">
                                {habit.category === 'meal' ? (
                                  <UtensilsIcon size={12} />
                                ) : (
                                  <ActivityIcon size={12} />
                                )}
                                <span>{habit.category === 'meal' ? 'Meal' : 'Movement'}</span>
                              </span>
                              <span className="hb-meta-source">{getSourceLabel(habit.source)}</span>
                            </div>
                          </>
                        )}
                      </div>

                      {!isEditing && (
                        <div className="hb-habit-actions">
                          <button
                            type="button"
                            className={`hb-mini-btn ${isSkipped ? 'active' : ''}`}
                            disabled={isBusy}
                            onClick={() =>
                              void handleToggleOutcome(
                                habit,
                                isSkipped ? 'not_recorded' : 'not_today'
                              )
                            }
                            title={isSkipped ? 'Move back to pending' : 'Skip for today'}
                          >
                            {isSkipped ? 'Restore' : 'Skip'}
                          </button>
                          <button
                            type="button"
                            className="hb-mini-btn"
                            disabled={isBusy}
                            onClick={() => startEditHabit(habit)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="hb-mini-btn danger"
                            disabled={isBusy}
                            onClick={() => void handleDeleteHabit(habit.id)}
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

          {/* Daily Check-In & Personal Reflection */}
          <section className="wl-card" ref={checkInSectionRef}>
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Daily Check-In &amp; Reflection</h3>
                <p className="wl-card-sub">
                  Record how today went honestly — planned rest and discomfort pauses always count
                  as healthy choices
                </p>
              </div>
              <span className="badge badge-tone">{state.localDate}</span>
            </div>

            {checkInSaved && (
              <div className="alert alert-success" role="status">
                Daily check-in saved for {state.localDate}.
              </div>
            )}

            {checkInError && (
              <div className="wl-alert wl-alert-error" role="alert" style={{ marginBottom: 14 }}>
                {checkInError}
              </div>
            )}

            <form onSubmit={handleSaveCheckIn} className="hb-checkin-form">
              <div>
                <label className="hb-section-label">
                  1. How did movement or recovery go today?
                </label>
                <div className="hb-outcome-grid" role="radiogroup" aria-label="Today's movement or rest outcome">
                  {MOVEMENT_OUTCOME_OPTIONS.map((opt) => {
                    const selected = movementOutcome === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`hb-outcome-tile tone-${opt.tone} ${selected ? 'selected' : ''}`}
                        onClick={() => setMovementOutcome(opt.value)}
                      >
                        <strong>{opt.label}</strong>
                        <span>{opt.hint}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="hb-motivation-head">
                  <label className="hb-section-label" style={{ marginBottom: 0 }}>
                    2. Motivation for tomorrow
                  </label>
                  <span className="hb-field-note">
                    Recorded before reading your evening reflection note
                  </span>
                </div>
                <div className="hb-motivation-row" role="group" aria-label="Motivation for tomorrow">
                  {MOTIVATION_SCALE.map((item) => {
                    const selected = motivationRating === item.score;
                    return (
                      <button
                        key={item.score}
                        type="button"
                        className={`hb-mot-pill ${selected ? 'selected' : ''}`}
                        onClick={() =>
                          setMotivationRating(selected ? null : item.score)
                        }
                      >
                        <strong>{item.score}</strong>
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    className={`hb-mot-pill skip ${motivationRating === null ? 'selected' : ''}`}
                    onClick={() => setMotivationRating(null)}
                  >
                    <strong>—</strong>
                    <span>Skip</span>
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="hb-reflection-note" className="hb-section-label">
                  3. Personal reflection <span className="hb-field-note">(optional)</span>
                </label>
                <textarea
                  id="hb-reflection-note"
                  className="hb-reflection-textarea"
                  rows={3}
                  placeholder="What felt easy today? What got in the way? Even one honest sentence helps spot patterns..."
                  value={eveningNote}
                  onChange={(e) => setEveningNote(e.target.value)}
                  maxLength={500}
                />
                <div className="hb-idea-chips" style={{ marginTop: 8 }}>
                  {REFLECTION_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className="hb-chip-btn"
                      onClick={() => setEveningNote(prompt)}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="hb-checkin-footer">
                <button
                  type="submit"
                  className="wl-btn wl-btn-primary"
                  disabled={savingCheckIn}
                >
                  <MoonIcon size={15} />
                  <span>
                    {savingCheckIn
                      ? 'Saving Check-In…'
                      : todayCheckIn
                        ? 'Update Today’s Check-In'
                        : 'Save Daily Check-In'}
                  </span>
                </button>
                <span className="hb-field-note">
                  Same-day saves update today&apos;s check-in cleanly without duplicates.
                </span>
              </div>
            </form>

            {checkInMessage && (
              <div className="hb-coach-note" role="status">
                <div className="hb-coach-note-head">
                  <SparklesIcon size={14} />
                  <strong>{TONE_LABELS[state.effectiveTone]} evening reflection</strong>
                </div>
                <p>{checkInMessage}</p>
              </div>
            )}
          </section>

          {/* Weekly Habit Consistency Chart */}
          <HabitsWeeklyChart
            endDate={state.localDate}
            checkIns={realCheckIns}
            actions={realActions}
          />

          {/* 7-Day History (Check-Ins & Past Habits) */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Recent Habit &amp; Check-In History</h3>
                <p className="wl-card-sub">Last 7 days of reflections and recorded daily routines</p>
              </div>
              <div className="hb-history-controls">
                <div className="hb-filter-tabs" role="tablist" aria-label="History view">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={historyTab === 'checkins'}
                    className={`hb-tab-btn ${historyTab === 'checkins' ? 'active' : ''}`}
                    onClick={() => setHistoryTab('checkins')}
                  >
                    Check-Ins ({checkIns7d.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={historyTab === 'habits'}
                    className={`hb-tab-btn ${historyTab === 'habits' ? 'active' : ''}`}
                    onClick={() => setHistoryTab('habits')}
                  >
                    Habits ({pastHabits7d.length})
                  </button>
                </div>
                <button type="button" className="wl-link-btn" onClick={onGoToProgress}>
                  <span>Full Progress</span>
                  <ChevronRightIcon size={14} />
                </button>
              </div>
            </div>

            {historyTab === 'checkins' ? (
              checkIns7d.length === 0 ? (
                <div className="wl-empty">
                  No daily check-ins saved in the last 7 days yet. Save today&apos;s reflection
                  above to start your log.
                </div>
              ) : (
                <div className="hb-history-list">
                  {checkIns7d
                    .slice()
                    .sort((a, b) => (a.localDate < b.localDate ? 1 : -1))
                    .map((ci) => (
                      <article key={ci.id} className="hb-history-item">
                        <div className="hb-history-top">
                          <div className="badge-row">
                            <strong>{ci.localDate}</strong>
                            <span className="badge badge-accent">
                              {MOVEMENT_OUTCOME_LABELS[ci.movementOutcome]}
                            </span>
                            <span className="badge badge-tone">
                              Motivation:{' '}
                              {ci.motivationRating !== null
                                ? `${ci.motivationRating}/5`
                                : 'Skipped'}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="hb-mini-btn danger"
                            disabled={busyId === ci.id}
                            onClick={() => void handleDeleteCheckIn(ci.id)}
                          >
                            Delete
                          </button>
                        </div>
                        {ci.eveningNote && <p className="hb-history-note">{ci.eveningNote}</p>}
                      </article>
                    ))}
                </div>
              )
            ) : pastHabits7d.length === 0 ? (
              <div className="wl-empty">
                No habits recorded in the last 7 days yet. Add a daily habit above to begin building
                your history.
              </div>
            ) : (
              <div className="hb-history-list">
                {pastHabits7d.map((item) => {
                  const isDone = item.outcome === 'done';
                  const isSkipped = item.outcome === 'not_today';
                  return (
                    <article key={item.id} className="hb-history-item">
                      <div className="hb-history-top">
                        <div className="badge-row">
                          <strong>{item.localDate}</strong>
                          <span
                            className={`hb-status-badge ${
                              isDone ? 'done' : isSkipped ? 'skipped' : 'pending'
                            }`}
                          >
                            {isDone ? 'Completed' : isSkipped ? 'Skipped' : 'Pending'}
                          </span>
                          <span className="hb-meta-tag">
                            {item.category === 'meal' ? 'Meal' : 'Movement'}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="hb-mini-btn danger"
                          disabled={busyId === item.id}
                          onClick={() => void handleDeleteHabit(item.id)}
                        >
                          Remove
                        </button>
                      </div>
                      <p className="hb-history-note">{item.text}</p>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Side Column: DeepSeek Daily Encouragement, Consistency Patterns & Goal Anchor */}
        <aside className="hb-col-side">
          {/* Card 1: DeepSeek Daily Encouragement (Forest Green Signature Card) */}
          <section className="hb-ai-dark-card">
            <div className="hb-ai-head">
              <div className="hb-ai-title-wrap">
                <span className="hb-ai-kicker">
                  <SparklesIcon size={13} />
                  <span>
                    {dailyInsight?.source === 'deepseek'
                      ? 'DeepSeek Daily Coach'
                      : 'Daily Encouragement'}
                  </span>
                </span>
                <h3>Personalized Daily Note</h3>
              </div>
              <button
                type="button"
                className="hb-ai-refresh-btn"
                disabled={dailyLoading}
                onClick={() => void loadDailyEncouragement(liveDeepSeekAvailable)}
                title="Refresh daily encouragement"
                aria-label="Refresh daily encouragement"
              >
                <RefreshIcon size={14} className={dailyLoading ? 'spinning' : ''} />
              </button>
            </div>

            {dailyLoading ? (
              <div className="hb-ai-skeleton" aria-label="Loading daily encouragement">
                <div className="hb-sk-line wide" />
                <div className="hb-sk-line" />
                <div className="hb-sk-line short" />
              </div>
            ) : dailyError ? (
              <div className="hb-ai-error-box" role="alert">
                <p>{dailyError}</p>
                <div className="wl-btn-group">
                  <button
                    type="button"
                    className="hb-ai-light-btn"
                    onClick={() => void loadDailyEncouragement(liveDeepSeekAvailable)}
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    className="hb-ai-ghost-btn"
                    onClick={() => void loadDailyEncouragement(false)}
                  >
                    Use local note
                  </button>
                </div>
              </div>
            ) : dailyInsight ? (
              <div className="hb-ai-body">
                {dailyInsight.fallbackUsed && (
                  <div className="hb-ai-fallback-pill">
                    Local fallback active
                    {dailyInsight.aiError ? ` — ${dailyInsight.aiError}` : ''}
                  </div>
                )}

                <h4 className="hb-ai-headline">{dailyInsight.headline}</h4>
                <p className="hb-ai-summary">{dailyInsight.summary}</p>

                {dailyInsight.observations.length > 0 && (
                  <ul className="hb-ai-bullets">
                    {dailyInsight.observations.slice(0, 3).map((obs, idx) => (
                      <li key={idx}>{obs}</li>
                    ))}
                  </ul>
                )}

                {!dailyDismissed && dailyInsight.suggestedAction && (
                  <div className="hb-ai-suggestion">
                    <span className="hb-ai-sug-label">Small realistic habit for today</span>
                    {dailyEditingSuggestion ? (
                      <div className="hb-ai-edit-wrap">
                        <textarea
                          rows={2}
                          className="hb-ai-edit-input"
                          value={dailySuggestionDraft}
                          onChange={(e) => setDailySuggestionDraft(e.target.value)}
                          maxLength={240}
                          aria-label="Edit daily suggested habit"
                        />
                      </div>
                    ) : (
                      <p className="hb-ai-sug-text">{dailyInsight.suggestedAction}</p>
                    )}

                    {dailySavedNotice ? (
                      <div className="hb-ai-saved-pill" role="status">
                        <CheckCircleIcon size={14} />
                        <span>Added to Today&apos;s Habits</span>
                      </div>
                    ) : (
                      <div className="hb-ai-sug-actions">
                        <button
                          type="button"
                          className="hb-ai-light-btn"
                          disabled={
                            savingDailySuggestion ||
                            (dailyEditingSuggestion && !dailySuggestionDraft.trim())
                          }
                          onClick={() => void handleAcceptDailySuggestion()}
                        >
                          <PlusIcon size={13} />
                          <span>{savingDailySuggestion ? 'Saving…' : 'Accept & Save'}</span>
                        </button>
                        <button
                          type="button"
                          className="hb-ai-ghost-btn"
                          onClick={() => {
                            if (!dailyEditingSuggestion) {
                              setDailySuggestionDraft(dailyInsight.suggestedAction);
                            }
                            setDailyEditingSuggestion(!dailyEditingSuggestion);
                          }}
                        >
                          {dailyEditingSuggestion ? 'Cancel edit' : 'Edit'}
                        </button>
                        <button
                          type="button"
                          className="hb-ai-ghost-btn"
                          onClick={() => setDailyDismissed(true)}
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {dailyDismissed && (
                  <div className="hb-ai-dismissed">
                    <span>Suggestion dismissed for now.</span>
                    <button
                      type="button"
                      className="hb-ai-link-btn"
                      onClick={() => setDailyDismissed(false)}
                    >
                      Show again
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <p className="hb-ai-summary">
                Click refresh to generate a personalized note based on your actual logs.
              </p>
            )}
          </section>

          {/* Card 2: DeepSeek 7-Day Consistency Patterns */}
          <section className="wl-card hb-pattern-card">
            <div className="wl-card-head">
              <div>
                <div className="hb-pattern-kicker">
                  <SparklesIcon size={13} />
                  <span>
                    {patternInsight?.source === 'deepseek'
                      ? 'DeepSeek Consistency Patterns'
                      : '7-Day Pattern Review'}
                  </span>
                </div>
                <h3 className="wl-card-title">What Your Week Shows</h3>
              </div>
              <button
                type="button"
                className="wl-icon-btn"
                disabled={patternLoading}
                onClick={() => void loadConsistencyPatterns(liveDeepSeekAvailable)}
                title="Refresh weekly consistency patterns"
                aria-label="Refresh weekly consistency patterns"
              >
                <RefreshIcon size={14} className={patternLoading ? 'spinning' : ''} />
              </button>
            </div>

            {patternLoading ? (
              <div className="hb-light-skeleton" aria-label="Analyzing 7-day consistency patterns">
                <div className="wl-skeleton" style={{ height: 18, width: '82%' }} />
                <div className="wl-skeleton" style={{ height: 14, width: '100%' }} />
                <div className="wl-skeleton" style={{ height: 14, width: '74%' }} />
              </div>
            ) : patternError ? (
              <div className="wl-alert wl-alert-error" role="alert">
                <p style={{ margin: '0 0 8px' }}>{patternError}</p>
                <div className="wl-btn-group">
                  <button
                    type="button"
                    className="wl-btn wl-btn-outline wl-btn-sm"
                    onClick={() => void loadConsistencyPatterns(liveDeepSeekAvailable)}
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    className="wl-btn wl-btn-outline wl-btn-sm"
                    onClick={() => void loadConsistencyPatterns(false)}
                  >
                    Use local review
                  </button>
                </div>
              </div>
            ) : patternInsight ? (
              <div className="hb-pattern-body">
                {patternInsight.fallbackUsed && (
                  <span className="badge badge-demo" style={{ marginBottom: 8 }}>
                    Local fallback — based on your saved 7-day logs
                  </span>
                )}
                <h4 className="hb-pattern-headline">{patternInsight.headline}</h4>
                <p className="hb-pattern-summary">{patternInsight.summary}</p>

                {patternInsight.patterns.length > 0 && (
                  <ul className="hb-pattern-list">
                    {patternInsight.patterns.slice(0, 3).map((p, idx) => (
                      <li key={idx}>{p}</li>
                    ))}
                  </ul>
                )}

                {!patternDismissed && patternInsight.suggestedAdjustment && (
                  <div className="hb-pattern-suggestion">
                    <span className="hb-pattern-sug-label">Sustainable adjustment to try</span>
                    {patternEditingSuggestion ? (
                      <textarea
                        rows={2}
                        className="hb-edit-input"
                        style={{ width: '100%', marginTop: 6 }}
                        value={patternSuggestionDraft}
                        onChange={(e) => setPatternSuggestionDraft(e.target.value)}
                        maxLength={240}
                        aria-label="Edit weekly habit adjustment"
                      />
                    ) : (
                      <p className="hb-pattern-sug-text">{patternInsight.suggestedAdjustment}</p>
                    )}

                    {patternSavedNotice ? (
                      <div className="alert alert-success" role="status" style={{ margin: '8px 0 0' }}>
                        Saved to Today&apos;s Habits.
                      </div>
                    ) : (
                      <div className="hb-pattern-actions">
                        <button
                          type="button"
                          className="wl-btn wl-btn-primary wl-btn-sm"
                          disabled={
                            savingPatternSuggestion ||
                            (patternEditingSuggestion && !patternSuggestionDraft.trim())
                          }
                          onClick={() => void handleAcceptPatternSuggestion()}
                        >
                          <PlusIcon size={13} />
                          <span>{savingPatternSuggestion ? 'Saving…' : 'Accept & Save'}</span>
                        </button>
                        <button
                          type="button"
                          className="wl-btn wl-btn-outline wl-btn-sm"
                          onClick={() => {
                            if (!patternEditingSuggestion) {
                              setPatternSuggestionDraft(patternInsight.suggestedAdjustment);
                            }
                            setPatternEditingSuggestion(!patternEditingSuggestion);
                          }}
                        >
                          {patternEditingSuggestion ? 'Cancel' : 'Edit'}
                        </button>
                        <button
                          type="button"
                          className="hb-mini-btn"
                          onClick={() => setPatternDismissed(true)}
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {patternDismissed && (
                  <div className="hb-pattern-dismissed">
                    <span>Adjustment dismissed.</span>
                    <button
                      type="button"
                      className="hb-inline-link"
                      onClick={() => setPatternDismissed(false)}
                    >
                      Show again
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="wl-empty">
                Save a check-in or habit to analyze your 7-day consistency patterns.
              </div>
            )}
          </section>

          {/* Card 3: Active Goal & Routine Anchor */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Anchored to Your Plan</h3>
                <p className="wl-card-sub">Plan v{state.currentGoal.versionNumber}</p>
              </div>
              <button type="button" className="wl-link-btn" onClick={onGoToPlan}>
                <span>Edit plan</span>
                <ChevronRightIcon size={14} />
              </button>
            </div>

            <div className="hb-plan-anchor">
              <div className="hb-plan-row">
                <TargetIcon size={15} />
                <div>
                  <span className="hb-plan-label">Current Goal</span>
                  <p>{state.currentGoal.goalText}</p>
                </div>
              </div>
              {state.currentGoal.exerciseRoutine && (
                <div className="hb-plan-row">
                  <ActivityIcon size={15} />
                  <div>
                    <span className="hb-plan-label">Routine Focus</span>
                    <p>{state.currentGoal.exerciseRoutine}</p>
                  </div>
                </div>
              )}
              {state.currentGoal.trainerInstructions && (
                <div className="hb-plan-row">
                  <CheckCircleIcon size={15} />
                  <div>
                    <span className="hb-plan-label">Guidelines</span>
                    <p>{state.currentGoal.trainerInstructions}</p>
                  </div>
                </div>
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
