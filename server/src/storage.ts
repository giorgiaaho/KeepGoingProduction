import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { KeepGoingStore, GoalPlanVersion } from './types.js';
import { getLocalDateString } from './tone.js';

export function createInitialStore(now: Date = new Date()): KeepGoingStore {
  const localDate = getLocalDateString(now);
  const exampleGoal: GoalPlanVersion = {
    id: crypto.randomUUID(),
    versionNumber: 1,
    createdAt: now.toISOString(),
    localDate,
    goalText: 'Build a consistent routine that supports getting stronger.',
    trainerInstructions:
      'Example: Keep 2-3 moderate strength sessions per week and include balanced meals after training.',
    exerciseRoutine:
      'Example: Mon/Thu 35-min strength basics (goblet squat, row, press); Tue/Sat easy 25-min walk.',
    trainerCues:
      'Example: Stop any set if joint pain appears; focus on steady tempo.',
    isExample: true,
  };

  return {
    schemaVersion: 1,
    goalVersions: [exampleGoal],
    coachSettings: {
      defaultTone: 'balanced',
      dailyOverride: null,
    },
    reviews: [],
    actions: [],
    checkIns: [],
  };
}

export class JsonFileStore {
  private readonly filePath: string;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  getFilePath(): string {
    return this.filePath;
  }

  private async ensureDir(): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
  }

  private normalizeStore(parsed: Partial<KeepGoingStore>): KeepGoingStore {
    const fallback = createInitialStore();
    return {
      schemaVersion: 1,
      goalVersions:
        Array.isArray(parsed.goalVersions) && parsed.goalVersions.length > 0
          ? parsed.goalVersions
          : fallback.goalVersions,
      coachSettings: parsed.coachSettings?.defaultTone
        ? {
            defaultTone: parsed.coachSettings.defaultTone,
            dailyOverride: parsed.coachSettings.dailyOverride ?? null,
          }
        : fallback.coachSettings,
      reviews: Array.isArray(parsed.reviews) ? parsed.reviews : [],
      actions: Array.isArray(parsed.actions) ? parsed.actions : [],
      checkIns: Array.isArray(parsed.checkIns) ? parsed.checkIns : [],
    };
  }

  async read(): Promise<KeepGoingStore> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<KeepGoingStore>;
      return this.normalizeStore(parsed);
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') {
        const initial = createInitialStore();
        await this.writeAtomic(initial);
        return initial;
      }
      throw error;
    }
  }

  private async writeAtomic(data: KeepGoingStore): Promise<void> {
    await this.ensureDir();
    const tmpPath = `${this.filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
    const serialized = `${JSON.stringify(data, null, 2)}\n`;
    await fs.writeFile(tmpPath, serialized, 'utf8');
    await fs.rename(tmpPath, this.filePath);
  }

  async update(mutator: (current: KeepGoingStore) => KeepGoingStore | Promise<KeepGoingStore>): Promise<KeepGoingStore> {
    let updatedResult!: KeepGoingStore;
    const task = this.writeQueue.then(async () => {
      const current = await this.read();
      const next = await mutator(structuredClone(current));
      await this.writeAtomic(next);
      updatedResult = next;
    });
    this.writeQueue = task.catch(() => undefined);
    await task;
    return updatedResult;
  }

  async reset(): Promise<KeepGoingStore> {
    return this.update(() => createInitialStore());
  }
}
