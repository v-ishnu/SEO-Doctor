import {
  normalizeTxid as normalizeBtcTxid,
  validateBitcoinAddress,
} from '@/lib/security/bitcoinAddress';

export type CryptoNetworkKey =
  | 'bitcoin-mainnet'
  | 'bitcoin-testnet'
  | 'bitcoin-regtest'
  | 'trc20'
  | 'bep20'
  | 'erc20'
  | 'polygon';

export interface CryptoNetworkMeta {
  key: CryptoNetworkKey;
  label: string;
  family: 'bitcoin' | 'tron' | 'evm';
  explorerTxPrefix: string | null;
}

export const SUPPORTED_CRYPTO_NETWORKS: Record<CryptoNetworkKey, CryptoNetworkMeta> = {
  'bitcoin-mainnet': {
    key: 'bitcoin-mainnet',
    label: 'Bitcoin Mainnet (BTC)',
    family: 'bitcoin',
    explorerTxPrefix: 'https://mempool.space/tx/',
  },
  'bitcoin-testnet': {
    key: 'bitcoin-testnet',
    label: 'Bitcoin Testnet (tBTC)',
    family: 'bitcoin',
    explorerTxPrefix: 'https://mempool.space/testnet/tx/',
  },
  'bitcoin-regtest': {
    key: 'bitcoin-regtest',
    label: 'Bitcoin Regtest (local)',
    family: 'bitcoin',
    explorerTxPrefix: null,
  },
  trc20: {
    key: 'trc20',
    label: 'TRC20 (Tron)',
    family: 'tron',
    explorerTxPrefix: 'https://tronscan.org/#/transaction/',
  },
  bep20: {
    key: 'bep20',
    label: 'BEP20 (BNB Smart Chain)',
    family: 'evm',
    explorerTxPrefix: 'https://bscscan.com/tx/',
  },
  erc20: {
    key: 'erc20',
    label: 'ERC20 (Ethereum)',
    family: 'evm',
    explorerTxPrefix: 'https://etherscan.io/tx/',
  },
  polygon: {
    key: 'polygon',
    label: 'Polygon (PoS)',
    family: 'evm',
    explorerTxPrefix: 'https://polygonscan.com/tx/',
  },
};

const TRON_ADDR_REGEX = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const EVM_ADDR_REGEX = /^0x[0-9a-fA-F]{40}$/;
const HEX_64_REGEX = /^[0-9a-fA-F]{64}$/;
const EVM_TXID_REGEX = /^0x[0-9a-fA-F]{64}$/;

export function validateCryptoAddress(
  rawAddress: string,
  network: CryptoNetworkKey
): { valid: boolean; normalized?: string; reason?: string } {
  const addr = rawAddress.trim();
  if (!addr) return { valid: false, reason: 'Receiving wallet address is required.' };
  if (/\s/.test(addr)) {
    return { valid: false, reason: 'Address must not contain spaces. Never enter a seed phrase.' };
  }

  const meta = SUPPORTED_CRYPTO_NETWORKS[network];
  if (!meta) return { valid: false, reason: `Unsupported network "${network}".` };

  if (meta.family === 'bitcoin') {
    const btcNet =
      network === 'bitcoin-testnet'
        ? 'testnet'
        : network === 'bitcoin-regtest'
          ? 'regtest'
          : 'mainnet';
    return validateBitcoinAddress(addr, btcNet);
  }

  if (meta.family === 'tron') {
    if (!TRON_ADDR_REGEX.test(addr)) {
      return { valid: false, reason: 'TRC20 address must start with T and be 34 Base58 characters.' };
    }
    return { valid: true, normalized: addr };
  }

  // EVM (BEP20, ERC20, Polygon)
  if (!EVM_ADDR_REGEX.test(addr)) {
    return { valid: false, reason: `${meta.label} address must be 0x followed by 40 hex characters.` };
  }
  return { valid: true, normalized: addr.toLowerCase() };
}

export function normalizeCryptoTxid(
  rawTxid: string,
  network: CryptoNetworkKey
): string | null {
  const trimmed = rawTxid.trim();
  const meta = SUPPORTED_CRYPTO_NETWORKS[network];
  if (!meta) return normalizeBtcTxid(trimmed);

  if (meta.family === 'bitcoin') {
    return normalizeBtcTxid(trimmed);
  }
  if (meta.family === 'tron') {
    return HEX_64_REGEX.test(trimmed) ? trimmed.toLowerCase() : null;
  }
  // EVM accepts 0x-prefixed or bare 64-hex hash, normalized with 0x prefix
  if (EVM_TXID_REGEX.test(trimmed)) return trimmed.toLowerCase();
  if (HEX_64_REGEX.test(trimmed)) return `0x${trimmed.toLowerCase()}`;
  return null;
}

export function getCryptoExplorerTxUrl(
  txid: string | null | undefined,
  network: string
): string | null {
  if (!txid) return null;
  const key = (
    network === 'mainnet'
      ? 'bitcoin-mainnet'
      : network === 'testnet'
        ? 'bitcoin-testnet'
        : network === 'regtest'
          ? 'bitcoin-regtest'
          : network
  ) as CryptoNetworkKey;
  const meta = SUPPORTED_CRYPTO_NETWORKS[key];
  if (!meta || !meta.explorerTxPrefix) return null;
  const normalized = normalizeCryptoTxid(txid, key);
  if (!normalized) return null;
  return `${meta.explorerTxPrefix}${normalized}`;
}

export function buildCryptoPaymentUri(input: {
  symbol: string;
  network: CryptoNetworkKey;
  address: string;
  amount: string;
  reference: string;
}): string {
  const meta = SUPPORTED_CRYPTO_NETWORKS[input.network];
  if (meta?.family === 'bitcoin') {
    const params = new URLSearchParams({
      amount: input.amount,
      label: 'SEO Doctor',
      message: input.reference,
    });
    return `bitcoin:${input.address.trim()}?${params.toString()}`;
  }
  // For non-BTC chains (TRC20/BEP20/ERC20/Polygon), encode raw receiving address
  // so every mobile wallet scans the address cleanly without URI-scheme rejection.
  return input.address.trim();
}
