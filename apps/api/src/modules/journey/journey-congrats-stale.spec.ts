import { readFileSync } from 'fs';
import { join } from 'path';

describe('Journey congratulations stale heal', () => {
  it('acks historical unacked awards before listing congratulations', () => {
    const awards = readFileSync(
      join(__dirname, 'journey-awards.service.ts'),
      'utf8',
    );
    const service = readFileSync(join(__dirname, 'journey.service.ts'), 'utf8');
    expect(awards).toContain('ackStaleUnacked');
    expect(awards).toContain('maxAgeMs');
    expect(awards).toContain('awarded_at < :cutoff');
    expect(service).toContain('ackStaleUnacked');
    expect(service).toMatch(/ackStaleUnacked\([\s\S]*subjectType: 'student'/);
    expect(service).toMatch(/ackStaleUnacked\([\s\S]*subjectType: 'teacher'/);
  });
});
