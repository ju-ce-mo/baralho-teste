/* Mesa de Cartas — núcleo: cartas, sorteio e registro de jogos */
(function (G) {
  const SU = ['♠', '♥', '♦', '♣']; // espadas, copas, ouros, paus
  const SU_NOME = ['espadas', 'copas', 'ouros', 'paus'];
  const RK = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  // id de carta: baralho*54 + naipe*13 + valor (A=0 … K=12); 52 e 53 são coringas
  const C = {
    SU, SU_NOME, RK,
    isJoker: id => id % 54 >= 52,
    rank: id => { const k = id % 54; return k >= 52 ? -1 : k % 13; },
    suit: id => { const k = id % 54; return k >= 52 ? -1 : (k / 13) | 0; },
    txt: id => { const k = id % 54; return k >= 52 ? 'Coringa' : RK[k % 13] + SU[(k / 13) | 0]; },
    red: id => { const s = C.suit(id); return s === 1 || s === 2; },
    // monta um baralho: {decks, jokers, drop:[valores removidos]}
    deck(o = {}) {
      const d = [], decks = o.decks || 1, drop = o.drop || [];
      for (let k = 0; k < decks; k++) {
        for (let i = 0; i < 52; i++) if (!drop.includes(i % 13)) d.push(k * 54 + i);
        if (o.jokers) d.push(k * 54 + 52, k * 54 + 53);
      }
      return d;
    }
  };
  // presets de remoção de cartas usados por vários jogos
  C.DROPS = { full: [], sem8a10: [7, 8, 9], sem2a6: [1, 2, 3, 4, 5] };

  function sfc32(a, b, c, d) {
    return function () {
      a |= 0; b |= 0; c |= 0; d |= 0;
      const t = (((a + b) | 0) + d) | 0; d = (d + 1) | 0;
      a = b ^ (b >>> 9); b = (c + (c << 3)) | 0; c = (c << 21) | (c >>> 11); c = (c + t) | 0;
      return (t >>> 0) / 4294967296;
    };
  }
  // gerador determinístico a partir de um texto (mesmo texto => mesma sequência em qualquer celular)
  function seeded(str) {
    let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
    for (let i = 0, k; i < str.length; i++) {
      k = str.charCodeAt(i);
      h1 = h2 ^ Math.imul(h1 ^ k, 597399067); h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
      h3 = h4 ^ Math.imul(h3 ^ k, 951274213); h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
    }
    h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067); h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
    h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213); h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
    h1 ^= h2 ^ h3 ^ h4; h2 ^= h1; h3 ^= h1; h4 ^= h1;
    const r = sfc32(h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0);
    for (let i = 0; i < 15; i++) r();
    return r;
  }
  // gerador criptográfico (usado pelo "computador" no modo online)
  function cryptoRng() {
    const a = new Uint32Array(1);
    return () => { G.crypto.getRandomValues(a); return a[0] / 4294967296; };
  }
  function shuffle(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  }
  G.MC = { C, seeded, cryptoRng, shuffle, GAMES: {}, ORDER: [] };
  G.MC.register = g => { G.MC.GAMES[g.id] = g; G.MC.ORDER.push(g.id); };
})(globalThis);
