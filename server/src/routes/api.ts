import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { config, isLiveSarvamEnabled } from '../config';
import { prisma } from '../lib/prisma';
import {
  createSession,
  getAuthenticatedUser,
  hashPassword,
  normalizeEmail,
  requireAuth,
  revokeSession,
  verifyPassword,
} from '../lib/auth';
import {
  ActivityLevel,
  Goal,
  HealthCondition,
  Language,
  MEDICAL_DISCLAIMER,
  MealType,
  SafetyEvaluation,
  Sex,
  calculateRemaining,
  evaluateSafetyAndTargets,
  normalizeUnit,
  scaleFoodNutrition,
  sumNutrition,
} from '../lib/nutrition';
import {
  MATCH_CONFIDENCE_THRESHOLD,
  matchFoodCandidates,
  parseAliases,
} from '../lib/foodMatcher';
import {
  generateDailySummaryWithSarvam,
  getLiveCallCount,
  maxQuantityForUnit,
  parseFoodTextWithSarvam,
  translateDailySummaryWithSarvam,
  verifyWebFoodNutritionWithSarvam,
} from '../lib/sarvam';
import { searchNutritionOnWeb } from '../lib/webSearch';

export const apiRouter = Router();

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function toLocalDateString(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function todayDateString(): string {
  return toLocalDateString(new Date());
}

function getUserJoinedDate(user: { createdAt: Date }): string {
  return toLocalDateString(user.createdAt);
}

function validateLogDate(date: string, joinedDate: string, today: string): string | null {
  if (!DATE_REGEX.test(date)) return 'Invalid date format. Use YYYY-MM-DD.';
  if (date < joinedDate) {
    return `You can only view or log meals from your signup date (${joinedDate}) onward.`;
  }
  if (date > today) {
    return 'Cannot log meals for a future date.';
  }
  return null;
}

function shiftDateString(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const ry = dt.getUTCFullYear();
  const rm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const rd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ry}-${rm}-${rd}`;
}

function parseHealthConditions(raw: string): HealthCondition[] {
  try {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) {
      return arr.filter((x): x is HealthCondition =>
        [
          'pregnant',
          'breastfeeding',
          'kidney_disease',
          'diabetes',
          'eating_disorder_history',
        ].includes(x)
      );
    }
  } catch {
    // ignore malformed json
  }
  return [];
}

function evaluateUserSafety(user: {
  age: number;
  sex: string;
  heightCm: number;
  weightKg: number;
  activityLevel: string;
  goal: string;
  healthConditions: string;
  language: string;
}): SafetyEvaluation {
  return evaluateSafetyAndTargets({
    age: user.age,
    sex: user.sex as Sex,
    heightCm: user.heightCm,
    weightKg: user.weightKg,
    activityLevel: user.activityLevel as ActivityLevel,
    goal: user.goal as Goal,
    healthConditions: parseHealthConditions(user.healthConditions),
    language: user.language as Language,
  });
}

function formatProfile(
  user: {
    id: string;
    email: string;
    onboarded: boolean;
    name: string | null;
    age: number;
    sex: string;
    heightCm: number;
    weightKg: number;
    activityLevel: string;
    goal: string;
    healthConditions: string;
    language: string;
    createdAt: Date;
  },
  safety: SafetyEvaluation,
  requestedGoal?: string
) {
  return {
    id: user.id,
    email: user.email,
    onboarded: user.onboarded,
    name: user.name,
    age: user.age,
    sex: user.sex,
    heightCm: safety.mode === 'no_numbers' ? null : user.heightCm,
    weightKg: safety.mode === 'no_numbers' ? null : user.weightKg,
    activityLevel: user.activityLevel,
    goal: safety.effectiveGoal,
    requestedGoal: requestedGoal ?? user.goal,
    healthConditions: parseHealthConditions(user.healthConditions),
    language: user.language,
    joinedDate: getUserJoinedDate(user),
  };
}

function formatFood(
  food: {
    id: string;
    name: string;
    aliases: string;
    unit: string;
    gramsPerUnit: number;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    source: string;
    sourceUrl?: string | null;
    verificationNote?: string | null;
  },
  hideNumbers = false
) {
  return {
    id: food.id,
    name: food.name,
    aliases: parseAliases(food.aliases),
    unit: food.unit,
    gramsPerUnit: food.gramsPerUnit,
    calories: hideNumbers ? null : food.calories,
    protein: hideNumbers ? null : food.protein,
    carbs: hideNumbers ? null : food.carbs,
    fat: hideNumbers ? null : food.fat,
    source: food.source,
    sourceUrl: food.sourceUrl ?? null,
    verificationNote: food.verificationNote ?? null,
    isVerified:
      food.source === 'indb_verified' ||
      food.source === 'verified' ||
      food.source === 'web_verified',
  };
}

async function computeStreakDays(userId: string, refDate: string): Promise<number> {
  const recentLogs = await prisma.mealLog.findMany({
    where: { userId },
    select: { date: true },
    distinct: ['date'],
    orderBy: { date: 'desc' },
    take: 60,
  });
  const loggedDates = new Set(recentLogs.map((r) => r.date));
  if (loggedDates.size === 0) return 0;

  let cursor = refDate;
  if (!loggedDates.has(cursor)) {
    const yesterday = shiftDateString(cursor, -1);
    if (!loggedDates.has(yesterday)) return 0;
    cursor = yesterday;
  }

  let streak = 0;
  while (loggedDates.has(cursor)) {
    streak++;
    cursor = shiftDateString(cursor, -1);
  }
  return streak;
}

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

// ---------- Health ----------
apiRouter.get(
  '/health',
  asyncHandler(async (_req, res) => {
    const foodCount = await prisma.food.count();
    const liveCalls = await getLiveCallCount();
    res.json({
      ok: true,
      appName: 'ThaliTrack',
      database: 'PostgreSQL',
      webSearchEnabled: config.webSearchEnabled,
      sarvamMode: isLiveSarvamEnabled() ? 'live' : 'mock',
      model: config.sarvamModel,
      foodCount,
      liveCallsUsed: liveCalls,
      maxLiveCalls: config.maxLiveCalls,
      medicalDisclaimer: MEDICAL_DISCLAIMER,
    });
  })
);

// ---------- Email Auth & Sessions ----------
const RegisterSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(160),
  password: z.string().min(6, 'Password must be at least 6 characters.').max(128),
  name: z.string().trim().max(80).optional(),
});

const LoginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(160),
  password: z.string().min(1, 'Enter your password.').max(128),
});

apiRouter.post(
  '/auth/register',
  asyncHandler(async (req, res) => {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstErr = parsed.error.issues[0]?.message ?? 'Invalid registration details.';
      res.status(400).json({ error: firstErr, details: parsed.error.flatten() });
      return;
    }

    const email = normalizeEmail(parsed.data.email);
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
      return;
    }

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: hashPassword(parsed.data.password),
        name: parsed.data.name?.trim() || null,
        onboarded: false,
      },
    });

    const session = await createSession(user.id);
    const safety = evaluateUserSafety(user);

    res.status(201).json({
      token: session.token,
      expiresAt: session.expiresAt,
      needsOnboarding: true,
      profile: formatProfile(user, safety),
      safety,
    });
  })
);

apiRouter.post(
  '/auth/login',
  asyncHandler(async (req, res) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstErr = parsed.error.issues[0]?.message ?? 'Invalid email or password.';
      res.status(400).json({ error: firstErr });
      return;
    }

    const email = normalizeEmail(parsed.data.email);
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const session = await createSession(user.id);
    const safety = evaluateUserSafety(user);

    res.json({
      token: session.token,
      expiresAt: session.expiresAt,
      needsOnboarding: !user.onboarded,
      profile: formatProfile(user, safety),
      safety,
    });
  })
);

apiRouter.post(
  '/auth/logout',
  asyncHandler(async (req, res) => {
    const auth = await getAuthenticatedUser(req);
    if (auth) {
      await revokeSession(auth.token);
    }
    res.json({ loggedOut: true });
  })
);

apiRouter.get(
  '/auth/me',
  asyncHandler(async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const safety = evaluateUserSafety(auth.user);
    res.json({
      needsOnboarding: !auth.user.onboarded,
      profile: formatProfile(auth.user, safety),
      safety,
    });
  })
);

// ---------- Profile ----------
const ProfileSchema = z.object({
  name: z.string().trim().max(80).optional(),
  age: z.number().int().min(10).max(120),
  sex: z.enum(['male', 'female']),
  heightCm: z.number().finite().min(100).max(250),
  weightKg: z.number().finite().min(20).max(300),
  activityLevel: z.enum(['sedentary', 'light', 'moderate', 'active']),
  goal: z.enum(['lose', 'maintain', 'gain']),
  healthConditions: z
    .array(
      z.enum([
        'pregnant',
        'breastfeeding',
        'kidney_disease',
        'diabetes',
        'eating_disorder_history',
      ])
    )
    .default([]),
  language: z.enum(['en', 'hi', 'te']).default('en'),
});

apiRouter.get(
  '/profile',
  asyncHandler(async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const safety = evaluateUserSafety(auth.user);
    res.json({
      needsOnboarding: !auth.user.onboarded,
      profile: formatProfile(auth.user, safety),
      safety,
    });
  })
);

apiRouter.put(
  '/profile',
  asyncHandler(async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const parsed = ProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile data', details: parsed.error.flatten() });
      return;
    }

    const data = parsed.data;
    const preSafety = evaluateSafetyAndTargets({
      age: data.age,
      sex: data.sex,
      heightCm: data.heightCm,
      weightKg: data.weightKg,
      activityLevel: data.activityLevel,
      goal: data.goal,
      healthConditions: data.healthConditions,
      language: data.language,
    });

    const user = await prisma.user.update({
      where: { id: auth.user.id },
      data: {
        name: data.name ?? auth.user.name,
        age: data.age,
        sex: data.sex,
        heightCm: data.heightCm,
        weightKg: data.weightKg,
        activityLevel: data.activityLevel,
        goal: preSafety.effectiveGoal,
        language: data.language,
        healthConditions: JSON.stringify(data.healthConditions),
        onboarded: true,
      },
    });

    const safety = evaluateUserSafety(user);
    res.json({
      needsOnboarding: false,
      profile: formatProfile(user, safety, data.goal),
      safety,
    });
  })
);

// ---------- Foods search & custom creation ----------
apiRouter.get(
  '/foods',
  asyncHandler(async (req, res) => {
    const auth = await getAuthenticatedUser(req);
    const q = String(req.query.q ?? '').trim();
    const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 30)));
    const hideNumbers = auth ? evaluateUserSafety(auth.user).mode === 'no_numbers' : false;

    const allFoods = await prisma.food.findMany({ orderBy: { name: 'asc' } });

    if (!q) {
      res.json({
        foods: allFoods.slice(0, limit).map((f) => formatFood(f, hideNumbers)),
        total: allFoods.length,
      });
      return;
    }

    const matches = matchFoodCandidates(q, allFoods, limit);
    res.json({
      foods: matches.map((m) => ({
        ...formatFood(m.food, hideNumbers),
        matchScore: m.score,
        matchedTerm: m.matchedTerm,
      })),
      total: matches.length,
    });
  })
);

const CustomFoodSchema = z.object({
  name: z.string().trim().min(1).max(120),
  aliases: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  unit: z.string().trim().min(1).max(40).default('serving'),
  gramsPerUnit: z.number().finite().positive().max(2000).default(100),
  calories: z.number().finite().min(0).max(5000).default(0),
  protein: z.number().finite().min(0).max(300).default(0),
  carbs: z.number().finite().min(0).max(500).default(0),
  fat: z.number().finite().min(0).max(300).default(0),
});

apiRouter.post(
  '/foods',
  asyncHandler(async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const parsed = CustomFoodSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid food entry', details: parsed.error.flatten() });
      return;
    }

    const d = parsed.data;
    const hideNumbers = evaluateUserSafety(auth.user).mode === 'no_numbers';

    const existing = await prisma.food.findUnique({ where: { name: d.name } });
    if (existing) {
      res.status(409).json({
        error: 'A food with this name already exists.',
        food: formatFood(existing, hideNumbers),
      });
      return;
    }

    const food = await prisma.food.create({
      data: {
        name: d.name,
        aliases: JSON.stringify(d.aliases),
        unit: normalizeUnit(d.unit),
        gramsPerUnit: d.gramsPerUnit,
        calories: d.calories,
        protein: d.protein,
        carbs: d.carbs,
        fat: d.fat,
        source: 'user_custom',
        createdByUserId: auth.user.id,
      },
    });

    res.status(201).json({ food: formatFood(food, hideNumbers) });
  })
);

// ---------- Parse free-text food entry with Sarvam + DB + Web verification ----------
const ParseRequestSchema = z.object({
  text: z.string().max(1000),
  defaultMeal: z.enum(['breakfast', 'lunch', 'dinner', 'snack']).default('lunch'),
});

apiRouter.post(
  '/logs/parse',
  asyncHandler(async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const parsedBody = ParseRequestSchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Invalid parse request', details: parsedBody.error.flatten() });
      return;
    }

    const text = parsedBody.data.text.trim();
    if (!text) {
      res.status(400).json({ error: 'Please enter what you ate before parsing.' });
      return;
    }

    const language = auth.user.language as Language;
    const hideNumbers = evaluateUserSafety(auth.user).mode === 'no_numbers';

    const totalStart = Date.now();
    const { items, meta } = await parseFoodTextWithSarvam({
      text,
      defaultMeal: parsedBody.data.defaultMeal,
      language,
      deviceId: auth.user.id,
    });

    const foods = await prisma.food.findMany();
    let usedWebSearch = false;
    let webAddedCount = 0;

    const matchedItems = [];
    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];
      let candidates = matchFoodCandidates(item.food, foods, 5);
      let top = candidates[0];
      let matched = top && top.score >= MATCH_CONFIDENCE_THRESHOLD ? top : null;
      let resolutionOrigin: 'db' | 'web_verified' | 'unknown' = matched ? 'db' : 'unknown';

      if (!matched && config.webSearchEnabled && isLiveSarvamEnabled()) {
        usedWebSearch = true;
        try {
          const snippets = await searchNutritionOnWeb(item.food);
          if (snippets.length > 0) {
            const { verified } = await verifyWebFoodNutritionWithSarvam({
              foodName: item.food,
              requestedUnit: item.unit,
              webSnippets: snippets,
              deviceId: auth.user.id,
            });
            if (verified) {
              const existingByName = await prisma.food.findFirst({
                where: { name: { equals: verified.canonicalName, mode: 'insensitive' } },
              });
              const savedFood = existingByName
                ? existingByName
                : await prisma.food.create({
                    data: {
                      name: verified.canonicalName,
                      aliases: JSON.stringify(verified.aliases),
                      unit: verified.unit,
                      gramsPerUnit: verified.gramsPerUnit,
                      calories: verified.calories,
                      protein: verified.protein,
                      carbs: verified.carbs,
                      fat: verified.fat,
                      source: 'web_verified',
                      sourceUrl: verified.sourceUrl,
                      verificationNote: verified.verificationNote,
                    },
                  });

              if (!foods.some((f) => f.id === savedFood.id)) {
                foods.push(savedFood);
                webAddedCount++;
              }

              const parsedAliases = parseAliases(savedFood.aliases);
              matched = {
                food: { ...savedFood, parsedAliases },
                score: 0.95,
                matchedTerm: verified.canonicalName,
              };
              candidates = [matched, ...candidates].slice(0, 5);
              resolutionOrigin = 'web_verified';
            }
          }
        } catch (webErr) {
          console.warn('[Web Verify Warning]', item.food, (webErr as Error).message);
        }
      }

      let previewNutrition = null;
      let conversionNote: string | undefined;

      if (matched) {
        const scaled = scaleFoodNutrition(matched.food, item.quantity, item.unit);
        conversionNote = scaled.conversionNote;
        previewNutrition = hideNumbers
          ? { grams: null, calories: null, protein: null, carbs: null, fat: null }
          : {
              grams: scaled.grams,
              calories: scaled.calories,
              protein: scaled.protein,
              carbs: scaled.carbs,
              fat: scaled.fat,
            };
      }

      matchedItems.push({
        tempId: `item-${idx}-${Date.now()}`,
        parsedText: item.food,
        quantity: item.quantity,
        unit: item.unit,
        meal: item.meal,
        status: matched ? 'matched' : 'unknown',
        resolutionOrigin,
        selectedFood: matched ? formatFood(matched.food, hideNumbers) : null,
        matchScore: matched?.score ?? 0,
        matchedTerm: matched?.matchedTerm ?? null,
        conversionNote,
        previewNutrition,
        candidates: candidates.map((c) => ({
          ...formatFood(c.food, hideNumbers),
          matchScore: c.score,
          matchedTerm: c.matchedTerm,
        })),
      });
    }

    const mealTotal = hideNumbers
      ? null
      : sumNutrition(
          matchedItems
            .filter(
              (m): m is typeof m & {
                previewNutrition: { calories: number; protein: number; carbs: number; fat: number };
              } =>
                m.previewNutrition !== null &&
                m.previewNutrition.calories !== null &&
                m.previewNutrition.protein !== null &&
                m.previewNutrition.carbs !== null &&
                m.previewNutrition.fat !== null
            )
            .map((m) => m.previewNutrition)
        );

    res.json({
      rawText: text,
      items: matchedItems,
      mealTotal,
      usedWebSearch,
      webAddedCount,
      elapsedMs: Date.now() - totalStart,
      meta,
      numbersHidden: hideNumbers,
    });
  })
);

// ---------- Save & view meal logs ----------
const SaveLogSchema = z.object({
  date: z.string().regex(DATE_REGEX).optional(),
  meal: z.enum(['breakfast', 'lunch', 'dinner', 'snack']).default('lunch'),
  rawText: z.string().max(1000).optional(),
  items: z
    .array(
      z
        .object({
          foodId: z.string().min(1),
          quantity: z.number().finite().positive().max(5000),
          unit: z.string().trim().min(1).max(40),
          meal: z.enum(['breakfast', 'lunch', 'dinner', 'snack']).optional(),
        })
        .superRefine((val, ctx) => {
          const cap = maxQuantityForUnit(val.unit);
          if (val.quantity > cap) {
            ctx.addIssue({
              code: z.ZodIssueCode.too_big,
              maximum: cap,
              type: 'number',
              inclusive: true,
              path: ['quantity'],
              message: `Quantity for "${val.unit}" must be <= ${cap}.`,
            });
          }
        })
    )
    .min(1)
    .max(30),
});

apiRouter.post(
  '/logs',
  asyncHandler(async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const parsed = SaveLogSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid meal log payload', details: parsed.error.flatten() });
      return;
    }

    const safety = evaluateUserSafety(auth.user);
    const hideNumbers = safety.mode === 'no_numbers';
    const joinedDate = getUserJoinedDate(auth.user);
    const today = todayDateString();
    const date = parsed.data.date ?? today;

    const dateErr = validateLogDate(date, joinedDate, today);
    if (dateErr) {
      res.status(400).json({ error: dateErr });
      return;
    }

    const foodIds = Array.from(new Set(parsed.data.items.map((i) => i.foodId)));
    const dbFoods = await prisma.food.findMany({ where: { id: { in: foodIds } } });
    const foodMap = new Map(dbFoods.map((f) => [f.id, f]));

    for (const item of parsed.data.items) {
      if (!foodMap.has(item.foodId)) {
        res.status(400).json({ error: `Unknown foodId: ${item.foodId}` });
        return;
      }
    }

    const grouped = new Map<MealType, typeof parsed.data.items>();
    for (const item of parsed.data.items) {
      const m = (item.meal ?? parsed.data.meal) as MealType;
      const list = grouped.get(m) ?? [];
      list.push(item);
      grouped.set(m, list);
    }

    const createdLogs = [];
    for (const [meal, mealItems] of grouped.entries()) {
      const log = await prisma.mealLog.create({
        data: {
          userId: auth.user.id,
          date,
          meal,
          rawText: parsed.data.rawText ?? null,
          items: {
            create: mealItems.map((item) => {
              const food = foodMap.get(item.foodId)!;
              const scaled = scaleFoodNutrition(food, item.quantity, item.unit);
              return {
                foodId: food.id,
                foodName: food.name,
                quantity: item.quantity,
                unit: normalizeUnit(item.unit),
                grams: scaled.grams,
                calories: scaled.calories,
                protein: scaled.protein,
                carbs: scaled.carbs,
                fat: scaled.fat,
              };
            }),
          },
        },
        include: { items: { include: { food: true } } },
      });
      createdLogs.push({
        id: log.id,
        date: log.date,
        meal: log.meal,
        items: log.items.map((it) => ({
          id: it.id,
          foodId: it.foodId,
          foodName: it.foodName,
          source: it.food.source,
          quantity: it.quantity,
          unit: it.unit,
          grams: hideNumbers ? null : it.grams,
          calories: hideNumbers ? null : it.calories,
          protein: hideNumbers ? null : it.protein,
          carbs: hideNumbers ? null : it.carbs,
          fat: hideNumbers ? null : it.fat,
        })),
      });
    }

    res.status(201).json({ logs: createdLogs, numbersHidden: hideNumbers });
  })
);

apiRouter.get(
  '/logs',
  asyncHandler(async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const joinedDate = getUserJoinedDate(auth.user);
    const today = todayDateString();
    const rawDate = String(req.query.date ?? today);
    let date = DATE_REGEX.test(rawDate) ? rawDate : today;
    if (date < joinedDate) {
      date = joinedDate;
    } else if (date > today) {
      date = today;
    }
    const safety = evaluateUserSafety(auth.user);
    const hideNumbers = safety.mode === 'no_numbers';

    const logs = await prisma.mealLog.findMany({
      where: { userId: auth.user.id, date },
      include: { items: { include: { food: true } } },
      orderBy: { createdAt: 'asc' },
    });

    const allItems = logs.flatMap((l) => l.items);
    const eatenTotals = sumNutrition(allItems);
    const remaining =
      safety.mode === 'standard' && safety.targets
        ? calculateRemaining(safety.targets, eatenTotals)
        : null;

    const summary = await prisma.dailySummary.findUnique({
      where: {
        userId_date_language: {
          userId: auth.user.id,
          date,
          language: auth.user.language,
        },
      },
    });

    const streakDays = await computeStreakDays(auth.user.id, date);

    res.json({
      date,
      joinedDate,
      language: auth.user.language,
      safety,
      numbersHidden: hideNumbers,
      streakDays,
      targets: safety.targets,
      eaten: hideNumbers ? null : eatenTotals,
      remaining: hideNumbers ? null : remaining,
      itemCount: allItems.length,
      logs: logs.map((log) => ({
        id: log.id,
        date: log.date,
        meal: log.meal,
        rawText: log.rawText,
        createdAt: log.createdAt,
        items: log.items.map((it) => ({
          id: it.id,
          foodId: it.foodId,
          foodName: it.foodName,
          source: it.food.source,
          quantity: it.quantity,
          unit: it.unit,
          grams: hideNumbers ? null : it.grams,
          calories: hideNumbers ? null : it.calories,
          protein: hideNumbers ? null : it.protein,
          carbs: hideNumbers ? null : it.carbs,
          fat: hideNumbers ? null : it.fat,
        })),
      })),
      summary: summary
        ? {
            totalsNote: summary.totalsNote,
            whatWentWell: summary.whatWentWell,
            suggestion: summary.suggestion,
            motivation: summary.motivation,
            source: summary.source,
            language: summary.language,
          }
        : null,
    });
  })
);

apiRouter.delete(
  '/logs/items/:itemId',
  asyncHandler(async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const item = await prisma.mealLogItem.findFirst({
      where: {
        id: String(req.params.itemId),
        mealLog: { userId: auth.user.id },
      },
    });

    if (!item) {
      res.status(404).json({ error: 'Log item not found' });
      return;
    }

    await prisma.mealLogItem.delete({ where: { id: item.id } });
    const remainingCount = await prisma.mealLogItem.count({
      where: { mealLogId: item.mealLogId },
    });
    if (remainingCount === 0) {
      await prisma.mealLog.delete({ where: { id: item.mealLogId } });
    }

    res.json({ deleted: true, itemId: item.id });
  })
);

apiRouter.post(
  '/logs/repeat-yesterday',
  asyncHandler(async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const joinedDate = getUserJoinedDate(auth.user);
    const today = todayDateString();
    const targetDate =
      typeof req.body?.date === 'string' && DATE_REGEX.test(req.body.date)
        ? req.body.date
        : today;
    const dateErr = validateLogDate(targetDate, joinedDate, today);
    if (dateErr) {
      res.status(400).json({ error: dateErr });
      return;
    }
    const yesterday = shiftDateString(targetDate, -1);
    if (yesterday < joinedDate) {
      res.status(404).json({
        error: `No previous day to repeat — you signed up on ${joinedDate}.`,
      });
      return;
    }

    const prevLogs = await prisma.mealLog.findMany({
      where: { userId: auth.user.id, date: yesterday },
      include: { items: { include: { food: true } } },
    });

    const totalItems = prevLogs.reduce((acc, l) => acc + l.items.length, 0);
    if (totalItems === 0) {
      res.status(404).json({ error: `No meals logged yesterday (${yesterday}) to repeat.` });
      return;
    }

    for (const log of prevLogs) {
      if (log.items.length === 0) continue;
      await prisma.mealLog.create({
        data: {
          userId: auth.user.id,
          date: targetDate,
          meal: log.meal,
          rawText: `Repeated from ${yesterday}`,
          items: {
            create: log.items.map((it) => {
              const scaled = scaleFoodNutrition(it.food, it.quantity, it.unit);
              return {
                foodId: it.foodId,
                foodName: it.food.name,
                quantity: it.quantity,
                unit: it.unit,
                grams: scaled.grams,
                calories: scaled.calories,
                protein: scaled.protein,
                carbs: scaled.carbs,
                fat: scaled.fat,
              };
            }),
          },
        },
      });
    }

    res.status(201).json({
      repeated: true,
      fromDate: yesterday,
      toDate: targetDate,
      itemCount: totalItems,
    });
  })
);

// ---------- Saved meals ----------
apiRouter.get(
  '/saved-meals',
  asyncHandler(async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const hideNumbers = evaluateUserSafety(auth.user).mode === 'no_numbers';
    const saved = await prisma.savedMeal.findMany({
      where: { userId: auth.user.id },
      include: { items: { include: { food: true } } },
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      numbersHidden: hideNumbers,
      savedMeals: saved.map((sm) => {
        const computedItems = sm.items.map((it) => {
          const scaled = scaleFoodNutrition(it.food, it.quantity, it.unit);
          return {
            id: it.id,
            foodId: it.foodId,
            foodName: it.food.name,
            quantity: it.quantity,
            unit: it.unit,
            calories: scaled.calories,
            protein: scaled.protein,
            carbs: scaled.carbs,
            fat: scaled.fat,
          };
        });
        const totals = sumNutrition(computedItems);
        return {
          id: sm.id,
          name: sm.name,
          meal: sm.meal,
          totals: hideNumbers ? null : totals,
          items: computedItems.map((it) => ({
            ...it,
            calories: hideNumbers ? null : it.calories,
            protein: hideNumbers ? null : it.protein,
            carbs: hideNumbers ? null : it.carbs,
            fat: hideNumbers ? null : it.fat,
          })),
        };
      }),
    });
  })
);

const SaveMealSchema = z.object({
  name: z.string().trim().min(1).max(80),
  meal: z.enum(['breakfast', 'lunch', 'dinner', 'snack']).default('breakfast'),
  items: z
    .array(
      z
        .object({
          foodId: z.string().min(1),
          quantity: z.number().finite().positive().max(5000),
          unit: z.string().trim().min(1).max(40),
        })
        .superRefine((val, ctx) => {
          const cap = maxQuantityForUnit(val.unit);
          if (val.quantity > cap) {
            ctx.addIssue({
              code: z.ZodIssueCode.too_big,
              maximum: cap,
              type: 'number',
              inclusive: true,
              path: ['quantity'],
              message: `Quantity for "${val.unit}" must be <= ${cap}.`,
            });
          }
        })
    )
    .min(1)
    .max(25),
});

apiRouter.post(
  '/saved-meals',
  asyncHandler(async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const parsed = SaveMealSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid saved meal', details: parsed.error.flatten() });
      return;
    }

    const saved = await prisma.savedMeal.create({
      data: {
        userId: auth.user.id,
        name: parsed.data.name,
        meal: parsed.data.meal,
        items: {
          create: parsed.data.items.map((it) => ({
            foodId: it.foodId,
            quantity: it.quantity,
            unit: normalizeUnit(it.unit),
          })),
        },
      },
      include: { items: { include: { food: true } } },
    });

    res.status(201).json({ savedMeal: saved });
  })
);

apiRouter.delete(
  '/saved-meals/:id',
  asyncHandler(async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const existing = await prisma.savedMeal.findFirst({
      where: { id: String(req.params.id), userId: auth.user.id },
    });
    if (!existing) {
      res.status(404).json({ error: 'Saved meal not found' });
      return;
    }

    await prisma.savedMeal.delete({ where: { id: existing.id } });
    res.json({ deleted: true });
  })
);

apiRouter.post(
  '/saved-meals/:id/log',
  asyncHandler(async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const saved = await prisma.savedMeal.findFirst({
      where: { id: String(req.params.id), userId: auth.user.id },
      include: { items: { include: { food: true } } },
    });
    if (!saved) {
      res.status(404).json({ error: 'Saved meal not found' });
      return;
    }

    const joinedDate = getUserJoinedDate(auth.user);
    const today = todayDateString();
    const date =
      typeof req.body?.date === 'string' && DATE_REGEX.test(req.body.date)
        ? req.body.date
        : today;
    const dateErr = validateLogDate(date, joinedDate, today);
    if (dateErr) {
      res.status(400).json({ error: dateErr });
      return;
    }
    const meal = (
      ['breakfast', 'lunch', 'dinner', 'snack'].includes(req.body?.meal)
        ? req.body.meal
        : saved.meal
    ) as MealType;

    const log = await prisma.mealLog.create({
      data: {
        userId: auth.user.id,
        date,
        meal,
        rawText: `Saved meal: ${saved.name}`,
        items: {
          create: saved.items.map((it) => {
            const scaled = scaleFoodNutrition(it.food, it.quantity, it.unit);
            return {
              foodId: it.foodId,
              foodName: it.food.name,
              quantity: it.quantity,
              unit: it.unit,
              grams: scaled.grams,
              calories: scaled.calories,
              protein: scaled.protein,
              carbs: scaled.carbs,
              fat: scaled.fat,
            };
          }),
        },
      },
      include: { items: true },
    });

    res.status(201).json({ logged: true, logId: log.id, itemCount: log.items.length });
  })
);

// ---------- End-of-day summary ----------
apiRouter.post(
  '/summary',
  asyncHandler(async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const joinedDate = getUserJoinedDate(auth.user);
    const today = todayDateString();
    const date =
      typeof req.body?.date === 'string' && DATE_REGEX.test(req.body.date)
        ? req.body.date
        : today;
    const dateErr = validateLogDate(date, joinedDate, today);
    if (dateErr) {
      res.status(400).json({ error: dateErr });
      return;
    }
    const language = (
      ['en', 'hi', 'te'].includes(req.body?.language) ? req.body.language : auth.user.language
    ) as Language;

    const safety = evaluateUserSafety(auth.user);
    const logs = await prisma.mealLog.findMany({
      where: { userId: auth.user.id, date },
      include: { items: true },
    });

    const allItems = logs.flatMap((l) => l.items);
    const eatenTotals = sumNutrition(allItems);
    const remainingTotals =
      safety.mode === 'standard' && safety.targets
        ? calculateRemaining(safety.targets, eatenTotals)
        : null;
    const foodNames = allItems.map((it) => `${it.quantity} ${it.unit} ${it.foodName}`);

    const { summary, meta } = await generateDailySummaryWithSarvam({
      language,
      safetyMode: safety.mode,
      eaten: eatenTotals,
      targets: safety.targets,
      remaining: remainingTotals,
      foodNames,
      deviceId: auth.user.id,
    });

    // Clear stale cached translations for other languages on this date so switching languages translates the fresh recap
    await prisma.dailySummary.deleteMany({
      where: {
        userId: auth.user.id,
        date,
        language: { not: language },
      },
    });

    await prisma.dailySummary.upsert({
      where: {
        userId_date_language: {
          userId: auth.user.id,
          date,
          language,
        },
      },
      create: {
        userId: auth.user.id,
        date,
        language,
        totalsNote: summary.totalsNote,
        whatWentWell: summary.whatWentWell,
        suggestion: summary.suggestion,
        motivation: summary.motivation,
        source: meta.source,
      },
      update: {
        totalsNote: summary.totalsNote,
        whatWentWell: summary.whatWentWell,
        suggestion: summary.suggestion,
        motivation: summary.motivation,
        source: meta.source,
      },
    });

    res.json({
      date,
      language,
      safetyMode: safety.mode,
      summary: { ...summary, source: meta.source, language },
      meta,
    });
  })
);

const TranslateSummarySchema = z.object({
  date: z.string().regex(DATE_REGEX).optional(),
  fromLanguage: z.enum(['en', 'hi', 'te']).optional(),
  toLanguage: z.enum(['en', 'hi', 'te']),
});

apiRouter.post(
  '/summary/translate',
  asyncHandler(async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const parsed = TranslateSummarySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid translate request', details: parsed.error.flatten() });
      return;
    }

    const joinedDate = getUserJoinedDate(auth.user);
    const today = todayDateString();
    const date = parsed.data.date ?? today;
    const dateErr = validateLogDate(date, joinedDate, today);
    if (dateErr) {
      res.status(400).json({ error: dateErr });
      return;
    }
    const toLanguage = parsed.data.toLanguage as Language;

    // 1. Return cached translation immediately if it already exists for this date & language
    const existingTarget = await prisma.dailySummary.findUnique({
      where: {
        userId_date_language: {
          userId: auth.user.id,
          date,
          language: toLanguage,
        },
      },
    });
    if (existingTarget) {
      res.json({
        date,
        language: toLanguage,
        cached: true,
        summary: {
          totalsNote: existingTarget.totalsNote,
          whatWentWell: existingTarget.whatWentWell,
          suggestion: existingTarget.suggestion,
          motivation: existingTarget.motivation,
          source: existingTarget.source,
          language: existingTarget.language,
        },
      });
      return;
    }

    // 2. Find source summary (requested fromLanguage first, else most recent summary for this date)
    let sourceSummary = parsed.data.fromLanguage
      ? await prisma.dailySummary.findUnique({
          where: {
            userId_date_language: {
              userId: auth.user.id,
              date,
              language: parsed.data.fromLanguage,
            },
          },
        })
      : null;

    if (!sourceSummary) {
      sourceSummary = await prisma.dailySummary.findFirst({
        where: { userId: auth.user.id, date },
        orderBy: { createdAt: 'desc' },
      });
    }

    if (!sourceSummary) {
      res.status(404).json({ error: 'Generate a summary first before translating.' });
      return;
    }

    const safety = evaluateUserSafety(auth.user);
    const { summary: translated, meta } = await translateDailySummaryWithSarvam({
      summary: {
        totalsNote: sourceSummary.totalsNote,
        whatWentWell: sourceSummary.whatWentWell,
        suggestion: sourceSummary.suggestion,
        motivation: sourceSummary.motivation,
      },
      fromLanguage: sourceSummary.language as Language,
      toLanguage,
      safetyMode: safety.mode,
      deviceId: auth.user.id,
    });

    await prisma.dailySummary.upsert({
      where: {
        userId_date_language: {
          userId: auth.user.id,
          date,
          language: toLanguage,
        },
      },
      create: {
        userId: auth.user.id,
        date,
        language: toLanguage,
        totalsNote: translated.totalsNote,
        whatWentWell: translated.whatWentWell,
        suggestion: translated.suggestion,
        motivation: translated.motivation,
        source: meta.source,
      },
      update: {
        totalsNote: translated.totalsNote,
        whatWentWell: translated.whatWentWell,
        suggestion: translated.suggestion,
        motivation: translated.motivation,
        source: meta.source,
      },
    });

    res.json({
      date,
      language: toLanguage,
      cached: false,
      summary: { ...translated, source: meta.source, language: toLanguage },
      meta,
    });
  })
);

// ---------- 7-day history ----------
apiRouter.get(
  '/history',
  asyncHandler(async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const days = Math.min(30, Math.max(1, Number(req.query.days ?? 7)));
    const today = todayDateString();
    const joinedDate = getUserJoinedDate(auth.user);
    const rawEndDate =
      typeof req.query.endDate === 'string' && DATE_REGEX.test(req.query.endDate)
        ? req.query.endDate
        : today;
    const endDate = rawEndDate > today ? today : rawEndDate;
    const safety = evaluateUserSafety(auth.user);
    const hideNumbers = safety.mode === 'no_numbers';

    const dates: string[] = [];
    for (let i = 0; i < days; i++) {
      const candidate = shiftDateString(endDate, -i);
      if (candidate < joinedDate) break; // Never include dates before signup!
      dates.push(candidate);
    }

    const logs = await prisma.mealLog.findMany({
      where: {
        userId: auth.user.id,
        date: { in: dates },
      },
      include: { items: true },
      orderBy: { createdAt: 'asc' },
    });

    const summaries = await prisma.dailySummary.findMany({
      where: {
        userId: auth.user.id,
        date: { in: dates },
        language: auth.user.language,
      },
    });

    const summaryByDate = new Map(summaries.map((s) => [s.date, s]));

    const history = dates.map((date) => {
      const dayLogs = logs.filter((l) => l.date === date);
      const dayItems = dayLogs.flatMap((l) => l.items);
      const totals = sumNutrition(dayItems);
      const daySummary = summaryByDate.get(date);

      return {
        date,
        mealCount: dayLogs.length,
        itemCount: dayItems.length,
        foods: dayItems.map((it) => `${it.quantity} ${it.unit} ${it.foodName}`),
        totals: hideNumbers ? null : totals,
        targetCalories:
          safety.mode === 'standard' && safety.targets ? safety.targets.calories : null,
        hasSummary: Boolean(daySummary),
        motivation: daySummary?.motivation ?? null,
      };
    });

    const streakDays = await computeStreakDays(auth.user.id, endDate);

    res.json({
      days,
      joinedDate,
      streakDays,
      safety,
      numbersHidden: hideNumbers,
      history,
    });
  })
);

// ---------- LLM usage summary (authenticated) ----------
apiRouter.get(
  '/usage',
  asyncHandler(async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const logs = await prisma.llmUsageLog.findMany({
      where: { userId: auth.user.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const totalLiveCalls = await prisma.llmUsageLog.count({ where: { isMock: false } });
    const totals = logs
      .filter((l) => !l.isMock)
      .reduce(
        (acc, l) => ({
          promptTokens: acc.promptTokens + l.promptTokens,
          completionTokens: acc.completionTokens + l.completionTokens,
          totalTokens: acc.totalTokens + l.totalTokens,
        }),
        { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
      );

    res.json({
      sarvamMode: isLiveSarvamEnabled() ? 'live' : 'mock',
      liveCallsUsed: totalLiveCalls,
      maxLiveCalls: config.maxLiveCalls,
      userLiveTokens: totals,
      recent: logs.slice(0, 20),
    });
  })
);
