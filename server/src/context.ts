import type {
  AssistantAnswerContent,
  AssistantRecordedFact,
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
  const conflicts: string[] = [];
  const clarifyingQuestions: string[] = [];
  const suggestedChanges: NonNullable<PlanAlignmentContent['suggestedChanges']> = [];

  const routineLower = draft.exerciseRoutine.toLowerCase();
  const hasRestDay = /(rest|recovery|off\b|break|light|walk|mobility)/.test(routineLower);
  const soundsDailyHard = /(every day|7 days|daily).*(hard|heavy|intense|hiit|max)/.test(routineLower);

  if (soundsDailyHard) {
    conflicts.push(
      'Your routine mentions daily intense sessions without clear recovery days — stacking hard efforts back-to-back can raise fatigue.'
    );
  }
  if (draft.exerciseRoutine.trim() && !hasRestDay) {
    conflicts.push(
      'No explicit rest or light recovery day is listed in your weekly movement routine.'
    );
    suggestedChanges.push({
      field: 'exerciseRoutine',
      proposedValue: `${draft.exerciseRoutine.trim()}; include at least 2 planned rest or gentle mobility days each week`,
      reason: 'Makes planned recovery visible alongside workouts so rest days count as success.',
    });
  }

  if (!draft.trainerCues.trim()) {
    notes.push('Adding 1–2 stop signals or effort cues from your trainer makes movement reviews much clearer.');
    clarifyingQuestions.push(
      'What effort cue or stop signal helps you know when to pause or dial back a session?'
    );
    suggestedChanges.push({
      field: 'trainerCues',
      proposedValue: 'Keep breathing steady and pause immediately if any new or worsening joint pain appears.',
      reason: 'Gives you a clear, safe stop-signal before every session.',
    });
  } else {
    notes.push('Your trainer cues are captured alongside your routine for quick pre-session reminders.');
  }

  if (!draft.exerciseRoutine.trim()) {
    notes.push('Adding a simple weekly movement schedule (including rest days) helps connect check-ins to your goal.');
    clarifyingQuestions.push(
      'Which 2–3 days each week feel most realistic for movement, and which days should stay planned rest?'
    );
  } else {
    notes.push(`Recent 14-day rhythm shows ${context.workouts} workouts and ${context.plannedRestOrAlternative} planned rest days.`);
  }

  if (context.discomfortPauses > 0) {
    conflicts.push(
      `You logged ${context.discomfortPauses} discomfort pause in the last 14 days — confirm irritating movements are modified or cleared by a professional.`
    );
  }

  return {
    headline: 'Keep your plan realistic and easy to follow',
    summary: `Your draft goal ("${draft.goalText}") works best when paired with simple, repeatable weekly anchor habits and explicit rest days.`,
    alignmentNotes: notes.slice(0, 3),
    practicalTip:
      !draft.trainerCues.trim()
        ? 'Add one clear stop signal (for example, pausing any movement if sharp joint pain appears).'
        : 'Confirm your planned rest days in your exercise routine so recovery stays visible alongside workouts.',
    conflicts,
    clarifyingQuestions: clarifyingQuestions.slice(0, 2),
    suggestedChanges: suggestedChanges.slice(0, 2),
  };
}

export interface AssistantContextPacket {
  localDate: string;
  activeGoal: {
    versionNumber: number;
    savedDate: string;
    goalText: string;
    trainerInstructions: string;
    exerciseRoutine: string;
    trainerCues: string;
    isExample: boolean;
  };
  previousGoals: Array<{
    versionNumber: number;
    savedDate: string;
    goalText: string;
  }>;
  last7Days: {
    startDate: string;
    activeDays: number;
    checkInsCount: number;
    workouts: number;
    plannedRestOrAlternative: number;
    discomfortPauses: number;
    mealReviews: number;
    exerciseReviews: number;
    actionsCompleted: number;
    actionsSkipped: number;
    actionsPending: number;
    averageMotivation: number | null;
  };
  last30Days: {
    startDate: string;
    activeDays: number;
    checkInsCount: number;
    workouts: number;
    plannedRestOrAlternative: number;
    discomfortPauses: number;
    mealReviews: number;
    exerciseReviews: number;
    actionsCompleted: number;
    actionsSkipped: number;
    actionsPending: number;
    averageMotivation: number | null;
  };
  datedRecords: {
    recentMeals: Array<{ date: string; summary: string; observedFoods: string[] }>;
    recentExerciseReviews: Array<{ date: string; summary: string; painSafetyTriggered: boolean }>;
    recentActions: Array<{
      date: string;
      category: 'meal' | 'movement';
      outcome: 'done' | 'not_today' | 'not_recorded';
      text: string;
    }>;
    recentCheckIns: Array<{
      date: string;
      movementOutcome: MovementOutcome;
      motivationRating: 1 | 2 | 3 | 4 | 5 | null;
      eveningNote: string;
    }>;
  };
  highlights: string[];
}

