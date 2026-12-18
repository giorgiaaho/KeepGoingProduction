import { useState } from 'react';
import { getBrowserLocalDate } from '../api';
import type { CheckInRecord, MovementOutcome, NextActionRecord, SavedReview } from '../types';

export type ProgressRangeDays = 1 | 7 | 14 | 30;

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const MOVEMENT_LABELS: Record<MovementOutcome, string> = {
  workout: 'Workout',
  planned_rest: 'Planned rest',
  agreed_alternative: 'Agreed alternative',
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

function formatShortDate(dateStr: string): string {
  const [, m, d] = dateStr.split('-').map(Number);
  return `${SHORT_MONTHS[m - 1]} ${d}`;
}

function getWeekday(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return SHORT_WEEKDAYS[new Date(y, m - 1, d).getDay()];
}

interface ActionsChartProps {
  rangeDays: ProgressRangeDays;
  endDate: string;
  actions: NextActionRecord[];
  checkIns: CheckInRecord[];
  reviews: SavedReview[];
}

interface BucketPoint {
  key: string;
  label: string;
  subLabel: string;
  rangeLabel: string;
  planned: number;
  completed: number;
  skipped: number;
  pending: number;
  checkInsCount: number;
  reviewsCount: number;
  isCurrent: boolean;
  movementLabel: string | null;
}

export function ProgressActionsChart({
  rangeDays,
  endDate,
  actions,
  checkIns,
  reviews,
}: ActionsChartProps) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const buckets: BucketPoint[] = (() => {
    if (rangeDays === 1) {
      const mealActs = actions.filter((a) => a.localDate === endDate && a.category === 'meal');
      const moveActs = actions.filter((a) => a.localDate === endDate && a.category === 'movement');
      const todayCi = checkIns.find((c) => c.localDate === endDate) ?? null;
      const mealRevs = reviews.filter((r) => r.localDate === endDate && r.reviewType === 'meal').length;
      const exRevs = reviews.filter(
        (r) => r.localDate === endDate && r.reviewType === 'exercise_plan'
      ).length;

      return [
        {
          key: 'meal',
          label: 'Nutrition',
          subLabel: 'Today',
          rangeLabel: `Nutrition · ${endDate}`,
          planned: mealActs.length,
          completed: mealActs.filter((a) => a.outcome === 'done').length,
          skipped: mealActs.filter((a) => a.outcome === 'not_today').length,
          pending: mealActs.filter((a) => a.outcome === 'not_recorded').length,
          checkInsCount: todayCi ? 1 : 0,
          reviewsCount: mealRevs,
          isCurrent: true,
          movementLabel: null,
        },
        {
          key: 'movement',
          label: 'Activity',
          subLabel: 'Today',
          rangeLabel: `Activity · ${endDate}`,
          planned: moveActs.length,
          completed: moveActs.filter((a) => a.outcome === 'done').length,
          skipped: moveActs.filter((a) => a.outcome === 'not_today').length,
          pending: moveActs.filter((a) => a.outcome === 'not_recorded').length,
          checkInsCount: todayCi ? 1 : 0,
          reviewsCount: exRevs,
          isCurrent: true,
          movementLabel: todayCi ? MOVEMENT_LABELS[todayCi.movementOutcome] : null,
        },
      ];
    }

    if (rangeDays === 30) {
      // Group 30 days into 6 clean 5-day buckets for uncluttered readability
      const startDate = addDays(endDate, -29);
      return Array.from({ length: 6 }, (_, idx) => {
        const bStart = addDays(startDate, idx * 5);
        const bEnd = addDays(bStart, 4);
        const bActions = actions.filter((a) => a.localDate >= bStart && a.localDate <= bEnd);
        const bCheckIns = checkIns.filter((c) => c.localDate >= bStart && c.localDate <= bEnd);
        const bReviews = reviews.filter((r) => r.localDate >= bStart && r.localDate <= bEnd);

        return {
          key: `${bStart}_${bEnd}`,
          label: formatShortDate(bStart),
          subLabel: `to ${bEnd.split('-')[2]}`,
          rangeLabel: `${formatShortDate(bStart)} – ${formatShortDate(bEnd)}`,
          planned: bActions.length,
          completed: bActions.filter((a) => a.outcome === 'done').length,
          skipped: bActions.filter((a) => a.outcome === 'not_today').length,
          pending: bActions.filter((a) => a.outcome === 'not_recorded').length,
          checkInsCount: bCheckIns.length,
          reviewsCount: bReviews.length,
          isCurrent: bEnd >= endDate,
          movementLabel: null,
        };
      });
    }

    // 7d or 14d: crisp daily columns
    const startDate = addDays(endDate, -(rangeDays - 1));
    return Array.from({ length: rangeDays }, (_, idx) => {
      const date = addDays(startDate, idx);
      const dActions = actions.filter((a) => a.localDate === date);
      const ci = checkIns.find((c) => c.localDate === date) ?? null;
      const dReviews = reviews.filter((r) => r.localDate === date);

      return {
        key: date,
        label: rangeDays === 7 ? getWeekday(date) : String(Number(date.split('-')[2])),
        subLabel: rangeDays === 7 ? String(Number(date.split('-')[2])) : getWeekday(date).slice(0, 2),
        rangeLabel: `${getWeekday(date)}, ${formatShortDate(date)}${date === endDate ? ' (Today)' : ''}`,
        planned: dActions.length,
        completed: dActions.filter((a) => a.outcome === 'done').length,
        skipped: dActions.filter((a) => a.outcome === 'not_today').length,
        pending: dActions.filter((a) => a.outcome === 'not_recorded').length,
        checkInsCount: ci ? 1 : 0,
        reviewsCount: dReviews.length,
        isCurrent: date === endDate,
        movementLabel: ci ? MOVEMENT_LABELS[ci.movementOutcome] : null,
      };
    });
  })();

  const totalPlanned = buckets.reduce((s, b) => s + b.planned, 0);
  const totalCompleted = buckets.reduce((s, b) => s + b.completed, 0);
  const totalCheckIns = buckets.reduce((s, b) => s + b.checkInsCount, 0);
  const hasData = totalPlanned > 0 || totalCheckIns > 0 || buckets.some((b) => b.reviewsCount > 0);
  const maxVal = Math.max(1, ...buckets.map((b) => b.planned));
  const activeBucket = selectedIdx !== null ? buckets[selectedIdx] ?? null : null;

  return (
    <section className="wl-card pr-chart-card">
      <div className="wl-card-head">
        <div>
          <h3 className="wl-card-title">Completed vs. Planned Actions</h3>
          <p className="wl-card-sub">
            {rangeDays === 1
              ? 'Today’s saved meal and movement actions'
              : rangeDays === 30
                ? 'Grouped into 5-day intervals across the last 30 days'
                : `Daily completed vs. planned actions across the last ${rangeDays} days`}
          </p>
        </div>
        <span className="badge badge-accent">
          {totalCompleted} / {totalPlanned} completed
        </span>
      </div>

      {!hasData ? (
        <div className="wl-empty">
          No actions or check-ins recorded in this {rangeDays === 1 ? 'day' : `${rangeDays}-day window`}{' '}
          yet. Log a meal, activity, or habit to see your progress chart take shape.
        </div>
      ) : (
        <div className="wl-chart-wrap" onMouseLeave={() => setSelectedIdx(null)}>
          {activeBucket && (
            <div className="wl-chart-tooltip" role="status" aria-live="polite">
              <div className="wl-tooltip-date">{activeBucket.rangeLabel}</div>
              <div className="wl-tooltip-grid">
                <span>Completed:</span>
                <strong>
                  {activeBucket.completed} / {activeBucket.planned}
                </strong>
                {activeBucket.skipped > 0 && (
                  <>
                    <span>Skipped:</span>
                    <strong>{activeBucket.skipped}</strong>
                  </>
                )}
                {activeBucket.pending > 0 && (
                  <>
                    <span>Pending:</span>
                    <strong>{activeBucket.pending}</strong>
                  </>
                )}
                <span>Reviews:</span>
                <strong>{activeBucket.reviewsCount}</strong>
                <span>Check-in:</span>
                <strong>
                  {activeBucket.movementLabel ??
                    (activeBucket.checkInsCount > 0
                      ? `${activeBucket.checkInsCount} saved`
                      : 'None')}
                </strong>
              </div>
            </div>
          )}

          <div
            className={`pr-bars-grid cols-${buckets.length}`}
            role="list"
            aria-label="Completed versus planned actions chart"
          >
            {buckets.map((bucket, idx) => {
              const isSelected = selectedIdx === idx;
              const plannedPct =
                bucket.planned > 0 ? Math.max(18, Math.round((bucket.planned / maxVal) * 100)) : 0;
              const completedPct =
                bucket.planned > 0
                  ? Math.round((bucket.completed / bucket.planned) * plannedPct)
                  : 0;

              return (
                <button
                  key={bucket.key}
                  type="button"
                  role="listitem"
                  className={`pr-bar-col ${isSelected ? 'selected' : ''} ${bucket.isCurrent ? 'current' : ''}`}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onFocus={() => setSelectedIdx(idx)}
                  onClick={() => setSelectedIdx(isSelected ? null : idx)}
                  aria-label={`${bucket.rangeLabel}: ${bucket.completed} completed of ${bucket.planned} planned actions`}
                >
                  <span className="pr-bar-count">
                    {bucket.planned > 0 ? `${bucket.completed}/${bucket.planned}` : '·'}
                  </span>
                  <div className="pr-bar-track">
                    {plannedPct > 0 && (
                      <div
                        className="pr-bar-planned"
                        style={{ height: `${plannedPct}%` }}
                      />
                    )}
                    {completedPct > 0 && (
                      <div
                        className="pr-bar-completed"
                        style={{ height: `${completedPct}%` }}
                      />
                    )}
                  </div>
                  <div className="pr-bar-labels">
                    <span
                      className={`pr-ci-pip ${bucket.checkInsCount > 0 ? 'has-ci' : ''}`}
                      title={
                        bucket.checkInsCount > 0
                          ? `${bucket.checkInsCount} check-in(s)`
                          : 'No check-in'
                      }
                    />
                    <span className="wl-chart-day">{bucket.label}</span>
                    <span className="wl-chart-date">{bucket.subLabel}</span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="wl-chart-legend">
            <span className="wl-legend-item">
              <i className="wl-legend-dot" style={{ background: '#87B94A' }} />
              Completed actions
            </span>
            <span className="wl-legend-item">
              <i className="wl-legend-dot" style={{ background: '#DCE5D5' }} />
              Planned actions
            </span>
            <span className="wl-legend-item">
              <i className="wl-legend-dot" style={{ background: '#183D32' }} />
              Check-in recorded
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

interface MotivationChartProps {
  rangeDays: ProgressRangeDays;
  endDate: string;
  checkIns: CheckInRecord[];
}

export function ProgressMotivationChart({ rangeDays, endDate, checkIns }: MotivationChartProps) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const startDate = addDays(endDate, -(rangeDays - 1));
  const ratedPoints = checkIns
    .filter(
      (c) =>
        c.localDate >= startDate && c.localDate <= endDate && c.motivationRating !== null
    )
    .slice()
    .sort((a, b) => (a.localDate > b.localDate ? 1 : -1));

  const avgRating =
    ratedPoints.length > 0
      ? (
          ratedPoints.reduce((sum, p) => sum + (p.motivationRating ?? 0), 0) /
          ratedPoints.length
        ).toFixed(1)
      : null;

  const width = 460;
  const height = 166;
  const padX = 28;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const coords = ratedPoints.map((pt, idx) => {
    const x =
      ratedPoints.length === 1
        ? width / 2
        : padX + (idx / (ratedPoints.length - 1)) * plotW;
    const rating = pt.motivationRating ?? 3;
    const y = padTop + ((5 - rating) / 4) * plotH;
    return { x, y, rating, pt };
  });

  const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath =
    coords.length >= 2
      ? `M ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} ` +
        coords.map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ') +
        ` L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const activePoint = selectedIdx !== null ? coords[selectedIdx] ?? null : null;

  return (
    <section className="wl-card pr-chart-card">
      <div className="wl-card-head">
        <div>
          <h3 className="wl-card-title">Motivation Trend (1–5)</h3>
          <p className="wl-card-sub">
            Recorded before evening coaching notes — unrated days stay blank rather than zero
          </p>
        </div>
        {avgRating !== null && (
          <span className="badge badge-tone">
            Avg {avgRating}/5 ({ratedPoints.length} rated)
          </span>
        )}
      </div>

      {ratedPoints.length === 0 ? (
        <div className="wl-empty">
          No motivation ratings saved in this window yet. Rate tomorrow&apos;s motivation during
          your Habits check-in to plot your personal trend.
        </div>
      ) : (
        <div className="pr-svg-wrap" onMouseLeave={() => setSelectedIdx(null)}>
          {activePoint && (
            <div className="wl-chart-tooltip pr-svg-tooltip" role="status" aria-live="polite">
              <div className="wl-tooltip-date">{formatShortDate(activePoint.pt.localDate)}</div>
              <div className="wl-tooltip-grid">
                <span>Motivation:</span>
                <strong>{activePoint.rating} / 5</strong>
                <span>Movement:</span>
                <strong>{MOVEMENT_LABELS[activePoint.pt.movementOutcome]}</strong>
              </div>
              {activePoint.pt.eveningNote && (
                <div className="hb-tooltip-note">
                  &ldquo;{activePoint.pt.eveningNote.slice(0, 72)}
                  {activePoint.pt.eveningNote.length > 72 ? '…' : ''}&rdquo;
                </div>
              )}
            </div>
          )}

          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="pr-line-svg"
            role="img"
            aria-label={`Motivation trend with ${ratedPoints.length} recorded rating${ratedPoints.length === 1 ? '' : 's'}`}
          >
            <defs>
              <linearGradient id="kgMotFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#87B94A" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#87B94A" stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {/* Horizontal reference lines for 1..5 */}
            {[1, 2, 3, 4, 5].map((level) => {
              const y = padTop + ((5 - level) / 4) * plotH;
              return (
                <g key={level}>
                  <line
                    x1={padX}
                    y1={y}
                    x2={width - padX}
                    y2={y}
                    stroke="#E7EAE2"
                    strokeDasharray={level === 3 ? '4 4' : undefined}
                    strokeWidth="1"
                  />
                  <text
                    x={padX - 10}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="10"
                    fill="#7B8B83"
                    fontWeight="600"
                  >
                    {level}
                  </text>
                </g>
              );
            })}

            {areaPath && <path d={areaPath} fill="url(#kgMotFill)" />}

            {coords.length >= 2 && (
              <polyline
                fill="none"
                stroke="#183D32"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={polylinePoints}
              />
            )}

            {coords.map((c, idx) => {
              const isSelected = selectedIdx === idx;
              const showDateLabel =
                coords.length <= 7 || idx === 0 || idx === coords.length - 1 || isSelected;
              return (
                <g
                  key={c.pt.id}
                  className="pr-svg-point"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => setSelectedIdx(isSelected ? null : idx)}
                >
                  <circle cx={c.x} cy={c.y} r="12" fill="transparent" />
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={isSelected ? 6.5 : 5}
                    fill={isSelected ? '#87B94A' : '#FFFFFF'}
                    stroke="#183D32"
                    strokeWidth="2.5"
                  />
                  {showDateLabel && (
                    <text
                      x={c.x}
                      y={height - 8}
                      textAnchor="middle"
                      fontSize="10"
                      fill={isSelected ? '#183D32' : '#6B7C74'}
                      fontWeight={isSelected ? '700' : '600'}
                    >
                      {formatShortDate(c.pt.localDate)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {ratedPoints.length === 1 && (
            <p className="pr-chart-footnote">
              1 rating recorded in this range ({ratedPoints[0].motivationRating}/5 on{' '}
              {formatShortDate(ratedPoints[0].localDate)}). Record another day to form a trend line.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
