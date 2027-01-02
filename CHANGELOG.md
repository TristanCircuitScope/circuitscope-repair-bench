# Changes

## 1.5.0, 2 January 2027

**Home**
- Needs attention lists the repairs that are late, due, ready to collect, or waiting for a part or an answer. Choose which ones show.
- Today's queue: pick the repairs you plan to do and put them in order. Show the list on your stream, with the one on the bench and the next one marked. Customer names are never shown. It is in the OBS dock too, and `{queue}` works in chat commands.

**Repairs**
- Promised for: a due date on each repair.
- Payments: record deposits, payments and refunds. What is still to pay shows on the repair, in the list, on the report and in the spreadsheet.
- Customers page: every device, repair and payment for a customer in one place. Join duplicates together.
- Add a customer from the Customers page, without booking in a repair.
- When you book in a repair, search your customers by name, phone, email or address. You are warned if the name, phone number or email is already in your list, so the same person is not added twice.
- Fault library: save a fault with its readings, parts, photos and fix. It is suggested when the same model comes in, and one button fills in the repair. Each one shows whether it is shared on CircuitScope, and you can share it from there.

**Repair steps**
- Each step can change the OBS scene or bench layout, start or pause the timer, take a screenshot, save a clip, mark a chapter or post in chat. You choose what happens and turn it on for the steps you want.

**Backups**
- Keep extra copies in OneDrive, Google Drive, Dropbox, on a USB drive or on a network drive, with your photos and files. You are told if a copy stops working, and can restore from one on a new PC.

**Easier to use**
- First-time setup for your shop, tools, OBS, overlay look and backups.
- Search everything with Ctrl+K: repairs, customers, faults, tools and settings.
- Simple mode hides the pages and settings you do not use.
- Be right back now stays on screen when a step would have changed the view.

**Microsoft Store**
- Repair Bench can be made into a Microsoft Store app. That version is updated by the Store and leaves out reading and writing whole eMMC chips, because Store apps are not allowed to.
- A privacy policy says what is stored and when the internet is used.

## 1.4.1, 1 January 2027

- Repair steps are now buttons on the Stream page and in the OBS dock. Press one and the ticket on screen changes straight away.
- If only the bar is showing, picking a step brings up the ticket so viewers can see it. You can turn that off beside the buttons.
- Moving a repair back from complete now takes the finished ticket off the screen.
- Each step can have its own hotkey.

## 1.4.0, 1 January 2027

**Your own repair steps**
- Add steps to a repair, such as Waiting on donor board, and rename, reorder or hide the ones that are there. Press the list button beside the status on a repair, or Edit steps in the OBS dock, on Stream under the overlay words, or in Setup.
- Each step can have its own words and badge on the ticket, and can switch the overlay to a view when a repair reaches it.
- The OBS dock has buttons for the next and previous step, and hotkeys can do the same.
- Steps you add count as waiting, being worked on, finished and so on, so timers, finished dates, the stream summary and connected apps keep working.
- Connected apps see the same statuses as before, and can also read the name of the step.

## 1.3.0, 31 December 2026

**New tool: Board viewer**
- Open a boardview or PCB design file and look round it: find parts and nets, flip sides, follow a net, measure, and see the board in 3D.
- Reads BRD, BRD2, OpenBoardView ASCII, BVR, KiCad, Eagle and Fusion 360, Altium and Protel, PADS, GenCAD, IPC-2581, EasyEDA, ODB++, Gerber X2 and X3 with part attributes, Allegro extracts, IPC-D-356 and pick-and-place files, or a zip of one. Encrypted files (.fz and XZZ .pcb) cannot be opened.
- Pick a net and add a reading to the repair that is open. With the multimeter connected, one button fills in what it shows.
- Load known-good readings from an OpenBoardData file and see yours marked against them.
- Add a picture of the board to the repair, pin notes on the board, and save it all as one package.
- Files stay on your PC and are never uploaded.

**Tools menu**
- USB meters and Smart plugs now have their own pages, separate from the amp meter and power supply.

## 1.2.0, 30 December 2026

