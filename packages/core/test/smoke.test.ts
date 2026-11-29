import { describe, it, expect } from 'vitest';
import { CORE_VERSION, createBoard } from '../src/index.js';

describe('core skeleton', () => {
  it('exposes a version', () => {
    expect(CORE_VERSION).toBe('0.1.0');
  });

  it('creates a board', () => {
    const b = createBoard('Test board');
    expect(b.name).toBe('Test board');
    expect(b.id).toBeTruthy();
  });
});
