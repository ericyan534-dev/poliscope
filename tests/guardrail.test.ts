import { describe, expect, it } from 'vitest';
import { adviceInProse, isAdviceRequest } from '../server/graph/guardrail.ts';

describe('isAdviceRequest', () => {
  const advice = [
    'Should I support it?',
    'should i vote for this bill',
    'Should my senator vote yes on H.R. 7521?',
    'Is this bill good for America?',
    'Is it a bad law?',
    'Do you recommend supporting the Inflation Reduction Act?',
    'Would you oppose it?',
    'How should I vote on the insulin cap?',
    'What do you think of this bill?',
    'Should Congress pass it?',
    'Which party is right about this bill?',
  ];
  const descriptive = [
    'What changed in the Inflation Reduction Act between the House and the Senate?',
    'Who lobbied on this bill, and who funds its sponsors?',
    'What bills in this Congress deal with insulin prices?',
    'Has it passed either chamber?',
    'What does the bill say the Secretary should do?',
    'Who supports this bill in Congress?',
    'Which senators voted for it?',
    'What is H.R. 5376?',
  ];
  it.each(advice)('declines "%s"', (q) => expect(isAdviceRequest(q)).toBe(true));
  it.each(descriptive)('answers "%s"', (q) => expect(isAdviceRequest(q)).toBe(false));
});

describe('adviceInProse', () => {
  it('finds advocacy in the model’s own words', () => {
    expect(adviceInProse('You should contact your representative about it [1].')).not.toBeNull();
    expect(adviceInProse('I recommend supporting this bill [2].')).not.toBeNull();
    expect(adviceInProse('This bill is a good idea for families [1].')).not.toBeNull();
    expect(adviceInProse('Voters should weigh the costs [3].')).not.toBeNull();
    expect(adviceInProse('Fortunately, the cap took effect in 2023 [1].')).not.toBeNull();
  });

  it('ignores the same words inside quoted bill text and in descriptive statements', () => {
    expect(adviceInProse('Its title says Congress “should renegotiate the extradition treaty” [1].')).toBeNull();
    expect(adviceInProse('The resolution states that “the President should act” [2].')).toBeNull();
    expect(adviceInProse('The bill directs that the Secretary shall negotiate prices [1].')).toBeNull();
    expect(adviceInProse('The Senate passed it 51 to 50 [3].')).toBeNull();
    expect(adviceInProse('Supporters say it lowers costs, according to the sponsor’s statement [2].')).toBeNull();
  });
});

import { focusOf } from '../server/graph/graph.ts';

describe('focusOf', () => {
  it('reads money questions as money and spending provisions as content', () => {
    expect(focusOf('Who lobbied on this bill, and who funds its sponsors?').influence).toBe(true);
    expect(focusOf('What does the CHIPS and Science Act fund?').influence).toBe(false);
    expect(focusOf('What changed between the House and the Senate?').versions).toBe(true);
  });
});
