import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { describe, it } from 'node:test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

const ICON_KEYS = [
  'panda_novice',
  'brush_tamer',
  'dragon_trainer',
  'bamboo_keeper',
  'five_tones',
  'sky_dragon',
  'longhua_legend',
  'panda',
  'bamboo',
  'dragon_disciple',
  'jade_sage',
  'ascended_dragon',
  'legend',
];

describe('LONGHUA Journey achievement collection UI', () => {
  it('exposes WoW-style journey domain components from design-system', () => {
    const index = readFileSync(join(root, 'src/design-system/index.js'), 'utf8');
    assert.match(index, /JourneyAchievementCard/);
    assert.match(index, /JourneySummaryHero/);
    assert.match(index, /JourneyProgress/);
    assert.match(index, /JourneyMedal/);
    assert.match(index, /JourneyTopTitle/);
  });

  it('Journey page shows locked and earned achievements with category filters', () => {
    const shell = readFileSync(
      join(root, 'src/components/journey/JourneyPageShell.jsx'),
      'utf8',
    );
    const card = readFileSync(
      join(root, 'src/design-system/domain/JourneyAchievementCard.jsx'),
      'utf8',
    );
    assert.match(shell, /JourneySummaryHero/);
    assert.match(shell, /JourneyTopTitle/);
    assert.match(shell, /pickHighestEarnedAchievement/);
    assert.match(shell, /JourneyAchievementCard/);
    assert.match(shell, /categoryId/);
    assert.match(shell, /CongratsOverlay|journey-congrats/);
    assert.match(shell, /onGoToAchievement|goToAchievement/);
    assert.match(shell, /journey-achievement-anchor-/);
    assert.match(shell, /SCROLL_HEADER_OFFSET_PX|scroll-mt-24/);
    assert.match(shell, /break-words/);
    assert.doesNotMatch(shell, /zoom-in-95/);
    assert.doesNotMatch(shell, /backdrop-blur/);
    // Opaque panel: HSL channels require hsl(var(--card)), bare var(--card) is invalid.
    assert.match(shell, /hsl\(var\(--card\)\)/);
    assert.match(shell, /journey-congrats-panel/);
    assert.doesNotMatch(
      shell,
      /color-mix\([^)]*var\(--card\)(?!\))/,
    );
    assert.match(shell, /JourneyMedal/);
    assert.match(card, /Не получено/);
    assert.match(card, /data-status/);
    assert.match(card, /status === 'earned'/);
    assert.match(card, /JourneyMedal/);
  });

  it('ships circular medal WebP crops for all active lifetime titles', () => {
    for (const key of ICON_KEYS) {
      assert.equal(
        existsSync(join(root, `public/brand/journey/${key}.webp`)),
        true,
        `missing square icon ${key}.webp`,
      );
      assert.equal(
        existsSync(join(root, `public/brand/journey/medals/${key}.webp`)),
        true,
        `missing medal crop ${key}.webp`,
      );
    }
  });

  it('JourneyMedal prefers medal crops and metal tones', () => {
    const medal = readFileSync(
      join(root, 'src/design-system/domain/JourneyMedal.jsx'),
      'utf8',
    );
    const icons = readFileSync(join(root, 'src/lib/journey-icons.js'), 'utf8');
    assert.match(medal, /journey-medal/);
    assert.match(medal, /rounded-full/);
    assert.match(medal, /object-cover/);
    assert.match(icons, /\/brand\/journey\/medals\//);
    assert.match(icons, /journeyMedalTone/);
  });

  it('AdminJourney uses human-readable selects instead of raw codes', () => {
    const page = readFileSync(join(root, 'src/pages/AdminJourney.jsx'), 'utf8');
    assert.match(page, /Преподаватель/);
    assert.match(page, /Ученик/);
    assert.match(page, /SearchableSelect|SelectItem/);
    assert.match(page, /admin-journey-person/);
    assert.match(page, /admin-journey-title/);
    assert.match(page, /За всё время/);
    assert.match(page, /Доступно в коллекции/);
    assert.match(page, /admin-journey-office-user/);
    assert.match(page, /users\.directory/);
    assert.match(page, /SearchableSelect/);
    assert.doesNotMatch(page, /Вставьте идентификатор пользователя/);
    assert.doesNotMatch(page, /placeholder=["']teacherId|UUID|uuid/);
  });

  it('Journey UI copy is gender-neutral (no gendered past tense)', () => {
    const hero = readFileSync(
      join(root, 'src/design-system/domain/JourneySummaryHero.jsx'),
      'utf8',
    );
    const progress = readFileSync(
      join(root, 'src/design-system/domain/JourneyProgress.jsx'),
      'utf8',
    );
    const shell = readFileSync(
      join(root, 'src/components/journey/JourneyPageShell.jsx'),
      'utf8',
    );
    const notify = readFileSync(
      join(
        root,
        'apps/api/src/modules/journey/journey-notify.service.ts',
      ),
      'utf8',
    );
    assert.match(hero, /Открыто достижений:/);
    assert.doesNotMatch(hero, /Ты уже открыл|открыл\(а\)|получил\(а\)/);
    assert.match(progress, /До следующего достижения:/);
    assert.match(progress, /Достигнуто высшее звание/);
    assert.doesNotMatch(progress, /Вы достигли/);
    assert.match(shell, /Достижение получено и добавлено в коллекцию/);
    assert.doesNotMatch(shell, /Поздравляем! Достижение добавлено в вашу/);
    assert.match(notify, /Достижение получено\. Путь LONGHUA продолжается!/);
    assert.doesNotMatch(notify, /Твой путь продолжается/);
  });

  it('Journey catalog has no child-school wording and keeps adult titles', () => {
    const catalog = readFileSync(
      join(root, 'apps/api/src/modules/journey/journey-catalog.ts'),
      'utf8',
    );
    assert.match(catalog, /Ну здравствуйте, ученики!/);
    assert.match(catalog, /Группа, я вас всех запомнил/);
    assert.match(catalog, /Армия китайских энтузиастов/);
    assert.doesNotMatch(catalog, /Ну здравствуйте, дети/);
    assert.doesNotMatch(catalog, /Дети, я вас всех запомнил/);
    assert.doesNotMatch(catalog, /Армия маленьких китайцев/);
    assert.doesNotMatch(catalog, /малыш|детск|ДЕТИ,\s*ТИХО/i);
  });

  it('Journey catalog has no hire_date or technical field names in copy', () => {
    const catalog = readFileSync(
      join(root, 'apps/api/src/modules/journey/journey-catalog.ts'),
      'utf8',
    );
    assert.match(catalog, /Один год с момента регистрации в LONGHUA/);
    assert.match(catalog, /Два года вместе с LONGHUA/);
    assert.doesNotMatch(catalog, /hire_date/);
    assert.doesNotMatch(catalog, /только completed/i);
    assert.doesNotMatch(catalog, /description: '[^']*BYN/);
  });
});
