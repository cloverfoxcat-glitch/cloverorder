(() => {
  'use strict';

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:40;';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;

  // Add future video characters here; use mode 'flight' for bird videos.
  // No sprite sheet or legacy canvas animal art is loaded.
  const VIDEO_CHARACTERS = [
    { id: '꼬마', speciesKind: 'cat', mode: 'ground', src: './assets/animal-kkoma.webm' },
    { id: '아기 젖소', speciesKind: 'cow', mode: 'ground', src: './assets/animal-cow.webm' },
    { id: '강아지', speciesKind: 'dog', mode: 'ground', src: './assets/animal-dog.webm' },
    { id: '기린', speciesKind: 'giraffe', mode: 'ground', src: './assets/animal-giraffe.webm' },
    { id: '코끼리', speciesKind: 'elephant', mode: 'ground', src: './assets/animal-elephant.webm' },
    { id: '사자', speciesKind: 'lion', mode: 'ground', src: './assets/animal-lion.webm' }
  ];
  const TAU = Math.PI * 2;
  const RETURN_DELAY = 300000;
  const particleTypes = [
    { name: '벚꽃', color: '#eaa9b9' }, { name: '클로버', color: '#80ad7d' },
    { name: '눈꽃', color: '#d7eaf2' }, { name: '낙엽', color: '#c98954' }
  ];
  const characterLines = {
    '꼬마': ['정선님, 저 여기 있어요~', '정선님 주문장 확인 중!'],
    '아기 젖소': ['아니~', '여기좀 봐봐요~~', '소현님, 저 왔어요!'],
    '강아지': ['산책하는 기분이에요', '살금살금 지나가요'],
    '기린': ['위에서 주문장 볼래요', '어... 금액이?'],
    '코끼리': ['조심조심 지나갈게요', '천천히 갈게요'],
    '사자': ['살금살금 지나가요', '여긴 조용하네']
  };

  let width = 1, height = 1, ratio = 1;
  let particles = [], queue = [], lastCharacter = '', actor = null;
  let frame = 0, loopRunning = false, lastTime = 0, logicalNow = 0;
  let isMuted = false, returningAt = 0, wakeTimer = 0, mouseGraceUntil = 0, lastMouse = null;
  let hasUserInteracted = false, lastDateActivationAt = -Infinity;
  let bursts = [], traces = [], speech = [];

  const rand = (min, max) => min + Math.random() * (max - min);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const shuffle = items => {
    const result = items.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    if (result.length > 1 && result[0].id === lastCharacter) [result[0], result[1]] = [result[1], result[0]];
    return result;
  };

  function dateBadgeFromTarget(target) {
    if (!(target instanceof Element)) return null;
    const badge = target.closest('.date-pill#today');
    if (!badge || !/^\d{4}\.\d{1,2}\.\d{1,2}(?:\s+[가-힣]{1,3})?$/.test((badge.textContent || '').trim())) return null;
    return badge;
  }

  function makeParticles() {
    particles = [];
    const groupSizes = shuffle([6, 6, 6, 6, 6, 6, 7, 7, 7, 7]);
    groupSizes.forEach((count, group) => {
      const clusterX = rand(-20, width + 20), clusterY = rand(-height, height);
      for (let i = 0; i < count; i++) {
        const type = particleTypes[Math.floor(Math.random() * particleTypes.length)];
        particles.push({ x: clusterX + rand(-45, 45), y: clusterY + rand(-45, 45),
          baseX: clusterX + rand(-30, 30), size: rand(2.7, 5.4), color: type.color, kind: type.name,
          speed: rand(.012, .032), sway: rand(5, 23), phase: rand(0, TAU), turn: rand(-.5, .5), group });
      }
    });
  }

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

  function roundedBox(x, y, w, h, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function drawParticle(p, time) {
    const sway = Math.sin(time * .00045 + p.phase) * p.sway;
    ctx.save();
    ctx.translate(p.x + sway, p.y);
    ctx.rotate(p.turn + Math.sin(time * .0006 + p.phase) * .55);
    ctx.fillStyle = p.color;
    if (p.kind === '벚꽃') {
      for (let i = 0; i < 5; i++) {
        ctx.save(); ctx.rotate(i * TAU / 5); ctx.beginPath(); ctx.ellipse(0, -p.size, p.size * .45, p.size, 0, 0, TAU); ctx.fill(); ctx.restore();
      }
    } else if (p.kind === '클로버') {
      for (let i = 0; i < 4; i++) {
        ctx.save(); ctx.rotate(i * Math.PI / 2); ctx.beginPath(); ctx.ellipse(0, -p.size * .6, p.size * .48, p.size * .7, 0, 0, TAU); ctx.fill(); ctx.restore();
      }
    } else if (p.kind === '눈꽃') {
      ctx.lineWidth = .9; ctx.strokeStyle = p.color;
      for (let i = 0; i < 6; i++) { ctx.save(); ctx.rotate(i * Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -p.size * 1.35); ctx.stroke(); ctx.restore(); }
    } else {
      ctx.beginPath(); ctx.moveTo(0, -p.size); ctx.quadraticCurveTo(p.size * 1.3, -p.size * .2, 0, p.size); ctx.quadraticCurveTo(-p.size * 1.3, -p.size * .2, 0, -p.size); ctx.fill();
    }
    ctx.restore();
  }

  function addActor(now, visible = false) {
    if (actor || !VIDEO_CHARACTERS.length) return;
    if (!queue.length) queue = shuffle(VIDEO_CHARACTERS);
    const info = queue.shift();
    lastCharacter = info.id;
    const fromLeft = Math.random() < .5;
    const flying = info.mode === 'flight';
    const minY = flying ? height * .12 : height * .67;
    const maxY = flying ? height * .86 : Math.max(minY, height - 24);
    actor = {
      info, x: visible ? (fromLeft ? width * .18 : width * .82) : (fromLeft ? -72 : width + 72),
      y: rand(minY, maxY), baseY: 0, direction: fromLeft ? 1 : -1, scale: flying ? rand(.42, .52) : rand(.82, 1.02),
      speed: flying ? rand(.032, .043) : rand(.048, .060), phase: rand(0, TAU), video: null, videoReady: false, videoFailed: false,
      eventAt: now, speechAt: now + rand(3000, 8500)
    };
    actor.baseY = actor.y;
    startActorVideo(actor);
  }

  function stopActorVideo(target) {
    const video = target?.video;
    if (!video) return;
    video.pause();
    video.muted = true;
    try { video.currentTime = 0; } catch (_) {}
    video.removeAttribute('src');
    video.load();
    target.video = null;
    target.videoReady = false;
  }

  function retryMuted(target, video) {
    if (target.video !== video || isMuted || document.hidden) return;
    target.mutedFallback = true;
    video.muted = true;
    try { video.play()?.catch(() => {}); } catch (_) {}
  }

  function requestVideoPlayback(target, video) {
    video.volume = 0.5;
    if (target.mutedFallback && !hasUserInteracted) {
      video.muted = true;
      try { video.play()?.catch(() => {}); } catch (_) {}
      return;
    }
    target.mutedFallback = false;
    video.muted = false;
    let playback;
    try { playback = video.play(); }
    catch (error) {
      if (error?.name === 'NotAllowedError' && !hasUserInteracted) retryMuted(target, video);
      return;
    }
    playback?.catch(error => {
      if (error?.name === 'NotAllowedError' && !hasUserInteracted) retryMuted(target, video);
    });
  }

  function startActorVideo(target) {
    if (!target?.info.src || target.video || target.videoFailed || isMuted || document.hidden) return;
    const video = document.createElement('video');
    target.video = video;
    video.loop = true;
    video.muted = false;
    video.volume = 0.5;
    video.playsInline = true;
    video.preload = 'none';
    video.setAttribute('aria-hidden', 'true');
    video.addEventListener('loadeddata', () => {
      if (actor !== target || target.video !== video || isMuted || document.hidden) { stopActorVideo(target); return; }
      target.videoReady = true;
      if (video.paused) requestVideoPlayback(target, video);
    }, { once: true });
    video.addEventListener('error', () => { target.videoFailed = true; stopActorVideo(target); }, { once: true });
    video.src = target.info.src;
    video.load();
    requestVideoPlayback(target, video);
  }

  function drawActor() {
    if (!actor?.videoReady || !actor.video || actor.video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
    const imageWidth = actor.info.mode === 'flight' ? 64 : 112;
    const imageHeight = imageWidth * actor.video.videoHeight / actor.video.videoWidth;
    const gait = actor.info.mode === 'flight' ? Math.sin(logicalNow * .001 + actor.phase) * 12 : Math.sin(logicalNow * .008 + actor.phase) * 1.2;
    ctx.save();
    ctx.translate(actor.x, actor.y + gait * actor.scale);
    ctx.scale(actor.direction * actor.scale, actor.scale);
    ctx.drawImage(actor.video, -imageWidth / 2, -imageHeight, imageWidth, imageHeight);
    ctx.restore();
  }

  function maybeSpeak(now) {
    if (!actor || now < actor.speechAt || Math.random() > .28) return;
    const lines = characterLines[actor.info.id] || [];
    if (!lines.length) return;
    speech.push({ text: lines[Math.floor(Math.random() * lines.length)], actor, start: now, duration: 2600 });
    actor.speechAt = now + rand(14000, 24000);
  }

  function drawSpeech(item, now) {
    const age = now - item.start;
    if (age < 0 || age >= item.duration || item.actor !== actor) return;
    const alpha = clamp(1 - Math.max(0, age - item.duration * .6) / (item.duration * .4), 0, 1);
    const scale = .78 + .22 * clamp(age / 180, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(item.actor.x + item.actor.direction * 15, item.actor.y - 66 * item.actor.scale);
    ctx.scale(scale, scale);
    ctx.font = '600 12px system-ui, sans-serif';
    const w = Math.min(174, ctx.measureText(item.text).width + 20), h = 28;
    roundedBox(-w / 2, -h / 2, w, h, 10);
    ctx.fillStyle = 'rgba(255,255,250,.95)'; ctx.fill();
    ctx.strokeStyle = '#dce7dc'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#40564a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(item.text, 0, 0, w - 12);
    ctx.restore();
  }

  function puffAt(x, y) {
    const color = ['#eab4c1', '#d8e7e9', '#d9c3a0', '#9ab99b'][Math.floor(Math.random() * 4)];
    bursts.push({ x, y, start: logicalNow, life: 360, color,
      dots: Array.from({ length: 5 }, () => ({ angle: rand(0, TAU), speed: rand(.025, .09), size: rand(1.2, 2.7) })) });
  }

  function drawPaw(x, y, alpha) {
    ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = '#819287';
    ctx.beginPath(); ctx.ellipse(x, y, 2, 1.6, 0, 0, TAU); ctx.fill();
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(x - 2 + i * 2, y - 2, .8, 0, TAU); ctx.fill(); }
    ctx.restore();
  }

  function hideForInput(event) {
    const now = performance.now();
    if (['mousedown', 'pointerdown', 'click', 'mousemove'].includes(event.type) && dateBadgeFromTarget(event.target)) return;
    if (event.type === 'mousemove') {
      const x = event.clientX, y = event.clientY;
      if (now < mouseGraceUntil) { lastMouse = { x, y }; return; }
      if (lastMouse && Math.hypot(x - lastMouse.x, y - lastMouse.y) < 3) return;
      lastMouse = { x, y };
    }
    if (!isMuted) {
      particles.forEach(p => puffAt(p.x, p.y));
      if (actor) {
        puffAt(actor.x, actor.y - 24);
        traces.push({ kind: actor.info.speciesKind === 'cow' ? 'cow' : 'paw', x: actor.x, y: actor.y - 42,
          direction: actor.direction, start: logicalNow, duration: actor.info.speciesKind === 'cow' ? 500 : 1000 });
      }
      isMuted = true;
      returningAt = now + RETURN_DELAY;
    } else returningAt = now + RETURN_DELAY;
    stopActorVideo(actor);
    actor = null;
    speech = [];
    startAnimationLoop();
    scheduleReturn();
  }

  function scheduleReturn() {
    if (wakeTimer) clearTimeout(wakeTimer);
    wakeTimer = 0;
    if (!isMuted) return;
    wakeTimer = window.setTimeout(() => {
      wakeTimer = 0;
      if (!isMuted || document.hidden) return;
      if (performance.now() >= returningAt) revealAnimations();
      else scheduleReturn();
    }, Math.max(0, returningAt - performance.now()));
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

  function revealAnimations(allowAudio = false) {
    if (wakeTimer) clearTimeout(wakeTimer);
    wakeTimer = 0;
    isMuted = false;
    returningAt = 0;
    bursts = [];
    traces = [];
    speech = [];
    if (!actor) addActor(logicalNow, true);
    else if (allowAudio && actor.video) requestVideoPlayback(actor, actor.video);
    startAnimationLoop();
  }

  function showFromDate(event) {
    const now = performance.now();
    if (event.type === 'click') event.preventDefault();
    hasUserInteracted = true;
    lastDateActivationAt = now;
    lastMouse = { x: event.clientX, y: event.clientY };
    mouseGraceUntil = now + 1500;
    revealAnimations(true);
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

  function drawBurst(burst, now) {
    const t = clamp((now - burst.start) / burst.life, 0, 1);
    ctx.save(); ctx.globalAlpha = (1 - t) * .65; ctx.strokeStyle = burst.color; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(burst.x, burst.y, 2 + t * 9, 0, TAU); ctx.stroke();
    for (const dot of burst.dots) {
      const d = dot.speed * (now - burst.start);
      ctx.beginPath(); ctx.arc(burst.x + Math.cos(dot.angle) * d, burst.y + Math.sin(dot.angle) * d, dot.size * (1 - t * .65), 0, TAU);
      ctx.fillStyle = burst.color; ctx.fill();
    }
    ctx.restore();
  }

  function drawTraces(now) {
    traces = traces.filter(trace => now - trace.start < trace.duration);
    for (const trace of traces) {
      const progress = clamp((now - trace.start) / trace.duration, 0, 1);
      if (trace.kind === 'cow') {
        ctx.save(); ctx.globalAlpha = (1 - progress) * .6; ctx.fillStyle = '#8f756a';
        ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('아니~', trace.x, trace.y - progress * 12); ctx.restore();
      } else {
        for (let i = 0; i < 3; i++) drawPaw(trace.x + trace.direction * i * 6, trace.y - i * 5, (1 - progress) * .6);
      }
    }
  }

  function draw(now, dt) {
    ctx.clearRect(0, 0, width, height);
    if (isMuted) {
      bursts = bursts.filter(burst => now - burst.start < burst.life);
      bursts.forEach(burst => drawBurst(burst, now));
      drawTraces(now);
      return;
    }
    for (const particle of particles) {
      particle.y += particle.speed * dt;
      particle.x = particle.baseX + Math.sin(now * .00032 + particle.phase) * particle.sway;
      if (actor && Math.hypot(particle.x - actor.x, particle.y - actor.y) < 75) particle.baseX += Math.sign(particle.x - actor.x || 1) * .24 * dt;
      if (particle.y > height + 12) { particle.y = rand(-30, -8); particle.baseX = rand(-20, width + 20); }
      drawParticle(particle, now);
    }
    if (actor) {
      actor.x += actor.direction * actor.speed * dt;
      if (actor.info.mode === 'flight') actor.y = actor.baseY + Math.sin(now * .001 + actor.phase) * height * .035;
      if (actor.info.speciesKind === 'giraffe' && now > actor.speechAt && Math.random() < .001) {
        const line = ['어... 금액이?', '기린도 깜짝!'][Math.floor(Math.random() * 2)];
        speech.push({ text: line, actor, start: now, duration: 2400 });
        actor.speechAt = now + rand(16000, 28000);
      } else maybeSpeak(now);
      drawActor();
      if (actor.x < -90 || actor.x > width + 90) {
        stopActorVideo(actor);
        actor = null;
        nextAnimalAt = now + rand(1000, 3000);
      }
    } else if (now >= nextAnimalAt) addActor(now);
    speech = speech.filter(item => now - item.start < item.duration && item.actor === actor);
    speech.forEach(item => drawSpeech(item, now));
  }

  function tick(time) {
    if (!loopRunning) return;
    if (document.hidden) { stopAnimationLoop(); return; }
    const stamp = time || performance.now();
    const dt = lastTime ? Math.min(40, stamp - lastTime) : 16;
    lastTime = stamp;
    logicalNow += dt;
    if (!isMuted && !actor && !nextAnimalAt) nextAnimalAt = logicalNow + 1200;
    draw(logicalNow, dt);
    if (isMuted) {
      if (bursts.length || traces.length) frame = requestAnimationFrame(tick);
      else { stopAnimationLoop(); scheduleReturn(); }
    } else frame = requestAnimationFrame(tick);
  }

  const markUserInteracted = event => { if (event.isTrusted) hasUserInteracted = true; };
  document.addEventListener('pointerdown', markUserInteracted, true);
  document.addEventListener('click', markUserInteracted, true);
  document.addEventListener('keydown', markUserInteracted, true);
  document.addEventListener('click', handleDateBadgeCapture, true);
  document.addEventListener('mousedown', handleDateBadgeCapture, true);
  document.addEventListener('pointerdown', handleDateBadgeCapture, true);
  document.addEventListener('mousemove', handleDateBadgeCapture, true);
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('mousemove', hideForInput, { passive: true });
  window.addEventListener('mousedown', hideForInput, { passive: true });
  window.addEventListener('pointerdown', hideForInput, { passive: true });
  window.addEventListener('click', hideForInput, { passive: true });
  window.addEventListener('wheel', hideForInput, { passive: true });
  window.addEventListener('keydown', hideForInput, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopAnimationLoop();
      stopActorVideo(actor);
      return;
    }
    if (isMuted && performance.now() >= returningAt) revealAnimations();
    else if (isMuted) { if (bursts.length || traces.length) startAnimationLoop(); scheduleReturn(); }
    else { if (actor) startActorVideo(actor); startAnimationLoop(); }
  });

  queue = shuffle(VIDEO_CHARACTERS);
  resize();
  nextAnimalAt = logicalNow + 1200;
  startAnimationLoop();
})();
