<script lang="ts">
  import Button from "../src/Button.svelte";
  import ChoiceChip from "../src/ChoiceChip.svelte";
  import ChoiceGroup from "../src/ChoiceGroup.svelte";
  import Menu from "../src/Menu.svelte";
  import Segmented from "../src/Segmented.svelte";

  const times = [
    { value: 0, label: "なし", disabled: true },
    { value: 1, label: "1分" },
    { value: 5, label: "5分" },
  ];
  const modes = [
    { value: "single", label: "個人戦" },
    { value: "team", label: "チーム戦" },
    { value: "closed", label: "受付終了", disabled: true },
  ];
  let time = $state(1);
  let mode = $state("single");
  let pressed = $state(false);
</script>

<fieldset>
  <legend>持ち時間</legend>
  <ChoiceGroup name="time" options={times} bind:value={time} />
</fieldset>
<fieldset>
  <legend>モード</legend>
  <Segmented name="mode" options={modes} bind:value={mode} />
</fieldset>
<output aria-label="選択した設定">{time} / {mode}</output>
<ChoiceChip check {pressed} onclick={() => (pressed = !pressed)}>募集中</ChoiceChip>
<Button href="#room" variant="band-primary">参加する</Button>
<Button variant="band">友達を呼ぶ</Button>
<Button href="#closed" aria-disabled="true">受付終了</Button>

<Menu origin="top right" panelStyle="top: 100%; right: 0;" label="アカウントの設定">
  {#snippet trigger(attributes)}
    <Button {...attributes}>アカウント</Button>
  {/snippet}
  {#snippet children(close)}
    <Button onclick={() => close(true)}>項目を選ぶ</Button>
  {/snippet}
</Menu>
<button type="button">メニューの外</button>
