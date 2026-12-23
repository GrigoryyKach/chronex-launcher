export type Lang = 'en' | 'ru' | 'uk';

const en = {
  'nav.play': 'Play', 'nav.library': 'Library', 'nav.settings': 'Settings', 'nav.label': 'Sections',
  'search.label': 'Search games', 'search.placeholder': 'Search, Ctrl+K',
  'win.minimize': 'Minimize', 'win.maximize': 'Maximize', 'win.close': 'Close',
  'sync.local': 'This computer only', 'sync.off': 'Not signed in', 'sync.idle': 'Synced {time}', 'sync.never': 'Signed in',
  'sync.syncing': 'Syncing', 'sync.offline': 'Offline', 'sync.error': 'Sync failed', 'sync.expired': 'Sign in again',
  'sync.pending': '{n} waiting',
  'status.PLANS': 'Plans', 'status.PLAYING': 'Playing', 'status.DONE': 'Done', 'status.DROPPED': 'Dropped', 'platinum': 'Platinum',
  'game.hours': 'Played', 'game.last': 'Last played', 'game.never': 'Not yet', 'game.status': 'Status', 'game.rating': 'Rating',
  'key.play': 'Play', 'key.choose': 'Choose launch file', 'key.timerOnly': 'Start timer only', 'key.stop': 'Stop and save',
  'key.discard': 'Discard', 'key.waiting': 'Waiting for the game…', 'key.running': 'Playing now', 'key.manual': 'Stop the timer yourself when you finish.',
  'key.auto': 'Stops on its own when the game closes.', 'key.elsewhere': 'The timer is running for {title}.', 'key.show': 'Show that game',
  'file.change': 'Change', 'file.remove': 'Remove', 'file.steam': 'Through Steam',
  'file.gone': 'The file is no longer there. Choose it again.', 'file.manual': 'This file cannot be watched, stop the timer by hand.',
  'sessions.title': 'Recent sessions', 'sessions.empty': 'No sessions yet. They appear here after you play.',
  'sessions.loading': 'Loading sessions', 'sessions.error': 'Sessions did not load.', 'sessions.pending': 'Not in Drive yet',
  'shelf.label': 'Games', 'shelf.prev': 'Previous game', 'shelf.next': 'Next game',
  'day.today': 'Today', 'day.prev': 'Previous day', 'day.next': 'Next day', 'day.label': 'Sessions by hour',
  'day.untimed': '+ {hours} without a time', 'day.empty': 'Nothing played', 'day.now': 'now', 'day.hint': 'Point at a bar to see the game',
  'lib.filter': 'Filter', 'filter.all': 'All', 'filter.ready': 'Ready to launch', 'lib.sort': 'Sort by',
  'sort.last': 'Last played', 'sort.hours': 'Hours', 'sort.title': 'Title', 'lib.add': 'Add game',
  'lib.none': 'No games match.', 'lib.reset': 'Show all games', 'lib.playCard': 'Play {title}',
  'add.title': 'Add a game', 'add.file': 'Choose launch file', 'add.fileOptional': 'Optional. The title fills in from the file.',
  'add.name': 'Title', 'add.save': 'Add', 'add.cancel': 'Cancel', 'add.needName': 'Enter a title.',
  'discard.title': 'Discard this session?', 'discard.text': 'The time on the timer will not be saved.', 'discard.yes': 'Discard time', 'discard.no': 'Keep timing',
  'first.title': 'Your library is empty', 'first.text': 'The Chronex site stays as it is. The launcher reads and writes the same backup file.',
  'first.signin': 'Sign in with Google', 'first.import': 'Open a backup file', 'first.add': 'Add your first game',
  'missing.title.one': 'The site’s copy is missing {n} entry from this launcher',
  'missing.title.other': 'The site’s copy is missing {n} entries from this launcher',
  'missing.game': 'added game', 'set.backupDrive': 'Google Drive is connected, so the library comes from there.', 'err.signed_in': 'Google Drive is connected: the library comes from there, so a file is not opened.', 'syncerr.gone': 'The copy is no longer on Drive. “Sync now” uploads the library from this launcher there.', 'missing.show': 'Show the list', 'missing.hide': 'Hide the list', 'missing.add': 'Add them back', 'missing.leave': 'Leave them out',
  'set.drive': 'Google Drive', 'set.nokeys': 'This build has no Google keys, so it cannot sign in. You can still open a backup file.',
  'set.driveOff': 'Sign in to share one library with the site.', 'set.signin': 'Sign in with Google', 'set.signing': 'Waiting for your browser',
  'set.signout': 'Sign out', 'set.syncNow': 'Sync now', 'set.lastSync': 'Last sync', 'set.notYet': 'Not yet',
  'set.backup': 'Backup file', 'set.backupText': 'Load a chronex-backup.json saved from the site.', 'set.import': 'Open a backup file',
  'set.behaviour': 'While a game runs', 'set.tray': 'Hide to the tray', 'set.minimize': 'Minimize the window', 'set.stay': 'Keep the window open',
  'set.closeToTray': 'Closing the window keeps the launcher in the tray', 'set.language': 'Language', 'set.data': 'Data folder',
  'set.dataText': 'Library, launch files and sync snapshots.', 'set.openData': 'Open folder',
  'set.support': 'Support the author', 'set.supportText': 'If you find this app useful, you can support its development.',
  'set.supportButton': 'Support on Donatello', 'set.scan': 'Scan with your phone', 'set.qrAlt': 'QR code for donatello.to/MicsGame',
  'set.about': 'About', 'set.version': 'Chronex Launcher {version}', 'set.site': 'Open the Chronex site', 'set.licenses': 'Icons: Lucide. Fonts: Onest, Tektur.',
  'load.label': 'Loading your library', 'load.error': 'The launcher could not read its data.', 'load.retry': 'Try again',
  'notice.session_saved': 'Saved {hours} of {title}', 'notice.not_detected': '{title} was not detected. The timer is stopped.',
  'notice.resumed': 'Still timing {title}', 'notice.sync_failed': 'Sync failed. Your sessions are kept on this computer.',
  'notice.library_replaced': 'The library from Drive is now in use. The previous one is in the data folder.',
  'notice.imported': 'Games loaded: {n}', 'notice.close': 'Dismiss',
  'err.unsupported': 'This type of file cannot be launched.', 'err.duplicate': 'A game with this title is already in the library.',
  'err.missing': 'The file is no longer there. Choose it again.', 'err.failed': 'That did not work. Try again.',
  'err.busy': 'A game or a timer is already running.', 'err.invalid': 'This is not a Chronex backup file.',
  'err.newer': 'This file comes from a newer Chronex. Update the launcher.', 'err.no_drive_scope': 'Access to Google Drive was not allowed. Sign in again and tick it.',
  'err.cancelled': 'Sign-in was cancelled.',
  'syncerr.newer': 'This file comes from a newer Chronex. Update the launcher.', 'syncerr.invalid': 'The file on Drive is not a readable Chronex backup.', 'syncerr.network': 'No connection to Google Drive. Your sessions will be sent later.', 'syncerr.http': 'Google Drive refused the request. Try Sync now in a moment.',
  'unit.h': 'h', 'unit.min': 'min',
};

