# LAN Multi-PC Setup — MERQO Coaching Management Suite

One PC acts as the **host**: it holds the database and serves the other PCs
(reception, accounts, teachers) over the office network on **port 47822**.
Every client request goes through the same authentication and role-based
permissions as local use.

## Setup

1. Install the app on the host PC (the one that stays on during office
   hours; wired Ethernet preferred). Set up the institute and users there.
2. In **Settings → LAN**, enable host mode. Note the host's local IP address
   shown on that screen (e.g. `192.168.1.10`).
3. Allow the app through Windows Firewall on the **private** network when
   prompted (or add an inbound rule for TCP 47822, private profile only).
4. On each client PC, install the app, choose **Connect to host**, and enter
   the host IP. Sign in with the user account created on the host.
5. Give the host a fixed/reserved IP in your router so clients do not lose
   it after a restart.

## Security — read this

LAN transport is **plaintext HTTP**. Use it only on a trusted private
office network: never expose port 47822 to the internet, never port-forward
it, and do not run host mode on public/shared Wi-Fi. Anyone on the same
network can attempt to sign in; strong unique passwords per user and correct
roles are essential. An encrypted transport is on the roadmap; until then
the trusted-network rule is absolute.

## Operations

- Backups are taken on the host (BACKUP.md) and cover all clients.
- If clients cannot connect: check host mode is on, both PCs are on the
  same network/subnet, the firewall rule exists, and the IP has not changed.
  See TROUBLESHOOTING.md.
- A real multi-PC test on the owner's hardware is still required before
  commercial release; do not promise LAN to customers until it passes.
