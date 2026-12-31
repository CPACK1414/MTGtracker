// Each seat's code on the board carries that seat's number (?s=2). It's
// used once, so a refresh later on doesn't move anyone back.
export function takeSpot(): number | null {
  const url = new URL(window.location.href);
  const value = url.searchParams.get("s");
  if (value === null) return null;
  url.searchParams.delete("s");
  window.history.replaceState(null, "", url);
  return /^\d$/.test(value) ? Number(value) : null;
}

export function restoreSpot(spot: number) {
  const url = new URL(window.location.href);
  url.searchParams.set("s", String(spot));
  window.history.replaceState(null, "", url);
}
