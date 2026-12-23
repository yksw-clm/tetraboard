import { provideStoneLook, stoneLook, type StoneFamily } from "@tetraboard/stone-ui/look";
import { useCurrentAppearance } from "#lib/appearance/current.svelte.ts";

export function provideStoneLookFor(family: StoneFamily): void {
  const current = useCurrentAppearance();
  provideStoneLook(() => stoneLook(family, current?.().appearance[family]));
}
