import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";

export function readAlarm(stub: DurableObjectStub): Promise<number | null> {
  return runInDurableObject(stub, (_, { storage }) => storage.getAlarm());
}

export async function runAlarmLikeProduction(stub: DurableObjectStub): Promise<boolean> {
  const before = await readAlarm(stub);
  if (before === null) return false;

  const due = before <= Date.now();
  await runDurableObjectAlarm(stub);
  // 本番の workerd (actor-sqlite) は同じ時刻の setAlarm を無視し、次の Alarm は鳴らない。
  // runDurableObjectAlarm は先に Alarm を消すため、この挙動をここで再現する。
  // 時刻より前に鳴らしたとき（本番では起きない）は、同じ時刻を入れ直せば残る扱いにする。
  if (!due) return true;
  await runInDurableObject(stub, async (_, { storage }) => {
    if ((await storage.getAlarm()) === before) await storage.deleteAlarm();
  });
  return true;
}
