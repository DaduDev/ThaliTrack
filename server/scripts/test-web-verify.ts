import { parseFoodTextWithSarvam, verifyWebFoodNutritionWithSarvam } from '../src/lib/sarvam';
import { searchNutritionOnWeb } from '../src/lib/webSearch';
import { scaleFoodNutrition, sumNutrition } from '../src/lib/nutrition';

async function main() {
  const input = '3 spoons of palao with mutton curry';
  console.log('Input:', input);
  const { items, meta } = await parseFoodTextWithSarvam({
    text: input,
    defaultMeal: 'lunch',
    language: 'en',
    deviceId: 'web-verify-smoke',
  });
  console.log('Parsed items:', JSON.stringify(items), `(${meta.latencyMs}ms, ${meta.totalTokens} tok)`);

  const totals = [];
  for (const it of items) {
    const snippets = await searchNutritionOnWeb(it.food);
    console.log(`\nWeb snippets for "${it.food}":`, snippets.length);
    for (const s of snippets.slice(0, 2)) {
      console.log(`  - [${s.source}] ${s.title} -> ${s.url}`);
    }
    const { verified, meta: vMeta } = await verifyWebFoodNutritionWithSarvam({
      foodName: it.food,
      requestedUnit: it.unit,
      webSnippets: snippets,
      deviceId: 'web-verify-smoke',
    });
    if (!verified) {
      console.log(`  -> NOT VERIFIED (safe fallback to manual)`);
      continue;
    }
    const scaled = scaleFoodNutrition(verified, it.quantity, it.unit);
    console.log(
      `  -> VERIFIED (${vMeta.latencyMs}ms): ${verified.canonicalName} | 1 ${verified.unit} (${verified.gramsPerUnit}g) = ${verified.calories} kcal, P ${verified.protein}g, C ${verified.carbs}g, F ${verified.fat}g`
    );
    console.log(
      `  -> SCALED (${it.quantity} ${it.unit}): ${scaled.grams}g = ${scaled.calories} kcal, P ${scaled.protein}g, C ${scaled.carbs}g, F ${scaled.fat}g`
    );
    console.log(`  -> Source: ${verified.sourceUrl}`);
    console.log(`  -> Note: ${verified.verificationNote}`);
    totals.push(scaled);
  }
  console.log('\nMEAL TOTAL:', JSON.stringify(sumNutrition(totals)));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
