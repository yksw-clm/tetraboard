<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Menu from "@tetraboard/ui/Menu";
  import type { Snippet } from "svelte";
  import PersonName from "./PersonName.svelte";
  import PostBody from "./PostBody.svelte";
  import { boardAbsoluteTime, boardTime } from "./time";
  import type { BoardPost } from "./types";

  let {
    post,
    now,
    origin,
    member,
    opening = false,
    attachment,
    onremove,
    onreport,
  }: {
    post: BoardPost;
    now: number;
    origin: string;
    member: boolean;
    opening?: boolean;
    attachment?: Snippet;
    onremove: (post: BoardPost) => void;
    onreport: (post: BoardPost) => void;
  } = $props();
  const timestamp = $derived(new Date(post.createdAt).toISOString());
  const label = $derived(`書き込み #${post.seq} の操作`);
</script>

<article class:board-panel={opening} class:opening class:own={post.mine} id={`post-${post.seq}`}>
  <div class="byline">
    <strong><PersonName author={post.author} size="post" /></strong>
    <time datetime={timestamp} title={boardAbsoluteTime(post.createdAt, now)}>
      {opening ? boardAbsoluteTime(post.createdAt, now) : boardTime(post.createdAt, now)}
    </time>
    {#if !opening}<span>#{post.seq}</span>{/if}
    {#if member}
      <div class="actions">
        <Menu side="below" {label}>
          {#snippet trigger(attributes)}
            <button type="button" aria-label={label} {...attributes}>⋯</button>
          {/snippet}
          {#snippet children(close)}
            <Button
              class={post.mine ? "remove" : undefined}
              variant="menu"
              onclick={() => {
                close();
                if (post.mine) onremove(post);
                else onreport(post);
              }}
            >
              {post.mine ? "消す" : "通報する"}
            </Button>
          {/snippet}
        </Menu>
      </div>
    {/if}
  </div>
  {@render attachment?.()}
  <div class="post-text"><PostBody body={post.body} {origin} /></div>
</article>

<style>
  article {
    padding: var(--s2) var(--s2) var(--s3);
    scroll-margin-top: calc(var(--control-lg) + var(--s4));
  }
  .opening {
    display: grid;
    gap: var(--s3);
    padding: var(--s4);
    min-width: 0;
  }
  .own {
    background: var(--c-own);
    border-radius: var(--r-button);
  }
  .opening.own {
    border-radius: var(--r-panel);
  }
  .byline {
    display: flex;
    align-items: center;
    gap: var(--s1);
    color: var(--c-muted);
    font-size: var(--fs-small);
    min-height: var(--board-touch);
  }
  strong {
    color: var(--c-text);
    font-size: var(--fs-body);
    min-width: 0;
    margin-inline-end: auto;
  }
  time {
    white-space: nowrap;
  }
  .post-text {
    padding-inline-start: calc(var(--s8) + var(--s1) * 3);
  }
  .opening .post-text {
    padding-inline-start: 0;
  }
  .actions {
    position: relative;
    --menu-width: max-content;
  }
  .actions button {
    display: grid;
    place-items: center;
    width: var(--board-touch);
    height: var(--board-touch);
    padding: 0;
    border: 0;
    border-radius: var(--r-button);
    background: transparent;
    color: var(--c-muted);
    font-size: var(--fs-heading);
    cursor: pointer;
  }
  .actions button:hover {
    background: var(--c-surface-hover);
    color: var(--c-text);
  }
  .actions :global(.remove) {
    color: var(--c-danger);
  }
</style>
