import { useGetVerbCredits } from "@airepetitor/contract/react-query";
import { Banner } from "@/components/kit/banner.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";

/**
 * The credits and the licences of the sources of the verb forms (ADR 0046) of a language. The window
 * «Спряжение» links here.
 */
export function VerbCredits({ language = "es" }: { language?: "es" | "sr" }) {
  const { data: res, isError, refetch } = useGetVerbCredits(language);
  const failed = (isError && !res) || (res !== undefined && res.status !== 200);
  return (
    <main className="flex w-full min-w-0 flex-col items-start gap-3">
      <Text as="h1" variant="title">
        Источники форм глаголов
      </Text>
      {failed ? (
        <>
          <Banner tone="error">
            {res?.status === 404 ? res.data.message : "Не удалось открыть лицензии."}
          </Banner>
          <Button type="button" onClick={() => void refetch()}>
            Повторить
          </Button>
        </>
      ) : res?.status === 200 ? (
        <Text variant="small" className="max-w-full whitespace-pre-wrap wrap-break-word">
          {res.data.text}
        </Text>
      ) : (
        <Loading />
      )}
    </main>
  );
}
