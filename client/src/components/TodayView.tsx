import { useEffect, useState, type FormEvent } from 'react';
import {
  commitReviewAndAction,
  requestExerciseReview,
  saveEveningCheckIn,
  updateActionOutcome,
} from '../api';
import type {
  ActionOutcome,
  AppStateResponse,
  DraftGuidanceResponse,
  EffectiveTone,
  HealthStatus,
  HelpfulnessRating,
  MovementOutcome,
  PainStatus,
} from '../types';
import { NutritionView } from './NutritionView';

interface TodayViewProps {
  state: AppStateResponse;
  health: HealthStatus | null;
  onRefresh: () => Promise<void>;
  onGoToDashboard: () => void;
  initialTab?: 'meals' | 'movement';
  initialMealSlot?: string;
  focusSection?: 'checkin';
  navNonce?: number;
}

const TONE_LABELS: Record<EffectiveTone, string> = {
  balanced: 'Balanced',
  tough_coach: 'Tough coach',
  supportive_bestie: 'Supportive bestie',
};

const MOVEMENT_OUTCOME_LABELS: Record<MovementOutcome, string> = {
  workout: 'Workout completed',
  planned_rest: 'Planned rest day',
  agreed_alternative: 'Agreed alternative',
  discomfort_pause: 'Discomfort-related pause',
  not_completed: 'Not completed',
  not_recorded: 'Not recorded',
};

const ACTION_OUTCOME_LABELS: Record<ActionOutcome, string> = {
  done: 'Done',
  not_today: 'Not today',
  not_recorded: 'Not recorded',
};

