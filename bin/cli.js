#!/usr/bin/env node

process.exitCode = 1;

import run from "../index.js";
import App from "../lib/octokit.js";

const app = new App({
  appId: process.env.GITHUB_APP_ID,
  privateKey: process.env.GITHUB_PRIVATE_KEY,
});

// --search-only: only look for new .all-contributorsrc files
// --credits-only: only recheck known files for new credits
const searchOnly = process.argv.includes("--search-only");
const creditsOnly = process.argv.includes("--credits-only");

run(app, undefined, { searchOnly, creditsOnly }).then(
  () => {
    process.exitCode = 0;
  },
  (error) => console.error(error)
);
