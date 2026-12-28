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
        demo:   { label: "Demo supply (pretend)", hint: "Try the page: a pretend console that starts up when the output goes on.", needs: "none", control: true }
    };
    const SCPI_PROFILES = {
        generic: { label: "Generic / OWON / Keysight", v: "MEAS:VOLT?", i: "MEAS:CURR?", o: "OUTP?", setV: (x) => "VOLT " + x, setI: (x) => "CURR " + x, out: (on) => "OUTP " + (on ? "ON" : "OFF") },
        rigol:   { label: "Rigol DP800 (channel 1)", v: ":MEAS:VOLT? CH1", i: ":MEAS:CURR? CH1", o: ":OUTP? CH1", setV: (x) => ":SOUR1:VOLT " + x, setI: (x) => ":SOUR1:CURR " + x, out: (on) => ":OUTP CH1," + (on ? "ON" : "OFF") },
        siglent: { label: "Siglent SPD (channel 1)", v: "MEAS:VOLT? CH1", i: "MEAS:CURR? CH1", o: null, setV: (x) => "CH1:VOLT " + x, setI: (x) => "CH1:CURR " + x, out: (on) => "OUTP CH1," + (on ? "ON" : "OFF") }
    };
    function support(nav) {
        const n = nav || navigator || {};
        return { serial: !!(n.serial && n.serial.requestPort), usb: !!(n.usb && n.usb.requestDevice), hid: !!(n.hid && n.hid.requestDevice), meter: typeof CsMeter !== "undefined", none: true };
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

    async function connect(kind, opt) {
        const K = KINDS[kind]; if (!K) throw new Error("Unknown supply type.");
        const sup = support(opt && opt.nav); if (!sup[K.needs]) throw new Error(K.needs === "usb" ? "This browser can't reach USB instruments — use Chrome or Edge on a computer." : K.needs === "hid" ? "This browser can't reach USB meters — use Chrome or Edge on a computer." : "This browser can't use serial ports — use Chrome or Edge on a computer.");
        await disconnect(true);
        setState({ state: "connecting", name: K.label });
        try {
            dev = kind === "riden" ? await connectRiden(opt) : kind === "korad" ? await connectKorad(opt) : kind === "scpi" ? await connectScpiSerial(opt)
                : kind === "usbtmc" ? await connectUsbtmc(opt) : kind === "fnirsi" ? await connectFnirsi(opt) : kind === "meter" ? await connectMeter(opt) : connectDemo();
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
             crc16, frame, decodeFnirsi, RD_MODELS };
})();
if (typeof window !== "undefined") window.CsPsu = CsPsu;
if (typeof module !== "undefined") module.exports = CsPsu;
