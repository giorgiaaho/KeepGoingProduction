import { useEffect, useState, type FormEvent } from 'react';
import { saveGoalPlan } from '../api';
import type { AppStateResponse } from '../types';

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

          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving plan...' : 'Save New Plan Version'}
          </button>
        </form>
      </section>

      <section className="card">
        <h3>Plan History</h3>
        <p className="muted" style={{ margin: '0 0 12px' }}>
          Previous versions stay preserved so past guidance always reflects the goal active at the
          time.
        </p>
        {[...state.goalVersions].reverse().map((v) => {
          const isCurrent = v.id === state.currentGoal.id;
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
