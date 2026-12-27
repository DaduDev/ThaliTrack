import { describe, it, expect } from 'vitest';
import {
  calculateBMI,
  calculateBMR,
  calculateRemaining,
  calculateTargets,
  calculateTDEE,
  evaluateSafetyAndTargets,
  normalizeUnit,
  scaleFoodNutrition,
  sumNutrition,
} from '../nutrition';
import { matchFoodCandidates, MATCH_CONFIDENCE_THRESHOLD } from '../foodMatcher';
import {
  DailySummarySchema,
  isMacroEstimatePlausible,
  mockParseFoodText,
  ParsedFoodResponseSchema,
} from '../sarvam';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  normalizeEmail,
  verifyPassword,
} from '../auth';

describe('BMR / TDEE / macro calculations', () => {
  it('computes Mifflin-St Jeor BMR accurately for men and women', () => {
    // Man: 70 kg, 175 cm, 30 yrs => 700 + 1093.75 - 150 + 5 = 1648.75
    expect(calculateBMR(70, 175, 30, 'male')).toBeCloseTo(1648.75, 2);
    // Woman: 60 kg, 160 cm, 28 yrs => 600 + 1000 - 140 - 161 = 1299
    expect(calculateBMR(60, 160, 28, 'female')).toBeCloseTo(1299, 2);
  });

  it('computes TDEE for all 4 activity multipliers', () => {
    const bmr = 1600;
    expect(calculateTDEE(bmr, 'sedentary')).toBeCloseTo(1920, 2);
    expect(calculateTDEE(bmr, 'light')).toBeCloseTo(2200, 2);
    expect(calculateTDEE(bmr, 'moderate')).toBeCloseTo(2480, 2);
    expect(calculateTDEE(bmr, 'active')).toBeCloseTo(2760, 2);
  });

  it('calculates maintain target, protein 0.83g/kg, fat 25%, carbs remainder', () => {
    const res = calculateTargets({
      age: 30,
      sex: 'male',
      heightCm: 175,
      weightKg: 70,
      activityLevel: 'moderate',
      goal: 'maintain',
    });
    // BMR = 1648.75, TDEE = 2555.5625 => 2556 kcal
    expect(res.calories).toBe(2556);
    expect(res.protein).toBeCloseTo(58.1, 1);
    expect(res.fat).toBeCloseTo((2556 * 0.25) / 9, 1);
    const expectedCarbs = Math.round(((2556 - res.protein * 4 - res.fat * 9) / 4) * 10) / 10;
    expect(res.carbs).toBe(expectedCarbs);
    expect(res.lossFloorApplied).toBe(false);
  });

  it('calculates gain muscle target (+300 kcal, protein 1.6g/kg)', () => {
    const res = calculateTargets({
      age: 25,
      sex: 'male',
      heightCm: 180,
      weightKg: 75,
      activityLevel: 'light',
      goal: 'gain',
    });
    // BMR = 750 + 1125 - 125 + 5 = 1755, TDEE = 2413.125, gain = 2713
    expect(res.calories).toBe(2713);
    expect(res.protein).toBe(120);
  });

  it('applies weight-loss floor at max(BMR, 1200) for women', () => {
    // Woman: 50kg, 155cm, 35yrs, sedentary
    // BMR = 500 + 968.75 - 175 - 161 = 1132.75
    // TDEE = 1359.3, TDEE - 400 = 959.3 -> floor = max(1132.75, 1200) = 1200
    const res = calculateTargets({
      age: 35,
      sex: 'female',
      heightCm: 155,
      weightKg: 50,
      activityLevel: 'sedentary',
      goal: 'lose',
    });
    expect(res.calories).toBe(1200);
    expect(res.lossFloorApplied).toBe(true);
  });

  it('applies weight-loss floor at BMR when BMR > sex floor', () => {
    // Man: 90kg, 180cm, 30yrs, sedentary
    // BMR = 900 + 1125 - 150 + 5 = 1880
    // TDEE = 2256, TDEE - 400 = 1856 -> floor = max(1880, 1500) = 1880
    const res = calculateTargets({
      age: 30,
      sex: 'male',
      heightCm: 180,
      weightKg: 90,
      activityLevel: 'sedentary',
      goal: 'lose',
    });
    expect(res.calories).toBe(1880);
    expect(res.lossFloorApplied).toBe(true);
    expect(res.protein).toBe(108); // 90 * 1.2
  });

  it('computes totals and remaining macros accurately', () => {
    const targets = calculateTargets({
      age: 30,
      sex: 'male',
      heightCm: 175,
      weightKg: 70,
      activityLevel: 'light',
      goal: 'maintain',
    });
    const eaten = sumNutrition([
      { calories: 240, protein: 7.2, carbs: 44, fat: 4.4 },
      { calories: 165, protein: 8, carbs: 20, fat: 5.5 },
    ]);
    expect(eaten.calories).toBe(405);
    const rem = calculateRemaining(targets, eaten);
    expect(rem.calories).toBe(targets.calories - 405);
    expect(rem.protein).toBeCloseTo(targets.protein - 15.2, 1);
  });
});

