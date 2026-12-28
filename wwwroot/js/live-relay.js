"use strict";
const CsLive = (() => {
    const token = () => (document.querySelector('meta[name="csrf-token"]') || {}).content || (document.querySelector('input[name="__RequestVerificationToken"]') || {}).value || "";
    function pair() {
        return fetch("/live/pair", { method: "POST", credentials: "same-origin", headers: { RequestVerificationToken: token() } })
            .then(r => r.json()).then(d => { if (!d.ok) throw new Error(d.error || "Couldn't make a link."); return d; });
    }
    function link(code, side, onMsg, onGone, startSince) {
        let stopped = false, since = startSince == null ? -1 : startSince, fails = 0, queue = [], sending = false, gone = false;
        async function loop() {
            while (!stopped) {
                try {
                    const r = await fetch("/live/" + encodeURIComponent(code) + "/poll?since=" + since, { credentials: "same-origin", cache: "no-store" });
                    const d = await r.json();
                    if (d.gone) { gone = true; if (onGone) onGone(); return; }
                    fails = 0;
                    const first = since < 0; since = d.seq;
                    if (!first) (d.msgs || []).forEach(m => { if (m.from !== side) { let data = m.data; try { data = JSON.parse(m.data); } catch (e) { } onMsg({ kind: m.kind, data, from: m.from }); } });
                } catch (e) { fails++; await new Promise(r => setTimeout(r, Math.min(10000, 500 * fails))); }
            }
        }
        async function flush() {
            if (sending || gone) return; sending = true;
            while (queue.length && !stopped) {
                const m = queue.shift();
                try {
                    const r = await fetch("/live/" + encodeURIComponent(code) + "/push", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", RequestVerificationToken: token() }, body: JSON.stringify({ kind: m.kind, data: JSON.stringify(m.data), from: side }) });
                    const d = await r.json().catch(() => ({}));
                    if (d.gone) { gone = true; if (onGone) onGone(); break; }
                } catch (e) { await new Promise(r => setTimeout(r, 800)); }
            }
            sending = false;
        }
        loop();
        return {
            push(kind, data) {
                queue = queue.filter(m => m.kind !== kind || /log|hello|stop|bye/.test(kind)); queue.push({ kind, data }); flush();
            },
            stop() { stopped = true; },
            gone: () => gone
        };
    }
    return { pair, link, token };
})();

const CsLiveMeter = (() => {
    function css() {
        if (document.getElementById("cs-lm-style")) return;
        const st = document.createElement("style"); st.id = "cs-lm-style";
        st.textContent = `
.cs-lm{position:fixed;inset:0;z-index:2147483000;background:rgba(2,6,23,.72);display:flex;align-items:center;justify-content:center;padding:1rem}
.cs-lm-box{background:var(--bg2,#111827);color:var(--text,#e5e7eb);border:1px solid var(--border,#334155);border-radius:14px;max-width:440px;width:100%;padding:1.1rem;text-align:center}
.cs-lm-box img{width:220px;height:220px;image-rendering:pixelated;background:#fff;border-radius:10px;padding:8px;margin:.6rem auto;display:block}
.cs-lm-code{font:700 1.8rem ui-monospace,monospace;letter-spacing:.18em}
.cs-lm-url{font-size:.82rem;word-break:break-all;color:var(--text3,#94a3b8)}
.cs-lm-mini{position:fixed;left:12px;bottom:12px;z-index:2147482000;background:var(--bg2,#111827);color:var(--text,#e5e7eb);border:1px solid var(--border,#334155);border-radius:10px;padding:.45rem .6rem;display:flex;gap:.5rem;align-items:center;box-shadow:0 6px 24px rgba(0,0,0,.4);font-size:.8rem}
.cs-lm-dot{width:.6rem;height:.6rem;border-radius:50%;background:#22c55e;box-shadow:0 0 0 3px rgba(34,197,94,.2)}
.cs-lm-dot.off{background:#f59e0b;box-shadow:none}`;
        document.head.appendChild(st);
    }
    const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

    async function start(cb) {
        css();
        const p = await CsLive.pair();
        const wrap = document.createElement("div"); wrap.className = "cs-lm"; wrap.setAttribute("role", "dialog");
        wrap.innerHTML = `<div class="cs-lm-box"><h3 style="font-size:1.05rem;margin:0 0 .3rem;"><i class="fas fa-mobile-screen"></i> Use another device as the meter</h3>
  <p style="font-size:.86rem;color:var(--text2,#cbd5e1);margin:0;">Scan this with the phone, tablet or computer next to your meter — or open the link and type the code.</p>
  <img alt="QR code for the link" src="${esc(p.qr)}"><div class="cs-lm-code">${esc(p.code)}</div><div class="cs-lm-url">${esc(p.url)}</div>
  <p style="font-size:.84rem;margin:.6rem 0 0;" data-k="st"><i class="fas fa-spinner fa-spin"></i> Waiting for the other device…</p>
  <button type="button" class="btn btn-secondary btn-sm" data-k="cancel" style="margin-top:.7rem;">Cancel</button></div>`;
        document.body.appendChild(wrap);
        let mini = null, joined = false, lastMsg = Date.now(), name = "other device", resolveIt, rejectIt, lk, watch;
        const done = new Promise((res, rej) => { resolveIt = res; rejectIt = rej; });
        function stop() {
            clearInterval(watch);
            if (lk) { try { lk.push("bye", {}); } catch (e) { } setTimeout(() => lk.stop(), 300); }
            wrap.remove(); if (mini) mini.remove();
        }
        function showMini() {
            wrap.remove();
            mini = document.createElement("div"); mini.className = "cs-lm-mini";
            mini.innerHTML = '<span class="cs-lm-dot"></span><div><div style="color:var(--text3,#94a3b8)">Meter on another device</div><b data-k="n"></b></div><button type="button" class="btn btn-sm btn-link" title="Unlink">×</button>';
            mini.querySelector("[data-k=n]").textContent = name;
            mini.querySelector("button").addEventListener("click", () => { stop(); if (cb && cb.onClose) cb.onClose(); });
            document.body.appendChild(mini);
        }
        lk = CsLive.link(p.code, "a", (m) => {
            lastMsg = Date.now();
            if (mini) mini.querySelector(".cs-lm-dot").classList.remove("off");
            if (m.kind === "hello") {
                name = (m.data && m.data.name) || name;
                if (!joined) { joined = true; showMini(); resolveIt({ name, stop }); }
                else if (mini) mini.querySelector("[data-k=n]").textContent = name;
            } else if (m.kind === "meter" && joined && m.data && cb && cb.onReading) {
                const o = Object.assign({}, m.data); if (o.ol || o.value == null) { o.ol = true; o.value = Infinity; }
                cb.onReading(o);
            } else if (m.kind === "bye") { stop(); if (cb && cb.onClose) cb.onClose(); }
        }, () => { if (joined) { stop(); if (cb && cb.onClose) cb.onClose(); } else wrap.querySelector("[data-k=st]").textContent = "The code ran out — close this and try again."; }, 0);
        watch = setInterval(() => { if (mini && Date.now() - lastMsg > 25000) mini.querySelector(".cs-lm-dot").classList.add("off"); }, 5000);
        wrap.querySelector("[data-k=cancel]").addEventListener("click", () => { stop(); const e = new Error("Cancelled"); e.name = "AbortError"; rejectIt(e); });
        return done;
    }
    return { start };
})();
if (typeof window !== "undefined") { window.CsLive = CsLive; window.CsLiveMeter = CsLiveMeter; }
