(() => {
  'use strict';

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:40;';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;

  const TAU = Math.PI * 2;
  const DAY = 300000;
  const TYPES = ['벚꽃', '클로버', '눈꽃', '낙엽'];
  const SEASONS = {
    '벚꽃': '#eaa9b9', '클로버': '#80ad7d', '눈꽃': '#d7eaf2', '낙엽': '#c98954'
  };
  const ANIMALS = [
    { id: '꼬마', kind: 'cat', body: '#f4f0e8', dark: '#777b7d', small: true },
    { id: '아기 젖소', kind: 'cow', body: '#f4ead5', dark: '#795b4d', small: true, friendly: true },
    { id: '강아지', kind: 'dog', body: '#c99462', dark: '#79563e', small: true, friendly: true },
    { id: '토끼', kind: 'rabbit', body: '#eee8e2', dark: '#c7b8b1', small: true, friendly: true },
    { id: '여우', kind: 'fox', body: '#d8844e', dark: '#f4eee4', small: true, friendly: true },
    { id: '호랑이', kind: 'tiger', body: '#e69748', dark: '#473b35', predator: true },
    { id: '너구리', kind: 'raccoon', body: '#85847c', dark: '#464643', small: true, friendly: true },
    { id: '양', kind: 'sheep', body: '#eee9dc', dark: '#b7b5a9', small: true, friendly: true },
    { id: '악어', kind: 'crocodile', body: '#739b69', dark: '#476c4c', predator: true },
    { id: '사자', kind: 'lion', body: '#dba957', dark: '#b97836', predator: true },
    { id: '기린', kind: 'giraffe', body: '#e6b758', dark: '#976b3d', friendly: true },
    { id: '퓨마', kind: 'puma', body: '#a87a59', dark: '#644c3e', predator: true },
    { id: '치타', kind: 'cheetah', body: '#dcb071', dark: '#493d32', predator: true },
    { id: '코끼리', kind: 'elephant', body: '#9aa9aa', dark: '#6e8285', friendly: true },
    { id: '얼룩말', kind: 'zebra', body: '#eee9de', dark: '#42494a', friendly: true },
    { id: '수달', kind: 'otter', body: '#9b7257', dark: '#674a3d', small: true, friendly: true },
    { id: '알파카', kind: 'alpaca', body: '#f0e2bd', dark: '#c5a977', friendly: true }
  ];
  const BIRDS = [
    { id: '참새', scale: .31, body: '#a88461', wing: '#82684f', breast: '#d5b993' },
    { id: '제비', scale: .33, body: '#263c4d', wing: '#203342', breast: '#b84d4b', throat: '#b84d4b', swallow: true },
    { id: '까치', scale: .36, body: '#202e32', wing: '#253c3d', breast: '#f3f0e7', magpie: true },
    { id: '독수리', scale: .47, body: '#765b48', wing: '#664e40', breast: '#f2eee3', eagle: true },
    { id: '매', scale: .40, body: '#778c98', wing: '#5a7180', breast: '#dedbd1', falcon: true },
    { id: '수리부엉이', scale: .43, body: '#947653', wing: '#705839', breast: '#e4d5b7', owl: true, orange: true },
    { id: '올빼미', scale: .40, body: '#b49b72', wing: '#8b7657', breast: '#e8dfcc', owl: true }
  ];
  const smallAnimalNames = new Set(ANIMALS.filter(animal => animal.small).map(animal => animal.id));
  const predatorNames = new Set(ANIMALS.filter(animal => animal.predator).map(animal => animal.id));
  const ACCESSORIES = ['flower', 'leaf', 'maple', 'scarf'];
  const bubbles = [
    ['꼬마', '정선님, 저 여기 있어요~'], ['꼬마', '정선님 주문장 확인 중!'],
    ['아기 젖소', '아니~'], ['아기 젖소', '여기좀 봐봐요~~'], ['아기 젖소', '소현님, 저 왔어요!'],
    ['강아지', '산책하는 기분이에요'], ['토끼', '총총, 살펴볼게요'], ['여우', '오늘도 반가워요'],
    ['양', '포근하게 지나가요'], ['기린', '위에서 주문장 볼래요'], ['코끼리', '조심조심 지나갈게요'],
    ['알파카', '머리 모양 어때요?'], ['수달', '물결처럼 살금살금']
  ];

  let width = 0, height = 0, ratio = 1, frame = 0, lastTime = 0, logicalNow = 0, lastMouse = null;
  let mutedUntil = 0, returningAt = 0, isMuted = false, mouseGraceUntil = 0, wakeTimer = 0, loopRunning = false, lastDateActivationAt = -Infinity;
  let animalQueue = [], birdQueue = [], nextAnimalAt = 0, nextBirdAt = 0;
  let lastAnimalType = '', lastBirdType = '';
  let bursts = [], bubblesOnStage = [], animals = [], birds = [], mouseTraces = [], droppedClovers = [];
  let particles = [];

  const rand = (min, max) => min + Math.random() * (max - min);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  function dateBadgeFromTarget(target) {
    if (!(target instanceof Element)) return null;
    const badge = target.closest('.date-pill#today');
    if (!badge || !/^\d{4}\.\d{1,2}\.\d{1,2}(?:\s+[가-힣]{1,3})?$/.test((badge.textContent || '').trim())) return null;
    return badge;
  }
  const shuffle = list => {
    const result = list.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  };
  const freshQueue = (list, last) => {
    const next = shuffle(list);
    const firstId = value => typeof value === 'string' ? value : value.id;
    if (next.length > 1 && firstId(next[0]) === last) [next[0], next[1]] = [next[1], next[0]];
    return next;
  };
  const takeAnimal = () => {
    if (!animalQueue.length) animalQueue = freshQueue(ANIMALS, lastAnimalType);
    const next = animalQueue.shift();
    lastAnimalType = next.id;
    return next;
  };
  const takeBird = () => {
    if (!birdQueue.length) birdQueue = freshQueue(BIRDS, lastBirdType);
    const next = birdQueue.shift();
    lastBirdType = next.id;
    return next;
  };

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    width = Math.max(1, bounds.width);
    height = Math.max(1, bounds.height);
    ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (!particles.length) makeParticles();
  }

  function makeParticles() {
    particles = [];
    const groupSizes = shuffle([6, 6, 6, 6, 6, 6, 7, 7, 7, 7]);
    let group = 0;
    for (const count of groupSizes) {
      const clusterX = rand(-20, width + 20);
      const clusterY = rand(-height, height);
      for (let i = 0; i < count; i++) {
        const kind = TYPES[Math.floor(Math.random() * TYPES.length)];
        particles.push({ x: clusterX + rand(-45, 45), y: clusterY + rand(-45, 45),
          baseX: clusterX + rand(-30, 30), size: rand(2.7, 5.4), kind, color: SEASONS[kind],
          speed: rand(.012, .032), sway: rand(5, 23), phase: rand(0, TAU), turn: rand(-.5, .5), group });
      }
      group++;
    }
  }

  function roundedBox(x, y, w, h, radius) {
    const r = Math.min(radius, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawPetal(size) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-size * .3, -size * .55, -size * .7, -size * .9, 0, -size);
    ctx.bezierCurveTo(size * .7, -size * .9, size * .3, -size * .55, 0, 0);
    ctx.fill();
  }

  function drawClover(size) {
    for (let i = 0; i < 3; i++) {
      ctx.save(); ctx.rotate(i * TAU / 3);
      ctx.beginPath(); ctx.ellipse(0, -size * .48, size * .27, size * .42, 0, 0, TAU); ctx.fill(); ctx.restore();
    }
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(size * .15, size * .75); ctx.strokeStyle = '#668f67'; ctx.lineWidth = .65; ctx.stroke();
  }

  function drawSnowflake(size) {
    ctx.strokeStyle = 'rgba(176,210,224,.95)'; ctx.lineWidth = .75; ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      ctx.save(); ctx.rotate(i * Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -size);
      ctx.moveTo(0, -size * .58); ctx.lineTo(-size * .22, -size * .82); ctx.moveTo(0, -size * .58); ctx.lineTo(size * .22, -size * .82); ctx.stroke(); ctx.restore();
    }
  }

  function drawLeaf(size) {
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-size * .1, -size * .8, size * .58, -size);
    ctx.quadraticCurveTo(size * 1.06, -size * .42, 0, 0); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(size * .53, -size * .77); ctx.strokeStyle = 'rgba(112,77,50,.5)'; ctx.lineWidth = .55; ctx.stroke();
  }

  function drawParticle(p, time) {
    const sway = Math.sin(time * .00045 + p.phase) * p.sway;
    ctx.save(); ctx.translate(p.x + sway, p.y); ctx.rotate(p.turn + Math.sin(time * .0006 + p.phase) * .55);
    ctx.fillStyle = p.color;
    if (p.kind === '벚꽃') drawPetal(p.size);
    else if (p.kind === '클로버') drawClover(p.size);
    else if (p.kind === '눈꽃') drawSnowflake(p.size);
    else drawLeaf(p.size);
    ctx.restore();
  }

  function giraffeNeckFactor(animal, time) {
    if (animal.info.kind !== 'giraffe' || animal.action !== 'peek') return 1;
    const age = time - animal.stretchAt;
    if (age < 650) return 1 + 1.35 * clamp(age / 650, 0, 1);
    if (age < 1300) return 2.35;
    return 2.35 - 1.35 * clamp((age - 1300) / 800, 0, 1);
  }

  function drawAnimal(animal, time) {
    const info = animal.info, kind = info.kind, step = Math.sin(time * .006 + animal.phase);
    const body = info.body, dark = info.dark, face = '#302e2b';
    const neckFactor = giraffeNeckFactor(animal, time);
    const giraffeTop = -48 - (neckFactor - 1) * 42;
    const giraffeNeckHeight = 34 + (neckFactor - 1) * 42;
    ctx.save(); ctx.translate(animal.x, animal.y + Math.sin(time * .003 + animal.phase) * .55);
    ctx.scale(animal.direction * animal.scale, animal.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const ellipse = (x, y, rx, ry, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fill(); };
    const line = (x1, y1, x2, y2, color, thick) => { ctx.strokeStyle = color; ctx.lineWidth = thick; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };

    // Long tails and ears sit behind the body.
    ctx.strokeStyle = dark; ctx.lineWidth = kind === 'crocodile' ? 8 : 5; ctx.beginPath(); ctx.moveTo(-22, -20);
    if (kind === 'lion') { ctx.quadraticCurveTo(-36, -31, -41, -17); ellipse(-42, -15, 4, 5, '#40372e'); }
    else if (kind === 'cow') { ctx.quadraticCurveTo(-33, -38, -31, -48); ellipse(-31, -48, 2.2, 3.5, '#493b35'); }
    else if (kind === 'crocodile') { ctx.quadraticCurveTo(-44, -22, -53, -12); ctx.lineTo(-63, -5); ctx.stroke(); }
    else if (kind === 'otter') { ctx.lineWidth = 7; ctx.quadraticCurveTo(-40, -11, -45, -3); ctx.stroke(); }
    else if (kind === 'zebra' || kind === 'horse') { ctx.quadraticCurveTo(-34, -35, -37, -43); ctx.stroke(); }
    else { ctx.quadraticCurveTo(-34, -30 + step * 2, -42, -23 + step * 4); ctx.stroke(); }

    // Legs use slow, small arcs instead of a bounce.
    const legs = kind === 'crocodile' ? [-27, -10, 18, 37] : [-15, 5, 20];
    legs.forEach((x, i) => {
      const swing = step * (i % 2 ? -4.2 : 4.2);
      ctx.strokeStyle = dark; ctx.lineWidth = kind === 'elephant' ? 8 : kind === 'giraffe' ? 4 : 5;
      ctx.beginPath(); ctx.moveTo(x, -15); ctx.lineTo(x + swing, -3); ctx.lineTo(x + swing + 1, 0); ctx.stroke();
      if (kind === 'zebra' || kind === 'tiger') line(x - 2, -10, x + 2, -8, body, 1.2);
    });
    if (kind === 'cat' && animal.action === 'tap') {
      ctx.strokeStyle = body; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(16, -19); ctx.quadraticCurveTo(24, -22, 27, -28); ctx.stroke();
      ellipse(27, -28, 3, 2, body);
    }

    if (kind === 'giraffe') {
      roundedBox(9, giraffeTop, 12, giraffeNeckHeight, 5); ctx.fillStyle = body; ctx.fill();
      ellipse(15, giraffeTop + Math.sin(time * .002 + animal.phase) * 1.5, 8, 7, body);
      line(10, giraffeTop - 2, 8, giraffeTop - 8, dark, 1.6); line(18, giraffeTop - 3, 20, giraffeTop - 9, dark, 1.6); ellipse(8, giraffeTop - 9, 1.8, 2.4, dark); ellipse(20, giraffeTop - 10, 1.8, 2.4, dark);
      for (let i = 0; i < 6; i++) ellipse(12 + (i % 2) * 5, -18 - i * (giraffeNeckHeight - 7) / 6, 2.2, 2.7, dark);
      ellipse(0, -17, 23, 12, body);
    } else if (kind === 'elephant') {
      ellipse(8, -30, 20, 19, body); ellipse(12, -28, 11, 12, dark); ellipse(14, -29, 7, 9, '#b7c1c0');
      ellipse(18, -33, 12, 12, body); ctx.strokeStyle = '#87999a'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(25, -25); ctx.quadraticCurveTo(34, -12, 27 + Math.sin(time * .004) * 4, -5); ctx.stroke();
      ctx.strokeStyle = '#b3c0be'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(7, -30, 18, -.9, .2); ctx.stroke(); ellipse(-2, -16, 22, 12, body);
    } else if (kind === 'crocodile') {
      ellipse(-4, -17, 33, 11, body); roundedBox(14, -24, 38, 12, 6); ctx.fillStyle = body; ctx.fill();
      ctx.beginPath(); ctx.moveTo(20, -24); ctx.lineTo(50, -22); ctx.lineTo(56, -18); ctx.lineTo(20, -15); ctx.closePath(); ctx.fillStyle = '#89aa78'; ctx.fill();
      for (let i = 0; i < 8; i++) { ctx.beginPath(); ctx.moveTo(24 + i * 3, -24); ctx.lineTo(26 + i * 3, -28); ctx.lineTo(28 + i * 3, -24); ctx.fillStyle = '#d8d3b2'; ctx.fill(); }
      for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.moveTo(-22 + i * 6, -25); ctx.lineTo(-18 + i * 6, -31); ctx.lineTo(-14 + i * 6, -25); ctx.fillStyle = dark; ctx.fill(); }
    } else {
      ellipse(-2, -18, kind === 'zebra' ? 25 : 22, 13, body);
      if (kind === 'lion') { ellipse(12, -29, 20, 20, dark); ellipse(13, -29, 13, 13, body); }
      if (kind === 'sheep' || kind === 'alpaca') {
        for (let i = 0; i < 8; i++) { const a = i * TAU / 8; ellipse(-2 + Math.cos(a) * 18, -20 + Math.sin(a) * 11, 7, 7, body); }
        ellipse(-2, -19, 17, 11, body);
      }
      if (kind === 'cow') { ellipse(-8, -25, 8, 6, dark); ellipse(5, -14, 6, 4, dark); }
      if (kind === 'tiger') {
        for (let i = 0; i < 6; i++) { const x = -18 + i * 7; ctx.beginPath(); ctx.moveTo(x, -29); ctx.lineTo(x + 4, -21); ctx.lineTo(x + 1, -16); ctx.strokeStyle = dark; ctx.lineWidth = 2.2; ctx.stroke(); }
      }
      if (kind === 'zebra') for (let i = 0; i < 7; i++) { const x = -23 + i * 7; ctx.beginPath(); ctx.moveTo(x, -28); ctx.lineTo(x + 5, -17); ctx.strokeStyle = dark; ctx.lineWidth = 2.4; ctx.stroke(); }
      if (kind === 'cheetah') for (let i = 0; i < 12; i++) ellipse(-18 + (i % 6) * 7, -25 + Math.floor(i / 6) * 8, 1.3, 1.4, dark);
      if (kind === 'raccoon') { ctx.save(); ctx.translate(11, -29); ctx.rotate(-.25); roundedBox(-10, -2, 22, 8, 4); ctx.fillStyle = dark; ctx.fill(); ctx.restore(); }
      if (kind === 'otter') ellipse(-2, -15, 16, 8, '#c5a58a');
      if (kind === 'dog') { ellipse(13, -35, 6, 10, dark); }
      if (kind === 'rabbit') { ctx.save(); ctx.translate(9, -41); ctx.rotate(-.13); roundedBox(-3, -15, 6, 19, 3); ctx.fillStyle = body; ctx.fill(); roundedBox(5, -14, 6, 18, 3); ctx.fill(); ctx.restore(); }
      if (kind === 'fox') { ctx.beginPath(); ctx.moveTo(7, -29); ctx.lineTo(20, -25); ctx.lineTo(8, -19); ctx.fillStyle = '#f1e9dd'; ctx.fill(); }
    }

    // Head and species-specific face.
    if (kind !== 'crocodile' && kind !== 'giraffe' && kind !== 'elephant') ellipse(17, -31, kind === 'lion' ? 12 : 11, 10, kind === 'lion' ? body : body);
    if (kind === 'alpaca') {
      for (let i = 0; i < 9; i++) ellipse(10 + (i % 3) * 6, -41 - Math.floor(i / 3) * 3, 5, 5, body);
    }
    if (kind === 'cow') { ellipse(9, -39, 4, 4, '#e5c8af'); ellipse(25, -39, 4, 4, '#e5c8af'); ellipse(22, -28, 6, 4, '#e6a2a0'); line(8, -39, 6, -44, dark, 2); line(24, -39, 27, -44, dark, 2); }
    if (kind === 'cat') { ctx.beginPath(); ctx.moveTo(9, -36); ctx.lineTo(10, -48); ctx.lineTo(18, -39); ctx.fillStyle = body; ctx.fill(); ctx.beginPath(); ctx.moveTo(19, -39); ctx.lineTo(27, -48); ctx.lineTo(27, -34); ctx.fill(); ctx.fillStyle = body; ctx.fill(); line(10, -46, 16, -40, dark, 2); line(22, -40, 26, -46, dark, 2); }
    if (kind === 'dog') { ellipse(9, -37, 4, 8, dark); }
    if (kind === 'rabbit') { ellipse(11, -44, 3.5, 10, '#d99fa2'); ellipse(23, -44, 3.5, 10, '#d99fa2'); }
    if (kind === 'fox') { ctx.beginPath(); ctx.moveTo(7, -38); ctx.lineTo(11, -50); ctx.lineTo(17, -39); ctx.moveTo(19, -39); ctx.lineTo(25, -50); ctx.lineTo(28, -37); ctx.fillStyle = body; ctx.fill(); }
    if (kind === 'tiger') { for (let i = 0; i < 3; i++) line(9 + i * 8, -39, 12 + i * 7, -33, dark, 2); }
    if (kind === 'lion') { ellipse(14, -30, 7, 6, '#f2d8aa'); }
    if (kind === 'sheep') { for (let i = 0; i < 5; i++) ellipse(9 + i * 4, -38 - (i % 2) * 4, 5, 5, body); }
    if (kind === 'alpaca') { ellipse(18, -40, 10, 8, body); for (let i = 0; i < 5; i++) ellipse(10 + i * 4, -46, 4, 4, '#e9d8b6'); }
    if (kind === 'zebra') { line(10, -39, 13, -24, dark, 2); line(18, -40, 20, -25, dark, 2); }
    if (kind === 'cheetah') { ellipse(13, -35, 2, 6, dark); ellipse(21, -35, 2, 6, dark); }
    if (kind === 'elephant') { ellipse(11, -33, 2.6, 2.6, '#252e2e'); ellipse(24, -33, 2.6, 2.6, '#252e2e'); }
    if (kind === 'giraffe') { ellipse(17, giraffeTop - 1, 1.7, 1.7, '#2d3028'); ellipse(21, giraffeTop - 1, 1.7, 1.7, '#2d3028'); }
    if (kind === 'crocodile') { ellipse(20, -24, 2, 2, '#252e2b'); }
    if (kind === 'otter') { ellipse(21, -30, 3, 2, '#342a25'); }
    if (kind === 'raccoon') { ellipse(12, -33, 2, 2, '#262726'); ellipse(22, -33, 2, 2, '#262726'); }
    if (!['crocodile', 'giraffe', 'elephant'].includes(kind)) {
      if (kind !== 'cat' && kind !== 'rabbit' && kind !== 'fox') { ellipse(13, -33, 1.7, 1.7, face); ellipse(21, -33, 1.7, 1.7, face); }
      if (!['dog', 'cat', 'rabbit', 'fox', 'lion', 'cow'].includes(kind)) ellipse(18, -27, 2, 1.5, '#413a33');
    } else if (kind === 'crocodile') { line(25, -18, 30, -17, '#3e5c45', 1); }
    if (kind === 'cat' || kind === 'rabbit' || kind === 'fox') {
      ellipse(13, -32, 2, 1.8, face); ellipse(21, -32, 2, 1.8, face);
      if (kind === 'cat') { for (let i = 0; i < 3; i++) line(8, -29 + i * 2, 2, -28 + i * 3, '#8f8a80', .7); }
      if (kind === 'fox') { ctx.beginPath(); ctx.moveTo(12, -25); ctx.quadraticCurveTo(18, -21, 24, -26); ctx.strokeStyle = '#74503f'; ctx.lineWidth = 1; ctx.stroke(); }
    }
    if (kind === 'cow') { ellipse(16, -28, 1.5, 1, '#895b5b'); ellipse(21, -28, 1.5, 1, '#895b5b'); }
    if (kind === 'dog' || kind === 'sheep' || kind === 'alpaca' || kind === 'otter' || kind === 'lion') {
      ctx.beginPath(); ctx.moveTo(14, -27); ctx.quadraticCurveTo(18, -24, 22, -27); ctx.strokeStyle = '#654a3c'; ctx.lineWidth = .9; ctx.stroke();
    }
    if (kind === 'cheetah') { line(13, -33, 11, -27, '#594439', 1.3); line(22, -33, 24, -27, '#594439', 1.3); }
    if (kind === 'elephant') { ctx.beginPath(); ctx.moveTo(15, -25); ctx.quadraticCurveTo(18, -22, 21, -25); ctx.strokeStyle = '#4b5f60'; ctx.lineWidth = 1; ctx.stroke(); }
    if (kind === 'crocodile') { ctx.beginPath(); ctx.moveTo(28, -17); ctx.quadraticCurveTo(36, -14, 47, -18); ctx.strokeStyle = '#456345'; ctx.lineWidth = 1.1; ctx.stroke(); }

    // Cow's coral ribbon and bell; the tiny tail and cheek accents make her distinct.
    if (kind === 'cow') {
      ctx.beginPath(); ctx.moveTo(15, -23); ctx.quadraticCurveTo(18, -20, 22, -23); ctx.strokeStyle = '#9b625d'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#ef8d91'; ctx.beginPath(); ctx.moveTo(6, -40); ctx.lineTo(2, -45); ctx.lineTo(11, -44); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(12, -42); ctx.lineTo(18, -46); ctx.lineTo(17, -39); ctx.closePath(); ctx.fill(); ellipse(12, -42, 2, 2, '#d96f7a');
      ellipse(0, -2, 3, 3, '#e7bd54'); line(0, -15, 0, -3, '#8a7444', 1);
    }
    if (kind === 'dog' && animal.action === 'pee') {
      ctx.strokeStyle = 'rgba(226,194,116,.8)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(-12, -4); ctx.quadraticCurveTo(-15, 3, -13, 4); ctx.stroke();
    }
    if (kind === 'elephant' && animal.action === 'spray') {
      ctx.strokeStyle = 'rgba(104,191,226,.8)'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(27, -5); ctx.quadraticCurveTo(35, -2, 41, -9); ctx.stroke();
      for (let i = 0; i < 4; i++) ellipse(37 + i * 2, -10 - (i % 2) * 4, 1, 1, '#7bc5e2');
    }
    if (kind === 'alpaca' && animal.action === 'spit') {
      for (let i = 0; i < 3; i++) ellipse(29 + i * 6, -27 + i * 2, 1.5, 1.5, '#a9bd83');
    }
    if (animal.accessory) drawAccessory(animal, ellipse, line, giraffeTop);
    ctx.restore();
  }

  function drawAccessory(animal, ellipse, line, giraffeTop) {
    const kind = animal.info.kind;
    const headX = kind === 'crocodile' ? 30 : kind === 'giraffe' ? 15 : kind === 'elephant' ? 18 : 18;
    const headY = kind === 'giraffe' ? giraffeTop - 7 : kind === 'elephant' ? -43 : -43;
    if (animal.accessory === 'scarf') {
      ctx.fillStyle = '#cf9b83'; roundedBox(-9, -22, 21, 5, 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(9, -20); ctx.lineTo(12, -12); ctx.lineTo(8, -14); ctx.closePath(); ctx.fill();
      return;
    }
    if (animal.accessory === 'leaf') {
      ctx.save(); ctx.translate(headX, headY); ctx.rotate(-.45); ctx.fillStyle = '#7eaa75';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-8, -12, 3, -16); ctx.quadraticCurveTo(9, -7, 0, 0); ctx.fill();
      ctx.strokeStyle = '#5d8757'; ctx.lineWidth = .8; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(2, -12); ctx.stroke(); ctx.restore();
      return;
    }
    if (animal.accessory === 'maple') {
      ctx.save(); ctx.translate(headX, headY); ctx.rotate(.25); ctx.fillStyle = '#c77d4d'; ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(-4, -5); ctx.lineTo(-8, -4); ctx.lineTo(-6, -9); ctx.lineTo(-9, -12); ctx.lineTo(-3, -12); ctx.lineTo(0, -17); ctx.lineTo(3, -12); ctx.lineTo(9, -12); ctx.lineTo(6, -8); ctx.lineTo(8, -4); ctx.lineTo(3, -5); ctx.closePath(); ctx.fill(); ctx.restore();
      return;
    }
    ctx.save(); ctx.translate(headX, headY); ctx.fillStyle = '#efb3bc';
    for (let i = 0; i < 5; i++) { ctx.save(); ctx.rotate(i * TAU / 5); ctx.beginPath(); ctx.ellipse(0, -4, 2.1, 4, 0, 0, TAU); ctx.fill(); ctx.restore(); }
    ctx.beginPath(); ctx.arc(0, 0, 1.7, 0, TAU); ctx.fillStyle = '#d8a553'; ctx.fill(); ctx.restore();
  }

  function drawPaw(x, y, scale, alpha) {
    ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = '#819287';
    ctx.beginPath(); ctx.ellipse(x, y, 2.3 * scale, 1.8 * scale, 0, 0, TAU); ctx.fill();
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(x - 2.2 * scale + i * 2.2 * scale, y - 2.2 * scale, .85 * scale, 0, TAU); ctx.fill(); }
    ctx.restore();
  }

  function drawMouseTraces(now) {
    mouseTraces = mouseTraces.filter(trace => now - trace.start < trace.duration);
    for (const trace of mouseTraces) {
      const age = now - trace.start, progress = clamp(age / trace.duration, 0, 1), alpha = (1 - progress) * .6;
      if (trace.kind === 'cow') {
        ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = '#8f756a'; ctx.font = '600 11px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('아니~', trace.x, trace.y - progress * 12); ctx.restore();
      } else {
        const count = trace.steps;
        for (let i = 0; i < count; i++) drawPaw(trace.x + trace.direction * i * 6, trace.y - i * 5, .65, alpha);
      }
    }
  }

  function drawCloverToken(x, y, alpha, scale = 1) {
    ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y); ctx.scale(scale, scale); ctx.fillStyle = '#77a66c';
    for (let i = 0; i < 4; i++) { ctx.save(); ctx.rotate(i * Math.PI / 2); ctx.beginPath(); ctx.ellipse(0, -3.2, 2.1, 3, 0, 0, TAU); ctx.fill(); ctx.restore(); }
    ctx.strokeStyle = '#668d5e'; ctx.lineWidth = .8; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(1.8, 5); ctx.stroke(); ctx.restore();
  }

  function clearWakeTimer() {
    if (wakeTimer) window.clearTimeout(wakeTimer);
    wakeTimer = 0;
  }

  function scheduleReturn() {
    clearWakeTimer();
    if (!isMuted) return;
    const delay = Math.max(0, returningAt - performance.now());
    wakeTimer = window.setTimeout(() => {
      wakeTimer = 0;
      if (!isMuted) return;
      if (document.hidden) return;
      if (performance.now() >= returningAt) revealAnimations();
      else scheduleReturn();
    }, delay);
  }

  function startAnimationLoop() {
    if (loopRunning || document.hidden) return;
    loopRunning = true;
    lastTime = 0;
    frame = requestAnimationFrame(tick);
  }

  function stopAnimationLoop() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    loopRunning = false;
    lastTime = 0;
  }

  function revealAnimations() {
    clearWakeTimer();
    isMuted = false;
    mutedUntil = 0;
    returningAt = 0;
    bursts = [];
    mouseTraces = [];
    if (!animals.length) {
      const count = Math.random() < .35 ? 2 : 1;
      for (let i = 0; i < count; i++) addAnimal(logicalNow, true);
      nextAnimalAt = logicalNow + rand(9000, 16500);
    }
    if (!birds.length) {
      addBird(logicalNow, true);
      nextBirdAt = logicalNow + rand(15000, 26000);
    }
    startAnimationLoop();
  }

  function showFromDate(event) {
    const now = performance.now();
    if (event.type === 'click') event.preventDefault();
    lastDateActivationAt = now;
    lastMouse = { x: event.clientX, y: event.clientY };
    mouseGraceUntil = now + 1500;
    revealAnimations();
  }

  function handleDateBadgeCapture(event) {
    if (!dateBadgeFromTarget(event.target)) return;
    if (event.type === 'mousedown') event.preventDefault();
    if ('clientX' in event && 'clientY' in event) lastMouse = { x: event.clientX, y: event.clientY };
    if (event.type === 'pointerdown') showFromDate(event);
    if (event.type === 'click') {
      event.preventDefault();
      if (performance.now() - lastDateActivationAt > 500) showFromDate(event);
    }
  }

  function drawBird(bird, time) {
    const info = bird.info;
    ctx.save(); ctx.translate(bird.x, bird.y);
    const heading = bird.direction;
    ctx.scale(heading * info.scale, info.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const flap = bird.perched ? 0.25 : Math.sin(time * .012 + bird.phase) * .65;
    // Tail silhouette: swallows split into a clear V; magpies and eagles have longer tails.
    ctx.fillStyle = info.body; ctx.beginPath(); ctx.moveTo(-15, -2);
    if (info.swallow) { ctx.lineTo(-31, -10); ctx.lineTo(-27, -1); ctx.lineTo(-32, 8); ctx.lineTo(-14, 4); }
    else if (info.eagle || info.magpie) { ctx.lineTo(-35, -9); ctx.lineTo(-30, 0); ctx.lineTo(-38, 7); ctx.lineTo(-14, 5); }
    else { ctx.lineTo(-27, -5); ctx.lineTo(-28, 6); ctx.lineTo(-13, 4); }
    ctx.closePath(); ctx.fill();
    // Back and belly.
    ctx.fillStyle = info.body; ctx.beginPath(); ctx.ellipse(0, 0, 19, 10, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = info.breast; ctx.beginPath(); ctx.ellipse(6, 4, 10, 5.5, .15, 0, TAU); ctx.fill();
    if (info.throat) { ctx.fillStyle = info.throat; ctx.beginPath(); ctx.ellipse(11, -1, 5, 4, .3, 0, TAU); ctx.fill(); }
    // Animated feathered wing, drawn as layered vector curves.
    ctx.save(); ctx.translate(-1, -5); ctx.rotate(flap);
    ctx.fillStyle = info.wing; ctx.beginPath(); ctx.moveTo(-9, 0); ctx.quadraticCurveTo(-15, -21, 5, -25); ctx.quadraticCurveTo(2, -14, 13, -7); ctx.quadraticCurveTo(4, -3, -9, 0); ctx.fill();
    ctx.strokeStyle = 'rgba(245,240,227,.45)'; ctx.lineWidth = 1.2;
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-7 + i * 4, -2); ctx.quadraticCurveTo(-2 + i * 3, -12 - i * 3, 2 + i * 2, -20 + i * 2); ctx.stroke(); }
    ctx.restore();
    // Head, eye rings, markings, beak, feet.
    if (info.owl) {
      if (info.orange) { ctx.beginPath(); ctx.moveTo(-1, -9); ctx.lineTo(-5, -24); ctx.lineTo(3, -16); ctx.fillStyle = info.body; ctx.fill(); ctx.beginPath(); ctx.moveTo(9, -11); ctx.lineTo(16, -23); ctx.lineTo(17, -8); ctx.fill(); }
      ctx.fillStyle = '#eee7d7'; ctx.beginPath(); ctx.ellipse(7, -7, 12, 12, 0, 0, TAU); ctx.fill();
      for (let i = 0; i < 2; i++) { ctx.fillStyle = info.orange ? '#e98c38' : '#c0a867'; ctx.beginPath(); ctx.arc(3 + i * 9, -7, 4.7, 0, TAU); ctx.fill(); ctx.fillStyle = '#252c2c'; ctx.beginPath(); ctx.arc(3 + i * 9, -7, 2.2, 0, TAU); ctx.fill(); }
    } else {
      ctx.fillStyle = info.breast; ctx.beginPath(); ctx.ellipse(12, -8, info.eagle ? 12 : 9, 9, 0, 0, TAU); ctx.fill();
      if (info.eagle) { ctx.fillStyle = '#f0eee7'; ctx.beginPath(); ctx.ellipse(13, -16, 8, 7, 0, 0, TAU); ctx.fill(); }
      ctx.fillStyle = '#252c2b'; ctx.beginPath(); ctx.arc(15, -9, 1.3, 0, TAU); ctx.fill();
      if (info.falcon) { ctx.strokeStyle = '#48545a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(14, -12); ctx.lineTo(18, -5); ctx.stroke(); }
    }
    ctx.fillStyle = info.orange ? '#e8982f' : '#d6a34d'; ctx.beginPath(); ctx.moveTo(19, -6); ctx.lineTo(28, -3); ctx.lineTo(19, -1); ctx.closePath(); ctx.fill();
    if (bird.hasClover && !bird.cloverDropped) drawCloverToken(29, -5, 1, .7);
    ctx.strokeStyle = '#675a43'; ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(-1, 13); ctx.moveTo(8, 8); ctx.lineTo(7, 13); ctx.stroke();
    ctx.restore();
  }

  function puffAt(x, y, strength = 1) {
    const color = ['#eab4c1', '#d8e7e9', '#d9c3a0', '#9ab99b'][Math.floor(Math.random() * 4)];
    bursts.push({ x, y, start: logicalNow, life: 360, color, dots: Array.from({ length: 5 }, () => ({ angle: rand(0, TAU), speed: rand(.025, .09) * strength, size: rand(1.2, 2.7) })) });
  }

  function hideForMouse(event) {
    const now = performance.now();
    if (['mousedown', 'pointerdown', 'click', 'mousemove'].includes(event.type) && dateBadgeFromTarget(event.target)) return;
    if (event.type === 'mousemove') {
      const x = event.clientX, y = event.clientY;
      if (now < mouseGraceUntil) { lastMouse = { x, y }; return; }
      if (lastMouse && Math.hypot(x - lastMouse.x, y - lastMouse.y) < 3) return;
      lastMouse = { x, y };
    } else if (event.type === 'click' || event.type === 'wheel') {
      lastMouse = { x: event.clientX || lastMouse?.x || width / 2, y: event.clientY || lastMouse?.y || height / 2 };
    }
    if (!isMuted) {
      particles.forEach(p => puffAt(p.x, p.y, .5));
      animals.forEach(a => {
        puffAt(a.x, a.y - 24, 1.1);
        if (a.info.id === '아기 젖소') mouseTraces.push({ kind: 'cow', x: a.x, y: a.y - 48 * a.scale, start: logicalNow, duration: 500 });
        else mouseTraces.push({ kind: 'paw', x: a.x, y: a.y - 2, start: logicalNow, duration: 1000, steps: Math.floor(rand(2, 4)), direction: a.direction });
      });
      birds.forEach(b => puffAt(b.x, b.y, .8));
      droppedClovers.forEach(clover => puffAt(clover.x, clover.y, .45));
      isMuted = true;
      mutedUntil = now + DAY;
    } else {
      mutedUntil = now + DAY;
    }
    returningAt = Math.max(now + 360, mutedUntil);
    animals = []; birds = []; bubblesOnStage = []; droppedClovers = [];
    if (document.hidden) stopAnimationLoop();
    else startAnimationLoop();
    scheduleReturn();
  }

  function addAnimal(now, spawnVisible = false) {
    if (animals.length >= 2) return;
    const info = takeAnimal(), fromLeft = Math.random() < .5;
    const scale = rand(.78, 1.06);
    const minY = height * .67, maxY = Math.max(minY, height - 24);
    const y = rand(minY, maxY);
    const accessory = Math.random() < .07 ? ACCESSORIES[Math.floor(Math.random() * ACCESSORIES.length)] : '';
    const animal = { info, x: spawnVisible ? rand(width * .12, width * .88) : fromLeft ? -72 : width + 72, y, scale, direction: fromLeft ? 1 : -1,
      speed: rand(.014, .026), phase: rand(0, TAU), born: now, action: '', accessory,
      actionAt: now + (info.kind === 'giraffe' ? rand(18000, 35000) : rand(4200, 9500)), fleeUntil: 0, eventAt: 0 };
    animals.push(animal);
    if (Math.random() < .52) sayForAnimal(animal, now, rand(1200, 3500));
  }

  function addBird(now, spawnVisible = false) {
    const info = takeBird(), fromLeft = Math.random() < .5;
    const startY = spawnVisible ? rand(8, Math.max(12, height * .22)) : rand(-20, height * .22), endY = rand(height * .56, height * .88);
    const startX = spawnVisible ? rand(width * .12, width * .88) : fromLeft ? -50 : width + 50;
    birds.push({ info, x: startX, y: startY, startX,
      endX: fromLeft ? width + 50 : -50, startY, endY, direction: fromLeft ? 1 : -1,
      duration: rand(16000, 26000), born: now, phase: rand(0, TAU), perched: false, perchUntil: 0, targetAnimal: null, pecked: false,
      hasClover: info.id === '까치' && Math.random() < .3, cloverDropped: false });
  }

  function sayForAnimal(animal, now, delay = 0) {
    const lines = bubbles.filter(entry => entry[0] === animal.info.id);
    const choice = lines.length ? lines[Math.floor(Math.random() * lines.length)] : [animal.info.id, '천천히 지나갈게요'];
    bubblesOnStage.push({ text: choice[1], animal, start: now + delay, duration: 3000, born: now + delay, pop: 0 });
  }

  function maybeInteractions(now) {
    // Predators gently startle small neighbors; friendly pairs share a brief heart.
    for (let i = 0; i < animals.length; i++) for (let j = i + 1; j < animals.length; j++) {
      const a = animals[i], b = animals[j], gap = Math.abs(a.x - b.x);
      if (gap > 62 || Math.abs(a.y - b.y) > 22 || now - Math.max(a.eventAt, b.eventAt) < 5000) continue;
      const cat = a.info.id === '꼬마' ? a : b.info.id === '꼬마' ? b : null;
      const cow = a.info.id === '아기 젖소' ? a : b.info.id === '아기 젖소' ? b : null;
      if (cat && cow) {
        cat.direction = cow.x > cat.x ? 1 : -1;
        cat.action = 'tap'; cow.action = 'startled'; cat.eventAt = cow.eventAt = now;
        cat.actionAt = cow.actionAt = now + rand(9000, 16000);
        const text = Math.random() < .5 ? '아니~ 왜 때려~' : '여기좀 봐봐요~~';
        bubblesOnStage.push({ text, animal: cow, start: now, duration: 3000, born: now, pop: 0 });
        continue;
      }
      const predator = predatorNames.has(a.info.id) ? a : predatorNames.has(b.info.id) ? b : null;
      const prey = predator === a ? b : predator === b ? a : null;
      if (predator && prey && smallAnimalNames.has(prey.info.id)) {
        prey.direction = predator.x < prey.x ? 1 : -1; prey.speed = .045; prey.fleeUntil = now + 2000; prey.eventAt = predator.eventAt = now;
        for (let k = 0; k < 4; k++) puffAt(prey.x + rand(-8, 8), prey.y - rand(2, 10), .35);
      } else if (a.info.friendly && b.info.friendly) {
        a.action = b.action = 'nuzzle'; a.eventAt = b.eventAt = now;
        bubblesOnStage.push({ text: '♡', animal: a, start: now, duration: 1600, born: now, pop: 0, heart: true });
      }
    }
    for (const animal of animals) {
      if (!animal.action && now >= animal.actionAt) {
        if (animal.info.kind === 'giraffe') {
          if (animal.x < 90 || animal.x > width - 90) { animal.actionAt = now + rand(3500, 6500); continue; }
          animal.action = 'peek'; animal.stretchAt = now;
          const text = Math.random() < .5 ? '어... 금액이?' : '기린도 깜짝!';
          bubblesOnStage.push({ text, animal, start: now + 220, duration: 2600, born: now + 220, pop: 0 });
          animal.actionAt = now + rand(26000, 42000);
        } else if (animal.info.kind === 'dog') animal.action = 'pee';
        else if (animal.info.kind === 'elephant') animal.action = 'spray';
        else if (animal.info.kind === 'alpaca') animal.action = 'spit';
        else animal.action = 'watch';
        animal.eventAt = now;
        if (animal.action === 'watch') bubblesOnStage.push({ text: '주문장도 많네!', animal, start: now, duration: 3000, born: now, pop: 0 });
        else if (!['giraffe', 'peek'].includes(animal.action) && Math.random() < .65) sayForAnimal(animal, now, 250);
        if (animal.info.kind !== 'giraffe') animal.actionAt = now + rand(10000, 19000);
      }
      if (animal.action && now - animal.eventAt > 2300 && animal.action !== 'nuzzle') animal.action = '';
      if (animal.action === 'nuzzle' && now - animal.eventAt > 1200) animal.action = '';
    }
  }

  function updateParticles(dt, now) {
    for (const p of particles) {
      p.y += p.speed * dt;
      p.x = p.baseX + Math.sin(now * .00032 + p.phase) * p.sway;
      for (const bird of birds) {
        const dx = p.x - bird.x, dy = p.y - bird.y;
        if (dx * dx + dy * dy < 75 * 75) { p.baseX += Math.sign(dx || 1) * .24 * dt; p.y -= .012 * dt; }
      }
      if (p.y > height + 12) { p.y = rand(-30, -8); p.baseX = rand(-20, width + 20); }
    }
  }

  function updateAnimals(dt, now) {
    for (const animal of animals) {
      if (animal.fleeUntil && now > animal.fleeUntil) { animal.speed = rand(.014, .026); animal.fleeUntil = 0; }
      animal.x += animal.direction * animal.speed * dt;
    }
    animals = animals.filter(a => a.x > -110 && a.x < width + 110);
    maybeInteractions(now);
    if (animals.length < 2 && now >= nextAnimalAt) {
      addAnimal(now); nextAnimalAt = now + rand(9000, 16500);
    }
  }

  function updateBirds(now) {
    for (const bird of birds) {
      if (bird.perched) {
        if (now >= bird.perchUntil) { bird.perched = false; bird.targetAnimal = null; bird.born = now; bird.duration = 11000; bird.startX = bird.x; bird.endX = bird.direction > 0 ? width + 50 : -50; bird.startY = bird.y; bird.endY = rand(height * .55, height * .88); }
        continue;
      }
      let t = clamp((now - bird.born) / bird.duration, 0, 1);
      const inv = 1 - t;
      const c1x = bird.startX + (bird.endX - bird.startX) * .32, c2x = bird.startX + (bird.endX - bird.startX) * .72;
      const c1y = bird.startY + height * .12, c2y = bird.endY - height * .1;
      bird.x = inv * inv * inv * bird.startX + 3 * inv * inv * t * c1x + 3 * inv * t * t * c2x + t * t * t * bird.endX;
      bird.y = inv * inv * inv * bird.startY + 3 * inv * inv * t * c1y + 3 * inv * t * t * c2y + t * t * t * bird.endY;
      if (bird.hasClover && !bird.cloverDropped && t > .72) {
        bird.cloverDropped = true;
        const targetY = height - 20;
        droppedClovers.push({ x: bird.x, y: bird.y, startY: Math.min(bird.y, targetY), targetY, start: now, duration: 7200, fallDuration: 900 });
      }
      if (!bird.pecked) {
        const croc = animals.find(a => a.info.kind === 'crocodile' && Math.abs(a.x - bird.x) < 28 && Math.abs(a.y - bird.y) < 65);
        if (croc) { bird.pecked = true; bubblesOnStage.push({ text: '콕!', animal: croc, start: now, duration: 900, born: now, pop: 0 }); }
      }
      if (t > .34 && t < .65 && !bird.perched) {
        const companion = animals.find(a => a.info.friendly && Math.abs(a.x - bird.x) < 50 && Math.abs(a.y - bird.y) < 90);
        if (companion && Math.random() < .025) { bird.perched = true; bird.targetAnimal = companion; bird.x = companion.x - companion.direction * 8; bird.y = companion.y - 45 * companion.scale; bird.perchUntil = now + rand(3000, 5000); }
      }
    }
    birds = birds.filter(b => b.perched || now - b.born < b.duration + 500);
    if (birds.length < 2 && now >= nextBirdAt) { addBird(now); nextBirdAt = now + rand(15000, 26000); }
  }

  function updateAndDrawClovers(now) {
    droppedClovers = droppedClovers.filter(clover => now - clover.start < clover.duration);
    for (const clover of droppedClovers) {
      const fall = clamp((now - clover.start) / clover.fallDuration, 0, 1);
      const y = clover.startY + (clover.targetY - clover.startY) * (1 - Math.pow(1 - fall, 3));
      const fade = clamp((clover.duration - (now - clover.start)) / 1200, 0, 1);
      drawCloverToken(clover.x, y, fade * .88, 1.15);
    }
  }

  function drawBubble(item, now) {
    if (now < item.start) return;
    const age = now - item.start;
    const alpha = clamp(1 - Math.max(0, age - item.duration * .58) / (item.duration * .42), 0, 1);
    if (!alpha) return;
    const pop = Math.min(1, age / 180), scale = .72 + .28 * (1 - Math.pow(1 - pop, 3));
    const headY = item.animal.info.kind === 'giraffe' ? -60 - 42 * (giraffeNeckFactor(item.animal, now) - 1) : -57;
    const x = item.animal.x + item.animal.direction * 14, y = item.animal.y + headY * item.animal.scale - Math.sin(Math.min(age, 900) / 900 * Math.PI) * 7;
    ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y); ctx.scale(scale, scale);
    if (item.heart) {
      ctx.fillStyle = '#d88194'; ctx.beginPath(); ctx.moveTo(0, 8); ctx.bezierCurveTo(-15, -1, -10, -14, 0, -7); ctx.bezierCurveTo(10, -14, 15, -1, 0, 8); ctx.fill();
      ctx.restore(); return;
    }
    ctx.font = '600 12px system-ui, sans-serif';
    const w = Math.min(170, ctx.measureText(item.text).width + 20), h = 28;
    roundedBox(-w / 2, -h / 2, w, h, 10); ctx.fillStyle = 'rgba(255,255,250,.95)'; ctx.fill(); ctx.strokeStyle = '#dce7dc'; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-3, h / 2 - 1); ctx.lineTo(2, h / 2 - 1); ctx.lineTo(-1, h / 2 + 5); ctx.closePath(); ctx.fillStyle = 'rgba(255,255,250,.95)'; ctx.fill();
    ctx.fillStyle = '#40564a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(item.text, 0, 0, w - 12);
    ctx.restore();
  }

  function drawBurst(burst, now) {
    const t = clamp((now - burst.start) / burst.life, 0, 1), ease = 1 - Math.pow(1 - t, 3);
    ctx.save(); ctx.globalAlpha = (1 - t) * .65; ctx.strokeStyle = burst.color; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(burst.x, burst.y, 2 + ease * 9, 0, TAU); ctx.stroke();
    for (const dot of burst.dots) { const distance = dot.speed * (now - burst.start); ctx.beginPath(); ctx.arc(burst.x + Math.cos(dot.angle) * distance, burst.y + Math.sin(dot.angle) * distance, dot.size * (1 - t * .65), 0, TAU); ctx.fillStyle = burst.color; ctx.fill(); }
    ctx.restore();
  }

  function draw(now, dt) {
    ctx.clearRect(0, 0, width, height);
    if (isMuted) {
      bursts = bursts.filter(b => now - b.start < b.life);
      bursts.forEach(b => drawBurst(b, now));
      drawMouseTraces(now);
      return;
    }
    updateParticles(dt, now); updateAnimals(dt, now); updateBirds(now);
    particles.forEach(p => drawParticle(p, now));
    animals.forEach(animal => drawAnimal(animal, now));
    birds.forEach(bird => {
      if (bird.perched && bird.targetAnimal) { bird.x = bird.targetAnimal.x - bird.targetAnimal.direction * 8; bird.y = bird.targetAnimal.y - 45 * bird.targetAnimal.scale; }
      drawBird(bird, now);
    });
    updateAndDrawClovers(now);
    bubblesOnStage = bubblesOnStage.filter(item => now < item.start + item.duration);
    bubblesOnStage.forEach(item => drawBubble(item, now));
  }

  function tick(time) {
    if (!loopRunning) return;
    if (document.hidden) { stopAnimationLoop(); return; }
    const stamp = time || performance.now();
    const dt = lastTime ? Math.min(40, stamp - lastTime) : 16;
    lastTime = stamp; logicalNow += dt;
    if (!isMuted && !animals.length && !nextAnimalAt) nextAnimalAt = logicalNow + 1200;
    if (!isMuted && !birds.length && !nextBirdAt) nextBirdAt = logicalNow + 5200;
    draw(logicalNow, dt);
    if (isMuted) {
      if (performance.now() >= returningAt) { revealAnimations(); frame = requestAnimationFrame(tick); }
      else if (bursts.length || mouseTraces.length) frame = requestAnimationFrame(tick);
      else { stopAnimationLoop(); scheduleReturn(); }
    } else frame = requestAnimationFrame(tick);
  }

  window.addEventListener('resize', () => { resize(); }, { passive: true });
  document.addEventListener('click', handleDateBadgeCapture, true);
  document.addEventListener('mousedown', handleDateBadgeCapture, true);
  document.addEventListener('pointerdown', handleDateBadgeCapture, true);
  document.addEventListener('mousemove', handleDateBadgeCapture, true);
  window.addEventListener('mousemove', hideForMouse, { passive: true });
  window.addEventListener('mousedown', hideForMouse, { passive: true });
  window.addEventListener('pointerdown', hideForMouse, { passive: true });
  window.addEventListener('click', hideForMouse, { passive: true });
  window.addEventListener('wheel', hideForMouse, { passive: true });
  window.addEventListener('keydown', hideForMouse, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stopAnimationLoop(); return; }
    if (isMuted && performance.now() >= returningAt) revealAnimations();
    else if (isMuted) { if (bursts.length || mouseTraces.length) startAnimationLoop(); scheduleReturn(); }
    else startAnimationLoop();
  });
  resize();
  animalQueue = freshQueue(ANIMALS, ''); birdQueue = freshQueue(BIRDS, '');
  startAnimationLoop();
})();
