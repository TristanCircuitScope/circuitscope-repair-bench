"use strict";
const CsPsu = (() => {
    const readingCbs = [], statusCbs = [];
    let dev = null, state = { state: "off" };
    const emit = (list, x) => list.forEach(fn => { try { fn(x); } catch (e) { console.error(e); } });
    const setState = (s) => { state = s; emit(statusCbs, s); };
    const got = (r) => { r.t = r.t || Date.now(); if (r.p == null && r.v != null && r.i != null) r.p = r.v * r.i; emit(readingCbs, r); };

    const KINDS = {
        riden:  { label: "Riden RD6006 / RD6012 / RD6018 / RD6024", hint: "USB lead to the supply (it shows up as a serial port). Set the supply's interface to USB, 115200 baud, address 1.", needs: "serial", control: true },
        korad:  { label: "Korad KA3005P / KD3005P, Tenma 72-2540, RND 320", hint: "USB lead to the supply (serial port, 9600 baud).", needs: "serial", control: true },
        scpi:   { label: "SCPI supply on a serial port", hint: "OWON SPE / ODP, Rigol DP, Siglent SPD and others with a USB-serial or RS-232 port.", needs: "serial", control: true },
        usbtmc: { label: "SCPI supply on USB (USBTMC)", hint: "Rigol DP800, Siglent SPD3303, Keysight E36xx… (Windows: switch its driver to WinUSB with Zadig first).", needs: "usb", control: true },
        fnirsi: { label: "FNIRSI FNB48 / C1 / FNB58 USB tester (power meter)", hint: "The meter's USB-C 'PC' port to this computer. Shows the current through the USB lead you're testing.", needs: "hid", control: false },
        meter:  { label: "My multimeter as an ammeter (A / mA range)", hint: "The meter in series between the supply and the board, with its red lead in the A or mA socket (or a DC clamp meter round one wire). Bluetooth, USB, serial or read through a camera.", needs: "meter", control: false },
        atorch: { label: "ATORCH UD18 / UD24 / J7-C USB tester, DL24 load or AC power meter (Bluetooth)", hint: "Turn the meter's Bluetooth on, then pick it from the list.", needs: "ble", control: false },
        rdum:   { label: "RuiDeng UM24C / UM25C / UM34C USB tester (Bluetooth)", hint: "Pair the tester in your computer's Bluetooth settings first (the PIN is usually 1234). It then shows up as a serial (COM) port: pick the outgoing one.", needs: "serial", control: false },
        plugha: { label: "Smart plug through Home Assistant (any make)", hint: "The plug's power from the wall about once a second, and switching it off and on. For standby watts and long test runs; use a bench supply or USB tester for start-up current.", needs: "none", control: false, plug: true },
        plugble:{ label: "Shelly smart plug over Bluetooth", hint: "Shelly Plus, Pro, Gen3 and Gen4 plugs that measure power. First, in the Shelly app or the plug's own web page, turn on Bluetooth RPC and start pairing; then connect here and let Windows pair with it.", needs: "ble", control: false, plug: true },
        pluglan:{ label: "Shelly or Tasmota plug on your network", hint: "Type the plug's address. Repair Bench passes the requests on, as web pages can't reach your home network.", needs: "lan", control: false, plug: true },
        demo:   { label: "Demo supply (pretend)", hint: "Try the page: a pretend console that starts up when the output goes on.", needs: "none", control: true }
    };
    const SCPI_PROFILES = {
        generic: { label: "Generic / OWON / Keysight", v: "MEAS:VOLT?", i: "MEAS:CURR?", o: "OUTP?", setV: (x) => "VOLT " + x, setI: (x) => "CURR " + x, out: (on) => "OUTP " + (on ? "ON" : "OFF") },
        rigol:   { label: "Rigol DP800 (channel 1)", v: ":MEAS:VOLT? CH1", i: ":MEAS:CURR? CH1", o: ":OUTP? CH1", setV: (x) => ":SOUR1:VOLT " + x, setI: (x) => ":SOUR1:CURR " + x, out: (on) => ":OUTP CH1," + (on ? "ON" : "OFF") },
        siglent: { label: "Siglent SPD (channel 1)", v: "MEAS:VOLT? CH1", i: "MEAS:CURR? CH1", o: null, setV: (x) => "CH1:VOLT " + x, setI: (x) => "CH1:CURR " + x, out: (on) => "OUTP CH1," + (on ? "ON" : "OFF") }
    };
    function support(nav) {
        const n = nav || navigator || {};
        return { serial: !!(n.serial && n.serial.requestPort), usb: !!(n.usb && n.usb.requestDevice), hid: !!(n.hid && n.hid.requestDevice), meter: typeof CsMeter !== "undefined", none: true,
                 ble: !!(n.bluetooth && n.bluetooth.requestDevice), lan: typeof window !== "undefined" && !!window.CS_BENCH_LAN };
    }

    async function serialPort(baud, nav) {
        const port = await (nav || navigator).serial.requestPort();
        await port.open({ baudRate: baud });
        const writer = port.writable.getWriter(), reader = port.readable.getReader();
        let buf = [], waiters = [], stopped = false, busy = Promise.resolve();
        (async () => { try { while (!stopped) { const { value, done } = await reader.read(); if (done) break; for (const b of value) buf.push(b); waiters.forEach(w => w()); } } catch (e) { } })();
        const sleep = (ms) => new Promise(r => setTimeout(r, ms));
        function tx(bytes, o) {
            const run = async () => {
                buf = [];
                await writer.write(bytes);
                const t0 = Date.now(); let last = Date.now(), n = 0;
                while (Date.now() - t0 < (o.timeout || 600)) {
                    if (o.until && o.until(buf)) break;
                    if (buf.length !== n) { n = buf.length; last = Date.now(); }
                    else if (n && o.gap && Date.now() - last > o.gap) break;
                    await new Promise(r => { const w = () => { waiters = waiters.filter(x => x !== w); r(); }; waiters.push(w); setTimeout(w, 15); });
                }
                const out = Uint8Array.from(buf); buf = [];
                if (o.after) await sleep(o.after);
                return out;
            };
            const p = busy.then(run, run); busy = p.catch(() => { }); return p;
        }
        return { port, tx, close: async () => { stopped = true; try { await reader.cancel(); } catch (e) { } try { reader.releaseLock(); writer.releaseLock(); } catch (e) { } try { await port.close(); } catch (e) { } } };
    }

    function crc16(bytes) { let c = 0xffff; for (const b of bytes) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1; } return c; }
    function frame(arr) { const c = crc16(arr); return Uint8Array.from(arr.concat([c & 0xff, c >> 8])); }
    const RD_MODELS = {
        60061: ["RD6006", 2, 3], 60062: ["RD6006", 2, 3], 60065: ["RD6006P", 3, 4], 60121: ["RD6012", 2, 2], 60125: ["RD6012P", 3, 4],
        60181: ["RD6018", 2, 2], 60241: ["RD6024", 2, 2]
    };
    async function connectRiden(opt) {
        const sp = await serialPort(115200, opt && opt.nav), addr = 1;
        async function read(start, count) {
            const r = await sp.tx(frame([addr, 0x03, start >> 8, start & 0xff, 0, count]), { until: (b) => b.length >= 5 + 2 * count, timeout: 500 });
            if (r.length < 5 + 2 * count || r[1] !== 0x03 || crc16(Array.from(r.subarray(0, 3 + 2 * count))) !== (r[3 + 2 * count] | (r[4 + 2 * count] << 8))) throw new Error("No answer from the supply (check the interface setting: USB, 115200, address 1).");
            const out = []; for (let k = 0; k < count; k++) out.push((r[3 + 2 * k] << 8) | r[4 + 2 * k]); return out;
        }
        async function write(reg, val) {
            val = Math.max(0, Math.min(65535, Math.round(val)));
            await sp.tx(frame([addr, 0x10, reg >> 8, reg & 0xff, 0, 1, 2, val >> 8, val & 0xff]), { until: (b) => b.length >= 8, timeout: 500 });
        }
        let head;
        try { head = await read(0, 4); } catch (e) { await sp.close(); throw e; }
        const m = RD_MODELS[head[0]] || ["Riden (model " + head[0] + ")", 2, head[0] === 60062 || head[0] === 60061 ? 3 : 2];
        let vd = m[1], id = m[2]; const p12 = head[0] === 60125;
        const name = m[0] + " (firmware " + Math.floor(head[3] / 100) + "." + String(head[3] % 100).padStart(2, "0") + ")";
        let stop = false;
        (async () => {
            while (!stop) {
                try {
                    const r = await read(8, p12 ? 13 : 11);
                    if (p12) { vd = 3; id = r[12] ? 3 : 4; }
                    const V = Math.pow(10, vd), I = Math.pow(10, id);
                    got({ vset: r[0] / V, iset: r[1] / I, v: r[2] / V, i: r[3] / I, vin: r[6] / 100, prot: ["", "OVP", "OCP", "OPP"][r[8]] || "", cc: r[9] === 1, on: r[10] === 1, src: "riden" });
                } catch (e) { if (stop) break; setState({ state: "on", name, message: e.message }); await new Promise(r => setTimeout(r, 500)); }
            }
        })();
        return { name, caps: { set: true, output: true, vin: true },
                 setVolt: (v) => write(8, v * Math.pow(10, vd)), setCurr: (a) => write(9, a * Math.pow(10, id)), output: (on) => write(18, on ? 1 : 0),
                 stop: async () => { stop = true; await sp.close(); } };
    }

    async function connectKorad(opt) {
        const sp = await serialPort(9600, opt && opt.nav), dec = new TextDecoder(), enc = new TextEncoder();
        const q = async (cmd, n) => dec.decode(await sp.tx(enc.encode(cmd), { until: (b) => b.length >= n, gap: 60, timeout: 400, after: 80 }));
        const s = async (cmd) => { await sp.tx(enc.encode(cmd), { timeout: 60, after: 100 }); };
        const idn = (await q("*IDN?", 40)).replace(/[^\x20-\x7e]/g, "").trim();
        if (!idn) { await sp.close(); throw new Error("No answer from the supply — check the lead and that it's switched on."); }
        let stop = false;
        (async () => {
            while (!stop) {
                try {
                    const v = parseFloat(await q("VOUT1?", 5)), i = parseFloat(await q("IOUT1?", 5));
                    const st = (await sp.tx(enc.encode("STATUS?"), { until: (b) => b.length >= 1, timeout: 300, after: 80 }))[0];
                    got({ v, i, on: st != null ? !!(st & 0x40) : null, cc: st != null ? !(st & 0x01) : null, src: "korad" });
                } catch (e) { await new Promise(r => setTimeout(r, 400)); }
            }
        })();
        const num = (x, d) => Number(x).toFixed(d).padStart(d === 2 ? 5 : 5, "0");
        return { name: idn || "Korad supply", caps: { set: true, output: true },
                 setVolt: (v) => s("VSET1:" + num(v, 2)), setCurr: (a) => s("ISET1:" + num(a, 3)), output: (on) => s(on ? "OUT1" : "OUT0"),
                 stop: async () => { stop = true; await new Promise(r => setTimeout(r, 400)); await sp.close(); } };
    }

    async function scpiLoop(name, ask, send, prof) {
        let stop = false;
        (async () => {
            while (!stop) {
                try {
                    const v = parseFloat(await ask(prof.v)), i = parseFloat(await ask(prof.i));
                    let on = null; if (prof.o) { const o = String(await ask(prof.o)).trim(); on = /^(1|ON)/i.test(o); }
                    got({ v, i, on, src: "scpi" });
                } catch (e) { await new Promise(r => setTimeout(r, 400)); }
                await new Promise(r => setTimeout(r, 120));
            }
        })();
        return { name, caps: { set: true, output: true },
                 setVolt: (v) => send(prof.setV(Number(v).toFixed(3))), setCurr: (a) => send(prof.setI(Number(a).toFixed(3))), output: (on) => send(prof.out(on)),
                 stopLoop: () => { stop = true; } };
    }
    async function connectScpiSerial(opt) {
        const sp = await serialPort(+(opt && opt.baud) || 9600, opt && opt.nav), dec = new TextDecoder(), enc = new TextEncoder();
        const ask = async (cmd) => dec.decode(await sp.tx(enc.encode(cmd + "\n"), { until: (b) => b.includes(0x0a), timeout: 800 })).trim();
        const send = (cmd) => sp.tx(enc.encode(cmd + "\n"), { timeout: 50, after: 50 });
        let idn = ""; try { idn = await ask("*IDN?"); } catch (e) { }
        const prof = SCPI_PROFILES[(opt && opt.profile) || "generic"] || SCPI_PROFILES.generic;
        const d = await scpiLoop(idn || "SCPI supply", ask, send, prof);
        return Object.assign(d, { stop: async () => { d.stopLoop(); await new Promise(r => setTimeout(r, 300)); await sp.close(); } });
    }
    async function connectUsbtmc(opt) {
        if (!window.CsUsbTmc) throw new Error("The USB instrument code didn't load.");
        const inst = await CsUsbTmc.open(opt && opt.nav);
        let idn = ""; try { idn = await inst.query("*IDN?"); } catch (e) { }
        const prof = SCPI_PROFILES[(opt && opt.profile) || (/rigol/i.test(idn) ? "rigol" : /siglent/i.test(idn) ? "siglent" : "generic")] || SCPI_PROFILES.generic;
        const d = await scpiLoop(idn.split(",").slice(0, 2).join(" ") || inst.name, (c) => inst.query(c), (c) => inst.write(c), prof);
        return Object.assign(d, { stop: async () => { d.stopLoop(); await new Promise(r => setTimeout(r, 300)); await inst.close(); } });
    }

    const FN = [{ vendorId: 0x0483, productId: 0x003a, name: "FNIRSI FNB48" }, { vendorId: 0x0483, productId: 0x003b, name: "FNIRSI C1" },
                { vendorId: 0x2e3c, productId: 0x5558, name: "FNIRSI FNB58", slow: true }, { vendorId: 0x2e3c, productId: 0x0049, name: "FNIRSI FNB48S", slow: true }];
    const fnPacket = (cmd, chk) => { const p = new Uint8Array(64); p[0] = 0xaa; p[1] = cmd; p[63] = chk; return p; };
    function decodeFnirsi(d) {
        if (!d || d.length < 62 || d[1] !== 0x04) return null;
        const u32 = (o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0, u16 = (o) => d[o] | (d[o + 1] << 8);
        const out = [];
        for (let k = 0; k < 4; k++) { const o = 2 + 15 * k; out.push({ v: u32(o) / 100000, i: u32(o + 4) / 100000, dp: u16(o + 8) / 1000, dn: u16(o + 10) / 1000, temp: u16(o + 13) / 10 }); }
        return out;
    }
    async function connectFnirsi(opt) {
        const devs = await ((opt && opt.nav) || navigator).hid.requestDevice({ filters: FN.map(f => ({ vendorId: f.vendorId, productId: f.productId })) });
        const h = devs && devs[0]; if (!h) { const e = new Error("No meter picked."); e.name = "NotFoundError"; throw e; }
        if (!h.opened) await h.open();
        const info = FN.find(f => f.vendorId === h.vendorId && f.productId === h.productId) || { name: h.productName || "FNIRSI meter" };
        h.addEventListener("inputreport", (e) => {
            const d = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength), s = decodeFnirsi(d); if (!s) return;
            const t0 = Date.now() - 30;
            s.forEach((x, k) => got({ t: t0 + k * 10, v: x.v, i: x.i, dp: x.dp, dn: x.dn, temp: x.temp, src: "fnirsi" }));
        });
        const send = (p) => h.sendReport(0, p).catch(() => { });
        await send(fnPacket(0x81, 0x8e)); await send(fnPacket(0x82, 0x96));
        if (info.slow) await send(fnPacket(0x82, 0x96)); else await send(fnPacket(0x83, 0x9e));
        const keep = setInterval(() => send(fnPacket(0x83, 0x9e)), info.slow ? 1000 : 10);
        return { name: info.name, caps: { set: false, output: false }, stop: async () => { clearInterval(keep); try { await h.close(); } catch (e) { } } };
    }

    async function connectMeter(opt) {
        const M = typeof CsMeter !== "undefined" ? CsMeter : null; if (!M) throw new Error("The meter code didn't load.");
        if (!M.connected()) await M.connect(opt && opt.meterKind || "ble", opt);
        let volts = opt && +opt.volts || null, live = true;
        M.onReading((r) => { if (!live) return; if (r.mode === "dca" || r.mode === "aca") got({ i: isFinite(r.value) ? Math.abs(r.value) : NaN, v: volts, src: "meter" }); });
        return { name: "Meter: " + (M.status().name || "multimeter"), caps: { set: false, output: false }, setSupply: (v) => { volts = v; },
                 stop: async () => { live = false; await M.disconnect(); } };
    }

    function connectDemo() {
        let vset = 12, iset = 3, on = false, onAt = 0;
        function load(t) {
            if (t < 60) return 2.4 * (1 - t / 60) + 0.3;
            if (t < 1500) return 0.12;
            if (t < 2200) return 0.12 + (t - 1500) / 700 * 1.6;
            if (t < 6000) return 1.72 + 0.25 * Math.sin(t / 300);
            return 1.35;
        }
        const timer = setInterval(() => {
            const t = Date.now() - onAt;
            let i = on ? load(t) * (vset / 12) + (Math.random() - 0.5) * 0.01 : 0, v = on ? vset : 0, cc = false;
            if (i > iset) { cc = true; i = iset; v = on ? Math.max(0, vset * (iset / (load(t) * (vset / 12)))) : 0; }
            got({ v: +v.toFixed(2), i: +Math.max(0, i).toFixed(3), vset, iset, on, cc, vin: 24.1, src: "demo" });
        }, 100);
        return { name: "Demo supply", caps: { set: true, output: true, vin: true },
                 setVolt: async (v) => { vset = v; }, setCurr: async (a) => { iset = a; }, output: async (o) => { on = o; if (o) onAt = Date.now(); },
                 stop: async () => clearInterval(timer) };
    }

    function plugLoop(read, ms) {
        let stop = false, t = null, bad = false;
        const tick = async () => {
            if (stop) return;
            try { const x = await read(); if (x && !stop) { got(Object.assign({ src: "plug", plug: true }, x)); if (bad) { bad = false; setState(Object.assign({}, state, { message: "" })); } } }
            catch (e) { if (!stop) { bad = true; setState(Object.assign({}, state, { message: (e && e.message) || "No answer from the plug." })); } }
            if (!stop) t = setTimeout(tick, ms || 1000);
        };
        tick();
        return () => { stop = true; clearTimeout(t); };
    }
    async function connectHa(opt) {
        opt = opt || {};
        const base = String(opt.haUrl || "").trim().replace(/\/+$/, ""), token = String(opt.haToken || "").trim();
        if (!/^https?:\/\/[^\s/]+/i.test(base)) throw new Error("Type your Home Assistant address, e.g. https://myhome.duckdns.org:8123");
        if (typeof location !== "undefined" && location.protocol === "https:" && /^http:/i.test(base))
            throw new Error("This page is https, so it can only reach Home Assistant at an https address (for example your Home Assistant Cloud link). Repair Bench can use an http address.");
        if (!token) throw new Error("Paste a long-lived access token (in Home Assistant: your profile, Security, Long-lived access tokens).");
        const ent = (s) => String(s || "").trim().toLowerCase();
        const power = ent(opt.haPower), sw = ent(opt.haSwitch), volt = ent(opt.haVolt), curr = ent(opt.haCurr);
        if (!power && !sw) throw new Error("Give the plug's power sensor (e.g. sensor.bench_plug_power), its switch (e.g. switch.bench_plug), or both.");
        const call = async (path, body) => {
            let r;
            try { r = await fetch(base + path, { method: body ? "POST" : "GET", cache: "no-store", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); }
            catch (e) { throw new Error("Couldn't reach Home Assistant. Check the address, and add " + (typeof location !== "undefined" ? location.origin : "this page") + " to its allowed origins (Settings, System, Network, CORS allowed origins)."); }
            if (r.status === 401 || r.status === 403) throw new Error("Home Assistant didn't accept the token.");
            if (r.status === 404) throw new Error("Home Assistant doesn't have " + decodeURIComponent(path.split("/").pop()) + ".");
            if (!r.ok) throw new Error("Home Assistant answered " + r.status + ".");
            return r.json();
        };
        const val = (s) => { if (!s) return null; const u = String((s.attributes && s.attributes.unit_of_measurement) || ""), n = parseFloat(s.state); if (!isFinite(n)) return null; return /^kW$/i.test(u) ? n * 1000 : /^mA$/i.test(u) ? n / 1000 : /^mV$/i.test(u) ? n / 1000 : n; };
        const st = (id) => call("/api/states/" + encodeURIComponent(id));
        const first = await st(power || sw);
        const name = (first.attributes && first.attributes.friendly_name) || power || sw;
        const read = async () => {
            const [p, s, v, i] = await Promise.all([power ? st(power) : null, sw ? st(sw) : null, volt ? st(volt) : null, curr ? st(curr) : null]);
            return { p: val(p), on: s ? s.state === "on" : undefined, v: val(v), i: val(i) };
        };
        const stopLoop = plugLoop(read, 1000), dom = sw.split(".")[0];
        return { name: "Home Assistant: " + name, caps: { set: false, output: !!sw, plug: true },
                 output: async (on) => { if (sw) await call("/api/services/" + (dom === "light" || dom === "input_boolean" ? dom : "switch") + "/turn_" + (on ? "on" : "off"), { entity_id: sw }); },
                 stop: async () => stopLoop() };
    }
    const SHELLY = { svc: "5f6d4f53-5f52-5043-5f53-56435f49445f", data: "5f6d4f53-5f52-5043-5f64-6174615f5f5f",
                     tx: "5f6d4f53-5f52-5043-5f74-785f63746c5f", rx: "5f6d4f53-5f52-5043-5f72-785f63746c5f" };
    function shellyPick(status) {
        const k = Object.keys(status || {});
        return k.includes("switch:0") ? { m: "Switch", out: true } : k.includes("pm1:0") ? { m: "PM1", out: false } : k.includes("em1:0") ? { m: "EM1", out: false } : null;
    }
    const shellyReading = (r) => r ? { p: r.apower != null ? +r.apower : r.act_power != null ? +r.act_power : null, v: r.voltage != null ? +r.voltage : null, i: r.current != null ? +r.current : null, on: r.output != null ? !!r.output : undefined } : null;
    async function connectShellyBle(opt) {
        const bt = ((opt && opt.nav) || navigator).bluetooth;
        const d = await bt.requestDevice({ filters: [{ namePrefix: "Shelly" }, { namePrefix: "shelly" }, { services: [SHELLY.svc] }], optionalServices: [SHELLY.svc] });
        const gatt = await d.gatt.connect(), s = await gatt.getPrimaryService(SHELLY.svc);
        const [cd, ct, cr] = await Promise.all([s.getCharacteristic(SHELLY.data), s.getCharacteristic(SHELLY.tx), s.getCharacteristic(SHELLY.rx)]);
        const enc = new TextEncoder(), dec = new TextDecoder(); let id = 1, busy = Promise.resolve();
        const w = (c, b) => c.writeValueWithResponse ? c.writeValueWithResponse(b) : c.writeValue(b);
        const rpc = (method, params) => {
            const run = async () => {
                const body = enc.encode(JSON.stringify({ id: id++, src: "circuitscope", method, params: params || {} }));
                const len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, body.length);
                await w(ct, len); await w(cd, body);
                const n = (await cr.readValue()).getUint32(0), out = new Uint8Array(n); let have = 0, empty = 0;
                while (have < n && empty < 3) { const v = await cd.readValue(); const b = new Uint8Array(v.buffer, v.byteOffset, v.byteLength); if (!b.length) { empty++; continue; } out.set(b.subarray(0, n - have), have); have += b.length; }
                const res = JSON.parse(dec.decode(out.subarray(0, have)));
                if (res.error) throw new Error("The plug said: " + (res.error.message || res.error.code));
                return res.result;
            };
            const p = busy.then(run, run); busy = p.catch(() => { }); return p;
        };
        let info = {}, pick = null;
        try { info = await rpc("Shelly.GetDeviceInfo") || {}; pick = shellyPick(await rpc("Shelly.GetStatus")); }
        catch (e) { try { gatt.disconnect(); } catch (x) { } throw new Error("The plug didn't answer. Shelly plugs only take commands over Bluetooth once paired: in the Shelly app or the plug's web page, turn on Bluetooth RPC and start pairing, then connect again." + (e && e.message ? " (" + e.message + ")" : "")); }
        if (!pick) { try { gatt.disconnect(); } catch (x) { } throw new Error("That Shelly doesn't measure power."); }
        const stopLoop = plugLoop(async () => shellyReading(await rpc(pick.m + ".GetStatus", { id: 0 })), 1000);
        return { name: "Shelly: " + (info.name || info.model || d.name || "plug"), caps: { set: false, output: pick.out, plug: true },
                 output: async (on) => { if (pick.out) await rpc("Switch.Set", { id: 0, on: !!on }); },
                 stop: async () => { stopLoop(); try { gatt.disconnect(); } catch (e) { } } };
    }
    async function connectLan(opt) {
        const host = String((opt && opt.lanHost) || "").trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
        if (!/^[a-z0-9.\-:\[\]]+$/i.test(host)) throw new Error("Type the plug's address on your network, e.g. 192.168.1.50");
        const get = async (path) => {
            const r = await fetch("/api/lan?u=" + encodeURIComponent("http://" + host + path), { cache: "no-store" });
            if (r.status === 401) throw new Error("The plug wants a password. Turn its login off to use it here.");
            if (!r.ok) throw new Error("No answer from " + host + ".");
            return r.json();
        };
        let type = null, info = null;
        try { info = await get("/shelly"); if (info && (info.gen >= 2 || info.type || info.mac)) type = info.gen >= 2 ? "shelly2" : "shelly1"; } catch (e) { }
        if (!type) { try { info = await get("/cm?cmnd=Status%200"); if (info && info.Status) type = "tasmota"; } catch (e) { } }
        if (!type) throw new Error("No Shelly or Tasmota plug answered at " + host + ".");
        let read, output, name;
        if (type === "shelly2") {
            name = info.name || info.model || "Shelly";
            read = async () => shellyReading(await get("/rpc/Switch.GetStatus?id=0"));
            output = (on) => get("/rpc/Switch.Set?id=0&on=" + (on ? "true" : "false"));
        } else if (type === "shelly1") {
            name = info.type || "Shelly";
            read = async () => { const s = await get("/status"), m = (s.meters || [])[0] || {}, r = (s.relays || [])[0] || {}; return { p: m.power != null ? +m.power : null, v: s.voltage != null ? +s.voltage : null, on: r.ison != null ? !!r.ison : undefined }; };
            output = (on) => get("/relay/0?turn=" + (on ? "on" : "off"));
        } else {
            name = (info.Status.DeviceName || (info.Status.FriendlyName || [])[0] || "Tasmota");
            read = async () => { const [s, p] = await Promise.all([get("/cm?cmnd=Status%208"), get("/cm?cmnd=Power")]); const e = (s.StatusSNS || {}).ENERGY || {}; const pw = p.POWER || p.POWER1; return { p: e.Power != null ? +e.Power : null, v: e.Voltage != null ? +e.Voltage : null, i: e.Current != null ? +e.Current : null, on: pw ? pw === "ON" : undefined }; };
            output = (on) => get("/cm?cmnd=Power%20" + (on ? "On" : "Off"));
        }
        const stopLoop = plugLoop(read, 1000);
        return { name: name + " (" + host + ")", caps: { set: false, output: true, plug: true }, output: async (on) => { await output(on); }, stop: async () => stopLoop() };
    }

    function atorchSum(f) { let a = 0; for (let k = 2; k < 35; k++) a = (a + f[k]) & 0xff; return a ^ 0x44; }
    function decodeAtorch(f) {
        if (!f || f.length < 36 || f[0] !== 0xff || f[1] !== 0x55 || f[2] !== 0x01) return null;
        if (atorchSum(f) !== f[35]) return null;
        const u = (o, n) => { let x = 0; for (let k = 0; k < n; k++) x = x * 256 + f[o + k]; return x; };
        let r;
        if (f[3] === 0x03) r = { v: u(4, 3) / 100, i: u(7, 3) / 100, mah: u(10, 3), wh: u(13, 4) / 100, dn: u(17, 2) / 100, dp: u(19, 2) / 100, temp: u(21, 2), src: "atorch" };
        else if (f[3] === 0x01) r = { v: u(4, 3) / 10, i: u(7, 3) / 1000, p: u(10, 3) / 10, wh: u(13, 4) / 100, hz: u(20, 2) / 10, pf: u(22, 2) / 1000, temp: u(24, 2), src: "atorch", plug: true };
        else if (f[3] === 0x02) r = { v: u(4, 3) / 10, i: u(7, 3) / 1000, p: u(10, 3) / 10, wh: u(13, 4) / 100, temp: u(24, 2), src: "atorch" };
        else return { unsupported: f[3] };
        return r.v <= 400 && r.i <= 100 ? r : null;
    }
    async function connectAtorch(opt) {
        const bt = ((opt && opt.nav) || navigator).bluetooth, SVC = 0xffe0;
        const d = await bt.requestDevice({ filters: [{ services: [SVC] }, { namePrefix: "UD" }, { namePrefix: "UC96" }, { namePrefix: "J7" }, { namePrefix: "ATORCH" }], optionalServices: [SVC] });
        const gatt = await d.gatt.connect(), s = await gatt.getPrimaryService(SVC), chars = await s.getCharacteristics();
        const ch = chars.find(c => c.properties && c.properties.notify) || chars[0];
        if (!ch) throw new Error("That tester didn't offer its readings.");
        let buf = [], warned = false; const caps = { set: false, output: false };
        ch.addEventListener("characteristicvaluechanged", (e) => {
            const v = e.target.value; for (let k = 0; k < v.byteLength; k++) buf.push(v.getUint8(k));
            for (;;) {
                const i = buf.findIndex((b, k) => b === 0xff && buf[k + 1] === 0x55);
                if (i < 0) { buf = buf.slice(-1); return; }
                if (i > 0) buf = buf.slice(i);
                if (buf.length < 36) return;
                const r = decodeAtorch(buf.slice(0, 36)); buf = r ? buf.slice(36) : buf.slice(2);
                if (r && r.unsupported) { if (!warned) { warned = true; setState(Object.assign({}, state, { message: "this ATORCH model sends a kind of report we don't read yet (type " + r.unsupported + ")" })); } }
                else if (r) { if (r.plug && !caps.plug) { caps.plug = true; setState(Object.assign({}, state)); } got(r); }
            }
        });
        await ch.startNotifications();
        return { name: "ATORCH " + (d.name || "meter"), caps, stop: async () => { try { await ch.stopNotifications(); } catch (e) { } try { gatt.disconnect(); } catch (e) { } } };
    }

    function decodeUm(d) {
        if (!d || d.length < 130) return null;
        const u16 = (o) => (d[o] << 8) | d[o + 1], u32 = (o) => d[o] * 16777216 + (d[o + 1] << 16) + (d[o + 2] << 8) + d[o + 3];
        const id = u16(0), model = id === 0x0963 ? "UM24C" : id === 0x09c9 ? "UM25C" : id === 0x0d4c ? "UM34C" : null;
        if (!model) return null;
        const fine = model === "UM25C";
        return { model, v: u16(2) / (fine ? 1000 : 100), i: u16(4) / (fine ? 10000 : 1000), p: u32(6) / 1000, temp: u16(10), dp: u16(96) / 100, dn: u16(98) / 100, ohm: u32(122) / 10, src: "rdum" };
    }
    async function connectRdUm(opt) {
        const sp = await serialPort(9600, opt && opt.nav);
        let stop = false;
        const poll = async () => decodeUm(await sp.tx(Uint8Array.of(0xf0), { until: (b) => b.length >= 130, timeout: 1500 }));
        let first = await poll(); if (!first) first = await poll();
        if (!first) { await sp.close(); throw new Error("No reading from the tester. Pair it in your computer's Bluetooth settings first (the PIN is usually 1234), then pick its outgoing COM port."); }
        const { model, ...r0 } = first; got(r0);
        (async () => { while (!stop) { try { const r = await poll(); if (r && !stop) { delete r.model; got(r); } } catch (e) { } await new Promise(z => setTimeout(z, 250)); } })();
        return { name: "RuiDeng " + model, caps: { set: false, output: false }, stop: async () => { stop = true; await new Promise(z => setTimeout(z, 400)); await sp.close(); } };
    }

    async function connect(kind, opt) {
        const K = KINDS[kind]; if (!K) throw new Error("Unknown supply type.");
        const sup = support(opt && opt.nav); if (!sup[K.needs]) throw new Error(K.needs === "usb" ? "This browser can't reach USB instruments — use Chrome or Edge on a computer." : K.needs === "hid" ? "This browser can't reach USB meters — use Chrome or Edge on a computer." : K.needs === "ble" ? "This browser can't use Bluetooth devices — use Chrome or Edge on a computer or Android." : K.needs === "lan" ? "Plugs on your network work in Repair Bench (the free app for your computer); here, use Home Assistant or Bluetooth." : "This browser can't use serial ports — use Chrome or Edge on a computer.");
        await disconnect(true);
        setState({ state: "connecting", name: K.label });
        try {
            dev = kind === "riden" ? await connectRiden(opt) : kind === "korad" ? await connectKorad(opt) : kind === "scpi" ? await connectScpiSerial(opt)
                : kind === "usbtmc" ? await connectUsbtmc(opt) : kind === "fnirsi" ? await connectFnirsi(opt) : kind === "meter" ? await connectMeter(opt)
                : kind === "atorch" ? await connectAtorch(opt) : kind === "rdum" ? await connectRdUm(opt) : kind === "plugha" ? await connectHa(opt)
                : kind === "plugble" ? await connectShellyBle(opt) : kind === "pluglan" ? await connectLan(opt) : connectDemo();
            dev.kind = kind;
            setState({ state: "on", name: dev.name, kind });
            try { localStorage.setItem("cs-psu-kind", kind); } catch (e) { }
            return dev;
        } catch (e) {
            dev = null;
            const cancelled = e && (e.name === "NotFoundError" || e.name === "AbortError");
            setState({ state: cancelled ? "off" : "error", message: cancelled ? "" : (e && e.message) || "Couldn't connect." });
            if (!cancelled) throw e;
        }
    }
    async function disconnect(quiet) { const d = dev; dev = null; if (d) { try { await d.stop(); } catch (e) { } } if (!quiet) setState({ state: "off" }); }

    return { KINDS, SCPI_PROFILES, support, connect, disconnect, device: () => dev, status: () => state,
             onReading: (fn) => readingCbs.push(fn), onStatus: (fn) => statusCbs.push(fn),
             lastKind: () => { try { return localStorage.getItem("cs-psu-kind"); } catch (e) { return null; } },
             crc16, frame, decodeFnirsi, RD_MODELS, decodeAtorch, atorchSum, decodeUm, shellyPick, shellyReading };
})();
if (typeof window !== "undefined") window.CsPsu = CsPsu;
if (typeof module !== "undefined") module.exports = CsPsu;
