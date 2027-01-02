// What the achievements are called and how they are asked for. Thresholds and rarity come from the core.
import type { Lang } from './i18n.ts';

export const CATEGORIES = {
  library: ['collector', 'platformAgnostic', 'bigSpender'],
  time: ['marathoner', 'timeIsRelative', 'regular', 'nightOwl', 'storyteller', 'earlyBird', 'buffet'],
  progress: ['finisher', 'platinumHunter', 'speedrunner', 'patience', 'critic', 'replayValue', 'focusMode', 'soulmate', 'comeback', 'masterpiece'],
  consistency: ['dailyGrind', 'iceBreaker', 'perfectMonth', 'weekender', 'newYear'],
} as const;
export type Category = keyof typeof CATEGORIES;
export type Theme = (typeof CATEGORIES)[Category][number];

/** As named in icons.ts; the first sixteen themes have the site's icons. */
export const ICONS = {
  collector: 'bookOpen', platformAgnostic: 'layers', bigSpender: 'wallet',
  marathoner: 'timer', timeIsRelative: 'clock4', regular: 'listChecks', nightOwl: 'moon',
  finisher: 'circleCheck', platinumHunter: 'medal', speedrunner: 'zap', patience: 'hourglass', critic: 'star', replayValue: 'repeat', focusMode: 'target',
  dailyGrind: 'flame', iceBreaker: 'snowflake',
  storyteller: 'notebook', earlyBird: 'coffee', buffet: 'utensils', soulmate: 'heartHandshake', comeback: 'undo', masterpiece: 'crown',
  weekender: 'calendarDays', newYear: 'partyPopper', perfectMonth: 'calendarCheck',
} as const satisfies Record<Theme, string>;

