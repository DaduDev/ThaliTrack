import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { config, isLiveSarvamEnabled } from './config';
import { apiRouter } from './routes/api';

const app = express();

app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.get('/', (_req, res) => {
  res.json({
    service: 'ThaliTrack API',
    database: 'PostgreSQL',
    sarvamMode: isLiveSarvamEnabled() ? 'live' : 'mock',
    health: '/api/health',
  });
});

app.use('/api', apiRouter);

// Error handler
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[API Error]', err.message);
  const isProd = process.env.NODE_ENV === 'production';
  res.status(500).json({
    error: isProd ? 'Something went wrong. Please try again.' : err.message || 'Internal server error',
  });
});

app.listen(config.port, '0.0.0.0', () => {
  console.log(
    `Server listening on http://0.0.0.0:${config.port} (Sarvam mode: ${
      isLiveSarvamEnabled() ? 'LIVE' : 'MOCK'
    })`
  );
});
