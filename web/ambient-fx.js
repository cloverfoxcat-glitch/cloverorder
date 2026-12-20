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
    { id: '앵무새', scale: .39, body: '#328c59', wing: '#176f49', breast: '#79b96a', parrot: true, hooked: true },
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
    const info = animal.info;
    const kind = info.kind;
    const gait = time * (.0031 + animal.speed * .035) + animal.phase;
    const step = Math.sin(gait);
    const cycle = ((gait / TAU) % 1 + 1) % 1;
    const neck = giraffeNeckFactor(animal, time);
    const palettes = {
      cat:['#f8f5ee','#d0cfca','#777b7c'], cow:['#fff7e8','#e8dbc3','#795b4d'], dog:['#efd1a8','#bd8d60','#73533d'],
      rabbit:['#fff8f3','#e5d8d1','#98857d'], fox:['#f6c080','#d78049','#784733'], tiger:['#f5c978','#d98735','#4b3b30'],
      raccoon:['#dedbd2','#929087','#464643'], sheep:['#fffaf0','#e8dfcf','#645f59'], crocodile:['#b2c48e','#78996a','#465f49'],
      lion:['#f2d28c','#c3924b','#71492e'], giraffe:['#f7d681','#dfa94b','#83592e'], puma:['#dfc19b','#a87a59','#644c3e'],
      cheetah:['#f7d99b','#d4a45e','#624b37'], elephant:['#d5d9d5','#9aa9aa','#5d7071'], zebra:['#fffdf5','#ded9cc','#343b3d'],
      otter:['#d8b898','#9b7257','#533c31'], alpaca:['#fff6e5','#e4d1a9','#8b7554'], horse:['#e9c49c','#aa7049','#3c2c25'],
      deer:['#f4dfb4','#bc8554','#684536'], moose:['#c9a17a','#876044','#473328'], bear:['#c89b72','#906546','#513a2c'],
      panda:['#fbf7ed','#eee9df','#30312e'], redPanda:['#edb27b','#c66d42','#674237'], koala:['#deded8','#a8aaa4','#555958'],
      sloth:['#d5c19b','#a68a68','#594a3b'], hedgehog:['#dec69c','#b99a70','#5e4835'], squirrel:['#efb780','#c17b45','#67402a'],
      beaver:['#cda47d','#9b704f','#5a4030'], skunk:['#626565','#343738','#1e2223'], meerkat:['#edd0a0','#c3905c','#694c33'],
      capybara:['#d1ad88','#ae835e','#634a37'], kangaroo:['#e6ad7f','#b7774c','#65422e'], penguin:['#5b636a','#384047','#24292d'],
      duck:['#d4b96d','#997b42','#3f5538'], swan:['#fffdf7','#f0ede3','#918c80'], flamingo:['#f5b6a9','#e28b85','#9c5b59'],
      peacock:['#58aaa4','#26777a','#17484d'], frog:['#bad28a','#87a85f','#4d6846'], polarBear:['#fffdf6','#edece5','#8d918e'],
      hyena:['#e1c296','#bb9365','#5f4a38'], wolf:['#d7d4c8','#989a92','#454a4b'], mole:['#b79b87','#756052','#44362e']
    };
    const [light, mid, dark] = palettes[kind] || [info.body, info.body, info.dark];
    const water = animal.action === 'spray';
    const body = ctx.createLinearGradient(0, -62, 0, 2);
    body.addColorStop(0, light); body.addColorStop(.52, mid); body.addColorStop(1, dark);
    const ell = (x,y,rx,ry,fill=body,rot=0) => { ctx.fillStyle=fill; ctx.beginPath(); ctx.ellipse(x,y,rx,ry,rot,0,TAU); ctx.fill(); };
    const stroke = (x1,y1,x2,y2,color=dark,w=1) => { ctx.strokeStyle=color; ctx.lineWidth=w; ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke(); };
    const shape = (points, fill, close=true) => { ctx.beginPath(); ctx.moveTo(points[0][0],points[0][1]); for (let i=1;i<points.length;i++) ctx.lineTo(points[i][0],points[i][1]); if(close)ctx.closePath(); ctx.fillStyle=fill; ctx.fill(); };
    const birdsOnGround = ['penguin','duck','swan','flamingo','peacock'].includes(kind);
    ctx.save();
    ctx.translate(animal.x, animal.y - Math.abs(Math.sin(gait*2))*.28);
    ctx.scale(animal.direction*animal.scale, animal.scale);
    ctx.lineCap='round'; ctx.lineJoin='round';

    // Back legs and tail sit behind the torso to keep a clear, natural silhouette.
    const legXs = birdsOnGround ? [-1, 9] : kind==='crocodile' ? [-27,-18,18,28] : [-22,-14,10,18];
    const legs = legXs.map((x,i)=>({x,phase:i%2?.5:0,front:i>=legXs.length/2}));
    for (const leg of legs.filter(l=>!l.front)) drawLeg(leg);
    ctx.strokeStyle=dark; ctx.lineWidth=kind==='crocodile'?7:kind==='elephant'?2:kind==='otter'?5:2.8; ctx.beginPath(); ctx.moveTo(-20,-21);
    if(kind==='lion'){ctx.quadraticCurveTo(-36,-33+step*2,-42,-17);ctx.stroke();ell(-43,-15,4,5,'#4a382b');}
    else if(kind==='cow'){ctx.quadraticCurveTo(-30,-35+step*2,-31,-46);ctx.stroke();ell(-31,-47,2,3,'#493b35');}
    else if(kind==='crocodile'){ctx.quadraticCurveTo(-43,-20,-56,-12);ctx.lineTo(-67,-5);ctx.stroke();}
    else if(kind==='elephant'){ctx.quadraticCurveTo(-29,-12,-32,-5);ctx.stroke();ell(-34,-3,2,3,dark);}
    else if(['fox','raccoon','squirrel','redPanda','skunk'].includes(kind)){ctx.quadraticCurveTo(-36,-38+step*2,-49,-25+step*3);ctx.stroke();ell(-49,-25+step*3,kind==='squirrel'?12:9,kind==='skunk'?7:8,kind==='fox'?'#f0e7d7':mid);if(kind==='raccoon'||kind==='redPanda')for(let i=0;i<3;i++)stroke(-55+i*5,-28+step*3,-53+i*5,-21+step*3,'#e9e1d3',1.5);if(kind==='skunk')stroke(-55,-26,-41,-28,'#eeeae1',2);}
    else if(kind==='horse'){ctx.quadraticCurveTo(-34,-28+step*2,-43,-13);ctx.stroke();ell(-43,-13,2,4,dark);}
    else if(kind==='beaver'){ctx.quadraticCurveTo(-38,-16,-51,-10);ctx.stroke();ell(-55,-9,11,5,'#594335',-.2);}
    else if(kind==='kangaroo'){ctx.quadraticCurveTo(-37,-13,-55,-3);ctx.stroke();}
    else if(kind==='peacock'){ctx.quadraticCurveTo(-38,-32,-50,-22);ctx.stroke();}
    else if(kind==='rabbit'){ctx.quadraticCurveTo(-32,-25,-34,-17);ctx.stroke();ell(-35,-16,4,4,'#faf6f1');}
    else {ctx.quadraticCurveTo(-33,-27+step,-42,-22+step*2);ctx.stroke();}

    // Torso profiles differ by species; long, low reptiles and tall-necked birds are distinct.
    if(kind==='crocodile'){
      ell(-8,-17,35,11,body); shape([[12,-25],[51,-23],[61,-19],[49,-13],[15,-14]],'#8eaa77');
      for(let i=0;i<9;i++)shape([[-25+i*8,-26],[-22+i*8,-31],[-19+i*8,-26]],'#587553');
      for(let i=0;i<7;i++)shape([[25+i*4,-23],[27+i*4,-27],[29+i*4,-23]],'#eee7d5');
    } else if(kind==='elephant'){
      ell(-3,-22,29,19,body); ell(-15,-15,12,8,'#b9c4c1');
      ctx.save();ctx.translate(12,-33);ctx.rotate(Math.sin(time*.0015+animal.phase)*.13);ell(0,-3,22,20,'#718486',-.35);ell(2,-3,17,16,'#b4bfbd',-.35);ctx.restore();
    } else if(kind==='giraffe'){
      ell(-5,-19,26,14,body); const top=-50-(neck-1)*44, neckH=35+(neck-1)*44;
      ctx.fillStyle=body;roundedBox(8,top,14,neckH,6);ctx.fill();
      for(let i=0;i<7;i++){const y=-17-i*(neckH-5)/7,x=i%2?11:17;ell(x,y,3,3,'#a66e35');}
    } else if(kind==='swan'||kind==='flamingo'){
      ell(-5,-20,27,15,body);ell(-20,-22,10,7,light);
      const sway=Math.sin(time*.0011+animal.phase)*1.3;ctx.strokeStyle=mid;ctx.lineWidth=kind==='flamingo'?7:8;ctx.beginPath();ctx.moveTo(13,-20);ctx.bezierCurveTo(24,-29,25+sway,-43,29+sway,-48);ctx.stroke();
    } else if(kind==='penguin'){
      ell(-2,-21,23,24,'#202a31');ell(3,-20,14,20,'#f2eee4');
      ctx.save();ctx.translate(-18,-25);ctx.rotate(Math.sin(gait)*.08);shape([[0,0],[-10,9],[-5,20],[3,15]],'#29343b');ctx.restore();
    } else if(kind==='duck'){
      ell(-3,-20,24,14,body);ell(-14,-17,12,8,'#e5d2a0');shape([[-1,-28],[5,-34],[10,-28]],'#35604a');
    } else if(kind==='peacock'){
      ell(-4,-20,23,16,body);ell(-18,-21,10,7,'#4a9b89');
      for(let i=0;i<7;i++){const x=-34+i*5.4;stroke(x,-34,x-4,-50+Math.abs(3-i)*2,'#276b70',2.2);ell(x-4,-50+Math.abs(3-i)*2,2.4,3,i%2?'#d9b85f':'#419a8c');}
    } else if(kind==='frog'){
      ell(-4,-19,21,13,body);ell(-19,-15,9,8,mid);ell(-18,-11,7,6,mid);
      ctx.strokeStyle=dark;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(-18,-7);ctx.quadraticCurveTo(-28,0,-34,-4);ctx.moveTo(-12,-7);ctx.quadraticCurveTo(-20,2,-25,0);ctx.stroke();
    } else {
      const widths={rabbit:24,zebra:27,otter:27,capybara:25,bear:27,polarBear:28,moose:27};
      ell(-3,-19,widths[kind]||23,kind==='bear'||kind==='polarBear'?16:14,body);
      ell(-17,-20,kind==='kangaroo'?13:10,kind==='meerkat'?14:11,body);
      ell(10,-21,11,11,body);
      if(kind==='cow'){shape([[-20,-27],[-12,-31],[-4,-27],[-7,-20],[-17,-19]],'#795b4d');shape([[4,-18],[12,-22],[19,-17],[15,-11],[7,-12]],'#795b4d');}
      if(kind==='tiger'||kind==='zebra'){for(let i=0;i<(kind==='zebra'?8:6);i++){const x=-25+i*(kind==='zebra'?6.5:8);ctx.beginPath();ctx.moveTo(x,-31);ctx.quadraticCurveTo(x+4,-23,x+2,-12);ctx.strokeStyle=dark;ctx.lineWidth=kind==='zebra'?2.5:2;ctx.stroke();}}
      if(kind==='deer')for(let i=0;i<10;i++)ell(-23+(i%5)*8,-29+Math.floor(i/5)*8,1.2,1.5,'#f7e5c1');
      if(kind==='hyena')for(let i=0;i<12;i++)ell(-27+(i%6)*8,-29+Math.floor(i/6)*10,1.3,1.5,'#574432');
      if(kind==='skunk'){ctx.strokeStyle='#eeeae1';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(-28,-29);ctx.quadraticCurveTo(-8,-36,7,-29);ctx.stroke();}
      if(kind==='panda'){ell(-21,-27,6,8,'#292b2a');ell(7,-15,6,8,'#292b2a');}
      if(kind==='horse'){ctx.strokeStyle=dark;ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(8,-31);ctx.quadraticCurveTo(0,-42,15,-43);ctx.stroke();for(let i=0;i<5;i++)stroke(-27+i*5,-30,-30+i*5,-23,dark,1.2);}
      if(kind==='lion'){ell(11,-28,21,20,'#a96d32');for(let i=0;i<12;i++){const a=i*TAU/12;ell(11+Math.cos(a)*18,-28+Math.sin(a)*17,5,7,i%2?'#c68c3c':'#9e632e',a);}ell(16,-28,12,13,'#e8bd74');}
      if(kind==='alpaca'||kind==='sheep'){for(let i=0;i<(kind==='sheep'?14:11);i++){const a=i*TAU/(kind==='sheep'?14:11);ell(-3+Math.cos(a)*17,-20+Math.sin(a)*10,5,5,i%3?body:light);}}
      if(kind==='hedgehog')for(let i=0;i<15;i++)stroke(-28+i*4,-27-(i%3),-30+i*4,-37-(i%2)*2,'#796143',1.1);
      if(kind==='kangaroo'){ell(-13,-16,12,8,'#d9b294');stroke(9,-20,13,-10,dark,3);stroke(16,-20,20,-10,mid,3);}
      if(kind==='sloth'){const reach=Math.sin(gait*.45)*2;stroke(7,-23,12+reach,-2,'#967c5c',5);stroke(16,-21,21-reach,-2,'#a48a68',4.5);}
      if(kind==='mole'){ell(-16,-17,11,8,'#897263');ell(21,-16,12,8,'#917b6a');}
      if(kind==='beaver'){ell(14,-17,9,6,'#b9916d');stroke(21,-19,25,-19,'#f0dfb9',1.5);}
      if(kind==='capybara'){ell(13,-17,12,7,'#c5a17b');ell(-17,-22,7,5,'#bd9871');}
      if(kind==='redPanda'){ell(-9,-15,15,6,'#eadcc9');}
      if(kind==='duck'){ell(5,-25,10,7,'#496c4c');}
      if(kind==='koala'){ell(9,-28,8,8,'#989c98');ell(25,-28,8,8,'#989c98');}
      if(kind==='polarBear'){ell(-16,-28,12,8,'#fffdf6');}
    }

    // Near legs complete a four-limb walk. Ground birds keep two short legs.
    for (const leg of legs.filter(l=>l.front)) drawLeg(leg);

    // Head, muzzle, ears, horns and species markings are individually recognizable.
    const hx=kind==='swan'||kind==='flamingo'?30:kind==='horse'?20:kind==='crocodile'?19:17;
    const hy=kind==='giraffe'?-50-(neck-1)*44:kind==='elephant'?-36:kind==='crocodile'?-26:kind==='swan'||kind==='flamingo'?-49:kind==='horse'||kind==='deer'||kind==='moose'?-38:kind==='alpaca'?-39:-33;
    if(!['crocodile','elephant','swan','flamingo'].includes(kind)) ell(hx,hy,kind==='lion'?12:11,kind==='rabbit'?9:10,body);
    if(['cat','fox','raccoon','puma','cheetah','tiger'].includes(kind)){
      const ear=kind==='cat'?'#b6b1a7':kind==='fox'?'#b65f37':dark;
      shape([[8,-37],[8,-49],[17,-38]],ear);shape([[19,-37],[24,-48],[28,-35]],ear);
      if(kind==='cat'||kind==='fox'){ell(12,-41,2,4,'#d9a8a4');ell(23,-40,2,4,'#d9a8a4');}
    } else if(kind==='cow'){
      shape([[7,-37],[2,-39],[5,-33],[11,-34]],'#c89b83');shape([[22,-37],[30,-39],[27,-33],[22,-34]],'#c89b83');
      shape([[10,-41],[8,-46],[16,-42]],'#eadbc4');shape([[19,-42],[23,-46],[25,-40]],'#eadbc4');
    } else if(kind==='dog'){
      ctx.save();ctx.translate(9,-37);ctx.rotate(Math.sin(gait+.4)*.07);shape([[-1,-2],[-10,5],[-5,13],[4,5]],'#80583d');ctx.restore();
    } else if(kind==='rabbit'){
      ctx.save();ctx.translate(11,-38);ctx.rotate(Math.sin(gait*.5)*.06);shape([[-3,0],[-7,-20],[-1,-28],[4,0]],'#d3b7ae');shape([[7,0],[5,-19],[12,-25],[14,1]],'#cdb0a8');shape([[-1,-2],[-3,-16],[0,-22],[3,-2]],'#e9b8b9');shape([[9,-2],[8,-15],[12,-20],[12,-1]],'#e9b8b9');ctx.restore();
    } else if(kind==='giraffe'){
      ell(17,hy-1,10,8,body);ell(25,hy+2,7,5,'#d5a54f');stroke(9,hy-5,7,hy-13,dark,2);stroke(20,hy-7,21,hy-14,dark,2);ell(7,hy-14,2.4,2.8,dark);ell(21,hy-15,2.4,2.8,dark);
    } else if(kind==='elephant'){
      ell(19,-34,17,18,'#78898a');ell(21,-36,15,16,body);ell(27,-41,6,6,'#bac4c2');
      ctx.strokeStyle='#657779';ctx.lineWidth=7.5;ctx.beginPath();ctx.moveTo(31,-29);ctx.bezierCurveTo(38,-23,36+Math.sin(time*.002+animal.phase)*2,-15,33,-8);ctx.quadraticCurveTo(31,-3,36,-4);ctx.stroke();
      ctx.strokeStyle='#bdc7c3';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(30,-29);ctx.bezierCurveTo(36,-22,34,-15,31,-9);ctx.stroke();
    } else if(kind==='crocodile'){
      ell(19,-28,8,8,body);ell(39,-23,19,6,'#91aa78');ell(21,-31,2.2,2.2,'#222c27');stroke(29,-17,48,-17,'#456345',.8);
    } else if(kind==='swan'||kind==='flamingo'){
      const sway=Math.sin(time*.0011+animal.phase)*1.3;ell(30+sway,-49,7,5,body);shape([[35+sway,-49],[44+sway,-48],[36+sway,-46]],kind==='swan'?'#d68d43':'#ad5145');
    } else if(kind==='horse'||kind==='deer'||kind==='moose'||kind==='wolf'||kind==='hyena'){
      shape([[9,hy-4],[7,hy-16],[16,hy-3]],dark);shape([[19,hy-3],[23,hy-15],[28,hy-1]],dark);
      if(kind==='deer'||kind==='moose'){ctx.strokeStyle='#60432f';ctx.lineWidth=kind==='moose'?2.5:1.5;ctx.beginPath();ctx.moveTo(11,hy-8);ctx.quadraticCurveTo(3,hy-20,-2,hy-20);ctx.lineTo(-9,hy-26);ctx.moveTo(5,hy-17);ctx.lineTo(1,hy-23);ctx.moveTo(22,hy-8);ctx.quadraticCurveTo(30,hy-21,37,hy-19);ctx.lineTo(43,hy-25);ctx.stroke();}
    } else if(['bear','polarBear','panda','koala','redPanda'].includes(kind)){
      const ear=kind==='panda'?'#292b2b':kind==='koala'?'#989c98':dark;ell(8,hy-9,kind==='koala'?8:5,kind==='koala'?8:5,ear);ell(26,hy-9,kind==='koala'?8:5,kind==='koala'?8:5,ear);
      if(kind==='koala'){ell(8,hy-9,4,4,'#d4b5aa');ell(26,hy-9,4,4,'#d4b5aa');}
      if(kind==='panda'){ell(12,hy-2,4,5,dark,-.4);ell(23,hy-2,4,5,dark,.4);}
    } else if(kind==='alpaca'||kind==='sheep'){
      ell(18,hy-1,8,10,body);ell(9,hy-39,3.5,5,dark);ell(28,hy-39,3.5,5,dark);
    } else if(kind==='sloth'||kind==='hedgehog'||kind==='squirrel'||kind==='beaver'||kind==='skunk'||kind==='meerkat'||kind==='capybara'||kind==='kangaroo'||kind==='mole'){
      const e=kind==='mole'?'#8e6f60':dark;ell(10,hy-8,4,4,e);ell(25,hy-8,4,4,e);
      if(kind==='sloth'){ell(13,hy-1,4,4,'#d8c7a8');ell(22,hy-1,4,4,'#d8c7a8');}
      if(kind==='hedgehog')for(let i=0;i<8;i++)stroke(7+i*2.4,hy-10,6+i*2.4,hy-16-(i%3),dark,.8);
    }
    // Soft muzzle, nostrils, eye glints and species-specific facial markings.
    if(['duck','penguin','peacock'].includes(kind)){
      shape([[25,hy+1],[35,hy-1],[37,hy+2],[26,hy+4]],kind==='penguin'?'#e69b48':kind==='duck'?'#d6a33d':'#e1bd59');
    } else if(kind!=='crocodile'&&kind!=='elephant'&&kind!=='swan'&&kind!=='flamingo'){
      const muzzle=['horse','deer','moose'].includes(kind)?[21,hy+5,7,4.5]:kind==='bear'||kind==='polarBear'?[24,hy+3,7,5]:kind==='panda'?[24,hy+3,7,5]:kind==='wolf'||kind==='hyena'?[23,hy+3,8,5]:kind==='cow'?[24,-28,7,5]:[24,hy+3,6,4];
      ell(...muzzle,kind==='cow'?'#e6a1a0':kind==='panda'?'#f1ece1':kind==='polarBear'?'#dedbd2':'#e5d2b6');
      ell(muzzle[0]+3,muzzle[1]-1,1.8,1.5,kind==='cow'?'#88595a':'#473a32');
    }
    if(kind==='crocodile'){ctx.strokeStyle='#262b25';ctx.lineWidth=1;ctx.beginPath();ctx.arc(20,-31,1.6,0,TAU);ctx.fillStyle='#262b25';ctx.fill();}
    else if(kind!=='elephant'){
      const ex=kind==='cow'||kind==='dog'||kind==='fox'?20:18;
      const ey=kind==='giraffe'?hy-1:kind==='swan'||kind==='flamingo'?-50:kind==='penguin'?-37:hy-2;
      ell(ex,ey,2.2,2.4,'#f3eadb');ell(ex+.5,ey,1.2,1.5,'#282a27');ell(ex+.9,ey-.7,.45,.55,'#fff');
      if(['cat','rabbit','fox'].includes(kind)){ell(13,hy-1,2,2,'#282a27');ell(22,hy-1,2,2,'#282a27');}
    }
    if(kind==='tiger')for(let i=0;i<3;i++)stroke(9+i*7,-40,13+i*6,-34,dark,1.7);
    if(kind==='cheetah')for(let i=0;i<18;i++)ell(-20+(i%7)*6.2,-28+Math.floor(i/7)*7,1,1.25,'#49392e');
    if(kind==='raccoon'){shape([[7,-36],[28,-36],[28,-29],[7,-29]],'#4c4d4b');}
    if(kind==='cat'){stroke(10,-43,16,-39,'#666b6b',1);stroke(20,-39,25,-44,'#666b6b',1);}
    if(kind==='cow'){ctx.beginPath();ctx.moveTo(15,-23);ctx.quadraticCurveTo(18,-20,22,-23);ctx.strokeStyle='#9b625d';ctx.lineWidth=1;ctx.stroke();ell(0,-2,3,3,'#d8ae50');stroke(0,-15,0,-3,'#8a7444',.9);}
    if(kind==='lion'){ell(17,-30,6,7,'#f0d2a0');ell(28,-30,5,5,'#e9c78d');}
    if(kind==='fox'){shape([[8,-28],[22,-23],[15,-18],[7,-21]],'#f0e7d7');}
    if(kind==='zebra')for(let i=0;i<3;i++)stroke(9+i*6,-43,13+i*5,-25,'#343b3d',1.6);
    if(kind==='otter'){ell(21,-30,3,2.1,'#49372f');for(let i=0;i<3;i++)stroke(25,-26+i*2,31,-27+i*2,'#5f5549',.6);}
    if(kind==='puma')ell(20,-27,7,5,'#d4b996');
    if(kind==='dog'){ell(25,-29,2.3,1.8,'#332a25');if(animal.action==='pee'){ctx.strokeStyle='rgba(226,194,116,.8)';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(-12,-4);ctx.quadraticCurveTo(-15,3,-13,4);ctx.stroke();}}
    if(kind==='rabbit'){ell(23,-30,1.5,1.3,'#bd777c');ell(-24,-15,3,3,'#f5efeb');}
    if(kind==='cow'&&animal.accessory) { /* retain small accessories without obscuring the face */ }
    if(kind==='elephant'&&water){ctx.strokeStyle='rgba(104,191,226,.8)';ctx.lineWidth=1.4;ctx.beginPath();ctx.moveTo(36,-4);ctx.quadraticCurveTo(41,-1,45,-8);ctx.stroke();for(let i=0;i<4;i++)ell(42+i*2,-9-(i%2)*4,1,1,'#7bc5e2');}
    if(kind==='cat'&&animal.action==='tap'){stroke(14,-19,24,-28,light,3);ell(25,-29,2.5,2,light);}
    if(kind==='alpaca'&&animal.action==='spit')for(let i=0;i<3;i++)ell(29+i*6,-27+i*2,1.5,1.5,'#a9bd83');
    if(animal.accessory)drawAccessory(animal,ell,stroke,kind==='giraffe'?-50-(neck-1)*44:0);
    ctx.restore();

    function drawLeg(leg){
      const progress=(cycle+leg.phase)%1, stride=kind==='elephant'?4.6:kind==='crocodile'?3:4;
      let swing=0,lift=0;
      if(progress<.64)swing=stride*(1-progress/.64*2);else{const t=(progress-.64)/.36;swing=-stride+stride*2*t;lift=Math.sin(Math.PI*t)*(kind==='elephant'?1.3:2.3);}
      const top=birdsOnGround?-11:-17;
      ctx.save();ctx.globalAlpha=leg.front?1:.68;ctx.strokeStyle=leg.front?dark:'#62645d';
      ctx.lineWidth=kind==='elephant'?7:kind==='giraffe'||kind==='deer'||kind==='moose'||kind==='flamingo'?2.8:kind==='bear'||kind==='polarBear'?5:3.5;
      ctx.beginPath();ctx.moveTo(leg.x,top);ctx.quadraticCurveTo(leg.x+swing*.12,(top-17)*.52,leg.x+swing*.48,-8-lift*.2);ctx.quadraticCurveTo(leg.x+swing,-4-lift,leg.x+swing,-1-lift);ctx.stroke();
      if(birdsOnGround){stroke(leg.x+swing,-2-lift,leg.x+swing+4,-2-lift,kind==='flamingo'?'#c97764':'#c08e4d',1.3);}
      else ell(leg.x+swing+1,-1-lift,kind==='elephant'?5.5:2.3,kind==='elephant'?2.8:1.3,kind==='elephant'?'#77898a':dark);
      if(kind==='mole'&&leg.front)for(let i=0;i<3;i++)stroke(leg.x+swing+2,-1+i*.3,leg.x+swing+4.5,-.5+i*.3,'#d4b19c',.7);
      ctx.restore();
    }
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