/** [en, ru, uk] for each step of a theme. */
export const NAMES: Record<Theme, [string, string, string][]> = {
  collector: [
    ['First Shelf', 'Первая полка', 'Перша полиця'],
    ['The Backlog Begins', 'Бэклог начинается', 'Беклог починається'],
    ['Digital Hoarder', 'Цифровой Плюшкин', 'Цифровий Плюшкін'],
    ['The Archivist', 'Хранитель архива', 'Хранитель архіву'],
    ['Library of Alexandria', 'Александрийская библиотека', 'Александрійська бібліотека'],
  ],
  platformAgnostic: [
    ['Tourist', 'Турист', 'Турист'],
    ['Cable Jungle', 'Джунгли проводов', 'Джунглі дротів'],
    ['Every Box Under the TV', 'Всё, что влезло под телевизор', 'Усе, що влізло під телевізор'],
  ],
  bigSpender: [
    ['Just One Game', 'Всего одна игра', 'Лише одна гра'],
    ['It Was on Sale', 'Это было по скидке', 'Це було зі знижкою'],
    ['Straight to the Cart', 'Сразу в корзину', 'Одразу в кошик'],
    ['Sale Season', 'Охота на скидки', 'Полювання на знижки'],
    ['Better Not to Count', 'Лучше не считать', 'Краще не рахувати'],
    ['Critical Hit to the Wallet', 'Крит по кошельку', 'Крит по гаманцю'],
    ['Patron of the Arts', 'Меценат индустрии', 'Меценат індустрії'],
    ["A Publisher's Dream", 'Мечта издателя', 'Мрія видавця'],
    ["Dragon's Hoard", 'Сокровищница дракона', 'Скарбниця дракона'],
  ],
  marathoner: [
    ['Just One More Turn', 'Ещё один ход', 'Ще один хід'],
    ['Dinner Can Wait', 'Ужин подождёт', 'Вечеря зачекає'],
    ['Full-Time Job', 'Полный рабочий день', 'Повний робочий день'],
    ['What Day Is It?', 'Какой сегодня день?', 'Який сьогодні день?'],
  ],
  timeIsRelative: [
    ['Warming Up', 'Разминка', 'Розминка'],
    ['Force of Habit', 'Вошло в привычку', 'Увійшло у звичку'],
    ['Thousand-Hour Club', 'Клуб тысячи часов', 'Клуб тисячі годин'],
    ['Lord of Time', 'Повелитель времени', 'Володар часу'],
    ['Ten Thousand Hours', 'Мастер десяти тысяч', 'Майстер десяти тисяч'],
    ['Event Horizon', 'Горизонт событий', 'Горизонт подій'],
    ['Geological Era', 'Геологическая эпоха', 'Геологічна епоха'],
    ['Heat Death of the Universe', 'Тепловая смерть Вселенной', 'Теплова смерть Всесвіту'],
  ],
  regular: [
    ['Press Start', 'Нажмите Start', 'Натисніть Start'],
    ['Here Again', 'Снова здесь', 'Знову тут'],
    ['Muscle Memory', 'Мышечная память', "М'язова пам'ять"],
    ['Part of the Furniture', 'Часть интерьера', "Частина інтер'єру"],
  ],
  nightOwl: [
    ['Five More Minutes', 'Ещё пять минут', "Ще п'ять хвилин"],
    ['Night Shift', 'Ночная смена', 'Нічна зміна'],
    ['Sleep Is a Side Quest', 'Сон — побочный квест', 'Сон — побічний квест'],
  ],
  finisher: [
    ['Roll Credits', 'Титры', 'Титри'],
    ['To the Very End', 'До самого конца', 'До самого кінця'],
    ['Fifty Endings', 'Полсотни финалов', 'Пів сотні фіналів'],
    ['Backlog Slayer', 'Гроза бэклога', 'Гроза беклогу'],
    ['Final Boss', 'Финальный босс', 'Фінальний бос'],
    ['No Unfinished Business', 'Без незаконченных дел', 'Без незавершених справ'],
    ['The End of Everything', 'Конец всему', 'Кінець усьому'],
  ],
  platinumHunter: [
    ['First Shine', 'Первый блеск', 'Перший блиск'],
    ['By the Checklist', 'Строго по списку', 'Суворо за списком'],
    ['Trophy Cabinet', 'Шкаф для трофеев', 'Шафа для трофеїв'],
    ['Perfectionist', 'Перфекционист', 'Перфекціоніст'],
    ['Platinum Vein', 'Платиновая жила', 'Платинова жила'],
    ['One Hundred Percent', 'Сто из ста', 'Сто зі ста'],
  ],
  speedrunner: [
    ['Weekend Plans', 'Планы на выходные', 'Плани на вихідні'],
    ["Can't Put It Down", 'Не оторваться', 'Не відірватися'],
    ['Skip Cutscene', 'Пропустить ролик', 'Пропустити ролик'],
    ['No Brakes', 'Без тормозов', 'Без гальм'],
    ['Credits on Fast-Forward', 'Титры на перемотке', 'Титри на перемотці'],
    ['Frame Perfect', 'Кадр в кадр', 'Кадр у кадр'],
    ['Sound Barrier', 'Звуковой барьер', "Звуковий бар'єр"],
    ['Speed of Light', 'Скорость света', 'Швидкість світла'],
    ['Finished Before Release', 'Пройдено до релиза', 'Пройдено до релізу'],
  ],
  patience: [
    ['Better Late Than Never', 'Лучше поздно, чем никогда', 'Краще пізно, ніж ніколи'],
    ['Where Were We?', 'На чём мы остановились?', 'На чому ми зупинилися?'],
    ['Aged Like Wine', 'Выдержка как у вина', 'Витримка як у вина'],
    ['The Long Game', 'Игра вдолгую', 'Гра вдовгу'],
    ['Zen Master', 'Мастер дзен', 'Майстер дзен'],
    ['Slow and Steady', 'Тише едешь', 'Тихіше їдеш'],
    ['Carbon Dating', 'Радиоуглеродный анализ', 'Радіовуглецевий аналіз'],
    ['Speed of a Glacier', 'Со скоростью ледника', 'Зі швидкістю льодовика'],
    ['Eternity Can Wait', 'Вечность подождёт', 'Вічність зачекає'],
  ],
  critic: [
    ['Strong Opinion', 'Есть мнение', 'Є думка'],
    ['Out of Ten', 'Сколько из десяти?', 'Скільки з десяти?'],
    ['Hard to Please', 'Трудно угодить', 'Важко догодити'],
    ['A One-Person Press', 'Сам себе редакция', 'Сам собі редакція'],
    ['Supreme Judge', 'Верховный судья', 'Верховний суддя'],
    ['The Last Word', 'Последняя инстанция', 'Остання інстанція'],
  ],
  replayValue: [
    ['Once More, with Feeling', 'Ещё раз, с чувством', 'Ще раз, із почуттям'],
    ['Favourite Record', 'Любимая пластинка', 'Улюблена платівка'],
    ['I Know Every Corner', 'Знаю каждый угол', 'Знаю кожен кут'],
    ['New Game Plus', 'Новая игра+', 'Нова гра+'],
    ['Time Loop', 'Временная петля', 'Часова петля'],
  ],
  focusMode: [
    ['The One and Only', 'Только она одна', 'Тільки вона одна'],
    ['Tunnel Vision', 'Туннельное зрение', 'Тунельний зір'],
  ],
  dailyGrind: [
    ['Hat-Trick', 'Хет-трик', 'Хет-трик'],
    ['Perfect Week', 'Идеальная неделя', 'Ідеальний тиждень'],
    ['Monthly Pass', 'Месячный абонемент', 'Місячний абонемент'],
    ['A Hundred Days', 'Сто дней подряд', 'Сто днів поспіль'],
    ['Unstoppable', 'Не остановить', 'Не зупинити'],
    ['Once Around the Sun', 'Круг вокруг Солнца', 'Коло навколо Сонця'],
    ['Undying Flame', 'Негасимое пламя', "Незгасне полум'я"],
  ],
  iceBreaker: [
    ['Icebreaker', 'Ледокол', 'Криголам'],
    ['Snow Day', 'Снежный день', 'Сніговий день'],
    ['Cold Snap', 'Похолодание', 'Похолодання'],
    ['Cool Head', 'Холодная голова', 'Холодна голова'],
    ['Deep Freeze', 'Глубокая заморозка', 'Глибока заморозка'],
    ['Permafrost', 'Вечная мерзлота', 'Вічна мерзлота'],
    ['Ice Age', 'Ледниковый период', 'Льодовиковий період'],
    ['Absolute Zero', 'Абсолютный ноль', 'Абсолютний нуль'],
    ['Cryosleep', 'Криосон', 'Кріосон'],
  ],
  storyteller: [
    ['Dear Diary', 'Дорогой дневник', 'Любий щоденнику'],
    ['Notes in the Margins', 'Заметки на полях', 'Нотатки на берегах'],
    ['Live from the Scene', 'Репортаж с места событий', 'Репортаж із місця подій'],
    ['The Chronicler', 'Летописец', 'Літописець'],
    ['Memoirs, Volume One', 'Мемуары, том первый', 'Мемуари, том перший'],
  ],
  earlyBird: [
    ['Before the Coffee', 'Ещё до кофе', 'Ще до кави'],
    ['Sunrise with a Gamepad', 'Рассвет с геймпадом', 'Світанок із геймпадом'],
    ['The Rooster Overslept', 'Петух проспал', 'Півень проспав'],
  ],
  buffet: [
    ['Tasting Menu', 'Дегустация', 'Дегустація'],
    ['Channel Surfing', 'Щёлкаю каналы', 'Клацаю канали'],
    ["Can't Decide", 'Муки выбора', 'Муки вибору'],
    ['Chaos Theory', 'Теория хаоса', 'Теорія хаосу'],
  ],
  soulmate: [
    ["It's Getting Serious", 'Всё серьёзно', 'Усе серйозно'],
    ['Moved In Together', 'Съехались', "З'їхалися"],
    ['Like an Old Couple', 'Как старая пара', 'Як старе подружжя'],
    ['Till the Servers Go Dark', 'Пока не отключат серверы', 'Поки не вимкнуть сервери'],
    ['Not Just a Game Anymore', 'Это уже не просто игра', 'Це вже не просто гра'],
  ],
  comeback: [
    ['Long Time No See', 'Сколько лет, сколько зим', 'Скільки літ, скільки зим'],
    ['What Does This Button Do?', 'А что делает эта кнопка?', 'А що робить ця кнопка?'],
    ['The Prodigal Player', 'Блудный игрок', 'Блудний гравець'],
    ['Necromancer', 'Некромант', 'Некромант'],
  ],
  masterpiece: [
    ['Love at First Launch', 'Любовь с первого запуска', 'Кохання з першого запуску'],
    ['Soft-Hearted', 'Доброе сердце', 'Добре серце'],
    ['Hall of Fame', 'Зал славы', 'Зала слави'],
    ['Everything Is a Masterpiece', 'Всё шедевр', 'Усе шедевр'],
  ],
  weekender: [
    ['Both Days Booked', 'Оба дня заняты', 'Обидва дні зайняті'],
    ['Weekend Warrior', 'Воин выходного дня', 'Воїн вихідного дня'],
    ['A Year of Weekends', 'Год из одних выходных', 'Рік із самих вихідних'],
    ['Monday Is a Myth', 'Понедельник — это миф', 'Понеділок — це міф'],
  ],
  newYear: [
    ['Confetti on the Gamepad', 'Оливье и геймпад', "Олів'є та геймпад"],
    ['Fireworks Can Wait', 'Салют подождёт', 'Салют зачекає'],
    ['A Family Tradition', 'Уже традиция', 'Уже традиція'],
  ],
  perfectMonth: [
    ['A Month Without Ice', 'Месяц без льда', 'Місяць без льоду'],
    ['Not a Fluke', 'Не случайность', 'Не випадковість'],
    ['Quarterly Report', 'Квартальный отчёт', 'Квартальний звіт'],
    ['Half a Year, No Gaps', 'Полгода без пробелов', 'Пів року без пропусків'],
    ['Iron Schedule', 'Железный график', 'Залізний графік'],
    ['Twelve out of Twelve', 'Двенадцать из двенадцати', 'Дванадцять із дванадцяти'],
    ['Master of the Calendar', 'Хозяин календаря', 'Господар календаря'],
    ['Eternal Summer', 'Вечное лето', 'Вічне літо'],
  ],
};

