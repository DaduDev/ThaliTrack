import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { config, isLiveSarvamEnabled } from '../config';
import { prisma } from './prisma';
import {
  DailyTotals,
  Language,
  MacroTargets,
  MealType,
  SafetyMode,
  normalizeUnit,
} from './nutrition';
import { WebSnippet } from './webSearch';

const WEIGHT_OR_VOL_UNITS = new Set(['g', 'gm', 'gms', 'gram', 'grams', 'ml', 'milliliter', 'millilitre', 'ग्राम', 'గ్రాము', 'గ్రాములు']);

export function maxQuantityForUnit(unit: string): number {
  const norm = (unit ?? '').trim().toLowerCase();
  return WEIGHT_OR_VOL_UNITS.has(norm) ? 5000 : 100;
}

export const ParsedFoodItemSchema = z
  .object({
    food: z.string().trim().min(1).max(120),
    quantity: z.number().finite().positive().max(5000),
    unit: z.string().trim().min(1).max(40),
    meal: z.enum(['breakfast', 'lunch', 'dinner', 'snack']),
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
        message: `Quantity for "${val.unit}" must be less than or equal to ${cap}.`,
      });
    }
  });

export const ParsedFoodResponseSchema = z.object({
  items: z.array(ParsedFoodItemSchema).max(25),
});

export type ParsedFoodItem = z.infer<typeof ParsedFoodItemSchema>;

const PLACEHOLDER_REGEX = /^[\s.…\-_]+$/;

const nonPlaceholderString = (minLen: number, maxLen: number) =>
  z
    .string()
    .trim()
    .min(minLen)
    .max(maxLen)
    .refine((val) => !PLACEHOLDER_REGEX.test(val), {
      message: 'Summary field cannot be placeholder punctuation.',
    });

export const DailySummarySchema = z.object({
  totalsNote: nonPlaceholderString(8, 400),
  whatWentWell: nonPlaceholderString(8, 400),
  suggestion: nonPlaceholderString(8, 400),
  motivation: nonPlaceholderString(8, 300),
});

export type DailySummaryOutput = z.infer<typeof DailySummarySchema>;

export interface LlmMeta {
  source: 'mock' | 'sarvam-105b' | 'fallback';
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
}

const FOOD_PARSE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          food: { type: 'string' },
          quantity: { type: 'number' },
          unit: { type: 'string' },
          meal: { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack'] },
        },
        required: ['food', 'quantity', 'unit', 'meal'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
};

const SUMMARY_JSON_SCHEMA = {
  type: 'object',
  properties: {
    totalsNote: { type: 'string' },
    whatWentWell: { type: 'string' },
    suggestion: { type: 'string' },
    motivation: { type: 'string' },
  },
  required: ['totalsNote', 'whatWentWell', 'suggestion', 'motivation'],
  additionalProperties: false,
};

async function appendUsageFile(record: Record<string, unknown>): Promise<void> {
  try {
    await fs.mkdir(path.dirname(config.usageLogPath), { recursive: true });
    await fs.appendFile(config.usageLogPath, `${JSON.stringify(record)}\n`, 'utf8');
  } catch {
    // Non-fatal file logging error
  }
}

async function logUsage(entry: {
  deviceId?: string;
  endpoint: 'parse_food' | 'verify_web_food' | 'daily_summary' | 'translate_summary';
  model: string;
  isMock: boolean;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
  success: boolean;
  errorMessage?: string;
}): Promise<void> {
  try {
    await prisma.llmUsageLog.create({
      data: {
        userId: entry.deviceId ?? null,
        endpoint: entry.endpoint,
        model: entry.model,
        isMock: entry.isMock,
        promptTokens: entry.promptTokens,
        completionTokens: entry.completionTokens,
        totalTokens: entry.totalTokens,
        latencyMs: entry.latencyMs,
        success: entry.success,
        errorMessage: entry.errorMessage,
      },
    });
  } catch {
    // Non-fatal DB logging error (e.g. unit test without DB)
  }
  if (!entry.isMock) {
    await appendUsageFile({ ...entry, timestamp: new Date().toISOString() });
  }
}

export async function getLiveCallCount(): Promise<number> {
  try {
    return await prisma.llmUsageLog.count({ where: { isMock: false } });
  } catch {
    return 0;
  }
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  // Direct parse first
  try {
    return JSON.parse(trimmed);
  } catch {
    // Strip markdown code fences if a model ever wraps JSON
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch?.[1]) {
      return JSON.parse(fenceMatch[1].trim());
    }
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error('Response did not contain valid JSON');
  }
}

