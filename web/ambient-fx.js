(() => {
  'use strict';

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;overflow:visible;clip-path:none;contain:none;pointer-events:none;z-index:40;';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;

  // Add future video characters here; use mode 'flight' for bird videos.
  // No sprite sheet or legacy canvas animal art is loaded.
  const VIDEO_CHARACTERS = [
    { id: '꼬마', speciesKind: 'cat', mode: 'ground', src: './assets/animal-kkoma.webm' },
    { id: '아기 젖소', speciesKind: 'cow', mode: 'ground', src: './assets/animal-cow.webm' },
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
  let width = 1, height = 1, ratio = 1;
  let particles = [], queue = [], lastCharacter = '', actor = null;
  let frame = 0, loopRunning = false, loopGeneration = 0, lastTime = 0, logicalNow = 0, nextAnimalAt = 0;
  let isMuted = false, returningAt = 0, wakeTimer = 0, mouseGraceUntil = 0, lastMouse = null;
  let lastDateActivationAt = -Infinity;

  const rand = (min, max) => min + Math.random() * (max - min);
  const shuffle = items => {
    const result = items.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    if (result.length > 1 && result[0].id === lastCharacter) {
      const nextDifferent = result.findIndex((item, index) => index > 0 && item.id !== lastCharacter);
      if (nextDifferent > 0) [result[0], result[nextDifferent]] = [result[nextDifferent], result[0]];
    }
    for (let i = 1; i < result.length; i++) {
      if (result[i].id !== result[i - 1].id) continue;
      const nextDifferent = result.findIndex((item, index) => index > i && item.id !== result[i - 1].id);
      if (nextDifferent > i) [result[i], result[nextDifferent]] = [result[nextDifferent], result[i]];
    }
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
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (!particles.length) makeParticles();
  }

  function drawParticle(p, time) {
    const sway = Math.sin(time * .00045 + p.phase) * p.sway;
    ctx.save();
    try {
      ctx.translate(p.x + sway, p.y);
      ctx.rotate(p.turn + Math.sin(time * .0006 + p.phase) * .55);
      ctx.fillStyle = p.color;
      if (p.kind === '벚꽃') {
        for (let i = 0; i < 5; i++) {
          ctx.save();
          try { ctx.rotate(i * TAU / 5); ctx.beginPath(); ctx.ellipse(0, -p.size, p.size * .45, p.size, 0, 0, TAU); ctx.fill(); }
          finally { ctx.restore(); }
        }
      } else if (p.kind === '클로버') {
        for (let i = 0; i < 4; i++) {
          ctx.save();
          try { ctx.rotate(i * Math.PI / 2); ctx.beginPath(); ctx.ellipse(0, -p.size * .6, p.size * .48, p.size * .7, 0, 0, TAU); ctx.fill(); }
          finally { ctx.restore(); }
        }
      } else if (p.kind === '눈꽃') {
        ctx.lineWidth = .9; ctx.strokeStyle = p.color;
        for (let i = 0; i < 6; i++) {
          ctx.save();
          try { ctx.rotate(i * Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -p.size * 1.35); ctx.stroke(); }
          finally { ctx.restore(); }
        }
      } else {
        ctx.beginPath(); ctx.moveTo(0, -p.size); ctx.quadraticCurveTo(p.size * 1.3, -p.size * .2, 0, p.size); ctx.quadraticCurveTo(-p.size * 1.3, -p.size * .2, 0, -p.size); ctx.fill();
      }
    } finally { ctx.restore(); }
  }

  function addActor(now, visible = false, allowAudio = false) {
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
      soundEnabled: info.speciesKind === 'cat' || info.speciesKind === 'cow' || allowAudio || Math.random() < .2, videoTimer: 0, playRetryTimer: 0, playRetries: 0,
      playPending: false, forceMutedFallback: false, videoCleanup: false,
      eventAt: now, roarAudio: null, roarFailed: false,
      startOffset: info.speciesKind === 'cat' ? rand(0, 9.8) : 0, startOffsetApplied: info.speciesKind !== 'cat', firstFrameRequested: false
    };
    actor.baseY = actor.y;
    startActorVideo(actor);
  }

  function stopActorVideo(target) {
    const video = target?.video;
    if (target?.videoTimer) clearTimeout(target.videoTimer);
    if (target?.playRetryTimer) clearTimeout(target.playRetryTimer);
    if (target) { target.videoTimer = 0; target.playRetryTimer = 0; target.playPending = false; target.videoCleanup = true; target.video = null; target.videoReady = false; }
    if (video) {
      video.pause();
      video.muted = true;
      try { video.currentTime = 0; } catch (_) {}
      video.removeAttribute('src');
      video.load();
      if (video.parentNode) video.remove();
    }
    stopRoarAudio(target);
  }

  function stopRoarAudio(target) {
    const audio = target?.roarAudio;
    if (!audio) return;
    target.roarAudio = null;
    audio.pause();
    try { audio.currentTime = 0; } catch (_) {}
    audio.removeAttribute('src');
    audio.load();
    if (audio.parentNode) audio.remove();
  }

  function fallbackToVideoAudio(target, video) {
    if (target.video !== video || target.videoCleanup) return;
    target.roarFailed = true;
    stopRoarAudio(target);
    video.volume = .0625;
    video.muted = false;
    requestVideoPlayback(target, video);
  }

  function startLionRoar(target) {
    if (target.info.speciesKind !== 'lion' || !target.soundEnabled || target.roarAudio || target.roarFailed || !target.video) return;
    const audio = new Audio('./assets/lion_roar.mp3');
    target.roarAudio = audio;
    audio.preload = 'auto';
    audio.volume = .0625;
    const fallback = () => { if (target.roarAudio === audio && target.video) fallbackToVideoAudio(target, target.video); };
    audio.addEventListener('error', fallback, { once: true });
    const attemptPlay = () => {
      if (actor !== target || target.roarAudio !== audio || isMuted || document.hidden) return;
      let playback;
      try { playback = audio.play(); }
      catch (error) {
        if (error?.name === 'NotAllowedError') {
          audio.muted = true;
          try { audio.play()?.catch(() => {}); } catch (_) {}
        } else fallback();
        return;
      }
      playback?.catch(error => {
        if (target.roarAudio !== audio || !target.video) return;
        if (error?.name === 'NotAllowedError') {
          audio.muted = true;
          try { audio.play()?.catch(() => {}); } catch (_) {}
        } else fallback();
      });
    };
    audio.addEventListener('canplay', attemptPlay, { once: true });
    audio.load();
    attemptPlay();
  }

  function retryVideoAfterAbort(target, video) {
    if (target.playRetryTimer || target.playRetries >= 2) { failActor(target); return; }
    target.playRetries++;
    target.playRetryTimer = window.setTimeout(() => {
      target.playRetryTimer = 0;
      if (target.video === video && !target.videoCleanup && !isMuted && !document.hidden) requestVideoPlayback(target, video);
    }, 180);
  }

  function retryMuted(target, video) {
    if (target.forceMutedFallback) { failActor(target); return; }
    target.forceMutedFallback = true;
    requestVideoPlayback(target, video);
  }

  function handlePlaybackError(target, video, error) {
    if (target.video !== video || target.videoCleanup) return;
    if (error?.name === 'NotAllowedError') retryMuted(target, video);
    else if (error?.name === 'AbortError') retryVideoAfterAbort(target, video);
    else failActor(target);
  }

  function requestVideoPlayback(target, video) {
    if (!target || target.video !== video || target.videoCleanup || target.playPending || !video.paused || isMuted || document.hidden || !target.startOffsetApplied) return;
    video.volume = .0625;
    video.muted = !target.soundEnabled || target.forceMutedFallback || (target.info.speciesKind === 'lion' && !target.roarFailed);
    let playback;
    target.playPending = true;
    try { playback = video.play(); }
    catch (error) {
      target.playPending = false;
      handlePlaybackError(target, video, error);
      return;
    }
    if (!playback?.then) { target.playPending = false; target.playRetries = 0; return; }
    playback.then(() => {
      if (target.video !== video) return;
      target.playPending = false;
      target.playRetries = 0;
    }, error => {
      if (target.video !== video) return;
      target.playPending = false;
      handlePlaybackError(target, video, error);
    });
  }

  function startActorVideo(target) {
    if (!target?.info.src || target.video || target.videoFailed || isMuted || document.hidden) return;
    const video = document.createElement('video');
    target.video = video;
    target.videoCleanup = false;
    video.loop = true;
    video.muted = !target.soundEnabled || (target.info.speciesKind === 'lion' && !target.roarFailed);
    video.volume = .0625;
    video.playsInline = true;
    video.preload = 'none';
    video.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;visibility:hidden;pointer-events:none;';
    video.setAttribute('aria-hidden', 'true');
    const markVideoReady = () => {
      if (actor !== target || target.video !== video || target.videoCleanup || isMuted || document.hidden) { stopActorVideo(target); return; }
      if (video.seeking || !target.startOffsetApplied || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) return;
      if (!target.firstFrameRequested) {
        target.firstFrameRequested = true;
        const revealAfterFrame = () => {
          if (actor !== target || target.video !== video || target.videoCleanup || isMuted || document.hidden) { stopActorVideo(target); return; }
          if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0 || video.seeking) {
            target.firstFrameRequested = false;
            return;
          }
          if (target.videoTimer) clearTimeout(target.videoTimer);
          target.videoTimer = 0;
          target.videoReady = true;
        };
        let frameCallbackScheduled = false;
        if (typeof video.requestVideoFrameCallback === 'function') {
          try {
            video.requestVideoFrameCallback(() => {
              try { video.requestVideoFrameCallback(revealAfterFrame); }
              catch (_) { requestAnimationFrame(revealAfterFrame); }
            });
            frameCallbackScheduled = true;
          } catch (_) {}
        }
        if (!frameCallbackScheduled) {
          const onPlaying = () => requestAnimationFrame(revealAfterFrame);
          video.addEventListener('playing', onPlaying, { once: true });
          if (!video.paused) onPlaying();
        }
      }
      if (video.paused) requestVideoPlayback(target, video);
    };
    video.addEventListener('loadedmetadata', () => {
      if (target.info.speciesKind !== 'cat' || target.startOffsetApplied || target.video !== video || target.videoCleanup) return;
      target.startOffsetApplied = true;
      try { video.currentTime = Math.min(target.startOffset, Math.max(0, video.duration - .05)); } catch (_) {}
    });
    video.addEventListener('loadeddata', markVideoReady);
    video.addEventListener('seeked', markVideoReady);
    video.addEventListener('error', () => {
      if (target.video !== video || target.videoCleanup) return;
      failActor(target);
    });
    video.addEventListener('ended', () => {
      if (target.video !== video || target.videoCleanup) return;
      try { video.currentTime = 0; } catch (_) {}
      requestVideoPlayback(target, video);
    });
    target.videoTimer = window.setTimeout(() => { if (target.video === video && !target.videoReady) failActor(target); }, 15000);
    video.src = target.info.src;
    video.load();
    document.body.appendChild(video);
    startLionRoar(target);
    requestVideoPlayback(target, video);
  }

  function finishActor(target, failed = false) {
    if (!target || actor !== target) { stopActorVideo(target); return; }
    if (failed) target.videoFailed = true;
    stopActorVideo(target);
    actor = null;
    nextAnimalAt = logicalNow + rand(1000, 3000);
    restartAnimationLoop();
  }

  function failActor(target) { finishActor(target, true); }

  function drawActor() {
    if (!actor?.videoReady || !actor.video || actor.video.readyState < 2 || actor.video.videoWidth <= 0 || actor.video.videoHeight <= 0) return;
    const imageWidth = actor.info.mode === 'flight' ? 64 : actor.info.speciesKind === 'giraffe' ? 142 : actor.info.speciesKind === 'elephant' ? 132 : 112;
    const imageHeight = imageWidth * actor.video.videoHeight / actor.video.videoWidth;
    const gait = actor.info.mode === 'flight' ? Math.sin(logicalNow * .001 + actor.phase) * 12 : Math.sin(logicalNow * .008 + actor.phase) * 1.2;
    if (!Number.isFinite(imageHeight) || imageHeight <= 0) return;
    ctx.save();
    try {
      ctx.translate(actor.x, actor.y + gait * actor.scale);
      ctx.scale(actor.direction * actor.scale, actor.scale);
      ctx.drawImage(actor.video, -imageWidth / 2, -imageHeight, imageWidth, imageHeight);
    } finally { ctx.restore(); }
  }

  function drawLionOrderLine(target) {
    if (target.info.speciesKind !== 'lion' || !target.videoReady || !target.video?.videoWidth) return;
    const mediaTime = target.video.currentTime || 0;
    // The supplied clip opens its mouth near 5–7 seconds. Keep the line above the mane.
    if (mediaTime < 5 || mediaTime > 6.8) return;
    const imageWidth = 112;
    const imageHeight = imageWidth * target.video.videoHeight / target.video.videoWidth;
    const progress = Math.min(1, (mediaTime - 5) / .16, (6.8 - mediaTime) / .3);
    ctx.save();
    try {
      ctx.globalAlpha = Math.max(0, progress);
      ctx.translate(target.x, target.y - (imageHeight + 16) * target.scale);
      ctx.font = '800 16px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255,255,250,.94)';
      ctx.fillStyle = '#765043';
      ctx.strokeText('주문~', 0, 0);
      ctx.fillText('주문~', 0, 0);
    } finally { ctx.restore(); }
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
    isMuted = true;
    returningAt = now + RETURN_DELAY;
    stopActorVideo(actor);
    actor = null;
    canvas.style.display = 'none';
    stopAnimationLoop();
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
    if (document.hidden || isMuted) return;
    if (frame) cancelAnimationFrame(frame);
    loopRunning = true;
    lastTime = 0;
    const generation = ++loopGeneration;
    frame = requestAnimationFrame(time => tick(time, generation));
  }

  function stopAnimationLoop() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    loopRunning = false;
    lastTime = 0;
    loopGeneration++;
  }

  function restartAnimationLoop() {
    stopAnimationLoop();
    if (!isMuted && !document.hidden) startAnimationLoop();
  }

  function revealAnimations(allowAudio = false) {
    if (wakeTimer) clearTimeout(wakeTimer);
    wakeTimer = 0;
    isMuted = false;
    returningAt = 0;
    canvas.style.display = 'block';
    if (!actor) addActor(logicalNow, true, allowAudio);
    else {
      if (allowAudio) actor.soundEnabled = true;
      if (!actor.video) startActorVideo(actor);
      else if (allowAudio) {
        actor.forceMutedFallback = false;
        actor.video.volume = .0625;
        if (actor.info.speciesKind === 'lion') { actor.roarFailed = false; actor.video.muted = true; startLionRoar(actor); }
        else {
          actor.video.muted = false;
          if (actor.video.paused) requestVideoPlayback(actor, actor.video);
        }
      }
    }
    startAnimationLoop();
  }

  function showFromDate(event) {
    const now = performance.now();
    if (event.type === 'click') event.preventDefault();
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

  function draw(now, dt) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.save();
    try {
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
        drawActor();
        drawLionOrderLine(actor);
        if (actor.x < -90 || actor.x > width + 90) finishActor(actor);
      } else if (now >= nextAnimalAt) addActor(now);
    } finally {
      ctx.restore();
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
  }

  function tick(time, generation) {
    if (!loopRunning || generation !== loopGeneration) return;
    frame = 0;
    if (document.hidden) { stopAnimationLoop(); return; }
    const stamp = time || performance.now();
    const dt = lastTime ? Math.min(40, stamp - lastTime) : 16;
    lastTime = stamp;
    logicalNow += dt;
    if (!isMuted && !actor && !nextAnimalAt) nextAnimalAt = logicalNow + 1200;
    draw(logicalNow, dt);
    if (loopRunning && generation === loopGeneration) frame = requestAnimationFrame(nextTime => tick(nextTime, generation));
  }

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
      canvas.style.display = 'none';
      return;
    }
    if (isMuted && performance.now() >= returningAt) revealAnimations();
    else if (isMuted) { canvas.style.display = 'none'; scheduleReturn(); }
    else { canvas.style.display = 'block'; if (actor) startActorVideo(actor); startAnimationLoop(); }
  });

  queue = shuffle(VIDEO_CHARACTERS);
  resize();
  nextAnimalAt = logicalNow + 1200;
  startAnimationLoop();
})();
