<script lang="ts">
  import { ACCOUNT_CHANGED, useShownAccount } from "#lib/shown-account.ts";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { graphemeLength, textLooksLikeUrl } from "@tetraboard/realtime-api";
  import ChoiceChip from "@tetraboard/ui/ChoiceChip";
  import Composer from "#lib/board/Composer.svelte";
  import PostingNotice from "#lib/board/PostingNotice.svelte";
  import { boardError, needsBoardLogin } from "#lib/board/errors.ts";
  import { BOARD_BODY_MAX, BOARD_TITLE_MAX } from "#lib/board/text.ts";
  import type { BoardPosting } from "#lib/board/types.ts";
  import { boardRequest, writeBoard, type BoardRequest } from "#lib/board/write.ts";
  import { lobbyGames } from "#lib/lobby/catalog.ts";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import { useSuspensionNotice } from "#lib/suspension/context.ts";
  import { onDestroy, untrack } from "svelte";
  import type { PageProps } from "./$types";

  const shownAccount = useShownAccount();
  let { data }: PageProps = $props();
  const suspensionNotice = useSuspensionNotice();
  const suspensionTitle = "いまは掲示板に書けません";
  let game = $state<string | null>(untrack(() => data.game));
  let title = $state("");
  let body = $state("");
  let busy = $state(false);
  let titleError = $state("");
  let error = $state("");
  let login = $state<BoardPosting>();
  let request: BoardRequest | undefined;
  let active = true;
  onDestroy(() => {
    active = false;
  });
  const posting = $derived(login ?? data.posting);
  const count = $derived(graphemeLength(title));

  $effect(() => selectGame(data.game));

  function selectGame(value: string | null) {
    if (untrack(() => game) !== value) request = undefined;
    game = value;
  }

  function editTitle(value: string) {
    const next = value.replace(/[\r\n\u2028\u2029]+/g, " ");
    if (title !== next) request = undefined;
    title = next;
    titleError = "";
  }

  function editBody(value: string) {
    if (body !== value) request = undefined;
    body = value;
    error = "";
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const bodyCount = graphemeLength(body);
    if (
      posting !== "open" ||
      busy ||
      !count ||
      count > BOARD_TITLE_MAX ||
      !bodyCount ||
      bodyCount > BOARD_BODY_MAX
    )
      return;
    const headers = shownAccount.headers();
    busy = true;
    titleError = "";
    error = "";
    try {
      if ((await suspensionNotice?.block(suspensionTitle)) || !active) return;
      request = boardRequest(request, [title, body, game ?? ""]);
      const response = await writeBoard(
        "/api/board/topics",
        {
          requestId: request.requestId,
          kind: "free",
          gameId: game ?? undefined,
          title,
          body,
        },
        headers,
      );
      if (!active) return;
      if (response.ok) {
        await goto(`/board/${response.result.number}`);
        return;
      }
      const { code, status, retryAfter } = response;
      if (status === 409 && code === ACCOUNT_CHANGED) error = await shownAccount.changed();
      else if (needsBoardLogin(code)) login = code;
      else if (code === "invalid_title") {
        titleError = textLooksLikeUrl(title)
          ? boardError("url_not_allowed", null, "title")
          : boardError(code);
      } else {
        if (status === 403 && code === "account_suspended")
          suspensionNotice?.rejected(suspensionTitle);
        error = boardError(code, retryAfter);
      }
    } catch {
      error = boardError();
    } finally {
      busy = false;
    }
  }
</script>

<PageMeta title="話題を作る | 掲示板 | TetraBoard" noindex />

<main class="board board-stack">
  <a class="board-link" href="/board">‹ 掲示板</a>
  <h1 class="board-heading">話題を作る</h1>
  {#if posting !== "open"}
    <PostingNotice {posting} creating next={page.url.pathname + page.url.search} />
    {#if error}<p class="board-field-error" role="alert">{error}</p>{/if}
  {:else}
    <p class="board-muted">大会の話題は大会ごとに自動でできます。</p>
    <form class="board-panel" onsubmit={submit}>
      <fieldset disabled={busy}>
        <legend>ゲーム</legend>
        <div class="chips">
          <ChoiceChip pressed={game === null} check onclick={() => selectGame(null)}>
            決めない
          </ChoiceChip>
          {#each lobbyGames as option (option.id)}
            <ChoiceChip pressed={game === option.id} check onclick={() => selectGame(option.id)}>
              {option.name}
            </ChoiceChip>
          {/each}
        </div>
      </fieldset>
      <div class="field">
        <div class="field-heading">
          <label for="board-title">題</label>
          <span
            id="board-title-count"
            class="board-counter"
            class:invalid={count > BOARD_TITLE_MAX}
          >
            {count} / {BOARD_TITLE_MAX}
          </span>
        </div>
        <textarea
          id="board-title"
          rows={2}
          class="board-field"
          bind:value={() => title, editTitle}
          readonly={busy}
          onkeydown={(event) => {
            if (event.key === "Enter" && !event.isComposing) event.preventDefault();
          }}
          aria-invalid={!!titleError || count > BOARD_TITLE_MAX}
          aria-describedby={titleError
            ? "board-title-count board-title-error"
            : "board-title-count"}></textarea>
        {#if titleError}
          <p id="board-title-error" class="board-field-error" role="alert">{titleError}</p>
        {/if}
      </div>
      <Composer
        creating
        value={body}
        onedit={editBody}
        {busy}
        disabled={!count || count > BOARD_TITLE_MAX}
        {error}
      />
    </form>
  {/if}
</main>

<style>
  form {
    display: grid;
    gap: var(--s4);
    padding: var(--s4);
  }
  .field {
    display: grid;
    gap: var(--s2);
  }
  .field-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2);
  }
  #board-title {
    min-height: var(--board-touch);
    height: calc(2lh + 2 * (var(--s2) + var(--bw)));
    line-height: 1.5;
  }
  @media (max-width: 480px) {
    #board-title {
      height: calc(3lh + 2 * (var(--s2) + var(--bw)));
    }
  }
  .board-field-error {
    font-size: var(--fs-note);
  }
  fieldset {
    padding: 0;
    border: 0;
    margin: 0;
    min-inline-size: 0;
  }
  legend {
    margin-bottom: var(--s2);
    padding: 0;
  }
  label,
  legend {
    font-weight: var(--fw-strong);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
</style>
