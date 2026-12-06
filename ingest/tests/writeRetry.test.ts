import { describe, expect, it } from 'vitest';
import { withWriteRetry } from '../src/jobs/load.js';

const noSleep = async () => undefined;

describe('withWriteRetry', () => {
  it('retries Cosmos lock deadlocks until the write succeeds', async () => {
    let calls = 0;
    const result = await withWriteRetry(async () => {
      if (++calls < 3) throw new Error('Could not acquire lock for operation due to deadlock');
      return 'ok';
    }, 6, noSleep);
    expect(result).toBe('ok');
    expect(calls).toBe(3);
  });

  it('retries Cosmos ExceededTimeLimit command timeouts', async () => {
    let calls = 0;
    const result = await withWriteRetry(async () => {
      if (++calls < 2) {
        throw new Error(
          'The command being executed was terminated due to a command timeout. This may be due to concurrent transactions.',
        );
      }
      return 'ok';
    }, 6, noSleep);
    expect(result).toBe('ok');
    expect(calls).toBe(2);
  });

  it('does not retry non-transient errors', async () => {
    let calls = 0;
    await expect(
      withWriteRetry(async () => {
        calls++;
        throw new Error('E11000 duplicate key error');
      }, 6, noSleep),
    ).rejects.toThrow(/duplicate key/);
    expect(calls).toBe(1);
  });
});
