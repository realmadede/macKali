# Native File Sharing (Quick Share & LocalSend) in macKali

macKali supports fast, **100% local Wi-Fi TCP** file sharing (20–80 MB/s, zero cloud uploads, zero relay servers) with two opt-in, rootless, SHA-256-verified native apps:

| App | Best For | Phone App Needed? | License & Size |
|---|---|---|---|
| **[Quick Share (RQuickShare)](https://github.com/Martichou/rquickshare)** | **Android** phones & tablets | **None** — uses Android's built-in Quick Share | GPL-3.0 (~6 MB) |
| **[LocalSend](https://github.com/localsend/localsend)** | **iPhone, iPad, Mac**, Android, Windows, Linux | Free **LocalSend** app on iPhone (App Store) | MIT (~31 MB) |

Both install strictly inside your home folder (`~/.local/bin`, `~/.local/share`) with zero `sudo`, zero background daemons when closed, and full removal on uninstall.

---

## Install in 1 Click

### During First-Time Install (Interactive TUI or CLI)
- In `./install.sh --interactive`, tick **`quick-share`** (Android) and/or **`localsend`** (iPhone & all devices) in the Components checklist.
- Or pass them directly on the command line:
  ```bash
  ./install.sh --all --with quick-share              # Android Quick Share
  ./install.sh --all --with localsend                # iPhone, Mac & all devices
  ./install.sh --all --with quick-share --with localsend
  ```

### After Install (From macKali Settings)
1. Open **macKali Settings → General**.
2. Click **Install** next to:
   - **Quick Share (Android)** — for native Android Quick Share (`v0.11.5`), and/or
   - **LocalSend (iPhone & All)** — for iPhone, iPad, Mac, Android, Windows & Linux (`v1.19.1`).
3. Once installed, the button switches to **Open**, and both apps also appear in your **App Grid**, **Files right-click → Scripts**, and the **Dynamic Island → Files** tab.

### From Terminal
```bash
# Install Android Quick Share only (~6 MB)
./scripts/providers/airdrop-provider.sh --install --backend rquickshare

# Install LocalSend only (~31 MB)
./scripts/providers/airdrop-provider.sh --install --backend localsend

# Install both side-by-side
./scripts/providers/airdrop-provider.sh --install --backend both

# Check status
./scripts/providers/airdrop-provider.sh --check
```

---

## How to Send & Receive Files

### Android → PC & PC → Android (Quick Share — No Phone App)
1. Connect your PC and Android phone to the **same Wi-Fi network** (temporarily pause any active VPN on the PC/phone so local LAN discovery works).
2. Open **Quick Share** on your PC (from the App Grid, **Dynamic Island → Files**, or **macKali Settings → General**).
3. **Phone → PC:** Select any photo, video, or multi-GB file on Android → tap **Share → Quick Share** → pick your PC name → accept on PC.
4. **PC → Phone:** Turn on **Quick Share → Everyone** (or *Your devices*) in Android Quick Settings, then drop files into Quick Share on your PC (or right-click files in **Files → Scripts → Share via Quick Share**).

### iPhone / iPad / Mac / Cross-Platform (LocalSend)
1. Install the free **LocalSend** app from the iOS App Store (or macOS / Android / Windows).
2. Connect both devices to the **same Wi-Fi network** (pause VPN for local discovery).
3. Open **LocalSend** on both devices (or click the **AirDrop** tile in Control Center).
4. Pick files/folders (or right-click in **Files → Scripts → Share via LocalSend**), tap your device, and accept — transfers stream directly over local Wi-Fi TCP at full LAN speed.

---

## Troubleshooting & Speed Tips

### Transfers feel slow on large files (e.g. 2+ GB)
- **2.4 GHz Wi-Fi router bottleneck:** On a 2.4 GHz router, every packet travels **Phone → Router → PC** on the same 2.4 GHz channel (half-duplex), capping real-world peer-to-peer transfers around **3–8 MB/s**.
- **Fastest wireless speed (30–60 MB/s, 0 mobile data):**
  1. Connect both devices to a **5 GHz** Wi-Fi network if your router has one, **or**
  2. Turn on your phone's **5 GHz Mobile Hotspot** (you can leave mobile data **OFF** — local transfers use **0 MB** of mobile data), connect your PC directly to the hotspot, and transfer via Quick Share or LocalSend with no router middleman.

### Devices don't discover each other
- **VPN active:** A full-tunnel VPN (e.g. Proton VPN / OpenVPN / WireGuard) can block mDNS/local discovery. Pause the VPN or enable **Allow LAN connections** in your VPN client.
- **Firewall (`ufw` / `firewalld`):**
  - LocalSend uses port **53317** (TCP + UDP).
  - RQuickShare uses mDNS (**UDP 5353**) and an ephemeral local TCP port.
- **Router AP Isolation:** Public/campus/hotel Wi-Fi networks sometimes block device-to-device traffic; use a personal hotspot or home Wi-Fi for direct transfers.

### Quick Share startup, closing & window buttons
- **Left traffic lights & fast startup:** Upstream RQuickShare (`v0.11.5`) uses Tauri (`tao 0.31.1`) + WebKitGTK 4.1, which hardcodes right-side window buttons on Wayland (`WlHeader::setup`) and can stall WebKit's DMA-BUF renderer on startup. macKali's `~/.local/bin/rquickshare` wrapper launches it with `GDK_BACKEND=x11` and `WEBKIT_DISABLE_DMABUF_RENDERER=1` so Mutter renders native top-left circular traffic lights and the window paints immediately.
- **Closing pause (`Real close`):** When **Real close** is enabled in Quick Share settings, clicking `×` synchronously unregisters mDNS and Bluetooth before exiting (~1–2 s). If you prefer instant close to the top-bar tray, disable **Real close** inside Quick Share settings (and make sure **Start minimized** is off if you want the window to appear immediately on launch).

### Architecture Note
- **LocalSend** ships official prebuilt binaries for both `x86_64` and `aarch64` (ARM64).
- **RQuickShare** currently publishes Linux prebuilt binaries for `x86_64` only (on ARM64, use **LocalSend**).

---

## Clean Removal

```bash
# Remove one backend or both
./scripts/providers/airdrop-provider.sh --uninstall --backend rquickshare
./scripts/providers/airdrop-provider.sh --uninstall --backend localsend
./scripts/providers/airdrop-provider.sh --uninstall --backend both
```

All installed binaries, `.desktop` launchers, icons, and Files right-click scripts are manifest-tracked and removed automatically when you run `./scripts/uninstall.sh`.
