# CircuitScope OBS Repair Bench

A free Windows app for people who repair consoles, controllers and electronics. It keeps your repairs, runs your bench tools, puts repair tickets on your stream and makes the report for your customer.

Everything stays on your own PC. There is no account and it works offline. Once a day it looks for a new version, which sends nothing about you and can be turned off in Setup.

**[Download the installer](../../releases/latest)** | [CircuitScope](https://circuitscope.co.uk) | [Ask in the forums](https://circuitscope.co.uk/forums) | [Report a bug](../../issues)

![A repair, with its readings, work and parts](docs/screenshots/repair.jpg)

## What it does

**Repairs**
- Customers, devices, faults, work, parts, charges, readings, photos and private notes.
- A database on your PC, and a folder for each repair with its photos, chip backups and reports.
- Quotes with a record of who approved them, and a timer for each job.
- Saved repairs that fill in the usual work, parts and charges.
- QR code labels. Scan one to open the repair.
- Export to a spreadsheet.
- The database is copied every day, the last 14 copies are kept, and you can restore one from Setup.

**Tools**, with results saved to the open repair
- Multimeters over Bluetooth, USB or serial, or read through a camera.
- Power supplies and USB amp meters, with start-up current capture.
- Oscilloscopes: Rigol, Siglent and Keysight over USB, Hantek 6022, or a sound card.
- Controller tester and calibration.
- UART: PS5, PS4 and PS3 error logs, Xbox One, Series and 360 POST codes, or any serial output.
- NOR and BIOS flash chips: read, back up, write and verify with a CH341A or Raspberry Pi Pico.
- eMMC chips: back up and write through a USB reader.
- NOR and NAND dump checker, and a USB microscope viewer.

**OBS**
- Repair ticket, status bar and "be right back" overlays, with your colours, fonts, logo and wording.
- 27 templates and 8 layouts to start from, 17 background patterns, borders and glow.
- Twitch and YouTube chat, subscriber counters, goals and alerts in the same style.
- Live meter readings on stream.
- Screenshots with or without the overlays, saved to the repair.
- A dock to run and style it all from inside OBS.
- A repair timer and before and after photos on the overlay.
- Hotkeys, which also work from a Stream Deck, and overlays that follow your OBS scenes.
- Drag anything into place, with gradients, background pictures, undo and saved looks you can share as a file.

**CircuitScope**
- Open the board viewer, error codes, guides and forums at circuitscope.co.uk from their own tab. It is optional, and the rest of the app needs no account.

![The CircuitScope tab](docs/screenshots/circuitscope.jpg)

**For everyone**
- Light and dark mode, large text, high contrast, colour-blind friendly colours, dyslexia-friendly lettering, bigger buttons and spoken messages.
- English, French, German, Spanish, Italian, Portuguese and Polish. The translations are in `wwwroot/lang`, one file for each language, and corrections are welcome.

![Light, dark, high contrast and other languages](docs/screenshots/display.jpg)

**Customer reports**
- PDF reports you design: drag the sections into order, rename them, and set the header, colours, fonts and photos.

![Some of the built-in templates](docs/screenshots/templates.jpg)

| | |
|---|---|
| ![Stream page](docs/screenshots/stream.jpg) | ![Report design](docs/screenshots/report-design.jpg) |
| ![Tools](docs/screenshots/tools.jpg) | ![Oscilloscope](docs/screenshots/oscilloscope.jpg) |

## Install

You need Windows 10 or 11 (64-bit) and Microsoft Edge or Google Chrome.

1. Download **Repair-Bench-Setup.exe** from [Releases](../../releases/latest) and run it.
2. Windows may say it is from an unknown publisher, because the installer is not signed. Choose **More info**, then **Run anyway**.
3. Open **CircuitScope OBS Repair Bench** from the Start menu.

Your repairs are kept in `Documents\CircuitScope OBS Repair Bench`. Uninstalling the app leaves them there.

## Connect it to OBS

1. In OBS, open **Tools > WebSocket Server Settings**, tick **Enable WebSocket server** and copy the password.
2. In Repair Bench, open **Stream**, paste the password under **OBS connection** and press **Connect**.
3. Press **Add overlay to the current scene**.
4. For the dock, press **Copy dock address**, then in OBS open **Docks > Custom Browser Docks** and paste it.

## Still being tested

This is an early release. The hardware tools were built from published protocols and tested with stand-ins, so reports from real equipment are very welcome. Please say the make and model.

Try **eMMC writing** on a spare chip first. The app asks for a checked backup before it writes and reads everything back afterwards, but writing always replaces what was there.

## Build it yourself

You need the [.NET 10 SDK](https://dotnet.microsoft.com/download).

```
dotnet run
dotnet publish -c Release -r win-x64 --self-contained -o out\app
```

`setup\bench.nsi` makes the installer with [NSIS](https://nsis.sourceforge.io): `makensis setup\bench.nsi`

## Licence

Copyright (C) 2026 CircuitScope. Released under the [GNU General Public License version 3](LICENSE). You can use, change and share it under that licence. There is no warranty.

Some parts come from other projects and keep their own licences. They are listed in [credits.txt](wwwroot/credits.txt). Thank you to everyone whose work made these tools possible.

The CircuitScope name and logo are not covered by the licence. This app is not made or endorsed by the OBS Project, Sony, Microsoft, Nintendo, Twitch or YouTube.
