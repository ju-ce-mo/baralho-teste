/* Mesa de Cartas — interface, conexão entre celulares e modo sem internet */
(function () {
  'use strict';
  const { C, GAMES, ORDER } = MC;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  const RNG = MC.cryptoRng();
  const POPTS = () => Object.assign({ debug: 0 }, window.MC_PEER_OPTS || {}); // permite apontar para outro servidor de conexão
  const PID = c => 'mesacartas-v1-' + c.toLowerCase();
  const ALPH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const newCode = () => { const a = new Uint32Array(5); crypto.getRandomValues(a); return [...a].map(x => ALPH[x % ALPH.length]).join(''); };
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 16);
  const SOON = 'Blackjack, Texas Hold\'em e Coup';
  const teamsN = (G, o) => G.teamsOf ? G.teamsOf(o || {}) : (G.teams ? 2 : 0);

  const APP = { mode: 'home', token: ls.get('mc-token', null), name: ls.get('mc-name', ''), peer: null, conn: null, conns: new Map(),
    room: null, view: null, code: null, sel: -1, msel: new Set(), deadline: 0, formSig: '', local: null, sort: 0, btns: [], armed: null, lastStatus: '', off: null };
  if (!APP.token) { APP.token = newCode() + newCode() + newCode(); ls.set('mc-token', APP.token); }

  /* ---------- utilidades de tela ---------- */
  function card(c, cls = '', attr = '') {
    c = c == null ? null : +c;
    if (c == null || !Number.isInteger(c) || c < 0 || c >= 108) return `<div class="c b ${cls}" ${attr}></div>`;
    if (C.isJoker(c)) return `<div class="c j ${cls}" ${attr}><span class="tl">JK</span><span class="ct">★</span></div>`;
    const r = C.rank(c), s = C.suit(c);
    return `<div class="c ${C.red(c) ? 'r' : ''} ${cls}" ${attr}><span class="tl">${C.RK[r]}<br>${C.SU[s]}</span><span class="ct">${C.SU[s]}</span></div>`;
  }
  function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 3000); }
  function buzz(ms = 70) { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} }
  function setNet(txt, on) { const n = $('#net'); n.textContent = txt || ''; n.classList.toggle('on', !!on); }
  const B = spec => (APP.btns.push(spec), APP.btns.length - 1);
  const btn = (label, spec, cls = '') => `<button class="${cls}" data-b="${B({ label, ...spec })}">${esc(label)}</button>`;
  function show(list) { for (const s of ['home', 'lobby', 'game', 'minewrap', 'offline']) $('#' + s).hidden = !list.includes(s); }
  const allowed = (G, n) => G.counts ? G.counts.includes(n) : n >= G.min && n <= G.max;
  const countTxt = G => G.counts ? G.counts.join(', ') : `${G.min} a ${G.max}`;
  function defaults(id) { const o = {}; for (const op of GAMES[id].options || []) o[op.k] = op.def; return o; }
  function clampOpts(id, o) {
    const out = {};
    for (const op of GAMES[id].options || []) {
      let v = o && op.k in o ? o[op.k] : op.def;
      if (op.type === 'number') { v = parseInt(v, 10); if (!Number.isFinite(v)) v = op.def; v = Math.max(op.min, Math.min(op.max, v)); }
      else if (op.type === 'bool') v = !!v;
      else if (op.type === 'text') v = String(v || '').slice(0, 600);
      else if (!op.choices.some(c => c[0] === v)) v = op.def;
      out[op.k] = v;
    }
    return out;
  }
  function optsForm(id, vals, prefix) {
    return (GAMES[id].options || []).map(op => {
      const v = vals[op.k], key = `data-${prefix}="${op.k}"`;
      if (op.type === 'bool') return `<label class="chk"><input type="checkbox" ${key} ${v ? 'checked' : ''}>${esc(op.label)}</label>`;
      if (op.type === 'text') return `<label style="grid-column:1/-1">${esc(op.label)}<textarea ${key} rows="3" maxlength="600" placeholder="${esc(op.ph || '')}">${esc(v)}</textarea></label>`;
      if (op.type === 'select') return `<label>${esc(op.label)}<select ${key}>${op.choices.map(([k, l]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
      return `<label>${esc(op.label)}<input type="number" inputmode="numeric" min="${op.min}" max="${op.max}" value="${esc(v)}" ${key}></label>`;
    }).join('');
  }
  const readOpt = el => el.type === 'checkbox' ? el.checked : el.type === 'number' ? parseInt(el.value, 10) : el.value;

  /* ---------- tela de espera da tela ---------- */
  let wl = null;
  async function wake() { try { if ('wakeLock' in navigator && !document.hidden && APP.mode !== 'home') wl = await navigator.wakeLock.request('screen'); } catch (e) {} }

  /* ---------- envio de ações ---------- */
  function send(a) {
    if (APP.mode === 'local') { localAct(a); return; }
    if (APP.mode === 'host') hostAct(APP.token, a);
    else if (APP.conn && APP.conn.open) { try { APP.conn.send({ t: 'act', a }); } catch (e) { toast('Falha ao enviar; reconectando…'); connectClient(); } }
    else toast('Sem conexão com a mesa. Tentando reconectar…');
  }

  /* ================= ANFITRIÃO (o celular que roda o "computador") ================= */
  function hostStart(saved, lan) {
    if (!saved && !requireName()) return;
    APP.mode = 'host'; APP.view = null; APP.sel = -1;
    if (saved) {
      APP.room = saved; APP.room.host = APP.token;
      const me = APP.room.players.find(p => p.token === APP.token);
      if (me && APP.name) me.name = APP.name;
      if (!me) APP.room.players.unshift({ token: APP.token, name: APP.name || 'Anfitrião' });
    } else {
      const opts = {}; for (const id of ORDER) opts[id] = defaults(id);
      APP.room = { code: newCode(), host: APP.token, players: [{ token: APP.token, name: APP.name }], gameId: 'truco', opts, game: null, lan: !!lan };
    }
    APP.resumed = !!saved; APP.lan = !!APP.room.lan;
    hostSave();
    if (APP.lan) setNet('rede local', true); else connectHost();
    wake(); broadcast();
  }
  function hostSave() { ls.set('mc-host', { room: APP.room, t: Date.now() }); }
  function connectHost() {
    const old = APP.peer; APP.peer = null;
    if (old) { try { old.destroy(); } catch (e) {} }
    if (typeof Peer === 'undefined') { setNet('sem a biblioteca de conexão'); return; }
    setNet('abrindo a mesa…');
    const peer = new Peer(PID(APP.room.code), POPTS());
    APP.peer = peer;
    peer.on('open', () => { if (APP.peer === peer) { setNet('mesa aberta', true); broadcast(); } });
    peer.on('connection', conn => {
      conn.on('data', m => hostRecv(conn, m));
      conn.on('close', () => { if (conn.token && APP.conns.get(conn.token) === conn) { APP.conns.delete(conn.token); broadcast(); } });
      conn.on('error', () => {});
    });
    peer.on('disconnected', () => { if (APP.peer !== peer) return; setNet('reconectando…'); setTimeout(() => { if (APP.peer === peer && !peer.destroyed) try { peer.reconnect(); } catch (e) {} }, 1500); });
    peer.on('error', e => {
      if (APP.peer !== peer) return;
      if (e.type === 'unavailable-id') {
        if (!APP.resumed && !APP.room.game && APP.room.players.length <= 1) { APP.room.code = newCode(); hostSave(); connectHost(); render(); }
        else { setNet('código ainda preso no servidor, tentando…'); setTimeout(() => { if (APP.mode === 'host') connectHost(); }, 4000); }
      } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
        setNet('sem internet para abrir a mesa; tentando…');
        setTimeout(() => { if (APP.peer === peer && !peer.destroyed) try { peer.reconnect(); } catch (x) {} }, 3000);
      } else setNet('erro de conexão: ' + e.type);
    });
  }
  function hostRecv(conn, m) {
    if (!m || typeof m !== 'object') return;
    const r = APP.room;
    if (m.t === 'hello') {
      const token = String(m.token || '').slice(0, 40), name = clean(m.name) || 'Jogador';
      if (!token || token === APP.token) return;
      const old = APP.conns.get(token); if (old && old !== conn) try { old.close(); } catch (e) {}
      conn.token = token; APP.conns.set(token, conn);
      let p = r.players.find(p => p.token === token);
      if (!p) { if (r.players.length >= 12) { conn.send({ t: 'err', m: 'A mesa está cheia.' }); return; } r.players.push({ token, name }); }
      else p.name = name;
      if (r.game) { const i = r.game.tokens.indexOf(token); if (i >= 0) r.game.state.names[i] = name; }
      hostSave(); broadcast(); return;
    }
    if (!conn.token) return;
    if (m.t === 'act') hostAct(conn.token, m.a);
    else if (m.t === 'leave' && !r.game) { r.players = r.players.filter(p => p.token !== conn.token); hostSave(); broadcast(); }
  }
  function hostAct(token, a) {
    const r = APP.room; if (!r.game || !a || typeof a !== 'object') return;
    const G = GAMES[r.game.id], seat = r.game.tokens.indexOf(token);
    let err;
    try { err = G.act(r.game.state, seat, a, RNG, Date.now()); } catch (e) { err = 'Erro: ' + e.message; }
    if (err) { if (token === APP.token) toast(err); else { const c = APP.conns.get(token); if (c && c.open) c.send({ t: 'err', m: err }); } return; }
    hostSave(); broadcast();
  }
  function buildView(token) {
    const r = APP.room, G = r.game && GAMES[r.game.id], seat = r.game ? r.game.tokens.indexOf(token) : -1;
    return {
      code: r.code, isHost: token === r.host, gameId: r.gameId, opts: r.opts[r.gameId],
      players: r.players.map(p => ({ name: p.name, on: p.token === r.host || !!(APP.conns.get(p.token) && APP.conns.get(p.token).open), me: p.token === token })),
      game: r.game ? { id: r.game.id, seat, g: G.view(r.game.state, seat, Date.now()) } : null
    };
  }
  function broadcast() {
    if (APP.mode !== 'host') return;
    for (const [tok, c] of APP.conns) if (c.open) { try { c.send({ t: 'view', v: buildView(tok) }); } catch (e) {} }
    APP.view = buildView(APP.token); render();
  }
  function hostStartGame() {
    const r = APP.room, G = GAMES[r.gameId], n = r.players.length;
    if (!allowed(G, n)) { toast(`${G.name} é para ${countTxt(G)} jogadores (agora há ${n}).`); return; }
    const opts = clampOpts(G.id, r.opts[G.id]); r.opts[G.id] = opts;
    try { r.game = { id: G.id, tokens: r.players.map(p => p.token), state: G.setup(r.players.map(p => p.name), opts, RNG) }; }
    catch (e) { toast(e.message); return; }
    APP.sel = -1; hostSave(); broadcast();
  }

  /* ================= UM CELULAR SÓ (passa de mão em mão) ================= */
  function localStart(id, names, opts) {
    const G = GAMES[id], o = clampOpts(id, opts);
    if (!allowed(G, names.length)) { toast(`${G.name} é para ${countTxt(G)} jogadores (você escreveu ${names.length}).`); return; }
    let state; try { state = G.setup(names, o, RNG); } catch (e) { toast(e.message); return; }
    APP.local = { id, state, peek: -1, open: false }; APP.mode = 'local'; APP.formSig = ''; localSave(); wake(); render();
  }
  // quem tem algo para fazer agora (para destacar o nome no celular do meio)
  function canAct(L, i) { const g = GAMES[L.id].view(L.state, i, Date.now()); return (g.buttons || []).some(b => !b.pub) || (g.hand || []).some(h => h.ok) && (g.cardButtons || []).length > 0 || !!g.form; }
  function localSave() { ls.set('mc-local', APP.local); }
  function localAct(a) {
    const L = APP.local, G = GAMES[L.id];
    const seat = G.hotseat ? G.active(L.state) : (L.open && L.peek >= 0 ? L.peek : 0);
    let err; try { err = G.act(L.state, seat, a, RNG, Date.now()); } catch (e) { err = 'Erro: ' + e.message; }
    if (err) { toast(err); return; }
    if (!G.hotseat && L.open && !canAct(L, seat)) { L.open = false; L.peek = -1; APP.sel = -1; APP.msel.clear(); toast('Cartas escondidas. Pode devolver o celular para o meio.'); }
    localSave(); render();
  }
  function localView() {
    const L = APP.local, G = GAMES[L.id];
    if (G.hotseat) { const seat = G.active(L.state); return { code: '', local: true, isHost: true, players: [], game: { id: L.id, seat, g: G.view(L.state, seat, Date.now()) } }; }
    const seat = L.open && L.peek >= 0 ? L.peek : -1, g = G.view(L.state, seat, Date.now());
    if (seat < 0) g.buttons = (G.view(L.state, 0, Date.now()).buttons || []).filter(b => b.pub);
    return { code: '', local: true, shared: true, isHost: true, players: [], game: { id: L.id, seat, g } };
  }
  function renderGate() {
    const L = APP.local, nm = L.state.names[L.peek];
    $('#offline').innerHTML = `<div class="box" style="text-align:center;padding:28px 16px"><p class="mute">Só ${esc(nm)} olha a tela agora</p><h1 style="margin:10px 0 18px">Passe o celular para ${esc(nm)}</h1>
      <button class="big" data-b="${B({ fn: () => { L.open = true; localSave(); render(); } })}">Sou ${esc(nm)}: mostrar minhas cartas</button>
      <button class="g big" style="margin-top:10px" data-b="${B({ fn: () => { L.peek = -1; L.open = false; localSave(); render(); } })}">Voltar para a mesa</button></div>`;
  }
  // relógio do "computador": encerra vezes cronometradas
  setInterval(() => {
    const now = Date.now();
    if (APP.mode === 'host' && APP.room && APP.room.game) { const G = GAMES[APP.room.game.id]; if (G.tick && G.tick(APP.room.game.state, now, RNG)) { hostSave(); broadcast(); } }
    else if (APP.mode === 'local' && APP.local) { const G = GAMES[APP.local.id]; if (G.tick && G.tick(APP.local.state, now, RNG)) { localSave(); render(); } }
  }, 500);
  let zeroBuzzed = false;
  setInterval(() => {
    const el = $('#timer'); if (!el) return;
    if (!APP.deadline || $('#game').hidden) { el.hidden = true; return; }
    const rem = Math.max(0, APP.deadline - Date.now()), sec = Math.ceil(rem / 1000);
    el.hidden = false; el.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    el.classList.toggle('warn', sec <= 10);
    if (rem === 0 && !zeroBuzzed) { zeroBuzzed = true; buzz(400); } else if (rem > 0) zeroBuzzed = false;
  }, 250);


  /* ================= REDE LOCAL SEM INTERNET (experimental) =================
     Conexão direta entre celulares (WebRTC) sem servidor: o "aperto de mão" é trocado por QR codes.
     Funciona se os celulares estiverem na mesma rede (Wi‑Fi ou roteador de um celular), mesmo sem internet. */
  const b64u = bytes => { let s = ''; bytes.forEach(b => { s += String.fromCharCode(b); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const ub64u = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4)), c => c.charCodeAt(0));
  async function pipe(bytes, stream) { const r = new Blob([bytes]).stream().pipeThrough(stream); return new Uint8Array(await new Response(r).arrayBuffer()); }
  function slimSdp(sdp) { // tira candidatos inúteis para o QR ficar menor
    let n = 0;
    return sdp.split(/\r?\n/).filter(l => {
      if (!l) return false;
      if (l.startsWith('a=candidate')) { if (/ tcp /i.test(l) || / relay /.test(l) || n >= 4) return false; n++; }
      return true;
    }).join('\r\n') + '\r\n';
  }
  async function pack(o) {
    const raw = new TextEncoder().encode(JSON.stringify(o));
    if (typeof CompressionStream !== 'undefined') { try { return 'MC1' + b64u(await pipe(raw, new CompressionStream('deflate-raw'))); } catch (e) {} }
    return 'MC0' + b64u(raw);
  }
  async function unpack(t) {
    t = String(t || '').trim();
    const body = ub64u(t.slice(3));
    if (t.startsWith('MC1')) return JSON.parse(new TextDecoder().decode(await pipe(body, new DecompressionStream('deflate-raw'))));
    if (t.startsWith('MC0')) return JSON.parse(new TextDecoder().decode(body));
    throw new Error('Esse QR code não é da Mesa de Cartas.');
  }
  const iceDone = pc => new Promise(res => {
    if (pc.iceGatheringState === 'complete') return res();
    const t = setTimeout(res, 3000);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
  });
  function wrapDC(pc, dc) { // deixa a conexão local com a mesma "cara" da conexão online
    const h = {};
    const w = { token: null, lan: 1, get open() { return dc.readyState === 'open'; }, send(o) { dc.send(JSON.stringify(o)); }, close() { try { dc.close(); pc.close(); } catch (e) {} }, on(ev, fn) { h[ev] = fn; } };
    dc.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (x) { return; } if (h.data) h.data(m); };
    let closed = false; const fire = () => { if (!closed) { closed = true; if (h.close) h.close(); } };
    dc.onclose = fire;
    pc.addEventListener('connectionstatechange', () => { if (['failed', 'closed'].includes(pc.connectionState)) fire(); });
    return w;
  }
  async function camPermission() { try { const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); st.getTracks().forEach(t => t.stop()); } catch (e) {} }
  function pairShow(html) { const o = $('#pair'); o.hidden = false; o.innerHTML = `<div class="pairbox">${html}</div>`; }
  function pairClose() { const o = $('#pair'); o.hidden = true; o.innerHTML = ''; stopScan(); }
  function qrSvg(text) { const q = qrcode(0, 'L'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 3, scalable: true }); }
  let scanStream = null, scanLoop = 0;
  function stopScan() { cancelAnimationFrame(scanLoop); if (scanStream) { scanStream.getTracks().forEach(t => t.stop()); scanStream = null; } }
  function scanQR(title) {
    if (window.__MC_TEST_SCAN) return window.__MC_TEST_SCAN(title); // usado nos testes automáticos
    return new Promise(async (resolve, reject) => {
      pairShow(`<h2>${esc(title)}</h2><video id="scv" playsinline muted autoplay style="width:100%;border-radius:14px;background:#000;margin-top:10px"></video><p class="mute">Aponte a câmera para o QR code.</p><button class="g big" id="scx">Cancelar</button>`);
      $('#scx').onclick = () => { pairClose(); reject(new Error('cancelado')); };
      try { scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); }
      catch (e) { pairClose(); reject(new Error('Sem acesso à câmera. Permita o uso da câmera para este app.')); return; }
      const v = $('#scv'); v.srcObject = scanStream; try { await v.play(); } catch (e) {}
      const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
      const tick = () => {
        if (!scanStream) return;
        if (v.videoWidth) {
          const k = Math.min(1, 720 / v.videoWidth); cv.width = v.videoWidth * k; cv.height = v.videoHeight * k;
          cx.drawImage(v, 0, 0, cv.width, cv.height);
          const img = cx.getImageData(0, 0, cv.width, cv.height), r = jsQR(img.data, cv.width, cv.height, { inversionAttempts: 'attemptBoth' });
          if (r && r.data && r.data.startsWith('MC')) { stopScan(); resolve(r.data); return; }
        }
        scanLoop = requestAnimationFrame(tick);
      };
      tick();
    });
  }
  // anfitrião: adiciona um jogador pela rede local
  async function lanAdd() {
    pairShow('<h2>Preparando…</h2>'); await camPermission();
    const pc = new RTCPeerConnection({ iceServers: [] }), dc = pc.createDataChannel('mc', { ordered: true }), w = wrapDC(pc, dc);
    w.on('data', m => hostRecv(w, m));
    w.on('close', () => { if (w.token && APP.conns.get(w.token) === w) { APP.conns.delete(w.token); broadcast(); } });
    await pc.setLocalDescription(await pc.createOffer()); await iceDone(pc);
    const code = await pack({ t: 'o', sdp: slimSdp(pc.localDescription.sdp) });
    pairShow(`<h2>1. Seu amigo lê este QR</h2><p class="mute">No celular dele: Mesa de Cartas › "Cada um no seu celular, sem internet" › "Entrar numa mesa".</p>
      <div class="qrbig" data-payload="${esc(code)}">${qrSvg(code)}</div>
      <button class="big" id="pnext">2. Ler o QR que apareceu no celular dele</button><button class="g big" id="pcan" style="margin-top:8px">Cancelar</button>`);
    $('#pcan').onclick = () => { w.close(); pairClose(); };
    $('#pnext').onclick = async () => {
      let ans; try { ans = await unpack(await scanQR('Leia o QR do celular do seu amigo')); } catch (e) { if (e.message !== 'cancelado') toast(e.message); w.close(); pairClose(); return; }
      if (ans.t !== 'a') { toast('Esse é o QR errado: leia o que apareceu no celular do amigo.'); w.close(); pairClose(); return; }
      pairShow('<h2>Conectando…</h2><p class="mute">Leva alguns segundos.</p>');
      try { await pc.setRemoteDescription({ type: 'answer', sdp: ans.sdp }); } catch (e) { toast('QR inválido: tente de novo.'); w.close(); pairClose(); return; }
      const t0 = Date.now();
      const wait = () => {
        if (w.token) { pairClose(); toast(`${(APP.room.players.find(p => p.token === w.token) || {}).name || 'Jogador'} entrou na mesa`); return; }
        if (Date.now() - t0 > 15000) { w.close(); pairShow(`<h2>Não conectou</h2><p>Confiram se os dois celulares estão no mesmo Wi‑Fi ou no mesmo roteador de celular, e tentem de novo.</p><button class="big" id="pok">Entendi</button>`); $('#pok').onclick = pairClose; return; }
        setTimeout(wait, 300);
      };
      wait();
    };
  }
  // convidado: entra numa mesa pela rede local
  async function lanJoin() {
    if (!requireName()) return;
    APP.mode = 'client'; APP.lan = true; APP.view = null; APP.code = 'rede local'; render();
    let off; try { off = await unpack(await scanQR('Leia o QR code no celular de quem criou a mesa')); } catch (e) { if (e.message !== 'cancelado') toast(e.message); goHome(); return; }
    if (off.t !== 'o') { toast('Esse é o QR errado: leia o QR da mesa.'); goHome(); return; }
    pairShow('<h2>Preparando…</h2>');
    const pc = new RTCPeerConnection({ iceServers: [] });
    pc.ondatachannel = e => {
      const dc = e.channel, w = wrapDC(pc, dc); APP.conn = w;
      w.on('data', clientRecv);
      w.on('close', () => { if (APP.conn === w) { setNet('desconectado: peça para o anfitrião adicionar você de novo'); APP.lanLost = true; render(); } });
      const ready = () => { APP.lanLost = false; setNet('conectado (rede local)', true); w.send({ t: 'hello', token: APP.token, name: APP.name }); pairClose(); };
      if (dc.readyState === 'open') ready(); else dc.onopen = ready;
    };
    try { await pc.setRemoteDescription({ type: 'offer', sdp: off.sdp }); await pc.setLocalDescription(await pc.createAnswer()); await iceDone(pc); }
    catch (e) { toast('QR inválido: tente de novo.'); goHome(); return; }
    const code = await pack({ t: 'a', sdp: slimSdp(pc.localDescription.sdp) });
    pairShow(`<h2>Agora mostre este QR para quem criou a mesa</h2><p class="mute">Ele toca em "Ler o QR que apareceu no celular dele" e aponta a câmera para cá.</p><div class="qrbig" data-payload="${esc(code)}">${qrSvg(code)}</div><button class="g big" id="pcan">Cancelar</button>`);
    $('#pcan').onclick = () => { try { pc.close(); } catch (x) {} pairClose(); goHome(); };
  }
  function lanMenu() {
    APP.mode = 'home'; render();
    pairShow(`<h2>Sem internet: rede local</h2><p class="mute">Experimental. Cada um joga no próprio celular, com juiz, sem internet. Todos precisam estar no mesmo Wi‑Fi (mesmo sem internet) ou conectados no roteador de um celular.</p>
      <button class="big" id="lh">Criar mesa</button><button class="g big" id="lj" style="margin-top:8px">Entrar numa mesa</button><button class="g big" id="lc" style="margin-top:8px">Voltar</button>`);
    $('#lh').onclick = async () => { if (!requireName()) { pairClose(); return; } pairClose(); await camPermission(); hostStart(null, true); };
    $('#lj').onclick = () => { pairClose(); lanJoin(); };
    $('#lc').onclick = pairClose;
  }

  /* ================= CONVIDADO ================= */
  function clientStart(code) {
    if (!requireName()) return;
    APP.mode = 'client'; APP.code = code; APP.view = null; APP.sel = -1;
    history.replaceState(null, '', '#' + code);
    connectClient(); wake(); render();
  }
  function connectClient() {
    clearTimeout(APP.rt); clearTimeout(APP.ot);
    const old = APP.peer; APP.peer = null; APP.conn = null;
    if (old) { try { old.destroy(); } catch (e) {} }
    if (APP.mode !== 'client') return;
    if (typeof Peer === 'undefined') { setNet('sem a biblioteca de conexão'); return; }
    setNet('conectando…');
    const peer = new Peer(POPTS()); APP.peer = peer;
    peer.on('open', () => {
      if (APP.peer !== peer) return;
      const conn = peer.connect(PID(APP.code), { reliable: true }); APP.conn = conn;
      APP.ot = setTimeout(() => { if (APP.conn === conn && !conn.open) retry(); }, 12000);
      conn.on('open', () => { if (APP.conn !== conn) return; clearTimeout(APP.ot); setNet('conectado', true); conn.send({ t: 'hello', token: APP.token, name: APP.name }); });
      conn.on('data', m => { if (APP.conn === conn) clientRecv(m); });
      conn.on('close', () => { if (APP.conn === conn) { setNet('caiu a conexão; voltando…'); retry(); } });
      conn.on('error', () => { if (APP.conn === conn) retry(); });
    });
    peer.on('error', e => {
      if (APP.peer !== peer) return;
      if (e.type === 'peer-unavailable') setNet('mesa não encontrada: confira o código e se o celular de quem criou está com o app aberto');
      else setNet('sem conexão (' + e.type + '); tentando…');
      retry();
    });
  }
  function retry() { clearTimeout(APP.rt); if (APP.mode === 'client' && !APP.lan) APP.rt = setTimeout(connectClient, document.hidden ? 8000 : 3000); }
  function clientRecv(m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'view' && m.v && typeof m.v === 'object') { APP.view = m.v; render(); }
    else if (m.t === 'err') toast(String(m.m || 'Erro'));
  }

  function goHome() {
    if (APP.mode === 'client' && APP.conn && APP.conn.open && APP.view && !APP.view.game) try { APP.conn.send({ t: 'leave' }); } catch (e) {}
    clearTimeout(APP.rt); clearTimeout(APP.ot);
    if (APP.conn && APP.conn.lan) APP.conn.close();
    for (const c of APP.conns.values()) if (c.lan) c.close();
    APP.lan = false; APP.lanLost = false; pairClose();
    const p = APP.peer; APP.peer = null; APP.conn = null; APP.conns = new Map();
    setTimeout(() => { if (p) try { p.destroy(); } catch (e) {} }, 300);
    APP.mode = 'home'; APP.view = null; setNet('');
    history.replaceState(null, '', location.pathname);
    render();
  }
  function requireName() {
    const v = clean($('#name').value || APP.name);
    if (!v) { toast('Escreva seu nome primeiro.'); APP.mode = 'home'; render(); $('#name').focus(); return false; }
    APP.name = v; ls.set('mc-name', v); return true;
  }

  /* ================= TELAS ================= */
  function render() {
    APP.btns = [];
    if (APP.mode === 'home') { show(['home']); renderHome(); return; }
    if (APP.mode === 'offline') { show(['offline']); renderOffline(); return; }
    if (APP.mode === 'local') {
      const L = APP.local;
      if (!GAMES[L.id].hotseat && L.peek >= 0 && !L.open) { show(['offline']); renderGate(); return; }
      APP.view = localView(); show(['game', 'minewrap']); renderGame(APP.view); return;
    }
    const v = APP.view;
    if (!v) {
      show(['lobby']); APP.lobbyBuilt = false;
      if (APP.lan) { $('#lobby').innerHTML = `<div class="box"><h2>${APP.lanLost ? 'A conexão caiu' : 'Entrando pela rede local…'}</h2><p class="mute">${APP.lanLost ? 'Peça para quem criou a mesa tocar em "Adicionar jogador" e leia o QR de novo.' : 'Siga as instruções na tela.'}</p><div class="row" style="margin-top:10px">${APP.lanLost ? btn('Ler o QR de novo', { fn: lanJoin }) : ''}${btn('Voltar', { fn: goHome }, 'g')}</div></div>`; return; }
      $('#lobby').innerHTML = `<div class="box"><h2>Conectando à mesa ${esc(APP.code || '')}…</h2><p class="mute">Se demorar, confira se o celular de quem criou a mesa está com o app aberto e com internet.</p><div class="row" style="margin-top:10px">${btn('Voltar', { fn: goHome }, 'g')}</div></div>`;
      return;
    }
    if (!v.game) { show(['lobby']); renderLobby(v); } else { show(['game', 'minewrap']); renderGame(v); }
  }

  function renderHome() {
    $('#fan').innerHTML = [39, 25, 11, 36].map(c => card(c)).join('');
    const saved = ls.get('mc-host', null);
    $('#resume').innerHTML = saved && saved.room && Date.now() - saved.t < 864e5
      ? `<button class="g big" style="margin-top:12px" data-b="${B({ fn: () => hostStart(saved.room) })}">Retomar a mesa ${esc(saved.room.code)}${saved.room.game ? ' (jogo em andamento)' : ''}</button>` : '';
    const sl = ls.get('mc-local', null);
    if (sl && sl.id && GAMES[sl.id]) $('#resume').innerHTML += `<button class="g big" style="margin-top:12px" data-b="${B({ fn: () => { APP.local = sl; APP.mode = 'local'; APP.formSig = ''; wake(); render(); } })}">Continuar ${esc(GAMES[sl.id].name)} (um celular só)</button>`;
  }

  function renderLobby(v) {
    const L = $('#lobby');
    if (!APP.lobbyBuilt) {
      L.innerHTML = '<div class="box" id="lCode"></div><div class="box" id="lPl"></div><div class="box" id="lGame"></div><div class="box"><div id="lOpts" class="grid"></div><div id="lStart"></div></div><p class="mute" style="margin-top:14px">Em breve: ' + esc(SOON) + '.</p><div class="row" id="lFoot" style="margin-top:10px"></div>';
      APP.lobbyBuilt = true; APP.optSig = ''; APP.qrSig = '';
    }
    const url = location.origin + location.pathname + '#' + v.code;
    if (APP.lan && v.isHost) {
      if (APP.qrSig !== 'lan') { APP.qrSig = 'lan'; $('#lCode').innerHTML = `<h2>Mesa sem internet (rede local)</h2><p class="mute">Experimental. Todos no mesmo Wi‑Fi ou no roteador do seu celular. Para cada amigo: toque em "Adicionar jogador", ele lê o seu QR e você lê o dele.</p><button class="big" style="margin-top:10px" id="ladd">Adicionar jogador</button>`; $('#ladd').onclick = lanAdd; }
    } else if (APP.lan) { $('#lCode').innerHTML = '<h2>Conectado pela rede local</h2><p class="mute">Aguarde quem criou a mesa começar o jogo.</p>'; }
    else if (APP.qrSig !== v.code) {
      APP.qrSig = v.code;
      let qr = '';
      try { const q = qrcode(0, 'M'); q.addData(url); q.make(); qr = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch (e) {}
      $('#lCode').innerHTML = `<p class="mute">Código da mesa</p><div class="code">${esc(v.code)}</div>
        <div class="row" style="align-items:flex-start;margin-top:10px"><div id="qr" style="flex:none">${qr}</div>
        <div><p>Cada amigo aponta a câmera do celular para o QR code. Ou abre este site e digita o código.</p><button class="g" id="copy">Copiar link</button></div></div>`;
      $('#copy').onclick = () => { try { navigator.clipboard.writeText(url).then(() => toast('Link copiado'), () => toast(url)); } catch (e) { toast(url); } };
    }
    const G = GAMES[v.gameId], nt = teamsN(G, v.opts);
    $('#lPl').innerHTML = `<h2>Jogadores (${v.players.length})</h2>${nt ? '<p class="mute">Os times seguem a ordem da lista, alternando. Use as setas para trocar.</p>' : ''}
      <ul class="plist">${v.players.map((p, i) => `<li><span class="dot ${p.on ? 'on' : ''}"></span>${nt ? `<span class="tm tm${i % nt}">Time ${i % nt + 1}</span>` : ''}<b>${esc(p.name)}${p.me ? ' (você)' : ''}</b>${v.isHost ? `${i > 0 ? btn('↑', { fn: () => movePl(i, -1) }, 'g') : ''}${i > 0 ? btn('✕', { fn: () => kick(i), confirm: 1 }, 'g') : ''}` : ''}</li>`).join('')}</ul>
      ${v.isHost && v.players.length > 2 ? `<div class="row" style="margin-top:10px">${btn('Sortear lugares', { fn: shuffleSeats }, 'g')}</div>` : ''}`;
    $('#lGame').innerHTML = v.isHost
      ? `<h2>Escolha o jogo</h2><div class="games">${ORDER.map(id => `<button class="g ${id === v.gameId ? 'sel' : ''}" data-b="${B({ fn: () => { APP.room.gameId = id; hostSave(); broadcast(); } })}">${esc(GAMES[id].name)}<span>${esc(GAMES[id].blurb)} · ${esc(countTxt(GAMES[id]))} jogadores</span></button>`).join('')}</div>`
      : `<h2>${esc(G.name)}</h2><p class="mute">${esc(G.blurb)}</p><p>Aguardando ${esc((v.players[0] || {}).name || 'o anfitrião')} começar o jogo.</p>`;
    const sig = v.gameId + JSON.stringify(v.opts) + v.isHost;
    if (sig !== APP.optSig) {
      APP.optSig = sig;
      $('#lOpts').innerHTML = (v.isHost ? '<h2 style="grid-column:1/-1">Regras da mesa</h2>' : '<h3 style="grid-column:1/-1">Regras combinadas</h3>') + optsForm(v.gameId, v.opts || defaults(v.gameId), 'o');
      $('#lOpts').querySelectorAll('input,select').forEach(el => { el.disabled = !v.isHost; });
    }
    $('#lStart').innerHTML = v.isHost ? `<button class="big" style="margin-top:14px" data-b="${B({ fn: hostStartGame })}">Começar ${esc(G.name)}</button>` : '';
    $('#lFoot').innerHTML = btn(v.isHost ? 'Fechar a mesa' : 'Sair da mesa', { fn: () => { if (v.isHost) ls.del('mc-host'); goHome(); }, confirm: v.isHost }, 'g');
  }
  function movePl(i, d) { const p = APP.room.players, j = i + d; if (j < 0 || j >= p.length) return; [p[i], p[j]] = [p[j], p[i]]; hostSave(); broadcast(); }
  function kick(i) { const p = APP.room.players[i]; if (!p || p.token === APP.token) return; APP.room.players.splice(i, 1); const c = APP.conns.get(p.token); if (c) { try { c.send({ t: 'err', m: 'Você saiu da mesa.' }); } catch (e) {} } hostSave(); broadcast(); }
  function shuffleSeats() { MC.shuffle(APP.room.players, RNG); hostSave(); broadcast(); toast('Lugares sorteados'); }

  function renderGame(v) {
    const g = v.game.g || {}, G = GAMES[v.game.id] || { name: '', rules: '' }, seat = v.game.seat;
    const score = Array.isArray(g.score) ? g.score : [];
    $('#score').className = score.length > 2 ? 'many' : '';
    $('#score').innerHTML = score.map(s => `<div class="sc"><b>${esc(s.label)}</b><strong>${esc(s.v)}</strong>${s.sub ? `<small>${esc(s.sub)}</small>` : '<small></small>'}${s.inc ? `<div class="inc">${btn('−', { a: { ...s.inc, d: -1 } }, 'g')}${btn('+', { a: { ...s.inc, d: 1 } }, 'g')}</div>` : ''}</div>`).join('');
    const holder = v.shared ? (seat >= 0 ? `Só ${g.seats[seat].name} olha` : 'Celular no meio da mesa') : v.local && (g.seats || [])[seat] ? `Celular com ${g.seats[seat].name}` : `Mesa ${v.code}`;
    $('#stats').innerHTML = [G.name, holder, ...(g.stats || [])].map(t => `<span>${esc(t)}</span>`).join('');
    $('#seats').innerHTML = (g.seats || []).map((s, i) => { const nc = s.n != null ? `${esc(s.n)} carta${s.n === 1 ? '' : 's'}` : ''; return `<li class="${s.turn ? 'turn' : ''} ${i === seat ? 'me' : ''}">${s.team != null ? `<span class="tm tm${s.team % 4}">${s.team + 1}</span>` : ''}<b>${esc(s.name)}</b><i>${nc}${s.tag ? (nc ? ' · ' : '') + esc(s.tag) : ''}</i></li>`; }).join('');
    const nb = $('#notes'); nb.hidden = !g.notes; if (g.notes) nb.textContent = 'Regras da casa: ' + g.notes;
    APP.deadline = g.timer ? Date.now() + Math.max(0, +g.timer.ms || 0) : 0;
    $('#felt').innerHTML = (g.zones || []).map(zoneHTML).join('') || '<p class="mute">Mesa vazia</p>';
    $('#felt').hidden = !!g.noHand && !(g.zones || []).length;
    const bn = $('#banner'); bn.hidden = !g.banner; if (g.banner) { bn.textContent = g.banner.text; bn.className = g.banner.hot ? 'hot' : ''; }
    const st = g.status || ''; $('#status').textContent = st;
    if (st === 'Sua vez' && APP.lastStatus !== st) buzz(90);
    if (g.banner && g.banner.hot && (g.buttons || []).length && APP.lastBanner !== g.banner.text) buzz(160);
    APP.lastStatus = st; APP.lastBanner = g.banner && g.banner.text;

    const hand = Array.isArray(g.hand) ? g.hand : null, multi = !!g.multi;
    $('#mine .head').innerHTML = '<h2>Sua mão</h2><span class="mute" id="hc"></span>';
    $('#mine .head').hidden = $('#hand').hidden = !!g.noHand;
    if (g.noHand) { $('#hand').innerHTML = ''; }
    else if (!hand) {
      $('#hand').innerHTML = '<p class="mute">Você está assistindo. Entra na próxima partida.</p>'; $('#hc').textContent = '';
    } else {
      if (APP.sel >= hand.length || (APP.sel >= 0 && !hand[APP.sel].ok)) APP.sel = -1;
      for (const i of [...APP.msel]) if (i >= hand.length || !hand[i].ok) APP.msel.delete(i);
      let idx = hand.map((_, i) => i);
      if (!g.single && APP.sort) idx.sort((a, b) => sortKey(hand[a].c) - sortKey(hand[b].c));
      $('#hand').innerHTML = idx.map(i => card(hand[i].c, `${(multi ? APP.msel.has(i) : i === APP.sel) ? 'sel' : ''} ${hand[i].ok ? '' : 'no'}`, `data-i="${i}"`)).join('') || '<p class="mute">Sem cartas na mão.</p>';
      $('#hc').innerHTML = `${hand.length} carta${hand.length === 1 ? '' : 's'}` + (!g.single && hand.length > 2 ? ` · <button class="g" style="min-height:34px;padding:0 10px" data-b="${B({ fn: () => { APP.sort = (APP.sort + 1) % 3; render(); } })}">Ordenar: ${['chegada', 'naipe', 'valor'][APP.sort]}</button>` : '');
    }
    const chosen = multi ? APP.msel.size > 0 : APP.sel >= 0;
    const cb = chosen ? (g.cardButtons || []) : [];
    const pick = multi ? { is: [...APP.msel] } : { i: APP.sel };
    $('#cacts').innerHTML = cb.map(b => btn(multi && APP.msel.size > 1 ? `${b.label} (${APP.msel.size})` : b.label, { a: { ...b.a, ...pick }, confirm: b.confirm }, b.hot ? 'hot' : b.g ? 'g' : '')).join('');
    if (hand && hand.length && !cb.length && (g.cardButtons || []).length) $('#cacts').innerHTML = `<p class="mute full" style="margin:0">${multi ? 'Toque numa ou mais cartas para escolher.' : 'Toque numa carta para jogar.'}</p>`;
    const f = g.form;
    if (!f) { if (APP.formSig) { $('#form').innerHTML = ''; APP.formSig = ''; } }
    else if (APP.formSig !== f.id) {
      APP.formSig = f.id;
      $('#form').innerHTML = `<h2>${esc(f.title)}</h2>${f.note ? `<p class="mute">${esc(f.note)}</p>` : ''}<div style="display:grid;gap:8px;margin-top:8px">${(f.fields || []).map((x, i) => `<input data-fi="${i}" maxlength="${+x.max || 40}" placeholder="${esc(x.ph || '')}" autocomplete="off" autocapitalize="sentences">`).join('')}</div><button class="big" id="fsub" style="margin-top:10px">${esc(f.submit.label)}</button>`;
      const sa = f.submit.a;
      $('#fsub').onclick = () => { const ws = [...document.querySelectorAll('#form [data-fi]')].map(i => i.value.trim()); if (ws.some(w => !w)) { toast('Preencha todos os campos.'); return; } send({ ...sa, ws }); };
    }
    $('#acts').innerHTML = (g.buttons || []).map(b => btn(b.label, { a: b.a, confirm: b.confirm }, (b.hot ? 'hot' : b.g ? 'g' : '') + ((g.buttons || []).length === 1 ? ' full' : ''))).join('');
    $('#extra').innerHTML = (g.extra || []).map(zoneHTML).join('');
    $('#log').innerHTML = (g.log || []).map(l => `<li>${esc(l)}</li>`).join('');
    $('#rtext').textContent = G.rules || '';
    if (v.shared) {
      const L = APP.local;
      if (seat < 0) {
        $('#mine .head').hidden = false; $('#hand').hidden = false;
        $('#mine .head').innerHTML = '<h2>Quem vai jogar?</h2><span class="mute">Toque no seu nome para ver suas cartas</span>';
        $('#hand').innerHTML = `<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;width:100%">${L.state.names.map((nm, i) => { const on = canAct(L, i); return `<button class="${on ? '' : 'g'}" data-b="${B({ fn: () => { L.peek = i; L.open = true; APP.sel = -1; APP.msel.clear(); localSave(); render(); } })}">${esc(nm)}${on ? ' · sua vez' : ''}</button>`; }).join('')}</div>`;
        $('#cacts').innerHTML = '';
      } else {
        $('#mine .head h2').textContent = `Mão de ${L.state.names[seat]}`;
      }
    }
    if (v.local) { $('#hostbar').innerHTML = `<div class="row" style="margin-top:14px">${v.shared && seat >= 0 ? btn('Esconder minhas cartas', { fn: () => { APP.local.open = false; APP.local.peek = -1; APP.sel = -1; APP.msel.clear(); localSave(); render(); } }) : ''}${btn('Pausar e sair', { fn: goHome }, 'g')}${btn('Encerrar o jogo', { fn: () => { ls.del('mc-local'); APP.local = null; goHome(); }, confirm: 1 }, 'g')}</div>`; return; }
    if (APP.lan && v.isHost) { $('#hostbar').innerHTML = `<div class="row" style="margin-top:14px">${btn('Reconectar ou adicionar jogador', { fn: lanAdd }, 'g')}${btn('Encerrar jogo e voltar ao lobby', { fn: () => { APP.room.game = null; hostSave(); broadcast(); }, confirm: 1 }, 'g')}${btn('Sair', { fn: goHome, confirm: 1 }, 'g')}</div>`; return; }
    if (APP.lan) { $('#hostbar').innerHTML = `<div class="row" style="margin-top:14px">${APP.lanLost ? btn('Ler o QR de novo', { fn: lanJoin }) : ''}${btn('Sair', { fn: goHome, confirm: 1 }, 'g')}</div>`; return; }
    $('#hostbar').innerHTML = `<div class="row" style="margin-top:14px">${v.isHost ? btn('Encerrar jogo e voltar ao lobby', { fn: () => { APP.room.game = null; hostSave(); broadcast(); }, confirm: 1 }, 'g') : ''}${btn('Sair', { fn: goHome, confirm: 1 }, 'g')}</div>`;
  }
  const sortKey = c => c == null ? 999 : C.isJoker(c) ? 998 : APP.sort === 1 ? C.suit(c) * 20 + (C.rank(c) + 12) % 13 : ((C.rank(c) + 12) % 13) * 4 + C.suit(c);
  function zoneHTML(z) {
    const cards = Array.isArray(z.cards) ? z.cards : [];
    return `<div class="zone ${z.wide ? 'wide' : ''} ${z.large ? 'large' : ''} ${z.center ? 'center' : ''}"><h3>${esc(z.label)}</h3>${z.big != null ? `<div class="bigword">${esc(z.big)}</div>` : ''}${z.say != null ? `<div class="say">${esc(z.say)}</div>` : ''}${cards.length ? `<div class="cards">${cards.map((x, j) => {
      const pk = z.pick && x.c != null;
      return `<figure>${card(x.c, pk ? 'pk' : '', pk ? `data-b="${B({ a: { ...z.pick, j } })}"` : '')}${x.by ? `<figcaption>${esc(x.by)}</figcaption>` : ''}</figure>`;
    }).join('')}</div>` : ''}${z.text ? `<div class="txt">${esc(z.text)}</div>` : ''}${z.note ? `<div class="note">${esc(z.note)}</div>` : ''}${z.hint ? `<div class="txt" style="margin-top:6px">${esc(z.hint)}</div>` : ''}</div>`;
  }

  /* ================= SEM INTERNET (mesmo código = mesmo embaralhamento) ================= */
  function offlineStart() {
    APP.mode = 'offline';
    APP.off = ls.get('mc-off', null) || { game: 'truco', code: '', n: 4, seat: 0, hand: 1, opts: {}, marked: [], flipped: 0, drawn: 0, mine: [], pts: [] };
    render();
  }
  const offSave = () => ls.set('mc-off', APP.off);
  function offReset() { Object.assign(APP.off, { marked: [], flipped: 0, drawn: 0, mine: [] }); }
  function renderOffline() {
    const O = APP.off, G = GAMES[O.game];
    if (!O.how || !G.offline || G.hotseat) O.how = G.offline && !G.hotseat ? (O.how || 'mesa') : 'mesa';
    if (O.how === 'mesa') { renderLocalSetup(O, G); return; }
    const counts = G.counts || Array.from({ length: Math.min(G.max, 10) - G.min + 1 }, (_, i) => G.min + i);
    if (!counts.includes(O.n)) O.n = counts[0];
    if (O.seat >= O.n) O.seat = 0;
    O.opts = clampOpts(O.game, O.opts);
    const ready = /^[A-Z0-9]{3,8}$/.test(O.code);
    const teams = !!G.teams, nScores = teams ? 2 : O.n;
    if (!Array.isArray(O.pts) || O.pts.length !== nScores) O.pts = Array(nScores).fill(0);
    let deal = null;
    if (ready) {
      const optKey = (G.options || []).filter(op => op.k !== 'target').map(op => op.k + '=' + O.opts[op.k]).join('&');
      deal = G.offline(O.n, O.opts, MC.seeded(`${O.code}|${O.game}|${O.n}|${O.hand}|${optKey}`));
    }
    const nmSeat = i => teams ? `Lugar ${i + 1} (time ${i % 2 + 1})` : `Lugar ${i + 1}`;
    let html = `<div class="box"><h2>Jogar sem internet</h2>
      <p class="mute">Todos escolhem o mesmo jogo, código, número de jogadores, regras e número da mão. Cada um escolhe um lugar diferente. Assim todos os celulares embaralham igual e cada um vê só as suas cartas.</p>
      <div class="grid" style="margin-top:10px">
        ${howSel(O, G)}
        <label>Jogo<select data-f="game">${ORDER.filter(id => GAMES[id].offline).map(id => `<option value="${id}" ${id === O.game ? 'selected' : ''}>${esc(GAMES[id].name)}</option>`).join('')}</select></label>
        <label>Código<input data-f="code" value="${esc(O.code)}" maxlength="8" autocapitalize="characters" autocomplete="off" placeholder="Ex.: BAR7" style="text-transform:uppercase;letter-spacing:.12em;font-weight:700"></label>
        <label>Jogadores<select data-f="n">${counts.map(n => `<option ${n === O.n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label>Meu lugar<select data-f="seat">${Array.from({ length: O.n }, (_, i) => `<option value="${i}" ${i === O.seat ? 'selected' : ''}>${nmSeat(i)}</option>`).join('')}</select></label>
        ${O.game === 'truco' ? '' : optsForm(O.game, O.opts, 'oo')}
      </div>
      <div class="row" style="margin-top:10px">${btn('Gerar código', { fn: () => { O.code = newCode().slice(0, 4); offReset(); offSave(); render(); } }, 'g')}${btn('Voltar ao início', { fn: goHome }, 'g')}</div></div>`;
    if (!ready) html += `<div class="box"><p>Escolha um código (3 a 8 letras ou números) e combinem em voz alta. Ex.: o primeiro toca em "Gerar código" e fala para os outros.</p></div>`;
    else if (deal && deal.err) html += `<div class="box"><p>${esc(deal.err)}</p></div>`;
    else if (deal) {
      const hand = [...deal.hands[O.seat], ...O.mine];
      let flips = O.flipped; APP.flipShown = 0; // viradas seguem a ordem das zonas
      const pubs = deal.pub.map(p => {
        if (p.stack) {
          const left = p.cards.length - O.drawn;
          return `<div class="zone wide"><h3>Monte</h3><div class="txt">${left} carta${left === 1 ? '' : 's'} · próxima é a nº ${O.drawn + 1}</div>
            <div class="row" style="margin-top:8px">${left > 0 ? btn('Eu comprei', { fn: () => { O.mine.push(p.cards[O.drawn]); O.drawn++; offSave(); render(); } }) + btn('Outro comprou', { fn: () => { O.drawn++; offSave(); render(); } }, 'g') : ''}${O.drawn ? btn('Desfazer compra', { fn: () => { const c = p.cards[O.drawn - 1]; const k = O.mine.lastIndexOf(c); if (k >= 0) O.mine.splice(k, 1); O.drawn--; offSave(); render(); } }, 'g') : ''}</div></div>`;
        }
        let up = p.cards.length, more = false;
        if (p.down != null) { const take = Math.min(flips, p.cards.length - p.down); up = p.down + take; flips -= take; more = up < p.cards.length && !APP.flipShown; if (more) APP.flipShown = 1; }
        return `<div class="zone"><h3>${esc(p.label)}</h3><div class="cards">${p.cards.map((c, i) => `<figure>${card(i < up ? c : null)}</figure>`).join('')}</div>${p.note ? `<div class="note">${esc(p.note)}</div>` : ''}${more ? `<div style="margin-top:8px">${btn('Virar próxima', { fn: () => { O.flipped++; offSave(); render(); } }, 'g')}</div>` : ''}</div>`;
      }).join('');
      APP.flipShown = 0;
      html += `<div id="felt" style="margin-top:14px">${pubs || '<p class="mute">Sem cartas na mesa: joguem mostrando a carta na tela.</p>'}</div>
        <div id="mine"><div class="head"><h2>Sua mão · mão nº ${O.hand}</h2><span class="mute">Toque para marcar como jogada</span></div>
        <div id="hand">${hand.map(c => card(c, O.marked.includes(c) ? 'dim' : '', `data-m="${c}"`)).join('') || '<p class="mute">Sem cartas.</p>'}</div>
        <div class="acts">${btn('Mão anterior', { fn: () => { if (O.hand > 1) { O.hand--; offReset(); offSave(); render(); } } }, 'g')}${btn('Próxima mão', { fn: () => { O.hand++; offReset(); offSave(); render(); } })}</div></div>
        <div class="box"><h2>Placar</h2><div id="score" class="${nScores > 2 ? 'many' : ''}" style="margin-top:10px">${O.pts.map((v, i) => `<div class="sc"><b>${teams ? 'Time ' + (i + 1) : 'Lugar ' + (i + 1)}</b><strong>${v}</strong><small></small><div class="inc">${btn('−', { fn: () => { O.pts[i]--; offSave(); render(); } }, 'g')}${btn('+', { fn: () => { O.pts[i]++; offSave(); render(); } }, 'g')}${O.game === 'truco' ? btn('+3', { fn: () => { O.pts[i] += 3; offSave(); render(); } }, 'g') : ''}</div></div>`).join('')}</div>
        <div class="row" style="margin-top:10px">${btn('Zerar placar', { fn: () => { O.pts = O.pts.map(() => 0); offSave(); render(); }, confirm: 1 }, 'g')}</div></div>
        <details><summary>Regras do jogo</summary><p>${esc(G.rules)}</p><p>Sem internet não há juiz automático: joguem mostrando a carta na tela e combinem as jogadas em voz alta.</p></details>`;
    }
    $('#offline').innerHTML = html;
  }

  function howSel(O, G) {
    if (!G.offline || G.hotseat) return '';
    return `<label style="grid-column:1/-1">Como jogar<select data-f="how"><option value="mesa" ${O.how === 'mesa' ? 'selected' : ''}>Um celular no meio da mesa (com juiz)</option><option value="codigo" ${O.how === 'codigo' ? 'selected' : ''}>Cada um no seu celular (mesmo código, sem juiz)</option></select></label>`;
  }
  function renderLocalSetup(O, G) {
    O.opts = clampOpts(O.game, O.opts);
    const names = (O.names || '').split('\n').map(clean).filter(Boolean), nt = teamsN(G, O.opts);
    const sl = ls.get('mc-local', null);
    const desc = G.hotseat
      ? (G.id === 'papelitos' ? 'Funciona sem internet. O celular passa de mão em mão: cada um escreve seus papéis sem ninguém ver, e depois quem dá as dicas segura o celular.' : 'Funciona sem internet. O celular fica na mesa e passa para quem está na vez.')
      : 'Funciona sem internet e com juiz. Um celular fica no meio mostrando só a mesa. Na sua vez, pegue o celular, toque no seu nome e veja suas cartas sem ninguém olhar; depois de jogar, ele esconde sozinho.';
    $('#offline').innerHTML = `<div class="box"><h2>${esc(G.name)} sem internet</h2>
      <p class="mute">${desc}</p>
      <div class="grid" style="margin-top:10px">
        ${howSel(O, G)}
        <label style="grid-column:1/-1">Jogo<select data-f="game">${ORDER.map(id => `<option value="${id}" ${id === O.game ? 'selected' : ''}>${esc(GAMES[id].name)}</option>`).join('')}</select></label>
        <label style="grid-column:1/-1">Jogadores, um nome por linha, na ordem da roda<textarea data-f="names" rows="6" placeholder="Juan&#10;Bia&#10;Caio&#10;Duda">${esc(O.names || '')}</textarea></label>
        ${optsForm(O.game, O.opts, 'oo')}
      </div>
      ${names.length && nt ? `<p class="mute" style="margin-top:10px">${Array.from({ length: nt }, (_, t) => `Time ${t + 1}: ${names.filter((_, i) => i % nt === t).map(esc).join(', ') || '—'}`).join('<br>')}</p>` : ''}
      <button class="big" style="margin-top:12px" data-b="${B({ fn: () => localStart(O.game, names, O.opts) })}">Começar ${esc(G.name)}</button>
      ${sl && sl.id ? `<button class="g big" style="margin-top:10px" data-b="${B({ fn: () => { APP.local = sl; APP.mode = 'local'; APP.formSig = ''; wake(); render(); } })}">Continuar o jogo salvo</button>` : ''}
      <div class="row" style="margin-top:10px">${btn('Voltar ao início', { fn: goHome }, 'g')}</div></div>
      <details><summary>Regras do jogo</summary><p>${esc(G.rules)}</p></details>`;
  }

  /* ================= EVENTOS ================= */
  document.addEventListener('click', e => {
    const m = e.target.closest('[data-m]');
    if (m && APP.mode === 'offline') { const c = +m.dataset.m, O = APP.off, k = O.marked.indexOf(c); k >= 0 ? O.marked.splice(k, 1) : O.marked.push(c); offSave(); render(); return; }
    const h = e.target.closest('#hand [data-i]');
    if (h && APP.view && APP.view.game) {
      const i = +h.dataset.i, g = APP.view.game.g, hand = g.hand || [];
      if (!hand[i] || !hand[i].ok) return;
      if (g.multi) { APP.msel.has(i) ? APP.msel.delete(i) : APP.msel.add(i); } else APP.sel = APP.sel === i ? -1 : i;
      render(); return;
    }
    const b = e.target.closest('[data-b]');
    if (!b) return;
    const sp = APP.btns[+b.dataset.b]; if (!sp) return;
    if (sp.confirm) {
      const key = sp.label;
      if (!APP.armed || APP.armed.key !== key || Date.now() - APP.armed.t > 3500) {
        APP.armed = { key, t: Date.now() }; b.textContent = 'Toque de novo para confirmar';
        setTimeout(() => { if (APP.armed && APP.armed.key === key) { APP.armed = null; render(); } }, 3500); return;
      }
      APP.armed = null;
    }
    if (sp.fn) sp.fn(); else if (sp.a) { if ('i' in sp.a || 'is' in sp.a) { APP.sel = -1; APP.msel.clear(); } send(sp.a); }
  });
  document.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset.o && APP.mode === 'host') { const r = APP.room; r.opts[r.gameId][el.dataset.o] = readOpt(el); r.opts[r.gameId] = clampOpts(r.gameId, r.opts[r.gameId]); APP.optSig = ''; hostSave(); broadcast(); return; }
    if (APP.mode === 'offline' && (el.dataset.f || el.dataset.oo)) {
      const O = APP.off;
      if (el.dataset.f === 'game') { O.game = el.value; O.opts = {}; O.pts = []; }
      else if (el.dataset.f === 'code') O.code = el.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      else if (el.dataset.f === 'n') { O.n = +el.value; O.pts = []; }
      else if (el.dataset.f === 'seat') O.seat = +el.value;
      else if (el.dataset.f === 'names') O.names = el.value.slice(0, 600);
      else if (el.dataset.f === 'how') O.how = el.value;
      else O.opts[el.dataset.oo] = readOpt(el);
      offReset(); offSave(); render();
    }
  });
  $('#name').value = APP.name;
  $('#name').addEventListener('change', () => { const v = clean($('#name').value); if (v) { APP.name = v; ls.set('mc-name', v); } });
  $('#bHost').onclick = () => hostStart(null);
  $('#bJoin').onclick = () => { const c = $('#code').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c.length !== 5) { toast('O código tem 5 letras/números.'); return; } clientStart(c); };
  $('#code').addEventListener('keydown', e => { if (e.key === 'Enter') $('#bJoin').click(); });
  $('#bOff').onclick = offlineStart;
  $('#bLan').onclick = lanMenu;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    wake();
    if (APP.mode === 'client' && !APP.lan && !(APP.conn && APP.conn.open)) connectClient();
    if (APP.mode === 'host' && !APP.lan && APP.peer) { if (APP.peer.destroyed) connectHost(); else if (APP.peer.disconnected) try { APP.peer.reconnect(); } catch (e) {} }
  });
  window.addEventListener('online', () => { if (APP.mode === 'client' && !APP.lan && !(APP.conn && APP.conn.open)) connectClient(); });

  // abriu pelo QR code / link com código
  const hc = (location.hash || '').slice(1).toUpperCase();
  if (/^[A-Z0-9]{5}$/.test(hc)) {
    $('#code').value = hc;
    if (APP.name) clientStart(hc); else { render(); toast('Escreva seu nome e toque em Entrar.'); $('#name').focus(); }
  } else render();

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
  window.__MC_APP = APP; // usado nos testes
})();
