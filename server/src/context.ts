import type {
  DailyInsightContent,
  EffectiveTone,
  KeepGoingStore,
  MovementOutcome,
  PlanAlignmentContent,
  ProgressReflectionContent,
} from './types.js';

export interface UserContextSummary {
  localDate: string;
  goal: {
    versionNumber: number;
    goalText: string;
    trainerInstructions: string;
    exerciseRoutine: string;
    trainerCues: string;
    isExample: boolean;
  };
  today: {
    mealsLogged: Array<{
      summary: string;
      observedFoods: string[];
    }>;
    actionsDone: number;
    actionsTotal: number;
    openActionTexts: string[];
    checkIn: {
      movementOutcome: MovementOutcome;
      motivationRating: 1 | 2 | 3 | 4 | 5 | null;
      eveningNote: string;
    } | null;
  };
  last7Days: {
    startDate: string;
    activeDays: number;
    mealsCount: number;
    recentMealSummaries: string[];
    actionsDone: number;
    actionsLogged: number;
    workouts: number;
    plannedRestOrAlternative: number;
    discomfortPauses: number;
    motivationRatings: number[];
    latestEveningNote: string | null;
  };
  highlights: string[];
}

function shiftDateString(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function buildUserContextSummary(
  store: KeepGoingStore,
  localDate: string
): UserContextSummary {
  const currentGoal = store.goalVersions[store.goalVersions.length - 1];
  const startDate = shiftDateString(localDate, -6);
  const in7d = (d: string) => d >= startDate && d <= localDate;

  const realReviews = store.reviews.filter((r) => !r.isDemoSample);
  const realActions = store.actions.filter((a) => !a.isDemoSample);
  const realCheckIns = store.checkIns.filter((c) => !c.isDemoSample);

  const todayMeals = realReviews
    .filter((r) => r.localDate === localDate && r.reviewType === 'meal')
    .map((r) => ({
      summary: r.inputSummary,
      observedFoods: r.guidance.observedFoods ?? [],
    }));

  const todayActions = realActions.filter((a) => a.localDate === localDate);
  const todayActionsDone = todayActions.filter((a) => a.outcome === 'done').length;
  const openActionTexts = todayActions
    .filter((a) => a.outcome === 'not_recorded')
    .map((a) => a.text)
    .slice(0, 4);

  const todayCheckInRaw = realCheckIns.find((c) => c.localDate === localDate) ?? null;

  const reviews7d = realReviews.filter((r) => in7d(r.localDate));
  const mealReviews7d = reviews7d.filter((r) => r.reviewType === 'meal');
  const actions7d = realActions.filter((a) => in7d(a.localDate));
  const checkIns7d = realCheckIns.filter((c) => in7d(c.localDate));

  const activeDaySet = new Set<string>();
  for (const r of reviews7d) activeDaySet.add(r.localDate);
  for (const a of actions7d) activeDaySet.add(a.localDate);
  for (const c of checkIns7d) activeDaySet.add(c.localDate);

  const actionsLogged7d = actions7d.filter((a) => a.outcome !== 'not_recorded');
  const actionsDone7d = actionsLogged7d.filter((a) => a.outcome === 'done');

  const workouts = checkIns7d.filter((c) => c.movementOutcome === 'workout').length;
  const plannedRestOrAlternative = checkIns7d.filter(
    (c) => c.movementOutcome === 'planned_rest' || c.movementOutcome === 'agreed_alternative'
  ).length;
  const discomfortPauses = checkIns7d.filter(
    (c) => c.movementOutcome === 'discomfort_pause'
  ).length;

  const motivationRatings = checkIns7d
    .map((c) => c.motivationRating)
    .filter((v): v is 1 | 2 | 3 | 4 | 5 => v !== null);

  const latestNoteRecord = [...checkIns7d]
    .reverse()
    .find((c) => c.eveningNote.trim().length > 0);

  const highlights: string[] = [
    `Goal v${currentGoal.versionNumber}`,
    `${todayMeals.length} ${todayMeals.length === 1 ? 'meal' : 'meals'} today`,
    `${activeDaySet.size}/7 active days`,
  ];
  if (workouts > 0) {
    highlights.push(`${workouts} ${workouts === 1 ? 'workout' : 'workouts'} (7d)`);
  } else if (plannedRestOrAlternative > 0) {
    highlights.push(`${plannedRestOrAlternative} planned rest (7d)`);
  }
  if (discomfortPauses > 0) {
    highlights.push(`${discomfortPauses} discomfort pause (7d)`);
  }

  return {
    localDate,
    goal: {
      versionNumber: currentGoal.versionNumber,
      goalText: currentGoal.goalText,
      trainerInstructions: currentGoal.trainerInstructions,
      exerciseRoutine: currentGoal.exerciseRoutine,
      trainerCues: currentGoal.trainerCues,
      isExample: currentGoal.isExample,
    },
    today: {
      mealsLogged: todayMeals,
      actionsDone: todayActionsDone,
      actionsTotal: todayActions.length,
      openActionTexts,
      checkIn: todayCheckInRaw
        ? {
            movementOutcome: todayCheckInRaw.movementOutcome,
            motivationRating: todayCheckInRaw.motivationRating,
            eveningNote: todayCheckInRaw.eveningNote,
          }
        : null,
    },
    last7Days: {
      startDate,
      activeDays: activeDaySet.size,
      mealsCount: mealReviews7d.length,
      recentMealSummaries: mealReviews7d.slice(-5).map((r) => `${r.localDate}: ${r.inputSummary}`),
      actionsDone: actionsDone7d.length,
      actionsLogged: actionsLogged7d.length,
      workouts,
      plannedRestOrAlternative,
      discomfortPauses,
      motivationRatings,
      latestEveningNote: latestNoteRecord?.eveningNote.trim() ?? null,
    },
    highlights,
  };
}

export function buildLocalDailyInsight(
  context: UserContextSummary,
  tone: EffectiveTone
): DailyInsightContent {
  const { today, last7Days, goal } = context;

  const observations: string[] = [];
  if (today.mealsLogged.length > 0) {
    observations.push(
      `You have logged ${today.mealsLogged.length} ${today.mealsLogged.length === 1 ? 'meal' : 'meals'} today (${today.mealsLogged[today.mealsLogged.length - 1].summary}).`
    );
  } else {
    observations.push('No meals logged yet today—a quick one-line note is enough to start.');
  }

  if (last7Days.discomfortPauses > 0) {
    observations.push(
      `You recorded ${last7Days.discomfortPauses} discomfort-related pause in the last 7 days—keep honoring stop signals and trainer guidance.`
    );
  } else if (last7Days.workouts > 0 || last7Days.plannedRestOrAlternative > 0) {
    observations.push(
      `Over the last 7 days you logged ${last7Days.workouts} workouts and ${last7Days.plannedRestOrAlternative} planned rest or alternative days.`
    );
  } else {
    observations.push(
      `Active on ${last7Days.activeDays} of the last 7 days toward Goal v${goal.versionNumber}.`
    );
  }

  if (today.openActionTexts.length > 0) {
    const firstOpen = today.openActionTexts[0];
    return {
      headline:
        tone === 'tough_coach'
          ? 'Finish the step already on your list'
          : tone === 'supportive_bestie'
            ? 'One gentle step waiting for you'
            : 'Focus on your open action today',
      summary: `You already have ${today.openActionTexts.length} open ${today.openActionTexts.length === 1 ? 'action' : 'actions'} saved for today aligned with "${goal.goalText}".`,
      observations,
      suggestedAction: firstOpen,
      actionCategory: 'meal',
    };
  }

  if (last7Days.discomfortPauses > 0) {
    return {
      headline: 'Prioritize calm recovery and nourishment',
      summary:
        tone === 'tough_coach'
          ? 'Smart consistency respects recovery signals. Focus on balanced meals and check in with your trainer before resuming irritating movements.'
          : 'With a recent discomfort pause on your log, keep movement cautious and anchor today around one steady, nourishing meal.',
      observations,
      suggestedAction:
        'Plan one balanced meal with a protein source and vegetables while keeping movement gentle.',
      actionCategory: 'meal',
    };
  }

  if (today.mealsLogged.length === 0) {
    return {
      headline:
        tone === 'tough_coach'
          ? 'Lock in your next meal step'
          : tone === 'supportive_bestie'
            ? 'Start with one simple meal check-in'
            : 'Keep today low-effort and steady',
      summary: `Build momentum toward "${goal.goalText}" by logging your next meal in plain words—no calorie counting needed.`,
      observations,
      suggestedAction:
        'Log your next meal with one protein option and a fruit or vegetable you enjoy.',
      actionCategory: 'meal',
    };
  }

  return {
    headline:
      tone === 'tough_coach'
        ? 'Solid start—stay consistent through tonight'
        : tone === 'supportive_bestie'
          ? 'Nice momentum today—keep it easy'
          : 'Steady progress on today’s routine',
    summary: `You have already checked in today (${today.mealsLogged.length} ${today.mealsLogged.length === 1 ? 'meal' : 'meals'} logged). Close the loop with a quick movement or evening reflection when ready.`,
    observations,
    suggestedAction:
      'Review your weekly movement cues or save a 30-second evening check-in tonight.',
    actionCategory: 'movement',
  };
}

export interface RangeContextSummary {
  rangeDays: 7 | 14 | 30;
  startDate: string;
  endDate: string;
  goalText: string;
  goalVersionNumber: number;
  goalUpdatesInRange: number;
  activeDays: number;
  mealActionsDone: number;
  mealActionsLogged: number;
  mealActionsUnknown: number;
  movementActionsDone: number;
  movementActionsLogged: number;
  movementActionsUnknown: number;
  checkInsCount: number;
  workouts: number;
  plannedRestOrAlternative: number;
  discomfortPauses: number;
  notCompleted: number;
  helpfulReviews: number;
  notHelpfulReviews: number;
  motivationRatings: number[];
  recentEveningNotes: string[];
  highlights: string[];
}

export function buildRangeContextSummary(
  store: KeepGoingStore,
  endDate: string,
  rangeDays: 7 | 14 | 30
): RangeContextSummary {
  const startDate = shiftDateString(endDate, -(rangeDays - 1));
  const inRange = (d: string) => d >= startDate && d <= endDate;

  const currentGoal = store.goalVersions[store.goalVersions.length - 1];
  const goalUpdatesInRange = store.goalVersions.filter((g) => inRange(g.localDate)).length;
  const reviews = store.reviews.filter((r) => !r.isDemoSample && inRange(r.localDate));
  const actions = store.actions.filter((a) => !a.isDemoSample && inRange(a.localDate));
  const checkIns = store.checkIns.filter((c) => !c.isDemoSample && inRange(c.localDate));

  const activeDaySet = new Set<string>();
  for (const r of reviews) activeDaySet.add(r.localDate);
  for (const a of actions) activeDaySet.add(a.localDate);
  for (const c of checkIns) activeDaySet.add(c.localDate);

  const mealActions = actions.filter((a) => a.category === 'meal');
  const moveActions = actions.filter((a) => a.category === 'movement');

  const mealLogged = mealActions.filter((a) => a.outcome !== 'not_recorded');
  const moveLogged = moveActions.filter((a) => a.outcome !== 'not_recorded');

  const workouts = checkIns.filter((c) => c.movementOutcome === 'workout').length;
  const plannedRestOrAlternative = checkIns.filter(
    (c) => c.movementOutcome === 'planned_rest' || c.movementOutcome === 'agreed_alternative'
  ).length;
  const discomfortPauses = checkIns.filter(
    (c) => c.movementOutcome === 'discomfort_pause'
  ).length;
  const notCompleted = checkIns.filter((c) => c.movementOutcome === 'not_completed').length;

  const motivationRatings = checkIns
    .map((c) => c.motivationRating)
    .filter((v): v is 1 | 2 | 3 | 4 | 5 => v !== null);

  const recentEveningNotes = checkIns
    .filter((c) => c.eveningNote.trim().length > 0)
    .slice(-5)
    .map((c) => `${c.localDate}: ${c.eveningNote.trim()}`);

  const highlights = [
    `${rangeDays}-day window`,
    `${activeDaySet.size}/${rangeDays} active days`,
    `${checkIns.length} check-ins`,
    `${workouts} workouts`,
  ];

  return {
    rangeDays,
    startDate,
    endDate,
    goalText: currentGoal.goalText,
    goalVersionNumber: currentGoal.versionNumber,
    goalUpdatesInRange,
    activeDays: activeDaySet.size,
    mealActionsDone: mealLogged.filter((a) => a.outcome === 'done').length,
    mealActionsLogged: mealLogged.length,
    mealActionsUnknown: mealActions.filter((a) => a.outcome === 'not_recorded').length,
    movementActionsDone: moveLogged.filter((a) => a.outcome === 'done').length,
    movementActionsLogged: moveLogged.length,
    movementActionsUnknown: moveActions.filter((a) => a.outcome === 'not_recorded').length,
    checkInsCount: checkIns.length,
    workouts,
    plannedRestOrAlternative,
    discomfortPauses,
    notCompleted,
    helpfulReviews: reviews.filter((r) => r.helpfulnessRating === 'helpful').length,
    notHelpfulReviews: reviews.filter((r) => r.helpfulnessRating === 'not_helpful').length,
    motivationRatings,
    recentEveningNotes,
    highlights,
  };
}

export function buildLocalProgressReflection(
  summary: RangeContextSummary,
  tone: EffectiveTone
): ProgressReflectionContent {
  const patterns: string[] = [
    `Logged activity on ${summary.activeDays} of the last ${summary.rangeDays} days (${summary.checkInsCount} evening check-ins saved).`,
  ];

  if (summary.workouts > 0 || summary.plannedRestOrAlternative > 0) {
    patterns.push(
      `Recorded ${summary.workouts} workouts and ${summary.plannedRestOrAlternative} planned rest or alternative days.`
    );
  }
  if (summary.discomfortPauses > 0) {
    patterns.push(
      `Logged ${summary.discomfortPauses} discomfort-related pause—respecting stop signals protects long-term consistency.`
    );
  } else if (summary.mealActionsLogged > 0) {
    patterns.push(
      `Completed ${summary.mealActionsDone} of ${summary.mealActionsLogged} logged meal actions (${summary.mealActionsUnknown} left unrecorded).`
    );
  }

  return {
    headline:
      summary.activeDays === 0
        ? `Fresh ${summary.rangeDays}-day slate`
        : tone === 'tough_coach'
          ? `${summary.activeDays} active days—keep stacking steady reps`
          : tone === 'supportive_bestie'
            ? `Showing up on ${summary.activeDays} days counts`
            : `${summary.rangeDays}-day rhythm summary`,
    summary:
      summary.activeDays === 0
        ? `No personal entries are logged in this ${summary.rangeDays}-day window yet. Start with one small meal or evening check-in to build your baseline.`
        : `Across the last ${summary.rangeDays} days, your log shows honest check-ins toward "${summary.goalText}" with rest and unrecorded days kept separate from missed days.`,
    patterns,
    suggestedAdjustment:
      summary.discomfortPauses > 0
        ? 'Note any recurring discomfort triggers and check in with your trainer or clinician before adding load.'
        : summary.mealActionsLogged === 0
          ? 'Save one low-effort meal next action today and mark its outcome tonight.'
          : 'Pick one realistic meal or movement action for tomorrow and keep evening check-ins brief.',
    actionCategory: summary.discomfortPauses > 0 ? 'movement' : 'meal',
  };
}

export function buildLocalPlanAlignment(
  draft: {
    goalText: string;
    trainerInstructions: string;
    exerciseRoutine: string;
    trainerCues: string;
  },
  context: RangeContextSummary
): PlanAlignmentContent {
  const notes: string[] = [];
  if (!draft.trainerCues.trim()) {
    notes.push('Adding 1–2 stop signals or effort cues from your trainer makes movement reviews much clearer.');
  } else {
    notes.push('Your trainer cues are captured alongside your routine for quick pre-session reminders.');
  }
  if (!draft.exerciseRoutine.trim()) {
    notes.push('Adding a simple weekly movement schedule (including rest days) helps connect check-ins to your goal.');
  } else {
    notes.push(`Recent 14-day rhythm shows ${context.workouts} workouts and ${context.plannedRestOrAlternative} planned rest days.`);
  }
  if (context.discomfortPauses > 0) {
    notes.push(`You logged ${context.discomfortPauses} discomfort pause in the last 14 days—keep professional stop-signals prominent.`);
  }

  return {
    headline: 'Keep your plan realistic and easy to follow',
    summary: `Your draft goal ("${draft.goalText}") works best when paired with simple, repeatable weekly anchor habits and explicit rest days.`,
    alignmentNotes: notes.slice(0, 3),
    practicalTip:
      !draft.trainerCues.trim()
        ? 'Add one clear stop signal (for example, pausing any movement if sharp joint pain appears).'
        : 'Confirm your planned rest days in your exercise routine so recovery stays visible alongside workouts.',
  };
}
