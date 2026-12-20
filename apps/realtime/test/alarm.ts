import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";

export function readAlarm(stub: DurableObjectStub): Promise<number | null> {
  return runInDurableObject(stub, (_, { storage }) => storage.getAlarm());
}

export async function runAlarmLikeProduction(stub: DurableObjectStub): Promise<boolean> {
  const before = await readAlarm(stub);
  if (before === null) return false;

  await runDurableObjectAlarm(stub);
  // 本番の workerd (actor-sqlite) は同じ時刻の setAlarm を無視し、次の Alarm は鳴らない。
  // runDurableObjectAlarm は先に Alarm を消すため、この挙動をここで再現する。
  await runInDurableObject(stub, async (_, { storage }) => {
    if ((await storage.getAlarm()) === before) await storage.deleteAlarm();
  });
  return true;
}
