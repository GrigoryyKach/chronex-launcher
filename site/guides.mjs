// The three guides, in three languages. In `body`, {{name|alt}} is a picture from public/shots.
// Facts about other programs come from their official pages only; CHECKED is when those were read.
export const CHECKED = '2026-12-25';

const STEAM_ADD = 'https://help.steampowered.com/en/faqs/view/4B8B-9697-2338-40EC';
const STEAM_REPLAY = 'https://store.steampowered.com/replay';
const PLAYNITE = 'https://playnite.link/';
const PLAYNITE_CODE = 'https://github.com/JosefNemec/Playnite';

const a = (key, href, text) => `<a data-k="${key}" href="${href}" rel="noopener">${text}</a>`;

export const UI = {
  en: { guides: 'Guides', home: 'Home', more: 'More guides', get: 'Try Chronex Launcher', getText: 'Free, for Windows and Linux, with an Android app. A test version, 0.9.x.', button: 'Download' },
  ru: { guides: 'Руководства', home: 'Главная', more: 'Ещё руководства', get: 'Попробуйте Chronex Launcher', getText: 'Бесплатно, для Windows и Linux, есть приложение для Android. Пока тестовая версия 0.9.x.', button: 'Скачать' },
  uk: { guides: 'Посібники', home: 'Головна', more: 'Ще посібники', get: 'Спробуйте Chronex Launcher', getText: 'Безкоштовно, для Windows і Linux, є застосунок для Android. Поки тестова версія 0.9.x.', button: 'Завантажити' },
};

