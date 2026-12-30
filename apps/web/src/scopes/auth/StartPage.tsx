import { Logo } from "@/components/kit/logo.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { PRODUCT_NAME } from "@/lib/product.ts";
import {
  CompareBlock,
  EndBlock,
  FirstBlock,
  HowBlock,
  OnlyBlock,
  PileBlock,
  QuestionsBlock,
  TutorBlock,
} from "./StartBlocks.tsx";
import { DemoBlock } from "./StartDemo.tsx";
import { GrowBlock } from "./StartGrow.tsx";
import { ProgressBlock } from "./StartProgress.tsx";
import { START_TEXTS } from "./startTexts.ts";

/** The menu on the cover. A narrow window keeps the logo and «Войти» only. */
function StartMenu() {
  const { menu } = START_TEXTS;
  return (
    <header className="flex min-h-18 flex-wrap items-center gap-2 px-4 text-base page:px-0">
      <Logo tone="cover" className="mr-auto" />
      <nav className="hidden flex-wrap gap-2 menu:flex">
        <Button asChild variant="menu" size="wrap">
          <a href="#how">{menu.how}</a>
        </Button>
        <Button asChild variant="menu" size="wrap">
          <a href="#demo">{menu.demo}</a>
        </Button>
        <Button asChild variant="menu" size="wrap">
          <a href="#tutor">{menu.tutor}</a>
        </Button>
        <Button asChild variant="menu" size="wrap">
          <a href="#qa">{menu.questions}</a>
        </Button>
      </nav>
      <Button asChild variant="menu" size="wrap">
        <a href="/sign-in">{menu.signIn}</a>
      </Button>
    </header>
  );
}

/**
 * The page a signed-out person sees at the main address (ADR 0087): one squared sheet with all its
 * blocks. The build renders it to HTML and the browser hydrates it. The picture tests give a
 * `moment` of the cartoon, in seconds, to see it still there.
 */
export function StartPage({ moment }: { moment?: number }) {
  return (
    <div data-slot="start-page" className="start-width pb-6 text-lg leading-6 page:pb-12">
      <StartMenu />
      <main className="sheet-squared-long wrap-break-word text-foreground page:rounded-panel">
        <FirstBlock moment={moment} />
        <ProgressBlock />
        <PileBlock />
        <HowBlock />
        <DemoBlock />
        <OnlyBlock />
        <GrowBlock />
        <TutorBlock />
        <CompareBlock />
        <QuestionsBlock />
        <EndBlock />
      </main>
      <footer className="px-6 pt-2 page:px-0">
        <Text as="span" variant="ruled" className="text-on-cover">
          {PRODUCT_NAME}
        </Text>
      </footer>
    </div>
  );
}
