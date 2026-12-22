/** The frame of the Profile and Team screens: a header with the menu, then the screen in a reading container. */
import type * as React from "react";
import { Link } from "react-router";
import { cn } from "@/lib/utils.ts";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
} from "../ui/navigation-menu.tsx";
import { Glass, glassClass } from "./glass.tsx";
import { Logo } from "./logo.tsx";

// The header and the container line up on one width. Below "sm" the padding counts in the width, so a phone never scrolls sideways;
// from "sm" up the content is 5xl wide and the padding comes on top. On paper both lose their frame.
const widthClass =
  "mx-auto box-border w-full max-w-5xl px-6 sm:box-content print:max-w-none print:p-0";

// On a phone the menu wraps under the logo and the account control; from "sm" up the header is one row.
const headerRowClass = cn(
  widthClass,
  "relative flex flex-wrap items-center gap-x-6 gap-y-1 py-2 sm:h-14 sm:flex-nowrap sm:py-0",
);

function AppShell({
  profileId,
  team = false,
  account,
  onTeamIntent,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  /** The Profile in the address. Without it "Профиль" leads straight to the language choice. */
  profileId?: string;
  /** Whether the account may open the Team screens; "Команда" shows only then. */
  team?: boolean;
  /** The account control, such as «Выйти»: it sits at the right end of the header. */
  account?: React.ReactNode;
  /** Called with a Team address when the person points at or focuses the Team menu or one of its links ("/team" is the menu), so the screen can load its code early. */
  onTeamIntent?: (to: string) => void;
}) {
  const intent = (to: string) => ({
    onPointerEnter: () => onTeamIntent?.(to),
    onFocus: () => onTeamIntent?.(to),
  });
  return (
    <div data-slot="app-shell" className={cn("flex min-h-svh flex-col", className)} {...props}>
      <header className="relative print:hidden">
        {/* The glass lies behind the row, not around it: a list of the menu can blur the page only outside a blurred box. */}
        <Glass aria-hidden="true" className="absolute inset-0 rounded-none border-x-0 border-t-0" />
        <div className={headerRowClass}>
          <Logo />
          <NavigationMenu className="order-3 basis-full sm:order-2 sm:basis-auto">
            <NavigationMenuList>
              <NavigationMenuItem>
                {profileId === undefined ? (
                  <NavigationMenuLink asChild>
                    <Link to="/">Профиль</Link>
                  </NavigationMenuLink>
                ) : (
                  <>
                    <NavigationMenuTrigger>Профиль</NavigationMenuTrigger>
                    <NavigationMenuContent className={cn(glassClass, "rounded-panel")}>
                      <NavigationMenuLink asChild>
                        <Link to={`/profiles/${profileId}`}>Текущий профиль</Link>
                      </NavigationMenuLink>
                      <NavigationMenuLink asChild>
                        <Link to="/">Сменить язык</Link>
                      </NavigationMenuLink>
                    </NavigationMenuContent>
                  </>
                )}
              </NavigationMenuItem>
              {team && (
                <NavigationMenuItem>
                  <NavigationMenuTrigger {...intent("/team")}>Команда</NavigationMenuTrigger>
                  <NavigationMenuContent className={cn(glassClass, "rounded-panel")}>
                    <NavigationMenuLink asChild>
                      <Link to="/team/flows" {...intent("/team/flows")}>
                        Схемы процессов
                      </Link>
                    </NavigationMenuLink>
                    <NavigationMenuLink asChild>
                      <Link to="/team/costs" {...intent("/team/costs")}>
                        Цена обработки
                      </Link>
                    </NavigationMenuLink>
                    <NavigationMenuLink asChild>
                      <Link to="/team/map" {...intent("/team/map")}>
                        Карта системы
                      </Link>
                    </NavigationMenuLink>
                    <NavigationMenuLink asChild>
                      <Link to="/team/standards" {...intent("/team/standards")}>
                        Стандарты текста
                      </Link>
                    </NavigationMenuLink>
                    <NavigationMenuLink asChild>
                      <Link to="/team/settings" {...intent("/team/settings")}>
                        Настройки
                      </Link>
                    </NavigationMenuLink>
                  </NavigationMenuContent>
                </NavigationMenuItem>
              )}
            </NavigationMenuList>
          </NavigationMenu>
          {account && <div className="order-2 ml-auto sm:order-3">{account}</div>}
        </div>
      </header>
      <div className={cn(widthClass, "flex-1 py-6 print:py-0")}>{children}</div>
    </div>
  );
}

export { AppShell };
