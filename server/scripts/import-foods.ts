import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const prisma = new PrismaClient();

/**
 * Simple RFC-4180 CSV line parser handling quoted commas and escaped quotes.
 */
function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields.map((f) => f.trim());
}

async function main() {
  const csvArg = process.argv[2];
  const csvPath = csvArg
    ? path.resolve(process.cwd(), csvArg)
    : path.resolve(__dirname, '..', 'data', 'sample_foods.csv');

  if (!fs.existsSync(csvPath)) {
    throw new Error(`CSV file not found: ${csvPath}`);
  }

  const content = fs.readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '');
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    throw new Error('CSV file must have a header row and at least one data row.');
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const required = [
    'name',
    'aliases',
    'unit',
    'grams_per_unit',
    'calories',
    'protein',
    'carbs',
    'fat',
    'source',
  ];

  for (const col of required) {
    if (!headers.includes(col)) {
      throw new Error(`Missing required CSV column: ${col}`);
    }
  }

  const idx = Object.fromEntries(headers.map((h, i) => [h, i]));
  let imported = 0;
  let skipped = 0;

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const name = cols[idx.name];
    if (!name) continue;

    const aliases = (cols[idx.aliases] ?? '')
      .split('|')
      .map((a) => a.trim())
      .filter(Boolean);

    const gramsPerUnit = Number(cols[idx.grams_per_unit]);
    const calories = Number(cols[idx.calories]);
    const protein = Number(cols[idx.protein]);
    const carbs = Number(cols[idx.carbs]);
    const fat = Number(cols[idx.fat]);

    if (
      ![gramsPerUnit, calories, protein, carbs, fat].every((n) => Number.isFinite(n) && n >= 0) ||
      gramsPerUnit <= 0
    ) {
      skipped++;
      continue;
    }

    const sourceUrl = idx.source_url !== undefined ? cols[idx.source_url] || null : null;
    const verificationNote =
      idx.verification_note !== undefined ? cols[idx.verification_note] || null : null;

    await prisma.food.upsert({
      where: { name },
      create: {
        name,
        aliases: JSON.stringify(aliases),
        unit: cols[idx.unit] || 'serving',
        gramsPerUnit,
        calories,
        protein,
        carbs,
        fat,
        source: cols[idx.source] || 'unverified_sample',
        sourceUrl,
        verificationNote,
      },
      update: {
        aliases: JSON.stringify(aliases),
        unit: cols[idx.unit] || 'serving',
        gramsPerUnit,
        calories,
        protein,
        carbs,
        fat,
        source: cols[idx.source] || 'unverified_sample',
        sourceUrl,
        verificationNote,
      },
    });
    imported++;
  }

  console.log(`Imported/updated ${imported} foods (skipped ${skipped}) from ${csvPath}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
