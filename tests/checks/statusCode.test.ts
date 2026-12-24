import { describe, expect, it } from 'vitest';
import { checkStatusCode } from '@/lib/checks/statusCode';
import { makeContext } from './helpers';

describe('checkStatusCode', () => {
  it('passes for 2xx, warns for 3xx, fails for 404, and treats 403/429/5xx/null as not_checked (could not verify)', () => {
    expect(checkStatusCode(makeContext({ httpStatus: 200 })).status).toBe('pass');
    expect(checkStatusCode(makeContext({ httpStatus: 301 })).status).toBe('warn');
    expect(checkStatusCode(makeContext({ httpStatus: 404 })).status).toBe('fail');
    expect(checkStatusCode(makeContext({ httpStatus: 403 })).status).toBe('not_checked');
    expect(checkStatusCode(makeContext({ httpStatus: 429 })).status).toBe('not_checked');
    expect(checkStatusCode(makeContext({ httpStatus: 500 })).status).toBe('not_checked');
    expect(checkStatusCode(makeContext({ httpStatus: null })).status).toBe('not_checked');
  });
});
