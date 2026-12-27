export type Sex = 'male' | 'female';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active';
export type Goal = 'lose' | 'maintain' | 'gain';
export type Language = 'en' | 'hi' | 'te';
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export type HealthCondition =
  | 'pregnant'
  | 'breastfeeding'
  | 'kidney_disease'
  | 'diabetes'
  | 'eating_disorder_history';

export type SafetyMode = 'standard' | 'log_only' | 'no_numbers';

export interface ProfileInput {
  age: number;
  sex: Sex;
  heightCm: number;
  weightKg: number;
  activityLevel: ActivityLevel;
  goal: Goal;
  healthConditions: HealthCondition[];
  language: Language;
}

export interface MacroTargets {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  bmr: number;
  tdee: number;
  lossFloorApplied: boolean;
}

export interface SafetyEvaluation {
  mode: SafetyMode;
  bmi: number | null;
  bmiUnderweight: boolean;
  effectiveGoal: Goal;
  lossAllowed: boolean;
  reasons: string[];
  guidanceMessage: string;
  medicalDisclaimer: string;
  targets: MacroTargets | null;
}

export interface FoodNutritionBase {
  unit: string;
  gramsPerUnit: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface ScaledNutrition {
  grams: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  usedFallbackConversion: boolean;
  conversionNote?: string;
}

const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
};

const PROTEIN_G_PER_KG: Record<Goal, number> = {
  maintain: 0.83,
  lose: 1.2,
  gain: 1.6,
};

export const MEDICAL_DISCLAIMER =
  'This app provides general nutrition estimates for informational purposes only and is not medical advice. Sample foods are unverified estimates. Always consult a qualified doctor or registered dietitian for personalized medical or dietary guidance.';

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function round0(value: number): number {
  return Math.round(value);
}

/**
 * Mifflin-St Jeor BMR formula:
 * 10*kg + 6.25*cm - 5*age + 5 (men) / - 161 (women)
 */
export function calculateBMR(weightKg: number, heightCm: number, age: number, sex: Sex): number {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  return sex === 'male' ? base + 5 : base - 161;
}

/**
 * TDEE = BMR * activity multiplier (1.2, 1.375, 1.55, 1.725)
 */
export function calculateTDEE(bmr: number, activityLevel: ActivityLevel): number {
  return bmr * ACTIVITY_MULTIPLIERS[activityLevel];
}

/**
 * BMI = weight (kg) / height (m)^2
 */
export function calculateBMI(weightKg: number, heightCm: number): number {
  if (heightCm <= 0) return 0;
  const heightM = heightCm / 100;
  return weightKg / (heightM * heightM);
}

/**
 * Calculates calorie and macro targets strictly in code (never LLM).
 * - Lose: TDEE - 400, floored at max(BMR, 1200 women / 1500 men)
 * - Maintain: TDEE
 * - Gain: TDEE + 300
 * - Protein g/kg: maintain 0.83, lose 1.2, gain 1.6
 * - Fat: 25% of calories
 * - Carbs: remaining calories
 */
export function calculateTargets(input: {
  age: number;
  sex: Sex;
  heightCm: number;
  weightKg: number;
  activityLevel: ActivityLevel;
  goal: Goal;
}): MacroTargets {
  const bmrRaw = calculateBMR(input.weightKg, input.heightCm, input.age, input.sex);
  const tdeeRaw = calculateTDEE(bmrRaw, input.activityLevel);

  let targetCaloriesRaw = tdeeRaw;
  let lossFloorApplied = false;

  if (input.goal === 'lose') {
    const sexFloor = input.sex === 'female' ? 1200 : 1500;
    const floor = Math.max(bmrRaw, sexFloor);
    const candidate = tdeeRaw - 400;
    if (candidate < floor) {
      targetCaloriesRaw = floor;
      lossFloorApplied = true;
    } else {
      targetCaloriesRaw = candidate;
    }
  } else if (input.goal === 'gain') {
    targetCaloriesRaw = tdeeRaw + 300;
  }

  const calories = round0(targetCaloriesRaw);
  const protein = round1(input.weightKg * PROTEIN_G_PER_KG[input.goal]);
  const fatCalories = calories * 0.25;
  const fat = round1(fatCalories / 9);
  const remainingCalories = Math.max(0, calories - protein * 4 - fat * 9);
  const carbs = round1(remainingCalories / 4);

  return {
    calories,
    protein,
    carbs,
    fat,
    bmr: round0(bmrRaw),
    tdee: round0(tdeeRaw),
    lossFloorApplied,
  };
}

/**
 * Evaluates safety rules and computes targets only when safe to do so.
 *
 * Rules:
 * - Eating disorder history -> no calorie tracking or numbers anywhere.
 * - Under 18, pregnant, breastfeeding, kidney disease, or diabetes ->
 *   no targets, food log only, suggest a doctor or dietitian.
 * - BMI under 18.5 -> no weight-loss goal (overrides to maintain if requested).
 */
