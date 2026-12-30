/**
 * The two sides of the block of the scattered cards: what a learner has after a lesson, all over the
 * place, and the same lesson in one calm sheet. The recording, the chat and the PDF page are drawn.
 */
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import { START_TEXTS } from "./startTexts.ts";

// The owner's photos, each with the fixed name of its card. A build takes the files that are there
// (start-photos/README.md): a card with no file keeps its stripes.
const PHOTOS = import.meta.glob<string>("./start-photos/*.jpg", { eager: true, import: "default" });

const cardClass = "box-border rounded-panel border border-field-line bg-card p-3 wide:px-4";

// The lines of writing that stand for a photo, by the file name of its card.
const stripeClasses = {
  notebook: ["w-9/10", "w-7/10", "w-4/5"],
  board: ["w-3/5", "w-17/20"],
  notes: ["w-22/25", "w-1/2", "w-7/10"],
};

// The sound of the recording: the height of a bar at each 8 px.
const WAVE = [
  6, 10, 18, 12, 22, 24, 16, 8, 14, 20, 12, 10, 18, 22, 14, 8, 16, 24, 20, 12, 10, 16, 8, 12, 18,
  22, 14, 10, 6, 10,
];
const WAVE_PATH = WAVE.map((height, at) => `M${at * 8 + 1.5} ${12 - height / 2}v${height}`).join(
  "",
);

function PhotoCard({
  name,
  title,
  photos,
  className,
}: {
  name: keyof typeof stripeClasses;
  title: string;
  photos: Partial<Record<string, string>>;
  className: string;
}) {
  const photo = photos[`./start-photos/${name}.jpg`];
  return (
    <div className={cn(cardClass, className)}>
      <b className="block">{title}</b>
      {photo ? (
        <img src={photo} alt="" loading="lazy" className="mt-2 block w-full rounded-sm" />
      ) : (
        <span data-slot="start-stripes" className="mt-2 flex flex-col gap-3">
          {stripeClasses[name].map((width) => (
            <span key={width} className={cn("h-3 rounded-sm bg-border", width)} />
          ))}
        </span>
      )}
    </div>
  );
}

function RecordingCard({ className }: { className: string }) {
  const { name, length } = START_TEXTS.pile.recording;
  return (
    <div className={cn(cardClass, className)}>
      <b className="block">{name}</b>
      <span className="mt-2 mb-1 flex items-center gap-2 text-primary">
        <svg viewBox="0 0 32 32" className="size-8 shrink-0">
          <circle cx="16" cy="16" r="16" fill="currentColor" />
          <path d="M12.5 9.5v13l10-6.5z" className="fill-primary-foreground" />
        </svg>
        <svg viewBox="0 0 240 24" preserveAspectRatio="xMinYMid slice" className="h-6 min-w-0 grow">
          <path d={WAVE_PATH} stroke="currentColor" strokeWidth="3" />
        </svg>
      </span>
      <small className="block text-xs leading-4 text-muted-foreground">{length}</small>
    </div>
  );
}

/** The messages of a chat: two bubbles, with no card round them. */
function ChatCard({ className }: { className: string }) {
  return (
    <div className={cn("flex flex-col items-start gap-2", className)}>
      {START_TEXTS.pile.chat.map((message) => (
        <span
          key={message.text}
          className="box-border max-w-full rounded-panel rounded-bl-none border border-field-line bg-secondary px-3 py-2"
        >
          {message.text}
          <small className="block text-right text-xs leading-4 text-muted-foreground">
            {message.time}
          </small>
        </span>
      ))}
    </div>
  );
}

/** A page of a PDF file with an exercise. */
function ExerciseCard({ className }: { className: string }) {
  const { title, task, lines, file } = START_TEXTS.pile.exercise;
  return (
    <div className={cn(cardClass, className)}>
      <b lang="es" className="block">
        {title}
      </b>
      <p className="m-0 mt-1">{task}</p>
      {lines.map((line) => (
        <p key={line.text} lang="es" className="m-0 mt-1">
          {line.text} <i className="text-muted-foreground">{line.verb}</i>
        </p>
      ))}
      <small className="mt-2 block border-0 border-t border-solid border-border pt-1 text-xs leading-4 text-muted-foreground">
        {file}
      </small>
    </div>
  );
}

/**
 * The six cards, each a little tilted and out of line. They stand in the flow of the page, so a long
 * text makes its card higher and moves the next one down. A screen reader gets one picture with the
 * names of the materials.
 */
export function ScatteredCards({ photos = PHOTOS }: { photos?: Partial<Record<string, string>> }) {
  const { pile } = START_TEXTS;
  return (
    <div
      role="img"
      aria-label={pile.picturesLabel}
      className="flex max-w-120 items-start gap-4 text-sm leading-5 wide:text-base wide:leading-6"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-6 pt-4">
        <PhotoCard name="notebook" title={pile.photo} photos={photos} className="mr-3 -rotate-5" />
        <ChatCard className="ml-1 rotate-4" />
        <PhotoCard name="board" title={pile.board} photos={photos} className="mr-2 -rotate-2" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-6">
        <RecordingCard className="rotate-3" />
        <ExerciseCard className="mx-2 -rotate-6" />
        <PhotoCard name="notes" title={pile.notes} photos={photos} className="ml-1 rotate-5" />
      </div>
    </div>
  );
}

/** The lesson as the product gives it back. Its tabs are a drawing: they open nothing. */
export function CalmSheet() {
  const { tabs, topic, rule, examples } = START_TEXTS.pile;
  return (
    <div className="box-border min-w-0 rounded-panel border-2 border-primary bg-card p-6 wide:p-8">
      <div aria-hidden="true" className="mb-6 flex flex-wrap gap-x-6 gap-y-2 font-semibold">
        {tabs.map((tab, at) => (
          <span
            key={tab}
            className={cn(at === 0 && "border-0 border-b-3 border-solid border-primary")}
          >
            {tab}
          </span>
        ))}
      </div>
      <Text as="h3" variant="startTopic" className="mb-4 -ml-2 w-fit max-w-full">
        <span className="marker-lines px-2">{topic}</span>
      </Text>
      <Text variant="start">{rule}</Text>
      <div className="mt-6 flex flex-col gap-4">
        {examples.map((example) => (
          <p key={example.text} className="m-0">
            <b lang="es" className="block font-semibold text-primary">
              {example.text}
            </b>
            <span className="block text-muted-foreground">{example.translation}</span>
          </p>
        ))}
      </div>
    </div>
  );
}