export function buildAssistantContextPacket(
  store: KeepGoingStore,
  localDate: string
): AssistantContextPacket {
  const currentGoal = store.goalVersions[store.goalVersions.length - 1];
  const previousGoals = store.goalVersions
    .slice(0, -1)
    .slice(-3)
    .map((g) => ({
      versionNumber: g.versionNumber,
      savedDate: g.localDate,
      goalText: g.goalText,
    }));

  const realReviews = store.reviews.filter((r) => !r.isDemoSample);
  const realActions = store.actions.filter((a) => !a.isDemoSample);
  const realCheckIns = store.checkIns.filter((c) => !c.isDemoSample);

  function summarizeWindow(days: number) {
    const startDate = shiftDateString(localDate, -(days - 1));
    const inWin = (d: string) => d >= startDate && d <= localDate;
    const revs = realReviews.filter((r) => inWin(r.localDate));
    const acts = realActions.filter((a) => inWin(a.localDate));
    const cis = realCheckIns.filter((c) => inWin(c.localDate));

    const activeSet = new Set<string>();
    for (const r of revs) activeSet.add(r.localDate);
    for (const a of acts) activeSet.add(a.localDate);
    for (const c of cis) activeSet.add(c.localDate);

    const rated = cis
      .map((c) => c.motivationRating)
      .filter((v): v is 1 | 2 | 3 | 4 | 5 => v !== null);
    const averageMotivation =
      rated.length > 0
        ? Number((rated.reduce((s, n) => s + n, 0) / rated.length).toFixed(1))
        : null;

    return {
      startDate,
      activeDays: activeSet.size,
      checkInsCount: cis.length,
      workouts: cis.filter((c) => c.movementOutcome === 'workout').length,
      plannedRestOrAlternative: cis.filter(
        (c) => c.movementOutcome === 'planned_rest' || c.movementOutcome === 'agreed_alternative'
      ).length,
      discomfortPauses: cis.filter((c) => c.movementOutcome === 'discomfort_pause').length,
      mealReviews: revs.filter((r) => r.reviewType === 'meal').length,
      exerciseReviews: revs.filter((r) => r.reviewType === 'exercise_plan').length,
      actionsCompleted: acts.filter((a) => a.outcome === 'done').length,
      actionsSkipped: acts.filter((a) => a.outcome === 'not_today').length,
      actionsPending: acts.filter((a) => a.outcome === 'not_recorded').length,
      averageMotivation,
    };
  }

  const last7Days = summarizeWindow(7);
  const last30Days = summarizeWindow(30);
  const start30 = last30Days.startDate;
  const in30 = (d: string) => d >= start30 && d <= localDate;

  const recentMeals = realReviews
    .filter((r) => r.reviewType === 'meal' && in30(r.localDate))
    .slice(-8)
    .map((r) => ({
      date: r.localDate,
      summary: r.inputSummary.slice(0, 180),
      observedFoods: (r.guidance.observedFoods ?? []).slice(0, 5),
    }));

  const recentExerciseReviews = realReviews
    .filter((r) => r.reviewType === 'exercise_plan' && in30(r.localDate))
    .slice(-5)
    .map((r) => ({
      date: r.localDate,
      summary: r.inputSummary.slice(0, 180),
      painSafetyTriggered: r.guidance.painSafetyTriggered,
    }));

  const recentActions = realActions
    .filter((a) => in30(a.localDate))
    .slice(-12)
    .map((a) => ({
      date: a.localDate,
      category: a.category,
      outcome: a.outcome,
      text: a.text.slice(0, 160),
    }));

  const recentCheckIns = realCheckIns
    .filter((c) => in30(c.localDate))
    .slice(-10)
    .map((c) => ({
      date: c.localDate,
      movementOutcome: c.movementOutcome,
      motivationRating: c.motivationRating,
      eveningNote: c.eveningNote.slice(0, 180),
    }));

  const highlights = [
    `Goal v${currentGoal.versionNumber}`,
    `${last30Days.mealReviews} meal reviews (30d)`,
    `${last30Days.checkInsCount} check-ins (30d)`,
    `${last30Days.actionsCompleted} actions done (30d)`,
  ];

  return {
    localDate,
    activeGoal: {
      versionNumber: currentGoal.versionNumber,
      savedDate: currentGoal.localDate,
      goalText: currentGoal.goalText,
      trainerInstructions: currentGoal.trainerInstructions,
      exerciseRoutine: currentGoal.exerciseRoutine,
      trainerCues: currentGoal.trainerCues,
      isExample: currentGoal.isExample,
    },
    previousGoals,
    last7Days,
    last30Days,
    datedRecords: {
      recentMeals,
      recentExerciseReviews,
      recentActions,
      recentCheckIns,
    },
    highlights,
  };
}