export function evaluateSafetyAndTargets(profile: ProfileInput): SafetyEvaluation {
  const conditions = new Set<HealthCondition>(profile.healthConditions ?? []);
  const bmiRaw = calculateBMI(profile.weightKg, profile.heightCm);
  const bmi = bmiRaw > 0 ? round1(bmiRaw) : null;
  const bmiUnderweight = bmi !== null && bmi < 18.5;

  const reasons: string[] = [];

  if (conditions.has('eating_disorder_history')) {
    reasons.push('eating_disorder_history');
    return {
      mode: 'no_numbers',
      bmi: null, // hide body/number metrics completely
      bmiUnderweight: false,
      effectiveGoal: 'maintain',
      lossAllowed: false,
      reasons,
      guidanceMessage:
        'Your profile indicates a history of an eating disorder. Calorie counts, macro numbers, and targets are turned off to keep this space gentle and supportive. You can record meals qualitatively without numbers. Please consider speaking with a qualified doctor, dietitian, or therapist for personalized support.',
      medicalDisclaimer: MEDICAL_DISCLAIMER,
      targets: null,
    };
  }

  const logOnlyConditions: Array<{ key: HealthCondition; label: string }> = [
    { key: 'pregnant', label: 'pregnancy' },
    { key: 'breastfeeding', label: 'breastfeeding' },
    { key: 'kidney_disease', label: 'kidney disease' },
    { key: 'diabetes', label: 'diabetes' },
  ];

  const triggeredLabels: string[] = [];
  if (profile.age < 18) {
    reasons.push('under_18');
    triggeredLabels.push('age under 18');
  }
  for (const cond of logOnlyConditions) {
    if (conditions.has(cond.key)) {
      reasons.push(cond.key);
      triggeredLabels.push(cond.label);
    }
  }

  if (reasons.length > 0) {
    return {
      mode: 'log_only',
      bmi,
      bmiUnderweight,
      effectiveGoal: profile.goal === 'lose' && bmiUnderweight ? 'maintain' : profile.goal,
      lossAllowed: false,
      reasons,
      guidanceMessage: `Because of ${triggeredLabels.join(', ')}, calorie and macro targets are disabled. You can still use this app as a simple food log and share it with a qualified doctor or registered dietitian who can set safe, individualized guidance for you.`,
      medicalDisclaimer: MEDICAL_DISCLAIMER,
      targets: null,
    };
  }

  const lossAllowed = !bmiUnderweight;
  const effectiveGoal: Goal = profile.goal === 'lose' && bmiUnderweight ? 'maintain' : profile.goal;
  if (bmiUnderweight && profile.goal === 'lose') {
    reasons.push('bmi_under_18_5_no_loss');
  }

  const targets = calculateTargets({
    age: profile.age,
    sex: profile.sex,
    heightCm: profile.heightCm,
    weightKg: profile.weightKg,
    activityLevel: profile.activityLevel,
    goal: effectiveGoal,
  });

  let guidanceMessage = '';
  if (bmiUnderweight && profile.goal === 'lose') {
    guidanceMessage =
      'Your BMI is under 18.5, so weight-loss goals are not available. We set your plan to maintenance instead. Please consider checking in with a doctor or dietitian before changing your weight.';
  } else if (targets.lossFloorApplied) {
    const sexFloor = profile.sex === 'female' ? 1200 : 1500;
    guidanceMessage = `For safety, your daily target was kept at ${targets.calories} kcal (never below your BMR of ${targets.bmr} kcal or ${sexFloor} kcal).`;
  }

  return {
    mode: 'standard',
    bmi,
    bmiUnderweight,
    effectiveGoal,
    lossAllowed,
    reasons,
    guidanceMessage,
    medicalDisclaimer: MEDICAL_DISCLAIMER,
    targets,
  };
}

/**
 * Normalizes unit strings from English/Hindi/Telugu/mixed input into canonical unit keys.
 */
