// The phone's own words. Everything it shares with the window comes from ../i18n.ts.
import { duration, lang, reword, t, type Lang } from '../i18n.ts';

reword('en', {
    'clear.snapshot': 'The current library is saved as a snapshot inside the app.',
    'clear.title': 'Delete the library from this phone?', 'clear.drive': 'The copy on Google Drive stays. The app signs out of Google.',
    'clear.done': 'The library is deleted from this phone.', 'sync.local': 'This phone only',
    'missing.title.one': 'The site’s copy is missing {n} entry from this phone',
    'missing.title.other': 'The site’s copy is missing {n} entries from this phone',
    'syncerr.gone': 'The copy is no longer on Drive. “Sync now” uploads the library from this phone there.', 'load.error': 'The app could not read its data.',
    'notice.sync_failed': 'Sync failed. Your sessions are kept on this phone.', 'err.newer': 'This file comes from a newer Chronex. Update the app.', 'syncerr.newer': 'This file comes from a newer Chronex. Update the app.',
    'set.clear': 'Delete library',
    'key.running': 'Timer running',
    'key.timerOnly': 'Start timer',
    'set.backupText': 'Load a saved chronex-backup.json file.',
    'roll.click': 'Tap to open',
    'roll.reroll': 'Roll again',
    'lib.add': 'Add',
  });
reword('ru', {
    'clear.snapshot': 'Нынешняя библиотека сохранится в снимке внутри приложения.',
    'clear.title': 'Удалить библиотеку с этого телефона?', 'clear.drive': 'Копия на Google Диске останется. Приложение выйдет из Google.',
    'clear.done': 'Библиотека удалена с этого телефона.', 'sync.local': 'Только этот телефон',
    'missing.title.one': 'В копии сайта нет {n} записи с этого телефона',
    'missing.title.few': 'В копии сайта нет {n} записей с этого телефона',
    'missing.title.many': 'В копии сайта нет {n} записей с этого телефона',
    'missing.title.other': 'В копии сайта нет {n} записи с этого телефона',
    'syncerr.gone': 'Копии на Диске больше нет. «Синхронизировать» загрузит туда библиотеку с телефона.', 'load.error': 'Приложение не смогло прочитать свои данные.',
    'notice.sync_failed': 'Синхронизация не удалась. Сессии сохранены на этом телефоне.', 'err.newer': 'Файл создан более новым Chronex. Обновите приложение.', 'syncerr.newer': 'Файл на Диске создан более новым Chronex. Обновите приложение.',
    'set.clear': 'Удалить библиотеку',
    'key.running': 'Таймер идёт',
    'key.timerOnly': 'Запустить таймер',
    'set.backupText': 'Загрузить сохранённый файл chronex-backup.json.',
    'roll.click': 'Коснитесь, чтобы открыть',
    'roll.reroll': 'Крутить ещё',
    'lib.add': 'Добавить',
  });
reword('uk', {
    'clear.snapshot': 'Нинішня бібліотека збережеться у знімку всередині застосунку.',
    'clear.title': 'Видалити бібліотеку з цього телефону?', 'clear.drive': 'Копія на Google Диску залишиться. Застосунок вийде з Google.',
    'clear.done': 'Бібліотеку видалено з цього телефону.', 'sync.local': 'Лише цей телефон',
    'missing.title.one': 'У копії сайту бракує {n} запису з цього телефону',
    'missing.title.few': 'У копії сайту бракує {n} записів з цього телефону',
    'missing.title.many': 'У копії сайту бракує {n} записів з цього телефону',
    'missing.title.other': 'У копії сайту бракує {n} запису з цього телефону',
    'syncerr.gone': 'Копії на Диску більше немає. «Синхронізувати» завантажить туди бібліотеку з телефону.', 'load.error': 'Застосунок не зміг прочитати свої дані.',
    'notice.sync_failed': 'Синхронізація не вдалася. Сесії збережено на цьому телефоні.', 'err.newer': 'Файл створено новішим Chronex. Оновіть застосунок.', 'syncerr.newer': 'Файл на Диску створено новішим Chronex. Оновіть застосунок.',
    'set.clear': 'Видалити бібліотеку',
    'key.running': 'Таймер триває',
    'key.timerOnly': 'Запустити таймер',
    'set.backupText': 'Завантажити збережений файл chronex-backup.json.',
    'roll.click': 'Торкніться, щоб відкрити',
    'roll.reroll': 'Крутити ще',
    'lib.add': 'Додати',
  });

