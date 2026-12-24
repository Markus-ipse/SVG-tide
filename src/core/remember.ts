/** `fn`, remembering the result for each object it was called with. */
export function remember<K extends object, V>(
  fn: (key: K) => V,
): (key: K) => V {
  const known = new WeakMap<K, V>();
  return (key) => {
    let value = known.get(key);
    if (value === undefined) known.set(key, (value = fn(key)));
    return value;
  };
}
