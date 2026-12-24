import { describe, expect, it } from 'vitest';
import {
  isBlockedIp,
  isIpInCidr,
  resolveAndValidateHost,
  UrlValidationError,
  validateAndNormalizeUrl,
} from '@/lib/security/urlValidator';

describe('urlValidator', () => {
  it('allows valid http and https URLs and strips hash fragments', () => {
    expect(validateAndNormalizeUrl('https://example.com/path?a=1#section').toString()).toBe(
      'https://example.com/path?a=1'
    );
    expect(validateAndNormalizeUrl('http://example.com').toString()).toBe('http://example.com/');
  });

  it('rejects non-http(s) protocols and embedded credentials', () => {
    expect(() => validateAndNormalizeUrl('file:///etc/passwd')).toThrow(UrlValidationError);
    expect(() => validateAndNormalizeUrl('javascript:alert(1)')).toThrow(UrlValidationError);
    expect(() => validateAndNormalizeUrl('ftp://example.com/file')).toThrow(UrlValidationError);
    expect(() => validateAndNormalizeUrl('https://user:pass@example.com')).toThrow(
      UrlValidationError
    );
  });

  it('blocks private, loopback, link-local, metadata, CGNAT, and IPv4-mapped IPv6 addresses', () => {
    const blocked = [
      '127.0.0.1',
      '127.255.255.254',
      '10.0.0.1',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '::1',
      '::',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:10.0.0.5',
      '64:ff9b::127.0.0.1',
      '2002:7f00:0001::',
      '2001:db8::1',
      '2001::1',
    ];
    for (const ip of blocked) {
      expect(isBlockedIp(ip), `expected ${ip} to be blocked`).toBe(true);
    }

    const allowed = ['93.184.216.34', '1.1.1.1', '8.8.8.8', '172.32.0.1', '2606:2800:220:1:248:1893:25c8:1946'];
    for (const ip of allowed) {
      expect(isBlockedIp(ip), `expected ${ip} to be allowed`).toBe(false);
    }
  });

  it('blocks dangerous hostnames directly', () => {
    expect(() => validateAndNormalizeUrl('http://localhost:3000')).toThrow(UrlValidationError);
    expect(() => validateAndNormalizeUrl('http://metadata.google.internal/computeMetadata/v1')).toThrow(
      UrlValidationError
    );
    expect(() => validateAndNormalizeUrl('http://internal.service.local')).toThrow(
      UrlValidationError
    );
    expect(() => validateAndNormalizeUrl('http://[::1]/')).toThrow(UrlValidationError);
    expect(() => validateAndNormalizeUrl('http://169.254.169.254/latest/meta-data/')).toThrow(
      UrlValidationError
    );
  });

  it('fails closed if ANY resolved DNS record is private or blocked', async () => {
    await expect(
      resolveAndValidateHost('dual.example.com', async () => [
        { address: '93.184.216.34', family: 4 },
        { address: '10.0.0.2', family: 4 },
      ])
    ).rejects.toMatchObject({ code: 'BLOCKED_IP' });
  });

  it('matches IPv4, IPv6, and IPv4-mapped IPv6 addresses against CIDRs', () => {
    expect(isIpInCidr('10.1.2.3', '10.0.0.0/8')).toBe(true);
    expect(isIpInCidr('10.1.2.3', '192.168.0.0/16')).toBe(false);
    expect(isIpInCidr('::ffff:10.1.2.3', '10.0.0.0/8')).toBe(true);
    expect(isIpInCidr('2001:4860:4860::8888', '2001:4860::/32')).toBe(true);
    expect(isIpInCidr('127.0.0.1', '127.0.0.1')).toBe(true);
  });
});
