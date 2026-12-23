// The randomizer's choosing, apart from its looks: a fair draw and no repeats until the pool is spent.

/** 0..n-1, each equally likely: values above the last whole multiple of n are thrown away. */
export function randomBelow(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const box = new Uint32Array(1);
  do crypto.getRandomValues(box); while (box[0] >= limit);
  return box[0] % n;
}

export function shuffle<T>(list: readonly T[], below = randomBelow): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = below(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Cards dealt one by one; an empty deck is shuffled again, never starting with the card just shown. */
export function deck<T>(pool: readonly T[], below = randomBelow): () => T {
  let left: T[] = [];
  let last: T | undefined;
  return () => {
    if (!left.length) {
      left = shuffle(pool, below);
      // `pop` deals from the end.
      if (left.length > 1 && left[left.length - 1] === last) left.unshift(left.pop()!);
    }
    return (last = left.pop()!);
  };
}
