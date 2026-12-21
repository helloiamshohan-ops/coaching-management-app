# Licensing & Activation — MERQO Coaching Management Suite

**MERQO Coaching Management Suite** (Merqo CM) — a product of **MERQO Online**.
Developer: **Shohan Khan** · helloiamshohan@gmail.com · merqoonline@gmail.com

## How it works

Licenses are Ed25519-signed keys with the `MERQCM1.` prefix, bound to one
device. The app embeds only the public verification key; it can verify a
license offline, forever, with no server and no internet. The private
signing key exists only inside the owner's License Generator, encrypted at
rest with a passphrase (scrypt + AES-256-GCM). It is never in this
repository, never in the main app, and never on GitHub.

## Activating (customer)

1. Open the app → activation screen. Copy the **device token**
   (`MCMDEV1.…`) shown there.
2. Send the token to MERQO Online (helloiamshohan@gmail.com /
   merqoonline@gmail.com) with your purchase details.
3. You receive a license key (`MERQCM1.…`) as text / a `.txt` file. Paste
   it or upload the file in the activation screen. Done — no internet
   needed at any point.

A license activates one device. Moving to a new PC needs a new key for the
new device token; contact MERQO Online.

## Issuing (owner)

1. Run `MERQO-License-Generator-<version>.exe` on your own PC only. Never
   distribute it to customers — anyone with the generator and the
   passphrase can mint licenses.
2. First run creates the encrypted key store. **Back up the encrypted
   store and the passphrase offline, in two places.** If both are lost, no
   new licenses can be issued for builds carrying that public key.
3. Paste the customer's device token, set institute name, plan and expiry,
   and generate the key. Send the key text/file to the customer.

## Release builds and the public key

Development/CI builds embed a discarded development public key and **cannot
activate production licenses** — by design. A release build embeds the
owner's production public key at build time:

- The owner exports the public key PEM from the License Generator and sets
  it as the GitHub repository **variable** `MERQO_CM_LICENSE_PUBLIC_KEY_PEM`
  (public keys are safe to store as variables; never put a private key in
  GitHub — the release workflow refuses to build if it sees one).
- `.github/workflows/release.yml` guards on the variable being present and
  PEM-shaped, runs `scripts/embed-license-public-key.mjs` to inject it,
  builds, and verifies the compiled output carries the key before
  packaging. There is deliberately no runtime environment override: a
  customer must not be able to point the app at their own keypair.

## Demo build

The Demo EXE runs with sample data and needs no license. It does not read
or write a real institute database.
