<script lang="ts">
  import Avatar from "@tetraboard/ui/Avatar";
  import FitText from "@tetraboard/ui/FitText";
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import { avatarImage } from "#lib/profile/avatars.ts";
  import type { BoardAuthor } from "./types";

  let { author, size }: { author: BoardAuthor; size: "row" | "post" } = $props();
</script>

<span class={["person", size]}>
  <Avatar {...avatarImage(author.avatar)} premium={author.premium} ringSpace calm />
  <FitText text={author.name} wrap />
  <PremiumNameSuffix premium={author.premium} />
</span>

<style>
  .person {
    display: inline-flex;
    align-items: center;
    font-weight: var(--fw-strong);
    min-width: 0;
    max-width: 100%;
    gap: var(--s1);
  }
  .row {
    --avatar-size: var(--s5);
  }
  .post {
    --avatar-size: var(--s8);
  }
</style>
