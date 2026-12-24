import { describe, expect, it, vi } from 'vitest';
import {
  buildBitcoinPaymentUri,
  getExplorerTxUrl,
  isValidBtcAmountString,
  normalizeTxid,
  validateBitcoinAddress,
} from '@/lib/security/bitcoinAddress';
import {
  detectImageMime,
  validateSafeFilename,
} from '@/lib/security/paymentProofStorage';
import { clearBtcRateCache, getBtcInrExchangeRate } from '@/lib/services/btcPrice';

describe('Manual Bitcoin payment validation, QR URI, storage, and exchange rate', () => {
  it('validates Bitcoin addresses strictly per network and rejects private keys/seed phrases', () => {
    expect(
      validateBitcoinAddress('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', 'mainnet').valid
    ).toBe(true);
    expect(
      validateBitcoinAddress('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa', 'mainnet').valid
    ).toBe(true);
    // Reject wrong network
    expect(
      validateBitcoinAddress('tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx', 'mainnet').valid
    ).toBe(false);
    expect(
      validateBitcoinAddress('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', 'testnet').valid
    ).toBe(false);
    // Reject seed phrase / spaces
    expect(
      validateBitcoinAddress('word1 word2 word3 word4 word5 word6 word7 word8 word9 word10 word11 word12', 'mainnet').valid
    ).toBe(false);
    // Reject xprv / WIF
    expect(
      validateBitcoinAddress('xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi', 'mainnet').valid
    ).toBe(false);
  });

  it('validates 64-hex TXIDs, BTC amounts, BIP-21 URIs, and mempool explorer URLs', () => {
    const validTxid = 'A'.repeat(64);
    expect(normalizeTxid(validTxid)).toBe('a'.repeat(64));
    expect(normalizeTxid('not-a-txid')).toBeNull();
    expect(normalizeTxid('a'.repeat(63))).toBeNull();

    expect(isValidBtcAmountString('0.00125000')).toBe(true);
    expect(isValidBtcAmountString('0')).toBe(false);
    expect(isValidBtcAmountString('-0.5')).toBe(false);
    expect(isValidBtcAmountString('0.123456789')).toBe(false);

    const uri = buildBitcoinPaymentUri({
      address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
      amountBtc: '0.00100000',
      label: 'SEO Doctor',
      message: 'SEOD-20261224-ABCD1234',
    });
    expect(uri).toContain('bitcoin:bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4?');
    expect(uri).toContain('amount=0.00100000');

    expect(getExplorerTxUrl(validTxid, 'mainnet')).toBe(
      `https://mempool.space/tx/${'a'.repeat(64)}`
    );
    expect(getExplorerTxUrl(validTxid, 'testnet')).toBe(
      `https://mempool.space/testnet/tx/${'a'.repeat(64)}`
    );
    expect(getExplorerTxUrl(validTxid, 'regtest')).toBeNull();
  });

  it('validates screenshot magic bytes for JPG, PNG, and WebP and rejects unsafe files', () => {
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]);
    const fakeSvg = Buffer.from('<svg onload=alert(1)></svg>');

    expect(detectImageMime(jpg)).toBe('image/jpeg');
    expect(detectImageMime(png)).toBe('image/png');
    expect(detectImageMime(webp)).toBe('image/webp');
    expect(detectImageMime(fakeSvg)).toBeNull();

    expect(validateSafeFilename('550e8400-e29b-41d4-a716-446655440000.png')).toBe(true);
    expect(validateSafeFilename('../../etc/passwd')).toBe(false);
    expect(validateSafeFilename('shell.php.png')).toBe(false);
  });

  it('fetches BTC/INR rate with fallback and fails cleanly instead of fabricating rates', async () => {
    clearBtcRateCache();

    const coinbaseFallbackFetch = vi.fn(async (url: string | URL | Request) => {
      if (String(url).includes('coingecko')) {
        return new Response('rate limited', { status: 429 });
      }
      return new Response(JSON.stringify({ data: { amount: '8250000.50' } }), { status: 200 });
    });

    const q = await getBtcInrExchangeRate({
      fetchImpl: coinbaseFallbackFetch as unknown as typeof fetch,
      bypassCache: true,
    });
    expect(q.source).toBe('coinbase');
    expect(q.rateInrPerBtc).toBeCloseTo(8250000.5, 2);

    const allFailFetch = vi.fn(async () => new Response('down', { status: 503 }));
    await expect(
      getBtcInrExchangeRate({
        fetchImpl: allFailFetch as unknown as typeof fetch,
        bypassCache: true,
      })
    ).rejects.toThrow(/temporarily unavailable/i);
  });
});