export function normalizeUnit(rawUnit: string): string {
  const u = (rawUnit ?? '').trim().toLowerCase();
  if (!u) return 'serving';

  const map: Record<string, string> = {
    g: 'g',
    gm: 'g',
    gms: 'g',
    gram: 'g',
    grams: 'g',
    ग्राम: 'g',
    గ్రాము: 'g',
    గ్రాములు: 'g',
    kg: 'kg',
    kilogram: 'kg',
    kilograms: 'kg',
    ml: 'ml',
    milliliter: 'ml',
    millilitre: 'ml',
    l: 'l',
    liter: 'l',
    litre: 'l',
    katori: 'katori',
    katoris: 'katori',
    कटोरी: 'katori',
    कटोरियाँ: 'katori',
    कटोरिया: 'katori',
    ginne: 'katori',
    గిన్నె: 'katori',
    గిన్నెలు: 'katori',
    bowl: 'bowl',
    bowls: 'bowl',
    cup: 'cup',
    cups: 'cup',
    कप: 'cup',
    కప్పు: 'cup',
    కప్పులు: 'cup',
    glass: 'glass',
    glasses: 'glass',
    गिलास: 'glass',
    గ్లాస్: 'glass',
    గ్లాసు: 'glass',
    గ్లాసులు: 'glass',
    piece: 'piece',
    pieces: 'piece',
    pc: 'piece',
    pcs: 'piece',
    nos: 'piece',
    no: 'piece',
    number: 'piece',
    pi: 'piece',
    slice: 'slice',
    slices: 'slice',
    roti: 'piece',
    rotis: 'piece',
    chapati: 'piece',
    chapatis: 'piece',
    idli: 'piece',
    idlis: 'piece',
    dosa: 'piece',
    dosas: 'piece',
    egg: 'piece',
    eggs: 'piece',
    tbsp: 'tbsp',
    tablespoon: 'tbsp',
    tablespoons: 'tbsp',
    tsp: 'tsp',
    teaspoon: 'tsp',
    teaspoons: 'tsp',
    spoon: 'tbsp',
    spoons: 'tbsp',
    chammach: 'tbsp',
    चम्मच: 'tbsp',
    చెంచా: 'tbsp',
    plate: 'plate',
    plates: 'plate',
    प्लेट: 'plate',
    ప్లేట్: 'plate',
    serving: 'serving',
    servings: 'serving',
    portion: 'serving',
    portions: 'serving',
    scoop: 'scoop',
    scoops: 'scoop',
  };

  return map[u] ?? u;
}

/**
 * Standard approximate gram weights for household units when converting
 * between a user-entered unit and a food's default unit.
 */
const APPROX_UNIT_GRAMS: Record<string, number> = {
  g: 1,
  kg: 1000,
  ml: 1,
  l: 1000,
  tsp: 5,
  tbsp: 15,
  katori: 150,
  cup: 170,
  glass: 250,
  bowl: 200,
  plate: 250,
};

/**
 * Scales a food's nutrition values for a requested quantity and unit.
 * Uses exact default unit multiplier when units match, gram ratio for g/kg/ml/l,
 * and standard household unit approximations when converting e.g. bowl <-> katori.
 */
export function scaleFoodNutrition(
  food: FoodNutritionBase,
  quantity: number,
  requestedUnit?: string
): ScaledNutrition {
  const safeQty = Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
  const foodUnit = normalizeUnit(food.unit);
  const reqUnit = normalizeUnit(requestedUnit || food.unit);

  let multiplier = safeQty;
  let usedFallbackConversion = false;
  let conversionNote: string | undefined;

  if (reqUnit === foodUnit) {
    multiplier = safeQty;
  } else if (food.gramsPerUnit > 0 && reqUnit in APPROX_UNIT_GRAMS) {
    const approxGrams = safeQty * APPROX_UNIT_GRAMS[reqUnit];
    multiplier = approxGrams / food.gramsPerUnit;
    if (reqUnit === 'g' || reqUnit === 'kg') {
      usedFallbackConversion = false;
    } else if (reqUnit === 'ml' || reqUnit === 'l') {
      usedFallbackConversion = true;
      conversionNote = `Assumed 1 ml ≈ 1 g to convert ${safeQty} ${reqUnit} into ${food.unit}.`;
    } else {
      usedFallbackConversion = true;
      conversionNote = `Approximated 1 ${reqUnit} ≈ ${APPROX_UNIT_GRAMS[reqUnit]} g (default unit: 1 ${food.unit} = ${food.gramsPerUnit} g).`;
    }
  } else if (
    (reqUnit === 'piece' || reqUnit === 'serving' || reqUnit === 'slice') &&
    (foodUnit === 'piece' || foodUnit === 'serving' || foodUnit === 'slice')
  ) {
    multiplier = safeQty;
    usedFallbackConversion = true;
    conversionNote = `Treated ${safeQty} ${reqUnit} as ${safeQty} ${food.unit}.`;
  } else {
    multiplier = safeQty;
    usedFallbackConversion = true;
    conversionNote = `Could not convert "${reqUnit}" to "${foodUnit}"; counted as ${safeQty} ${food.unit}. Please adjust if needed.`;
  }

  return {
    grams: round1(food.gramsPerUnit * multiplier),
    calories: round0(food.calories * multiplier),
    protein: round1(food.protein * multiplier),
    carbs: round1(food.carbs * multiplier),
    fat: round1(food.fat * multiplier),
    usedFallbackConversion,
    conversionNote,
  };
}

export interface DailyTotals {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export function sumNutrition(
  items: Array<{ calories: number; protein: number; carbs: number; fat: number }>
): DailyTotals {
  return items.reduce<DailyTotals>(
    (acc, item) => ({
      calories: round0(acc.calories + item.calories),
      protein: round1(acc.protein + item.protein),
      carbs: round1(acc.carbs + item.carbs),
      fat: round1(acc.fat + item.fat),
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0 }
  );
}

export function calculateRemaining(targets: MacroTargets, eaten: DailyTotals): DailyTotals {
  return {
    calories: round0(targets.calories - eaten.calories),
    protein: round1(targets.protein - eaten.protein),
    carbs: round1(targets.carbs - eaten.carbs),
    fat: round1(targets.fat - eaten.fat),
  };
}
