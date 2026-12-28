#!/usr/bin/env node

import { tmpdir } from "node:os";
import { join } from "node:path";

import run from "../index.js";
import { signIn } from "../lib/sign-in.ts";

// GitHub Actions sets GITHUB_OUTPUT. Locally, write it to a temp file
// instead of a file named "undefined" in the repo.
process.env.GITHUB_OUTPUT ??= join(tmpdir(), "import-output.txt");

await run(await signIn());
