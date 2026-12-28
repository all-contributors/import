import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkConfigContent } from './check-config-content.ts';

test('a config with a projectName and contributors is a real config', () => {
  const text = JSON.stringify({ projectName: 'site', contributors: [{ login: 'jane' }] });
  assert.equal(checkConfigContent(text), null);
});

test("a file that couldn't be read is unreadable", () => {
  assert.equal(checkConfigContent(null), 'unreadable');
  assert.equal(checkConfigContent(undefined), 'unreadable');
});

test('broken JSON, such as a trailing comma, is invalid-json', () => {
  assert.equal(checkConfigContent('{"projectName": "site", "contributors": [],}'), 'invalid-json');
  assert.equal(checkConfigContent('undefined'), 'invalid-json');
});

test("JSON that isn't an object is invalid-json", () => {
  assert.equal(checkConfigContent('[]'), 'invalid-json');
  assert.equal(checkConfigContent('null'), 'invalid-json');
});

test('a blank template with no projectName is no-project-name', () => {
  assert.equal(
    checkConfigContent(JSON.stringify({ contributors: [{ login: 'jane' }] })),
    'no-project-name',
  );
  assert.equal(
    checkConfigContent(JSON.stringify({ projectName: ' ', contributors: [{ login: 'jane' }] })),
    'no-project-name',
  );
});

test('a config with no contributors is empty-contributors', () => {
  assert.equal(
    checkConfigContent(JSON.stringify({ projectName: 'site', contributors: [] })),
    'empty-contributors',
  );
  assert.equal(checkConfigContent(JSON.stringify({ projectName: 'site' })), 'empty-contributors');
});
