// What every screenshot test shares, so two machines draw the same picture: the Noto Sans font from
// an npm package (not the one the machine has), the language ru-RU, the time zone UTC, no motion.
import "@fontsource/noto-sans/400.css";
import "@fontsource/noto-sans/400-italic.css";
import "@fontsource/noto-sans/600.css";
import "@fontsource/noto-sans/700.css";
import "../styles/tokens.css";

// The browser context sets these in vitest.config.ts; stop early if a run does not have them.
const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
if (navigator.language !== "ru-RU" || zone !== "UTC")
  throw new Error(`Screenshots need ru-RU and UTC, got ${navigator.language} and ${zone}`);

const style = document.createElement("style");
style.textContent = `
  *, *::before, *::after {
    font-family: "Noto Sans", sans-serif !important;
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
  ["400", "italic 400", "600", "700"].map((face) =>
    document.fonts.load(`${face} 16px "Noto Sans"`, SAMPLE),
  ),
);
