import { config } from '../config';

export interface WebSnippet {
  title: string;
  url: string;
  snippet: string;
  source: 'tavily' | 'usda_fdc' | 'openfoodfacts' | 'wikipedia';
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 8000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function searchTavily(query: string): Promise<WebSnippet[]> {
  if (!config.tavilyApiKey) return [];
  try {
    const res = await fetchWithTimeout(
      'https://api.tavily.com/search',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: config.tavilyApiKey,
          query: `${query} Indian food nutrition calories protein carbs fat per serving 100g`,
          search_depth: 'basic',
          max_results: 5,
        }),
      },
      8000
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{ title?: string; url?: string; content?: string }>;
    };
    return (data.results ?? [])
      .filter((r) => r.url && r.content)
      .slice(0, 5)
      .map((r) => ({
        title: (r.title ?? query).slice(0, 140),
        url: r.url!,
        snippet: r.content!.slice(0, 500),
        source: 'tavily' as const,
      }));
  } catch {
    return [];
  }
}

/**
 * Official USDA FoodData Central API (supports DEMO_KEY or optional USDA_API_KEY).
 * Returns exact per-100g (and serving size when listed) nutrient values.
 */
async function searchUsdaFdc(query: string): Promise<WebSnippet[]> {
  try {
    const apiKey = config.usdaApiKey || 'DEMO_KEY';
    const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(
      apiKey
    )}&query=${encodeURIComponent(query)}&pageSize=8`;
    const res = await fetchWithTimeout(
      url,
      { headers: { 'User-Agent': 'ThaliTrackApp/1.0' } },
      8500
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      foods?: Array<{
        fdcId?: number;
        description?: string;
        dataType?: string;
        servingSize?: number;
        servingSizeUnit?: string;
        foodNutrients?: Array<{
          nutrientName?: string;
          nutrientNumber?: string;
          unitName?: string;
          value?: number;
        }>;
      }>;
    };

    const rawFoods = (data.foods ?? []).filter((f) => f.description && f.foodNutrients?.length);
    // Prefer cooked Survey (FNDDS) / Foundation / SR Legacy records over Branded packaged mixes
    const typeRank = (t?: string) => {
      const s = (t ?? '').toLowerCase();
      if (s.includes('survey') || s.includes('fndds')) return 0;
      if (s.includes('sr legacy') || s.includes('foundation')) return 1;
      return 2;
    };
    rawFoods.sort((a, b) => typeRank(a.dataType) - typeRank(b.dataType));

    const snippets: WebSnippet[] = [];
    for (const f of rawFoods) {
      if (!f.description || !f.foodNutrients?.length) continue;
      const findNutrient = (nums: string[], nameIncludes: string) =>
        f.foodNutrients!.find(
          (n) =>
            (n.nutrientNumber && nums.includes(n.nutrientNumber)) ||
            (n.nutrientName ?? '').toLowerCase().includes(nameIncludes)
        )?.value;

      const kcal = findNutrient(['208', '957', '958'], 'energy');
      const protein = findNutrient(['203'], 'protein');
      const carbs = findNutrient(['205'], 'carbohydrate');
      const fat = findNutrient(['204'], 'total lipid');

      if (kcal === undefined && protein === undefined) continue;

      const servingNote =
        f.servingSize && f.servingSizeUnit
          ? ` Label serving size: ${f.servingSize}${f.servingSizeUnit}.`
          : '';
      snippets.push({
        title: `${f.description} (USDA FoodData Central)`,
        url: f.fdcId
          ? `https://fdc.nal.usda.gov/fdc-app.html#/food-details/${f.fdcId}/nutrients`
          : 'https://fdc.nal.usda.gov/',
        snippet: `USDA ${f.dataType ?? ''} record — per 100g: calories=${kcal ?? '?'} kcal, protein=${protein ?? '?'}g, carbs=${carbs ?? '?'}g, fat=${fat ?? '?'}g.${servingNote}`,
        source: 'usda_fdc',
      });
    }
    return snippets.slice(0, 3);
  } catch {
    return [];
  }
}

/**
 * OpenFoodFacts public JSON API (no API key required).
 */
async function searchOpenFoodFacts(query: string): Promise<WebSnippet[]> {
  try {
    const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(
      query
    )}&search_simple=1&action=process&json=1&page_size=4&fields=product_name,url,serving_size,nutriments`;
    const res = await fetchWithTimeout(
      url,
      { headers: { 'User-Agent': 'ThaliTrackApp/1.0 (nutrition lookup)' } },
      8000
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      products?: Array<{
        product_name?: string;
        url?: string;
        serving_size?: string;
        nutriments?: Record<string, number | string>;
      }>;
    };

    const snippets: WebSnippet[] = [];
    for (const p of data.products ?? []) {
      const n = p.nutriments;
      if (!p.product_name || !n) continue;
      const kcal100 = n['energy-kcal_100g'];
      const prot100 = n['proteins_100g'];
      const carb100 = n['carbohydrates_100g'];
      const fat100 = n['fat_100g'];
      if (kcal100 === undefined && prot100 === undefined) continue;

      snippets.push({
        title: `${p.product_name} (OpenFoodFacts)`,
        url: p.url || 'https://world.openfoodfacts.org',
        snippet: `Per 100g: calories=${kcal100 ?? '?'} kcal, protein=${prot100 ?? '?'}g, carbs=${carb100 ?? '?'}g, fat=${fat100 ?? '?'}g.${
          p.serving_size ? ` Serving size: ${p.serving_size}.` : ''
        }`,
        source: 'openfoodfacts',
      });
    }
    return snippets.slice(0, 3);
  } catch {
    return [];
  }
}

/**
 * Searches official/open nutrition APIs (no fragile HTML scraping or anti-bot gates):
 * 1. Tavily Web Search (optional, if TAVILY_API_KEY is set)
 * 2. USDA FoodData Central + OpenFoodFacts in parallel (always free)
 */
export async function searchNutritionOnWeb(foodName: string): Promise<WebSnippet[]> {
  if (!config.webSearchEnabled) return [];
  const cleaned = foodName.trim();
  if (!cleaned) return [];

  if (config.tavilyApiKey) {
    const tavily = await searchTavily(cleaned);
    if (tavily.length > 0) return tavily;
  }

  const [usda, off] = await Promise.all([
    searchUsdaFdc(cleaned),
    searchOpenFoodFacts(cleaned),
  ]);

  return [...usda.slice(0, 3), ...off.slice(0, 2)].slice(0, 5);
}
