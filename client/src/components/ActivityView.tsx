import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  commitReviewAndAction,
  createQuickAction,
  deleteRecord,
  fetchProgressReflection,
  getBrowserLocalDate,
  requestExerciseReview,
  saveEveningCheckIn,
  updateActionOutcome,
  updateActionText,
  updateReviewHelpfulness,
} from '../api';
import type {
  ActionOutcome,
  AppStateResponse,
  DraftGuidanceResponse,
  EffectiveTone,
  HealthStatus,
  HelpfulnessRating,
  MovementOutcome,
  NextActionRecord,
  PainStatus,
  ProgressReflectionResponse,
} from '../types';
import { ActivityWeeklyChart } from './ActivityWeeklyChart';
import {
  ActivityIcon,
  CalendarIcon,
  CheckIcon,
  ChevronRightIcon,
  MessageCircleIcon,
  PlusIcon,
  RefreshIcon,
  SparklesIcon,
  TargetIcon,
} from './Icons';
import { ProgressRing } from './ProgressRing';

interface ActivityViewProps {
  state: AppStateResponse;
  health: HealthStatus | null;
  onRefresh: () => Promise<void>;
  onGoToProgress: () => void;
  onGoToPlan: () => void;
}

const TONE_LABELS: Record<EffectiveTone, string> = {
  balanced: 'Balanced',
  tough_coach: 'Tough coach',
  supportive_bestie: 'Supportive bestie',
};

const QUICK_STATUS_OPTIONS: Array<{
  value: MovementOutcome;
  label: string;
  sub: string;
}> = [
  { value: 'workout', label: 'Workout', sub: 'Completed session' },
  { value: 'planned_rest', label: 'Planned rest', sub: 'Recovery day' },
  { value: 'agreed_alternative', label: 'Alternative', sub: 'Walk or light swap' },
  { value: 'discomfort_pause', label: 'Discomfort pause', sub: 'Listening to body' },
];

const MOVEMENT_OUTCOME_LABELS: Record<MovementOutcome, string> = {
  workout: 'Workout completed',
  planned_rest: 'Planned rest',
  agreed_alternative: 'Agreed alternative',
  discomfort_pause: 'Discomfort pause',
  not_completed: 'Not completed',
  not_recorded: 'Not recorded',
};

function addDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return getBrowserLocalDate(dt);
}

function formatFriendlyDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

function splitRoutineSegments(routineText: string): string[] {
  return routineText
    .split(/[;\n]+/)
    .map((s) => s.replace(/^Example:\s*/i, '').trim())
    .filter(Boolean);
}

