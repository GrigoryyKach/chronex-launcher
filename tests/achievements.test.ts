import assert from 'node:assert/strict';
import test from 'node:test';
import { amount, CATEGORIES, conditionOf, ICONS, nameOf, NAMES, themeOf } from '../src/achievements.ts';
import { TABLE } from '../src/mockAchievements.ts';

const ids = Object.values(CATEGORIES).flat().flatMap(theme => TABLE[theme].map((step, i) => ({ id: `${theme}:${i + 1}`, need: parseInt(step) })));

test('96 achievements, each with a name in three languages, a condition and an icon', () => {
  assert.equal(ids.length, 96);
  for (const theme of Object.keys(TABLE) as (keyof typeof TABLE)[]) assert.equal(NAMES[theme].length, TABLE[theme].length, theme);
  for (const { id, need } of ids) {
    assert.ok(ICONS[themeOf(id)], id);
    for (const lang of ['en', 'ru', 'uk'] as const) {
      assert.notEqual(nameOf(id, lang), id);
      assert.match(conditionOf(id, need, lang, 'USD'), /\p{L}{3}/u, `${id} ${lang}`);
    }
  }
});

test('numbers take their grammatical form', () => {
  assert.equal(conditionOf('collector:1', 1, 'ru', 'USD'), 'Добавьте в библиотеку 1 игру');
  assert.equal(conditionOf('replayValue:1', 3, 'ru', 'USD'), 'Пройдите одну игру 3 раза');
  assert.equal(conditionOf('dailyGrind:1', 3, 'uk', 'USD'), 'Грайте 3 дні поспіль');
  assert.equal(conditionOf('platinumHunter:1', 1, 'en', 'USD'), 'Earn 1 platinum trophy');
  assert.equal(conditionOf('nightOwl:1', 1, 'en', 'USD'), 'Finish a session between 2 and 5 am');
});

test('money carries the currency of the site; a value is never rounded up to the threshold', () => {
  assert.match(conditionOf('bigSpender:1', 100, 'uk', 'UAH'), /₴/);
  assert.equal(amount('bigSpender:2', 499.9, 'en', 'USD'), '$499');
  assert.equal(amount('timeIsRelative:1', 99.99, 'en', 'USD'), '99');
});
