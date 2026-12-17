/* Pirâmide (de beber)
   Referência: Wikipedia, "Pyramid (drinking game)": cartas viradas em pirâmide (6, 5, 4, 3, 2, 1),
   cada jogador com 3 cartas escondidas; vira-se uma carta por vez, de baixo para cima;
   goles = número da fileira. Modo clássico: quem tem o valor manda alguém beber, pode blefar;
   se duvidarem e era blefe, quem blefou bebe o dobro; se não era, quem duvidou bebe o dobro
   e a carta revelada é trocada. Modo "quem tem bebe": quem tiver o valor bebe (juiz automático). */
(function () {
  const { C, shuffle } = MC;
  const log = (s, m) => { s.log.push(m); if (s.log.length > 40) s.log.shift(); };
  const golesTxt = k => `${k} gole${k > 1 ? 's' : ''}`;

  function build(s, rng) {
    const R = s.opts.rows, need = R * (R + 1) / 2 + s.n * s.opts.per;
    s.deck = shuffle(C.deck({ decks: need > 46 ? 2 : 1 }), rng);
    s.hands = Array.from({ length: s.n }, () => []);
    for (let k = 0; k < s.opts.per; k++) for (let i = 0; i < s.n; i++) s.hands[i].push(s.deck.pop());
    s.pyr = [];
    for (let row = 1; row <= R; row++) for (let j = 0; j < R - row + 1; j++) s.pyr.push({ c: s.deck.pop(), row, up: false });
    s.next = 0; s.cur = -1; s.claims = []; s.cid = 0; s.drinks = []; s.phase = 'play';
  }
  function act(s, seat, a, rng) {
    if (seat < 0 || seat >= s.n) return 'Você está assistindo.';
    const nm = s.names[seat];
    switch (a.t) {
      case 'flip': {
        if (s.next >= s.pyr.length) return 'A pirâmide acabou.';
        const p = s.pyr[s.next]; p.up = true; s.cur = s.next; s.next++;
        const r = C.rank(p.c), k = p.row;
        log(s, `Virou ${C.txt(p.c)} na fileira ${k} (${golesTxt(k)}).`);
        if (s.opts.modo === 'bebe') {
          s.drinks = s.names.map((n2, i) => ({ i, q: s.hands[i].filter(c => C.rank(c) === r).length })).filter(x => x.q).map(x => ({ who: x.i, sips: x.q * k }));
          log(s, s.drinks.length ? `Bebem: ${s.drinks.map(d => `${s.names[d.who]} (${golesTxt(d.sips)})`).join(', ')}.` : 'Ninguém tem: ninguém bebe.');
        }
        if (s.next >= s.pyr.length) { s.phase = 'end'; log(s, 'Fim da pirâmide!'); }
        return;
      }
      case 'claim': {
        if (s.opts.modo !== 'manda' || s.cur < 0) return 'Nada para mandar agora.';
        const to = a.to | 0; if (to < 0 || to >= s.n || to === seat) return 'Escolha outra pessoa.';
        const p = s.pyr[s.cur];
        s.claims.push({ id: ++s.cid, from: seat, to, rank: C.rank(p.c), sips: p.row, open: true });
        log(s, `${nm} diz que tem ${C.RK[C.rank(p.c)]} e manda ${s.names[to]} beber ${golesTxt(p.row)}.`);
        return;
      }
      case 'accept': case 'doubt': {
        const cl = s.claims.find(x => x.id === (a.id | 0) && x.open);
        if (!cl) return 'Esse desafio já foi resolvido.';
        if (cl.to !== seat) return 'Só quem foi mandado beber responde.';
        cl.open = false;
        if (a.t === 'accept') { log(s, `${nm} bebeu ${golesTxt(cl.sips)}.`); return; }
        const h = s.hands[cl.from], k = h.findIndex(c => C.rank(c) === cl.rank);
        if (k >= 0) {
          const shown = h[k]; if (s.deck.length) h[k] = s.deck.pop();
          log(s, `${nm} duvidou, mas ${s.names[cl.from]} tinha ${C.txt(shown)}: ${nm} bebe ${golesTxt(cl.sips * 2)}.${s.deck.length ? ' A carta foi trocada.' : ''}`);
        } else log(s, `${nm} duvidou e era blefe: ${s.names[cl.from]} bebe ${golesTxt(cl.sips * 2)}.`);
        return;
      }
      case 'novo': build(s, rng); s.log = ['Nova pirâmide!']; return;
    }
    return 'Ação desconhecida.';
  }
  function view(s, seat) {
    const me = seat >= 0 && seat < s.n, R = s.opts.rows;
    const v = { extra: [], buttons: [], cardButtons: [], log: s.log.slice(-7), single: 1,
      stats: [s.opts.modo === 'bebe' ? 'Quem tem a carta bebe' : 'Quem tem a carta manda beber', `${s.pyr.length - s.next} cartas fechadas`],
      seats: s.names.map((nm, i) => ({ name: nm, n: s.hands[i].length })), zones: [] };
    for (let row = R; row >= 1; row--) {
      const cards = s.pyr.map((p, i) => ({ p, i })).filter(x => x.p.row === row);
      v.zones.push({ label: `Fileira ${row} · ${golesTxt(row)}`, cards: cards.map(x => ({ c: x.p.up ? x.p.c : null })), wide: 1, center: 1 });
    }
    const hidden = s.opts.memo && s.next > 0;
    v.hand = me ? s.hands[seat].map(c => ({ c: hidden ? null : c, ok: false })) : null;
    if (hidden && me) v.extra.push({ label: 'Memória', text: 'Suas cartas estão viradas: lembre quais são!' });
    const cur = s.cur >= 0 ? s.pyr[s.cur] : null;
    if (cur) {
      if (s.opts.modo === 'bebe') v.banner = { hot: !!s.drinks.length, text: `${C.txt(cur.c)} (fileira ${cur.row}): ` + (s.drinks.length ? `bebem ${s.drinks.map(d => `${s.names[d.who]} ${golesTxt(d.sips)}`).join(', ')}` : 'ninguém tem, ninguém bebe') + '.' };
      else v.banner = { text: `Virou ${C.txt(cur.c)} (${golesTxt(cur.row)}). Quem tem ${C.RK[C.rank(cur.c)]} pode mandar alguém beber, ou blefar.` };
    }
    const mine = me ? s.claims.filter(x => x.open && x.to === seat) : [];
    mine.forEach(cl => {
      v.banner = { hot: 1, text: `${s.names[cl.from]} diz que tem ${C.RK[cl.rank]} e mandou você beber ${golesTxt(cl.sips)}.` };
      v.buttons.push({ label: `Beber ${golesTxt(cl.sips)}`, a: { t: 'accept', id: cl.id } });
      v.buttons.push({ label: `Duvidar (se ${s.names[cl.from]} tiver, você bebe ${cl.sips * 2})`, a: { t: 'doubt', id: cl.id }, hot: 1 });
    });
    if (s.phase === 'end') { v.status = 'Fim da pirâmide'; if (me) v.buttons.push({ label: 'Nova pirâmide', a: { t: 'novo' }, pub: 1 }); return v; }
    v.status = cur ? '' : 'Toque em virar para começar';
    if (me && !mine.length) {
      if (s.opts.modo === 'manda' && cur) s.names.forEach((nm, i) => { if (i !== seat) v.buttons.push({ label: `Mandar ${nm} beber`, a: { t: 'claim', to: i }, g: 1 }); });
      v.buttons.push({ label: 'Virar próxima carta', a: { t: 'flip' }, pub: 1 });
    }
    return v;
  }
  MC.register({
    id: 'piramide', name: 'Pirâmide (de beber)', min: 2, max: 10,
    blurb: 'Cartas em pirâmide vão sendo viradas; quem tem o valor bebe (ou manda beber).',
    rules: 'Cada jogador recebe cartas escondidas e a pirâmide fica virada para baixo. As cartas são viradas de baixo para cima; cada fileira vale o número de goles da fileira. Modo "quem tem bebe": o app avisa quem tem o valor e quantos goles bebe. Modo clássico: quem tem (ou blefa que tem) manda alguém beber; se a pessoa duvidar e for blefe, quem blefou bebe o dobro; se não for, quem duvidou bebe o dobro. Beba com moderação.',
    options: [
      { k: 'modo', label: 'Quem tem a carta virada', type: 'select', def: 'bebe', choices: [['bebe', 'Bebe'], ['manda', 'Manda alguém beber (pode blefar)']] },
      { k: 'per', label: 'Cartas por jogador', type: 'number', def: 3, min: 1, max: 5 },
      { k: 'rows', label: 'Fileiras da pirâmide', type: 'number', def: 5, min: 3, max: 6 },
      { k: 'memo', label: 'Esconder minhas cartas depois da 1ª virada (memória)', type: 'bool', def: false }
    ],
    setup(names, o, rng) { const s = { n: names.length, names, opts: o, log: ['Pirâmide montada. Virem a primeira carta.'] }; build(s, rng); return s; },
    act, view,
    offline(n, o, rng) {
      const s = { n, opts: o }; build(s, rng);
      const pub = [];
      for (let row = 1; row <= o.rows; row++) pub.push({ label: `Fileira ${row} · ${golesTxt(row)}`, cards: s.pyr.filter(p => p.row === row).map(p => p.c), down: 0 });
      return { hands: s.hands, pub };
    }
  });
})();
