// Prints the Vitest coverage totals as a Markdown table for the GitHub job summary.
import { existsSync, readFileSync } from 'node:fs';

const file = 'coverage/coverage-summary.json';
if (!existsSync(file)) process.exit(0);

const { total } = JSON.parse(readFileSync(file, 'utf8'));
const metrics = ['lines', 'statements', 'functions', 'branches'];
console.log(
  [
    '### Coverage',
    '| Metric | % |',
    '|---|---|',
    ...metrics.map((m) => `| ${m} | ${total[m].pct}% |`),
  ].join('\n'),
);
