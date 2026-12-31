// Cost estimate and hard cap. Prices are typed in by the owner (we cannot know current prices),
// so every figure is an estimate and is labelled as one.
export const IMAGE_TOKENS = 1600; // deliberately generous per picture

export function estimateTokens({ system = '', user = '', images = [] }, maxOutputTokens = 300) {
  const text = Math.ceil((system.length + user.length) / 3.5);
  return { input: text + images.length * IMAGE_TOKENS, output: maxOutputTokens };
}
export function costOf({ inputTokens = 0, outputTokens = 0 }, prices = {}) {
  return (inputTokens * (prices.inputPerM || 0) + outputTokens * (prices.outputPerM || 0)) / 1e6;
}
export function estimateCost(est, prices) {
  return costOf({ inputTokens: est.input, outputTokens: est.output }, prices);
}

// Tracks spend against a cap. reserve() says whether another call may start; it assumes the worst case.
export class Budget {
  // costKnown is false when the owner entered no prices. Then money cannot be counted, so only the number of requests limits the run.
  constructor(cap, prices, costKnown = true) { this.cap = cap; this.prices = prices; this.costKnown = costKnown; this.spent = 0; this.calls = 0; this.stopped = false; }
  canAfford(est) { return !this.costKnown || this.cap == null || this.spent + estimateCost(est, this.prices) <= this.cap; }
  add(usage) { if (this.costKnown) this.spent += costOf(usage, this.prices); this.calls++; }
  stop() { this.stopped = true; }
}
