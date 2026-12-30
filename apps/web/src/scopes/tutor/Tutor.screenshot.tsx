// The screens of the cabinet and the window of the name, each on a computer and on a phone.
import {
  getListLanguagesQueryKey,
  getMaterialsGetDigestQueryKey,
  getMaterialsGetMaterialQueryKey,
  getProfileMaterialsListMaterialsQueryKey,
  getProfilesListProfilesQueryKey,
  getTutorClassesGetJournalQueryKey,
  getTutorClassesGetLearnerQueryKey,
  getTutorClassesListClassesQueryKey,
  getTutorClassesListLessonsQueryKey,
} from "@airepetitor/contract/react-query";
import type { QueryKey } from "@tanstack/react-query";
import { Route } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Text } from "@/components/ui/text.tsx";
import type {
  ClassLesson,
  ClassNotebook,
  Classroom,
  Digest,
  Journal as JournalData,
  ProfileList,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { DIGEST, LANGUAGES, MATERIAL, PROFILES } from "../../screenshot/fixtures.ts";
import { expectFullSheets, matchScreen, show } from "../../screenshot/harness.tsx";
import { SignOutButton } from "../auth/index.ts";
import { ClassForm } from "./ClassForm.tsx";
import { ClassLayout } from "./ClassLayout.tsx";
import { Journal } from "./Journal.tsx";
import { LessonPage } from "./LessonPage.tsx";
import { Lessons } from "./Lessons.tsx";
import { TutorGate } from "./TutorGate.tsx";
import { TutorHome } from "./TutorHome.tsx";

const CLASSROOM: Classroom = {
  id: "c1",
  name: "Английский A2",
  language: "en",
  profileId: "p9",
  createdAt: "2026-12-01T08:00:00Z",
  learners: [
    { id: "u1", name: "Борис", entered: true },
    { id: "u2", name: "Вера Константинопольская", entered: true },
    { id: "u3", name: "Глеб", entered: false },
  ],
};

const lesson = (id: string, day: number, more: Partial<ClassLesson> = {}): ClassLesson => ({
  id,
  profileId: CLASSROOM.profileId,
  status: "digestReady",
  textbookStatus: "done",
  createdAt: `2026-12-${day}T09:30:00Z`,
  ...more,
});

/** One lesson in each state. */
const LESSONS = [
  lesson("m3", 29, { title: "В аэропорту", status: "processing", textbookStatus: undefined }),
  lesson("m1", 28, { title: "Past Simple" }),
  lesson("m2", 21, { title: "Еда и кухня", givenAt: "2026-12-21T12:00:00Z" }),
];

const JOURNAL: JournalData = {
  lessons: [lesson("m2", 21), lesson("m4", 17), lesson("m5", 14)],
  learners: [
    { id: "u1", name: "Борис", entered: true, homework: [true, true, false], days: 4 },
    {
      id: "u2",
      name: "Вера Константинопольская",
      entered: true,
      homework: [true, false, false],
      days: 2,
    },
    { id: "u3", name: "Глеб", entered: false, homework: [false, false, false], days: 0 },
  ],
  mistakes: [
    {
      rule: "Past Simple: неправильные глаголы",
      wrong: "He goed home",
      right: "He went home",
      learners: ["Борис", "Вера Константинопольская"],
    },
    {
      rule: "Вопросы с did",
      wrong: "Did you saw it?",
      right: "Did you see it?",
      learners: ["Борис"],
    },
  ],
};

const INVITATION = "https://repetitor.local/join/u3~1~abc";

/** What «Журнал» reads of Глеб, who has not entered. */
const WAITING = {
  id: "u3",
  name: "Глеб",
  entered: false,
  link: { url: INVITATION, expiresAt: "2027-01-05T08:00:00Z" },
  rules: [],
  words: [],
};

const TUTOR: ProfileList = { items: [], classes: [], tutor: true, removalMessageDue: false };

const FRENCH_A1 = "Французский A1";

const CLASS_NOTEBOOK: ClassNotebook = {
  id: "p3",
  language: "fr",
  name: "Французский",
  createdAt: "2026-03-03T08:00:00Z",
  classroomId: "c7",
  className: FRENCH_A1,
  tutorName: "Анна",
};

const useTutor = () => ({
  firstName: "Анна",
  lastName: "Смирнова",
  email: "anna@example.com",
  signOut: <SignOutButton variant="menu" />,
});

type Put = (key: QueryKey, data: unknown) => void;

/** Opens an address of the cabinet under the menu, with the classes the Tutor has. */
function cabinet(at: string, classes: Classroom[] = [CLASSROOM], seed?: (put: Put) => void) {
  show(<TutorGate />, {
    at,
    route: "tutor",
    nested: (
      <>
        <Route index element={<TutorHome />} />
        <Route path="classes/new" element={<ClassForm />} />
        <Route path="classes/:classId" element={<ClassLayout />}>
          <Route index element={<Lessons />} />
          <Route path="lessons/:lessonId" element={<LessonPage />} />
          <Route path="journal" element={<Journal />} />
        </Route>
      </>
    ),
    inShell: true,
    team: false,
    useAccount: useTutor,
    seed: (put) => {
      put(getProfilesListProfilesQueryKey(), TUTOR);
      put(getTutorClassesListClassesQueryKey(), { items: classes });
      put(getTutorClassesListLessonsQueryKey(CLASSROOM.id), { items: LESSONS });
      seed?.(put);
    },
  });
}

/** A lesson with a table wider than a phone. */
const WIDE: Digest = {
  ...DIGEST,
  blocks: [
    {
      ...DIGEST.blocks[0]!,
      table: {
        columns: ["Инфинитив", "Прошедшее", "Причастие прошедшего времени"],
        rows: [["walk", "walked", "walked"]].map((row) =>
          row.map((word) => ({ segments: [{ text: word, changed: false }] })),
        ),
      },
    },
  ],
};

const openLesson = (digest = DIGEST) =>
  cabinet(`/tutor/classes/${CLASSROOM.id}/lessons/m1`, [CLASSROOM], (put) => {
    put(getMaterialsGetMaterialQueryKey("m1"), {
      ...MATERIAL,
      profileId: CLASSROOM.profileId,
      createdAt: LESSONS[1]!.createdAt,
    });
    put(getMaterialsGetDigestQueryKey("m1"), digest);
  });

const button = (name: string) => page.getByRole("button", { name, exact: true });
const text = (value: string) => page.getByText(value, { exact: true });
const accountWindow = () => page.getByRole("dialog", { name: "Мой аккаунт" });

const SIZES = [
  { size: "desktop", width: 1280 },
  { size: "phone", width: 360 },
];

describe.each(SIZES)("the cabinet on a $size", ({ size, width }) => {
  beforeEach(async () => {
    await page.viewport(width, 800);
  });

  /** The whole page fits the width, and on a computer each sheet takes it. */
  async function picture(name: string) {
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    if (size === "desktop") expectFullSheets();
    await matchScreen(`${name}-${size}`, undefined, width);
  }

  it("shows «Первый класс» and says what the form lacks", async () => {
    cabinet("/tutor", [], (put) =>
      put(getListLanguagesQueryKey(), {
        items: [...LANGUAGES.items, { code: "sr", name: "Сербский" }],
      }),
    );
    await expect.element(text("Первый класс")).toBeVisible();
    await picture("tutor-first-class");

    await button("Завести класс").click();
    await expect.element(text("Впишите название")).toBeVisible();
    await expect.element(text("Обведите язык")).toBeVisible();
  });

  it("shows «Уроки» and says what a new lesson lacks", async () => {
    cabinet(`/tutor/classes/${CLASSROOM.id}`);
    await expect.element(text("Готовится")).toBeVisible();
    await expect.element(text("Проверьте")).toBeVisible();
    await expect.element(text("Выдан")).toBeVisible();
    await picture("tutor-lessons");

    await button("Подготовить урок").click();
    await expect.element(text("Впишите тему")).toBeVisible();
    await expect.element(text("Выберите хотя бы один файл")).toBeVisible();
  });

  it("corrects a lesson in place and takes the correction back", async () => {
    openLesson();
    const topic = page.getByRole("textbox", { name: "Тема урока" });
    await topic.fill("Past Simple: прошедшее время");
    await expect.element(button("Сохранить")).toBeVisible();
    await picture("tutor-correction");

    await button("Отменить правки").click();
    await expect.element(topic).toHaveValue("Past Simple");
    await expect.element(button("Выдать классу")).toBeVisible();
  });

  it("corrects a wide table after its rule, its words whole", async () => {
    openLesson(WIDE);
    const field = (name: string) => page.getByRole("textbox", { name, exact: true }).first();
    await expect.element(field("Заголовок столбца")).toBeVisible();
    const table = document.querySelector("table")!;
    // A broken word takes a second line.
    for (const cell of table.querySelectorAll("textarea"))
      if (!cell.value.includes(" "))
        expect(cell.clientHeight, cell.value).toBe(parseFloat(getComputedStyle(cell).lineHeight));
    // The table scrolls in its own box, and the page does not.
    const box = table.parentElement!;
    expect(box.scrollWidth > box.clientWidth).toBe(size === "phone");
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    const follows = (before: Element, after: Element) =>
      before.compareDocumentPosition(after) === Node.DOCUMENT_POSITION_FOLLOWING;
    expect(follows(field("Объяснение").element(), table), "the rule is first").toBe(true);
    expect(follows(table, field("Фраза").element()), "the examples are last").toBe(true);
  });

  it("asks «Кому выдать» with all learners ticked, and gives nothing with none", async () => {
    openLesson();
    await button("Выдать классу").click();
    const learners = CLASSROOM.learners.map((l) => page.getByRole("checkbox", { name: l.name }));
    for (const learner of learners) await expect.element(learner).toBeChecked();
    await picture("tutor-give");

    for (const learner of learners) await learner.click();
    await button("Выдать урок").click();
    await expect.element(text("Отметьте хотя бы одного ученика")).toBeVisible();
  });

  it("shows «Журнал» and warns before it removes a learner", async () => {
    cabinet(`/tutor/classes/${CLASSROOM.id}/journal`, [CLASSROOM], (put) => {
      put(getTutorClassesGetJournalQueryKey(CLASSROOM.id), JOURNAL);
      put(getTutorClassesGetLearnerQueryKey(CLASSROOM.id, WAITING.id), WAITING);
    });
    await expect.element(text("Какие ошибки у класса")).toBeVisible();
    await picture("tutor-journal");

    // Глеб has not entered: the panel has the link and no mistakes.
    await button("Глеб").click();
    const copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    await button("Скопировать приглашение").click();
    expect(copy).toHaveBeenCalledWith(
      `Привет! Вот вход в наш класс: ${INVITATION}\nПридумайте логин и пароль.`,
    );
    copy.mockRestore();
    await expect.element(button("Скопировано")).toBeVisible();
    await expect.element(button("Новая ссылка для входа")).toBeVisible();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    await button("Убрать из класса").click();
    await expect.element(button("Да, убрать")).toBeVisible();
    await button("Нет").click();
    await expect.element(button("Убрать из класса")).toBeVisible();
  });

  it("shows the window of the name to a Tutor, and gives the focus back on Escape", async () => {
    cabinet(`/tutor/classes/${CLASSROOM.id}`);
    const name = button("Анна Смирнова");
    await name.click();
    await expect.element(text("Преподаватель")).toBeVisible();
    await expect.element(text("Мои языки")).not.toBeInTheDocument();
    await matchScreen(`account-window-tutor-${size}`, accountWindow(), width);

    await userEvent.keyboard("{Escape}");
    await expect.element(accountWindow()).not.toBeInTheDocument();
    await expect.element(name).toHaveFocus();
  });

  it("shows the window of the name with the languages and the classes of a learner", async () => {
    show(<Text>Экран тетради</Text>, {
      at: "/profiles/p1",
      inShell: true,
      team: false,
      useAccount: useTutor,
      seed: (put) => {
        put(getProfilesListProfilesQueryKey(), { ...PROFILES, classes: [CLASS_NOTEBOOK] });
        for (const { id } of [...PROFILES.items, CLASS_NOTEBOOK])
          put(getProfileMaterialsListMaterialsQueryKey(id), { items: [] });
      },
    });
    await button("Анна Смирнова").click();
    await expect.element(text("Мои языки")).toBeVisible();
    await expect.element(page.getByRole("link", { name: `${FRENCH_A1} · Анна` })).toBeVisible();
    await matchScreen(`account-window-learner-${size}`, accountWindow(), width);

    await button("+ Добавить язык").click();
    await expect.element(text("Какой язык добавить?")).toBeVisible();
    await button("Назад").click();
    await expect.element(text("Мои языки")).toBeVisible();
  });
});
