<script lang="ts">
  import Sheet from "../src/Sheet.svelte";
  import SheetActions from "../src/SheetActions.svelte";
</script>

<Sheet label="設定" close={() => {}} focusTarget="form">
  <form tabindex="-1">
    <div style="height: 100vh">設定項目</div>
    <SheetActions>
      <button type="button">閉じる</button>
    </SheetActions>
  </form>
</Sheet>

<style>
  form {
    display: grid;
    gap: var(--s3);
  }
</style>
