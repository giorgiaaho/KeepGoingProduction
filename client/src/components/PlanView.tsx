import { useEffect, useState, type FormEvent } from 'react';
import { fetchPlanAlignment, getBrowserLocalDate, saveGoalPlan } from '../api';
import type {
  AppStateResponse,
  DaySlotType,
  GoalPlanVersion,
  HealthStatus,
  PlanAlignmentResponse,
  PlanSuggestedChange,
  PlanSuggestionField,
  WeekdayKey,
  WeeklySchedule,
} from '../types';
import {
  ActivityIcon,
  CalendarIcon,
  CheckCircleIcon,
  CheckIcon,
  ChevronRightIcon,
  RefreshIcon,
  SparklesIcon,
  TargetIcon,
  UtensilsIcon,
} from './Icons';
import { ProgressRing } from './ProgressRing';

interface PlanViewProps {
  state: AppStateResponse;
  health: HealthStatus | null;
  onRefresh: () => Promise<void>;
  onGoToProgress?: () => void;
}

type FieldOrigin = 'saved' | 'user' | 'ai' | 'restored';

const WEEKDAYS: WeekdayKey[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const DAY_CYCLE: DaySlotType[] = ['workout', 'light', 'rest', 'flexible'];

const DAY_SLOT_META: Record<DaySlotType, { label: string; short: string }> = {
  workout: { label: 'Workout', short: 'Workout' },
  light: { label: 'Walk / Light', short: 'Light' },
  rest: { label: 'Planned Rest', short: 'Rest' },
  flexible: { label: 'Flexible', short: 'Open' },
};

const FIELD_LABELS: Record<PlanSuggestionField, string> = {
  goalText: 'Active Wellness Goal',
  trainerInstructions: 'Nutrition, Preferences & Trainer Notes',
  exerciseRoutine: 'Weekly Movement Schedule',
  trainerCues: 'Form Cues & Safety Stop Signals',
};

const GOAL_TEMPLATES = [
  'Build steady weekday energy with balanced lunches and 3 weekly movement days',
  'Move 3 days a week while protecting 2+ planned recovery days',
  'Stay consistent with daily meal check-ins and gentle evening mobility',
];

const CUE_TEMPLATES = [
  'Pause immediately if any sharp or worsening joint pain appears',
  'Keep breathing conversational on walks and moderate sessions',
  'Focus on controlled tempo rather than adding heavy load',
];

function addDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return getBrowserLocalDate(dt);
}

function parseScheduleFromRoutine(routine: string): Record<(typeof WEEKDAYS)[number], DaySlotType> {
  const base: Record<(typeof WEEKDAYS)[number], DaySlotType> = {
    Mon: 'flexible',
    Tue: 'flexible',
    Wed: 'flexible',
    Thu: 'flexible',
    Fri: 'flexible',
    Sat: 'flexible',
    Sun: 'flexible',
  };

  if (!routine.trim()) return base;

  const segments = routine.split(/[;.\n]+/).map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    const lower = seg.toLowerCase();
    let slot: DaySlotType = 'workout';
    if (/(rest|off\b|recovery)/.test(lower)) {
      slot = 'rest';
    } else if (/(walk|light|mobility|stretch|yoga|gentle)/.test(lower)) {
      slot = 'light';
    }

    for (const day of WEEKDAYS) {
      const regex = new RegExp(`\\b${day.toLowerCase()}(day|sday|nesday|rsday|urday)?\\b`, 'i');
      if (regex.test(lower)) {
        base[day] = slot;
      }
    }
  }

  return base;
}

function resolveScheduleForVersion(ver: GoalPlanVersion): WeeklySchedule {
  if (ver.weeklySchedule) {
    return {
      Mon: ver.weeklySchedule.Mon ?? 'flexible',
      Tue: ver.weeklySchedule.Tue ?? 'flexible',
      Wed: ver.weeklySchedule.Wed ?? 'flexible',
      Thu: ver.weeklySchedule.Thu ?? 'flexible',
      Fri: ver.weeklySchedule.Fri ?? 'flexible',
      Sat: ver.weeklySchedule.Sat ?? 'flexible',
      Sun: ver.weeklySchedule.Sun ?? 'flexible',
    };
  }
  return parseScheduleFromRoutine(ver.exerciseRoutine);
}

function schedulesEqual(a: WeeklySchedule, b: WeeklySchedule): boolean {
  return WEEKDAYS.every((day) => a[day] === b[day]);
}

function hasAnyConfiguredDay(schedule: WeeklySchedule): boolean {
  return WEEKDAYS.some((day) => schedule[day] !== 'flexible');
}

