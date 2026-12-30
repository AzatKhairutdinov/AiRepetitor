import "@typespec/http";

using TypeSpec.Http;

@service(#{ title: "AiRepetitor API" })
namespace AiRepetitor;

model Health {
  status: "ok";
}

@route("/health")
@get
op health(): Health;

// --- Errors ------------------------------------------------------------------

@error
model NotFoundError {
  @statusCode _: 404;
  message: string;
}

@error
model ConflictError {
  @statusCode _: 409;
  message: string;
}

@error
model BadRequestError {
  @statusCode _: 400;
  message: string;
}

@error
model ForbiddenError {
  @statusCode _: 403;
  message: string;
}

@error
model UpgradeRequiredError {
  @statusCode _: 426;
  message: string;
}

@error
model UnauthorizedError {
  @statusCode _: 401;
  message: string;
}

// --- Profiles ----------------------------------------------------------------

/** ISO 639-1 code of a language a Learner can study. */
union LanguageCode {
  "en",
  "es",
  "fr",
  "de",
  "it",
  "pt",
  "zh",
  "ja",
  "ko",
  "tr",
  "sr",
}

model Language {
  code: LanguageCode;

  /** Russian name, also the name of a Profile for this language. */
  name: string;
}

model LanguageList {
  items: Language[];
}

/** One Learner studying one language. */
model Profile {
  id: string;
  language: LanguageCode;

  /** Named after the language, in Russian. */
  name: string;

  createdAt: utcDateTime;

  /** Set for the notebook of a class: only the lessons of the Tutor go into it. */
  classroomId?: string;

  /** A former class notebook beside an own one of the same language: it takes no change. */
  readOnly?: boolean;

  /** The name of the class that a read-only notebook came from: «Испанский · из класса «…»». */
  formerClass?: string;

  /** The notebook came from a class, and «Вы больше не в классе» is still to be read. */
  removalMessageDue?: boolean;
}

/** The notebook of one class of the account. */
model ClassNotebook {
  ...Profile;
  className: string;

  /** «Имя» and «Фамилия» of the Tutor, else their login or e-mail. */
  tutorName: string;
}

/**
 * Who gives a new password to a person who forgot theirs. "tutor": the Tutor, with a new link.
 * "owner": the owner of the app.
 */
union NewPasswordSource {
  "tutor",
  "owner",
}

model ProfileList {
  /** The own notebooks, a former class notebook included. A class notebook is not among them. */
  items: Profile[];

  classes: ClassNotebook[];

  /** The account is let in as a Tutor. */
  tutor: boolean;

  /** The login of an account that has one. */
  login?: string;

  /** Absent for an account that has only a login. */
  email?: string;

  /** For the line under «Пароль». Absent for an account with an e-mail and no class. */
  newPasswordFrom?: NewPasswordSource;

  /** «Вы больше не в классе» is still to be read. */
  removalMessageDue: boolean;
}

model CreateProfileRequest {
  language: LanguageCode;
}

@route("/languages")
@get
op listLanguages(): LanguageList;

/** The credits and the licences of the sources of the verb forms of a language (ADR 0050). */
@route("/languages/{language}/verb-credits")
@get
op getVerbCredits(@path language: LanguageCode): VerbCredits | NotFoundError;

@route("/profiles")
interface Profiles {
  @get
  listProfiles(): ProfileList | UnauthorizedError;

  @post
  createProfile(@body body: CreateProfileRequest): {
    @statusCode _: 201;
    @body body: Profile;
  } | UnauthorizedError | ConflictError;

  /** The person has read «Вы больше не в классе»: it is not due again. */
  @route("/removal-message/read")
  @post
  readRemovalMessage(): NoContentResponse | UnauthorizedError;

  @route("/{profileId}")
  @get
  getProfile(@path profileId: string): Profile | UnauthorizedError | NotFoundError;

  /** The Profile's Textbook: only Sections with content. Sources of its content are not shown. */
  @route("/{profileId}/textbook")
  @get
  getTextbook(@path profileId: string): Textbook | UnauthorizedError | NotFoundError;

  /**
   * «Здесь ошибка»: checks one rule of «Конспект» or «Учебник» against the language norm, and
   * fixes both places when it is wrong. 403 on a rule of closed class lessons only, and in a
   * read-only notebook.
   */
  @route("/{profileId}/rule-checks")
  @post
  checkRule(
    @path profileId: string,
    @body body: RuleCheckRequest,
  ): RuleCheckResult | BadRequestError | UnauthorizedError | ForbiddenError | NotFoundError;

  /** «Вернуть, как было»: takes the fix of a rule check back, while the rules still hold it. */
  @route("/{profileId}/rule-checks/{checkId}/take-back")
  @post
  takeBackRuleFix(
    @path profileId: string,
    @path checkId: string,
  ): RuleTakeBack | UnauthorizedError | ForbiddenError | NotFoundError;

  /** The Profile's Dictionary, by Topics. Which Materials gave a word is not shown. */
  @route("/{profileId}/dictionary")
  @get
  getDictionary(@path profileId: string): Dictionary | UnauthorizedError | NotFoundError;

  /**
   * A tapped word of «Конспект» or «Учебник»: its translation for the window by the word. The
   * answer is stored, so the same word of the same line costs nothing again.
   */
  @route("/{profileId}/words/translate")
  @post
  translateWord(
    @path profileId: string,
    @body body: WordTranslateRequest,
  ): WordTranslation | BadRequestError | UnauthorizedError | NotFoundError;

  /** «В словарь»: puts the word of a stored translation into the Profile's Dictionary. */
  @route("/{profileId}/dictionary/words")
  @post
  addDictionaryWord(
    @path profileId: string,
    @body body: AddDictionaryWordRequest,
  ): AddDictionaryWordResponse | BadRequestError | UnauthorizedError | ForbiddenError | NotFoundError;

  /** The forms of a verb of the Profile's Dictionary that has a ready table: the window «Спряжение». */
  @route("/{profileId}/dictionary/words/{wordId}/forms")
  @get
  getDictionaryWordForms(
    @path profileId: string,
    @path wordId: string,
  ): DictionaryWordForms | UnauthorizedError | NotFoundError;

  /** Puts a word of the Profile's Dictionary into the Topic the Learner chose, or back. */
  @route("/{profileId}/dictionary/words/{wordId}/topic")
  @put
  moveDictionaryWord(
    @path profileId: string,
    @path wordId: string,
    @body body: MoveDictionaryWordRequest,
  ): MoveDictionaryWordResponse | BadRequestError | UnauthorizedError | ForbiddenError | NotFoundError;

  /** Marks a word of the Profile's Dictionary as known, or removes the mark. */
  @route("/{profileId}/dictionary/words/{wordId}/known")
  @put
  setDictionaryWordKnown(
    @path profileId: string,
    @path wordId: string,
    @body body: SetDictionaryWordKnownRequest,
  ): SetDictionaryWordKnownResponse | BadRequestError | UnauthorizedError | ForbiddenError | NotFoundError;
}

// --- The entry of a new Learner ----------------------------------------------

/** The step of the entry a new Learner stands on. */
union OnboardingStep {
  "lang",
  "first",
  "wait",
  "finished",
}

/** Where one account stands in the entry. */
model Onboarding {
  step: OnboardingStep;

  /** The language the Learner chose; absent before the choice. */
  language?: LanguageCode;

  /** The Material of the first lesson, one of this account; absent with no lesson. */
  materialId?: string;
}

/** The record of this account; 404 when it has saved none. */
@route("/onboarding")
@get
op getOnboarding(): Onboarding | UnauthorizedError | NotFoundError;

/**
 * Saves the whole record of this account: a field that the body leaves out is empty after it.
 * 404 when `materialId` is not a Material of this account.
 */
@route("/onboarding")
@put
op saveOnboarding(@body body: Onboarding):
  | Onboarding
  | BadRequestError
  | UnauthorizedError
  | NotFoundError;

// --- Trainer -----------------------------------------------------------------

/** The time the Learner gives to one session of «Тренажёр», in minutes. */
union WorkoutMinutes {
  10,
  30,
  60,
}

/** The steps of a session; they are always the same. */
union WorkoutStepName {
  "recallWords",
  "buildPhrase",
  "writeFromMemory",
  "practiceRule",
  "showResult",
}

model WorkoutStep {
  step: WorkoutStepName;
  minutes: int32;
}

/** The plan of a session of one length. */
model WorkoutPlan {
  minutes: WorkoutMinutes;

  /** The steps, in order. */
  steps: WorkoutStep[];

  /** The number of different words the session aims at. */
  words: int32;

  /** With `maxRules`: how many different rules a session with words asks about. */
  minRules?: int32;

  /** The most different rules of a session with words; absent with no limit. */
  maxRules?: int32;
}

/** How many words of the Dictionary are at each level. */
model WordLevels {
  /** The Learner recognises the word. A word with no right answer yet is here. */
  recognise: int32;

  /** The Learner builds the word from parts. */
  build: int32;

  /** The Learner writes the word. */
  write: int32;
}

model TrainerStart {
  /** The words of the Dictionary or the rules of the Textbook can give a task. */
  ready: boolean;

  plans: WorkoutPlan[];

  /** Without the words marked «Знаю». */
  levels: WordLevels;

  /** True when the Dictionary has words and each one is marked «Знаю». */
  allKnown?: boolean;

  /** True when only closed class lessons could give a task: the Learner was removed from them. */
  closed?: boolean;
}

model StartWorkoutRequest {
  minutes: WorkoutMinutes;
}

/** One session of «Тренажёр». */
model Workout {
  id: string;
  minutes: WorkoutMinutes;
}

/** A task about one word of the Dictionary. */
model OneWordTask {
  /** The word the task is about, for «Уже знаю». A task about a rule has none. */
  wordId?: string;

  /** The task has no «Подсказка»: the screen offers «Показать ответ» at once. */
  noHint?: boolean;
}

/** «Выбор перевода»: one word and translations to choose from. */
model ChoiceTask {
  ...OneWordTask;
  kind: "choice";

  /** The number of the task in its session, from 1. */
  number: int32;

  // With its article, if it has one.
  word: TargetText;

  options: string[];
}

/** «Найди пары»: words and their translations in another order. */
model PairsTask {
  kind: "pairs";
  number: int32;

  // Each with its article, if it has one.
  words: TargetText[];

  translations: string[];
}

/** «Верно или нет»: a word and a translation that is right or wrong. */
model TrueFalseTask {
  ...OneWordTask;
  kind: "trueFalse";
  number: int32;

  // With its article, if it has one.
  word: TargetText;

  translation: string;
}

/** «Слово из букв»: a translation and the letters of the word, mixed. */
model LettersTask {
  ...OneWordTask;
  kind: "letters";
  number: int32;
  translation: string;

  // Without the article. In Serbian, «lj», «nj» and «dž» are one letter each.
  letters: TargetText[];
}

/** «Пропуск в предложении»: a sentence without the word, and words to choose from. */
model GapTask {
  ...OneWordTask;
  kind: "gap";
  number: int32;

  // The sentence before and after the gap.
  before: TargetText;
  after: TargetText;

  options: TargetText[];

  /** The translation of the sentence; of the word when the sentence has none. */
  translation: string;
}

/** «Собери предложение»: a translation and the words of the sentence, mixed. */
model SentenceTask {
  ...OneWordTask;
  kind: "sentence";
  number: int32;
  translation: string;

  // Can hold one word that the sentence does not have.
  blocks: TargetText[];
}

/** «Напиши слово»: a translation; the Learner writes the word. */
model WriteTask {
  ...OneWordTask;
  kind: "write";
  number: int32;
  translation: string;
}

/** «Впиши форму»: the Learner writes one form of a word, by a rule of the Textbook. */
model FormTask {
  kind: "form";
  number: int32;

  // The base word and what the form is for, e.g. «tener · yo».
  cue: TargetText;
}

/** «Разложи по группам»: the Learner puts each word into its group, by a rule of the Textbook. */
model SortTask {
  kind: "sort";
  number: int32;

  // The names of the groups.
  groups: TargetText[];

  words: TargetText[];
}

/** «Найди ошибку»: a sentence with one wrong word, by a rule of the Textbook. */
model FindErrorTask {
  kind: "error";
  number: int32;

  // The words of the sentence, in order.
  words: TargetText[];
}

/** «Измени предложение»: the Learner writes a sentence again with one change, by a rule of the Textbook. */
model ChangeTask {
  kind: "change";
  number: int32;

  // The sentence before the change.
  sentence: TargetText;

  /** What to change, in Russian: «много фильмов». */
  change: string;
}

/** «Ответьте собеседнику»: a short question; the Learner writes or says a reply. */
model ReplyTask {
  ...OneWordTask;
  kind: "reply";
  number: int32;

  // The question in the learned language.
  question: TargetText;

  /**
   * The reply is for typing only: voice is off, or the session gives no more. Without it the Learner
   * can also say the reply.
   */
  noRecording?: boolean;
}

/**
 * «Переведите вслух»: a Russian phrase that the Learner says in the learned language. The session
 * gives a new one only with a recording it can pay for.
 */
model SpeakTask {
  ...OneWordTask;
  kind: "speak";
  number: int32;

  /**
   * The Russian of a lesson example of 8 words or fewer, else of a word. The phrase to say comes
   * with the verdict only.
   */
  text: string;

  /**
   * Voice went off after a failed recognition of this task: the Learner types the translation. Else
   * the Learner says it.
   */
  noRecording?: boolean;
}

union WorkoutTask {
  ChoiceTask,
  PairsTask,
  TrueFalseTask,
  LettersTask,
  GapTask,
  SentenceTask,
  WriteTask,
  FormTask,
  SortTask,
  FindErrorTask,
  ChangeTask,
  ReplyTask,
  SpeakTask,
}

model NextTaskRequest {
  /** Seconds the session screen was visible from the start of the session. */
  @minValue(0)
  activeSeconds: int32;

  /**
   * The Learner cannot speak now, or the browser cannot record: the session gives no more
   * «Переведите вслух». Such a task with no answer makes way for a word task and counts for nothing,
   * unless its recognition failed and the Learner can type it. A reply with no answer stays, and the
   * Learner writes it.
   */
  noVoice?: boolean;
}

model NextTask {
  /** The task to do now; absent when the session has ended. */
  task?: WorkoutTask;

  /**
   * Why the session uses no more voice from this task on: recognition failed twice in a row, or the
   * voice money is spent. It comes with one task only.
   */
  voiceOff?: string;
}

/** The answer to one task: the field that fits its kind. */
model AnswerRequest {
  /** The number of the task. */
  number: int32;

  /** «Выбор перевода»: the translation the Learner chose. «Пропуск в предложении»: the chosen word. */
  choice?: string;

  /** «Найди пары»: the translation the Learner gave each word, in the order of the words. */
  pairs?: string[];

  /** «Верно или нет»: what the Learner said. */
  isTrue?: boolean;

  /**
   * What the Learner built or wrote: the word of «Слово из букв» and «Напиши слово», the sentence of
   * «Собери предложение», the form of «Впиши форму», the sentence of «Измени предложение», the reply
   * of «Ответьте собеседнику», the translation of «Переведите вслух» after a failed recognition.
   */
  @maxLength(1000)
  text?: string;

  /** «Разложи по группам»: the group the Learner gave each word, in the order of the words. */
  groups?: string[];

  /** «Найди ошибку»: the place of the word the Learner chose, from 0. */
  @minValue(0)
  wrongWord?: int32;

  /** The Learner pressed «Показать ответ». The task counts as a mistake. */
  showAnswer?: boolean;

  /**
   * «Переведите вслух» and «Ответьте собеседнику»: check the text that `hearTask` gave last, in place
   * of `text`.
   */
  checkHeard?: boolean;

  /** Seconds the session screen was visible from the start of the session. */
  @minValue(0)
  activeSeconds: int32;
}

/** What the app heard in a recording of «Переведите вслух» or of a reply. */
model Heard {
  /** Serbian is in Latin script. Empty when the app heard nothing: then nothing counts. */
  text: string;

  /** The session can pay one more recording of this task: «Сказать ещё раз». */
  again?: boolean;

  /**
   * The recognition failed once: the same recording can be sent again, and the Learner can type the
   * answer. Nothing counts.
   */
  retry?: string;

  /**
   * The recognition failed twice in a row: the session uses no more voice, and the Learner types the
   * answer. Nothing counts.
   */
  voiceOff?: string;
}

/** One line of a hint or of an explanation. */
model Note {
  /** In Russian. */
  text: string;

  // The foreign text after `text`, shown in the script of the Learner.
  target?: TargetText;

  /** The Russian of `target`. The screen keeps it closed until the Learner asks for it. */
  translation?: string;
}

model HintRequest {
  /** The number of the task. */
  number: int32;
}

/** «Подсказка» for one task. */
model Hint {
  lines: Note[];
}

model RightAnswer {
  // With its article, if it has one.
  word: TargetText;

  translation: string;
}

/** A part of the right form of an answer. */
model CorrectionPart {
  text: TargetText;

  /** A word that was changed or added, or that stands next to a word that was removed. */
  changed: boolean;
}

model AnswerVerdict {
  correct: boolean;

  /**
   * The words of the task with their right translations; for «Собери предложение», the sentence. For
   * «Впиши форму», the form; for «Найди ошибку» and «Измени предложение», the right sentence; for
   * «Разложи по группам», each word with its group as the translation. For «Переведите вслух», the
   * phrase of the lesson with its Russian. Empty when nothing checked the answer.
   */
  rightAnswers: RightAnswer[];

  /**
   * «Измени предложение»: the answer is right and was only a part of the sentence in
   * `rightAnswers`.
   */
  part?: boolean;

  /**
   * Why nothing checked the answer: the AI model did not answer. Then `correct` is false, and nothing
   * counts: no mistake, no level, no date.
   */
  reason?: string;

  // «Ответьте собеседнику»: one reply that fits the question, shown after the judgement.
  sample?: TargetText;

  /**
   * «Ответьте собеседнику» and «Переведите вслух», a right answer with a slip: the sentence of the
   * Learner in its right form, in parts in the order of the sentence. Then the screen shows neither
   * the sample nor the phrase of the lesson. Absent with no slip.
   */
  correction?: CorrectionPart[];

  /** One short reason of the slip in Russian, only with `correction` and when there is a simple one. */
  note?: string;

  /** The sample or the phrase of the lesson says what the right answer of the Learner said. */
  sameAsAnswer?: boolean;

  /** The rule of the task; absent for a task about words. */
  rule?: TaskRule;

  /** Why the answer is wrong. */
  explanation?: Note[];

  /**
   * «Напишите слово», the word is right and its article is wrong: the article as the Learner typed
   * it. Absent when anything else is wrong, and then the whole typed answer is.
   */
  wrongWords?: string;

  /** The words or the rule with a mistake come back at the end of the session. */
  again?: boolean;

  /** In how many days the words or the rule of the task come back, when it is one day for all. */
  days?: int32;
}

/** A rule of the Textbook: one Entry and its Topic, so that «Открыть правило» can show it. */
model TaskRule {
  entryId: string;
  topicId: string;
}

model WorkoutResult {
  /** The minutes the session took, from 1 to the chosen time. */
  minutes: int32;

  /** The answered tasks. */
  tasks: int32;

  /** The tasks answered right at the first try. */
  rightFirst: int32;

  /** The words that reached the writing level in this session. */
  written: int32;

  /**
   * «Что вернётся»: each word and each rule of the session once, the one that comes back first at the
   * start.
   */
  returns: ReturningWord[];

  /** «Стоит перечитать»: the Topics of the Textbook with two mistakes or more in this session. */
  reread: string[];
}

/** A word or a rule of a session and when it comes back. A rule has its title and its Topic. */
model ReturningWord {
  // With its article, if it has one.
  word: TargetText;

  translation: string;

  /** 0 is today, 1 is tomorrow. */
  days: int32;

  /** True for a rule; absent for a word. */
  rule?: boolean;
}

/** What the preparation of the rule tasks gave. */
model Preparation {
  /** Why the session has no task at all; absent when it has one. */
  reason?: string;
}

// --- Homework ----------------------------------------------------------------

/** A part of «Домашка», in the order of the tabs. */
union HomeworkPartName {
  "read",
  "gaps",
  "write",
}

/** What the Learner did with the homework of a lesson. */
union HomeworkState {
  "new",
  "started",
  "done",
}

/** A lesson with words or rules: one row of the «Домашка» card. */
model HomeworkLesson {
  materialId: string;

  /** Absent while the lesson has no name. */
  title?: string;

  createdAt: utcDateTime;
  state: HomeworkState;

  /** When the last part was checked; only for "done". */
  doneAt?: utcDateTime;
}

model HomeworkList {
  items: HomeworkLesson[];
}

/** A question of «Прочитать» with answers to choose from. */
model HomeworkChoice {
  // In the learned language.
  question: TargetText;

  // Three answers.
  options: TargetText[];

  /** The answer the Learner chose, from 0. */
  chosen?: int32;

  /** The right answer, from 0; only after the check. */
  answer?: int32;
}

/** A question of «Прочитать» that the Learner answers in own words. */
model HomeworkQuestion {
  // In the learned language.
  question: TargetText;

  // The saved answer. After the check: the right form of a right answer; a wrong one is not kept.
  text?: TargetText;

  /** Whether the answer is right; only after a check that judged it. */
  right?: boolean;

  /** «Чуть точнее»: the answer is right and `text` is its right form, not what was written. */
  corrected?: boolean;

  // «Можно так»: a sample answer, after the check, for an answer that is not right.
  sample?: TargetText;
}

/** «Прочитать»: a text and questions about it. */
model HomeworkReading {
  /** In Russian, «Письмо от Lucía». */
  title: string;

  // Paragraphs are lines.
  text: TargetText;

  choices: HomeworkChoice[];
  questions: HomeworkQuestion[];
  checked: boolean;
}

/** One gap of «Заполнить». */
model HomeworkGap {
  /** Under the gap: the verb in its first form, two words to choose from, or a Russian word. */
  hint: string;

  // The saved answer; after the check: the right form.
  text?: TargetText;

  /** Only after the check. */
  right?: boolean;

  /** Why the right form is right, in Russian; only for a gap that is not right. */
  reason?: string;

  // What the Learner wrote, after the check; only for a gap that is not right and was not empty.
  wrong?: TargetText;
}

/** «Заполнить»: a second text with gaps. */
model HomeworkGapText {
  /** In Russian, «Ответ Marta». */
  title: string;

  // The text before, between and after the gaps: one more piece than gaps.
  pieces: TargetText[];

  gaps: HomeworkGap[];
  checked: boolean;
}

/** A part of the checked own text. A fixed place also has its number, the old words and why. */
model LetterPart {
  ...CorrectionPart;

  /** The number of the fix, from 1, as «Что исправлено» lists it. */
  number?: int32;

  // What the Learner wrote at this place; `text` is its right form.
  was?: TargetText;

  // The right words without the sentence marks at their ends, as «Что исправлено» shows them;
  // absent when only marks changed, and then it shows `text`.
  now?: TargetText;

  /** The number of the first place with the same mistake; this place then has no line of its own. */
  sameAs?: int32;

  /**
   * Why, in short sentences in Russian, else the meaning of the right words; absent when there is no
   * usable one. A text checked earlier has one sentence.
   */
  reason?: string;
}

/** «Написать»: a text of the Learner's own. */
model HomeworkWriting {
  /** In Russian. */
  topic: string;

  /** 3 or 4 things to write about, in Russian with words of the lesson. */
  points: string[];

  // The saved text. After the check there is none, until the Learner changes the right form.
  text?: TargetText;

  /** The checked text in its right form, with the changed places marked. */
  result?: LetterPart[];

  /** 2 or 3 short tips in Russian; only in a text checked before each fix had its reason. */
  tips?: string[];

  /** Why the text has no marked fixes, e.g. nothing checked it; shown above «Изменить текст». */
  reason?: string;

  /** «Изменить текст» can check the text again: the money for checks is not used up. */
  editable?: boolean;

  checked: boolean;
}

/** "making": the model writes the homework now. "failed": see `reason`. */
union HomeworkStatus {
  "making",
  "ready",
  "failed",
}

/** The homework of one lesson, as the screen shows it. */
model Homework {
  materialId: string;

  /** Absent while the lesson has no name. */
  title?: string;

  createdAt: utcDateTime;
  status: HomeworkStatus;

  /** Why there is no homework, only for "failed". */
  reason?: string;

  /** «Повторить» can make another try; only for "failed". */
  retry?: boolean;

  /** With `gaps` and `write`, the three parts; only for "ready". */
  read?: HomeworkReading;

  gaps?: HomeworkGapText;
  write?: HomeworkWriting;

  /** All three parts are checked. */
  done: boolean;

  /** «Вернётся в «Тренажёр»»: the words and the rules of the gaps that were not right. */
  returns?: string[];
}

model OpenHomeworkRequest {
  /** «Повторить»: make one more try after a failed one. */
  retry?: boolean;
}

/** What the Learner has written so far; a field that is absent stays as it is. */
model HomeworkAnswers {
  /** For each question with choices: the chosen answer from 0, or -1 for none. */
  choices?: int32[];

  // For each question in own words.
  questions?: TargetText[];

  // For each gap.
  gaps?: TargetText[];

  // The own text of «Написать».
  text?: TargetText;
}

model CheckHomeworkRequest {
  part: HomeworkPartName;
}

/** Each operation reads only a Profile of the signed-in Learner. */
@route("/profiles/{profileId}/trainer")
interface Trainer {
  @get
  getStart(@path profileId: string): TrainerStart | UnauthorizedError | NotFoundError;

  /** Starts a session with words of the Dictionary and rules of the Textbook of the Profile. */
  @route("/workouts")
  @post
  startWorkout(@path profileId: string, @body body: StartWorkoutRequest): {
    @statusCode _: 201;
    @body body: Workout;
  } | UnauthorizedError | NotFoundError | ConflictError;

  /**
   * Prepares the rule tasks of the session: the stored ones are used again, the model writes and
   * checks the missing ones. The browser sends it once at the start and does not wait for it.
   */
  @route("/workouts/{workoutId}/rules")
  @post
  prepareRules(
    @path profileId: string,
    @path workoutId: string,
  ): Preparation | UnauthorizedError | NotFoundError;

  /** The task the Learner does now. A task stays the same until it has an answer. */
  @route("/workouts/{workoutId}/next")
  @post
  nextTask(
    @path profileId: string,
    @path workoutId: string,
    @body body: NextTaskRequest,
  ): NextTask | UnauthorizedError | NotFoundError;

  /** The hint of the current task. A right answer after it keeps the level of the word. */
  @route("/workouts/{workoutId}/hint")
  @post
  getHint(
    @path profileId: string,
    @path workoutId: string,
    @body body: HintRequest,
  ): Hint | UnauthorizedError | NotFoundError | ConflictError;

  /**
   * Turns a recording of the current task, «Переведите вслух» or «Ответьте собеседнику», into text,
   * and keeps the text with the task for its check. The recording is not stored. The session takes it
   * only for a task that offers a recording, and never refuses it for money.
   */
  @route("/workouts/{workoutId}/heard")
  @post
  hearTask(
    @path profileId: string,
    @path workoutId: string,
    @header contentType: "multipart/form-data",
    @multipartBody body: {
      /** The number of the task, in digits: a form field is a text. */
      number: HttpPart<string>;

      /** At most 1 MB. */
      recording: HttpPart<bytes>;
    },
  ): Heard | BadRequestError | UnauthorizedError | NotFoundError | ConflictError;

  /** Checks and saves the answer. The first answer to a task stays. */
  @route("/workouts/{workoutId}/answer")
  @post
  answerTask(
    @path profileId: string,
    @path workoutId: string,
    @body body: AnswerRequest,
  ): AnswerVerdict | UnauthorizedError | NotFoundError | ConflictError;

  @route("/workouts/{workoutId}")
  @get
  getResult(
    @path profileId: string,
    @path workoutId: string,
  ): WorkoutResult | UnauthorizedError | NotFoundError;

  /** The lessons with words or rules, the newest first: the «Домашка» card. */
  @route("/homework")
  @get
  listHomework(@path profileId: string): HomeworkList | UnauthorizedError | NotFoundError;

  /**
   * Opens the homework of a lesson. The first call makes it with the model and keeps it. A later
   * call gives the kept one, or "making" while another call makes it.
   */
  @route("/homework/{materialId}")
  @post
  openHomework(
    @path profileId: string,
    @path materialId: string,
    @body body: OpenHomeworkRequest,
  ): Homework | UnauthorizedError | ForbiddenError | NotFoundError;

  /** Keeps what the Learner has written, so that it is there on another device. */
  @route("/homework/{materialId}/answers")
  @put
  saveHomeworkAnswers(
    @path profileId: string,
    @path materialId: string,
    @body body: HomeworkAnswers,
  ): Homework | UnauthorizedError | ForbiddenError | NotFoundError | ConflictError;

  /** «Проверить»: checks one part with the saved answers. */
  @route("/homework/{materialId}/check")
  @post
  checkHomeworkPart(
    @path profileId: string,
    @path materialId: string,
    @body body: CheckHomeworkRequest,
  ): Homework | UnauthorizedError | ForbiddenError | NotFoundError | ConflictError;
}

// --- Materials ---------------------------------------------------------------

union SourceKind {
  "pdf",
  "image",
  "document",
  "audio",
  "video",
}

/** uploading → uploaded → queued → extracting → extracted | failed */
union SourceStatus {
  "uploading",
  "uploaded",
  "queued",
  "extracting",
  "extracted",
  "failed",
}

/**
 * uploading → uploaded → queued (until its Processing starts) → processing → digestReady | failed |
 * noLanguage. noLanguage: no file has anything about the language, so there is no Digest. It is not
 * a failure; «Всё равно разобрать» queues the Material again.
 */
union MaterialStatus {
  "uploading",
  "uploaded",
  "queued",
  "processing",
  "digestReady",
  "failed",
  "noLanguage",
}

/** One file the Learner sent within a Material. */
model Source {
  id: string;
  fileName: string;
  kind: SourceKind;
  mimeType: string;
  size: int64;
  durationSeconds?: float64;
  status: SourceStatus;

  /** Russian reason for the Learner, set when status is failed. */
  errorReason?: string;
}

/**
 * Whether this Material's Digest went into the Profile's Textbook: pending (waits for the Digest or
 * for its turn, or being edited in, or retried by itself), done, failed (did not go in after the
 * automatic retry; «Повторить» sets it pending again). Absent while it cannot
 * be added, e.g. the Material is in «ошибка».
 */
union TextbookStatus {
  "pending",
  "done",
  "failed",
}

/** Everything the Learner sent the Tutor in one upload. */
model MaterialSummary {
  id: string;
  profileId: string;
  title?: string;
  status: MaterialStatus;
  textbookStatus?: TextbookStatus;
  createdAt: utcDateTime;

  /** How many blocks its Digest has. Set in the list of Materials, once the Digest exists. */
  blockCount?: int32;
}

model Material {
  ...MaterialSummary;

  /** Russian reason for the Learner, set when status is failed. */
  errorReason?: string;

  /**
   * Russian reason for the Learner, set when not all the words of the lesson were taken into the
   * Dictionary. «Повторить» on the Material takes the missing ones.
   */
  wordsErrorReason?: string;

  /**
   * Set while the lesson is made again («Сделать заново»), or after that failed. The old content
   * stays until the whole redo worked.
   */
  redoState?: RedoState;

  /** Russian reason why the redo failed, set when redoState is failed. */
  redoErrorReason?: string;

  /** Russian reason why «Сделать заново» cannot start: an original file is deleted. */
  redoBlockedReason?: string;

  /** A lesson of a class the Learner was removed from: «Здесь ошибка» and paid help are closed. */
  closed?: boolean;

  sources: Source[];
}

union RedoState {
  "running",
  "failed",
}

model MaterialList {
  items: MaterialSummary[];
}

model NewSource {
  fileName: string;
  mimeType: string;
  size: int64;

  /** Seconds, when the browser could read it from the media metadata. */
  durationSeconds?: float64;
}

/** A file the upload window did not send, with the reason the Learner saw. */
model SkippedFile {
  fileName: string;

  /** The reason as the window showed it, for example «Этот формат пока не поддерживается». */
  reason: string;
}

model CreateMaterialRequest {
  title?: string;
  sources: NewSource[];

  /** Files the window left out; the Chat says so, one line per file. */
  skipped?: SkippedFile[];
}

/** A signed link to PUT one object. */
model WriteLink {
  url: string;

  /** Headers the PUT must carry. */
  headers: Record<string>;
}

/** Where the browser PUTs one file. */
model SourceUpload {
  sourceId: string;
  ...WriteLink;

  /**
   * True when the storage takes a file in parts: the browser sends a big file through the signed
   * calls of «signUpload». False when one PUT to the link is the only way (the local storage).
   */
  multipart: boolean;
}

/** The call of an upload in parts that the browser asks the API to sign. */
union UploadOperation {
  "create",
  "listParts",
  "uploadPart",
  "complete",
  "abort",
}

model SignUploadRequest {
  operation: UploadOperation;

  /** Every operation but «create». */
  uploadId?: string;

  /** The operation «uploadPart» only, from 1. */
  partNumber?: int32;
}

/** A signed call to the storage: the browser sends its request to the url with these headers. */
model SignedUpload {
  url: string;
  headers: Record<string>;
}

model CreatedMaterial {
  material: Material;
  uploads: SourceUpload[];
}

@route("/profiles/{profileId}/materials")
interface ProfileMaterials {
  @get
  listMaterials(@path profileId: string): MaterialList | UnauthorizedError | NotFoundError;

  /** Registers a Material and its Sources and returns a write link per file. 403: read-only. */
  @post
  createMaterial(@path profileId: string, @body body: CreateMaterialRequest): {
    @statusCode _: 201;
    @body body: CreatedMaterial;
  } | BadRequestError | UnauthorizedError | ForbiddenError | NotFoundError;
}

@route("/materials/{materialId}")
interface Materials {
  @get
  getMaterial(@path materialId: string): Material | UnauthorizedError | NotFoundError;

  /**
   * Deletes the Material with its Sources, files, Digest and Chat, and takes it out of the Textbook:
   * its Angles, and Entries and Topics nothing else holds.
   * Without `stopProcessing`, 409 while the Material waits for or goes through Processing.
   * With it, deletes the Material in any status and stops its Processing. 403 in a read-only
   * notebook.
   */
  @delete
  deleteMaterial(@path materialId: string, @query stopProcessing?: boolean):
    | NoContentResponse
    | ConflictError
    | UnauthorizedError
    | ForbiddenError
    | NotFoundError;

  /** Called after every PUT finished: checks the files are in storage. */
  @route("/uploaded")
  @post
  confirmUpload(@path materialId: string): Material | BadRequestError | UnauthorizedError | NotFoundError;

  /**
   * Signs one call of the upload in parts of one file of the Material, for the plugin of the upload
   * window: it creates, lists, sends and completes the parts at the storage itself. The link is for
   * the file of this source only and expires. 400 when the Material is not «uploading» or the
   * storage takes no parts.
   */
  @route("/sources/{sourceId}/sign")
  @post
  signUpload(@path materialId: string, @path sourceId: string, @body body: SignUploadRequest): SignedUpload | BadRequestError | UnauthorizedError | NotFoundError;

  /**
   * «Повторить» for a Material in «ошибка»: its Processing goes on from
   * the failed step. When no Source was read, the failed Sources are extracted again.
   * For a Material whose Textbook edit did not go in (textbookStatus failed): only the edit runs
   * again, from the saved Digest, last in the Profile's Textbook queue.
   * 409 when there is nothing to retry.
   */
  @route("/retry")
  @post
  retryMaterial(@path materialId: string): Material | ConflictError | UnauthorizedError | NotFoundError;

  /**
   * «Всё равно разобрать» for a Material with no Digest because no file fits its language: all its
   * files are analysed, and the Digest holds only what they hold.
   * 409 unless the status is noLanguage.
   */
  @route("/analyze-anyway")
  @post
  analyzeAnyway(@path materialId: string): Material | ConflictError | UnauthorizedError | NotFoundError;

  /** The Digest of the Material; 404 until Processing saved one. */
  @route("/digest")
  @get
  getDigest(@path materialId: string): Digest | UnauthorizedError | NotFoundError;

  /**
   * Ids of the Textbook Entries this Material put something into (its rule or an Angle), so the
   * card can open them in the Textbook beside the Digest. Not which Materials an Entry came from.
   */
  @route("/textbook-entries")
  @get
  getTextbookEntries(@path materialId: string): TextbookEntryIds | UnauthorizedError | NotFoundError;

  /** The Chat of the Material, oldest Message first. */
  @route("/messages")
  @get
  listMessages(@path materialId: string): MessageList | UnauthorizedError | NotFoundError;
}

union MessageAuthor {
  "tutor",
  "learner",
}

/** One Message in the Chat of a Material; for now only the Tutor writes. */
model Message {
  id: string;
  author: MessageAuthor;
  text: string;
  createdAt: utcDateTime;
}

model MessageList {
  items: Message[];
}

/**
 * «Повторить» for a Source in «ошибка» while its Material is in «ошибка»: the Source is extracted
 * again and Processing goes on; Sources already read are not extracted again.
 * Returns the Material; 409 when the Source or its Material is not in «ошибка».
 */
@route("/sources/{sourceId}/retry")
@post
op retrySource(@path sourceId: string): Material | ConflictError | UnauthorizedError | NotFoundError;

// --- Digest of a Material («Карта материала») --------------------------------------
// The Tutor answers in exactly this shape (strict JSON Schema mode); the API validates it with the
// generated zod schema. Russian text is `string`; text in the target language is `TargetText`.

/** Text in the target language. Plain-Russian checks skip it; the web shows hints on it. */
@doc("TargetText: text in the target language")
scalar TargetText extends string;

/** One branch of the map: a short name and the block it leads to. */
model DigestMapItem {
  title: string;
  blockId: string;
}

/** A part of a table cell or of a formula; `changed` marks the part that the rule is about. */
model CellSegment {
  text: TargetText;
  changed: boolean;
}

model TableCell {
  segments: CellSegment[];
}

model DigestTable {
  /** Column headings, in Russian. */
  columns: string[];

  rows: TableCell[][];
}

/** A pair «target language → translation». */
model DigestExample {
  target: TargetText;
  translation: string;

  /** The point of the example: parts of `target`, letter for letter. The lesson marks them. */
  marked?: TargetText[];
}

/**
 * The kinds of view a rule can have; the app draws each one. The Tutor picks the kind by the type of
 * the rule; the app builds a `simple` table from the examples in place of a wrong view, and `lines`
 * for a retelling.
 */
union RuleViewKind {
  "table",
  "fork",
  "formula",
  "picture",
  "scale",
  "simple",
  "lines",
}

/** One branch of a fork: when to take it, the form and a sentence with it. */
model ForkBranch {
  /** In Russian, e.g. «что есть». */
  label: string;

  form: TargetText;

  // The `target` of one of the examples of the rule, letter for letter.
  example: TargetText;
}

/** A choice between forms. */
model RuleFork {
  /** In Russian: what the reader asks before the choice. */
  question: string;

  branches: ForkBranch[];
}

/** How to build a phrase: «llevo + время», «-ar → -ado». */
model RuleFormula {
  /** In the order of the phrase; the page puts «+» between them. */
  parts: CellSegment[];

  /** What the parts make; the page puts it after «→». */
  result?: TargetText;
}

/**
 * What a picture draws: a dot at a place of a thing, or an arrow to a person or from one. The names
 * in Russian are in libs/formats/src/pictures.ts.
 */
union PicturePlace {
  "on",
  "above",
  "below",
  "inside",
  "left",
  "right",
  "near",
  "far",
  "between",
  "front",
  "behind",
  "opposite",
  "corner",
  "towards",
  "away",
}

/** One part of a picture of a place or a direction, with its words. */
model PictureMark {
  place: PicturePlace;
  form: TargetText;

  /** In Russian. */
  caption: string;
}

/** One step of a scale of «how often» or «how much». */
model ScaleStep {
  form: TargetText;

  /** In Russian. */
  caption: string;
}

/** A rule as a view: its kind and the parts that the kind needs. */
model RuleView {
  kind: RuleViewKind;

  /** Of a `table` or a `simple` view. */
  table?: DigestTable;

  /** Of a `formula` view; a `table` view may carry formulas too. */
  formulas?: RuleFormula[];

  fork?: RuleFork;
  picture?: PictureMark[];

  /** From the most to the least. */
  scale?: ScaleStep[];

  /** The short lines of a retelling, in Russian. */
  lines?: string[];
}

/** One rule of the Material. */
model DigestBlock {
  /** Short id the map refers to, e.g. `b1`. */
  id: string;

  title: string;

  /** Paragraphs of the rule. With a view, the lesson shows them behind «Почему?». */
  rules: string[];

  /** The table of a lesson written before the views. */
  table?: DigestTable;

  view?: RuleView;
  examples: DigestExample[];
}

/** The group of a word of a new lesson: the verbs stand first, another word under its topic. */
model DigestWordGroup {
  /** A verb stands under «Глаголы урока», a heading of the app. */
  verb: boolean;

  /** The heading of the topic of a word that is not a verb, in Russian. */
  topic?: string;
}

model DigestWord {
  word: TargetText;
  translation: string;
  note?: string;
  group?: DigestWordGroup;
}

/** The Digest of one Material, by the Template «Карта материала». */
model Digest {
  /** «О чём материал»: two or three sentences. */
  about: string;

  /** «Карта материала». */
  map: DigestMapItem[];

  blocks: DigestBlock[];

  /** «Слова». */
  words: DigestWord[];

  /**
   * A few short main phrases, copied word for word from `about` and the block rules. The lesson page
   * puts a yellow marker behind each one.
   */
  keyPhrases?: string[];

  /**
   * Block id → the check of «Здесь ошибка» whose fix of this rule «Вернуть, как было» can take back.
   * Only the read of a lesson has it.
   */
  openFixes?: Record<string>;
}

/** The part of speech of a word of «Словарь». The app stores it: a Spanish verb gets its forms. */
union PartOfSpeech {
  "noun",
  "verb",
  "adjective",
  "adverb",
  "preposition",
  "phrase",
}

/** A word of a lesson for «Словарь», as the model writes it (content/tutor/words.md). */
model LessonWordAnswer {
  /** The title of one of the fixed Topics, which the instructions list. */
  topic?: string;

  word: TargetText;
  translation: string;
  article?: TargetText;
  preposition?: TargetText;
  example?: TargetText;
  partOfSpeech?: PartOfSpeech;

  /** The «я» form of a verb. */
  form?: TargetText;

  /** The form of the word that stands in the example. */
  used?: TargetText;

  /** The short note of the word in «Слова» of «Конспект», in Russian. */
  note?: string;

  /** The heading of the word in «Слова» of «Конспект». */
  group?: DigestWordGroup;
}

/**
 * The answer of the lesson model that writes «Конспект»: the Digest without «Слова», the words of
 * the lesson and the language flag. Code builds «Слова» from the words that go into «Словарь»
 * (ADR 0059).
 */
model DigestAnswer {
  ...OmitProperties<Digest, "words" | "openFixes">;

  /** The new words of the lesson, the most important first. */
  lessonWords: LessonWordAnswer[];

  /** The words of «Словарь» that the lesson uses. The model writes no entry for them. */
  knownWords: TargetText[];

  /** The Source texts hold nothing in the studied language and nothing about it. */
  noLanguage: boolean;
}

/** A word that the check of a new lesson changes, whole. */
model NormCheckWord {
  ...LessonWordAnswer;

  /** The word as it was, when the word itself changed. */
  was?: TargetText;
}

/**
 * The answer of the check of a new lesson against the language norm (content/tutor/norm-check.md):
 * only the changed parts. What it does not name stays as written.
 */
model NormCheckAnswer {
  /** The changed blocks, each whole, with its `id`. */
  blocks: DigestBlock[];

  /** The changed branches of the map, each with its `blockId`. */
  map: DigestMapItem[];

  /** The changed words. */
  words: NormCheckWord[];
}

// --- «Здесь ошибка» ------------------------------------------------------------

/** A rule of «Конспект» or «Учебник» as the check of one rule reads and writes it. */
model CheckedRule {
  /** The number of the rule in the request of the check. */
  id: string;

  /** Paragraphs of the rule. */
  rules: string[];

  view?: RuleView;
  table?: DigestTable;
  examples: DigestExample[];

  /** Of a rule of «Учебник». */
  exceptions?: string[];

  /** The notes of a rule of «Учебник» under «Почему?». */
  angles?: TextbookAngle[];
}

/** The answer of the check of one rule (content/tutor/rule-check.md). */
model RuleCheckAnswer {
  /** The pressed rule or a rule that says the same is wrong. */
  mistake: boolean;

  /** Told to the Learner: one to three short sentences in Simple Russian. */
  reply: string;

  /** The changed rules, each whole; empty when nothing changes. */
  rules: CheckedRule[];
}

/** The rule to check: `entryId` for «Учебник», or `materialId` and `blockId` for «Конспект». */
model RuleCheckRequest {
  entryId?: string;
  materialId?: string;
  blockId?: string;

  /** «Что не так?»: a hint for this check only. The app does not store it. */
  @maxLength(500)
  note?: string;
}

/** `limit`: the Learner started all checks of the day. */
union RuleCheckStatus {
  "fixed",
  "right",
  "failed",
  "limit",
}

/** A changed line of a fix, «Было» and «Стало». A new line has no `before`, a removed one no `after`. */
model RuleChange {
  before?: string;
  after?: string;
}

model RuleCheckResult {
  status: RuleCheckStatus;

  /** What the app tells the Learner, in Russian. */
  text: string;

  /** Empty unless `status` is `fixed`. */
  changes: RuleChange[];

  /** Of a fix: the check that «Вернуть, как было» takes back. */
  checkId?: string;
}

/** `changed`: the rule changed after the fix, so the app keeps it. */
union RuleTakeBackStatus {
  "restored",
  "changed",
  "failed",
}

model RuleTakeBack {
  status: RuleTakeBackStatus;

  /** Why the old text is not back, in Russian. */
  text?: string;
}

// --- Textbook of a Profile -----------------------------------------------------
// Sections (fixed by the Playbook) → Topics → Entries → Angles. The Learner sees only the current
// content; which Materials it came from stays inside.

/** Section keys; their names are in the Playbook (content/templates/textbook.md). */
union TextbookSectionKey {
  "sounds",
  "grammar",
  "functions",
}

/** Entries one Material touched. */
model TextbookEntryIds {
  items: string[];
}

/** A link «см. также» to another Entry. */
model TextbookEntryRef {
  id: string;
  title: string;
}

/** One explanation of an Entry, as one Material gave it. */
model TextbookAngle {
  heading: string;
  text: string;
}

model TextbookEntry {
  id: string;
  title: string;

  /** Paragraphs of the rule. A sheet with a view shows them behind «Почему?». */
  rule: string[];

  /** The scheme of the sheet, or its table. A sheet with no view is an old one. */
  view?: RuleView;

  table?: DigestTable;
  examples: DigestExample[];

  /** Short lines, only when the rule has exceptions. */
  exceptions?: string[];

  seeAlso: TextbookEntryRef[];
  angles: TextbookAngle[];

  /** The check whose fix of this Entry «Вернуть, как было» can still take back. */
  checkId?: string;

  /** A rule of closed class lessons only: «Здесь ошибка» is hidden. */
  closed?: boolean;
}

model TextbookTopic {
  id: string;
  title: string;
  entries: TextbookEntry[];
}

model TextbookSection {
  key: TextbookSectionKey;

  /** Name from the Playbook, e.g. «Грамматика». */
  title: string;

  topics: TextbookTopic[];
}

model Textbook {
  sections: TextbookSection[];
}

// --- Dictionary of a Profile ---------------------------------------------------
// Topics (made as the words need them) → words, one record for a word. The Textbook edit of each
// Digest fills it; which Materials gave a word stays inside. A TargetText property takes `//`
// comments only: a doc comment would replace the marker of the scalar.

model DictionaryWord {
  id: string;

  // Without its article.
  word: TargetText;

  /** Russian; several translations are joined by «; ». */
  translation: string;

  // Of a noun.
  article?: TargetText;

  // Of a verb that takes exactly one.
  preposition?: TargetText;

  // A short phrase taken word for word from a lesson.
  example?: TargetText;

  /** True for a word with the mark «Знаю»: «Тренажёр» does not ask it. */
  known?: boolean;

  // Of a verb that has a form to learn by heart: «yo conduzco», «me pongo», «went».
  form?: TargetText;

  /** True for a form of a ready table that follows the rule, as «me levanto»: it is not red. */
  regularForm?: boolean;

  /** True for a verb with a ready table of its forms: the word has the button «Спряжение». */
  hasForms?: boolean;

  /**
   * The past and the past participle of an English verb with a ready table, when one of them does
   * not follow the rule: «went», «gone». They are as its window has them.
   */
  principalParts?: VerbShownForm[];
}

// --- The window «Спряжение» -----------------------------------------------------
// The ready table of a verb (ADR 0050, 0052, 0055, 0056). A form that does not exist is not in the
// answer.

/** A form of a verb as the window shows it. */
model VerbShownForm {
  // With its pronoun and its «haber», e.g. «me he puesto».
  form: TargetText;

  /** True for a form that does not follow the regular pattern: the window shows it in red. */
  irregular?: boolean;
}

/** The form of one person of a tense. */
model VerbPersonForm extends VerbShownForm {
  // «él / ella».
  person: TargetText;

  // Of an imperative form for «usted» or «ustedes», which stands beside another person.
  note?: TargetText;
}

/** A checked sentence with a form of a tense, cut around the form so that the window marks it. */
model VerbExample {
  // Empty when the form starts the sentence.
  before: TargetText;

  // As the sentence writes it, e.g. with a capital letter.
  form: TargetText;

  after: TargetText;

  /** The sentence in Russian. */
  translation: string;
}

/** One card of the window: a tense and its forms. */
model VerbTense {
  // «Pretérito perfecto».
  name: TargetText;

  /** A short Russian line on when to use the tense. */
  use: string;

  /** True when a rule of the Profile's «Учебник» teaches the tense: «Пройденные» shows it. */
  passed?: boolean;

  forms: VerbPersonForm[];

  /** Only on a passed tense that has a checked example. */
  example?: VerbExample;
}

model VerbTenseGroup {
  /** In Russian, e.g. «Будущее и условие». */
  title: string;

  tenses: VerbTense[];
}

/** A form of the row of forms of an English verb. */
model VerbRowForm extends VerbShownForm {
  /** When to use the form, in a few Russian words: «вчера», «после have». */
  note: string;
}

/** The card of a tense of a verb with a row of forms: its name and its example, no forms. */
model VerbExampleCard {
  // «Present Simple».
  name: TargetText;

  /** True when a rule of the Profile's «Учебник» teaches the tense: «Пройденные» shows it. */
  passed?: boolean;

  /** A card with no checked example has none. */
  example?: VerbExample;
}

/** A form above the tables of a French or German verb, e.g. «Partizip II: gesprochen». */
model VerbHeadForm {
  // Its name in the learned language; none for a form that goes on from the one before it.
  label?: TargetText;

  form: VerbShownForm;
}

model DictionaryWordForms {
  // As the Dictionary writes it.
  verb: TargetText;

  translation: string;

  // The verb of the other aspect, as «uraditi» of «raditi»; none when the sources name none.
  pair?: TargetText;

  gerund?: VerbShownForm;
  participle?: VerbShownForm;

  /** The forms above the tables of a French or German verb. */
  head?: VerbHeadForm[];

  /** The tables by person; none for an English verb. */
  groups: VerbTenseGroup[];

  /** The row of forms of an English verb, which has no table by person. */
  row?: VerbRowForm[];

  /** The cards of an English verb. */
  cards?: VerbExampleCard[];

  /** The credit of each source of the table, in the words of its licence. */
  credits: string[];
}

model VerbCredits {
  /** The credits of the sources, then the licence text, as plain text. */
  text: string;
}

model DictionaryTopic {
  id: string;
  title: string;

  /** True for «Разобрать»: its words still wait for a Topic. */
  unsorted?: boolean;

  words: DictionaryWord[];
}

/** One of the fixed Topics a word can be moved to. */
model DictionaryChoice {
  key: string;
  title: string;
}

model DictionaryChoiceGroup {
  title: string;
  topics: DictionaryChoice[];
}

model Dictionary {
  topics: DictionaryTopic[];

  /** All fixed Topics by groups, in the order «Словарь» shows Topics. */
  choices: DictionaryChoiceGroup[];
}

/** Where a word goes: exactly one of the two. */
model MoveDictionaryWordRequest {
  /** The key of a fixed Topic, from `choices`. */
  topic?: string;

  /** The id of a Topic of this Profile, to put the word back. */
  topicId?: string;
}

model MoveDictionaryWordResponse {
  /** The id of the Topic the word was in. */
  previousTopicId: string;
}

model SetDictionaryWordKnownRequest {
  /** True puts the mark «Знаю» on the word, false removes it. */
  known: boolean;
}

model SetDictionaryWordKnownResponse {
  known: boolean;
}

/** A tapped word: the line it stands in and its place there. */
model WordTranslateRequest {
  /** The lesson of «Конспект» that shows the line. Give it or `entryId`, not both. */
  materialId?: string;

  /** The Entry of «Учебник» that shows the line. */
  entryId?: string;

  /** The line as the page stores it, before the choice of the Serbian script. */
  @maxLength(500)
  phrase: string;

  /** The Russian of the line, when the page shows one. */
  @maxLength(500)
  translation?: string;

  /** The number of the tapped word among the words of the line, from 0. */
  @minValue(0)
  position: int32;

  /** The title of the Topic of the line. */
  @maxLength(200)
  topic?: string;
}

/**
 * `usual`: the meaning that «Словарь» has, with no answer of the model. `limit`: the Profile used
 * all new translations of the day. `failed`: no answer and no meaning in «Словарь».
 * `closed`: a lesson of a class the Learner was removed from, with no translation to show.
 */
union WordTranslationState {
  "translated",
  "usual",
  "limit",
  "failed",
  "closed",
}

/** What the window by a tapped word shows. */
model WordTranslation {
  state: WordTranslationState;

  /** The words of the line that the window is about, as the line has them: «dejar de», «me pongo». */
  shown: TargetText;

  /** The base form of `shown`, without its article. None for `limit`, `failed` and `closed`. */
  base?: TargetText;

  article?: TargetText;

  /** The Russian of the base form. */
  translation?: string;

  /** What the form of `shown` is, when it differs from the base form. */
  formNote?: string;

  /** «Словарь» already has the word. */
  inDictionary?: boolean;

  /** The reason for `limit`, `failed` and `closed`. */
  text?: string;
}

/** The translation of a tapped word, as the model writes it (content/tutor/word-translate.md). */
model WordTranslationAnswer {
  /** The words of the line that `base` stands for, copied from the line. */
  shown: TargetText;

  /** The base form, without an article. */
  base: TargetText;

  article?: TargetText;

  /** The Russian of the base form, with its meaning in this line. */
  translation: string;

  /** What the form of `shown` is, in Russian. */
  formNote?: string;

  /** `base` is the tapped word with its neighbour, as «dejar de». */
  pair?: boolean;

  partOfSpeech?: PartOfSpeech;

  /** The title of one of the fixed Topics, which the instructions list. */
  topic?: string;
}

/** The word of a translation that the window showed: the same place as in `WordTranslateRequest`. */
model AddDictionaryWordRequest {
  materialId?: string;
  entryId?: string;

  @maxLength(500)
  phrase: string;

  @minValue(0)
  position: int32;
}

model AddDictionaryWordResponse {
  /** The id of the word of «Словарь». */
  wordId: string;
}

// The Tutor's edit of a Textbook (strict JSON Schema mode, like the Digest): operations on the
// Entries the new Digest touches, never the whole Textbook. Existing Topics and Entries are named
// by the ids given in the request (`T1`, `E1`, …); new ones get a `ref` of the edit (`nt1`, `ne1`, …)
// that later operations of the same edit may use.

/** createTopic(section, title). */
model TextbookCreateTopic {
  ref: string;
  section: TextbookSectionKey;
  title: string;
}

/** createEntry(topic, title, rule, view?, table?, examples, exceptions?). */
model TextbookCreateEntry {
  ref: string;

  /** An existing Topic id or the ref of a new one. */
  topic: string;

  title: string;
  rule: string[];
  view?: RuleView;
  table?: DigestTable;
  examples: DigestExample[];
  exceptions?: string[];

  /**
   * A short name of the usual mistake against the rule, as «Путает por и para», in Russian. The
   * Tutor of a class reads it. With none, the rule takes its title.
   */
  mistakeName?: string;
}

/** updateEntry(entry, rule?, view?, table?, examples?, exceptions?): only the given parts change. */
model TextbookUpdateEntry {
  entry: string;
  rule?: string[];
  view?: RuleView;
  table?: DigestTable;
  examples?: DigestExample[];
  exceptions?: string[];
}

/** upsertAngle(entry, heading, text): the Angle of this Material, added or replaced. */
model TextbookUpsertAngle {
  entry: string;
  heading: string;
  text: string;
}

/** removeAngle(entry): this Material's Angle of the Entry goes, when it re-processes. */
model TextbookRemoveAngle {
  entry: string;
}

/** dropEntry(entry): a lesson made again gives nothing to this Entry any more. */
model TextbookDropEntry {
  entry: string;
}

/** link(entry, seeAlso). */
model TextbookLink {
  entry: string;
  seeAlso: string;
}

/** One edit of the Textbook after one Digest. Empty lists: nothing to add. */
model TextbookEdit {
  createTopics: TextbookCreateTopic[];
  createEntries: TextbookCreateEntry[];
  updateEntries: TextbookUpdateEntry[];
  upsertAngles: TextbookUpsertAngle[];
  removeAngles: TextbookRemoveAngle[];
  /** Only for a lesson made again. */
  dropEntries?: TextbookDropEntry[];
  links: TextbookLink[];

  /** The short ids of the Entries the model has not got in full and must see; no operations then. */
  needEntries?: string[];
}

// --- Source texts ------------------------------------------------------------

model SourceText {
  sourceId: string;
  fileName: string;
  materialId: string;
  profileId: string;
  markdown: string;
}

@route("/sources/{sourceId}/text")
@get
op getSourceText(@path sourceId: string): SourceText | UnauthorizedError | NotFoundError;

// --- Worker protocol (ADR 0003) ----------------------------------------------
// The worker sends `authorization: Bearer <WORKER_TOKEN>` and `x-worker-protocol: <version>`.

/** One Source to extract, leased to the worker until `leaseExpiresAt`. */
model WorkerJob {
  jobId: string;
  sourceId: string;
  kind: SourceKind;
  mimeType: string;
  fileName: string;
  size: int64;
  durationSeconds?: float64;

  /** Attempt number; send it back in `complete`. */
  attempt: int32;

  leaseExpiresAt: utcDateTime;

  /** Signed GET of the original file. */
  readUrl: string;

  /** Where to PUT the Source text (Markdown). */
  writeText: WriteLink;

  /** Audio and video only: where to PUT the extracted audio track (Opus in Ogg). */
  writeAudio?: WriteLink;

  /** PDF and images only: the vision model instruction from the Processing's Playbook edition. */
  visionPrompt?: string;

  /** Audio and video only: the language of the Profile of the Material, to hint the speech model. */
  language?: LanguageCode;

  /** Audio and video only: the speech-recognition provider the Team chose when the job was claimed. */
  asrProvider?: AsrProvider;
}

model ClaimJobRequest {
  /** Source kinds this worker can extract; a worker without a model key leaves out images and media. */
  kinds: SourceKind[];
}

/** What one model spent on a job; the API prices it and adds the cost to the Processing. */
model ModelUsage {
  /** Model id as sent to the provider. */
  `model`: string;

  /** Token-priced models (vision). */
  inputTokens?: int64;

  outputTokens?: int64;

  /** Minute-priced models (speech recognition): minutes of audio transcribed. */
  audioMinutes?: float64;
}

union JobOutcome {
  "success",
  "failure",
}

model CompleteJobRequest {
  attempt: int32;
  outcome: JobOutcome;

  /** Success: how the text was extracted, e.g. xberg, pandoc, whisper, vision. */
  method?: string;

  /** Success, audio and video: the audio track was saved through `writeAudio`. */
  audioSaved?: boolean;

  /** Success, audio and video: the backup speech path read the recording, so the text may hold mistakes; the Learner is told in the Chat. */
  speechFallback?: boolean;

  /** Failure: a machine-readable code. */
  code?: string;

  /** Failure: the reason in Russian, shown to the Learner. */
  reason?: string;

  /** Model calls of this attempt, on success and on failure alike. */
  usage?: ModelUsage[];
}

@route("/worker")
interface Worker {
  /** Leases the next job; 204 when there is none. */
  @route("/claim")
  @post
  claimJob(@header("x-worker-protocol") protocol: string, @body body: ClaimJobRequest):
    | WorkerJob
    | NoContentResponse
    | UnauthorizedError
    | UpgradeRequiredError;

  /** Reports the result; 409 when the lease was lost to a newer attempt. */
  @route("/jobs/{jobId}/complete")
  @post
  completeJob(
    @header("x-worker-protocol") protocol: string,
    @path jobId: string,
    @body body: CompleteJobRequest,
  ):
    | NoContentResponse
    | BadRequestError
    | UnauthorizedError
    | NotFoundError
    | ConflictError
    | UpgradeRequiredError;
}

// --- Team ---------------------------------------------------------------------
// Only the "team" role; others get 403.

/** One Processing scenario; the diagram itself is drawn from libs/flows. */
model FlowSummary {
  /** Machine id in libs/flows. */
  id: string;

  title: string;
  version: int32;
}

model FlowList {
  items: FlowSummary[];
}

@route("/team/flows")
@get
op teamListFlows(): FlowList | UnauthorizedError | ForbiddenError;

/** Code Checks of the Playbook (content/checks.yaml), validated by this model at generation. */
model CodeChecks {
  /** The whole Digest may have at most this many words, over every text field. */
  maxWords: int32;

  /** A Russian sentence may have at most this many words; text in the target language does not count. */
  maxSentenceWords: int32;

  /** Bureaucratese and every glossary _Avoid_ word (the generator adds the latter); Russian text only. */
  forbiddenWords: string[];

  /** Template phrases (content/standards.json); Russian text only, checked like forbiddenWords but never put in a prompt. */
  stopWords: string[];

  /** A Textbook Entry (rule, view, table, examples, exceptions) may have at most this many words; about 150 is the aim. */
  maxEntryWords: int32;

  /**
   * A Russian caption of a Digest or a Textbook sheet (a column heading, a table cell, a word note)
   * may have at most this many words. An edition with this check asks for rule views; an older one
   * does not.
   */
  maxCaptionWords?: int32;
}

/** The Code Checks of the Playbook edition this API was built with. */
@route("/team/checks")
@get
op teamGetChecks(): CodeChecks | UnauthorizedError | ForbiddenError;

/** An agent that gets text standards in its prompts. */
union StandardsAgent {
  "tutor",
  "methodologist",
}

/** The three blocks: «База», «Правка чужого текста» and «Строгий регистр». */
union StandardsBlockId {
  "base",
  "revise",
  "strict",
}

/** A block as the Team saves it. */
model StandardsBlockInput {
  id: StandardsBlockId;
  text: string;

  /** The agents that get the block: the Tutor takes «base» and «revise», the Methodologist «strict» and «base». */
  agents: StandardsAgent[];
}

/** A pack of the reply language as the Team saves it. */
model StandardsReplyPackInput {
  /** Two or three lowercase Latin letters. */
  code: string;

  /** The name the Team sees, such as «Русский». */
  name: string;

  /** The English name that «base» puts in place of {reply_language}. */
  promptName: string;

  text: string;
  agents: StandardsAgent[];
}

/** A pack of a learned language as the Team saves it; it is found by the Profile's language name. */
model StandardsLearnedPackInput {
  /** Two or three lowercase Latin letters. */
  code: string;

  /** The Russian name of the language, as the Profile gives it. */
  name: string;

  text: string;
  agents: StandardsAgent[];
}

/** The text standards to save as the next revision. */
model SaveStandardsRequest {
  /** The revision the Team edited; a save on an older one is refused with 409. */
  baseRevision: int32;

  blocks: StandardsBlockInput[];
  replyPacks: StandardsReplyPackInput[];
  learnedPacks: StandardsLearnedPackInput[];

  /** Template phrases for the code check; the API drops empty ones, lower-cases them and removes repeats. */
  stopWords: string[];
}

model StandardsBlock {
  id: StandardsBlockId;

  /** «База», «Правка чужого текста» or «Строгий регистр». */
  name: string;

  text: string;

  /** An estimate of the tokens of the text. */
  tokens: int32;

  agents: StandardsAgent[];
}

model StandardsReplyPack {
  code: string;
  name: string;
  promptName: string;
  text: string;
  tokens: int32;
  agents: StandardsAgent[];
}

model StandardsLearnedPack {
  code: string;
  name: string;
  text: string;
  tokens: int32;
  agents: StandardsAgent[];
}

/** The current text standards: a revision and the Edition it makes. */
model Standards {
  revision: int32;

  /** The hash of the Edition that Processing fixes when it starts now. */
  edition: string;

  blocks: StandardsBlock[];
  replyPacks: StandardsReplyPack[];
  learnedPacks: StandardsLearnedPack[];
  stopWords: string[];
}

/** The current text standards (revision 1 comes from the repository files). */
@route("/team/standards")
@get
op teamGetStandards(): Standards | UnauthorizedError | ForbiddenError;

/** Saves the standards as the next revision; a save with no changes makes none and returns the current one. */
@route("/team/standards")
@put
op teamSaveStandards(@body body: SaveStandardsRequest):
  | Standards
  | BadRequestError
  | UnauthorizedError
  | ForbiddenError
  | ConflictError;

/** The Textbook edit applied after this Material's Digest, as the Tutor wrote it; 404 when none was applied. */
@route("/team/materials/{materialId}/textbook-edit")
@get
op teamGetTextbookEdit(@path materialId: string): TextbookEdit | UnauthorizedError | ForbiddenError | NotFoundError;

/**
 * «Сделать заново»: reads the files of the caller's own finished lesson again and replaces its
 * content. The same call continues a redo that failed. It changes nothing while a redo runs.
 */
@route("/team/materials/{materialId}/redo")
@post
op teamRedoMaterial(@path materialId: string):
  | Material
  | UnauthorizedError
  | ForbiddenError
  | NotFoundError
  | ConflictError;

/**
 * Work that calls a model: on a Material (Processing or its Chat) or for a session of «Тренажёр»
 * (writeRuleTasks, reviewRuleTasks, writeSentences, reviewSentences, writeReplies, reviewReplies,
 * judgeAnswer, judgeReply, judgeTranslation, recognizeSpeech). The homework of a lesson calls
 * writeHomework and checkHomework. The check of one rule makes checkRule, and the check of a new
 * lesson against the language norm makes checkNorm. A tapped word of «Конспект» or «Учебник» makes
 * translateWord. Every call is recorded under one of these.
 * split, reviewSplit, update and reviewUpdate belong to the removed Topic Digests: only calls recorded
 * before #58 carry them, and the Team costs page still shows those.
 */
union ModelStep {
  "split",
  "reviewSplit",
  "relevance",
  "digest",
  "update",
  "revise",
  "reviewDigest",
  "reviewUpdate",
  "textbookEdit",
  "reviewTextbookEdit",
  "collectWords",
  "reviewWords",
  "chat",
  "transcribe",
  "vision",
  "keyPhrases",
  "moveWords",
  "sortWords",
  "verbForms",
  "partsOfSpeech",
  "verbMeaning",
  "ruleTenses",
  "writeVerbExamples",
  "reviewVerbExamples",
  "writeRuleTasks",
  "reviewRuleTasks",
  "writeSentences",
  "reviewSentences",
  "judgeAnswer",
  "writeReplies",
  "reviewReplies",
  "judgeReply",
  "judgeTranslation",
  "recognizeSpeech",
  "describeWords",
  "reviewDescriptions",
  "describePictures",
  "drawPicture",
  "checkPicture",
  "writeHomework",
  "checkHomework",
  "checkRule",
  "checkNorm",
  "translateWord",
}

/** Who made a model call: the Tutor, the Methodologist or the worker extracting Source texts. */
union ModelRole {
  "tutor",
  "methodologist",
  "worker",
}

/** Model calls of one step of one Material, summed. */
model StepCost {
  step: ModelStep;
  role: ModelRole;

  /** Models used in this step, as sent to the provider. */
  models: string[];

  calls: int32;
  inputTokens: int64;
  outputTokens: int64;

  /** Part of outputTokens the model spent reasoning, when the provider reports it. */
  reasoningTokens: int64;

  audioMinutes: float64;

  /** Millionths of a dollar. */
  costMicroUsd: int64;
}

model MaterialCost {
  materialId: string;
  title?: string;
  createdAt: utcDateTime;

  /**
   * The Material's running total, in millionths of a dollar. Equals the sum of its steps for
   * Materials processed since calls are recorded one by one; older ones have the total only.
   */
  costMicroUsd: int64;

  steps: StepCost[];

  /** Every recorded call, oldest first. */
  calls: ModelCall[];

  /**
   * The versions the Methodologist reviewed in the latest Processing of each flow, the Digest
   * first, by round. Empty for a Material processed before versions were stored.
   */
  versions: ProcessingVersion[];
}

/** The flow whose draft a version is. */
union ProcessingFlow {
  "digest",
  "textbook",
}

/** One version of a Processing: the draft, or the draft after a round of revision. */
model ProcessingVersion {
  flow: ProcessingFlow;

  /** The revision round; 0 is the first draft. */
  round: int32;

  /** The weighted error score; the lower the better. */
  score: int32;

  /** The Methodologist found no error in it. */
  accepted: boolean;

  /** It is the version that was saved or applied. */
  chosen: boolean;
}

/** One recorded model call. */
model ModelCall {
  step: ModelStep;
  role: ModelRole;
  `model`: string;
  inputTokens: int64;
  outputTokens: int64;
  reasoningTokens: int64;
  audioMinutes: float64;

  /** Millionths of a dollar. */
  costMicroUsd: int64;

  createdAt: utcDateTime;
}

model MaterialCostList {
  items: MaterialCost[];
}

/** The latest Materials of every Learner with their model costs by step. */
@route("/team/costs")
@get
op teamListCosts(): MaterialCostList | UnauthorizedError | ForbiddenError;

/** A verb of «Словарь» with no full table of its forms. */
model TeamVerb {
  language: LanguageCode;

  /** The infinitive, as «Словарь» holds it. */
  verb: string;

  /**
   * What is missing, in Russian: forms, the forms that the sources differ on, or why there is no
   * table at all.
   */
  missing: string;

  /** When the app tried to prepare the table last. */
  triedAt: utcDateTime;
}

model TeamVerbList {
  items: TeamVerb[];
}

/** The verbs with no full table, by language and alphabet. */
@route("/team/verbs")
@get
op teamListVerbs(): TeamVerbList | UnauthorizedError | ForbiddenError;

/** Which engine turns recordings into text. */
union AsrProvider {
  "whisper",
  "tinyasr",
}

/** The Team's choice of the speech-recognition provider; Whisper until the Team saves another. */
model AsrProviderSetting {
  provider: AsrProvider;
}

@route("/team/settings")
interface TeamSettings {
  /** The provider the worker is told to use for audio and video; Whisper when nothing was saved. */
  @route("/asr-provider")
  @get
  getAsrProvider(): AsrProviderSetting | UnauthorizedError | ForbiddenError;

  /** Saves the provider; the worker reads it with the next claimed job, with no restart. */
  @route("/asr-provider")
  @put
  setAsrProvider(@body body: AsrProviderSetting): AsrProviderSetting | UnauthorizedError | ForbiddenError;
}

// --- Tutor -------------------------------------------------------------------
// The cabinet of a Tutor. A lesson of a class is a Material in the Tutor's notebook of the class, so
// its upload, its Digest, «Повторить» and «Всё равно разобрать» are the operations of a Material.

/** The languages a Tutor can make a class of. */
union ClassLanguage {
  "es",
  "en",
  "sr",
  "fr",
  "de",
}

model ClassLearner {
  id: string;
  name: string;

  /** False while the learner has not entered by their link: «Ждём входа». */
  entered: boolean;
}

model Classroom {
  id: string;
  name: string;
  language: ClassLanguage;

  /** The Tutor's notebook of the class: a new lesson is loaded into it. */
  profileId: string;

  createdAt: utcDateTime;
  learners: ClassLearner[];
}

model ClassroomList {
  items: Classroom[];
}

model CreateClassRequest {
  @minLength(1)
  @maxLength(100)
  name: string;

  language: ClassLanguage;
}

model AddLearnerRequest {
  @minLength(1)
  @maxLength(100)
  name: string;
}

/** «Готовится» until the status is digestReady, then «Проверьте», and «Выдан» with `givenAt`. */
model ClassLesson {
  ...MaterialSummary;

  /** When the Tutor gave the lesson to the class. */
  givenAt?: utcDateTime;
}

model ClassLessonList {
  items: ClassLesson[];
}

/** «Сохранить»: the whole corrected lesson. An emptied field is left out. */
model CorrectLessonRequest {
  /** «Тема». */
  @maxLength(200)
  topic: string;

  digest: Digest;
}

/** «Выдать урок»: the ticked learners. Empty only for a class with no learners. */
model GiveLessonRequest {
  learnerIds: string[];
}

model JournalLearner {
  ...ClassLearner;

  /** Whether the homework of each lesson of `Journal.lessons` is done, in their order. */
  homework: boolean[];

  /** «Дней из 7»: the days of practice among the last 7. */
  days: int32;
}

/** A mistake of a rule: the short name of the rule, one phrase and its correction. */
model MistakePhrase {
  rule: string;
  wrong: string;
  right: string;
}

model ClassMistake {
  ...MistakePhrase;

  /** The names of the learners who make it. */
  learners: string[];
}

model Journal {
  /** The last three given lessons, the newest first: the columns of «Домашка». */
  lessons: ClassLesson[];

  learners: JournalLearner[];

  /** «Какие ошибки у класса»: at most three, the most common first. */
  @maxItems(3)
  mistakes: ClassMistake[];
}

model LearnerMistake {
  ...MistakePhrase;
  count: int32;
}

/** A link that lets one learner in. It works 7 days for one person. */
model InvitationLink {
  url: string;
  expiresAt: utcDateTime;
}

/** One learner of «Журнал»: the rules and the words with 2 or more mistakes. */
model LearnerJournal {
  ...ClassLearner;

  /** The current link, while it works: «Скопировать приглашение». */
  link?: InvitationLink;

  rules: LearnerMistake[];

  /** «Не даются слова». */
  words: string[];
}

@route("/tutor/classes")
interface TutorClasses {
  @get
  listClasses(): ClassroomList | UnauthorizedError | ForbiddenError;

  @post
  createClass(@body body: CreateClassRequest): {
    @statusCode _: 201;
    @body body: Classroom;
  } | BadRequestError | UnauthorizedError | ForbiddenError;

  /** «Добавить в класс»: by name only. The learner gets a link that works 7 days. */
  @route("/{classId}/learners")
  @post
  addLearner(@path classId: string, @body body: AddLearnerRequest): {
    @statusCode _: 201;
    @body body: ClassLearner;
  } | BadRequestError | UnauthorizedError | ForbiddenError | NotFoundError;

  @route("/{classId}/learners/{learnerId}")
  @get
  getLearner(
    @path classId: string,
    @path learnerId: string,
  ): LearnerJournal | UnauthorizedError | ForbiddenError | NotFoundError;

  /** «Убрать из класса»: the person keeps their notebook and gets no new lessons. */
  @route("/{classId}/learners/{learnerId}")
  @delete
  removeLearner(
    @path classId: string,
    @path learnerId: string,
  ): NoContentResponse | UnauthorizedError | ForbiddenError | NotFoundError;

  /** A new link for the learner, also «Новая ссылка для входа». The earlier link stops working. */
  @route("/{classId}/learners/{learnerId}/link")
  @post
  createLink(
    @path classId: string,
    @path learnerId: string,
  ): InvitationLink | UnauthorizedError | ForbiddenError | NotFoundError;

  /** «Уроки», the newest first. */
  @route("/{classId}/lessons")
  @get
  listLessons(
    @path classId: string,
  ): ClassLessonList | UnauthorizedError | ForbiddenError | NotFoundError;

  /** Saves a correction. Learners who have the lesson see it, and their answers stay. */
  @route("/{classId}/lessons/{lessonId}")
  @put
  correctLesson(
    @path classId: string,
    @path lessonId: string,
    @body body: CorrectLessonRequest,
  ): ClassLesson | BadRequestError | UnauthorizedError | ForbiddenError | NotFoundError;

  /** «Выдать классу». 400 when the class has learners and none is ticked. */
  @route("/{classId}/lessons/{lessonId}/give")
  @post
  giveLesson(
    @path classId: string,
    @path lessonId: string,
    @body body: GiveLessonRequest,
  ): ClassLesson | BadRequestError | UnauthorizedError | ForbiddenError | NotFoundError;

  @route("/{classId}/journal")
  @get
  getJournal(@path classId: string): Journal | UnauthorizedError | ForbiddenError | NotFoundError;
}

// --- Entry by a link ---------------------------------------------------------

/**
 * What the page of a link offers. "join": the person makes a login and a password, or signs in with
 * an own account. "reset": the link sets a new password. "signIn": the person signs in, as the
 * link cannot set their password. "dead": the link is used, older than 7 days or replaced.
 */
union InvitationState {
  "join",
  "reset",
  "signIn",
  "dead",
}

model Invitation {
  state: InvitationState;

  /** Absent for a dead link. */
  className?: string;

  /** Absent for a dead link. */
  tutorName?: string;
}

model NewPasswordRequest {
  @minLength(8)
  @maxLength(128)
  password: string;
}

/** A new account of a class learner, with no e-mail. */
model LearnerAccountRequest {
  ...NewPasswordRequest;

  @minLength(3)
  @maxLength(30)
  @pattern("^[A-Za-z0-9._]+$")
  login: string;
}

/** The notebook of the class that the person entered. */
model JoinedClass {
  profileId: string;
}

@route("/invitations/{token}")
interface Invitations {
  /** Needs no account. */
  @get
  getInvitation(@path token: string): Invitation | ForbiddenError;

  /** Makes an account with a login, signs it in and adds the class. 409 when the login is taken. */
  @route("/account")
  @post
  createAccount(@path token: string, @body body: LearnerAccountRequest): {
    @statusCode _: 201;
    @body body: JoinedClass;
  } | BadRequestError | ForbiddenError | NotFoundError | ConflictError;

  /** Adds the class to the signed-in account. */
  @route("/join")
  @post
  joinClass(
    @path token: string,
  ): JoinedClass | UnauthorizedError | ForbiddenError | NotFoundError;

  /** Sets a new password, only for an account with no e-mail and no notebook outside this Tutor. */
  @route("/password")
  @post
  setPassword(
    @path token: string,
    @body body: NewPasswordRequest,
  ): NoContentResponse | BadRequestError | ForbiddenError | NotFoundError;
}
