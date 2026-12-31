"use strict";
const CsMeter = (() => {
    const readingCbs = [], statusCbs = [];
    let drv = null, last = null, state = { state: "off" };
    const emit = (list, x) => list.forEach(fn => { try { fn(x); } catch (e) { console.error(e); } });

    const KINDS = {
        ble:        { label: "Bluetooth meter", hint: "OWON B35T/B41T/OW18B, ZOYI, Aneng, BSIDE and other “Bluetooth DMM” meters", needs: "ble" },
        ut61eplus:  { label: "UNI-T UT61E+ / UT61B+ / UT61D+ / UT161 (USB cable)", hint: "The USB cable that came with the meter (CP2110)", needs: "hid" },
        ut61ehid:   { label: "UNI-T UT61E (UT-D04 USB cable)", hint: "The older UNI-T USB cable (WCH CH9325)", needs: "hid" },
        ut61eser:   { label: "UNI-T UT61E (serial cable)", hint: "RS-232 cable with a USB-serial adapter", needs: "serial" },
        de5000:     { label: "DER EE DE-5000 LCR / ESR meter (IR-USB cable)", hint: "Its IR-USB cable (shows up as a serial port). Turn the meter's PC link on: hold its PC button until the icon shows.", needs: "serial" },
        fluke:      { label: "Fluke 287 / 289", hint: "Fluke IR USB cable", needs: "serial" },
        scpi:       { label: "Bench meter (SCPI)", hint: "Owon XDM, Rigol, Siglent and others over USB-serial", needs: "serial" },
        text:       { label: "Other meter that sends text", hint: "Any meter whose serial output is lines like “3.301 V”", needs: "serial" },
        camera:     { label: "Any meter — read its screen with a camera", hint: "A webcam, USB microscope, capture card or any other camera pointed at the meter's display", needs: "camera" },
        remote:     { label: "Another device (phone, tablet or computer)", hint: "Scan a QR code: that device reads the meter with its camera, or has the meter connected to it", needs: "remote" }
    };
    function support(nav) {
        const n = nav || navigator || {};
        return { ble: !!(n.bluetooth && n.bluetooth.requestDevice), hid: !!(n.hid && n.hid.requestDevice), serial: !!(n.serial && n.serial.requestPort),
                 camera: !!(n.mediaDevices && n.mediaDevices.getUserMedia), remote: typeof fetch === "function" };
    }

    const PREFIX = { p: 1e-12, n: 1e-9, "µ": 1e-6, u: 1e-6, m: 1e-3, "": 1, k: 1e3, M: 1e6, G: 1e9 };
    function kindOf(mode) {
        if (mode === "dcv") return "voltage";
        if (mode === "diode") return "diode";
        if (mode === "ohm" || mode === "cont") return "resistance";
        return null;
    }
    function unitOf(mode) {
        return ({ dcv: "V", acv: "V", diode: "V", dca: "A", aca: "A", ohm: "Ω", cont: "Ω", cap: "F", ind: "H", hz: "Hz", duty: "%", tc: "°C", tf: "°F", hfe: "hFE" })[mode] || "";
    }
    function display(r) {
        if (r.ol) return "OL" + (r.unit ? " " + (r.prefix || "") + r.unit : "");
        const p = r.prefix || "", d = r.value / (PREFIX[p] || 1);
        const txt = r.digits != null ? d.toFixed(r.digits) : String(+d.toPrecision(6));
        return txt + " " + p + r.unit + (r.ac ? " AC" : (r.mode === "dcv" || r.mode === "dca") ? " DC" : "");
    }
    function make(o) {
        const r = Object.assign({ value: NaN, unit: unitOf(o.mode), prefix: "", mode: "", ac: false, ol: false, hold: false, auto: false, lowBat: false, digits: null }, o);
        if (!r.unit) r.unit = unitOf(r.mode);
        if (r.ol) r.value = Infinity;
        r.kind = kindOf(r.mode); r.display = display(r); r.t = Date.now();
        return r;
    }
    function autoPrefix(v, unit) {
        const a = Math.abs(v);
        if (!isFinite(a) || a === 0 || unit === "%" || unit === "hFE" || unit.indexOf("°") === 0) return "";
        if (a >= 1e6) return "M"; if (a >= 1e3) return "k"; if (a >= 1) return ""; if (a >= 1e-3) return "m"; if (a >= 1e-6) return "µ"; return "n";
    }

    const OWON_FN = ["dcv", "acv", "dca", "aca", "ohm", "cap", "hz", "duty", "tc", "tf", "diode", "cont", "hfe"];
    const OWON_SC = [null, "n", "µ", "m", "", "k", "M", null];
    function decodeOwon6(b) {
        if (!b || b.length !== 6 || b[1] < 0xf0) return null;
        const w0 = b[0] | (b[1] << 8), w1 = b[2] | (b[3] << 8), w2 = b[4] | (b[5] << 8);
        const fn = (w0 >> 6) & 0x0f, sc = (w0 >> 3) & 0x07, dp = w0 & 0x07;
        const mode = OWON_FN[fn]; if (!mode) return null;
        const prefix = OWON_SC[sc] == null ? "" : OWON_SC[sc];
        const ol = dp > 3;
        const mag = w2 & 0x7fff, neg = (w2 & 0x8000) !== 0;
        const shown = (neg ? -mag : mag) / Math.pow(10, dp);
        return make({ mode, prefix, ol, value: shown * PREFIX[prefix], digits: ol ? null : dp,
                      ac: mode === "acv" || mode === "aca", hold: !!(w1 & 0x01), auto: !!(w1 & 0x04), lowBat: !!(w1 & 0x08), src: "owon" });
    }
    function decodeOwon14(b) {
        if (!b || b.length !== 14) return null;
        const ch = (i) => String.fromCharCode(b[i]);
        if (ch(0) !== "+" && ch(0) !== "-") return null;
        const ol = ch(0) === "+" && ch(1) === "?" && ch(2) === "0" && ch(3) === ":" && ch(4) === "?";
        let v = 0;
        for (let i = 1; i <= 4; i++) { const d = b[i] - 48; if (!ol && (d < 0 || d > 9)) return null; v = v * 10 + d; }
        const dpc = ch(6), dps = dpc === "1" ? 3 : dpc === "2" ? 2 : dpc === "4" ? 1 : 0;
        if (ch(0) === "-") v = -v;
        const shown = v / Math.pow(10, dps);
        const u = b[10], f9 = b[9], ac = !!(b[7] & 0x08);
        let mode = "", prefix = "";
        if (u & 128) mode = (f9 & 4) ? "diode" : ac ? "acv" : "dcv";
        else if (u & 64) mode = ac ? "aca" : "dca";
        else if (u & 32) mode = (f9 & 8) ? "cont" : "ohm";
        else if (u & 4) mode = "cap";
        else if (u & 8) mode = "hz";
        else if (u & 2) mode = "tc";
        else if (u & 1) mode = "tf";
        else if (u & 16) mode = "hfe";
        else if (f9 & 2) mode = "duty";
        else if (f9 & 4) mode = "diode";
        if (!mode) return null;
        if (f9 & 0x80) prefix = "µ"; else if (f9 & 0x40) prefix = "m"; else if ((u & 32) && (f9 & 16)) prefix = "M"; else if ((u & 32) && (f9 & 32)) prefix = "k";
        else if (b[8] & 0x02) prefix = "n";
        return make({ mode, prefix, ol, value: shown * PREFIX[prefix], digits: ol ? null : dps, ac, hold: !!(b[7] & 0x02), auto: !!(b[7] & 0x20), lowBat: !!(b[8] & 0x04), src: "owon14" });
    }

    const ZKEY = [0x41, 0x21, 0x73, 0x55, 0xa2, 0xc1, 0x32, 0x71, 0x66, 0xaa, 0x3b, 0xd0, 0xe2, 0xa8, 0x33, 0x14, 0x20, 0x21, 0xaa, 0xbb];
    const ZSEG = { e: 0, b: 1, a: 2, g: 3, f: 4, d: 5, c: 6 };
    const ZDIG = { "abcefg": "0", "cf": "1", "acdeg": "2", "acdfg": "3", "bcdf": "4", "abdfg": "5", "abdefg": "6", "acf": "7", "abcdefg": "8", "abcdfg": "9",
                   "beg": "L", "": " ", "d": "-" };
    function zbits(raw) {
        const out = [];
        for (let i = 0; i < raw.length; i++) out.push((raw[i] ^ ZKEY[i]) & 0xff);
        return out;
    }
    function decodeZoyi(raw) {
        if (!raw || (raw.length !== 10 && raw.length !== 11)) return null;
        const d = zbits(raw);
        if (d[0] !== 0x5a || d[1] !== 0xa5) return null;
        const bit = (n) => (d[n >> 3] >> (n & 7)) & 1;
        const digit = (start) => {
            const on = Object.keys(ZSEG).filter(s => bit(start + ZSEG[s])).sort().join("");
            return ZDIG[on] != null ? ZDIG[on] : "?";
        };
        let txt = "";
        const starts = [29, 37, 45, 53], dps = [null, 36, 44, 52];
        starts.forEach((s, i) => { if (dps[i] != null && bit(dps[i])) txt += "."; txt += digit(s); });
        if (txt.indexOf("?") >= 0) return null;
        const minus = !!bit(28);
        const ol = /L/.test(txt) && /0/.test(txt);
        const has = (n) => !!bit(n);
        let mode = "";
        if (has(65)) mode = has(69) ? "diode" : has(67) ? "acv" : "dcv";
        else if (has(70)) mode = has(67) ? "aca" : "dca";
        else if (has(72)) mode = has(27) ? "cont" : "ohm";
        else if (has(68)) mode = "cap";
        else if (has(77)) mode = "hz";
        else if (has(79)) mode = "tc";
        else if (has(78)) mode = "tf";
        else if (has(69)) mode = "diode";
        if (!mode) return null;
        let prefix = has(64) ? "n" : has(71) ? "µ" : has(74) ? "m" : has(73) ? "k" : has(75) ? "M" : "";
        const num = txt.replace(/ /g, "");
        let shown = NaN, digits = null;
        if (!ol) {
            if (!/^\.?\d[\d.]*$/.test(num) && !/^\d*\.?\d+$/.test(num)) return null;
            shown = parseFloat(num.charAt(0) === "." ? "0" + num : num);
            if (isNaN(shown)) return null;
            if (minus) shown = -shown;
            const dot = num.indexOf("."); digits = dot < 0 ? 0 : num.length - dot - 1;
        }
        return make({ mode, prefix, ol, value: shown * PREFIX[prefix], digits, ac: has(67), hold: has(25), src: "zoyi" });
    }

    const UTP_MODE = { 0x00: "acv", 0x01: "acv", 0x02: "dcv", 0x03: "dcv", 0x04: "hz", 0x05: "duty", 0x06: "ohm", 0x07: "cont", 0x08: "diode", 0x09: "cap",
                       0x0c: "dca", 0x0d: "aca", 0x0e: "dca", 0x0f: "aca", 0x10: "dca", 0x11: "aca", 0x12: "hfe", 0x18: "acv" };
    function utpPrefix(code, range) {
        if (code === 0x01 || code === 0x03 || code === 0x0e || code === 0x0f) return "m";
        if (code === 0x0c || code === 0x0d) return "µ";
        if (code === 0x06) return range === 0 ? "" : range <= 3 ? "k" : "M";
        if (code === 0x09) return range <= 1 ? "n" : range <= 4 ? "µ" : "m";
        if (code === 0x04) return range <= 1 ? "" : range <= 4 ? "k" : "M";
        return "";
    }
    function sum16(arr) { let s = 0; for (const x of arr) s += x; return s & 0xffff; }
    function decodeUt61ePlus(frame) {
        if (!frame || frame.length < 19 || frame[0] !== 0xab || frame[1] !== 0xcd) return null;
        const len = frame[2]; if (frame.length < 3 + len || len < 14) return null;
        const body = frame.slice(0, 3 + len - 2), ck = (frame[3 + len - 2] << 8) | frame[3 + len - 1];
        if (sum16(body) !== ck) return null;
        const p = frame.slice(3, 3 + len);
        let code = p[0];
        const range = p[1] & 0x0f, txt = String.fromCharCode.apply(null, p.slice(2, 9));
        const flags = p[13];
        if (code === 0x19) code = (flags & 0x08) ? 0x00 : 0x02;
        const mode = UTP_MODE[code]; if (!mode) return null;
        const prefix = utpPrefix(code, range);
        const ol = /OL/i.test(txt);
        let shown = NaN, digits = null;
        if (!ol) {
            const t = txt.replace(/\s+/g, "");
            shown = parseFloat(t); if (isNaN(shown)) return null;
            if ((flags & 0x01) && shown > 0) shown = -shown;
            const dot = t.indexOf("."); digits = dot < 0 ? 0 : t.length - dot - 1;
        }
        return make({ mode, prefix, ol, value: shown * PREFIX[prefix], digits, ac: mode === "acv" || mode === "aca", src: "ut61e+" });
    }
    const UTP_REQUEST = [0xab, 0xcd, 0x03, 0x5e, 0x01, 0xd9];
    const UTP_CODES = { select: 0x4c, select2: 0x49, range: 0x46, auto: 0x47, rel: 0x48, hold: 0x4a, light: 0x4b, minmax: 0x41, minmaxoff: 0x42, peak: 0x4d, peakoff: 0x4e };
    const UTP_KEYS = [{ key: "select", label: "Select" }, { key: "select2", label: "Hz / %" }, { key: "range", label: "Range" }, { key: "auto", label: "Auto range" },
                      { key: "hold", label: "Hold" }, { key: "rel", label: "Rel Δ" }, { key: "minmax", label: "Max/Min" }, { key: "minmaxoff", label: "Max/Min off" },
                      { key: "peak", label: "Peak" }, { key: "peakoff", label: "Peak off" }, { key: "light", label: "Light" }];
    function utpCommand(k) {
        const c = UTP_CODES[k]; if (c == null) return null;
        const sum = 0xab + 0xcd + 0x03 + c;
        return [0xab, 0xcd, 0x03, c, (sum >> 8) & 0xff, sum & 0xff];
    }

    const ES_FN = {
        0x0b: ["dcv", [[4, ""], [3, ""], [2, ""], [1, ""], [2, "m"]]],
        0x03: ["ohm", [[2, ""], [4, "k"], [3, "k"], [2, "k"], [4, "M"], [3, "M"], [2, "M"]]],
        0x05: ["cont", [[2, ""]]],
        0x01: ["diode", [[4, ""]]],
        0x06: ["cap", [[3, "n"], [2, "n"], [4, "µ"], [3, "µ"], [2, "µ"], [4, "m"], [3, "m"], [2, "m"]]],
        0x02: ["hz", [[2, ""], [1, ""], [0, ""], [3, "k"], [2, "k"], [4, "M"], [3, "M"]]],
        0x0d: ["dca", [[2, "µ"], [1, "µ"]]],
        0x0f: ["dca", [[3, "m"], [2, "m"]]],
        0x00: ["dca", [[3, ""]]]
    };
    function decodeEs51922(b) {
        if (!b || b.length < 12) return null;
        const x = Array.from(b).map(v => v & 0x7f);
        const fn = x[6] & 0x0f, range = x[0] & 0x07, def = ES_FN[fn]; if (!def) return null;
        let mode = def[0]; const rd = def[1][Math.min(range, def[1].length - 1)];
        const st = x[7] & 0x0f, o3 = x[10] & 0x0f, o4 = x[11] & 0x0f;
        const ac = !!(o3 & 0x04);
        if (mode === "dcv" && ac) mode = "acv"; if (mode === "dca" && ac) mode = "aca";
        if (fn === 0x02 && (st & 0x08)) mode = "duty";
        const ol = !!(st & 0x01);
        let n = 0; for (let i = 1; i <= 5; i++) { const d = x[i] & 0x0f; if (!ol && d > 9) return null; n = n * 10 + d; }
        if (st & 0x04) n = -n;
        const digits = mode === "duty" ? 1 : rd[0], prefix = mode === "duty" ? "" : rd[1];
        return make({ mode, prefix, ol, value: (n / Math.pow(10, digits)) * PREFIX[prefix], digits: ol ? null : digits, ac,
                      hold: !!(o4 & 0x02), auto: !!(o3 & 0x02), lowBat: !!(st & 0x02), src: "es51922" });
    }

    const DE_FREQ = ["100 Hz", "120 Hz", "1 kHz", "10 kHz", "100 kHz"];
    const DE_UNIT = { 1: ["ohm", ""], 2: ["ohm", "k"], 3: ["ohm", "M"], 5: ["ind", "µ"], 6: ["ind", "m"], 7: ["ind", ""], 8: ["ind", "k"], 9: ["cap", "p"], 10: ["cap", "n"], 11: ["cap", "µ"], 12: ["cap", "m"] };
    const DE_SEC = { 1: "D", 2: "Q", 3: "ESR", 4: "θ" };
    function decodeDe5000(b) {
        if (!b || b.length < 17 || b[0] !== 0x00 || b[1] !== 0x0d) return null;
        const u = DE_UNIT[(b[8] >> 3) & 0x0f], dp = b[8] & 0x07, raw = (b[6] << 8) | b[7];
        if (!u) return null;
        const prefix = u[1], digits = dp <= 4 ? dp : 0, n = raw / Math.pow(10, digits);
        const r = make({ mode: u[0], prefix, value: n * PREFIX[prefix], digits, ol: raw === 0xffff, src: "de5000" });
        const sm = DE_SEC[b[10] & 0x0f];
        if (sm) {
            const sdp = b[13] <= 4 ? b[13] : 0, sv = ((b[11] << 8) | b[12]) / Math.pow(10, sdp);
            r.sec = { name: sm, value: sv, unit: sm === "ESR" ? "Ω" : sm === "θ" ? "°" : "" };
            r.display += " · " + sm + " " + sv.toFixed(sdp) + (r.sec.unit ? " " + r.sec.unit : "");
        }
        r.freq = DE_FREQ[b[3] >> 5] || ""; r.parallel = !!(b[2] & 0x80);
        if (r.freq) r.display += " · " + r.freq;
        return r;
    }

    const FLUKE_UNITS = { VDC: ["dcv", "V"], VAC: ["acv", "V"], "VAC+DC": ["acv", "V"], ADC: ["dca", "A"], AAC: ["aca", "A"], OHM: ["ohm", "Ω"],
                          F: ["cap", "F"], HZ: ["hz", "Hz"], CEL: ["tc", "°C"], FAR: ["tf", "°F"], PCT: ["duty", "%"], DBV: ["acv", "dBV"], DBM: ["acv", "dBm"] };
    function parseFluke(line) {
        const m = String(line || "").trim().replace(/^QM,/i, "").match(/^([+-]?\d+(?:\.\d+)?(?:E[+-]?\d+)?),([A-Z+_]+)(?:,([A-Z_]+))?/i);
        if (!m) return null;
        const u = FLUKE_UNITS[m[2].toUpperCase()]; if (!u) return null;
        const v = parseFloat(m[1]); const ol = Math.abs(v) > 9e36 || /OL/i.test(m[3] || "");
        return make({ mode: u[0], unit: u[1], ol, value: v, prefix: autoPrefix(v, u[1]), ac: u[0] === "acv" || u[0] === "aca", src: "fluke" });
    }
    function parseText(line, fallbackMode) {
        const s = String(line || "").trim(); if (!s) return null;
        if (/^\s*[+-]?\s*(O\.?L|OVER|OVLD)\b/i.test(s)) return make({ mode: fallbackMode || "ohm", ol: true, src: "text" });
        const m = s.match(/([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*(n|u|µ|m|k|K|M|G)?\s*(V|A|Ω|ohms?|F|Hz)?\s*(AC|DC)?/i);
        if (!m) return null;
        let p = m[2] || ""; if (p === "u") p = "µ"; if (p === "K") p = "k";
        const unit = (m[3] || "").toLowerCase(), ac = /ac/i.test(m[4] || "") || /\bAC\b/.test(s), diode = /diode|\bdio\b/i.test(s);
        let mode = fallbackMode || "dcv";
        if (unit === "v") mode = diode ? "diode" : ac ? "acv" : "dcv";
        else if (unit === "a") mode = ac ? "aca" : "dca";
        else if (unit.indexOf("oh") === 0 || unit === "ω" || unit === "Ω".toLowerCase()) mode = "ohm";
        else if (unit === "f") mode = "cap";
        else if (unit === "hz") mode = "hz";
        if (!m[3] && p === "M" && mode !== "ohm") p = "m";
        const v = parseFloat(m[1]) * (PREFIX[p] || 1);
        return make({ mode, prefix: m[2] ? p : autoPrefix(v, unitOf(mode)), value: v, ac, src: "text" });
    }

    function setState(s) { state = s; emit(statusCbs, s); }
    function got(r) { if (!r) return; last = r; emit(readingCbs, r); }

    async function connectBle(opt) {
        const services = [0xfff0, 0xffe0, 0xffb0, 0xff00, 0xffd0, 0xfee7, 0xffa0];
        const filters = ["BDM", "Bluetooth DMM", "BT-DMM", "ZOYI", "ZT-", "ANENG", "AN9", "BSIDE", "BABA", "OW18", "B35", "B41", "DMM"].map(n => ({ namePrefix: n }));
        const dev = await ((opt && opt.nav) || navigator).bluetooth.requestDevice(opt && opt.all ? { acceptAllDevices: true, optionalServices: services } : { filters, optionalServices: services });
        setState({ state: "connecting", name: dev.name || "Bluetooth meter" });
        const server = await dev.gatt.connect();
        let chosen = null;
        for (const svc of await server.getPrimaryServices().catch(() => [])) {
            for (const ch of await svc.getCharacteristics().catch(() => [])) {
                if (!(ch.properties.notify || ch.properties.indicate)) continue;
                if (!chosen || /fff4/i.test(ch.uuid)) chosen = ch;
            }
        }
        if (!chosen) { try { server.disconnect(); } catch (e) { } throw new Error("That device doesn't send readings the site understands."); }
        chosen.addEventListener("characteristicvaluechanged", (e) => {
            const v = e.target.value, b = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
            got(decodeOwon6(b) || decodeZoyi(b) || decodeOwon14(b));
        });
        await chosen.startNotifications();
        dev.addEventListener("gattserverdisconnected", () => { if (drv && drv.dev === dev) { drv = null; setState({ state: "off", message: "The meter disconnected." }); } });
        drv = { dev, name: dev.name || "Bluetooth meter", stop: async () => { try { await chosen.stopNotifications(); } catch (e) { } try { dev.gatt.disconnect(); } catch (e) { } } };
    }

    async function openHid(filters, nav) {
        let devs = await (nav || navigator).hid.requestDevice({ filters });
        const dev = devs && devs[0]; if (!dev) throw new Error("No meter cable picked.");
        if (!dev.opened) await dev.open();
        return dev;
    }
    async function connectUt61ePlus() {
        const dev = await openHid([{ vendorId: 0x10c4, productId: 0xea80 }], connectNav);
        setState({ state: "connecting", name: dev.productName || "UNI-T meter" });
        await dev.sendFeatureReport(0x41, Uint8Array.of(0x01));
        await dev.sendFeatureReport(0x50, Uint8Array.of(0x00, 0x00, 0x25, 0x80, 0x00, 0x00, 0x03, 0x00, 0x00));
        let buf = [];
        dev.addEventListener("inputreport", (e) => {
            const n = e.reportId, d = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
            for (let i = 0; i < Math.min(n, d.length); i++) buf.push(d[i]);
            for (;;) {
                const s = buf.indexOf(0xab); if (s < 0) { buf = []; break; }
                if (s > 0) buf = buf.slice(s);
                if (buf.length < 3) break;
                if (buf[1] !== 0xcd) { buf = buf.slice(1); continue; }
                const need = 3 + buf[2]; if (buf.length < need) break;
                got(decodeUt61ePlus(buf.slice(0, need))); buf = buf.slice(need);
            }
            if (buf.length > 512) buf = [];
        });
        const ask = () => dev.sendReport(UTP_REQUEST.length, Uint8Array.from(UTP_REQUEST)).catch(() => { });
        const timer = setInterval(ask, 350); ask();
        drv = { dev, name: dev.productName || "UNI-T UT61E+", stop: async () => { clearInterval(timer); try { await dev.close(); } catch (e) { } },
                keys: UTP_KEYS, press: (k) => { const c = utpCommand(k); return c ? dev.sendReport(c.length, Uint8Array.from(c)) : Promise.reject(new Error("Unknown button.")); } };
    }
    async function connectUt61eHid() {
        const dev = await openHid([{ vendorId: 0x1a86, productId: 0xe008 }, { vendorId: 0x04fa, productId: 0x2490 }], connectNav);
        setState({ state: "connecting", name: dev.productName || "UNI-T cable" });
        const baud = 19230;
        await dev.sendFeatureReport(0, Uint8Array.of(baud & 0xff, baud >> 8, 0, 0, 0x03)).catch(() => { });
        let line = [];
        dev.addEventListener("inputreport", (e) => {
            const d = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
            const n = d[0] & 0x07;
            for (let i = 1; i <= n && i < d.length; i++) {
                const c = d[i] & 0x7f; line.push(c);
                if (c === 0x0a) { if (line.length >= 14) got(decodeEs51922(line.slice(line.length - 14))); line = []; }
                if (line.length > 64) line = [];
            }
        });
        drv = { dev, name: dev.productName || "UNI-T UT61E", stop: async () => { try { await dev.close(); } catch (e) { } } };
    }

    async function connectSerial(kind, opt) {
        const port = await ((opt && opt.nav) || navigator).serial.requestPort();
        const cfg = kind === "ut61eser" ? { baudRate: 19200, dataBits: 7, parity: "odd", stopBits: 1 }
                  : kind === "fluke" ? { baudRate: 115200 }
                  : { baudRate: (opt && +opt.baud) || 9600 };
        await port.open(cfg);
        if (kind === "ut61eser") { try { await port.setSignals({ dataTerminalReady: true, requestToSend: false }); } catch (e) { } }
        setState({ state: "connecting", name: KINDS[kind].label });
        let stop = false, timer = 0;
        const writer = port.writable ? port.writable.getWriter() : null;
        const send = (s) => writer ? writer.write(new TextEncoder().encode(s)).catch(() => { }) : null;
        if (kind === "fluke") { timer = setInterval(() => send("QM\r"), 400); }
        let fallbackMode = opt && opt.mode;
        if (kind === "scpi") { const cmd = ((opt && opt.command) || "MEAS?").trim() + "\n"; timer = setInterval(() => send(cmd), 500); }
        const reader = port.readable.getReader();
        (async () => {
            let bytes = [];
            try {
                while (!stop) {
                    const { value, done } = await reader.read(); if (done) break;
                    for (const c of value) {
                        bytes.push(c);
                        if (kind === "de5000") {
                            const n = bytes.length;
                            if (n >= 17 && c === 0x0a && bytes[n - 2] === 0x0d && bytes[n - 17] === 0x00 && bytes[n - 16] === 0x0d) { got(decodeDe5000(bytes.slice(n - 17))); bytes = []; }
                            else if (n > 256) bytes = bytes.slice(-17);
                            continue;
                        }
                        const end = c === 0x0a || (c === 0x0d && kind === "fluke");
                        if (!end) { if (bytes.length > 256) bytes = []; continue; }
                        if (kind === "ut61eser") { if (bytes.length >= 14) got(decodeEs51922(bytes.slice(bytes.length - 14))); }
                        else {
                            const txt = new TextDecoder().decode(Uint8Array.from(bytes)).trim();
                            if (txt && txt !== "0") got(kind === "fluke" ? parseFluke(txt) : parseText(txt, fallbackMode));
                        }
                        bytes = [];
                    }
                }
            } catch (e) { }
            if (!stop && drv && drv.port === port) { drv = null; setState({ state: "off", message: "The meter's cable was unplugged." }); }
        })();
        drv = { port, name: KINDS[kind].label,
                keys: kind === "scpi" ? SCPI_KEYS : [],
                press: (k) => { const c = SCPI_CONF[k]; if (!c) return Promise.reject(new Error("Unknown function.")); fallbackMode = k; return Promise.resolve(send(c + "\n")); },
                stop: async () => {
            stop = true; clearInterval(timer);
            try { await reader.cancel(); } catch (e) { } try { reader.releaseLock(); } catch (e) { }
            try { if (writer) writer.releaseLock(); } catch (e) { } try { await port.close(); } catch (e) { }
        } };
    }

    const SCPI_CONF = { dcv: "CONF:VOLT:DC", acv: "CONF:VOLT:AC", ohm: "CONF:RES", cont: "CONF:CONT", diode: "CONF:DIOD", dca: "CONF:CURR:DC", aca: "CONF:CURR:AC", cap: "CONF:CAP", hz: "CONF:FREQ" };
    const SCPI_KEYS = [{ key: "dcv", label: "V DC" }, { key: "acv", label: "V AC" }, { key: "ohm", label: "Ω" }, { key: "cont", label: "Continuity" }, { key: "diode", label: "Diode" },
                       { key: "dca", label: "A DC" }, { key: "aca", label: "A AC" }, { key: "cap", label: "Capacitance" }, { key: "hz", label: "Hz" }];

    async function connectCamera(opt) {
        const cam = window.CsMeterCamera;
        if (!cam) throw new Error("The camera reader didn't load — reload the page and try again.");
        const ctl = await cam.start({ onReading: (o) => got(make(Object.assign({ src: "camera" }, o))),
                                      onClose: () => { if (drv && drv.cam) { drv = null; setState({ state: "off", message: "The camera reader was closed." }); } } });
        drv = { cam: true, name: "Camera: " + (ctl.name || "meter screen"), stop: async () => { try { ctl.stop(); } catch (e) { } },
                setMode: (m) => ctl.setMode ? ctl.setMode(m) : Promise.reject(new Error("Set the function in the camera reader.")) };
    }

    async function connectRemote() {
        const lm = window.CsLiveMeter;
        if (!lm) throw new Error("The device link didn't load — reload the page and try again.");
        const ctl = await lm.start({ onReading: (o) => got(make(Object.assign({ src: "remote" }, o))),
                                     onClose: () => { if (drv && drv.remote) { drv = null; setState({ state: "off", message: "The other device was unlinked." }); } } });
        drv = { remote: true, name: "Other device: " + (ctl.name || "linked"), stop: async () => { try { ctl.stop(); } catch (e) { } } };
    }

    let connectNav = null;
    function modeControl() {
        if (!drv) return "none";
        if (drv.setMode) return drv.cam ? "camera" : "set";
        if (drv.kind === "scpi") return "set";
        if (drv.kind === "ut61eplus") return "cycle";
        return "dial";
    }
    async function cycleTo(mode) {
        for (let i = 0; i < 5; i++) {
            if (last && last.mode === mode) return;
            await drv.press("select");
            const t0 = Date.now(), before = last && last.mode;
            while (Date.now() - t0 < 1400 && (!last || last.mode === before)) await new Promise(r => setTimeout(r, 100));
        }
        if (!last || last.mode !== mode) { const e = new Error("dial"); e.dial = true; throw e; }
    }
    async function setMode(mode) {
        const how = modeControl();
        if (how === "camera" || (how === "set" && drv.setMode)) return drv.setMode(mode);
        if (how === "set") return drv.press(mode);
        if (how === "cycle") return cycleTo(mode);
        const e = new Error("dial"); e.dial = true; throw e;
    }

    async function connect(kind, opt) {
        if (!KINDS[kind]) throw new Error("Unknown meter type.");
        connectNav = (opt && opt.nav) || null;
        const sup = support(connectNav), need = KINDS[kind].needs;
        if (!sup[need]) throw new Error(need === "ble" ? "This browser can't use Bluetooth meters. Use Chrome or Edge on a computer, or Chrome on Android."
                                     : need === "camera" ? "This browser can't use a camera here (it needs a secure https page and camera permission)."
                                                         : "This browser can't talk to USB meters. Use Chrome or Edge on a computer.");
        await disconnect(true);
        setState({ state: "connecting", name: KINDS[kind].label });
        try {
            if (kind === "ble") await connectBle(opt);
            else if (kind === "camera") await connectCamera(opt);
            else if (kind === "remote") await connectRemote();
            else if (kind === "ut61eplus") await connectUt61ePlus();
            else if (kind === "ut61ehid") await connectUt61eHid();
            else await connectSerial(kind, opt);
            drv.kind = kind;
            setState({ state: "on", name: drv.name, kind });
            try { localStorage.setItem("cs-meter-kind", kind); } catch (e) { }
        } catch (e) {
            drv = null;
            const cancelled = e && (e.name === "NotFoundError" || e.name === "AbortError");
            setState({ state: cancelled ? "off" : "error", message: cancelled ? "" : (e && e.message) || "Couldn't connect to the meter." });
            if (!cancelled) throw e;
        }
    }
    async function disconnect(quiet) {
        const d = drv; drv = null; last = null;
        if (d) { try { await d.stop(); } catch (e) { } }
        if (!quiet) setState({ state: "off" });
    }

    return {
        KINDS, support, connect, disconnect,
        onReading: (fn) => { readingCbs.push(fn); }, onStatus: (fn) => { statusCbs.push(fn); },
        last: () => last, status: () => state, connected: () => !!drv, lastKind: () => { try { return localStorage.getItem("cs-meter-kind"); } catch (e) { return null; } },
        keys: () => (drv && drv.keys) || [],
        press: (k) => drv && drv.press ? Promise.resolve(drv.press(k)) : Promise.reject(new Error("This meter can't be controlled from here.")),
        feed: (o, src) => got(make(Object.assign({ src: src || "feed" }, o))),
        useSource: async (name, stop, kind, setModeFn) => { await disconnect(true); drv = { name, stop: stop || (async () => { }), kind: kind || "feed", setMode: setModeFn || null }; setState({ state: "on", name, kind: drv.kind }); },
        modeControl, setMode,
        make, utpCommand,
        decodeOwon6, decodeOwon14, decodeZoyi, decodeUt61ePlus, decodeEs51922, decodeDe5000, parseFluke, parseText
    };
})();
if (typeof module !== "undefined") module.exports = CsMeter;
