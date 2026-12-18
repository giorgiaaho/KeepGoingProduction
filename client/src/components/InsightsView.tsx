import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  askWellnessAssistant,
  createQuickAction,
  fetchProgressReflection,
  getBrowserLocalDate,
} from '../api';
import type {
  AppStateResponse,
  AssistantAskResponse,
  EffectiveTone,
  EvidenceCategory,
  HealthStatus,
  ProgressReflectionResponse,
} from '../types';
import { CoachView } from './CoachView';
import {
  ActivityIcon,
  CalendarIcon,
  CheckCircleIcon,
  CheckIcon,
  ChevronRightIcon,
  MessageCircleIcon,
  MoonIcon,
  PlusIcon,
  RefreshIcon,
  SparklesIcon,
  TargetIcon,
  UtensilsIcon,
} from './Icons';

interface InsightsViewProps {
  state: AppStateResponse;
  health: HealthStatus | null;
  onRefresh: () => Promise<void>;
  onGoToNutrition: () => void;
  onGoToProgress: () => void;
  onGoToActivity?: () => void;
  onGoToHabits?: () => void;
  onGoToPlan?: () => void;
}

interface ConversationTurn {
  id: string;
  question: string;
  response: AssistantAskResponse;
}

interface RecUiState {
  status: 'idle' | 'saving' | 'saved' | 'dismissed';
  editing: boolean;
  draftText: string;
  error?: string;
}

const TONE_LABELS: Record<EffectiveTone, string> = {
  balanced: 'Balanced',
  tough_coach: 'Tough coach',
  supportive_bestie: 'Supportive bestie',
};

const EVIDENCE_LABELS: Record<EvidenceCategory, string> = {
  goal: 'Goal',
  nutrition: 'Nutrition',
  activity: 'Activity',
  habit: 'Habit',
  checkin: 'Check-In',
};

function addDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return getBrowserLocalDate(dt);
}

