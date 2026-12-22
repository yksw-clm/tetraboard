import { DurableObject } from "cloudflare:workers";

export const START_SWITCH_NAME = "global";
export const START_SWITCH_PAUSE_MS = 12 * 60 * 60 * 1000;

interface StartSwitchState {
  readonly pausedUntil: number | null;
}

export class StartSwitch extends DurableObject {
  read(): StartSwitchState {
    const until = this.ctx.storage.kv.get<number>("pausedUntil");
    return { pausedUntil: until !== undefined && until > Date.now() ? until : null };
  }

  pause(untilMs: number): StartSwitchState {
    this.ctx.storage.kv.put("pausedUntil", untilMs);
    return this.read();
  }

  resume(): StartSwitchState {
    this.ctx.storage.kv.delete("pausedUntil");
    return this.read();
  }
}
