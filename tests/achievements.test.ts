import assert from 'node:assert/strict';
import test from 'node:test';
import { amount, CATEGORIES, conditionOf, ICONS, nameOf, NAMES, themeOf } from '../src/achievements.ts';
import { TABLE } from '../src/mockAchievements.ts';

const ids = Object.values(CATEGORIES).flat().flatMap(theme => TABLE[theme].map((step, i) => ({ id: `${theme}:${i + 1}`, need: parseInt(step) })));

test('136 achievements, each with a name in three languages, a condition and an icon', () => {
  assert.equal(ids.length, 136);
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
  assert.equal(conditionOf('storyteller:1', 1, 'ru', 'USD'), 'Оставьте заметку к 1 сессии');
  assert.equal(conditionOf('storyteller:2', 10, 'uk', 'USD'), 'Залиште нотатку до 10 сесій');
  assert.equal(conditionOf('buffet:1', 3, 'uk', 'USD'), 'Зіграйте за один день у 3 різні гри');
  assert.equal(conditionOf('comeback:1', 1, 'uk', 'USD'), 'Поверніться до 1 гри після перерви від 180 днів');
  assert.equal(conditionOf('comeback:2', 5, 'ru', 'USD'), 'Вернитесь к 5 играм после перерыва от 180 дней');
  assert.equal(conditionOf('newYear:2', 3, 'ru', 'USD'), 'Встретьте 3 Новых года с игрой: сессия 31 декабря или 1 января');
  assert.equal(conditionOf('weekender:3', 52, 'uk', 'USD'), 'Грайте в обидва вихідні дні: 52 вікенди');
  assert.equal(conditionOf('perfectMonth:2', 2, 'ru', 'USD'), 'Проведите 2 календарных месяца, играя каждый день, без заморозки (не обязательно подряд)');
  assert.equal(conditionOf('perfectMonth:8', 24, 'uk', 'USD'), "Проведіть 24 календарні місяці, граючи щодня, без заморозки (не обов'язково поспіль)");
});

test('money carries the currency of the site; a value is never rounded up to the threshold', () => {
  assert.match(conditionOf('bigSpender:1', 100, 'uk', 'UAH'), /₴/);
  assert.equal(amount('bigSpender:2', 499.9, 'en', 'USD'), '$499');
  assert.equal(amount('timeIsRelative:1', 99.99, 'en', 'USD'), '99');
});
