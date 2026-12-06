import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadTemplate, resetTemplateCache } from '../src/services/renderer.js';

const page = (bundle: string) => `<html><head><!--ps:head--></head><body><script src="/assets/${bundle}"></script></body></html>`;

describe('loadTemplate', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resetTemplateCache();
  });

  it('picks up a new web build after the refresh interval and keeps the last good copy on failure', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetchMock = vi.fn().mockResolvedValue(new Response(page('index-old.js')));
    vi.stubGlobal('fetch', fetchMock);

    expect(await loadTemplate(undefined, 'https://example.test')).toContain('index-old.js');

    fetchMock.mockResolvedValue(new Response(page('index-new.js')));
    expect(await loadTemplate(undefined, 'https://example.test')).toContain('index-old.js');
    vi.advanceTimersByTime(61_000);
    expect(await loadTemplate(undefined, 'https://example.test')).toContain('index-new.js');

    fetchMock.mockRejectedValue(new Error('offline'));
    vi.advanceTimersByTime(61_000);
    expect(await loadTemplate(undefined, 'https://example.test')).toContain('index-new.js');
  });
});
