/** The window of the name: who is signed in, the languages and classes, and what an account can do. */
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useTheme } from "@/shared/theme.ts";
import type {
  ClassNotebook,
  Language,
  LanguageCode,
  Profile,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Button } from "../ui/button.tsx";
import { Text } from "../ui/text.tsx";
import { Banner } from "./banner.tsx";
import { Tick } from "./drawn.tsx";

const rowsClass = "m-0 flex list-none flex-col gap-1 p-0";
const groupTitleClass = "px-4 py-1";
const wideClass = "w-full";

const TEAM_LINKS = [
  { to: "/team/flows", name: "Схемы процессов" },
  { to: "/team/costs", name: "Цена обработки" },
  { to: "/team/verbs", name: "Глаголы без таблицы" },
  { to: "/team/map", name: "Карта системы" },
  { to: "/team/standards", name: "Стандарты текста" },
  { to: "/team/settings", name: "Настройки" },
];

/** The letter in the circle of a name; by code points, so no sign is cut in half. */
const initialOf = (name: string) => [...name][0]?.toUpperCase();

/** The switch of the theme. Its words name the theme that a press brings. */
function ThemeButton() {
  const [theme, switchTheme] = useTheme();
  return (
    <Button
      type="button"
      variant="outline"
      size="choice"
      className={wideClass}
      onClick={switchTheme}
    >
      {theme === "dark" ? "Светлая тема" : "Тёмная тема"}
    </Button>
  );
}

/** A row that opens a notebook; the one on the screen has the mark and a tick. */
function NotebookRow({
  to,
  current,
  note,
  children,
}: {
  to: string;
  current: boolean;
  note?: string;
  children: ReactNode;
}) {
  return (
    <li>
      <Button asChild variant="row" size="row">
        <Link to={to} aria-current={current ? "page" : undefined}>
          <span className="min-w-0 wrap-break-word">
            {children}
            {note && (
              <Text as="span" variant="small" className="block font-normal">
                {note}
              </Text>
            )}
          </span>
          {current && <Tick />}
        </Link>
      </Button>
    </li>
  );
}

interface NotebooksProps {
  /** The own notebooks, a former class notebook included. */
  profiles: Profile[];
  classes?: ClassNotebook[];
  /** The notebook on the screen: it gets the mark. */
  currentId?: string;
  /** The languages that «+ Добавить язык» offers: none once the person has all of them. */
  languages?: readonly Language[];
  onAddLanguage?: (code: LanguageCode) => void;
  /** A new language is on its way. */
  addingLanguage?: boolean;
  /** Why the language was not added. */
  problem?: string;
  /** The window starts with the question of «+ Добавить язык». */
  defaultAdding?: boolean;
}

