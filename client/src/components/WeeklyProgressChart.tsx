import { useState } from 'react';
import { getBrowserLocalDate } from '../api';
import type { CheckInRecord, MovementOutcome, NextActionRecord, SavedReview } from '../types';

interface WeeklyProgressChartProps {
  endDate: string;
  actions: NextActionRecord[];
  reviews: SavedReview[];
  checkIns: CheckInRecord[];
}

type ChartMode = 'actions' | 'motivation';

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const MOVEMENT_SHORT: Record<MovementOutcome, string> = {
  workout: 'Workout',
  planned_rest: 'Planned rest',
  agreed_alternative: 'Alternative',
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

function getWeekdayLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return SHORT_WEEKDAYS[new Date(y, m - 1, d).getDay()];
}

function getShortDayNumber(dateStr: string): string {
  return String(Number(dateStr.split('-')[2]));
}

export function WeeklyProgressChart({
  endDate,
  actions,
  reviews,
  checkIns,
}: WeeklyProgressChartProps) {
  const [mode, setMode] = useState<ChartMode>('actions');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const realActions = actions.filter((a) => !a.isDemoSample);
  const realReviews = reviews.filter((r) => !r.isDemoSample);
  const realCheckIns = checkIns.filter((c) => !c.isDemoSample);

  const days = Array.from({ length: 7 }, (_, idx) => {
    const date = addDays(endDate, idx - 6);
    const dayActions = realActions.filter((a) => a.localDate === date);
    const doneActions = dayActions.filter((a) => a.outcome === 'done').length;
    const loggedActions = dayActions.filter((a) => a.outcome !== 'not_recorded').length;
    const dayReviews = realReviews.filter((r) => r.localDate === date);
    const dayCheckIn = realCheckIns.find((c) => c.localDate === date) ?? null;

    return {
      date,
      weekday: getWeekdayLabel(date),
      dayNum: getShortDayNumber(date),
      isToday: date === endDate,
      totalActions: dayActions.length,
      doneActions,
      loggedActions,
      reviewsCount: dayReviews.length,
      checkIn: dayCheckIn,
      motivation: dayCheckIn?.motivationRating ?? null,
    };
  });

  const maxActionScale = Math.max(
    3,
    ...days.map((d) => Math.max(d.totalActions, d.reviewsCount))
  );

  const hasAnyData = days.some(
    (d) => d.totalActions > 0 || d.reviewsCount > 0 || d.checkIn !== null
  );

  const activeDay = activeIndex !== null ? days[activeIndex] : null;

  return (
    <section className="wl-card wl-chart-card">
      <div className="wl-card-head">
        <div>
          <h3 className="wl-card-title">Weekly Progress</h3>
          <p className="wl-card-sub">
            {mode === 'actions'
              ? 'Daily completed actions and saved check-ins over the last 7 days'
              : 'Evening motivation ratings (1–5) — skipped days stay blank'}
          </p>
        </div>

        <div className="wl-segmented" role="tablist" aria-label="Weekly chart metric">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'actions'}
            className={`wl-seg-btn ${mode === 'actions' ? 'active' : ''}`}
            onClick={() => setMode('actions')}
          >
            Actions
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'motivation'}
            className={`wl-seg-btn ${mode === 'motivation' ? 'active' : ''}`}
            onClick={() => setMode('motivation')}
          >
            Motivation
          </button>
        </div>
      </div>

      {!hasAnyData ? (
        <div className="wl-empty">
          Save a meal review, next action, or evening check-in to start building your 7-day rhythm.
        </div>
      ) : (
        <div className="wl-chart-wrap" onMouseLeave={() => setActiveIndex(null)}>
          {activeDay && (
            <div className="wl-chart-tooltip" role="status" aria-live="polite">
              <div className="wl-tooltip-date">
                {activeDay.weekday}, {activeDay.date}
                {activeDay.isToday ? ' (Today)' : ''}
              </div>
              <div className="wl-tooltip-grid">
                <span>Actions done:</span>
                <strong>
                  {activeDay.doneActions} / {activeDay.totalActions}
                </strong>
                <span>Reviews saved:</span>
                <strong>{activeDay.reviewsCount}</strong>
                <span>Movement:</span>
                <strong>
                  {activeDay.checkIn
                    ? MOVEMENT_SHORT[activeDay.checkIn.movementOutcome]
                    : 'No check-in'}
                </strong>
                <span>Motivation:</span>
                <strong>
                  {activeDay.motivation !== null ? `${activeDay.motivation} / 5` : '—'}
                </strong>
              </div>
            </div>
          )}

          <div className="wl-chart-bars" role="list" aria-label="7-day progress bars">
            {days.map((day, idx) => {
              const isSelected = activeIndex === idx;

              let fillPercent = 0;
              let plannedPercent = 0;
              let valueBadge = '';

              if (mode === 'actions') {
                fillPercent = Math.round((day.doneActions / maxActionScale) * 100);
                plannedPercent = Math.round((day.totalActions / maxActionScale) * 100);
                valueBadge = day.totalActions > 0 ? `${day.doneActions}/${day.totalActions}` : '';
              } else {
                fillPercent = day.motivation !== null ? (day.motivation / 5) * 100 : 0;
                valueBadge = day.motivation !== null ? `${day.motivation}` : '—';
              }

              return (
                <button
                  key={day.date}
                  type="button"
                  role="listitem"
                  className={`wl-bar-col ${isSelected ? 'selected' : ''} ${day.isToday ? 'today' : ''}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onFocus={() => setActiveIndex(idx)}
                  onClick={() => setActiveIndex(isSelected ? null : idx)}
                  aria-label={`${day.weekday} ${day.date}: ${
                    mode === 'actions'
                      ? `${day.doneActions} of ${day.totalActions} actions done`
                      : day.motivation !== null
                        ? `Motivation ${day.motivation} out of 5`
                        : 'No motivation rating'
                  }`}
                >
                  <span className="wl-bar-top-val">{valueBadge}</span>
                  <div className="wl-bar-track">
                    {mode === 'actions' && plannedPercent > 0 && (
                      <div
                        className="wl-bar-planned"
                        style={{ height: `${Math.max(12, plannedPercent)}%` }}
                      />
                    )}
                    {fillPercent > 0 ? (
                      <div
                        className={`wl-bar-fill ${mode === 'motivation' ? 'motivation' : ''}`}
                        style={{ height: `${Math.max(14, fillPercent)}%` }}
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
            {mode === 'actions' ? (
              <>
                <span className="wl-legend-item">
                  <span className="wl-legend-swatch primary" /> Completed actions
                </span>
                <span className="wl-legend-item">
                  <span className="wl-legend-swatch soft" /> Total saved actions
                </span>
              </>
            ) : (
              <span className="wl-legend-item">
                <span className="wl-legend-swatch forest" /> Evening motivation (1–5) · hover any day for details
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
