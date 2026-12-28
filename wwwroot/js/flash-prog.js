"use strict";
const CsFlash = (() => {
    const KINDS = {
        serprog: { label: "Pico / serprog programmer (USB serial)", hint: "A Raspberry Pi Pico with the pico-serprog firmware, or any serprog programmer. Fast and the most reliable.", needs: "serial" },
        ch341a:  { label: "CH341A USB programmer (beta)", hint: "The common black or green CH341A. On Windows give it the WinUSB driver with Zadig first. Its 3.3 V is fine for 3.3 V chips only — 1.8 V chips need the 1.8 V adapter.", needs: "usb" },
        practice: { label: "Practice chip (pretend)", hint: "A pretend 8 MB chip in this page, to try everything safely.", needs: "none" }
    };
    const MAKERS = { EF: "Winbond", C2: "Macronix", C8: "GigaDevice", "20": "Micron / ST / XMC", "1F": "Adesto / Atmel", BF: "SST / Microchip", "01": "Spansion / Cypress / Infineon",
                     "1C": "EON", "9D": "ISSI", "68": "Boya", "85": "Puya", "0B": "XTX", "5E": "Zbit", A1: "Fudan", "8C": "ESMT", "37": "AMIC", F8: "Fidelix", BA: "Zetta", "2C": "Micron" };
    function support(nav) { const n = nav || (typeof navigator !== "undefined" ? navigator : {}); return { serial: !!n.serial, usb: !!(n.usb && n.usb.requestDevice), none: true }; }
    const h2 = (x) => x.toString(16).toUpperCase().padStart(2, "0");
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));

    function identify(id) {
        const m = h2(id[0]), dev = h2(id[1]) + h2(id[2]), cap = id[2];
        const db = (typeof window !== "undefined" && window.CS_FLASH_CHIPS) || {};
        const name = (db[m] && db[m][dev]) || null;
        let size = cap >= 0x10 && cap <= 0x22 ? Math.pow(2, cap) : cap >= 0x32 && cap <= 0x3A ? Math.pow(2, cap - 0x20) : 0;
        if (m === "BF" && id[1] === 0x25) size = { 0x8D: 512 << 10, 0x8E: 1 << 20, 0x41: 2 << 20, 0x4A: 4 << 20, 0x4B: 8 << 20 }[cap] || size;
        const low = (m === "EF" && (id[1] === 0x60 || id[1] === 0x80)) || (m === "C2" && (id[1] === 0x25 || id[1] === 0x28)) || (m === "C8" && id[1] === 0x60) || (m === "20" && id[1] === 0xBB)
            || /1\.8 ?V|\bU\d/.test(name || "");
        const blank = id.every(x => x === 0xFF) || id.every(x => x === 0);
        return { id: h2(id[0]) + " " + h2(id[1]) + " " + h2(id[2]), maker: MAKERS[m] || (blank ? null : "Maker " + m), name, size, low, blank };
    }

    async function openSerprog(opt) {
        const port = await navigator.serial.requestPort({});
        await port.open({ baudRate: +(opt && opt.baud) || 115200, bufferSize: 1 << 16 });
        const writer = port.writable.getWriter(), reader = port.readable.getReader();
        let chunks = [], have = 0, wake = null, closed = false;
        (async () => {
            try { for (;;) { const { value, done } = await reader.read(); if (done) break; if (value && value.length) { chunks.push(value); have += value.length; if (wake) wake(); } } }
            catch (e) { } finally { closed = true; if (wake) wake(); }
        })();
        async function take(n, ms) {
            const end = Date.now() + (ms || 3000);
            while (have < n) {
                if (closed) throw new Error("The programmer was unplugged.");
                const left = end - Date.now(); if (left <= 0) throw new Error("The programmer stopped answering.");
                await new Promise(r => { wake = r; setTimeout(r, Math.min(left, 200)); }); wake = null;
            }
            const out = new Uint8Array(n); let o = 0;
            while (o < n) { const c = chunks[0], k = Math.min(c.length, n - o); out.set(c.subarray(0, k), o); o += k; if (k === c.length) chunks.shift(); else chunks[0] = c.subarray(k); }
            have -= n; return out;
        }
        const flush = () => { chunks = []; have = 0; };
        const write = (b) => writer.write(b instanceof Uint8Array ? b : Uint8Array.from(b));
        let busy = Promise.resolve();
        const one = (fn) => { const p = busy.then(fn, fn); busy = p.catch(() => { }); return p; };
        async function cmd(op, params, rlen, ms) {
            const buf = new Uint8Array(1 + (params ? params.length : 0)); buf[0] = op; if (params) buf.set(params, 1);
            await write(buf);
            const a = (await take(1, ms))[0];
            if (a === 0x15) throw new Error("The programmer refused command 0x" + h2(op) + ".");
            if (a !== 0x06) throw new Error("The programmer answered strangely (0x" + h2(a) + ") — wrong speed or not a serprog programmer?");
            return rlen ? take(rlen, ms) : new Uint8Array(0);
        }
        const u24 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255], le = (b) => b.reduce((a, x, i) => a + x * Math.pow(256, i), 0);
        let synced = false;
        for (let t = 0; t < 5 && !synced; t++) {
            flush(); await write([0x10]);
            try { const r = await take(2, 800); synced = r[0] === 0x15 && r[1] === 0x06; } catch (e) { }
            await sleep(50);
        }
        if (!synced) { try { reader.cancel(); } catch (e) { } try { writer.releaseLock(); await port.close(); } catch (e) { } throw new Error("No serprog programmer answered on that port. Check the firmware (e.g. pico-serprog) and the port."); }
        flush();
        const iface = le(await cmd(0x01, null, 2));
        if (iface !== 1) throw new Error("This serprog programmer speaks protocol version " + iface + ", not 1.");
        const map = await cmd(0x02, null, 32), has = (op) => !!(map[op >> 3] & (1 << (op & 7)));
        if (!has(0x13)) throw new Error("This programmer can't do SPI operations (no O_SPIOP).");
        let name = "serprog"; if (has(0x03)) { const nb = await cmd(0x03, null, 16); name = new TextDecoder().decode(nb).replace(/\0.*$/s, "").trim() || name; }
        if (has(0x05)) { const bus = (await cmd(0x05, null, 1))[0]; if (!(bus & 8)) throw new Error("This programmer doesn't do SPI."); }
        if (has(0x12)) await cmd(0x12, [8], 0);
        const serbuf = has(0x04) ? le(await cmd(0x04, null, 2)) : 16;
        let wmax = has(0x08) ? le(await cmd(0x08, null, 3)) || (1 << 24) : (1 << 24), rmax = has(0x11) ? le(await cmd(0x11, null, 3)) || (1 << 24) : (1 << 24);
        let freq = null;
        if (has(0x14)) { const f = +(opt && opt.freq) || 8000000; freq = le(await cmd(0x14, [f & 255, (f >> 8) & 255, (f >> 16) & 255, (f >>> 24) & 255], 4)); }
        if (has(0x15)) await cmd(0x15, [1], 0);
        const maxWrite = Math.max(1, Math.min(256, wmax - 4, serbuf >= 0x1000 ? 256 : serbuf - 11));
        return {
            name: name + (freq ? " · SPI " + (freq / 1e6).toFixed(freq >= 1e6 ? 1 : 3) + " MHz" : ""), kind: "serprog",
            maxRead: Math.min(rmax, 8192), maxWrite,
            spi: (out, rlen) => one(() => cmd(0x13, [...u24(out.length), ...u24(rlen || 0), ...out], rlen || 0, 4000 + (rlen || 0) / 50)),
            done: async () => { },
            close: async () => { try { if (has(0x15)) await one(() => cmd(0x15, [0], 0)); } catch (e) { } try { await reader.cancel(); } catch (e) { } try { writer.releaseLock(); } catch (e) { } try { await port.close(); } catch (e) { } }
        };
    }

    const REV = new Uint8Array(256); for (let i = 0; i < 256; i++) { let r = 0; for (let b = 0; b < 8; b++) if (i & (1 << b)) r |= 0x80 >> b; REV[i] = r; }
    async function openCh341a(opt) {
        const usb = ((opt && opt.nav) || navigator).usb;
        const dev = await usb.requestDevice({ filters: [{ vendorId: 0x1a86, productId: 0x5512 }] });
        await dev.open(); if (!dev.configuration) await dev.selectConfiguration(1);
        try { await dev.claimInterface(0); }
        catch (e) { try { await dev.close(); } catch (x) { } throw new Error("The CH341A is in use, or (on Windows) still has WCH's driver — switch it to WinUSB with Zadig."); }
        const out = (b) => dev.transferOut(2, b);
        async function inN(n) {
            const res = new Uint8Array(n); let asked = 0, got = 0; const q = [];
            while (got < n) {
                while (q.length < 32 && asked < n) { const k = Math.min(31, n - asked); q.push(dev.transferIn(2, k).then(r => ({ r, k }))); asked += k; }
                const { r } = await q.shift();
                if (r.status !== "ok") throw new Error("USB read failed (" + r.status + ").");
                const d = new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength);
                res.set(d.subarray(0, n - got), got); got += d.length;
            }
            return res;
        }
        await out(Uint8Array.of(0xAA, 0x60 | 0x01, 0x00));
        await out(Uint8Array.of(0xAB, 0x80 | 0x37, 0x40 | 0x3F, 0x20));
        let busy = Promise.resolve();
        const one = (fn) => { const p = busy.then(fn, fn); busy = p.catch(() => { }); return p; };
        async function spi(w, rlen) {
            rlen = rlen || 0;
            const total = w.length + rlen, packets = Math.ceil(total / 31) || 1;
            const buf = new Uint8Array(32 + packets * 32); let o = 0;
            buf.set([0xAB, 0x80 | 0x37, 0x80 | 0x37, 0x80 | 0x37, 0x80 | 0x36, 0x20], 0); o = 32;
            let wi = 0, left = total;
            for (let p = 0; p < packets; p++) {
                const k = Math.min(31, left); buf[o++] = 0xA8;
                for (let i = 0; i < k; i++) buf[o++] = wi < w.length ? REV[w[wi++]] : 0xFF;
                left -= k;
            }
            const r = await out(buf.subarray(0, o)); if (r.status !== "ok") throw new Error("USB write failed (" + r.status + ").");
            const back = await inN(total);
            const res = new Uint8Array(rlen); for (let i = 0; i < rlen; i++) res[i] = REV[back[w.length + i]];
            return res;
        }
        return {
            name: "CH341A", kind: "ch341a", maxRead: 4096, maxWrite: 256,
            spi: (w, rlen) => one(() => spi(w, rlen)),
            done: () => one(() => out(Uint8Array.of(0xAB, 0x80 | 0x37, 0x20))),
            close: async () => { try { await one(() => out(Uint8Array.of(0xAB, 0x80 | 0x37, 0x40 | 0x00, 0x20))); } catch (e) { } try { await dev.releaseInterface(0); } catch (e) { } try { await dev.close(); } catch (e) { } }
        };
    }

    function openPractice(opt) {
        const size = (opt && opt.size) || 8 << 20, mem = new Uint8Array(size).fill(0xFF);
        let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) >>> 24;
        mem.set([0x5A, 0xA5, 0xF0, 0x0F], 0x10);
        for (let i = 0x1000; i < 0x300000; i++) mem[i] = rnd();
        mem.set([0x5F, 0x46, 0x56, 0x48], 0x10028);
        for (let i = 0x500000; i < 0x7C0000; i++) mem[i] = rnd();
        let sr = 0, wel = false, four = false;
        const addrOf = (b, at) => four ? ((b[at] << 24) >>> 0) + (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3] : (b[at] << 16) + (b[at + 1] << 8) + b[at + 2];
        const al = () => four ? 4 : 3;
        return {
            name: "Practice chip", kind: "practice", maxRead: 65536, maxWrite: 256, mem,
            async spi(w, rlen) {
                await sleep(0);
                const op = w[0], res = new Uint8Array(rlen || 0).fill(0xFF);
                if (op === 0x9F) res.set([0xEF, 0x40, 0x17].slice(0, rlen));
                else if (op === 0x05) res[0] = sr | (wel ? 2 : 0);
                else if (op === 0x06) wel = true; else if (op === 0x04) wel = false;
                else if (op === 0xB7) four = true; else if (op === 0xE9) four = false;
                else if (op === 0x01) { if (wel) sr = w[1] & 0xFC; wel = false; }
                else if (op === 0x03) { const a = addrOf(w, 1) % size; res.set(mem.subarray(a, Math.min(size, a + rlen))); }
                else if (op === 0x02) { if (wel && !(sr & 0x1C)) { const a = addrOf(w, 1), page = a & ~255; for (let i = 0; i < w.length - 1 - al(); i++) { const x = page + ((a + i) & 255); mem[x] &= w[1 + al() + i]; } } wel = false; }
                else if (op === 0x20 || op === 0xD8) { if (wel && !(sr & 0x1C)) { const blk = op === 0x20 ? 4096 : 65536, a = addrOf(w, 1) & ~(blk - 1); mem.fill(0xFF, a, a + blk); } wel = false; }
                else if (op === 0xC7 || op === 0x60) { if (wel && !(sr & 0x1C)) mem.fill(0xFF); wel = false; await sleep(300); }
                return res;
            },
            done: async () => { }, close: async () => { }
        };
    }

    async function open(kind, opt) {
        const K = KINDS[kind]; if (!K) throw new Error("Unknown programmer.");
        if (!support()[K.needs]) throw new Error(K.needs === "serial" ? "This browser can't use serial ports — use Chrome or Edge on a computer." : "This browser can't reach USB devices — use Chrome or Edge on a computer.");
        return kind === "serprog" ? openSerprog(opt) : kind === "ch341a" ? openCh341a(opt) : openPractice(opt);
    }

    function chip(prog) {
        let four = false, size = 0;
        const op = (bytes, rlen) => prog.spi(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes), rlen || 0);
        const addr = (a) => four ? [(a >>> 24) & 255, (a >> 16) & 255, (a >> 8) & 255, a & 255] : [(a >> 16) & 255, (a >> 8) & 255, a & 255];
        async function id() { return identify(Array.from(await op([0x9F], 3))); }
        async function sfdpSize() {
            try {
                const h = await op([0x5A, 0, 0, 0, 0], 16);
                if (h[0] !== 0x53 || h[1] !== 0x46 || h[2] !== 0x44 || h[3] !== 0x50) return 0;
                const ptr = h[12] | (h[13] << 8) | (h[14] << 16), len = Math.min(16, h[11]) * 4;
                if (!ptr || len < 8) return 0;
                const t = await op([0x5A, (ptr >> 16) & 255, (ptr >> 8) & 255, ptr & 255, 0], len);
                const d2 = (t[4] | (t[5] << 8) | (t[6] << 16) | (t[7] << 24)) >>> 0;
                const bits = d2 & 0x80000000 ? Math.pow(2, d2 & 0x7FFFFFFF) : d2 + 1;
                const bytes = bits / 8; return bytes >= 4096 && bytes <= (1 << 30) ? bytes : 0;
            } catch (e) { return 0; }
        }
        const status = async () => (await op([0x05], 1))[0];
        async function waitReady(maxMs, every) {
            const end = Date.now() + maxMs;
            for (;;) { const s = await status(); if (!(s & 1)) return s; if (Date.now() > end) throw new Error("The chip stayed busy too long."); if (every) await sleep(every); }
        }
        const wren = () => op([0x06]);
        async function setSize(n) {
            size = n;
            if (n > (16 << 20) && !four) { await wren(); await op([0xB7]); four = true; }
            if (n <= (16 << 20) && four) { await op([0xE9]); four = false; }
        }
        async function unprotect() { await wren(); await op([0x01, 0x00]); await waitReady(2000, 5); return status(); }
        async function finish() { if (four) { try { await op([0xE9]); } catch (e) { } four = false; } if (prog.done) await prog.done(); }
        async function read(start, len, onp, stop) {
            const out = new Uint8Array(len), step = prog.maxRead; let done = 0;
            while (done < len) {
                if (stop && stop()) throw new Error("Stopped.");
                const n = Math.min(step, len - done);
                out.set(await op([0x03, ...addr(start + done)], n), done); done += n;
                if (onp) onp(done, len);
            }
            return out;
        }
        async function program(a, data) {
            for (let o = 0; o < data.length; o += prog.maxWrite) {
                const part = data.subarray(o, Math.min(data.length, o + prog.maxWrite));
                await wren(); await op(Uint8Array.from([0x02, ...addr(a + o), ...part]));
                await waitReady(100, 0);
            }
        }
        async function eraseSector(a) { await wren(); await op([0x20, ...addr(a)]); await waitReady(3000, 2); }
        async function eraseBlock(a) { await wren(); await op([0xD8, ...addr(a)]); await waitReady(8000, 10); }
        async function eraseChip(onp) { await wren(); await op([0xC7]); const t0 = Date.now(); for (;;) { const s = await status(); if (!(s & 1)) break; if (onp) onp(Date.now() - t0); if (Date.now() - t0 > 600000) throw new Error("The chip erase took too long."); await sleep(250); } }
        const blank = (b) => { for (let i = 0; i < b.length; i++) if (b[i] !== 0xFF) return false; return true; };
        const same = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
        async function write(img, onp, stop) {
            const n = img.length, B = 65536, S = 4096, P = 256; let done = 0, erased = 0, programmed = 0, skipped = 0;
            for (let b = 0; b < n; b += B) {
                if (stop && stop()) throw new Error("Stopped.");
                const len = Math.min(B, n - b), want = img.subarray(b, b + len);
                let cur = await read(b, len);
                if (same(cur, want)) { skipped += len; done += len; onp && onp(done, n, "same"); continue; }
                const need = []; for (let s = 0; s < len; s += S) { const c = cur.subarray(s, s + S), w = want.subarray(s, s + S); let e = false; for (let i = 0; i < c.length; i++) if ((c[i] & w[i]) !== w[i]) { e = true; break; } need.push(e); }
                if (len === B && need.every(Boolean)) { await eraseBlock(b); cur.fill(0xFF); erased += B; }
                else for (let k = 0; k < need.length; k++) if (need[k]) { await eraseSector(b + k * S); cur.fill(0xFF, k * S, (k + 1) * S); erased += S; }
                for (let p = 0; p < len; p += P) {
                    const w = want.subarray(p, p + P), c = cur.subarray(p, p + P);
                    if (same(w, c) || blank(w)) continue;
                    await program(b + p, w); programmed += w.length;
                    if (stop && stop()) throw new Error("Stopped.");
                }
                const back = await read(b, len);
                if (!same(back, want)) { let i = 0; while (back[i] === want[i]) i++; throw new Error("Verify failed at 0x" + (b + i).toString(16).toUpperCase() + " — the chip didn't take the data (write protection, a bad contact or a worn chip)."); }
                done += len; onp && onp(done, n, "write");
            }
            return { erased, programmed, skipped };
        }
        async function verify(img, onp, stop) {
            const step = 65536;
            for (let o = 0; o < img.length; o += step) {
                const want = img.subarray(o, Math.min(img.length, o + step)), got = await read(o, want.length, null, stop);
                for (let i = 0; i < want.length; i++) if (got[i] !== want[i]) return { ok: false, at: o + i };
                onp && onp(o + want.length, img.length);
            }
            return { ok: true };
        }
        return { id, sfdpSize, status, unprotect, setSize, read, write, verify, eraseChip, eraseSector, finish, size: () => size };
    }

    return { KINDS, MAKERS, support, open, chip, identify };
})();
if (typeof window !== "undefined") window.CsFlash = CsFlash;
if (typeof module !== "undefined") module.exports = CsFlash;
