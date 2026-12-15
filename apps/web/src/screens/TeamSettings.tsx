import {
  teamSettingsGetAsrProvider,
  teamSettingsSetAsrProvider,
} from "@airepetitor/contract/client";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { AsrProvider } from "../../../../libs/contract/src/client/api.schemas.ts";

const PROVIDERS: Record<AsrProvider, string> = {
  tinyasr: "TinyASR",
  whisper: "Whisper",
};

/** Team page: the settings the Team changes without a release. */
export function TeamSettings() {
  const [provider, setProvider] = useState<AsrProvider | null>(null);
  const [denied, setDenied] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    teamSettingsGetAsrProvider()
      .then((res) => (res.status === 200 ? setProvider(res.data.provider) : setDenied(true)))
      .catch(() => setDenied(true));
  }, []);

  async function choose(next: AsrProvider) {
    setSaved(false);
    setError(null);
    try {
      const res = await teamSettingsSetAsrProvider({ provider: next });
      if (res.status !== 200) throw new Error(String(res.status));
      setProvider(res.data.provider);
      setSaved(true);
    } catch {
      setError("Не удалось сохранить. Попробуйте ещё раз.");
    }
  }

  if (denied)
    return (
      <main>
        Страница только для команды. <Link to="/">На главную</Link>
      </main>
    );
  if (!provider) return <main>Загрузка…</main>;

  return (
    <main>
      <h1>Настройки</h1>
      <label>
        Провайдер расшифровки речи{" "}
        <select value={provider} onChange={(e) => choose(e.target.value as AsrProvider)}>
          {(Object.keys(PROVIDERS) as AsrProvider[]).map((key) => (
            <option key={key} value={key}>
              {PROVIDERS[key]}
            </option>
          ))}
        </select>
      </label>
      {saved && <p role="status">Сохранено. Новые записи пойдут через {PROVIDERS[provider]}.</p>}
      {error && <p role="alert">{error}</p>}
      <p>
        <Link to="/team/costs">Цена обработки</Link> · <Link to="/team/flows">Схемы процессов</Link>
      </p>
    </main>
  );
}
