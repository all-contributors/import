import { execFileSync } from 'node:child_process';

import type { Octokit } from 'octokit';

import App, { ImportOctokit } from './octokit.ts';

/** Where the import app is installed: the all-contributors organization. */
const INSTALLATION_ID = 39496318;

/**
 * Get a token from the GitHub CLI, for local runs without app credentials.
 *
 * @returns The token.
 * @throws When `gh` isn't installed or isn't signed in.
 */
function ghAuthToken(): string {
  try {
    return execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim();
  } catch (error) {
    throw new Error(
      'Not signed in. Run `gh auth login`, or set GITHUB_APP_ID and GITHUB_PRIVATE_KEY.',
      { cause: error },
    );
  }
}

/**
 * Sign in to GitHub.
 *
 * Uses GITHUB_TOKEN if it's set. Otherwise signs in as the import app with
 * GITHUB_APP_ID and GITHUB_PRIVATE_KEY, as the workflows do. With neither,
 * uses your `gh` login.
 *
 * @returns An authenticated client.
 * @throws When there's no way to sign in.
 */
export async function signIn(): Promise<Octokit> {
  const { GITHUB_APP_ID: appId, GITHUB_PRIVATE_KEY: privateKey, GITHUB_TOKEN: token } = process.env;
  if (token) return new ImportOctokit({ auth: token });
  if (appId) {
    if (!privateKey) throw new Error("GITHUB_APP_ID is set, but GITHUB_PRIVATE_KEY isn't.");
    return new App({ appId, privateKey }).getInstallationOctokit(INSTALLATION_ID);
  }
  return new ImportOctokit({ auth: ghAuthToken() });
}
