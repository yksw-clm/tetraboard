<script lang="ts">
  let { message }: { message: string } = $props();
</script>

<div class="message">{message}</div>

<style>
  .message {
    position: relative;
    justify-self: start;
    box-sizing: border-box;
    max-width: min(100%, var(--profile-message-width));
    margin-block: var(--s2) var(--s1);
    padding: var(--s2) var(--s3);
    border-radius: var(--r-button);
    background: var(--c-surface);
    color: var(--c-text);
    font-size: var(--fs-note);
    line-height: 1.45;
    overflow-wrap: anywhere;
    text-shadow: none;
  }
  .message::before {
    content: "";
    position: absolute;
    inset-block-start: calc(-1 * var(--s1));
    inset-inline-start: var(--s4);
    border-inline: var(--s1) solid transparent;
    border-bottom: var(--s1) solid var(--c-surface);
  }
</style>
