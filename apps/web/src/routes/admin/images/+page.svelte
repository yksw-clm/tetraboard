<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import { adminTime } from "#lib/admin/presentation.ts";
  import type { PageProps } from "./$types";
  // oxlint-disable-next-line import/no-unassigned-import -- 管理画面の共通の枠。
  import "../admin.css";

  let { data, form }: PageProps = $props();

  const choices = [
    { state: "open", label: "ふつう", description: "画像をアップロード、選択、表示できます。" },
    {
      state: "paused",
      label: "新しいアップロードを止める",
      description: "アップロード済みの画像は選択、表示できます。",
    },
    {
      state: "hidden",
      label: "止めて、全員の画像を隠す",
      description: "アップロードと選択を止め、公開画面では用意した絵柄を表示します。",
    },
  ] as const;
</script>

<svelte:head><title>画像 | TetraBoard 管理</title></svelte:head>

<h1>画像</h1>
<section class="admin-panel" aria-label="画像の全体設定">
  <p>今の状態：{choices.find(({ state }) => state === data.imageSwitch.state)?.label}</p>
  {#if data.imageSwitch.updated_at !== null}
    <p>
      最後の切り替え
      <time datetime={new Date(data.imageSwitch.updated_at).toISOString()}>
        {adminTime(data.imageSwitch.updated_at, true)}
      </time>
      ・管理者の内部 ID 末尾 {data.imageSwitch.updated_by?.slice(-8)}
    </p>
  {/if}
  {#if form?.message}<p role="alert">{form.message}</p>{/if}

  <form method="POST">
    <fieldset>
      <legend>プロフィール画像の全体設定</legend>
      {#each choices as choice (choice.state)}
        <label>
          <input
            type="radio"
            name="state"
            value={choice.state}
            checked={choice.state === data.imageSwitch.state}
          />
          {choice.label}
          <small>{choice.description}</small>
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