export function InsightsView({
  state,
  health,
  onRefresh,
  onGoToNutrition,
  onGoToProgress,
  onGoToActivity,
  onGoToHabits,
  onGoToPlan,
}: InsightsViewProps) {
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const liveDeepSeekAvailable = Boolean(
    health?.liveDeepSeekEnabled && health?.deepSeekApiKeyConfigured
  );

  // Conversation state
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [questionInput, setQuestionInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const [recStates, setRecStates] = useState<Record<string, RecUiState>>({});

  // Weekly Reflection sidebar card
  const [weeklyReflection, setWeeklyReflection] = useState<ProgressReflectionResponse | null>(null);
  const [weeklyLoading, setWeeklyLoading] = useState(false);
  const [weeklyError, setWeeklyError] = useState<string | null>(null);
  const [weeklyEditing, setWeeklyEditing] = useState(false);
  const [weeklyDraft, setWeeklyDraft] = useState('');
  const [weeklyDismissed, setWeeklyDismissed] = useState(false);
  const [weeklySaving, setWeeklySaving] = useState(false);
  const [weeklySaved, setWeeklySaved] = useState(false);

  // Collapsible Coaching Style drawer
  const [showCoachSettings, setShowCoachSettings] = useState(false);

  // Real saved data summary (last 7d & 30d)
  const realReviews = state.reviews.filter((r) => !r.isDemoSample);
  const realActions = state.actions.filter((a) => !a.isDemoSample);
  const realCheckIns = state.checkIns.filter((c) => !c.isDemoSample);

  const start7d = addDays(state.localDate, -6);
  const start30d = addDays(state.localDate, -29);
  const in7d = (d: string) => d >= start7d && d <= state.localDate;
  const in30d = (d: string) => d >= start30d && d <= state.localDate;

  const meals30d = realReviews.filter((r) => r.reviewType === 'meal' && in30d(r.localDate)).length;
  const activities30d = realReviews.filter(
    (r) => r.reviewType === 'exercise_plan' && in30d(r.localDate)
  ).length;
  const checkIns30d = realCheckIns.filter((c) => in30d(c.localDate)).length;
  const actionsDone30d = realActions.filter(
    (a) => in30d(a.localDate) && a.outcome === 'done'
  ).length;

  const todayActions = realActions.filter((a) => a.localDate === state.localDate);
  const todayDone = todayActions.filter((a) => a.outcome === 'done').length;
  const todayOpen = todayActions.filter((a) => a.outcome === 'not_recorded').length;
  const checkIns7d = realCheckIns.filter((c) => in7d(c.localDate));
  const discomfort7d = checkIns7d.filter((c) => c.movementOutcome === 'discomfort_pause').length;
  const latestCheckIn = realCheckIns.slice().sort((a, b) => (a.localDate < b.localDate ? 1 : -1))[0] ?? null;

  // Dynamic, context-aware suggested questions
  const suggestedQuestions: Array<{ label: string; prompt: string }> = [
    {
      label: 'What’s going well vs. needs attention?',
      prompt: 'Based on my saved logs with dates, what has been going well and what needs gentle attention?',
    },
    {
      label: 'Weekly reflection',
      prompt: 'Generate a personalized weekly reflection referencing the dates and patterns in my last 7 days.',
    },
    {
      label: 'Consistency across pillars',
      prompt: 'How consistent have my nutrition, activity, and daily check-ins been compared to my active goal?',
    },
    discomfort7d > 0
      ? {
          label: 'Recovery-friendly next step',
          prompt: 'Given my recent discomfort pause, what gentle non-medical nutrition or recovery habits fit my goal?',
        }
      : todayOpen > 0
        ? {
            label: 'Prioritize today’s open steps',
            prompt: 'Looking at my open actions today and recent habits, which one small step should I focus on first?',
          }
        : {
            label: 'Practical steps for my goal',
            prompt: 'Suggest 1–2 small, realistic actions I can add to today’s plan that directly support my active goal.',
          },
  ];

  useEffect(() => {
    if (turns.length > 0 || asking) {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [turns.length, asking]);

  async function handleAsk(rawQuestion: string, preferLive = liveDeepSeekAvailable) {
    const cleaned = rawQuestion.trim();
    if (!cleaned || asking) return;

    setAsking(true);
    setPendingQuestion(cleaned);
    setAskError(null);
    setQuestionInput('');

    const recentTurns = turns.slice(-3).map((t) => ({
      question: t.question,
      headline: t.response.headline,
      answer: t.response.answer,
    }));

    try {
      const response = await askWellnessAssistant({
        question: cleaned,
        localDate: state.localDate,
        useLiveDeepSeek: preferLive,
        recentTurns,
      });

      const turnId = `turn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setTurns((prev) => [...prev, { id: turnId, question: cleaned, response }]);
    } catch (err) {
      setAskError(
        err instanceof Error ? err.message : 'Unable to reach KeepGoing Insights right now.'
      );
      setQuestionInput(cleaned);
    } finally {
      setAsking(false);
      setPendingQuestion(null);
    }
  }

  function handleSubmitComposer(e: FormEvent) {
    e.preventDefault();
    void handleAsk(questionInput, liveDeepSeekAvailable);
  }

  function getRecKey(turnId: string, idx: number) {
    return `${turnId}:${idx}`;
  }

  function getRecUi(turnId: string, idx: number, defaultText: string): RecUiState {
    return (
      recStates[getRecKey(turnId, idx)] ?? {
        status: 'idle',
        editing: false,
        draftText: defaultText,
      }
    );
  }

  function updateRecUi(turnId: string, idx: number, patch: Partial<RecUiState>, defaultText: string) {
    const key = getRecKey(turnId, idx);
    setRecStates((prev) => {
      const current = prev[key] ?? {
        status: 'idle',
        editing: false,
        draftText: defaultText,
      };
      return { ...prev, [key]: { ...current, ...patch } };
    });
  }

  function isAlreadyInTodayPlan(text: string): boolean {
    const normalized = text.trim().toLowerCase();
    return todayActions.some((a) => a.text.trim().toLowerCase() === normalized);
  }

  async function handleAcceptRecommendation(
    turn: ConversationTurn,
    idx: number,
    category: 'meal' | 'movement',
    originalText: string
  ) {
    const ui = getRecUi(turn.id, idx, originalText);
    const finalText = (ui.editing ? ui.draftText : originalText).trim();
    if (!finalText) return;

    updateRecUi(turn.id, idx, { status: 'saving', error: undefined }, originalText);
    try {
      await createQuickAction({
        category,
        text: finalText,
        source: turn.response.source,
        localDate: state.localDate,
      });
      await onRefresh();
      updateRecUi(
        turn.id,
        idx,
        { status: 'saved', editing: false, draftText: finalText },
        originalText
      );
    } catch (err) {
      updateRecUi(
        turn.id,
        idx,
        {
          status: 'idle',
          error: err instanceof Error ? err.message : 'Could not save action.',
        },
        originalText
      );
    }
  }

  async function handleLoadWeeklyReflection(preferLive = liveDeepSeekAvailable) {
    setWeeklyLoading(true);
    setWeeklyError(null);
    setWeeklyDismissed(false);
    setWeeklyEditing(false);
    setWeeklySaved(false);
    try {
      const res = await fetchProgressReflection({
        rangeDays: 7,
        localDate: state.localDate,
        useLiveDeepSeek: preferLive,
      });
      setWeeklyReflection(res);
      setWeeklyDraft(res.suggestedAdjustment);
    } catch (err) {
      setWeeklyError(
        err instanceof Error ? err.message : 'Could not generate weekly reflection right now.'
      );
    } finally {
      setWeeklyLoading(false);
    }
  }

  async function handleAcceptWeeklyAdjustment() {
    if (!weeklyReflection) return;
    const finalText = (weeklyEditing ? weeklyDraft : weeklyReflection.suggestedAdjustment).trim();
    if (!finalText) return;
    setWeeklySaving(true);
    setWeeklyError(null);
    try {
      await createQuickAction({
        category: weeklyReflection.actionCategory,
        text: finalText,
        source: weeklyReflection.source,
        localDate: state.localDate,
      });
      await onRefresh();
      setWeeklySaved(true);
      setWeeklyEditing(false);
    } catch (err) {
      setWeeklyError(err instanceof Error ? err.message : 'Could not save weekly adjustment.');
    } finally {
      setWeeklySaving(false);
    }
  }

  return (
    <div className="in-layout wl-animate-in">
      {/* 1. AI Workspace Header + Grounded Context Strip */}
      <section className="in-header-card">
        <div className="in-header-top">
          <div>
            <div className="in-header-kicker">
              <SparklesIcon size={14} />
              <span>KeepGoing Insights</span>
              <span className="wl-dot-sep">·</span>
              <span className={`in-live-pill ${liveDeepSeekAvailable ? 'live' : 'local'}`}>
                {liveDeepSeekAvailable
                  ? `DeepSeek Live (${health?.deepSeekModel ?? 'deepseek-chat'})`
                  : 'Local Guidance Mode'}
              </span>
            </div>
            <h2 className="in-header-title">Your personal wellness assistant, grounded in your logs</h2>
            <p className="in-header-sub">
              Ask about your meals, movement, habits, or progress. Every answer reads your saved
              KeepGoing records fresh and separates recorded facts from AI interpretation.
            </p>
          </div>

          <div className="in-header-actions">
            <button
              type="button"
              className={`hb-ai-ghost-btn ${showCoachSettings ? 'in-active-ghost' : ''}`}
              onClick={() => setShowCoachSettings((prev) => !prev)}
            >
              <span>Tone: {TONE_LABELS[state.effectiveTone]}</span>
            </button>
            {turns.length > 0 && (
              <button
                type="button"
                className="hb-ai-ghost-btn"
                onClick={() => {
                  setTurns([]);
                  setAskError(null);
                  setRecStates({});
                  inputRef.current?.focus();
                }}
              >
                New thread
              </button>
            )}
          </div>
        </div>

        <div className="in-memory-strip" aria-label="Saved records shared as context with DeepSeek">
          <span className="in-memory-label">Grounded context (30d):</span>
          <span className="in-memory-chip">
            <TargetIcon size={12} />
            <span>Plan v{state.currentGoal.versionNumber}</span>
          </span>
          <span className="in-memory-chip">
            <UtensilsIcon size={12} />
            <span>{meals30d} meals</span>
          </span>
          <span className="in-memory-chip">
            <ActivityIcon size={12} />
            <span>{activities30d} activity reviews</span>
          </span>
          <span className="in-memory-chip">
            <MoonIcon size={12} />
            <span>{checkIns30d} check-ins</span>
          </span>
          <span className="in-memory-chip">
            <CheckCircleIcon size={12} />
            <span>{actionsDone30d} actions done</span>
          </span>
        </div>
      </section>

      {/* Collapsible Coaching Style Settings (Preserves full CoachView functionality) */}
      {showCoachSettings && (
        <section className="in-coach-drawer wl-animate-in" aria-label="Coaching tone settings">
          <div className="in-drawer-bar">
            <span>Changes to your coaching tone apply immediately to your next DeepSeek question.</span>
            <button
              type="button"
              className="hb-mini-btn"
              onClick={() => setShowCoachSettings(false)}
            >
              Hide tone settings
            </button>
          </div>
          <CoachView state={state} onRefresh={onRefresh} />
        </section>
      )}

      {/* 2. Two-Column AI Workspace */}
      <div className="in-columns">
        {/* Main Column: Conversational Workspace + Structured Insight Cards */}
        <section className="wl-card in-chat-workspace" aria-label="DeepSeek Wellness Conversation">
          {turns.length === 0 && !asking ? (
            <div className="in-welcome-state">
              <div className="in-welcome-icon" aria-hidden="true">
                <SparklesIcon size={24} />
              </div>
              <h3>What would you like to explore in your wellness data?</h3>
              <p>
                Ask a question below or pick a starter prompt. DeepSeek will cite dates from your
                actual saved records, explain patterns cautiously, and suggest practical steps you
                can save straight to today&apos;s plan.
              </p>

              <div className="in-prompt-grid">
                {suggestedQuestions.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    className="in-prompt-card"
                    onClick={() => void handleAsk(item.prompt, liveDeepSeekAvailable)}
                  >
                    <strong>{item.label}</strong>
                    <span>{item.prompt}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="in-thread">
              {turns.map((turn) => {
                const res = turn.response;
                return (
                  <div key={turn.id} className="in-turn">
                    {/* User Question Bubble */}
                    <div className="in-user-bubble">
                      <span className="in-bubble-role">You</span>
                      <p>{turn.question}</p>
                    </div>

                    {/* Structured DeepSeek Insight Card */}
                    <article className="in-assistant-card">
                      <div className="in-card-meta">
                        <div className="in-card-badges">
                          <span
                            className={`in-source-badge ${
                              res.safetyTriggered
                                ? 'safety'
                                : res.source === 'deepseek'
                                  ? 'deepseek'
                                  : 'local'
                            }`}
                          >
                            <SparklesIcon size={12} />
                            <span>
                              {res.safetyTriggered
                                ? 'Health Safety Guardrail'
                                : res.source === 'deepseek'
                                  ? `DeepSeek AI · ${res.model ?? 'deepseek-chat'}`
                                  : res.fallbackUsed
                                    ? 'Local Fallback'
                                    : 'Local Guidance'}
                            </span>
                          </span>
                          <span className="badge badge-tone">
                            {TONE_LABELS[res.effectiveTone]}
                          </span>
                        </div>

                        {res.fallbackUsed && (
                          <button
                            type="button"
                            className="hb-mini-btn"
                            disabled={asking}
                            onClick={() => void handleAsk(turn.question, true)}
                          >
                            Retry DeepSeek
                          </button>
                        )}
                      </div>

                      {res.fallbackUsed && res.aiError && (
                        <div className="alert alert-warn" style={{ marginBottom: 12 }}>
                          <strong>DeepSeek unavailable:</strong> {res.aiError} Showing deterministic
                          local guidance from your saved records instead.
                        </div>
                      )}

                      {res.safetyNotice && (
                        <div className="in-safety-banner" role="alert">
                          <strong>Safety Boundary:</strong> {res.safetyNotice}
                        </div>
                      )}

                      <h4 className="in-answer-headline">{res.headline}</h4>
                      <p className="in-answer-text">{res.answer}</p>

                      {/* Explicit Separation: Recorded Facts vs AI Interpretation */}
                      <div className="in-evidence-grid">
                        <div className="in-evidence-box facts">
                          <div className="in-box-heading">
                            <CalendarIcon size={13} />
                            <span>Recorded in Your Logs</span>
                          </div>
                          {res.recordedFacts.length === 0 ? (
                            <p className="in-box-empty">
                              Limited historical records found — save meals, habits, or check-ins
                              for richer date-stamped evidence.
                            </p>
                          ) : (
                            <ul className="in-facts-list">
                              {res.recordedFacts.map((fact, fIdx) => (
                                <li key={fIdx}>
                                  <span className="in-fact-date">{fact.date}</span>
                                  <span className={`in-fact-cat cat-${fact.category}`}>
                                    {EVIDENCE_LABELS[fact.category]}
                                  </span>
                                  <span className="in-fact-detail">{fact.detail}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="in-evidence-box interp">
                          <div className="in-box-heading">
                            <SparklesIcon size={13} />
                            <span>AI Interpretation</span>
                          </div>

                          {res.goingWell.length > 0 && (
                            <div className="in-interp-group">
                              <span className="in-interp-label good">Going well</span>
                              <ul>
                                {res.goingWell.map((item, i) => (
                                  <li key={i}>{item}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {res.couldImprove.length > 0 && (
                            <div className="in-interp-group">
                              <span className="in-interp-label focus">Could improve</span>
                              <ul>
                                {res.couldImprove.map((item, i) => (
                                  <li key={i}>{item}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Interactive Action Recommendations */}
                      {res.recommendations.length > 0 && (
                        <div className="in-recs-section">
                          <span className="in-recs-heading">
                            Suggested actions — accept, edit, or dismiss
                          </span>
                          <div className="in-recs-list">
                            {res.recommendations.map((rec, rIdx) => {
                              const ui = getRecUi(turn.id, rIdx, rec.text);
                              const savedAlready =
                                ui.status === 'saved' || isAlreadyInTodayPlan(ui.draftText || rec.text);

                              if (ui.status === 'dismissed') {
                                return (
                                  <div key={rIdx} className="in-rec-dismissed">
                                    <span>Recommendation dismissed.</span>
                                    <button
                                      type="button"
                                      className="hb-inline-link"
                                      onClick={() =>
                                        updateRecUi(turn.id, rIdx, { status: 'idle' }, rec.text)
                                      }
                                    >
                                      Undo
                                    </button>
                                  </div>
                                );
                              }

                              return (
                                <div
                                  key={rIdx}
                                  className={`in-rec-card ${savedAlready ? 'is-saved' : ''}`}
                                >
                                  <div className="in-rec-top">
                                    <span className="hb-meta-tag">
                                      {rec.category === 'meal' ? (
                                        <UtensilsIcon size={12} />
                                      ) : (
                                        <ActivityIcon size={12} />
                                      )}
                                      <span>
                                        {rec.category === 'meal' ? 'Nutrition' : 'Activity'}
                                      </span>
                                    </span>
                                    {savedAlready && (
                                      <span className="in-rec-saved-pill">
                                        <CheckIcon size={12} />
                                        <span>In Today&apos;s Plan</span>
                                      </span>
                                    )}
                                  </div>

                                  {ui.editing ? (
                                    <textarea
                                      rows={2}
                                      className="hb-edit-input"
                                      style={{ width: '100%', marginTop: 6 }}
                                      value={ui.draftText}
                                      onChange={(e) =>
                                        updateRecUi(
                                          turn.id,
                                          rIdx,
                                          { draftText: e.target.value },
                                          rec.text
                                        )
                                      }
                                      maxLength={220}
                                      aria-label="Edit recommended action"
                                    />
                                  ) : (
                                    <p className="in-rec-text">{ui.draftText || rec.text}</p>
                                  )}

                                  <p className="in-rec-rationale">{rec.rationale}</p>

                                  {ui.error && (
                                    <div className="wl-alert wl-alert-error" style={{ marginTop: 6 }}>
                                      {ui.error}
                                    </div>
                                  )}

                                  {!savedAlready && (
                                    <div className="in-rec-actions">
                                      <button
                                        type="button"
                                        className="wl-btn wl-btn-primary wl-btn-sm"
                                        disabled={
                                          ui.status === 'saving' ||
                                          (ui.editing && !ui.draftText.trim())
                                        }
                                        onClick={() =>
                                          void handleAcceptRecommendation(
                                            turn,
                                            rIdx,
                                            rec.category,
                                            rec.text
                                          )
                                        }
                                      >
                                        <PlusIcon size={13} />
                                        <span>
                                          {ui.status === 'saving' ? 'Saving…' : 'Accept & Save'}
                                        </span>
                                      </button>
                                      <button
                                        type="button"
                                        className="wl-btn wl-btn-outline wl-btn-sm"
                                        onClick={() =>
                                          updateRecUi(
                                            turn.id,
                                            rIdx,
                                            {
                                              editing: !ui.editing,
                                              draftText: ui.editing ? rec.text : ui.draftText || rec.text,
                                            },
                                            rec.text
                                          )
                                        }
                                      >
                                        {ui.editing ? 'Cancel' : 'Edit'}
                                      </button>
                                      <button
                                        type="button"
                                        className="hb-mini-btn"
                                        onClick={() =>
                                          updateRecUi(
                                            turn.id,
                                            rIdx,
                                            { status: 'dismissed', editing: false },
                                            rec.text
                                          )
                                        }
                                      >
                                        Dismiss
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Follow-Up Question Chips */}
                      {res.followUpQuestions.length > 0 && (
                        <div className="in-followups">
                          <span className="in-followups-label">Ask a follow-up:</span>
                          <div className="in-followup-chips">
                            {res.followUpQuestions.map((fq, qIdx) => (
                              <button
                                key={qIdx}
                                type="button"
                                className="hb-chip-btn"
                                disabled={asking}
                                onClick={() => void handleAsk(fq, liveDeepSeekAvailable)}
                              >
                                {fq}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </article>
                  </div>
                );
              })}

              {/* Pending DeepSeek Loading Turn */}
              {asking && pendingQuestion && (
                <div className="in-turn">
                  <div className="in-user-bubble">
                    <span className="in-bubble-role">You</span>
                    <p>{pendingQuestion}</p>
                  </div>
                  <div className="in-assistant-card in-loading-card" role="status" aria-live="polite">
                    <div className="in-loading-head">
                      <SparklesIcon size={15} />
                      <span>
                        Reviewing your saved goals, meals, activities, and check-ins with DeepSeek…
                      </span>
                    </div>
                    <div className="wl-skeleton" style={{ height: 18, width: '65%' }} />
                    <div className="wl-skeleton" style={{ height: 14, width: '96%' }} />
                    <div className="wl-skeleton" style={{ height: 14, width: '82%' }} />
                  </div>
                </div>
              )}

              <div ref={threadEndRef} />
            </div>
          )}

          {askError && (
            <div className="wl-alert wl-alert-error" role="alert" style={{ marginTop: 14 }}>
              <div>
                <strong>Connection issue:</strong> {askError}
              </div>
              <div className="wl-btn-group" style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="wl-btn wl-btn-outline wl-btn-sm"
                  onClick={() => void handleAsk(questionInput, false)}
                  disabled={!questionInput.trim() || asking}
                >
                  Answer with local guidance
                </button>
              </div>
            </div>
          )}

          {/* Persistent Follow-Up Composer */}
          <form className="in-composer" onSubmit={handleSubmitComposer}>
            {turns.length > 0 && (
              <div className="in-quick-bar">
                {suggestedQuestions.slice(0, 3).map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    className="hb-chip-btn"
                    disabled={asking}
                    onClick={() => void handleAsk(item.prompt, liveDeepSeekAvailable)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}

            <div className="in-composer-shell">
              <textarea
                ref={inputRef}
                rows={2}
                className="in-composer-input"
                placeholder="Ask about your progress, meal consistency, recovery balance, or next realistic habit…"
                value={questionInput}
                onChange={(e) => setQuestionInput(e.target.value)}
                maxLength={500}
                aria-label="Ask KeepGoing Insights a question"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (questionInput.trim() && !asking) {
                      void handleAsk(questionInput, liveDeepSeekAvailable);
                    }
                  }
                }}
              />
              <div className="in-composer-footer">
                <span className="hb-field-note">
                  Reads saved records fresh every turn · Not medical diagnosis
                </span>
                <button
                  type="submit"
                  className="wl-btn wl-btn-primary wl-btn-sm"
                  disabled={asking || !questionInput.trim()}
                >
                  <MessageCircleIcon size={14} />
                  <span>{asking ? 'Thinking…' : 'Ask DeepSeek'}</span>
                </button>
              </div>
            </div>
          </form>
        </section>

        {/* Right Sidebar: Live Context Snapshot + Personalized Weekly Reflection */}
        <aside className="in-side-col">
          {/* Card 1: What DeepSeek Sees Right Now */}
          <section className="wl-card">
            <div className="wl-card-head">
              <div>
                <h3 className="wl-card-title">Live Wellness Context</h3>
                <p className="wl-card-sub">Updated immediately when you confirm actions</p>
              </div>
              {onGoToPlan && (
                <button type="button" className="wl-link-btn" onClick={onGoToPlan}>
                  <span>My Plan</span>
                  <ChevronRightIcon size={14} />
                </button>
              )}
            </div>

            <div className="hb-plan-anchor">
              <div className="hb-plan-row">
                <TargetIcon size={15} />
                <div>
                  <span className="hb-plan-label">Active Goal (v{state.currentGoal.versionNumber})</span>
                  <p>{state.currentGoal.goalText}</p>
                </div>
              </div>

              <div className="hb-plan-row">
                <CheckCircleIcon size={15} />
                <div>
                  <span className="hb-plan-label">Today&apos;s Saved Plan ({state.localDate})</span>
                  <p>
                    <strong>
                      {todayDone}/{todayActions.length}
                    </strong>{' '}
                    completed · {todayOpen} open
                  </p>
                </div>
              </div>

              <div className="hb-plan-row">
                <MoonIcon size={15} />
                <div>
                  <span className="hb-plan-label">Latest Check-In</span>
                  <p>
                    {latestCheckIn
                      ? `${latestCheckIn.localDate}: ${latestCheckIn.movementOutcome.replace(/_/g, ' ')}${
                          latestCheckIn.motivationRating
                            ? ` (${latestCheckIn.motivationRating}/5 motivation)`
                            : ''
                        }`
                      : 'No check-ins recorded yet'}
                  </p>
                </div>
              </div>
            </div>

            <div className="in-side-links">
              <button type="button" className="hb-mini-btn" onClick={onGoToNutrition}>
                Nutrition
              </button>
              {onGoToActivity && (
                <button type="button" className="hb-mini-btn" onClick={onGoToActivity}>
                  Activity
                </button>
              )}
              {onGoToHabits && (
                <button type="button" className="hb-mini-btn" onClick={onGoToHabits}>
                  Habits
                </button>
              )}
              <button type="button" className="hb-mini-btn" onClick={onGoToProgress}>
                Progress
              </button>
            </div>
          </section>

          {/* Card 2: Personalized Weekly Reflection */}
          <section className="wl-card hb-pattern-card">
            <div className="wl-card-head">
              <div>
                <div className="hb-pattern-kicker">
                  <SparklesIcon size={13} />
                  <span>
                    {weeklyReflection?.source === 'deepseek'
                      ? 'DeepSeek Weekly Reflection'
                      : '7-Day Reflection'}
                  </span>
                </div>
                <h3 className="wl-card-title">Personalized Weekly Review</h3>
              </div>
              <button
                type="button"
                className="wl-icon-btn"
                disabled={weeklyLoading}
                onClick={() => void handleLoadWeeklyReflection(liveDeepSeekAvailable)}
                title="Generate or refresh weekly reflection"
                aria-label="Generate weekly reflection"
              >
                <RefreshIcon size={14} className={weeklyLoading ? 'spinning' : ''} />
              </button>
            </div>

            {!weeklyReflection && !weeklyLoading && !weeklyError ? (
              <div className="in-weekly-cta">
                <p className="hb-pattern-summary">
                  Synthesize your last 7 days ({checkIns7d.length} check-ins) into key patterns and
                  one gentle adjustment for next week.
                </p>
                <button
                  type="button"
                  className="wl-btn wl-btn-primary wl-btn-sm"
                  onClick={() => void handleLoadWeeklyReflection(liveDeepSeekAvailable)}
                >
                  <SparklesIcon size={13} />
                  <span>Generate Weekly Reflection</span>
                </button>
              </div>
            ) : weeklyLoading ? (
              <div className="hb-light-skeleton" role="status">
                <div className="wl-skeleton" style={{ height: 18, width: '78%' }} />
                <div className="wl-skeleton" style={{ height: 14, width: '100%' }} />
                <div className="wl-skeleton" style={{ height: 14, width: '70%' }} />
              </div>
            ) : weeklyError ? (
              <div className="wl-alert wl-alert-error" role="alert">
                <p style={{ margin: '0 0 8px' }}>{weeklyError}</p>
                <button
                  type="button"
                  className="wl-btn wl-btn-outline wl-btn-sm"
                  onClick={() => void handleLoadWeeklyReflection(false)}
                >
                  Use local reflection
                </button>
              </div>
            ) : weeklyReflection ? (
              <div className="hb-pattern-body">
                {weeklyReflection.fallbackUsed && (
                  <span className="badge badge-demo">Local fallback reflection</span>
                )}
                <h4 className="hb-pattern-headline">{weeklyReflection.headline}</h4>
                <p className="hb-pattern-summary">{weeklyReflection.summary}</p>
                {weeklyReflection.patterns.length > 0 && (
                  <ul className="hb-pattern-list">
                    {weeklyReflection.patterns.map((p, idx) => (
                      <li key={idx}>{p}</li>
                    ))}
                  </ul>
                )}

                {!weeklyDismissed && weeklyReflection.suggestedAdjustment && (
                  <div className="hb-pattern-suggestion">
                    <span className="hb-pattern-sug-label">Weekly adjustment</span>
                    {weeklyEditing ? (
                      <textarea
                        rows={2}
                        className="hb-edit-input"
                        style={{ width: '100%', marginTop: 6 }}
                        value={weeklyDraft}
                        onChange={(e) => setWeeklyDraft(e.target.value)}
                        maxLength={220}
                        aria-label="Edit weekly adjustment"
                      />
                    ) : (
                      <p className="hb-pattern-sug-text">{weeklyReflection.suggestedAdjustment}</p>
                    )}

                    {weeklySaved || isAlreadyInTodayPlan(weeklyDraft || weeklyReflection.suggestedAdjustment) ? (
                      <div className="alert alert-success" role="status" style={{ margin: '8px 0 0' }}>
                        Saved to Today&apos;s Plan.
                      </div>
                    ) : (
                      <div className="hb-pattern-actions">
                        <button
                          type="button"
                          className="wl-btn wl-btn-primary wl-btn-sm"
                          disabled={weeklySaving || (weeklyEditing && !weeklyDraft.trim())}
                          onClick={() => void handleAcceptWeeklyAdjustment()}
                        >
                          <PlusIcon size={13} />
                          <span>{weeklySaving ? 'Saving…' : 'Accept & Save'}</span>
                        </button>
                        <button
                          type="button"
                          className="wl-btn wl-btn-outline wl-btn-sm"
                          onClick={() => {
                            if (!weeklyEditing) setWeeklyDraft(weeklyReflection.suggestedAdjustment);
                            setWeeklyEditing(!weeklyEditing);
                          }}
                        >
                          {weeklyEditing ? 'Cancel' : 'Edit'}
                        </button>
                        <button
                          type="button"
                          className="hb-mini-btn"
                          onClick={() => setWeeklyDismissed(true)}
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {weeklyDismissed && (
                  <div className="hb-pattern-dismissed">
                    <span>Weekly adjustment dismissed.</span>
                    <button
                      type="button"
                      className="hb-inline-link"
                      onClick={() => setWeeklyDismissed(false)}
                    >
                      Show again
                    </button>
                  </div>
                )}
              </div>
            ) : null}
          </section>
        </aside>
      </div>
    </div>
  );
}
