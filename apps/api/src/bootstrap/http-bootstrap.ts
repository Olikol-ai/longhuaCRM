import compression from 'compression';
import helmet from 'helmet';
import { INestApplication, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Resolve browser origins that may call the API with credentials.
 * Prefer explicit CORS_ORIGINS; otherwise APP_PUBLIC_URL.
 * Never reflect arbitrary Origin on a host that has a public URL configured.
 */
export function resolveCorsOrigins(config: ConfigService): string[] {
  const configured = (config.get<string[]>('cors.origins') ?? []).filter(Boolean);
  if (configured.length > 0) {
    return configured;
  }
  const publicUrl = (config.get<string>('appPublicUrl') ?? '').trim();
  return publicUrl ? [publicUrl] : [];
}

/** True when we must apply production HTTP hardening (helmet, compression). */
export function shouldHardenHttp(config: ConfigService): boolean {
  const nodeEnv = config.get<string>('nodeEnv') ?? 'development';
  if (nodeEnv === 'production') {
    return true;
  }
  // Public CRM URL present → treat as internet-facing even if NODE_ENV was mis-set.
  return Boolean((config.get<string>('appPublicUrl') ?? '').trim());
}

export function configureHttpMiddleware(app: INestApplication, config: ConfigService): void {
  const trustProxy = config.get<boolean>('trustProxy') ?? false;

  if (trustProxy) {
    const expressApp = app.getHttpAdapter().getInstance();
    expressApp.set('trust proxy', 1);
  }

  if (shouldHardenHttp(config)) {
    app.use(
      helmet({
        contentSecurityPolicy: false,
        crossOriginEmbedderPolicy: false,
      }),
    );
    app.use(
      compression({
        filter: (req, res) => {
          if (req.headers['x-no-compression']) {
            return false;
          }
          const url = String(req.url || '');
          if (url.includes('/api/files/upload')) {
            return false;
          }
          if (url.includes('/api/files/signed/')) {
            return false;
          }
          return compression.filter(req, res);
        },
      }),
    );
  }
}

export function configureCors(app: INestApplication, config: ConfigService): void {
  const nodeEnv = config.get<string>('nodeEnv') ?? 'development';
  const origins = resolveCorsOrigins(config);

  if (origins.length > 0) {
    app.enableCors({ origin: origins, credentials: true });
    Logger.log(`CORS allowlist: ${origins.join(', ')}`, 'Bootstrap');
    return;
  }

  if (nodeEnv === 'production') {
    Logger.warn(
      'CORS: set CORS_ORIGINS or APP_PUBLIC_URL in production. Browser API calls may fail.',
      'Bootstrap',
    );
    app.enableCors({ origin: false, credentials: true });
    return;
  }

  // Local/dev only when no public URL is configured.
  app.enableCors({ origin: true, credentials: true });
}

const SHUTDOWN_TIMEOUT_MS = 12_000;

export function registerGracefulShutdown(app: INestApplication): void {
  app.enableShutdownHooks();

  let shuttingDown = false;
  const signals: NodeJS.Signals[] = ['SIGTERM', 'SIGINT'];
  for (const signal of signals) {
    process.on(signal, () => {
      if (shuttingDown) {
        return;
      }
      shuttingDown = true;
      Logger.log(`Received ${signal}, shutting down gracefully…`, 'Bootstrap');

      const forceExit = setTimeout(() => {
        Logger.error(
          `Graceful shutdown exceeded ${SHUTDOWN_TIMEOUT_MS}ms — forcing exit`,
          'Bootstrap',
        );
        process.exit(1);
      }, SHUTDOWN_TIMEOUT_MS);
      forceExit.unref?.();

      void app
        .close()
        .catch((error: unknown) => {
          Logger.error(
            `Shutdown error: ${error instanceof Error ? error.message : String(error)}`,
            'Bootstrap',
          );
        })
        .finally(() => {
          clearTimeout(forceExit);
          process.exit(0);
        });
    });
  }
}