export type Key = keyof typeof en;
type Dict = Record<Key, string> & Partial<Record<`${string}.${'few' | 'many'}`, string>>;

const ru: Dict = {
  'nav.play': 'Игра', 'nav.library': 'Библиотека', 'nav.settings': 'Настройки', 'nav.label': 'Разделы',
  'search.label': 'Поиск игр', 'search.placeholder': 'Поиск, Ctrl+K',
  'win.minimize': 'Свернуть', 'win.maximize': 'Развернуть', 'win.close': 'Закрыть',
  'sync.local': 'Только этот компьютер', 'sync.off': 'Вход не выполнен', 'sync.idle': 'Синхронизировано {time}', 'sync.never': 'Вход выполнен',
  'sync.syncing': 'Синхронизация', 'sync.offline': 'Нет сети', 'sync.error': 'Ошибка синхронизации', 'sync.expired': 'Войдите снова',
  'sync.pending': 'ждут: {n}',
  'status.PLANS': 'В планах', 'status.PLAYING': 'Играю', 'status.DONE': 'Пройдено', 'status.DROPPED': 'Брошено', 'platinum': 'Платина',
  'game.hours': 'Наиграно', 'game.last': 'Последний запуск', 'game.never': 'Ещё не было', 'game.status': 'Статус', 'game.rating': 'Оценка',
  'key.play': 'Играть', 'key.choose': 'Выбрать файл запуска', 'key.timerOnly': 'Только таймер', 'key.stop': 'Остановить',
  'key.discard': 'Не сохранять', 'key.waiting': 'Ждём запуска игры…', 'key.running': 'Игра идёт', 'key.manual': 'Остановите таймер сами, когда закончите.',
  'key.auto': 'Остановится сам, когда игра закроется.', 'key.elsewhere': 'Таймер идёт для игры «{title}».', 'key.show': 'Показать эту игру',
  'file.change': 'Изменить', 'file.remove': 'Отвязать', 'file.steam': 'Через Steam',
  'file.gone': 'Файла больше нет на месте. Выберите его заново.', 'file.manual': 'За этим файлом нельзя следить, таймер останавливается вручную.',
  'sessions.title': 'Последние сессии', 'sessions.empty': 'Сессий пока нет. Они появятся здесь после игры.',
  'sessions.loading': 'Загружаем сессии', 'sessions.error': 'Сессии не загрузились.', 'sessions.pending': 'Ещё не на Диске',
  'shelf.label': 'Игры', 'shelf.prev': 'Предыдущая игра', 'shelf.next': 'Следующая игра',
  'day.today': 'Сегодня', 'day.prev': 'Предыдущий день', 'day.next': 'Следующий день', 'day.label': 'Сессии по часам',
  'day.untimed': '+ {hours} без времени', 'day.empty': 'Игр не было', 'day.now': 'сейчас', 'day.hint': 'Наведите на отрезок, чтобы увидеть игру',
  'lib.filter': 'Фильтр', 'filter.all': 'Все', 'filter.ready': 'Готовы к запуску', 'lib.sort': 'Сортировка',
  'sort.last': 'По запуску', 'sort.hours': 'По часам', 'sort.title': 'По названию', 'lib.add': 'Добавить игру',
  'lib.none': 'Подходящих игр нет.', 'lib.reset': 'Показать все игры', 'lib.playCard': 'Играть в {title}',
  'add.title': 'Новая игра', 'add.file': 'Выбрать файл запуска', 'add.fileOptional': 'Необязательно. Название подставится из файла.',
  'add.name': 'Название', 'add.save': 'Добавить', 'add.cancel': 'Отмена', 'add.needName': 'Введите название.',
  'discard.title': 'Не сохранять эту сессию?', 'discard.text': 'Время на таймере пропадёт.', 'discard.yes': 'Удалить время', 'discard.no': 'Продолжить отсчёт',
  'first.title': 'Библиотека пуста', 'first.text': 'Сайт Chronex останется прежним. Лаунчер читает и пишет тот же файл копии.',
  'first.signin': 'Войти в Google', 'first.import': 'Открыть файл копии', 'first.add': 'Добавить первую игру',
  'missing.title.one': 'В копии сайта нет {n} записи из этого лаунчера',
  'missing.title.few': 'В копии сайта нет {n} записей из этого лаунчера',
  'missing.title.many': 'В копии сайта нет {n} записей из этого лаунчера',
  'missing.title.other': 'В копии сайта нет {n} записи из этого лаунчера',
  'missing.game': 'добавленная игра', 'set.backupDrive': 'Google Диск подключён, поэтому библиотека берётся оттуда.', 'err.signed_in': 'Google Диск подключён: библиотека берётся оттуда, поэтому файл не открывается.', 'syncerr.gone': 'Копии на Диске больше нет. «Синхронизировать» загрузит туда библиотеку из лаунчера.', 'missing.show': 'Показать список', 'missing.hide': 'Скрыть список', 'missing.add': 'Вернуть их', 'missing.leave': 'Оставить без них',
  'set.drive': 'Google Диск', 'set.nokeys': 'В этой сборке нет ключей Google, вход невозможен. Файл копии открыть можно.',
  'set.driveOff': 'Войдите, чтобы вести одну библиотеку вместе с сайтом.', 'set.signin': 'Войти в Google', 'set.signing': 'Ждём браузер',
  'set.signout': 'Выйти', 'set.syncNow': 'Синхронизировать', 'set.lastSync': 'Последняя синхронизация', 'set.notYet': 'Ещё не было',
  'set.backup': 'Файл копии', 'set.backupText': 'Загрузить chronex-backup.json, сохранённый на сайте.', 'set.import': 'Открыть файл копии',
  'set.behaviour': 'Пока идёт игра', 'set.tray': 'Спрятать в трей', 'set.minimize': 'Свернуть окно', 'set.stay': 'Оставить окно открытым',
  'set.closeToTray': 'При закрытии окна лаунчер остаётся в трее', 'set.language': 'Язык', 'set.data': 'Папка данных',
  'set.dataText': 'Библиотека, файлы запуска и снимки синхронизации.', 'set.openData': 'Открыть папку',
  'set.support': 'Поддержать автора', 'set.supportText': 'Если программа вам полезна, вы можете поддержать её разработку.',
  'set.supportButton': 'Поддержать на Donatello', 'set.scan': 'Отсканируйте телефоном', 'set.qrAlt': 'QR-код для donatello.to/MicsGame',
  'set.about': 'О программе', 'set.version': 'Chronex Launcher {version}', 'set.site': 'Открыть сайт Chronex', 'set.licenses': 'Иконки: Lucide. Шрифты: Onest, Tektur.',
  'load.label': 'Загружаем библиотеку', 'load.error': 'Лаунчер не смог прочитать свои данные.', 'load.retry': 'Повторить',
  'notice.session_saved': 'Сохранено: {title}, {hours}', 'notice.not_detected': 'Игра «{title}» не обнаружена. Таймер остановлен.',
  'notice.resumed': 'Продолжаем отсчёт: {title}', 'notice.sync_failed': 'Синхронизация не удалась. Сессии сохранены на этом компьютере.',
  'notice.library_replaced': 'Теперь используется библиотека с Диска. Прежняя лежит в папке данных.',
  'notice.imported': 'Загружено игр: {n}', 'notice.close': 'Убрать',
  'err.unsupported': 'Файл этого типа запустить нельзя.', 'err.duplicate': 'Игра с таким названием уже есть в библиотеке.',
  'err.missing': 'Файла больше нет на месте. Выберите его заново.', 'err.failed': 'Не получилось. Попробуйте ещё раз.',
  'err.busy': 'Игра или таймер уже запущены.', 'err.invalid': 'Это не файл копии Chronex.',
  'err.newer': 'Файл создан более новым Chronex. Обновите лаунчер.', 'err.no_drive_scope': 'Доступ к Google Диску не разрешён. Войдите снова и отметьте его.',
  'err.cancelled': 'Вход отменён.',
  'syncerr.newer': 'Файл на Диске создан более новым Chronex. Обновите лаунчер.', 'syncerr.invalid': 'Файл на Диске не читается как копия Chronex.', 'syncerr.network': 'Нет связи с Google Диском. Сессии отправятся позже.', 'syncerr.http': 'Google Диск отклонил запрос. Попробуйте синхронизировать чуть позже.',
  'unit.h': 'ч', 'unit.min': 'мин',
};

