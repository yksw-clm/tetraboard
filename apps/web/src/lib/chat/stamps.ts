import type { ChatStampId } from "@tetraboard/realtime-api";

export const chatStampOrder = [
  "hello",
  "nice",
  "thanks",
  "wow",
  "gg",
  "cry",
] as const satisfies readonly ChatStampId[];
export const chatStamps: Record<ChatStampId, { emoji: string; label: string }> = {
  hello: { emoji: "👋", label: "よろしく！" },
  nice: { emoji: "👍", label: "いいね！" },
  thanks: { emoji: "🙏", label: "ありがとう！" },
  wow: { emoji: "😮", label: "びっくり！" },
  gg: { emoji: "👏", label: "おつかれさま！" },
  cry: { emoji: "😭", label: "泣く" },
  greeting_start: { emoji: "🙇", label: "よろしくお願いします" },
  greeting_end: { emoji: "🙇", label: "ありがとうございました" },
};

export function stampText(id: ChatStampId): string {
  const { emoji, label } = chatStamps[id];
  return emoji + " " + label;
}