**Amp meter and power supply**
- Smart plugs, for the power a device draws from the wall: Shelly and Tasmota plugs on your network (type the plug's address), any plug in your Home Assistant, or a Shelly plug over Bluetooth. Switch the plug off and on from the page.
- Test run: switches the supply or plug off and on as many times as you like and records what it draws each time, so a console that fails one start in ten shows up. Download the results as CSV.
- More meters: ATORCH UD18, UD24 and J7-C USB testers, DL24 loads and AC power meters over Bluetooth, and RuiDeng UM24C, UM25C and UM34C USB testers over Bluetooth.

**Multimeter**
- The DER EE DE-5000 LCR / ESR meter through its IR-USB cable: capacitance, inductance and resistance, with D, Q or ESR and the test frequency.

**New tool**
- Soldering iron: a Pinecil V2 over Bluetooth. See the tip temperature, power and input voltage live, graph them, and set the temperature from Repair Bench.

## 1.1.0, 30 December 2026

- Other apps, such as Verkly, can send repairs to Repair Bench and read back the status, diagnosis, readings, photos and reports. Turn it on under Setup, Connections. It is off until you do, and each app has its own code that you can remove. The other app needs to support it: see [Connecting an app](docs/CONNECTING_AN_APP.md).
- The suggestion to try Verkly no longer shows once Verkly is connected.
- The installer now has its version in the file name.

**Fixed**
- The Stream page and the overlay could slow down and then freeze with a background pattern and several items on screen.
- The circuit pattern on the ticket could disappear.
- The microscope and thermal camera pages could keep the camera in use after you changed its settings or pressed Stop.
- The Pico script on the Xbox 360 page did not download.

## 1.0.0, 29 December 2026

**Chat**
- Your own chat commands, such as !website and !discord. !repair, !fault, !time, !website and !commands are ready to use.
- Reminders posted by themselves, such as your website or a competition. Choose how often, and how many chat messages there must be first.
- Post answers in Twitch or YouTube chat, on the overlay, or both.
- Viewer polls on the overlay. Viewers vote by typing a number.

**Streaming**
- Repair Bench adds its own dock to OBS for you.
- Clips from the OBS replay buffer, and chapters marked as you open and finish repairs, ready to paste into YouTube.
- An end of stream summary card.

**The look of your overlay**
- One style for everything. The ticket, the bar, the timer, the meters, chat and every other box now match, and change together.
- Every item has the same style controls. Give one its own style, or put its style on everything with one button.
- Set the size, colour and font of each piece of text by itself, and the colour of each box and line.
- Your own text beside the logo.
- A reset for the timer, on the Stream page, on the repair, in the OBS dock and as a hotkey.

**Windows**
- Windows line up next to each other instead of opening on top of one another. Drag one onto another to swap them, or onto its edge to sit beside it.
- Joined windows move and resize together. A button on the bar takes one out of the group.

**Repairs**
- Photos from your phone: scan a code and they go straight into the repair.
- Booking-in checks, with a note of its condition and marks.
- Checks before a device goes back, with lists for consoles, handhelds, controllers, phones and laptops. Edit them or add your own.
- See what past repairs of the same model measured, beside the meter and on the repair.
- Repair Bench tells you when it has seen a serial number before, and if your warranty still covers it.

**CircuitScope**
- Link your free account to see what other repairers measured on the same board.
- Share a finished repair and its readings. You see everything first, a moderator checks it, and you can take it down. Customer details and serial numbers are never sent.

**Tools**
- Thermal camera page with the hottest point, markers and colours, and a box for the overlay.
- Microscope pictures side by side, with a photo, an earlier repair or a second camera.

## 0.10.1, 28 December 2026

- Fixed: a wide shop logo pushed the report heading off the page.
- Fixed: the Show icons only label ran over the page in some languages.

## 0.10.0, 28 December 2026

- Several windows: open pages and tools side by side, drag them where you want, and resize them from any edge or corner. They snap to each other and to the sides of the screen. Turn it on under Layout, at the bottom right.
- Move panels: rearrange or hide the panels on Home, repairs and the tools. Drag the bar between two columns to change their width, or the lower edge of a panel to make it taller.
- Drag the edge of the menu to change its width.
- Save layouts by name and switch between them. Your last layout comes back when you open the app.
- Reports in any paper size: A3 to A6, US Letter and Legal, landscape, your own sizes in millimetres or inches, and receipt rolls that are as long as the report needs.
- Installers are now built by GitHub from the public source code, ready for code signing.

## 0.9.0, 28 December 2026

- Fixed: the overlay was blank in OBS in 0.8.0.
- Tools on the Stream page: open up to three beside the preview and use them there.
- A separate overlay box for the multimeter, amp meter, oscilloscope trace, UART text and microscope picture. Move, resize and style each one. They replace the single live reading box, and yours is moved over for you.
- Bench layouts: switch the open tools and the overlay together from a list, a hotkey or an OBS scene. Four are included and you can save your own.
- Stream page: a bigger preview, one list of settings instead of ten buttons, and click anything in the preview to change it. Drag the bar beside the preview to change the width.
- A bar at the top of the Stream page with the OBS scene, bench layout, timer, screenshots and Be right back. It shows when you are live or recording.
- A home page with the repair on the bench, OBS, your tools and recent repairs.
- Shrink the menu to icons, and hide tools you do not use. A green dot marks tools that are connected.
- The connection box on tool pages shrinks to one line once you are connected.
- Tools keep reading at full speed when another window covers Repair Bench.

## 0.8.0, 28 December 2026

- Fixed: the app could stop responding for up to a minute after moving between several pages.
- One window with a menu down the side, sized to fit the screen. Long pages are split into tabs.
- Tools stay open when you switch to another page, so a connected meter or serial adapter keeps running.
- Connects to OBS by itself when both are open, using the port and password from the OBS settings on your PC. If OBS is not allowing connections, it can turn that on for you.
- Add the overlay to the scene you are on, or to a new scene with your camera.
- Credits and sources have moved from the tools to Help and about, with a short guide to getting started.

## 0.7.1, 28 December 2026

- Opens in your default browser when that is Chrome, Edge, Brave or Vivaldi. Otherwise it uses Chrome, then Edge. It used to open in Edge first.
- The app and installer now carry their name, version and publisher in the file details.

## 0.7.0, 28 December 2026

- Quotes: make a quote PDF from the charges, then record who approved or declined it, how and when. It warns you if the charges change afterwards. There is a new "Waiting for approval" stage.
- Labels with a QR code in common Brother and Dymo sizes or your own. Scan one with a webcam, or with a USB scanner on any page, to open the repair.
- Saved repairs: fill in the usual work, parts and charges for a common job. Four are included and you can save your own.
- A timer for each repair, on the repair page, in the OBS dock and on the overlay.
- Before and after photos in the customer report and on the overlay, side by side, sliding or taking turns.
- Hotkeys for the overlay, timer and screenshots. They also work from a Stream Deck.
- The overlay can follow your OBS scenes, for example Be right back.
- Save a look as a file to share it, or open one from somebody else.
- Export repairs to a spreadsheet.
- Restore a backup from Setup. The current database is copied first.
- Report a problem: makes a text file with the version and recent errors, with customer details taken out.
- Tells you when a new version is out. You can turn this off in Setup.
- A link to Verkly for more accurate costings and stock control. It can be hidden.

## 0.6.0, 24 December 2026

- A CircuitScope tab: search for the board you are working on, then open the board viewer, error codes, guides and forums in a window of their own. Signing in is on the website and is optional.

## 0.5.1, 24 December 2026

- Edge and Chrome no longer offer to translate the app when it is in another language.

## 0.5.0, 24 December 2026

- Light and dark mode, or the same as your PC. The OBS dock has its own choice.
- The app in English, French, German, Spanish, Italian, Portuguese or Polish. Detailed notes inside the bench tools are still in English.
- Correct a translation or add a language with a text file, from Setup > Open the languages folder.
- One button puts the overlay wording into your language.
- Text from 90% to 200%, high contrast, colour-blind friendly colours, underlined links, wider spacing and two easier-to-read fonts.
- Bigger buttons, less movement, messages that wait for you, and messages read out loud.
- Better names for screen readers, stronger contrast, a clear outline on the chosen item, and repairs that open from the keyboard.

## 0.4.0, 24 December 2026

- 27 built-in templates with previews, in four groups: Workshop, Clean, Colour and Gaming. Choosing one keeps your positions and sizes.
- 8 layouts that place the ticket, bar, logo, chat, counter, goal and alerts for you, in landscape and portrait.
- 17 background patterns, or your own picture repeated, with colour, size, thickness and opacity. For the ticket, bar, be right back screen and stream extras. Choose None to remove the circuit lines.
- Border colour and thickness, and a shadow or glow.
- A centred ticket no longer overlaps the bar.

## 0.3.0, 24 December 2026

First public release.

- Style the overlay from inside OBS, on the dock's new Style tab.
- Drag the ticket, bar, logo, meter reading and stream extras on the preview. They line up with each other, and there is undo and redo.
- Gradients and background pictures for the ticket, bar and be right back screen.
- Choose what is on the full ticket, and in what order.
- Picture items, items behind the ticket, and separate styles for each stream extra.
- Your OBS camera behind the preview, to place things around it.

- Repairs, customers, parts, charges, readings and photos in a database on your PC, with a folder for each repair.
- Bench tools: multimeter, power supply and amp meter, oscilloscope, controller tester, UART readers, NOR and BIOS programmer, eMMC backup and write, dump checker and microscope.
- OBS overlays, dock, and screenshots with or without the overlays.
- Twitch and YouTube chat, counters, goals and alerts in the overlay's style.
- Customer PDF reports with a layout you can design.
