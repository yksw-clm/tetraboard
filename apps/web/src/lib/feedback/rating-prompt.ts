export const ratingPromptKey = "tetraboard:rating-prompt";

interface Progress {
  v: 1;
  count: number;
  shown: boolean;
}

function read(): Progress | undefined {
  try {
    const raw = localStorage.getItem(ratingPromptKey);
    if (raw === null) return { v: 1, count: 0, shown: false };
    const value: Partial<Progress> | null = JSON.parse(raw);
    if (
      value?.v === 1 &&
      typeof value.count === "number" &&
      Number.isSafeInteger(value.count) &&
      value.count >= 0 &&
      typeof value.shown === "boolean"
    ) {
      return { v: 1, count: value.count, shown: value.shown };
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function save(progress: Progress) {
  try {
    localStorage.setItem(ratingPromptKey, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}

export function countMatch() {
  const progress = read();
  if (progress && !progress.shown) save({ ...progress, count: progress.count + 1 });
}

export function canShowRating(progress = read()) {
  return !!progress && progress.count >= 3 && !progress.shown;
}

export function markRatingShown() {
  const progress = read();
  return !!progress && canShowRating(progress) && save({ ...progress, shown: true });
}
