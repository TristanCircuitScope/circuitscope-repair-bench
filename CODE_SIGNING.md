# Code signing policy

This project is applying for free code signing for open source projects. Until it is accepted, downloads are not signed and Windows may warn about an unknown publisher.

Once accepted, releases will use:

> Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/)

## How releases are made

- Every release is built by [GitHub Actions](.github/workflows/release.yml) from the source code in this repository, on a computer run by GitHub.
- Only files made from this repository are signed: `RepairBench.exe`, `RepairBench.dll` and the installer. Libraries made by other people are included as their authors published them.
- Each signing request is approved by hand.
- The SHA-256 of each installer is in its release notes.

## Who does what

| Role | Who |
|---|---|
| Author, reviewer and approver | [TristanCircuitScope](https://github.com/TristanCircuitScope) |

Changes from anyone else are reviewed before they are added. Everyone with a role uses two-step sign-in on GitHub and SignPath.

## Privacy

The full policy is in [PRIVACY.md](PRIVACY.md).

Repairs, customers, photos and settings stay on your PC unless you choose to share a repair. Repair Bench does not collect usage data, and it works without an account.

It uses the internet only for these:

| What | When | What is sent |
|---|---|---|
| Update check, to circuitscope.co.uk and api.github.com | Once a day. Turn it off in Setup, About and updates | The app's version number and, as with any website, your IP address |
| Twitch and YouTube | Only if you add your own channel details | Requests for your chat, counters and alerts. If you sign in, the chat messages you set up |
| CircuitScope account | Only if you link one | Board searches, and requests for expected readings |
| Sharing a repair | Only when you press Share | What the Share window shows: title, fault, work, chosen photos and readings. Never customer details, serial numbers or private notes |
| CircuitScope tab, Verkly and other links | Only when you open them | What any website receives. They have their own privacy policies |

It connects to OBS on the same PC. If you ask it to, it changes one OBS setting so that OBS accepts that connection. It also adds its own dock to OBS, which you can turn off. It keeps a copy of the old settings each time.

Photos from your phone travel over your own network, straight to this PC. The page for them only runs while you have asked for it, and its address stops working after 30 minutes.

## Uninstalling

Remove **CircuitScope OBS Repair Bench** in Windows Settings, Apps. Your repairs stay in Documents until you delete them.

## Reporting a problem

If a download looks wrong, or its signature does not check out, please [open an issue](../../issues).
