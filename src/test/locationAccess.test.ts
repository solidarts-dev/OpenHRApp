import { describe, it, expect } from 'vitest';
import { permissionFromError, isBlocked } from '../utils/locationAccess';

describe('mandatory location', () => {
  it('only a refusal counts as denied', () => {
    expect(permissionFromError(1)).toBe('denied');
    expect(permissionFromError(2)).toBe('granted');
    expect(permissionFromError(3)).toBe('granted');
  });
  it('blocks the app until location is allowed', () => {
    expect(isBlocked('granted')).toBe(false);
    for (const a of ['checking', 'prompt', 'denied', 'unsupported'] as const) expect(isBlocked(a)).toBe(true);
  });
});
