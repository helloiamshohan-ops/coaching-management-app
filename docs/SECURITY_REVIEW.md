# Security Review — MERQO Coaching Management Suite

Scope: v0.1.0 owner-test build. This is a design-and-implementation review
note, not an external audit. Re-review before commercial release and after
any change to auth, licensing, LAN or backup code.

## Controls in place

- **RBAC fail-closed, server-side.** Every dispatcher method maps to a
  module×action permission; unknown methods are denied. Renderer hiding is
  cosmetic only. Seed roles cover owner→receptionist; custom roles are
  sanitized against known modules/actions.
- **Passwords:** scrypt with per-user salt, parameters stored in the hash,
  constant-time verification.
- **Tenant isolation:** institute (and branch) scoping applied in the
  service layer on every query; entity registry prevents ad-hoc tables
  bypassing scoping.
- **Licensing:** Ed25519 `MERQCM1.` keys bound to `MCMDEV1.` device
  tokens. Main app embeds only the public key; production key injected at
  release build time from a GitHub variable with guards (present,
  PEM-shaped, refuses private keys); compiled output verified before
  packaging. No runtime key override. Dev builds embed a discarded key and
  cannot activate production licenses. Generator private key encrypted at
  rest (scrypt + AES-256-GCM), separate EXE, never in repo/main app.
- **Answer key protection:** service permission check plus fail-closed
  print rendering (refusal page, zero answers) and CONFIDENTIAL watermark.
- **Injection/XSS:** parameterized SQL; print HTML escapes all user data;
  institute logo accepted only as validated image data URLs.
- **Financial integrity:** integer paisa, double-entry ledger, immutable
  history with reversals, idempotency keys on payments/MCQ submission,
  billed/collected/receivable/advance kept distinct.
- **Audit log** for sensitive operations; **backup validation** before
  restore, replaced database retained.

## Known risks / accepted limitations

1. **LAN plaintext HTTP (port 47822).** Trusted private network only;
   never internet-exposed. Encrypted transport is the top roadmap item.
   Mitigations: per-user passwords, RBAC, firewall private-profile rule.
2. **Unsigned executables.** SmartScreen warnings; SHA256SUMS verification
   is the integrity path until a code-signing certificate is adopted.
3. **License Generator distribution.** If the generator EXE plus passphrase
   leak, licenses can be minted. Owner-only handling, offline backups of
   the encrypted store, strong passphrase.
4. **Local data at rest** relies on Windows account security; the database
   is not additionally encrypted. Use Windows user passwords and disk
   encryption (BitLocker) on the host PC.
5. **Demo build** must never read/write a real database — verify on every
   release candidate.

## Pre-release verification checklist

- [ ] Activation with a production key on the final release build.
- [ ] Multi-PC LAN test on real hardware, including wrong-password and
      insufficient-role attempts from a client.
- [ ] Restore-from-backup drill on a clean PC.
- [ ] Answer key refused for teacher/receptionist roles, allowed for exam
      controller/owner.
- [ ] SHA256SUMS match the published EXEs; demo isolation confirmed.
