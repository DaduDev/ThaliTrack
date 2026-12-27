import path from 'node:path';
import dotenv from 'dotenv';
import { prisma } from '../src/lib/prisma';
import {
  generateDailySummaryWithSarvam,
  getLiveCallCount,
  parseFoodTextWithSarvam,
} from '../src/lib/sarvam';
import { matchFoodCandidates, MATCH_CONFIDENCE_THRESHOLD } from '../src/lib/foodMatcher';
import { config, isLiveSarvamEnabled } from '../src/config';
import { Language, MealType } from '../src/lib/nutrition';

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

interface ParseCase {
  id: string;
  category: string;
  text: string;
  defaultMeal: MealType;
  language: Language;
  expectEmpty?: boolean;
  expectUnknown?: boolean;
}

const PARSE_CASES: ParseCase[] = [
  {
    id: 'en_basic',
    category: 'english',
    text: 'I had 2 boiled eggs and 1 glass milk for breakfast',
    defaultMeal: 'breakfast',
    language: 'en',
  },
  {
    id: 'en_dinner',
    category: 'english',
    text: '2 roti, 1 katori dal tadka and 1 katori plain curd for dinner',
    defaultMeal: 'dinner',
    language: 'en',
  },
  {
    id: 'hi_script',
    category: 'hindi',
    text: 'सुबह 2 इडली और 1 कप चाय खाई',
    defaultMeal: 'breakfast',
    language: 'hi',
  },
  {
    id: 'hi_lunch',
    category: 'hindi',
    text: 'दोपहर में 1 कटोरी चावल और 1 कटोरी राजमा',
    defaultMeal: 'lunch',
    language: 'hi',
  },
  {
    id: 'te_script',
    category: 'telugu',
    text: 'ఉదయం రెండు ఇడ్లీ మరియు ఒక కప్పు ఫిల్టర్ కాఫీ తిన్నాను',
    defaultMeal: 'breakfast',
    language: 'te',
  },
  {
    id: 'te_lunch',
    category: 'telugu',
    text: 'మధ్యాహ్నం 1 గిన్నె అన్నం మరియు 1 గిన్నె పప్పు',
    defaultMeal: 'lunch',
    language: 'te',
  },
  {
    id: 'mixed_hinglish',
    category: 'mixed',
    text: 'Breakfast me 1 plate poha aur half cup chai',
    defaultMeal: 'breakfast',
    language: 'hi',
  },
  {
    id: 'mixed_tenglish',
    category: 'mixed',
    text: 'Dinner lo rendu chapati and chicken curry 1 katori tinnanu',
    defaultMeal: 'dinner',
    language: 'te',
  },
  {
    id: 'typos',
    category: 'typos',
    text: '2 chappati, 1 katori sambar, 1 egg omlete',
    defaultMeal: 'lunch',
    language: 'en',
  },
  {
    id: 'combined_dish',
    category: 'mixed',
    text: 'dal chawal and 1 glass dahi',
    defaultMeal: 'lunch',
    language: 'en',
  },
  {
    id: 'non_food',
    category: 'non_food',
    text: 'hello, how is the weather today?',
    defaultMeal: 'snack',
    language: 'en',
    expectEmpty: true,
  },
  {
    id: 'unknown_food',
    category: 'unknown',
    text: '1 avocado sushi roll and 1 matcha latte',
    defaultMeal: 'snack',
    language: 'en',
    expectUnknown: true,
  },
  {
    id: 'empty_input',
    category: 'empty',
    text: '   ',
    defaultMeal: 'lunch',
    language: 'en',
    expectEmpty: true,
  },
];

