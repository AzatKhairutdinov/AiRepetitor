/** The one menu of the app: the logo, «Конспекты», «Учебник», «Словарь», «Тренажёр» and «Мой профиль». */
import { type ComponentProps, Fragment, type ReactNode, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { MATERIAL_STATUS, materialTitle, rulesLabel, topicsLabel } from "@/shared/labels.ts";
import { cn } from "@/lib/utils.ts";
import { useTheme } from "@/shared/theme.ts";
import { hasTrainer } from "@/shared/trainer.ts";
import type {
  MaterialSummary,
  Profile,
  TextbookSection,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Badge } from "../ui/badge.tsx";
import { Button } from "../ui/button.tsx";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
} from "../ui/navigation-menu.tsx";
import { Separator } from "../ui/separator.tsx";
import { Text } from "../ui/text.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip.tsx";
import { glassClass } from "./glass.tsx";
import { Logo } from "./logo.tsx";

// The stronger glass behind the selected item.
const selectedItemClass = "rounded-full bg-glass-strong";

// On a phone the items take a second row, under the logo and the profile mark.
const sectionItemClass = "order-4 flex md:order-2";

const listClass = cn(
  glassClass,
  "mt-2 box-border max-h-[calc(100svh-11rem)] max-w-[calc(100vw-2rem)] w-72 overflow-y-auto rounded-panel p-2.5",
);
const rowsClass = "m-0 flex list-none flex-col gap-1 p-0";
// A row of one line that takes the width of its list.
const fullRowClass = "box-border w-full";

