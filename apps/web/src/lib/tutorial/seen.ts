const key = "tetraboard:tutorial:four-shogi";
let seenInTab = false;

export function hasSeenTutorial() {
  try {
    return (
      seenInTab ||
      localStorage.getItem(key) === "seen" ||
      localStorage.getItem("tetraboard:four-shogi-tutorial:seen") === "1"
    );
  } catch {
    return seenInTab;
  }
}

export function markTutorialSeen() {
  try {
    localStorage.setItem(key, "seen");
  } catch {
    seenInTab = true;
  }
}
