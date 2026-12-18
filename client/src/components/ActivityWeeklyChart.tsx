import { useState } from 'react';
import { getBrowserLocalDate } from '../api';
import type { CheckInRecord, MovementOutcome, NextActionRecord, SavedReview } from '../types';

interface ActivityWeeklyChartProps {
  endDate: string;
  checkIns: CheckInRecord[];
  movementActions: NextActionRecord[];
  exerciseReviews: SavedReview[];
}

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const OUTCOME_DISPLAY: Record<
  MovementOutcome,
  { label: string; tone: 'workout' | 'rest' | 'pause' | 'neutral'; heightPct: number }
> = {
  workout: { label: 'Workout', tone: 'workout', heightPct: 92 },
  agreed_alternative: { label: 'Agreed alternative', tone: 'rest', heightPct: 72 },
  planned_rest: { label: 'Planned rest', tone: 'rest', heightPct: 58 },
  discomfort_pause: { label: 'Discomfort pause', tone: 'pause', heightPct: 48 },
  not_completed: { label: 'Not completed', tone: 'neutral', heightPct: 24 },
  not_recorded: { label: 'Not recorded', tone: 'neutral', heightPct: 18 },
};

function addDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return getBrowserLocalDate(dt);
}

function getWeekday(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return SHORT_WEEKDAYS[new Date(y, m - 1, d).getDay()];
}

export function ActivityWeeklyChart({
  endDate,
  checkIns,
  movementActions,
  exerciseReviews,
}: ActivityWeeklyChartProps) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(endDate, i - 6);
    const ci = checkIns.find((c) => c.localDate === date) ?? null;
    const dayActions = movementActions.filter((a) => a.localDate === date);
    const doneActions = dayActions.filter((a) => a.outcome === 'done').length;
    const dayReviews = exerciseReviews.filter((r) => r.localDate === date).length;

    return {
      date,
      weekday: getWeekday(date),
      dayNum: String(Number(date.split('-')[2])),
      isToday: date === endDate,
      checkIn: ci,
      totalActions: dayActions.length,
      doneActions,
      reviewsCount: dayReviews,
    };
  });

  const hasData = days.some(
    (d) => d.checkIn !== null || d.totalActions > 0 || d.reviewsCount > 0
  );
  const activeDay = selectedIdx !== null ? days[selectedIdx] : null;

  return (
    <section className="wl-card">
      <div className="wl-card-head">
        <div>
          <h3 className="wl-card-title">Weekly Activity Progress</h3>
          <p className="wl-card-sub">
            Workouts, planned recovery days, and movement steps across the last 7 days
          </p>
        </div>
        <span className="badge badge-accent">
          {days.filter((d) => d.checkIn?.movementOutcome === 'workout').length} workouts ·{' '}
          {
            days.filter(
              (d) =>
                d.checkIn?.movementOutcome === 'planned_rest' ||
                d.checkIn?.movementOutcome === 'agreed_alternative'
            ).length
          }{' '}
          recovery
        </span>
      </div>

      {!hasData ? (
        <div className="wl-empty">
          Record today&apos;s workout or planned rest day above, or save a movement step to build
          your 7-day activity chart.
        </div>
      ) : (
        <div className="wl-chart-wrap" onMouseLeave={() => setSelectedIdx(null)}>
          {activeDay && (
            <div className="wl-chart-tooltip" role="status" aria-live="polite">
              <div className="wl-tooltip-date">
                {activeDay.weekday}, {activeDay.date}
                {activeDay.isToday ? ' (Today)' : ''}
              </div>
              <div className="wl-tooltip-grid">
                <span>Status:</span>
                <strong>
                  {activeDay.checkIn
                    ? OUTCOME_DISPLAY[activeDay.checkIn.movementOutcome].label
                    : 'No status logged'}
                </strong>
                <span>Move actions:</span>
                <strong>
                  {activeDay.doneActions} / {activeDay.totalActions}
                </strong>
                <span>Routine checks:</span>
                <strong>{activeDay.reviewsCount}</strong>
                <span>Motivation:</span>
                <strong>
                  {activeDay.checkIn?.motivationRating
                    ? `${activeDay.checkIn.motivationRating} / 5`
                    : '—'}
                </strong>
              </div>
            </div>
          )}

          <div className="wl-chart-bars" role="list" aria-label="7-day activity chart">
            {days.map((day, idx) => {
              const isSelected = selectedIdx === idx;
              const outcomeMeta = day.checkIn
                ? OUTCOME_DISPLAY[day.checkIn.movementOutcome]
                : null;
              const barHeight = outcomeMeta
                ? outcomeMeta.heightPct
                : day.doneActions > 0
                  ? 62
                  : day.totalActions > 0 || day.reviewsCount > 0
                    ? 34
                    : 0;
              const barTone = outcomeMeta
                ? outcomeMeta.tone
                : day.doneActions > 0
                  ? 'rest'
                  : 'neutral';
              const topTag =
                day.checkIn?.movementOutcome === 'workout'
                  ? 'W'
                  : day.checkIn?.movementOutcome === 'planned_rest'
                    ? 'R'
                    : day.checkIn?.movementOutcome === 'agreed_alternative'
                      ? 'A'
                      : day.checkIn?.movementOutcome === 'discomfort_pause'
                        ? 'P'
                        : day.totalActions > 0
                          ? `${day.doneActions}/${day.totalActions}`
                          : '';

              return (
                <button
                  key={day.date}
                  type="button"
                  role="listitem"
                  className={`wl-bar-col ${isSelected ? 'selected' : ''} ${day.isToday ? 'today' : ''}`}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onFocus={() => setSelectedIdx(idx)}
                  onClick={() => setSelectedIdx(isSelected ? null : idx)}
                  aria-label={`${day.weekday} ${day.date}: ${outcomeMeta ? outcomeMeta.label : 'No movement logged'}, ${day.doneActions} of ${day.totalActions} actions done`}
                >
                  <span className="wl-bar-top-val">{topTag}</span>
                  <div className="wl-bar-track">
                    {barHeight > 0 ? (
                      <div
                        className={`act-bar-fill ${barTone}`}
                        style={{ height: `${barHeight}%` }}
                      />
                    ) : (
                      <div className="wl-bar-dot-empty" />
                    )}
                  </div>
                  <span className="wl-bar-day">{day.weekday}</span>
                  <span className="wl-bar-num">{day.dayNum}</span>
                </button>
              );
            })}
          </div>

          <div className="wl-chart-legend">
            <span className="wl-legend-item">
              <span className="wl-legend-swatch forest" /> Workout (W)
            </span>
            <span className="wl-legend-item">
              <span className="wl-legend-swatch primary" /> Planned rest / alternative (R / A)
            </span>
            <span className="wl-legend-item">
              <span className="wl-legend-swatch amber" /> Discomfort pause (P)
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
