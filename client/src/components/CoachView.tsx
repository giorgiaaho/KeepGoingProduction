import { useState } from 'react';
import { saveCoachTone } from '../api';
import type {
  AppStateResponse,
  CoachDailyOverrideChoice,
  CoachDefaultTone,
  EffectiveTone,
} from '../types';

interface CoachViewProps {
  state: AppStateResponse;
  onRefresh: () => Promise<void>;
}

const DEFAULT_TONE_LABELS: Record<CoachDefaultTone, { title: string; desc: string }> = {
  balanced: {
    title: 'Balanced',
    desc: 'Calm, structured encouragement without unnecessary pressure.',
  },
  tough_coach: {
    title: 'Tough coach',
    desc: 'Direct and focused—never shames eating or urges training through pain.',
  },
  supportive_bestie: {
    title: 'Supportive bestie',
    desc: 'Warm, gentle encouragement centered on small sustainable steps.',
  },
};

const DEFAULT_SAMPLE_ACTION =
  'Plan one balanced meal with a protein source and vegetables for dinner.';

const INTRO_PREVIEWS: Record<EffectiveTone, string> = {
  balanced:
    'Here is a calm check linking your meal to your active goal, along with a practical next step.',
  tough_coach:
    'Keep it practical and aligned with your routine—one clear food step beats guessing or over-logging.',
  supportive_bestie:
    'Checking in on a meal is already a win. Here is a gentle look at what supports your goal and one simple step.',
};

function formatActionPreview(tone: EffectiveTone, actionText: string): string {
  switch (tone) {
    case 'tough_coach':
      return `Commit to this one step today: ${actionText}`;
    case 'supportive_bestie':
      return `When you are ready, try this small step: ${actionText}`;
    case 'balanced':
      return `Next action: ${actionText}`;
  }
}

export function CoachView({ state, onRefresh }: CoachViewProps) {
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  async function updateDefault(tone: CoachDefaultTone) {
    setSaving(true);
    setStatus(null);
    try {
      await saveCoachTone({ defaultTone: tone });
      await onRefresh();
      setStatus(`Default coaching style updated to ${DEFAULT_TONE_LABELS[tone].title}.`);
    } finally {
      setSaving(false);
    }
  }

  async function updateOverride(choice: CoachDailyOverrideChoice) {
    setSaving(true);
    setStatus(null);
    try {
      await saveCoachTone({ dailyOverride: choice, localDate: state.localDate });
      await onRefresh();
      setStatus(
        choice === 'use_default'
          ? 'Using your saved default coaching style for today.'
          : `Switched today's coaching style to ${DEFAULT_TONE_LABELS[choice as CoachDefaultTone]?.title ?? choice.replace('_', ' ')} for ${state.localDate}.`
      );
    } finally {
      setSaving(false);
    }
  }

  const isOverrideSelected = (tone: EffectiveTone) =>
    state.overrideActive && state.effectiveTone === tone;

  const latestPersonalAction = [...state.actions]
    .reverse()
    .find((a) => !a.isDemoSample)?.text;
  const previewAction = latestPersonalAction || DEFAULT_SAMPLE_ACTION;

  return (
    <div>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Coaching Style</h2>
            <p className="muted" style={{ margin: 0 }}>
              Choose how KeepGoing phrases check-ins and reflections. Your underlying guidance and
              next actions stay consistent.
            </p>
          </div>
          <span className="badge badge-accent">
            Active: {DEFAULT_TONE_LABELS[state.effectiveTone].title}
          </span>
        </div>

        {status && <div className="alert alert-success">{status}</div>}

        <h4>Default Style</h4>
        <div className="grid-3" style={{ marginBottom: 20 }}>
          {(['balanced', 'tough_coach', 'supportive_bestie'] as CoachDefaultTone[]).map((tone) => {
            const selected = state.coachSettings.defaultTone === tone;
            return (
              <button
                key={tone}
                type="button"
                disabled={saving}
                className={`coach-card ${selected ? 'active' : ''}`}
                onClick={() => updateDefault(tone)}
              >
                <span className="coach-card-title">
                  <span>{DEFAULT_TONE_LABELS[tone].title}</span>
                  {selected && <span className="badge badge-accent">Default</span>}
                </span>
                <span className="coach-card-desc">{DEFAULT_TONE_LABELS[tone].desc}</span>
              </button>
            );
          })}
        </div>

        <h4>Today-Only Adjustment ({state.localDate})</h4>
        <p className="muted" style={{ margin: '0 0 10px' }}>
          Need a different tone just for today? This resets automatically to your default tomorrow.
        </p>
        <div className="btn-row" style={{ marginBottom: 16 }}>
          <button
            type="button"
            disabled={saving}
            className={`btn btn-small ${!state.overrideActive ? 'btn-primary' : ''}`}
            onClick={() => updateOverride('use_default')}
          >
            Use my default
          </button>
          {(['balanced', 'tough_coach', 'supportive_bestie'] as EffectiveTone[]).map((tone) => (
            <button
              key={tone}
              type="button"
              disabled={saving}
              className={`btn btn-small ${isOverrideSelected(tone) ? 'btn-primary' : ''}`}
              onClick={() => updateOverride(tone)}
            >
              {DEFAULT_TONE_LABELS[tone].title} (today)
            </button>
          ))}
        </div>

        <div className="preview-box" style={{ marginBottom: 0 }}>
          <div className="badge-row" style={{ marginBottom: 8 }}>
            <strong>Active today ({state.localDate}):</strong>
            <span className="badge badge-accent">
              {DEFAULT_TONE_LABELS[state.effectiveTone].title}
            </span>
            <span className="muted">
              {state.overrideActive ? 'Today-only override' : 'Saved default'}
            </span>
          </div>
          <div style={{ marginBottom: 4 }}>
            <strong>Sample intro:</strong> {INTRO_PREVIEWS[state.effectiveTone]}
          </div>
          <div>
            <strong>Sample action framing:</strong>{' '}
            {formatActionPreview(state.effectiveTone, previewAction)}
          </div>
        </div>
      </section>

      <section className="card">
        <h3>Style Comparison</h3>
        <p className="muted" style={{ margin: '0 0 12px' }}>
          {latestPersonalAction
            ? 'Showing your latest saved action across all three coaching styles: '
            : 'Same underlying action across all three coaching styles: '}
          <em>&ldquo;{previewAction}&rdquo;</em>
        </p>
        {(['balanced', 'tough_coach', 'supportive_bestie'] as EffectiveTone[]).map((tone) => {
          const active = state.effectiveTone === tone;
          return (
            <div
              key={tone}
              className="record-item"
              style={
                active
                  ? { borderColor: 'var(--accent)', backgroundColor: 'var(--accent-soft)' }
                  : undefined
              }
            >
              <div className="badge-row" style={{ marginBottom: 6 }}>
                <strong>{DEFAULT_TONE_LABELS[tone].title}</strong>
                {active && <span className="badge badge-accent">Active</span>}
              </div>
              <div style={{ marginBottom: 4 }}>
                <span className="muted">Intro:</span> {INTRO_PREVIEWS[tone]}
              </div>
              <div>
                <span className="muted">Action:</span> {formatActionPreview(tone, previewAction)}
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
