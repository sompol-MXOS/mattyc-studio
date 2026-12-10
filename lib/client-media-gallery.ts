export function moveGalleryPhoto<T extends { id: string }>(items: T[], from: string, to: string) {
  const source = items.findIndex((item) => item.id === from);
  const target = items.findIndex((item) => item.id === to);
  if (source < 0 || target < 0 || source === target) return items;
  const reordered = [...items];
  const [photo] = reordered.splice(source, 1);
  reordered.splice(target, 0, photo);
  return reordered;
}