async function callSarvamChat(params: {
  deviceId?: string;
  endpoint: 'parse_food' | 'verify_web_food' | 'daily_summary' | 'translate_summary';
  systemPrompt: string;
  userPrompt: string;
  jsonSchemaName: string;
  jsonSchema: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number;
}): Promise<{
  parsed: unknown;
  meta: LlmMeta;
}> {
  const liveCount = await getLiveCallCount();
  if (liveCount >= config.maxLiveCalls) {
    throw new Error(`Live Sarvam call budget reached (${liveCount}/${config.maxLiveCalls}).`);
  }

  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.sarvamTimeoutMs);

  const body = {
    model: config.sarvamModel,
    messages: [
      { role: 'system', content: params.systemPrompt },
      { role: 'user', content: params.userPrompt },
    ],
    temperature: params.temperature ?? 0.1,
    max_tokens: params.maxTokens ?? 1024,
    reasoning_effort: null,
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: params.jsonSchemaName,
        strict: true,
        schema: params.jsonSchema,
      },
    },
  };

  try {
    const response = await fetch(config.sarvamApiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': config.sarvamApiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const latencyMs = Date.now() - start;

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      const message = `Sarvam API HTTP ${response.status}: ${errorText.slice(0, 300)}`;
      await logUsage({
        deviceId: params.deviceId,
        endpoint: params.endpoint,
        model: config.sarvamModel,
        isMock: false,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        latencyMs,
        success: false,
        errorMessage: message,
      });
      throw new Error(message);
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
    };

    const content = payload.choices?.[0]?.message?.content ?? '';
    const promptTokens = payload.usage?.prompt_tokens ?? 0;
    const completionTokens = payload.usage?.completion_tokens ?? 0;
    const totalTokens = payload.usage?.total_tokens ?? promptTokens + completionTokens;

    let parsed: unknown;
    try {
      parsed = extractJsonObject(content);
    } catch (parseErr) {
      const message = `Invalid JSON from Sarvam: ${(parseErr as Error).message}`;
      await logUsage({
        deviceId: params.deviceId,
        endpoint: params.endpoint,
        model: config.sarvamModel,
        isMock: false,
        promptTokens,
        completionTokens,
        totalTokens,
        latencyMs,
        success: false,
        errorMessage: message,
      });
      throw new Error(message);
    }

    await logUsage({
      deviceId: params.deviceId,
      endpoint: params.endpoint,
      model: config.sarvamModel,
      isMock: false,
      promptTokens,
      completionTokens,
      totalTokens,
      latencyMs,
      success: true,
    });

    return {
      parsed,
      meta: {
        source: 'sarvam-105b',
        promptTokens,
        completionTokens,
        totalTokens,
        latencyMs,
      },
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    if ((err as Error).name === 'AbortError') {
      const message = `Sarvam API timed out after ${config.sarvamTimeoutMs}ms`;
      await logUsage({
        deviceId: params.deviceId,
        endpoint: params.endpoint,
        model: config.sarvamModel,
        isMock: false,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        latencyMs,
        success: false,
        errorMessage: message,
      });
      throw new Error(message);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Deterministic mock parser for Phase 1 & offline testing.
 * Handles English, Hindi, Telugu, and mixed text with quantities/units/meal keywords.
 */
export function mockParseFoodText(text: string, defaultMeal: MealType = 'lunch'): ParsedFoodItem[] {
  const cleaned = text.trim();
  if (!cleaned) return [];

  // Detect meal keyword if explicitly mentioned
  let meal: MealType = defaultMeal;
  const lower = cleaned.toLowerCase();
  if (/(breakfast|morning|subah|nashta|नाश्ता|सुबह|టిఫిన్|ఉదయం)/.test(lower)) {
    meal = 'breakfast';
  } else if (/(lunch|afternoon|dopahar|दोपहर|లంచ్|మధ్యాహ్నం)/.test(lower)) {
    meal = 'lunch';
  } else if (/(dinner|night|raat|रात|డिनर|డిన్నర్|రాత్రి)/.test(lower)) {
    meal = 'dinner';
  } else if (/(snack|evening|shaam|tea time|शाम|స్నాక్|సాయంత్రం)/.test(lower)) {
    meal = 'snack';
  }

  // Strip common filler words for meal declarations
  const stripped = cleaned
    .replace(
      /\b(i had|i ate|ate|had|for breakfast|for lunch|for dinner|for snack|breakfast|lunch|dinner|snack|in the morning|at night|today)\b/gi,
      ' '
    )
    .replace(/(मैंने|आज|सुबह|नाश्ते में|नाश्ता|दोपहर|रात|को|खाया|खाई|खाए|पिया|పీ|తిన్నాను|తాగాను|ఉదయం|మధ్యాహ్నం|రాత్రి|టిఫిన్|లంచ్|డిన్నర్)/g, ' ')
    .trim();

  // Split by common separators in English, Hindi ("और"), Telugu ("మరియు")
  const chunks = stripped
    .split(/(?:,|;|\+|\band\b|\bwith\b|\baur\b|और|మరియు|with\s+a)/i)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);

  const wordNumbers: Record<string, number> = {
    a: 1,
    an: 1,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    half: 0.5,
    ek: 1,
    do: 2,
    teen: 3,
    char: 4,
    aadha: 0.5,
    एक: 1,
    दो: 2,
    तीन: 3,
    चार: 4,
    आधा: 0.5,
    oka: 1,
    okati: 1,
    rendu: 2,
    moodu: 3,
    naalugu: 4,
    ఒక: 1,
    ఒకటి: 1,
    రెండు: 2,
    మూడు: 3,
    నాలుగు: 4,
    సగం: 0.5,
  };

  const knownUnits = [
    'katori',
    'katoris',
    'bowl',
    'bowls',
    'cup',
    'cups',
    'glass',
    'glasses',
    'plate',
    'plates',
    'piece',
    'pieces',
    'pc',
    'pcs',
    'slice',
    'slices',
    'tbsp',
    'tsp',
    'spoon',
    'spoons',
    'gram',
    'grams',
    'gm',
    'gms',
    'g',
    'ml',
    'serving',
    'servings',
    'कटोरी',
    'कप',
    'गिलास',
    'प्लेट',
    'चम्मच',
    'గిన్నె',
    'కప్పు',
    'గ్లాస్',
    'గ్లాసు',
    'ప్లేట్',
    'చెంచా',
  ];

  const items: ParsedFoodItem[] = [];

  for (const rawChunk of chunks) {
    let part = rawChunk.replace(/[.!]+$/g, '').trim();
    if (!part) continue;

    let quantity = 1;
    let unit = 'serving';

    // Check leading number (digits or word number)
    const numMatch = part.match(/^(\d+(?:\.\d+)?)\s+(.*)$/);
    if (numMatch) {
      quantity = Number(numMatch[1]);
      part = numMatch[2].trim();
    } else {
      const tokens = part.split(/\s+/);
      const firstLower = tokens[0].toLowerCase();
      if (firstLower in wordNumbers && tokens.length >= 2) {
        quantity = wordNumbers[firstLower];
        part = tokens.slice(1).join(' ').trim();
      }
    }

    // Check unit right after quantity
    const afterTokens = part.split(/\s+/);
    if (afterTokens.length >= 2) {
      const candidateUnit = afterTokens[0].toLowerCase();
      if (knownUnits.includes(candidateUnit)) {
        unit = normalizeUnit(candidateUnit);
        part = afterTokens
          .slice(1)
          .join(' ')
          .replace(/^(of|ka|ki|ke)\s+/i, '')
          .trim();
      }
    }

    // Infer piece unit for countable items if no unit was stated
    if (unit === 'serving') {
      if (/(roti|chapati|idli|dosa|paratha|egg|anda|guddu|banana|apple|रोटी|इडली|डोसा|अंडा|रొట్టె|ఇడ్లీ|దోశ|గుడ్డు|అరటి)/i.test(part)) {
        unit = 'piece';
      } else if (/(chai|tea|coffee|చాయ్|టీ|కాఫీ|चाय|कॉफी)/i.test(part)) {
        unit = 'cup';
      } else if (/(milk|doodh|paalu|दूध|పాలు)/i.test(part)) {
        unit = 'glass';
      } else if (/(dal|daal|rice|chawal|pappu|annam|curd|dahi|perugu|sambar|rajma|chole|poha|upma|khichdi|दाल|चावल|दही|पప్పు|అన్నం|పెరుగు|సాంబార్)/i.test(part)) {
        unit = 'katori';
      }
    }

    if (part.length > 0) {
      items.push({
        food: part,
        quantity: quantity > 0 ? quantity : 1,
        unit,
        meal,
      });
    }
  }

  return items;
}

const FOOD_PARSE_SYSTEM_PROMPT = `You are a strict food-log parser for an Indian nutrition app.
Users type meals in English, Hindi (Devanagari or Romanized), Telugu (Telugu script or Romanized), or mixed text, sometimes with typos.

Extract every food/drink item mentioned and return ONLY valid JSON matching the schema:
{ "items": [{ "food": string, "quantity": number, "unit": string, "meal": "breakfast"|"lunch"|"dinner"|"snack" }] }

Rules:
- NEVER include calories, protein, carbs, fat, or nutrition estimates.
- Fix minor spelling typos in dish names (e.g., "omlete"->"egg omelette", "chappati"->"chapati", "iddli"->"idli", "panner"->"paneer", "palao"/"pulav"->"pulao").
- Convert Indian-language food names to simple standard English or common Indian dish names (e.g., "రోటి"/"रोटी"->"roti", "పప్పు"/"दाल"->"dal", "అన్నం"/"चावल"->"rice", "చాయ్"/"चाय"->"chai", "ఫిల్టర్ కాఫీ"->"filter coffee").
- Split combined phrases into separate items (e.g., "dal chawal" -> "dal" + "rice", "palao with mutton curry" -> "pulao" + "mutton curry").
- Preserve exact unknown foods as written (do not invent or replace them with a different dish).
- If quantity is missing, use 1. Convert word numbers (two/do/rendu/दो/రెండు -> 2, half/aadha/సగం -> 0.5).
- Apply each stated unit ONLY to the food item it modifies; for items without an explicit unit, choose the natural Indian unit (katori for dal/rice/curd/curries/poha/upma, piece for roti/idli/dosa/paratha/egg/fruit, cup for chai/coffee, glass for milk, tbsp for "spoons"). Map Hindi "कटोरी" and Telugu "గిన్నె" (ginne) specifically to "katori" (NOT "bowl").
- Infer "meal" ONLY if the user explicitly mentions it in the text (e.g., "breakfast"/"subah"/"టిఫిన్" -> "breakfast", "dinner"/"raat"/"రాత్రి" -> "dinner", "snack"/"shaam"/"evening" -> "snack", "lunch"/"dopahar"/"మధ్యాహ్నం" -> "lunch"). Otherwise, ALWAYS use the exact provided defaultMeal.
- Ignore greetings, meal-time words, and eating/drinking verbs in any language (e.g., "had", "ate", "khaya", "khayi", "piya", "tinnanu", "taaganu", "lo", "me", "खाया", "खाई", "पिया", "తిన్నాను", "తాగాను"). NEVER treat those verbs as food items.
- If the input contains no food items (gibberish/empty/greetings/unrelated), return { "items": [] }.`;

export async function parseFoodTextWithSarvam(params: {
  text: string;
  defaultMeal: MealType;
  language: Language;
  deviceId?: string;
}): Promise<{ items: ParsedFoodItem[]; meta: LlmMeta }> {
  const trimmed = params.text.trim();
  if (!trimmed) {
    return {
      items: [],
      meta: {
        source: 'mock',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        latencyMs: 0,
      },
    };
  }

  if (!isLiveSarvamEnabled()) {
    const start = Date.now();
    const items = mockParseFoodText(trimmed, params.defaultMeal);
    const validated = ParsedFoodResponseSchema.parse({ items });
    const latencyMs = Date.now() - start;
    await logUsage({
      deviceId: params.deviceId,
      endpoint: 'parse_food',
      model: 'mock',
      isMock: true,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      latencyMs,
      success: true,
    });
    return {
      items: validated.items,
      meta: {
        source: 'mock',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        latencyMs,
      },
    };
  }

  const { parsed, meta } = await callSarvamChat({
    deviceId: params.deviceId,
    endpoint: 'parse_food',
    systemPrompt: FOOD_PARSE_SYSTEM_PROMPT,
    userPrompt: `defaultMeal: ${params.defaultMeal}\npreferredLanguage: ${params.language}\ninput: ${trimmed}`,
    jsonSchemaName: 'food_log_extraction',
    jsonSchema: FOOD_PARSE_JSON_SCHEMA,
    temperature: 0.1,
    maxTokens: 700,
  });

  const validated = ParsedFoodResponseSchema.parse(parsed);
  const normalizedItems = validated.items.map((item) => ({
    ...item,
    unit: normalizeUnit(item.unit),
  }));

  return { items: normalizedItems, meta };
}

function buildMockSummary(params: {
  language: Language;
  safetyMode: SafetyMode;
  eaten: DailyTotals;
  targets: MacroTargets | null;
  foodNames: string[];
}): DailySummaryOutput {
  const { language, safetyMode, eaten, targets, foodNames } = params;
  const itemCount = foodNames.length;
  const hasLowIntake = safetyMode !== 'no_numbers' && targets !== null && eaten.calories > 0 && eaten.calories < targets.calories * 0.55;

  if (language === 'hi') {
    if (safetyMode === 'no_numbers') {
      return {
        totalsNote:
          itemCount > 0
            ? `आज आपने ${itemCount} खाने की चीज़ें लॉग कीं।`
            : 'आज अभी कोई भोजन लॉग नहीं हुआ है।',
        whatWentWell:
          itemCount > 0
            ? 'अपने खाने को बिना किसी दबाव के नोट करना एक अच्छा कदम है।'
            : 'जब भी आपका मन हो, अपने भोजन को आराम से दर्ज करें।',
        suggestion: 'दिन में नियमित अंतराल पर घर का बना संतुलित भोजन और पानी लेते रहें।',
        motivation: 'अपने शरीर की सुनें और खुद के प्रति नरम रहें।',
      };
    }

    const totalsNote =
      safetyMode === 'standard' && targets
        ? `आज: ${eaten.calories} / ${targets.calories} kcal, प्रोटीन ${eaten.protein}g, कार्ब्स ${eaten.carbs}g, फैट ${eaten.fat}g।`
        : `आज का कुल (अनुमानित): ${eaten.calories} kcal, प्रोटीन ${eaten.protein}g, कार्ब्स ${eaten.carbs}g, फैट ${eaten.fat}g।`;

    return {
      totalsNote,
      whatWentWell:
        itemCount > 0
          ? 'आज अपना भोजन नियमित रूप से लॉग करना बहुत अच्छी आदत है।'
          : 'नई शुरुआत करने के लिए कभी देर नहीं होती।',
      suggestion: hasLowIntake
        ? 'आज का सेवन कम लग रहा है — अपने शरीर को पूरी ऊर्जा देने के लिए एक पौष्टिक भोजन या नाश्ता और जोड़ें।'
        : 'अगले भोजन में एक कटोरी दाल, दही, पनीर या अंडा जैसी प्रोटीन वाली चीज़ शामिल करें।',
      motivation: 'धीरे-धीरे और निरंतर आगे बढ़ना ही सबसे टिकाऊ तरीका है।',
    };
  }

  if (language === 'te') {
    if (safetyMode === 'no_numbers') {
      return {
        totalsNote:
          itemCount > 0
            ? `ఈరోజు మీరు ${itemCount} ఆహార అంశాలను నమోదు చేశారు.`
            : 'ఈరోజు ఇంకా భోజనం నమోదు కాలేదు.',
        whatWentWell:
          itemCount > 0
            ? 'ఒత్తిడి లేకుండా మీ భోజనాన్ని గుర్తుంచుకుని నమోదు చేయడం మంచి అలవాటు.'
            : 'మీకు సౌకర్యవంతంగా ఉన్నప్పుడు మీ భోజనాన్ని నమోదు చేయండి.',
        suggestion: 'రోజులో సరిపడా నీరు త్రాగుతూ సమయానికి సమతుల్య భోజనం తీసుకోండి.',
        motivation: 'మీ శరీర అవసరాలను గౌరవిస్తూ ముందుకు సాగండి.',
      };
    }

    const totalsNote =
      safetyMode === 'standard' && targets
        ? `ఈరోజు: ${eaten.calories} / ${targets.calories} kcal, ప్రోటీన్ ${eaten.protein}g, కార్బ్స్ ${eaten.carbs}g, ఫ్యాట్ ${eaten.fat}g.`
        : `ఈరోజు మొత్తం (అంచనా): ${eaten.calories} kcal, ప్రోటీన్ ${eaten.protein}g, కార్బ్స్ ${eaten.carbs}g, ఫ్యాట్ ${eaten.fat}g.`;

    return {
      totalsNote,
      whatWentWell:
        itemCount > 0
          ? 'ఈరోజు మీ భోజనాన్ని నమోదు చేయడం చాలా మంచి ప్రయత్నం.'
          : 'ఎప్పుడైనా సులభంగా ప్రారంభించవచ్చు.',
      suggestion: hasLowIntake
        ? 'ఈరోజు తీసుకున్న ఆహారం తక్కువగా ఉంది — తగినంత శక్తి కోసం మరో పోషకమైన భోజనం లేదా స్నాక్ చేర్చండి.'
        : 'తదుపరి భోజనంలో పప్పు, పెరుగు, పనీర్ లేదా గుడ్డు వంటి ప్రోటీన్ ఆహారాన్ని కొంచెం చేర్చండి.',
      motivation: 'చిన్న చిన్న స్థిరమైన అడుగులే మంచి ఆరోగ్యాన్ని ఇస్తాయి.',
    };
  }

  // English
  if (safetyMode === 'no_numbers') {
    return {
      totalsNote:
        itemCount > 0
          ? `You noted ${itemCount} food item${itemCount === 1 ? '' : 's'} today.`
          : 'No meals have been logged yet today.',
      whatWentWell:
        itemCount > 0
          ? 'Checking in with your meals calmly and without judgment is a supportive habit.'
          : 'Take your time — you can jot down meals whenever it feels comfortable.',
      suggestion: 'Aim for regular, nourishing meals and steady hydration throughout the day.',
      motivation: 'Be kind to yourself — nourishment is about care, not perfection.',
    };
  }

  const totalsNote =
    safetyMode === 'standard' && targets
      ? `Today: ${eaten.calories} / ${targets.calories} kcal | Protein ${eaten.protein}g, Carbs ${eaten.carbs}g, Fat ${eaten.fat}g.`
      : `Today's estimated intake: ${eaten.calories} kcal | Protein ${eaten.protein}g, Carbs ${eaten.carbs}g, Fat ${eaten.fat}g.`;

  return {
    totalsNote,
    whatWentWell:
      itemCount > 0
        ? `You showed up and logged ${itemCount} food item${itemCount === 1 ? '' : 's'} today.`
        : 'Tomorrow is a fresh start whenever you are ready to log.',
    suggestion: hasLowIntake
      ? 'Your intake looks quite light today — consider adding a nourishing meal or snack so your body has steady energy.'
      : 'Try including a simple protein source like dal, curd, paneer, chana, or eggs in your next meal.',
    motivation: 'Consistent, balanced habits always beat extreme changes.',
  };
}

const LANGUAGE_NAME: Record<Language, string> = {
  en: 'English',
  hi: 'Hindi (Devanagari script)',
  te: 'Telugu (Telugu script)',
};

export async function generateDailySummaryWithSarvam(params: {
  language: Language;
  safetyMode: SafetyMode;
  eaten: DailyTotals;
  targets: MacroTargets | null;
  remaining?: DailyTotals | null;
  foodNames: string[];
  deviceId?: string;
}): Promise<{ summary: DailySummaryOutput; meta: LlmMeta }> {
  if (!isLiveSarvamEnabled()) {
    const start = Date.now();
    const summary = buildMockSummary(params);
    const latencyMs = Date.now() - start;
    await logUsage({
      deviceId: params.deviceId,
      endpoint: 'daily_summary',
      model: 'mock',
      isMock: true,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      latencyMs,
      success: true,
    });
    return {
      summary,
      meta: {
        source: 'mock',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        latencyMs,
      },
    };
  }

  const safetyRules =
    params.safetyMode === 'no_numbers'
      ? `CRITICAL SAFETY: The user has an eating disorder history.
- Do NOT mention ANY calories, grams, numbers, BMI, weights, deficits, or targets.
- Keep the tone warm, gentle, and qualitative only.
- Never shame or praise eating very little.`
      : params.safetyMode === 'log_only'
        ? `CRITICAL SAFETY: Targets are disabled for medical/age safety.
- Only summarize the logged foods neutrally using the exact numbers provided in "eaten". Do NOT calculate anything, invent targets, or recommend calorie deficits.
- Gently encourage discussing individualized goals with a doctor or dietitian if relevant.
- Never shame the user or praise very low intake.`
        : `SAFETY & ACCURACY:
- NEVER calculate, subtract, add, or invent ANY numbers. Copy ONLY the exact numbers provided in "eaten", "targets", and "remaining".
- Never shame the user for going over or under.
- Never praise very low intake, skipping meals, or eating far below target. If "isVeryLowIntake" is true, warmly and gently encourage adding nourishing meals or snacks for steady energy.`;

  const languageTip =
    params.language === 'te'
      ? 'Use clear, natural, typo-free Telugu (e.g., write "గ్రాముల" correctly, not "గ్రసాముల").'
      : params.language === 'hi'
        ? 'Use warm, natural, typo-free Hindi in Devanagari script.'
        : 'Use warm, concise, natural English.';

  const systemPrompt = `You are a supportive Indian nutrition companion writing an end-of-day summary.
Respond ONLY in ${LANGUAGE_NAME[params.language]}. ${languageTip}
Return ONLY valid JSON matching the schema:
{ "totalsNote": string, "whatWentWell": string, "suggestion": string, "motivation": string }

Write complete, warm, helpful sentences (1-2 short sentences per field). Never return empty strings or "..." placeholders.
${safetyRules}`;

  const computedRemaining =
    params.safetyMode === 'standard' && params.targets
      ? params.remaining ?? {
          calories: Math.round(params.targets.calories - params.eaten.calories),
          protein: Math.round((params.targets.protein - params.eaten.protein) * 10) / 10,
          carbs: Math.round((params.targets.carbs - params.eaten.carbs) * 10) / 10,
          fat: Math.round((params.targets.fat - params.eaten.fat) * 10) / 10,
        }
      : null;

  const isVeryLowIntake =
    params.safetyMode === 'standard' &&
    params.targets !== null &&
    params.eaten.calories > 0 &&
    params.eaten.calories < params.targets.calories * 0.5;

  const dataContext =
    params.safetyMode === 'no_numbers'
      ? {
          foodsLogged: params.foodNames,
          itemCount: params.foodNames.length,
        }
      : {
          foodsLogged: params.foodNames,
          eaten: params.eaten,
          targets: params.safetyMode === 'standard' ? params.targets : null,
          remaining: computedRemaining,
          isVeryLowIntake,
        };

  const responseFormatMode = async (attempt: number) => {
    const body = await callSarvamChat({
      deviceId: params.deviceId,
      endpoint: 'daily_summary',
      systemPrompt,
      userPrompt: JSON.stringify(dataContext),
      jsonSchemaName: 'daily_summary',
      jsonSchema: SUMMARY_JSON_SCHEMA,
      temperature: attempt === 1 ? 0.5 : 0.7,
      maxTokens: 900,
    });
    return body;
  };

  let lastErr: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const { parsed, meta } = await responseFormatMode(attempt);
      const summary = DailySummarySchema.parse(parsed);
      return { summary, meta };
    } catch (err) {
      lastErr = err;
    }
  }

  // Graceful fallback only if schema validation failed twice (never leak bad placeholder text to users)
  if (lastErr instanceof z.ZodError) {
    return {
      summary: buildMockSummary(params),
      meta: {
        source: 'fallback',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        latencyMs: 0,
      },
    };
  }
  throw lastErr;
}


