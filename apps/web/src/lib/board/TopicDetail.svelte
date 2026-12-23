<script lang="ts">
  import { ACCOUNT_CHANGED, isAccountChanged, useShownAccount } from "#lib/shown-account.ts";
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import { graphemeLength } from "@tetraboard/realtime-api";
  import { onDestroy, tick } from "svelte";
  import BoardPosition from "./BoardPosition.svelte";
  import Composer from "./Composer.svelte";
  import KindMark from "./KindMark.svelte";
  import PostItem from "./PostItem.svelte";
  import PostingNotice from "./PostingNotice.svelte";
  import TournamentTime from "./TournamentTime.svelte";
  import { boardError, needsBoardLogin } from "./errors";
  import type { Position } from "./position";
  import { boardPostRows } from "./posts";
  import { BOARD_BODY_MAX } from "./text";
  import { boardTopicTitle } from "./topic";
  import type { BoardPost, BoardPosting, BoardTopicResponse } from "./types";
  import { boardRequest, writeBoard, type BoardRequest } from "./write";
  import ReportSheet from "#lib/report/ReportSheet.svelte";
  import type { ReportTarget } from "#lib/report/targets.ts";
  import { useSuspensionNotice } from "#lib/suspension/context.ts";

  const shownAccount = useShownAccount();
  let {
    data,
    origin,
    path,
    refreshAfterOpeningDeletion,
  }: {
    data: BoardTopicResponse & {
      now: number;
      posting: BoardPosting;
      position: { step: number; board: Position } | null;
    };
    origin: string;
    path: string;
    refreshAfterOpeningDeletion: () => Promise<void>;
  } = $props();
  const suspensionNotice = useSuspensionNotice();
  const suspensionTitle = "いまは掲示板に書けません";
  const { topic, position, now } = $derived(data);
  const endpoint = $derived(`/api/board/topics/${topic.number}`);
  let morePages = $state<BoardPost[]>([]);
  let pageCursor = $state<number | null>();
  let added = $state<BoardPost[]>([]);
  let replyCount = $state<number>();
  let removed = $state<number[]>([]);
  let loading = $state(false);
  let loadFailed = $state(false);
  let sending = $state(false);
  let opened = $state(false);
  let openingRemoved = $state(false);
  let value = $state("");
  let sendError = $state("");
  let login = $state<BoardPosting>();
  let confirm = $state<BoardPost>();
  let deleting = $state(false);
  let deleteError = $state("");
  let composer = $state<Composer>();
  let replyTarget = $state<HTMLDivElement>();
  let request: BoardRequest | undefined;
  let active = true;
  onDestroy(() => {
    active = false;
  });

  const posting = $derived(login ?? data.posting);
  const member = $derived(!needsBoardLogin(posting));
  // 利用停止・掲示板だけの停止・受付停止。書く口を出さず、案内だけを出す。
  const blocked = $derived(member && posting !== "open");
  const tournament = $derived(topic.kind === "tournament");
  const deleted = $derived(topic.deleted || openingRemoved);
  const opening = $derived(
    !tournament && !deleted ? data.posts.find(({ seq }) => seq === 1) : undefined,
  );
  const count = $derived(replyCount ?? topic.replies);
  const label = $derived(tournament ? "書き込み" : "返信");
  const heading = $derived(count ? `${label} ${count}件` : label);
  const closedTournament = $derived(
    topic.tournament && (topic.tournament.cancelled || topic.tournament.startsAt > now),
  );
  const emptyTournament = $derived(
    tournament && count === 0 && !opened && !removed.length && !closedTournament,
  );
  const loaded = $derived(
    [...new Map([...data.posts, ...morePages].map((post) => [post.seq, post])).values()].toSorted(
      (a, b) => a.seq - b.seq,
    ),
  );
  const lastLoaded = $derived(loaded.at(-1)?.seq ?? 0);
  const extra = $derived(
    added.filter(({ seq }) => seq > lastLoaded).toSorted((a, b) => a.seq - b.seq),
  );
  const nextAfter = $derived(
    (pageCursor === undefined ? data.nextAfter : pageCursor) ??
      (extra.some(({ seq }, index) => seq !== lastLoaded + index + 1) ? lastLoaded : null),
  );
  const rows = $derived(
    boardPostRows(
      [...loaded, ...(nextAfter === null ? extra : [])].filter(({ seq }) => seq !== opening?.seq),
      opening?.seq ?? (topic.deleted ? 1 : 0),
      new Set(removed.filter((seq) => nextAfter === null || seq <= lastLoaded)),
    ),
  );

  async function more() {
    if (nextAfter === null || loading || sending || deleting) return;
    loading = true;
    loadFailed = false;
    try {
      const response = await fetch(`${endpoint}?after=${nextAfter}`);
      if (!response.ok) throw new Error("board posts");
      const next = (await response.json()) as BoardTopicResponse;
      const fetched = new Set(next.posts.map(({ seq }) => seq));
      const end = next.nextAfter;
      const settled = extra.filter(({ seq }) => end === null || seq <= end);
      const gone = settled.filter(({ seq }) => !fetched.has(seq));
      // ページを読むまで、未読の番号を削除済みと見なさない。
      removed = [...new Set([...removed, ...gone.map(({ seq }) => seq)])];
      morePages = [...morePages, ...next.posts, ...gone];
      added = added.filter((post) => !settled.some(({ seq }) => seq === post.seq));
      pageCursor = end;
      replyCount = next.topic.replies;
    } catch {
      loadFailed = true;
    } finally {
      loading = false;
    }
  }

  async function focusReply() {
    opened = true;
    await tick();
    if (composer) composer.focus();
    else replyTarget?.focus();
  }

  function edit(valueNext: string) {
    if (value !== valueNext) request = undefined;
    value = valueNext;
    sendError = "";
  }

  async function send(event: SubmitEvent) {
    event.preventDefault();
    const length = graphemeLength(value);
    if (
      sending ||
      loading ||
      deleting ||
      posting !== "open" ||
      deleted ||
      !length ||
      length > BOARD_BODY_MAX
    )
      return;
    const headers = shownAccount.headers();
    sending = true;
    sendError = "";
    try {
      if ((await suspensionNotice?.block(suspensionTitle)) || !active) return;
      request = boardRequest(request, [value]);
      const response = await writeBoard(
        `${endpoint}/posts`,
        {
          requestId: request.requestId,
          body: value,
        },
        headers,
      );
      if (!active) return;
      if (response.ok) {
        const { post } = response.result;
        if (post && ![...loaded, ...added].some(({ id }) => id === post.id)) {
          added = [...added, post];
          if (response.status === 201 || pageCursor === undefined || nextAfter === null) {
            replyCount = count + 1;
          }
        }
        value = "";
        request = undefined;
        return;
      }
      const { code, retryAfter, status } = response;
      if (status === 409 && code === ACCOUNT_CHANGED) {
        sendError = await shownAccount.changed();
      } else if (needsBoardLogin(code)) {
        login = code;
        await focusReply();
      } else {
        if (status === 403 && code === "account_suspended")
          suspensionNotice?.rejected(suspensionTitle);
        sendError = boardError(
          code === "topic_closed" && tournament ? "tournament_cancelled" : code,
          retryAfter,
        );
      }
    } catch {
      sendError = boardError();
    } finally {
      sending = false;
    }
  }

  let reporting = $state<ReportTarget>();

  function report(post: BoardPost) {
    reporting = { kind: "board_post", postId: post.id, label: post.author.name, body: post.body };
  }

  function askRemove(post: BoardPost) {
    confirm = post;
    deleteError = "";
  }

  function closeDelete() {
    if (!deleting) confirm = undefined;
  }

  async function remove() {
    const post = confirm;
    if (!post || deleting || sending || loading) return;
    deleting = true;
    deleteError = "";
    try {
      const response = await fetch(`/api/board/posts/${encodeURIComponent(post.id)}`, {
        method: "DELETE",
        headers: shownAccount.headers(),
      });
      if (await isAccountChanged(response)) {
        deleteError = await shownAccount.changed();
        return;
      }
      if (response.status !== 204) throw new Error("board delete");
      if (!active) return;
      confirm = undefined;
      if (!tournament && post.seq === 1) {
        openingRemoved = true;
        await refreshAfterOpeningDeletion();
        if (data.topic.deleted) {
          // 話題の再読み込みが、削除と投稿を数え直している。
          morePages = [];
          pageCursor = undefined;
          removed = [];
          added = [];
          replyCount = undefined;
        }
      } else {
        removed = [...removed, post.seq];
        replyCount = Math.max(0, count - 1);
      }
    } catch {
      deleteError = "消せませんでした。もう一度お試しください。";
    } finally {
      deleting = false;
    }
  }
