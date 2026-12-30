// The parts of a lesson under a Tutor's correction: what «Конспект» shows, with each text to change
// where it stands (kit/editable-text.tsx). What a change does to the Digest is in correction.ts.
import type {
  DigestBlock,
  DigestTable,
  DigestWord,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { EditableText } from "@/components/kit/editable-text.tsx";
import { Fork } from "@/components/kit/fork.tsx";
import { Formula } from "@/components/kit/formula.tsx";
import { Picture } from "@/components/kit/picture.tsx";
import { Scale } from "@/components/kit/scale.tsx";
import { SpreadFull, SpreadRow } from "@/components/kit/spread.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table.tsx";
import { Paragraph } from "@/shared/study/parts.tsx";
import {
  exampleColumns,
  takesExamples,
  withCell,
  withExample,
  withNewExample,
  withoutExample,
  withoutRow,
} from "./correction.ts";

type OnBlock = (block: DigestBlock) => void;

const replaced = <T,>(items: readonly T[], index: number, item: T) =>
  items.map((old, i) => (i === index ? item : old));

/** On a computer the button of a row shows while the pointer or the focus is on the row. */
const removeClass =
  "pointer-fine:opacity-0 pointer-fine:group-focus-within/row:opacity-100 pointer-fine:group-hover/row:opacity-100";

function RemoveRow({ onClick }: { onClick: () => void }) {
  return (
    <Button
      variant="faint"
      size="icon"
      aria-label="Убрать строку"
      className={removeClass}
      onClick={onClick}
    >
      <span aria-hidden="true">×</span>
    </Button>
  );
}

function AddLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="link" size="flush" onClick={onClick}>
      {label}
    </Button>
  );
}

