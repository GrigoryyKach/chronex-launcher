// The phone's own words. Everything it shares with the window comes from ../i18n.ts.
import { lang, type Lang } from '../i18n.ts';

const en = {
  filters: 'Filters', filtersOn: 'Filters: {n}', showGames: 'Show games: {n}', apply: 'Done', reset: 'Reset', sortBy: 'Sorting',
  found: 'Games: {n}', level: 'Level', streak: 'Streak', days: 'days', more: 'More', close: 'Close', back: 'Back',
  stopShort: 'Stop', running: 'Timer running', start: 'Start timer', deleteGame: 'Delete game',
  emptyText: 'Add a game, or bring your library from the Chronex site.',
  signing: 'Signing in…', soundText: 'Sounds in Year in Review and for new levels and achievements',
  exportText: 'Save your library to a file. The Chronex site opens the same file.', exportButton: 'Save to a file',
  clearText: 'The library is kept inside the app on this phone.',
  recapStart: 'Tap to begin', recapHold: 'Hold to pause', share: 'Share', savePicture: 'Save picture', saved: 'Picture saved: {file}', shareFailed: 'The picture could not be shared.',
  anyPrice: 'Any', paused: 'Paused', exported: 'File saved: {name}',
};
type Key = keyof typeof en;

const ru: Record<Key, string> = {
  filters: 'Фильтры', filtersOn: 'Фильтры: {n}', showGames: 'Показать игры: {n}', apply: 'Готово', reset: 'Сбросить', sortBy: 'Сортировка',
  found: 'Игр: {n}', level: 'Уровень', streak: 'Серия', days: 'дн.', more: 'Ещё', close: 'Закрыть', back: 'Назад',
  stopShort: 'Стоп', running: 'Идёт таймер', start: 'Запустить таймер', deleteGame: 'Удалить игру',
  emptyText: 'Добавьте игру или перенесите библиотеку с сайта Chronex.',
  signing: 'Идёт вход…', soundText: 'Звуки в итогах года, при новом уровне и достижениях',
  exportText: 'Сохраните библиотеку в файл. Этот же файл открывает сайт Chronex.', exportButton: 'Сохранить в файл',
  clearText: 'Библиотека хранится внутри приложения на этом телефоне.',
  recapStart: 'Коснитесь, чтобы начать', recapHold: 'Удерживайте, чтобы поставить на паузу', share: 'Поделиться', savePicture: 'Сохранить картинку', saved: 'Картинка сохранена: {file}', shareFailed: 'Не удалось поделиться картинкой.',
  anyPrice: 'Любая', paused: 'Пауза', exported: 'Файл сохранён: {name}',
};

const uk: Record<Key, string> = {
  filters: 'Фільтри', filtersOn: 'Фільтри: {n}', showGames: 'Показати ігри: {n}', apply: 'Готово', reset: 'Скинути', sortBy: 'Сортування',
  found: 'Ігор: {n}', level: 'Рівень', streak: 'Серія', days: 'дн.', more: 'Ще', close: 'Закрити', back: 'Назад',
  stopShort: 'Стоп', running: 'Триває таймер', start: 'Запустити таймер', deleteGame: 'Видалити гру',
  emptyText: 'Додайте гру або перенесіть бібліотеку з сайту Chronex.',
  signing: 'Триває вхід…', soundText: 'Звуки в підсумках року, при новому рівні та досягненнях',
  exportText: 'Збережіть бібліотеку у файл. Цей самий файл відкриває сайт Chronex.', exportButton: 'Зберегти у файл',
  clearText: 'Бібліотека зберігається всередині застосунку на цьому телефоні.',
  recapStart: 'Торкніться, щоб почати', recapHold: 'Утримуйте, щоб поставити на паузу', share: 'Поділитися', savePicture: 'Зберегти картинку', saved: 'Картинку збережено: {file}', shareFailed: 'Не вдалося поділитися картинкою.',
  anyPrice: 'Будь-яка', paused: 'Пауза', exported: 'Файл збережено: {name}',
};

const dicts: Record<Lang, Record<Key, string>> = { en, ru, uk };
export const p = (key: Key, params: Record<string, string | number> = {}) =>
  dicts[lang][key].replace(/\{(\w+)\}/g, (m, name) => String(params[name] ?? m));
