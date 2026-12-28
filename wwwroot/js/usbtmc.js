"use strict";
const CsUsbTmc = (() => {
    const VENDORS = [0x1ab1  , 0xf4ec, 0xf4ed  , 0x0957, 0x2a8d  , 0x0699  , 0x5345  , 0x049f  , 0x0aad  , 0x164e  , 0x05ff  , 0x2184  ];
    async function open(nav) {
        const usb = (nav || navigator).usb;
        if (!usb) throw new Error("This browser can't reach USB instruments. Use Chrome or Edge on a computer.");
        const filters = [{ classCode: 0xfe, subclassCode: 0x03 }].concat(VENDORS.map(v => ({ vendorId: v })));
        const dev = await usb.requestDevice({ filters });
        await dev.open();
        if (!dev.configuration) await dev.selectConfiguration(1);
        let iface = null, alt = null;
        for (const i of dev.configuration.interfaces) for (const a of i.alternates) if (a.interfaceClass === 0xfe && a.interfaceSubclass === 0x03) { iface = i; alt = a; break; }
        if (!iface) {
            for (const i of dev.configuration.interfaces) for (const a of i.alternates) if (a.endpoints.some(e => e.type === "bulk" && e.direction === "out") && a.endpoints.some(e => e.type === "bulk" && e.direction === "in")) { iface = i; alt = a; break; }
        }
        if (!iface) { try { await dev.close(); } catch (e) { } throw new Error("That device doesn't look like a USB instrument (no USBTMC interface)."); }
        try { await dev.claimInterface(iface.interfaceNumber); }
        catch (e) { try { await dev.close(); } catch (x) { } throw new Error("The instrument is in use by another program, or (on Windows) still has its own driver — switch it to WinUSB with Zadig."); }
        if (alt.alternateSetting) { try { await dev.selectAlternateInterface(iface.interfaceNumber, alt.alternateSetting); } catch (e) { } }
        const epOut = alt.endpoints.find(e => e.type === "bulk" && e.direction === "out").endpointNumber;
        const epIn = alt.endpoints.find(e => e.type === "bulk" && e.direction === "in").endpointNumber;
        let tag = 0, busy = Promise.resolve();
        const nextTag = () => { tag = tag % 255 + 1; return tag; };
        function header(msgId, size, attr) {
            const t = nextTag(), h = new Uint8Array(12);
            h[0] = msgId; h[1] = t; h[2] = (~t) & 0xff; h[3] = 0;
            h[4] = size & 0xff; h[5] = (size >> 8) & 0xff; h[6] = (size >> 16) & 0xff; h[7] = (size >>> 24) & 0xff;
            h[8] = attr; return h;
        }
        async function rawWrite(bytes) {
            const h = header(1, bytes.length, 0x01), pad = (4 - (bytes.length % 4)) % 4;
            const buf = new Uint8Array(12 + bytes.length + pad); buf.set(h); buf.set(bytes, 12);
            const r = await dev.transferOut(epOut, buf); if (r.status !== "ok") throw new Error("USB write failed (" + r.status + ")");
        }
        async function rawRead(max) {
            max = max || 1 << 20;
            const out = []; let total = 0;
            for (let guard = 0; guard < 4096; guard++) {
                const req = header(2, max, 0);
                const w = await dev.transferOut(epOut, req); if (w.status !== "ok") throw new Error("USB read request failed");
                let r = await dev.transferIn(epIn, Math.min(max + 12 + 3, 1 << 20) & ~3 || 64);
                if (r.status === "stall") { await dev.clearHalt("in", epIn); r = await dev.transferIn(epIn, 64 * 1024); }
                const d = new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength);
                if (d.length < 12 || d[0] !== 2) throw new Error("The instrument answered in an unexpected way.");
                const size = d[4] | (d[5] << 8) | (d[6] << 16) | (d[7] << 24), eom = d[8] & 1;
                let got = d.subarray(12, 12 + size), have = got.length; out.push(got);
                while (have < size) {
                    const r2 = await dev.transferIn(epIn, Math.min(size - have + 3, 1 << 20) & ~3 || 64);
                    const d2 = new Uint8Array(r2.data.buffer, r2.data.byteOffset, r2.data.byteLength).subarray(0, size - have);
                    out.push(d2); have += d2.length; if (!d2.length) break;
                }
                total += size;
                if (eom || total >= max) break;
            }
            const all = new Uint8Array(total); let o = 0; for (const p of out) { all.set(p, o); o += p.length; }
            return all;
        }
        const serial = (fn) => { const p = busy.then(fn, fn); busy = p.catch(() => { }); return p; };
        const enc = new TextEncoder(), dec = new TextDecoder();
        return {
            name: (dev.manufacturerName ? dev.manufacturerName + " " : "") + (dev.productName || "USB instrument"),
            dev,
            write: (cmd) => serial(() => rawWrite(enc.encode(cmd.endsWith("\n") ? cmd : cmd + "\n"))),
            query: (cmd, opt) => serial(async () => { await rawWrite(enc.encode(cmd.endsWith("\n") ? cmd : cmd + "\n")); const b = await rawRead(opt && opt.max); return opt && opt.binary ? b : dec.decode(b).trim(); }),
            close: async () => { try { await dev.releaseInterface(iface.interfaceNumber); } catch (e) { } try { await dev.close(); } catch (e) { } }
        };
    }
    function block(bytes) {
        let i = 0; while (i < bytes.length && bytes[i] !== 0x23) i++;
        if (i >= bytes.length) return bytes;
        const n = bytes[i + 1] - 48; if (n <= 0 || n > 9) return bytes.subarray(i + 2);
        const len = parseInt(new TextDecoder().decode(bytes.subarray(i + 2, i + 2 + n)), 10);
        return bytes.subarray(i + 2 + n, i + 2 + n + len);
    }
    return { open, block, VENDORS };
})();
if (typeof window !== "undefined") window.CsUsbTmc = CsUsbTmc;
if (typeof module !== "undefined") module.exports = CsUsbTmc;