/** A rule table: its headings and cells, and × at each row. */
function EditTable({
  table,
  block,
  onChange,
  onColumns,
}: {
  table: DigestTable;
  block: DigestBlock;
  onChange: OnBlock;
  onColumns: (columns: string[]) => void;
}) {
  // The names of the columns of a table of examples say which column holds what.
  const fixed = exampleColumns(block.view) !== undefined;
  return (
    // A table wider than its column scrolls in this box, which adds nothing to the width of the
    // column. The padding keeps the hover field of the first column in the box.
    <div className="relative my-2 -ml-2 w-0 min-w-full overflow-x-auto pl-2">
      <Table className="w-auto max-w-full bg-sheet text-base">
        <TableHeader>
          <TableRow>
            {table.columns.map((column, c) => (
              <TableHead key={c}>
                {fixed ? (
                  column
                ) : (
                  <EditableText
                    value={column}
                    label="Заголовок столбца"
                    wholeWords
                    onChange={(text) => onColumns(replaced(table.columns, c, text))}
                  />
                )}
              </TableHead>
            ))}
            <TableHead>
              <span className="sr-only">Убрать строку</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {table.rows.map((row, r) => (
            <TableRow key={r} className="group/row">
              {row.map((cell, c) => (
                <TableCell key={c} className="align-middle text-primary">
                  <EditableText
                    value={cell.segments.map((s) => s.text).join("")}
                    label={table.columns[c] || "Ячейка"}
                    wholeWords
                    onChange={(text) => onChange(withCell(block, r, c, text))}
                  />
                </TableCell>
              ))}
              <TableCell className="align-middle">
                <RemoveRow onClick={() => onChange(withoutRow(block, r))} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** The view of a rule, each of its parts to change. */
function EditView({
  block,
  retelling,
  onChange,
}: {
  block: DigestBlock;
  retelling: boolean;
  onChange: OnBlock;
}) {
  const view = block.view!;
  const { table, formulas, fork, picture, scale, lines } = view;
  const change = (part: Partial<typeof view>) => onChange({ ...block, view: { ...view, ...part } });
  const fit = retelling ? "window" : "box";
  return (
    <div className={table && formulas ? "my-2 rounded-lg border border-border px-2" : undefined}>
      {table && (
        <EditTable
          table={table}
          block={block}
          onChange={onChange}
          onColumns={(columns) => change({ table: { ...table, columns } })}
        />
      )}
      {formulas?.map((formula, f) => (
        <Formula
          key={f}
          parts={formula.parts.map((part, p) => ({
            main: part.changed,
            text: (
              <EditableText
                value={part.text}
                label="Часть схемы"
                onChange={(text) => {
                  const parts = replaced(formula.parts, p, { ...part, text });
                  change({ formulas: replaced(formulas, f, { ...formula, parts }) });
                }}
              />
            ),
          }))}
          result={
            formula.result !== undefined && (
              <EditableText
                value={formula.result}
                label="Что получится"
                onChange={(result) =>
                  change({ formulas: replaced(formulas, f, { ...formula, result }) })
                }
              />
            )
          }
        />
      ))}
      {fork && (
        <Fork
          fit={fit}
          question={
            <EditableText
              value={fork.question}
              label="Вопрос"
              onChange={(question) => change({ fork: { ...fork, question } })}
            />
          }
          branches={fork.branches.map((branch, b) => {
            const field = (key: keyof typeof branch, label: string) => (
              <EditableText
                value={branch[key]}
                label={label}
                onChange={(text) => {
                  const branches = replaced(fork.branches, b, { ...branch, [key]: text });
                  change({ fork: { ...fork, branches } });
                }}
              />
            );
            return {
              label: field("label", "Когда"),
              form: field("form", "Форма"),
              // A phrase of the rule changes in its own row.
              example: block.examples.some((e) => e.target === branch.example)
                ? undefined
                : field("example", "Пример"),
            };
          })}
        />
      )}
      {picture && (
        <Picture
          layout={retelling ? "stack" : "row"}
          marks={picture.map((mark, m) => {
            const field = (key: "form" | "caption", label: string) => (
              <EditableText
                value={mark[key]}
                label={label}
                onChange={(text) =>
                  change({ picture: replaced(picture, m, { ...mark, [key]: text }) })
                }
              />
            );
            return {
              ...mark,
              shown: { form: field("form", "Слово"), caption: field("caption", "Подпись") },
            };
          })}
        />
      )}
      {scale && (
        <Scale
          fit={fit}
          steps={scale.map((step, s) => {
            const field = (key: "form" | "caption", label: string) => (
              <EditableText
                value={step[key]}
                label={label}
                onChange={(text) => change({ scale: replaced(scale, s, { ...step, [key]: text }) })}
              />
            );
            return { form: field("form", "Форма"), caption: field("caption", "Подпись") };
          })}
        />
      )}
      {lines && lines.length > 0 && (
        <ul className="my-2 pl-4">
          {lines.map((line, l) => (
            <li key={l} className="mb-1">
              <EditableText
                className="grid"
                value={line}
                label="Строка"
                onChange={(text) => change({ lines: replaced(lines, l, text) })}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The examples of a rule: the phrase over its translation, and × at each. */
function EditExamples({ block, onChange }: { block: DigestBlock; onChange: OnBlock }) {
  // A table of examples holds them in its rows, and a table of forms shows none.
  const listed = takesExamples(block) && !exampleColumns(block.view);
  if (!listed) return null;
  return (
    <>
      <ul className="my-2 list-none p-0">
        {block.examples.map((example, i) => (
          <li key={i} className="group/row mb-1 flex items-start gap-1">
            <div className="min-w-0 flex-1">
              <EditableText
                className="grid font-semibold text-primary"
                value={example.target}
                label="Фраза"
                onChange={(target) => onChange(withExample(block, i, { target }))}
              />
              <EditableText
                className="grid text-muted-foreground"
                value={example.translation}
                label="Перевод"
                onChange={(translation) => onChange(withExample(block, i, { translation }))}
              />
            </div>
            <RemoveRow onClick={() => onChange(withoutExample(block, i))} />
          </li>
        ))}
      </ul>
      <AddLink label="Добавить пример" onClick={() => onChange(withNewExample(block))} />
    </>
  );
}

/**
 * One topic under correction: its explanation and then its view at the left and its examples at the
 * right, so it reads rule, table, examples. A retelling is one column, its explanation last.
 * `views` is that of the whole lesson: an older lesson has none and shows its plain table.
 */
export function EditTopic({
  block,
  views,
  retelling,
  onChange,
}: {
  block: DigestBlock;
  views: boolean;
  retelling: boolean;
  onChange: OnBlock;
}) {
  const view = (
    <>
      {block.view && <EditView block={block} retelling={retelling} onChange={onChange} />}
      {!views && block.table && (
        <EditTable
          table={block.table}
          block={block}
          onChange={onChange}
          onColumns={(columns) => onChange({ ...block, table: { ...block.table!, columns } })}
        />
      )}
      {exampleColumns(block.view) && (
        <AddLink label="Добавить пример" onClick={() => onChange(withNewExample(block))} />
      )}
    </>
  );
  const explanation = block.rules.map((rule, r) => (
    <Paragraph key={r} className="my-2">
      <EditableText
        className="grid"
        value={rule}
        label="Объяснение"
        onChange={(text) => onChange({ ...block, rules: replaced(block.rules, r, text) })}
      />
    </Paragraph>
  ));
  const examples = <EditExamples block={block} onChange={onChange} />;
  if (retelling)
    return (
      <SpreadFull className="max-w-3xl">
        {view}
        {examples}
        {explanation}
      </SpreadFull>
    );
  return (
    <SpreadRow
      left={
        <>
          {explanation}
          {view}
        </>
      }
      right={examples}
    />
  );
}

/** One column of the words of a lesson: each word beside its translation, and × at each. */
function WordRows({
  words,
  from,
  to,
  onChange,
}: {
  words: readonly DigestWord[];
  from: number;
  to: number;
  onChange: (words: DigestWord[]) => void;
}) {
  return (
    <ul className="my-2 list-none p-0">
      {words.slice(from, to).map((word, i) => {
        const at = from + i;
        const change = (part: Partial<DigestWord>) =>
          onChange(replaced(words, at, { ...word, ...part }));
        return (
          <li key={at} className="group/row mb-1 flex items-start gap-1">
            <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-2">
              <EditableText
                className="font-semibold text-primary"
                value={word.word}
                label="Слово"
                onChange={(text) => change({ word: text })}
              />
              <span aria-hidden="true">—</span>
              <EditableText
                value={word.translation}
                label="Перевод"
                onChange={(translation) => change({ translation })}
              />
              {word.note !== undefined && (
                <EditableText
                  className="text-muted-foreground"
                  value={word.note}
                  label="Пометка"
                  onChange={(note) => change({ note })}
                />
              )}
            </div>
            <RemoveRow onClick={() => onChange(words.filter((_, w) => w !== at))} />
          </li>
        );
      })}
    </ul>
  );
}

/** The words of a lesson under correction, in one list with no groups, and «Добавить слово». */
export function EditWords({
  words,
  heading,
  retelling,
  onChange,
}: {
  words: readonly DigestWord[];
  heading: React.ReactNode;
  retelling: boolean;
  onChange: (words: DigestWord[]) => void;
}) {
  const add = (
    <AddLink
      label="Добавить слово"
      onClick={() => onChange([...words, { word: "", translation: "" }])}
    />
  );
  if (retelling)
    return (
      <SpreadFull className="mt-6 max-w-3xl">
        {heading}
        <WordRows words={words} from={0} to={words.length} onChange={onChange} />
        {add}
      </SpreadFull>
    );
  const half = Math.ceil(words.length / 2);
  return (
    <section>
      <SpreadFull className="mt-6">{heading}</SpreadFull>
      <SpreadRow
        className="gap-y-0"
        left={<WordRows words={words} from={0} to={half} onChange={onChange} />}
        right={
          <>
            <WordRows words={words} from={half} to={words.length} onChange={onChange} />
            {add}
          </>
        }
      />
    </section>
  );
}