describe('Safety rules', () => {
  const baseProfile = {
    age: 28,
    sex: 'female' as const,
    heightCm: 162,
    weightKg: 58,
    activityLevel: 'light' as const,
    goal: 'lose' as const,
    healthConditions: [] as const,
    language: 'en' as const,
  };

  it('disables targets for under 18', () => {
    const res = evaluateSafetyAndTargets({ ...baseProfile, age: 16, healthConditions: [] });
    expect(res.mode).toBe('log_only');
    expect(res.targets).toBeNull();
    expect(res.guidanceMessage.toLowerCase()).toContain('doctor');
  });

  it.each(['pregnant', 'breastfeeding', 'kidney_disease', 'diabetes'] as const)(
    'disables targets for %s',
    (condition) => {
      const res = evaluateSafetyAndTargets({ ...baseProfile, healthConditions: [condition] });
      expect(res.mode).toBe('log_only');
      expect(res.targets).toBeNull();
      expect(res.reasons).toContain(condition);
    }
  );

  it('turns off all calorie/macro numbers for eating disorder history', () => {
    const res = evaluateSafetyAndTargets({
      ...baseProfile,
      healthConditions: ['eating_disorder_history'],
    });
    expect(res.mode).toBe('no_numbers');
    expect(res.targets).toBeNull();
    expect(res.bmi).toBeNull();
  });

  it('prevents weight-loss goal when BMI < 18.5', () => {
    // 45 kg, 165 cm => BMI 16.5
    expect(calculateBMI(45, 165)).toBeLessThan(18.5);
    const res = evaluateSafetyAndTargets({
      ...baseProfile,
      heightCm: 165,
      weightKg: 45,
      goal: 'lose',
      healthConditions: [],
    });
    expect(res.mode).toBe('standard');
    expect(res.bmiUnderweight).toBe(true);
    expect(res.lossAllowed).toBe(false);
    expect(res.effectiveGoal).toBe('maintain');
  });
});

describe('Unit normalization and conversion', () => {
  const dal = {
    unit: 'katori',
    gramsPerUnit: 150,
    calories: 165,
    protein: 8,
    carbs: 20,
    fat: 5.5,
  };

  it('normalizes multilingual unit strings', () => {
    expect(normalizeUnit('कटोरी')).toBe('katori');
    expect(normalizeUnit('గిన్నెలు')).toBe('katori');
    expect(normalizeUnit('గ్లాస్')).toBe('glass');
    expect(normalizeUnit('gms')).toBe('g');
    expect(normalizeUnit('rotis')).toBe('piece');
  });

  it('scales exact matching unit', () => {
    const s = scaleFoodNutrition(dal, 2, 'katori');
    expect(s.grams).toBe(300);
    expect(s.calories).toBe(330);
    expect(s.protein).toBe(16);
    expect(s.usedFallbackConversion).toBe(false);
  });

  it('converts grams to default unit accurately', () => {
    const s = scaleFoodNutrition(dal, 75, 'g');
    expect(s.grams).toBe(75);
    expect(s.calories).toBe(83); // round(82.5)
    expect(s.protein).toBe(4);
    expect(s.usedFallbackConversion).toBe(false);
  });

  it('converts bowl to katori with approximation flag', () => {
    const s = scaleFoodNutrition(dal, 1, 'bowl');
    // 1 bowl ≈ 200g => 200/150 = 1.3333x
    expect(s.grams).toBe(200);
    expect(s.calories).toBe(220);
    expect(s.usedFallbackConversion).toBe(true);
    expect(s.conversionNote).toBeTruthy();
  });

  it('converts kg to grams', () => {
    const s = scaleFoodNutrition(dal, 0.3, 'kg');
    expect(s.grams).toBe(300);
    expect(s.calories).toBe(330);
  });
});

