/** The one menu of the app: the logo, «Конспекты», «Учебник», «Тренажёр» and «Мой профиль». */
import type * as React from "react";
import { Link, useLocation } from "react-router";
import { MATERIAL_STATUS, materialTitle, topicsLabel } from "@/shared/labels.ts";
import { cn } from "@/lib/utils.ts";
import type {
  MaterialSummary,
  Profile,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Badge } from "../ui/badge.tsx";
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

const TEAM_LINKS = [
  { to: "/team/flows", name: "Схемы процессов" },
  { to: "/team/costs", name: "Цена обработки" },
  { to: "/team/map", name: "Карта системы" },
  { to: "/team/standards", name: "Стандарты текста" },
  { to: "/team/settings", name: "Настройки" },
];

const accountRowClass = "box-border w-full";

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
  signOut?: React.ReactNode;
  onTeamIntent?: (to: string) => void;
}) {
  return (
    <>
      <Text variant="small" className="px-3 py-1 font-semibold break-all">
        {accountName(firstName, email)}
      </Text>
      <NavigationMenuLink asChild active={onMyData} className={accountRowClass}>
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
              className={cn(accountRowClass, "justify-between")}
            >
              <Link to={`/profiles/${p.id}`}>
                {p.name}
                {p.id === currentId && <span aria-hidden="true">✓</span>}
              </Link>
            </NavigationMenuLink>
          </li>
        ))}
        <li>
          <NavigationMenuLink asChild className={accountRowClass}>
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
                <NavigationMenuLink asChild className={accountRowClass}>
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

type TopMenuProps = Omit<React.ComponentProps<typeof AccountList>, "currentId" | "onMyData"> & {
  /** The language the menu shows. Without it the menu has no «Конспекты» and no «Учебник». */
  profileId?: string;
  lessons: MaterialSummary[];
  onUpload: () => void;
  /** The list that is open from the start. */
  defaultList?: "lessons" | "account";
};

function TopMenu({
  profileId,
  lessons,
  onUpload,
  defaultList,
  firstName,
  email,
  team,
  onTeamIntent,
  ...account
}: TopMenuProps) {
  const { pathname } = useLocation();
  const home = `/profiles/${profileId}`;
  const textbook = pathname === `${home}/textbook`;
  const inLessons = !textbook && (pathname === home || pathname.startsWith(`${home}/`));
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
            <NavigationMenuItem className={cn(sectionItemClass, textbook && selectedItemClass)}>
              <NavigationMenuLink asChild active={textbook} variant="bar">
                <Link to={`${home}/textbook`}>Учебник</Link>
              </NavigationMenuLink>
            </NavigationMenuItem>
          </>
        )}
        {/* Its weight and the tag say that it is off, not a faint colour, so it stays readable. */}
        <li className={sectionItemClass}>
          <span
            aria-disabled="true"
            className="inline-flex h-10 items-center gap-1.5 px-2.5 text-sm font-normal text-foreground lg:px-4.5 lg:text-base"
          >
            Тренажёр
            <Badge variant="secondary">скоро</Badge>
          </span>
        </li>
        <li aria-hidden="true" className="order-3 basis-full md:hidden" />
        <NavigationMenuItem
          value="account"
          className={cn("order-2 ml-auto flex md:order-3", inAccount && selectedItemClass)}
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
              {...account}
            />
          </NavigationMenuContent>
        </NavigationMenuItem>
      </NavigationMenuList>
    </NavigationMenu>
  );
}

export { AccountList, LessonList, TopMenu };
