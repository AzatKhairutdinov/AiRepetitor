/** The reasons that the screens of the cabinet say; a reason of the server is shown as sent. */
const OFFLINE = "Нет связи с сервером. Проверьте интернет.";

/** Why a read failed: what the server says, or that it did not answer. Nothing while it loads. */
export function readFailure(
  res: { status: number; data: unknown } | undefined,
  isError: boolean,
): string | undefined {
  if (res && res.status >= 300) return (res.data as { message: string }).message;
  return isError && !res ? OFFLINE : undefined;
}

/** Sends a change of the cabinet. Gives why it did not go through, or nothing. */
export async function sendFailure(
  request: () => Promise<{ status: number; data: unknown }>,
): Promise<string | undefined> {
  try {
    const res = await request();
    return res.status < 300 ? undefined : (res.data as { message: string }).message;
  } catch {
    return OFFLINE;
  }
}
