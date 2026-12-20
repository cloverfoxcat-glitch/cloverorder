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
    { id: '꼬마', kind: 'cat', body: '#f4f0e8', dark: '#777b7d', small: true, friendly: true },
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
    { id: '알파카', kind: 'alpaca', body: '#f0e2bd', dark: '#c5a977', friendly: true },
    { id: '말', kind: 'horse', body: '#aa7049', dark: '#3c2c25', friendly: true },
    { id: '사슴', kind: 'deer', body: '#bc8554', dark: '#684536', small: true, friendly: true },
    { id: '무스', kind: 'moose', body: '#876044', dark: '#473328', friendly: true },
    { id: '불곰', kind: 'bear', body: '#906546', dark: '#513a2c', friendly: true },
    { id: '판다', kind: 'panda', body: '#eee9df', dark: '#30312e', friendly: true },
    { id: '레서판다', kind: 'redPanda', body: '#c66d42', dark: '#674237', small: true, friendly: true },
    { id: '코알라', kind: 'koala', body: '#a8aaa4', dark: '#555958', small: true, friendly: true },
    { id: '나무늘보', kind: 'sloth', body: '#a68a68', dark: '#594a3b', small: true, friendly: true },
    { id: '고슴도치', kind: 'hedgehog', body: '#b99a70', dark: '#5e4835', small: true, friendly: true },
    { id: '다람쥐', kind: 'squirrel', body: '#c17b45', dark: '#67402a', small: true, friendly: true },
    { id: '비버', kind: 'beaver', body: '#9b704f', dark: '#5a4030', small: true, friendly: true },
    { id: '스컹크', kind: 'skunk', body: '#343738', dark: '#1e2223', small: true, friendly: true },
    { id: '미어캣', kind: 'meerkat', body: '#c3905c', dark: '#694c33', small: true, friendly: true },
    { id: '카피바라', kind: 'capybara', body: '#ae835e', dark: '#634a37', friendly: true },
    { id: '캥거루', kind: 'kangaroo', body: '#b7774c', dark: '#65422e', friendly: true },
    { id: '펭귄', kind: 'penguin', body: '#384047', dark: '#24292d', small: true, friendly: true },
    { id: '오리', kind: 'duck', body: '#997b42', dark: '#3f5538', small: true, friendly: true },
    { id: '백조', kind: 'swan', body: '#f0ede3', dark: '#918c80', friendly: true },
    { id: '홍학', kind: 'flamingo', body: '#e28b85', dark: '#9c5b59', friendly: true },
    { id: '공작', kind: 'peacock', body: '#26777a', dark: '#17484d', friendly: true },
    { id: '개구리', kind: 'frog', body: '#87a85f', dark: '#4d6846', small: true, friendly: true },
    { id: '북극곰', kind: 'polarBear', body: '#edece5', dark: '#8d918e', friendly: true },
    { id: '하이에나', kind: 'hyena', body: '#bb9365', dark: '#5f4a38', predator: true },
    { id: '늑대', kind: 'wolf', body: '#989a92', dark: '#454a4b', predator: true },
    { id: '두더지', kind: 'mole', body: '#756052', dark: '#44362e', small: true, friendly: true }
  ];
  const BIRDS = [
    { id: '참새', scale: .31, body: '#a88461', wing: '#82684f', breast: '#d5b993' },
    { id: '제비', scale: .33, body: '#263c4d', wing: '#203342', breast: '#b84d4b', throat: '#b84d4b', swallow: true },
    { id: '까치', scale: .36, body: '#202e32', wing: '#253c3d', breast: '#f3f0e7', magpie: true },
    { id: '독수리', scale: .47, body: '#765b48', wing: '#664e40', breast: '#f2eee3', eagle: true },
    { id: '매', scale: .40, body: '#778c98', wing: '#5a7180', breast: '#dedbd1', falcon: true },
    { id: '수리부엉이', scale: .43, body: '#947653', wing: '#705839', breast: '#e4d5b7', owl: true, orange: true },
    { id: '올빼미', scale: .40, body: '#b49b72', wing: '#8b7657', breast: '#e8dfcc', owl: true },
    { id: '앵무새', scale: .39, body: '#328c59', wing: '#176f49', breast: '#79b96a', parrot: true, hooked: true }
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
      alpaca: ['#fff4dd', '#e4d1a9', '#8b7554'], horse: ['#e9c49c', '#aa7049', '#3c2c25'],
      deer: ['#f4dfb4', '#bc8554', '#684536'], moose: ['#c9a17a', '#876044', '#473328'],
      bear: ['#c89b72', '#906546', '#513a2c'], panda: ['#f8f4ea', '#eee9df', '#30312e'],
      redPanda: ['#e4a16c', '#c66d42', '#674237'], koala: ['#deded8', '#a8aaa4', '#555958'],
      sloth: ['#d5c19b', '#a68a68', '#594a3b'], hedgehog: ['#dec69c', '#b99a70', '#5e4835'],
      squirrel: ['#e7aa72', '#c17b45', '#67402a'], beaver: ['#cda47d', '#9b704f', '#5a4030'],
      skunk: ['#626565', '#343738', '#1e2223'], meerkat: ['#e6c28c', '#c3905c', '#694c33'],
      capybara: ['#d1ad88', '#ae835e', '#634a37'], kangaroo: ['#e0a372', '#b7774c', '#65422e'],
      penguin: ['#646c72', '#384047', '#24292d'], duck: ['#c8aa61', '#997b42', '#3f5538'],
      swan: ['#fffdf7', '#f0ede3', '#918c80'], flamingo: ['#f5b6a9', '#e28b85', '#9c5b59'],
      peacock: ['#58aaa4', '#26777a', '#17484d'], frog: ['#bad28a', '#87a85f', '#4d6846'],
      polarBear: ['#fffdf6', '#edece5', '#8d918e'], hyena: ['#e1c296', '#bb9365', '#5f4a38'],
      wolf: ['#d7d4c8', '#989a92', '#454a4b'], mole: ['#b79b87', '#756052', '#44362e']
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
    const legDefs = ['penguin', 'duck', 'swan', 'flamingo', 'peacock'].includes(kind)
      ? [{ x: 8, phase: 0, near: false }, { x: 14, phase: .5, near: true }]
      : kind === 'crocodile'
      ? [{ x: -29, phase: 0, near: false }, { x: -20, phase: .5, near: true }, { x: 20, phase: .5, near: false }, { x: 31, phase: 0, near: true }]
      : kind === 'elephant'
        ? [{ x: -25, phase: 0, near: false }, { x: -15, phase: .5, near: true }, { x: 10, phase: .5, near: false }, { x: 20, phase: 0, near: true }]
        : kind === 'kangaroo'
          ? [{ x: -23, phase: 0, near: false, top: -15 }, { x: -13, phase: .5, near: true, top: -16 }, { x: 9, phase: .5, near: false, top: -23 }, { x: 16, phase: 0, near: true, top: -23 }]
          : [{ x: -22, phase: 0, near: false }, { x: -14, phase: .5, near: true }, { x: 10, phase: .5, near: false }, { x: 18, phase: 0, near: true }];

    // Hind limbs are placed first; each of the four feet keeps its own ground contact.
    const legWidth = kind === 'elephant' ? 8 : kind === 'giraffe' || kind === 'deer' || kind === 'moose' || kind === 'flamingo' ? 2.8 : kind === 'crocodile' ? 3.4 : kind === 'bear' || kind === 'polarBear' ? 5 : 3.5;
    for (const leg of legDefs) {
      const progress = (gaitCycle + leg.phase) % 1, stride = kind === 'elephant' ? 4.8 : kind === 'crocodile' ? 3 : kind === 'kangaroo' && leg.x < 0 ? 8 : 4;
      let travel, lift = 0;
      if (progress < .64) travel = stride * (1 - progress / .64 * 2);
      else { const swing = (progress - .64) / .36; travel = -stride + stride * 2 * swing; lift = Math.sin(Math.PI * swing) * (kind === 'elephant' ? 2 : 3); }
      const kneeX = leg.x + travel * .48, footX = leg.x + travel;
      ctx.save(); ctx.globalAlpha = leg.near ? 1 : .68;
      ctx.strokeStyle = leg.near ? dark : '#62645d'; ctx.lineWidth = legWidth;
      const top = leg.top ?? -17;
      ctx.beginPath(); ctx.moveTo(leg.x, top);
      ctx.quadraticCurveTo(leg.x + travel * .12, (top - 17) * .52, kneeX, -8 - lift * .2);
      ctx.quadraticCurveTo(footX + travel * .1, -4 - lift, footX, -1 - lift); ctx.stroke();
      line(footX - .6, -4 - lift, footX + 2.5, -4 - lift, leg.near ? highlight : '#9b9a8d', .7);
      if (kind === 'elephant') ellipse(footX + 1.2, -1.3 - lift, 5.5, 2.8, leg.near ? '#77898a' : '#667778');
      else if (['giraffe', 'zebra', 'cow', 'lion', 'cheetah', 'horse', 'deer', 'moose'].includes(kind)) ellipse(footX + 1.1, -1.1 - lift, 2.6, 1.5, '#463d35');
      else ellipse(footX + 1.1, -1.1 - lift, 2.2, 1.3, leg.near ? dark : '#555952');
      if (kind === 'mole' && leg.near) for (let claw = 0; claw < 3; claw++) line(footX + 2, -1 + claw * .35, footX + 4.5, -.5 + claw * .35, '#d4b19c', .7);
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
    else if (kind === 'beaver') { ctx.quadraticCurveTo(-37, -18 + step, -52, -12); ctx.stroke(); ctx.fillStyle = '#594335'; ctx.beginPath(); ctx.ellipse(-53, -10, 10, 5, -.28, 0, TAU); ctx.fill(); }
    else if (kind === 'horse') { ctx.quadraticCurveTo(-34, -28 + step * 3, -43, -14 + step * 4); ctx.stroke(); ellipse(-43, -14 + step * 4, 2, 4, '#3c2c25'); }
    else if (kind === 'kangaroo') { ctx.quadraticCurveTo(-34, -12 + step, -53, -3); ctx.stroke(); }
    else if (kind === 'squirrel' || kind === 'redPanda' || kind === 'skunk' || kind === 'fox' || kind === 'raccoon') {
      const tailX = kind === 'squirrel' || kind === 'redPanda' ? -48 : -47;
      ctx.quadraticCurveTo(-36, -38 + step * 2, tailX, -25 + step * 3); ctx.stroke();
      ellipse(tailX, -25 + step * 3, kind === 'squirrel' ? 12 : 9, kind === 'skunk' ? 7 : 8, kind === 'fox' ? '#f0e7d7' : kind === 'skunk' ? '#25292a' : body);
      if (kind === 'skunk') { ctx.strokeStyle = '#e8e5dc'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(-54, -25 + step * 3); ctx.quadraticCurveTo(-48, -31 + step * 3, -40, -27 + step * 3); ctx.stroke(); }
      if (kind === 'redPanda' || kind === 'raccoon') for (let i = 0; i < 3; i++) line(tailX - 7 + i * 4, -28 + step * 3, tailX - 5 + i * 4, -22 + step * 3, '#e4d9c9', 1.7);
    }
    else if (kind === 'peacock') { ctx.quadraticCurveTo(-36, -33 + step, -49, -22); ctx.stroke(); }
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
    } else if (kind === 'swan' || kind === 'flamingo') {
      ellipse(-5, -20, 27, 15, coat); ellipse(-20, -22, 10, 7, kind === 'swan' ? '#fbfaf4' : '#f2b0a0');
      const neckSwing = Math.sin(time * .0012 + animal.phase) * 1.5;
      ctx.strokeStyle = body; ctx.lineWidth = kind === 'flamingo' ? 7 : 8; ctx.beginPath();
      ctx.moveTo(13, -20); ctx.bezierCurveTo(24, -29, 25 + neckSwing, -43, 29 + neckSwing, -48); ctx.stroke();
      ellipse(30 + neckSwing, -49, 7, 5, coat);
      if (kind === 'flamingo') { line(34 + neckSwing, -48, 42 + neckSwing, -47, '#a84f43', 2); }
    } else if (kind === 'penguin') {
      ellipse(-3, -21, 23, 24, '#202a31'); ellipse(3, -20, 15, 21, '#f2eee4');
      const flipper = Math.sin(gait) * .07; ctx.save(); ctx.translate(-18, -27); ctx.rotate(flipper);
      path(() => { ctx.moveTo(0, 0); ctx.quadraticCurveTo(-10, 8, -4, 21); ctx.quadraticCurveTo(3, 19, 5, 5); }, '#29343b'); ctx.restore();
    } else if (kind === 'duck') {
      ellipse(-3, -20, 25, 14, coat); ellipse(-15, -17, 13, 8, '#e5d2a0');
      path(() => { ctx.moveTo(-1, -28); ctx.quadraticCurveTo(5, -36, 10, -28); }, '#2c5544');
    } else if (kind === 'peacock') {
      ellipse(-4, -20, 23, 16, coat); ellipse(-18, -21, 10, 7, '#4a9b89');
      for (let i = 0; i < 7; i++) { const x = -34 + i * 5.4; line(x, -36, x - 4, -51 + Math.abs(3 - i) * 2, '#276b70', 2.4); ellipse(x - 4, -50 + Math.abs(3 - i) * 2, 2.3, 3, i % 2 ? '#ddb96e' : '#419a8c'); }
    } else if (kind === 'frog') {
      ellipse(-4, -20, 21, 13, coat); ellipse(-16, -17, 12, 9, '#a7c475');
      ellipse(-22, -12, 9, 8, '#7d9e54');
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
      if (kind === 'deer') for (let i = 0; i < 9; i++) ellipse(-24 + (i % 5) * 9, -29 + Math.floor(i / 5) * 8, 1.3, 1.5, '#f7e5c1');
      if (kind === 'hyena') for (let i = 0; i < 14; i++) ellipse(-28 + (i % 7) * 8, -29 + Math.floor(i / 7) * 11, 1.3, 1.4, '#574432');
      if (kind === 'skunk') {
        ctx.strokeStyle = '#eeece3'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-28, -29); ctx.quadraticCurveTo(-8, -36, 7, -29); ctx.stroke();
      }
      if (kind === 'panda') { ellipse(-21, -27, 6, 8, '#292b2a'); ellipse(7, -15, 6, 8, '#292b2a'); }
      if (kind === 'horse') {
        ctx.strokeStyle = '#3c2c25'; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(8, -31); ctx.quadraticCurveTo(0, -40, 13, -43); ctx.stroke();
        for (let i = 0; i < 6; i++) line(-28 + i * 5, -30, -31 + i * 5, -22, '#3c2c25', 1.2);
      }
      if (kind === 'beaver') { ellipse(19, -18, 9, 6, '#b9916d'); line(23, -20, 27, -20, '#f0dfb9', 1.5); }
      if (kind === 'mole') { ellipse(-19, -16, 16, 10, '#897263'); ellipse(20, -17, 12, 9, '#917b6a'); }
      if (kind === 'frog') {
        ellipse(-18, -15, 9, 8, '#7d9e55');
        ctx.strokeStyle = '#627e49'; ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(-23, -7); ctx.quadraticCurveTo(-33, -2, -37, -7); ctx.moveTo(-19, -8); ctx.quadraticCurveTo(-28, 1, -33, 0); ctx.stroke();
      }
      if (kind === 'penguin') {
        ellipse(-3, -18, 12, 19, '#f6f2e9');
        ctx.save(); ctx.translate(-21, -25); ctx.rotate(Math.sin(gait) * .06); ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-8, 8, -3, 17); ctx.quadraticCurveTo(3, 16, 5, 5); ctx.fillStyle = '#242d33'; ctx.fill(); ctx.restore();
      }
      if (kind === 'duck') { ellipse(-4, -20, 12, 8, '#e0c578'); ellipse(7, -25, 10, 7, '#496c4c'); }
      if (kind === 'capybara') { ellipse(16, -17, 10, 7, '#c5a17b'); ellipse(-17, -22, 7, 6, '#bd9871'); }
      if (kind === 'kangaroo') {
        ellipse(-14, -20, 13, 12, coat); ellipse(7, -19, 9, 11, coat);
        path(() => { ctx.moveTo(-11, -14); ctx.quadraticCurveTo(0, -22, 10, -15); ctx.lineTo(8, -9); ctx.quadraticCurveTo(-2, -8, -10, -11); }, '#dbaf89');
        line(8, -19, 12 + step * 2, -10, dark, 2.6); line(14, -19, 19 - step * 2, -9, body, 2.6);
      }
      if (kind === 'peacock') {
        for (let i = 0; i < 5; i++) { const x = -30 + i * 5.5; line(x, -34, x - 2, -47 + Math.abs(2 - i) * 2, '#276b70', 1.4); ellipse(x - 2, -47 + Math.abs(2 - i) * 2, 2, 2.6, i % 2 ? '#c7a65b' : '#3e9b8e'); }
      }
      if (kind === 'redPanda') { ellipse(-11, -18, 14, 7, '#eadcc9'); }
      if (kind === 'sloth') { ellipse(-16, -21, 9, 10, '#b9a481'); }
      if (kind === 'hedgehog') {
        for (let i = 0; i < 14; i++) { const x = -27 + i * 4.2; line(x, -27 - (i % 3), x - 1, -35 - (i % 2) * 2, '#796143', 1); }
      }
      if (kind === 'cheetah') for (let i = 0; i < 19; i++) ellipse(-20 + (i % 7) * 6.2, -28 + Math.floor(i / 7) * 7, 1, 1.25, '#49392e');
      if (kind === 'raccoon') {
        ctx.save(); ctx.translate(-44, -28); ctx.rotate(step * .08);
        ellipse(-2, 0, 10, 5, '#514e49'); ellipse(-2, -6, 8, 4, '#8c8980'); ellipse(-2, 6, 8, 4, '#b5b1a5'); ctx.restore();
      }
      if (kind === 'fox') { ellipse(-6, -16, 17, 8, '#f3e8d5'); }
      if (kind === 'otter') { ellipse(1, -14, 17, 7, '#d8c2a6'); }
      if (kind === 'horse') {
        ellipse(10, -20, 12, 14, coat);
        ctx.strokeStyle = '#382a25'; ctx.lineWidth = 3.8; ctx.beginPath(); ctx.moveTo(5, -30); ctx.quadraticCurveTo(1, -39, 17, -42); ctx.stroke();
        for (let i = 0; i < 5; i++) line(2 + i * 3, -30 - i * .5, 1 + i * 3, -25, '#3c2c25', 1.2);
      }
      if (kind === 'bear' || kind === 'polarBear') { ellipse(-15, -27, 13, 10, coat); ellipse(7, -24, 13, 12, coat); }
      if (kind === 'panda') { ellipse(-23, -23, 8, 8, '#292b2b'); ellipse(7, -15, 8, 9, '#30312e'); }
      if (kind === 'redPanda') { ellipse(-9, -15, 15, 6, '#e8d9c8'); }
      if (kind === 'sloth') {
        // Sloths hang their long forelimbs low and move them in slow opposing arcs.
        const reach = Math.sin(gait * .48) * 2.4;
        line(8, -23, 13 + reach, -2, '#967c5c', 5); line(16, -21, 21 - reach, -2, '#a48a68', 4.5);
        for (let i = 0; i < 2; i++) line(13 + i * 6 + (i ? -reach : reach), -3, 15 + i * 6 + (i ? -reach : reach), 1, '#514438', 1.2);
        ellipse(-14, -21, 8, 9, '#b7a17e');
      }
      if (kind === 'hedgehog') {
        for (let i = 0; i < 11; i++) { const x = -27 + i * 4.2; line(x, -27 - (i % 3), x - 2, -35 - (i % 2) * 2, '#786044', 1.1); }
        ellipse(16, -18, 8, 7, '#d5b89c');
      }
      if (kind === 'meerkat') { ellipse(-4, -18, 17, 14, coat); ellipse(-14, -18, 6, 8, '#dfc08d'); }
      if (kind === 'capybara') { ellipse(13, -18, 13, 8, coat); ellipse(-15, -17, 11, 9, '#b89470'); }
      if (kind === 'kangaroo') {
        ellipse(-15, -21, 15, 13, coat); ellipse(4, -20, 10, 11, coat);
        line(8, -22, 12 + Math.sin(gait) * 2, -11, dark, 3); line(14, -22, 18 - Math.sin(gait) * 2, -11, body, 3);
        path(() => { ctx.moveTo(-12, -15); ctx.quadraticCurveTo(-1, -23, 9, -17); ctx.lineTo(5, -10); ctx.quadraticCurveTo(-3, -9, -10, -12); }, '#d9b294');
      }
      if (kind === 'wolf' || kind === 'hyena') {
        ellipse(-18, -19, kind === 'hyena' ? 14 : 10, 9, kind === 'hyena' ? '#a98257' : '#b3b2a8');
        if (kind === 'hyena') for (let i = 0; i < 12; i++) ellipse(-26 + (i % 6) * 7, -26 + Math.floor(i / 6) * 9, 1.1, 1.2, '#594433');
      }
      if (kind === 'mole') { ellipse(-16, -19, 9, 8, '#917867'); ellipse(7, -17, 10, 8, '#8a7160'); }
      if (kind === 'deer' || kind === 'moose') {
        ellipse(12, -16, 10, 9, kind === 'moose' ? '#9b704f' : '#d7b27e');
        if (kind === 'deer') for (let i = 0; i < 7; i++) ellipse(-22 + (i % 4) * 10, -29 + Math.floor(i / 4) * 7, 1.4, 1.5, '#f7e6be');
      }
      if (kind === 'duck') { ellipse(-4, -24, 8, 6, '#557653'); ellipse(-4, -18, 9, 7, '#d7bf70'); }
      if (kind === 'frog') { ellipse(-13, -21, 5, 5, '#bad18c'); ellipse(2, -23, 5, 5, '#bad18c'); }
      if (kind === 'mole') { ellipse(24, -30, 5, 4, '#a78977'); }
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
    const headY = kind === 'giraffe' ? giraffeTop + 1 : kind === 'elephant' ? -36 : kind === 'crocodile' ? -26 : kind === 'alpaca' ? -39 : kind === 'swan' || kind === 'flamingo' ? -49 : kind === 'horse' || kind === 'deer' || kind === 'moose' ? -38 : -33;
    const headX = kind === 'swan' || kind === 'flamingo' ? 30 : kind === 'horse' ? 20 : 17;
    if (!['giraffe', 'elephant', 'crocodile', 'swan', 'flamingo'].includes(kind)) ellipse(headX, headY, kind === 'lion' ? 12 : kind === 'dog' || kind === 'bear' || kind === 'polarBear' ? 12 : 11, kind === 'rabbit' ? 9 : 10, coat);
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
    } else if (kind === 'horse' || kind === 'deer' || kind === 'moose' || kind === 'wolf' || kind === 'hyena') {
      const ear = kind === 'horse' ? '#6b4937' : dark;
      path(() => { ctx.moveTo(9, headY - 3); ctx.lineTo(7, headY - 16); ctx.quadraticCurveTo(15, headY - 12, 16, headY - 2); }, ear);
      path(() => { ctx.moveTo(19, headY - 3); ctx.lineTo(23, headY - 15); ctx.quadraticCurveTo(29, headY - 9, 27, headY - 1); }, ear);
      if (kind === 'deer') {
        ctx.strokeStyle = '#6a4931'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(11, headY - 9); ctx.quadraticCurveTo(4, headY - 20, -1, headY - 20); ctx.moveTo(5, headY - 17); ctx.lineTo(1, headY - 23); ctx.moveTo(22, headY - 9); ctx.quadraticCurveTo(27, headY - 19, 33, headY - 18); ctx.moveTo(29, headY - 16); ctx.lineTo(34, headY - 22); ctx.stroke();
      }
      if (kind === 'moose') {
        ctx.strokeStyle = '#60432f'; ctx.lineWidth = 2.5; ctx.beginPath();
        ctx.moveTo(10, headY - 8); ctx.quadraticCurveTo(2, headY - 20, -4, headY - 20); ctx.lineTo(-10, headY - 26); ctx.moveTo(-4, headY - 20); ctx.lineTo(-12, headY - 18);
        ctx.moveTo(22, headY - 8); ctx.quadraticCurveTo(30, headY - 21, 37, headY - 19); ctx.lineTo(43, headY - 25); ctx.moveTo(36, headY - 19); ctx.lineTo(44, headY - 16); ctx.stroke();
      }
      if (kind === 'horse') { line(8, headY - 10, 5, headY - 17, '#3a2b25', 1.4); line(12, headY - 10, 11, headY - 18, '#3a2b25', 1.2); }
    } else if (kind === 'bear' || kind === 'polarBear' || kind === 'panda' || kind === 'koala' || kind === 'redPanda') {
      const earColor = kind === 'panda' ? '#292b2b' : kind === 'koala' ? '#989c98' : dark;
      ellipse(8, headY - 9, kind === 'koala' ? 8 : 4.8, kind === 'koala' ? 8 : 4.8, earColor);
      ellipse(26, headY - 9, kind === 'koala' ? 8 : 4.8, kind === 'koala' ? 8 : 4.8, earColor);
      if (kind === 'koala') { ellipse(8, headY - 9, 4, 4, '#d4b5aa'); ellipse(26, headY - 9, 4, 4, '#d4b5aa'); }
      if (kind === 'panda') { ellipse(12, headY - 2, 4, 5, '#252626', -.45); ellipse(23, headY - 2, 4, 5, '#252626', .45); }
      if (kind === 'redPanda') { ellipse(11, headY - 2, 4, 4, '#f0e4cf'); ellipse(23, headY - 2, 4, 4, '#f0e4cf'); }
    } else if (kind === 'sloth' || kind === 'hedgehog' || kind === 'squirrel' || kind === 'beaver' || kind === 'skunk' || kind === 'meerkat' || kind === 'capybara' || kind === 'kangaroo' || kind === 'mole') {
      const ear = kind === 'mole' ? '#8e6f60' : kind === 'squirrel' ? '#a96737' : dark;
      if (kind === 'squirrel' || kind === 'kangaroo' || kind === 'meerkat' || kind === 'wolf' || kind === 'hyena') {
        path(() => { ctx.moveTo(8, headY - 5); ctx.lineTo(8, headY - 16); ctx.quadraticCurveTo(16, headY - 12, 17, headY - 3); }, ear);
        path(() => { ctx.moveTo(19, headY - 4); ctx.lineTo(24, headY - 15); ctx.quadraticCurveTo(29, headY - 8, 27, headY - 1); }, ear);
      } else { ellipse(10, headY - 8, 4, 4, ear); ellipse(25, headY - 8, 4, 4, ear); }
      if (kind === 'sloth') { ellipse(13, headY - 1, 4, 4, '#d8c7a8'); ellipse(22, headY - 1, 4, 4, '#d8c7a8'); }
      if (kind === 'hedgehog') { for (let i = 0; i < 9; i++) line(7 + i * 2.3, headY - 9 - (i % 2), 6 + i * 2.3, headY - 15 - (i % 3), '#806345', .8); }
    } else if (kind === 'duck' || kind === 'penguin' || kind === 'peacock') {
      if (kind === 'penguin') { ellipse(11, headY - 8, 3.5, 4, '#20272d'); ellipse(25, headY - 8, 3.5, 4, '#20272d'); }
      else if (kind === 'peacock') { ellipse(11, headY - 2, 3, 4, '#26777a'); ellipse(25, headY - 2, 3, 4, '#26777a'); line(18, headY - 12, 18, headY - 18, '#55a99c', 1.2); ellipse(18, headY - 19, 2, 2, '#d2ae57'); }
      else { ellipse(11, headY - 8, 3, 3, '#2d5243'); ellipse(25, headY - 8, 3, 3, '#2d5243'); }
    } else if (kind === 'frog') {
      ellipse(10, headY - 9, 5, 5, '#bfd58f'); ellipse(25, headY - 9, 5, 5, '#bfd58f');
    } else if (kind === 'swan' || kind === 'flamingo') {
      ellipse(headX, headY, 8, 6, coat);
      path(() => { ctx.moveTo(headX + 6, headY); ctx.quadraticCurveTo(headX + 12, headY - 2, headX + 15, headY + 1); ctx.lineTo(headX + 7, headY + 3); }, kind === 'swan' ? '#d68d43' : '#ad5145');
      if (kind === 'swan') line(headX + 5, headY - 1, headX + 9, headY - 1, '#302e2a', 1);
    } else if (kind === 'horse' || kind === 'deer' || kind === 'moose') {
      ellipse(21, headY + 5, kind === 'horse' ? 8 : 7, 4.5, kind === 'deer' ? '#d6b484' : '#c3a07c');
      if (kind === 'horse') { ellipse(27, headY + 5, 1.5, 1.2, '#3b2c25'); line(11, headY - 1, 13, headY - 8, '#3a2b25', 1); }
      else { ellipse(24, headY + 4, 2, 1.5, kind === 'moose' ? '#4e392c' : '#5d4534'); }
    } else if (kind === 'bear' || kind === 'polarBear') {
      ellipse(24, headY + 3, 7, 5, kind === 'polarBear' ? '#dedbd2' : '#bd9876');
      ellipse(28, headY + 2, 2, 1.8, '#3e322c');
    } else if (kind === 'panda') {
      ellipse(27, headY + 3, 7, 5, '#f1ece1'); ellipse(28, headY + 2, 2, 1.6, '#262827');
    } else if (kind === 'redPanda') {
      ellipse(24, headY + 2, 7, 5, '#eadbc6'); ellipse(28, headY + 2, 1.8, 1.5, '#47332b');
    } else if (kind === 'koala') {
      ellipse(25, headY + 1, 5.5, 6, '#4b5556'); ellipse(26, headY + .4, 3.2, 4, '#3a4142');
    } else if (kind === 'sloth') {
      ellipse(12, headY - 2, 5, 7, '#d1bf9e'); ellipse(22, headY - 2, 5, 7, '#d1bf9e');
      ellipse(12, headY - 2, 1.5, 1.8, '#342f28'); ellipse(22, headY - 2, 1.5, 1.8, '#342f28');
    } else if (kind === 'hedgehog' || kind === 'mole') {
      ellipse(25, headY + 2, 6, 4, kind === 'mole' ? '#a28775' : '#d9b69a');
      ellipse(29, headY + 1, 1.8, 1.5, kind === 'mole' ? '#d59d91' : '#46362d');
    } else if (kind === 'squirrel' || kind === 'meerkat' || kind === 'capybara') {
      ellipse(24, headY + 4, kind === 'capybara' ? 8 : 6, 4, kind === 'capybara' ? '#c09a73' : '#d7ae7f');
      ellipse(28, headY + 3, 1.8, 1.5, '#49352b');
    } else if (kind === 'beaver') {
      ellipse(25, headY + 3, 7, 5, '#b78b65'); ellipse(29, headY + 2, 2, 1.7, '#342a25');
      ctx.fillStyle = '#efe3c6'; roundedBox(25, headY + 5, 3, 4, .8); ctx.fill();
    } else if (kind === 'skunk') {
      ellipse(25, headY + 2, 6, 4.5, '#ebe8df'); ellipse(29, headY + 1, 1.8, 1.5, '#292b2b');
    } else if (kind === 'kangaroo') {
      ellipse(24, headY + 4, 6, 4, '#c99670'); ellipse(28, headY + 3, 1.8, 1.5, '#443126');
    } else if (kind === 'duck' || kind === 'penguin' || kind === 'peacock') {
      const billColor = kind === 'penguin' ? '#e69b48' : kind === 'duck' ? '#d6a33d' : '#e1bd59';
      path(() => { ctx.moveTo(25, headY + 1); ctx.quadraticCurveTo(34, headY - 1, 37, headY + 2); ctx.quadraticCurveTo(34, headY + 5, 25, headY + 4); }, billColor);
    } else if (kind === 'wolf' || kind === 'hyena') {
      ellipse(23, headY + 3, 8, 5, kind === 'hyena' ? '#b58b5d' : '#b9b8ad'); ellipse(29, headY + 2, 1.8, 1.5, '#302d29');
    } else if (kind === 'frog') {
      ctx.beginPath(); ctx.moveTo(10, headY + 5); ctx.quadraticCurveTo(18, headY + 10, 26, headY + 5); ctx.strokeStyle = '#526c43'; ctx.lineWidth = 1; ctx.stroke();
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
    const eyeY = kind === 'giraffe' ? giraffeTop - 1 : kind === 'alpaca' ? -42 : kind === 'swan' || kind === 'flamingo' ? -50 : kind === 'penguin' ? -37 : -35;
      ellipse(eyeX, eyeY, 2.1, 2.3, '#f3eadb'); ellipse(eyeX + .5, eyeY, 1.15, 1.55, '#282a27'); ellipse(eyeX + .85, eyeY - .6, .45, .55, '#fff');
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
    else if (info.parrot) { ctx.lineTo(-37, -8); ctx.lineTo(-34, -2); ctx.lineTo(-39, 7); ctx.lineTo(-14, 5); }
    else if (info.eagle || info.magpie) { ctx.lineTo(-35, -9); ctx.lineTo(-30, 0); ctx.lineTo(-38, 7); ctx.lineTo(-14, 5); }
    else { ctx.lineTo(-27, -5); ctx.lineTo(-28, 6); ctx.lineTo(-13, 4); }
    ctx.closePath(); ctx.fill();
    // Back and belly.
    ctx.fillStyle = info.body; ctx.beginPath(); ctx.ellipse(0, 0, 19, 10, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = info.breast; ctx.beginPath(); ctx.ellipse(6, 4, 10, 5.5, .15, 0, TAU); ctx.fill();
    if (info.parrot) { ctx.fillStyle = '#e3a943'; ctx.beginPath(); ctx.ellipse(8, -2, 8, 6, -.18, 0, TAU); ctx.fill(); ctx.fillStyle = '#258b63'; ctx.beginPath(); ctx.ellipse(2, -2, 6, 8, -.4, 0, TAU); ctx.fill(); }
    if (info.throat) { ctx.fillStyle = info.throat; ctx.beginPath(); ctx.ellipse(11, -1, 5, 4, .3, 0, TAU); ctx.fill(); }
    // Animated feathered wing, drawn as layered vector curves.
    ctx.save(); ctx.translate(-1, -5); ctx.rotate(flap);
    ctx.fillStyle = info.wing; ctx.beginPath(); ctx.moveTo(-9, 0); ctx.quadraticCurveTo(-15, -21, 5, -25); ctx.quadraticCurveTo(2, -14, 13, -7); ctx.quadraticCurveTo(4, -3, -9, 0); ctx.fill();
    ctx.strokeStyle = 'rgba(245,240,227,.45)'; ctx.lineWidth = 1.2;
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-7 + i * 4, -2); ctx.quadraticCurveTo(-2 + i * 3, -12 - i * 3, 2 + i * 2, -20 + i * 2); ctx.stroke(); }
    ctx.restore();
    if (info.parrot) {
      ctx.fillStyle = '#e8c25b'; ctx.beginPath(); ctx.moveTo(3, -13); ctx.quadraticCurveTo(11, -25, 15, -11); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e6a347'; ctx.beginPath(); ctx.moveTo(18, -7); ctx.quadraticCurveTo(30, -10, 27, -2); ctx.quadraticCurveTo(24, 3, 20, 1); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff1d5'; ctx.beginPath(); ctx.arc(14, -10, 3.1, 0, TAU); ctx.fill(); ctx.fillStyle = '#222925'; ctx.beginPath(); ctx.arc(14.6, -10, 1.7, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#e6c45c'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, 7); ctx.lineTo(-1, 12); ctx.moveTo(7, 7); ctx.lineTo(6, 12); ctx.stroke();
      ctx.restore(); return;
    }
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
