/** The one menu of the app: «Bluepen», the tabs of the four pages, the theme switch and «Мой профиль». */
import type { ComponentProps, ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { cn } from "@/lib/utils.ts";
import { useTheme } from "@/shared/theme.ts";
import { hasTrainer } from "@/shared/trainer.ts";
import type { Profile } from "../../../../../libs/contract/src/client/api.schemas.ts";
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
import { Logo } from "./logo.tsx";

// On a phone the tabs take a second row, under «Bluepen»; they share its width.
const tabItemClass = "order-4 flex flex-1 md:order-2 md:flex-none";

const listClass =
  "mt-2 box-border max-h-[calc(100svh-11rem)] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto p-2";
const rowsClass = "m-0 flex list-none flex-col gap-1 p-0";
// A row of one line that takes the width of its list.
const fullRowClass = "box-border w-full";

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

/** The switch of the theme. Its words name the theme that a press brings. */
function ThemeButton() {
  const [theme, switchTheme] = useTheme();
  return (
    <Button type="button" variant="cover" size="bar" onClick={switchTheme}>
      {theme === "dark" ? "Светлая тема" : "Тёмная тема"}
    </Button>
  );
}

type TopMenuProps = Omit<ComponentProps<typeof AccountList>, "currentId" | "onMyData"> & {
  /**
   * The language the menu shows. Without it the menu has no «Конспекты», no «Учебник» and no
   * «Словарь», and «Тренажёр» is off.
   */
  profileId?: string;
  /** The list that is open from the start. */
  defaultList?: "account";
};

function TopMenu({
  profileId,
  defaultList,
  firstName,
  email,
  team,
  onTeamIntent,
  profiles,
  ...account
}: TopMenuProps) {
  const { pathname } = useLocation();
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
  // Each tab opens its page at once. «Конспекты» leads to the last lesson of this device.
  const tabs =
    profileId === undefined
      ? []
      : [
          { to: home, name: "Конспекты", active: inLessons },
          { to: `${home}/textbook`, name: "Учебник", active: inTextbook },
          { to: `${home}/dictionary`, name: "Словарь", active: inDictionary },
        ];
  if (trainer) tabs.push({ to: `${home}/trainer`, name: "Тренажёр", active: inTrainer });
  return (
    <NavigationMenu
      aria-label="Меню"
      className="block w-full max-w-none"
      defaultValue={defaultList}
    >
      <NavigationMenuList className="w-full flex-wrap items-end gap-x-1 gap-y-0">
        <li className="order-1 flex h-12 items-center md:mr-8">
          <Link to="/" className="flex min-h-11 items-center rounded-md px-1 no-underline">
            <Logo tone="cover" />
          </Link>
        </li>
        {tabs.map(({ to, name, active }) => (
          <NavigationMenuItem key={name} className={tabItemClass}>
            <NavigationMenuLink asChild variant="tab" active={active}>
              <Link to={to}>{name}</Link>
            </NavigationMenuLink>
          </NavigationMenuItem>
        ))}
        {!trainer && (
          // Its weight and the tag say that it is off, not a faint colour, so it stays readable.
          <li className={tabItemClass}>
            <span
              aria-disabled="true"
              className="inline-flex h-12 min-w-0 flex-1 flex-col items-center justify-center rounded-t-lg bg-cover-tab px-1 text-sm leading-5 font-normal text-on-cover md:flex-row md:gap-2 md:px-3 md:text-base lg:px-6"
            >
              Тренажёр
              <Badge variant="secondary">скоро</Badge>
            </span>
          </li>
        )}
        <li aria-hidden="true" className="order-3 basis-full md:hidden" />
        {/* Just left of «Мой профиль», at the right edge; on a phone in the first row. */}
        <li className="order-2 ml-auto flex h-12 items-center md:order-3">
          <ThemeButton />
        </li>
        <NavigationMenuItem value="account" className="order-2 flex h-12 items-center md:order-3">
          <NavigationMenuTrigger
            variant="cover"
            data-active={inAccount ? "" : undefined}
            onPointerEnter={() => team && onTeamIntent?.("/team")}
            onFocus={() => team && onTeamIntent?.("/team")}
          >
            <span
              aria-hidden="true"
              className="inline-flex size-8.5 items-center justify-center rounded-full bg-card text-sm font-bold text-primary"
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

export { AccountList, TopMenu };