export const WebFoodVerificationSchema = z.object({
  found: z.boolean(),
  canonicalName: z.string().trim().min(1).max(120),
  aliases: z.array(z.string().trim().min(1).max(80)).max(10),
  unit: z.string().trim().min(1).max(40),
  gramsPerUnit: z.number().finite().positive().max(1000),
  caloriesPer100g: z.number().finite().min(0).max(950),
  proteinPer100g: z.number().finite().min(0).max(100),
  carbsPer100g: z.number().finite().min(0).max(100),
  fatPer100g: z.number().finite().min(0).max(100),
  sourceUrl: z.string().trim().max(500),
  confidence: z.enum(['high', 'medium', 'low']),
  verificationNote: z.string().trim().min(1).max(300),
});

export interface VerifiedWebFood {
  found: boolean;
  canonicalName: string;
  aliases: string[];
  unit: string;
  gramsPerUnit: number;
  calories: number; // per 1 default unit (computed IN CODE from per100g!)
  protein: number;
  carbs: number;
  fat: number;
  sourceUrl: string;
  confidence: 'high' | 'medium' | 'low';
  verificationNote: string;
}

const WEB_FOOD_JSON_SCHEMA = {
  type: 'object',
  properties: {
    found: { type: 'boolean' },
    canonicalName: { type: 'string' },
    aliases: { type: 'array', items: { type: 'string' } },
    unit: { type: 'string' },
    gramsPerUnit: { type: 'number' },
    caloriesPer100g: { type: 'number' },
    proteinPer100g: { type: 'number' },
    carbsPer100g: { type: 'number' },
    fatPer100g: { type: 'number' },
    sourceUrl: { type: 'string' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    verificationNote: { type: 'string' },
  },
  required: [
    'found',
    'canonicalName',
    'aliases',
    'unit',
    'gramsPerUnit',
    'caloriesPer100g',
    'proteinPer100g',
    'carbsPer100g',
    'fatPer100g',
    'sourceUrl',
    'confidence',
    'verificationNote',
  ],
  additionalProperties: false,
};

const WEB_VERIFY_SYSTEM_PROMPT = `You are a careful nutrition verification assistant for ThaliTrack, an Indian diet tracker.
You receive a food name and REAL nutrition database/web snippets (USDA FoodData Central, OpenFoodFacts, etc.).

Your task:
- Select the closest **cooked, ready-to-eat** matching dish snippet. Prefer USDA "Survey (FNDDS)", "SR Legacy", or "Foundation" entries over "Branded" packaged/instant mixes.
- Watch out for suspicious rounded/dry-mix branded labels (e.g., plain cooked vegetable pulao is ~130–185 kcal and ~2.5–4.5g protein per 100g, NOT 250 kcal / 10g protein per 100g!).
- Closely equivalent culinary names ARE valid matches (e.g., "Lamb or mutton with gravy" over "mutton loaf" for "mutton curry"; "Vegetable Pulao" over generic branded "PULAO" for "pulao"); explain the match in "verificationNote".
- Copy the EXACT per-100g nutrition numbers from that snippet into caloriesPer100g, proteinPer100g, carbsPer100g, fatPer100g. DO NOT do any unit conversion or multiplication — our backend code performs all math!
- Choose a natural default serving unit and gramsPerUnit for Indian logging (ALWAYS prefer katori=150 for rice/pulao/biryani/curries/dal/sabzi, piece=40-100 for rotis/sweets, cup=150-200 for drinks, tbsp=15 only for oils/ghee/chutneys/pickles).
- If NO snippet reasonably matches this food or lacks nutrient values, set "found": false and zeros.
- "sourceUrl" MUST be copied verbatim from the selected snippet's URL.
- Include 2-5 helpful aliases (common spellings, Hindi/Telugu Romanized variants if obvious, plus the original food query).`;

export function isMacroEstimatePlausible(v: {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}): boolean {
  if (v.calories < 0 || v.calories > 2500) return false;
  const macroCal = v.protein * 4 + v.carbs * 4 + v.fat * 9;
  if (v.calories === 0 && macroCal === 0) return true;
  if (v.calories > 0 && macroCal === 0) return false;
  const diff = Math.abs(v.calories - macroCal);
  return diff <= Math.max(85, v.calories * 0.35);
}

export async function verifyWebFoodNutritionWithSarvam(params: {
  foodName: string;
  requestedUnit: string;
  webSnippets: WebSnippet[];
  deviceId?: string;
}): Promise<{ verified: VerifiedWebFood | null; meta: LlmMeta }> {
  if (!params.webSnippets.length) {
    return {
      verified: null,
      meta: {
        source: 'fallback',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        latencyMs: 0,
      },
    };
  }

  if (!isLiveSarvamEnabled()) {
    return {
      verified: null,
      meta: {
        source: 'mock',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        latencyMs: 0,
      },
    };
  }

  const allowedUrls = new Set(params.webSnippets.map((s) => s.url));
  const contextPayload = {
    foodQuery: params.foodName,
    requestedUnit: params.requestedUnit,
    webSnippets: params.webSnippets.map((s, idx) => ({
      id: idx + 1,
      title: s.title,
      url: s.url,
      source: s.source,
      snippet: s.snippet,
    })),
  };

  const { parsed, meta } = await callSarvamChat({
    deviceId: params.deviceId,
    endpoint: 'verify_web_food',
    systemPrompt: WEB_VERIFY_SYSTEM_PROMPT,
    userPrompt: JSON.stringify(contextPayload),
    jsonSchemaName: 'web_food_verification',
    jsonSchema: WEB_FOOD_JSON_SCHEMA,
    temperature: 0.1,
    maxTokens: 700,
  });

  const validated = WebFoodVerificationSchema.parse(parsed);
  const per100gCheck = {
    calories: validated.caloriesPer100g,
    protein: validated.proteinPer100g,
    carbs: validated.carbsPer100g,
    fat: validated.fatPer100g,
  };
  if (!validated.found || validated.gramsPerUnit <= 0 || !isMacroEstimatePlausible(per100gCheck)) {
    return { verified: null, meta };
  }

  // Convert per-100g -> per default unit STRICTLY IN CODE (never trust LLM multiplication!)
  const factor = validated.gramsPerUnit / 100;
  const round1 = (x: number) => Math.round(x * 10) / 10;
  const calories = Math.round(validated.caloriesPer100g * factor);
  const protein = round1(validated.proteinPer100g * factor);
  const carbs = round1(validated.carbsPer100g * factor);
  const fat = round1(validated.fatPer100g * factor);

  const safeUrl = allowedUrls.has(validated.sourceUrl)
    ? validated.sourceUrl
    : params.webSnippets[0].url;

  const aliasesSet = new Set(
    [params.foodName.toLowerCase(), validated.canonicalName.toLowerCase(), ...validated.aliases]
      .map((a) => a.trim())
      .filter((a) => a.length > 0)
  );

  return {
    verified: {
      found: true,
      canonicalName: validated.canonicalName,
      unit: normalizeUnit(validated.unit),
      gramsPerUnit: validated.gramsPerUnit,
      calories,
      protein,
      carbs,
      fat,
      aliases: Array.from(aliasesSet).slice(0, 12),
      sourceUrl: safeUrl,
      confidence: validated.confidence,
      verificationNote: `${validated.verificationNote} (Converted from per-100g in code: ${validated.caloriesPer100g} kcal/100g × ${validated.gramsPerUnit}g).`,
    },
    meta,
  };
}


export async function translateDailySummaryWithSarvam(params: {
  summary: DailySummaryOutput;
  fromLanguage: Language;
  toLanguage: Language;
  safetyMode: SafetyMode;
  deviceId?: string;
}): Promise<{ summary: DailySummaryOutput; meta: LlmMeta }> {
  if (params.fromLanguage === params.toLanguage) {
    return {
      summary: params.summary,
      meta: {
        source: 'mock',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        latencyMs: 0,
      },
    };
  }

  if (!isLiveSarvamEnabled()) {
    await logUsage({
      deviceId: params.deviceId,
      endpoint: 'translate_summary',
      model: 'mock',
      isMock: true,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      latencyMs: 0,
      success: true,
    });
    return {
      summary: {
        totalsNote: `[${params.toLanguage.toUpperCase()}] ${params.summary.totalsNote}`,
        whatWentWell: `[${params.toLanguage.toUpperCase()}] ${params.summary.whatWentWell}`,
        suggestion: `[${params.toLanguage.toUpperCase()}] ${params.summary.suggestion}`,
        motivation: `[${params.toLanguage.toUpperCase()}] ${params.summary.motivation}`,
      },
      meta: {
        source: 'mock',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        latencyMs: 0,
      },
    };
  }

  const safetyRule =
    params.safetyMode === 'no_numbers'
      ? 'Do NOT add any calories, grams, numbers, or targets.'
      : 'Preserve EVERY number, unit, and calorie/macro figure EXACTLY as in the source — do not recalculate, round, or change any number.';

  const targetScriptRegex: Record<Language, RegExp | null> = {
    en: /[A-Za-z]/,
    hi: /[\u0900-\u097F]/,
    te: /[\u0C00-\u0C7F]/,
  };

  const scriptInstruction =
    params.toLanguage === 'hi'
      ? 'EVERY field value MUST be written in Hindi using Devanagari script (e.g. "आज आपने..."). Do NOT copy the English sentences.'
      : params.toLanguage === 'te'
        ? 'EVERY field value MUST be written in Telugu using Telugu script (e.g. "ఈరోజు మీరు..."). Write "గ్రాముల" correctly. Do NOT copy the English sentences.'
        : 'EVERY field value MUST be written in clear, natural English. Do NOT copy non-English sentences.';

  const systemPrompt = `You are a precise translator for ThaliTrack, an Indian nutrition app.
Translate the given JSON daily summary from ${LANGUAGE_NAME[params.fromLanguage]} into ${LANGUAGE_NAME[params.toLanguage]}.
${scriptInstruction}
Return ONLY valid JSON matching the exact schema:
{ "totalsNote": string, "whatWentWell": string, "suggestion": string, "motivation": string }

Rules:
- Translate the meaning faithfully — keep the exact same advice and warm tone, do NOT invent new facts.
- ${safetyRule}
- Never echo back the source language text unchanged.
- Never output empty strings or "..." placeholders.`;

  const userPrompt = `Translate every value in this JSON object into ${LANGUAGE_NAME[params.toLanguage]}:\n${JSON.stringify(
    params.summary,
    null,
    2
  )}`;

  let lastErr: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const { parsed, meta } = await callSarvamChat({
        deviceId: params.deviceId,
        endpoint: 'translate_summary',
        systemPrompt,
        userPrompt,
        jsonSchemaName: 'translated_daily_summary',
        jsonSchema: SUMMARY_JSON_SCHEMA,
        temperature: attempt === 1 ? 0.3 : 0.6,
        maxTokens: 900,
      });
      const translated = DailySummarySchema.parse(parsed);
      const regex = targetScriptRegex[params.toLanguage];
      if (regex && (!regex.test(translated.totalsNote) || !regex.test(translated.motivation))) {
        throw new Error(`Translation did not appear in target ${params.toLanguage} script.`);
      }
      return { summary: translated, meta };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}
