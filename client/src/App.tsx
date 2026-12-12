import { useCallback, useEffect, useState } from 'react';
import { fetchAppState, fetchHealth } from './api';
import { CoachView } from './components/CoachView';
import { DashboardView } from './components/DashboardView';
import { HomeView, type HomeNavigationRequest } from './components/HomeView';
import {
  BarChartIcon,
  CalendarIcon,
  CloseIcon,
  HomeIcon,
  LeafLogoIcon,
  MenuIcon,
  RefreshIcon,
  SparklesIcon,
  TargetIcon,
  UtensilsIcon,
} from './components/Icons';
import { PlanView } from './components/PlanView';
import { TodayView } from './components/TodayView';
import type { AppStateResponse, EffectiveTone, HealthStatus } from './types';

type Page = 'home' | 'today' | 'dashboard' | 'plan' | 'coach';

const TONE_DISPLAY: Record<EffectiveTone, string> = {
  balanced: 'Balanced',
  tough_coach: 'Tough coach',
  supportive_bestie: 'Supportive bestie',
};

const PAGE_TITLES: Record<Page, { title: string; subtitle: string }> = {
  home: { title: 'Home', subtitle: 'Your daily wellness snapshot' },
  today: { title: 'Log Today', subtitle: 'Meals, movement, and evening reflection' },
  dashboard: { title: 'Progress', subtitle: 'Trends, history, and activity log' },
  plan: { title: 'My Plan', subtitle: 'Goal versions and trainer routine' },
  coach: { title: 'Coach', subtitle: 'Tone preferences and style previews' },
};

const NAV_ITEMS: Array<{
  id: Page;
  label: string;
  Icon: typeof HomeIcon;
}> = [
  { id: 'home', label: 'Home', Icon: HomeIcon },
  { id: 'today', label: 'Log Today', Icon: UtensilsIcon },
  { id: 'dashboard', label: 'Progress', Icon: BarChartIcon },
  { id: 'plan', label: 'My Plan', Icon: TargetIcon },
  { id: 'coach', label: 'Coach', Icon: SparklesIcon },
];

