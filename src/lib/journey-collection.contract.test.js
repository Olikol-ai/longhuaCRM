import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { describe, it } from 'node:test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

describe('LONGHUA Journey achievement collection UI', () => {
  it('exposes WoW-style journey domain components from design-system', () => {
    const index = readFileSync(join(root, 'src/design-system/index.js'), 'utf8');
    assert.match(index, /JourneyAchievementCard/);
    assert.match(index, /JourneySummaryHero/);
    assert.match(index, /JourneyProgress/);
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
    assert.match(shell, /JourneyAchievementCard/);
    assert.match(shell, /categoryId/);
    assert.match(shell, /CongratsOverlay|journey-congrats/);
    assert.match(card, /Не получено/);
    assert.match(card, /data-status/);
    assert.match(card, /status === 'earned'/);
  });

  it('ships WebP collectible icons for active lifetime titles', () => {
    const keys = [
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
    for (const key of keys) {
      assert.equal(
        existsSync(join(root, `public/brand/journey/${key}.webp`)),
        true,
        `missing icon ${key}.webp`,
      );
    }
  });
});