export const GUIDES = [
  {
    slug: 'track-playtime.html',
    en: {
      title: 'How to track playtime of non-Steam games',
      description: 'Ways to count hours in games that are not from Steam: a non-Steam shortcut, a timer of your own, or a launcher that times the game for you.',
      h1: 'How to track playtime of games that are not from Steam',
      body: `
<p class="lead">Use something that watches the game on your computer rather than a store: a launcher that starts the game and times it until it closes, or a timer you start and stop yourself. A store only knows about what goes through it.</p>
<h2>Without installing anything new</h2>
<p><b>Look inside the game.</b> Many games show the time played in the save menu or on the statistics screen. It is per save file, so two playthroughs have two numbers, and it says nothing about which day you played.</p>
<p><b>Keep a note.</b> A spreadsheet with four columns is enough: date, game, start, end. The length of a session is end minus start, and a pivot table adds the hours up by game and by month. It costs nothing and works for consoles too. The weak point is you: a forgotten row is lost.</p>
<p><b>Add the game to Steam.</b> Steam can list any program as a non-Steam shortcut, so your games stand in one library (${a('steam-add', STEAM_ADD, 'Steam’s help page')}). Such a shortcut does not give updates or ownership. We found no official statement that the time of shortcuts is counted the way the time of Steam games is, so do not rely on it for your history.</p>
<h2>With a program that does it for you</h2>
<p>${a('playnite', PLAYNITE, 'Playnite')} is a free, open-source library manager for Windows that gathers games from many stores and tracks the time you spend in them.</p>
<p>Chronex Launcher, which this site belongs to, does it on Windows and Linux:</p>
<ol>
<li>Add the game and pick its exe or shortcut. Or point the launcher at your game folders and link the files it finds.</li>
<li>Press Play. The game starts and the clock starts with it.</li>
<li>Close the game. The session goes into the history with its date, and you can add a note about where you stopped.</li>
</ol>
{{timer|A game page in Chronex Launcher with the timer running}}
<h2>Consoles, emulators and everything else</h2>
<p>When there is no file to watch, use a manual timer. In Chronex Launcher every game has “Start timer only”: press it, play on the console or in the emulator, then stop it. The Android app has the same timer, with the time shown in a notification, which is handy next to a console.</p>
{{folders|The launch files found in game folders}}
<h2>What a timer counts</h2>
<p>A timer that watches a program counts the whole time it is open: menus, loading screens and the pause while you fetch tea. That is fine for a history of your evenings, but it is not the same as the figure in a save file. If you left a game running overnight, delete that session or correct the total, or the numbers for the month will be wrong.</p>
<p>Whatever you choose, pick one place to keep the hours and stay with it. Three half-filled records are worth less than one complete one.</p>
<h2>What about the hours you already have</h2>
<p>Hours played before cannot be measured after the fact. You can type a total for a game by hand, and Chronex Launcher can bring your games and hours over from Steam with your own Steam ID and Web API key. Those come as totals, not as dated sessions: the map of days and the yearly review fill up from the sessions you record from now on.</p>`,
    },
    ru: {
      title: 'Как считать время в играх не из Steam',
      description: 'Как считать часы в играх, купленных не в Steam: ярлык сторонней игры, своя таблица или лаунчер, который сам засекает время.',
      h1: 'Как считать время в играх не из Steam',
      body: `
<p class="lead">Нужно то, что следит за игрой на вашем компьютере, а не в магазине: лаунчер, который запускает игру и считает время до её закрытия, или таймер, который вы включаете сами. Магазин знает только о том, что проходит через него.</p>
<h2>Без установки новых программ</h2>
<p><b>Загляните в саму игру.</b> Многие игры показывают наигранное время в меню сохранений или на экране статистики. Оно относится к одному сохранению: у двух прохождений будет два числа, и по ним не видно, в какие дни вы играли.</p>
<p><b>Ведите таблицу.</b> Хватит четырёх столбцов: дата, игра, начало, конец. Длина сессии — конец минус начало, а сводная таблица сложит часы по играм и месяцам. Это бесплатно и годится для консолей. Слабое место — вы сами: забытая строка пропадает.</p>
<p><b>Добавьте игру в Steam.</b> Steam умеет держать в библиотеке ярлык любой программы — «стороннюю игру» (${a('steam-add', STEAM_ADD, 'справка Steam')}). Ни обновлений, ни прав на игру такой ярлык не даёт. Официального подтверждения, что время ярлыков считается так же, как время игр Steam, мы не нашли, поэтому не полагайтесь на него как на историю.</p>
<h2>С программой, которая делает это сама</h2>
<p>${a('playnite', PLAYNITE, 'Playnite')} — бесплатная программа с открытым кодом для Windows: собирает игры из многих магазинов и считает время в них.</p>
<p>Chronex Launcher, которому посвящён этот сайт, делает это в Windows и Linux:</p>
<ol>
<li>Добавьте игру и выберите её exe или ярлык. Или укажите лаунчеру папки с играми и привяжите найденные файлы.</li>
<li>Нажмите «Играть». Запустится игра, а вместе с ней таймер.</li>
<li>Закройте игру. Сессия попадёт в историю с датой, и к ней можно записать, где вы остановились.</li>
</ol>
{{timer|Страница игры в Chronex Launcher с идущим таймером}}
<h2>Консоли, эмуляторы и всё остальное</h2>
<p>Когда следить не за чем, нужен ручной таймер. В Chronex Launcher у каждой игры есть кнопка «Только таймер»: нажмите её, играйте на консоли или в эмуляторе, потом остановите. В приложении для Android тот же таймер, время видно в уведомлении — удобно рядом с приставкой.</p>
{{folders|Файлы запуска, найденные в папках с играми}}
<h2>Что именно считает таймер</h2>
<p>Таймер, который следит за программой, считает всё время, пока она открыта: меню, загрузки и паузу, пока вы наливаете чай. Для истории ваших вечеров этого достаточно, но это не то же самое, что число в файле сохранения. Если игра осталась запущенной на ночь, удалите такую сессию или поправьте итог, иначе цифры за месяц будут неверными.</p>
<p>Что бы вы ни выбрали, держите часы в одном месте и не бросайте его. Три заполненные наполовину записи стоят меньше одной полной. Проще всего начать с игры, в которую вы играете прямо сейчас, и добавлять остальные по мере того, как будете к ним возвращаться.</p>
<h2>Что делать с уже наигранными часами</h2>
<p>Прошлое время задним числом не измерить. Итог по игре можно вписать вручную, а из Steam Chronex Launcher переносит игры и часы — понадобятся ваш Steam ID и ключ Web API. Это именно итоги, а не сессии с датами: карта дней и итоги года заполняются из того, что вы запишете дальше.</p>`,
    },
    uk: {
      title: 'Як рахувати час в іграх не зі Steam',
      description: 'Як рахувати години в іграх, куплених не в Steam: ярлик сторонньої гри, власна таблиця або лаунчер, який сам засікає час.',
      h1: 'Як рахувати час в іграх не зі Steam',
      body: `
<p class="lead">Потрібне те, що стежить за грою на вашому комп’ютері, а не в крамниці: лаунчер, який запускає гру й рахує час, доки її не закрито, або таймер, який ви вмикаєте самі. Крамниця знає лише про те, що проходить через неї.</p>
<h2>Без встановлення нових програм</h2>
<p><b>Зазирніть у саму гру.</b> Багато ігор показують награний час у меню збережень або на екрані статистики. Він стосується одного збереження: у двох проходжень буде два числа, і з них не видно, в які дні ви грали.</p>
<p><b>Ведіть таблицю.</b> Досить чотирьох стовпців: дата, гра, початок, кінець. Тривалість сесії — кінець мінус початок, а зведена таблиця складе години за іграми та місяцями. Це безкоштовно й годиться для консолей. Слабке місце — ви самі: забутий рядок зникає.</p>
<p><b>Додайте гру до Steam.</b> Steam уміє тримати в бібліотеці ярлик будь-якої програми — «сторонню гру» (${a('steam-add', STEAM_ADD, 'довідка Steam')}). Ні оновлень, ні права на гру такий ярлик не дає. Офіційного підтвердження, що час ярликів рахується так само, як час ігор Steam, ми не знайшли, тому не покладайтеся на нього як на історію.</p>
<h2>З програмою, яка робить це сама</h2>
<p>${a('playnite', PLAYNITE, 'Playnite')} — безкоштовна програма з відкритим кодом для Windows: збирає ігри з багатьох крамниць і рахує час у них.</p>
<p>Chronex Launcher, якому присвячений цей сайт, робить це у Windows і Linux:</p>
<ol>
<li>Додайте гру та виберіть її exe або ярлик. Або покажіть лаунчеру теки з іграми й прив’яжіть знайдені файли.</li>
<li>Натисніть «Грати». Запуститься гра, а разом із нею таймер.</li>
<li>Закрийте гру. Сесія потрапить в історію з датою, і до неї можна записати, де ви зупинилися.</li>
</ol>
{{timer|Сторінка гри в Chronex Launcher з увімкненим таймером}}
<h2>Консолі, емулятори та все інше</h2>
<p>Коли стежити нема за чим, потрібен ручний таймер. У Chronex Launcher кожна гра має кнопку «Лише таймер»: натисніть її, грайте на консолі чи в емуляторі, потім зупиніть. У застосунку для Android той самий таймер, час видно в сповіщенні — зручно поруч із приставкою.</p>
{{folders|Файли запуску, знайдені в теках з іграми}}
<h2>Що саме рахує таймер</h2>
<p>Таймер, який стежить за програмою, рахує весь час, доки вона відкрита: меню, завантаження та паузу, поки ви наливаєте чай. Для історії ваших вечорів цього досить, але це не те саме, що число у файлі збереження. Якщо гра лишилася запущеною на ніч, видаліть таку сесію або виправте підсумок, інакше цифри за місяць будуть хибними.</p>
<p>Хоч би що ви обрали, тримайте години в одному місці й не кидайте його. Три заповнені наполовину записи варті менше, ніж один повний. Найпростіше почати з гри, у яку ви граєте просто зараз, і додавати решту, коли будете до них повертатися.</p>
<h2>Що робити з уже награними годинами</h2>
<p>Минулий час заднім числом не виміряти. Підсумок за грою можна вписати вручну, а зі Steam Chronex Launcher переносить ігри та години — знадобляться ваш Steam ID і ключ Web API. Це саме підсумки, а не сесії з датами: карта днів і підсумки року заповнюються з того, що ви запишете далі.</p>`,
    },
  },
  {
    slug: 'year-in-review.html',
    en: {
      title: 'A year in review for all your games at once',
      description: 'Store recaps see only their own platform. How to get one yearly review of every game you play, with a spreadsheet or with Chronex Launcher.',
      h1: 'How to get a year in review for all your games',
      body: `
<p class="lead">Keep one record for every game, wherever you bought it, and build the review from that record. A recap made by a store or a console sees only what was played through it, so no single one of them shows your whole year.</p>
<h2>What Steam Replay covers</h2>
<p>If you play mostly on Steam, ${a('steam-replay', STEAM_REPLAY, 'Steam Replay')} is already there. According to its own questions and answers, it counts play from 1 January to 14 December (GMT), leaves out time played offline or disconnected, and does not include games marked as private. Games from other stores and consoles are not part of your Steam year.</p>
<h2>A review of your own, by hand</h2>
<ol>
<li>Note every session as you go: date, game, hours.</li>
<li>At the end of the year make a pivot table: hours by game, by month and by weekday.</li>
<li>Add what the numbers do not say: what you finished, what you dropped, your favourite.</li>
</ol>
<p>It works for anything you can play. It only needs the habit of writing things down for twelve months.</p>
<h2>With Chronex Launcher</h2>
<p>The launcher keeps that record itself. Every game you add, from any store or none, is timed the same way: press Play, or “Start timer only” for a console. Open Year in review from the overview screen and pick a year. It plays as a run of screens: hours in total, number of sessions, your most launched game and longest session, the best month, the time of day you play, the top games.</p>
{{recap-1|Year in review: the opening slide}}
{{recap-3|Year in review: sessions of the year}}
<p>A slide can be saved as a picture to the Downloads folder, so the year can be shown to friends who do not use the program.</p>
<h2>What makes a review worth reading</h2>
<p>Hours alone get dull quickly. Mark a game as done when you finish it and as dropped when you give it up; write a line after a long evening about where you stopped; put in what you paid. In December the same record then answers better questions: what you actually finished, which purchase was worth it, which month the long game swallowed, and what you keep putting off.</p>
<h2>Be clear about past years</h2>
<p>A review can only tell what was recorded. Hours are counted from sessions: a total typed by hand or brought over from Steam has no dates, so it does not turn into last year’s hours. What you can add afterwards is which games you played in which month, in the game editor under Activities; those games are counted in that year.</p>
<p>So the best time to start is before the year you want to remember. Start now, and in December the slides will have something to say.</p>
{{dashboard|The overview with totals and a map of playtime by day}}`,
    },
    ru: {
      title: 'Итоги года по всем играм сразу',
      description: 'Итоги магазинов видят только свою площадку. Как получить один обзор года по всем играм — таблицей или с Chronex Launcher.',
      h1: 'Как увидеть итоги года по всем играм сразу',
      body: `
<p class="lead">Ведите одну запись на все игры, где бы вы их ни купили, и стройте итоги по ней. Обзор от магазина или приставки видит только то, что прошло через них, поэтому ни один из них не покажет ваш год целиком.</p>
<h2>Что попадает в Steam Replay</h2>
<p>Если вы играете в основном в Steam, ${a('steam-replay', STEAM_REPLAY, 'Steam Replay')} уже есть. По ответам самого Steam, он считает время с 1 января по 14 декабря (GMT), не учитывает игру в офлайне и без подключения и не включает игры, отмеченные как скрытые (Private). Игры из других магазинов и с приставок в ваш год Steam не входят.</p>
<h2>Свои итоги вручную</h2>
<ol>
<li>Записывайте каждую сессию по ходу года: дата, игра, часы.</li>
<li>В декабре сделайте сводную таблицу: часы по играм, по месяцам и по дням недели.</li>
<li>Добавьте то, чего не скажут числа: что прошли, что бросили, что понравилось больше всего.</li>
</ol>
<p>Способ годится для чего угодно. Нужна только привычка записывать двенадцать месяцев подряд.</p>
<h2>С Chronex Launcher</h2>
<p>Лаунчер ведёт такую запись сам. Все добавленные игры, из любого магазина или без него, считаются одинаково: нажмите «Играть» или «Только таймер» для приставки. Откройте «Итоги года» на обзоре и выберите год. Это слайды: сколько часов всего, сколько сессий, что запускали чаще и самая долгая сессия, лучший месяц, в какое время суток вы играете, главные игры.</p>
{{recap-1|Итоги года: первый слайд}}
{{recap-3|Итоги года: сессии за год}}
<p>Слайд можно сохранить картинкой в папку «Загрузки» и показать друзьям, у которых этой программы нет.</p>
<h2>Что делает итоги интересными</h2>
<p>Одни часы быстро надоедают. Отмечайте игру пройденной, когда закончили, и брошенной, когда передумали; после долгого вечера запишите строчку о том, где остановились; укажите, сколько заплатили. Тогда в декабре та же запись ответит на вопросы получше: что вы на самом деле прошли, какая покупка окупилась, какой месяц съела одна большая игра и что вы всё откладываете. То же самое годится и для своей таблицы: добавьте в неё столбцы «статус», «цена» и «заметка», и декабрьская сводка получится куда живее.</p>
<p>И не обязательно ждать декабря. Заглянуть в цифры полезно и летом: видно, не застряли ли вы в одной игре и сколько купленного так и не запустили.</p>
<h2>Честно о прошлых годах</h2>
<p>Итоги расскажут только о записанном. Часы считаются по сессиям: сумма, вписанная вручную или перенесённая из Steam, не имеет дат и не превратится в часы прошлого года. Задним числом можно указать, в какие месяцы вы играли в игру, — в редакторе игры на вкладке с активностями; такие игры засчитаются в тот год.</p>
<p>Поэтому лучше начать до того года, который хочется запомнить. Начните сейчас — и в декабре слайдам будет что рассказать.</p>
{{dashboard|Обзор с итогами и картой игрового времени по дням}}`,
    },
    uk: {
      title: 'Підсумки року за всіма іграми одразу',
      description: 'Підсумки крамниць бачать лише свою платформу. Як отримати один огляд року за всіма іграми — таблицею або з Chronex Launcher.',
      h1: 'Як побачити підсумки року за всіма іграми одразу',
      body: `
<p class="lead">Ведіть один запис на всі ігри, де б ви їх не купили, і будуйте підсумки за ним. Огляд від крамниці чи приставки бачить лише те, що пройшло через них, тому жоден із них не покаже ваш рік повністю.</p>
<h2>Що потрапляє в Steam Replay</h2>
<p>Якщо ви граєте переважно в Steam, ${a('steam-replay', STEAM_REPLAY, 'Steam Replay')} уже є. За відповідями самого Steam, він рахує час з 1 січня до 14 грудня (GMT), не враховує гру в офлайні й без з’єднання та не включає ігри, позначені як приватні (Private). Ігри з інших крамниць і з приставок у ваш рік Steam не входять.</p>
<h2>Власні підсумки вручну</h2>
<ol>
<li>Записуйте кожну сесію протягом року: дата, гра, години.</li>
<li>У грудні зробіть зведену таблицю: години за іграми, за місяцями та за днями тижня.</li>
<li>Додайте те, чого не скажуть числа: що пройшли, що покинули, що сподобалося найбільше.</li>
</ol>
<p>Спосіб годиться для чого завгодно. Потрібна лише звичка записувати дванадцять місяців поспіль.</p>
<h2>З Chronex Launcher</h2>
<p>Лаунчер веде такий запис сам. Усі додані ігри, з будь-якої крамниці чи без неї, рахуються однаково: натисніть «Грати» або «Лише таймер» для приставки. Відкрийте «Підсумки року» на огляді та виберіть рік. Це слайди: скільки годин загалом, скільки сесій, що запускали найчастіше та найдовша сесія, найкращий місяць, о якій порі доби ви граєте, головні ігри.</p>
{{recap-1|Підсумки року: перший слайд}}
{{recap-3|Підсумки року: сесії за рік}}
<p>Слайд можна зберегти картинкою в теку «Завантаження» й показати друзям, у яких цієї програми немає.</p>
<h2>Що робить підсумки цікавими</h2>
<p>Самі лише години швидко набридають. Позначайте гру пройденою, коли закінчили, і покинутою, коли передумали; після довгого вечора запишіть рядок про те, де зупинилися; вкажіть, скільки заплатили. Тоді в грудні той самий запис відповість на кращі запитання: що ви насправді пройшли, яка покупка окупилася, який місяць з’їла одна велика гра і що ви все відкладаєте. Те саме годиться й для власної таблиці: додайте в неї стовпці «статус», «ціна» й «нотатка», і грудневий підсумок вийде набагато живішим і кориснішим.</p>
<p>І не обов’язково чекати грудня. Заглянути в цифри корисно й улітку: видно, чи не застрягли ви в одній грі та скільки купленого так і не запустили.</p>
<h2>Чесно про минулі роки</h2>
<p>Підсумки розкажуть лише про записане. Години рахуються за сесіями: сума, вписана вручну або перенесена зі Steam, не має дат і не стане годинами минулого року. Заднім числом можна вказати, в які місяці ви грали в гру, — у редакторі гри на вкладці з активностями; такі ігри зарахуються до того року.</p>
<p>Тож краще почати до того року, який хочеться запам’ятати. Почніть зараз — і в грудні слайдам буде що розповісти.</p>
{{dashboard|Огляд з підсумками та картою ігрового часу за днями}}`,
    },
  },
  {
    slug: 'compare-launchers.html',
    en: {
      title: 'Launchers with playtime tracking: Steam, Playnite, Chronex',
      description: 'Steam, Playnite and Chronex Launcher side by side: which games they reach, where they run and what each of them does better.',
      h1: 'Launchers that track playtime: what is different',
      body: `
<p class="lead">Choose Steam if your games are on Steam, Playnite if you have many stores and emulators on a Windows PC, and Chronex Launcher if you want the history of your play itself, on Windows, Linux and a phone. They are good at different things and can be used together.</p>
<div class="table"><table>
<thead><tr><th scope="col"></th><th scope="col">Steam</th><th scope="col">Playnite</th><th scope="col">Chronex Launcher</th></tr></thead>
<tbody>
<tr><th scope="row">Made for</th><td>Buying and playing games</td><td>One library for many stores</td><td>A history of what you played</td></tr>
<tr><th scope="row">Other stores’ games</th><td>As non-Steam shortcuts</td><td>Imported from the stores</td><td>Added by hand or from folders</td></tr>
<tr><th scope="row">Price</th><td>Free program, a store inside</td><td>Free, open source (MIT)</td><td>Free, the source is public</td></tr>
<tr><th scope="row">Year in review</th><td>Steam Replay, Steam games</td><td>Not mentioned on its site</td><td>All games in the library</td></tr>
</tbody></table></div>
<h2>Steam</h2>
<p>Its strength is that there is nothing to set up: a game bought there is timed there, and ${a('steam-replay', STEAM_REPLAY, 'Steam Replay')} sums up the year. Other programs can be ${a('steam-add', STEAM_ADD, 'added as non-Steam shortcuts')}, but that is a shortcut and nothing more.</p>
<h2>Playnite</h2>
<p>${a('playnite', PLAYNITE, 'Playnite')} is the strongest at gathering a library: it links Steam, Epic, GOG, EA app, Battle.net, Ubisoft Connect and others, including games that are not installed, supports many console emulators, has a fullscreen mode for a controller and can be extended with plugins and themes. It tracks the time you spend in games, and its data stays on your PC. It runs on Windows 10 and 11 (${a('playnite-code', PLAYNITE_CODE, 'its repository')}).</p>
<h2>Chronex Launcher</h2>
<p>This is our program. It is narrower on purpose: starting a game and keeping what you played. Every session has a date and can have a note; there is a map of days, the price of an hour, a streak, 96 achievements and the yearly review. It runs on Windows and Linux, the Android app holds the same library through your own Google Drive, and it is small: a 3.6 MB installer, measured on version 0.9.7.</p>
<p>What it does not do: it has no store, imports libraries only from Steam (with your own Web API key), has no plugins, no controller mode and no emulator setup. It is a test version, 0.9.x, and the installer has no paid signature, so Windows may warn about it the first time.</p>
{{library|The library in Chronex Launcher}}
<h2>Using them together</h2>
<p>The choice is not exclusive. A game bought on Steam can stay there, and Chronex Launcher can start it through Steam and time it for your own history. Someone who browses a large library in Playnite can still keep the diary of sessions elsewhere. The thing to avoid is counting the same evening twice in one place: decide which record you trust.</p>
<h2>Which to take</h2>
<p>If you never leave Steam, you do not need anything else. If you want one place to start everything from the sofa, take Playnite. If you care most about what you played, when and for how long, try Chronex Launcher.</p>
<p class="checked">Facts about Steam and Playnite are from their official pages, linked above, checked on {date}. Programs change; follow the links for today’s state.</p>`,
    },
    ru: {
      title: 'Лаунчеры с учётом времени: Steam, Playnite, Chronex',
      description: 'Steam, Playnite и Chronex Launcher рядом: до каких игр они дотягиваются, где работают и что у каждого получается лучше.',
      h1: 'Лаунчеры с учётом времени в играх: чем они отличаются',
      body: `
<p class="lead">Берите Steam, если ваши игры в Steam; Playnite, если у вас много магазинов и эмуляторы на ПК с Windows; Chronex Launcher, если нужна сама история игр — в Windows, Linux и на телефоне. Они сильны в разном и уживаются вместе.</p>
<div class="table"><table>
<thead><tr><th scope="col"></th><th scope="col">Steam</th><th scope="col">Playnite</th><th scope="col">Chronex Launcher</th></tr></thead>
<tbody>
<tr><th scope="row">Для чего сделан</th><td>Покупать и играть</td><td>Одна библиотека на все магазины</td><td>История того, во что играли</td></tr>
<tr><th scope="row">Игры не из своего магазина</th><td>Ярлыками сторонних игр</td><td>Импорт из магазинов</td><td>Вручную или из папок</td></tr>
<tr><th scope="row">Цена</th><td>Бесплатная программа с магазином</td><td>Бесплатно, открытый код (MIT)</td><td>Бесплатно, исходный код опубликован</td></tr>
<tr><th scope="row">Итоги года</th><td>Steam Replay, игры Steam</td><td>На сайте не упомянуты</td><td>Все игры библиотеки</td></tr>
</tbody></table></div>
<h2>Steam</h2>
<p>Его сила в том, что настраивать нечего: купленная там игра там же и считается, а ${a('steam-replay', STEAM_REPLAY, 'Steam Replay')} подводит итоги года. Другие программы можно ${a('steam-add', STEAM_ADD, 'добавить как сторонние игры')}, но это ярлык и не больше.</p>
<h2>Playnite</h2>
<p>${a('playnite', PLAYNITE, 'Playnite')} лучше всех собирает библиотеку: подключает Steam, Epic, GOG, EA app, Battle.net, Ubisoft Connect и другие сервисы, включая неустановленные игры, поддерживает множество эмуляторов приставок, имеет полноэкранный режим под геймпад и расширяется плагинами и темами. Время в играх он считает, а данные держит на вашем ПК. Работает в Windows 10 и 11 (${a('playnite-code', PLAYNITE_CODE, 'репозиторий')}).</p>
<h2>Chronex Launcher</h2>
<p>Это наша программа. Она намеренно уже: запускать игры и помнить, во что вы играли. У каждой сессии есть дата и, если нужно, заметка; есть карта дней, цена часа, серия, 96 достижений и итоги года. Работает в Windows и Linux, приложение для Android держит ту же библиотеку через ваш Google Drive, и она небольшая: установщик 3,6 МБ (измерено на версии 0.9.7).</p>
<p>Чего в ней нет: магазина, импорта библиотек кроме Steam (и тот — с вашим ключом Web API), плагинов, режима под геймпад и настройки эмуляторов. Это тестовая версия 0.9.x, и у установщика нет платной подписи, поэтому в первый раз Windows может предупредить.</p>
{{library|Библиотека в Chronex Launcher}}
<h2>Можно и вместе</h2>
<p>Выбирать что-то одно не обязательно. Купленная в Steam игра остаётся там, а Chronex Launcher может запускать её через Steam и считать время в вашу историю. Тот, кто листает большую библиотеку в Playnite, может вести дневник сессий отдельно. Главное — решить, какой записи вы верите, и не считать один и тот же вечер дважды.</p>
<p>Прежде чем переносить всё, попробуйте программу на паре игр в течение недели: так видно, удобно ли ей пользоваться каждый день, а не только в первый.</p>
<h2>Что выбрать</h2>
<p>Если вы не выходите за пределы Steam, ничего другого не нужно. Если хочется запускать всё из одного места с дивана — Playnite. Если важнее всего, во что вы играли, когда и сколько, попробуйте Chronex Launcher.</p>
<p class="checked">Сведения о Steam и Playnite взяты с их официальных страниц по ссылкам выше, проверено {date}. Программы меняются: актуальное смотрите по ссылкам.</p>`,
    },
    uk: {
      title: 'Лаунчери з обліком часу: Steam, Playnite, Chronex',
      description: 'Steam, Playnite і Chronex Launcher поруч: до яких ігор вони дістають, де працюють і що в кожного виходить краще.',
      h1: 'Лаунчери з обліком часу в іграх: чим вони відрізняються',
      body: `
<p class="lead">Беріть Steam, якщо ваші ігри в Steam; Playnite, якщо у вас багато крамниць та емулятори на ПК з Windows; Chronex Launcher, якщо потрібна сама історія ігор — у Windows, Linux і на телефоні. Вони сильні в різному й уживаються разом.</p>
<div class="table"><table>
<thead><tr><th scope="col"></th><th scope="col">Steam</th><th scope="col">Playnite</th><th scope="col">Chronex Launcher</th></tr></thead>
<tbody>
<tr><th scope="row">Для чого зроблений</th><td>Купувати й грати</td><td>Одна бібліотека на всі крамниці</td><td>Історія того, у що грали</td></tr>
<tr><th scope="row">Ігри не зі своєї крамниці</th><td>Ярликами сторонніх ігор</td><td>Імпорт із крамниць</td><td>Вручну або з тек</td></tr>
<tr><th scope="row">Ціна</th><td>Безкоштовна програма з крамницею</td><td>Безкоштовно, відкритий код (MIT)</td><td>Безкоштовно, вихідний код опубліковано</td></tr>
<tr><th scope="row">Підсумки року</th><td>Steam Replay, ігри Steam</td><td>На сайті не згадані</td><td>Усі ігри бібліотеки</td></tr>
</tbody></table></div>
<h2>Steam</h2>
<p>Його сила в тому, що налаштовувати нічого: куплена там гра там і рахується, а ${a('steam-replay', STEAM_REPLAY, 'Steam Replay')} підбиває підсумки року. Інші програми можна ${a('steam-add', STEAM_ADD, 'додати як сторонні ігри')}, але це ярлик і не більше.</p>
<h2>Playnite</h2>
<p>${a('playnite', PLAYNITE, 'Playnite')} найкраще збирає бібліотеку: під’єднує Steam, Epic, GOG, EA app, Battle.net, Ubisoft Connect та інші сервіси, зокрема невстановлені ігри, підтримує багато емуляторів приставок, має повноекранний режим під геймпад і розширюється плагінами й темами. Час в іграх він рахує, а дані тримає на вашому ПК. Працює у Windows 10 і 11 (${a('playnite-code', PLAYNITE_CODE, 'репозиторій')}).</p>
<h2>Chronex Launcher</h2>
<p>Це наша програма. Вона навмисно вужча: запускати ігри й пам’ятати, у що ви грали. Кожна сесія має дату й, за потреби, нотатку; є карта днів, ціна години, серія, 96 досягнень і підсумки року. Працює у Windows і Linux, застосунок для Android тримає ту саму бібліотеку через ваш Google Drive, і вона невелика: інсталятор 3,6 МБ (виміряно на версії 0.9.7).</p>
<p>Чого в ній немає: крамниці, імпорту бібліотек крім Steam (і той — з вашим ключем Web API), плагінів, режиму під геймпад і налаштування емуляторів. Це тестова версія 0.9.x, а інсталятор не має платного підпису, тому першого разу Windows може попередити.</p>
{{library|Бібліотека в Chronex Launcher}}
<h2>Можна й разом</h2>
<p>Обирати щось одне не обов’язково. Куплена в Steam гра лишається там, а Chronex Launcher може запускати її через Steam і рахувати час у вашу історію. Той, хто гортає велику бібліотеку в Playnite, може вести щоденник сесій окремо. Головне — вирішити, якому запису ви вірите, і не рахувати той самий вечір двічі.</p>
<p>Перш ніж переносити все, спробуйте програму на кількох іграх упродовж тижня: так видно, чи зручно нею користуватися щодня, а не лише першого разу.</p>
<h2>Що вибрати</h2>
<p>Якщо ви не виходите за межі Steam, нічого іншого не потрібно. Якщо хочеться запускати все з одного місця з дивана — Playnite. Якщо найважливіше, у що ви грали, коли і скільки, спробуйте Chronex Launcher.</p>
<p class="checked">Відомості про Steam і Playnite взяті з їхніх офіційних сторінок за посиланнями вище, перевірено {date}. Програми змінюються: актуальне дивіться за посиланнями.</p>`,
    },
  },
];
