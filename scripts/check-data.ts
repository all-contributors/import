// Check data/source-files.csv and data/removed-files.csv for mistakes.
//
// Prints every problem and fails if there are any. Doesn't change the files.
//
// Usage:
//
//   pnpm check-data

import { checkData } from '../src/check-data.ts';

const problems = await checkData();

if (problems.length > 0) {
  console.error(`Problems found in the data: ${String(problems.length)}\n`);
  for (const problem of problems) console.error(`- ${problem}`);
  process.exitCode = 1;
} else {
  console.log('No problems found in the data.');
}
