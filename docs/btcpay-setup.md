# BTCPay Server Setup (Regtest / Testnet Only)

SEO Doctor accepts prepaid **Pro** and **Agency** passes exclusively in Bitcoin via **BTCPay Server** (Greenfield API v1). No other payment gateway is used, and **no wallet private keys or seed phrases are ever stored on the app server**.

> **Mainnet is blocked in code:** `BTCPAY_NETWORK` accepts only `regtest` or `testnet`. Setting `BTCPAY_NETWORK=mainnet` fails config validation until explicitly approved.

---

## 1. Run BTCPay Server on Regtest or Testnet
- Use BTCPay Server's official Docker deployment with `NBITCOIN_NETWORK=regtest` (or `testnet`).
- Create a Store in BTCPay Server and connect a **watch-only wallet (`xpub`)** generated in a separate wallet (Sparrow, Electrum, or hardware wallet).
- Keep all seed phrases and private keys off the SEO Doctor app server.

## 2. Create a Least-Privilege Store API Key
In BTCPay Server: **Account → Manage Account → API Keys → Generate Key**:
- Grant **only**:
  - `btcpay.store.cancreateinvoice` (scoped to your store)
  - `btcpay.store.canviewinvoices` (scoped to your store)
- Do **not** grant admin, wallet-send, or store-edit permissions.

## 3. Configure Webhook
In BTCPay Server: **Store → Settings → Webhooks → Create Webhook**:
- **Payload URL:** `https://<your-tunnel-or-host>/api/payments/btcpay/webhook` (for local testing, expose port `3000` via Cloudflare Tunnel / Tailscale Funnel / ngrok).
- **Secret:** generate with `openssl rand -hex 32`.
- **Events:** enable `InvoiceReceivedPayment`, `InvoiceProcessing`, `InvoiceSettled`, `InvoiceExpired`, `InvoiceInvalid`, `InvoicePaymentSettled`.

## 4. Environment Variables (`.env`)
```env
BTCPAY_NETWORK=testnet
BTCPAY_URL=https://your-btcpay-instance.example
BTCPAY_STORE_ID=your-store-id
BTCPAY_API_KEY=your-least-privilege-api-key
BTCPAY_WEBHOOK_SECRET=your-webhook-secret
BTCPAY_INVOICE_EXPIRATION_MINUTES=15
BTCPAY_MAX_OPEN_INVOICES_PER_USER=3

# Prepaid INR pass prices (BTCPay computes the live BTC exchange rate)
PLAN_PRO_PRICE_30D_INR=299
PLAN_PRO_PRICE_1Y_INR=4500
PLAN_AGENCY_PRICE_30D_INR=2999
PLAN_AGENCY_PRICE_1Y_INR=46500
```

## 5. How Activation & Edge Cases Work
- **Verified webhook + live re-fetch:** `POST /api/payments/btcpay/webhook` verifies `BTCPay-Sig` (HMAC-SHA256 over the raw body with `timingSafeEqual`), then **re-fetches the invoice and payment methods directly from BTCPay's API** before changing any plan.
- **No auto-activation on late payments:** `PaidLate` invoices are held as `needs_review`.
- **Expired with partial/any BTC:** marked `underpaid` (or `needs_review`), never bare `expired`.
- **Overpaid settled:** activates pass and records `paidOver: true` + exact BTC amount for accounting.
- **Plan switch conflict:** buying a different paid plan while one is active returns `409`; conflicts detected at settlement time are held as `needs_review`.
- **Retry safety:** webhook `deliveryId` is recorded only **after** reconciliation succeeds. Failed webhook deliveries return `500` so BTCPay retries cleanly.

## 6. CLI Operator Commands
```bash
# Approve or reject a needs_review / underpaid payment (CLI-only, safe to run twice)
npx tsx scripts/review-payment.ts <invoiceId> approve "Verified on-chain"
npx tsx scripts/review-payment.ts <invoiceId> reject "Refunded manually"

# Re-check all pending/processing invoices against BTCPay Server
npx tsx scripts/recheck-payments.ts

# Export ALL payment records to CSV for accounting (formula-injection safe)
npx tsx scripts/export-payments-csv.ts payments-accounting.csv
```
