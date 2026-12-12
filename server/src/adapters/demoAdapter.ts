import type { ExerciseReviewInput, FeedbackProvider, MealReviewInput, ProviderOutput } from './types.js';
import { buildPainGateGuidance } from '../validation.js';

export interface DemoMealScenario {
  id: string;
  label: string;
  mealDescription: string;
  defaultConfirmedFoods: string[];
  clarificationQuestions: string[];
  fitsGoal: string[];
  uncertainties: string[];
  suggestedNextAction: string;
}

export const DEMO_MEAL_SCENARIOS: DemoMealScenario[] = [
  {
    id: 'chicken_rice_bowl',
    label: 'Chicken rice bowl with greens (Demo scenario)',
    mealDescription: 'Grilled chicken thigh, white rice, steamed greens, and light sesame dressing.',
    defaultConfirmedFoods: ['Chicken', 'Rice', 'Steamed greens', 'Sesame dressing'],
    clarificationQuestions: [
      'Was this already eaten or is it planned for later today?',
      'Are there any extra sides or sauces you want included in the summary?',
    ],
    fitsGoal: [
      'Includes a clear protein source alongside carbohydrates and vegetables, which fits a steady routine for getting stronger.',
      'Simple whole-food structure keeps meal tracking low-effort.',
    ],
    uncertainties: [
      'Demo template feedback does not calculate calories, protein grams, or cooking oil.',
      'How satisfying this portion feels before or after training depends on your own appetite and trainer notes.',
    ],
    suggestedNextAction: 'Pair this meal with water and note your energy at your next movement session.',
  },
  {
    id: 'latte_pastry',
    label: 'Iced latte and pastry before work (Demo scenario)',
    mealDescription: 'Morning iced milk coffee and a plain croissant on a busy commute.',
    defaultConfirmedFoods: ['Milk coffee', 'Croissant'],
    clarificationQuestions: [
      'Did you pair this with anything else, or is your next meal planned soon?',
    ],
    fitsGoal: [
      'Provides quick morning energy on a busy day without skipping breakfast completely.',
    ],
    uncertainties: [
      'Demo template cannot measure exact nutrition or tell whether you feel hungry before lunch.',
      'Adding a planned protein/produce meal later may depend on your daytime schedule.',
    ],
    suggestedNextAction: 'Plan one balanced lunch with a protein option and vegetables to stay steady for your afternoon.',
  },
  {
    id: 'uncertain_takeout',
    label: 'Mixed takeout box — needs confirmation (Demo scenario)',
    mealDescription: 'Bento takeout box with mixed stir-fry, rice, and an unidentified side.',
    defaultConfirmedFoods: [],
    clarificationQuestions: [
      'Which main protein or legumes are in the stir-fry?',
      'Are there vegetables or extra sides you want to confirm before guidance?',
    ],
    fitsGoal: [
      'Confirming the main foods in plain words helps link a convenient takeout meal to your routine.',
    ],
    uncertainties: [
      'Food identity and preparation (sauces, sides, cooking method) are uncertain from a brief label.',
      'No exact calorie, macro, or weight estimates are inferred.',
    ],
    suggestedNextAction: 'Add one simple vegetable or fruit side to your next meal today to keep variety steady.',
  },
];

function extractSimpleFoodItems(text: string): string[] {
  return text
    .split(/[,;\n]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && part.length <= 60)
    .slice(0, 6);
}

