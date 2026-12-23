export const announcementKinds = {
  improvement: "改善",
  feature: "新機能",
  tournament: "大会",
  other: "その他",
} as const;

export type AnnouncementKind = keyof typeof announcementKinds;

export function parseAnnouncementKind(input: unknown): AnnouncementKind | undefined {
  if (typeof input === "string" && Object.hasOwn(announcementKinds, input)) {
    return input as AnnouncementKind;
  }
}