</script>

<main class="board board-stack">
  <a class="board-link" href="/board">‹ 掲示板</a>
  <header>
    {#if deleted}
      <h1 class="removed-heading">この話題は削除されました</h1>
      <p class="board-muted">返信だけが残っています。</p>
    {:else}
      <KindMark kind={topic.kind} gameId={topic.gameId} />
      <h1 class="board-heading">{boardTopicTitle(topic)}</h1>
      {#if topic.tournament}
        <div class="tournament-meta">
          <TournamentTime tournament={topic.tournament} {now} />
          <a class="board-link" href={`/tournaments/${topic.tournament.number}`}>
            大会のページへ ›
          </a>
        </div>
      {/if}
    {/if}
  </header>

  {#if opening}
    <PostItem post={opening} {now} {origin} {member} opening onremove={askRemove} onreport={report}>
      {#snippet attachment()}
        {#if topic.match}
          <figure>
            {#if position}<BoardPosition position={position.board} />{/if}
            <figcaption>
              {#if position}<strong>{position.step}手目の局面</strong>{/if}
              <a
                class="board-link"
                href={`/matches/${topic.match.publicId}?step=${position?.step ?? topic.match.step}`}
              >
                棋譜で見る ›
              </a>
            </figcaption>
          </figure>
        {/if}
      {/snippet}
    </PostItem>
  {/if}

  <section aria-labelledby="board-replies">
    <div class="section-heading">
      <h2 id="board-replies">{heading}</h2>
      {#if !deleted && !blocked && !emptyTournament && !closedTournament && (!tournament || count)}
        <Button onclick={focusReply} size="small" class="board-small">返信する</Button>
      {/if}
    </div>
    {#if emptyTournament}
      <div class="board-empty">
        <strong>まだだれも書いていません</strong>
        <p class="board-muted">大会の感想や、気になった一局のことを書いてみませんか。</p>
        {#if !blocked}
          <Button onclick={focusReply} variant="primary">最初に書いてみる</Button>
        {/if}
      </div>
    {/if}
    {#if rows.length}
      <ol>
        {#each rows as row (row.seq)}
          {@render postRow(row.seq, row.post)}
        {/each}
      </ol>
    {/if}
    {#if nextAfter !== null}
      <div class="more">
        {#if loadFailed}<p class="board-field-error" role="alert">読み込めませんでした。</p>{/if}
        <Button onclick={more} disabled={loading || sending || deleting}>
          {loadFailed ? "再試行" : "続きを読む"}
        </Button>
      </div>
      {#if extra.length}
        <ol>
          {#each extra as post (post.seq)}
            {@render postRow(post.seq, removed.includes(post.seq) ? null : post)}
          {/each}
        </ol>
      {/if}
    {/if}
  </section>

  {#if !emptyTournament || blocked}
    <div id="reply" bind:this={replyTarget} tabindex="-1">
      {#if sendError && (deleted || closedTournament || posting !== "open")}
        <p class="board-field-error" role="alert">{sendError}</p>
      {/if}
      {#if deleted}
        <p class="board-muted">この話題には返信できません。</p>
      {:else if closedTournament}
        <p class="board-panel board-muted notice">
          {topic.tournament?.cancelled
            ? boardError("tournament_cancelled")
            : boardError("topic_closed")}
        </p>
      {:else if posting !== "open"}
        <PostingNotice {posting} next={path} />
      {:else}
        <form class="board-panel reply-form" onsubmit={send}>
          <Composer
            bind:this={composer}
            {value}
            onedit={edit}
            busy={sending}
            disabled={loading || deleting}
            error={sendError}
            placeholder={tournament && !count ? "大会の感想や、気になった一局のこと" : undefined}
          />
        </form>
      {/if}
    </div>
  {/if}

  {#if confirm}
    <Dialog label="この書き込みを消しますか？" close={closeDelete} focusTarget=".cancel-delete">
      <div class="prompt">
        <h2>この書き込みを消しますか？</h2>
        <p class="board-muted">消すと元に戻せません。</p>
        {#if deleteError}<p class="board-field-error" role="alert">{deleteError}</p>{/if}
        <div class="prompt-actions">
          <Button class="cancel-delete" onclick={closeDelete} disabled={deleting}>やめる</Button>
          <Button variant="danger" onclick={remove} disabled={deleting || sending || loading}>
            消す
          </Button>
        </div>
      </div>
    </Dialog>
  {/if}

  {#if reporting}
    <ReportSheet initial={reporting} close={() => (reporting = undefined)} />
  {/if}
</main>

{#snippet postRow(seq: number, post: BoardPost | null)}
  <li>
    {#if post}<PostItem {post} {now} {origin} {member} onremove={askRemove} onreport={report} />
    {:else}<p class="removed-post" id={`post-${seq}`}>#{seq} この書き込みは削除されました</p>{/if}
  </li>
{/snippet}

<style>
  header {
    display: grid;
    justify-items: start;
    gap: var(--s2);
  }
  .tournament-meta,
  .section-heading,
  figcaption {
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  .tournament-meta,
  figcaption {
    flex-wrap: wrap;
  }
  h2,
  .removed-heading {
    font-size: var(--fs-heading);
  }
  .removed-heading {
    color: var(--c-muted);
  }
  figure {
    display: grid;
    justify-items: center;
    gap: var(--s1);
  }
  figcaption {
    justify-content: center;
    column-gap: var(--s3);
    font-size: var(--fs-note);
  }
  .section-heading {
    justify-content: space-between;
    margin-bottom: var(--s2);
  }
  ol {
    padding: 0;
    margin: 0;
    list-style: none;
  }
  li + li {
    border-top: var(--bw) solid var(--c-border);
  }
  .removed-post {
    padding: var(--s1) var(--s2);
    color: var(--c-muted);
    font-size: var(--fs-small);
    scroll-margin-top: calc(var(--control-lg) + var(--s4));
  }
  #reply {
    scroll-margin-block: var(--control-lg);
  }
  .reply-form,
  .notice,
  .prompt {
    padding: var(--s4);
  }
  .prompt,
  .more {
    display: grid;
    gap: var(--s3);
  }
  .more {
    margin-block: var(--s2);
  }
  .prompt-actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--s2);
  }
</style>
