# Install Guide — MERQO Coaching Management Suite

**MERQO Coaching Management Suite** (Merqo CM) — a product of **MERQO Online**.
Developer: **Shohan Khan** · helloiamshohan@gmail.com · merqoonline@gmail.com

## Requirements

- Windows 10 or 11, 64-bit. 4 GB RAM minimum (8 GB recommended for LAN host).
- ~500 MB free disk for the app; database and backups grow with use.
- A4 printer for documents (any Windows printer; PDF export also works).
- No internet needed for daily use. Internet is only needed to download the
  installer and, if you choose, to send the device token for licensing.

## Which file?

| File | Use |
|---|---|
| `MERQO Coaching Management Suite Setup <version>.exe` | Normal installation (recommended) |
| `MERQO-Portable-<version>.exe` | Run without installing (USB / trial) |
| `MERQO-Demo-<version>.exe` | Explore with sample data; nothing is saved to your real database |
| `MERQO-License-Generator-<version>.exe` | **Owner only** — issues license keys; never give this to customers |

## Verify the download

Each release includes `SHA256SUMS.txt`. In PowerShell:

```powershell
Get-FileHash .\<file>.exe -Algorithm SHA256
```

The hash must match the line for that file in `SHA256SUMS.txt`. If it does
not match, delete the file and download again from the official release.

## Install

1. Run the Setup EXE. The executables are not code-signed, so Windows
   SmartScreen may show "Windows protected your PC" — choose **More info →
   Run anyway** only if the SHA-256 hash matched.
2. Choose the install folder (or accept the default), keep the desktop and
   Start Menu shortcuts, and finish.
3. First launch: create the owner account, enter your institute name, logo,
   address and branch, then choose **Start with demo data** (to explore) or
   **Start empty** (real use).
4. Activate your license (see LICENSE.md) when prompted.

Uninstalling does **not** delete your database. Your data stays in the app
data folder so a reinstall picks up where you left off; back it up before
removing anything manually (BACKUP.md).

## Updating

Install the new Setup over the old one. The database migrates automatically
on first launch. Take a backup first — restore is the rollback path.