/** «Мои языки» and «Мои классы». «+ Добавить язык» asks for the language in the same place. */
function Notebooks({
  profiles,
  classes = [],
  currentId,
  languages = [],
  onAddLanguage,
  addingLanguage,
  problem,
  defaultAdding = false,
}: NotebooksProps) {
  const [adding, setAdding] = useState(defaultAdding);
  const box = useRef<HTMLDivElement>(null);
  const turned = useRef(false);
  const turn = (next: boolean) => {
    turned.current = true;
    setAdding(next);
  };
  // The pressed button goes away with its view, so the focus goes to the one in its place.
  useEffect(() => {
    if (turned.current)
      box.current?.querySelector<HTMLElement>(adding ? "button" : "[data-add]")?.focus();
  }, [adding]);

  if (adding)
    return (
      <div ref={box} className="mb-6 flex flex-col items-start border-t border-border pt-4">
        <Text variant="muted" className={groupTitleClass}>
          Какой язык добавить?
        </Text>
        <ul className={`${rowsClass} w-full`}>
          {languages.map((l) => (
            <li key={l.code}>
              <Button
                type="button"
                variant="row"
                size="row"
                disabled={addingLanguage}
                onClick={() => onAddLanguage?.(l.code)}
              >
                {l.name}
              </Button>
            </li>
          ))}
        </ul>
        {problem && <Banner tone="error">{problem}</Banner>}
        <Button type="button" variant="link" size="sm" onClick={() => turn(false)}>
          Назад
        </Button>
      </div>
    );

  // A class learner with no own notebook sees the classes only.
  const own = profiles.length > 0 || classes.length === 0;
  return (
    <div ref={box} className="mb-6 flex flex-col gap-4 border-t border-border pt-4">
      {own && (
        <div className="flex flex-col items-start">
          <Text variant="muted" className={groupTitleClass}>
            Мои языки
          </Text>
          <ul className={`${rowsClass} w-full`}>
            {profiles.map((p) => (
              <NotebookRow
                key={p.id}
                to={`/profiles/${p.id}`}
                current={p.id === currentId}
                note={p.readOnly ? "только чтение" : undefined}
              >
                {p.formerClass ? `${p.name} · из класса «${p.formerClass}»` : p.name}
              </NotebookRow>
            ))}
          </ul>
          {languages.length > 0 && (
            <Button type="button" variant="link" size="sm" data-add onClick={() => turn(true)}>
              + Добавить язык
            </Button>
          )}
        </div>
      )}
      {classes.length > 0 && (
        <div>
          <Text variant="muted" className={groupTitleClass}>
            Мои классы
          </Text>
          <ul className={rowsClass}>
            {classes.map((c) => (
              <NotebookRow key={c.id} to={`/profiles/${c.id}`} current={c.id === currentId}>
                {c.className} · {c.tutorName}
              </NotebookRow>
            ))}
          </ul>
          <Text variant="muted" className="px-4 pt-2">
            Чтобы добавить ещё один класс, откройте ссылку от преподавателя.
          </Text>
        </div>
      )}
    </div>
  );
}

type AccountWindowProps = NotebooksProps & {
  /** «Имя» and «Фамилия», else the login or the e-mail. */
  name: string;
  /** The Tutor side is on the screen: the window lists no languages and no classes. */
  tutorSide?: boolean;
  /** The account is let in as a Tutor: on the learner side the window leads back to the cabinet. */
  tutor?: boolean;
  /** «Мои данные» is on the screen: its button gets the mark. */
  onMyData?: boolean;
  team?: boolean;
  onTeamIntent?: (to: string) => void;
  /** «Выйти из аккаунта». */
  signOut?: ReactNode;
};

function AccountWindow({
  name,
  tutorSide = false,
  tutor = false,
  onMyData = false,
  team = false,
  onTeamIntent,
  signOut,
  ...notebooks
}: AccountWindowProps) {
  return (
    <>
      <div className="mb-6 flex items-center gap-4">
        <span
          aria-hidden="true"
          className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-foreground text-xl font-bold text-background"
        >
          {initialOf(name)}
        </span>
        <div className="min-w-0">
          <Text className="text-xl leading-7 font-bold wrap-break-word">{name}</Text>
          <Text variant="muted">{tutorSide ? "Преподаватель" : "Ученик"}</Text>
        </div>
      </div>
      {!tutorSide && <Notebooks {...notebooks} />}
      <div className="flex flex-col gap-2">
        {tutor && !tutorSide && (
          <Button asChild variant="window" size="choice" className={wideClass}>
            <Link to="/tutor">Вернуться в кабинет</Link>
          </Button>
        )}
        <Button asChild variant="window" size="choice" className={wideClass}>
          <Link to="/account" aria-current={onMyData ? "page" : undefined}>
            Мои данные и пароль
          </Link>
        </Button>
        <ThemeButton />
      </div>
      {team && (
        <div className="mt-4 border-t border-border pt-4">
          <Text variant="muted" className={groupTitleClass}>
            Команда
          </Text>
          <ul className={rowsClass}>
            {TEAM_LINKS.map(({ to, name }) => (
              <li key={to}>
                <Button asChild variant="row" size="row">
                  <Link
                    to={to}
                    onPointerEnter={() => onTeamIntent?.(to)}
                    onFocus={() => onTeamIntent?.(to)}
                  >
                    {name}
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {signOut && <div className="mt-4">{signOut}</div>}
    </>
  );
}

export { AccountWindow, initialOf };
