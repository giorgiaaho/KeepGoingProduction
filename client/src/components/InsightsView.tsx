import { useCallback, useEffect, useState } from 'react';
import { createQuickAction, fetchDailyInsight } from '../api';
import type { AppStateResponse, DailyInsightResponse, EffectiveTone, HealthStatus } from '../types';
import { CoachView } from './CoachView';
import { CheckIcon, PlusIcon, RefreshIcon, SparklesIcon } from './Icons';

interface InsightsViewProps {
  state: AppStateResponse;
  health: HealthStatus | null;
  onRefresh: () => Promise<void>;
  onGoToNutrition: () => void;
  onGoToProgress: () => void;
}

const TONE_LABELS: Record<EffectiveTone, string> = {
  balanced: 'Balanced',
  tough_coach: 'Tough coach',
  supportive_bestie: 'Supportive bestie',
};

export function InsightsView({
  state,
  health,
  onRefresh,
  onGoToNutrition,
  onGoToProgress,
}: InsightsViewProps) {
  const [insight, setInsight] = useState<DailyInsightResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);

  const loadInsight = useCallback(
    async (live = true) => {
      setLoading(true);
      setError(null);
      setAdded(false);
      try {
        const res = await fetchDailyInsight({
          localDate: state.localDate,
          useLiveDeepSeek: live,
        });
        setInsight(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load AI insight.');
      } finally {
        setLoading(false);
      }
    },
    [state.localDate]
  );

  useEffect(() => {
    void loadInsight(Boolean(health?.liveDeepSeekEnabled));
  }, [loadInsight, health?.liveDeepSeekEnabled, state.effectiveTone, state.currentGoal.id]);

  async function handleAddAction() {
    if (!insight) return;
    setAdding(true);
    try {
      await createQuickAction({
        category: insight.actionCategory,
        text: insight.suggestedAction,
        source: insight.source,
        localDate: state.localDate,
      });
      await onRefresh();
      setAdded(true);
    } finally {
      setAdding(false);
    }
  }

  const alreadySaved =
    Boolean(insight) &&
    state.actions.some(
      (a) =>
        !a.isDemoSample &&
        a.localDate === state.localDate &&
        a.text.trim().toLowerCase() === insight?.suggestedAction.trim().toLowerCase()
    );

  return (
    <div className="nu-layout wl-animate-in">
      {/* Live DeepSeek Daily Insight Hero Card */}
      <section className="wl-card wl-coach-card-hero" aria-label="AI Wellness Insight">
        <div className="wl-coach-top-row">
          <div className="wl-coach-top" style={{ marginBottom: 0 }}>
            <div className="wl-coach-avatar">
              <SparklesIcon size={18} />
            </div>
            <div>
              <h2 className="wl-coach-title">Today&apos;s AI Wellness Insight</h2>
              <span className="wl-coach-badge">
                {insight?.source === 'deepseek'
                  ? `DeepSeek AI · ${TONE_LABELS[state.effectiveTone]}`
                  : insight?.fallbackUsed
                    ? `Local fallback · ${TONE_LABELS[state.effectiveTone]}`
                    : `Local insight · ${TONE_LABELS[state.effectiveTone]}`}
              </span>
            </div>
          </div>
          <button
            type="button"
            className={`wl-coach-refresh ${loading ? 'spinning' : ''}`}
            disabled={loading}
            onClick={() => void loadInsight(true)}
            aria-label="Refresh AI insight"
            title="Refresh insight"
          >
            <RefreshIcon size={15} />
          </button>
        </div>

        {loading ? (
          <div className="wl-coach-loading" role="status">
            <div className="wl-coach-shimmer" style={{ width: '60%' }} />
            <div className="wl-coach-shimmer" style={{ width: '92%' }} />
            <span className="wl-coach-loading-text">
              Synthesizing your saved goal, meals, activities, and check-ins...
            </span>
          </div>
        ) : error ? (
          <div className="wl-coach-notice error" role="alert">
            <span>{error}</span>
            <button
              type="button"
              className="wl-tone-pill active"
              onClick={() => void loadInsight(false)}
            >
              Use local insight
            </button>
          </div>
        ) : insight ? (
          <div className="wl-insight-body" style={{ marginBottom: 0 }}>
            {insight.fallbackUsed && insight.aiError && (
              <div className="wl-coach-notice" role="status">
                <span>
                  <strong>DeepSeek unavailable:</strong> {insight.aiError}
                </span>
                <button
                  type="button"
                  className="wl-tone-pill"
                  onClick={() => void loadInsight(true)}
                >
                  Retry DeepSeek
                </button>
              </div>
            )}

            <div className="wl-insight-headline">{insight.headline}</div>
            <p className="wl-coach-message">{insight.summary}</p>

            {insight.observations.length > 0 && (
              <ul className="wl-insight-list">
                {insight.observations.map((obs, idx) => (
                  <li key={idx}>{obs}</li>
                ))}
              </ul>
            )}

            {insight.contextHighlights.length > 0 && (
              <div className="wl-insight-chips">
                {insight.contextHighlights.map((chip, idx) => (
                  <span key={idx} className="wl-insight-chip">
                    {chip}
                  </span>
                ))}
              </div>
            )}

            <div className="wl-insight-action-box">
              <div className="wl-insight-action-label">
                Suggested {insight.actionCategory === 'meal' ? 'nutrition' : 'activity'} step
              </div>
              <div className="wl-insight-action-text">{insight.suggestedAction}</div>
              <div className="btn-row">
                <button
                  type="button"
                  className="wl-btn wl-btn-lime wl-btn-sm"
                  disabled={adding || alreadySaved || added}
                  onClick={() => void handleAddAction()}
                >
                  {alreadySaved || added ? (
                    <>
                      <CheckIcon size={14} />
                      <span>In Today&apos;s Plan</span>
                    </>
                  ) : adding ? (
                    <span>Adding...</span>
                  ) : (
                    <>
                      <PlusIcon size={14} />
                      <span>Add to Today&apos;s Plan</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  className="wl-btn wl-btn-coach-ghost wl-btn-sm"
                  onClick={onGoToNutrition}
                >
                  Open Nutrition
                </button>
                <button
                  type="button"
                  className="wl-btn wl-btn-coach-ghost wl-btn-sm"
                  onClick={onGoToProgress}
                >
                  Weekly Progress Reflection
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {/* Full Coaching Style Settings & Personalized Comparison */}
      <CoachView state={state} onRefresh={onRefresh} />
    </div>
  );
}
