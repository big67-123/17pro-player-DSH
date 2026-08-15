/* ============================================================
   17 Pro Player — 交互逻辑
   横屏专用 · 相册/文件 · ±10s · 锁屏防误触 · 长按快放
   拖动进度条精确跳转 · 倍速持久化 · PWA 全屏
   ============================================================ */
(() => {
  'use strict';

  /* ---------------- 常量与工具 ---------------- */

  const RATES = [1, 1.25, 1.5, 0.75];          // 倍速循环顺序
  const HOLD_RATES = [1.25, 1.5, 2, 2.5];      // 长按快放可选倍率
  const HOLD_DELAY = 480;                       // 长按判定（毫秒）
  const UNLOCK_DELAY = 650;                     // 锁键长按解锁（毫秒）
  const MOVE_TOLERANCE = 14;                    // 移动容差（px）
  const LS_KEY = 'ipp.settings.v1';
  const DEFAULT_SETTINGS = { rate: 1, holdRate: 1.5 };

  const $ = (sel) => document.querySelector(sel);
  const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);

  function loadSettings() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
      return {
        rate: RATES.includes(Number(raw.rate)) ? Number(raw.rate) : DEFAULT_SETTINGS.rate,
        holdRate: HOLD_RATES.includes(Number(raw.holdRate)) ? Number(raw.holdRate) : DEFAULT_SETTINGS.holdRate,
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state.settings)); } catch { /* 隐私模式忽略 */ }
  }

  function fmtTime(t) {
    t = Math.max(0, Math.floor(Number(t) || 0));
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = t % 60;
    const mm = String(m).padStart(2, '0');
    const ss = String(s).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
  }

  /* ---------------- 元素 ---------------- */

  const stage = $('#stage');
  const viewer = $('#viewer');
  const video = $('#video');
  const body = document.body;

  const portraitGate = $('#portraitGate');
  const forceLandscapeBtn = $('#forceLandscapeBtn');
  const rotateExitBtn = $('#rotateExitBtn');

  const emptyState = $('#emptyState');
  const errorState = $('#errorState');
  const dragOverlay = $('#dragOverlay');
  const tapLayer = $('#tapLayer');

  const topbar = $('#topbar');
  const controls = $('#controls');
  const fileNameEl = $('#fileName');
  const lockBtn = $('#lockBtn');
  const pickBtn = $('#pickBtn');
  const settingsBtn = $('#settingsBtn');
  const installBtn = $('#installBtn');

  const progress = $('#progress');
  const progressFill = $('#progressFill');
  const progressBuffer = $('#progressBuffer');
  const progressThumb = $('#progressThumb');
  const seekBubble = $('#seekBubble');
  const seekBubbleText = $('#seekBubbleText');
  const timeCurrent = $('#timeCurrent');
  const timeDuration = $('#timeDuration');

  const rewindBtn = $('#rewindBtn');
  const forwardBtn = $('#forwardBtn');
  const playBtn = $('#playBtn');
  const rateBtn = $('#rateBtn');
  const rateLabel = $('#rateLabel');
  const fullscreenBtn = $('#fullscreenBtn');

  const hud = $('#hud');
  const holdChip = $('#holdChip');
  const holdChipText = $('#holdChipText');

  const lockDot = $('#lockDot');
  const lockHint = $('#lockHint');

  const sheetBackdrop = $('#sheetBackdrop');
  const settingsSheet = $('#settingsSheet');
  const settingsCloseBtn = $('#settingsCloseBtn');
  const rateSegmented = $('#rateSegmented');
  const holdRateSegmented = $('#holdRateSegmented');
  const resetSettingsBtn = $('#resetSettingsBtn');

  const fileInput = $('#fileInput');
  const retryBtn = $('#retryBtn');

  /* ---------------- 状态 ---------------- */

  const state = {
    settings: loadSettings(),
    hasVideo: false,
    objectUrl: null,
    playing: false,
    locked: false,
    scrubbing: false,
    forced: false,
    holding: false,
    nativeFs: false,
    fallbackFs: false,
  };

  let uiHideTimer = null;
  let hudTimer = null;
  let hudMode = null;            // 'toast' | 'buffer' | null
  let lockDimTimer = null;
  let unlockTimer = null;
  let repeatTimer = null;
  let repeatDelayTimer = null;
  let press = null;          // 画面长按手势
  let lockPress = null;      // 锁键长按手势
  let deferredPrompt = null;
  let wakeLockHandle = null;

  /* ---------------- HUD / 提示 ---------------- */

  function toast(msg, ms = 1300) {
    hudMode = 'toast';
    hud.textContent = msg;
    hud.classList.add('show');
    clearTimeout(hudTimer);
    hudTimer = setTimeout(() => hud.classList.remove('show'), ms);
  }

  /* ---------------- 控制栏显隐 ---------------- */

  function scheduleUiHide() {
    clearTimeout(uiHideTimer);
    uiHideTimer = setTimeout(() => {
      if (state.playing && !state.scrubbing && !state.locked) setUiVisible(false);
    }, 3200);
  }

  function setUiVisible(show) {
    if (show && state.locked) return;
    body.classList.toggle('ui-visible', show);
    if (show) {
      if (state.playing) scheduleUiHide();
    } else {
      clearTimeout(uiHideTimer);
    }
  }

  function toggleUi() {
    setUiVisible(!body.classList.contains('ui-visible'));
  }

  // 在控制栏上操作时重置自动隐藏计时
  controls.addEventListener('pointerdown', () => {
    if (!state.locked) scheduleUiHide();
  });

  /* ---------------- 视频源：相册 / 文件 / 拖拽 / 粘贴 ---------------- */

  function openPicker() {
    fileInput.value = '';
    fileInput.click();
  }

  function loadFile(file) {
    if (!file) return;
    const ok = file.type.startsWith('video/') ||
      /\.(mp4|mov|m4v|webm|mkv|avi|3gp|ogv|ts|mts)$/i.test(file.name || '');
    if (!ok) {
      toast('请选择视频文件');
      return;
    }

    if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
    state.objectUrl = URL.createObjectURL(file);
    state.hasVideo = true;

    video.src = state.objectUrl;
    fileNameEl.textContent = file.name;
    fileNameEl.title = file.name;
    emptyState.hidden = true;
    errorState.hidden = true;

    setUiVisible(true);
    toast(`已载入 · ${file.name}`, 2200);
    video.play().catch(() => setUiVisible(true));
  }

  fileInput.addEventListener('change', () => loadFile(fileInput.files[0]));
  pickBtn.addEventListener('click', openPicker);
  $('#pickPhotoBtn').addEventListener('click', openPicker);
  $('#pickFileBtn').addEventListener('click', openPicker);
  retryBtn.addEventListener('click', openPicker);

  video.addEventListener('error', () => {
    if (!state.hasVideo) return;
    errorState.hidden = false;
    toast('无法播放这个视频');
  });

  // 桌面拖拽
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth++;
    if (e.dataTransfer?.types?.includes('Files')) dragOverlay.hidden = false;
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dragOverlay.hidden = true;
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    dragOverlay.hidden = true;
    const file = e.dataTransfer?.files?.[0];
    if (file) loadFile(file);
  });

  // 桌面粘贴
  document.addEventListener('paste', (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('video/')) {
        const file = item.getAsFile();
        if (file) { loadFile(file); toast('已粘贴视频'); }
        return;
      }
    }
  });

  /* ---------------- 播放 / 暂停 ---------------- */

  async function togglePlay() {
    if (!state.hasVideo) {
      openPicker();
      return;
    }
    if (video.paused) {
      try {
        await video.play();
      } catch {
        toast('点击播放键开始播放');
      }
    } else {
      video.pause();
    }
  }

  playBtn.addEventListener('click', () => { togglePlay(); });

  video.addEventListener('play', () => {
    state.playing = true;
    body.classList.add('is-playing');
    applyRate();
    scheduleUiHide();
    requestWakeLock();
  });

  video.addEventListener('pause', () => {
    state.playing = false;
    body.classList.remove('is-playing');
    if (!state.locked && !state.scrubbing) setUiVisible(true);
  });

  video.addEventListener('ended', () => {
    if (!state.locked) setUiVisible(true);
  });

  // 加载 / 缓冲状态：住在灵动岛里
  video.addEventListener('waiting', () => {
    if (!state.hasVideo) return;
    hudMode = 'buffer';
    hud.textContent = '正在缓冲…';
    hud.classList.add('show');
    clearTimeout(hudTimer);
  });

  video.addEventListener('playing', () => {
    if (hudMode === 'buffer') {
      hudMode = null;
      hud.classList.remove('show');
    }
  });

  /* ---------------- 倍速 ---------------- */

  function applyRate() {
    if (!video) return;
    const boost = state.holding ? state.settings.holdRate : 1;
    video.playbackRate = state.settings.rate * boost;
  }

  function setRate(rate) {
    state.settings.rate = rate;
    saveSettings();
    rateLabel.textContent = `${rate}×`;
    applyRate();
    updateSegmented(rateSegmented, rate);
  }

  function setHoldRate(rate) {
    state.settings.holdRate = rate;
    saveSettings();
    updateSegmented(holdRateSegmented, rate);
    if (state.holding) {
      holdChipText.textContent = `${rate}× 快放中`;
      applyRate();
    }
  }

  function updateSegmented(container, value) {
    container.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.value) === value);
    });
  }

  rateBtn.addEventListener('click', () => {
    const idx = RATES.indexOf(state.settings.rate);
    const next = RATES[(idx + 1) % RATES.length];
    setRate(next);
    toast(`${next}× 倍速`);
  });

  rateSegmented.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn) setRate(Number(btn.dataset.value));
  });

  holdRateSegmented.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn) setHoldRate(Number(btn.dataset.value));
  });

  /* ---------------- ±10 秒（按住连续） ---------------- */

  function seekBy(delta) {
    if (!state.hasVideo) {
      toast('请先选择视频');
      return;
    }
    const d = video.duration;
    if (!isFinite(d) || d <= 0) return;
    const target = clamp(video.currentTime + delta, 0, Math.max(0, d - 0.05));
    video.currentTime = target;                       // 精确 ±10s，边界钳制
    toast(`${delta > 0 ? '+' : '−'}10 秒`);
  }

  function bindRepeatSeek(btn, delta) {
    const start = (e) => {
      e.preventDefault();
      try { btn.setPointerCapture(e.pointerId); } catch { /* noop */ }
      seekBy(delta);
      repeatDelayTimer = setTimeout(() => {
        repeatTimer = setInterval(() => seekBy(delta), 150);
      }, 450);
    };
    const stop = () => {
      clearTimeout(repeatDelayTimer);
      clearInterval(repeatTimer);
    };
    btn.addEventListener('pointerdown', start);
    btn.addEventListener('pointerup', stop);
    btn.addEventListener('pointercancel', stop);
    btn.addEventListener('pointerleave', stop);
  }

  bindRepeatSeek(rewindBtn, -10);
  bindRepeatSeek(forwardBtn, 10);

  /* ---------------- 进度条：点按 / 长按拖动标注时间 ---------------- */

  function ratioFromEvent(e) {
    const rect = progress.getBoundingClientRect();
    return clamp((e.clientX - rect.left) / rect.width, 0, 1);
  }

  function renderProgressUI(pct, t) {
    const p = pct * 100;
    progressFill.style.width = `${p}%`;
    progressThumb.style.left = `${p}%`;
    timeCurrent.textContent = fmtTime(t);
    progress.setAttribute('aria-valuenow', String(Math.round(p)));
  }

  function renderScrub(e, final) {
    if (!isFinite(video.duration) || video.duration <= 0) return;
    const pct = ratioFromEvent(e);
    const t = pct * video.duration;
    video.currentTime = t;                            // 拖动实时预览，松手时再精确一次
    renderProgressUI(pct, t);
    seekBubble.style.left = `${pct * 100}%`;
    seekBubbleText.textContent = `→ ${fmtTime(t)}`;   // 超 1 小时自动显示 时:分:秒
    if (final) seekBubble.hidden = true;
    else seekBubble.hidden = false;
  }

  progress.addEventListener('pointerdown', (e) => {
    if (!state.hasVideo) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    state.scrubbing = true;
    progress.classList.add('scrubbing');
    try { progress.setPointerCapture(e.pointerId); } catch { /* noop */ }
    renderScrub(e, false);
  });

  progress.addEventListener('pointermove', (e) => {
    if (!state.scrubbing) return;
    renderScrub(e, false);
  });

  function endScrub(e) {
    if (!state.scrubbing) return;
    renderScrub(e, true);                             // 松手：按最终位置精确跳转
    state.scrubbing = false;
    progress.classList.remove('scrubbing');
    try { progress.releasePointerCapture(e.pointerId); } catch { /* noop */ }
    if (state.playing) scheduleUiHide();
  }

  progress.addEventListener('pointerup', endScrub);
  progress.addEventListener('pointercancel', (e) => {
    state.scrubbing = false;
    progress.classList.remove('scrubbing');
    seekBubble.hidden = true;
  });

  progress.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); seekBy(-10); }
    if (e.key === 'ArrowRight') { e.preventDefault(); seekBy(10); }
    if (e.key === 'Home') { e.preventDefault(); if (state.hasVideo) video.currentTime = 0; }
    if (e.key === 'End') { e.preventDefault(); if (state.hasVideo && isFinite(video.duration)) video.currentTime = video.duration - 0.05; }
  });

  video.addEventListener('timeupdate', () => {
    if (state.scrubbing) return;
    const d = video.duration;
    if (isFinite(d) && d > 0) renderProgressUI(video.currentTime / d, video.currentTime);
  });

  video.addEventListener('durationchange', () => {
    const d = video.duration;
    timeDuration.textContent = isFinite(d) ? fmtTime(d) : '0:00';
  });

  video.addEventListener('loadedmetadata', () => {
    timeDuration.textContent = isFinite(video.duration) ? fmtTime(video.duration) : '0:00';
  });

  video.addEventListener('progress', () => {
    try {
      if (video.buffered.length && isFinite(video.duration) && video.duration > 0) {
        const end = video.buffered.end(video.buffered.length - 1);
        progressBuffer.style.width = `${clamp(end / video.duration, 0, 1) * 100}%`;
      }
    } catch { /* noop */ }
  });

  /* ---------------- 点画面：显隐控制栏 / 长按 0.48s 快放 ---------------- */

  function beginHold() {
    state.holding = true;
    applyRate();
    holdChipText.textContent = `${state.settings.holdRate}× 快放中`;
    holdChip.classList.add('show');
    if (navigator.vibrate) { try { navigator.vibrate(8); } catch { /* noop */ } }
  }

  function endHold() {
    if (!state.holding) return;
    state.holding = false;
    applyRate();
    holdChip.classList.remove('show');
  }

  tapLayer.addEventListener('pointerdown', (e) => {
    if (!state.hasVideo) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    // 锁定期间：点击仅唤出小锁，不响应其他操作
    if (state.locked) {
      wakeLockDot();
      return;
    }

    clearPress();
    press = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      t: performance.now(),
      moved: false,
    };
    try { tapLayer.setPointerCapture(e.pointerId); } catch { /* noop */ }

    press.holdTimer = setTimeout(() => {
      if (press && !press.moved) beginHold();
    }, HOLD_DELAY);
  });

  tapLayer.addEventListener('pointermove', (e) => {
    const p = press;
    if (!p || p.id !== e.pointerId) return;
    if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_TOLERANCE) {
      p.moved = true;
      clearTimeout(p.holdTimer);
      endHold();
    }
  });

  tapLayer.addEventListener('pointerup', (e) => {
    const p = press;
    if (!p || p.id !== e.pointerId) return;
    clearTimeout(p.holdTimer);
    const wasHolding = state.holding;
    const quick = performance.now() - p.t < HOLD_DELAY;
    endHold();
    press = null;
    if (!wasHolding && quick && !p.moved) toggleUi();   // 快速点按 = 显隐控制栏
  });

  tapLayer.addEventListener('pointercancel', () => {
    clearPress();
    endHold();
  });

  function clearPress() {
    if (press) {
      clearTimeout(press.holdTimer);
      press = null;
    }
  }

  /* ---------------- 锁定防误触 ---------------- */

  function wakeLockDot() {
    if (!state.locked) return;
    lockDot.classList.remove('dim');
    lockDot.classList.add('lit');
    lockHint.classList.add('show');
    clearTimeout(lockDimTimer);
    lockDimTimer = setTimeout(() => {
      lockDot.classList.remove('lit');
      lockDot.classList.add('dim');          // 2 秒后淡成半透明圆点
      lockHint.classList.remove('show');
    }, 2200);
  }

  function lock() {
    if (state.locked || !state.hasVideo) return;
    clearPress();
    endHold();
    state.locked = true;
    body.classList.add('locked');
    body.classList.remove('ui-visible');
    clearTimeout(uiHideTimer);
    lockDot.classList.add('lit');
    lockDot.classList.remove('dim');
    wakeLockDot();
    toast('已锁定 · 点画面唤出小锁，长按解锁', 2600);
  }

  function unlock() {
    if (!state.locked) return;
    state.locked = false;
    body.classList.remove('locked');
    lockDot.classList.remove('lit', 'dim');
    lockHint.classList.remove('show');
    clearTimeout(lockDimTimer);
    toast('已解锁');
    setUiVisible(true);
  }

  lockBtn.addEventListener('click', lock);

  lockDot.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    lockPress = { id: e.pointerId };
    try { lockDot.setPointerCapture(e.pointerId); } catch { /* noop */ }
    unlockTimer = setTimeout(unlock, UNLOCK_DELAY);   // 长按 0.65s 解锁
  });

  function cancelUnlockPress() {
    clearTimeout(unlockTimer);
    lockPress = null;
  }

  lockDot.addEventListener('pointerup', cancelUnlockPress);
  lockDot.addEventListener('pointercancel', cancelUnlockPress);
  lockDot.addEventListener('click', wakeLockDot);      // 短按：重新唤出提示

  /* ---------------- 横屏：检测 / 强制旋转 ---------------- */

  const mqLandscape = window.matchMedia('(orientation: landscape)');

  function isLandscape() {
    return mqLandscape.matches || window.innerWidth >= window.innerHeight;
  }

  function updateForcedDims() {
    stage.style.setProperty('--forced-w', `${window.innerHeight}px`);
    stage.style.setProperty('--forced-h', `${window.innerWidth}px`);
    stage.style.setProperty('--forced-dx', `${-window.innerWidth}px`);
  }

  function enterForced() {
    updateForcedDims();
    state.forced = true;
    stage.classList.add('forced');
    portraitGate.hidden = true;
    toast('网页内横屏 · 左上角 ↻ 退出');
  }

  function exitForced(silent) {
    state.forced = false;
    stage.classList.remove('forced');
    if (!silent) toast('已退出网页内横屏');
    refreshOrientation();
  }

  function refreshOrientation() {
    const landscape = isLandscape();
    if (state.forced) {
      if (landscape) exitForced(true);        // 设备已转横 → 自动切回系统横屏
      else updateForcedDims();
      return;
    }
    portraitGate.hidden = landscape;          // 竖屏显示旋转提示
  }

  forceLandscapeBtn.addEventListener('click', enterForced);
  rotateExitBtn.addEventListener('click', () => exitForced(false));
  window.addEventListener('resize', refreshOrientation);
  window.addEventListener('orientationchange', refreshOrientation);

  /* ---------------- 全屏 ---------------- */

  function getFsElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement || null;
  }

  function isFullscreen() {
    return Boolean(getFsElement()) || state.nativeFs || state.fallbackFs;
  }

  function updateFsUi() {
    body.classList.toggle('is-fullscreen', isFullscreen());
  }

  async function toggleFullscreen() {
    if (isFullscreen()) {
      if (document.fullscreenElement) document.exitFullscreen?.();
      else if (document.webkitFullscreenElement) document.webkitExitFullscreen?.();
      else if (state.nativeFs) {
        if (typeof video.webkitExitFullscreen === 'function') video.webkitExitFullscreen();
        else { state.nativeFs = false; updateFsUi(); }
      } else if (state.fallbackFs) {
        state.fallbackFs = false;
        stage.classList.remove('fallback-fs');
        updateFsUi();
      }
      return;
    }

    // 1) 桌面 / Android：标准 Fullscreen API
    if (document.fullscreenEnabled) {
      try { await stage.requestFullscreen(); } catch { /* 用户取消 */ }
      return;
    }
    // 2) 旧 WebKit 桌面
    if (document.webkitFullscreenEnabled) {
      stage.webkitRequestFullscreen?.();
      return;
    }
    // 3) iPhone：系统原生全屏
    if (typeof video.webkitEnterFullscreen === 'function') {
      state.nativeFs = true;
      updateFsUi();
      video.webkitEnterFullscreen();
      return;
    }
    // 4) 优雅降级：容器内满屏
    state.fallbackFs = true;
    stage.classList.add('fallback-fs');
    updateFsUi();
    toast('已进入兼容全屏');
  }

  fullscreenBtn.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', updateFsUi);
  document.addEventListener('webkitfullscreenchange', updateFsUi);
  video.addEventListener('webkitbeginfullscreen', () => { state.nativeFs = true; updateFsUi(); });
  video.addEventListener('webkitendfullscreen', () => { state.nativeFs = false; updateFsUi(); });

  /* ---------------- 设置面板 ---------------- */

  function openSheet() {
    sheetBackdrop.hidden = false;
    settingsSheet.classList.add('open');
    requestAnimationFrame(() => sheetBackdrop.classList.add('show'));
  }

  function closeSheet() {
    settingsSheet.classList.remove('open');
    sheetBackdrop.classList.remove('show');
    setTimeout(() => { sheetBackdrop.hidden = true; }, 340);
  }

  settingsBtn.addEventListener('click', openSheet);
  settingsCloseBtn.addEventListener('click', closeSheet);
  sheetBackdrop.addEventListener('click', closeSheet);

  resetSettingsBtn.addEventListener('click', () => {
    setRate(DEFAULT_SETTINGS.rate);
    setHoldRate(DEFAULT_SETTINGS.holdRate);
    toast('已恢复默认设置');
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (settingsSheet.classList.contains('open')) closeSheet();
      else if (state.fallbackFs) { state.fallbackFs = false; stage.classList.remove('fallback-fs'); updateFsUi(); }
      return;
    }
    if (e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement) return;
    if (e.key === ' ') { e.preventDefault(); togglePlay(); }
    if (e.key === 'ArrowLeft') seekBy(-10);
    if (e.key === 'ArrowRight') seekBy(10);
    if (e.key.toLowerCase() === 'f') toggleFullscreen();
    if (e.key.toLowerCase() === 'l') lock();
  });

  /* ---------------- 长按上下文菜单 / 屏幕常亮 ---------------- */

  stage.addEventListener('contextmenu', (e) => e.preventDefault());

  async function requestWakeLock() {
    if (!('wakeLock' in navigator)) return;
    try {
      wakeLockHandle = await navigator.wakeLock.request('screen');
      wakeLockHandle.addEventListener('release', () => { wakeLockHandle = null; });
    } catch { /* noop */ }
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.playing) requestWakeLock();
  });

  /* ---------------- PWA：Service Worker / 安装 ---------------- */

  if ('serviceWorker' in navigator) {
    const canRegister = location.protocol === 'https:' ||
      ['localhost', '127.0.0.1'].includes(location.hostname);
    if (canRegister) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => { /* 离线缓存注册失败不影响播放 */ });
      });
    }
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installBtn.hidden = false;
  });

  installBtn.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    installBtn.hidden = true;
  });

  window.addEventListener('appinstalled', () => {
    installBtn.hidden = true;
    toast('已安装');
  });

  // 独立 App（standalone）里隐藏「添加到主屏幕」提示
  if (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone) {
    document.querySelector('.pwa-tip')?.remove();
  }

  /* ---------------- 初始化 ---------------- */

  function init() {
    body.classList.add('ui-visible');
    rateLabel.textContent = `${state.settings.rate}×`;
    updateSegmented(rateSegmented, state.settings.rate);
    updateSegmented(holdRateSegmented, state.settings.holdRate);
    applyRate();
    refreshOrientation();
  }

  init();
})();
