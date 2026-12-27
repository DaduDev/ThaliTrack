import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

export const config = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl:
    process.env.DATABASE_URL ??
    'postgresql://thalitrack:thalitrack_dev_password@localhost:5432/thalitrack?schema=public',
  sarvamMock: (process.env.SARVAM_MOCK ?? 'true').toLowerCase() !== 'false',
  sarvamApiKey: process.env.SARVAM_API_KEY?.trim() ?? '',
  sarvamModel: process.env.SARVAM_MODEL?.trim() || 'sarvam-105b',
  sarvamApiUrl:
    process.env.SARVAM_API_URL?.trim() || 'https://api.sarvam.ai/v2/chat/completions',
  sarvamTimeoutMs: Number(process.env.SARVAM_TIMEOUT_MS ?? 15000),
  maxLiveCalls: Number(process.env.MAX_LIVE_CALLS ?? 200),
  webSearchEnabled: (process.env.WEB_SEARCH_ENABLED ?? 'true').toLowerCase() !== 'false',
  tavilyApiKey: process.env.TAVILY_API_KEY?.trim() ?? '',
  usdaApiKey: process.env.USDA_API_KEY?.trim() ?? '',
  usageLogPath: path.resolve(__dirname, '..', 'logs', 'sarvam-usage.jsonl'),
};

export function isLiveSarvamEnabled(): boolean {
  return !config.sarvamMock && config.sarvamApiKey.length > 0;
}
