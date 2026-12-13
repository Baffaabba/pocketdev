# PocketDev

Keep coding on your PC from your Android phone.

PocketDev has two parts:

- **PC companion** (`pc/`): a small Python program that runs on your PC. It starts and stops your dev servers, keeps their logs, opens your running app to the phone, shows git changes, and can keep the PC awake.
- **Android app** (`app/`): an Expo React Native app. From it you start and stop servers, read live logs, open your app in a preview, see what changed in your code, and jump into your Claude coding session.

Everything goes over [Tailscale](https://tailscale.com), a free private network between your own devices. Nothing is opened to the internet.

## Why this and not remote desktop

Remote desktop sends a picture of your whole screen to a small phone. That is slow and hard to use for coding. Most of what you need on the phone is much smaller:

| You want to | Best tool | Notes |
| --- | --- | --- |
| Talk to Claude about your code | Claude app, with Remote Control | Official, free with Pro. Works with the VS Code extension. |
| Start or stop servers, read logs | **PocketDev** | This is the missing piece. |
| Open your running app on the phone | **PocketDev** Preview tab | Works with apps that only listen on localhost. |
| See what Claude changed | **PocketDev** Changes tab | Git status and diffs per file. |
| Edit files by hand | VS Code tunnel in the phone browser | Optional. |

So PocketDev does not try to rebuild Claude or VS Code. It fills the gaps between them.

## How it fits together

```
 Phone                                   Your PC
 ------------------------                --------------------------------
 PocketDev app  ---- Tailscale (private) ---> PocketDev companion (python -m pocketdev)
                                          |- starts your servers
                                          |- forwards ports for preview
                                          |- reads git status
 Claude app ---- Anthropic (outbound) --> Claude in VS Code (Remote Control)
 Browser  ------ Microsoft (outbound) --> VS Code tunnel (optional)
```

## Setup on the PC (Windows)

1. **Install Tailscale** from https://tailscale.com/download and sign in. The free Personal plan is enough.
2. **Install Python 3.10 or newer** from https://www.python.org (tick "Add python.exe to PATH").
3. **Get PocketDev**: clone this repo, then open the `pc` folder.
   ```
   git clone https://github.com/Baffaabba/pocketdev.git
   cd pocketdev\pc
   ```
4. **Make your config**: copy `pocketdev.example.yaml` to `pocketdev.yaml` and edit it. Add your projects, the commands that start them and their ports. Only the commands in this file can be run from the phone.
5. **Start PocketDev**: double click `start-pocketdev.bat`. The first run makes a `.venv` folder and installs the packages. You can also run it by hand:
   ```
   py -3 -m venv .venv
   .venv\Scripts\pip install -r requirements.txt
   .venv\Scripts\python -m pocketdev
   ```
   PocketDev prints a QR code, your Tailscale address and a token.
6. **If Windows shows a firewall box for Python, click Allow.** If the phone still cannot connect, run this once in PowerShell as administrator. It lets in only devices on your Tailscale network:
   ```
   New-NetFirewallRule -DisplayName "PocketDev via Tailscale" -Direction Inbound -InterfaceAlias "Tailscale" -RemoteAddress 100.64.0.0/10 -Protocol TCP -Action Allow
   ```
7. Run `python -m pocketdev check` any time to see what is set up and what is missing.

To start PocketDev when you log in, press `Win + R`, type `shell:startup`, and put a shortcut to `start-pocketdev.bat` in that folder.

## Setup on the phone

1. Install **Tailscale** from the Play Store and sign in with the same account as the PC.
2. Install the **PocketDev APK**. Every push to `app/` builds one on GitHub. Open the repo on GitHub, go to **Actions**, open the latest "Android APK" run and download `pocketdev-apk`. Tagged versions (like `v0.1.0`) also put `pocketdev.apk` on the **Releases** page. Android will ask you to allow installs from your browser or file app the first time.
3. Open PocketDev, tap **Scan QR code**, and scan the code shown on the PC.

## Coding with Claude from the phone

This part uses Claude's own Remote Control, which comes with your Claude Pro plan.

- **Sessions you start in VS Code:** in the Claude Code extension, open the command menu and turn on **Enable Remote Control for all sessions**, or type `/remote-control` in a session. Then open the **Claude app** on your phone (or the "Open Claude app" button in PocketDev) and pick the session under Code.
- **New sessions from the phone, without touching the PC:** add a service like this to `pocketdev.yaml` and start it from PocketDev:
  ```yaml
  - name: Claude (phone sessions)
    cmd: claude remote-control --name "My API"
    restart: true
  ```
  You can then start new Claude sessions for that folder from the Claude app. If it does not start inside PocketDev on your PC, run the same command in a terminal and leave it open.
- **Notifications:** in Claude Code run `/config` and turn on the push options, so the phone tells you when Claude finishes or needs a decision.

A good loop: ask Claude from the phone to make a change, check the **Changes** tab, restart the server in PocketDev, and test it in **Preview**.

## Editing files by hand (optional)

On the PC run `code tunnel` once and sign in with GitHub, then `code tunnel service install` so it keeps running. Put the tunnel name in `pocketdev.yaml` as `vscode_tunnel`, and the app shows a **VS Code in browser** button. It opens `https://vscode.dev/tunnel/<name>` on the phone.

## Daily use

- **PC tab:** PC health, keep awake switch, Claude buttons, and your projects. Tap Start, Stop, Restart or Run. Tap a row to see its live logs.
- **Preview tab:** every port in use on the PC. Tap one to open it in the app. Close previews when you are done.
- **Changes tab:** branch, changed files and recent commits for each project. Tap a file to see its diff.
- **Settings tab:** reload `pocketdev.yaml` after you (or Claude) edit it, pair again, or forget the PC.

### Preview tips

- Your dev server can keep listening on localhost. PocketDev opens the same port on your Tailscale address only.
- Vite works as is. For Next.js you may need to add your Tailscale address to `allowedDevOrigins` in `next.config.js`.
- For an Expo app in Expo Go, set `REACT_NATIVE_PACKAGER_HOSTNAME` to your PC's Tailscale address in the service's `env`, open a preview for port 8081 once, then open `exp://<tailscale address>:8081` in Expo Go.

## Security

- The companion API listens on `127.0.0.1` and is forwarded only to your Tailscale address. It is not on your Wi-Fi or the internet.
- Every request needs the token. The token lives in `%USERPROFILE%\.pocketdev\token`. Run `python -m pocketdev --new-token` to replace it, then pair again.
- The phone can only run commands written in `pocketdev.yaml`. It cannot type arbitrary commands.
- Previews stay open until you close them or stop PocketDev. Anyone on your Tailscale network can reach an open preview, so keep that network to your own devices.

## Build the APK yourself

The GitHub workflow in `.github/workflows/android.yml` does this. To do it on your own PC you need Node 22, JDK 17 and the Android SDK:

```
cd app
npm ci
npx expo prebuild --platform android
cd android
gradlew assembleRelease
```

For daily work on the app itself, `npx expo run:android` builds and installs a development version on a phone plugged in with USB.

## Troubleshooting

- **"Can't reach your PC"**: check that PocketDev is running, that Tailscale is connected on both, and the firewall step above.
- **"The token is wrong"**: you made a new token. Run `python -m pocketdev pair` on the PC and scan again.
- **A server starts and stops at once**: open its logs. Most often the `path` or `cmd` in `pocketdev.yaml` is wrong.
- **The PC sleeps**: turn on Keep PC awake in the app. A closed laptop lid can still sleep, so check Windows power settings.

## Research notes

What already exists, and where it falls short for this job:

- [Claude Code Remote Control](https://code.claude.com/docs/en/remote-control): drive a local Claude Code session from the Claude app. Available on Pro. Works from the CLI, the Desktop app and the VS Code extension. Outbound HTTPS only. The local process must stay running. It does not run your servers or show their output.
- [VS Code Remote Tunnels](https://code.visualstudio.com/docs/remote/tunnels): full VS Code in the browser over an outbound tunnel. Good for editing, heavy on a small screen, and one client at a time.
- [Happy](https://github.com/slopus/happy): open source mobile client for Claude Code with end-to-end encryption. An alternative to the Claude app if you prefer it.
- [CloudCLI (claudecodeui)](https://github.com/siteboon/claudecodeui): web UI for coding agents with a shell and file explorer. AGPL license, and it does not manage dev servers or previews.
- [Tailscale](https://tailscale.com/pricing): free Personal plan, up to 6 users and unlimited devices. [`tailscale serve`](https://tailscale.com/docs/reference/tailscale-cli/serve) can share a port to your tailnet, but it gives the app a `*.ts.net` host name that some dev servers reject, so PocketDev forwards ports on the plain Tailscale IP instead.

## License

MIT
