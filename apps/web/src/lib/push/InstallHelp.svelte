<script lang="ts">
  let { band = false }: { band?: boolean } = $props();
  let sheet = $state<typeof import("./InstallSteps.svelte").default>();
  let open = $state(false);
  let loading = $state(false);

  async function show() {
    loading = true;
    try {
      sheet ??= (await import("./InstallSteps.svelte")).default;
      open = true;
    } finally {
      loading = false;
    }
  }

  const Steps = $derived(sheet);
</script>

<button
  type="button"
  disabled={loading}
  onclick={show}
  style="border: 0; padding: 0; background: transparent; font-weight: var(--fw-strong); text-decoration: underline; cursor: pointer;"
  style:color={band ? "var(--c-lobby-lime)" : "var(--c-accent-text)"}
>
  ホーム画面に追加する方法 ›
</button>
{#if open && Steps}
  <Steps close={() => (open = false)} />
{/if}
