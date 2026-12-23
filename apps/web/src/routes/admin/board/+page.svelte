<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import { adminTime } from "#lib/admin/presentation.ts";
  import type { PageProps } from "./$types";
  // oxlint-disable-next-line import/no-unassigned-import -- 管理画面の共通の枠。
  import "../admin.css";

  let { data, form }: PageProps = $props();

  const choices = [
    { state: "open", label: "受け付ける" },
    {
      state: "closed",
      label: "止める",
      description: "話題を作る・返信するを止めます。読むことと本人の削除はできます。",
    },
  ] as const;
</script>

<svelte:head><title>掲示板 | TetraBoard 管理</title></svelte:head>

<h1>掲示板</h1>
<section class="admin-panel" aria-label="掲示板の受付">
  <p>今の状態：{data.boardSwitch.state === "closed" ? "止めています" : "受け付けています"}</p>
  {#if data.boardSwitch.updated_at !== null}
    <p>
      最後の切り替え
      <time datetime={new Date(data.boardSwitch.updated_at).toISOString()}>
        {adminTime(data.boardSwitch.updated_at, true)}
      </time>
      ・管理者の内部 ID 末尾 {data.boardSwitch.updated_by?.slice(-8)}
    </p>
  {/if}
  {#if form?.message}<p role="alert">{form.message}</p>{/if}

  <form method="POST">
    <fieldset>
      <legend>掲示板の受付</legend>
      {#each choices as choice (choice.state)}
        <label>
          <input
            type="radio"
            name="state"
            value={choice.state}
            checked={choice.state === data.boardSwitch.state}
          />
          {choice.label}
          {#if "description" in choice}<small>{choice.description}</small>{/if}
        </label>
      {/each}
    </fieldset>
    <Button type="submit" variant="primary">切り替える</Button>
  </form>
</section>

<style>
  fieldset {
    display: grid;
    gap: var(--s3);
    margin-bottom: var(--s4);
  }
  small {
    display: block;
    margin-inline-start: var(--s6);
    color: var(--c-muted);
  }
</style>
