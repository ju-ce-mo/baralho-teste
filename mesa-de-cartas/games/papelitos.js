/* Papelitos — cada um escreve papéis secretos; os times adivinham em rodadas cronometradas.
   Estrutura de referência (app Papelito, App Store): times; cada jogador escreve papéis;
   rodada 1 descrição livre, rodada 2 uma palavra só, rodada 3 mímica; a rodada acaba quando o pote esvazia;
   vence o time com mais acertos somando as rodadas. Ordem, tempo, pulos etc. são configuráveis. */
(function () {
  const { shuffle } = MC;
  const RND = {
    descrever: { nome: 'Descrição livre', dica: 'Descreva à vontade, sem dizer a palavra escrita nem partes dela.' },
    umapalavra: { nome: 'Uma palavra', dica: 'Só pode dizer UMA palavra, diferente da escrita, e nada mais.' },
    mimica: { nome: 'Mímica', dica: 'Sem falar e sem barulho: só gestos.' }
  };
  const ORD = { normal: ['descrever', 'umapalavra', 'mimica'], inversa: ['mimica', 'umapalavra', 'descrever'] };
  const log = (s, m) => { s.log.push(m); if (s.log.length > 40) s.log.shift(); };
  const teamOf = (s, i) => i % s.opts.nt;
  const members = (s, t) => s.names.map((_, i) => i).filter(i => teamOf(s, i) === t);
  const giverOf = (s, t) => { const m = members(s, t); return m[s.ptr[t] % m.length]; };
  const inBowl = s => s.bowl.length + (s.cur != null ? 1 : 0);
  const putBack = (s, w, rng) => { s.bowl.splice(Math.floor(rng() * Math.max(1, s.bowl.length)), 0, w); };

  function startPlay(s, rng) {
    s.words = [];
    s.mine.forEach((ws, i) => { if (ws) ws.forEach(w => s.words.push({ w, by: i })); });
    s.phase = 'play'; s.round = 0; s.cur = null; s.active = false; s.carry = 0;
    s.score = Array(s.opts.nt).fill(0); s.ptr = Array(s.opts.nt).fill(0); s.team = 0; s.giver = giverOf(s, 0); s.lastTurn = null;
    s.bowl = shuffle(s.words.map((_, i) => i), rng);
    log(s, `Começou! ${s.words.length} papéis no pote. Rodada 1: ${RND[s.rlist[0]].nome}.`);
  }
  function draw(s) { s.cur = s.bowl.length ? s.bowl.pop() : null; }
  function endTurn(s, rng) {
    if (s.cur != null) putBack(s, s.cur, rng);
    s.cur = null; s.active = false;
    s.lastTurn = { giver: s.giver, team: s.team, ok: s.turn.filter(t => t.ok).map(t => t.w) };
    s.ptr[s.team]++; s.team = (s.team + 1) % s.opts.nt; s.giver = giverOf(s, s.team);
  }
  function roundOver(s, rng, now) {
    log(s, `Fim da rodada ${s.round + 1} (${RND[s.rlist[s.round]].nome}).`);
    s.round++;
    if (s.round >= s.rlist.length) {
      s.active = false; s.cur = null; s.phase = 'end';
      s.lastTurn = { giver: s.giver, team: s.team, ok: s.turn.filter(t => t.ok).map(t => t.w) };
      const best = Math.max(...s.score), win = s.score.map((v, t) => v === best ? t : -1).filter(t => t >= 0);
      log(s, win.length > 1 ? `Empate entre ${win.map(t => 'Time ' + (t + 1)).join(' e ')}!` : `Time ${win[0] + 1} venceu com ${best} acertos!`);
      return;
    }
    s.bowl = shuffle(s.words.map((_, i) => i), rng);
    log(s, `Rodada ${s.round + 1}: ${RND[s.rlist[s.round]].nome}. Os papéis voltaram para o pote.`);
    if (s.opts.carry && s.active && s.end - now > 3000) { draw(s); return; }
    endTurn(s, rng);
  }

  function act(s, seat, a, rng, now = Date.now()) {
    if (seat < 0 || seat >= s.n) return 'Você está assistindo.';
    const nm = s.names[seat];
    switch (a.t) {
      case 'words': {
        if (s.phase !== 'write') return 'Os papéis já foram para o pote.';
        const ws = Array.isArray(a.ws) ? a.ws.map(w => String(w || '').replace(/\s+/g, ' ').trim().slice(0, 40)).filter(Boolean) : [];
        if (ws.length !== s.opts.per) return `Escreva os ${s.opts.per} papéis.`;
        s.mine[seat] = ws; log(s, `${nm} colocou ${ws.length} papéis no pote.`);
        if (s.mine.every(Boolean)) startPlay(s, rng);
        return;
      }
      case 'forcar':
        if (s.phase !== 'write') return 'O jogo já começou.';
        if (s.mine.filter(Boolean).length < 2) return 'Pelo menos 2 pessoas precisam escrever.';
        log(s, `${nm} começou com os papéis que já estavam no pote.`); startPlay(s, rng); return;
      case 'go':
        if (s.phase !== 'play') return 'O jogo não está em andamento.';
        if (seat !== s.giver) return 'Não é a sua vez de dar dicas.';
        if (s.active) return 'Sua vez já começou.';
        s.active = true; s.end = now + (s.carry || s.opts.secs * 1000); s.carry = 0; s.turn = []; draw(s);
        log(s, `${nm} começou a dar dicas para o Time ${s.team + 1}.`); return;
      case 'ok':
        if (s.phase !== 'play' || seat !== s.giver || !s.active || s.cur == null) return 'Nada para marcar agora.';
        s.score[s.team]++; s.turn.push({ w: s.words[s.cur].w, ok: 1 }); s.cur = null;
        if (s.bowl.length) draw(s); else roundOver(s, rng, now);
        return;
      case 'pass': {
        if (s.phase !== 'play' || seat !== s.giver || !s.active || s.cur == null) return 'Nada para pular agora.';
        if (s.opts.pass === 'nao') return 'Nesta mesa não pode pular.';
        if (!s.bowl.length) return 'É o último papel do pote: não dá para pular.';
        const w = s.cur; s.cur = null; draw(s); putBack(s, w, rng);
        if (s.opts.pass === 'menos1') s.score[s.team]--;
        return;
      }
      case 'skip':
        if (s.phase !== 'play' || s.active) return 'Só dá para pular a vez antes de ela começar.';
        log(s, `${s.names[s.giver]} passou a vez.`); s.ptr[s.team]++; s.giver = giverOf(s, s.team); return;
      case 'denovo':
        if (s.phase !== 'end') return 'O jogo ainda não acabou.';
        s.log = []; startPlay(s, rng); return;
      case 'novo':
        s.phase = 'write'; s.mine = s.names.map(() => null); s.gen++; s.score = Array(s.opts.nt).fill(0); s.words = []; s.bowl = []; s.cur = null; s.active = false; s.log = [];
        log(s, 'Novo jogo: escrevam os papéis.'); return;
    }
    return 'Ação desconhecida.';
  }

  function tick(s, now, rng) {
    if (s.phase === 'play' && s.active && now >= s.end) {
      const k = s.turn.filter(t => t.ok).length;
      log(s, `Acabou o tempo de ${s.names[s.giver]}: ${k} acerto${k === 1 ? '' : 's'}.`);
      endTurn(s, rng); return true;
    }
    return false;
  }

  function view(s, seat, now = Date.now()) {
    const me = seat >= 0 && seat < s.n, my = me ? teamOf(s, seat) : -1, nt = s.opts.nt;
    const v = {
      noHand: 1, zones: [], buttons: [], cardButtons: [], extra: [], log: s.log.slice(-6),
      score: Array.from({ length: nt }, (_, t) => ({ label: `Time ${t + 1}${t === my ? ' (seu)' : ''}`, v: s.score[t] || 0, sub: members(s, t).map(i => s.names[i]).join(', ') })),
      seats: s.names.map((nm, i) => ({ name: nm, team: teamOf(s, i), tag: s.phase === 'write' ? (s.mine[i] ? 'escreveu' : 'escrevendo…') : (s.phase === 'play' && i === s.giver ? 'dá as dicas' : ''), turn: s.phase === 'play' && i === s.giver }))
    };
    if (s.phase === 'write') {
      const done = s.mine.filter(Boolean).length;
      v.stats = [`${done} de ${s.n} já escreveram`, `${s.opts.per} papéis por pessoa`];
      if (me && !s.mine[seat]) {
        v.status = 'Escreva seus papéis';
        v.form = { id: `w-${s.gen}-${seat}`, title: `${s.names[seat]}, escreva ${s.opts.per} papéis`, note: 'Pessoas, personagens, filmes, objetos… Ninguém vê o que você escreve.', fields: Array.from({ length: s.opts.per }, (_, i) => ({ ph: `Papel ${i + 1}`, max: 40 })), submit: { label: 'Colocar no pote', a: { t: 'words' } } };
      } else {
        v.status = 'Aguardando os outros escreverem';
        v.zones.push({ label: 'Faltam escrever', text: s.names.filter((_, i) => !s.mine[i]).join(', ') || 'ninguém', wide: 1 });
      }
      if (done >= 2 && done < s.n && me) v.buttons.push({ label: 'Começar com os papéis já escritos', a: { t: 'forcar' }, g: 1, confirm: 1 });
      return v;
    }
    if (s.phase === 'end') {
      const best = Math.max(...s.score), win = s.score.map((x, t) => x === best ? t : -1).filter(t => t >= 0);
      v.banner = { hot: 1, text: win.length > 1 ? `Empate: ${win.map(t => 'Time ' + (t + 1)).join(' e ')}, com ${best} acertos.` : (win[0] === my ? `Seu time venceu com ${best} acertos!` : `Time ${win[0] + 1} venceu com ${best} acertos!`) };
      v.stats = [`${s.words.length} papéis`, `${s.rlist.length} rodadas`];
      if (me) v.buttons.push({ label: 'Jogar de novo com os mesmos papéis', a: { t: 'denovo' } }, { label: 'Novo jogo (escrever de novo)', a: { t: 'novo' }, g: 1, confirm: 1 });
      return v;
    }
    const r = s.rlist[s.round], giver = s.names[s.giver];
    v.stats = [`Rodada ${s.round + 1} de ${s.rlist.length}: ${RND[r].nome}`, `${inBowl(s)} papéis no pote`];
    v.banner = { text: `${RND[r].nome}: ${RND[r].dica}` };
    if (me && seat === s.giver && s.active && s.cur != null) {
      v.zones.push({ label: 'Sua palavra', big: s.words[s.cur].w, wide: 1 });
      v.status = 'Faça seu time adivinhar!';
      v.buttons.push({ label: 'Acertou!', a: { t: 'ok' } });
      if (s.opts.pass !== 'nao') v.buttons.push({ label: s.opts.pass === 'menos1' ? 'Pular (−1 ponto)' : 'Pular', a: { t: 'pass' }, g: 1 });
    } else {
      v.zones.push({ label: 'Vez do Time ' + (s.team + 1), text: `${giver} ${s.active ? 'está dando as dicas' : 'vai dar as dicas'}${me && seat !== s.giver ? (my === s.team ? ' — adivinhe!' : ' — fiscalize.') : ''}`, wide: 1 });
      if (me && seat === s.giver) { v.status = 'Sua vez de dar dicas'; v.buttons.push({ label: s.carry ? `Começar minha vez (${Math.ceil(s.carry / 1000)} s que sobraram)` : 'Começar minha vez', a: { t: 'go' } }); }
      else v.status = s.active ? `${giver} está dando dicas` : `Aguardando ${giver} começar`;
      if (me && !s.active && seat !== s.giver) v.buttons.push({ label: `Pular a vez de ${giver}`, a: { t: 'skip' }, g: 1, confirm: 1 });
    }
    if (s.lastTurn && !s.active) v.zones.push({ label: `Última vez: ${s.names[s.lastTurn.giver]} (Time ${s.lastTurn.team + 1})`, text: s.lastTurn.ok.length ? `Acertaram ${s.lastTurn.ok.length}: ${s.lastTurn.ok.join(' · ')}` : 'Nenhum acerto.', wide: 1 });
    if (s.active) v.timer = { ms: Math.max(0, s.end - now) };
    return v;
  }

  MC.register({
    id: 'papelitos', name: 'Papelitos', min: 4, max: 20, hotseat: 1,
    teamsOf: o => +o.nt || 2,
    blurb: 'Mímica em times: cada um escreve papéis e o pote passa por 3 rodadas.',
    rules: 'Cada jogador escreve papéis secretos (pessoas, personagens, filmes, objetos). Times alternados pela ordem da lista. Na sua vez, quem dá as dicas vê um papel por vez no celular e o próprio time tenta adivinhar antes do tempo acabar: cada acerto vale 1 ponto. Quando o pote esvazia, a rodada acaba e todos os papéis voltam para a rodada seguinte, com uma regra mais difícil: 1) descrição livre, 2) uma palavra só, 3) mímica. Vence o time com mais acertos somando as rodadas.',
    options: [
      { k: 'nt', label: 'Times', type: 'number', def: 2, min: 2, max: 4 },
      { k: 'per', label: 'Papéis por pessoa', type: 'number', def: 3, min: 1, max: 10 },
      { k: 'secs', label: 'Segundos por vez', type: 'number', def: 60, min: 15, max: 180 },
      { k: 'ordem', label: 'Ordem das rodadas', type: 'select', def: 'normal', choices: [['normal', 'Descrição → uma palavra → mímica'], ['inversa', 'Mímica → uma palavra → descrição']] },
      { k: 'r_descrever', label: 'Rodada de descrição livre', type: 'bool', def: true },
      { k: 'r_umapalavra', label: 'Rodada de uma palavra', type: 'bool', def: true },
      { k: 'r_mimica', label: 'Rodada de mímica', type: 'bool', def: true },
      { k: 'pass', label: 'Pular papel', type: 'select', def: 'livre', choices: [['livre', 'Pode pular (volta pro pote)'], ['menos1', 'Pode pular, mas perde 1 ponto'], ['nao', 'Não pode pular']] },
      { k: 'carry', label: 'Se o pote esvaziar no meio da vez, continua na rodada seguinte com o tempo que sobrou', type: 'bool', def: true }
    ],
    setup(names, opts, rng) {
      const nt = opts.nt;
      if (names.length < nt * 2) throw new Error(`Para ${nt} times precisa de pelo menos ${nt * 2} jogadores.`);
      const rlist = (ORD[opts.ordem] || ORD.normal).filter(r => opts['r_' + r] !== false);
      if (!rlist.length) throw new Error('Escolha pelo menos uma rodada.');
      const s = { n: names.length, names, opts, rlist, phase: 'write', gen: 0, mine: names.map(() => null), words: [], bowl: [], cur: null, round: 0,
        team: 0, ptr: Array(nt).fill(0), giver: 0, active: false, end: 0, carry: 0, turn: [], lastTurn: null, score: Array(nt).fill(0), log: [] };
      s.giver = giverOf(s, 0);
      log(s, 'Escrevam os papéis.');
      return s;
    },
    act, view, tick,
    // quem segura o celular quando todos jogam num aparelho só
    active(s) { if (s.phase === 'write') { const i = s.mine.findIndex(x => !x); return i < 0 ? 0 : i; } return s.phase === 'play' ? s.giver : 0; }
  });
})();
