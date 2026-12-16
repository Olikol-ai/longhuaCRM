/** @jest-environment node */
import { readFileSync } from 'fs';
import { join } from 'path';

describe('Journey Telegram outbox', () => {
  it('uses TelegramService (CRM bot token), not Reception bot', () => {
    const notify = readFileSync(
      join(__dirname, 'journey-notify.service.ts'),
      'utf8',
    );
    expect(notify).toContain("from '../telegram/telegram.service'");
    expect(notify).toContain('settleHistoricalPending');
    expect(notify).toContain('result?.ok');
    expect(notify).not.toContain('receptionTelegram');
    expect(notify).not.toContain('LONGHUA_RECEPTION');
  });

  it('registers a cron worker for automatic outbox drain', () => {
    const jobs = readFileSync(join(__dirname, 'journey-outbox.jobs.ts'), 'utf8');
    const mod = readFileSync(join(__dirname, 'journey.module.ts'), 'utf8');
    expect(jobs).toContain('@Cron');
    expect(jobs).toContain('processPending');
    expect(jobs).toContain('settleHistoricalPending');
    expect(mod).toContain('JourneyOutboxJobsService');
  });

  it('historical backfill does not enqueue Telegram spam', () => {
    const backfill = readFileSync(
      join(__dirname, 'journey-backfill.service.ts'),
      'utf8',
    );
    expect(backfill).toContain('do not enqueue Telegram');
    expect(backfill).not.toContain('enqueueAwards');
  });
});
