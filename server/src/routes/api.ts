import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import type { AppConfig } from '../config.js';
import type { JsonFileStore } from '../storage.js';
import { DEMO_MEAL_SCENARIOS, DemoFeedbackAdapter } from '../adapters/demoAdapter.js';
import { DeepSeekFeedbackAdapter } from '../adapters/deepseekAdapter.js';
import { GeminiFeedbackAdapter } from '../adapters/geminiAdapter.js';
import type {
  ActionCategory,
  AssistantAskResponse,
  CheckInRecord,
  DailyInsightResponse,
  DraftGuidanceResponse,
  FeedbackSource,
  GoalPlanSnapshot,
  GoalPlanVersion,
  NextActionRecord,
  PlanAlignmentResponse,
  ProgressReflectionResponse,
  ReviewType,
  SavedReview,
} from '../types.js';
import {
  buildAssistantContextPacket,
  buildLocalAssistantAnswer,
  buildLocalDailyInsight,
  buildLocalPlanAlignment,
  buildLocalProgressReflection,
  buildRangeContextSummary,
  buildSafetyAssistantAnswer,
  buildUserContextSummary,
  detectHealthSafetyTrigger,
} from '../context.js';
import {
  buildActionPreviews,
  buildCoachIntro,
  buildEveningCheckInMessage,
  getLocalDateString,
  resolveEffectiveTone,
} from '../tone.js';
import {
  ValidationError,
  cleanText,
  requireNonEmptyText,
  validateActionCategory,
  validateActionOutcome,
  validateDailyOverride,
  validateDefaultTone,
  validateGoalPayload,
  validateHelpfulnessRating,
  validateMotivationRating,
  validateMovementOutcome,
  validatePainStatus,
  validateStructuredGuidance,
  validateUploadedMealPhoto,
} from '../validation.js';

