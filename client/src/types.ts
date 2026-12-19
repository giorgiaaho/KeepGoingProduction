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
export type PainStatus = 'none' | 'new_or_worsening_pain' | 'uncertain';

export type WeekdayKey = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';
export type DaySlotType = 'workout' | 'light' | 'rest' | 'flexible';
export type WeeklySchedule = Record<WeekdayKey, DaySlotType>;

export interface GoalPlanVersion {
  id: string;
  versionNumber: number;
  createdAt: string;
  localDate: string;
  goalText: string;
  trainerInstructions: string;
  exerciseRoutine: string;
  trainerCues: string;
  weeklySchedule?: WeeklySchedule;
  isExample: boolean;
}

export interface CoachSettings {
  defaultTone: CoachDefaultTone;
  dailyOverride: {
    choice: Exclude<CoachDailyOverrideChoice, 'use_default'>;
    localDate: string;
  } | null;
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

export interface DemoScenarioSummary {
  id: string;
  label: string;
  mealDescription: string;
  defaultConfirmedFoods: string[];
}

export interface HealthStatus {
  ok: boolean;
  mode: 'demo_only' | 'live_optional_available';
  activeAiProvider?: 'deepseek' | 'gemini' | 'demo';
  liveDeepSeekEnabled?: boolean;
  deepSeekApiKeyConfigured?: boolean;
  deepSeekModel?: string | null;
  liveGeminiEnabled: boolean;
  geminiApiKeyConfigured: boolean;
  geminiModel: string | null;
  localTimeZone: string;
  localDate: string;
  maxUploadBytes: number;
  dataFile: string;
}

export interface AppStateResponse {
  schemaVersion: number;
  goalVersions: GoalPlanVersion[];
  coachSettings: CoachSettings;
  reviews: SavedReview[];
  actions: NextActionRecord[];
  checkIns: CheckInRecord[];
  localDate: string;
  currentGoal: GoalPlanVersion;
  effectiveTone: EffectiveTone;
  toneOverrideUsed: CoachDailyOverrideChoice;
  overrideActive: boolean;
  demoScenarios: DemoScenarioSummary[];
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

export interface DailyInsightResponse {
  headline: string;
  summary: string;
  observations: string[];
  suggestedAction: string;
  actionCategory: ActionCategory;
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

export interface ProgressReflectionResponse {
  rangeDays: 7 | 14 | 30;
  headline: string;
  summary: string;
  patterns: string[];
  suggestedAdjustment: string;
  actionCategory: ActionCategory;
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

export type PlanSuggestionField =
  | 'goalText'
  | 'trainerInstructions'
  | 'exerciseRoutine'
  | 'trainerCues';

export interface PlanSuggestedChange {
  field: PlanSuggestionField;
  proposedValue: string;
  reason: string;
}

export interface PlanAlignmentResponse {
  headline: string;
  summary: string;
  alignmentNotes: string[];
  practicalTip: string;
  conflicts?: string[];
  clarifyingQuestions?: string[];
  suggestedChanges?: PlanSuggestedChange[];
  source: FeedbackSource;
  model: string | null;
  localDate: string;
  generatedAt: string;
  contextHighlights: string[];
  fallbackUsed: boolean;
  aiError?: string;
  aiErrorStatus?: number;
}

export type EvidenceCategory = 'goal' | 'nutrition' | 'activity' | 'habit' | 'checkin';

export interface AssistantRecordedFact {
  date: string;
  category: EvidenceCategory;
  detail: string;
}

export interface AssistantRecommendation {
  text: string;
  category: ActionCategory;
  rationale: string;
}

export interface AssistantAskResponse {
  question: string;
  headline: string;
  answer: string;
  recordedFacts: AssistantRecordedFact[];
  goingWell: string[];
  couldImprove: string[];
  recommendations: AssistantRecommendation[];
  followUpQuestions: string[];
  safetyNotice: string | null;
  source: FeedbackSource;
  model: string | null;
  localDate: string;
  effectiveTone: EffectiveTone;
  generatedAt: string;
  contextHighlights: string[];
  safetyTriggered: boolean;
  fallbackUsed: boolean;
  aiError?: string;
  aiErrorStatus?: number;
}
