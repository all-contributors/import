// Check the yearly files in data/contributions/ for mistakes.
//
// Prints every problem and fails if there are any. Doesn't change the files.
//
// Usage:
//
//   pnpm check-contributions

import { checkContributions } from '../src/check-contributions.ts';
import { CONTRIBUTIONS_DIR } from '../src/constants.ts';

const problems = await checkContributions(CONTRIBUTIONS_DIR);

if (problems.length > 0) {
  console.error(`Problems found in the credits: ${String(problems.length)}\n`);
  for (const problem of problems) console.error(`- ${problem}`);
  process.exitCode = 1;
} else {
  console.log('No problems found in the credits.');
}