export class DemoFeedbackAdapter implements FeedbackProvider {
  async reviewMeal(input: MealReviewInput): Promise<ProviderOutput> {
    const scenario = input.demoScenarioId
      ? DEMO_MEAL_SCENARIOS.find((s) => s.id === input.demoScenarioId)
      : undefined;

    const confirmed = input.confirmedFoods.map((s) => s.trim()).filter(Boolean);
    const parsedFromText = extractSimpleFoodItems(input.mealDescription);
    const foods =
      confirmed.length > 0
        ? confirmed
        : scenario?.defaultConfirmedFoods.length
          ? scenario.defaultConfirmedFoods
          : parsedFromText;

    const needsFoodConfirmation = confirmed.length === 0 && (input.photoProvided || foods.length <= 1);

    if (scenario) {
      return {
        source: 'demo_template',
        model: null,
        guidance: {
          observedFoods: foods,
          clarificationQuestions:
            confirmed.length > 0
              ? []
              : scenario.clarificationQuestions.slice(0, 2),
          fitsGoal: [
            ...scenario.fitsGoal,
            `Linked goal (v${input.goalPlan.versionNumber}): "${input.goalPlan.goalText}"`,
          ],
          uncertainties: [
            ...(input.photoProvided
              ? ['Photo analysis is not running in Demo mode; feedback uses the selected scenario and confirmed foods only.']
              : []),
            ...scenario.uncertainties,
          ],
          suggestedNextAction: scenario.suggestedNextAction,
          requiresProfessionalFollowUp: false,
          painSafetyTriggered: false,
        },
      };
    }

    const timingLabel =
      input.mealTiming === 'planned_meal' ? 'planned meal' : 'logged meal';
    const slotPrefix = input.mealSlot ? `${input.mealSlot} ` : '';

    const clarificationQuestions: string[] = [];
    if (input.photoProvided && confirmed.length === 0) {
      clarificationQuestions.push(
        'Photo analysis is not running in Demo mode; enter or confirm the main foods in this photo.'
      );
    } else if (needsFoodConfirmation) {
      clarificationQuestions.push(
        'Which main foods or protein/vegetable components are included here?'
      );
    }
    if (confirmed.length === 0 && !/sauce|oil|cooked|baked|fried|steamed|boiled/i.test(input.mealDescription)) {
      clarificationQuestions.push(
        'Is anything key missing (such as a side, drink, or preparation note)?'
      );
    }

    const contextNotes: string[] = [];
    if (input.userContext) {
      const priorMealsToday = input.userContext.today.mealsLogged.length;
      if (priorMealsToday > 0) {
        contextNotes.push(
          `Builds on ${priorMealsToday} earlier ${priorMealsToday === 1 ? 'meal' : 'meals'} logged today toward steady consistency.`
        );
      } else if (input.userContext.last7Days.workouts > 0) {
        contextNotes.push(
          `Supports recovery alongside your ${input.userContext.last7Days.workouts} recorded ${input.userContext.last7Days.workouts === 1 ? 'workout' : 'workouts'} in the past 7 days.`
        );
      }
    }

    return {
      source: 'demo_template',
      model: null,
      guidance: {
        observedFoods: foods,
        clarificationQuestions: clarificationQuestions.slice(0, 2),
        fitsGoal: [
          `This ${slotPrefix}${timingLabel} (${foods.length > 0 ? foods.join(', ') : 'brief entry'}) is saved as a low-effort check-in toward "${input.goalPlan.goalText}".`,
          ...contextNotes,
          input.goalPlan.trainerInstructions
            ? `Keep your saved trainer/professional note in mind: "${input.goalPlan.trainerInstructions}".`
            : 'Using short descriptions keeps logging sustainable between professional appointments.',
        ].slice(0, 3),
        uncertainties: [
          input.photoProvided
            ? 'Photo analysis is not running in Demo mode; uploaded image bytes were not inspected or saved.'
            : 'Demo template mode provides general planning structure only—it does not inspect hidden ingredients or estimate calories, protein grams, or portion weights.',
          'Personal nutrition targets or dietary restrictions require a qualified professional.',
        ],
        suggestedNextAction:
          input.mealTiming === 'planned_meal'
            ? 'Before preparing or ordering this meal, check that it includes a protein source and a fruit or vegetable you enjoy.'
            : 'Pick one simple win for your next meal today (such as adding water, vegetables, or a protein source).',
        requiresProfessionalFollowUp: false,
        painSafetyTriggered: false,
      },
    };
  }

  async reviewExercisePlan(input: ExerciseReviewInput): Promise<ProviderOutput> {
    if (input.painStatus !== 'none') {
      return {
        source: 'demo_template',
        model: null,
        guidance: buildPainGateGuidance(input.painStatus, input.painNote),
      };
    }

    const routine = input.exerciseRoutine.trim();
    const cues = input.trainerCues.trim();
    const schedule = input.scheduleNotes.trim();

    const fitsGoal: string[] = [
      `Planned routine summary: "${routine}"`,
      `Goal alignment (v${input.goalPlan.versionNumber}): aligns with "${input.goalPlan.goalText}" by organizing what you already intend to do.`,
    ];

    const uncertainties: string[] = [];
    const clarificationQuestions: string[] = [];

    if (!cues) {
      uncertainties.push('No existing trainer cues were provided, so KeepGoing will not invent exercise instructions.');
      clarificationQuestions.push('Do you have specific form cues, RPE limits, or rest-day rules from your trainer?');
    } else {
      fitsGoal.push(`Existing trainer cues recorded: "${cues}"`);
    }

    if (!schedule) {
      uncertainties.push('Weekly schedule or rest-day spacing is not specified yet.');
      clarificationQuestions.push('Which days are planned training days vs. planned rest days this week?');
    }

    const mentionsDailyHardTraining = /every\s*day|7\s*days|daily\s*(heavy|max|lift)/i.test(
      `${routine} ${schedule}`
    );
    if (mentionsDailyHardTraining) {
      uncertainties.push(
        'Potential schedule conflict: daily intensive sessions leave little explicit recovery time—confirm rest expectations with your trainer.'
      );
    }

    uncertainties.push(
      'Demo template review organizes existing plans only; it does not prescribe progression, corrective exercises, or medical clearance.'
    );

    const suggestedNextAction = !cues
      ? 'Ask your trainer or note down 1–2 existing cues (effort level or stop signals) in your Plan before your next session.'
      : !schedule
        ? 'Write down which 2–3 days this week are workout days and which are planned rest days.'
        : 'Pick your next scheduled session time and review your trainer cues right before starting.';

    return {
      source: 'demo_template',
      model: null,
      guidance: {
        clarificationQuestions: clarificationQuestions.slice(0, 2),
        fitsGoal,
        uncertainties,
        suggestedNextAction,
        requiresProfessionalFollowUp: false,
        painSafetyTriggered: false,
      },
    };
  }
}
