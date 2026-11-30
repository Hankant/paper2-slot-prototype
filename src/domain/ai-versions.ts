export const AI_VERSION_ROUNDS = 4;
export const AI_VERSION_SCRIPT_PERIOD = 25;

export const AI_VERSIONS = [
  { id: 'deepseek-v4-0', label: 'DeepSeek V4.0', percent: 39 },
  { id: 'deepseek-v4-1-flash', label: 'DeepSeek V4.1 Flash', percent: 52 },
  { id: 'deepseek-v4-1-pro', label: 'DeepSeek V4.1 Pro', percent: 61 },
] as const;

export const AI_VERSION_FORMAL_ROUNDS = AI_VERSIONS.length * AI_VERSION_ROUNDS;
export const PAIRED_AI_FORMAL_ROUNDS = 2 * AI_VERSION_ROUNDS;
type AiVersion = (typeof AI_VERSIONS)[number];

const orders = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
] as const;
export const AI_VERSION_ORDER_COUNT = orders.length;

export function aiVersionPair(slot: number): readonly [AiVersion, AiVersion] {
  const [first, second] = orders[slot % orders.length] ?? orders[0];
  return [AI_VERSIONS[first], AI_VERSIONS[second]];
}

export function aiVersionForRound(roundIndex: number, slot: number): AiVersion {
  const order = orders[slot % orders.length] ?? orders[0];
  const version = order[Math.floor(roundIndex / AI_VERSION_ROUNDS)];
  if (version === undefined) throw new Error('AI 版本轮次超出实验计划');
  return AI_VERSIONS[version];
}

export function aiVersionById(id: string): AiVersion | undefined {
  return AI_VERSIONS.find((version) => version.id === id);
}

/** Each consecutive 25 assigned scripts sum to exactly the stated AI hit rate. */
export function aiVersionHitCount(version: AiVersion, slot: number): number {
  const offset = slot % AI_VERSION_SCRIPT_PERIOD;
  const target = version.percent * AI_VERSION_ROUNDS;
  return Math.round(((offset + 1) * target) / 100) - Math.round((offset * target) / 100);
}

/** In collection, the allocation slot is persisted in the server-only seed. */
export function aiVersionSlot(privateSeed: string): number {
  const separator = privateSeed.lastIndexOf(':');
  return separator === -1 ? 0 : Number(privateSeed.slice(separator + 1));
}

/** The seed's suffix freezes the ordered pair and its per-version script slots. */
export function aiVersionSchedule(privateSeed: string, paired: boolean) {
  if (paired) {
    const [pair = 0, first = 0, second = 0] = (privateSeed.split(':')[1] ?? '0')
      .split(',')
      .map(Number);
    const slots = [first, second];
    return aiVersionPair(pair).map((version, index) => ({
      version,
      hitCount: aiVersionHitCount(version, slots[index] ?? 0),
    }));
  }
  const slot = aiVersionSlot(privateSeed);
  return AI_VERSIONS.map((_, index) => {
    const version = aiVersionForRound(index * AI_VERSION_ROUNDS, slot);
    return { version, hitCount: aiVersionHitCount(version, slot) };
  });
}
