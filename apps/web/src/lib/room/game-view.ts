import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { Component, Snippet } from "svelte";
import type { CpuOption, DisplayClock } from "./presentation";

export type GameView = {
  title: string;
  subtitle: string;
  headerChips: readonly string[];
  eliminations: readonly ({ label: string; message: string } | undefined)[];
  waitingSubtitle: string;
  waitingNote: string;
  startingTime: number;
  directions: readonly (string | undefined)[];
  seatOrder: readonly number[];
  clock?: DisplayClock;
  cpuOptions: readonly CpuOption[];
  board?: Snippet;
  stand?: Snippet<[number, boolean]>;
  result?: {
    reason: (seatName: (seat: number) => string | undefined) => string;
    outcomes: ReadonlyMap<number, string>;
    draw: boolean;
  };
  allowResign: boolean;
  detail?: string;
  waitingReady: string;
  seatCount: number;
  layoutClass?: string;
  iconColors?: readonly [string, string, string];
  overlay?: Snippet;
};

export type GameViewProps = {
  snapshot: RoomSnapshot;
  ready: boolean;
  serverTime: number;
  selectionEpoch: number;
  act: (action: unknown) => void;
  children: Snippet<[GameView]>;
};

export type GameEntry = {
  title: string;
  preload: readonly string[];
  component: Component<GameViewProps>;
};
