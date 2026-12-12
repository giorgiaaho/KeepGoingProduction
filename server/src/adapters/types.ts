import type {
  DailyInsightContent,
  EffectiveTone,
  FeedbackSource,
  GoalPlanSnapshot,
  PlanAlignmentContent,
  ProgressReflectionContent,
  StructuredGuidance,
} from '../types.js';
import type { RangeContextSummary, UserContextSummary } from '../context.js';
import type { PainStatus } from '../validation.js';

export interface MealReviewInput {
  mealDescription: string;
  confirmedFoods: string[];
  mealTiming: 'already_eaten' | 'planned_meal';
  mealSlot?: string;
  demoScenarioId?: string;
  photoProvided: boolean;
  photoBuffer?: Buffer;
  photoMimeType?: 'image/jpeg' | 'image/png';
  goalPlan: GoalPlanSnapshot;
  userContext?: UserContextSummary;
}

export interface DailyInsightInput {
  context: UserContextSummary;
  effectiveTone: EffectiveTone;
}

export interface DailyInsightProviderOutput {
  source: FeedbackSource;
  model: string | null;
  insight: DailyInsightContent;
}

export interface ExerciseReviewInput {
  exerciseRoutine: string;
  trainerCues: string;
  scheduleNotes: string;
  painStatus: PainStatus;
  painNote: string;
  goalPlan: GoalPlanSnapshot;
  userContext?: UserContextSummary;
}

export interface ProgressReflectionInput {
  summary: RangeContextSummary;
  effectiveTone: EffectiveTone;
}

export interface PlanAlignmentInput {
  draftPlan: {
    goalText: string;
    trainerInstructions: string;
    exerciseRoutine: string;
    trainerCues: string;
  };
  recentContext: RangeContextSummary;
}

export interface ProgressReflectionProviderOutput {
  source: FeedbackSource;
  model: string | null;
  reflection: ProgressReflectionContent;
}

export interface PlanAlignmentProviderOutput {
  source: FeedbackSource;
  model: string | null;
  alignment: PlanAlignmentContent;
}

export interface ProviderOutput {
  source: FeedbackSource;
  model: string | null;
  guidance: StructuredGuidance;
}

export interface FeedbackProvider {
  reviewMeal(input: MealReviewInput): Promise<ProviderOutput>;
  reviewExercisePlan(input: ExerciseReviewInput): Promise<ProviderOutput>;
}
