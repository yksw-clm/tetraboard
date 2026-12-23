// `tournaments` の項目は、毎週の大会を開いているときだけ出す（ADR 0209）。
export const navItems = [
  { href: "/", label: "ロビー", icon: "home" },
  { href: "/tournaments", label: "大会", icon: "tournament", tournaments: true },
  { href: "/updates", label: "お知らせ", icon: "updates" },
  { href: "/board", label: "掲示板", icon: "board" },
  { href: "/feedback", label: "フィードバック", icon: "feedback" },
] as const;
