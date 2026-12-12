import type { FeedbackSource, GoalPlanSnapshot, StructuredGuidance } from '../types.js';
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
}

export interface ExerciseReviewInput {
  exerciseRoutine: string;
  trainerCues: string;
  scheduleNotes: string;
  painStatus: PainStatus;
  painNote: string;
  goalPlan: GoalPlanSnapshot;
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
