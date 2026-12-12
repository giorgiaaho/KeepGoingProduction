import type {
  CoachDailyOverrideChoice,
  CoachSettings,
  EffectiveTone,
  MovementOutcome,
} from './types.js';

export const TONE_LABELS: Record<EffectiveTone, string> = {
  balanced: 'Balanced',
  tough_coach: 'Tough coach',
  supportive_bestie: 'Supportive bestie',
};

export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function resolveEffectiveTone(
  settings: CoachSettings,
  localDate: string
): {
  effectiveTone: EffectiveTone;
  toneOverrideUsed: CoachDailyOverrideChoice;
  overrideActive: boolean;
} {
  if (settings.dailyOverride && settings.dailyOverride.localDate === localDate) {
    const choice = settings.dailyOverride.choice;
    if (choice === 'tough_coach' || choice === 'give_push') {
      return {
        effectiveTone: 'tough_coach',
        toneOverrideUsed: choice,
        overrideActive: true,
      };
    }
    if (choice === 'supportive_bestie' || choice === 'be_gentle') {
      return {
        effectiveTone: 'supportive_bestie',
        toneOverrideUsed: choice,
        overrideActive: true,
      };
    }
    return {
      effectiveTone: 'balanced',
      toneOverrideUsed: 'balanced',
      overrideActive: true,
    };
  }

  return {
    effectiveTone: settings.defaultTone,
    toneOverrideUsed: 'use_default',
    overrideActive: false,
  };
}

export function buildCoachIntro(
  tone: EffectiveTone,
  options: { painSafetyTriggered: boolean; reviewType: 'meal' | 'exercise_plan' }
): string {
  if (options.painSafetyTriggered) {
    switch (tone) {
      case 'tough_coach':
        return 'Smart training means respecting warning signals. Pause the irritating movement, note the facts, and check in with your professional—do not push through pain.';
      case 'supportive_bestie':
        return 'Taking a careful pause when something hurts is taking good care of yourself. Let us log what you felt and bring it to your trainer or clinician.';
      case 'balanced':
        return 'Because you flagged pain or uncertainty, KeepGoing has paused exercise technique advice and recommends a cautious follow-up step.';
    }
  }

  if (options.reviewType === 'meal') {
    switch (tone) {
      case 'tough_coach':
        return 'Keep it practical and aligned with your strength routine—one clear food step beats guessing or over-logging.';
      case 'supportive_bestie':
        return 'Checking in on a meal is already a win. Here is a calm look at what supports your goal and one simple next step.';
      case 'balanced':
        return 'Here is a general-wellness review linking your meal input to your saved goal, along with what stays uncertain.';
    }
  }

  switch (tone) {
    case 'tough_coach':
      return 'Good consistency comes from a clear plan you can actually follow. Let us tighten the gaps and lock in one concrete next step.';
    case 'supportive_bestie':
      return 'You do not need a perfect week—just a clear, doable plan that matches your trainer notes. Here is what stands out.';
    case 'balanced':
      return 'Here is a structured check of how your recorded routine aligns with your saved goal and trainer cues.';
  }
}

export function buildActionPreviews(
  suggestedAction: string,
  painSafetyTriggered: boolean
): Record<EffectiveTone, string> {
  if (painSafetyTriggered) {
    return {
      balanced: `Next step (safety pause): ${suggestedAction}`,
      tough_coach: `Discipline check — protect your body first: ${suggestedAction}`,
      supportive_bestie: `Be kind to your body today: ${suggestedAction}`,
    };
  }

  return {
    balanced: `Next action: ${suggestedAction}`,
    tough_coach: `Commit to this one step today: ${suggestedAction}`,
    supportive_bestie: `When you are ready, try this small step: ${suggestedAction}`,
  };
}

export function buildEveningCheckInMessage(
  tone: EffectiveTone,
  movementOutcome: MovementOutcome
): string {
  const isPauseOrRest =
    movementOutcome === 'planned_rest' ||
    movementOutcome === 'discomfort_pause' ||
    movementOutcome === 'agreed_alternative';

  if (movementOutcome === 'discomfort_pause') {
    switch (tone) {
      case 'tough_coach':
        return 'Logging a discomfort pause takes discipline. Recovery and professional check-ins keep your long-term strength plan intact.';
      case 'supportive_bestie':
        return 'Glad you listened to your body and paused instead of pushing through discomfort. Rest well and note anything useful for your clinician or trainer.';
      case 'balanced':
        return 'Discomfort-related pause recorded. Protecting recovery and checking with your professional is part of a sustainable plan.';
    }
  }

  if (isPauseOrRest) {
    switch (tone) {
      case 'tough_coach':
        return 'Planned rest and agreed alternatives are part of the program, not missed days. Show up fresh for your next scheduled session.';
      case 'supportive_bestie':
        return 'Rest and smart adjustments help you stay consistent over months, not just days. Good job checking in tonight.';
      case 'balanced':
        return 'Planned recovery or alternative logged. Consistency includes following your scheduled rest and adjustments.';
    }
  }

  if (movementOutcome === 'not_recorded') {
    switch (tone) {
      case 'tough_coach':
        return 'Outcome saved as not recorded—unknown is not a failure. Pick one small action tomorrow and keep the loop moving.';
      case 'supportive_bestie':
        return 'Thanks for checking in even on a busy day. Leaving an outcome as not recorded keeps your log honest with zero pressure.';
      case 'balanced':
        return 'Evening check-in saved with movement marked as not recorded (kept separate as unknown rather than counted as missed).';
    }
  }

  if (movementOutcome === 'not_completed') {
    switch (tone) {
      case 'tough_coach':
        return 'Today did not go to plan—reset without guilt and focus on the next scheduled step tomorrow.';
      case 'supportive_bestie':
        return 'Some days get crowded, and that is completely normal. One calm next step tomorrow is plenty.';
      case 'balanced':
        return 'Check-in saved. Tomorrow is a fresh opportunity to pick one realistic action aligned with your routine.';
    }
  }

  switch (tone) {
    case 'tough_coach':
      return 'Work logged. Keep building steady momentum—one solid session and one honest check-in at a time.';
    case 'supportive_bestie':
      return 'Nice work fitting movement in today! Celebrate showing up and get some good rest tonight.';
    case 'balanced':
      return 'Workout logged for today. Consistent, sustainable habits compound over time.';
  }
}
