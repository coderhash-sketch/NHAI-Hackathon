import path from 'node:path';

export interface AppConfig {
  appEnv: string;
  port: number;
  databasePath: string;
  uploadDir: string;
  exportDir: string;
  maxUploadBytes: number;
  corsOrigins: string[];
  logLevel: string;
  llmEnabled: boolean;
  llmProvider: string;
  demoMode: boolean;
}

const rawDbUrl = process.env.DATABASE_URL || './data/margdrishti.db';
const cleanDbPath = rawDbUrl.startsWith('sqlite:///')
  ? rawDbUrl.replace('sqlite:///', '')
  : rawDbUrl;

const maxMb = Number(process.env.MAX_UPLOAD_MB || '50');

export const config: AppConfig = {
  appEnv: process.env.APP_ENV || process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || '3000'),
  databasePath: path.resolve(process.cwd(), cleanDbPath),
  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || './data/uploads'),
  exportDir: path.resolve(process.cwd(), process.env.EXPORT_DIR || './data/exports'),
  maxUploadBytes: (Number.isFinite(maxMb) && maxMb > 0 ? maxMb : 50) * 1024 * 1024,
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  logLevel: process.env.LOG_LEVEL || 'info',
  llmEnabled: process.env.LLM_ENABLED === 'true',
  llmProvider: process.env.LLM_PROVIDER || 'none',
  demoMode: process.env.DEMO_MODE !== 'false',
};
