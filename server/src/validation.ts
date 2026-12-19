import type {
  ActionCategory,
  ActionOutcome,
  AssistantAnswerContent,
  AssistantRecordedFact,
  AssistantRecommendation,
  CoachDailyOverrideChoice,
  CoachDefaultTone,
  DailyInsightContent,
  DaySlotType,
  EvidenceCategory,
  HelpfulnessRating,
  MovementOutcome,
  PlanAlignmentContent,
  PlanSuggestedChange,
  PlanSuggestionField,
  ProgressReflectionContent,
  StructuredGuidance,
  WeekdayKey,
  WeeklySchedule,
} from './types.js';

export type PainStatus = 'none' | 'new_or_worsening_pain' | 'uncertain';

export class ValidationError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'ValidationError';
    this.statusCode = statusCode;
  }
}

export function cleanText(value: unknown, fieldName: string, maxLength = 1500): string {
  if (typeof value !== 'string') {
    throw new ValidationError(`${fieldName} must be text.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new ValidationError(`${fieldName} must be ${maxLength} characters or fewer.`);
  }
  return trimmed;
}

export function requireNonEmptyText(value: unknown, fieldName: string, maxLength = 1500): string {
  const cleaned = cleanText(value, fieldName, maxLength);
  if (!cleaned) {
    throw new ValidationError(`${fieldName} is required.`);
  }
  return cleaned;
}

const WEEKDAY_KEYS: WeekdayKey[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const VALID_DAY_SLOTS = new Set<DaySlotType>(['workout', 'light', 'rest', 'flexible']);

export function validateWeeklySchedule(value: unknown): WeeklySchedule | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError('Weekly schedule must be an object mapping Mon–Sun.');
  }
  const obj = value as Record<string, unknown>;
  const out = {} as WeeklySchedule;
  for (const day of WEEKDAY_KEYS) {
    const raw = obj[day];
    if (raw === undefined || raw === null) {
      out[day] = 'flexible';
    } else if (typeof raw === 'string' && VALID_DAY_SLOTS.has(raw as DaySlotType)) {
      out[day] = raw as DaySlotType;
    } else {
      throw new ValidationError(`Invalid schedule slot for ${day}.`);
    }
  }
  return out;
}

export function validateGoalPayload(body: Record<string, unknown>): {
  goalText: string;
  trainerInstructions: string;
  exerciseRoutine: string;
  trainerCues: string;
  weeklySchedule?: WeeklySchedule;
} {
  const weeklySchedule = validateWeeklySchedule(body.weeklySchedule);
  return {
    goalText: requireNonEmptyText(body.goalText, 'Goal', 500),
    trainerInstructions: cleanText(body.trainerInstructions ?? '', 'Trainer instructions', 1500),
    exerciseRoutine: cleanText(body.exerciseRoutine ?? '', 'Exercise routine', 1500),
    trainerCues: cleanText(body.trainerCues ?? '', 'Trainer cues', 1500),
    ...(weeklySchedule ? { weeklySchedule } : {}),
  };
}

export function validateDefaultTone(value: unknown): CoachDefaultTone {
  if (value === 'balanced' || value === 'tough_coach' || value === 'supportive_bestie') {
    return value;
  }
  throw new ValidationError('Invalid coach default tone.');
}

export function validateDailyOverride(value: unknown): CoachDailyOverrideChoice {
  if (
    value === 'use_default' ||
    value === 'balanced' ||
    value === 'tough_coach' ||
    value === 'supportive_bestie' ||
    value === 'give_push' ||
    value === 'be_gentle'
  ) {
    return value;
  }
  throw new ValidationError('Invalid daily tone override.');
}

export function validatePainStatus(value: unknown): PainStatus {
  if (value === 'none' || value === 'new_or_worsening_pain' || value === 'uncertain') {
    return value;
  }
  throw new ValidationError('Please answer the pain or discomfort question.');
}

export function validateActionOutcome(value: unknown): ActionOutcome {
  if (value === 'done' || value === 'not_today' || value === 'not_recorded') {
    return value;
  }
  throw new ValidationError('Invalid action outcome.');
}

export function validateMovementOutcome(value: unknown): MovementOutcome {
  const allowed: MovementOutcome[] = [
    'workout',
    'planned_rest',
    'agreed_alternative',
    'discomfort_pause',
    'not_completed',
    'not_recorded',
  ];
  if (typeof value === 'string' && (allowed as string[]).includes(value)) {
    return value as MovementOutcome;
  }
  throw new ValidationError('Invalid movement outcome.');
}

export function validateMotivationRating(value: unknown): 1 | 2 | 3 | 4 | 5 | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const num = typeof value === 'number' ? value : Number(value);
  if (Number.isInteger(num) && num >= 1 && num <= 5) {
    return num as 1 | 2 | 3 | 4 | 5;
  }
  throw new ValidationError('Motivation rating must be an integer from 1 to 5, or left blank.');
}

export function validateHelpfulnessRating(value: unknown): HelpfulnessRating {
  if (value === null || value === undefined) {
    return null;
  }
  if (value === 'helpful' || value === 'not_helpful') {
    return value;
  }
  throw new ValidationError('Invalid helpfulness rating.');
}

export function validateUploadedMealPhoto(file: Express.Multer.File | undefined, maxBytes: number): void {
  if (!file) {
    return;
  }
  const lowerName = (file.originalname || '').toLowerCase();
  const mime = (file.mimetype || '').toLowerCase();

  if (
    mime === 'image/heic' ||
    mime === 'image/heif' ||
    lowerName.endsWith('.heic') ||
    lowerName.endsWith('.heif')
  ) {
    throw new ValidationError(
      'HEIC/HEIF photos cannot be uploaded directly. On macOS, open the photo in Preview -> File -> Export... and save as JPEG or PNG. On iPhone, share or export as JPEG ("Most Compatible") first.'
    );
  }

  if (mime !== 'image/jpeg' && mime !== 'image/png') {
    throw new ValidationError(
      `Unsupported file format (${file.mimetype || 'unknown'}). Please upload one JPEG (.jpg/.jpeg) or PNG (.png) photo.`
    );
  }

  if (file.size > maxBytes) {
    const mb = (maxBytes / (1024 * 1024)).toFixed(0);
    throw new ValidationError(`Photo exceeds the ${mb} MB upload limit. Please use a smaller JPEG or PNG.`);
  }
}

export function buildPainGateGuidance(painStatus: Exclude<PainStatus, 'none'>, painNote: string): StructuredGuidance {
  const detail = painNote
    ? `You noted: "${painNote}".`
    : 'You reported new/worsening pain or uncertainty about discomfort.';

  return {
    clarificationQuestions: [],
    fitsGoal: [
      'Pausing and checking in before continuing keeps your routine sustainable and avoids pushing through warning signs.',
    ],
    uncertainties: [
      detail,
      painStatus === 'new_or_worsening_pain'
        ? 'Automated exercise technique advice is suppressed when new or worsening pain is flagged.'
        : 'Automated exercise technique advice is suppressed when you are unsure whether discomfort is safe.',
      'KeepGoing cannot assess injury cause, posture safety, or medical suitability.',
    ],
    suggestedNextAction:
      'Pause the irritating movement, write down when and where the discomfort occurred, and check in with your trainer, physiotherapist, or healthcare professional before resuming.',
    requiresProfessionalFollowUp: true,
    painSafetyTriggered: true,
  };
}

function sanitizeStringArray(input: unknown, maxItems: number, maxItemChars = 280): string[] {
  if (!Array.isArray(input)) {
    return [];
  }
  return input
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().slice(0, maxItemChars))
    .filter((item) => item.length > 0)
    .slice(0, maxItems);
}

export function validateStructuredGuidance(raw: unknown): StructuredGuidance {
  if (!raw || typeof raw !== 'object') {
    throw new ValidationError('Provider returned invalid structured guidance.', 502);
  }
  const obj = raw as Record<string, unknown>;
  const suggestedNextAction =
    typeof obj.suggestedNextAction === 'string' ? obj.suggestedNextAction.trim().slice(0, 320) : '';

  if (!suggestedNextAction) {
    throw new ValidationError('Structured guidance is missing a next action.', 502);
  }

  const fitsGoal = sanitizeStringArray(obj.fitsGoal, 5);
  const uncertainties = sanitizeStringArray(obj.uncertainties, 5);

  if (fitsGoal.length === 0) {
    fitsGoal.push('Review aligned with your stated general-wellness goal.');
  }
  if (uncertainties.length === 0) {
    uncertainties.push('Portion details, preparation, and individual clinical factors remain unverified.');
  }

  return {
    observedFoods: obj.observedFoods !== undefined ? sanitizeStringArray(obj.observedFoods, 10, 120) : undefined,
    clarificationQuestions: sanitizeStringArray(obj.clarificationQuestions, 2, 200),
    fitsGoal,
    uncertainties,
    suggestedNextAction,
    requiresProfessionalFollowUp: Boolean(obj.requiresProfessionalFollowUp),
    painSafetyTriggered: Boolean(obj.painSafetyTriggered),
  };
}

export function validateActionCategory(value: unknown): ActionCategory {
  if (value === 'meal' || value === 'movement') {
    return value;
  }
  throw new ValidationError('Invalid action category. Must be "meal" or "movement".');
}

export function validateDailyInsight(raw: unknown): DailyInsightContent {
  if (!raw || typeof raw !== 'object') {
    throw new ValidationError('Provider returned invalid daily insight payload.', 502);
  }
  const obj = raw as Record<string, unknown>;
  const headline =
    typeof obj.headline === 'string' ? obj.headline.trim().slice(0, 120) : '';
  const summary =
    typeof obj.summary === 'string' ? obj.summary.trim().slice(0, 420) : '';
  const suggestedAction =
    typeof obj.suggestedAction === 'string' ? obj.suggestedAction.trim().slice(0, 240) : '';
  const actionCategory: ActionCategory =
    obj.actionCategory === 'movement' ? 'movement' : 'meal';
  const observations = sanitizeStringArray(obj.observations, 3, 220);

  if (!headline || !summary || !suggestedAction) {
    throw new ValidationError('Daily insight payload is missing required fields.', 502);
  }

  return {
    headline,
    summary,
    observations:
      observations.length > 0
        ? observations
        : ['Grounded in your saved goal and recent KeepGoing activity.'],
    suggestedAction,
    actionCategory,
  };
}

export function validateProgressReflection(raw: unknown): ProgressReflectionContent {
  if (!raw || typeof raw !== 'object') {
    throw new ValidationError('Provider returned invalid progress reflection payload.', 502);
  }
  const obj = raw as Record<string, unknown>;
  const headline = typeof obj.headline === 'string' ? obj.headline.trim().slice(0, 120) : '';
  const summary = typeof obj.summary === 'string' ? obj.summary.trim().slice(0, 420) : '';
  const suggestedAdjustment =
    typeof obj.suggestedAdjustment === 'string'
      ? obj.suggestedAdjustment.trim().slice(0, 240)
      : '';
  const actionCategory: ActionCategory = obj.actionCategory === 'movement' ? 'movement' : 'meal';
  const patterns = sanitizeStringArray(obj.patterns, 3, 220);

  if (!headline || !summary || !suggestedAdjustment) {
    throw new ValidationError('Progress reflection payload is missing required fields.', 502);
  }

  return {
    headline,
    summary,
    patterns:
      patterns.length > 0
        ? patterns
        : ['Based on your saved check-ins, actions, and meal reviews in this date range.'],
    suggestedAdjustment,
    actionCategory,
  };
}

const VALID_PLAN_FIELDS = new Set<PlanSuggestionField>([
  'goalText',
  'trainerInstructions',
  'exerciseRoutine',
  'trainerCues',
]);

export function validatePlanAlignment(raw: unknown): PlanAlignmentContent {
  if (!raw || typeof raw !== 'object') {
    throw new ValidationError('Provider returned invalid plan alignment payload.', 502);
  }
  const obj = raw as Record<string, unknown>;
  const headline = typeof obj.headline === 'string' ? obj.headline.trim().slice(0, 120) : '';
  const summary = typeof obj.summary === 'string' ? obj.summary.trim().slice(0, 420) : '';
  const practicalTip =
    typeof obj.practicalTip === 'string' ? obj.practicalTip.trim().slice(0, 360) : '';
  const alignmentNotes = sanitizeStringArray(obj.alignmentNotes, 3, 220);
  const conflicts = sanitizeStringArray(obj.conflicts, 3, 220);
  const clarifyingQuestions = sanitizeStringArray(obj.clarifyingQuestions, 2, 180);

  const suggestedChanges: PlanSuggestedChange[] = [];
  if (Array.isArray(obj.suggestedChanges)) {
    for (const item of obj.suggestedChanges.slice(0, 3)) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const rawField = typeof rec.field === 'string' ? rec.field.trim() : '';
      const proposedValue =
        typeof rec.proposedValue === 'string' ? rec.proposedValue.trim().slice(0, 400) : '';
      const reason = typeof rec.reason === 'string' ? rec.reason.trim().slice(0, 220) : '';
      if (VALID_PLAN_FIELDS.has(rawField as PlanSuggestionField) && proposedValue) {
        suggestedChanges.push({
          field: rawField as PlanSuggestionField,
          proposedValue,
          reason: reason || 'Aligned with your saved 14-day progress and recovery rhythm.',
        });
      }
    }
  }

  if (!headline || !summary || !practicalTip) {
    throw new ValidationError('Plan alignment payload is missing required fields.', 502);
  }

  return {
    headline,
    summary,
    alignmentNotes:
      alignmentNotes.length > 0
        ? alignmentNotes
        : ['Reviewed against your recent check-in rhythm without inventing clinical progressions.'],
    practicalTip,
    conflicts,
    clarifyingQuestions,
    suggestedChanges,
  };
}

const VALID_EVIDENCE_CATEGORIES = new Set<EvidenceCategory>([
  'goal',
  'nutrition',
  'activity',
  'habit',
  'checkin',
]);

export function validateAssistantAnswer(raw: unknown): AssistantAnswerContent {
  if (!raw || typeof raw !== 'object') {
    throw new ValidationError('Provider returned invalid assistant response payload.', 502);
  }
  const obj = raw as Record<string, unknown>;
  const headline = typeof obj.headline === 'string' ? obj.headline.trim().slice(0, 120) : '';
  const answer = typeof obj.answer === 'string' ? obj.answer.trim().slice(0, 900) : '';

  if (!headline || !answer) {
    throw new ValidationError('Assistant response is missing headline or answer.', 502);
  }

  const recordedFacts: AssistantRecordedFact[] = [];
  if (Array.isArray(obj.recordedFacts)) {
    for (const item of obj.recordedFacts.slice(0, 5)) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const date = typeof rec.date === 'string' ? rec.date.trim().slice(0, 24) : '';
      const detail = typeof rec.detail === 'string' ? rec.detail.trim().slice(0, 220) : '';
      const rawCat = typeof rec.category === 'string' ? rec.category.trim() : 'habit';
      const category: EvidenceCategory = VALID_EVIDENCE_CATEGORIES.has(rawCat as EvidenceCategory)
        ? (rawCat as EvidenceCategory)
        : 'habit';
      if (detail) {
        recordedFacts.push({ date: date || 'Saved', category, detail });
      }
    }
  }

  const recommendations: AssistantRecommendation[] = [];
  if (Array.isArray(obj.recommendations)) {
    for (const item of obj.recommendations.slice(0, 3)) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const text = typeof rec.text === 'string' ? rec.text.trim().slice(0, 220) : '';
      const rationale = typeof rec.rationale === 'string' ? rec.rationale.trim().slice(0, 200) : '';
      const category: ActionCategory = rec.category === 'movement' ? 'movement' : 'meal';
      if (text) {
        recommendations.push({
          text,
          category,
          rationale: rationale || 'Aligned with your active KeepGoing plan.',
        });
      }
    }
  }

  const goingWell = sanitizeStringArray(obj.goingWell, 3, 220);
  const couldImprove = sanitizeStringArray(obj.couldImprove, 3, 220);
  const followUpQuestions = sanitizeStringArray(obj.followUpQuestions, 3, 140);
  const safetyNotice =
    typeof obj.safetyNotice === 'string' && obj.safetyNotice.trim().length > 0
      ? obj.safetyNotice.trim().slice(0, 260)
      : null;

  return {
    headline,
    answer,
    recordedFacts,
    goingWell,
    couldImprove,
    recommendations,
    followUpQuestions,
    safetyNotice,
  };
}
