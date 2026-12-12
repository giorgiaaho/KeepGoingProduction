import { useCallback, useEffect, useState } from 'react';
import { fetchAppState, fetchHealth } from './api';
import { CoachView } from './components/CoachView';
import { DashboardView } from './components/DashboardView';
import { PlanView } from './components/PlanView';
import { TodayView } from './components/TodayView';
import type { AppStateResponse, EffectiveTone, HealthStatus } from './types';

type Page = 'dashboard' | 'today' | 'plan' | 'coach';

const TONE_DISPLAY: Record<EffectiveTone, string> = {
  balanced: 'Balanced',
  tough_coach: 'Tough coach',
  supportive_bestie: 'Supportive bestie',
};

export function App() {
  const [page, setPage] = useState<Page>('today');
  const [state, setState] = useState<AppStateResponse | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [nextState, nextHealth] = await Promise.all([fetchAppState(), fetchHealth()]);
      setState(nextState);
      setHealth(nextHealth);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach KeepGoing server.');
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
            </svg>
          </div>
          <div>
            <h1 className="app-title">KeepGoing</h1>
            <p className="app-subtitle">
              Steady meals, movement, and evening reflections aligned with your plan.
            </p>
          </div>
        </div>

        {state && (
          <div className="header-meta">
            <span className="badge badge-subtle">{state.localDate}</span>
            <span className="badge badge-accent">
              Coach: {TONE_DISPLAY[state.effectiveTone]}
            </span>
          </div>
        )}
      </header>

      <nav className="nav-bar" aria-label="Main navigation">
        <button
          type="button"
          className={`nav-btn ${page === 'today' ? 'active' : ''}`}
          onClick={() => setPage('today')}
        >
          Today
        </button>
        <button
          type="button"
          className={`nav-btn ${page === 'dashboard' ? 'active' : ''}`}
          onClick={() => setPage('dashboard')}
        >
          Dashboard
        </button>
        <button
          type="button"
          className={`nav-btn ${page === 'plan' ? 'active' : ''}`}
          onClick={() => setPage('plan')}
        >
          Plan
        </button>
        <button
          type="button"
          className={`nav-btn ${page === 'coach' ? 'active' : ''}`}
          onClick={() => setPage('coach')}
        >
          Coach
        </button>
      </nav>

      {error && (
        <div className="alert alert-error">
          <strong>Connection issue:</strong> {error}
        </div>
      )}

      {state && (
        <main>
          <div className="goal-banner">
            <div className="goal-banner-main">
              <div className="goal-banner-eyebrow">
                <span>Active Goal</span>
                <span className="badge badge-tone">v{state.currentGoal.versionNumber}</span>
              </div>
              <div className="goal-banner-text">{state.currentGoal.goalText}</div>
            </div>
            {state.currentGoal.isExample && (
              <button
                type="button"
                className="btn btn-small"
                onClick={() => setPage('plan')}
              >
                Personalize goal
              </button>
            )}
          </div>

          {page === 'dashboard' && (
            <DashboardView state={state} health={health} onRefresh={refresh} />
          )}
          {page === 'today' && (
            <TodayView
              state={state}
              health={health}
              onRefresh={refresh}
              onGoToDashboard={() => setPage('dashboard')}
            />
          )}
          {page === 'plan' && <PlanView state={state} onRefresh={refresh} />}
          {page === 'coach' && <CoachView state={state} onRefresh={refresh} />}
        </main>
      )}

      <footer className="app-footer">
        KeepGoing provides general wellness planning support and does not replace medical,
        nutrition, or physical therapy advice.
      </footer>
    </div>
  );
}
