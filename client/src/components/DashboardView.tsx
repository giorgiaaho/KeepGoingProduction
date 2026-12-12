import { useState } from 'react';
import {
  createQuickAction,
  deleteRecord,
  fetchProgressReflection,
  getBrowserLocalDate,
  resetLocalData,
  toggleDemoSamples,
  updateReviewHelpfulness,
} from '../api';
import type {
  ActionOutcome,
  AppStateResponse,
  EffectiveTone,
  HealthStatus,
  HelpfulnessRating,
  MovementOutcome,
  ProgressReflectionResponse,
} from '../types';

interface DashboardViewProps {
  state: AppStateResponse;
  health: HealthStatus | null;
  onRefresh: () => Promise<void>;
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
  not_today: 'Not today',
  not_recorded: 'Not recorded',
};

const TONE_LABELS: Record<EffectiveTone, string> = {
  balanced: 'Balanced',
  tough_coach: 'Tough coach',
  supportive_bestie: 'Supportive bestie',
};

function addDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return getBrowserLocalDate(dt);
}

export function DashboardView({ state, onRefresh }: DashboardViewProps) {
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30>(7);
  const [includeSamples, setIncludeSamples] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reflection, setReflection] = useState<ProgressReflectionResponse | null>(null);
  const [reflectionLoading, setReflectionLoading] = useState(false);
  const [reflectionError, setReflectionError] = useState<string | null>(null);
  const [savingAdjustment, setSavingAdjustment] = useState(false);
  const [adjustmentSaved, setAdjustmentSaved] = useState(false);

  const endDate = state.localDate;
  const startDate = addDays(endDate, -(rangeDays - 1));
  const inRange = (d: string) => d >= startDate && d <= endDate;

  const hasSamples =
    state.reviews.some((r) => r.isDemoSample) ||
    state.actions.some((a) => a.isDemoSample) ||
    state.checkIns.some((c) => c.isDemoSample);

  const filterSample = <T extends { isDemoSample?: boolean }>(items: T[]) =>
    includeSamples ? items : items.filter((item) => !item.isDemoSample);

  const goalChangesInRange = state.goalVersions.filter((g) => inRange(g.localDate));
  const reviewsInRange = filterSample(state.reviews).filter((r) => inRange(r.localDate));
  const actionsInRange = filterSample(state.actions).filter((a) => inRange(a.localDate));
  const checkInsInRange = filterSample(state.checkIns).filter((c) => inRange(c.localDate));

  const mealActions = actionsInRange.filter((a) => a.category === 'meal');
  const movementActions = actionsInRange.filter((a) => a.category === 'movement');

  const mealLoggedOpportunities = mealActions.filter((a) => a.outcome !== 'not_recorded');
  const mealDone = mealLoggedOpportunities.filter((a) => a.outcome === 'done');
  const mealUnknown = mealActions.filter((a) => a.outcome === 'not_recorded');

  const moveLoggedOpportunities = movementActions.filter((a) => a.outcome !== 'not_recorded');
  const moveDone = moveLoggedOpportunities.filter((a) => a.outcome === 'done');
  const moveUnknown = movementActions.filter((a) => a.outcome === 'not_recorded');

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

  const helpfulCount = reviewsInRange.filter((r) => r.helpfulnessRating === 'helpful').length;
  const notHelpfulCount = reviewsInRange.filter((r) => r.helpfulnessRating === 'not_helpful').length;
  const unratedCount = reviewsInRange.filter((r) => r.helpfulnessRating === null).length;

  const linkedActionIds = new Set(
    reviewsInRange.map((r) => r.selectedActionId).filter((id): id is string => Boolean(id))
  );
  const standaloneActions = actionsInRange.filter((a) => !linkedActionIds.has(a.id));

  const daySlots: string[] = [];
  for (let i = 0; i < rangeDays; i += 1) {
    daySlots.push(addDays(startDate, i));
  }

  async function handleSampleAction(action: 'load' | 'clear') {
    setBusy(true);
    try {
      await toggleDemoSamples(action);
      setIncludeSamples(action === 'load');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(kind: 'review' | 'action' | 'checkin', id: string) {
    setBusy(true);
    try {
      await deleteRecord(kind, id);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleRateReview(id: string, rating: HelpfulnessRating) {
    await updateReviewHelpfulness(id, rating);
    await onRefresh();
  }

  async function handleGenerateReflection(useLiveDeepSeek = true, targetRange = rangeDays) {
    setReflectionLoading(true);
    setReflectionError(null);
    setAdjustmentSaved(false);
    try {
      const res = await fetchProgressReflection({
        rangeDays: targetRange,
        localDate: state.localDate,
        useLiveDeepSeek,
      });
      setReflection(res);
    } catch (err) {
      setReflectionError(
        err instanceof Error ? err.message : 'Unable to generate progress reflection.'
      );
    } finally {
      setReflectionLoading(false);
    }
  }

  async function handleAddAdjustmentToToday() {
    if (!reflection) return;
    setSavingAdjustment(true);
    try {
      await createQuickAction({
        category: reflection.actionCategory,
        text: reflection.suggestedAdjustment,
        source: reflection.source,
        localDate: state.localDate,
      });
      await onRefresh();
      setAdjustmentSaved(true);
    } finally {
      setSavingAdjustment(false);
    }
  }

  async function handleReset() {
    setBusy(true);
    try {
      await resetLocalData();
      setConfirmResetOpen(false);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <section className="card">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h2>Progress Overview</h2>
            <div className="muted">
              {startDate} — {endDate} ({rangeDays} days)
            </div>
          </div>
          <div className="btn-row">
            {([7, 14, 30] as const).map((days) => (
              <button
                key={days}
                type="button"
                className={`btn btn-small ${rangeDays === days ? 'btn-primary' : ''}`}
                onClick={() => setRangeDays(days)}
              >
                {days} days
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="grid-4">
        <div className="stat-card">
          <div className="stat-label">Active Plan</div>
          <div className="stat-value">v{state.currentGoal.versionNumber}</div>
          <div className="stat-sub">
            {goalChangesInRange.length}{' '}
            {goalChangesInRange.length === 1 ? 'update' : 'updates'} in range
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Evening Check-Ins</div>
          <div className="stat-value">{checkInsInRange.length}</div>
          <div className="stat-sub">Saved in last {rangeDays} days</div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Meal Actions</div>
          <div className="stat-value">
            {mealLoggedOpportunities.length > 0
              ? `${mealDone.length} / ${mealLoggedOpportunities.length}`
              : '0 / 0'}
          </div>
          <div className="stat-sub">
            Done of logged · {mealUnknown.length} not recorded
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Movement Actions</div>
          <div className="stat-value">
            {moveLoggedOpportunities.length > 0
              ? `${moveDone.length} / ${moveLoggedOpportunities.length}`
              : '0 / 0'}
          </div>
          <div className="stat-sub">
            Done of logged · {moveUnknown.length} not recorded
          </div>
        </div>
      </div>

      <section className="card">
        <div className="card-header">
          <div>
            <h3>AI Progress Reflection ({rangeDays} days)</h3>
            <p className="muted" style={{ margin: 0 }}>
              Synthesizes your saved {rangeDays}-day check-ins, actions, and notes into gentle
              pattern observations—all numbers above remain deterministic.
            </p>
          </div>
          <div className="btn-row">
            {reflection && (
              <span
                className={`badge ${reflection.source === 'deepseek' ? 'badge-live' : 'badge-subtle'}`}
              >
                {reflection.source === 'deepseek'
                  ? `DeepSeek AI (${reflection.model ?? 'deepseek-chat'})`
                  : reflection.fallbackUsed
                    ? 'Local reflection (fallback)'
                    : 'Local reflection'}
              </span>
            )}
            <button
              type="button"
              className="btn btn-primary btn-small"
              disabled={reflectionLoading}
              onClick={() => void handleGenerateReflection(true, rangeDays)}
            >
              {reflectionLoading
                ? 'Analyzing...'
                : reflection
                  ? 'Refresh reflection'
                  : 'Generate reflection'}
            </button>
          </div>
        </div>

        {reflectionLoading && (
          <div className="alert alert-info" role="status" aria-live="polite">
            Generating your {rangeDays}-day reflection with DeepSeek AI...
          </div>
        )}

        {reflectionError && (
          <div className="alert alert-error" role="alert">
            <div>{reflectionError}</div>
            <div className="btn-row" style={{ marginTop: 8 }}>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => void handleGenerateReflection(false, rangeDays)}
              >
                Use local reflection
              </button>
            </div>
          </div>
        )}

        {reflection && !reflectionLoading && (
          <div>
            {reflection.fallbackUsed && reflection.aiError && (
              <div className="alert alert-warn">
                <strong>DeepSeek unavailable:</strong> {reflection.aiError}
              </div>
            )}
            <div style={{ fontWeight: 700, fontSize: '1rem', marginBottom: 6 }}>
              {reflection.headline}
            </div>
            <p className="section-lead" style={{ marginBottom: 10 }}>
              {reflection.summary}
            </p>
            <ul className="clean-list" style={{ marginBottom: 14 }}>
              {reflection.patterns.map((p, idx) => (
                <li key={idx}>{p}</li>
              ))}
            </ul>
            <div className="preview-box" style={{ marginBottom: 0 }}>
              <div className="btn-row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <span className="muted" style={{ display: 'block', marginBottom: 2 }}>
                    Suggested {reflection.actionCategory} adjustment
                  </span>
                  <strong>{reflection.suggestedAdjustment}</strong>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-small"
                  disabled={savingAdjustment || adjustmentSaved}
                  onClick={() => void handleAddAdjustmentToToday()}
                >
                  {adjustmentSaved
                    ? 'Added to Today'
                    : savingAdjustment
                      ? 'Adding...'
                      : '+ Add to Today’s Plan'}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      <div className="grid-2" style={{ marginBottom: 18 }}>
        <section className="card" style={{ marginBottom: 0 }}>
          <h3>Movement &amp; Rest Outcomes</h3>
          {checkInsInRange.length === 0 ? (
            <div className="empty-state" style={{ marginTop: 10 }}>
              No evening check-ins recorded in this window yet.
            </div>
          ) : (
            <ul className="metric-list">
              {(Object.keys(MOVEMENT_LABELS) as MovementOutcome[]).map((key) => (
                <li key={key} className="metric-row">
                  <span>{MOVEMENT_LABELS[key]}</span>
                  <span className="metric-count">{movementCounts[key]}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card" style={{ marginBottom: 0 }}>
          <h3>Guidance Helpfulness</h3>
          {reviewsInRange.length === 0 ? (
            <div className="empty-state" style={{ marginTop: 10 }}>
              No saved guidance reviews in this window yet.
            </div>
          ) : (
            <ul className="metric-list">
              <li className="metric-row">
                <span>Helpful</span>
                <span className="metric-count">{helpfulCount}</span>
              </li>
              <li className="metric-row">
                <span>Not helpful</span>
                <span className="metric-count">{notHelpfulCount}</span>
              </li>
              <li className="metric-row">
                <span>Unrated</span>
                <span className="metric-count">{unratedCount}</span>
              </li>
            </ul>
          )}
        </section>
      </div>

      <section className="card">
        <h3>Motivation History (1–5)</h3>
        <p className="muted" style={{ margin: '0 0 8px' }}>
          Recorded before evening coaching notes. Days without a rating stay blank rather than zero.
        </p>
        {checkInsInRange.filter((c) => c.motivationRating !== null).length === 0 ? (
          <div className="empty-state">
            No motivation ratings recorded in this date range yet.
          </div>
        ) : (
          <div className="motivation-grid">
            {daySlots.map((day) => {
              const ci = checkInsInRange.find((c) => c.localDate === day);
              if (!ci) {
                return rangeDays <= 14 ? (
                  <div key={day} className="motivation-row muted">
                    <span>{day}</span>
                    <span>—</span>
                  </div>
                ) : null;
              }
              const rating = ci.motivationRating;
              return (
                <div key={ci.id} className="motivation-row">
                  <div className="badge-row">
                    <strong>{ci.localDate}</strong>
                    {ci.isDemoSample && <span className="badge badge-subtle">Sample</span>}
                  </div>
                  {rating !== null ? (
                    <div className="motivation-dots" aria-label={`${rating} out of 5`}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <span key={n} className={`dot ${n <= rating ? 'filled' : ''}`} />
                      ))}
                      <strong style={{ marginLeft: 6 }}>{rating} / 5</strong>
                    </div>
                  ) : (
                    <span className="muted">— (skipped)</span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="card">
        <h3>Activity Log</h3>
        {reviewsInRange.length === 0 &&
        standaloneActions.length === 0 &&
        checkInsInRange.length === 0 ? (
          <div className="empty-state">
            No reviews, actions, or check-ins saved in this date range yet.
          </div>
        ) : (
          <>
            {reviewsInRange
              .slice()
              .reverse()
              .map((rev) => {
                const linkedAction = actionsInRange.find((a) => a.id === rev.selectedActionId);
                return (
                  <div key={rev.id} className="record-item">
                    <div className="btn-row" style={{ justifyContent: 'space-between' }}>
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
                        className="btn btn-small btn-ghost"
                        disabled={busy}
                        onClick={() => handleDelete('review', rev.id)}
                      >
                        Delete
                      </button>
                    </div>

                    <div style={{ marginTop: 8 }}>{rev.inputSummary}</div>

                    {linkedAction && (
                      <div
                        className="btn-row"
                        style={{ justifyContent: 'space-between', marginTop: 8 }}
                      >
                        <div className="badge-row">
                          <span className="muted">Next action:</span>
                          <strong>{linkedAction.text}</strong>
                          <span className="badge badge-tone">
                            {ACTION_OUTCOME_LABELS[linkedAction.outcome]}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-small btn-ghost"
                          disabled={busy}
                          onClick={() => handleDelete('action', linkedAction.id)}
                        >
                          Remove action
                        </button>
                      </div>
                    )}

                    <div className="btn-row" style={{ marginTop: 10 }}>
                      <span className="muted">Rating:</span>
                      <button
                        type="button"
                        className={`btn btn-small ${rev.helpfulnessRating === 'helpful' ? 'btn-primary' : ''}`}
                        onClick={() =>
                          handleRateReview(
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
                          handleRateReview(
                            rev.id,
                            rev.helpfulnessRating === 'not_helpful' ? null : 'not_helpful'
                          )
                        }
                      >
                        Not helpful
                      </button>
                    </div>
                  </div>
                );
              })}

            {standaloneActions.length > 0 && (
              <>
                <h4>Saved Actions</h4>
                {standaloneActions
                  .slice()
                  .reverse()
                  .map((action) => (
                    <div key={action.id} className="record-item">
                      <div className="btn-row" style={{ justifyContent: 'space-between' }}>
                        <div className="badge-row">
                          <strong>{action.localDate}</strong>
                          <span className="badge badge-accent">
                            {action.category === 'meal' ? 'Meal' : 'Movement'}
                          </span>
                          <span>{action.text}</span>
                          <span className="badge badge-tone">
                            {ACTION_OUTCOME_LABELS[action.outcome]}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-small btn-ghost"
                          disabled={busy}
                          onClick={() => handleDelete('action', action.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
              </>
            )}

            {checkInsInRange.length > 0 && (
              <>
                <h4>Evening Check-Ins</h4>
                {checkInsInRange
                  .slice()
                  .reverse()
                  .map((ci) => (
                    <div key={ci.id} className="record-item">
                      <div className="btn-row" style={{ justifyContent: 'space-between' }}>
                        <div className="badge-row">
                          <strong>{ci.localDate}</strong>
                          <span className="badge badge-tone">
                            {MOVEMENT_LABELS[ci.movementOutcome]}
                          </span>
                          <span className="muted">
                            Motivation:{' '}
                            {ci.motivationRating !== null ? `${ci.motivationRating}/5` : 'Skipped'}
                          </span>
                          {ci.isDemoSample && <span className="badge badge-subtle">Sample</span>}
                        </div>
                        <button
                          type="button"
                          className="btn btn-small btn-ghost"
                          disabled={busy}
                          onClick={() => handleDelete('checkin', ci.id)}
                        >
                          Delete
                        </button>
                      </div>
                      {ci.eveningNote && (
                        <div className="muted" style={{ marginTop: 6 }}>
                          {ci.eveningNote}
                        </div>
                      )}
                    </div>
                  ))}
              </>
            )}
          </>
        )}
      </section>

      <section className="card">
        <h3>Data &amp; Privacy</h3>
        <p className="muted" style={{ marginTop: 4 }}>
          Your goals, reflections, and check-ins are stored locally on this device. Uploaded meal
          photos are processed in memory only and never saved to disk.
        </p>

        <div className="btn-row" style={{ marginTop: 12 }}>
          {hasSamples ? (
            <>
              <label className="muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="checkbox"
                  checked={includeSamples}
                  onChange={(e) => setIncludeSamples(e.target.checked)}
                />
                Include sample entries in totals
              </label>
              <button
                type="button"
                className="btn btn-small"
                disabled={busy}
                onClick={() => handleSampleAction('clear')}
              >
                Clear sample entries
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-small"
              disabled={busy}
              onClick={() => handleSampleAction('load')}
            >
              Preview with sample entry
            </button>
          )}

          {!confirmResetOpen && (
            <button
              type="button"
              className="btn btn-small btn-danger-outline"
              onClick={() => setConfirmResetOpen(true)}
            >
              Reset all data...
            </button>
          )}
        </div>

        {confirmResetOpen && (
          <div className="alert alert-error" style={{ marginTop: 12, marginBottom: 0 }}>
            <strong>Confirm data reset:</strong> This permanently removes all saved goals, reviews,
            actions, and evening check-ins from this device.
            <div className="btn-row" style={{ marginTop: 10 }}>
              <button
                type="button"
                className="btn btn-small btn-danger"
                disabled={busy}
                onClick={handleReset}
              >
                Yes, reset all data
              </button>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => setConfirmResetOpen(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