export function ActivityView({
  state,
  health,
  onRefresh,
  onGoToProgress,
  onGoToPlan,
}: ActivityViewProps) {
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  // Pain safety gate + natural activity composer state
  const [painStatus, setPainStatus] = useState<PainStatus>('none');
  const [painNote, setPainNote] = useState('');
  const [activityInput, setActivityInput] = useState('');
  const [trainerCues, setTrainerCues] = useState(state.currentGoal.trainerCues);
  const [scheduleNotes, setScheduleNotes] = useState('');
  const [showAdvancedContext, setShowAdvancedContext] = useState(false);
  const [followUpNote, setFollowUpNote] = useState('');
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

  // Quick status toggle & interactive task states
  const [savingStatus, setSavingStatus] = useState<MovementOutcome | null>(null);
  const [optimisticOutcomes, setOptimisticOutcomes] = useState<Record<string, ActionOutcome>>({});
  const [editingActionId, setEditingActionId] = useState<string | null>(null);
  const [editingActionText, setEditingActionText] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'checkins' | 'reviews'>('all');

  // DeepSeek 7-day consistency insight card state
  const [reflection, setReflection] = useState<ProgressReflectionResponse | null>(null);
  const [reflectionLoading, setReflectionLoading] = useState(true);
  const [reflectionError, setReflectionError] = useState<string | null>(null);
  const [addingReflectionAction, setAddingReflectionAction] = useState(false);
  const [reflectionAdded, setReflectionAdded] = useState(false);

  useEffect(() => {
    if (health?.liveDeepSeekEnabled) {
      setUseLiveDeepSeek(true);
    }
  }, [health?.liveDeepSeekEnabled]);

  useEffect(() => {
    setTrainerCues(state.currentGoal.trainerCues);
  }, [state.currentGoal.id, state.currentGoal.trainerCues]);

  useEffect(() => {
    setOptimisticOutcomes({});
  }, [state.actions]);

  const loadReflection = useCallback(
    async (live = true) => {
      setReflectionLoading(true);
      setReflectionError(null);
      setReflectionAdded(false);
      try {
        const res = await fetchProgressReflection({
          rangeDays: 7,
          localDate: state.localDate,
          useLiveDeepSeek: live,
        });
        setReflection(res);
      } catch (err) {
        setReflectionError(
          err instanceof Error ? err.message : 'Unable to load weekly consistency insight.'
        );
      } finally {
        setReflectionLoading(false);
      }
    },
    [state.localDate]
  );

  useEffect(() => {
    void loadReflection(Boolean(health?.liveDeepSeekEnabled));
  }, [loadReflection, health?.liveDeepSeekEnabled, state.effectiveTone, state.currentGoal.id]);

  // Real non-demo records (strictly deterministic)
  const start7d = addDays(state.localDate, -6);
  const in7d = (d: string) => d >= start7d && d <= state.localDate;

  const realCheckIns = state.checkIns.filter((c) => !c.isDemoSample);
  const checkIns7d = realCheckIns.filter((c) => in7d(c.localDate));
  const todayCheckIn = realCheckIns.find((c) => c.localDate === state.localDate) ?? null;

  const workouts7d = checkIns7d.filter((c) => c.movementOutcome === 'workout').length;
  const recovery7d = checkIns7d.filter(
    (c) => c.movementOutcome === 'planned_rest' || c.movementOutcome === 'agreed_alternative'
  ).length;
  const pauses7d = checkIns7d.filter((c) => c.movementOutcome === 'discomfort_pause').length;
  const steadyDays7d = workouts7d + recovery7d + pauses7d;

  const allMovementActions: NextActionRecord[] = state.actions
    .filter((a) => !a.isDemoSample && a.category === 'movement')
    .map((a) => (optimisticOutcomes[a.id] ? { ...a, outcome: optimisticOutcomes[a.id] } : a));

  const todayMovementActions = allMovementActions.filter((a) => a.localDate === state.localDate);
  const todayMoveDone = todayMovementActions.filter((a) => a.outcome === 'done').length;

  const movementActions7d = allMovementActions.filter((a) => in7d(a.localDate));
  const loggedMove7d = movementActions7d.filter((a) => a.outcome !== 'not_recorded');
  const doneMove7d = loggedMove7d.filter((a) => a.outcome === 'done');

  const realExerciseReviews = state.reviews.filter(
    (r) => !r.isDemoSample && r.reviewType === 'exercise_plan'
  );

  const routineSegments = splitRoutineSegments(state.currentGoal.exerciseRoutine);

  // Quick one-tap movement status logger (preserves existing motivation & evening note!)
  async function handleQuickStatus(outcome: MovementOutcome) {
    setSavingStatus(outcome);
    setReviewError(null);
    try {
      await saveEveningCheckIn({
        movementOutcome: outcome,
        motivationRating: todayCheckIn?.motivationRating ?? null,
        eveningNote: todayCheckIn?.eveningNote ?? '',
      });
      await onRefresh();
      setToastMessage(`Logged today's status as "${MOVEMENT_OUTCOME_LABELS[outcome]}".`);
      void loadReflection(Boolean(health?.liveDeepSeekEnabled && useLiveDeepSeek));
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Unable to save today’s movement status.');
    } finally {
      setSavingStatus(null);
    }
  }

  async function runExerciseGuidance(forceLocal = false, extraScheduleDetail?: string) {
    setLoadingDraft(true);
    setReviewError(null);
    setToastMessage(null);
    const combinedSchedule = [scheduleNotes.trim(), extraScheduleDetail?.trim()]
      .filter(Boolean)
      .join(' · ');
    try {
      const response = await requestExerciseReview({
        exerciseRoutine: activityInput.trim() || (painStatus === 'none' ? state.currentGoal.exerciseRoutine : ''),
        trainerCues,
        scheduleNotes: combinedSchedule,
        painStatus,
        painNote,
        useLiveGemini: false,
        useLiveDeepSeek: forceLocal
          ? false
          : Boolean(health?.liveDeepSeekEnabled && useLiveDeepSeek),
      });
      setDraft(response);
      setEditableAction(response.guidance.suggestedNextAction);
      setIsEditingDraftAction(false);
      setDraftHelpfulness(null);
      if (extraScheduleDetail?.trim()) {
        setScheduleNotes(combinedSchedule);
        setFollowUpNote('');
      }
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Failed to generate activity guidance.');
    } finally {
      setLoadingDraft(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    await runExerciseGuidance(false);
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
      setToastMessage('Saved activity review and added your next movement step.');
      setDraft(null);
      setActivityInput('');
      setPainNote('');
      setFollowUpNote('');
      void loadReflection(Boolean(health?.liveDeepSeekEnabled && useLiveDeepSeek));
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Failed to save activity action.');
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleToggleOutcome(action: NextActionRecord, nextOutcome: ActionOutcome) {
    setOptimisticOutcomes((prev) => ({ ...prev, [action.id]: nextOutcome }));
    setBusyId(action.id);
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
      setBusyId(null);
    }
  }

  async function handleSaveActionText(id: string) {
    const trimmed = editingActionText.trim();
    if (!trimmed) return;
    setBusyId(id);
    try {
      await updateActionText(id, trimmed);
      setEditingActionId(null);
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(kind: 'review' | 'action' | 'checkin', id: string) {
    setBusyId(id);
    try {
      await deleteRecord(kind, id);
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  }

  async function handleRateReview(id: string, rating: HelpfulnessRating) {
    await updateReviewHelpfulness(id, rating);
    await onRefresh();
  }

  async function handleAddReflectionAction() {
    if (!reflection) return;
    setAddingReflectionAction(true);
    try {
      await createQuickAction({
        category: reflection.actionCategory,
        text: reflection.suggestedAdjustment,
        source: reflection.source,
        localDate: state.localDate,
      });
      await onRefresh();
      setReflectionAdded(true);
      setToastMessage('Added weekly adjustment to Today’s planned activities.');
    } finally {
      setAddingReflectionAction(false);
    }
  }

  const reflectionAlreadySaved =
    Boolean(reflection) &&
    state.actions.some(
      (a) =>
        !a.isDemoSample &&
        a.localDate === state.localDate &&
        a.text.trim().toLowerCase() === reflection?.suggestedAdjustment.trim().toLowerCase()
    );

  // Unified recent activity timeline (check-ins + exercise reviews sorted newest first)
  type TimelineEntry =
    | { kind: 'checkin'; date: string; createdAt: string; item: (typeof realCheckIns)[number] }
    | { kind: 'review'; date: string; createdAt: string; item: (typeof realExerciseReviews)[number] };

  const timeline: TimelineEntry[] = [
    ...(historyFilter !== 'reviews'
      ? realCheckIns.map((item) => ({
          kind: 'checkin' as const,
          date: item.localDate,
          createdAt: item.createdAt,
          item,
        }))
      : []),
    ...(historyFilter !== 'checkins'
      ? realExerciseReviews.map((item) => ({
          kind: 'review' as const,
          date: item.localDate,
          createdAt: item.createdAt,
          item,
        }))
      : []),
  ]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 10);

  const ringUsesToday = todayMovementActions.length > 0;
  const ringDone = ringUsesToday ? todayMoveDone : doneMove7d.length;
  const ringDenom = ringUsesToday ? todayMovementActions.length : loggedMove7d.length;

  return (
    <div className="nu-layout wl-animate-in">
      {/* 1. Natural Fitness Hero Banner */}
      <section className="wl-hero act-hero">
        <img
          src="/images/hero-activity.jpg"
          alt="Sunlit home studio with a rolled sage exercise mat, light dumbbells, and water carafe"
          className="wl-hero-bg"
        />
        <div className="wl-hero-scrim" aria-hidden="true" />
        <div className="wl-hero-content">
          <div className="wl-hero-eyebrow">
            <ActivityIcon size={14} />
            <span>{formatFriendlyDate(state.localDate)}</span>
            <span className="wl-dot-sep">·</span>
            <span>Plan v{state.currentGoal.versionNumber}</span>
          </div>
          <h2 className="wl-hero-title">Move steadily, recover honestly.</h2>
          <p className="wl-hero-subtitle">
            Organize your workouts and planned rest days with DeepSeek—respecting pain signals and
            sustainable pacing.
          </p>
          <p className="wl-hero-goal">
            <TargetIcon size={15} />
            <span>{state.currentGoal.goalText}</span>
          </p>
          <div className="wl-hero-actions">
            <button
              type="button"
              className="wl-btn wl-btn-lime"
              onClick={() => composerRef.current?.focus()}
            >
              <SparklesIcon size={15} />
              <span>Plan or log activity</span>
            </button>
            <button type="button" className="wl-btn wl-btn-surface" onClick={onGoToPlan}>
              <CalendarIcon size={15} />
              <span>Edit saved routine</span>
            </button>
          </div>
        </div>
      </section>

      {toastMessage && (
        <div className="alert alert-success" role="status">
          <div className="btn-row" style={{ justifyContent: 'space-between' }}>
            <span>{toastMessage}</span>
            <button type="button" className="btn btn-small" onClick={onGoToProgress}>
              View Progress
            </button>
          </div>
        </div>
      )}

      {/* 2. Today's Movement Status + Dual Circular Progress Indicators */}
      <section className="act-overview-grid wl-animate-in wl-delay-1">
        <div className="wl-card act-status-card">
          <div className="wl-card-head" style={{ marginBottom: 12 }}>
            <div>
              <h3 className="wl-card-title">Today&apos;s Movement Status</h3>
              <p className="wl-card-sub">
                One tap logs today&apos;s workout, planned rest, or discomfort pause—updates your
                weekly rhythm immediately
              </p>
            </div>
            <span className="badge badge-accent">
              {todayCheckIn
                ? MOVEMENT_OUTCOME_LABELS[todayCheckIn.movementOutcome]
                : 'Not logged yet'}
            </span>
          </div>

          <div className="act-status-pills">
            {QUICK_STATUS_OPTIONS.map((opt) => {
              const active = todayCheckIn?.movementOutcome === opt.value;
              const isSaving = savingStatus === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={savingStatus !== null}
                  className={`act-status-tile ${active ? 'active' : ''} ${
                    opt.value === 'discomfort_pause' ? 'caution' : ''
                  }`}
                  onClick={() => void handleQuickStatus(opt.value)}
                >
                  <span className="act-status-tile-title">
                    {isSaving ? 'Saving...' : opt.label}
                    {active && <CheckIcon size={14} />}
                  </span>
                  <span className="act-status-tile-sub">{opt.sub}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="wl-card act-rings-card">
          <div className="wl-rings-row" style={{ marginBottom: 0 }}>
            <ProgressRing
              value={ringDone}
              max={ringDenom || 1}
              size={104}
              strokeWidth={9}
              color="#87B94A"
              centerText={ringDenom > 0 ? `${ringDone}/${ringDenom}` : '0/0'}
              centerSubtext={ringUsesToday ? 'today' : '7d logged'}
              label="Movement Steps"
              caption={ringUsesToday ? 'Updates live on check-off' : 'Logged over last 7 days'}
            />
            <ProgressRing
              value={steadyDays7d}
              max={7}
              size={104}
              strokeWidth={9}
              color="#183D32"
              centerText={`${steadyDays7d}/7`}
              centerSubtext="days"
              label="7-Day Rhythm"
              caption={`${workouts7d} workouts · ${recovery7d} rest`}
            />
          </div>
        </div>
      </section>

      {/* 3. Main Desktop 2-Column Layout */}
      <div className="nu-columns wl-animate-in wl-delay-2">
        {/* Left Main Column */}
        <div className="nu-col-main">
          {/* Natural Language Quick Activity Composer with Built-In Pain Safety Gate */}
          <section className="wl-card">
            <div className="wl-card-head" style={{ marginBottom: 14 }}>
              <div>
                <h3 className="wl-card-title">Quick Activity Check-In &amp; Coach</h3>
                <p className="wl-card-sub">
                  Check comfort first, then describe your movement naturally—DeepSeek respects rest
                  days and never invents progressions
                </p>
              </div>
              <span className="badge badge-subtle">Goal v{state.currentGoal.versionNumber}</span>
            </div>

            <form onSubmit={handleSubmit}>
              {/* Tactile Pain Safety Selector */}
              <div className="act-pain-group" role="radiogroup" aria-label="Pain or discomfort check">
                <button
                  type="button"
                  role="radio"
                  aria-checked={painStatus === 'none'}
                  className={`act-pain-pill ${painStatus === 'none' ? 'selected safe' : ''}`}
                  onClick={() => setPainStatus('none')}
                >
                  <strong>No new or worsening pain</strong>
                  <span>Ready to organize movement</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={painStatus === 'new_or_worsening_pain'}
                  className={`act-pain-pill ${
                    painStatus === 'new_or_worsening_pain' ? 'selected warn' : ''
                  }`}
                  onClick={() => setPainStatus('new_or_worsening_pain')}
                >
                  <strong>New or worsening pain</strong>
                  <span>Pauses technique coaching</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={painStatus === 'uncertain'}
                  className={`act-pain-pill ${painStatus === 'uncertain' ? 'selected warn' : ''}`}
                  onClick={() => setPainStatus('uncertain')}
                >
                  <strong>Unsure if discomfort is safe</strong>
                  <span>Routes to cautious pause</span>
                </button>
              </div>

              {painStatus !== 'none' && (
                <div className="alert alert-warn" role="status" style={{ marginTop: 12 }}>
                  <strong>Pain safety gate active:</strong> Automated movement coaching is suppressed
                  before any AI call. KeepGoing will log a cautious pause and recommend checking in
                  with your trainer, physiotherapist, or clinician.
                  <div style={{ marginTop: 10 }}>
                    <input
                      type="text"
                      className="nu-action-edit-input"
                      style={{ marginBottom: 0 }}
                      placeholder="Optional note: where & when did the discomfort occur? (e.g., Right knee twinge on stairs)"
                      value={painNote}
                      onChange={(e) => setPainNote(e.target.value)}
                      aria-label="Pain or discomfort note"
                    />
                  </div>
                </div>
              )}

              <div className="nu-input-shell" style={{ marginTop: 12 }}>
                <label htmlFor="act-natural-input" className="nu-sr-only">
                  Describe your activity or workout plan
                </label>
                <textarea
                  ref={composerRef}
                  id="act-natural-input"
                  rows={3}
                  className="nu-natural-input"
                  placeholder="Describe your workout, walk, or recovery question naturally — e.g., 'Planning 35-min strength basics (goblet squat, row, press) tonight; legs feel slightly tired from Tuesday'"
                  value={activityInput}
                  onChange={(e) => setActivityInput(e.target.value)}
                />
                <div className="nu-input-footer">
                  <div className="nu-quick-chips">
                    <span className="nu-quick-label">Quick fill:</span>
                    {state.currentGoal.exerciseRoutine && (
                      <button
                        type="button"
                        className="nu-example-chip"
                        onClick={() => setActivityInput(state.currentGoal.exerciseRoutine)}
                      >
                        Use my saved routine
                      </button>
                    )}
                    <button
                      type="button"
                      className="nu-example-chip"
                      onClick={() =>
                        setActivityInput(
                          'Taking a planned recovery day with an easy 20-minute outdoor walk.'
                        )
                      }
                    >
                      Planned rest &amp; easy walk
                    </button>
                    <button
                      type="button"
                      className="nu-example-chip"
                      onClick={() =>
                        setActivityInput(
                          'Short 25-minute moderate strength basics focusing on steady tempo.'
                        )
                      }
                    >
                      Short strength session
                    </button>
                  </div>
                </div>
              </div>

              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="wl-link-btn"
                  onClick={() => setShowAdvancedContext((v) => !v)}
                >
                  {showAdvancedContext
                    ? 'Hide trainer cues & weekly schedule'
                    : '+ Include trainer cues & weekly schedule'}
                </button>
              </div>

              {showAdvancedContext && (
                <div className="grid-2" style={{ marginTop: 10 }}>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label htmlFor="act-cues">
                      Trainer cues <span className="field-hint">(pre-filled from Plan)</span>
                    </label>
                    <textarea
                      id="act-cues"
                      rows={2}
                      value={trainerCues}
                      onChange={(e) => setTrainerCues(e.target.value)}
                    />
                  </div>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label htmlFor="act-schedule">This week&apos;s schedule &amp; rest days</label>
                    <textarea
                      id="act-schedule"
                      rows={2}
                      placeholder="e.g., Tue/Sat strength, Thu walk, other days planned rest"
                      value={scheduleNotes}
                      onChange={(e) => setScheduleNotes(e.target.value)}
                    />
                  </div>
                </div>
              )}

              <div className="nu-composer-bar">
                <div>
                  {painStatus !== 'none' ? (
                    <span className="muted">Safety pause route runs locally (zero AI call)</span>
                  ) : health?.liveDeepSeekEnabled ? (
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
                  disabled={
                    loadingDraft ||
                    (painStatus === 'none' &&
                      !activityInput.trim() &&
                      !state.currentGoal.exerciseRoutine.trim())
                  }
                >
                  <SparklesIcon size={15} />
                  <span>
                    {loadingDraft
                      ? painStatus === 'none' && health?.liveDeepSeekEnabled && useLiveDeepSeek
                        ? 'Asking DeepSeek...'
                        : 'Preparing guidance...'
                      : painStatus !== 'none'
                        ? 'Get Safety Pause Step'
                        : health?.liveDeepSeekEnabled && useLiveDeepSeek
                          ? 'Get Activity Guidance'
                          : 'Review Movement Plan'}
                  </span>
                </button>
              </div>
            </form>

            {loadingDraft && (
              <div className="nu-loading-box" role="status" aria-live="polite">
                <div className="nu-loading-bar" style={{ width: '62%' }} />
                <div className="nu-loading-bar" style={{ width: '90%' }} />
                <span className="muted">
                  {painStatus === 'none' && health?.liveDeepSeekEnabled && useLiveDeepSeek
                    ? 'DeepSeek AI is reviewing your plan alongside your saved goal, workouts, and recovery days...'
                    : 'Preparing structured movement review...'}
                </span>
              </div>
            )}

            {reviewError && (
              <div className="alert alert-error" style={{ marginTop: 14, marginBottom: 0 }} role="alert">
                <div>{reviewError}</div>
                {health?.liveDeepSeekEnabled && useLiveDeepSeek && painStatus === 'none' && (
                  <button
                    type="button"
                    className="btn btn-small"
                    style={{ marginTop: 10 }}
                    onClick={() => void runExerciseGuidance(true)}
                  >
                    Continue with local guidance
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Interactive DeepSeek Activity Guidance Card (Accept / Edit / Clarify / Dismiss) */}
          {draft && (
            <section className="wl-card nu-guidance-card wl-animate-in" aria-label="AI Activity Guidance">
              <div className="wl-card-head">
                <div>
                  <div className="badge-row" style={{ marginBottom: 6 }}>
                    <span
                      className={`badge ${
                        draft.source === 'deepseek'
                          ? 'badge-live'
                          : draft.guidance.painSafetyTriggered
                            ? 'badge-accent'
                            : 'badge-subtle'
                      }`}
                    >
                      {draft.source === 'deepseek'
                        ? `DeepSeek AI · ${draft.model ?? 'deepseek-chat'}`
                        : draft.guidance.painSafetyTriggered
                          ? 'Safety Pause Route'
                          : 'Local guidance'}
                    </span>
                    <span className="badge badge-tone">
                      Coach: {TONE_LABELS[draft.effectiveTone]}
                    </span>
                    <span className="badge badge-subtle">
                      Goal v{draft.goalPlanSnapshot.versionNumber}
                    </span>
                  </div>
                  <h3 className="wl-card-title">Personalized Activity Guidance</h3>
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

              {/* Interactive Follow-Up Questions when exercise info is incomplete */}
              {draft.guidance.clarificationQuestions.length > 0 && !draft.guidance.painSafetyTriggered && (
                <div className="nu-followup-box">
                  <div className="nu-followup-title">
                    <MessageCircleIcon size={15} />
                    <span>A couple of details to refine this plan</span>
                  </div>
                  <ul className="clean-list" style={{ marginBottom: 10 }}>
                    {draft.guidance.clarificationQuestions.map((q, idx) => (
                      <li key={idx}>{q}</li>
                    ))}
                  </ul>
                  <div className="nu-followup-input-row">
                    <input
                      type="text"
                      value={followUpNote}
                      onChange={(e) => setFollowUpNote(e.target.value)}
                      placeholder="Reply with your rest days, effort cap, or trainer cue..."
                      aria-label="Reply to activity follow-up questions"
                    />
                    <button
                      type="button"
                      className="wl-btn wl-btn-outline wl-btn-sm"
                      disabled={loadingDraft || !followUpNote.trim()}
                      onClick={() => void runExerciseGuidance(false, followUpNote)}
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
                    {draft.guidance.fitsGoal.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div className="guidance-column">
                  <h4>Recovery &amp; safety notes</h4>
                  <ul className="clean-list">
                    {draft.guidance.uncertainties.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="nu-action-suggest">
                <div className="nu-action-suggest-head">
                  <span className="nu-action-kicker">Suggested Next Movement Step</span>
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
                    aria-label="Edit suggested movement action"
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

          {/* Weekly Activity Progress Chart */}
          <ActivityWeeklyChart
            endDate={state.localDate}
            checkIns={realCheckIns}
            movementActions={allMovementActions}
            exerciseReviews={realExerciseReviews}
          />

          {/* Recent Workouts & Activity History */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Recent Activity History</h3>
                <p className="wl-card-sub">
                  Logged workouts, planned recovery days, and routine reviews
                </p>
              </div>
              <div className="wl-segmented" role="tablist" aria-label="Activity history filter">
                <button
                  type="button"
                  role="tab"
                  aria-selected={historyFilter === 'all'}
                  className={`wl-seg-btn ${historyFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setHistoryFilter('all')}
                >
                  All
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={historyFilter === 'checkins'}
                  className={`wl-seg-btn ${historyFilter === 'checkins' ? 'active' : ''}`}
                  onClick={() => setHistoryFilter('checkins')}
                >
                  Workouts &amp; Rest
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={historyFilter === 'reviews'}
                  className={`wl-seg-btn ${historyFilter === 'reviews' ? 'active' : ''}`}
                  onClick={() => setHistoryFilter('reviews')}
                >
                  Plan Reviews
                </button>
              </div>
            </div>

            {timeline.length === 0 ? (
              <div className="wl-empty">
                No workouts, rest days, or routine reviews logged yet. Tap a movement status above
                or run a quick activity check-in.
              </div>
            ) : (
              <div className="nu-history-list">
                {timeline.map((entry) => {
                  if (entry.kind === 'checkin') {
                    const ci = entry.item;
                    return (
                      <article key={`ci-${ci.id}`} className="record-item">
                        <div className="btn-row" style={{ justifyContent: 'space-between' }}>
                          <div className="badge-row">
                            <strong>{ci.localDate}</strong>
                            <span className="badge badge-accent">
                              {MOVEMENT_OUTCOME_LABELS[ci.movementOutcome]}
                            </span>
                            {ci.motivationRating !== null && (
                              <span className="badge badge-tone">
                                Motivation: {ci.motivationRating}/5
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            className="btn btn-small btn-ghost"
                            disabled={busyId === ci.id}
                            onClick={() => void handleDelete('checkin', ci.id)}
                          >
                            Delete
                          </button>
                        </div>
                        {ci.eveningNote && (
                          <p className="nu-history-summary" style={{ marginBottom: 0 }}>
                            {ci.eveningNote}
                          </p>
                        )}
                      </article>
                    );
                  }

                  const rev = entry.item;
                  const linkedAction = allMovementActions.find((a) => a.id === rev.selectedActionId);
                  return (
                    <article key={`rev-${rev.id}`} className="record-item">
                      <div className="btn-row" style={{ justifyContent: 'space-between' }}>
                        <div className="badge-row">
                          <strong>{rev.localDate}</strong>
                          <span className="badge badge-tone">Routine Review</span>
                          {rev.guidance.painSafetyTriggered && (
                            <span className="badge badge-accent">Safety Pause</span>
                          )}
                          {rev.source === 'deepseek' && (
                            <span className="badge badge-live">DeepSeek AI</span>
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn btn-small btn-ghost"
                          disabled={busyId === rev.id}
                          onClick={() => void handleDelete('review', rev.id)}
                        >
                          Delete
                        </button>
                      </div>
                      <p className="nu-history-summary">{rev.inputSummary}</p>

                      {linkedAction && (
                        <div className="nu-history-action-row" style={{ marginBottom: 8 }}>
                          <button
                            type="button"
                            className={`wl-task-check ${linkedAction.outcome === 'done' ? 'checked' : ''}`}
                            style={{ width: 22, height: 22 }}
                            disabled={busyId === linkedAction.id}
                            onClick={() =>
                              void handleToggleOutcome(
                                linkedAction,
                                linkedAction.outcome === 'done' ? 'not_recorded' : 'done'
                              )
                            }
                            aria-label="Toggle linked movement action"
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

                      <div className="btn-row">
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
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Companion Column */}
        <aside className="nu-col-side">
          {/* DeepSeek Consistency & Recovery Coach Card */}
          <section className="wl-card wl-coach-card-hero" aria-label="DeepSeek Fitness Consistency Coach">
            <div className="wl-coach-top-row">
              <div className="wl-coach-top" style={{ marginBottom: 0 }}>
                <div className="wl-coach-avatar">
                  <SparklesIcon size={18} />
                </div>
                <div>
                  <h3 className="wl-coach-title">Consistency Coach</h3>
                  <span className="wl-coach-badge">
                    {reflection?.source === 'deepseek'
                      ? `DeepSeek AI · 7-day analysis`
                      : reflection?.fallbackUsed
                        ? 'Local fallback · 7-day'
                        : '7-day rhythm'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className={`wl-coach-refresh ${reflectionLoading ? 'spinning' : ''}`}
                disabled={reflectionLoading}
                onClick={() => void loadReflection(true)}
                aria-label="Refresh weekly consistency insight"
                title="Refresh insight"
              >
                <RefreshIcon size={15} />
              </button>
            </div>

            {reflectionLoading ? (
              <div className="wl-coach-loading" role="status">
                <div className="wl-coach-shimmer" style={{ width: '70%' }} />
                <div className="wl-coach-shimmer" style={{ width: '95%' }} />
                <span className="wl-coach-loading-text">
                  Reviewing your 7-day workouts, rest days, and pacing...
                </span>
              </div>
            ) : reflectionError ? (
              <div className="wl-coach-notice error" role="alert">
                <span>{reflectionError}</span>
                <button
                  type="button"
                  className="wl-tone-pill active"
                  onClick={() => void loadReflection(false)}
                >
                  Use local summary
                </button>
              </div>
            ) : reflection ? (
              <div className="wl-insight-body" style={{ marginBottom: 0 }}>
                {reflection.fallbackUsed && reflection.aiError && (
                  <div className="wl-coach-notice" role="status">
                    <span>
                      <strong>DeepSeek unavailable:</strong> {reflection.aiError}
                    </span>
                    <button
                      type="button"
                      className="wl-tone-pill"
                      onClick={() => void loadReflection(true)}
                    >
                      Retry DeepSeek
                    </button>
                  </div>
                )}

                <div className="wl-insight-headline">{reflection.headline}</div>
                <p className="wl-coach-message">{reflection.summary}</p>

                {reflection.patterns.length > 0 && (
                  <ul className="wl-insight-list">
                    {reflection.patterns.map((p, idx) => (
                      <li key={idx}>{p}</li>
                    ))}
                  </ul>
                )}

                <div className="wl-insight-action-box">
                  <div className="wl-insight-action-label">Recommended focus</div>
                  <div className="wl-insight-action-text">{reflection.suggestedAdjustment}</div>
                  <button
                    type="button"
                    className="wl-btn wl-btn-lime wl-btn-sm wl-btn-full"
                    disabled={addingReflectionAction || reflectionAlreadySaved || reflectionAdded}
                    onClick={() => void handleAddReflectionAction()}
                  >
                    {reflectionAlreadySaved || reflectionAdded ? (
                      <>
                        <CheckIcon size={14} />
                        <span>In Today&apos;s Plan</span>
                      </>
                    ) : addingReflectionAction ? (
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

          {/* Planned Routine & Recovery Days (From Saved Plan) */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Planned Routine &amp; Recovery</h3>
                <p className="wl-card-sub">From your active Plan v{state.currentGoal.versionNumber}</p>
              </div>
              <button type="button" className="wl-link-btn" onClick={onGoToPlan}>
                <span>Edit</span>
                <ChevronRightIcon size={14} />
              </button>
            </div>

            {routineSegments.length === 0 ? (
              <div className="wl-empty">
                No weekly routine saved yet. Add your training and planned rest days in My Plan.
              </div>
            ) : (
              <ul className="act-routine-list">
                {routineSegments.map((seg, idx) => {
                  const isRestOrWalk = /rest|walk|recovery|stretch|mobility/i.test(seg);
                  return (
                    <li key={idx} className="act-routine-row">
                      <span className={`act-routine-dot ${isRestOrWalk ? 'rest' : 'train'}`} />
                      <div className="act-routine-body">
                        <span className="act-routine-tag">
                          {isRestOrWalk ? 'Recovery / Light' : 'Planned Exercise'}
                        </span>
                        <span className="act-routine-text">{seg}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {state.currentGoal.trainerCues && (
              <div className="act-cues-box">
                <span className="act-cues-label">Trainer cues &amp; stop signals</span>
                <p>{state.currentGoal.trainerCues}</p>
              </div>
            )}

            <button
              type="button"
              className="wl-btn wl-btn-outline wl-btn-sm wl-btn-full"
              style={{ marginTop: 12 }}
              onClick={() => {
                setActivityInput(state.currentGoal.exerciseRoutine);
                composerRef.current?.focus();
              }}
            >
              Review routine with DeepSeek
            </button>
          </section>

          {/* Interactive Planned Activities Checklist */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Today&apos;s Planned Activities</h3>
                <p className="wl-card-sub">Complete, adjust, or reschedule anytime</p>
              </div>
              <button type="button" className="wl-link-btn" onClick={onGoToProgress}>
                <span>Progress</span>
                <ChevronRightIcon size={14} />
              </button>
            </div>

            {todayMovementActions.length === 0 ? (
              <div className="wl-empty">
                No movement activities saved for today yet. Accept a DeepSeek suggestion to track it
                here.
              </div>
            ) : (
              <ul className="wl-task-list">
                {todayMovementActions.map((action) => {
                  const isDone = action.outcome === 'done';
                  const isSkipped = action.outcome === 'not_today';
                  const isEditing = editingActionId === action.id;
                  const isBusy = busyId === action.id;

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
                                aria-label="Edit activity text"
                              />
                              <div className="btn-row">
                                <button
                                  type="button"
                                  className="btn btn-primary btn-small"
                                  disabled={isBusy || !editingActionText.trim()}
                                  onClick={() => void handleSaveActionText(action.id)}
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
                            onClick={() => void handleDelete('action', action.id)}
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
