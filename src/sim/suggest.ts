// "Did you mean ...?" for misspelled names.

/** Wrong, missing or extra letters; two swapped ones ("dealy") count as one. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** ' Did you mean "pinMode"?' when one of the names is close to this one, or ''. */
export function didYouMean(name: string, names: Iterable<string>): string {
  const all = [...names];
  const lower = name.toLowerCase();
  let hit = all.find((n) => n.toLowerCase() === lower);
  if (!hit) {
    // the closest one, with up to two wrong letters: one in short names, and none in names like "SD", where every other one is close
    let best = Math.min(Math.floor(lower.length / 3), 2) + 1;
    for (const n of all) {
      if (Math.abs(n.length - lower.length) >= best) continue;
      const far = distance(n.toLowerCase(), lower);
      if (far < best) [hit, best] = [n, far];
    }
  }
  return hit ? ` Did you mean "${hit}"?` : '';
}
