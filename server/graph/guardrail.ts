// PoliScope describes the record; it never tells anyone what to think of a bill or how to act on it.
// The guardrail runs twice: on the question (advice is declined before any model call) and on every
// sentence the model writes (a sentence that advocates is withheld, and the answer falls back to the record).

const ADVICE_QUESTION = [
  /\bshould (i|we|you|my (representative|senator|congress(wo)?man|member)|people|voters|americans|congress|they|the senate|the house)\b.*\b(support|oppose|back|vote|pass|reject|like|favor|care|worry|sign|block|approve)\b/i,
  /\bshould (i|we)\b.*\?/i,
  /\b(is|was|are) (it|this|that|the) ?(bill|law|act|measure|resolution|proposal|policy)? (a )?(good|bad|worth|right|wrong|beneficial|harmful|fair|unfair|smart|dumb|terrible|great)\b/i,
  /\b(do|would|did) you (recommend|support|oppose|endorse|like|favor|back)\b/i,
  /\bhow should (i|we|people|voters) vote\b/i,
  /\bwho should (i|we) vote for\b/i,
  /\bwhat do you think (of|about)\b/i,
  /\bwhat('s| is) your (opinion|view|take|position)\b/i,
  /\bwhich (side|party) is (right|correct)\b/i,
  /\b(is|are) (it|this|they) (worth )?(supporting|opposing)\b/i,
];

export function isAdviceRequest(question: string): boolean {
  return ADVICE_QUESTION.some((re) => re.test(question));
}

const ADVOCACY = [
  /\byou (should|must|ought to|need to)\b/i,
  /\b(i|we) (recommend|suggest|urge|believe|think|feel)\b/i,
  /\b(voters|citizens|readers|people|americans|everyone|lawmakers) (should|must|ought to)\b/i,
  /\bcontact your (representative|senator|member)\b/i,
  /\bconsider (supporting|opposing|contacting|calling)\b/i,
  /\b(this|the|it) (bill|law|act|measure|resolution)? ?(is|was) (a )?(good|bad|great|terrible|wise|unwise|necessary|harmful|beneficial|dangerous|excellent|poor|important) (idea|bill|law|policy|step|thing|for)\b/i,
  /\b(deserves|merits) (support|passage|opposition)\b/i,
  /\b(fortunately|unfortunately|sadly|thankfully|happily|regrettably)\b/i,
  /\b(worth supporting|worth opposing|you can support|you can oppose)\b/i,
];

/** Removes quoted passages so words from bill text do not count against the writer. */
function withoutQuotes(text: string): string {
  return text.replace(/“[^”]*”/g, ' ').replace(/"[^"]*"/g, ' ').replace(/‘[^’]*’/g, ' ');
}

/** Returns the advocating phrase in a sentence the model wrote, or null when it only describes. */
export function adviceInProse(sentence: string): string | null {
  const own = withoutQuotes(sentence);
  for (const re of ADVOCACY) {
    const m = re.exec(own);
    if (m) return m[0];
  }
  return null;
}

export const DECLINE_TEXT =
  'PoliScope describes what a bill does and what the public record shows about it; whether to support it is your call to make.';
