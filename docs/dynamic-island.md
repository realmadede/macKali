# Dynamic Island

The black pill in the middle of the menu bar. It grows to show what is happening; click it to open
the card, and move the cursor away (or click elsewhere / press Escape) to close it. Everything is
read inside GNOME Shell: no extra service, nothing sent anywhere.

Every feature below can be turned off in **macKali Settings → Dynamic Island**. If you turn the
Dynamic Island off while keeping **Clipboard history** on, clipboard history automatically moves to
a compact icon in the right side of the menu bar (and **Super+Shift+V** still opens it).

## In the pill

| Feature | What it shows |
|---|---|
| Screen recording | Red dot and timer, with a stop button |
| Calls & active mic | Live microphone indicator, app name and timer during voice/video calls (WhatsApp Web, Meet, Discord, Zoom) with quick mic mute |
| VPN and tunnels | Tunnel name and IP when a VPN, WireGuard or `tun0` connects |
| Listener connections | `:4444 ← 10.10.14.2` when a netcat, socat, pwncat or Metasploit listener gets a connection |
| Now playing | Artwork and controls for music and videos |
| Timer | Countdown started from the island |
| Calendar | The next event, from 10 minutes before it starts |
| Downloads | Firefox and Chrome downloads with their speed, then "Downloaded" with Open |
| Battery | Charging, unplugged and low battery (20, 10, 5 %) |
| Screenshots | A thumbnail when one is saved, with Open and Show in Files |
| Volume and brightness | Instead of GNOME's on-screen popup |
| Short flashes | Copied, Focus on/off, Caps Lock, keyboard layout, headphones and devices connecting |

When two things happen at once, the second one shows as a small bubble beside the pill.

## Tabs in the card

- **Now**: what the pill shows, or VPN tunnels, timer quick starts and the Focus switch.
- **Calendar**: today's and tomorrow's events (from GNOME Calendar / Online Accounts).
- **Clipboard**: your last copies (10 by default). **Super+Shift+V** opens it.
- **System**: CPU with a graph, memory, GPU, disk (used, free, progress bar & live I/O), network and the busiest apps.
- **Files**: recent files and the newest downloads.

## Privacy

- **Clipboard** history is kept in memory only and never written to disk. It is cleared when the
  screen locks and when you log out. Copies that a password manager marks as secret (KeePassXC
  and others that set `x-kde-passwordManagerHint`) are not recorded.
- **System** reads `/proc` and `/sys` only while its tab is open.
- **Listener connections** read `/proc/net/tcp` every 2 seconds; nothing is logged.

## Limits

These come from how Linux and GNOME work, not from settings you can change:

- **Listeners started with sudo are not detected.** For example `sudo nc -lvnp 443`. A listener
  that runs as root hides which sockets it owns from your user, so the island cannot tell it apart
  from system services. Listeners you start as your own user are detected, e.g. `nc -lvnp 4444`
  (ports above 1024 do not need root).
- **Metasploit is recognised by its program name, `ruby`.** Any other Ruby server you run that
  receives connections shows up as a listener connection too.
- **Recognised listener programs:** `nc`, `ncat`, `netcat`, `nc.openbsd`, `nc.traditional`, `socat`,
  `pwncat`, `pwncat-cs`, `msfconsole`/`ruby` and `penelope`. Other tools (for example a Python
  handler) are not watched.
- **No drop-on file shelf.** On Wayland, GNOME does not let the shell receive files dragged from
  apps, so the Files tab shows recent files, downloads, and quick launchers for **Quick Share**
  (Android) and **LocalSend** (iPhone & all devices) when installed (see [docs/airdrop.md](airdrop.md)).
- **Downloads** are seen for Firefox (`.part`) and Chrome/Chromium (`.crdownload`) saving into your
  Downloads folder. Downloads saved elsewhere, or by other programs, are not shown, and there is no
  percentage: browsers do not write the total size where the shell can read it.
- **Devices** are announced only if they report a battery to UPower (most Bluetooth headphones,
  mice and keyboards do; wired devices usually do not).
- **GPU** load is shown for AMD graphics (`gpu_busy_percent`); other GPUs show "Not reported".
- **Calendar** shows events from calendars GNOME knows about (GNOME Calendar, Evolution or Online
  Accounts).
