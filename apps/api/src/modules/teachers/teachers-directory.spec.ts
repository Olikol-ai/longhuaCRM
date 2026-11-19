import { readFileSync } from 'fs';
import { join } from 'path';

describe('TeachersService directory SSOT', () => {
  const source = readFileSync(join(__dirname, 'teachers.service.ts'), 'utf8');

  it('findAll uses canonical active directory query for admin and students', () => {
    expect(source).toContain('buildActiveDirectoryQuery');
    expect(source).toContain('return this.findActive()');
    expect(source).toMatch(/role === 'student'\)[\s\S]*return this\.findActive\(\)/);
  });

  it('requires linked active user with role teacher', () => {
    expect(source).toContain("u.role = :role', { role: 'teacher' }");
    expect(source).toContain("u.status = :userStatus', { userStatus: 'active' }");
  });

  it('excludes reserved @test.local accounts outside NODE_ENV=test', () => {
    expect(source).toContain('isTestEnvironment');
    expect(source).toContain('TEST_EMAIL_DOMAIN');
    expect(source).toContain('NOT LIKE :testEmail');
  });

  it('findAvailableForSlot uses the same active directory query as lesson assignment', () => {
    const availableFn = source.slice(
      source.indexOf('async findAvailableForSlot'),
      source.indexOf('private async applyUserTelegram'),
    );
    expect(availableFn).toContain('buildActiveDirectoryQuery().getMany()');
    expect(availableFn).not.toContain("repository.filter({ status: 'active' })");
  });
});

