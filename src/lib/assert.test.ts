import { describe, expect, it } from 'vitest';
import { assert } from './assert';

describe('assert', () => {
  it('passes truthy values and throws the message otherwise', () => {
    expect(() => assert(1, 'nope')).not.toThrow();
    expect(() => assert(0, 'nope')).toThrow('nope');
  });
});
