export function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = Math.round(total % 60);
  if (h === 0) {
    return `${m} min`;
  }
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** Hotlinked images can disappear; hide them instead of showing a broken icon. */
export function hideBrokenImage(event: { currentTarget: HTMLImageElement }) {
  event.currentTarget.style.display = "none";
}