export function TodayView({
  state,
  health,
  onRefresh,
  onGoToDashboard,
  initialTab,
  initialMealSlot,
  focusSection,
  navNonce = 0,
}: TodayViewProps) {
  const [activeTab, setActiveTab] = useState<'meals' | 'movement'>(initialTab ?? 'meals');

  // Movement exercise-plan state
  const [exerciseRoutine, setExerciseRoutine] = useState(state.currentGoal.exerciseRoutine);
  const [trainerCues, setTrainerCues] = useState(state.currentGoal.trainerCues);
  const [scheduleNotes, setScheduleNotes] = useState('');
  const [painStatus, setPainStatus] = useState<PainStatus>('none');
  const [painNote, setPainNote] = useState('');
  const [useLiveDeepSeek, setUseLiveDeepSeek] = useState<boolean>(
    Boolean(health?.liveDeepSeekEnabled)
  );

  // Movement draft guidance state
  const [draft, setDraft] = useState<DraftGuidanceResponse | null>(null);
  const [editableAction, setEditableAction] = useState('');
  const [draftHelpfulness, setDraftHelpfulness] = useState<HelpfulnessRating>(null);
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Evening check-in state
  const todayCheckIn = state.checkIns.find(
    (c) => c.localDate === state.localDate && !c.isDemoSample
  );
  const [movementOutcome, setMovementOutcome] = useState<MovementOutcome>(
    todayCheckIn?.movementOutcome ?? 'not_recorded'
  );
  const [motivationRating, setMotivationRating] = useState<1 | 2 | 3 | 4 | 5 | null>(
    todayCheckIn?.motivationRating ?? null
  );
  const [eveningNote, setEveningNote] = useState(todayCheckIn?.eveningNote ?? '');
  const [savingCheckIn, setSavingCheckIn] = useState(false);
  const [checkInMessage, setCheckInMessage] = useState<string | null>(
    todayCheckIn?.eveningCoachMessage ?? null
  );

  useEffect(() => {
    if (health?.liveDeepSeekEnabled) {
      setUseLiveDeepSeek(true);
    }
  }, [health?.liveDeepSeekEnabled]);

  useEffect(() => {
    if (navNonce === 0) return;
    if (initialTab) setActiveTab(initialTab);
    if (focusSection === 'checkin') {
      requestAnimationFrame(() => {
        document.getElementById('evening-checkin-section')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      });
    }
  }, [navNonce, initialTab, focusSection]);

  useEffect(() => {
    setExerciseRoutine(state.currentGoal.exerciseRoutine);
    setTrainerCues(state.currentGoal.trainerCues);
  }, [state.currentGoal.id, state.currentGoal.exerciseRoutine, state.currentGoal.trainerCues]);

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

  const todayMovementActions = state.actions.filter(
    (a) => a.localDate === state.localDate && a.category === 'movement' && !a.isDemoSample
  );
  const recentWorkoutCount = state.checkIns.filter(
    (c) => !c.isDemoSample && c.movementOutcome === 'workout'
  ).length;
  const recentRestCount = state.checkIns.filter(
    (c) =>
      !c.isDemoSample &&
      (c.movementOutcome === 'planned_rest' || c.movementOutcome === 'agreed_alternative')
  ).length;
  const recentPauseCount = state.checkIns.filter(
    (c) => !c.isDemoSample && c.movementOutcome === 'discomfort_pause'
  ).length;

  async function runExerciseRequest(forceLocal = false) {
    setLoadingDraft(true);
    setReviewError(null);
    setStatusMessage(null);
    try {
      const response = await requestExerciseReview({
        exerciseRoutine,
        trainerCues,
        scheduleNotes,
        painStatus,
        painNote,
        useLiveGemini: false,
        useLiveDeepSeek: forceLocal
          ? false
          : Boolean(health?.liveDeepSeekEnabled && useLiveDeepSeek),
      });
      setDraft(response);
      setEditableAction(response.guidance.suggestedNextAction);
      setDraftHelpfulness(null);
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Failed to review exercise plan.');
    } finally {
      setLoadingDraft(false);
    }
  }

  async function handleExerciseSubmit(e: FormEvent) {
    e.preventDefault();
    await runExerciseRequest(false);
  }

  async function handleCommitDraft() {
    if (!draft) return;
    setSavingDraft(true);
    setReviewError(null);
    try {
      await commitReviewAndAction({
        draft,
        selectedActionText: editableAction,
        helpfulnessRating: draftHelpfulness,
      });
      await onRefresh();
      setStatusMessage('Saved movement action and review.');
      setDraft(null);
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Failed to save action.');
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleOutcomeChange(id: string, outcome: ActionOutcome) {
    await updateActionOutcome(id, outcome);
    await onRefresh();
  }

  async function handleSaveCheckIn(e: FormEvent) {
    e.preventDefault();
    setSavingCheckIn(true);
    try {
      const result = await saveEveningCheckIn({
        movementOutcome,
        motivationRating,
        eveningNote,
      });
      setCheckInMessage(result.checkIn.eveningCoachMessage);
      await onRefresh();
    } finally {
      setSavingCheckIn(false);
    }
  }

  return (
    <div>
      <div className="sub-tabs" role="tablist" aria-label="Today sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'meals'}
          className={`sub-tab-btn ${activeTab === 'meals' ? 'active' : ''}`}
          onClick={() => setActiveTab('meals')}
        >
          Nutrition
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'movement'}
          className={`sub-tab-btn ${activeTab === 'movement' ? 'active' : ''}`}
          onClick={() => setActiveTab('movement')}
        >
          Movement
        </button>
      </div>

      {activeTab === 'meals' ? (
        <NutritionView
          state={state}
          health={health}
          onRefresh={onRefresh}
          onGoToDashboard={onGoToDashboard}
          initialMealSlot={initialMealSlot}
          navNonce={navNonce}
        />
      ) : (
        <>
          {statusMessage && (
            <div className="alert alert-success">
              <div className="btn-row" style={{ justifyContent: 'space-between' }}>
                <span>{statusMessage}</span>
                <button type="button" className="btn btn-small" onClick={onGoToDashboard}>
                  View Progress
                </button>
              </div>
            </div>
          )}

          <section className="card">
            <h2>Movement &amp; Routine Check</h2>
            <p className="section-lead">
              Organize your current workout schedule and trainer cues into one realistic next step
              informed by your recent activity and recovery log.
            </p>

            <div className="wl-context-strip" aria-label="Movement context used">
              <span className="wl-context-label">Context used:</span>
              <span className="badge badge-accent">Goal v{state.currentGoal.versionNumber}</span>
              <span className="badge badge-tone">{recentWorkoutCount} workouts</span>
              <span className="badge badge-tone">{recentRestCount} planned rest</span>
              {recentPauseCount > 0 && (
                <span className="badge badge-tone">{recentPauseCount} discomfort pauses</span>
              )}
            </div>

            <form onSubmit={handleExerciseSubmit}>
              <div className="field">
                <label htmlFor="pain-status">Pain or discomfort check</label>
                <select
                  id="pain-status"
                  value={painStatus}
                  onChange={(e) => setPainStatus(e.target.value as PainStatus)}
                >
                  <option value="none">No new or worsening pain</option>
                  <option value="new_or_worsening_pain">
                    New or worsening pain during or after movement
                  </option>
                  <option value="uncertain">
                    Unsure whether discomfort is safe to train through
                  </option>
                </select>
              </div>

              {painStatus !== 'none' && (
                <div className="alert alert-warn">
                  <strong>Safety pause active:</strong> Exercise technique coaching is paused when
                  pain or uncertainty is reported. KeepGoing will suggest a cautious pause and
                  professional follow-up.
                </div>
              )}

              <div className="field">
                <label htmlFor="pain-note">
                  Discomfort note <span className="field-hint">(optional)</span>
                </label>
                <input
                  id="pain-note"
                  type="text"
                  placeholder="e.g., Mild twinge in right knee on stairs"
                  value={painNote}
                  onChange={(e) => setPainNote(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="exercise-routine">Current exercise routine</label>
                <textarea
                  id="exercise-routine"
                  rows={2}
                  value={exerciseRoutine}
                  onChange={(e) => setExerciseRoutine(e.target.value)}
                />
              </div>

              <div className="grid-2">
                <div className="field">
                  <label htmlFor="trainer-cues">
                    Trainer cues <span className="field-hint">(optional)</span>
                  </label>
                  <textarea
                    id="trainer-cues"
                    rows={2}
                    value={trainerCues}
                    onChange={(e) => setTrainerCues(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="schedule-notes">
                    This week&apos;s schedule &amp; rest days
                  </label>
                  <textarea
                    id="schedule-notes"
                    rows={2}
                    placeholder="e.g., Mon/Thu strength, Tue/Fri rest"
                    value={scheduleNotes}
                    onChange={(e) => setScheduleNotes(e.target.value)}
                  />
                </div>
              </div>

              {health?.liveDeepSeekEnabled && painStatus === 'none' && (
                <div className="preview-box" style={{ padding: '10px 14px', marginBottom: 14 }}>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      margin: 0,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={useLiveDeepSeek}
                      onChange={(e) => setUseLiveDeepSeek(e.target.checked)}
                    />
                    <span>
                      <strong>DeepSeek AI ({health.deepSeekModel ?? 'deepseek-chat'})</strong> —
                      personalized routine review
                    </span>
                  </label>
                </div>
              )}

              <button type="submit" className="btn btn-primary" disabled={loadingDraft}>
                {loadingDraft
                  ? painStatus === 'none' && health?.liveDeepSeekEnabled && useLiveDeepSeek
                    ? 'Consulting DeepSeek AI...'
                    : 'Reviewing plan...'
                  : 'Review Exercise Plan'}
              </button>
            </form>
          </section>

          {loadingDraft && (
            <div className="alert alert-info" role="status" aria-live="polite">
              {painStatus === 'none' && health?.liveDeepSeekEnabled && useLiveDeepSeek
                ? 'Generating contextual movement guidance with DeepSeek AI...'
                : 'Preparing structured movement review...'}
            </div>
          )}

          {reviewError && (
            <div className="alert alert-error">
              <div>{reviewError}</div>
              {health?.liveDeepSeekEnabled && useLiveDeepSeek && (
                <button
                  type="button"
                  className="btn btn-small"
                  style={{ marginTop: 10 }}
                  onClick={() => void runExerciseRequest(true)}
                >
                  Continue with local guidance
                </button>
              )}
            </div>
          )}

          {draft && (
            <section className="card" aria-label="Movement Guidance Review">
              <div className="card-header">
                <div>
                  <h3>Your Movement Guidance</h3>
                  <p className="muted" style={{ margin: 0 }}>
                    Review the notes below, customize your next action, and save it to Today.
                  </p>
                </div>
                <div className="badge-row">
                  <span
                    className={`badge ${draft.source === 'deepseek' ? 'badge-live' : 'badge-subtle'}`}
                  >
                    {draft.source === 'deepseek'
                      ? `DeepSeek AI (${draft.model ?? 'deepseek-chat'})`
                      : 'Local guidance'}
                  </span>
                  <span className="badge badge-accent">
                    Coach: {TONE_LABELS[draft.effectiveTone]}
                  </span>
                  <span className="badge badge-tone">
                    Goal v{draft.goalPlanSnapshot.versionNumber}
                  </span>
                </div>
              </div>

              <div className="preview-box">{draft.coachIntro}</div>

              <div className="grid-2" style={{ marginBottom: 14 }}>
                <div className="guidance-column">
                  <h4>What aligns with your goal</h4>
                  <ul className="clean-list">
                    {draft.guidance.fitsGoal.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div className="guidance-column">
                  <h4>What to keep in mind</h4>
                  <ul className="clean-list">
                    {draft.guidance.uncertainties.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="field">
                <label htmlFor="editable-next-action">Next action (edit if you&apos;d like)</label>
                <input
                  id="editable-next-action"
                  type="text"
                  value={editableAction}
                  onChange={(e) => setEditableAction(e.target.value)}
                />
              </div>

              <div className="field">
                <label>
                  Was this helpful? <span className="field-hint">(optional)</span>
                </label>
                <div className="btn-row">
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
              </div>

              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={savingDraft || !editableAction.trim()}
                  onClick={() => void handleCommitDraft()}
                >
                  {savingDraft ? 'Saving...' : 'Save Action & Review'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setDraft(null)}>
                  Discard
                </button>
              </div>
            </section>
          )}

          <section className="card">
            <div className="card-header">
              <div>
                <h3>Today&apos;s Movement Actions</h3>
                <p className="muted" style={{ margin: 0 }}>
                  Mark each step when it fits—unrecorded items stay neutral rather than missed.
                </p>
              </div>
              <span className="badge badge-subtle">{state.localDate}</span>
            </div>

            {todayMovementActions.length === 0 ? (
              <div className="empty-state">
                No movement actions saved for today yet. Run a routine check above to add one.
              </div>
            ) : (
              todayMovementActions.map((action) => (
                <div key={action.id} className="record-item">
                  <div className="btn-row" style={{ justifyContent: 'space-between' }}>
                    <strong>{action.text}</strong>
                    <div className="btn-row">
                      {(['done', 'not_today', 'not_recorded'] as ActionOutcome[]).map((outcome) => (
                        <button
                          key={outcome}
                          type="button"
                          className={`btn btn-small ${action.outcome === outcome ? 'btn-primary' : ''}`}
                          onClick={() => void handleOutcomeChange(action.id, outcome)}
                        >
                          {ACTION_OUTCOME_LABELS[outcome]}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ))
            )}
          </section>
        </>
      )}

      <section id="evening-checkin-section" className="card" style={{ marginTop: 24 }}>
        <div className="card-header">
          <div>
            <h2>Evening Check-In</h2>
            <p className="muted" style={{ margin: 0 }}>
              Log today&apos;s movement or rest day and rate how you feel about tomorrow before
              reading tonight&apos;s note.
            </p>
          </div>
          <span className="badge badge-subtle">{state.localDate}</span>
        </div>

        <form onSubmit={handleSaveCheckIn}>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="movement-outcome">Movement or rest outcome</label>
              <select
                id="movement-outcome"
                value={movementOutcome}
                onChange={(e) => setMovementOutcome(e.target.value as MovementOutcome)}
              >
                {Object.entries(MOVEMENT_OUTCOME_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label>
                Motivation for tomorrow <span className="field-hint">(1–5, optional)</span>
              </label>
              <div className="btn-row" style={{ paddingTop: 4 }}>
                {[1, 2, 3, 4, 5].map((score) => (
                  <button
                    key={score}
                    type="button"
                    className={`btn btn-small ${motivationRating === score ? 'btn-primary' : ''}`}
                    onClick={() =>
                      setMotivationRating(
                        motivationRating === score ? null : (score as 1 | 2 | 3 | 4 | 5)
                      )
                    }
                  >
                    {score}
                  </button>
                ))}
                <button
                  type="button"
                  className={`btn btn-small ${motivationRating === null ? 'btn-primary' : ''}`}
                  onClick={() => setMotivationRating(null)}
                >
                  Skip
                </button>
              </div>
            </div>
          </div>

          <div className="field">
            <label htmlFor="evening-note">
              Evening reflection <span className="field-hint">(optional)</span>
            </label>
            <input
              id="evening-note"
              type="text"
              placeholder="e.g., Low energy after work, took a planned rest day"
              value={eveningNote}
              onChange={(e) => setEveningNote(e.target.value)}
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={savingCheckIn}>
            {savingCheckIn ? 'Saving...' : 'Save Check-In'}
          </button>
        </form>

        {checkInMessage && (
          <div className="alert alert-info" style={{ marginTop: 14, marginBottom: 0 }}>
            <strong>{TONE_LABELS[state.effectiveTone]} note:</strong> {checkInMessage}
          </div>
        )}
      </section>
    </div>
  );
}
