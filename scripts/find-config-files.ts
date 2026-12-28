// Search GitHub for new .all-contributorsrc files.
//
// Adds new files to data/source-files.csv, and copies of known files to
// data/removed-files.csv. The Find config files workflow runs this weekly.
//
// Usage (signs in with your `gh` login unless app credentials are set):
//
//   pnpm find-files

import { appendFile } from 'node:fs/promises';

import pino from 'pino';

import { findConfigFiles } from '../lib/find-config-files.ts';
import { signIn } from '../lib/sign-in.ts';

const summary = await findConfigFiles(await signIn(), pino().child({ name: 'main' }));

// the workflow uses this to fail after it pushes the good files
if (process.env.GITHUB_OUTPUT) {
  await appendFile(
    process.env.GITHUB_OUTPUT,
    `skipped_invalid=${String(summary.skippedInvalid)}\n`,
  );
}