const column = { en: 0, ru: 1, uk: 2 } as const;
const split = (id: string) => id.split(':') as [Theme, string];

export const themeOf = (id: string) => split(id)[0];

export function nameOf(id: string, lang: Lang): string {
  const [theme, step] = split(id);
  return NAMES[theme]?.[Number(step) - 1]?.[column[lang]] ?? id;
}

/** "What to do", with the number in the right grammatical form. */
export function conditionOf(id: string, need: number, lang: Lang, currency: string): string {
  const n = new Intl.NumberFormat(lang).format(need);
  const rule = new Intl.PluralRules(lang).select(need);
  /** "1 игру", "3 игры", "5 игр" */
  const of = (one: string, few: string, many: string) => `${n} ${rule === 'one' ? one : rule === 'few' ? few : many}`;
  const en = (word: string, words = `${word}s`) => `${n} ${need === 1 ? word : words}`;
  const texts: Record<Theme, () => [string, string, string]> = {
    collector: () => [`Add ${en('game')} to your library`, `Добавьте в библиотеку ${of('игру', 'игры', 'игр')}`, `Додайте в бібліотеку ${of('гру', 'гри', 'ігор')}`],
    platformAgnostic: () => [`Have games on ${en('platform')}`, `Соберите игры с ${n} платформ`, `Зберіть ігри з ${n} платформ`],
    bigSpender: () => {
      const sum = money(need, lang, currency, 0);
      return [`Own games worth ${sum}`, `Соберите библиотеку стоимостью ${sum}`, `Зберіть бібліотеку вартістю ${sum}`];
    },
    marathoner: () => [`Play ${en('hour')} in one session`, `Играйте ${of('час', 'часа', 'часов')} подряд`, `Грайте ${of('годину', 'години', 'годин')} поспіль`],
    timeIsRelative: () => [`Play for ${en('hour')}`, `Наиграйте ${of('час', 'часа', 'часов')}`, `Награйте ${of('годину', 'години', 'годин')}`],
    regular: () => [`Log ${en('session')}`, `Запишите ${of('сессию', 'сессии', 'сессий')}`, `Запишіть ${of('сесію', 'сесії', 'сесій')}`],
    nightOwl: () => [`Finish ${need === 1 ? 'a session' : en('session')} between 2 and 5 am`, `Закончите ${of('сессию', 'сессии', 'сессий')} между 2:00 и 5:00`, `Завершіть ${of('сесію', 'сесії', 'сесій')} між 2:00 і 5:00`],
    finisher: () => [`Finish ${en('game')}`, `Пройдите ${of('игру', 'игры', 'игр')}`, `Пройдіть ${of('гру', 'гри', 'ігор')}`],
    platinumHunter: () => [`Earn ${en('platinum trophy', 'platinum trophies')}`, `Получите ${of('платину', 'платины', 'платин')}`, `Здобудьте ${of('платину', 'платини', 'платин')}`],
    speedrunner: () => [`Finish ${en('game')} within 7 days of starting`, `Пройдите ${of('игру', 'игры', 'игр')} за 7 дней с первого запуска`, `Пройдіть ${of('гру', 'гри', 'ігор')} за 7 днів від першого запуску`],
    patience: () => [`Finish ${en('game')} 2 years or more after starting`, `Пройдите ${of('игру', 'игры', 'игр')} спустя 2 года после первого запуска`, `Пройдіть ${of('гру', 'гри', 'ігор')} через 2 роки після першого запуску`],
    critic: () => [`Rate ${en('game')}`, `Оцените ${of('игру', 'игры', 'игр')}`, `Оцініть ${of('гру', 'гри', 'ігор')}`],
    replayValue: () => [`Finish the same game ${en('time')}`, `Пройдите одну игру ${of('раз', 'раза', 'раз')}`, `Пройдіть одну гру ${of('раз', 'рази', 'разів')}`],
    focusMode: () => [`Play one game ${en('session')} in a row`, `Играйте в одну игру ${of('сессию', 'сессии', 'сессий')} подряд`, `Грайте в одну гру ${of('сесію', 'сесії', 'сесій')} поспіль`],
    dailyGrind: () => [`Play ${en('day')} in a row`, `Играйте ${of('день', 'дня', 'дней')} подряд`, `Грайте ${of('день', 'дні', 'днів')} поспіль`],
    iceBreaker: () => [`Use ${need === 1 ? 'a streak freeze day' : en('streak freeze day')}`, `Используйте ${of('день', 'дня', 'дней')} заморозки серии`, `Використайте ${of('день', 'дні', 'днів')} заморозки серії`],
    storyteller: () => [need === 1 ? 'Add a note to 1 session' : `Add notes to ${en('session')}`, `Оставьте заметку к ${n} ${rule === 'one' ? 'сессии' : 'сессиям'}`, `Залиште нотатку до ${n} ${rule === 'one' ? 'сесії' : 'сесій'}`],
    earlyBird: () => [`Start ${en('session')} between 5 and 8 am`, `Начните ${of('сессию', 'сессии', 'сессий')} между 5:00 и 8:00`, `Почніть ${of('сесію', 'сесії', 'сесій')} між 5:00 і 8:00`],
    buffet: () => [`Play ${en('different game')} in one day`, `Сыграйте за один день в ${of('разную игру', 'разные игры', 'разных игр')}`, `Зіграйте за один день у ${of('різну гру', 'різні гри', 'різних ігор')}`],
    soulmate: () => [`Play one game for ${en('hour')}`, `Наиграйте в одной игре ${of('час', 'часа', 'часов')}`, `Награйте в одній грі ${of('годину', 'години', 'годин')}`],
    comeback: () => [`Return to ${en('game')} after a break of 180 days or more`, `Вернитесь к ${n} ${rule === 'one' ? 'игре' : 'играм'} после перерыва от 180 дней`, `Поверніться до ${n} ${rule === 'one' ? 'гри' : 'ігор'} після перерви від 180 днів`],
    masterpiece: () => [`Rate ${en('game')} 10 out of 10`, `Оцените ${of('игру', 'игры', 'игр')} на 10 из 10`, `Оцініть ${of('гру', 'гри', 'ігор')} на 10 з 10`],
    weekender: () => [`Play on both days of ${en('weekend')}`, `Играйте в оба выходных дня: ${of('уик-энд', 'уик-энда', 'уик-эндов')}`, `Грайте в обидва вихідні дні: ${of('вікенд', 'вікенди', 'вікендів')}`],
    newYear: () => [`Play on 31 December or 1 January to see in ${en('New Year')}`, `Встретьте ${of('Новый год', 'Новых года', 'Новых годов')} с игрой: сессия 31 декабря или 1 января`, `Зустріньте ${of('Новий рік', 'Нові роки', 'Нових років')} з грою: сесія 31 грудня або 1 січня`],
    perfectMonth: () => need === 1
      ? ['Play every day of a calendar month without using a freeze day', 'Играйте каждый день целый календарный месяц без заморозки', 'Грайте щодня цілий календарний місяць без заморозки']
      : [`Play every day of ${n} calendar months without using a freeze day (they need not be in a row)`,
        `Проведите ${of('календарный месяц', 'календарных месяца', 'календарных месяцев')}, играя каждый день, без заморозки (не обязательно подряд)`,
        `Проведіть ${of('календарний місяць', 'календарні місяці', 'календарних місяців')}, граючи щодня, без заморозки (не обов'язково поспіль)`],
  };
  return texts[themeOf(id)]()[column[lang]];
}

/** `digits` after the point; left out: cents only when there are some. */
export function money(sum: number, lang: Lang, currency: string, digits?: number): string {
  const cents = Math.round(sum * 100) % 100 ? 2 : 0;
  return new Intl.NumberFormat(lang, { style: 'currency', currency, currencyDisplay: 'narrowSymbol', minimumFractionDigits: digits === undefined ? cents : 0, maximumFractionDigits: digits ?? cents }).format(sum);
}

/** The value as it is shown beside the threshold: rounded down, so it never reads as reached before it is. */
export function amount(id: string, value: number, lang: Lang, currency: string): string {
  const whole = Math.floor(value);
  return themeOf(id) === 'bigSpender' ? money(whole, lang, currency, 0) : new Intl.NumberFormat(lang).format(whole);
}
