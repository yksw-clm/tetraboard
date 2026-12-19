import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { Component, Snippet } from "svelte";
import type { CpuOption, DisplayClock } from "./presentation";

export type SeatNote =
  | { kind: "out"; label: string; message: string }
  | { kind: "info"; label: string };

export type GameView = {
  seatCount: number;
  header: {
    title: string;
    subtitle: string;
    chips: readonly string[];
    icon?: readonly [string, string, string];
  };
  waiting: { subtitle: string; note: string; ready: string; startingTime: number };
  seats: {
    /** 場所（0 が手前）ごとの席。 */
    order: readonly number[];
    badge?: Snippet<[seat: number]>;
    resultBadge?: Snippet<[seat: number]>;
    notes: readonly (SeatNote | undefined)[];
    clock?: DisplayClock;
  };
  board: {
    render?: Snippet;
    panel?: Snippet<[position: number]>;
    layoutClass?: string;
    overlay?: Snippet;
  };
  play: { allowResign: boolean; detail?: string };
  cpuOptions: readonly CpuOption[];
  result?: {
    reason: (seatName: (seat: number) => string | undefined) => string;
    notes: ReadonlyMap<number, string>;
    stats?: ReadonlyMap<number, string>;
    teams?: ReadonlyMap<number, { label: string; stat?: string }>;
    draw: boolean;
  };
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
  shape: {
    title: string;
    seatCount: number;
    panel: boolean;
    layoutClass?: string;
    icon?: readonly [string, string, string];
  };
  preload: readonly string[];
  component: Component<GameViewProps>;
};
