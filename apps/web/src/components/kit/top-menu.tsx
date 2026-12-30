/** The one menu of the app: «Bluepen», the tabs of the side on the screen and the name with its window. */
import { type ComponentProps, useState } from "react";
import { Link, useLocation } from "react-router";
import { hasTrainer } from "@/shared/trainer.ts";
import { Badge } from "../ui/badge.tsx";
import { Button } from "../ui/button.tsx";
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
} from "../ui/navigation-menu.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.tsx";
import { AccountWindow, initialOf } from "./account-window.tsx";
import { Logo } from "./logo.tsx";

// On a phone the tabs take a second row, under «Bluepen»; they share its width.
const tabItemClass = "order-4 flex flex-1 md:order-2 md:flex-none";

const windowClass = "max-h-[calc(100svh-11rem)] w-84 overflow-y-auto p-6";

type TopMenuProps = Omit<ComponentProps<typeof AccountWindow>, "currentId" | "onMyData"> & {
  /**
   * The notebook the menu shows. Without it the menu has no «Конспекты», no «Учебник» and no
   * «Словарь», and «Тренажёр» is off.
   */
  profileId?: string;
  /** The class of the Tutor side: its «Уроки» and «Журнал». The Tutor side has no other tabs. */
  classId?: string;
};

/** The tabs of the notebook or of the class. */
function tabsOf(
  pathname: string,
  { tutorSide, classId, profileId }: Pick<TopMenuProps, "tutorSide" | "classId" | "profileId">,
) {
  if (tutorSide) {
    if (classId === undefined) return [];
    const home = `/tutor/classes/${classId}`;
    const inJournal = pathname === `${home}/journal`;
    const inLessons = !inJournal && (pathname === home || pathname.startsWith(`${home}/`));
    return [
      { to: home, name: "Уроки", active: inLessons },
      { to: `${home}/journal`, name: "Журнал", active: inJournal },
    ];
  }
  if (profileId === undefined) return [];
  const home = `/profiles/${profileId}`;
  const inTextbook = pathname === `${home}/textbook` || pathname.startsWith(`${home}/textbook/`);
  const inDictionary = pathname === `${home}/dictionary`;
  const inTrainer = pathname === `${home}/trainer`;
  const inLessons =
    !inTextbook &&
    !inDictionary &&
    !inTrainer &&
    (pathname === home || pathname.startsWith(`${home}/`));
  // Each tab opens its page at once. «Конспекты» leads to the last lesson of this device.
  return [
    { to: home, name: "Конспекты", active: inLessons },
    { to: `${home}/textbook`, name: "Учебник", active: inTextbook },
    { to: `${home}/dictionary`, name: "Словарь", active: inDictionary },
  ];
}

function TopMenu(props: TopMenuProps) {
  const { profileId, classId, ...account } = props;
  const { name, profiles, classes = [], tutorSide, team, onTeamIntent } = account;
  const { pathname, key } = useLocation();
  // The window is open at one address: a press on one of its links closes it.
  const [openAt, setOpenAt] = useState<string>();
  const home = `/profiles/${profileId}`;
  const trainer =
    !tutorSide &&
    [...profiles, ...classes].some((p) => p.id === profileId && hasTrainer(p.language));
  const onMyData = pathname === "/account";
  const inAccount = onMyData || pathname === "/languages" || pathname.startsWith("/team/");
  const tabs = tabsOf(pathname, { tutorSide, classId, profileId });
  if (trainer)
    tabs.push({ to: `${home}/trainer`, name: "Тренажёр", active: pathname === `${home}/trainer` });
  const intent = () => team && onTeamIntent?.("/team");
  return (
    <NavigationMenu aria-label="Меню" className="block w-full max-w-none">
      <NavigationMenuList className="w-full flex-wrap items-end gap-x-1 gap-y-0">
        <li className="order-1 flex h-12 items-center md:mr-8">
          <Link
            to={tutorSide ? "/tutor" : "/"}
            className="flex min-h-11 items-center rounded-md px-1 no-underline"
          >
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
        {!tutorSide && !trainer && (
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
        {/* At the right edge; on a phone in the first row. */}
        <li className="order-2 ml-auto flex h-12 items-center md:order-3">
          {/* Modal, so a press beside the window gives the focus back to the name. */}
          <Popover
            modal
            open={openAt === key}
            onOpenChange={(open) => setOpenAt(open ? key : undefined)}
          >
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="account"
                size="bar"
                data-active={inAccount ? "" : undefined}
                onPointerEnter={intent}
                onFocus={intent}
              >
                <span
                  aria-hidden="true"
                  className="inline-flex size-8.5 shrink-0 items-center justify-center rounded-full bg-card text-sm font-bold text-primary"
                >
                  {initialOf(name)}
                </span>
                <span className="max-w-32 truncate md:max-w-56">{name}</span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="size-4 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m5 9 7 7 7-7" />
                </svg>
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" aria-label="Мой аккаунт" className={windowClass}>
              <AccountWindow {...account} currentId={profileId} onMyData={onMyData} />
            </PopoverContent>
          </Popover>
        </li>
      </NavigationMenuList>
    </NavigationMenu>
  );
}

export { TopMenu };
