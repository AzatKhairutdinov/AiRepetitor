import { useProfilesGetDictionaryWordForms } from "@airepetitor/contract/react-query";
import { Link } from "react-router";
import { Banner } from "@/components/kit/banner.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardDescription, CardHeader } from "@/components/ui/card.tsx";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Table, TableBody, TableCell, TableHead, TableRow } from "@/components/ui/table.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import type {
  DictionaryWordForms,
  VerbShownForm,
  VerbTense,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import type { Entry } from "./dictionary.ts";

/** The window «Спряжение»: the forms of one verb, by groups of tenses. */
export function ConjugationDialog({
  profileId,
  word,
  opener,
  onClose,
}: {
  profileId: string;
  word: Entry;
  /** The button that opened the window and gets the focus back. */
  opener: HTMLElement;
  onClose: () => void;
}) {
  const { data: res, isError, refetch } = useProfilesGetDictionaryWordForms(profileId, word.id);
  const forms = res?.status === 200 ? res.data : undefined;
  const failed = (isError && !res) || (res !== undefined && res.status !== 200);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        variant="window"
        closeLabel="Закрыть"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          opener.focus({ preventScroll: true });
        }}
      >
        <DialogHeader className="border-b border-ivory-line py-4 pr-14 pl-4 md:pl-8">
          <DialogTitle size="large" className="wrap-break-word">
            {forms?.verb ?? word.word}
          </DialogTitle>
          <DialogDescription>{forms?.translation ?? word.translation}</DialogDescription>
          {forms && (
            <Text variant="small">
              {forms.gerund && (
                <>
                  Gerundio: <Form of={forms.gerund} />
                </>
              )}
              {forms.gerund && forms.participle && " · "}
              {forms.participle && (
                <>
                  Participio: <Form of={forms.participle} />
                </>
              )}
            </Text>
          )}
        </DialogHeader>
        <DialogBody>
          {failed ? (
            <div className="flex flex-col items-start gap-3">
              <Banner tone="error">
                {res?.status === 404 ? res.data.message : "Не удалось загрузить формы глагола."}
              </Banner>
              <Button type="button" onClick={() => void refetch()}>
                Повторить
              </Button>
            </div>
          ) : forms ? (
            <Forms forms={forms} />
          ) : (
            <Loading />
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** A form, in red when it does not follow the rule. */
function Form({ of }: { of: VerbShownForm }) {
  return <span className={cn("font-bold", of.irregular && "text-changed")}>{of.form}</span>;
}

/** The cards of the tenses in their groups, and at the bottom the sources of the forms. */
function Forms({ forms }: { forms: DictionaryWordForms }) {
  const red = [
    forms.gerund,
    forms.participle,
    ...forms.groups.flatMap((group) => group.tenses.flatMap((tense) => tense.forms)),
  ].some((form) => form?.irregular);
  return (
    <div className="flex flex-col gap-5">
      {red && (
        <Text variant="small">
          <span className="font-bold text-changed">Красным</span> отмечено то, что не по правилу.
        </Text>
      )}
      {forms.groups.map((group) => (
        <section key={group.title}>
          <Text as="h3" variant="muted" className="mb-2 font-semibold">
            {group.title}
          </Text>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {group.tenses.map((tense) => (
              <TenseCard key={tense.name} tense={tense} />
            ))}
          </div>
        </section>
      ))}
      <footer className="flex flex-col items-start gap-1">
        {forms.credits.map((credit) => (
          <Text key={credit} variant="caption" className="wrap-break-word">
            {credit}
          </Text>
        ))}
        {/* A new tab, so that the window and the place in «Словарь» stay. */}
        <Button asChild variant="link" size="inline" className="-ml-2.5">
          <Link to="credits" target="_blank">
            Все источники и лицензии
          </Link>
        </Button>
      </footer>
    </div>
  );
}

function TenseCard({ tense }: { tense: VerbTense }) {
  return (
    <Card className="min-w-0 gap-2">
      <CardHeader>
        <Text as="h4" variant="subheading">
          {tense.name}
        </Text>
        <CardDescription>{tense.use}</CardDescription>
      </CardHeader>
      <Table>
        <TableBody>
          {tense.forms.map((form) => (
            <TableRow key={form.person}>
              <TableHead scope="row" variant="row">
                {form.person}
              </TableHead>
              <TableCell className="wrap-break-word">
                <Form of={form} />
                {form.note && ` (${form.note})`}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
