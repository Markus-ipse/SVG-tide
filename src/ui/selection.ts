/** The selection with `id` added, or removed if it was in it. */
export const toggled = (ids: string[], id: string): string[] =>
  ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];

/** The same for a few that go together: only when all were in it they go. */
export const toggledAll = (ids: string[], some: string[]): string[] => {
  const others = ids.filter((id) => !some.includes(id));
  return some.every((id) => ids.includes(id)) ? others : [...others, ...some];
};