const uk: Dict = {
  'nav.play': 'Гра', 'nav.library': 'Бібліотека', 'nav.settings': 'Налаштування', 'nav.label': 'Розділи',
  'search.label': 'Пошук ігор', 'search.placeholder': 'Пошук, Ctrl+K',
  'win.minimize': 'Згорнути', 'win.maximize': 'Розгорнути', 'win.close': 'Закрити',
  'sync.local': 'Лише цей комп’ютер', 'sync.off': 'Вхід не виконано', 'sync.idle': 'Синхронізовано {time}', 'sync.never': 'Вхід виконано',
  'sync.syncing': 'Синхронізація', 'sync.offline': 'Немає мережі', 'sync.error': 'Помилка синхронізації', 'sync.expired': 'Увійдіть знову',
  'sync.pending': 'чекають: {n}',
  'status.PLANS': 'У планах', 'status.PLAYING': 'Граю', 'status.DONE': 'Пройдено', 'status.DROPPED': 'Покинуто', 'platinum': 'Платина',
  'game.hours': 'Награно', 'game.last': 'Останній запуск', 'game.never': 'Ще не було', 'game.status': 'Статус', 'game.rating': 'Оцінка',
  'key.play': 'Грати', 'key.choose': 'Вибрати файл запуску', 'key.timerOnly': 'Лише таймер', 'key.stop': 'Зупинити',
  'key.discard': 'Не зберігати', 'key.waiting': 'Чекаємо на запуск гри…', 'key.running': 'Гра триває', 'key.manual': 'Зупиніть таймер самі, коли закінчите.',
  'key.auto': 'Зупиниться сам, коли гра закриється.', 'key.elsewhere': 'Таймер іде для гри «{title}».', 'key.show': 'Показати цю гру',
  'file.change': 'Змінити', 'file.remove': 'Відв’язати', 'file.steam': 'Через Steam',
  'file.gone': 'Файлу більше немає на місці. Виберіть його знову.', 'file.manual': 'За цим файлом не можна стежити, таймер зупиняється вручну.',
  'sessions.title': 'Останні сесії', 'sessions.empty': 'Сесій поки немає. Вони з’являться тут після гри.',
  'sessions.loading': 'Завантажуємо сесії', 'sessions.error': 'Сесії не завантажилися.', 'sessions.pending': 'Ще не на Диску',
  'shelf.label': 'Ігри', 'shelf.prev': 'Попередня гра', 'shelf.next': 'Наступна гра',
  'day.today': 'Сьогодні', 'day.prev': 'Попередній день', 'day.next': 'Наступний день', 'day.label': 'Сесії по годинах',
  'day.untimed': '+ {hours} без часу', 'day.empty': 'Ігор не було', 'day.now': 'зараз', 'day.hint': 'Наведіть на відрізок, щоб побачити гру',
  'lib.filter': 'Фільтр', 'filter.all': 'Усі', 'filter.ready': 'Готові до запуску', 'lib.sort': 'Сортування',
  'sort.last': 'За запуском', 'sort.hours': 'За годинами', 'sort.title': 'За назвою', 'lib.add': 'Додати гру',
  'lib.none': 'Відповідних ігор немає.', 'lib.reset': 'Показати всі ігри', 'lib.playCard': 'Грати в {title}',
  'add.title': 'Нова гра', 'add.file': 'Вибрати файл запуску', 'add.fileOptional': 'Необов’язково. Назва підставиться з файлу.',
  'add.name': 'Назва', 'add.save': 'Додати', 'add.cancel': 'Скасувати', 'add.needName': 'Введіть назву.',
  'discard.title': 'Не зберігати цю сесію?', 'discard.text': 'Час на таймері зникне.', 'discard.yes': 'Видалити час', 'discard.no': 'Рахувати далі',
  'first.title': 'Бібліотека порожня', 'first.text': 'Сайт Chronex залишиться таким, як був. Лаунчер читає й пише той самий файл копії.',
  'first.signin': 'Увійти в Google', 'first.import': 'Відкрити файл копії', 'first.add': 'Додати першу гру',
  'missing.title.one': 'У копії сайту бракує {n} запису з цього лаунчера',
  'missing.title.few': 'У копії сайту бракує {n} записів з цього лаунчера',
  'missing.title.many': 'У копії сайту бракує {n} записів з цього лаунчера',
  'missing.title.other': 'У копії сайту бракує {n} запису з цього лаунчера',
  'missing.game': 'додана гра', 'set.backupDrive': 'Google Диск підключено, тому бібліотека береться звідти.', 'err.signed_in': 'Google Диск підключено: бібліотека береться звідти, тому файл не відкривається.', 'syncerr.gone': 'Копії на Диску більше немає. «Синхронізувати» завантажить туди бібліотеку з лаунчера.', 'missing.show': 'Показати список', 'missing.hide': 'Сховати список', 'missing.add': 'Повернути їх', 'missing.leave': 'Залишити без них',
  'set.drive': 'Google Диск', 'set.nokeys': 'У цій збірці немає ключів Google, увійти неможливо. Файл копії відкрити можна.',
  'set.driveOff': 'Увійдіть, щоб вести одну бібліотеку разом із сайтом.', 'set.signin': 'Увійти в Google', 'set.signing': 'Чекаємо на браузер',
  'set.signout': 'Вийти', 'set.syncNow': 'Синхронізувати', 'set.lastSync': 'Остання синхронізація', 'set.notYet': 'Ще не було',
  'set.backup': 'Файл копії', 'set.backupText': 'Завантажити chronex-backup.json, збережений на сайті.', 'set.import': 'Відкрити файл копії',
  'set.behaviour': 'Поки триває гра', 'set.tray': 'Сховати в трей', 'set.minimize': 'Згорнути вікно', 'set.stay': 'Залишити вікно відкритим',
  'set.closeToTray': 'Після закриття вікна лаунчер лишається в треї', 'set.language': 'Мова', 'set.data': 'Папка даних',
  'set.dataText': 'Бібліотека, файли запуску та знімки синхронізації.', 'set.openData': 'Відкрити папку',
  'set.support': 'Підтримати автора', 'set.supportText': 'Якщо програма вам корисна, ви можете підтримати її розробку.',
  'set.supportButton': 'Підтримати на Donatello', 'set.scan': 'Відскануйте телефоном', 'set.qrAlt': 'QR-код для donatello.to/MicsGame',
  'set.about': 'Про програму', 'set.version': 'Chronex Launcher {version}', 'set.site': 'Відкрити сайт Chronex', 'set.licenses': 'Іконки: Lucide. Шрифти: Onest, Tektur.',
  'load.label': 'Завантажуємо бібліотеку', 'load.error': 'Лаунчер не зміг прочитати свої дані.', 'load.retry': 'Повторити',
  'notice.session_saved': 'Збережено: {title}, {hours}', 'notice.not_detected': 'Гру «{title}» не виявлено. Таймер зупинено.',
  'notice.resumed': 'Рахуємо далі: {title}', 'notice.sync_failed': 'Синхронізація не вдалася. Сесії збережено на цьому комп’ютері.',
  'notice.library_replaced': 'Тепер використовується бібліотека з Диска. Попередня лежить у папці даних.',
  'notice.imported': 'Завантажено ігор: {n}', 'notice.close': 'Прибрати',
  'err.unsupported': 'Файл цього типу запустити не можна.', 'err.duplicate': 'Гра з такою назвою вже є в бібліотеці.',
  'err.missing': 'Файлу більше немає на місці. Виберіть його знову.', 'err.failed': 'Не вийшло. Спробуйте ще раз.',
  'err.busy': 'Гру або таймер уже запущено.', 'err.invalid': 'Це не файл копії Chronex.',
  'err.newer': 'Файл створено новішим Chronex. Оновіть лаунчер.', 'err.no_drive_scope': 'Доступ до Google Диска не дозволено. Увійдіть знову й позначте його.',
  'err.cancelled': 'Вхід скасовано.',
  'syncerr.newer': 'Файл на Диску створено новішим Chronex. Оновіть лаунчер.', 'syncerr.invalid': 'Файл на Диску не читається як копія Chronex.', 'syncerr.network': 'Немає зв’язку з Google Диском. Сесії надішлються пізніше.', 'syncerr.http': 'Google Диск відхилив запит. Спробуйте синхронізувати трохи згодом.',
  'unit.h': 'год', 'unit.min': 'хв',
};