export function detectHealthSafetyTrigger(question: string): {
  triggered: boolean;
  reason: 'medical_diagnosis' | 'acute_pain_or_injury' | null;
} {
  const q = question.toLowerCase();
  const medicalPattern =
    /\b(diagnos(e|is)|prescrib(e|ing)|medication|dosage|chest pain|shortness of breath|faint(ing|ed)|dizz(y|iness)|diabetes|blood pressure|eating disorder|starv(e|ing)|laxative|purge)\b/;
  if (medicalPattern.test(q)) {
    return { triggered: true, reason: 'medical_diagnosis' };
  }

  const painPattern =
    /\b(sharp pain|worsening pain|new pain|torn|sprain|fracture|swollen joint|numbness|tingling|radiating pain|should i push through pain|work out with pain|train through pain)\b/;
  if (painPattern.test(q)) {
    return { triggered: true, reason: 'acute_pain_or_injury' };
  }

  return { triggered: false, reason: null };
}

export function buildSafetyAssistantAnswer(
  context: AssistantContextPacket,
  reason: 'medical_diagnosis' | 'acute_pain_or_injury'
): AssistantAnswerContent {
  const facts: AssistantRecordedFact[] = [
    {
      date: context.activeGoal.savedDate,
      category: 'goal',
      detail: `Active Plan v${context.activeGoal.versionNumber}: ${context.activeGoal.goalText}`,
    },
  ];
  if (context.last30Days.discomfortPauses > 0) {
    facts.push({
      date: context.localDate,
      category: 'checkin',
      detail: `${context.last30Days.discomfortPauses} discomfort-related pause recorded in the last 30 days.`,
    });
  }

  return {
    headline:
      reason === 'acute_pain_or_injury'
        ? 'Pause irritating movements and check with a professional'
        : 'KeepGoing cannot diagnose or give medical advice',
    answer:
      reason === 'acute_pain_or_injury'
        ? 'Because you mentioned pain or possible injury, I cannot suggest exercises, form tweaks, or pushing through discomfort. The safest next step is to stop any irritating movement, log a discomfort pause in your check-in, and consult a qualified clinician, physical therapist, or your trainer.'
        : 'KeepGoing is a general-wellness planning tool and cannot diagnose health conditions, evaluate clinical symptoms, or recommend medications or restrictive diets. Please speak with a qualified healthcare professional about medical symptoms or treatment decisions.',
    recordedFacts: facts,
    goingWell: ['Checking in before acting on symptoms or pain is a strong self-care habit.'],
    couldImprove: ['Share concrete symptom dates and triggers directly with a licensed clinician or trainer.'],
    recommendations: [
      {
        text: 'Note any pain triggers or questions to share with your doctor, physical therapist, or trainer.',
        category: 'movement',
        rationale: 'Keeps your recovery plan safely grounded in qualified professional guidance.',
      },
    ],
    followUpQuestions: [
      'What has been going well in my recent nutrition habits?',
      'Summarize my last 7 days of check-ins and planned rest days.',
    ],
    safetyNotice:
      'Health safety guardrail triggered: KeepGoing never diagnoses medical conditions, assesses injuries, or recommends exercising through pain.',
  };
}

