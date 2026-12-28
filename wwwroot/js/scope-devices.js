"use strict";
const CsScope = (() => {
    const COL = ["#facc15", "#22d3ee", "#f472b6", "#4ade80"];
    const KINDS = {
        usbtmc: { label: "Bench scope on USB (Rigol, Siglent, Keysight…)", hint: "SCPI over USB. On Windows, switch the scope's driver to WinUSB with Zadig first (one time).", needs: "usb" },
        hantek: { label: "Hantek 6022BE / 6022BL USB scope", hint: "The site loads the open-source firmware into the scope (it's forgotten when unplugged). On Windows the scope needs the WinUSB driver (Zadig).", needs: "usb" },
        sound:  { label: "Sound card (line in / microphone input)", hint: "Slow AC signals only (audio range). Never connect anything above about 1 V straight to a sound card — use a probe divider.", needs: "audio" },
        demo:   { label: "Demo signals (pretend)", hint: "A 1 kHz square wave and a noisy sine, to try the page.", needs: "none" }
    };
    function support(nav) { const n = nav || navigator || {}; return { usb: !!(n.usb && n.usb.requestDevice), audio: !!(n.mediaDevices && n.mediaDevices.getUserMedia), none: true }; }
    const num = (s) => { s = String(s || "").trim(); if (s.includes(" ")) s = s.slice(s.lastIndexOf(" ") + 1); const m = s.match(/[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?/); return m ? parseFloat(m[0]) : NaN; };

    async function connectUsbtmc(opt) {
        const inst = await CsUsbTmc.open(opt && opt.nav);
        let idn = ""; try { idn = await inst.query("*IDN?"); } catch (e) { }
        const make = /siglent/i.test(idn) ? "siglent" : /keysight|agilent/i.test(idn) ? "keysight" : "rigol";
        const name = idn ? idn.split(",").slice(0, 2).join(" ") : inst.name;
        async function onCh(n) {
            try { return make === "siglent" ? /ON/i.test(await inst.query("C" + n + ":TRA?")) : /^(1|ON)/i.test(await inst.query(":CHAN" + n + ":DISP?")); } catch (e) { return n === 1; }
        }
        async function captureOne(n) {
            if (make === "siglent") {
                const vdiv = num(await inst.query("C" + n + ":VDIV?")), ofst = num(await inst.query("C" + n + ":OFST?")), tdiv = num(await inst.query("TDIV?")), sara = num(await inst.query("SARA?"));
                const raw = CsUsbTmc.block(await inst.query("C" + n + ":WF? DAT2", { binary: true, max: 16 << 20 }));
                const v = new Float32Array(raw.length); for (let k = 0; k < raw.length; k++) { const c = raw[k] > 127 ? raw[k] - 256 : raw[k]; v[k] = c * vdiv / 25 - ofst; }
                return { v, dt: 1 / sara, t0: -(tdiv * 14 / 2) };
            }
            await inst.write(":WAV:SOUR CHAN" + n); await inst.write(":WAV:MODE NORM"); await inst.write(":WAV:FORM BYTE");
            const pre = (await inst.query(":WAV:PRE?")).split(",").map(parseFloat);
            const raw = CsUsbTmc.block(await inst.query(":WAV:DATA?", { binary: true, max: 16 << 20 }));
            const [, , , , xinc, xorig, xref, yinc, yorig, yref] = pre, v = new Float32Array(raw.length);
            for (let k = 0; k < raw.length; k++) v[k] = make === "keysight" ? (raw[k] - yref) * yinc + yorig : (raw[k] - yorig - yref) * yinc;
            return { v, dt: xinc, t0: xorig - xref * xinc };
        }
        const chs = [1, 2, 3, 4];
        return {
            name, kind: "usbtmc", make, caps: { remote: true, screenshot: true, channels: 4 },
            async capture() {
                const out = []; let dt = 1e-6, t0 = 0;
                for (const n of chs) { if (!(await onCh(n))) continue; const c = await captureOne(n); dt = c.dt; t0 = c.t0; out.push({ name: "CH" + n, v: c.v, color: COL[n - 1] }); }
                return { t0, dt, ch: out, info: name };
            },
            async screenshot() {
                const b = make === "siglent" ? await inst.query("SCDP", { binary: true, max: 8 << 20 }) : CsUsbTmc.block(await inst.query(make === "keysight" ? ":DISP:DATA? PNG,COL" : ":DISP:DATA? ON,OFF,PNG", { binary: true, max: 8 << 20 }));
                return new Blob([b], { type: make === "siglent" ? "image/bmp" : "image/png" });
            },
            run: () => inst.write(make === "siglent" ? "TRMD AUTO" : ":RUN"), stop: () => inst.write(make === "siglent" ? "STOP" : ":STOP"),
            single: () => inst.write(make === "siglent" ? "TRMD SINGLE" : ":SING"), auto: () => inst.write(make === "siglent" ? "ASET" : ":AUT"),
            close: () => inst.close()
        };
    }

    const HT = { rates: { 102: 20e3, 104: 40e3, 105: 50e3, 110: 100e3, 120: 200e3, 140: 400e3, 150: 500e3, 1: 1e6, 2: 2e6, 4: 4e6, 8: 8e6, 10: 10e6, 12: 12e6, 15: 15e6, 16: 16e6, 24: 24e6, 30: 30e6, 48: 48e6 },
                 ranges: { 1: "±5 V", 2: "±2.5 V", 5: "±1 V", 10: "±500 mV" } };
    function ihex(text) {
        const out = [];
        for (const raw of text.split(/\r?\n/)) {
            const l = raw.trim(); if (!l.startsWith(":")) continue;
            const len = parseInt(l.slice(1, 3), 16), addr = parseInt(l.slice(3, 7), 16), type = parseInt(l.slice(7, 9), 16);
            if (type === 1) break; if (type !== 0) continue;
            const d = new Uint8Array(len); for (let k = 0; k < len; k++) d[k] = parseInt(l.slice(9 + 2 * k, 11 + 2 * k), 16);
            let sum = len + (addr & 255) + (addr >> 8) + type; d.forEach(x => sum += x); if (((sum + parseInt(l.slice(-2), 16)) & 255) !== 0) throw new Error("Firmware file damaged (checksum).");
            out.push({ addr, data: d });
        }
        return out;
    }
    async function connectHantek(opt) {
        const usb = ((opt && opt.nav) || navigator).usb;
        const filters = [{ vendorId: 0x04b4, productId: 0x6022 }, { vendorId: 0x04b4, productId: 0x602a }, { vendorId: 0x04b5, productId: 0x6022 }, { vendorId: 0x04b5, productId: 0x602a }];
        const dev = await usb.requestDevice({ filters });
        await dev.open(); if (!dev.configuration) await dev.selectConfiguration(1);
        const ctl = (req, value, data) => dev.controlTransferOut({ requestType: "vendor", recipient: "device", request: req, value: value || 0, index: 0 }, data);
        const bl = dev.productId === 0x602a;
        if (dev.vendorId === 0x04b4) {
            const fw = window.CS_HANTEK_FW; if (!fw) throw new Error("The scope firmware didn't load — reload the page.");
            await ctl(0xa0, 0xe600, Uint8Array.of(1));
            for (const r of ihex(bl ? fw.bl : fw.be)) for (let o = 0; o < r.data.length; o += 64) await ctl(0xa0, r.addr + o, r.data.subarray(o, o + 64));
            await ctl(0xa0, 0xe600, Uint8Array.of(0));
            try { await dev.close(); } catch (e) { }
            const e = new Error("Firmware loaded — the scope restarts as a new USB device. Press Connect again and pick it (it now shows as 04B5:" + (bl ? "602A" : "6022") + ").");
            e.reconnect = true; throw e;
        }
        await dev.claimInterface(0);
        let rate = 1, ranges = { 1: 1, 2: 1 }, nch = 2;
        await ctl(0xe4, 0, Uint8Array.of(nch)); await ctl(0xe2, 0, Uint8Array.of(rate)); await ctl(0xe0, 0, Uint8Array.of(1)); await ctl(0xe1, 0, Uint8Array.of(1));
        return {
            name: "Hantek " + (bl ? "6022BL" : "6022BE"), kind: "hantek", caps: { remote: false, screenshot: false, ranges: HT.ranges, rates: HT.rates, channels: 2 },
            async setRate(idx) { rate = +idx; await ctl(0xe2, 0, Uint8Array.of(rate)); },
            async setRange(ch, idx) { ranges[ch] = +idx; await ctl(ch === 1 ? 0xe0 : 0xe1, 0, Uint8Array.of(+idx)); },
            async setChannels(n) { nch = n; await ctl(0xe4, 0, Uint8Array.of(n)); },
            async capture(o) {
                const pts = (o && o.points) || 20000;
                await ctl(0xe3, 0, Uint8Array.of(1));
                const r = await dev.transferIn(6, pts * nch);
                await ctl(0xe3, 0, Uint8Array.of(0)).catch(() => { });
                const d = new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength), n = Math.floor(d.length / nch), out = [];
                for (let c = 0; c < nch; c++) {
                    const v = new Float32Array(n), k = 5.12 / (ranges[c + 1] * 128);
                    for (let i = 0; i < n; i++) v[i] = (d[i * nch + c] - 128) * k;
                    out.push({ name: "CH" + (c + 1), v, color: COL[c] });
                }
                return { t0: 0, dt: 1 / (HT.rates[rate] || 1e6), ch: out, info: this.name + " · " + (HT.rates[rate] / 1e6) + " MS/s" };
            },
            close: async () => { try { await dev.releaseInterface(0); } catch (e) { } try { await dev.close(); } catch (e) { } }
        };
    }

    async function connectSound(opt) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: opt && opt.deviceId ? { exact: opt.deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 } });
        const ac = new (window.AudioContext || window.webkitAudioContext)();
        const src = ac.createMediaStreamSource(stream), split = ac.createChannelSplitter(2), an = [ac.createAnalyser(), ac.createAnalyser()];
        src.connect(split); an.forEach((a, k) => { a.fftSize = 32768; split.connect(a, k); });
        const two = (stream.getAudioTracks()[0].getSettings().channelCount || 1) > 1;
        let cal = (opt && +opt.cal) || 1;
        return {
            name: "Sound card: " + (stream.getAudioTracks()[0].label || "input"), kind: "sound", caps: { remote: false, screenshot: false, channels: two ? 2 : 1, cal: true },
            setCal: (x) => { cal = +x || 1; },
            async capture() {
                if (ac.state === "suspended") await ac.resume();
                const out = [];
                for (let k = 0; k < (two ? 2 : 1); k++) { const v = new Float32Array(an[k].fftSize); an[k].getFloatTimeDomainData(v); for (let i = 0; i < v.length; i++) v[i] *= cal; out.push({ name: two ? (k ? "Right" : "Left") : "Input", v, color: COL[k] }); }
                return { t0: 0, dt: 1 / ac.sampleRate, ch: out, info: "Sound card · " + ac.sampleRate / 1000 + " kHz" };
            },
            close: async () => { stream.getTracks().forEach(t => t.stop()); try { await ac.close(); } catch (e) { } }
        };
    }

    function connectDemo() {
        let ph = 0;
        return {
            name: "Demo signals", kind: "demo", caps: { remote: false, screenshot: false, channels: 2 },
            async capture() {
                const n = 5000, dt = 2e-6, a = new Float32Array(n), b = new Float32Array(n); ph += 0.37;
                for (let i = 0; i < n; i++) {
                    const t = i * dt + ph * 1e-3;
                    a[i] = ((t * 1000) % 1 < 0.5 ? 3.3 : 0) + (Math.random() - 0.5) * 0.04;
                    b[i] = 1.2 * Math.sin(2 * Math.PI * 2500 * t) + 0.6 + (Math.random() - 0.5) * 0.08;
                }
                await new Promise(r => setTimeout(r, 60));
                return { t0: 0, dt, ch: [{ name: "CH1", v: a, color: COL[0] }, { name: "CH2", v: b, color: COL[1] }], info: "Demo · 500 kS/s" };
            },
            close: async () => { }
        };
    }

    async function connect(kind, opt) {
        const K = KINDS[kind]; if (!K) throw new Error("Unknown scope type.");
        if (!support()[K.needs]) throw new Error(K.needs === "usb" ? "This browser can't reach USB instruments — use Chrome or Edge on a computer." : "This browser can't use audio inputs here.");
        if ((kind === "usbtmc") && !window.CsUsbTmc) throw new Error("The USB instrument code didn't load.");
        return kind === "usbtmc" ? connectUsbtmc(opt) : kind === "hantek" ? connectHantek(opt) : kind === "sound" ? connectSound(opt) : connectDemo();
    }

    function measure(v, dt) {
        const n = v.length; if (!n) return null;
        let mn = Infinity, mx = -Infinity, sum = 0, sq = 0;
        for (let i = 0; i < n; i++) { const x = v[i]; if (x < mn) mn = x; if (x > mx) mx = x; sum += x; sq += x * x; }
        const avg = sum / n, rms = Math.sqrt(sq / n), mid = (mn + mx) / 2, hyst = (mx - mn) * 0.1;
        const rises = [], falls = []; let st = v[0] > mid ? 1 : 0;
        for (let i = 1; i < n; i++) {
            if (st === 0 && v[i] > mid + hyst) { st = 1; rises.push(i); }
            else if (st === 1 && v[i] < mid - hyst) { st = 0; falls.push(i); }
        }
        let freq = null, period = null, duty = null;
        if (rises.length >= 2 && mx - mn > 1e-3) {
            period = (rises[rises.length - 1] - rises[0]) / (rises.length - 1) * dt; freq = 1 / period;
            let hi = 0, cnt = 0; for (let k = 0; k < rises.length - 1; k++) { const f = falls.find(x => x > rises[k] && x < rises[k + 1]); if (f) { hi += (f - rises[k]); cnt++; } }
            if (cnt) duty = hi / cnt * dt / period * 100;
        }
        let rise = null;
        if (rises.length) {
            const lo = mn + (mx - mn) * 0.1, up = mn + (mx - mn) * 0.9; let a = rises[0], b = rises[0];
            while (a > 0 && v[a] > lo) a--; while (b < n - 1 && v[b] < up) b++;
            if (b > a) rise = (b - a) * dt;
        }
        return { min: mn, max: mx, pp: mx - mn, avg, rms, freq, period, duty, rise };
    }
    function trigger(v, level, rising, from) {
        for (let i = Math.max(1, from || 1); i < v.length; i++) if (rising ? v[i - 1] < level && v[i] >= level : v[i - 1] > level && v[i] <= level) return i;
        return -1;
    }
    function spectrum(v, dt) {
        let n = 1; while (n * 2 <= Math.min(v.length, 16384)) n *= 2;
        const re = new Float64Array(n), im = new Float64Array(n);
        for (let i = 0; i < n; i++) re[i] = v[i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));
        for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
        for (let len = 2; len <= n; len <<= 1) {
            const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
            for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) {
                const ur = re[i + k], ui = im[i + k], vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
                re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
        }
        const m = n / 2, f = new Float32Array(m), db = new Float32Array(m);
        for (let k = 0; k < m; k++) { f[k] = k / (n * dt); db[k] = 20 * Math.log10(Math.max(1e-9, Math.hypot(re[k], im[k]) / m)); }
        return { f, db };
    }
    return { KINDS, support, connect, measure, trigger, spectrum, ihex, HT, COL };
})();
if (typeof window !== "undefined") window.CsScope = CsScope;
if (typeof module !== "undefined") module.exports = CsScope;