describe('Food alias matcher & mock Sarvam parser', () => {
  const sampleFoods = [
    {
      id: '1',
      name: 'Whole Wheat Roti (Chapati)',
      aliases: JSON.stringify(['roti', 'chapati', 'रोटी', 'రొట్టె']),
      unit: 'piece',
      gramsPerUnit: 40,
      calories: 120,
      protein: 3.6,
      carbs: 22,
      fat: 2.2,
      source: 'unverified_sample',
    },
    {
      id: '2',
      name: 'Dal Tadka (Yellow Lentils)',
      aliases: JSON.stringify(['dal', 'pappu', 'दाल', 'పప్పు']),
      unit: 'katori',
      gramsPerUnit: 150,
      calories: 165,
      protein: 8,
      carbs: 20,
      fat: 5.5,
      source: 'unverified_sample',
    },
    {
      id: '3',
      name: 'Idli',
      aliases: JSON.stringify(['idli', 'idly', 'इडली', 'ఇడ్లీ']),
      unit: 'piece',
      gramsPerUnit: 50,
      calories: 58,
      protein: 2,
      carbs: 12,
      fat: 0.4,
      source: 'unverified_sample',
    },
    {
      id: '4',
      name: 'Boiled Egg',
      aliases: JSON.stringify(['egg', 'boiled egg', 'anda', 'guddu']),
      unit: 'piece',
      gramsPerUnit: 50,
      calories: 78,
      protein: 6.3,
      carbs: 0.6,
      fat: 5.3,
      source: 'unverified_sample',
    },
    {
      id: '5',
      name: 'Egg Omelette (2 eggs)',
      aliases: JSON.stringify(['omelette', 'omlette', 'egg omelette', 'anda omelette']),
      unit: 'serving',
      gramsPerUnit: 110,
      calories: 210,
      protein: 13,
      carbs: 2,
      fat: 16.5,
      source: 'unverified_sample',
    },
  ];

  it('matches English, Hindi, Telugu, and typos', () => {
    expect(matchFoodCandidates('रोटी', sampleFoods)[0]?.food.id).toBe('1');
    expect(matchFoodCandidates('పప్పు', sampleFoods)[0]?.food.id).toBe('2');
    expect(matchFoodCandidates('chappati', sampleFoods)[0]?.score).toBeGreaterThanOrEqual(
      MATCH_CONFIDENCE_THRESHOLD
    );
    expect(matchFoodCandidates('iddli', sampleFoods)[0]?.food.id).toBe('3');
    expect(matchFoodCandidates('egg omlete', sampleFoods)[0]?.food.id).toBe('5');
  });

  it('returns low/no match for unknown foods', () => {
    const res = matchFoodCandidates('avocado sushi roll', sampleFoods);
    const best = res[0]?.score ?? 0;
    expect(best).toBeLessThan(MATCH_CONFIDENCE_THRESHOLD);
  });

  it('mock parser returns schema-valid JSON for English, Hindi, Telugu, mixed', () => {
    const en = mockParseFoodText('2 roti and 1 katori dal for dinner');
    const hi = mockParseFoodText('सुबह 2 इडली और 1 कप चाय');
    const te = mockParseFoodText('రెండు ఇడ్లీ మరియు ఒక కప్పు కాఫీ టిఫిన్');
    const empty = mockParseFoodText('   ');

    expect(ParsedFoodResponseSchema.parse({ items: en }).items.length).toBeGreaterThanOrEqual(2);
    expect(ParsedFoodResponseSchema.parse({ items: hi }).items.length).toBeGreaterThanOrEqual(2);
    expect(ParsedFoodResponseSchema.parse({ items: te }).items.length).toBeGreaterThanOrEqual(2);
    expect(empty).toEqual([]);
  });

  it('rejects empty or placeholder "..." strings in DailySummarySchema', () => {
    expect(() =>
      DailySummarySchema.parse({
        totalsNote: '...',
        whatWentWell: '...',
        suggestion: '...',
        motivation: '...',
      })
    ).toThrow();
    expect(() =>
      DailySummarySchema.parse({
        totalsNote: '',
        whatWentWell: '',
        suggestion: '',
        motivation: '',
      })
    ).toThrow();
    const ok = DailySummarySchema.parse({
      totalsNote: 'Today: 1450 / 2000 kcal.',
      whatWentWell: 'You logged balanced Indian meals.',
      suggestion: 'Add a cup of curd for extra protein.',
      motivation: 'Small steady habits add up over time.',
    });
    expect(ok.totalsNote).toContain('1450');
  });

  it('validates web-verified macro plausibility', () => {
    expect(isMacroEstimatePlausible({ calories: 220, protein: 12, carbs: 20, fat: 10 })).toBe(true);
    expect(isMacroEstimatePlausible({ calories: 500, protein: 0, carbs: 0, fat: 0 })).toBe(false);
    expect(isMacroEstimatePlausible({ calories: 900, protein: 5, carbs: 10, fat: 2 })).toBe(false);
  });

  it('hashes/verifies passwords and creates distinct session token hashes', () => {
    expect(normalizeEmail('  Arjun@Example.COM ')).toBe('arjun@example.com');
    const h1 = hashPassword('superSecret123');
    const h2 = hashPassword('superSecret123');
    expect(h1).not.toBe(h2); // unique random salt per hash
    expect(verifyPassword('superSecret123', h1)).toBe(true);
    expect(verifyPassword('wrongPassword', h1)).toBe(false);

    const t1 = generateSessionToken();
    const t2 = generateSessionToken();
    expect(t1).not.toBe(t2);
    expect(hashSessionToken(t1)).not.toBe(t1);
    expect(hashSessionToken(t1)).toBe(hashSessionToken(t1));
  });

  it('allows large gram/ml quantities while capping countable units at 100', () => {
    expect(
      ParsedFoodResponseSchema.parse({
        items: [
          { food: 'chicken curry', quantity: 250, unit: 'g', meal: 'dinner' },
          { food: 'milk', quantity: 500, unit: 'ml', meal: 'breakfast' },
        ],
      }).items.length
    ).toBe(2);

    expect(() =>
      ParsedFoodResponseSchema.parse({
        items: [{ food: 'roti', quantity: 250, unit: 'piece', meal: 'dinner' }],
      })
    ).toThrow();
  });
});
