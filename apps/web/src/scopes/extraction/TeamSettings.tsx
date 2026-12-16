import {
  getTeamSettingsGetAsrProviderQueryKey,
  useTeamSettingsGetAsrProvider,
  useTeamSettingsSetAsrProvider,
} from "@airepetitor/contract/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { AsrProvider } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Banner } from "@/components/kit/banner.tsx";
import { DetailPage } from "@/components/kit/detail-page.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Section } from "@/components/kit/section.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";

const PROVIDERS: Record<AsrProvider, string> = {
  tinyasr: "TinyASR",
  whisper: "Whisper",
};

/** Team page: the settings the Team changes without a release. */
export function TeamSettings() {
  const queryClient = useQueryClient();
  const { data: res, isError } = useTeamSettingsGetAsrProvider();
  const setProvider = useTeamSettingsSetAsrProvider();
  const [saved, setSaved] = useState<AsrProvider | null>(null);
  const [failed, setFailed] = useState<AsrProvider | null>(null);

  async function choose(next: AsrProvider) {
    setSaved(null);
    setFailed(null);
    try {
      const answer = await setProvider.mutateAsync({ data: { provider: next } });
      if (answer.status !== 200) throw new Error(String(answer.status));
      queryClient.setQueryData(getTeamSettingsGetAsrProviderQueryKey(), answer);
      setSaved(answer.data.provider);
    } catch {
      setFailed(next);
    }
  }

  if (isError || (res && res.status !== 200))
    return (
      <main>
        <EmptyState title="Страница только для команды." action={<Link to="/">На главную</Link>} />
      </main>
    );
  if (!res)
    return (
      <main>
        <Loading />
      </main>
    );

  const provider = res.data.provider;

  return (
    <DetailPage
      title="Настройки"
      description={
        <>
          <Link to="/team/costs">Цена обработки</Link> ·{" "}
          <Link to="/team/flows">Схемы процессов</Link>
        </>
      }
    >
      <Section title="Расшифровка речи" description="Через кого идут новые записи.">
        <Field>
          <FieldLabel htmlFor="asr-provider">Провайдер расшифровки речи</FieldLabel>
          <Select
            value={provider}
            disabled={setProvider.isPending}
            onValueChange={(value) => void choose(value as AsrProvider)}
          >
            <SelectTrigger id="asr-provider">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.values(AsrProvider).map((key) => (
                <SelectItem key={key} value={key}>
                  {PROVIDERS[key]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription>
            Выбор действует на записи, которые загрузят после него.
          </FieldDescription>
        </Field>
        {saved && (
          <Banner role="status">Сохранено. Новые записи пойдут через {PROVIDERS[saved]}.</Banner>
        )}
        {failed && (
          <Banner tone="error">
            Не удалось сохранить выбор. Провайдер остался прежним.
            <div className="mt-2">
              <Button size="sm" onClick={() => void choose(failed)}>
                Повторить
              </Button>
            </div>
          </Banner>
        )}
      </Section>
    </DetailPage>
  );
}
