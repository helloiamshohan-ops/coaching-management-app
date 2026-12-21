# Troubleshooting — MERQO Coaching Management Suite

## Windows says "Windows protected your PC"
The EXEs are not code-signed. Verify the SHA-256 hash against
`SHA256SUMS.txt` (INSTALL.md); if it matches, choose **More info → Run
anyway**. If it does not match, do not run the file.

## License key is rejected
- The key must start with `MERQCM1.` and be pasted complete, with no extra
  spaces or line breaks added by messaging apps. Prefer the `.txt` file.
- The key is bound to one device token. If you changed PC or major
  hardware, send the new `MCMDEV1.` token to MERQO Online for a new key.
- A development/CI build cannot activate production licenses. Install the
  official release Setup/Portable EXE.

## Printing looks clipped or scaled
Use A4 paper, keep the printer dialog at 100% / actual size (not "fit to
page"), and leave margins at the document default — the documents already
carry exact margins. Check the preview first; routine/attendance/merit/
certificate documents are landscape by design.

## Bengali text shows boxes
The app bundles Hind Siliguri; if print output still shows boxes, update
the app and restart the print preview. Do not substitute system fonts —
report it with a screenshot to merqoonline@gmail.com.

## LAN clients cannot connect
Host mode on? Same network/subnet? Firewall inbound TCP 47822 allowed on
the private profile? Host IP unchanged (reserve it in the router)? See
LAN.md. Never expose the port to the internet to "fix" connectivity.

## Forgot the owner password
There is no back door. Restore from a backup taken before the password was
set, or contact MERQO Online with proof of purchase for the recovery
procedure.

## Data looks wrong after restore/update
Stop entering new data, keep the current database file untouched, and
contact support with the backup file name and app version (About screen).

## Support
**MERQO Coaching Management Suite** (Merqo CM) — a product of **MERQO Online**.
Developer: **Shohan Khan** · helloiamshohan@gmail.com · merqoonline@gmail.com
Include: app version, Windows version, what you did, what you expected,
what happened, and a screenshot if possible.
