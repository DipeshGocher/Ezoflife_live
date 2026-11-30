import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const jsonResponse = (body, status = 200) => ({ status, ok: status < 400, json: async () => body });
const htmlResponse = (status) => ({ status, ok: false, json: async () => { throw new SyntaxError('Unexpected token <'); } });
const hangingFetch = () => (url, init) => new Promise((resolve, reject) => {
  init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
});

let fetchMock;
let api;
beforeEach(async () => {
  vi.useFakeTimers();
  fetchMock = vi.fn();
  vi.resetModules();
  // api.js wraps window.fetch when it loads, so the mock must be in place before it is imported
  window.fetch = fetchMock;
  api = await import('./api');
});
afterEach(() => { vi.useRealTimers(); });

describe('requestOtp (safe to repeat)', () => {
  it('returns the server answer on the first try, with the right request', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'OTP sent successfully' }));
    const result = await api.authApi.requestOtp('9990001111', 'WhatsApp', 'login', { role: 'Admin' });
    expect(result).toEqual({ message: 'OTP sent successfully' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/auth\/request-otp$/);
    expect(JSON.parse(init.body)).toMatchObject({ phone: '9990001111', channel: 'WhatsApp', mode: 'login', role: 'Admin' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('a sleeping server (502/503/504) is retried once and then succeeds', async () => {
    for (const status of [502, 503, 504]) {
      fetchMock.mockReset();
      fetchMock.mockResolvedValueOnce(htmlResponse(status)).mockResolvedValueOnce(jsonResponse({ message: 'OTP sent successfully' }));
      const promise = api.authApi.requestOtp('9990001111', 'WhatsApp', 'login');
      await vi.advanceTimersByTimeAsync(1500);
      expect((await promise).message, String(status)).toBe('OTP sent successfully');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    }
  });

  it('a dropped connection is retried once', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(jsonResponse({ message: 'OTP sent successfully' }));
    const promise = api.authApi.requestOtp('9990001111', 'WhatsApp', 'login');
    await vi.advanceTimersByTimeAsync(1500);
    expect((await promise).message).toBe('OTP sent successfully');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('gives up after the one retry and reports it (never loops)', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const promise = api.authApi.requestOtp('9990001111', 'WhatsApp', 'login');
    const assertion = expect(promise).rejects.toThrow('Failed to fetch');
    await vi.advanceTimersByTimeAsync(5000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('a request that never answers is stopped after 25s with a clear message, instead of spinning for ever', async () => {
    fetchMock.mockImplementation(hangingFetch());
    const promise = api.authApi.requestOtp('9990001111', 'WhatsApp', 'login');
    await vi.advanceTimersByTimeAsync(25000 + 1500 + 25000 + 100);
    const result = await promise;
    expect(result.timedOut).toBe(true);
    expect(result.message).toMatch(/taking too long/i);
    expect(fetchMock).toHaveBeenCalledTimes(2); // first try + the one retry
  });

  it('a proxy error page (HTML) becomes a readable message, not a crash', async () => {
    fetchMock.mockResolvedValue(htmlResponse(500));
    const result = await api.authApi.requestOtp('9990001111', 'WhatsApp', 'login');
    expect(result.message).toMatch(/starting up/i);
  });

  it('real answers from the server are never retried (wrong number, not registered)', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ message: 'Your number is not registered' }, 404));
    const result = await api.authApi.requestOtp('9990001111', 'WhatsApp', 'login');
    expect(result.message).toBe('Your number is not registered');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('the demo number works offline', async () => {
    expect(await api.authApi.requestOtp('9999999999', 'WhatsApp', 'login')).toMatchObject({ message: 'OTP sent successfully', mock: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('verifyOtp (never repeated automatically)', () => {
  it('a 502 is shown as a message, and the request is not sent a second time (the code could already be used up)', async () => {
    fetchMock.mockResolvedValue(htmlResponse(502));
    const result = await api.authApi.verifyOtp('9990001111', '123456');
    expect(result.message).toMatch(/starting up/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a dropped connection throws once, with no silent second attempt', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(api.authApi.verifyOtp('9990001111', '123456')).rejects.toThrow('Failed to fetch');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a timeout says so', async () => {
    fetchMock.mockImplementation(hangingFetch());
    const promise = api.authApi.verifyOtp('9990001111', '123456');
    await vi.advanceTimersByTimeAsync(25100);
    expect((await promise).timedOut).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('"server is waking up" signal', () => {
  it('fires only when a login request is slow, and is cleared when it finishes', async () => {
    const events = [];
    const onSlow = () => events.push('slow');
    const onDone = () => events.push('done');
    window.addEventListener(api.AUTH_SLOW_EVENT, onSlow);
    window.addEventListener(api.AUTH_DONE_EVENT, onDone);

    // a fast request: no slow event
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'OTP sent successfully' }));
    await api.authApi.requestOtp('9990001111', 'WhatsApp', 'login');
    expect(events).toEqual(['done']);

    // a slow request
    events.length = 0;
    let finish;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve(jsonResponse({ message: 'OTP sent successfully' })); }));
    const promise = api.authApi.requestOtp('9990001111', 'WhatsApp', 'login');
    await vi.advanceTimersByTimeAsync(4100);
    expect(events).toEqual(['slow']);
    finish();
    await promise;
    expect(events).toEqual(['slow', 'done']);

    window.removeEventListener(api.AUTH_SLOW_EVENT, onSlow);
    window.removeEventListener(api.AUTH_DONE_EVENT, onDone);
  });
});

describe('warmUpServer', () => {
  it('pings the health endpoint in the background, and at most once a minute', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ status: 'ok' }));
    api.warmUpServer();
    api.warmUpServer();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/health\?deep=1$/);
    await vi.advanceTimersByTimeAsync(61000);
    api.warmUpServer();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never throws, even when the server is down', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(() => api.warmUpServer()).not.toThrow();
    await vi.advanceTimersByTimeAsync(10);
  });
});