const en = {
  filters: 'Filters', filtersOn: 'Filters: {n}', showGames: 'Show games: {n}', apply: 'Done', reset: 'Reset', sortBy: 'Sorting',
  found: 'Games: {n}', level: 'Level', streak: 'Streak', days: 'days', more: 'More', close: 'Close', back: 'Back',
  stopShort: 'Stop', running: 'Timer running', start: 'Start timer', deleteGame: 'Delete game',
  emptyText: 'Add a game, or bring over your own library.',
  signing: 'Signing in…', soundText: 'Sounds in Year in Review and for new levels and achievements',
  exportText: 'Save your library to a file.', exportButton: 'Save to a file',
  clearText: 'The library is kept inside the app on this phone.',
  recapStart: 'Tap to begin', recapHold: 'Hold to pause', share: 'Share', savePicture: 'Save', saved: 'Picture saved: {file}', shareFailed: 'The picture could not be shared.',
  anyPrice: 'Any', paused: 'Paused', exported: 'File saved: {name}',
};
type Key = keyof typeof en;

const ru: Record<Key, string> = {
  filters: 'Фильтры', filtersOn: 'Фильтры: {n}', showGames: 'Показать игры: {n}', apply: 'Готово', reset: 'Сбросить', sortBy: 'Сортировка',
  found: 'Игр: {n}', level: 'Уровень', streak: 'Серия', days: 'дн.', more: 'Ещё', close: 'Закрыть', back: 'Назад',
  stopShort: 'Стоп', running: 'Идёт таймер', start: 'Запустить таймер', deleteGame: 'Удалить игру',
  emptyText: 'Добавьте игру или перенесите свою библиотеку.',
  signing: 'Идёт вход…', soundText: 'Звуки в итогах года, при новом уровне и достижениях',
  exportText: 'Сохраните библиотеку в файл.', exportButton: 'Сохранить в файл',
  clearText: 'Библиотека хранится внутри приложения на этом телефоне.',
  recapStart: 'Коснитесь, чтобы начать', recapHold: 'Удерживайте, чтобы поставить на паузу', share: 'Поделиться', savePicture: 'Сохранить', saved: 'Картинка сохранена: {file}', shareFailed: 'Не удалось поделиться картинкой.',
  anyPrice: 'Любая', paused: 'Пауза', exported: 'Файл сохранён: {name}',
};

const uk: Record<Key, string> = {
  filters: 'Фільтри', filtersOn: 'Фільтри: {n}', showGames: 'Показати ігри: {n}', apply: 'Готово', reset: 'Скинути', sortBy: 'Сортування',
  found: 'Ігор: {n}', level: 'Рівень', streak: 'Серія', days: 'дн.', more: 'Ще', close: 'Закрити', back: 'Назад',
  stopShort: 'Стоп', running: 'Триває таймер', start: 'Запустити таймер', deleteGame: 'Видалити гру',
  emptyText: 'Додайте гру або перенесіть свою бібліотеку.',
  signing: 'Триває вхід…', soundText: 'Звуки в підсумках року, при новому рівні та досягненнях',
  exportText: 'Збережіть бібліотеку у файл.', exportButton: 'Зберегти у файл',
  clearText: 'Бібліотека зберігається всередині застосунку на цьому телефоні.',
  recapStart: 'Торкніться, щоб почати', recapHold: 'Утримуйте, щоб поставити на паузу', share: 'Поділитися', savePicture: 'Зберегти', saved: 'Картинку збережено: {file}', shareFailed: 'Не вдалося поділитися картинкою.',
  anyPrice: 'Будь-яка', paused: 'Пауза', exported: 'Файл збережено: {name}',
};

const dicts: Record<Lang, Record<Key, string>> = { en, ru, uk };
export const p = (key: Key, params: Record<string, string | number> = {}) =>
  dicts[lang][key].replace(/\{(\w+)\}/g, (m, name) => String(params[name] ?? m));

/** A card's hours: whole ones from the first hour, so the line stays one line. */
export const cardHours = (hours: number) => (hours < 1 ? duration(hours) : `${Math.round(hours)} ${t('unit.h')}`);
