/** The script of the start page (start-page.html): it takes over the markup the build rendered. */
import { StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import "@/styles/tokens.css";
import { StartPage } from "./StartPage.tsx";

hydrateRoot(
  document.getElementById("root")!,
  <StrictMode>
    <StartPage />
  </StrictMode>,
);
