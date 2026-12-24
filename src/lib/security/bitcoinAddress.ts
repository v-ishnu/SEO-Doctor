import type { BitcoinNetwork } from '@/lib/models/ManualPayment';

const TXID_REGEX = /^[0-9a-fA-F]{64}$/;
const BASE58_CHARS = /^[1-9A-HJ-NP-Za-km-z]+$/;
const BECH32_CHARS = /^[023456789acdefghjklmnpqrstuvwxyz]+$/;

// Basic secret/key leak guards so an admin can never accidentally save a private key or seed phrase.
const WIF_LIKE_REGEX = /^[5KLc9][1-9A-HJ-NP-Za-km-z]{50,51}$/;
const XPRV_LIKE_REGEX = /^(xprv|yprv|zprv|tprv|vprv)/i;

export function normalizeTxid(raw: string): string | null {
  const trimmed = raw.trim();
  if (!TXID_REGEX.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

export function isValidBtcAmountString(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d{1,8})?$/.test(trimmed)) return false;
  const num = Number(trimmed);
  return Number.isFinite(num) && num > 0 && num <= 21_000_000;
}

export function formatBtcAmount(amount: number): string {
  return amount.toFixed(8);
}

export function validateBitcoinAddress(
  rawAddress: string,
  network: BitcoinNetwork
): { valid: boolean; reason?: string; normalized?: string } {
  const addr = rawAddress.trim();
  if (!addr) {
    return { valid: false, reason: 'Bitcoin receiving address is required.' };
  }
  if (/\s/.test(addr)) {
    return {
      valid: false,
      reason: 'Address must not contain spaces. Never enter a seed phrase or recovery phrase.',
    };
  }
  if (XPRV_LIKE_REGEX.test(addr) || WIF_LIKE_REGEX.test(addr)) {
    return {
      valid: false,
      reason: 'Rejected: looks like a private key or extended private key, not a receiving address.',
    };
  }

  const lower = addr.toLowerCase();

  if (network === 'mainnet') {
    if (lower.startsWith('bc1')) {
      const dataPart = lower.slice(3);
      if (dataPart.length >= 14 && dataPart.length <= 74 && BECH32_CHARS.test(dataPart)) {
        return { valid: true, normalized: lower };
      }
      return { valid: false, reason: 'Invalid Bitcoin Mainnet Bech32/Bech32m address.' };
    }
    if ((addr.startsWith('1') || addr.startsWith('3')) && addr.length >= 26 && addr.length <= 35 && BASE58_CHARS.test(addr)) {
      return { valid: true, normalized: addr };
    }
    return {
      valid: false,
      reason: 'Mainnet address must start with 1, 3, or bc1.',
    };
  }

  if (network === 'testnet') {
    if (lower.startsWith('tb1')) {
      const dataPart = lower.slice(3);
      if (dataPart.length >= 14 && dataPart.length <= 74 && BECH32_CHARS.test(dataPart)) {
        return { valid: true, normalized: lower };
      }
      return { valid: false, reason: 'Invalid Bitcoin Testnet Bech32/Bech32m address.' };
    }
    if (
      (addr.startsWith('m') || addr.startsWith('n') || addr.startsWith('2')) &&
      addr.length >= 26 &&
      addr.length <= 35 &&
      BASE58_CHARS.test(addr)
    ) {
      return { valid: true, normalized: addr };
    }
    return {
      valid: false,
      reason: 'Testnet address must start with m, n, 2, or tb1.',
    };
  }

  // regtest
  if (lower.startsWith('bcrt1')) {
    const dataPart = lower.slice(5);
    if (dataPart.length >= 14 && dataPart.length <= 74 && BECH32_CHARS.test(dataPart)) {
      return { valid: true, normalized: lower };
    }
    return { valid: false, reason: 'Invalid Bitcoin Regtest Bech32 address.' };
  }
  if (
    (addr.startsWith('m') || addr.startsWith('n') || addr.startsWith('2')) &&
    addr.length >= 26 &&
    addr.length <= 35 &&
    BASE58_CHARS.test(addr)
  ) {
    return { valid: true, normalized: addr };
  }
  return {
    valid: false,
    reason: 'Regtest address must start with m, n, 2, or bcrt1.',
  };
}

/**
 * Builds a BIP-21 Bitcoin payment URI: `bitcoin:ADDRESS?amount=BTC&label=...`
 */
export function buildBitcoinPaymentUri(input: {
  address: string;
  amountBtc: string;
  label?: string;
  message?: string;
}): string {
  const params = new URLSearchParams();
  params.set('amount', input.amountBtc);
  if (input.label) params.set('label', input.label);
  if (input.message) params.set('message', input.message);
  return `bitcoin:${input.address.trim()}?${params.toString()}`;
}

export function getExplorerTxUrl(txid: string, network: BitcoinNetwork): string | null {
  const normalized = normalizeTxid(txid);
  if (!normalized) return null;
  if (network === 'testnet') return `https://mempool.space/testnet/tx/${normalized}`;
  if (network === 'mainnet') return `https://mempool.space/tx/${normalized}`;
  return null;
}

export function getNetworkDisplayLabel(network: BitcoinNetwork): string {
  if (network === 'mainnet') return 'Bitcoin Mainnet (BTC)';
  if (network === 'testnet') return 'Bitcoin Testnet (tBTC)';
  return 'Bitcoin Regtest (local)';
}
