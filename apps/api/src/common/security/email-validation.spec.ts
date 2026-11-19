import {
  TEST_EMAIL_DOMAIN,
  getEmailDomain,
  isReservedAutomatedTestEmail,
} from './email-validation';

describe('email-validation reserved test domain', () => {
  it('exposes official TEST_EMAIL_DOMAIN = test.local', () => {
    expect(TEST_EMAIL_DOMAIN).toBe('test.local');
    expect(getEmailDomain('pw-ext@test.local')).toBe('test.local');
  });

  it('detects reserved automated test emails by domain only', () => {
    expect(isReservedAutomatedTestEmail('pw-ext-link-granted-abc@test.local')).toBe(true);
    expect(isReservedAutomatedTestEmail('ADMIN@TEST.LOCAL')).toBe(true);
    expect(isReservedAutomatedTestEmail('anastasiakramich@gmail.com')).toBe(false);
    expect(isReservedAutomatedTestEmail('admin@longhua.local')).toBe(false);
    expect(isReservedAutomatedTestEmail('someone@not-a-test.local.example')).toBe(false);
    expect(isReservedAutomatedTestEmail(null)).toBe(false);
    expect(isReservedAutomatedTestEmail('')).toBe(false);
  });
});