const dicts: Record<Lang, Dict> = { en, ru, uk };
export let lang: Lang = 'en';

export function setLang(next: Lang): void {
  lang = dicts[next] ? next : 'en';
  document.documentElement.lang = lang;
}

export function t(key: Key, params: Record<string, string | number> = {}): string {
  return (dicts[lang][key] ?? en[key] ?? key).replace(/\{(\w+)\}/g, (m, name) => String(params[name] ?? m));
}

export function tn(key: 'missing.title', n: number): string {
  const form = `${key}.${new Intl.PluralRules(lang).select(n)}`;
  const text = (dicts[lang] as Record<string, string>)[form] ?? dicts[lang][`${key}.other`];
  return text.replace('{n}', String(n));
}

/** 3.34 -> "3 h 20 min" */
export function duration(hours: number): string {
  const total = Math.round(hours * 60);
  const hh = Math.floor(total / 60), mm = total % 60;
  if (!hh) return `${mm} ${t('unit.min')}`;
  return mm && hh < 100 ? `${hh} ${t('unit.h')} ${mm} ${t('unit.min')}` : `${hh} ${t('unit.h')}`;
}

export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2, '0')).join(':');
}

export const time = (ts: number) => new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ts);
export const date = (ts: number) => new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: new Date(ts).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }).format(ts);
export const weekday = (ts: number) => new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short' }).format(ts);
