/* Truco paulista — juiz completo
   Regras de referência: pagat.com/put/truco_br.html (Truco Paulista)
   40 cartas (sem 8, 9, 10), 3 por jogador, vira define a manilha.
   Força: manilhas (paus > copas > espadas > ouros) > 3 2 A K J Q 7 6 5 4.
   Mão vale 1; truco 3, seis 6, nove 9, doze 12 (aumentos alternam entre os times).
   Correr dá ao outro time o valor anterior ao pedido.
   Vazas: ganha quem fizer 2; empate depois de uma vaza ganha => leva quem ganhou a primeira decidida;
   empate na 1ª => leva quem ganhar a seguinte; três empates => ninguém pontua.
   Empate numa vaza: quem abriu essa vaza abre a próxima. */
(function () {
  const { C, shuffle } = MC;
  const ORDER = [3, 4, 5, 6, 11, 10, 12, 0, 1, 2]; // 4 5 6 7 Q J K A 2 3 (fraca → forte)
  const SUITPOW = { 3: 4, 1: 3, 0: 2, 2: 1 };      // paus > copas > espadas > ouros
  const NEXT = { 1: 3, 3: 6, 6: 9, 9: 12 };
  const CALL = { 3: 'Truco', 6: 'Seis', 9: 'Nove', 12: 'Doze' };
  const team = s => s % 2;

  const manilhaOf = vira => ORDER[(ORDER.indexOf(C.rank(vira)) + 1) % 10];
  function power(c, mr, cover) {
    if (cover) return -1;
    const r = C.rank(c);
    return r === mr ? 100 + SUITPOW[C.suit(c)] : ORDER.indexOf(r);
  }
  const log = (s, m) => { s.log.push(m); if (s.log.length > 40) s.log.shift(); };
  const tname = (s, t) => s.names.filter((_, i) => team(i) === t).join(' e ');

  function newHand(s, rng) {
    const n = s.n;
    s.dealer = (s.dealer + 1) % n;
    const deck = shuffle(C.deck({ drop: C.DROPS.sem8a10 }), rng);
    const hands = Array.from({ length: n }, () => []);
    for (let k = 0; k < 3; k++) for (let i = 1; i <= n; i++) hands[(s.dealer + i) % n].push(deck.pop());
    const vira = deck.pop();
    const first = (s.dealer + 1) % n, last = s.opts.target - 1;
    let mode = 'normal', onzeTeam = -1;
    if (s.score[0] === last && s.score[1] === last) mode = s.opts.ferro ? 'ferro' : 'normal';
    else if (s.opts.onze && (s.score[0] === last || s.score[1] === last)) { mode = 'onze'; onzeTeam = s.score[0] === last ? 0 : 1; }
    s.handNo++;
    s.hand = { hands, vira, mr: manilhaOf(vira), trick: [], tricks: [], turn: first, lead: first, value: 1, canRaise: -1,
      pending: null, mode, onzeTeam, decided: mode !== 'onze', result: null };
    log(s, `Mão ${s.handNo}: vira ${C.txt(vira)}, manilha ${C.RK[s.hand.mr]}. ${s.names[s.dealer]} deu as cartas.`);
    if (mode === 'onze') log(s, `Mão de onze: ${tname(s, onzeTeam)} decidem se jogam (vale 3) ou correm (outro time +1).`);
    if (mode === 'ferro') log(s, 'Mão de ferro: 11 a 11, todos jogam no escuro e quem ganhar leva a partida.');
  }

  function endHand(s, t, pts, why) {
    const h = s.hand;
    h.result = { team: t, pts, why }; h.turn = -1; h.pending = null;
    if (t < 0) { log(s, 'Mão empatada: ninguém pontua.'); return; }
    if (h.mode === 'ferro') s.score[t] = s.opts.target; else s.score[t] += pts;
    log(s, `${tname(s, t)} ${why === 'correu' ? 'ganharam porque o outro time correu' : 'ganharam a mão'}: +${h.mode === 'ferro' ? 'partida' : pts}.`);
    if (s.score[t] >= s.opts.target) { s.over = { team: t }; s.wins[t]++; log(s, `${tname(s, t)} venceram a partida!`); }
  }

  function closeTrick(s) {
    const h = s.hand;
    let best = -2, win = [];
    for (const p of h.trick) {
      const v = power(p.c, h.mr, p.cover);
      if (v > best) { best = v; win = [p]; } else if (v === best) win.push(p);
    }
    const teams = new Set(win.map(p => team(p.seat)));
    const wt = best < 0 || teams.size > 1 ? -1 : [...teams][0];
    const nextLead = wt >= 0 ? win[0].seat : h.lead;
    h.tricks.push({ team: wt, cards: h.trick });
    h.last = h.trick; h.trick = [];
    log(s, `${h.tricks.length}ª vaza: ${wt < 0 ? 'empatou' : s.names[win[0].seat] + ' ganhou'}.`);
    const res = h.tricks.map(t => t.team), w = [0, 0];
    res.forEach(t => { if (t >= 0) w[t]++; });
    const firstWon = res.find(t => t >= 0);
    let winner = null;
    if (w[0] >= 2) winner = 0;
    else if (w[1] >= 2) winner = 1;
    else if (wt < 0 && firstWon !== undefined) winner = firstWon;
    else if (wt >= 0 && res.length >= 2 && res.slice(0, -1).every(t => t < 0)) winner = wt;
    else if (res.length === 3) winner = firstWon !== undefined ? firstWon : -1;
    if (winner !== null) { endHand(s, winner, winner < 0 ? 0 : h.value, 'vazas'); return; }
    h.lead = nextLead; h.turn = nextLead;
  }

  function act(s, seat, a, rng) {
    if (seat < 0 || seat >= s.n) return 'Você está assistindo esta partida.';
    const h = s.hand, my = team(seat), nm = s.names[seat];
    if (s.over) {
      if (a.t !== 'novo') return 'A partida acabou.';
      s.score = [0, 0]; s.over = null; s.handNo = 0; s.log = []; newHand(s, rng); return;
    }
    switch (a.t) {
      case 'next':
        if (!h.result) return 'A mão ainda não acabou.';
        newHand(s, rng); return;
      case 'onze':
        if (h.mode !== 'onze' || h.decided) return 'Não há nada para decidir.';
        if (my !== h.onzeTeam) return 'Quem decide é o time que tem 11.';
        if (a.play) { h.decided = true; h.value = 3; log(s, `${nm} decidiu jogar a mão de onze: vale 3.`); }
        else { log(s, `${nm} correu da mão de onze.`); endHand(s, 1 - my, 1, 'correu'); }
        return;
      case 'truco':
        if (h.result) return 'A mão acabou.';
        if (h.mode !== 'normal') return 'Nesta mão não pode pedir truco.';
        if (!h.decided) return 'Aguardando a decisão da mão de onze.';
        if (h.pending) return 'Já tem um pedido esperando resposta.';
        if (h.turn !== seat) return 'Só dá para pedir na sua vez.';
        if (h.value >= 12) return 'A mão já vale 12.';
        if (h.canRaise !== -1 && h.canRaise !== my) return 'Agora só o outro time pode aumentar.';
        h.pending = { by: my, val: NEXT[h.value], prev: h.value, caller: seat };
        log(s, `${nm} pediu ${CALL[h.pending.val].toUpperCase()}!`); return;
      case 'aceitar':
        if (!h.pending || my === h.pending.by) return 'Não há pedido para você responder.';
        h.value = h.pending.val; h.canRaise = my; h.pending = null;
        log(s, `${nm} aceitou: a mão vale ${h.value}.`); return;
      case 'correr': {
        if (!h.pending || my === h.pending.by) return 'Não há pedido para você responder.';
        const p = h.pending; log(s, `${nm} correu.`); endHand(s, p.by, p.prev, 'correu'); return;
      }
      case 'aumentar': {
        if (!h.pending || my === h.pending.by) return 'Não há pedido para você responder.';
        if (h.pending.val >= 12) return 'Não dá para aumentar além de 12.';
        const v = NEXT[h.pending.val];
        h.pending = { by: my, val: v, prev: h.pending.val, caller: seat };
        log(s, `${nm} pediu ${CALL[v].toUpperCase()}!`); return;
      }
      case 'play': {
        if (h.result) return 'A mão acabou.';
        if (!h.decided) return 'Aguardando a decisão da mão de onze.';
        if (h.pending) return 'Respondam o pedido antes de jogar.';
        if (h.turn !== seat) return 'Não é sua vez.';
        const hand = h.hands[seat], i = a.i | 0;
        if (i < 0 || i >= hand.length) return 'Carta inválida.';
        const cover = !!a.cover;
        if (cover && (!s.opts.cover || h.tricks.length === 0 || h.mode === 'ferro')) return 'Carta coberta só a partir da 2ª vaza.';
        const c = hand.splice(i, 1)[0];
        h.trick.push({ seat, c, cover });
        if (h.trick.length === s.n) closeTrick(s); else h.turn = (seat + 1) % s.n;
        return;
      }
    }
    return 'Ação desconhecida.';
  }

  function view(s, seat) {
    const h = s.hand, me = seat >= 0 && seat < s.n, my = me ? team(seat) : 0;
    const tl = t => (me ? (t === my ? 'Nós' : 'Eles') : `Time ${t + 1}`);
    const who = t => (me ? (t === my ? 'Seu time' : 'O outro time') : `Time ${t + 1}`), A = me ? my : 0, Bt = 1 - A;
    const canPlay = me && !s.over && !h.result && h.decided && !h.pending && h.turn === seat;
    const zones = [{ label: 'Vira', cards: [{ c: h.vira }], note: `Manilha: ${C.RK[h.mr]}` }];
    if (h.trick.length || !h.last) zones.push({ label: `${Math.min(h.tricks.length + 1, 3)}ª vaza`, cards: h.trick.map(p => ({ c: p.cover ? null : p.c, by: s.names[p.seat] })), wide: 1 });
    else zones.push({ label: `${h.tricks.length}ª vaza (encerrada)`, cards: h.last.map(p => ({ c: p.cover ? null : p.c, by: s.names[p.seat] })), wide: 1 });
    if (h.tricks.length) zones.push({ label: 'Vazas', text: h.tricks.map((t, i) => `${i + 1}ª ${t.team < 0 ? 'empate' : tl(t.team)}`).join(' · ') });

    let banner = null;
    const buttons = [], cardButtons = [], extra = [];
    if (s.over) {
      banner = { hot: 1, text: me ? (s.over.team === my ? 'Seu time venceu a partida!' : 'O outro time venceu a partida.') : `${tname(s, s.over.team)} venceram a partida!` };
      buttons.push({ label: 'Nova partida', a: { t: 'novo' }, pub: 1 });
    } else if (h.result) {
      const r = h.result;
      banner = { text: r.team < 0 ? 'Mão empatada: ninguém pontua.' : `${who(r.team)} ${r.why === 'correu' ? 'levou a mão (o outro time correu)' : 'ganhou a mão'}: +${h.mode === 'ferro' ? 'partida' : r.pts}` };
      buttons.push({ label: 'Próxima mão', a: { t: 'next' }, pub: 1 });
    } else if (h.pending) {
      const p = h.pending;
      if (me && my !== p.by) {
        banner = { hot: 1, text: `${s.names[p.caller]} pediu ${CALL[p.val].toUpperCase()}! Seu time responde.` };
        buttons.push({ label: `Aceitar (vale ${p.val})`, a: { t: 'aceitar' } });
        buttons.push({ label: `Correr (eles +${p.prev})`, a: { t: 'correr' }, g: 1 });
        if (p.val < 12) buttons.push({ label: `${CALL[NEXT[p.val]]}!`, a: { t: 'aumentar' }, hot: 1 });
      } else banner = { hot: 1, text: `${s.names[p.caller]} pediu ${CALL[p.val].toUpperCase()}! Aguardando o outro time…` };
    } else if (h.mode === 'onze' && !h.decided) {
      if (me && my === h.onzeTeam) {
        banner = { hot: 1, text: 'Mão de onze: vejam as cartas e decidam.' };
        buttons.push({ label: 'Jogar (vale 3)', a: { t: 'onze', play: true } });
        buttons.push({ label: 'Correr (eles +1)', a: { t: 'onze', play: false }, g: 1 });
      } else banner = { text: `Mão de onze: ${tname(s, h.onzeTeam)} estão decidindo se jogam.` };
    } else if (h.mode === 'ferro') banner = { text: 'Mão de ferro: ninguém vê as cartas. Toque numa carta virada para jogar.' };

    if (canPlay) {
      cardButtons.push({ label: 'Jogar', a: { t: 'play' } });
      if (s.opts.cover && h.tricks.length > 0 && h.mode !== 'ferro') cardButtons.push({ label: 'Jogar coberta', a: { t: 'play', cover: true }, g: 1 });
      if (h.mode === 'normal' && h.value < 12 && (h.canRaise === -1 || h.canRaise === my)) buttons.push({ label: `${CALL[NEXT[h.value]]}!`, a: { t: 'truco' }, hot: 1 });
    }
    if (me && h.mode === 'onze' && my === h.onzeTeam && !h.result)
      s.names.forEach((nm, i) => { if (i !== seat && team(i) === my) extra.push({ label: `Mão de ${nm}`, cards: h.hands[i].map(c => ({ c })) }); });

    return {
      status: s.over || h.result ? '' : h.pending ? 'Aguardando resposta ao pedido' : !h.decided ? 'Mão de onze' : h.turn === seat ? 'Sua vez' : `Vez de ${s.names[h.turn]}`,
      score: [{ label: tl(A), v: s.score[A], sub: tname(s, A) }, { label: tl(Bt), v: s.score[Bt], sub: tname(s, Bt) }],
      stats: [`Vale ${h.value}`, `Meta ${s.opts.target}`, `Partidas ${tl(A)} ${s.wins[A]} × ${s.wins[Bt]} ${tl(Bt)}`],
      seats: s.names.map((nm, i) => ({ name: nm, team: team(i), n: h.hands[i].length, turn: !h.result && !h.pending && h.decided && h.turn === i, tag: i === s.dealer ? 'deu' : '' })),
      zones, banner, buttons, cardButtons, extra,
      hand: me ? h.hands[seat].map(c => ({ c: h.mode === 'ferro' ? null : c, ok: canPlay })) : null,
      single: 1, log: s.log.slice(-6)
    };
  }

  MC.register({
    id: 'truco', name: 'Truco paulista', teams: 1, counts: [2, 4, 6],
    blurb: 'Vira e manilha, truco/seis/nove/doze, mão de onze e de ferro.',
    rules: 'Baralho de 40 cartas (sem 8, 9 e 10). Cada um recebe 3 cartas e vira-se a vira: a carta seguinte é a manilha. Força: manilhas (paus/zap, copas, espadas, ouros), depois 3, 2, A, K, J, Q, 7, 6, 5, 4. Ganha a mão quem fizer 2 vazas; se uma vaza empatar, vale quem ganhou a primeira decidida. A mão vale 1; na sua vez dá para pedir truco (3), e o outro time aceita, corre ou aumenta (6, 9, 12). Times: lugares 1, 3, 5 contra 2, 4, 6.',
    options: [
      { k: 'target', label: 'Pontos para ganhar', type: 'number', def: 12, min: 3, max: 30 },
      { k: 'cover', label: 'Carta coberta a partir da 2ª vaza', type: 'bool', def: true },
      { k: 'onze', label: 'Mão de onze (time com 11 decide jogar valendo 3)', type: 'bool', def: true },
      { k: 'ferro', label: 'Mão de ferro (11 a 11, no escuro)', type: 'bool', def: true }
    ],
    setup(names, opts, rng) {
      const s = { n: names.length, names, opts, score: [0, 0], wins: [0, 0], dealer: Math.floor(rng() * names.length), log: [], handNo: 0, over: null };
      newHand(s, rng); return s;
    },
    act, view,
    offline(n, opts, rng) {
      const deck = shuffle(C.deck({ drop: C.DROPS.sem8a10 }), rng);
      const hands = Array.from({ length: n }, () => [deck.pop(), deck.pop(), deck.pop()]);
      const vira = deck.pop();
      return { hands, pub: [{ label: 'Vira', cards: [vira], note: `Manilha: ${C.RK[manilhaOf(vira)]}` }] };
    },
    _t: { power, manilhaOf, ORDER }
  });
})();
