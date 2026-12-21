# Backup & Restore — MERQO Coaching Management Suite

Your institute's entire record — students, fees, exams, accounts — lives in
one SQLite database on the host PC. Backups are your responsibility; the
software makes them easy, but only a copy **off that PC** survives theft,
disk failure or ransomware.

## Taking a backup

**Settings → Backup → Create backup** writes a single timestamped backup
file. Copy it to at least two places: an external drive and a cloud folder
or another PC. Recommended rhythm: daily during admission season, weekly
otherwise, and always before updating the app or Windows.

In LAN mode, back up on the host only — it covers every client.

## Restoring

**Settings → Backup → Restore**, choose the backup file, confirm. The app
validates the file before replacing the current database and keeps the
replaced database aside so a mistaken restore can be undone. Restart the
app after restoring. Test a restore once with a spare copy so the process
is familiar before you need it in anger.

## Branch export/import

A single branch's data can be exported and imported into another
installation (e.g. a new branch office) from Settings. Export files contain
personal and financial data — treat them like backups: encrypt or hand-carry,
never send over public channels.

## What is not in a backup

License activation is bound to the device, not the database; restoring a
backup on a new PC still needs a license key for that PC (LICENSE.md).
Study-material files referenced by path are not embedded — back up that
folder separately.
