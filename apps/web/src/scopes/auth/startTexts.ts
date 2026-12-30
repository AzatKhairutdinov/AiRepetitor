import { PRODUCT_NAME } from "@/lib/product.ts";

/** The minutes it takes to check a draft, in the count of the calculator for a tutor. */
const DRAFT_MINUTES = 10;

/**
 * Every text of the start page, with those of the blocks that come later: the cards (`pile`) and
 * the comparison table (`compare`). The page and its blocks only read it. «Отзывы», the legal links
 * and the prices are not part of the page.
 */
export const START_TEXTS = {
  title: `Конспекты и тренировки по вашим урокам языка | ${PRODUCT_NAME}`,
  description: `Загрузите запись, фото тетради и файлы с урока. ${PRODUCT_NAME} сделает конспект, упражнения и словарь с новыми словами.`,
  menu: {
    how: "Как это работает",
    demo: "Пример урока",
    tutor: "Преподавателям",
    questions: "Вопросы",
    signIn: "Войти",
  },
  tryFree: "Попробовать бесплатно",
  noCard: "Банковская карта не нужна",
  first: {
    heading: "Повторяйте пройденное на\u00a0уроке понемногу, когда удобно",
    // The description follows it.
    question: "Учите язык с преподавателем?",
    trialLabel: "Что входит в бесплатную пробу",
    trial: ["7 дней бесплатно", "2 ваших урока с домашкой", "Тренировки по 10 минут"],
  },
  // The drawn cartoon of the first block.
  cartoon: {
    pictureLabel: `Человек на уроке, материалы копятся в голове клубком. Он вытряхивает их в тетрадь ${PRODUCT_NAME}, и там они ложатся ровными строчками: правила и слова.`,
    again: "Показать ещё раз",
  },
  between: {
    heading: "Прогресс ученика растёт между уроками",
    text: `Если язык есть только на уроке, к следующему многое забывается. С ${PRODUCT_NAME} ученик понемногу повторяет пройденное, и на урок приходит готовым.`,
    // The labels of the graph.
    lesson: "урок",
    without: "без повторений",
    withProduct: `с ${PRODUCT_NAME}`,
    graphLabel: `Две линии от урока к уроку. Без повторений прогресс после каждого урока сползает вниз. С ${PRODUCT_NAME} он растёт и между уроками.`,
  },
  pile: {
    heading: "Трудно заставить себя повторять?",
    lead: `Нет времени на большую домашку? Короткая тренировка на 10 минут поможет повторить то, что было на уроке. Искать записи, фото и файлы не нужно: в ${PRODUCT_NAME} всё уже собрано.`,
    picturesLabel:
      "Материалы вразброс: фото тетради, запись урока, файл с упражнениями, сообщение, снимок доски, заметки",
    photo: "Фото тетради",
    recording: { name: "Урок 14.m4a", length: "58:12" },
    chat: [
      { text: "Посмотри слова со вторника", time: "21:47" },
      { text: "Упражнение в файле", time: "21:48" },
    ],
    exercise: {
      title: "Pretérito perfecto",
      task: "Вставьте глагол.",
      lines: [
        { text: "1. Hoy ______ tarde.", verb: "(desayunar)" },
        { text: "2. ¿______ la película?", verb: "(ver)" },
      ],
      file: "Упражнения.pdf",
    },
    board: "Снимок доски",
    notes: "Заметки, без даты",
    tabs: ["Конспект", "Учебник", "Словарь", "Тренажёр"],
    topic: "Сегодня и на этой неделе",
    rule: "Haber + причастие: о том, что сделали сегодня или на этой неделе.",
    examples: [
      { text: "Hoy he desayunado tarde.", translation: "Сегодня я поздно позавтракала." },
      {
        text: "Esta semana hemos visto dos películas.",
        translation: "На этой неделе мы посмотрели два фильма.",
      },
    ],
  },
  how: {
    heading: "Как это работает",
    lead: `Преподаватель, Zoom и учебник остаются прежними. ${PRODUCT_NAME} нужен после урока.`,
    steps: [
      {
        title: "Загрузите всё сразу",
        text: "Запись, фото, документы. Можно вперемешку, раскладывать ничего не нужно.",
      },
      {
        title: "Получите конспект",
        text: "Правила урока с примерами и новые слова. Коротко и по порядку.",
      },
      {
        title: "Занимайтесь",
        text: "Есть время – делайте домашку по уроку. Нет времени – хватит тренировки на 10 минут.",
      },
    ],
  },
  demo: {
    heading: "Посмотрите на готовый урок",
    lead: "Выберите язык. Правила объясняем по-русски и с примерами.",
    languagesLabel: "Язык",
    partsLabel: "Часть урока",
    parts: { notes: "Конспект", words: "Слова", exercise: "Упражнение" },
    wordsHeading: "Слова урока",
    wordsText: "Они попадут в «Словарь» и вернутся в тренировке.",
    exerciseHeading: "Вставьте слово",
    gap: "…",
    right: "Верно.",
    // One lesson for each language. An answer with no `why` is the right one.
    lessons: [
      {
        language: "Испанский",
        code: "es",
        topic: "Сегодня и на этой неделе",
        heading: "Haber + причастие",
        rule: "Так говорят о том, что сделали сегодня, на этой неделе или в этом году.",
        examples: [
          { text: "Hoy he desayunado tarde.", translation: "Сегодня я поздно позавтракала." },
          {
            text: "Esta semana hemos visto dos películas.",
            translation: "На этой неделе мы посмотрели два фильма.",
          },
        ],
        words: [
          { text: "el desayuno", translation: "завтрак" },
          { text: "la semana", translation: "неделя" },
          { text: "ver", translation: "смотреть, видеть" },
          { text: "tarde", translation: "поздно" },
        ],
        exercise: {
          before: "Hoy",
          after: " tarde.",
          translation: "Сегодня я поздно позавтракала.",
          answers: [
            { text: "ha desayunado", why: "Ha – это он или она. Для «я» нужно he." },
            { text: "he desayunado", why: "" },
            { text: "he desayunada", why: "После haber причастие не меняется: всегда на -o." },
          ],
        },
      },
      {
        language: "Английский",
        code: "en",
        topic: "Что я делала вчера",
        heading: "Past Simple",
        rule: "Так говорят о том, что закончилось в прошлом: вчера, на прошлой неделе.",
        examples: [
          { text: "Yesterday I had breakfast late.", translation: "Вчера я поздно позавтракала." },
          {
            text: "Last week we watched two films.",
            translation: "На прошлой неделе мы посмотрели два фильма.",
          },
        ],
        words: [
          { text: "breakfast", translation: "завтрак" },
          { text: "week", translation: "неделя" },
          { text: "to watch", translation: "смотреть" },
          { text: "late", translation: "поздно" },
        ],
        exercise: {
          before: "Yesterday I",
          after: " breakfast late.",
          translation: "Вчера я поздно позавтракала.",
          answers: [
            { text: "have", why: "Have – настоящее время, а yesterday – прошлое." },
            { text: "had", why: "" },
            { text: "haved", why: "Have – неправильный глагол: have, had." },
          ],
        },
      },
      {
        language: "Сербский",
        code: "sr",
        topic: "Что я сделала сегодня",
        heading: "Sam + глагол на -o или -la",
        rule: "Так говорят о прошлом. Мужчина скажет doručkovao, женщина – doručkovala.",
        examples: [
          { text: "Danas sam kasno doručkovala.", translation: "Сегодня я поздно позавтракала." },
          {
            text: "Ove nedelje smo gledali dva filma.",
            translation: "На этой неделе мы посмотрели два фильма.",
          },
        ],
        words: [
          { text: "doručak", translation: "завтрак" },
          { text: "nedelja", translation: "неделя" },
          { text: "gledati", translation: "смотреть" },
          { text: "kasno", translation: "поздно" },
        ],
        exercise: {
          before: "Danas",
          after: " kasno doručkovala.",
          translation: "Сегодня я поздно позавтракала.",
          answers: [
            { text: "je", why: "Je – это он или она. Для «я» нужно sam." },
            { text: "sam", why: "" },
            { text: "si", why: "Si – это «ты». Для «я» нужно sam." },
          ],
        },
      },
      {
        language: "Французский",
        code: "fr",
        topic: "Что я сделала сегодня",
        heading: "Avoir + причастие",
        rule: "Так говорят о том, что уже произошло.",
        examples: [
          { text: "J’ai pris mon petit déjeuner tard.", translation: "Я поздно позавтракала." },
          {
            text: "Cette semaine, nous avons vu deux films.",
            translation: "На этой неделе мы посмотрели два фильма.",
          },
        ],
        words: [
          { text: "le petit déjeuner", translation: "завтрак" },
          { text: "la semaine", translation: "неделя" },
          { text: "voir", translation: "видеть, смотреть" },
          { text: "tard", translation: "поздно" },
        ],
        exercise: {
          before: "Hier, nous",
          after: " vu un film.",
          translation: "Вчера мы посмотрели фильм.",
          answers: [
            { text: "avez", why: "Avez – это «вы». Для «мы» нужно avons." },
            { text: "avons", why: "" },
            { text: "sommes", why: "Voir в прошедшем идёт с avoir, а не с être." },
          ],
        },
      },
      {
        language: "Немецкий",
        code: "de",
        topic: "Что я сделала сегодня",
        heading: "Haben + причастие",
        rule: "Так говорят о том, что уже произошло. Причастие стоит в самом конце.",
        examples: [
          {
            text: "Heute habe ich spät gefrühstückt.",
            translation: "Сегодня я поздно позавтракала.",
          },
          {
            text: "Diese Woche haben wir zwei Filme gesehen.",
            translation: "На этой неделе мы посмотрели два фильма.",
          },
        ],
        words: [
          { text: "das Frühstück", translation: "завтрак" },
          { text: "die Woche", translation: "неделя" },
          { text: "sehen", translation: "видеть, смотреть" },
          { text: "spät", translation: "поздно" },
        ],
        exercise: {
          before: "Heute",
          after: " ich spät gefrühstückt.",
          translation: "Сегодня я поздно позавтракала.",
          answers: [
            { text: "hat", why: "Hat – это он или она. Для «я» нужно habe." },
            { text: "habe", why: "" },
            { text: "bin", why: "Frühstücken идёт с haben, а не с sein." },
          ],
        },
      },
    ],
  },
  only: {
    heading: "Учите то, что прошли на уроке",
    text: "Упражнения совпадают с вашими уроками: те же слова и те же правила.",
    ticks: [
      { lead: "Без перегрузки.", text: "До 50 новых слов с урока, самые нужные первыми." },
      { lead: "Без лишнего.", text: "Знаете слово? Нажмите «Уже знаю», и его больше не спросят." },
      { lead: "Чтобы не забыть.", text: "Слово вернётся через 1, 3, 7, 14 и 30 дней." },
    ],
  },
  grow: {
    heading: "С каждым уроком тетрадь растёт",
    lead: "Правила всех уроков лежат в «Учебнике», слова в «Словаре». Можно повторить сразу всё, а не листать уроки по одному.",
    choose: "Нажмите, сколько уроков вы прошли",
    chooseLabel: "Сколько уроков прошли",
    rulesTitle: "Учебник",
    wordsTitle: "Словарь",
    // The language of the words.
    code: "es",
    lessons: [
      {
        name: "Урок 1",
        rules: ["Настоящее время"],
        words: ["la casa", "la cocina", "vivir"],
      },
      {
        name: "Урок 2",
        rules: ["Возвратные глаголы"],
        words: ["despertarse", "la ducha", "temprano"],
      },
      { name: "Урок 3", rules: ["Ser и estar"], words: ["cansado", "la oficina", "ser"] },
      {
        name: "Урок 4",
        rules: ["Сегодня и на этой неделе"],
        words: ["el desayuno", "la semana", "ver"],
      },
      {
        name: "Урок 5",
        rules: ["Gustar и похожие глаголы"],
        words: ["gustar", "el ruido", "molestar"],
      },
    ],
  },
  tutor: {
    heading: "Преподавателям: домашка без долгой подготовки",
    lead: `${PRODUCT_NAME} готовит черновик конспекта по вашему уроку. Вы проверяете его, правите и отдаёте ученикам. Домашку ${PRODUCT_NAME} составляет сам.`,
    classes: "Сколько у вас классов",
    lessonsEach: "Занятия с каждым",
    minutesEach: "Конспект, домашка и проверка на один урок",
    // The forms of a word after a number: 1, 2 to 4, and 5 or more.
    classForms: ["класс", "класса", "классов"],
    lessonForms: ["урок", "урока", "уроков"],
    perWeek: "в неделю",
    minutes: "минут",
    hourShort: "ч",
    minuteShort: "мин",
    oneLearner: "Ученик, с которым вы занимаетесь один на один, тоже считается классом.",
    now: "Сейчас",
    withProduct: `С ${PRODUCT_NAME}`,
    saved: "Освободится каждую неделю",
    estimate: `Это примерный расчёт: ${DRAFT_MINUTES} минут на проверку готового черновика.`,
    action: "Я преподаю, хочу попробовать",
    // The numbers the calculator starts with.
    start: { classes: 4, lessonsPerWeek: 1, minutes: 30 },
    draftMinutes: DRAFT_MINUTES,
  },
  compare: {
    heading: "Чем это лучше обычной нейросети",
    lead: "Урок можно загрузить и в чат с нейросетью. Но многое там придётся делать самим.",
    columns: ["Нейросеть", PRODUCT_NAME],
    rows: [
      {
        when: "Сразу после урока",
        chat: "Пишете, что сделать: разбери запись, выпиши слова, придумай упражнения",
        product: "Загружаете файлы. Конспект, слова и упражнения готовы, просить не надо",
      },
      {
        when: "Когда делаете упражнения",
        chat: "Отправляете ответы в чат и просите проверить",
        product: "Пишете ответ и сразу видите, верно ли",
      },
      {
        when: "Через месяц",
        chat: "Ищете нужное правило в старых переписках",
        product: "Открываете «Учебник»: там правила всех уроков",
      },
      {
        when: "Чтобы не забыть слова",
        chat: "Сами помните, какие слова и когда повторить",
        product: "Тренажёр сам спросит слово через 1, 3, 7, 14 и 30 дней",
      },
    ],
  },
  questions: {
    heading: "Вопросы и ответы",
    list: [
      {
        question: "Нужна ли запись урока?",
        answer:
          "Нет. Подойдут фото тетради, файлы от преподавателя или заметки. Запись просто добавит то, что вы не успели записать.",
      },
      {
        question: "Какие языки есть?",
        answer:
          "Испанский, английский, сербский, французский и немецкий. Все объяснения на русском.",
      },
      {
        question: "Нужно ли менять преподавателя или Zoom?",
        answer: "Нет. Вы занимаетесь там же, где и раньше. Материалы загружаете после урока.",
      },
      {
        question: "Что будет с моими записями?",
        answer:
          "В приложении запись урока доступна только вам. Чтобы получить из неё текст и конспект, мы передаём её сервисам распознавания. Удалить урок вместе с записью можно в любой момент.",
      },
      {
        question: "Что будет, когда 7 дней закончатся?",
        answer:
          "Ваши уроки останутся: их можно открывать и скачивать. Чтобы загружать новые и заниматься в «Тренажёре», понадобится подписка.",
      },
    ],
  },
  end: {
    heading: "Попробуйте на своём уроке",
    lead: "7 дней бесплатно, 2 урока с домашкой и короткие тренировки каждый день.",
  },
};
