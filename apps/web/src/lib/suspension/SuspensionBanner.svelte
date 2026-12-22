<script lang="ts">
  import { useSuspensionNotice } from "./context";
  import { suspensionUntil } from "./presentation";

  const notice = useSuspensionNotice();
</script>

{#if notice?.current}
  <div class="band">
    <span class="text">
      <strong>利用を止めています</strong><span>{suspensionUntil(notice.current.endsAt)}</span>
    </span>
    <button type="button" onclick={() => notice.show()}>くわしく</button>
  </div>
{/if}

<style>
  .band {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2);
    padding: var(--s1) var(--s3);
    background: var(--c-note-bg);
    color: var(--c-note-text);
    border-bottom: var(--bw) solid color-mix(in srgb, currentColor 25%, transparent);
    font-size: var(--fs-note);
  }
  .text {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--s2);
  }
  button {
    flex: none;
    min-height: var(--control-sm);
    padding-inline: var(--s3);
    border: var(--bw) solid currentColor;
    border-radius: var(--r-pill);
    background: transparent;
    color: inherit;
    font: inherit;
    font-weight: var(--fw-strong);
  }
</style>
