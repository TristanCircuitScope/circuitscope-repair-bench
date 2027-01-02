# CircuitScope OBS Repair Bench

A free Windows app for people who repair consoles, controllers and electronics. It keeps your repairs, runs your bench tools, puts repair tickets on your stream and makes the report for your customer.

Your repairs stay on your own PC, and it works offline with no account. If you want to, you can link a free CircuitScope account to share repairs and readings. Once a day it looks for a new version, which sends nothing about you and can be turned off in Setup.

**[Download the installer](../../releases/latest)** | [CircuitScope](https://circuitscope.co.uk) | [Ask in the forums](https://circuitscope.co.uk/forums) | [Report a bug](../../issues)

![The Stream page, with tools beside the preview](docs/screenshots/stream.jpg)

## What it does

**Your own layout**
- Open pages and tools in windows you can move, resize and snap into place, or keep one page at a time.
- Move, resize and hide the panels on each page, and save as many layouts as you like.

![Several windows open at once](docs/screenshots/windows.jpg)

**Repairs**
- Customers, devices, faults, work, parts, charges, readings, photos and private notes.
- A database on your PC, and a folder for each repair with its photos, chip backups and reports.
- Due dates, a list of what needs attention, and a queue for today.
- Quotes with a record of who approved them, a timer for each job, and deposits and payments.
- A customer page with every device and repair, and a fault library that suggests fixes you have done before.
- Your own repair steps, which can change the OBS scene, start the timer or post in chat.
- Saved repairs that fill in the usual work, parts and charges.
- QR code labels. Scan one to open the repair.
- Export to a spreadsheet.
- Photos from your phone, by scanning a code.
- Booking-in checks, and checks before a device goes back.
- Past readings from the same model, and a note when a serial number has been in before or is still under your warranty.
- The database is copied every day, the last 14 copies are kept, and you can restore one from Setup.
- Extra copies to OneDrive, Google Drive, Dropbox, a USB drive or a network drive.

**Tools**, with results saved to the open repair
- Multimeters over Bluetooth, USB or serial, or read through a camera.
- Power supplies and USB amp meters, with start-up current capture.
- Oscilloscopes: Rigol, Siglent and Keysight over USB, Hantek 6022, or a sound card.
- Controller tester and calibration.
- UART: PS5, PS4 and PS3 error logs, Xbox One, Series and 360 POST codes, or any serial output.
- NOR and BIOS flash chips: read, back up, write and verify with a CH341A or Raspberry Pi Pico.
- eMMC chips: back up and write through a USB reader.
- NOR and NAND dump checker.
- USB microscope viewer, with measuring and two pictures side by side.
- USB thermal cameras, with the hottest point marked.
- Smart plugs (Shelly, Tasmota, Home Assistant) for the power from the wall, with test runs that switch the device off and on and record every start.
- USB testers: FNIRSI, ATORCH and RuiDeng. LCR / ESR: the DER EE DE-5000.
- Board viewer for your own boardview and PCB design files: parts, nets, 3D, and readings that go straight into the repair.
- Pinecil V2 soldering iron over Bluetooth: tip temperature, power, and setting the temperature.

**OBS**
- Connects by itself and adds the overlay to your scene, or to a new one.
- Repair ticket, status bar and "be right back" overlays, with your colours, fonts, logo and wording.
- 27 templates and 8 layouts to start from, 17 background patterns, borders and glow.
- Today's queue on screen, without customer names.
- Twitch and YouTube chat, subscriber counters, goals and alerts in the same style.
- Your own chat commands, such as `!website`, and reminders posted while you stream.
- Viewer polls, clips, YouTube chapters and an end of stream summary.
- Live readings, scope traces, UART text, and the microscope and thermal pictures on stream, each in its own box.
- Tools open beside the preview, and bench layouts that switch the tools and overlay together.
- Screenshots with or without the overlays, saved to the repair.
- A dock to run and style it all from inside OBS, added for you.
- A repair timer with reset, your logo with your own text, and before and after photos on the overlay.
- Hotkeys, which also work from a Stream Deck, and overlays that follow your OBS scenes.
- One style for the ticket, the bar, the tools and chat, so everything matches. Any item can have its own, and every piece of text has its own size, colour and font.
- Drag anything into place, with gradients, background pictures, undo and saved looks you can share as a file.

**CircuitScope**
- See what other repairers measured on the same board, beside your meter.
- Share a finished repair and its readings. You see everything before it is sent, and customer details and serial numbers never are.
- Open the board viewer, error codes, guides and forums at circuitscope.co.uk from their own tab.
- All of this is optional, and the rest of the app needs no account.

![Expected readings beside the meter](docs/screenshots/expected.jpg)

![Chat commands, a poll and an answer on the overlay](docs/screenshots/chat.jpg)

**For everyone**
- First-time setup, one search for everything (Ctrl+K), and a simple mode that hides what you do not use.
- Light and dark mode, large text, high contrast, colour-blind friendly colours, dyslexia-friendly lettering, bigger buttons and spoken messages.
- English, French, German, Spanish, Italian, Portuguese and Polish. The translations are in `wwwroot/lang`, one file for each language, and corrections are welcome.

![Light, dark, high contrast and other languages](docs/screenshots/display.jpg)

**Customer reports**
- PDF reports you design: drag the sections into order, rename them, and set the header, colours, fonts and photos.
- Any paper size, including your own sizes and receipt rolls.

![Some of the built-in templates](docs/screenshots/templates.jpg)

| | |
|---|---|
| ![Home](docs/screenshots/home.jpg) | ![Report design](docs/screenshots/report-design.jpg) |
| ![Checks](docs/screenshots/checks.jpg) | ![Thermal camera](docs/screenshots/thermal.jpg) |
| ![Multimeter](docs/screenshots/multimeter.jpg) | ![Oscilloscope](docs/screenshots/oscilloscope.jpg) |

## Install

You need Windows 10 or 11 (64-bit) and Microsoft Edge or Google Chrome.

1. Download the newest **Repair-Bench-Setup** file from [Releases](../../releases/latest) and run it.
2. Windows may say it is from an unknown publisher, because the installer is [not signed yet](CODE_SIGNING.md). Choose **More info**, then **Run anyway**.
3. Open **CircuitScope OBS Repair Bench** from the Start menu.

Your repairs are kept in `Documents\CircuitScope OBS Repair Bench`. Uninstalling the app leaves them there.

## Connect it to OBS

Repair Bench connects by itself when it and OBS are both open. The bottom left corner of the window shows how it is going.

1. OBS has to allow it once. If it says **OBS connection is off**, open **Stream > OBS**, press **Turn it on for me**, close OBS and open it again. To do it yourself, open **Tools > WebSocket Server Settings** in OBS and tick **Enable WebSocket server**.
2. Press **Add to this scene**, or **Add in a new scene** to leave your own scenes as they are. A new scene also gets your camera if OBS has one.
3. The Repair Bench dock is added for you. OBS reads its docks when it opens, so close OBS once and the dock is there next time. To add it by hand, press **Copy dock address**, then in OBS open **Docks > Custom Browser Docks**.

Repair Bench reads the port and password from the OBS settings on your PC. The password is stored encrypted and is only used to connect to OBS.

## Chat commands and reminders

Open **Stream > Commands**. Answers show on the overlay straight away. To post them in chat as well:

- **Twitch:** press **Sign in** and check the code. If it asks for a client ID, register a free application at [dev.twitch.tv](https://dev.twitch.tv/console) with the client type **Public**.
- **YouTube:** needs your own Google client ID and secret. The steps are on the page.

Sign-ins are stored encrypted on your PC. Repair Bench only uses them to post your chat messages.

## Connect another app

Repair Bench has an API, so a workshop app such as Verkly can add a **Send to Repair Bench** button, then read back the status, diagnosis, readings, photos and reports. It is off until you turn it on under **Setup, Connections**.

Developers: see the [API guide](docs/CONNECTING_AN_APP.md).

## Still being tested

The hardware tools, including the thermal camera, were built from published protocols and tested with stand-ins, so reports from real equipment are very welcome. Please say the make and model.

Try **eMMC writing** on a spare chip first. The app asks for a checked backup before it writes and reads everything back afterwards, but writing always replaces what was there.

## Build it yourself

You need the [.NET 10 SDK](https://dotnet.microsoft.com/download).

```
dotnet run
dotnet publish -c Release -r win-x64 --self-contained -o out\app
```

`setup\bench.nsi` makes the installer with [NSIS](https://nsis.sourceforge.io): `makensis setup\bench.nsi`

## Code signing policy

Releases are built from this source code by GitHub Actions. Who can release, how files are signed and what the app sends over the internet are in the [code signing policy](CODE_SIGNING.md).

## Licence

Copyright (C) 2026 CircuitScope. Released under the [GNU General Public License version 3](LICENSE). You can use, change and share it under that licence. There is no warranty.

Some parts come from other projects and keep their own licences. They are listed in [credits.txt](wwwroot/credits.txt). Thank you to everyone whose work made these tools possible.

The CircuitScope name and logo are not covered by the licence. This app is not made or endorsed by the OBS Project, Sony, Microsoft, Nintendo, Twitch or YouTube.
