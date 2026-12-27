export interface FoodRecordForMatch {
  id: string;
  name: string;
  aliases: string; // JSON string array
  unit: string;
  gramsPerUnit: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  source: string;
  sourceUrl?: string | null;
  verificationNote?: string | null;
}

export interface FoodCandidate {
  food: FoodRecordForMatch & { parsedAliases: string[] };
  score: number;
  matchedTerm: string;
}

/**
 * Unicode-safe normalization keeping Latin, Devanagari, Telugu letters and numbers.
 */
export function normalizeFoodText(raw: string): string {
  return (raw ?? '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseAliases(aliasesJson: string): string[] {
  try {
    const parsed = JSON.parse(aliasesJson);
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
    }
  } catch {
    // ignore malformed alias JSON
  }
  return [];
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

function scorePair(query: string, candidate: string): number {
  if (!query || !candidate) return 0;
  if (query === candidate) return 1.0;

  // Handle simple English plurals (e.g. "rotis" -> "roti", "idlis" -> "idli")
  const qSingular = query.endsWith('s') && query.length > 3 ? query.slice(0, -1) : query;
  const cSingular =
    candidate.endsWith('s') && candidate.length > 3 ? candidate.slice(0, -1) : candidate;
  if (qSingular === cSingular) return 0.98;

  // Exact substring containment (discount when candidate is a short generic word inside a longer dish name)
  if (candidate.includes(query) || query.includes(candidate)) {
    const shorter = Math.min(query.length, candidate.length);
    const longer = Math.max(query.length, candidate.length);
    const ratio = shorter / longer;
    // Penalize very short accidental substrings like "egg" matching "egg omlete"
    if (shorter >= 3) {
      if (query.includes(candidate) && query.split(' ').length > candidate.split(' ').length && ratio < 0.5) {
        return Math.max(0.58, 0.45 + ratio * 0.35);
      }
      return Math.max(0.68, Math.min(0.92, 0.65 + ratio * 0.3));
    }
  }

  // Token overlap (Jaccard-ish biased toward recall of query tokens)
  const qTokens = query.split(' ').filter(Boolean);
  const cTokens = candidate.split(' ').filter(Boolean);
  if (qTokens.length > 0 && cTokens.length > 0) {
    let matched = 0;
    // Fuzzy per-token match (allows 1 edit for len 4-5, 2 edits for len >= 6)
    for (const qt of qTokens) {
      if (
        cTokens.some(
          (ct) =>
            ct === qt ||
            (qt.length >= 4 &&
              ct.length >= 4 &&
              levenshtein(qt, ct) <= (Math.max(qt.length, ct.length) >= 6 ? 2 : 1))
        )
      ) {
        matched++;
      }
    }
    if (matched > 0) {
      const recall = matched / qTokens.length;
      const precision = matched / cTokens.length;
      const blended = recall * 0.72 + precision * 0.28;
      if (blended >= 0.5) {
        return Math.min(0.91, blended * 0.94);
      }
    }
  }

  // Fuzzy Levenshtein similarity for typos like "chappati", "omlete", "iddli", "dosaa"
  const maxLen = Math.max(query.length, candidate.length);
  if (maxLen >= 4) {
    const dist = levenshtein(query, candidate);
    const sim = 1 - dist / maxLen;
    if (sim >= 0.65) {
      return Math.min(0.86, sim * 0.92);
    }
  }

  return 0;
}

/**
 * Matches a parsed food name against the foods table (name + Indian-language aliases).
 * Returns top candidates sorted descending by confidence score.
 * A match >= 0.60 is considered usable; below that, the item is treated as unknown.
 */
export function matchFoodCandidates(
  query: string,
  foods: FoodRecordForMatch[],
  limit = 5
): FoodCandidate[] {
  const normQuery = normalizeFoodText(query);
  if (!normQuery) return [];

  const results: FoodCandidate[] = [];

  for (const food of foods) {
    const parsedAliases = parseAliases(food.aliases);
    const terms = [food.name, ...parsedAliases];

    let bestScore = 0;
    let bestTerm = food.name;

    for (const term of terms) {
      const normTerm = normalizeFoodText(term);
      const s = scorePair(normQuery, normTerm);
      if (s > bestScore) {
        bestScore = s;
        bestTerm = term;
      }
    }

    if (bestScore >= 0.45) {
      results.push({
        food: { ...food, parsedAliases },
        score: Math.round(bestScore * 100) / 100,
        matchedTerm: bestTerm,
      });
    }
  }

function sourcePriority(source: string): number {
  switch (source) {
    case 'indb_verified':
      return 5;
    case 'verified':
      return 4;
    case 'web_verified':
      return 3;
    case 'user_custom':
      return 2;
    default:
      return 1; // unverified_sample
  }
}

  results.sort(
    (a, b) =>
      b.score - a.score ||
      sourcePriority(b.food.source) - sourcePriority(a.food.source) ||
      a.food.name.localeCompare(b.food.name)
  );
  return results.slice(0, limit);
}

export const MATCH_CONFIDENCE_THRESHOLD = 0.6;