export function createApiRouter(config: AppConfig, store: JsonFileStore): express.Router {
  const router = express.Router();
  const demoAdapter = new DemoFeedbackAdapter();
  const deepSeekAdapter = config.liveDeepSeekEnabled
    ? new DeepSeekFeedbackAdapter(
        config.deepSeekApiKey,
        config.deepSeekModel,
        config.deepSeekBaseUrl,
        config.requestTimeoutMs
      )
    : null;
  const geminiAdapter = config.liveGeminiEnabled
    ? new GeminiFeedbackAdapter(config.geminiApiKey, config.geminiModel, config.requestTimeoutMs)
    : null;

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.maxUploadBytes + 1024 * 1024, // allow handler to emit clear 5 MB message
      files: 1,
    },
  });

  function resolveProvider(options: {
    requestedDeepSeek: boolean;
    requestedGemini: boolean;
  }): {
    provider: DemoFeedbackAdapter | DeepSeekFeedbackAdapter | GeminiFeedbackAdapter;
    error?: string;
  } {
    if (options.requestedDeepSeek) {
      if (config.liveDeepSeekEnabled && deepSeekAdapter) {
        return { provider: deepSeekAdapter };
      }
      return {
        provider: demoAdapter,
        error:
          'Live DeepSeek is disabled (no verified key/live setting configured on this server). Continuing in Demo mode.',
      };
    }
    if (options.requestedGemini) {
      if (config.liveGeminiEnabled && geminiAdapter) {
        return { provider: geminiAdapter };
      }
      return {
        provider: demoAdapter,
        error:
          'Live Gemini is disabled (no verified key/live setting configured on this server). Continuing in Demo mode.',
      };
    }
    return { provider: demoAdapter };
  }

  function currentSnapshot(goal: GoalPlanVersion): GoalPlanSnapshot {
    return {
      versionId: goal.id,
      versionNumber: goal.versionNumber,
      goalText: goal.goalText,
      trainerInstructions: goal.trainerInstructions,
      isExample: goal.isExample,
    };
  }

  router.get('/health', (_req, res) => {
    const anyLive = config.liveDeepSeekEnabled || config.liveGeminiEnabled;
    res.json({
      ok: true,
      mode: anyLive ? 'live_optional_available' : 'demo_only',
      activeAiProvider: config.liveDeepSeekEnabled
        ? 'deepseek'
        : config.liveGeminiEnabled
          ? 'gemini'
          : 'demo',
      liveDeepSeekEnabled: config.liveDeepSeekEnabled,
      deepSeekApiKeyConfigured: config.deepSeekApiKeyConfigured,
      deepSeekModel: config.liveDeepSeekEnabled ? config.deepSeekModel : null,
      liveGeminiEnabled: config.liveGeminiEnabled,
      geminiApiKeyConfigured: config.geminiApiKeyConfigured,
      geminiModel: config.liveGeminiEnabled ? config.geminiModel : null,
      localTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      localDate: getLocalDateString(),
      maxUploadBytes: config.maxUploadBytes,
      dataFile: config.dataFile,
    });
  });

  router.get('/state', async (req, res, next) => {
    try {
      const data = await store.read();
      const dateParam = typeof req.query.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.localDate)
        ? req.query.localDate
        : getLocalDateString();
      const currentGoal = data.goalVersions[data.goalVersions.length - 1];
      const toneState = resolveEffectiveTone(data.coachSettings, dateParam);

      res.json({
        ...data,
        localDate: dateParam,
        currentGoal,
        ...toneState,
        demoScenarios: DEMO_MEAL_SCENARIOS.map((s) => ({
          id: s.id,
          label: s.label,
          mealDescription: s.mealDescription,
          defaultConfirmedFoods: s.defaultConfirmedFoods,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/goal', async (req, res, next) => {
    try {
      const payload = validateGoalPayload(req.body ?? {});
      const now = new Date();
      const localDate = getLocalDateString(now);

      const updated = await store.update((current) => {
        const nextVersionNumber =
          (current.goalVersions[current.goalVersions.length - 1]?.versionNumber ?? 0) + 1;
        const nextGoal: GoalPlanVersion = {
          id: crypto.randomUUID(),
          versionNumber: nextVersionNumber,
          createdAt: now.toISOString(),
          localDate,
          ...payload,
          isExample: false,
        };
        current.goalVersions.push(nextGoal);
        return current;
      });

      res.status(201).json({
        currentGoal: updated.goalVersions[updated.goalVersions.length - 1],
        goalVersions: updated.goalVersions,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/coach-tone', async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const localDate =
        typeof body.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.localDate)
          ? body.localDate
          : getLocalDateString();

      const updated = await store.update((current) => {
        if (body.defaultTone !== undefined) {
          current.coachSettings.defaultTone = validateDefaultTone(body.defaultTone);
        }
        if (body.dailyOverride !== undefined) {
          const choice = validateDailyOverride(body.dailyOverride);
          current.coachSettings.dailyOverride =
            choice === 'use_default' ? null : { choice, localDate };
        }
        return current;
      });

      const toneState = resolveEffectiveTone(updated.coachSettings, localDate);
      res.json({
        coachSettings: updated.coachSettings,
        localDate,
        ...toneState,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/reviews/meal', upload.single('photo'), async (req, res, next) => {
    try {
      validateUploadedMealPhoto(req.file, config.maxUploadBytes);

      const body = (req.body ?? {}) as Record<string, unknown>;
      const mealDescription = cleanText(
        body.mealDescription ?? '',
        'Meal description',
        config.maxInputChars
      );
      const demoScenarioId = cleanText(body.demoScenarioId ?? '', 'Demo scenario', 80) || undefined;
      const mealTiming =
        body.mealTiming === 'planned_meal' ? 'planned_meal' : 'already_eaten';
      const allowedSlots = new Set(['breakfast', 'lunch', 'dinner', 'snacks', 'tea_time']);
      const rawSlot = cleanText(body.mealSlot ?? '', 'Meal slot', 30);
      const mealSlotLabels: Record<string, string> = {
        breakfast: 'Breakfast',
        lunch: 'Lunch',
        dinner: 'Dinner',
        snacks: 'Snacks',
        tea_time: 'Tea time',
      };
      const mealSlot = allowedSlots.has(rawSlot) ? mealSlotLabels[rawSlot] : undefined;

      let confirmedFoods: string[] = [];
      if (Array.isArray(body.confirmedFoods)) {
        confirmedFoods = body.confirmedFoods
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter(Boolean)
          .slice(0, 12);
      } else if (typeof body.confirmedFoods === 'string' && body.confirmedFoods.trim()) {
        confirmedFoods = body.confirmedFoods
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
          .slice(0, 12);
      }

      if (!mealDescription && !demoScenarioId && !req.file && confirmedFoods.length === 0) {
        throw new ValidationError(
          'Enter a brief meal description, choose a Demo scenario, or attach one JPEG/PNG photo.'
        );
      }

      const requestedDeepSeek =
        body.useLiveDeepSeek === true ||
        body.useLiveDeepSeek === 'true' ||
        body.useLiveAI === true ||
        body.useLiveAI === 'true';
      const requestedGemini =
        body.useLiveGemini === true || body.useLiveGemini === 'true';

      const storeState = await store.read();
      const currentGoal = storeState.goalVersions[storeState.goalVersions.length - 1];
      const snapshot = currentSnapshot(currentGoal);
      const localDate =
        typeof body.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.localDate)
          ? body.localDate
          : getLocalDateString();
      const toneState = resolveEffectiveTone(storeState.coachSettings, localDate);

      const resolved = resolveProvider({ requestedDeepSeek, requestedGemini });
      if (resolved.error) {
        throw new ValidationError(resolved.error, 400);
      }

      const provider = resolved.provider;
      const userContext = buildUserContextSummary(storeState, localDate);
      const output = await provider.reviewMeal({
        mealDescription,
        confirmedFoods,
        mealTiming,
        mealSlot,
        demoScenarioId,
        photoProvided: Boolean(req.file),
        photoBuffer: req.file?.buffer,
        photoMimeType: req.file?.mimetype as 'image/jpeg' | 'image/png' | undefined,
        goalPlan: snapshot,
        userContext,
      });

      const coachIntro = buildCoachIntro(toneState.effectiveTone, {
        painSafetyTriggered: false,
        reviewType: 'meal',
      });
      const tonePreviews = buildActionPreviews(output.guidance.suggestedNextAction, false);
      const scenarioLabel = DEMO_MEAL_SCENARIOS.find((s) => s.id === demoScenarioId)?.label;
      const baseSummary =
        mealDescription ||
        (confirmedFoods.length > 0 ? confirmedFoods.join(', ') : '') ||
        scenarioLabel ||
        'Uploaded meal photo (no text description)';
      const inputSummary = mealSlot ? `[${mealSlot}] ${baseSummary}` : baseSummary;

      const response: DraftGuidanceResponse = {
        reviewType: 'meal',
        source: output.source,
        model: output.model,
        localDate,
        effectiveTone: toneState.effectiveTone,
        toneOverrideUsed: toneState.toneOverrideUsed,
        coachIntro,
        tonePreviews,
        goalPlanSnapshot: snapshot,
        guidance: output.guidance,
        inputSummary,
        photoProvided: Boolean(req.file),
        photoNote: req.file
          ? `Photo received (${req.file.mimetype}, ${Math.round(req.file.size / 1024)} KB) for this request only and discarded immediately.`
          : undefined,
        contextHighlights: userContext.highlights,
      };

      res.json(response);
    } catch (err) {
      next(err);
    }
  });

  router.post('/reviews/exercise', async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const painStatus = validatePainStatus(body.painStatus);
      const painNote = cleanText(body.painNote ?? '', 'Pain or discomfort note', 600);
      const exerciseRoutine = cleanText(
        body.exerciseRoutine ?? '',
        'Exercise routine',
        config.maxInputChars
      );
      const trainerCues = cleanText(body.trainerCues ?? '', 'Trainer cues', config.maxInputChars);
      const scheduleNotes = cleanText(body.scheduleNotes ?? '', 'Schedule notes', 600);

      if (painStatus === 'none' && !exerciseRoutine) {
        throw new ValidationError(
          'Enter your existing exercise routine or select a pain/discomfort status.'
        );
      }

      const requestedDeepSeek =
        body.useLiveDeepSeek === true ||
        body.useLiveDeepSeek === 'true' ||
        body.useLiveAI === true ||
        body.useLiveAI === 'true';
      const requestedGemini =
        body.useLiveGemini === true || body.useLiveGemini === 'true';

      const storeState = await store.read();
      const currentGoal = storeState.goalVersions[storeState.goalVersions.length - 1];
      const snapshot = currentSnapshot(currentGoal);
      const localDate =
        typeof body.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.localDate)
          ? body.localDate
          : getLocalDateString();
      const toneState = resolveEffectiveTone(storeState.coachSettings, localDate);

      // Pain gate is enforced strictly before any external AI provider check or call.
      let provider: DemoFeedbackAdapter | DeepSeekFeedbackAdapter | GeminiFeedbackAdapter =
        demoAdapter;
      if (painStatus === 'none') {
        const resolved = resolveProvider({ requestedDeepSeek, requestedGemini });
        if (resolved.error) {
          throw new ValidationError(resolved.error, 400);
        }
        provider = resolved.provider;
      }

      const userContext = buildUserContextSummary(storeState, localDate);
      const output = await provider.reviewExercisePlan({
        exerciseRoutine: exerciseRoutine || currentGoal.exerciseRoutine,
        trainerCues: trainerCues || currentGoal.trainerCues,
        scheduleNotes,
        painStatus,
        painNote,
        goalPlan: snapshot,
        userContext,
      });

      const painTriggered = output.guidance.painSafetyTriggered;
      const coachIntro = buildCoachIntro(toneState.effectiveTone, {
        painSafetyTriggered: painTriggered,
        reviewType: 'exercise_plan',
      });
      const tonePreviews = buildActionPreviews(
        output.guidance.suggestedNextAction,
        painTriggered
      );

      const response: DraftGuidanceResponse = {
        reviewType: 'exercise_plan',
        source: output.source,
        model: output.model,
        localDate,
        effectiveTone: toneState.effectiveTone,
        toneOverrideUsed: toneState.toneOverrideUsed,
        coachIntro,
        tonePreviews,
        goalPlanSnapshot: snapshot,
        guidance: output.guidance,
        inputSummary: painTriggered
          ? `Pain/discomfort check (${painStatus}): ${painNote || 'flagged before movement coaching'}`
          : exerciseRoutine || currentGoal.exerciseRoutine,
        photoProvided: false,
        contextHighlights: painTriggered ? undefined : userContext.highlights,
      };

      res.json(response);
    } catch (err) {
      next(err);
    }
  });

  router.post('/reviews/commit', async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const reviewType = body.reviewType === 'meal' || body.reviewType === 'exercise_plan'
        ? (body.reviewType as ReviewType)
        : null;
      if (!reviewType) {
        throw new ValidationError('Invalid reviewType.');
      }

      const source: FeedbackSource =
        body.source === 'deepseek'
          ? 'deepseek'
          : body.source === 'gemini'
            ? 'gemini'
            : 'demo_template';
      const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : null;
      const inputSummary = requireNonEmptyText(body.inputSummary, 'Input summary', 600);
      const selectedActionText = requireNonEmptyText(body.selectedActionText, 'Next action', 320);
      const coachIntro = requireNonEmptyText(body.coachIntro, 'Coach intro', 500);
      const effectiveTone = validateDefaultTone(body.effectiveTone);
      const toneOverrideUsed = validateDailyOverride(body.toneOverrideUsed ?? 'use_default');
      const guidance = validateStructuredGuidance(body.guidance);
      const helpfulnessRating = validateHelpfulnessRating(body.helpfulnessRating);

      const now = new Date();
      const localDate =
        typeof body.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.localDate)
          ? body.localDate
          : getLocalDateString(now);

      const category: ActionCategory = reviewType === 'meal' ? 'meal' : 'movement';
      const reviewId = crypto.randomUUID();
      const actionId = crypto.randomUUID();

      let savedReview!: SavedReview;
      let savedAction!: NextActionRecord;

      await store.update((current) => {
        const snapshotInput = (body.goalPlanSnapshot ?? {}) as Partial<GoalPlanSnapshot>;
        const fallbackGoal = current.goalVersions[current.goalVersions.length - 1];
        const snapshot: GoalPlanSnapshot = {
          versionId:
            typeof snapshotInput.versionId === 'string' ? snapshotInput.versionId : fallbackGoal.id,
          versionNumber:
            typeof snapshotInput.versionNumber === 'number'
              ? snapshotInput.versionNumber
              : fallbackGoal.versionNumber,
          goalText:
            typeof snapshotInput.goalText === 'string'
              ? snapshotInput.goalText
              : fallbackGoal.goalText,
          trainerInstructions:
            typeof snapshotInput.trainerInstructions === 'string'
              ? snapshotInput.trainerInstructions
              : fallbackGoal.trainerInstructions,
          isExample:
            typeof snapshotInput.isExample === 'boolean'
              ? snapshotInput.isExample
              : fallbackGoal.isExample,
        };

        savedAction = {
          id: actionId,
          createdAt: now.toISOString(),
          localDate,
          category,
          text: selectedActionText,
          outcome: 'not_recorded',
          reviewId,
          source,
          goalPlanVersionId: snapshot.versionId,
        };

        savedReview = {
          id: reviewId,
          createdAt: now.toISOString(),
          localDate,
          reviewType,
          inputSummary,
          photoProvided: Boolean(body.photoProvided),
          photoNote: typeof body.photoNote === 'string' ? body.photoNote : undefined,
          source,
          model,
          goalPlanSnapshot: snapshot,
          effectiveTone,
          toneOverrideUsed,
          coachIntro,
          guidance,
          selectedActionId: actionId,
          helpfulnessRating,
        };

        current.actions.push(savedAction);
        current.reviews.push(savedReview);
        return current;
      });

      res.status(201).json({ review: savedReview, action: savedAction });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/reviews/:id/helpfulness', async (req, res, next) => {
    try {
      const rating = validateHelpfulnessRating(req.body?.helpfulnessRating);
      let updatedReview: SavedReview | undefined;

      await store.update((current) => {
        const target = current.reviews.find((r) => r.id === req.params.id);
        if (!target) {
          throw new ValidationError('Review not found.', 404);
        }
        target.helpfulnessRating = rating;
        updatedReview = target;
        return current;
      });

      res.json({ review: updatedReview });
    } catch (err) {
      next(err);
    }
  });

  router.post('/insights/daily', async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const now = new Date();
      const localDate =
        typeof body.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.localDate)
          ? body.localDate
          : getLocalDateString(now);
      const preferLive = body.useLiveDeepSeek !== false && body.useLiveDeepSeek !== 'false';

      const storeState = await store.read();
      const context = buildUserContextSummary(storeState, localDate);
      const toneState = resolveEffectiveTone(storeState.coachSettings, localDate);

      if (preferLive && config.liveDeepSeekEnabled && deepSeekAdapter) {
        try {
          const result = await deepSeekAdapter.generateDailyInsight({
            context,
            effectiveTone: toneState.effectiveTone,
          });
          const response: DailyInsightResponse = {
            ...result.insight,
            source: result.source,
            model: result.model,
            localDate,
            effectiveTone: toneState.effectiveTone,
            generatedAt: now.toISOString(),
            contextHighlights: context.highlights,
            fallbackUsed: false,
          };
          res.json(response);
          return;
        } catch (err) {
          const localFallback = buildLocalDailyInsight(context, toneState.effectiveTone);
          const aiError =
            err instanceof Error ? err.message : 'DeepSeek could not generate a daily insight.';
          const aiErrorStatus = err instanceof ValidationError ? err.statusCode : 502;
          const response: DailyInsightResponse = {
            ...localFallback,
            source: 'demo_template',
            model: null,
            localDate,
            effectiveTone: toneState.effectiveTone,
            generatedAt: now.toISOString(),
            contextHighlights: context.highlights,
            fallbackUsed: true,
            aiError,
            aiErrorStatus,
          };
          res.json(response);
          return;
        }
      }

      const localInsight = buildLocalDailyInsight(context, toneState.effectiveTone);
      const response: DailyInsightResponse = {
        ...localInsight,
        source: 'demo_template',
        model: null,
        localDate,
        effectiveTone: toneState.effectiveTone,
        generatedAt: now.toISOString(),
        contextHighlights: context.highlights,
        fallbackUsed: false,
      };
      res.json(response);
    } catch (err) {
      next(err);
    }
  });

  router.post('/insights/progress', async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const now = new Date();
      const localDate =
        typeof body.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.localDate)
          ? body.localDate
          : getLocalDateString(now);
      const rawRange = Number(body.rangeDays);
      const rangeDays: 7 | 14 | 30 = rawRange === 14 ? 14 : rawRange === 30 ? 30 : 7;
      const preferLive = body.useLiveDeepSeek !== false && body.useLiveDeepSeek !== 'false';

      const storeState = await store.read();
      const summary = buildRangeContextSummary(storeState, localDate, rangeDays);
      const toneState = resolveEffectiveTone(storeState.coachSettings, localDate);

      if (preferLive && config.liveDeepSeekEnabled && deepSeekAdapter) {
        try {
          const result = await deepSeekAdapter.generateProgressReflection({
            summary,
            effectiveTone: toneState.effectiveTone,
          });
          const response: ProgressReflectionResponse = {
            ...result.reflection,
            rangeDays,
            source: result.source,
            model: result.model,
            localDate,
            effectiveTone: toneState.effectiveTone,
            generatedAt: now.toISOString(),
            contextHighlights: summary.highlights,
            fallbackUsed: false,
          };
          res.json(response);
          return;
        } catch (err) {
          const localFallback = buildLocalProgressReflection(summary, toneState.effectiveTone);
          const aiError =
            err instanceof Error ? err.message : 'DeepSeek could not generate a progress reflection.';
          const aiErrorStatus = err instanceof ValidationError ? err.statusCode : 502;
          const response: ProgressReflectionResponse = {
            ...localFallback,
            rangeDays,
            source: 'demo_template',
            model: null,
            localDate,
            effectiveTone: toneState.effectiveTone,
            generatedAt: now.toISOString(),
            contextHighlights: summary.highlights,
            fallbackUsed: true,
            aiError,
            aiErrorStatus,
          };
          res.json(response);
          return;
        }
      }

      const localReflection = buildLocalProgressReflection(summary, toneState.effectiveTone);
      const response: ProgressReflectionResponse = {
        ...localReflection,
        rangeDays,
        source: 'demo_template',
        model: null,
        localDate,
        effectiveTone: toneState.effectiveTone,
        generatedAt: now.toISOString(),
        contextHighlights: summary.highlights,
        fallbackUsed: false,
      };
      res.json(response);
    } catch (err) {
      next(err);
    }
  });

  router.post('/insights/plan', async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const draftPlan = validateGoalPayload(body);
      const now = new Date();
      const localDate =
        typeof body.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.localDate)
          ? body.localDate
          : getLocalDateString(now);
      const preferLive = body.useLiveDeepSeek !== false && body.useLiveDeepSeek !== 'false';
      const clarificationAnswer =
        body.clarificationAnswer !== undefined && body.clarificationAnswer !== null
          ? cleanText(body.clarificationAnswer, 'Clarification answer', 400)
          : '';

      const storeState = await store.read();
      const recentContext = buildRangeContextSummary(storeState, localDate, 14);

      if (preferLive && config.liveDeepSeekEnabled && deepSeekAdapter) {
        try {
          const result = await deepSeekAdapter.generatePlanAlignment({
            draftPlan,
            recentContext,
            clarificationAnswer: clarificationAnswer || undefined,
          });
          const response: PlanAlignmentResponse = {
            ...result.alignment,
            source: result.source,
            model: result.model,
            localDate,
            generatedAt: now.toISOString(),
            contextHighlights: recentContext.highlights,
            fallbackUsed: false,
          };
          res.json(response);
          return;
        } catch (err) {
          const localFallback = buildLocalPlanAlignment(draftPlan, recentContext);
          const aiError =
            err instanceof Error ? err.message : 'DeepSeek could not review plan alignment.';
          const aiErrorStatus = err instanceof ValidationError ? err.statusCode : 502;
          const response: PlanAlignmentResponse = {
            ...localFallback,
            source: 'demo_template',
            model: null,
            localDate,
            generatedAt: now.toISOString(),
            contextHighlights: recentContext.highlights,
            fallbackUsed: true,
            aiError,
            aiErrorStatus,
          };
          res.json(response);
          return;
        }
      }

      const localAlignment = buildLocalPlanAlignment(draftPlan, recentContext);
      const response: PlanAlignmentResponse = {
        ...localAlignment,
        source: 'demo_template',
        model: null,
        localDate,
        generatedAt: now.toISOString(),
        contextHighlights: recentContext.highlights,
        fallbackUsed: false,
      };
      res.json(response);
    } catch (err) {
      next(err);
    }
  });

  router.post('/insights/ask', async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const question = requireNonEmptyText(body.question, 'Question', 500);
      const now = new Date();
      const localDate =
        typeof body.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.localDate)
          ? body.localDate
          : getLocalDateString(now);
      const preferLive = body.useLiveDeepSeek !== false && body.useLiveDeepSeek !== 'false';

      const recentTurnsRaw = Array.isArray(body.recentTurns) ? body.recentTurns.slice(-3) : [];
      const recentTurns = recentTurnsRaw
        .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
        .map((t) => ({
          question: typeof t.question === 'string' ? t.question.trim().slice(0, 240) : '',
          headline: typeof t.headline === 'string' ? t.headline.trim().slice(0, 120) : '',
          answer: typeof t.answer === 'string' ? t.answer.trim().slice(0, 320) : '',
        }))
        .filter((t) => t.question.length > 0 && t.answer.length > 0);

      const storeState = await store.read();
      const context = buildAssistantContextPacket(storeState, localDate);
      const toneState = resolveEffectiveTone(storeState.coachSettings, localDate);

      // Enforce health/medical/pain safety gate strictly BEFORE any external AI call
      const safety = detectHealthSafetyTrigger(question);
      if (safety.triggered && safety.reason) {
        const safeContent = buildSafetyAssistantAnswer(context, safety.reason);
        const response: AssistantAskResponse = {
          ...safeContent,
          question,
          source: 'demo_template',
          model: null,
          localDate,
          effectiveTone: toneState.effectiveTone,
          generatedAt: now.toISOString(),
          contextHighlights: context.highlights,
          safetyTriggered: true,
          fallbackUsed: false,
        };
        res.json(response);
        return;
      }

      if (preferLive && config.liveDeepSeekEnabled && deepSeekAdapter) {
        try {
          const result = await deepSeekAdapter.answerWellnessQuestion({
            question,
            effectiveTone: toneState.effectiveTone,
            context,
            recentTurns,
          });
          const response: AssistantAskResponse = {
            ...result.content,
            question,
            source: result.source,
            model: result.model,
            localDate,
            effectiveTone: toneState.effectiveTone,
            generatedAt: now.toISOString(),
            contextHighlights: context.highlights,
            safetyTriggered: false,
            fallbackUsed: false,
          };
          res.json(response);
          return;
        } catch (err) {
          const fallbackContent = buildLocalAssistantAnswer(
            question,
            context,
            toneState.effectiveTone
          );
          const aiError =
            err instanceof Error ? err.message : 'DeepSeek could not answer your question right now.';
          const aiErrorStatus = err instanceof ValidationError ? err.statusCode : 502;
          const response: AssistantAskResponse = {
            ...fallbackContent,
            question,
            source: 'demo_template',
            model: null,
            localDate,
            effectiveTone: toneState.effectiveTone,
            generatedAt: now.toISOString(),
            contextHighlights: context.highlights,
            safetyTriggered: false,
            fallbackUsed: true,
            aiError,
            aiErrorStatus,
          };
          res.json(response);
          return;
        }
      }

      const localContent = buildLocalAssistantAnswer(question, context, toneState.effectiveTone);
      const response: AssistantAskResponse = {
        ...localContent,
        question,
        source: 'demo_template',
        model: null,
        localDate,
        effectiveTone: toneState.effectiveTone,
        generatedAt: now.toISOString(),
        contextHighlights: context.highlights,
        safetyTriggered: false,
        fallbackUsed: false,
      };
      res.json(response);
    } catch (err) {
      next(err);
    }
  });

  router.post('/actions', async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const category = validateActionCategory(body.category);
      const text = requireNonEmptyText(body.text, 'Action text', 320);
      const source: FeedbackSource =
        body.source === 'deepseek'
          ? 'deepseek'
          : body.source === 'gemini'
            ? 'gemini'
            : 'demo_template';
      const now = new Date();
      const localDate =
        typeof body.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.localDate)
          ? body.localDate
          : getLocalDateString(now);

      let savedAction!: NextActionRecord;
      await store.update((current) => {
        const currentGoal = current.goalVersions[current.goalVersions.length - 1];
        savedAction = {
          id: crypto.randomUUID(),
          createdAt: now.toISOString(),
          localDate,
          category,
          text,
          outcome: 'not_recorded',
          reviewId: null,
          source,
          goalPlanVersionId: currentGoal.id,
        };
        current.actions.push(savedAction);
        return current;
      });

      res.status(201).json({ action: savedAction });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/actions/:id', async (req, res, next) => {
    try {
      const outcome =
        req.body?.outcome !== undefined ? validateActionOutcome(req.body.outcome) : undefined;
      const text =
        req.body?.text !== undefined ? requireNonEmptyText(req.body.text, 'Action text', 320) : undefined;

      let updatedAction: NextActionRecord | undefined;
      await store.update((current) => {
        const target = current.actions.find((a) => a.id === req.params.id);
        if (!target) {
          throw new ValidationError('Action not found.', 404);
        }
        if (outcome !== undefined) {
          target.outcome = outcome;
        }
        if (text !== undefined) {
          target.text = text;
        }
        updatedAction = target;
        return current;
      });

      res.json({ action: updatedAction });
    } catch (err) {
      next(err);
    }
  });

  router.post('/checkins', async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const movementOutcome = validateMovementOutcome(body.movementOutcome);
      const motivationRating = validateMotivationRating(body.motivationRating);
      const eveningNote = cleanText(body.eveningNote ?? '', 'Evening note', 600);
      const now = new Date();
      const localDate =
        typeof body.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.localDate)
          ? body.localDate
          : getLocalDateString(now);

      let savedCheckIn!: CheckInRecord;
      await store.update((current) => {
        const toneState = resolveEffectiveTone(current.coachSettings, localDate);
        const coachMessage = buildEveningCheckInMessage(
          toneState.effectiveTone,
          movementOutcome
        );

        const existingIndex = current.checkIns.findIndex(
          (c) => c.localDate === localDate && !c.isDemoSample
        );

        const record: CheckInRecord = {
          id: existingIndex >= 0 ? current.checkIns[existingIndex].id : crypto.randomUUID(),
          createdAt: now.toISOString(),
          localDate,
          movementOutcome,
          motivationRating,
          motivationRecordedBeforeFeedback: true,
          eveningNote,
          eveningCoachMessage: coachMessage,
          effectiveTone: toneState.effectiveTone,
        };

        if (existingIndex >= 0) {
          current.checkIns[existingIndex] = record;
        } else {
          current.checkIns.push(record);
        }
        savedCheckIn = record;
        return current;
      });

      res.status(201).json({ checkIn: savedCheckIn });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/records/:kind/:id', async (req, res, next) => {
    try {
      const { kind, id } = req.params;
      if (!['review', 'action', 'checkin'].includes(kind)) {
        throw new ValidationError('Invalid record kind.');
      }

      await store.update((current) => {
        if (kind === 'review') {
          current.reviews = current.reviews.filter((r) => r.id !== id);
        } else if (kind === 'action') {
          current.actions = current.actions.filter((a) => a.id !== id);
          for (const rev of current.reviews) {
            if (rev.selectedActionId === id) {
              rev.selectedActionId = null;
            }
          }
        } else if (kind === 'checkin') {
          current.checkIns = current.checkIns.filter((c) => c.id !== id);
        }
        return current;
      });

      res.json({ deleted: true, kind, id });
    } catch (err) {
      next(err);
    }
  });

  router.post('/demo-samples', async (req, res, next) => {
    try {
      const action = req.body?.action === 'clear' ? 'clear' : 'load';
      const now = new Date();
      const today = getLocalDateString(now);
      const yesterdayDate = new Date(now.getTime() - 86400000);
      const yesterday = getLocalDateString(yesterdayDate);

      const updated = await store.update((current) => {
        // Always replace any previous opt-in demo samples cleanly without touching user's real records.
        current.reviews = current.reviews.filter((r) => !r.isDemoSample);
        current.actions = current.actions.filter((a) => !a.isDemoSample);
        current.checkIns = current.checkIns.filter((c) => !c.isDemoSample);

        if (action === 'clear') {
          return current;
        }

        const goal = current.goalVersions[0];
        const snapshot = currentSnapshot(goal);
        const sampleActionId = crypto.randomUUID();
        const sampleReviewId = crypto.randomUUID();

        current.actions.push({
          id: sampleActionId,
          createdAt: yesterdayDate.toISOString(),
          localDate: yesterday,
          category: 'meal',
          text: '[Demo sample] Add one vegetable side to dinner.',
          outcome: 'done',
          reviewId: sampleReviewId,
          source: 'demo_template',
          goalPlanVersionId: goal.id,
          isDemoSample: true,
        });

        current.reviews.push({
          id: sampleReviewId,
          createdAt: yesterdayDate.toISOString(),
          localDate: yesterday,
          reviewType: 'meal',
          inputSummary: '[Demo sample] Chicken rice bowl with greens',
          photoProvided: false,
          source: 'demo_template',
          model: null,
          goalPlanSnapshot: snapshot,
          effectiveTone: 'balanced',
          toneOverrideUsed: 'use_default',
          coachIntro: '[Demo sample] Opt-in sample record kept separate from your personal entries.',
          guidance: {
            observedFoods: ['Chicken', 'Rice', 'Greens'],
            clarificationQuestions: [],
            fitsGoal: ['[Demo sample] Balanced meal structure supporting routine consistency.'],
            uncertainties: ['[Demo sample] No calorie or gram inference.'],
            suggestedNextAction: '[Demo sample] Add one vegetable side to dinner.',
            requiresProfessionalFollowUp: false,
            painSafetyTriggered: false,
          },
          selectedActionId: sampleActionId,
          helpfulnessRating: 'helpful',
          isDemoSample: true,
        });

        current.checkIns.push({
          id: crypto.randomUUID(),
          createdAt: yesterdayDate.toISOString(),
          localDate: yesterday,
          movementOutcome: 'planned_rest',
          motivationRating: 4,
          motivationRecordedBeforeFeedback: true,
          eveningNote: '[Demo sample] Planned recovery day.',
          eveningCoachMessage: buildEveningCheckInMessage('balanced', 'planned_rest'),
          effectiveTone: 'balanced',
          isDemoSample: true,
        });

        // Also keep today separate so user sees gaps honestly.
        void today;
        return current;
      });

      res.json({ ok: true, action, store: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post('/reset', async (req, res, next) => {
    try {
      if (req.body?.confirmReset !== 'RESET_LOCAL_DATA') {
        throw new ValidationError(
          'Reset requires explicit confirmation (confirmReset: "RESET_LOCAL_DATA").'
        );
      }
      const fresh = await store.reset();
      res.json({ reset: true, store: fresh });
    } catch (err) {
      next(err);
    }
  });

  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({ error: 'Uploaded photo is too large (max 5 MB).' });
        return;
      }
      res.status(400).json({ error: `Upload error: ${err.message}` });
      return;
    }
    if (err instanceof ValidationError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    const message = err instanceof Error ? err.message : 'Unexpected server error.';
    res.status(500).json({ error: message });
  });

  return router;
}
