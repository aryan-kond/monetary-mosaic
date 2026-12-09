// Reads settings from backend/.env, if it exists. Real environment variables still win.
try {
  process.loadEnvFile();
} catch {
  // No .env file. That is fine when the settings come from the real environment.
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing ${name}. Add it to backend/.env (see .env.example).`);
  }
  return value;
}

export const config = {
  production: process.env.NODE_ENV === 'production',
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required('DATABASE_URL'),
  /** The addresses the app is opened at. Requests claiming to come from anywhere else are refused. */
  appOrigins: (process.env.APP_ORIGIN ?? 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  /** Set to "true" only when the server sits behind a proxy you control, so real client addresses are used. */
  trustProxy: process.env.TRUST_PROXY === 'true',
};
