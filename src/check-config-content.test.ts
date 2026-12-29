import { describe, expect, it } from 'vitest';

import { checkConfigContent } from './check-config-content.ts';

describe(checkConfigContent, () => {
  it('returns null for a config with a projectName and contributors', () => {
    const text = JSON.stringify({ projectName: 'site', contributors: [{ login: 'jane' }] });
    expect(checkConfigContent(text)).toBeNull();
  });

  it("returns unreadable when the file couldn't be read", () => {
    expect(checkConfigContent(null)).toBe('unreadable');
    expect(checkConfigContent(undefined)).toBe('unreadable');
  });

  it('returns invalid-json for broken JSON, such as a trailing comma', () => {
    expect(checkConfigContent('{"projectName": "site", "contributors": [],}')).toBe('invalid-json');
    expect(checkConfigContent('undefined')).toBe('invalid-json');
  });

  it("returns invalid-json for JSON that isn't an object", () => {
    expect(checkConfigContent('[]')).toBe('invalid-json');
    expect(checkConfigContent('null')).toBe('invalid-json');
  });

  it('returns no-project-name for a blank template', () => {
    expect(checkConfigContent(JSON.stringify({ contributors: [{ login: 'jane' }] }))).toBe(
      'no-project-name',
    );
    expect(
      checkConfigContent(JSON.stringify({ projectName: ' ', contributors: [{ login: 'jane' }] })),
    ).toBe('no-project-name');
  });

  it('returns empty-contributors for a config with no contributors', () => {
    expect(checkConfigContent(JSON.stringify({ projectName: 'site', contributors: [] }))).toBe(
      'empty-contributors',
    );
    expect(checkConfigContent(JSON.stringify({ projectName: 'site' }))).toBe('empty-contributors');
  });
});