/** The list of «Конспекты»: «Загрузить материал», then every lesson of the language. */
function LessonList({
  profileId,
  lessons,
  currentId,
  onUpload,
}: {
  profileId: string;
  /** The newest first, as the API lists them. */
  lessons: MaterialSummary[];
  currentId?: string;
  onUpload: () => void;
}) {
  return (
    <>
      <NavigationMenuLink asChild variant="action">
        <button type="button" onClick={onUpload}>
          Загрузить материал
        </button>
      </NavigationMenuLink>
      {lessons.length > 0 && (
        <ul className={cn(rowsClass, "mt-2")}>
          {lessons.map((m) => (
            <li key={m.id}>
              <NavigationMenuLink asChild variant="row" active={m.id === currentId}>
                <Link to={`/profiles/${profileId}/materials/${m.id}`}>
                  <Text as="span" className="font-semibold">
                    {materialTitle(m)}
                  </Text>
                  <Text as="span" variant="muted">
                    {m.status === "digestReady" && m.blockCount !== undefined
                      ? topicsLabel(m.blockCount)
                      : MATERIAL_STATUS[m.status]}
                  </Text>
                </Link>
              </NavigationMenuLink>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** The list of «Учебник»: «Весь учебник», then the Topics by Section with their number of rules. */
function TextbookList({
  profileId,
  sections,
  pathname,
}: {
  profileId: string;
  sections: TextbookSection[];
  /** The address on the screen: its row gets the mark. */
  pathname: string;
}) {
  const whole = `/profiles/${profileId}/textbook`;
  return (
    <>
      <NavigationMenuLink asChild active={pathname === whole} className={fullRowClass}>
        <Link to={whole}>Весь учебник</Link>
      </NavigationMenuLink>
      {sections.map((section) => (
        <Fragment key={section.key}>
          <Separator className="my-2" />
          <Text variant="muted" className="px-3 py-1">
            {section.title}
          </Text>
          <ul className={rowsClass}>
            {section.topics.map((topic) => (
              <li key={topic.id}>
                <NavigationMenuLink
                  asChild
                  variant="split"
                  active={pathname === `${whole}/${topic.id}`}
                >
                  <Link to={`${whole}/${topic.id}`}>
                    <span className="min-w-0 wrap-break-word">{topic.title}</span>
                    <Text as="span" variant="muted" className="shrink-0">
                      {rulesLabel(topic.entries.length)}
                    </Text>
                  </Link>
                </NavigationMenuLink>
              </li>
            ))}
          </ul>
        </Fragment>
      ))}
    </>
  );
}

const TEAM_LINKS = [
  { to: "/team/flows", name: "Схемы процессов" },
  { to: "/team/costs", name: "Цена обработки" },
  { to: "/team/verbs", name: "Глаголы без таблицы" },
  { to: "/team/map", name: "Карта системы" },
  { to: "/team/standards", name: "Стандарты текста" },
  { to: "/team/settings", name: "Настройки" },
];

/** What the menu calls the account: the first name, or the email while there is no first name. */
const accountName = (firstName?: string | null, email?: string) => firstName?.trim() || email;

/** The window of «Мой профиль»: the name, «Мои данные», the languages, the Team links and «Выйти». */
function AccountList({
  firstName,
  email,
  profiles,
  currentId,
  onMyData = false,
  team = false,
  signOut,
  onTeamIntent,
}: {
  firstName?: string | null;
  email?: string;
  profiles: Profile[];
  /** The language on the screen: it gets the mark. */
  currentId?: string;
  /** «Мои данные» is on the screen: its link gets the mark. */
  onMyData?: boolean;
  team?: boolean;
  signOut?: ReactNode;
  onTeamIntent?: (to: string) => void;
}) {
  return (
    <>
      <Text variant="small" className="px-3 py-1 font-semibold break-all">
        {accountName(firstName, email)}
      </Text>
      <NavigationMenuLink asChild active={onMyData} className={fullRowClass}>
        <Link to="/account">Мои данные</Link>
      </NavigationMenuLink>
      <Separator className="my-2" />
      <Text variant="muted" className="px-3 py-1">
        Язык
      </Text>
      <ul className={rowsClass}>
        {profiles.map((p) => (
          <li key={p.id}>
            <NavigationMenuLink
              asChild
              active={p.id === currentId}
              className={cn(fullRowClass, "justify-between")}
            >
              <Link to={`/profiles/${p.id}`}>
                {p.name}
                {p.id === currentId && <span aria-hidden="true">✓</span>}
              </Link>
            </NavigationMenuLink>
          </li>
        ))}
        <li>
          <NavigationMenuLink asChild className={fullRowClass}>
            <Link to="/languages">+ Добавить новый язык</Link>
          </NavigationMenuLink>
        </li>
      </ul>
      {team && (
        <>
          <Separator className="my-2" />
          <Text variant="muted" className="px-3 py-1">
            Команда
          </Text>
          <ul className={rowsClass}>
            {TEAM_LINKS.map(({ to, name }) => (
              <li key={to}>
                <NavigationMenuLink asChild className={fullRowClass}>
                  <Link
                    to={to}
                    onPointerEnter={() => onTeamIntent?.(to)}
                    onFocus={() => onTeamIntent?.(to)}
                  >
                    {name}
                  </Link>
                </NavigationMenuLink>
              </li>
            ))}
          </ul>
        </>
      )}
      {signOut && (
        <>
          <Separator className="my-2" />
          {signOut}
        </>
      )}
    </>
  );
}

/** The round button that switches the theme. Its icon shows where a press leads: a sun or a moon. */
function ThemeButton() {
  const [theme, switchTheme] = useTheme();
  const dark = theme === "dark";
  const label = dark ? "Включить светлую тему" : "Включить тёмную тему";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={label} onClick={switchTheme}>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="size-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {dark ? (
              <>
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4" />
              </>
            ) : (
              <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
            )}
          </svg>
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

type TopMenuProps = Omit<ComponentProps<typeof AccountList>, "currentId" | "onMyData"> & {
  /**
   * The language the menu shows. Without it the menu has no «Конспекты», no «Учебник» and no
   * «Словарь», and «Тренажёр» is off.
   */
  profileId?: string;
  lessons: MaterialSummary[];
  /** The Sections of the Textbook of the language. */
  textbook: TextbookSection[];
  onUpload: () => void;
  /** The pointer or the focus is on «Учебник»: its list can change after a lesson. */
  onTextbookIntent?: () => void;
  /** The list that is open from the start. */
  defaultList?: "lessons" | "textbook" | "account";
};

function TopMenu({
  profileId,
  lessons,
  textbook,
  onUpload,
  onTextbookIntent,
  defaultList,
  firstName,
  email,
  team,
  onTeamIntent,
  profiles,
  ...account
}: TopMenuProps) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // Not every browser gives a click its pointer type, so «Учебник» keeps the one of the press.
  const mousePressed = useRef(false);
  const home = `/profiles/${profileId}`;
  const inTextbook = pathname === `${home}/textbook` || pathname.startsWith(`${home}/textbook/`);
  const inDictionary = pathname === `${home}/dictionary`;
  const trainer = profiles.some((p) => p.id === profileId && hasTrainer(p.language));
  const inTrainer = pathname === `${home}/trainer`;
  const inLessons =
    !inTextbook &&
    !inDictionary &&
    !inTrainer &&
    (pathname === home || pathname.startsWith(`${home}/`));
  const onMyData = pathname === "/account";
  const inAccount = onMyData || pathname === "/languages" || pathname.startsWith("/team/");
  // By code points, so a first sign outside the basic plane is not cut in half.
  const [initial] = accountName(firstName, email) ?? "";
  return (
    <NavigationMenu
      aria-label="Меню"
      className="block w-full max-w-none"
      defaultValue={defaultList}
    >
      <NavigationMenuList className="w-full flex-wrap gap-y-1">
        <li className="order-1 flex md:mr-4">
          <Link to="/" className="flex rounded-full px-1 no-underline">
            <Logo />
          </Link>
        </li>
        {profileId !== undefined && (
          <>
            <NavigationMenuItem
              value="lessons"
              className={cn(sectionItemClass, inLessons && selectedItemClass)}
            >
              <NavigationMenuTrigger variant="bar" data-active={inLessons ? "" : undefined}>
                Конспекты
              </NavigationMenuTrigger>
              <NavigationMenuContent className={listClass}>
                <LessonList
                  profileId={profileId}
                  lessons={lessons}
                  currentId={lessons.find((m) => pathname === `${home}/materials/${m.id}`)?.id}
                  onUpload={onUpload}
                />
              </NavigationMenuContent>
            </NavigationMenuItem>
            {/* On a phone the item is in the middle of its row: its list lies under the menu. */}
            <NavigationMenuItem
              value="textbook"
              className={cn(sectionItemClass, "max-md:static", inTextbook && selectedItemClass)}
            >
              <NavigationMenuTrigger
                variant="bar"
                data-active={inTextbook ? "" : undefined}
                onPointerDown={(event) => {
                  mousePressed.current = event.pointerType === "mouse";
                }}
                onClick={(event) => {
                  // A mouse opens the list by hover, so its click opens the whole textbook.
                  // A tap and a key open the list; the click of a key has no `detail`.
                  if (!mousePressed.current || event.detail === 0) return;
                  event.preventDefault();
                  void navigate(`${home}/textbook`);
                }}
                onPointerEnter={() => onTextbookIntent?.()}
                onFocus={() => onTextbookIntent?.()}
              >
                Учебник
              </NavigationMenuTrigger>
              <NavigationMenuContent className={listClass}>
                <TextbookList profileId={profileId} sections={textbook} pathname={pathname} />
              </NavigationMenuContent>
            </NavigationMenuItem>
            <NavigationMenuItem className={cn(sectionItemClass, inDictionary && selectedItemClass)}>
              <NavigationMenuLink asChild variant="bar" active={inDictionary}>
                <Link to={`${home}/dictionary`}>Словарь</Link>
              </NavigationMenuLink>
            </NavigationMenuItem>
          </>
        )}
        {trainer ? (
          <NavigationMenuItem className={cn(sectionItemClass, inTrainer && selectedItemClass)}>
            <NavigationMenuLink asChild variant="bar" active={inTrainer}>
              <Link to={`${home}/trainer`}>Тренажёр</Link>
            </NavigationMenuLink>
          </NavigationMenuItem>
        ) : (
          // Its weight and the tag say that it is off, not a faint colour, so it stays readable.
          <li className={sectionItemClass}>
            <span
              aria-disabled="true"
              className="inline-flex h-10 items-center gap-1.5 px-2.5 text-sm font-normal text-foreground lg:px-4.5 lg:text-base"
            >
              Тренажёр
              <Badge variant="secondary">скоро</Badge>
            </span>
          </li>
        )}
        <li aria-hidden="true" className="order-3 basis-full md:hidden" />
        {/* Just left of «Мой профиль», at the right edge; on a phone in the first row. */}
        <li className="order-2 ml-auto flex md:order-3">
          <ThemeButton />
        </li>
        <NavigationMenuItem
          value="account"
          className={cn("order-2 flex md:order-3", inAccount && selectedItemClass)}
        >
          <NavigationMenuTrigger
            variant="bar"
            data-active={inAccount ? "" : undefined}
            onPointerEnter={() => team && onTeamIntent?.("/team")}
            onFocus={() => team && onTeamIntent?.("/team")}
          >
            <span
              aria-hidden="true"
              className="inline-flex size-8.5 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground"
            >
              {initial?.toUpperCase()}
            </span>
            <span className="sr-only lg:not-sr-only">Мой профиль</span>
          </NavigationMenuTrigger>
          <NavigationMenuContent align="end" className={listClass}>
            <AccountList
              firstName={firstName}
              email={email}
              team={team}
              onTeamIntent={onTeamIntent}
              currentId={profileId}
              onMyData={onMyData}
              profiles={profiles}
              {...account}
            />
          </NavigationMenuContent>
        </NavigationMenuItem>
      </NavigationMenuList>
    </NavigationMenu>
  );
}

export { AccountList, LessonList, TopMenu };
