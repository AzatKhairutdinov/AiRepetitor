/** What the build writes into the start page (startPagePlugin.ts): its markup and its head texts. */
import type { StartPageParts } from "@airepetitor/formats/start-page";
import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { StartPage } from "./StartPage.tsx";
import { START_TEXTS } from "./startTexts.ts";

export function renderStartPage(): StartPageParts {
  return {
    body: renderToString(
      <StrictMode>
        <StartPage />
      </StrictMode>,
    ),
    title: START_TEXTS.title,
    description: START_TEXTS.description,
  };
}
