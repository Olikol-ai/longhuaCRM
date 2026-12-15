/**
 * Idempotent LONGHUA Journey backfill (lifetime teacher + student awards).
 *
 * Usage (from apps/api):
 *   JOURNEY_BACKFILL=1 npx ts-node -r tsconfig-paths/register scripts/journey-backfill.ts --dry-run
 *   JOURNEY_BACKFILL=1 npx ts-node -r tsconfig-paths/register scripts/journey-backfill.ts --apply
 *
 * Safety:
 * - Requires JOURNEY_BACKFILL=1 or --yes
 * - Does not DELETE awards; only grants missing lifetime threshold awards
 * - Deactivates legacy monthly teacher titles via ensureCatalog (rows kept)
 */
import 'reflect-metadata';
import { existsSync } from 'fs';
import { join } from 'path';
import { config as loadDotenv } from 'dotenv';
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { JourneyBackfillService } from '../src/modules/journey/journey-backfill.service';

function loadEnv(): void {
  const candidates = [
    join(process.cwd(), '.env'),
    join(process.cwd(), '..', '..', '.env'),
    join(__dirname, '../../../.env'),
  ];
  for (const path of candidates) {
    if (existsSync(path)) {
      loadDotenv({ path });
      console.log(`Loaded env from ${path}`);
      return;
    }
  }
  loadDotenv();
}

function assertAllowed(): void {
  const confirmed =
    process.env.JOURNEY_BACKFILL === '1' || process.argv.includes('--yes');
  if (!confirmed) {
    console.error(
      'Refusing to run: set JOURNEY_BACKFILL=1 or pass --yes.',
    );
    process.exit(1);
  }
}

async function main(): Promise<void> {
  loadEnv();
  assertAllowed();

  const apply = process.argv.includes('--apply');
  const dryRun = !apply || process.argv.includes('--dry-run');
  if (apply && process.argv.includes('--dry-run')) {
    console.error('Pass either --dry-run or --apply, not both.');
    process.exit(1);
  }

  const logger = new Logger('journey-backfill');
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  try {
    const backfill = app.get(JourneyBackfillService);
    const mode = apply ? false : true;
    logger.log(`Running Journey backfill dryRun=${mode}`);
    const report = await backfill.run({ dryRun: mode });
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