export function buildLocalAssistantAnswer(
  question: string,
  context: AssistantContextPacket,
  tone: EffectiveTone
): AssistantAnswerContent {
  const { activeGoal, last7Days, datedRecords } = context;
  const facts: AssistantRecordedFact[] = [
    {
      date: activeGoal.savedDate,
      category: 'goal',
      detail: `Goal v${activeGoal.versionNumber}: ${activeGoal.goalText}`,
    },
  ];

  const latestCi = datedRecords.recentCheckIns[datedRecords.recentCheckIns.length - 1];
  if (latestCi) {
    facts.push({
      date: latestCi.date,
      category: 'checkin',
      detail: `Check-in: ${latestCi.movementOutcome.replace(/_/g, ' ')}${latestCi.motivationRating ? `, motivation ${latestCi.motivationRating}/5` : ''}`,
    });
  }
  const latestMeal = datedRecords.recentMeals[datedRecords.recentMeals.length - 1];
  if (latestMeal) {
    facts.push({
      date: latestMeal.date,
      category: 'nutrition',
      detail: `Meal logged: ${latestMeal.summary}`,
    });
  }
  const latestDone = [...datedRecords.recentActions].reverse().find((a) => a.outcome === 'done');
  if (latestDone) {
    facts.push({
      date: latestDone.date,
      category: 'habit',
      detail: `Completed action: ${latestDone.text}`,
    });
  }

  const goingWell: string[] = [];
  if (last7Days.actionsCompleted > 0) {
    goingWell.push(
      `You completed ${last7Days.actionsCompleted} saved action${last7Days.actionsCompleted === 1 ? '' : 's'} across the last 7 days.`
    );
  }
  if (last7Days.workouts > 0 || last7Days.plannedRestOrAlternative > 0) {
    goingWell.push(
      `Your 7-day log reflects ${last7Days.workouts} workout${last7Days.workouts === 1 ? '' : 's'} and ${last7Days.plannedRestOrAlternative} planned rest/alternative day${last7Days.plannedRestOrAlternative === 1 ? '' : 's'}.`
    );
  }
  if (goingWell.length === 0) {
    goingWell.push(`Your active plan (v${activeGoal.versionNumber}) gives you a clear starting focus.`);
  }

  const couldImprove: string[] = [];
  if (last7Days.actionsPending > 0) {
    couldImprove.push(
      `${last7Days.actionsPending} planned action${last7Days.actionsPending === 1 ? '' : 's'} from the last 7 days are still unrecorded — closing even one gives clearer feedback.`
    );
  }
  if (last7Days.checkInsCount < 3) {
    couldImprove.push(
      `Only ${last7Days.checkInsCount} check-in${last7Days.checkInsCount === 1 ? '' : 's'} recorded in the last 7 days; brief evening check-ins make patterns easier to spot.`
    );
  }
  if (couldImprove.length === 0) {
    couldImprove.push('Keep prioritizing sustainable, low-friction habits rather than chasing perfection.');
  }

  const tonePrefix =
    tone === 'tough_coach'
      ? 'Straight from your saved records:'
      : tone === 'supportive_bestie'
        ? 'Looking warmly at what you’ve actually saved:'
        : 'Based on your saved KeepGoing records:';

  return {
    headline: `Grounded summary for "${question.slice(0, 42)}${question.length > 42 ? '…' : ''}"`,
    answer: `${tonePrefix} over the last 7 days (${last7Days.startDate} to ${context.localDate}), you were active on ${last7Days.activeDays}/7 days with ${last7Days.checkInsCount} check-ins, ${last7Days.mealReviews} meal reviews, and ${last7Days.actionsCompleted} completed actions toward Goal v${activeGoal.versionNumber}.`,
    recordedFacts: facts.slice(0, 4),
    goingWell,
    couldImprove,
    recommendations: [
      {
        text:
          last7Days.mealReviews === 0
            ? 'Log one everyday meal in Nutrition to connect your food routine with your goal.'
            : 'Save one brief evening check-in tonight to keep your weekly pattern visible.',
        category: last7Days.mealReviews === 0 ? 'meal' : 'movement',
        rationale: 'Small, repeatable logs build reliable personal context without pressure.',
      },
    ],
    followUpQuestions: [
      'Generate a personalized weekly reflection with dates from my logs.',
      'What small habit would best support my active goal tomorrow?',
    ],
    safetyNotice: null,
  };
}
