/* Fodinha — juiz completo
   Referências: Copag (copag.com.br/blog/detalhes/fodinha) e implementação aberta "Galpão das Cartas" (GitHub).
   Baralho de truco (40 cartas), vira e manilha como no truco. A cada rodada todos recebem o mesmo número de cartas
   e dão palpite de quantas vazas vão fazer; o pé (quem deu as cartas, último a falar) não pode fechar a soma.
   Quem erra perde a diferença em vidas. Rodada de 1 carta: carta na testa (vê a dos outros, não a sua).
   Cartas iguais na vaza se anulam (ou a última vence). Empate na vaza: quem abriu abre a próxima.
   As fontes divergem em vidas e sequência de cartas: tudo configurável. */
(function () {
  const { C, shuffle } = MC;
  const T = () => MC.GAMES.truco._t;
  const log = (s, m) => { s.log.push(m); if (s.log.length > 40) s.log.shift(); };
  const alive = s => s.names.map((_, i) => i).filter(i => s.lives[i] > 0);
  const nxtAlive = (s, i) => { for (let k = 1; k <= s.n; k++) { const j = (i + k) % s.n; if (s.lives[j] > 0) return j; } return -1; };
  const kmax = s => Math.max(1, Math.min(s.opts.max, Math.floor(39 / alive(s).length)));

  function startRound(s, rng) {
    s.roundNo++;
    const A = alive(s), mx = kmax(s);
    if (s.roundNo === 1) { s.k = s.opts.seq === 'desce' ? mx : 1; s.dir = s.opts.seq === 'desce' ? -1 : 1; }
    else {
      let k = s.k + s.dir;
      if (k > mx) { s.dir = -1; k = Math.max(1, mx - 1); }
      if (k < 1) { s.dir = 1; k = Math.min(2, mx); }
      s.k = Math.min(k, mx);
    }
    s.dealer = nxtAlive(s, s.dealer);
    const deck = shuffle(C.deck({ drop: C.DROPS.sem8a10 }), rng);
    s.hands = Array.from({ length: s.n }, () => []);
    for (let r = 0; r < s.k; r++) { let i = s.dealer; for (let c = 0; c < A.length; c++) { i = nxtAlive(s, i); s.hands[i].push(deck.pop()); } }
    s.vira = deck.pop(); s.mr = T().manilhaOf(s.vira);
    s.bids = Array(s.n).fill(null); s.won = Array(s.n).fill(0);
    s.bidTurn = nxtAlive(s, s.dealer); s.turn = -1; s.trick = []; s.last = null; s.tricks = 0;
    s.phase = 'bid'; s.result = null;
    s.blind = s.k === 1 && s.opts.testa;
    log(s, `Rodada ${s.roundNo}: ${s.k} carta${s.k > 1 ? 's' : ''}${s.blind ? ' na testa' : ''}. Vira ${C.txt(s.vira)}, manilha ${C.RK[s.mr]}. ${s.names[s.dealer]} é o pé.`);
  }

  function closeTrick(s) {
    const P = s.trick.map(p => ({ ...p, v: T().power(p.c, s.mr) }));
    let win = null;
    if (s.opts.empate === 'ultima') { const best = Math.max(...P.map(p => p.v)); win = [...P].reverse().find(p => p.v === best); }
    else {
      const cnt = {}; P.forEach(p => { cnt[p.v] = (cnt[p.v] || 0) + 1; });
      const uniq = P.filter(p => cnt[p.v] === 1);
      if (uniq.length) { const best = Math.max(...uniq.map(p => p.v)); win = uniq.find(p => p.v === best); }
    }
    s.tricks++; s.last = s.trick; s.trick = [];
    if (win) { s.won[win.seat]++; s.lead = win.seat; log(s, `${s.tricks}ª vaza: ${s.names[win.seat]}.`); }
    else log(s, `${s.tricks}ª vaza: embuchou, ninguém leva.`);
    s.turn = s.lead;
    if (s.tricks === s.k) endRound(s);
  }

  function endRound(s) {
    const A = alive(s), parts = [];
    A.forEach(i => { const d = Math.abs(s.bids[i] - s.won[i]); if (d) { s.lives[i] -= d; parts.push(`${s.names[i]} −${d}`); } });
    s.result = parts.length ? parts.join(', ') : 'todo mundo acertou';
    log(s, `Fim da rodada: ${s.result}.`);
    s.turn = -1;
    const left = alive(s);
    if (left.length <= 1) {
      s.phase = 'end';
      if (left.length === 1) s.winners = left;
      else { const best = Math.max(...A.map(i => s.lives[i])); s.winners = A.filter(i => s.lives[i] === best); }
      log(s, s.winners.length === 1 ? `${s.names[s.winners[0]]} venceu!` : `Empate entre ${s.winners.map(i => s.names[i]).join(' e ')}.`);
    } else s.phase = 'result';
  }

  function act(s, seat, a, rng) {
    if (seat < 0 || seat >= s.n) return 'Você está assistindo.';
    const nm = s.names[seat];
    switch (a.t) {
      case 'bid': {
        if (s.phase !== 'bid' || s.bidTurn !== seat) return 'Não é sua vez de dar palpite.';
        const v = a.v | 0; if (v < 0 || v > s.k) return 'Palpite inválido.';
        const sum = s.bids.reduce((t, b) => t + (b || 0), 0);
        if (seat === s.dealer && s.opts.pe && sum + v === s.k) return `O pé não pode fechar: não pode pedir ${v}.`;
        s.bids[seat] = v; log(s, `${nm} pediu ${v}.`);
        if (seat === s.dealer) { s.phase = 'play'; s.lead = s.turn = nxtAlive(s, s.dealer); }
        else s.bidTurn = nxtAlive(s, seat);
        return;
      }
      case 'play': {
        if (s.phase !== 'play' || s.turn !== seat) return 'Não é sua vez.';
        const h = s.hands[seat], i = a.i | 0; if (i < 0 || i >= h.length) return 'Carta inválida.';
        const c = h.splice(i, 1)[0]; s.trick.push({ seat, c });
        if (s.trick.length === alive(s).length) closeTrick(s); else s.turn = nxtAlive(s, seat);
        return;
      }
      case 'next':
        if (s.phase !== 'result') return 'A rodada não acabou.';
        startRound(s, rng); return;
      case 'novo':
        if (s.phase !== 'end') return 'A partida não acabou.';
        s.lives = Array(s.n).fill(s.opts.vidas); s.roundNo = 0; s.log = []; startRound(s, rng); return;
    }
    return 'Ação desconhecida.';
  }

  function view(s, seat) {
    const me = seat >= 0 && seat < s.n && s.lives[seat] > 0;
    const sum = s.bids.reduce((t, b) => t + (b || 0), 0);
    const v = {
      single: 1, extra: [], log: s.log.slice(-6), buttons: [], cardButtons: [],
      score: s.names.map((nm, i) => ({ label: nm, v: Math.max(0, s.lives[i]), sub: s.lives[i] <= 0 ? 'eliminado' : (s.bids[i] != null ? `pediu ${s.bids[i]} · fez ${s.won[i]}` : 'vidas') })),
      stats: [`Rodada ${s.roundNo}`, `${s.k} carta${s.k > 1 ? 's' : ''}`, `Palpites somam ${sum} de ${s.k}`],
      seats: s.names.map((nm, i) => ({ name: nm, n: s.lives[i] > 0 ? s.hands[i].length : 0, turn: (s.phase === 'bid' && s.bidTurn === i) || (s.phase === 'play' && s.turn === i), tag: s.lives[i] <= 0 ? 'fora' : (i === s.dealer ? 'pé' : '') })),
      zones: [{ label: 'Vira', cards: [{ c: s.vira }], note: `Manilha: ${C.RK[s.mr]}` }]
    };
    if (s.trick.length || !s.last) v.zones.push({ label: `Vaza ${Math.min(s.tricks + 1, s.k)} de ${s.k}`, cards: s.trick.map(p => ({ c: p.c, by: s.names[p.seat] })), wide: 1 });
    else v.zones.push({ label: `Vaza ${s.tricks} (encerrada)`, cards: s.last.map(p => ({ c: p.c, by: s.names[p.seat] })), wide: 1 });
    if (s.blind && s.phase !== 'end' && me) {
      const others = alive(s).filter(i => i !== seat && s.hands[i].length);
      if (others.length) v.extra.push({ label: 'Cartas na testa dos outros', cards: others.map(i => ({ c: s.hands[i][0], by: s.names[i] })) });
    }
    v.hand = me ? s.hands[seat].map(c => ({ c: s.blind ? null : c, ok: s.phase === 'play' && s.turn === seat })) : null;
    if (s.phase === 'bid') {
      if (me && s.bidTurn === seat) {
        v.status = 'Seu palpite: quantas vazas você faz?';
        for (let b = 0; b <= s.k; b++) if (!(seat === s.dealer && s.opts.pe && sum + b === s.k)) v.buttons.push({ label: String(b), a: { t: 'bid', v: b } });
        if (seat === s.dealer && s.opts.pe && s.k - sum >= 0) v.banner = { text: `Você é o pé: não pode pedir ${s.k - sum}.` };
      } else v.status = `${s.names[s.bidTurn]} está dando o palpite`;
    } else if (s.phase === 'play') {
      v.status = me && s.turn === seat ? 'Sua vez' : `Vez de ${s.names[s.turn]}`;
      if (me && s.turn === seat) v.cardButtons.push({ label: s.blind ? 'Jogar minha carta' : 'Jogar', a: { t: 'play' } });
    } else if (s.phase === 'result') {
      v.banner = { text: `Fim da rodada: ${s.result}.` };
      if (me || seat >= 0) v.buttons.push({ label: 'Próxima rodada', a: { t: 'next' }, pub: 1 });
    } else {
      v.banner = { hot: 1, text: s.winners.length === 1 ? `${s.names[s.winners[0]]} venceu a Fodinha!` : `Empate: ${s.winners.map(i => s.names[i]).join(' e ')}.` };
      if (seat >= 0) v.buttons.push({ label: 'Nova partida', a: { t: 'novo' }, pub: 1 });
    }
    if (s.blind && me && s.phase !== 'end') v.banner = v.banner || { text: 'Rodada de 1 carta: a sua está na testa. Você vê as dos outros, não a sua.' };
    return v;
  }

  MC.register({
    id: 'fodinha', name: 'Fodinha', min: 2, max: 10,
    blurb: 'Palpite de vazas com vira e manilha; quem erra perde vidas.',
    rules: 'Baralho de truco (40 cartas), vira e manilha como no truco. Em cada rodada todos recebem o mesmo número de cartas e, a partir de quem está depois do pé, dizem quantas vazas vão fazer; o pé fala por último e não pode fechar a soma. Quem errar perde a diferença em vidas; quem zerar sai. Na rodada de 1 carta ela fica na testa: você vê as dos outros, não a sua. Cartas de mesmo valor na vaza se anulam. Ganha o último com vidas.',
    options: [
      { k: 'vidas', label: 'Vidas', type: 'number', def: 5, min: 1, max: 15 },
      { k: 'seq', label: 'Cartas por rodada', type: 'select', def: 'sobe', choices: [['sobe', 'Começa com 1, sobe até o máximo e volta'], ['desce', 'Começa no máximo, desce até 1 e volta']] },
      { k: 'max', label: 'Máximo de cartas por rodada', type: 'number', def: 10, min: 1, max: 13 },
      { k: 'testa', label: 'Rodada de 1 carta na testa', type: 'bool', def: true },
      { k: 'pe', label: 'O pé não pode fechar a soma dos palpites', type: 'bool', def: true },
      { k: 'empate', label: 'Cartas iguais na vaza', type: 'select', def: 'anula', choices: [['anula', 'Se anulam (embucham)'], ['ultima', 'A última jogada vence']] }
    ],
    setup(names, opts, rng) {
      const s = { n: names.length, names, opts, lives: Array(names.length).fill(opts.vidas), dealer: Math.floor(rng() * names.length), roundNo: 0, log: [] };
      startRound(s, rng); return s;
    },
    act, view
  });
})();
