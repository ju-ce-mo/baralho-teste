/* Mesa livre — o computador embaralha, distribui e guarda o monte; vocês jogam com as regras que quiserem */
(function () {
  const { C, shuffle } = MC;
  const log = (s, m) => { s.log.push(m); if (s.log.length > 40) s.log.shift(); };
  const DECKS = { full: 'Completo (52)', sem8a10: 'Sem 8, 9 e 10 (40)', sem2a6: 'Sem 2 a 6 (32)' };

  function build(o) { return C.deck({ decks: +o.decks || 1, jokers: !!o.jokers, drop: C.DROPS[o.deck] || [] }); }
  function deal(s, rng) {
    const o = s.opts, deck = shuffle(build(o), rng), n = s.n;
    const need = n * o.per + o.tu + o.td;
    if (need > deck.length) return `Não cabe: precisa de ${need} cartas e o baralho tem ${deck.length}.`;
    s.hands = Array.from({ length: n }, () => []);
    for (let k = 0; k < o.per; k++) for (let i = 0; i < n; i++) s.hands[i].push(deck.pop());
    s.table = [];
    for (let i = 0; i < o.tu; i++) s.table.push({ c: deck.pop(), up: true });
    for (let i = 0; i < o.td; i++) s.table.push({ c: deck.pop(), up: false });
    s.deck = deck; s.plays = []; s.trash = 0; s.shown = Array(n).fill(false); s.round++;
    log(s, `Rodada ${s.round}: ${o.per} carta${o.per === 1 ? '' : 's'} para cada, ${deck.length} no monte.`);
  }

  function act(s, seat, a, rng) {
    if (seat < 0 || seat >= s.n) return 'Você está assistindo.';
    const nm = s.names[seat], hand = s.hands[seat];
    const pick = () => { const i = a.i | 0; return i >= 0 && i < hand.length ? hand.splice(i, 1)[0] : null; };
    switch (a.t) {
      case 'play': { const c = pick(); if (c == null) return 'Carta inválida.'; s.plays.push({ c, seat }); log(s, `${nm} jogou ${C.txt(c)}.`); return; }
      case 'disc': { const c = pick(); if (c == null) return 'Carta inválida.'; s.trash++; log(s, `${nm} descartou uma carta fechada.`); return; }
      case 'draw': if (!s.deck.length) return 'O monte acabou.'; hand.push(s.deck.pop()); log(s, `${nm} comprou 1.`); return;
      case 'flip': { const t = s.table.find(x => !x.up); if (!t) return 'Não há carta fechada na mesa.'; t.up = true; log(s, `${nm} virou ${C.txt(t.c)}.`); return; }
      case 'addU': case 'addD':
        if (!s.deck.length) return 'O monte acabou.';
        s.table.push({ c: s.deck.pop(), up: a.t === 'addU' }); log(s, `${nm} pôs 1 carta ${a.t === 'addU' ? 'aberta' : 'fechada'} na mesa.`); return;
      case 'take': {
        const j = a.j | 0, src = a.z === 'mesa' ? s.table : s.plays;
        if (j < 0 || j >= src.length) return 'Carta inválida.';
        if (a.z === 'mesa' && !src[j].up) return 'Vire a carta antes de pegar.';
        const c = src.splice(j, 1)[0].c; hand.push(c); log(s, `${nm} pegou ${C.txt(c)} da mesa.`); return;
      }
      case 'clear': s.trash += s.plays.length; s.plays = []; log(s, `${nm} limpou as jogadas.`); return;
      case 'show': s.shown[seat] = !s.shown[seat]; log(s, `${nm} ${s.shown[seat] ? 'mostrou' : 'escondeu'} a mão.`); return;
      case 'pt': { const p = a.p | 0, d = a.d > 0 ? 1 : -1; if (p < 0 || p >= s.n) return; s.pts[p] += d; return; }
      case 'deal': return deal(s, rng);
    }
    return 'Ação desconhecida.';
  }

  function view(s, seat) {
    const me = seat >= 0 && seat < s.n;
    const zones = [
      { label: `Mesa · monte com ${s.deck.length}`, cards: s.table.map(t => ({ c: t.up ? t.c : null })), pick: me ? { t: 'take', z: 'mesa' } : null, hint: me && s.table.some(t => t.up) ? 'Toque numa carta aberta para pegar' : '' },
      { label: 'Jogadas', cards: s.plays.map(p => ({ c: p.c, by: s.names[p.seat] })), pick: me ? { t: 'take', z: 'jog' } : null, wide: 1, text: s.plays.length ? '' : (s.trash ? `${s.trash} no descarte` : 'Ninguém jogou ainda') }
    ];
    s.shown.forEach((on, i) => { if (on && i !== seat) zones.push({ label: `Mão de ${s.names[i]}`, cards: s.hands[i].map(c => ({ c })) }); });
    return {
      status: `Rodada ${s.round}`,
      score: s.names.map((nm, i) => ({ label: nm, v: s.pts[i], inc: { t: 'pt', p: i } })),
      stats: [`Monte ${s.deck.length}`, `Descarte ${s.trash}`],
      seats: s.names.map((nm, i) => ({ name: nm, n: s.hands[i].length, tag: s.shown[i] ? 'mão aberta' : '' })),
      zones, banner: null, extra: [],
      hand: me ? s.hands[seat].map(c => ({ c, ok: true })) : null,
      cardButtons: me ? [{ label: 'Jogar aberta', a: { t: 'play' } }, { label: 'Descartar fechada', a: { t: 'disc' }, g: 1 }] : [],
      buttons: me ? [
        { label: 'Comprar 1', a: { t: 'draw' } },
        { label: 'Virar carta da mesa', a: { t: 'flip' }, g: 1 },
        { label: '+1 aberta na mesa', a: { t: 'addU' }, g: 1 },
        { label: '+1 fechada na mesa', a: { t: 'addD' }, g: 1 },
        { label: 'Limpar jogadas', a: { t: 'clear' }, g: 1 },
        { label: s.shown[seat] ? 'Esconder minha mão' : 'Mostrar minha mão', a: { t: 'show' }, g: 1 },
        { label: 'Embaralhar e distribuir de novo', a: { t: 'deal' }, g: 1, confirm: 1 }
      ] : [],
      log: s.log.slice(-6)
    };
  }

  MC.register({
    id: 'livre', name: 'Mesa livre', min: 1, max: 12,
    blurb: 'Baralho de bolso para qualquer jogo: distribui, compra, vira e marca pontos.',
    rules: 'O computador embaralha e distribui do jeito configurado e guarda o monte. Cada um vê só a própria mão. Joguem com as regras que quiserem: jogar aberta, descartar fechada, comprar, virar cartas da mesa, pegar cartas da mesa e marcar pontos no placar.',
    options: [
      { k: 'deck', label: 'Cartas', type: 'select', def: 'full', choices: Object.entries(DECKS) },
      { k: 'decks', label: 'Baralhos', type: 'select', def: '1', choices: [['1', '1 baralho'], ['2', '2 baralhos']] },
      { k: 'jokers', label: 'Com coringas', type: 'bool', def: false },
      { k: 'per', label: 'Cartas por jogador', type: 'number', def: 2, min: 0, max: 52 },
      { k: 'tu', label: 'Mesa: abertas', type: 'number', def: 1, min: 0, max: 20 },
      { k: 'td', label: 'Mesa: fechadas', type: 'number', def: 2, min: 0, max: 20 }
    ],
    setup(names, opts, rng) {
      const s = { n: names.length, names, opts, pts: Array(names.length).fill(0), round: 0, log: [], hands: [], table: [], plays: [], deck: [], shown: [], trash: 0 };
      const err = deal(s, rng); if (err) throw new Error(err);
      return s;
    },
    act, view,
    offline(n, o, rng) {
      const deck = shuffle(build(o), rng);
      if (n * o.per + o.tu + o.td > deck.length) return { err: 'Não cabem tantas cartas nesse baralho.' };
      const hands = Array.from({ length: n }, () => []);
      for (let k = 0; k < o.per; k++) for (let i = 0; i < n; i++) hands[i].push(deck.pop());
      const up = [], down = [];
      for (let i = 0; i < o.tu; i++) up.push(deck.pop());
      for (let i = 0; i < o.td; i++) down.push(deck.pop());
      const pub = [];
      if (up.length || down.length) pub.push({ label: 'Mesa', cards: [...up, ...down], down: up.length });
      pub.push({ label: 'Monte (comprar em ordem)', cards: deck.reverse(), stack: 1 });
      return { hands, pub };
    }
  });
})();
