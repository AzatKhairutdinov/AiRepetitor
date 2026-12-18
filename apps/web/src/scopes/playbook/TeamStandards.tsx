import {
  getTeamGetStandardsQueryKey,
  useListLanguages,
  useTeamGetStandards,
  useTeamSaveStandards,
} from "@airepetitor/contract/react-query";
import { estimateTokens } from "@airepetitor/formats";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import type {
  Language,
  Standards,
  StandardsAgent,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Banner } from "@/components/kit/banner.tsx";
import { DetailPage } from "@/components/kit/detail-page.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Section } from "@/components/kit/section.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Text } from "@/components/ui/text.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import {
  AGENTS,
  type Draft,
  type DraftBlock,
  addLearnedPack,
  addReplyPack,
  blocksOf,
  languagesWithoutPack,
  learnedTokens,
  replyPackProblem,
  setBlockOn,
  setBlockText,
  setLearnedPackText,
  setReplyPackText,
  toDraft,
  toRequest,
  totalTokens,
} from "./draft.ts";
import { REASONS, type SaveOutcome, outcomeOf } from "./reasons.ts";
import { SaveBanner } from "./SaveBanner.tsx";

/** The switch «включён» of a block for one agent. */
function BlockSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <Button
      type="button"
      role="switch"
      aria-checked={on}
      size="sm"
      variant={on ? "default" : "outline"}
      onClick={() => onChange(!on)}
    >
      {on ? "включён" : "выключен"}
    </Button>
  );
}

function AgentBlock({
  agent,
  block,
  shared,
  onText,
  onOn,
}: {
  agent: StandardsAgent;
  block: DraftBlock;
  shared: boolean;
  onText: (text: string) => void;
  onOn: (on: boolean) => void;
}) {
  const id = `block-${agent}-${block.id}`;
  const on = block.agents.includes(agent);
  return (
    <Field>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FieldLabel htmlFor={id}>{block.name}</FieldLabel>
        <BlockSwitch on={on} onChange={onOn} />
      </div>
      <Textarea id={id} rows={8} value={block.text} onChange={(e) => onText(e.target.value)} />
      <FieldDescription>
        {on ? `≈${estimateTokens(block.text)} токенов` : "Не входит в вызов"}
        {shared && " · Общий блок: правка видна и у другого агента."}
      </FieldDescription>
    </Field>
  );
}

function AgentSection({
  agent,
  name,
  draft,
  onChange,
}: {
  agent: StandardsAgent;
  name: string;
  draft: Draft;
  onChange: (draft: Draft) => void;
}) {
  const extra = learnedTokens(draft, agent);
  return (
    <Section
      title={name}
      description={
        <>
          Итого на один вызов: ≈{totalTokens(draft, agent)} токенов
          {extra > 0 && <> · Профиль с изучаемым языком добавляет до ≈{extra}</>}
        </>
      }
    >
      {blocksOf(draft, agent).map((block) => (
        <AgentBlock
          key={block.id}
          agent={agent}
          block={block}
          shared={AGENTS.filter((a) => blocksOf(draft, a.id).includes(block)).length > 1}
          onText={(text) => onChange(setBlockText(draft, block.id, text))}
          onOn={(on) => onChange(setBlockOn(draft, block.id, agent, on))}
        />
      ))}
    </Section>
  );
}

function PackField({
  id,
  label,
  text,
  onText,
}: {
  id: string;
  label: string;
  text: string;
  onText: (text: string) => void;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea id={id} rows={8} value={text} onChange={(e) => onText(e.target.value)} />
      <FieldDescription>≈{estimateTokens(text)} токенов</FieldDescription>
    </Field>
  );
}

