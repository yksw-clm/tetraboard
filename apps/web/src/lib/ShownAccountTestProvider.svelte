<script lang="ts">
  import { type Snippet, untrack } from "svelte";
  import { provideShownAccount, useShownAccount } from "./shown-account";

  let {
    children,
    account,
  }: {
    children?: Snippet;
    account?: Parameters<typeof provideShownAccount>[0];
  } = $props();

  const provided = untrack(() => account);
  if (provided) provideShownAccount(provided);
  const shownAccount = useShownAccount();
  export const headers = shownAccount.headers;
  export const changed = shownAccount.changed;
</script>

{@render children?.()}
