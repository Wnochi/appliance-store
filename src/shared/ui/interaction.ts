export function tabDestination(key: string, current: number, count: number): number | null {
  if (count < 1 || current < 0 || current >= count) return null;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  if (key === 'ArrowRight') return (current + 1) % count;
  if (key === 'ArrowLeft') return (current + count - 1) % count;
  return null;
}

export function chartTickIndices(count: number, plotWidth: number) {
  const last = count - 1;
  const step = Math.max(1, Math.ceil(last * 66 / plotWidth));
  return Array.from({ length: count }, (_, index) => index).filter(index =>
    index === 0 || index === last || (index % step === 0 && last - index >= step),
  );
}
