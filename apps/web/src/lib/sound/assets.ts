import join from "./assets/join.mp3?url&no-inline";
import cpu from "./assets/bot.mp3?url&no-inline";
import move from "./assets/put.mp3?url&no-inline";
import start from "./assets/start.mp3?url&no-inline";
import end from "./assets/end.mp3?url&no-inline";
import clock from "./assets/clock.mp3?url&no-inline";

export const soundUrls = { join, cpu, move, start, end, clock };
export type SoundName = keyof typeof soundUrls;
