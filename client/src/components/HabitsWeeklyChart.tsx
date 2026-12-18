import { useState } from 'react';
import { getBrowserLocalDate } from '../api';
import type { CheckInRecord, MovementOutcome, NextActionRecord } from '../types';

interface HabitsWeeklyChartProps {
  endDate: string;
  checkIns: CheckInRecord[];
  actions: NextActionRecord[];
}

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const OUTCOME_META: Record<
  MovementOutcome,
  { label: string; short: string; tone: 'done' | 'rest' | 'pause' | 'neutral' }
> = {
  workout: { label: 'Workout completed', short: 'Workout', tone: 'done' },
  planned_rest: { label: 'Planned rest day', short: 'Rest', tone: 'rest' },
  agreed_alternative: { label: 'Agreed alternative', short: 'Alt', tone: 'rest' },
  discomfort_pause: { label: 'Discomfort pause', short: 'Pause', tone: 'pause' },
  not_completed: { label: 'Not completed', short: 'Open', tone: 'neutral' },
  not_recorded: { label: 'Not recorded', short: '—', tone: 'neutral' },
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

export function HabitsWeeklyChart({ endDate, checkIns, actions }: HabitsWeeklyChartProps) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(endDate, i - 6);
    const checkIn = checkIns.find((c) => c.localDate === date) ?? null;
    const dayActions = actions.filter((a) => a.localDate === date);
    const completed = dayActions.filter((a) => a.outcome === 'done').length;
    const skipped = dayActions.filter((a) => a.outcome === 'not_today').length;
    const pending = dayActions.filter((a) => a.outcome === 'not_recorded').length;
    const total = dayActions.length;

    return {
      date,
      weekday: getWeekday(date),
      dayNum: String(Number(date.split('-')[2])),
      isToday: date === endDate,
      checkIn,
      total,
      completed,
      skipped,
      pending,
    };
  });

  const maxDayActions = Math.max(1, ...days.map((d) => d.total));
  const checkedInDays = days.filter((d) => d.checkIn !== null).length;
  const totalCompleted7d = days.reduce((sum, d) => sum + d.completed, 0);
  const totalActions7d = days.reduce((sum, d) => sum + d.total, 0);
  const ratedCheckIns = days
    .map((d) => d.checkIn?.motivationRating ?? null)
    .filter((v): v is 1 | 2 | 3 | 4 | 5 => v !== null);
  const avgMotivation =
    ratedCheckIns.length > 0
      ? (ratedCheckIns.reduce((a, b) => a + b, 0) / ratedCheckIns.length).toFixed(1)
      : null;

  const hasAnyData = checkedInDays > 0 || totalActions7d > 0;
  const activeDay = selectedIdx !== null ? days[selectedIdx] : null;

  return (
    <section className="wl-card">
      <div className="wl-card-head">
        <div>
          <h3 className="wl-card-title">Weekly Habit Consistency</h3>
          <p className="wl-card-sub">
            Actual check-ins and daily habit completion across the last 7 days — no invented
            streaks
          </p>
        </div>
        <div className="hb-chart-badges">
          <span className="badge badge-accent">{checkedInDays}/7 check-ins</span>
          {totalActions7d > 0 && (
            <span className="badge badge-tone">
              {totalCompleted7d}/{totalActions7d} habits done
            </span>
          )}
          {avgMotivation !== null && (
            <span className="badge badge-demo">Avg motivation {avgMotivation}/5</span>
          )}
        </div>
      </div>

      {!hasAnyData ? (
        <div className="wl-empty">
          Add a habit for today or save your evening check-in above to start tracking your 7-day
          rhythm.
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
                <span>Check-in:</span>
                <strong>
                  {activeDay.checkIn
                    ? OUTCOME_META[activeDay.checkIn.movementOutcome].label
                    : 'Not logged'}
                </strong>
                <span>Habits done:</span>
                <strong>
                  {activeDay.total > 0
                    ? `${activeDay.completed} of ${activeDay.total}`
                    : 'None recorded'}
                </strong>
                {activeDay.skipped > 0 && (
                  <>
                    <span>Skipped:</span>
                    <strong>{activeDay.skipped}</strong>
                  </>
                )}
                {activeDay.pending > 0 && (
                  <>
                    <span>Pending:</span>
                    <strong>{activeDay.pending}</strong>
                  </>
                )}
                <span>Motivation:</span>
                <strong>
                  {activeDay.checkIn?.motivationRating !== null &&
                  activeDay.checkIn?.motivationRating !== undefined
                    ? `${activeDay.checkIn.motivationRating}/5`
                    : 'Not rated'}
                </strong>
              </div>
              {activeDay.checkIn?.eveningNote && (
                <div className="hb-tooltip-note">
                  &ldquo;{activeDay.checkIn.eveningNote.slice(0, 88)}
                  {activeDay.checkIn.eveningNote.length > 88 ? '…' : ''}&rdquo;
                </div>
              )}
            </div>
          )}

          <div className="hb-chart-bars" role="list" aria-label="7-day habit consistency chart">
            {days.map((day, idx) => {
              const isSelected = selectedIdx === idx;
              const checkInTone = day.checkIn
                ? OUTCOME_META[day.checkIn.movementOutcome].tone
                : null;
              const totalHeightPct =
                day.total > 0 ? Math.max(22, Math.round((day.total / maxDayActions) * 100)) : 0;
              const doneHeightPct =
                day.total > 0
                  ? Math.round((day.completed / day.total) * totalHeightPct)
                  : day.checkIn
                    ? 24
                    : 0;

              return (
                <button
                  key={day.date}
                  type="button"
                  role="listitem"
                  className={`hb-chart-col ${isSelected ? 'selected' : ''} ${day.isToday ? 'today' : ''}`}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onFocus={() => setSelectedIdx(idx)}
                  onClick={() => setSelectedIdx(isSelected ? null : idx)}
                  aria-label={`${day.weekday} ${day.date}: ${day.completed} of ${day.total} habits completed, check-in ${day.checkIn ? OUTCOME_META[day.checkIn.movementOutcome].label : 'not logged'}`}
                >
                  <div className="hb-chart-track">
                    {day.total > 0 && (
                      <div
                        className="hb-chart-bar-total"
                        style={{ height: `${totalHeightPct}%` }}
                      />
                    )}
                    {doneHeightPct > 0 && (
                      <div
                        className={`hb-chart-bar-done ${day.total === 0 && day.checkIn ? 'checkin-only' : ''}`}
                        style={{ height: `${doneHeightPct}%` }}
                      />
                    )}
                  </div>

                  <div className="hb-chart-day-meta">
                    <span
                      className={`hb-checkin-dot ${checkInTone ? `tone-${checkInTone}` : 'tone-empty'}`}
                      title={
                        day.checkIn
                          ? `Check-in: ${OUTCOME_META[day.checkIn.movementOutcome].label}`
                          : 'No check-in logged'
                      }
                    />
                    <span className="wl-chart-day">{day.weekday}</span>
                    <span className="wl-chart-date">{day.dayNum}</span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="wl-chart-legend">
            <span className="wl-legend-item">
              <i className="wl-legend-dot" style={{ background: '#87B94A' }} />
              Completed habits
            </span>
            <span className="wl-legend-item">
              <i className="wl-legend-dot" style={{ background: '#DCE5D5' }} />
              Planned / pending
            </span>
            <span className="wl-legend-item">
              <i className="wl-legend-dot" style={{ background: '#183D32' }} />
              Check-in saved
            </span>
            <span className="wl-legend-item">
              <i className="wl-legend-dot" style={{ background: '#94A3B8' }} />
              Planned rest / alt
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