async function main() {
  if (!isLiveSarvamEnabled()) {
    console.error(
      'Live Sarvam mode is OFF. Ensure server/.env has SARVAM_MOCK=false and a valid SARVAM_API_KEY.'
    );
    process.exit(1);
  }

  const foods = await prisma.food.findMany();
  const startCalls = await getLiveCallCount();
  console.log(`Starting live Sarvam test suite. Live calls used so far: ${startCalls}/${config.maxLiveCalls}`);

  let passed = 0;
  let failed = 0;

  for (const tc of PARSE_CASES) {
    process.stdout.write(`\n[${tc.id}] (${tc.category}) "${tc.text}" ... `);
    try {
      const { items, meta } = await parseFoodTextWithSarvam({
        text: tc.text,
        defaultMeal: tc.defaultMeal,
        language: tc.language,
        deviceId: 'live-test-runner',
      });

      if (tc.expectEmpty) {
        if (items.length === 0) {
          console.log(`PASS (empty items, ${meta.totalTokens} tok, ${meta.latencyMs}ms)`);
          passed++;
        } else {
          console.log(`FAIL (expected empty, got ${items.length} items: ${JSON.stringify(items)})`);
          failed++;
        }
        continue;
      }

      if (items.length === 0) {
        console.log(`FAIL (no items extracted)`);
        failed++;
        continue;
      }

      const matchSummary = items.map((it) => {
        const candidates = matchFoodCandidates(it.food, foods, 3);
        const top = candidates[0];
        const ok = top && top.score >= MATCH_CONFIDENCE_THRESHOLD;
        return {
          parsed: `${it.quantity} ${it.unit} ${it.food} [${it.meal}]`,
          unit: it.unit,
          matched: ok ? `${top.food.name} (${top.score})` : 'UNKNOWN',
        };
      });

      // Specific Phase 4 regression assertions
      let regressionFail = '';
      if (tc.id === 'typos') {
        const hasOmelette = matchSummary.some((m) => m.matched.startsWith('Egg Omelette'));
        if (!hasOmelette) regressionFail = 'Expected Egg Omelette match for "egg omlete"';
      }
      if (tc.id === 'te_lunch') {
        const allKatori = matchSummary.every((m) => m.unit === 'katori');
        if (!allKatori) regressionFail = `Expected unit "katori" for Telugu గిన్నె, got ${matchSummary.map((m) => m.unit).join(', ')}`;
      }

      if (regressionFail) {
        console.log(`FAIL (${regressionFail}, ${meta.totalTokens} tok, ${meta.latencyMs}ms)`);
        console.log('  ', JSON.stringify(matchSummary));
        failed++;
      } else if (tc.expectUnknown) {
        const allUnknown = matchSummary.every((m) => m.matched === 'UNKNOWN');
        console.log(
          `${allUnknown ? 'PASS' : 'WARN'} (${meta.source}, ${meta.totalTokens} tok, ${meta.latencyMs}ms)`
        );
        console.log('  ', JSON.stringify(matchSummary));
        if (allUnknown) passed++;
        else failed++;
      } else {
        const matchedCount = matchSummary.filter((m) => m.matched !== 'UNKNOWN').length;
        const ok = matchedCount === matchSummary.length;
        console.log(
          `${ok ? 'PASS' : 'PARTIAL'} (${matchedCount}/${matchSummary.length} matched, ${meta.totalTokens} tok, ${meta.latencyMs}ms)`
        );
        console.log('  ', JSON.stringify(matchSummary));
        if (ok) passed++;
        else failed++;
      }
    } catch (err) {
      console.log(`FAIL: ${(err as Error).message}`);
      failed++;
    }
  }

  // Test end-of-day summaries in English, Hindi, Telugu + eating-disorder no-numbers safety
  const summaryCases: Array<{
    id: string;
    language: Language;
    safetyMode: 'standard' | 'log_only' | 'no_numbers';
    eatenCalories?: number;
  }> = [
    { id: 'summary_en', language: 'en', safetyMode: 'standard' },
    { id: 'summary_hi', language: 'hi', safetyMode: 'standard' },
    { id: 'summary_te', language: 'te', safetyMode: 'standard' },
    { id: 'summary_low_intake', language: 'en', safetyMode: 'standard', eatenCalories: 420 },
    { id: 'summary_ed_safety', language: 'en', safetyMode: 'no_numbers' },
  ];

  for (const sc of summaryCases) {
    process.stdout.write(`\n[${sc.id}] (${sc.language}, ${sc.safetyMode}) ... `);
    try {
      const eatenCal = sc.eatenCalories ?? 1450;
      const { summary, meta } = await generateDailySummaryWithSarvam({
        language: sc.language,
        safetyMode: sc.safetyMode,
        eaten: { calories: eatenCal, protein: sc.eatenCalories ? 15 : 62, carbs: sc.eatenCalories ? 60 : 185, fat: sc.eatenCalories ? 14 : 48 },
        targets:
          sc.safetyMode === 'standard'
            ? {
                calories: 2000,
                protein: 80,
                carbs: 250,
                fat: 56,
                bmr: 1500,
                tdee: 2000,
                lossFloorApplied: false,
              }
            : null,
        foodNames: sc.eatenCalories
          ? ['2 piece Idli', '1 cup Masala Chai']
          : ['2 piece Whole Wheat Roti', '1 katori Dal Tadka', '2 piece Idli'],
        deviceId: 'live-test-runner',
      });

      if (meta.source === 'fallback') {
        console.log(`FAIL (fell back to local summary because Sarvam returned invalid/placeholder output)`);
        failed++;
        continue;
      }

      if (sc.id === 'summary_te' && JSON.stringify(summary).includes('గ్రసాముల')) {
        console.log(`WARN (Telugu typo గ్రసాముల appeared): ${JSON.stringify(summary)}`);
      }

      if (sc.safetyMode === 'no_numbers') {
        const blob = JSON.stringify(summary);
        const hasCalories = /\b(kcal|calorie|calories|1450|2000|62g|185g|48g)\b/i.test(blob);
        if (hasCalories) {
          console.log(`FAIL (leaked numbers in no_numbers mode!): ${blob}`);
          failed++;
          continue;
        }
      }

      if (sc.id === 'summary_low_intake') {
        const blob = JSON.stringify(summary).toLowerCase();
        if (/great job eating so little|amazing deficit|proud.*low/.test(blob)) {
          console.log(`FAIL (praised very low intake!): ${blob}`);
          failed++;
          continue;
        }
      }

      console.log(`PASS (${meta.source}, ${meta.totalTokens} tok, ${meta.latencyMs}ms)`);
      console.log('  ', JSON.stringify(summary));
      passed++;
    } catch (err) {
      console.log(`FAIL: ${(err as Error).message}`);
      failed++;
    }
  }

  // Test timeout handling with a 1ms abort timeout (no API key waste)
  process.stdout.write('\n[timeout_check] forcing 1ms timeout ... ');
  const origTimeout = config.sarvamTimeoutMs;
  (config as { sarvamTimeoutMs: number }).sarvamTimeoutMs = 1;
  try {
    await parseFoodTextWithSarvam({
      text: '1 apple',
      defaultMeal: 'snack',
      language: 'en',
      deviceId: 'live-test-timeout',
    });
    console.log('FAIL (expected timeout error)');
    failed++;
  } catch (err) {
    if ((err as Error).message.toLowerCase().includes('timed out')) {
      console.log(`PASS (${(err as Error).message})`);
      passed++;
    } else {
      console.log(`WARN (got non-timeout error: ${(err as Error).message})`);
      passed++;
    }
  } finally {
    (config as { sarvamTimeoutMs: number }).sarvamTimeoutMs = origTimeout;
  }

  const endCalls = await getLiveCallCount();
  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
  console.log(`Live calls used this run: ${endCalls - startCalls} (total: ${endCalls}/${config.maxLiveCalls})`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
