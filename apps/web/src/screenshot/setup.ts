// What every screenshot test shares, so two machines draw the same picture: the Onest font from
// an npm package (not the one the machine has; tokens.css loads it), the language ru-RU, the time
// zone UTC, no motion, one day.
import { afterEach, beforeEach, vi } from "vitest";
import "../styles/tokens.css";

// The browser context sets these in vitest.config.ts; stop early if a run does not have them.
const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
if (navigator.language !== "ru-RU" || zone !== "UTC")
  throw new Error(`Screenshots need ru-RU and UTC, got ${navigator.language} and ${zone}`);

// The tests load no index.html, so its theme mark comes from the colour scheme of the run.
document.documentElement.dataset.theme = matchMedia("(prefers-color-scheme: dark)").matches
  ? "dark"
  : "light";

// The doodles of the sheets change with the date of the device, so every run takes one day.
// `vi.useFakeTimers` drops this date unless its `toFake` names "Date".
beforeEach(() => {
  vi.setSystemTime(new Date("2027-01-15T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

const style = document.createElement("style");
style.textContent = `
  *, *::before, *::after {
    font-family: "Onest Variable", sans-serif !important;
    animation: none !important;
    transition: none !important;
    caret-color: transparent !important;
    scroll-behavior: auto !important;
  }
`;
document.head.append(style);

// Load every face the screens use, for Latin, Latin Extended and Cyrillic text, before the first test.
const SAMPLE = "AaBb čćšžđ АаБб";
await Promise.all(
  ["400", "500", "600", "700"].map((face) =>
    document.fonts.load(`${face} 16px "Onest Variable"`, SAMPLE),
  ),
);
