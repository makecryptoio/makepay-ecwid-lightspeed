# Ecwid/Lightspeed Setup

## App Dashboard

1. Create an Ecwid app in the developer dashboard.
2. Request these scopes:
   - `add_payment_method`
   - `read_store_profile`
   - `read_orders`
   - `update_orders`
3. Configure `paymentUrl`:

```text
https://your-app.example/ecwid/payment
```

4. Save the app `client_secret` as `ECWID_CLIENT_SECRET`.
5. Install the app into a test Ecwid store.

After the app has the required scopes and a payment URL, Ecwid shows the payment
method in the store admin Payments page.

## Payment Flow

1. Ecwid POSTs encrypted order data to `/ecwid/payment`.
2. The app decrypts `enc_data` using the first 16 characters of
   `ECWID_CLIENT_SECRET`.
3. The app creates a MakePay payment link and redirects the buyer to MakePay.
4. On return or webhook, the app updates the Ecwid transaction to `PAID` or
   `INCOMPLETE`.
5. The app redirects the buyer to the original Ecwid `returnUrl`.

## Production Storage

The local state store is in-memory and only suitable for development. Production
should store state records in durable storage keyed by state ID and MakePay
payment-link UID.

## Webhooks

Configure MakePay webhooks to:

```text
https://your-app.example/webhooks/makepay
```

The handler verifies `X-MakePay-Signature` before updating Ecwid status.

