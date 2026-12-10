// Scorecards share the turn engine, but use their own hands and upper bonus.
const hand = (id, name, desc, rule) => ({ id, name, desc, section: 'lower', ...rule });
const groups = (id, name, desc, ...sizes) => hand(id, name, desc, { kind: 'groups', sizes });
const straight = (id, name, desc, start, end, points) =>
  hand(id, name, desc, { kind: 'fixedStraight', start, end, points });

export const EXTRA_CATEGORIES = [
  groups('pair', 'Pair', 'Two matching dice — sum of the highest pair', 2),
  groups('two-pairs', 'Two Pairs', 'Two distinct pairs — sum of those dice', 2, 2),
  groups('three-pairs', 'Three Pairs', 'Three distinct pairs — sum of those dice', 2, 2, 2),
  groups('nordic-three', 'Triple', 'Three matching dice — sum of those dice', 3),
  groups('nordic-four', 'Quadruple', 'Four matching dice — sum of those dice', 4),
  groups('nordic-five', 'Quintuple', 'Five matching dice — sum of those dice', 5),
  groups('nordic-house', 'Full House', 'A triple and a distinct pair — sum of those dice', 3, 2),
  groups('villa', 'Twin Triples', 'Two distinct triples — sum of those dice', 3, 3),
  groups('tower', 'Tower', 'A quadruple and a distinct pair — sum of those dice', 4, 2),
  straight('low-straight', 'Low Straight', 'Faces 1, 2, 3, 4, 5 — 15', 1, 5, 15),
  straight('high-straight', 'High Straight', 'Faces 2, 3, 4, 5, 6 — 20', 2, 6, 20),
  straight('full-straight', 'Full Straight', 'All six faces — 21', 1, 6, 21),
  hand('nordic-five-match', 'Snowbound', 'Five matching dice — 50', { kind: 'ofKind', n: 5, points: 50 }),
  hand('nordic-six-match', 'Whiteout', 'Six matching dice — 100', { kind: 'ofKind', n: 6, points: 100 }),
  hand('even-snow', 'Even Shelf', 'Add the even dice', { kind: 'parity', parity: 0 }),
  hand('odd-snow', 'Odd Shelf', 'Add the odd dice', { kind: 'parity', parity: 1 }),
  hand('star-points', 'Star Points', 'Five different faces — 45', { kind: 'distinct', n: 5, points: 45 }),
  hand('star-cluster', 'Star Cluster', 'At least four dice with a face of 4 or more — 25', { kind: 'high', n: 4, points: 25 }),
];

const upper = ['kindling', 'embers', 'flames', 'timbers', 'beams', 'peaks'];
const nordic = ['pair', 'two-pairs', 'nordic-three', 'nordic-four', 'low-straight', 'high-straight', 'nordic-house'];
const card = (id, name, description, boxes, rules = {}) => ({
  id, name, description, boxes, diceCount: 5, bonusAt: 63, bonus: 35, soloTarget: 200,
  bankRolls: false, solo: false, ...rules,
});

export const CARDS = [
  card('american', 'American', 'The 13-box lodge card with fixed points for straights and Full Lodge.', null),
  card('scandinavian', 'Scandinavian', 'Five dice, pairs and set totals. Score 63 upstairs for a 50-point bonus.',
    [...upper, ...nordic, 'open-snow', 'nordic-five-match'], { bonus: 50 }),
  card('maxi', 'Maxi', 'Six dice and a 20-box card. Save unused rolls for later turns.',
    [...upper, 'pair', 'two-pairs', 'three-pairs', 'nordic-three', 'nordic-four', 'nordic-five',
      'low-straight', 'high-straight', 'full-straight', 'nordic-house', 'villa', 'tower', 'open-snow', 'nordic-six-match'],
    { diceCount: 6, bonusAt: 84, bonus: 100, bankRolls: true, soloTarget: 300 }),
  card('solitaire', 'Solitaire', 'A solo sprint. Chase 125 points across eight boxes.',
    ['embers', 'flames', 'timbers', 'peaks', 'full-lodge', 'ridge-path', 'summit-trail', 'open-snow'],
    { bonusAt: 45, bonus: 20, soloTarget: 125, solo: true }),
  card('bingo', 'Bingo', 'Work through a nine-box card. Every completed line of positive scores adds 10 points.',
    ['kindling', 'embers', 'flames', 'even-snow', 'pair', 'odd-snow', 'triple-hearth', 'ridge-path', 'open-snow'],
    { bonus: 0, soloTarget: 125 }),
  card('stars', 'Stars', 'Fill eight boxes, including two new hands for different faces and high dice.',
    ['flames', 'beams', 'peaks', 'star-points', 'star-cluster', 'summit-trail', 'avalanche', 'open-snow'],
    { bonusAt: 42, bonus: 20, soloTarget: 140 }),
];

export const getCard = (id) => CARDS.find((c) => c.id === (id ?? 'american')) ?? null;

const bingoLines = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
export function bingoBonus(scores) {
  const boxes = getCard('bingo').boxes;
  return 10 * bingoLines.filter((line) => line.every((i) => scores[boxes[i]] > 0)).length;
}

// Choose distinct faces for the groups and maximize the sum of the dice used.
export function groupScore(counts, sizes, group = 0, used = 0) {
  if (group === sizes.length) return 0;
  const size = sizes[group];
  let best = -Infinity;
  for (let face = 1; face <= 6; face++) {
    if (counts[face] < size || (used & (1 << face))) continue;
    best = Math.max(best, face * size + groupScore(counts, sizes, group + 1, used | (1 << face)));
  }
  return best;
}