export function App() {
  const [page, setPage] = useState<Page>('home');
  const [state, setState] = useState<AppStateResponse | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Deep-link hints when jumping from Home into TodayView
  const [todayIntent, setTodayIntent] = useState<{
    tab?: 'meals' | 'movement';
    mealSlot?: string;
    focusSection?: 'checkin';
    nonce: number;
  }>({ nonce: 0 });

  const refresh = useCallback(async (isInitial = false) => {
    if (isInitial) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }
    try {
      const [nextState, nextHealth] = await Promise.all([fetchAppState(), fetchHealth()]);
      setState(nextState);
      setHealth(nextHealth);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach KeepGoing server.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void refresh(true);
  }, [refresh]);

  function handleNavigate(req: HomeNavigationRequest) {
    if (req.page === 'today') {
      setTodayIntent((prev) => ({
        tab: req.todayTab ?? 'meals',
        mealSlot: req.mealSlot,
        focusSection: req.focusSection,
        nonce: prev.nonce + 1,
      }));
    }
    setPage(req.page);
    setMobileNavOpen(false);
    if (req.focusSection !== 'checkin') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function handleNavSelect(target: Page) {
    setPage(target);
    setMobileNavOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const pageMeta = PAGE_TITLES[page];

  return (
    <div className="wl-app">
      {/* Mobile backdrop */}
      {mobileNavOpen && (
        <div
          className="wl-sidebar-backdrop"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={`wl-sidebar ${mobileNavOpen ? 'open' : ''}`}
        aria-label="Primary navigation"
      >
        <div className="wl-sidebar-brand">
          <button
            type="button"
            className="wl-brand-btn"
            onClick={() => handleNavSelect('home')}
          >
            <span className="wl-logo-badge">
              <LeafLogoIcon size={20} />
            </span>
            <span className="wl-brand-wordmark">
              <strong>KeepGoing</strong>
              <span>Wellness Companion</span>
            </span>
          </button>
          <button
            type="button"
            className="wl-icon-btn wl-mobile-close"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <nav className="wl-nav-list">
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const active = page === id;
            return (
              <button
                key={id}
                type="button"
                className={`wl-nav-item ${active ? 'active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => handleNavSelect(id)}
              >
                <span className="wl-nav-icon">
                  <Icon size={19} />
                </span>
                <span className="wl-nav-label">{label}</span>
              </button>
            );
          })}
        </nav>

        {state && (
          <div className="wl-sidebar-foot">
            <button
              type="button"
              className="wl-sidebar-goal"
              onClick={() => handleNavSelect('plan')}
            >
              <div className="wl-sidebar-goal-top">
                <span>Active Goal</span>
                <span className="wl-version-chip">v{state.currentGoal.versionNumber}</span>
              </div>
              <p className="wl-sidebar-goal-text">{state.currentGoal.goalText}</p>
            </button>
          </div>
        )}
      </aside>

      {/* Main Content Workspace */}
      <div className="wl-workspace">
        {/* Compact Top Bar */}
        <header className="wl-topbar">
          <div className="wl-topbar-left">
            <button
              type="button"
              className="wl-icon-btn wl-mobile-menu"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
            >
              <MenuIcon size={20} />
            </button>
            <div>
              <h1 className="wl-page-title">{pageMeta.title}</h1>
              <p className="wl-page-subtitle">{pageMeta.subtitle}</p>
            </div>
          </div>

          <div className="wl-topbar-right">
            {state && (
              <>
                <span className="wl-top-chip" title="Current local date">
                  <CalendarIcon size={14} />
                  <span>{state.localDate}</span>
                </span>
                <button
                  type="button"
                  className="wl-top-chip interactive"
                  onClick={() => handleNavSelect('coach')}
                  title="Change coaching tone"
                >
                  <SparklesIcon size={14} />
                  <span>{TONE_DISPLAY[state.effectiveTone]}</span>
                </button>
              </>
            )}

            <button
              type="button"
              className={`wl-icon-btn ${refreshing ? 'spinning' : ''}`}
              onClick={() => void refresh(false)}
              disabled={refreshing}
              aria-label="Refresh data"
              title="Refresh"
            >
              <RefreshIcon size={16} />
            </button>

            <button
              type="button"
              className="wl-profile-pill"
              onClick={() => handleNavSelect('plan')}
              title="View your goal and plan"
            >
              <span className="wl-profile-avatar" aria-hidden="true">
                KG
              </span>
              <span className="wl-profile-meta">
                <strong>My Space</strong>
                <span>{state ? `Plan v${state.currentGoal.versionNumber}` : 'Wellness'}</span>
              </span>
            </button>
          </div>
        </header>

        <main className="wl-main">
          {error && (
            <div className="wl-alert wl-alert-error wl-error-bar" role="alert">
              <div>
                <strong>Connection issue:</strong> {error}
              </div>
              <button
                type="button"
                className="wl-btn wl-btn-outline wl-btn-sm"
                onClick={() => void refresh(false)}
              >
                Retry
              </button>
            </div>
          )}

          {loading && !state ? (
            <div className="wl-skeleton-wrap" aria-label="Loading KeepGoing">
              <div className="wl-skeleton wl-sk-hero" />
              <div className="wl-stats-grid">
                <div className="wl-skeleton wl-sk-stat" />
                <div className="wl-skeleton wl-sk-stat" />
                <div className="wl-skeleton wl-sk-stat" />
                <div className="wl-skeleton wl-sk-stat" />
              </div>
              <div className="wl-skeleton wl-sk-body" />
            </div>
          ) : (
            state && (
              <>
                {page === 'home' && (
                  <HomeView
                    state={state}
                    onRefresh={() => refresh(false)}
                    onNavigate={handleNavigate}
                  />
                )}
                {page === 'today' && (
                  <TodayView
                    state={state}
                    health={health}
                    onRefresh={() => refresh(false)}
                    onGoToDashboard={() => handleNavSelect('dashboard')}
                    initialTab={todayIntent.tab}
                    initialMealSlot={todayIntent.mealSlot}
                    focusSection={todayIntent.focusSection}
                    navNonce={todayIntent.nonce}
                  />
                )}
                {page === 'dashboard' && (
                  <DashboardView
                    state={state}
                    health={health}
                    onRefresh={() => refresh(false)}
                  />
                )}
                {page === 'plan' && (
                  <PlanView state={state} onRefresh={() => refresh(false)} />
                )}
                {page === 'coach' && (
                  <CoachView state={state} onRefresh={() => refresh(false)} />
                )}
              </>
            )
          )}

          <footer className="app-footer">
            KeepGoing provides general wellness planning support and does not replace medical,
            nutrition, or physical therapy advice.
          </footer>
        </main>
      </div>
    </div>
  );
}
