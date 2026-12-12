import { useEffect, useState, type FormEvent } from 'react';
import {
  commitReviewAndAction,
  deleteRecord,
  requestExerciseReview,
  updateActionOutcome,
  updateActionText,
} from '../api';
import type {
  ActionOutcome,
  AppStateResponse,
  DraftGuidanceResponse,
  EffectiveTone,
  HealthStatus,
  HelpfulnessRating,
  NextActionRecord,
  PainStatus,
} from '../types';
import { ActivityIcon, CheckIcon, ChevronRightIcon, SparklesIcon, TargetIcon } from './Icons';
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

export function ActivityView({
  state,
  health,
  onRefresh,
  onGoToProgress,
  onGoToPlan,
}: ActivityViewProps) {
  const [exerciseRoutine, setExerciseRoutine] = useState(state.currentGoal.exerciseRoutine);
  const [trainerCues, setTrainerCues] = useState(state.currentGoal.trainerCues);
  const [scheduleNotes, setScheduleNotes] = useState('');
  const [painStatus, setPainStatus] = useState<PainStatus>('none');
  const [painNote, setPainNote] = useState('');
  const [useLiveDeepSeek, setUseLiveDeepSeek] = useState<boolean>(
    Boolean(health?.liveDeepSeekEnabled)
  );

  const [draft, setDraft] = useState<DraftGuidanceResponse | null>(null);
  const [editableAction, setEditableAction] = useState('');
  const [draftHelpfulness, setDraftHelpfulness] = useState<HelpfulnessRating>(null);
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [optimisticOutcomes, setOptimisticOutcomes] = useState<Record<string, ActionOutcome>>({});
  const [editingActionId, setEditingActionId] = useState<string | null>(null);
  const [editingActionText, setEditingActionText] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (health?.liveDeepSeekEnabled) {
      setUseLiveDeepSeek(true);
    }
  }, [health?.liveDeepSeekEnabled]);

  useEffect(() => {
    setExerciseRoutine(state.currentGoal.exerciseRoutine);
    setTrainerCues(state.currentGoal.trainerCues);
  }, [state.currentGoal.id, state.currentGoal.exerciseRoutine, state.currentGoal.trainerCues]);

  useEffect(() => {
    setOptimisticOutcomes({});
  }, [state.actions]);

  const realCheckIns = state.checkIns.filter((c) => !c.isDemoSample);
  const workoutsCount = realCheckIns.filter((c) => c.movementOutcome === 'workout').length;
  const restCount = realCheckIns.filter(
    (c) => c.movementOutcome === 'planned_rest' || c.movementOutcome === 'agreed_alternative'
  ).length;
  const pauseCount = realCheckIns.filter((c) => c.movementOutcome === 'discomfort_pause').length;

  const movementActions: NextActionRecord[] = state.actions
    .filter((a) => !a.isDemoSample && a.category === 'movement')
    .map((a) => (optimisticOutcomes[a.id] ? { ...a, outcome: optimisticOutcomes[a.id] } : a));

  const todayMovementActions = movementActions.filter((a) => a.localDate === state.localDate);
  const todayMoveDone = todayMovementActions.filter((a) => a.outcome === 'done').length;

  const recentExerciseReviews = state.reviews
    .filter((r) => !r.isDemoSample && r.reviewType === 'exercise_plan')
    .slice()
    .reverse()
    .slice(0, 6);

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

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    await runExerciseRequest(false);
  }

  async function handleCommitDraft() {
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
      setStatusMessage('Saved movement plan review and added your next action.');
      setDraft(null);
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Failed to save movement action.');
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

  async function handleDelete(kind: 'review' | 'action', id: string) {
    setBusyId(id);
    try {
      await deleteRecord(kind, id);
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="nu-layout wl-animate-in">
      {/* Top Activity Summary Banner */}
      <section className="nu-summary-bar">
        <div className="nu-summary-left">
          <div className="nu-summary-kicker">
            <ActivityIcon size={14} />
            <span>Movement &amp; Routine</span>
            <span className="wl-dot-sep">·</span>
            <span>{state.localDate}</span>
          </div>
          <h2 className="nu-summary-title">Steady movement grounded in your trainer cues</h2>
          <p className="nu-summary-goal">
            <TargetIcon size={14} />
            <span>{state.currentGoal.goalText}</span>
          </p>
          <div className="nu-context-pills">
            <span className="nu-chip">
              <strong>{workoutsCount}</strong> {workoutsCount === 1 ? 'workout' : 'workouts'} logged
            </span>
            <span className="nu-chip">
              <strong>{restCount}</strong> planned rest
            </span>
            {pauseCount > 0 && (
              <span className="nu-chip">
                <strong>{pauseCount}</strong> discomfort pauses
              </span>
            )}
            <button type="button" className="wl-link-btn" onClick={onGoToPlan}>
              Edit saved routine
            </button>
          </div>
        </div>

        <div className="nu-summary-ring">
          <ProgressRing
            value={todayMoveDone}
            max={todayMovementActions.length || 1}
            size={104}
            strokeWidth={9}
            color="#183D32"
            centerText={`${todayMoveDone}/${todayMovementActions.length}`}
            centerSubtext="today"
            label="Movement Steps"
          />
        </div>
      </section>

      {statusMessage && (
        <div className="alert alert-success" role="status">
          <div className="btn-row" style={{ justifyContent: 'space-between' }}>
            <span>{statusMessage}</span>
            <button type="button" className="btn btn-small" onClick={onGoToProgress}>
              View Progress
            </button>
          </div>
        </div>
      )}

      <div className="nu-columns">
        {/* Left Primary Column: Safety-First Routine Review & History */}
        <div className="nu-col-main">
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Movement &amp; Routine Check</h3>
                <p className="wl-card-sub">
                  Check in on pain signals first, then organize your existing routine and trainer
                  cues into one realistic step
                </p>
              </div>
              <span className="badge badge-accent">Goal v{state.currentGoal.versionNumber}</span>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="field">
                <label htmlFor="pain-status">1. Pain or discomfort safety check</label>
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
                <div className="alert alert-warn" role="status">
                  <strong>Safety pause active:</strong> Automated movement coaching is suppressed
                  before any AI call when pain or uncertainty is flagged. KeepGoing recommends
                  pausing and consulting your trainer, physiotherapist, or clinician.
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
                  <label htmlFor="schedule-notes">This week&apos;s schedule &amp; rest days</label>
                  <textarea
                    id="schedule-notes"
                    rows={2}
                    placeholder="e.g., Tue/Sat strength, Thu walk, other days rest"
                    value={scheduleNotes}
                    onChange={(e) => setScheduleNotes(e.target.value)}
                  />
                </div>
              </div>

              <div className="nu-composer-bar">
                <div>
                  {health?.liveDeepSeekEnabled && painStatus === 'none' ? (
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
                    <span className="muted">
                      {painStatus !== 'none'
                        ? 'Pain safety route runs locally'
                        : 'Using structured local guidance'}
                    </span>
                  )}
                </div>

                <button type="submit" className="wl-btn wl-btn-primary" disabled={loadingDraft}>
                  <ActivityIcon size={15} />
                  <span>
                    {loadingDraft
                      ? painStatus === 'none' && health?.liveDeepSeekEnabled && useLiveDeepSeek
                        ? 'Asking DeepSeek...'
                        : 'Reviewing plan...'
                      : 'Review Exercise Plan'}
                  </span>
                </button>
              </div>
            </form>

            {loadingDraft && (
              <div className="nu-loading-box" role="status" aria-live="polite">
                <div className="nu-loading-bar" style={{ width: '64%' }} />
                <div className="nu-loading-bar" style={{ width: '90%' }} />
                <span className="muted">
                  {painStatus === 'none' && health?.liveDeepSeekEnabled && useLiveDeepSeek
                    ? 'DeepSeek AI is organizing your routine alongside your recent training and recovery log...'
                    : 'Preparing structured movement review...'}
                </span>
              </div>
            )}

            {reviewError && (
              <div className="alert alert-error" style={{ marginTop: 14, marginBottom: 0 }}>
                <div>{reviewError}</div>
                {health?.liveDeepSeekEnabled && useLiveDeepSeek && painStatus === 'none' && (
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
          </section>

          {draft && (
            <section className="wl-card nu-guidance-card wl-animate-in" aria-label="Movement Guidance">
              <div className="wl-card-head">
                <div>
                  <div className="badge-row" style={{ marginBottom: 6 }}>
                    <span
                      className={`badge ${draft.source === 'deepseek' ? 'badge-live' : 'badge-subtle'}`}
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
                  <h3 className="wl-card-title">Your Movement Guidance</h3>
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

              <div className="grid-2" style={{ marginBottom: 16 }}>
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

              <div className="nu-action-suggest">
                <span className="nu-action-kicker" style={{ display: 'block', marginBottom: 6 }}>
                  Suggested Next Step (editable)
                </span>
                <input
                  type="text"
                  className="nu-action-edit-input"
                  value={editableAction}
                  onChange={(e) => setEditableAction(e.target.value)}
                  aria-label="Edit suggested movement action"
                />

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
                      onClick={() => void handleCommitDraft()}
                    >
                      <CheckIcon size={14} />
                      <span>{savingDraft ? 'Saving...' : 'Accept & Save Action'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Recent Movement Reviews */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Recent Movement Reviews</h3>
                <p className="wl-card-sub">Saved routine checks and safety pauses</p>
              </div>
            </div>
            {recentExerciseReviews.length === 0 ? (
              <div className="wl-empty">
                No movement reviews saved yet. Complete a routine check above to save one.
              </div>
            ) : (
              <div className="nu-history-list">
                {recentExerciseReviews.map((rev) => (
                  <article key={rev.id} className="record-item">
                    <div className="btn-row" style={{ justifyContent: 'space-between' }}>
                      <div className="badge-row">
                        <strong>{rev.localDate}</strong>
                        <span className="badge badge-subtle">
                          Goal v{rev.goalPlanSnapshot.versionNumber}
                        </span>
                        {rev.guidance.painSafetyTriggered && (
                          <span className="badge badge-accent">Safety pause</span>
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
                    <p className="nu-history-summary" style={{ marginBottom: 0 }}>
                      {rev.inputSummary}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Companion Column: Today's Movement Actions */}
        <aside className="nu-col-side">
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Today&apos;s Movement Actions</h3>
                <p className="wl-card-sub">Check off, edit, or mark not today</p>
              </div>
              <button type="button" className="wl-link-btn" onClick={onGoToProgress}>
                <span>Progress</span>
                <ChevronRightIcon size={14} />
              </button>
            </div>

            {todayMovementActions.length === 0 ? (
              <div className="wl-empty">
                No movement actions saved for today yet. Review your exercise plan to add one.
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
