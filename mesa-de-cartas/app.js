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
  const SOON = 'Blackjack, Texas Hold\'em, Presidente, Fodinha, Coup, Pirâmide e Sueca';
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
  function hostStart(saved) {
    if (!saved && !requireName()) return;
    APP.mode = 'host'; APP.view = null; APP.sel = -1;
    if (saved) {
      APP.room = saved; APP.room.host = APP.token;
      const me = APP.room.players.find(p => p.token === APP.token);
      if (me && APP.name) me.name = APP.name;
      if (!me) APP.room.players.unshift({ token: APP.token, name: APP.name || 'Anfitrião' });
    } else {
      const opts = {}; for (const id of ORDER) opts[id] = defaults(id);
      APP.room = { code: newCode(), host: APP.token, players: [{ token: APP.token, name: APP.name }], gameId: 'truco', opts, game: null };
    }
    APP.resumed = !!saved;
    hostSave(); connectHost(); wake(); broadcast();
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
    let state; try { state = G.setup(names, o, RNG); } catch (e) { toast(e.message); return; }
    APP.local = { id, state }; APP.mode = 'local'; APP.formSig = ''; localSave(); wake(); render();
  }
  function localSave() { ls.set('mc-local', APP.local); }
  function localAct(a) {
    const L = APP.local, G = GAMES[L.id], seat = G.active(L.state);
    let err; try { err = G.act(L.state, seat, a, RNG, Date.now()); } catch (e) { err = 'Erro: ' + e.message; }
    if (err) { toast(err); return; }
    localSave(); render();
  }
  function localView() {
    const L = APP.local, G = GAMES[L.id], seat = G.active(L.state);
    return { code: '', local: true, isHost: true, players: [], game: { id: L.id, seat, g: G.view(L.state, seat, Date.now()) } };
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
  function retry() { clearTimeout(APP.rt); if (APP.mode === 'client') APP.rt = setTimeout(connectClient, document.hidden ? 8000 : 3000); }
  function clientRecv(m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'view' && m.v && typeof m.v === 'object') { APP.view = m.v; render(); }
    else if (m.t === 'err') toast(String(m.m || 'Erro'));
  }

  function goHome() {
    if (APP.mode === 'client' && APP.conn && APP.conn.open && APP.view && !APP.view.game) try { APP.conn.send({ t: 'leave' }); } catch (e) {}
    clearTimeout(APP.rt); clearTimeout(APP.ot);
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
    if (APP.mode === 'local') { APP.view = localView(); show(['game', 'minewrap']); renderGame(APP.view); return; }
    const v = APP.view;
    if (!v) {
      show(['lobby']); APP.lobbyBuilt = false;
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
    if (APP.qrSig !== v.code) {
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
    const holder = v.local && (g.seats || [])[seat] ? `Celular com ${g.seats[seat].name}` : `Mesa ${v.code}`;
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
    if (v.local) { $('#hostbar').innerHTML = `<div class="row" style="margin-top:14px">${btn('Pausar e sair', { fn: goHome }, 'g')}${btn('Encerrar o jogo', { fn: () => { ls.del('mc-local'); APP.local = null; goHome(); }, confirm: 1 }, 'g')}</div>`; return; }
    $('#hostbar').innerHTML = `<div class="row" style="margin-top:14px">${v.isHost ? btn('Encerrar jogo e voltar ao lobby', { fn: () => { APP.room.game = null; hostSave(); broadcast(); }, confirm: 1 }, 'g') : ''}${btn('Sair', { fn: goHome, confirm: 1 }, 'g')}</div>`;
  }
  const sortKey = c => c == null ? 999 : C.isJoker(c) ? 998 : APP.sort === 1 ? C.suit(c) * 20 + (C.rank(c) + 12) % 13 : ((C.rank(c) + 12) % 13) * 4 + C.suit(c);
  function zoneHTML(z) {
    const cards = Array.isArray(z.cards) ? z.cards : [];
    return `<div class="zone ${z.wide ? 'wide' : ''}"><h3>${esc(z.label)}</h3>${z.big != null ? `<div class="bigword">${esc(z.big)}</div>` : ''}${cards.length ? `<div class="cards">${cards.map((x, j) => {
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
    if (G.hotseat && !G.offline) { renderLocalSetup(O, G); return; }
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
        <label>Jogo<select data-f="game">${ORDER.filter(id => GAMES[id].offline || GAMES[id].hotseat).map(id => `<option value="${id}" ${id === O.game ? 'selected' : ''}>${esc(GAMES[id].name)}</option>`).join('')}</select></label>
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
      const pubs = deal.pub.map(p => {
        if (p.stack) {
          const left = p.cards.length - O.drawn;
          return `<div class="zone wide"><h3>Monte</h3><div class="txt">${left} carta${left === 1 ? '' : 's'} · próxima é a nº ${O.drawn + 1}</div>
            <div class="row" style="margin-top:8px">${left > 0 ? btn('Eu comprei', { fn: () => { O.mine.push(p.cards[O.drawn]); O.drawn++; offSave(); render(); } }) + btn('Outro comprou', { fn: () => { O.drawn++; offSave(); render(); } }, 'g') : ''}${O.drawn ? btn('Desfazer compra', { fn: () => { const c = p.cards[O.drawn - 1]; const k = O.mine.lastIndexOf(c); if (k >= 0) O.mine.splice(k, 1); O.drawn--; offSave(); render(); } }, 'g') : ''}</div></div>`;
        }
        const up = p.down == null ? p.cards.length : p.down + O.flipped;
        return `<div class="zone"><h3>${esc(p.label)}</h3><div class="cards">${p.cards.map((c, i) => `<figure>${card(i < up ? c : null)}</figure>`).join('')}</div>${p.note ? `<div class="note">${esc(p.note)}</div>` : ''}${p.down != null && up < p.cards.length ? `<div style="margin-top:8px">${btn('Virar próxima', { fn: () => { O.flipped++; offSave(); render(); } }, 'g')}</div>` : ''}</div>`;
      }).join('');
      html += `<div id="felt" style="margin-top:14px">${pubs}</div>
        <div id="mine"><div class="head"><h2>Sua mão · mão nº ${O.hand}</h2><span class="mute">Toque para marcar como jogada</span></div>
        <div id="hand">${hand.map(c => card(c, O.marked.includes(c) ? 'dim' : '', `data-m="${c}"`)).join('') || '<p class="mute">Sem cartas.</p>'}</div>
        <div class="acts">${btn('Mão anterior', { fn: () => { if (O.hand > 1) { O.hand--; offReset(); offSave(); render(); } } }, 'g')}${btn('Próxima mão', { fn: () => { O.hand++; offReset(); offSave(); render(); } })}</div></div>
        <div class="box"><h2>Placar</h2><div id="score" class="${nScores > 2 ? 'many' : ''}" style="margin-top:10px">${O.pts.map((v, i) => `<div class="sc"><b>${teams ? 'Time ' + (i + 1) : 'Lugar ' + (i + 1)}</b><strong>${v}</strong><small></small><div class="inc">${btn('−', { fn: () => { O.pts[i]--; offSave(); render(); } }, 'g')}${btn('+', { fn: () => { O.pts[i]++; offSave(); render(); } }, 'g')}${O.game === 'truco' ? btn('+3', { fn: () => { O.pts[i] += 3; offSave(); render(); } }, 'g') : ''}</div></div>`).join('')}</div>
        <div class="row" style="margin-top:10px">${btn('Zerar placar', { fn: () => { O.pts = O.pts.map(() => 0); offSave(); render(); }, confirm: 1 }, 'g')}</div></div>
        <details><summary>Regras do jogo</summary><p>${esc(G.rules)}</p><p>Sem internet não há juiz automático: joguem mostrando a carta na tela e combinem as jogadas em voz alta.</p></details>`;
    }
    $('#offline').innerHTML = html;
  }

  function renderLocalSetup(O, G) {
    O.opts = clampOpts(O.game, O.opts);
    const names = (O.names || '').split('\n').map(clean).filter(Boolean), nt = teamsN(G, O.opts);
    const sl = ls.get('mc-local', null);
    $('#offline').innerHTML = `<div class="box"><h2>${esc(G.name)} num celular só</h2>
      <p class="mute">Funciona sem internet. O celular passa de mão em mão: cada um escreve seus papéis sem ninguém ver, e depois quem dá as dicas segura o celular.</p>
      <div class="grid" style="margin-top:10px">
        <label style="grid-column:1/-1">Jogo<select data-f="game">${ORDER.filter(id => GAMES[id].offline || GAMES[id].hotseat).map(id => `<option value="${id}" ${id === O.game ? 'selected' : ''}>${esc(GAMES[id].name)}</option>`).join('')}</select></label>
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
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    wake();
    if (APP.mode === 'client' && !(APP.conn && APP.conn.open)) connectClient();
    if (APP.mode === 'host' && APP.peer) { if (APP.peer.destroyed) connectHost(); else if (APP.peer.disconnected) try { APP.peer.reconnect(); } catch (e) {} }
  });
  window.addEventListener('online', () => { if (APP.mode === 'client' && !(APP.conn && APP.conn.open)) connectClient(); });

  // abriu pelo QR code / link com código
  const hc = (location.hash || '').slice(1).toUpperCase();
  if (/^[A-Z0-9]{5}$/.test(hc)) {
    $('#code').value = hc;
    if (APP.name) clientStart(hc); else { render(); toast('Escreva seu nome e toque em Entrar.'); $('#name').focus(); }
  } else render();

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
  window.__MC_APP = APP; // usado nos testes
})();
