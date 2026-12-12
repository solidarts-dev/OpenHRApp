import fs from 'fs';
import path from 'path';
import { describe, it, expect } from 'vitest';
import { isTyping } from '../utils/isTyping';

describe('forced updates', () => {
  it('the worker takes over as soon as a new version installs', () => {
    const sw = fs.readFileSync(path.resolve(__dirname, '../sw.ts'), 'utf8');
    expect(sw).toMatch(/addEventListener\('install'[\s\S]*?self\.skipWaiting\(\)/);
    expect(sw).toContain('clientsClaim()');
  });

  it('waits while someone is typing', () => {
    document.body.innerHTML = '<input id="t" type="text"><textarea id="a"></textarea><button id="b">x</button>';
    (document.getElementById('b') as HTMLElement).focus();
    expect(isTyping()).toBe(false);
    (document.getElementById('t') as HTMLElement).focus();
    expect(isTyping()).toBe(true);
    (document.getElementById('a') as HTMLElement).focus();
    expect(isTyping()).toBe(true);
  });
});
