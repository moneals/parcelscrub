import { describe, expect, it } from 'vitest';
import { isTransientDbError, retryTransient } from '../src/utils/transient.js';

const named = (name: string, message = 'x', code?: number) => Object.assign(new Error(message), { name, code });

describe('retryTransient', () => {
  it('retries transient database errors and returns the eventual result', async () => {
    let calls = 0;
    const result = await retryTransient(async () => {
      if (++calls < 3) throw named('MongoServerError', '[ActivityId=1] An unexpected internal error has occurred.');
      return 'ok';
    }, [0, 0]);
    expect(result).toBe('ok');
    expect(calls).toBe(3);
  });

  it('does not retry application errors and gives up after the last delay', async () => {
    let calls = 0;
    await expect(retryTransient(async () => { calls++; throw new Error('Building not found'); }, [0, 0])).rejects.toThrow('not found');
    expect(calls).toBe(1);
    calls = 0;
    await expect(retryTransient(async () => { calls++; throw named('MongoServerSelectionError'); }, [0, 0])).rejects.toThrow();
    expect(calls).toBe(3);
  });

  it('classifies driver failures but not query errors', () => {
    expect(isTransientDbError(named('MongoNetworkError'))).toBe(true);
    expect(isTransientDbError(named('MongoServerError', 'not primary', 10107))).toBe(true);
    expect(isTransientDbError(named('MongoServerError', 'E11000 duplicate key', 11000))).toBe(false);
    expect(isTransientDbError(new Error('timed out'))).toBe(false);
  });
});
