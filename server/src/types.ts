export type CoachDefaultTone = 'balanced' | 'tough_coach' | 'supportive_bestie';
export type CoachDailyOverrideChoice =
  | 'use_default'
  | 'balanced'
  | 'tough_coach'
  | 'supportive_bestie'
  | 'give_push'
  | 'be_gentle';
export type EffectiveTone = 'balanced' | 'tough_coach' | 'supportive_bestie';

export type ReviewType = 'meal' | 'exercise_plan';
export type FeedbackSource = 'demo_template' | 'gemini' | 'deepseek';
export type ActionCategory = 'meal' | 'movement';
export type ActionOutcome = 'done' | 'not_today' | 'not_recorded';
export type MovementOutcome =
  | 'workout'
  | 'planned_rest'
  | 'agreed_alternative'
  | 'discomfort_pause'
  | 'not_completed'
  | 'not_recorded';

export type HelpfulnessRating = 'helpful' | 'not_helpful' | null;

export interface GoalPlanVersion {
  id: string;
  versionNumber: number;
  createdAt: string;
  localDate: string;
  goalText: string;
  trainerInstructions: string;
  exerciseRoutine: string;
  trainerCues: string;
  isExample: boolean;
}

export interface CoachDailyOverride {
  choice: Exclude<CoachDailyOverrideChoice, 'use_default'>;
  localDate: string;
}

export interface CoachSettings {
  defaultTone: CoachDefaultTone;
  dailyOverride: CoachDailyOverride | null;
}

export interface StructuredGuidance {
  observedFoods?: string[];
  clarificationQuestions: string[];
  fitsGoal: string[];
  uncertainties: string[];
  suggestedNextAction: string;
  requiresProfessionalFollowUp: boolean;
  painSafetyTriggered: boolean;
}

export interface GoalPlanSnapshot {
  versionId: string;
  versionNumber: number;
  goalText: string;
  trainerInstructions: string;
  isExample: boolean;
}

export interface SavedReview {
  id: string;
  createdAt: string;
  localDate: string;
  reviewType: ReviewType;
  inputSummary: string;
  photoProvided: boolean;
  photoNote?: string;
  source: FeedbackSource;
  model: string | null;
  goalPlanSnapshot: GoalPlanSnapshot;
  effectiveTone: EffectiveTone;
  toneOverrideUsed: CoachDailyOverrideChoice;
  coachIntro: string;
  guidance: StructuredGuidance;
  selectedActionId: string | null;
  helpfulnessRating: HelpfulnessRating;
  isDemoSample?: boolean;
}

export interface NextActionRecord {
  id: string;
  createdAt: string;
  localDate: string;
  category: ActionCategory;
  text: string;
  outcome: ActionOutcome;
  reviewId: string | null;
  source: FeedbackSource;
  goalPlanVersionId: string;
  isDemoSample?: boolean;
}

export interface CheckInRecord {
  id: string;
  createdAt: string;
  localDate: string;
  movementOutcome: MovementOutcome;
  motivationRating: 1 | 2 | 3 | 4 | 5 | null;
  motivationRecordedBeforeFeedback: boolean;
  eveningNote: string;
  eveningCoachMessage: string;
  effectiveTone: EffectiveTone;
  isDemoSample?: boolean;
}

export interface KeepGoingStore {
  schemaVersion: 1;
  goalVersions: GoalPlanVersion[];
  coachSettings: CoachSettings;
  reviews: SavedReview[];
  actions: NextActionRecord[];
  checkIns: CheckInRecord[];
}

export interface DraftGuidanceResponse {
  reviewType: ReviewType;
  source: FeedbackSource;
  model: string | null;
  localDate: string;
  effectiveTone: EffectiveTone;
  toneOverrideUsed: CoachDailyOverrideChoice;
  coachIntro: string;
  tonePreviews: Record<EffectiveTone, string>;
  goalPlanSnapshot: GoalPlanSnapshot;
  guidance: StructuredGuidance;
  inputSummary: string;
  photoProvided: boolean;
  photoNote?: string;
  contextHighlights?: string[];
}

export interface DailyInsightContent {
  headline: string;
  summary: string;
  observations: string[];
  suggestedAction: string;
  actionCategory: ActionCategory;
}

export interface DailyInsightResponse extends DailyInsightContent {
  source: FeedbackSource;
  model: string | null;
  localDate: string;
  effectiveTone: EffectiveTone;
  generatedAt: string;
  contextHighlights: string[];
  fallbackUsed: boolean;
  aiError?: string;
  aiErrorStatus?: number;
}

export interface ProgressReflectionContent {
  headline: string;
  summary: string;
  patterns: string[];
  suggestedAdjustment: string;
  actionCategory: ActionCategory;
}

export interface ProgressReflectionResponse extends ProgressReflectionContent {
  rangeDays: 7 | 14 | 30;
  source: FeedbackSource;
  model: string | null;
  localDate: string;
  effectiveTone: EffectiveTone;
  generatedAt: string;
  contextHighlights: string[];
  fallbackUsed: boolean;
  aiError?: string;
  aiErrorStatus?: number;
}

export interface PlanAlignmentContent {
  headline: string;
  summary: string;
  alignmentNotes: string[];
  practicalTip: string;
}

export interface PlanAlignmentResponse extends PlanAlignmentContent {
  source: FeedbackSource;
  model: string | null;
  localDate: string;
  generatedAt: string;
  contextHighlights: string[];
  fallbackUsed: boolean;
  aiError?: string;
  aiErrorStatus?: number;
}
