const ATTEMPTS = 3;
const DELAY_MS = 500;

/** One read of the app. A lost network, a 429 and a 5xx are tried again. */
export async function read<R extends { status: number }>(request: () => Promise<R>): Promise<R> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await request();
      if (attempt === ATTEMPTS || (res.status !== 429 && res.status < 500)) return res;
    } catch (error) {
      if (attempt === ATTEMPTS) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, DELAY_MS * attempt));
  }
}
