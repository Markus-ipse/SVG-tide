/**
 * The value of something typed in a number field: a plain number or a sum like
 * `(100 + 20) / 3`, with `^` for powers and `pi`. A comma is a decimal point.
 * Null when it doesn't make sense.
 */
export function evaluate(text: string): number | null {
  const tokens = text
    .toLowerCase()
    .replace(/\*\*/g, "^")
    .replace(/×/g, "*")
    .replace(/,/g, ".")
    .match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|pi|[-+*/^()]|\S/g);
  if (!tokens) return null;
  let at = 0;
  const skip = (...symbols: string[]) =>
    symbols.includes(tokens[at]) ? tokens[at++] : null;

  // each level binds tighter than the one above it
  const sum = (): number => {
    let total = product();
    for (let sign; (sign = skip("+", "-")); )
      total += sign === "+" ? product() : -product();
    return total;
  };
  const product = (): number => {
    let total = signed();
    for (let sign; (sign = skip("*", "/")); )
      total = sign === "*" ? total * signed() : total / signed();
    return total;
  };
  const signed = (): number => {
    const sign = skip("+", "-");
    if (sign) return sign === "+" ? signed() : -signed();
    const base = single();
    return skip("^") ? base ** signed() : base;
  };
  const single = (): number => {
    if (skip("(")) {
      const inside = sum();
      return skip(")") ? inside : NaN;
    }
    const token = tokens[at++] ?? "";
    if (token === "pi") return Math.PI;
    return /^[\d.]/.test(token) ? Number(token) : NaN;
  };

  const value = sum();
  return at === tokens.length && Number.isFinite(value) ? value : null;
}
