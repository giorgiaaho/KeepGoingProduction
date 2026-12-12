import { useEffect, useState, type FormEvent } from 'react';
import { fetchPlanAlignment, saveGoalPlan } from '../api';
import type { AppStateResponse, PlanAlignmentResponse } from '../types';

interface PlanViewProps {
  state: AppStateResponse;
  onRefresh: () => Promise<void>;
}

export function PlanView({ state, onRefresh }: PlanViewProps) {
  const [goalText, setGoalText] = useState(state.currentGoal.goalText);
  const [trainerInstructions, setTrainerInstructions] = useState(
    state.currentGoal.trainerInstructions
  );
  const [exerciseRoutine, setExerciseRoutine] = useState(state.currentGoal.exerciseRoutine);
  const [trainerCues, setTrainerCues] = useState(state.currentGoal.trainerCues);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [alignment, setAlignment] = useState<PlanAlignmentResponse | null>(null);
  const [checkingAlignment, setCheckingAlignment] = useState(false);
  const [alignmentError, setAlignmentError] = useState<string | null>(null);

  useEffect(() => {
    setGoalText(state.currentGoal.goalText);
    setTrainerInstructions(state.currentGoal.trainerInstructions);
    setExerciseRoutine(state.currentGoal.exerciseRoutine);
    setTrainerCues(state.currentGoal.trainerCues);
  }, [
    state.currentGoal.id,
    state.currentGoal.goalText,
    state.currentGoal.trainerInstructions,
    state.currentGoal.exerciseRoutine,
    state.currentGoal.trainerCues,
  ]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      await saveGoalPlan({
        goalText,
        trainerInstructions,
        exerciseRoutine,
        trainerCues,
      });
      await onRefresh();
      setMessage('Plan updated and saved as a new version. Past check-ins keep their original plan snapshot.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save goal and plan.');
    } finally {
      setSaving(false);
    }
  }

  async function handleCheckAlignment(useLiveDeepSeek = true) {
    setCheckingAlignment(true);
    setAlignmentError(null);
    try {
      const res = await fetchPlanAlignment({
        goalText,
        trainerInstructions,
        exerciseRoutine,
        trainerCues,
        localDate: state.localDate,
        useLiveDeepSeek,
      });
      setAlignment(res);
    } catch (err) {
      setAlignmentError(err instanceof Error ? err.message : 'Unable to review plan alignment.');
    } finally {
      setCheckingAlignment(false);
    }
  }

  return (
    <div>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Goal &amp; Routine Plan</h2>
            <p className="muted" style={{ margin: 0 }}>
              Update your goal or trainer guidance anytime—each change is saved as a dated version.
            </p>
          </div>
          <span className="badge badge-accent">Version {state.currentGoal.versionNumber}</span>
        </div>

        {state.currentGoal.isExample && (
          <div className="alert alert-info">
            Personalize your wellness goal, weekly routine, and trainer notes below to start
            tracking against your own plan.
          </div>
        )}

        {message && <div className="alert alert-success">{message}</div>}
        {error && <div className="alert alert-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="goal-text">Wellness goal</label>
            <input
              id="goal-text"
              type="text"
              value={goalText}
              onChange={(e) => setGoalText(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="trainer-instructions">
              Trainer or clinician notes <span className="field-hint">(optional)</span>
            </label>
            <textarea
              id="trainer-instructions"
              rows={2}
              value={trainerInstructions}
              onChange={(e) => setTrainerInstructions(e.target.value)}
            />
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="plan-routine">
                Weekly exercise routine <span className="field-hint">(optional)</span>
              </label>
              <textarea
                id="plan-routine"
                rows={3}
                value={exerciseRoutine}
                onChange={(e) => setExerciseRoutine(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="plan-cues">
                Form cues &amp; stop signals <span className="field-hint">(optional)</span>
              </label>
              <textarea
                id="plan-cues"
                rows={3}
                value={trainerCues}
                onChange={(e) => setTrainerCues(e.target.value)}
              />
            </div>
          </div>

          <div className="btn-row">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving plan...' : 'Save New Plan Version'}
            </button>
            <button
              type="button"
              className="btn"
              disabled={checkingAlignment || !goalText.trim()}
              onClick={() => void handleCheckAlignment(true)}
            >
              {checkingAlignment ? 'Checking alignment...' : 'Check Plan Alignment (AI)'}
            </button>
          </div>
        </form>

        {checkingAlignment && (
          <div className="alert alert-info" style={{ marginTop: 14, marginBottom: 0 }} role="status">
            Reviewing your draft plan against your last 14 days of saved activity with DeepSeek AI...
          </div>
        )}

        {alignmentError && (
          <div className="alert alert-error" style={{ marginTop: 14, marginBottom: 0 }} role="alert">
            <div>{alignmentError}</div>
            <button
              type="button"
              className="btn btn-small"
              style={{ marginTop: 8 }}
              onClick={() => void handleCheckAlignment(false)}
            >
              Use local plan check
            </button>
          </div>
        )}

        {alignment && !checkingAlignment && (
          <div className="preview-box" style={{ marginTop: 16, marginBottom: 0 }}>
            <div className="btn-row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <strong>{alignment.headline}</strong>
              <span
                className={`badge ${alignment.source === 'deepseek' ? 'badge-live' : 'badge-subtle'}`}
              >
                {alignment.source === 'deepseek'
                  ? `DeepSeek AI (${alignment.model ?? 'deepseek-chat'})`
                  : alignment.fallbackUsed
                    ? 'Local check (fallback)'
                    : 'Local check'}
              </span>
            </div>
            {alignment.fallbackUsed && alignment.aiError && (
              <div className="alert alert-warn" style={{ marginBottom: 10 }}>
                <strong>DeepSeek unavailable:</strong> {alignment.aiError}
              </div>
            )}
            <p className="muted" style={{ marginTop: 0, marginBottom: 8 }}>
              {alignment.summary}
            </p>
            <ul className="clean-list" style={{ marginBottom: 10 }}>
              {alignment.alignmentNotes.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
            <div>
              <strong>Practical tip:</strong> {alignment.practicalTip}
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <h3>Plan History</h3>
        <p className="muted" style={{ margin: '0 0 12px' }}>
          Previous versions stay preserved so past guidance always reflects the goal active at the
          time.
        </p>
        {[...state.goalVersions].reverse().map((v) => {
          const isCurrent = v.id === state.currentGoal.id;
          async function handleCheckAlignment(useLiveDeepSeek = true) {
    setCheckingAlignment(true);
    setAlignmentError(null);
    try {
      const res = await fetchPlanAlignment({
        goalText,
        trainerInstructions,
        exerciseRoutine,
        trainerCues,
        localDate: state.localDate,
        useLiveDeepSeek,
      });
      setAlignment(res);
    } catch (err) {
      setAlignmentError(err instanceof Error ? err.message : 'Unable to review plan alignment.');
    } finally {
      setCheckingAlignment(false);
    }
  }

  return (
            <div key={v.id} className="record-item">
              <div className="badge-row" style={{ marginBottom: 6 }}>
                <strong>Version {v.versionNumber}</strong>
                <span className="badge badge-subtle">{v.localDate}</span>
                {isCurrent && <span className="badge badge-accent">Current</span>}
                {v.isExample && <span className="badge badge-tone">Starter template</span>}
              </div>
              <div style={{ fontWeight: 500 }}>{v.goalText}</div>
              {v.trainerInstructions && (
                <div className="muted" style={{ marginTop: 4 }}>
                  <strong>Notes:</strong> {v.trainerInstructions}
                </div>
              )}
              {v.exerciseRoutine && (
                <div className="muted" style={{ marginTop: 2 }}>
                  <strong>Routine:</strong> {v.exerciseRoutine}
                </div>
              )}
              {v.trainerCues && (
                <div className="muted" style={{ marginTop: 2 }}>
                  <strong>Cues:</strong> {v.trainerCues}
                </div>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}
