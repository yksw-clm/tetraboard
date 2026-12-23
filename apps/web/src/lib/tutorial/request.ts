const key = "tetraboard:practice:four-shogi:tutorial";
let pending = false;

export function requestTutorial() {
  try {
    sessionStorage.setItem(key, "1");
  } catch {
    pending = true;
  }
}

export function takeTutorialRequest() {
  const requested = pending;
  pending = false;
  try {
    const saved = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    return requested || saved === "1";
  } catch {
    return requested;
  }
}