function AddReplyPack({ draft, onChange }: { draft: Draft; onChange: (draft: Draft) => void }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [promptName, setPromptName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  function add() {
    const input = { code: code.trim(), name, promptName };
    const found = replyPackProblem(draft, input);
    setProblem(found);
    if (found !== null) return;
    onChange(addReplyPack(draft, input));
    setCode("");
    setName("");
    setPromptName("");
  }

  return (
    <div className="flex flex-col gap-3">
      <Field>
        <FieldLabel htmlFor="reply-code">Код языка ответа</FieldLabel>
        <Input id="reply-code" value={code} onChange={(e) => setCode(e.target.value)} />
      </Field>
      <Field>
        <FieldLabel htmlFor="reply-name">Название</FieldLabel>
        <Input id="reply-name" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field>
        <FieldLabel htmlFor="reply-prompt-name">Английское название</FieldLabel>
        <Input
          id="reply-prompt-name"
          value={promptName}
          onChange={(e) => setPromptName(e.target.value)}
        />
        <FieldDescription>Оно встаёт в блок «База» вместо {"{reply_language}"}.</FieldDescription>
      </Field>
      {problem && <FieldError>{problem}</FieldError>}
      <div>
        <Button type="button" variant="outline" onClick={add}>
          Добавить пакет
        </Button>
      </div>
    </div>
  );
}

function AddLearnedPack({
  draft,
  languages,
  onChange,
}: {
  draft: Draft;
  languages: readonly Language[] | undefined;
  onChange: (draft: Draft) => void;
}) {
  const [code, setCode] = useState("");
  if (!languages) return <FieldError>{REASONS.languages}</FieldError>;
  const free = languagesWithoutPack(draft, languages);
  const picked = free.find((l) => l.code === code);

  return (
    <div className="flex flex-col gap-3">
      <Field>
        <FieldLabel htmlFor="learned-language">Язык профиля без пакета</FieldLabel>
        <Select value={picked ? code : ""} onValueChange={setCode}>
          <SelectTrigger id="learned-language">
            <SelectValue placeholder={free.length ? "Выберите язык" : "У всех языков есть пакет"} />
          </SelectTrigger>
          <SelectContent>
            {free.map((l) => (
              <SelectItem key={l.code} value={l.code}>
                {l.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <div>
        <Button
          type="button"
          variant="outline"
          disabled={!picked}
          onClick={() => {
            if (!picked) return;
            onChange(addLearnedPack(draft, picked));
            setCode("");
          }}
        >
          Добавить пакет
        </Button>
      </div>
    </div>
  );
}

/** The editor itself; it starts from the revision it is given and keeps the Team's text until a save goes through. */
function StandardsEditor({
  standards,
  languages,
}: {
  standards: Standards;
  languages: readonly Language[] | undefined;
}) {
  const queryClient = useQueryClient();
  const save = useTeamSaveStandards();
  const [current, setCurrent] = useState(standards);
  const [draft, setDraft] = useState(() => toDraft(standards));
  const [outcome, setOutcome] = useState<SaveOutcome | null>(null);

  async function submit() {
    setOutcome(null);
    try {
      const answer = await save.mutateAsync({ data: toRequest(draft, current.revision) });
      const result = outcomeOf(answer);
      if (result.kind === "saved") {
        queryClient.setQueryData(getTeamGetStandardsQueryKey(), answer);
        setCurrent(result.standards);
        setDraft(toDraft(result.standards));
      }
      setOutcome(result);
    } catch {
      setOutcome({ kind: "failed", reason: REASONS.failed });
    }
  }

  return (
    <DetailPage
      title="Стандарты текста"
      description={
        <>
          Ревизия {current.revision} · Редакция {current.edition.slice(0, 8)} ·{" "}
          <Link to="/team/settings">Настройки</Link>
        </>
      }
      actions={
        <Button type="button" disabled={save.isPending} onClick={() => void submit()}>
          Сохранить
        </Button>
      }
    >
      <SaveBanner
        outcome={outcome}
        revision={current.revision}
        onRetry={() => void submit()}
        onReload={() => window.location.reload()}
      />
      {AGENTS.map((agent) => (
        <AgentSection
          key={agent.id}
          agent={agent.id}
          name={agent.name}
          draft={draft}
          onChange={setDraft}
        />
      ))}
      <Section
        title="Языковые пакеты"
        description="Пакет языка ответа и пакеты изучаемых языков. Пакет нельзя удалить: старая Редакция может на него ссылаться."
      >
        <Text as="h3" variant="subheading">
          Язык ответа
        </Text>
        {draft.replyPacks.map((pack) => (
          <PackField
            key={pack.code}
            id={`reply-pack-${pack.code}`}
            label={`${pack.name} (${pack.code}, ${pack.promptName})`}
            text={pack.text}
            onText={(text) => setDraft(setReplyPackText(draft, pack.code, text))}
          />
        ))}
        <AddReplyPack draft={draft} onChange={setDraft} />
        <Text as="h3" variant="subheading">
          Изучаемые языки
        </Text>
        {draft.learnedPacks.map((pack) => (
          <PackField
            key={pack.code}
            id={`learned-pack-${pack.code}`}
            label={`${pack.name} (${pack.code})`}
            text={pack.text}
            onText={(text) => setDraft(setLearnedPackText(draft, pack.code, text))}
          />
        ))}
        <AddLearnedPack draft={draft} languages={languages} onChange={setDraft} />
      </Section>
      <Section
        title="Стоп-слова"
        description="Слова и фразы, которых не должно быть в тексте Репетитора."
      >
        <Field>
          <FieldLabel htmlFor="stop-words">Стоп-слова</FieldLabel>
          <Textarea
            id="stop-words"
            rows={8}
            value={draft.stopWords}
            onChange={(e) => setDraft({ ...draft, stopWords: e.target.value })}
          />
          <FieldDescription>
            Одно слово или фраза в строке. Эти слова не попадают в промпт: код проверяет по ним
            готовый текст.
          </FieldDescription>
        </Field>
      </Section>
    </DetailPage>
  );
}

/** Team page: the text standards, the language packs and the stop words the Team changes without a release. */
export function TeamStandards() {
  const standards = useTeamGetStandards();
  const languages = useListLanguages();
  const res = standards.data;

  // A Learner gets 403 from the API, so the page stays closed to them.
  if (res && res.status !== 200)
    return (
      <main>
        <EmptyState title="Страница только для команды." action={<Link to="/">На главную</Link>} />
      </main>
    );
  if (standards.isError)
    return (
      <main>
        <Banner tone="error">{REASONS.load}</Banner>
      </main>
    );
  if (!res || (!languages.data && !languages.isError))
    return (
      <main>
        <Loading />
      </main>
    );

  const items = languages.data?.status === 200 ? languages.data.data.items : undefined;
  return <StandardsEditor standards={res.data} languages={items} />;
}
