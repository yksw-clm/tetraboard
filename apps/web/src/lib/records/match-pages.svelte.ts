import { replaceState } from "$app/navigation";
import { page } from "$app/state";
import type { MatchFilter } from "./match-kind.ts";

type MatchPage<T> = { matches: T[]; before: string | null };

function matchParams({ kind, game }: MatchFilter, before?: string) {
  const params = new URLSearchParams();
  if (kind) params.set("kind", kind);
  if (game) params.set("game", game);
  if (before) params.set("before", before);
  return params;
}

/** 初回のサーバーデータを起点に、現在の条件の応答だけを一覧に反映する。 */
export function matchPages<T>(
  initial: () => MatchPage<T>,
  initialFilter: () => MatchFilter,
  endpoint: () => string,
) {
  let view = $state.raw<{
    initial: MatchPage<T>;
    pages: MatchPage<T>[];
    filter: MatchFilter;
  }>();
  let request = $state.raw<{
    initial: MatchPage<T>;
    before?: string;
    busy: boolean;
  }>();
  const current = $derived(view?.initial === initial() ? view : undefined);
  const pending = $derived(request?.initial === initial() ? request : undefined);
  const pages = $derived(current?.pages ?? [initial()]);
  const filter = $derived(current?.filter ?? initialFilter());
  const before = $derived(pages.at(-1)?.before ?? null);
  const matches = $derived(pages.flatMap((chunk) => chunk.matches));

  async function load(cursor?: string) {
    const source = initial();
    const active = { initial: source, busy: true, ...(cursor && { before: cursor }) };
    request = active;
    const query = matchParams(filter, cursor).toString();
    try {
      const response = await fetch(endpoint() + (query ? `?${query}` : ""));
      if (!response.ok) throw new Error("対局を読み込めませんでした。");
      const result: MatchPage<T> = await response.json();
      if (request !== active || source !== initial()) return;
      view = { initial: source, filter, pages: cursor ? [...pages, result] : [result] };
      request = undefined;
    } catch {
      if (request === active && source === initial()) request = { ...active, busy: false };
    }
  }

  function select(next: MatchFilter) {
    if (next.kind === filter.kind && next.game === filter.game) return;
    view = { initial: initial(), filter: next, pages };
    const url = new URL((page.shallow?.url ?? page.url).href);
    const params = matchParams(next);
    for (const key of ["kind", "game"]) {
      const value = params.get(key);
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    void replaceState(url, page.state);
    void load();
  }

  return {
    get matches() {
      return pending?.busy === false && !pending.before ? [] : matches;
    },
    get filter() {
      return filter;
    },
    get before() {
      return before;
    },
    get busy() {
      return pending?.busy ?? false;
    },
    get failed() {
      return pending?.busy === false;
    },
    select,
    more() {
      if (!pending && before) void load(before);
    },
    retry() {
      if (pending?.busy === false) void load(pending.before);
    },
  };
}