function formatScheduleToText(schedule: WeeklySchedule): string {
  const groups: Record<DaySlotType, string[]> = {
    workout: [],
    light: [],
    rest: [],
    flexible: [],
  };
  for (const day of WEEKDAYS) {
    groups[schedule[day]].push(day);
  }
  const parts: string[] = [];
  if (groups.workout.length > 0) {
    parts.push(`${groups.workout.join('/')}: planned workout session`);
  }
  if (groups.light.length > 0) {
    parts.push(`${groups.light.join('/')}: light walk or mobility`);
  }
  if (groups.rest.length > 0) {
    parts.push(`${groups.rest.join('/')}: planned recovery & rest`);
  }
  return parts.join('; ');
}

export function PlanView({ state, health, onRefresh, onGoToProgress }: PlanViewProps) {
  const liveDeepSeekAvailable = Boolean(
    health?.liveDeepSeekEnabled && health?.deepSeekApiKeyConfigured
  );

  // Editable draft fields (initialized from active saved version)
  const [goalText, setGoalText] = useState(state.currentGoal.goalText);
  const [trainerInstructions, setTrainerInstructions] = useState(
    state.currentGoal.trainerInstructions
  );
  const [exerciseRoutine, setExerciseRoutine] = useState(state.currentGoal.exerciseRoutine);
  const [trainerCues, setTrainerCues] = useState(state.currentGoal.trainerCues);

  // Explicit provenance per field (Saved vs User Edit vs AI Suggestion vs Loaded from History)
  const [origins, setOrigins] = useState<Record<PlanSuggestionField, FieldOrigin>>({
    goalText: 'saved',
    trainerInstructions: 'saved',
    exerciseRoutine: 'saved',
    trainerCues: 'saved',
  });
  const [loadedFromVersion, setLoadedFromVersion] = useState<number | null>(null);

  // Visual 7-day schedule planner loaded directly from saved weeklySchedule (or fallback parse)
  const savedSchedule = resolveScheduleForVersion(state.currentGoal);
  const [weekSchedule, setWeekSchedule] = useState<WeeklySchedule>(() =>
    resolveScheduleForVersion(state.currentGoal)
  );

  // Save / restore states
  const [saving, setSaving] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [expandedVersionId, setExpandedVersionId] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // DeepSeek AI Planning Companion state
  const [alignment, setAlignment] = useState<PlanAlignmentResponse | null>(null);
  const [checkingAlignment, setCheckingAlignment] = useState(false);
  const [alignmentError, setAlignmentError] = useState<string | null>(null);
  const [clarificationAnswer, setClarificationAnswer] = useState('');
  const [suggestionDecisions, setSuggestionDecisions] = useState<
    Record<string, 'accepted' | 'rejected'>
  >({});

  // Sync draft when active saved goal changes (including re-navigation & refresh)
  const savedScheduleKey = WEEKDAYS.map((d) => savedSchedule[d]).join(',');
  useEffect(() => {
    setGoalText(state.currentGoal.goalText);
    setTrainerInstructions(state.currentGoal.trainerInstructions);
    setExerciseRoutine(state.currentGoal.exerciseRoutine);
    setTrainerCues(state.currentGoal.trainerCues);
    setWeekSchedule(resolveScheduleForVersion(state.currentGoal));
    setOrigins({
      goalText: 'saved',
      trainerInstructions: 'saved',
      exerciseRoutine: 'saved',
      trainerCues: 'saved',
    });
    setLoadedFromVersion(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    state.currentGoal.id,
    state.currentGoal.goalText,
    state.currentGoal.trainerInstructions,
    state.currentGoal.exerciseRoutine,
    state.currentGoal.trainerCues,
    savedScheduleKey,
  ]);

  // Deterministic progress metrics tied to real saved data
  const realActions = state.actions.filter((a) => !a.isDemoSample);
  const realReviews = state.reviews.filter((r) => !r.isDemoSample);
  const realCheckIns = state.checkIns.filter((c) => !c.isDemoSample);

  const currentPlanActions = realActions.filter(
    (a) => a.goalPlanVersionId === state.currentGoal.id
  );
  const currentPlanDone = currentPlanActions.filter((a) => a.outcome === 'done').length;
  const start14d = addDays(state.localDate, -13);
  const checkIns14d = realCheckIns.filter(
    (c) => c.localDate >= start14d && c.localDate <= state.localDate
  );

  // Detect unsaved changes cleanly (including any Mon–Sun schedule tile changes!)
  const scheduleChanged = !schedulesEqual(weekSchedule, savedSchedule);
  const changedFields: PlanSuggestionField[] = [];
  if (goalText.trim() !== state.currentGoal.goalText.trim()) changedFields.push('goalText');
  if (trainerInstructions.trim() !== state.currentGoal.trainerInstructions.trim()) {
    changedFields.push('trainerInstructions');
  }
  if (exerciseRoutine.trim() !== state.currentGoal.exerciseRoutine.trim() || scheduleChanged) {
    changedFields.push('exerciseRoutine');
  }
  if (trainerCues.trim() !== state.currentGoal.trainerCues.trim()) changedFields.push('trainerCues');

  const hasUnsavedChanges = changedFields.length > 0;
  const nextVersionNum = state.currentGoal.versionNumber + 1;

  function updateField(field: PlanSuggestionField, value: string, origin: FieldOrigin) {
    if (field === 'goalText') setGoalText(value);
    if (field === 'trainerInstructions') setTrainerInstructions(value);
    if (field === 'exerciseRoutine') {
      setExerciseRoutine(value);
      const parsedFromText = parseScheduleFromRoutine(value);
      if (hasAnyConfiguredDay(parsedFromText)) {
        setWeekSchedule(parsedFromText);
      }
    }
    if (field === 'trainerCues') setTrainerCues(value);
    setOrigins((prev) => ({ ...prev, [field]: origin }));
    setSaveMessage(null);
  }

  function handleCycleDay(day: WeekdayKey) {
    setWeekSchedule((prev) => {
      const idx = DAY_CYCLE.indexOf(prev[day]);
      const next = DAY_CYCLE[(idx + 1) % DAY_CYCLE.length];
      return { ...prev, [day]: next };
    });
    setOrigins((prev) => ({ ...prev, exerciseRoutine: 'user' }));
    setSaveMessage(null);
  }

  function handleApplyScheduleBuilder() {
    const formatted = formatScheduleToText(weekSchedule);
    if (!formatted) return;
    const trimmed = exerciseRoutine.trim();
    const updated = trimmed
      ? trimmed.includes(formatted)
        ? trimmed
        : `${formatted}. ${trimmed}`
      : formatted;
    setExerciseRoutine(updated);
    setOrigins((prev) => ({ ...prev, exerciseRoutine: 'user' }));
    setSaveMessage(null);
  }

  function handleDiscardDraft() {
    setGoalText(state.currentGoal.goalText);
    setTrainerInstructions(state.currentGoal.trainerInstructions);
    setExerciseRoutine(state.currentGoal.exerciseRoutine);
    setTrainerCues(state.currentGoal.trainerCues);
    setWeekSchedule(resolveScheduleForVersion(state.currentGoal));
    setOrigins({
      goalText: 'saved',
      trainerInstructions: 'saved',
      exerciseRoutine: 'saved',
      trainerCues: 'saved',
    });
    setLoadedFromVersion(null);
    setSuggestionDecisions({});
    setSaveError(null);
  }

  async function handleConfirmSave(e: FormEvent) {
    e.preventDefault();
    if (!goalText.trim()) {
      setSaveError('Please enter a wellness goal before saving.');
      return;
    }
    setSaving(true);
    setSaveMessage(null);
    setSaveError(null);
    try {
      await saveGoalPlan({
        goalText: goalText.trim(),
        trainerInstructions: trainerInstructions.trim(),
        exerciseRoutine: exerciseRoutine.trim(),
        trainerCues: trainerCues.trim(),
        weeklySchedule: weekSchedule,
      });
      await onRefresh();
      setSuggestionDecisions({});
      setSaveMessage(
        `Saved as Plan v${nextVersionNum} (including your Mon–Sun weekly schedule). All pages now use this plan, while previous versions and historical review snapshots remain preserved.`
      );
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save new plan version.');
    } finally {
      setSaving(false);
    }
  }

  async function handleCheckAlignment(useLive = liveDeepSeekAvailable, answerOverride?: string) {
    if (!goalText.trim()) return;
    setCheckingAlignment(true);
    setAlignmentError(null);
    setSuggestionDecisions({});
    try {
      const res = await fetchPlanAlignment({
        goalText: goalText.trim(),
        trainerInstructions: trainerInstructions.trim(),
        exerciseRoutine: exerciseRoutine.trim(),
        trainerCues: trainerCues.trim(),
        weeklySchedule: weekSchedule,
        clarificationAnswer: (answerOverride ?? clarificationAnswer).trim() || undefined,
        localDate: state.localDate,
        useLiveDeepSeek: useLive,
      });
      setAlignment(res);
      if (answerOverride !== undefined) {
        setClarificationAnswer('');
      }
    } catch (err) {
      setAlignmentError(
        err instanceof Error ? err.message : 'Unable to review plan alignment right now.'
      );
    } finally {
      setCheckingAlignment(false);
    }
  }

  function handleAcceptAiChange(change: PlanSuggestedChange, key: string) {
    // Stage into draft only — NEVER overwrite active saved plan automatically!
    updateField(change.field, change.proposedValue, 'ai');
    setSuggestionDecisions((prev) => ({ ...prev, [key]: 'accepted' }));
  }

  function handleRejectAiChange(key: string) {
    setSuggestionDecisions((prev) => ({ ...prev, [key]: 'rejected' }));
  }

  function handleLoadVersionIntoDraft(ver: GoalPlanVersion) {
    setGoalText(ver.goalText);
    setTrainerInstructions(ver.trainerInstructions);
    setExerciseRoutine(ver.exerciseRoutine);
    setTrainerCues(ver.trainerCues);
    setWeekSchedule(resolveScheduleForVersion(ver));
    setOrigins({
      goalText: 'restored',
      trainerInstructions: 'restored',
      exerciseRoutine: 'restored',
      trainerCues: 'restored',
    });
    setLoadedFromVersion(ver.versionNumber);
    setSaveMessage(null);
    setSaveError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleRestoreVersion(ver: GoalPlanVersion) {
    setRestoringId(ver.id);
    setSaveMessage(null);
    setSaveError(null);
    try {
      await saveGoalPlan({
        goalText: ver.goalText,
        trainerInstructions: ver.trainerInstructions,
        exerciseRoutine: ver.exerciseRoutine,
        trainerCues: ver.trainerCues,
        weeklySchedule: resolveScheduleForVersion(ver),
      });
      setConfirmRestoreId(null);
      await onRefresh();
      setSaveMessage(
        `Restored Version ${ver.versionNumber} as new active Plan v${nextVersionNum}. All earlier versions and historical review snapshots stay intact.`
      );
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to restore plan version.');
    } finally {
      setRestoringId(null);
    }
  }

  function renderOriginTag(field: PlanSuggestionField) {
    const origin = origins[field];
    if (origin === 'ai') {
      return <span className="pl-origin-tag ai">AI Suggestion (Unsaved)</span>;
    }
    if (origin === 'user') {
      return <span className="pl-origin-tag user">Your Edit (Unsaved)</span>;
    }
    if (origin === 'restored' && loadedFromVersion !== null) {
      return <span className="pl-origin-tag restored">Loaded from v{loadedFromVersion}</span>;
    }
    return <span className="pl-origin-tag saved">Active v{state.currentGoal.versionNumber}</span>;
  }

  return (
    <div className="pl-layout wl-animate-in">
      {/* 1. Active Wellness Goal Hero Card */}
      <section className="pl-hero-card">
        <div className="pl-hero-left">
          <div className="pl-hero-kicker">
            <TargetIcon size={14} />
            <span>Active Wellness Plan</span>
            <span className="wl-dot-sep">·</span>
            <span>Version {state.currentGoal.versionNumber}</span>
            <span className="wl-dot-sep">·</span>
            <span>Saved {state.currentGoal.localDate}</span>
            {state.currentGoal.isExample && (
              <span className="pl-starter-pill">Starter Template</span>
            )}
          </div>
          <h2 className="pl-hero-goal">{state.currentGoal.goalText}</h2>
          <p className="pl-hero-sub">
            Shape your goal, weekly schedule, and trainer notes below. Every confirmed update saves
            as a new dated version so past reviews always keep their original plan context.
          </p>
          <div className="pl-hero-actions">
            <button
              type="button"
              className="wl-btn wl-btn-lime"
              disabled={checkingAlignment || !goalText.trim()}
              onClick={() => void handleCheckAlignment(liveDeepSeekAvailable)}
            >
              <SparklesIcon size={15} />
              <span>
                {checkingAlignment ? 'Reviewing with DeepSeek…' : 'Review Plan with DeepSeek AI'}
              </span>
            </button>
            {onGoToProgress && (
              <button type="button" className="hb-ai-ghost-btn" onClick={onGoToProgress}>
                <span>View Goal Progress</span>
              </button>
            )}
          </div>
        </div>

        <div className="pl-hero-rings">
          <ProgressRing
            value={currentPlanDone}
            max={Math.max(currentPlanActions.length, 1)}
            size={92}
            strokeWidth={8}
            color="#87B94A"
            trackColor="rgba(255,255,255,0.18)"
            centerText={`${currentPlanDone}/${currentPlanActions.length}`}
            centerSubtext="done"
            label={`v${state.currentGoal.versionNumber} Actions`}
          />
          <ProgressRing
            value={checkIns14d.length}
            max={14}
            size={92}
            strokeWidth={8}
            color="#CBE8A4"
            trackColor="rgba(255,255,255,0.18)"
            centerText={`${checkIns14d.length}/14`}
            centerSubtext="days"
            label="14-Day Rhythm"
          />
        </div>
      </section>

      {/* Alerts */}
      {saveMessage && (
        <div className="alert alert-success" role="status" style={{ marginBottom: 0 }}>
          {saveMessage}
        </div>
      )}
      {saveError && (
        <div className="wl-alert wl-alert-error" role="alert">
          {saveError}
        </div>
      )}

      {/* Unsaved Draft Change Summary Bar (Clear provenance: User Edit vs AI Suggestion) */}
      {hasUnsavedChanges && (
        <section className="pl-draft-banner" role="region" aria-label="Unsaved draft changes">
          <div className="pl-draft-info">
            <div className="pl-draft-title">
              <strong>Unsaved draft changes</strong> — active Plan v{state.currentGoal.versionNumber}{' '}
              is unchanged until you confirm.
            </div>
            <div className="pl-draft-chips">
              {changedFields.map((f) => (
                <span key={f} className={`pl-origin-tag ${origins[f]}`}>
                  {FIELD_LABELS[f]}:{' '}
                  {origins[f] === 'ai'
                    ? 'AI Suggestion'
                    : origins[f] === 'restored' && loadedFromVersion
                      ? `From v${loadedFromVersion}`
                      : 'User Edit'}
                </span>
              ))}
            </div>
          </div>
          <div className="pl-draft-actions">
            <button
              type="button"
              className="wl-btn wl-btn-primary wl-btn-sm"
              disabled={saving}
              onClick={(e) => void handleConfirmSave(e)}
            >
              <CheckIcon size={14} />
              <span>{saving ? 'Saving…' : `Confirm & Save as v${nextVersionNum}`}</span>
            </button>
            <button
              type="button"
              className="wl-btn wl-btn-outline wl-btn-sm"
              disabled={saving}
              onClick={handleDiscardDraft}
            >
              Discard Draft
            </button>
          </div>
        </section>
      )}

      {/* 2. Main Two-Column Planning Workspace */}
      <div className="pl-columns">
        {/* Left Column: Structured Personal Plan Editor */}
        <form className="pl-col-main" onSubmit={handleConfirmSave}>
          {/* Section A: Active Wellness Goal */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">1. Core Wellness Goal</h3>
                <p className="wl-card-sub">
                  Keep it realistic, observable, and connected to your daily life
                </p>
              </div>
              {renderOriginTag('goalText')}
            </div>

            <textarea
              id="plan-goal-text"
              className="pl-textarea"
              rows={2}
              value={goalText}
              onChange={(e) => updateField('goalText', e.target.value, 'user')}
              placeholder="e.g., Keep steady weekday energy with balanced lunches and 3 weekly walks"
              maxLength={280}
              aria-label="Wellness goal"
            />

            <div className="hb-idea-chips" style={{ marginTop: 10 }}>
              <span className="hb-idea-label">Goal ideas:</span>
              {GOAL_TEMPLATES.map((tpl) => (
                <button
                  key={tpl}
                  type="button"
                  className="hb-chip-btn"
                  onClick={() => updateField('goalText', tpl, 'user')}
                >
                  {tpl}
                </button>
              ))}
            </div>
          </section>

          {/* Section B: Interactive Weekly Schedule & Movement Routine */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">2. Weekly Schedule &amp; Movement Routine</h3>
                <p className="wl-card-sub">
                  Tap days to balance planned workouts, light movement, and protected recovery days
                </p>
              </div>
              {renderOriginTag('exerciseRoutine')}
            </div>

            <div className="pl-week-strip" role="group" aria-label="Interactive weekly schedule">
              {WEEKDAYS.map((day) => {
                const slot = weekSchedule[day];
                return (
                  <button
                    key={day}
                    type="button"
                    className={`pl-day-pill slot-${slot}`}
                    onClick={() => handleCycleDay(day)}
                    title={`${day}: ${DAY_SLOT_META[slot].label} (click to change)`}
                  >
                    <span className="pl-day-name">{day}</span>
                    <span className="pl-day-slot">{DAY_SLOT_META[slot].short}</span>
                  </button>
                );
              })}
            </div>

            <div className="pl-week-bar">
              <span className="hb-field-note">
                Click any day to cycle Workout → Light → Rest → Open (saves directly with your plan)
              </span>
              <button
                type="button"
                className="hb-mini-btn"
                onClick={handleApplyScheduleBuilder}
                disabled={!hasAnyConfiguredDay(weekSchedule)}
              >
                <CalendarIcon size={12} />
                <span style={{ marginLeft: 5 }}>Add schedule summary to routine text</span>
              </button>
            </div>

            <label htmlFor="plan-routine-text" className="hb-section-label" style={{ marginTop: 14 }}>
              Movement schedule &amp; planned activities
            </label>
            <textarea
              id="plan-routine-text"
              className="pl-textarea"
              rows={3}
              value={exerciseRoutine}
              onChange={(e) => updateField('exerciseRoutine', e.target.value, 'user')}
              placeholder="e.g., Mon/Wed/Fri: 30-min brisk walk or strength; Tue/Thu/Sun: planned rest & light mobility"
              maxLength={600}
            />
          </section>

          {/* Section C: Nutrition Preferences, Trainer Instructions & Safety Cues */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">3. Nutrition, Preferences &amp; Trainer Guidance</h3>
                <p className="wl-card-sub">
                  Referenced automatically by Nutrition, Activity, Habits, and DeepSeek Insights
                </p>
              </div>
            </div>

            <div className="pl-dual-fields">
              <div className="pl-field-block">
                <div className="pl-field-head">
                  <label htmlFor="plan-trainer-notes" className="hb-section-label" style={{ marginBottom: 0 }}>
                    <UtensilsIcon size={13} />
                    <span>Nutrition preferences &amp; trainer instructions</span>
                  </label>
                  {renderOriginTag('trainerInstructions')}
                </div>
                <textarea
                  id="plan-trainer-notes"
                  className="pl-textarea"
                  rows={3}
                  value={trainerInstructions}
                  onChange={(e) => updateField('trainerInstructions', e.target.value, 'user')}
                  placeholder="e.g., Prioritize balanced protein & veggies at lunch; no heavy lifting two days in a row"
                  maxLength={600}
                />
              </div>

              <div className="pl-field-block">
                <div className="pl-field-head">
                  <label htmlFor="plan-cues-text" className="hb-section-label" style={{ marginBottom: 0 }}>
                    <ActivityIcon size={13} />
                    <span>Form cues &amp; safety stop signals</span>
                  </label>
                  {renderOriginTag('trainerCues')}
                </div>
                <textarea
                  id="plan-cues-text"
                  className="pl-textarea"
                  rows={3}
                  value={trainerCues}
                  onChange={(e) => updateField('trainerCues', e.target.value, 'user')}
                  placeholder="e.g., Keep knees aligned over toes; stop immediately on sharp discomfort"
                  maxLength={600}
                />
                <div className="hb-idea-chips" style={{ marginTop: 8 }}>
                  {CUE_TEMPLATES.map((cue) => (
                    <button
                      key={cue}
                      type="button"
                      className="hb-chip-btn"
                      onClick={() =>
                        updateField(
                          'trainerCues',
                          trainerCues.trim() ? `${trainerCues.trim()}; ${cue}` : cue,
                          'user'
                        )
                      }
                    >
                      + {cue.slice(0, 34)}…
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="pl-save-footer">
              <div className="wl-btn-group">
                <button
                  type="submit"
                  className="wl-btn wl-btn-primary"
                  disabled={saving || !goalText.trim()}
                >
                  <CheckCircleIcon size={15} />
                  <span>
                    {saving ? 'Saving Plan…' : `Save as Plan Version ${nextVersionNum}`}
                  </span>
                </button>
                <button
                  type="button"
                  className="wl-btn wl-btn-outline"
                  disabled={checkingAlignment || !goalText.trim()}
                  onClick={() => void handleCheckAlignment(liveDeepSeekAvailable)}
                >
                  <SparklesIcon size={15} />
                  <span>{checkingAlignment ? 'Reviewing…' : 'Check Plan with DeepSeek AI'}</span>
                </button>
              </div>
              <span className="hb-field-note">
                Saving appends Version {nextVersionNum} and preserves all earlier versions.
              </span>
            </div>
          </section>
        </form>

        {/* Right Column: DeepSeek AI Planning Companion + Version History & Restore */}
        <aside className="pl-col-side">
          {/* Card 1: DeepSeek Planning Companion */}
          <section className="hb-ai-dark-card">
            <div className="hb-ai-head">
              <div className="hb-ai-title-wrap">
                <span className="hb-ai-kicker">
                  <SparklesIcon size={13} />
                  <span>
                    {alignment?.source === 'deepseek'
                      ? `DeepSeek Planning Coach (${alignment.model ?? 'deepseek-chat'})`
                      : alignment?.fallbackUsed
                        ? 'Local Plan Check (Fallback)'
                        : 'DeepSeek Planning Coach'}
                  </span>
                </span>
                <h3>Plan Alignment &amp; Suggestions</h3>
              </div>
              <button
                type="button"
                className="hb-ai-refresh-btn"
                disabled={checkingAlignment || !goalText.trim()}
                onClick={() => void handleCheckAlignment(liveDeepSeekAvailable)}
                title="Review draft plan with DeepSeek AI"
                aria-label="Review draft plan with DeepSeek AI"
              >
                <RefreshIcon size={14} className={checkingAlignment ? 'spinning' : ''} />
              </button>
            </div>

            {!alignment && !checkingAlignment && !alignmentError ? (
              <div className="pl-ai-intro">
                <p className="hb-ai-summary">
                  Let DeepSeek check your draft plan against your last 14 days of real check-ins,
                  spot schedule or recovery conflicts, ask clarifying questions, and propose edits
                  you can accept or reject before saving.
                </p>
                <button
                  type="button"
                  className="hb-ai-light-btn"
                  disabled={!goalText.trim()}
                  onClick={() => void handleCheckAlignment(liveDeepSeekAvailable)}
                >
                  <SparklesIcon size={13} />
                  <span>Analyze My Draft Plan</span>
                </button>
              </div>
            ) : checkingAlignment ? (
              <div className="hb-ai-skeleton" role="status">
                <div className="hb-sk-line wide" />
                <div className="hb-sk-line" />
                <div className="hb-sk-line short" />
              </div>
            ) : alignmentError ? (
              <div className="hb-ai-error-box" role="alert">
                <p>{alignmentError}</p>
                <div className="wl-btn-group">
                  <button
                    type="button"
                    className="hb-ai-light-btn"
                    onClick={() => void handleCheckAlignment(liveDeepSeekAvailable)}
                  >
                    Retry DeepSeek
                  </button>
                  <button
                    type="button"
                    className="hb-ai-ghost-btn"
                    onClick={() => void handleCheckAlignment(false)}
                  >
                    Use local check
                  </button>
                </div>
              </div>
            ) : alignment ? (
              <div className="hb-ai-body">
                {alignment.fallbackUsed && alignment.aiError && (
                  <div className="hb-ai-fallback-pill">
                    Local fallback active — {alignment.aiError}
                  </div>
                )}

                <h4 className="hb-ai-headline">{alignment.headline}</h4>
                <p className="hb-ai-summary">{alignment.summary}</p>

                {/* Potential Conflicts */}
                {alignment.conflicts && alignment.conflicts.length > 0 && (
                  <div className="pl-ai-conflict-box" role="status">
                    <span className="pl-ai-box-label warn">Potential conflicts spotted</span>
                    <ul>
                      {alignment.conflicts.map((c, idx) => (
                        <li key={idx}>{c}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Alignment Notes */}
                {alignment.alignmentNotes.length > 0 && (
                  <ul className="hb-ai-bullets">
                    {alignment.alignmentNotes.map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                  </ul>
                )}

                <div className="pl-ai-tip">
                  <strong>Practical tip:</strong> {alignment.practicalTip}
                </div>

                {/* Clarifying Questions + Answer Box */}
                {alignment.clarifyingQuestions && alignment.clarifyingQuestions.length > 0 && (
                  <div className="pl-ai-clarify">
                    <span className="pl-ai-box-label">Before making bigger changes</span>
                    <ul>
                      {alignment.clarifyingQuestions.map((q, idx) => (
                        <li key={idx}>{q}</li>
                      ))}
                    </ul>
                    <div className="pl-clarify-row">
                      <input
                        type="text"
                        className="hb-ai-edit-input"
                        placeholder="Reply briefly to refine DeepSeek’s suggestions…"
                        value={clarificationAnswer}
                        onChange={(e) => setClarificationAnswer(e.target.value)}
                        maxLength={360}
                        aria-label="Reply to clarifying questions"
                      />
                      <button
                        type="button"
                        className="hb-ai-ghost-btn"
                        disabled={!clarificationAnswer.trim() || checkingAlignment}
                        onClick={() =>
                          void handleCheckAlignment(liveDeepSeekAvailable, clarificationAnswer)
                        }
                      >
                        Refine
                      </button>
                    </div>
                  </div>
                )}

                {/* Accept / Reject Field-Level AI Suggestions (Staged to Draft ONLY!) */}
                {alignment.suggestedChanges && alignment.suggestedChanges.length > 0 && (
                  <div className="pl-ai-changes">
                    <span className="hb-ai-sug-label">
                      Proposed plan edits (accept into draft or reject)
                    </span>
                    {alignment.suggestedChanges.map((change, idx) => {
                      const key = `${change.field}-${idx}`;
                      const decision = suggestionDecisions[key];
                      return (
                        <div key={key} className="pl-ai-change-card">
                          <div className="pl-change-field">{FIELD_LABELS[change.field]}</div>
                          <p className="pl-change-val">{change.proposedValue}</p>
                          <p className="pl-change-reason">
                            <strong>Why:</strong> {change.reason}
                          </p>
                          {decision === 'accepted' ? (
                            <div className="hb-ai-saved-pill">
                              <CheckIcon size={13} />
                              <span>Staged in draft — click Confirm &amp; Save to activate</span>
                            </div>
                          ) : decision === 'rejected' ? (
                            <div className="hb-ai-dismissed">
                              <span>Rejected.</span>
                              <button
                                type="button"
                                className="hb-ai-link-btn"
                                onClick={() =>
                                  setSuggestionDecisions((prev) => {
                                    const copy = { ...prev };
                                    delete copy[key];
                                    return copy;
                                  })
                                }
                              >
                                Undo
                              </button>
                            </div>
                          ) : (
                            <div className="hb-ai-sug-actions">
                              <button
                                type="button"
                                className="hb-ai-light-btn"
                                onClick={() => handleAcceptAiChange(change, key)}
                              >
                                <CheckIcon size={13} />
                                <span>Accept into Draft</span>
                              </button>
                              <button
                                type="button"
                                className="hb-ai-ghost-btn"
                                onClick={() => handleRejectAiChange(key)}
                              >
                                Reject
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null}
          </section>

          {/* Card 2: Plan Version History & Non-Destructive Restore */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Plan Version History</h3>
                <p className="wl-card-sub">
                  {state.goalVersions.length} version{state.goalVersions.length === 1 ? '' : 's'}{' '}
                  preserved — historical reviews keep their original snapshot
                </p>
              </div>
            </div>

            <div className="pl-version-list">
              {[...state.goalVersions].reverse().map((v) => {
                const isCurrent = v.id === state.currentGoal.id;
                const isExpanded = expandedVersionId === v.id || isCurrent;
                const isConfirming = confirmRestoreId === v.id;
                const isRestoring = restoringId === v.id;
                const vReviews = realReviews.filter(
                  (r) => r.goalPlanSnapshot.versionId === v.id
                ).length;
                const vActions = realActions.filter((a) => a.goalPlanVersionId === v.id);
                const vDone = vActions.filter((a) => a.outcome === 'done').length;

                return (
                  <article
                    key={v.id}
                    className={`pl-version-card ${isCurrent ? 'is-current' : ''}`}
                  >
                    <div className="pl-ver-top">
                      <div className="badge-row">
                        <strong>Version {v.versionNumber}</strong>
                        <span className="badge badge-subtle">{v.localDate}</span>
                        {isCurrent && <span className="badge badge-accent">Active</span>}
                        {v.isExample && <span className="badge badge-tone">Starter</span>}
                      </div>
                      {!isCurrent && (
                        <button
                          type="button"
                          className="wl-link-btn"
                          onClick={() =>
                            setExpandedVersionId(expandedVersionId === v.id ? null : v.id)
                          }
                        >
                          <span>{isExpanded ? 'Hide' : 'Details'}</span>
                          <ChevronRightIcon size={13} />
                        </button>
                      )}
                    </div>

                    <p className="pl-ver-goal">{v.goalText}</p>
                    <div className="pr-goal-metrics">
                      <span>
                        {vDone}/{vActions.length} actions done
                      </span>
                      <span>·</span>
                      <span>
                        {vReviews} review{vReviews === 1 ? '' : 's'} linked
                      </span>
                    </div>

                    {isExpanded && (
                      <div className="pl-ver-details">
                        {v.weeklySchedule && hasAnyConfiguredDay(v.weeklySchedule) && (
                          <p>
                            <strong>Weekly tiles:</strong> {formatScheduleToText(v.weeklySchedule)}
                          </p>
                        )}
                        {v.exerciseRoutine && (
                          <p>
                            <strong>Routine:</strong> {v.exerciseRoutine}
                          </p>
                        )}
                        {v.trainerInstructions && (
                          <p>
                            <strong>Notes:</strong> {v.trainerInstructions}
                          </p>
                        )}
                        {v.trainerCues && (
                          <p>
                            <strong>Cues:</strong> {v.trainerCues}
                          </p>
                        )}
                      </div>
                    )}

                    {!isCurrent && (
                      <div className="pl-ver-actions">
                        {isConfirming ? (
                          <div className="pl-confirm-restore">
                            <span>
                              Restore v{v.versionNumber} as new active Plan v{nextVersionNum}?
                            </span>
                            <div className="wl-btn-group">
                              <button
                                type="button"
                                className="wl-btn wl-btn-primary wl-btn-sm"
                                disabled={isRestoring}
                                onClick={() => void handleRestoreVersion(v)}
                              >
                                {isRestoring ? 'Restoring…' : `Yes, Restore as v${nextVersionNum}`}
                              </button>
                              <button
                                type="button"
                                className="wl-btn wl-btn-outline wl-btn-sm"
                                disabled={isRestoring}
                                onClick={() => setConfirmRestoreId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="hb-mini-btn"
                              onClick={() => handleLoadVersionIntoDraft(v)}
                            >
                              Load into Draft
                            </button>
                            <button
                              type="button"
                              className="hb-mini-btn"
                              onClick={() => setConfirmRestoreId(v.id)}
                            >
                              Restore as v{nextVersionNum}
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
