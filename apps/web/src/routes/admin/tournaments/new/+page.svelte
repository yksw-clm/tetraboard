<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 管理画面の共通の枠。
  import "../../admin.css";
  import { enhance } from "$app/forms";
  import Button from "@tetraboard/ui/Button";
  import ChoiceGroup from "@tetraboard/ui/ChoiceGroup";
  import { gameName } from "#lib/admin/presentation.ts";
  import {
    TOURNAMENT_CREATION_CLOSED,
    defaultTournamentValues,
    tournamentClockOptions,
    tournamentGames,
  } from "#lib/admin/tournament-input.ts";
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  let busy = $state(false);
  const values = $derived(form?.values ?? defaultTournamentValues);
  const errors = $derived(form?.errors);
  const games = tournamentGames.map((value) => ({ value, label: gameName(value) }));
  const dateFields = [
    { name: "startsAt", label: "開始（日本時間）" },
    { name: "endsAt", label: "終わり（日本時間）" },
  ] as const;
  const createAction = "?/create";
</script>

<h1>特別な回を足す</h1>
{#if !data.creationOpen}
  <p class="admin-note">{TOURNAMENT_CREATION_CLOSED}</p>
{:else}
  <p>番号は作ったときに、毎週の回と同じ並びで振ります。同じゲームで時間が重なる回は作れません。</p>
  {#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}
  {#key values}
    <form
      class="admin-panel"
      method="POST"
      action={createAction}
      novalidate
      use:enhance={({ cancel }) => {
        if (busy) {
          cancel();
          return;
        }
        busy = true;
        return async ({ update }) => {
          try {
            await update({ reset: false });
          } finally {
            busy = false;
          }
        };
      }}
    >
      <fieldset aria-describedby={errors?.gameId ? "gameId-error" : undefined}>
        <legend>ゲーム</legend>
        <ChoiceGroup name="gameId" options={games} value={values.gameId} />
        {#if errors?.gameId}<p class="error" id="gameId-error">{errors.gameId}</p>{/if}
      </fieldset>
      {#each dateFields as { name, label } (name)}
        <div class="date-field">
          <label for={name}>{label}</label>
          <input
            id={name}
            {name}
            type="datetime-local"
            step="300"
            value={values[name]}
            aria-describedby={errors?.[name] ? `${name}-error` : undefined}
          />
          {#if errors?.[name]}<p class="error" id={`${name}-error`}>{errors[name]}</p>{/if}
        </div>
      {/each}
      <fieldset aria-describedby={errors?.timeControl ? "timeControl-error" : undefined}>
        <legend>時計</legend>
        <ChoiceGroup
          name="timeControl"
          options={tournamentClockOptions}
          value={values.timeControl}
        />
        {#if errors?.timeControl}<p class="error" id="timeControl-error">
            {errors.timeControl}
          </p>{/if}
      </fieldset>
      <div><Button variant="primary" type="submit" disabled={busy}>特別な回を足す</Button></div>
    </form>
  {/key}
{/if}

<style>
  form,
  .date-field {
    display: grid;
    gap: var(--s3);
  }
  .date-field {
    gap: var(--s2);
  }
  fieldset {
    min-width: 0;
    margin: 0;
    border: 0;
    padding: 0;
  }
  legend {
    font-weight: var(--fw-strong);
    margin-bottom: var(--s2);
  }
  input {
    width: 100%;
    max-width: 20rem;
    min-width: 0;
    font: inherit;
    font-size: max(var(--input-font-size-min, 0px), var(--fs-body));
    padding: var(--s2);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
  }
  h1 {
    margin: 0 0 var(--s3);
  }
  p {
    overflow-wrap: anywhere;
  }
  .error {
    color: var(--c-danger);
  }
  form .error {
    margin: 0;
  }
</style>
