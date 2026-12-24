#!/usr/bin/env node

process.exitCode = 1;

import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

import run from "../index.js";
import App, { ImportOctokit } from "../lib/octokit.js";

/**
 * Get a token from the GitHub CLI, for local runs without app credentials.
 *
 * @returns {string | undefined} The token, or undefined if `gh` isn't
 *   installed or isn't signed in.
 */
function ghAuthToken() {
  try {
    return execFileSync("gh", ["auth", "token"], { encoding: "utf8" }).trim();
  } catch {
    return undefined;
  }
}

// Locally, fall back to your `gh` login when no app credentials are set
if (!process.env.GITHUB_TOKEN && !process.env.GITHUB_APP_ID) {
  process.env.GITHUB_TOKEN = ghAuthToken();
  if (!process.env.GITHUB_TOKEN) {
    console.error("Not signed in. Run `gh auth login`, or set GITHUB_APP_ID and GITHUB_PRIVATE_KEY.");
    process.exit(1);
  }
}

// GitHub Actions sets GITHUB_OUTPUT. Locally, write it to a temp file
// instead of a file named "undefined" in the repo.
process.env.GITHUB_OUTPUT ??= join(tmpdir(), "import-output.txt");

/**
 * Sign in with a personal token for local runs, or as the import app.
 *
 * With GITHUB_TOKEN set (for example from `gh auth token`), every request
 * uses that token. Otherwise it signs in as the import app with
 * GITHUB_APP_ID and GITHUB_PRIVATE_KEY, as the workflows do.
 *
 * @returns {any} An object with the `getInstallationOctokit` method run() uses.
 */
function createApp() {
  if (process.env.GITHUB_TOKEN) {
    const octokit = new ImportOctokit({ auth: process.env.GITHUB_TOKEN });
    return { getInstallationOctokit: async () => octokit };
  }
  return new App({
    appId: process.env.GITHUB_APP_ID,
    privateKey: process.env.GITHUB_PRIVATE_KEY,
  });
}

const app = createApp();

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
