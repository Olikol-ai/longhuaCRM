import { ConfigService } from '@nestjs/config';
import { resolveCorsOrigins, shouldHardenHttp } from './http-bootstrap';

function cfg(values: Record<string, unknown>): ConfigService {
  return {
    get: (key: string) => values[key],
  } as ConfigService;
}

describe('http-bootstrap security helpers', () => {
  it('uses CORS_ORIGINS when set', () => {
    expect(
      resolveCorsOrigins(
        cfg({
          'cors.origins': ['https://a.example', 'https://b.example'],
          appPublicUrl: 'https://ignored.example',
        }),
      ),
    ).toEqual(['https://a.example', 'https://b.example']);
  });

  it('falls back to APP_PUBLIC_URL', () => {
    expect(
      resolveCorsOrigins(
        cfg({
          'cors.origins': [],
          appPublicUrl: 'https://lk.longhuachinese.online',
        }),
      ),
    ).toEqual(['https://lk.longhuachinese.online']);
  });

  it('hardens HTTP when APP_PUBLIC_URL is set even if NODE_ENV=development', () => {
    expect(
      shouldHardenHttp(
        cfg({
          nodeEnv: 'development',
          appPublicUrl: 'https://lk.longhuachinese.online',
        }),
      ),
    ).toBe(true);
  });

  it('does not harden plain local development', () => {
    expect(
      shouldHardenHttp(
        cfg({
          nodeEnv: 'development',
          appPublicUrl: '',
        }),
      ),
    ).toBe(false);
  });
});
