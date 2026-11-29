const [, , referenceText = '', hypothesisText = ''] = process.argv;

function words(text) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/u).filter(Boolean);
}

const reference = words(referenceText);
const hypothesis = words(hypothesisText);
const table = Array.from({ length: reference.length + 1 }, (_, row) =>
  Array.from({ length: hypothesis.length + 1 }, (_, column) => ({ cost: 0, substitutions: 0, deletions: 0, insertions: 0 })));

for (let row = 1; row <= reference.length; row += 1) {
  table[row][0] = { cost: row, substitutions: 0, deletions: row, insertions: 0 };
}
for (let column = 1; column <= hypothesis.length; column += 1) {
  table[0][column] = { cost: column, substitutions: 0, deletions: 0, insertions: column };
}

for (let row = 1; row <= reference.length; row += 1) {
  for (let column = 1; column <= hypothesis.length; column += 1) {
    if (reference[row - 1] === hypothesis[column - 1]) {
      table[row][column] = table[row - 1][column - 1];
      continue;
    }
    const substitution = table[row - 1][column - 1];
    const deletion = table[row - 1][column];
    const insertion = table[row][column - 1];
    const candidates = [
      { ...substitution, cost: substitution.cost + 1, substitutions: substitution.substitutions + 1 },
      { ...deletion, cost: deletion.cost + 1, deletions: deletion.deletions + 1 },
      { ...insertion, cost: insertion.cost + 1, insertions: insertion.insertions + 1 },
    ];
    table[row][column] = candidates.sort((left, right) => left.cost - right.cost)[0];
  }
}

const result = table[reference.length][hypothesis.length];
const wer = reference.length ? result.cost / reference.length : 0;
console.log(JSON.stringify({
  referenceWords: reference.length,
  substitutions: result.substitutions,
  deletions: result.deletions,
  insertions: result.insertions,
  wer,
  werPercent: `${(wer * 100).toFixed(2)}%`,
}, null, 2));
