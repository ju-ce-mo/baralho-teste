/* Sueca (de beber) — o computador tira as cartas e mostra a regra de cada uma.
   Regras padrão de A a 5: vocepergunta.com ("Como jogar sueca beber"). De 6 a K e coringa: sugestões editáveis. */
(function () {
  const { C, shuffle } = MC;
  const log = (s, m) => { s.log.push(m); if (s.log.length > 40) s.log.shift(); };
  const DEF = [
    'Escolhe uma pessoa para beber uma dose.',
    'Escolhe duas pessoas para beber uma dose, ou uma pessoa para beber duas.',
    'Escolhe três pessoas para beber uma dose.',
    'Quem tirou toma dose dupla.',
    'Quem tirou não pode sair da mesa até alguém tirar outro 5. Se sair, toma dose dupla.',
    'Eu nunca: quem tirou fala algo que nunca fez; quem já fez bebe.',
    'Pi: contem em roda e digam "Pi" no lugar dos múltiplos de 7 e números com 7. Quem errar bebe.',
    'Regra nova: quem tirou cria uma regra que vale até o fim do jogo.',
    'Rima: quem tirou fala uma palavra; em roda, cada um fala uma rima. Quem travar bebe.',
    'Todo mundo bebe.',
    'Quem está à esquerda de quem tirou bebe.',
    'Quem está à direita de quem tirou bebe.',
    'Quem tirou bebe.'
  ];
  const ruleOf = (s, c) => C.isJoker(c) ? (s.opts.rj || 'Coringa: quem tirou escolhe qualquer regra.') : (s.opts['r' + C.rank(c)] || DEF[C.rank(c)]);

  function act(s, seat, a, rng) {
    if (seat < 0 || seat >= s.n) return 'Você está assistindo.';
    switch (a.t) {
      case 'draw':
        if (seat !== s.turn) return `É a vez de ${s.names[s.turn]} tirar.`;
        if (!s.deck.length) return 'O baralho acabou: embaralhe de novo.';
        s.cur = { c: s.deck.pop(), seat }; s.count++;
        log(s, `${s.names[seat]} tirou ${C.txt(s.cur.c)}.`);
        s.turn = (seat + 1) % s.n; return;
      case 'skip':
        log(s, `${s.names[s.turn]} passou a vez.`); s.turn = (s.turn + 1) % s.n; return;
      case 'shuffle':
        s.deck = shuffle(C.deck({ jokers: !!s.opts.coringa }), rng); log(s, 'Baralho embaralhado de novo.'); return;
    }
    return 'Ação desconhecida.';
  }
  function view(s, seat) {
    const me = seat >= 0 && seat < s.n;
    const v = {
      noHand: 1, extra: [], buttons: [], cardButtons: [], log: s.log.slice(-6),
      stats: [`${s.deck.length} cartas no baralho`, `${s.count} tiradas`],
      seats: s.names.map((nm, i) => ({ name: nm, turn: i === s.turn })),
      zones: []
    };
    if (s.cur) {
      v.zones.push({ label: `${s.names[s.cur.seat]} tirou`, cards: [{ c: s.cur.c }], large: 1 });
      v.zones.push({ label: 'Regra', say: ruleOf(s, s.cur.c), wide: 1 });
    } else v.zones.push({ label: 'Sueca', text: `${s.names[s.turn]} começa tirando uma carta.`, wide: 1 });
    v.status = me && seat === s.turn ? 'Sua vez de tirar' : `Vez de ${s.names[s.turn]}`;
    if (!s.deck.length) { if (me) v.buttons.push({ label: 'Embaralhar de novo', a: { t: 'shuffle' } }); }
    else if (me && seat === s.turn) v.buttons.push({ label: 'Tirar carta', a: { t: 'draw' } });
    else if (me) v.buttons.push({ label: `Pular a vez de ${s.names[s.turn]}`, a: { t: 'skip' }, g: 1, confirm: 1 });
    return v;
  }
  const opts = [{ k: 'coringa', label: 'Com coringas', type: 'bool', def: false }];
  C.RK.forEach((r, i) => opts.push({ k: 'r' + i, label: `Regra do ${r}`, type: 'text', def: DEF[i] }));
  opts.push({ k: 'rj', label: 'Regra do coringa', type: 'text', def: 'Coringa: quem tirou escolhe qualquer regra.' });
  MC.register({
    id: 'sueca', name: 'Sueca (de beber)', min: 2, max: 20, hotseat: 1,
    blurb: 'Cada um tira uma carta na vez e cumpre a regra dela. Regras editáveis.',
    rules: 'Em roda, cada um tira uma carta na sua vez e cumpre a regra daquele valor, que aparece na tela. As regras de A a 5 seguem a versão mais comum encontrada; as de 6 a K são sugestões: edite tudo nas regras da mesa antes de começar. Beba com moderação.',
    options: opts,
    setup(names, o, rng) {
      return { n: names.length, names, opts: o, deck: shuffle(C.deck({ jokers: !!o.coringa }), rng), turn: 0, cur: null, count: 0, log: ['Sueca: cada um tira uma carta na sua vez.'] };
    },
    act, view,
    active: s => s.turn
  });
})();
