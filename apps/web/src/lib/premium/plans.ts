export const premiumPlans = {
  month: {
    amount: 480,
    currency: "jpy",
    interval: "month",
    label: "月払い",
    price: "480 円",
    every: "毎月",
    period: "1 か月ごと",
    comparison: "1 年続けると 5,760 円の目安です。",
  },
  year: {
    amount: 4800,
    currency: "jpy",
    interval: "year",
    label: "年払い",
    price: "4,800 円",
    every: "毎年",
    period: "1 年ごと",
    comparison: "月払いより 960 円安くなります。",
  },
} as const;

export type PremiumPlan = keyof typeof premiumPlans;
