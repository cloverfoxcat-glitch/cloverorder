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
    const info = animal.info, kind = info.kind;
    const gait = time * (.0034 + animal.speed * .05) + animal.phase;
    const step = Math.sin(gait), gaitCycle = ((gait / TAU) % 1 + 1) % 1;
    const palettes = {
      cat: ['#f5f2eb', '#c9c8c3', '#777b7c'], cow: ['#fff7e8', '#eadcc3', '#795b4d'],
      dog: ['#e7c79d', '#b98758', '#604735'], rabbit: ['#fbf5f1', '#d8c8c2', '#927d78'],
      fox: ['#f4b66f', '#cf7440', '#693e32'], tiger: ['#f2bd68', '#d98735', '#4b3b30'],
      raccoon: ['#d8d5cc', '#85847c', '#444744'], sheep: ['#fff9ec', '#e8dfcf', '#645f59'],
      crocodile: ['#a9bd88', '#779363', '#465f49'], lion: ['#f1ca7d', '#c3924b', '#71492e'],
      giraffe: ['#f5d17b', '#dfa94b', '#83592e'], puma: ['#d5b08b', '#9c7256', '#5d473b'],
      cheetah: ['#f3d08f', '#d4a45e', '#624b37'], elephant: ['#c8d0cd', '#8d9b9b', '#5d7071'],
      zebra: ['#fffaf0', '#ded9cc', '#343b3d'], otter: ['#cba786', '#8d6248', '#533c31'],
      alpaca: ['#fff4dd', '#e4d1a9', '#8b7554']
    };
    const [highlight, body, dark] = palettes[kind] || [info.body, info.body, info.dark];
    const neckFactor = giraffeNeckFactor(animal, time);
    const giraffeTop = -50 - (neckFactor - 1) * 44;
    const giraffeNeckHeight = 35 + (neckFactor - 1) * 44;
    const trunkSway = Math.sin(time * .002 + animal.phase) * 2.3;
    ctx.save(); ctx.translate(animal.x, animal.y - Math.abs(Math.sin(gait * 2)) * .45);
    ctx.scale(animal.direction * animal.scale, animal.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const coat = ctx.createLinearGradient(0, -56, 0, 0);
    coat.addColorStop(0, highlight); coat.addColorStop(.55, body); coat.addColorStop(1, dark);
    const ellipse = (x, y, rx, ry, color = coat, rotation = 0) => { ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rotation, 0, TAU); ctx.fill(); };
    const line = (x1, y1, x2, y2, color, thick) => { ctx.strokeStyle = color; ctx.lineWidth = thick; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
    const path = (draw, fill, stroke = '') => { ctx.beginPath(); draw(); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = .8; ctx.stroke(); } };
    const legDefs = kind === 'crocodile'
      ? [{ x: -29, phase: 0, near: false }, { x: -20, phase: .5, near: true }, { x: 20, phase: .5, near: false }, { x: 31, phase: 0, near: true }]
      : kind === 'elephant'
        ? [{ x: -25, phase: 0, near: false }, { x: -15, phase: .5, near: true }, { x: 10, phase: .5, near: false }, { x: 20, phase: 0, near: true }]
        : [{ x: -22, phase: 0, near: false }, { x: -14, phase: .5, near: true }, { x: 10, phase: .5, near: false }, { x: 18, phase: 0, near: true }];

    // Hind limbs are placed first; each of the four feet keeps its own ground contact.
    const legWidth = kind === 'elephant' ? 8 : kind === 'giraffe' ? 3 : kind === 'crocodile' ? 3.4 : 3.5;
    for (const leg of legDefs) {
      const progress = (gaitCycle + leg.phase) % 1, stride = kind === 'elephant' ? 4.8 : kind === 'crocodile' ? 3 : 4;
      let travel, lift = 0;
      if (progress < .64) travel = stride * (1 - progress / .64 * 2);
      else { const swing = (progress - .64) / .36; travel = -stride + stride * 2 * swing; lift = Math.sin(Math.PI * swing) * (kind === 'elephant' ? 2 : 3); }
      const kneeX = leg.x + travel * .48, footX = leg.x + travel;
      ctx.save(); ctx.globalAlpha = leg.near ? 1 : .68;
      ctx.strokeStyle = leg.near ? dark : '#62645d'; ctx.lineWidth = legWidth;
      ctx.beginPath(); ctx.moveTo(leg.x, -17);
      ctx.quadraticCurveTo(leg.x + travel * .12, -11, kneeX, -8 - lift * .2);
      ctx.quadraticCurveTo(footX + travel * .1, -4 - lift, footX, -1 - lift); ctx.stroke();
      line(footX - .6, -4 - lift, footX + 2.5, -4 - lift, leg.near ? highlight : '#9b9a8d', .7);
      if (kind === 'elephant') ellipse(footX + 1.2, -1.3 - lift, 5.5, 2.8, leg.near ? '#77898a' : '#667778');
      else if (['giraffe', 'zebra', 'cow', 'lion', 'cheetah'].includes(kind)) ellipse(footX + 1.1, -1.1 - lift, 2.6, 1.5, '#463d35');
      else ellipse(footX + 1.1, -1.1 - lift, 2.2, 1.3, leg.near ? dark : '#555952');
      ctx.restore();
    }

    // Tail silhouette and its species-specific texture.
    ctx.strokeStyle = dark; ctx.lineWidth = kind === 'crocodile' ? 7 : kind === 'elephant' ? 2 : kind === 'otter' ? 6 : 2.8;
    ctx.beginPath(); ctx.moveTo(-21, -21);
    if (kind === 'lion') { ctx.quadraticCurveTo(-35, -31 + step * 2, -41, -17); ctx.stroke(); ellipse(-42, -15, 4, 5, '#4a382b'); }
    else if (kind === 'cow') { ctx.quadraticCurveTo(-30, -34 + step * 2, -31, -47); ctx.stroke(); ellipse(-31, -48, 2, 3.5, '#493b35'); }
    else if (kind === 'crocodile') { ctx.quadraticCurveTo(-43, -22 + step, -54, -12); ctx.lineTo(-64, -5); ctx.stroke(); }
    else if (kind === 'elephant') { ctx.quadraticCurveTo(-29, -12 + step, -32, -5); ctx.stroke(); line(-32, -6, -34, -2, dark, 1.2); line(-32, -6, -30, -2, dark, 1.2); }
    else if (kind === 'otter') { ctx.quadraticCurveTo(-39, -13 + step * 1.5, -47, -4); ctx.stroke(); }
    else if (kind === 'fox' || kind === 'raccoon') { ctx.quadraticCurveTo(-36, -35 + step * 2, -49, -28 + step * 3); ctx.stroke(); ellipse(-49, -28 + step * 3, 7, 4, kind === 'fox' ? '#f0e7d7' : '#aaa99e'); }
    else { ctx.quadraticCurveTo(-33, -29 + step * 2, -41, -23 + step * 4); ctx.stroke(); }

    // Body silhouette, coat shading and species markings.
    if (kind === 'elephant') {
      const ear = Math.sin(time * .0018 + animal.phase) * .12;
      ctx.save(); ctx.translate(7, -34); ctx.rotate(ear);
      path(() => { ctx.moveTo(4, -11); ctx.bezierCurveTo(-3, -22, -23, -21, -25, -7); ctx.bezierCurveTo(-27, 5, -17, 14, -5, 10); ctx.quadraticCurveTo(4, 6, 4, -11); }, '#778889');
      path(() => { ctx.moveTo(1, -8); ctx.bezierCurveTo(-6, -17, -19, -16, -21, -6); ctx.bezierCurveTo(-21, 2, -14, 9, -7, 7); ctx.quadraticCurveTo(1, 4, 1, -8); }, '#b5c0bd'); ctx.restore();
      ellipse(-4, -22, 29, 19, '#78898a'); ellipse(-3, -23, 26, 17, coat);
      ellipse(19, -34, 17, 18, '#748687'); ellipse(21, -36, 15, 16, coat);
      ellipse(27, -41, 6, 6, '#a6b3b2');
    } else if (kind === 'giraffe') {
      roundedBox(8, giraffeTop, 14, giraffeNeckHeight, 6); ctx.fillStyle = coat; ctx.fill();
      ellipse(14, giraffeTop + Math.sin(time * .0018 + animal.phase) * 1.2, 9, 8, coat);
      ellipse(-2, -19, 26, 14, coat);
      for (let i = 0; i < 7; i++) {
        const y = -17 - i * (giraffeNeckHeight - 6) / 7;
        const x = i % 2 ? 10 : 17;
        path(() => { ctx.moveTo(x - 2.5, y - 2); ctx.quadraticCurveTo(x, y - 4, x + 2.8, y - 1); ctx.lineTo(x + 2, y + 2); ctx.quadraticCurveTo(x, y + 4, x - 2.8, y + 1); }, '#9b6a34');
      }
    } else if (kind === 'crocodile') {
      ellipse(-8, -17, 35, 12, coat); roundedBox(12, -25, 41, 13, 6); ctx.fillStyle = coat; ctx.fill();
      path(() => { ctx.moveTo(20, -24); ctx.quadraticCurveTo(42, -27, 56, -20); ctx.quadraticCurveTo(47, -14, 20, -15); }, '#8ba574');
      for (let i = 0; i < 8; i++) path(() => { const x = -25 + i * 7; ctx.moveTo(x, -26); ctx.lineTo(x + 3, -31); ctx.lineTo(x + 6, -26); }, '#526f52');
      for (let i = 0; i < 7; i++) path(() => { const x = 24 + i * 3.8; ctx.moveTo(x, -24); ctx.lineTo(x + 1.8, -27); ctx.lineTo(x + 3.5, -24); }, '#efe8d5');
      line(29, -16, 48, -17, '#4e684f', .8);
    } else {
      const torsoWidth = ['zebra', 'otter'].includes(kind) ? 26 : kind === 'rabbit' ? 24 : 23;
      ellipse(-3, -19, torsoWidth, 14, coat);
      ellipse(-17, -20, kind === 'rabbit' ? 12 : 10, 11, coat);
      ellipse(10, -21, 11, 11, coat);
      ellipse(-2, -11, 15, 4, kind === 'fox' || kind === 'tiger' || kind === 'cat' ? '#eee4d5' : highlight);
      if (kind === 'cow') {
        path(() => { ctx.moveTo(-18, -28); ctx.quadraticCurveTo(-10, -34, -3, -27); ctx.lineTo(-7, -20); ctx.quadraticCurveTo(-13, -17, -20, -21); }, '#795b4d');
        path(() => { ctx.moveTo(2, -17); ctx.quadraticCurveTo(9, -22, 17, -17); ctx.lineTo(14, -11); ctx.quadraticCurveTo(5, -11, 2, -17); }, '#795b4d');
      }
      if (kind === 'tiger' || kind === 'zebra') {
        const count = kind === 'zebra' ? 8 : 6;
        for (let i = 0; i < count; i++) {
          const x = -24 + i * (kind === 'zebra' ? 6.2 : 8);
          ctx.beginPath(); ctx.moveTo(x, -31); ctx.quadraticCurveTo(x + 4, -24, x + 2, -13);
          ctx.strokeStyle = dark; ctx.lineWidth = kind === 'zebra' ? 2.4 : 2; ctx.stroke();
        }
      }
      if (kind === 'cheetah') for (let i = 0; i < 19; i++) ellipse(-20 + (i % 7) * 6.2, -28 + Math.floor(i / 7) * 7, 1, 1.25, '#49392e');
      if (kind === 'raccoon') {
        ctx.save(); ctx.translate(-44, -28); ctx.rotate(step * .08);
        ellipse(-2, 0, 10, 5, '#514e49'); ellipse(-2, -6, 8, 4, '#8c8980'); ellipse(-2, 6, 8, 4, '#b5b1a5'); ctx.restore();
      }
      if (kind === 'fox') { ellipse(-6, -16, 17, 8, '#f3e8d5'); }
      if (kind === 'otter') { ellipse(1, -14, 17, 7, '#d8c2a6'); }
      if (kind === 'sheep' || kind === 'alpaca') {
        const curls = kind === 'sheep' ? 15 : 12;
        for (let i = 0; i < curls; i++) {
          const a = i * TAU / curls, cx = -3 + Math.cos(a) * 18, cy = -20 + Math.sin(a) * 10;
          ellipse(cx, cy, kind === 'sheep' ? 5.4 : 5.8, kind === 'sheep' ? 5.2 : 5.6, i % 3 === 0 ? highlight : coat);
        }
        ellipse(-3, -19, 17, 10, coat);
      }
      if (kind === 'lion') {
        ellipse(11, -29, 21, 21, '#a96d32');
        for (let i = 0; i < 12; i++) { const a = i * TAU / 12; ellipse(11 + Math.cos(a) * 18, -29 + Math.sin(a) * 17, 5, 7, i % 2 ? '#c68c3c' : '#9e632e', a); }
        ellipse(15, -29, 13, 14, '#e8bd74');
      }
      if (kind === 'elephant') ellipse(-15, -14, 8, 4, '#bac3c1');
    }

    // Head, ears and muzzle vary by species; small eyes and shaded muzzles avoid toy-like faces.
    const headY = kind === 'giraffe' ? giraffeTop + 1 : kind === 'elephant' ? -36 : kind === 'crocodile' ? -26 : kind === 'alpaca' ? -39 : -33;
    if (!['giraffe', 'elephant', 'crocodile'].includes(kind)) ellipse(17, headY, kind === 'lion' ? 12 : kind === 'dog' ? 12 : 11, kind === 'rabbit' ? 9 : 10, coat);
    if (kind === 'cat' || kind === 'fox' || kind === 'raccoon' || kind === 'puma' || kind === 'cheetah' || kind === 'tiger') {
      const earColor = kind === 'cat' ? '#aaa9a3' : kind === 'fox' ? '#b65f37' : kind === 'tiger' ? '#bd742e' : dark;
      path(() => { ctx.moveTo(8, -37); ctx.lineTo(8, -49); ctx.quadraticCurveTo(15, -46, 17, -37); }, earColor);
      path(() => { ctx.moveTo(19, -37); ctx.lineTo(24, -48); ctx.quadraticCurveTo(29, -42, 27, -34); }, earColor);
      if (kind === 'cat' || kind === 'fox') { ellipse(11.5, -41, 2.2, 5, '#d9a8a4', -.2); ellipse(23, -40, 2, 4, '#d9a8a4', .2); }
    } else if (kind === 'cow') {
      path(() => { ctx.moveTo(7, -37); ctx.quadraticCurveTo(1, -39, 2, -34); ctx.quadraticCurveTo(6, -31, 11, -34); }, '#c89b83');
      path(() => { ctx.moveTo(22, -37); ctx.quadraticCurveTo(30, -39, 32, -34); ctx.quadraticCurveTo(27, -31, 22, -34); }, '#c89b83');
      ellipse(10, -42, 2.2, 3.5, '#e7d7bc'); ellipse(24, -42, 2.2, 3.5, '#e7d7bc');
      path(() => { ctx.moveTo(12, -41); ctx.lineTo(10, -46); ctx.quadraticCurveTo(15, -44, 16, -41); }, '#a88d68');
      path(() => { ctx.moveTo(19, -41); ctx.lineTo(22, -46); ctx.quadraticCurveTo(17, -44, 16, -41); }, '#a88d68');
    } else if (kind === 'dog') {
      ctx.save(); ctx.translate(8, -37); ctx.rotate(Math.sin(gait + .4) * .07);
      path(() => { ctx.moveTo(-1, -3); ctx.quadraticCurveTo(-10, 4, -5, 14); ctx.quadraticCurveTo(1, 16, 4, 5); }, '#80583d'); ctx.restore();
      ellipse(25, -29, 8, 6, '#d5b991');
    } else if (kind === 'rabbit') {
      ctx.save(); ctx.translate(11, -38); ctx.rotate(Math.sin(gait * .5) * .06);
      path(() => { ctx.moveTo(-3, 0); ctx.quadraticCurveTo(-7, -18, -1, -27); ctx.quadraticCurveTo(6, -21, 4, 0); }, '#d3b7ae');
      path(() => { ctx.moveTo(7, 0); ctx.quadraticCurveTo(5, -18, 12, -24); ctx.quadraticCurveTo(18, -17, 14, 1); }, '#cdb0a8');
      path(() => { ctx.moveTo(-1, -2); ctx.quadraticCurveTo(-3, -15, 0, -22); ctx.quadraticCurveTo(4, -15, 3, -2); }, '#e9b8b9');
      path(() => { ctx.moveTo(9, -2); ctx.quadraticCurveTo(8, -14, 12, -20); ctx.quadraticCurveTo(15, -12, 12, -1); }, '#e9b8b9'); ctx.restore();
    } else if (kind === 'sheep' || kind === 'alpaca') {
      ellipse(18, headY - 1, kind === 'alpaca' ? 9 : 8, kind === 'alpaca' ? 12 : 10, kind === 'sheep' ? '#e8dfcf' : coat);
      if (kind === 'sheep') { ellipse(8, -39, 3.5, 5, '#594f49'); ellipse(28, -39, 3.5, 5, '#594f49'); }
      else { ellipse(9, -42, 3.2, 7, '#b79768', -.3); ellipse(26, -42, 3.2, 7, '#b79768', .3); }
    } else if (kind === 'giraffe') {
      ellipse(17, headY - 1, 10, 8, coat); ellipse(25, headY + 2, 7, 5, '#d5a54f');
      line(9, headY - 5, 7, headY - 13, dark, 2); line(20, headY - 7, 21, headY - 14, dark, 2);
      ellipse(7, headY - 14, 2.4, 2.8, '#805b32'); ellipse(21, headY - 15, 2.4, 2.8, '#805b32');
      ellipse(17, headY + 3, 2.4, 1.5, '#4b3e31');
    } else if (kind === 'crocodile') {
      ellipse(19, -28, 8, 8, coat); ellipse(39, -23, 19, 6, '#91aa78');
      path(() => { ctx.moveTo(22, -20); ctx.lineTo(51, -19); ctx.lineTo(49, -16); ctx.lineTo(26, -17); }, '#d4d0b4');
      ellipse(21, -31, 2, 2, '#222c27');
    } else if (kind === 'elephant') {
      ellipse(19, -34, 17, 18, '#78898a'); ellipse(21, -36, 15, 16, coat); ellipse(27, -41, 6, 6, '#bac4c2');
      ellipse(26, -41, 2, 2.4, '#f4eee1'); ellipse(26.6, -41, 1, 1.4, '#252e2e');
      path(() => { ctx.moveTo(27, -27); ctx.quadraticCurveTo(34, -25, 36, -17); ctx.quadraticCurveTo(31, -18, 27, -23); }, '#eee4cd');
      ctx.strokeStyle = '#657779'; ctx.lineWidth = 7.5; ctx.beginPath(); ctx.moveTo(31, -29); ctx.bezierCurveTo(38, -23, 36 + trunkSway, -15, 33 + trunkSway, -8); ctx.quadraticCurveTo(31 + trunkSway, -3, 36 + trunkSway, -4); ctx.stroke();
      ctx.strokeStyle = '#bdc7c3'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(30, -29); ctx.bezierCurveTo(36, -22, 34 + trunkSway, -15, 31 + trunkSway, -9); ctx.stroke();
      ctx.strokeStyle = '#718183'; ctx.lineWidth = .8; ctx.beginPath(); ctx.moveTo(29, -21); ctx.quadraticCurveTo(30, -19, 30, -17); ctx.moveTo(31, -14); ctx.quadraticCurveTo(31, -12, 30, -10); ctx.stroke();
    }

    // Species-specific coats and faces.
    if (kind === 'tiger') for (let i = 0; i < 3; i++) line(9 + i * 7, -40, 13 + i * 6, -34, dark, 1.7);
    if (kind === 'cat') { line(10, -43, 16, -39, '#666b6b', 1); line(20, -39, 25, -44, '#666b6b', 1); }
    if (kind === 'raccoon') { roundedBox(7, -36, 21, 7, 3); ctx.fillStyle = '#4c4d4b'; ctx.fill(); }
    if (kind === 'lion') { ellipse(17, -30, 6, 7, '#f0d2a0'); ellipse(28, -30, 5, 5, '#e9c78d'); }
    if (kind === 'fox') { path(() => { ctx.moveTo(8, -28); ctx.lineTo(22, -23); ctx.lineTo(15, -18); ctx.lineTo(7, -21); }, '#f0e7d7'); ellipse(28, -27, 7, 4, '#f5ead7'); }
    if (kind === 'zebra') { for (let i = 0; i < 3; i++) line(9 + i * 6, -43, 13 + i * 5, -25, '#343b3d', 1.6); }
    if (kind === 'cheetah') { line(13, -35, 11, -27, '#554237', 1.3); line(22, -35, 25, -27, '#554237', 1.3); }
    if (kind === 'otter') { ellipse(21, -30, 3, 2.1, '#49372f'); for (let i = 0; i < 3; i++) line(25, -26 + i * 2, 31, -27 + i * 2, '#5f5549', .6); }
    if (kind === 'puma') { ellipse(20, -27, 7, 5, '#d4b996'); }
    if (kind === 'dog') { ellipse(25, -29, 2.3, 1.8, '#332a25'); line(20, -24, 25, -24, '#704d3c', .8); }
    if (kind === 'rabbit') { ellipse(23, -30, 1.5, 1.3, '#bd777c'); line(20, -26, 25, -26, '#ad8281', .7); }
    if (kind === 'cow') { ellipse(25, -28, 7, 5, '#e6a1a0'); ellipse(23, -28, 1, 1.2, '#88595a'); ellipse(27, -28, 1, 1.2, '#88595a'); }
    if (kind === 'alpaca') { ellipse(21, -29, 2, 1.6, '#5e4d3d'); for (let i = 0; i < 8; i++) ellipse(9 + (i % 4) * 5, -47 - Math.floor(i / 4) * 3, 3.2, 3.6, i % 2 ? highlight : coat); }
    if (kind === 'crocodile') line(29, -17, 48, -17, '#456345', .8);
    if (kind !== 'elephant' && kind !== 'crocodile') {
      const eyeX = ['dog', 'fox', 'lion', 'cow'].includes(kind) ? 20 : 18;
      const eyeY = kind === 'giraffe' ? giraffeTop - 1 : kind === 'alpaca' ? -42 : -35;
      ellipse(eyeX, eyeY, 2.1, 2.3, '#f3eadb'); ellipse(eyeX + .5, eyeY, 1.15, 1.55, '#282a27'); ellipse(eyeX + .85, eyeY - .6, .45, .55, '#fff');
      if (kind !== 'cat' && kind !== 'rabbit' && kind !== 'fox' && kind !== 'cow' && kind !== 'dog' && kind !== 'lion') {
        ellipse(eyeX + 7, eyeY + 1, 1.6, 1.8, '#eadfc9'); ellipse(eyeX + 7.4, eyeY + 1, .9, 1.2, '#292a27');
      }
    }
    if (kind === 'cat' || kind === 'rabbit' || kind === 'fox') {
      ellipse(13, -34, 2.2, 2, '#282a27'); ellipse(22, -34, 2.2, 2, '#282a27');
      if (kind === 'cat') for (let i = 0; i < 3; i++) line(9, -29 + i * 2, 3, -28 + i * 3, '#938b7f', .6);
      if (kind === 'fox') { ellipse(26, -27, 5, 3.5, '#f3e8d7'); ellipse(29, -28, 1.6, 1.3, '#392e28'); }
    }
    if (kind === 'elephant') { ctx.beginPath(); ctx.moveTo(20, -24); ctx.quadraticCurveTo(23, -22, 25, -24); ctx.strokeStyle = '#4b5f60'; ctx.lineWidth = 1; ctx.stroke(); }
    if (kind === 'cow') {
      ctx.beginPath(); ctx.moveTo(15, -23); ctx.quadraticCurveTo(18, -20, 22, -23); ctx.strokeStyle = '#9b625d'; ctx.lineWidth = 1; ctx.stroke();
      path(() => { ctx.moveTo(7, -40); ctx.lineTo(3, -45); ctx.lineTo(12, -44); }, '#ef8d91');
      path(() => { ctx.moveTo(13, -42); ctx.lineTo(19, -46); ctx.lineTo(18, -39); }, '#ef8d91'); ellipse(12, -42, 2, 2, '#d96f7a');
      ellipse(0, -2, 3, 3, '#d8ae50'); line(0, -15, 0, -3, '#8a7444', .9);
    }
    if (kind === 'dog' && animal.action === 'pee') { ctx.strokeStyle = 'rgba(226,194,116,.8)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(-12, -4); ctx.quadraticCurveTo(-15, 3, -13, 4); ctx.stroke(); }
    if (kind === 'elephant' && animal.action === 'spray') {
      ctx.strokeStyle = 'rgba(104,191,226,.8)'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(36 + trunkSway, -4); ctx.quadraticCurveTo(41 + trunkSway, -1, 45 + trunkSway, -8); ctx.stroke();
      for (let i = 0; i < 4; i++) ellipse(42 + trunkSway + i * 2, -9 - (i % 2) * 4, 1, 1, '#7bc5e2');
    }
    if (kind === 'alpaca' && animal.action === 'spit') for (let i = 0; i < 3; i++) ellipse(29 + i * 6, -27 + i * 2, 1.5, 1.5, '#a9bd83');
    if (kind === 'cat' && animal.action === 'tap') { line(14, -19, 24, -28, highlight, 3); ellipse(25, -29, 2.5, 2, highlight); }
    if (kind === 'rabbit') { ellipse(-24, -15, 3, 3, '#f5efeb'); }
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
