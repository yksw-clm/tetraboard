<script lang="ts">
  import { goto } from "$app/navigation";
  import type { RoomSnapshot } from "@tetraboard/realtime-api";
  import { onMount } from "svelte";
  import { useShogiLook } from "@tetraboard/shogi-ui/look";
  import { gameEntry, gamePreload } from "#lib/games/index.ts";
  import { gameRules } from "#lib/games/rules.ts";
  import { eventSteps } from "#lib/replay/frames.ts";
  import MoveList from "#lib/replay/MoveList.svelte";
  import { replayMoves } from "#lib/replay/moves.ts";
  import type { LobbyGame } from "#lib/lobby/catalog.ts";
  import type { BoardGuide, GameView } from "#lib/room/game-view.ts";
  import type { PracticePlayer } from "#lib/room/presentation.ts";
  import RoomFrame from "#lib/room/RoomFrame.svelte";
  import type { PracticeGame } from "./match";
  import { practiceProgress } from "./progress";
  import { clearPractice, hasSavedPractice } from "./storage";
  import { hasSeenTutorial, markTutorialSeen } from "#lib/tutorial/seen.ts";
  import { takeTutorialRequest } from "#lib/tutorial/request.ts";
  import type * as TutorialDriver from "#lib/tutorial/driver.ts";
  import LazyMount from "#lib/sheet/LazyMount.svelte";
  import { lazy } from "#lib/sheet/lazy.ts";

  let {
    game,
    player,
    rules,
  }: {
    game: LobbyGame;
    player: PracticePlayer;
    rules: PracticeGame | undefined;
  } = $props();
  const look = useShogiLook();
  const entry = $derived(gameEntry(game.id));
  const Game = $derived(entry?.component);
  const tutorialDialog = lazy(() => import("#lib/tutorial/TutorialDialog.svelte"));
  const supportsTutorial = $derived(game.id === "four-shogi");
  let tutorial = $state.raw<ReturnType<typeof TutorialDriver.start>>();
  let Band = $state<(typeof import("#lib/tutorial/TutorialBand.svelte"))["default"]>();
  let driver: typeof TutorialDriver | undefined;
  let guideSelected = $state(false);
  let confirming = $state(false);
  let loadingTutorial = $state(false);
  let mounted = false;
  let rematched = $state(false);
  const exercise = $derived(tutorial && driver?.exerciseOf(tutorial));
  const guide: BoardGuide | undefined = $derived(
    !tutorial || !exercise
      ? undefined
      : {
          hints:
            tutorial.phase === "play"
              ? exercise.hints
              : tutorial.phase === "cpu"
                ? (exercise.watching?.hints ?? [])
                : [],
          from: tutorial.phase === "play" ? exercise.move.from : undefined,
          selectedHints: exercise.selected?.hints,
          onSelect(selected) {
            guideSelected = selected;
            if (selected && tutorial?.wrong) tutorial = { ...tutorial, wrong: false };
          },
        },
  );
  const tutorialText = $derived(
    !tutorial || !exercise
      ? ""
      : tutorial.wrong
        ? exercise.wrong
        : tutorial.phase === "cpu"
          ? (exercise.watching?.text ?? "")
          : tutorial.phase === "done"
            ? (exercise.done ?? "")
            : guideSelected
              ? (exercise.selected?.text ?? exercise.prompt)
              : exercise.prompt,
  );
  let snapshot = $state.raw<RoomSnapshot>();
  let events = $state.raw<readonly unknown[]>([]);
  // 手の一覧（ADR 0061 の決定 7）。再生画面と同じ区切りと書き方で、手が進むたびに作り直す。
  const moves = $derived.by(() => {
    const describe = gameRules(game.id);
    if (tutorial || !rules || !describe || !snapshot) return undefined;
    try {
      const steps = eventSteps(rules, describe.isAutomaticEvent, {
        events,
        settings: snapshot.settings,
        seatCount: snapshot.seatCount,
      });
      return steps && replayMoves(rules, describe.describeStep, steps);
    } catch {
      return null;
    }
  });
  let error = $state("");
  let serverTime = $state(0);
  let selectionEpoch = $state(0);
  let matchNumber = $state(0);
  let progress: ReturnType<typeof practiceProgress> | undefined;
  const placeholder: GameView = $derived({
    header: { title: game.name, subtitle: "", chips: [], icon: entry?.shape.icon },
    waiting: { settings: [], subtitle: "", note: "", ready: "", startingTime: 0 },
    seats: { order: [], notes: [] },
    seatCount: game.seats,
    moves: null,
    cpuOptions: [],
    board: {
      panel: entry?.shape.panel ? emptyPanel : undefined,
      layoutClass: entry?.shape.layoutClass,
    },
    play: { allowResign: false },
  });

  function startPractice() {
    try {
      if (!rules?.cpu) throw new Error("CPU の規則がありません。");
      progress = practiceProgress(
        rules,
        game,
        (value, played) => {
          if (snapshot?.version !== value.version) selectionEpoch++;
          serverTime = Date.now();
          snapshot = value;
          events = played;
        },
        (notice) => (error = notice),
      );
      progress.start();
    } catch {
      error = "練習対局を始められませんでした。";
    }
  }

  onMount(() => {
    mounted = true;
    const requested = supportsTutorial && takeTutorialRequest();
    if (requested || (supportsTutorial && !hasSeenTutorial() && !hasSavedPractice(game.id))) {
      void openTutorial(requested);
    } else startPractice();

    const tick = setInterval(() => {
      if (progress) serverTime = Date.now();
    }, 1000);
    return () => {
      mounted = false;
      clearInterval(tick);
      progress?.close();
    };
  });

  async function openTutorial(requested = false) {
    if (loadingTutorial || tutorial) return;
    loadingTutorial = true;
    try {
      const [loaded, { script, opening }, { default: Component }] = await Promise.all([
        import("#lib/tutorial/driver.ts"),
        import("#lib/tutorial/four-shogi.ts"),
        import("#lib/tutorial/TutorialBand.svelte"),
      ]);
      if (!mounted) return;
      if (!rules) throw new Error("チュートリアルの規則がありません。");
      const first = loaded.start(rules, game, script, opening);
      if (progress) {
        progress.leave();
        progress.close();
        progress = undefined;
        clearPractice(game.id);
      } else if (requested) {
        clearPractice(game.id, { keepStart: true });
      }
      driver = loaded;
      Band = Component;
      markTutorialSeen();
      matchNumber++;
      rematched = false;
      error = "";
      serverTime = 0;
      showTutorial(first);
    } catch {
      if (mounted && !progress) startPractice();
    } finally {
      loadingTutorial = false;
    }
  }

  function showTutorial(next: NonNullable<typeof tutorial>) {
    if (next.match !== tutorial?.match) {
      snapshot = driver?.tutorialSnapshot(next);
      selectionEpoch++;
    }
    tutorial = next;
    guideSelected = false;
  }

  $effect(() => {
    const current = tutorial;
    if (current?.phase !== "cpu") return;
    const timer = setTimeout(() => {
      if (tutorial === current && driver) showTutorial(driver.advanceCpu(current));
    }, 600);
    return () => clearTimeout(timer);
  });

  function beginPractice() {
    tutorial = undefined;
    snapshot = undefined;
    matchNumber++;
    startPractice();
  }

  function nextTutorialStep() {
    if (!tutorial || !driver) return;
    if (tutorial.step + 1 === tutorial.script.length) beginPractice();
    else {
      matchNumber++;
      showTutorial(driver.nextStep(tutorial));
    }
  }

  function teach(moveCount: number | null) {
    if (snapshot?.status === "playing" && (moveCount ?? 0) > 0) confirming = true;
    else void openTutorial();
  }

  function act(action: unknown) {
    if (tutorial && driver) showTutorial(driver.act(tutorial, action));
    else if (snapshot) progress?.act(action, snapshot.version);
  }

  function rematch() {
    rematched = true;
    matchNumber++;
    progress?.rematch();
  }

  function leave(path: string) {
    progress?.leave();
    progress?.close();
    clearPractice(game.id);
    void goto(path);
  }
