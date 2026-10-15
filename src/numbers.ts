// Largest and smallest of a long list. (Math.max(...list) fails on lists of tens of thousands in some browsers.)
export function maxOf(list: readonly number[], start = -Infinity): number {
  let m = start;
  for (const x of list) if (x > m) m = x;
  return m;
}

export function minOf(list: readonly number[], start = Infinity): number {
  let m = start;
  for (const x of list) if (x < m) m = x;
  return m;
}
