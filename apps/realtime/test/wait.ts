/**
 * check が通るまで待つ。vi.waitFor と expect.poll は、偽の時計を使っていると確かめるたびに
 * Date を進める。待つ間に記録される時刻を比べるときは、時計を止めたまま待つこちらを使う。
 */
export async function waitWithFrozenDate(
  check: () => unknown,
  { timeout = 1000, interval = 5 } = {},
): Promise<void> {
  for (let waited = 0; ; waited += interval) {
    try {
      await check();
      return;
    } catch (error) {
      if (waited >= timeout) throw error;
    }
    await scheduler.wait(interval);
  }
}
