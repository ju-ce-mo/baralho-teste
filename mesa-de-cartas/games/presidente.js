/* Presidente — juiz completo
   Regras de referência: pagat.com/climbing/president.html
   Baralho de 52 (todas as cartas distribuídas). Ordem: 3 (menor) … K, A, 2 (maior); variante com Ás maior.
   Na vez: jogar 1 carta ou várias do mesmo valor, superando a jogada anterior com a mesma quantidade; ou passar.
   Passar não impede de jogar depois. Quando todos os outros passam, a mesa é limpa e quem jogou por último abre.
   Ordem de saída define os títulos: Presidente, Vice, …, Cu. Na mão seguinte o Cu dá as melhores cartas ao Presidente,
   que devolve as que quiser (Vice e Vice-cu trocam 1). Pontos: Presidente 2, Vice 1, demais 0. */
(function () {
  const { C, shuffle } = MC;
  const ORD = { dois: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 0, 1], as: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 0] };
  const log = (s, m) => { s.log.push(m); if (s.log.length > 40) s.log.shift(); };
  const pw = (s, c) => C.isJoker(c) ? 99 : (ORD[s.opts.ordem] || ORD.dois).indexOf(C.rank(c));
  const nxt = (s, i) => { for (let k = 1; k <= s.n; k++) { const j = (i + k) % s.n; if (s.hands[j].length) return j; } return -1; };
  const active = s => s.names.map((_, i) => i).filter(i => s.hands[i].length);
  const cardsTxt = cs => cs.map(C.txt).join(' ');

  function titles(s) {
    const n = s.n, low = s.opts.nomes === 'pobre' ? ['Pobre', 'Vice-pobre'] : ['Cu', 'Vice-cu'];
    if (n === 2) return ['Presidente', low[0]];
    if (n === 3) return ['Presidente', 'Cidadão', low[0]];
    return ['Presidente', 'Vice', ...Array(n - 4).fill('Cidadão'), low[1], low[0]];
  }
  const POINTS = (n, pos) => pos === 0 ? 2 : (pos === 1 && n >= 4 ? 1 : 0);

  function newHand(s, rng) {
    s.handNo++;
    const deck = shuffle(C.deck({ jokers: !!s.opts.coringa }), rng);
    s.hands = Array.from({ length: s.n }, () => []);
    let i = (s.dealer + 1) % s.n; while (deck.length) { s.hands[i].push(deck.pop()); i = (i + 1) % s.n; }
    s.pile = null; s.passed = Array(s.n).fill(false); s.finish = []; s.swaps = []; s.got = {};
    const prev = s.order; // ordem de saída da mão anterior
    if (prev && s.opts.troca) {
      const pairs = [[0, s.n - 1, s.n >= 4 ? 2 : 1]];
      if (s.n >= 4) pairs.push([1, s.n - 2, 1]);
      for (const [hi, lo, k] of pairs) {
        const top = prev[hi], bot = prev[lo];
        const best = [...s.hands[bot]].sort((a, b) => pw(s, b) - pw(s, a)).slice(0, k);
        best.forEach(c => { s.hands[bot].splice(s.hands[bot].indexOf(c), 1); s.hands[top].push(c); });
        s.got[top] = best;
        s.swaps.push({ from: top, to: bot, k });
        log(s, `${s.names[bot]} deu ${cardsTxt(best)} para ${s.names[top]}.`);
      }
      s.phase = 'swap';
    } else s.phase = 'play';
    if (!prev) {
      const c3 = s.hands.findIndex(h => h.includes(41)); // 3 de paus
      s.turn = s.opts.abre3 && c3 >= 0 ? c3 : (s.dealer + 1) % s.n;
      log(s, `Mão ${s.handNo}: ${s.names[s.turn]} abre${s.opts.abre3 && c3 >= 0 ? ' (tem o 3♣)' : ''}.`);
    } else s.turn = s.opts.abre === 'presidente' ? prev[0] : prev[s.n - 1];
    if (s.phase === 'play' && prev) log(s, `Mão ${s.handNo}: ${s.names[s.turn]} abre.`);
  }

  function finishHand(s) {
    const last = active(s); last.forEach(i => s.finish.push(i));
    s.order = s.finish.slice();
    const T = titles(s);
    s.title = Array(s.n).fill('');
    s.order.forEach((seat, pos) => { s.title[seat] = T[pos]; s.score[seat] += POINTS(s.n, pos); });
    s.phase = 'end'; s.turn = -1; s.pile = null;
    s.dealer = s.order[s.n - 1];
    log(s, `Fim da mão: ${s.order.map((x, p) => `${T[p]} ${s.names[x]}`).join(', ')}.`);
  }

  function act(s, seat, a, rng) {
    if (seat < 0 || seat >= s.n) return 'Você está assistindo.';
    const nm = s.names[seat], hand = s.hands[seat];
    const pick = () => {
      const ix = [...new Set((Array.isArray(a.is) ? a.is : [a.i]).map(x => x | 0))].filter(i => i >= 0 && i < hand.length);
      return ix.map(i => hand[i]);
    };
    switch (a.t) {
      case 'give': {
        const sw = s.swaps.find(x => x.from === seat);
        if (s.phase !== 'swap' || !sw) return 'Você não precisa devolver cartas agora.';
        const cs = pick(); if (cs.length !== sw.k) return `Escolha ${sw.k} carta${sw.k > 1 ? 's' : ''} para devolver.`;
        cs.forEach(c => { hand.splice(hand.indexOf(c), 1); s.hands[sw.to].push(c); });
        s.swaps = s.swaps.filter(x => x !== sw);
        log(s, `${nm} devolveu ${sw.k} carta${sw.k > 1 ? 's' : ''} para ${s.names[sw.to]}.`);
        if (!s.swaps.length) { s.phase = 'play'; log(s, `${s.names[s.turn]} abre a mão.`); }
        return;
      }
      case 'play': {
        if (s.phase !== 'play') return s.phase === 'swap' ? 'Aguardando a troca de cartas.' : 'A mão acabou.';
        if (s.turn !== seat) return 'Não é sua vez.';
        const cs = pick(); if (!cs.length) return 'Escolha as cartas.';
        const p0 = pw(s, cs[0]);
        if (cs.some(c => pw(s, c) !== p0)) return 'Só dá para jogar cartas do mesmo valor juntas.';
        if (s.pile) {
          if (cs.length !== s.pile.cards.length) return `Tem que jogar ${s.pile.cards.length} carta${s.pile.cards.length > 1 ? 's' : ''}.`;
          if (s.opts.igual ? p0 < s.pile.p : p0 <= s.pile.p) return s.opts.igual ? 'Tem que ser igual ou maior que a mesa.' : 'Tem que ser maior que a mesa.';
        }
        cs.forEach(c => hand.splice(hand.indexOf(c), 1));
        s.pile = { seat, cards: cs, p: p0 }; s.passed = Array(s.n).fill(false);
        log(s, `${nm} jogou ${cardsTxt(cs)}.`);
        if (!hand.length) { s.finish.push(seat); log(s, `${nm} saiu em ${s.finish.length}º!`); }
        if (active(s).length <= 1) { finishHand(s); return; }
        s.turn = nxt(s, seat); return;
      }
      case 'pass': {
        if (s.phase !== 'play' || s.turn !== seat) return 'Não é sua vez.';
        if (!s.pile) return 'Você abre a mesa: jogue alguma carta.';
        s.passed[seat] = true;
        const others = active(s).filter(i => i !== s.pile.seat);
        if (others.every(i => s.passed[i])) {
          const lead = s.hands[s.pile.seat].length ? s.pile.seat : nxt(s, s.pile.seat);
          log(s, `Todos passaram: mesa limpa. ${s.names[lead]} abre.`);
          s.pile = null; s.passed = Array(s.n).fill(false); s.turn = lead;
        } else s.turn = nxt(s, seat);
        return;
      }
      case 'next':
        if (s.phase !== 'end') return 'A mão ainda não acabou.';
        newHand(s, rng); return;
    }
    return 'Ação desconhecida.';
  }

  function view(s, seat) {
    const me = seat >= 0 && seat < s.n, hand = me ? s.hands[seat] : null;
    const sw = me ? s.swaps.find(x => x.from === seat) : null;
    const myTurn = me && s.phase === 'play' && s.turn === seat;
    const v = {
      multi: 1, extra: [], log: s.log.slice(-6),
      score: s.names.map((nm, i) => ({ label: nm, v: s.score[i], sub: s.title[i] || '' })),
      stats: [`Mão ${s.handNo}`, s.opts.ordem === 'as' ? 'Ás é a maior' : '2 é a maior'],
      seats: s.names.map((nm, i) => {
        const pos = s.finish.indexOf(i);
        return { name: nm, n: s.hands[i].length, turn: s.phase === 'play' && s.turn === i, tag: pos >= 0 ? `saiu ${pos + 1}º` : (s.phase === 'play' && s.passed[i] ? 'passou' : (s.title[i] || '')) };
      }),
      zones: [{ label: s.pile ? `Mesa: ${s.names[s.pile.seat]} jogou` : 'Mesa', cards: s.pile ? s.pile.cards.map(c => ({ c })) : [], text: s.pile ? '' : (s.phase === 'play' ? `Mesa limpa: ${s.names[s.turn]} abre com o que quiser.` : ''), wide: 1 }],
      hand: hand ? hand.map(c => ({ c, ok: myTurn || !!sw })) : null,
      cardButtons: [], buttons: []
    };
    if (s.phase === 'swap') {
      if (sw) {
        v.banner = { hot: 1, text: `Você recebeu ${cardsTxt(s.got[seat] || [])}. Escolha ${sw.k} carta${sw.k > 1 ? 's' : ''} para devolver a ${s.names[sw.to]}.` };
        v.cardButtons.push({ label: `Devolver para ${s.names[sw.to]}`, a: { t: 'give' } });
        v.status = 'Troca de cartas';
      } else { v.banner = { text: 'Troca de cartas: aguardando quem recebeu devolver.' }; v.status = 'Aguardando a troca'; }
    } else if (s.phase === 'end') {
      v.banner = { hot: 1, text: s.order.map((x, p) => `${titles(s)[p]}: ${s.names[x]}`).join(' · ') };
      if (me) v.buttons.push({ label: 'Próxima mão', a: { t: 'next' }, pub: 1 });
      v.status = 'Fim da mão';
    } else {
      v.status = myTurn ? (s.pile ? `Sua vez: supere com ${s.pile.cards.length} carta${s.pile.cards.length > 1 ? 's' : ''} ou passe` : 'Sua vez: abra a mesa') : `Vez de ${s.names[s.turn]}`;
      if (myTurn) {
        v.cardButtons.push({ label: 'Jogar', a: { t: 'play' } });
        if (s.pile) v.buttons.push({ label: 'Passar', a: { t: 'pass' }, g: 1 });
      }
    }
    return v;
  }

  MC.register({
    id: 'presidente', name: 'Presidente', min: 2, max: 8,
    blurb: 'Livre-se das cartas primeiro: Presidente, Vice… e o Cu dá as melhores.',
    rules: 'Todas as cartas são distribuídas. Ordem: 3 (menor) até K, A e 2 (maior). Na sua vez, jogue uma carta ou várias do mesmo valor superando a jogada da mesa com a mesma quantidade, ou passe (passar não impede de jogar depois). Quando todos passam, a mesa é limpa e quem jogou por último abre. Quem acaba as cartas primeiro é Presidente, depois Vice; o último é o Cu. Na mão seguinte o Cu dá as melhores cartas ao Presidente, que devolve as que quiser. Presidente ganha 2 pontos, Vice 1.',
    options: [
      { k: 'ordem', label: 'Carta mais forte', type: 'select', def: 'dois', choices: [['dois', '2 é a maior (3 é a menor)'], ['as', 'Ás é a maior (2 é a menor)']] },
      { k: 'igual', label: 'Pode jogar carta igual à da mesa', type: 'bool', def: false },
      { k: 'troca', label: 'Troca de cartas entre Presidente e Cu', type: 'bool', def: true },
      { k: 'abre3', label: 'Na 1ª mão, quem tem o 3♣ abre', type: 'bool', def: true },
      { k: 'abre', label: 'Nas mãos seguintes, quem abre', type: 'select', def: 'cu', choices: [['cu', 'O Cu'], ['presidente', 'O Presidente']] },
      { k: 'coringa', label: 'Com coringas (acima do 2)', type: 'bool', def: false },
      { k: 'nomes', label: 'Nome do último', type: 'select', def: 'cu', choices: [['cu', 'Cu / Vice-cu'], ['pobre', 'Pobre / Vice-pobre']] }
    ],
    setup(names, opts, rng) {
      const s = { n: names.length, names, opts, score: Array(names.length).fill(0), title: Array(names.length).fill(''), dealer: Math.floor(rng() * names.length), handNo: 0, order: null, log: [] };
      newHand(s, rng); return s;
    },
    act, view,
    offline(n, o, rng) {
      const deck = shuffle(C.deck({ jokers: !!o.coringa }), rng), hands = Array.from({ length: n }, () => []);
      let i = 0; while (deck.length) hands[i++ % n].push(deck.pop());
      return { hands, pub: [] };
    }
  });
})();
