import { describe, expect, it } from 'vitest';
import { engineOwn, engineOwnError } from '../../walk/engine-lines.mjs';

/** A page error as Playwright hands it on: split at the first colon, a letter lost there, and whole in its stack. */
const pageError = (line: string) => {
  const i = line.indexOf(':');
  return Object.assign(new Error(line.slice(i + 2)), { name: line.slice(0, i), stack: `${line}\n    at gy (https://maps.onlyworlds.com/assets/main.js:5:69841)` });
};
const ID = 'e89495f4-9d5c-4ca3-af09-546b8ac98a1d';
const cut = (origin: string) => `Cannot load blob:${origin}/${ID} due to access control checks.`;

describe('the line WebKit writes for a cut read of a picture the page holds', () => {
  it('is the engine’s own at the page’s own origin', () => {
    for (const at of ['https://maps.onlyworlds.com', 'http://127.0.0.1:4311', 'http://localhost:4187']) {
      expect([engineOwn('webkit', cut(at)), engineOwnError('webkit', pageError(cut(at)))], at).toEqual([true, true]);
    }
  });
  it('is read as an error at any other origin, in any other engine, and for any other address or failure', () => {
    for (const line of [cut('https://media.onlyworlds.com'), cut('https://maps.onlyworlds.com.example.org'), 'Cannot load blob:null due to access control checks.', `Cannot load https://maps.onlyworlds.com/${ID} due to access control checks.`, `Not allowed to load local resource: blob:https://maps.onlyworlds.com/${ID}`]) {
      expect([engineOwn('webkit', line), engineOwnError('webkit', pageError(line))], line).toEqual([false, false]);
    }
    expect([engineOwn('chromium', cut('https://maps.onlyworlds.com')), engineOwnError('chromium', pageError(cut('https://maps.onlyworlds.com')))]).toEqual([false, false]);
    expect(engineOwnError('webkit', new TypeError('x is not a function'))).toBe(false);
  });
});

describe('the line WebKit writes for a cut read of a picture on the media host', () => {
  const rest = '//media.onlyworlds.com/u/1/a.webp due to access control checks.';
  it('is the engine’s own, on the console and as an error split at its colon', () => {
    expect(engineOwn('webkit', `Fetch API cannot load https:${rest}`)).toBe(true);
    expect(engineOwnError('webkit', { name: 'Fetch API cannot load https', message: rest })).toBe(true);
  });
  it('is read as an error in any other engine and at any other host', () => {
    expect(engineOwn('chromium', `Fetch API cannot load https:${rest}`)).toBe(false);
    expect(engineOwn('webkit', 'Fetch API cannot load https://elsewhere.example/u/1/a.webp due to access control checks.')).toBe(false);
    expect(engineOwn('webkit', 'Fetch API cannot load https://not-media.onlyworlds.com/u/1/a.webp due to access control checks.')).toBe(false);
  });
});