</script>

{#snippet emptyPanel()}{/snippet}

{#snippet record()}
  {#if moves}
    <MoveList {moves} step={moves.length - 1} />
  {:else if moves === null}
    <p class="unavailable">手の一覧を出せません</p>
  {/if}
{/snippet}

<svelte:head>
  {#each gamePreload(game.id, look) as href (href)}
    <link rel="preload" as="image" {href} />
  {/each}
</svelte:head>

{#snippet tutorialBand()}
  {#if tutorial && Band}
    <Band
      step={tutorial.step + 1}
      total={tutorial.script.length}
      title={tutorial.script[tutorial.step]!.title}
      text={tutorialText}
      wrong={tutorial.wrong}
      done={tutorial.phase === "done"}
      skip={beginPractice}
      next={nextTutorialStep}
    />
  {/if}
{/snippet}

{#snippet frame(view: GameView)}
  <RoomFrame
    roomId=""
    gameId={game.id}
    {view}
    {snapshot}
    ready={!!snapshot}
    {serverTime}
    {record}
    tutorialBand={tutorial ? tutorialBand : undefined}
    error={error || (snapshot ? "" : "練習対局を読み込んでいます。")}
    home={() => leave(`/games/${game.id}`)}
    join={() => {}}
    send={(command) => {
      if (command.type === "resign") progress?.resign();
    }}
    practice={{
      player,
      rematch,
      rematched,
      tutorial: supportsTutorial && !tutorial && snapshot ? () => teach(view.moves) : undefined,
      ownOut: (out) => progress?.setOwnOut(out),
    }}
  />
{/snippet}

{#if snapshot && Game}
  {#key matchNumber}
    <Game
      {snapshot}
      ready={!tutorial || tutorial.phase === "play"}
      {serverTime}
      {selectionEpoch}
      {act}
      {guide}
      children={frame}
    />
  {/key}
{:else}
  {@render frame(placeholder)}
{/if}

{#if confirming}
  <LazyMount load={tutorialDialog.load} failed={() => (confirming = false)}>
    {#snippet children({ default: TutorialDialog })}
      <TutorialDialog
        close={() => (confirming = false)}
        confirm={() => {
          confirming = false;
          void openTutorial();
        }}
      />
    {/snippet}
  </LazyMount>
{/if}

<style>
  .unavailable {
    margin: 0;
    padding: var(--s3);
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
</style>
