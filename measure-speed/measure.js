// 実機の速さを測る。ArchView360の歩行ページ（main）には手を入れず、外側から開いて、回して、歩いて、数える。通信しない。
// 最初の4つは、ページ本体（viewer.js）より先に用意する物。
{
  const M = (window.MEASURE = { models: window.MEASURE_MODELS, waiting: new Map(), vr: [], renderer: null, last: null });
  M.data = (id, b64) => M.waiting.get(id)?.(b64);
  // 画像は blob: で読まれる。通信を止めたページでも読めるように、手元の中身をそのまま返す
  const blobs = new Map(); const make = URL.createObjectURL.bind(URL); const drop = URL.revokeObjectURL.bind(URL); const get = window.fetch?.bind(window);
  URL.createObjectURL = (b) => { const u = make(b); if (b instanceof Blob) blobs.set(u, b); return u; };
  URL.revokeObjectURL = (u) => { blobs.delete(u); drop(u); };
  if (get) window.fetch = (u, ...a) => { const b = blobs.get(typeof u === 'string' ? u : u?.url); return b ? Promise.resolve(new Response(b)) : get(u, ...a); };
  // VRの1コマごとの時刻を、VRの側の時計で数える
  const xr = navigator.xr;
  if (xr?.requestSession) {
    const ask = xr.requestSession.bind(xr);
    const watched = async (...a) => { const s = await ask(...a); M.watch?.(s); return s; };
    try { Object.defineProperty(xr, 'requestSession', { value: watched, configurable: true }); } catch { /* 数えられないだけで、VRは動く */ }
  }
  // 自己点検の入口から、描く部品（renderer）を受け取る
  window.SHC_SELF_CHECK = (debug, renderer) => { M.renderer = renderer; };
  let first; window.SHC_PACKAGE = { files: [{ level: '準備', bytes: 0, triangles: 0, load: () => new Promise((r) => { first = r; }) }] };
  M.boot = (buf) => first(buf);
}

