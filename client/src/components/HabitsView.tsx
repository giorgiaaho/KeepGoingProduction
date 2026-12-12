import { useEffect, useState, type FormEvent } from 'react';
import {
  deleteRecord,
  getBrowserLocalDate,
  saveEveningCheckIn,
  updateActionOutcome,
} from '../api';
import type {
  ActionOutcome,
  AppStateResponse,
  EffectiveTone,
  MovementOutcome,
  NextActionRecord,
} from '../types';
import { CheckCircleIcon, CheckIcon, ChevronRightIcon, MoonIcon } from './Icons';
import { ProgressRing } from './ProgressRing';

interface HabitsViewProps {
  state: AppStateResponse;
  onRefresh: () => Promise<void>;
  onGoToProgress: () => void;
  onGoToNutrition: () => void;
  onGoToActivity: () => void;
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

function addDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return getBrowserLocalDate(dt);
}

export function HabitsView({
  state,
  onRefresh,
  onGoToProgress,
  onGoToNutrition,
  onGoToActivity,
}: HabitsViewProps) {
  const realCheckIns = state.checkIns.filter((c) => !c.isDemoSample);
  const todayCheckIn = realCheckIns.find((c) => c.localDate === state.localDate) ?? null;

  const [movementOutcome, setMovementOutcome] = useState<MovementOutcome>(
    todayCheckIn?.movementOutcome ?? 'not_recorded'
  );
  const [motivationRating, setMotivationRating] = useState<1 | 2 | 3 | 4 | 5 | null>(
    todayCheckIn?.motivationRating ?? null
  );
  const [eveningNote, setEveningNote] = useState(todayCheckIn?.eveningNote ?? '');
  const [savingCheckIn, setSavingCheckIn] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [checkInMessage, setCheckInMessage] = useState<string | null>(
    todayCheckIn?.eveningCoachMessage ?? null
  );

  const [optimisticOutcomes, setOptimisticOutcomes] = useState<Record<string, ActionOutcome>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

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

  const start7d = addDays(state.localDate, -6);
  const checkIns7d = realCheckIns.filter(
    (c) => c.localDate >= start7d && c.localDate <= state.localDate
  );

  const todayActions: NextActionRecord[] = state.actions
    .filter((a) => !a.isDemoSample && a.localDate === state.localDate)
    .map((a) => (optimisticOutcomes[a.id] ? { ...a, outcome: optimisticOutcomes[a.id] } : a));
  const todayDone = todayActions.filter((a) => a.outcome === 'done').length;

  async function handleSaveCheckIn(e: FormEvent) {
    e.preventDefault();
    setSavingCheckIn(true);
    setSavedNotice(false);
    try {
      const result = await saveEveningCheckIn({
        movementOutcome,
        motivationRating,
        eveningNote,
      });
      setCheckInMessage(result.checkIn.eveningCoachMessage);
      setSavedNotice(true);
      await onRefresh();
    } finally {
      setSavingCheckIn(false);
    }
  }

  async function handleToggleAction(action: NextActionRecord, nextOutcome: ActionOutcome) {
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

  async function handleDeleteCheckIn(id: string) {
    setBusyId(id);
    try {
      await deleteRecord('checkin', id);
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="nu-layout wl-animate-in">
      {/* Top Habits & Check-In Summary Banner */}
      <section className="nu-summary-bar">
        <div className="nu-summary-left">
          <div className="nu-summary-kicker">
            <CheckCircleIcon size={14} />
            <span>Daily Habits &amp; Evening Check-In</span>
            <span className="wl-dot-sep">·</span>
            <span>{state.localDate}</span>
          </div>
          <h2 className="nu-summary-title">Close each day honestly—rest counts too</h2>
          <p className="nu-summary-goal">
            <MoonIcon size={14} />
            <span>
              Rate tomorrow&apos;s motivation before reading your evening coaching reflection.
            </span>
          </p>
          <div className="nu-context-pills">
            <span className="nu-chip">
              <strong>{checkIns7d.length}/7</strong> check-ins this week
            </span>
            <span className="nu-chip">
              <strong>
                {todayDone}/{todayActions.length}
              </strong>{' '}
              today&apos;s actions done
            </span>
            <span className="nu-chip">
              Today:{' '}
              <strong>
                {todayCheckIn
                  ? MOVEMENT_OUTCOME_LABELS[todayCheckIn.movementOutcome]
                  : 'Not logged yet'}
              </strong>
            </span>
          </div>
        </div>

        <div className="nu-summary-ring">
          <ProgressRing
            value={checkIns7d.length}
            max={7}
            size={104}
            strokeWidth={9}
            color="#87B94A"
            centerText={`${checkIns7d.length}/7`}
            centerSubtext="days"
            label="Weekly Check-Ins"
          />
        </div>
      </section>

      <div className="nu-columns">
        {/* Left Column: Evening Check-In Form + 7-Day Check-In Log */}
        <div className="nu-col-main">
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Evening Check-In ({state.localDate})</h3>
                <p className="wl-card-sub">
                  Planned rest and discomfort pauses are healthy choices, never failed workouts
                </p>
              </div>
              <span className="badge badge-accent">Coach: {TONE_LABELS[state.effectiveTone]}</span>
            </div>

            {savedNotice && (
              <div className="alert alert-success" role="status">
                Evening check-in saved for {state.localDate}.
              </div>
            )}

            <form onSubmit={handleSaveCheckIn}>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="habits-movement-outcome">Today&apos;s movement or rest outcome</label>
                  <select
                    id="habits-movement-outcome"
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
                    Motivation for tomorrow <span className="field-hint">(1–5, before note)</span>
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
                <label htmlFor="habits-evening-note">
                  Evening reflection <span className="field-hint">(optional)</span>
                </label>
                <input
                  id="habits-evening-note"
                  type="text"
                  placeholder="e.g., Low energy after work, took a planned rest day"
                  value={eveningNote}
                  onChange={(e) => setEveningNote(e.target.value)}
                />
              </div>

              <button type="submit" className="wl-btn wl-btn-primary" disabled={savingCheckIn}>
                <MoonIcon size={15} />
                <span>{savingCheckIn ? 'Saving...' : 'Save Evening Check-In'}</span>
              </button>
            </form>

            {checkInMessage && (
              <div className="nu-coach-intro" style={{ marginTop: 16, marginBottom: 0 }}>
                <strong>{TONE_LABELS[state.effectiveTone]} note:</strong> {checkInMessage}
              </div>
            )}
          </section>

          {/* Recent 7-Day Check-Ins */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Recent Check-Ins (Last 7 Days)</h3>
                <p className="wl-card-sub">Honest log of workouts, rest days, and motivation</p>
              </div>
              <button type="button" className="wl-link-btn" onClick={onGoToProgress}>
                <span>Full history</span>
                <ChevronRightIcon size={14} />
              </button>
            </div>

            {checkIns7d.length === 0 ? (
              <div className="wl-empty">
                No check-ins saved in the last 7 days yet. Save tonight&apos;s reflection above to
                start your log.
              </div>
            ) : (
              <div className="nu-history-list">
                {checkIns7d
                  .slice()
                  .reverse()
                  .map((ci) => (
                    <article key={ci.id} className="record-item">
                      <div className="btn-row" style={{ justifyContent: 'space-between' }}>
                        <div className="badge-row">
                          <strong>{ci.localDate}</strong>
                          <span className="badge badge-accent">
                            {MOVEMENT_OUTCOME_LABELS[ci.movementOutcome]}
                          </span>
                          <span className="badge badge-tone">
                            Motivation:{' '}
                            {ci.motivationRating !== null ? `${ci.motivationRating}/5` : 'Skipped'}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-small btn-ghost"
                          disabled={busyId === ci.id}
                          onClick={() => void handleDeleteCheckIn(ci.id)}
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
                  ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Today's Daily Action Habits */}
        <aside className="nu-col-side">
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Today&apos;s Habit Steps</h3>
                <p className="wl-card-sub">All meal and movement actions saved for today</p>
              </div>
            </div>

            {todayActions.length === 0 ? (
              <div className="wl-empty">
                <p style={{ margin: '0 0 12px' }}>
                  No daily actions saved yet. Add a step from Nutrition or Activity.
                </p>
                <div className="wl-btn-group" style={{ justifyContent: 'center' }}>
                  <button
                    type="button"
                    className="wl-btn wl-btn-primary wl-btn-sm"
                    onClick={onGoToNutrition}
                  >
                    Go to Nutrition
                  </button>
                  <button
                    type="button"
                    className="wl-btn wl-btn-outline wl-btn-sm"
                    onClick={onGoToActivity}
                  >
                    Go to Activity
                  </button>
                </div>
              </div>
            ) : (
              <ul className="wl-task-list">
                {todayActions.map((action) => {
                  const isDone = action.outcome === 'done';
                  const isSkipped = action.outcome === 'not_today';
                  const isBusy = busyId === action.id;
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
                          void handleToggleAction(action, isDone ? 'not_recorded' : 'done')
                        }
                        aria-label={isDone ? 'Mark not recorded' : 'Mark done'}
                      >
                        {isDone && <CheckIcon size={14} />}
                      </button>
                      <div className="wl-task-content">
                        <div className="wl-task-text">{action.text}</div>
                        <div className="wl-task-meta">
                          <span className="wl-tag">
                            {action.category === 'meal' ? 'Nutrition' : 'Activity'}
                          </span>
                          <span className="wl-task-status-label">
                            {isDone ? 'Done' : isSkipped ? 'Not today' : 'Open'}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`wl-pill-action ${isSkipped ? 'active' : ''}`}
                        disabled={isBusy}
                        onClick={() =>
                          void handleToggleAction(action, isSkipped ? 'not_recorded' : 'not_today')
                        }
                      >
                        Not today
                      </button>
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