addEventListener('DOMContentLoaded', () => setTimeout(async () => {
  const M = window.MEASURE; const gw = () => window.__gw; const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  const until = async (f, what, ms = 180000) => { const t = performance.now(); while (!f()) { if (performance.now() - t > ms) throw new Error(`時間切れ：${what}`); await sleep(20); } };
  const settled = () => (gw().loaded || gw().error) && !gw().loading;
  const KEY = 'gw-measure'; const save = (o) => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* 残せないだけ */ } }; const kept = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };

  async function files(m) { // 階ごとのGLB。測る前に、手元に全部そろえる
    if (!m.ready) {
      m.ready = [];
      for (const f of m.files) {
        const b64 = await new Promise((ok, no) => { const s = document.createElement('script'); M.waiting.set(f.id, (v) => { M.waiting.delete(f.id); s.remove(); ok(v); }); s.onerror = () => no(new Error(`${f.src} を読めません`)); s.src = f.src; document.head.append(s); });
        const buf = await new Response(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
        m.ready.push({ name: `${f.level}.glb`, size: buf.byteLength, arrayBuffer: async () => buf.slice(0), slice: (a, z) => new Blob([new Uint8Array(buf, a, Math.min(z, buf.byteLength) - a)]) });
      }
    }
    return m.ready;
  }
  const drop = (list) => { gw().loaded = false; gw().error = null; const e = new Event('drop'); e.dataTransfer = { files: list }; window.dispatchEvent(e); };
  const mid = (a, p = 0.5) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
  const one = (n) => Math.round(n * 10) / 10;
  function stats(times, skip = 500) { // [ms] -> 1秒のコマ数、1コマの時間（中央・遅い方の5%）
    const t = times.filter((x) => x - times[0] >= skip); const d = t.slice(1).map((x, i) => x - t[i]);
    if (d.length < 2) return null;
    return { fps: one((d.length * 1000) / (t[t.length - 1] - t[0])), ms: one(mid(d)), slow: one(mid(d, 0.95)), frames: d.length };
  }
  async function during(ms, step) { const t = [await frame()]; while (t[t.length - 1] - t[0] < ms) { step?.(t[t.length - 1] - t[0]); t.push(await frame()); } return stats(t); }
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));

  async function open(m) { // 最初の階が見えるまでと、全部の階が見えるまで
    const list = await files(m); await frame(); const t0 = performance.now(); drop(list);
    await until(settled, m.name); if (gw().error) throw new Error(gw().error);
    await frame(); await frame(); const first = performance.now() - t0; let all = first;
    if (list.length > 1) { const t1 = performance.now(); gw().loaded = false; gw().review.floors(m.files.map((f) => f.level)); await until(settled, m.name); if (gw().error) throw new Error(gw().error); await frame(); await frame(); all = performance.now() - t1; }
    return { firstMs: Math.round(first), allMs: Math.round(all) };
  }
  async function test(m, say) {
    const api = () => gw().review; const r = { id: m.id, name: m.name };
    say(`${m.name}：開いています`); Object.assign(r, await open(m)); await sleep(400);
    say(`${m.name}：外から回しています`); api().fit([1, 0.75, 1]); r.turn = await during(M.short || 5000, () => { api().orbit.yaw += 0.01; api().place(); });
    const info = M.renderer.info.render; Object.assign(r, { calls: info.calls, triangles: info.triangles });
    say(`${m.name}：中を歩いています`); api().set({ walking: true }); let code = 'KeyW'; key('keydown', code);
    r.walk = await during(M.short || 5000, (t) => { const want = Math.floor(t / 1250) % 2 ? 'KeyS' : 'KeyW'; if (want !== code) { key('keyup', code); code = want; key('keydown', code); } }); key('keyup', code);
    r.walkCalls = M.renderer.info.render.calls; api().set({ walking: false }); api().fit([1, 0.75, 1]); await frame(); await frame();
    say(`${m.name}：1コマにかかる時間を測っています`); // 画面の更新を待たずに続けて描く。60fpsで頭打ちの端末でも、余力が分かる
    const gl = M.renderer.getContext(); const px = new Uint8Array(4); const d = []; const end = performance.now() + (M.short ? 200 : 1500);
    for (let i = 0; i < 60 && performance.now() < end; i++) { const t = performance.now(); M.draw(...M.last); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); d.push(performance.now() - t); if (i % 5 === 4) await frame(); }
    r.drawMs = one(mid(d)); r.heapMB = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
    return r;
  }

  // ---- 画面
  const el = (tag, text, style, props = {}) => { const e = Object.assign(document.createElement(tag), props); if (text) e.textContent = text; if (style) e.style.cssText = style; return e; };
  const box = el('div', '', 'position:fixed;left:0;right:0;bottom:0;z-index:20;max-height:82%;overflow:auto;background:rgba(12,16,24,.96);color:#fff;font:16px/1.6 system-ui,-apple-system,"Hiragino Sans","Yu Gothic UI",sans-serif;padding:14px 16px calc(14px + env(safe-area-inset-bottom));border-top:1px solid #46536a', { id: 'ms' });
  const style = el('style'); style.textContent = '#ms button{font:inherit;min-height:44px;padding:8px 16px;border-radius:8px;border:1px solid #8aa0c4;background:#1b2637;color:#fff;margin:6px 8px 0 0}#ms button.go{background:#2563eb;border-color:#2563eb;font-weight:600}#ms table{border-collapse:collapse;width:100%;font-size:14px;margin:8px 0}#ms td,#ms th{border-bottom:1px solid #334057;padding:5px 6px;text-align:right;font-variant-numeric:tabular-nums}#ms td:first-child,#ms th:first-child{text-align:left}#ms .big{font-size:20px;font-weight:700;margin:6px 0;overflow-wrap:anywhere}#ms textarea{width:100%;height:5em;box-sizing:border-box;background:#0b0f17;color:#cbd5e1;border:1px solid #46536a;border-radius:6px;font-size:12px}body.ms-on #gw-help,body.ms-on #gw-drop,body.ms-on .gw-title,body.ms-on #gw-mode,body.ms-on #gw-stats{display:none}';
  document.head.append(style); document.body.append(box); document.body.classList.add('ms-on');
  const text = (s) => el('div', s); const button = (t, f, go) => { const b = el('button', t, '', { type: 'button', onclick: f }); if (go) b.className = 'go'; return b; };
  const out = { format: 'gw-measure/1', build: window.MEASURE_BUILD, at: new Date().toISOString(), userAgent: navigator.userAgent, touch: navigator.maxTouchPoints, online: navigator.onLine, results: [], vr: M.vr, notes: [] };
  M.out = out;
  // claude.ai のページとして開いた時だけ、結果をその場に残せる（ページの持ち主だけが読める）。残せない時は、コピーか写真で送ってもらう
  const id = `${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 6)}`; const store = window.claude?.use ? window.claude.use('db').catch(() => null) : Promise.resolve(null);
  async function keep(said) {
    const db = await Promise.race([store, sleep(20000).then(() => null)]);
    try { if (!db) throw new Error('なし'); await db.doc(`runs/${id}`).set(JSON.parse(JSON.stringify(out))); said.textContent = '結果を保存しました。送らなくて大丈夫です。'; } catch { if (!said.textContent) said.textContent = '「結果をコピー」で送るか、この画面の写真を送ってください。'; }
  }
  addEventListener('webglcontextlost', () => out.notes.push('描画が止まった（GPUの記憶の不足など）'), true);

  const f0 = (s) => (s ? Math.round(s.fps) : '-');
  const line = () => [out.results.length && `回す/歩く：${M.models.map((m) => { const r = out.results.find((x) => x.id === m.id); return r ? (r.error ? `${m.short}×` : `${m.short} ${f0(r.turn)}/${f0(r.walk)}`) : null; }).filter(Boolean).join('、')}`, out.vr.length && `VR：${out.vr.map((v) => `${v.model} ${f0(v)}`).join('、')}`].filter(Boolean).join('　');
  function report() {
    const rows = [el('tr')]; for (const h of ['モデル', '開く 秒', '回す fps', '歩く fps', '1コマ ms', '描画回数']) rows[0].append(el('th', h));
    for (const r of out.results) { const tr = el('tr'); for (const c of r.error ? [r.name, '開けない', '', '', '', ''] : [r.name, one(r.allMs / 1000), f0(r.turn), f0(r.walk), r.drawMs, r.calls]) tr.append(el('td', String(c))); rows.push(tr); }
    const table = el('table'); table.append(...rows); const raw = el('textarea', '', '', { readOnly: true }); raw.value = JSON.stringify(out);
    const said = text('');
    const copy = button('結果をコピー', async () => { const t = `${line()}\n${raw.value}`; try { await navigator.clipboard.writeText(t); said.textContent = 'コピーしました。チャットに貼って送ってください。'; } catch { raw.value = t; raw.focus(); raw.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* 下の案内 */ } said.textContent = ok ? 'コピーしました。チャットに貼って送ってください。' : 'コピーできませんでした。この画面の写真（スクリーンショット）を送ってください。'; } }, true);
    box.replaceChildren(text('計測の結果'), el('div', line(), '', { className: 'big' }), ...(out.results.length ? [table] : []), ...out.vr.map((v) => text(`VR ${v.model}：${v.seconds}秒、平均 ${v.fps} fps（目標 ${v.target ?? '不明'}）、遅いコマ ${v.slow} ms、描画回数 ${v.calls}`)), ...out.notes.map(text), copy, button('もう一度', run), ...vrButtons(), said, raw);
    keep(said);
  }
  const vrButtons = () => (gw().xrSupported ? M.models.filter((m) => m.vr).map((m) => button(`VR用に「${m.short}」を開く`, async () => {
    box.replaceChildren(text(`${m.name}を開いています`));
    try { await open(m); gw().review.set({ walking: true }); M.now = m.short; const go = $('gw-vr'); box.replaceChildren(text('「VRで歩く」を押し、左スティックで30秒ほど歩いてから、VRを終えてください。結果は自動で出ます。'), button('VRで歩く', () => go.click(), true), button('やめる', report)); } catch (e) { out.notes.push(`VR用の${m.name}：${e.message}`); report(); }
  })) : []);
  M.watch = (s) => {
    const t = []; let calls = 0; const model = M.now || '家1棟'; const step = (at) => { t.push(at); calls = Math.max(calls, M.renderer?.info.render.calls || 0); s.requestAnimationFrame(step); }; s.requestAnimationFrame(step);
    s.addEventListener('end', () => { const r = stats(t, 3000); if (r) M.vr.push({ model, seconds: Math.round((t[t.length - 1] - t[0]) / 1000), ...r, target: s.frameRate ? Math.round(s.frameRate) : null, calls }); else out.notes.push(`VR（${model}）は短すぎて測れませんでした。10秒以上歩いてください`); setTimeout(report, 300); });
  };
  async function run() {
    out.results = []; out.notes = []; const say = (s) => box.replaceChildren(text(`計測中です。触らずにお待ちください（約1分半）`), text(s)); const gl = M.renderer.getContext(); const ext = gl.getExtension('WEBGL_debug_renderer_info');
    Object.assign(out, { gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), view: [innerWidth, innerHeight, devicePixelRatio], canvas: [gl.drawingBufferWidth, gl.drawingBufferHeight] });
    for (const m of M.models) {
      save({ at: m.name, results: out.results });
      try { out.results.push(await test(m, say)); } catch (e) { out.results.push({ id: m.id, name: m.name, error: String(e.message || e) }); }
    }
    save(null); report();
  }
  try { // 描く部品を受け取る：最初の家を開き、パネルの「自己点検」を1回だけ押す
    box.replaceChildren(text('準備しています')); await until(() => gw()?.ready, '準備'); const list = await files(M.models[0]); M.boot(await list[0].arrayBuffer()); await until(settled, '最初の家'); if (gw().error) throw new Error(gw().error);
    [...document.querySelectorAll('#sr button')].find((b) => b.textContent.startsWith('自己点検')).click(); await until(() => M.renderer, '描く部品', 5000);
    M.draw = M.renderer.render.bind(M.renderer); M.renderer.render = (...a) => { M.last = a; M.draw(...a); };
    out.wasm = await (async () => { try { await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); return true; } catch { return false; } })(); // 圧縮したGLBを開くのに要る
    await sleep(300); const was = kept(); save(null);
    box.replaceChildren(text(`架空の建物${M.models.length}種類を自動で開き、速さを測ります。約1分半です。`), ...(was ? [text(`前回は「${was.at}」の途中で止まりました。この画面の写真を送ってください。`)] : []), button('計測を始める', run, true), ...vrButtons());
    if (was) out.notes.push(`前回は「${was.at}」の途中で止まった`); M.ready = true; M.run = run;
  } catch (e) { M.error = e; box.replaceChildren(text(`準備できませんでした：${e.message}`), text('この画面の写真を送ってください。')); }
}, 0));
