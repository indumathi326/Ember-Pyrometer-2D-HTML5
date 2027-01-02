(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const startBtn = document.getElementById("startBtn");
  const restartBtn = document.getElementById("restartBtn");
  const nextBtn = document.getElementById("nextBtn");
  const retryBtn = document.getElementById("retryBtn");
  const muteBtn = document.getElementById("muteBtn");
  const overlayStart = document.getElementById("overlay-start");
  const overlayGameOver = document.getElementById("overlay-gameover");
  const gameOverTitle = document.getElementById("gameover-title");
  const gameOverReason = document.getElementById("gameover-reason");
  const finalScoreEl = document.getElementById("final-score");

  const hudRoom = document.getElementById("hud-room");
  const hudScore = document.getElementById("hud-score");
  const hudTime = document.getElementById("hud-time");
  const hudGravity = document.getElementById("hud-gravity");
  const hudFilament = document.getElementById("hud-filament");
  const hudCores = document.getElementById("hud-cores");

  const W = canvas.width;
  const H = canvas.height;
  const WALL = 28;
  const TARGET_STRIPE_MIN = 0.45;
  const TARGET_STRIPE_MAX = 0.65;
  const MELT_THRESHOLD = 0.92;
  const prefersReducedMotion =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const LEVEL_CONSTRAINTS = {
    1: { pyrometerCount: 2, draftCount: 0, draftForceReposition: false, heatRate: 0.051 },
    2: { pyrometerCount: 4, draftCount: 3, draftForceReposition: true, heatRate: 0.056 }
  };

  const FILAMENTS = [
    { name: "CRIMSON", symbol: "▲", color: "#ff4d38", glow: "rgba(255, 77, 56, 0.5)" },
    { name: "AMBER", symbol: "◆", color: "#ffb833", glow: "rgba(255, 184, 51, 0.5)" },
    { name: "COBALT", symbol: "●", color: "#4cc9ff", glow: "rgba(76, 201, 255, 0.5)" },
    { name: "EMERALD", symbol: "■", color: "#4dff9e", glow: "rgba(77, 255, 158, 0.5)" }
  ];

  // 0: Down, 1: Left, 2: Up, 3: Right (90 deg clockwise each step)
  const GRAVITY_DIRS = [
    { name: "DOWN", gx: 0, gy: 1, rx: 1, ry: 0 },
    { name: "LEFT", gx: -1, gy: 0, rx: 0, ry: 1 },
    { name: "UP", gx: 0, gy: -1, rx: -1, ry: 0 },
    { name: "RIGHT", gx: 1, gy: 0, rx: 0, ry: -1 }
  ];

  const keys = {};
  let state = "start"; // "start" | "playing" | "gameover"
  let lastTime = 0;

  let room = 1;
  let score = 0;
  let elapsedTime = 0;
  let gravityIndex = 0;
  let actionsUntilShift = 5;
  let shiftFlash = 0;
  let filamentIndex = 0;
  let firstInteractionDone = false;
  let audioCtx = null;
  let isMuted = false;

  function ensureAudio() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume();
    }
  }

  function playCue(type) {
    if (isMuted) return;
    ensureAudio();
    if (!audioCtx) return;

    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);

    if (type === "match") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(780, now + 0.14);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.start(now);
      osc.stop(now + 0.19);
    } else if (type === "invalid") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(170, now);
      osc.frequency.exponentialRampToValueAtTime(125, now + 0.14);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.start(now);
      osc.stop(now + 0.16);
    } else if (type === "gravity") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(260, now);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.22);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
      osc.start(now);
      osc.stop(now + 0.24);
    } else if (type === "win") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(523, now);
      osc.frequency.setValueAtTime(659, now + 0.08);
      osc.frequency.setValueAtTime(784, now + 0.16);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      osc.start(now);
      osc.stop(now + 0.33);
    } else if (type === "melt") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.28);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.start(now);
      osc.stop(now + 0.31);
    }
  }

  const player = {
    x: W / 2,
    y: H / 2,
    vx: 0,
    vy: 0,
    r: 14,
    grounded: false,
    invuln: 0
  };

  let platforms = [];
  let pyrometers = [];
  let drafts = [];
  let particles = [];

  function registerAction() {
    actionsUntilShift -= 1;
    if (actionsUntilShift <= 0) {
      gravityIndex = (gravityIndex + 1) % 4;
      actionsUntilShift = 5;
      shiftFlash = 0.6;
      playCue("gravity");
      spawnBurst(player.x, player.y, "#ffb347", 18);
    }
  }

  function spawnBurst(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 40 + Math.random() * 140;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.35 + Math.random() * 0.35,
        maxLife: 0.7,
        color,
        size: 2 + Math.random() * 3
      });
    }
  }

  function buildRoom(roomNum) {
    const baseWalls = [
      { x: 0, y: 0, w: W, h: WALL },
      { x: 0, y: H - WALL, w: W, h: WALL },
      { x: 0, y: 0, w: WALL, h: H },
      { x: W - WALL, y: 0, w: WALL, h: H }
    ];

    if (roomNum === 1) {
      platforms = [
        ...baseWalls,
        // Level 1 introductory anvil & bellows ledges
        { x: 180, y: 150, w: 180, h: 20 },
        { x: 600, y: 150, w: 180, h: 20 },
        { x: 390, y: 260, w: 180, h: 20 },
        { x: 180, y: 370, w: 180, h: 20 },
        { x: 600, y: 370, w: 180, h: 20 }
      ];
    } else {
      platforms = [
        ...baseWalls,
        // Level 2 advanced bellows room layout
        { x: 140, y: 135, w: 190, h: 20 },
        { x: 630, y: 135, w: 190, h: 20 },
        { x: 385, y: 215, w: 190, h: 20 },
        { x: 140, y: 335, w: 190, h: 20 },
        { x: 630, y: 335, w: 190, h: 20 },
        { x: 385, y: 425, w: 190, h: 20 }
      ];
    }

    const spots =
      roomNum === 1
        ? [
            { x: 270, y: 118 },
            { x: 690, y: 118 }
          ]
        : [
            { x: 235, y: 103 },
            { x: 725, y: 103 },
            { x: 235, y: 303 },
            { x: 725, y: 303 },
            { x: 480, y: 183 }
          ];

    const constraints = LEVEL_CONSTRAINTS[roomNum] || LEVEL_CONSTRAINTS[2];
    const count = constraints.pyrometerCount;
    const openingTargets = [0, 1, 2, 3, 0];
    const openingHeats = [0.2, 0.25, 0.2, 0.25, 0.2];
    pyrometers = [];
    for (let i = 0; i < count; i++) {
      const s = spots[i];
      const initialTargetIdx =
        roomNum === 1 ? openingTargets[i] : Math.floor(Math.random() * FILAMENTS.length);
      const initialHeat =
        roomNum === 1 ? openingHeats[i] : 0.15 + Math.random() * 0.2;
      pyrometers.push({
        x: s.x,
        y: s.y,
        shape: "circle",
        r: 22,
        state: "idle", // "idle" | "selected" | "completed"
        targetIdx: initialTargetIdx,
        heat: initialHeat, // 0..1 (1 = melt!)
        regulated: false,
        successPulse: 0,
        invalidShake: 0,
        resetValue: {
          x: s.x,
          y: s.y,
          shape: "circle",
          r: 22,
          state: "idle",
          targetIdx: initialTargetIdx,
          heat: initialHeat,
          regulated: false
        }
      });
    }

    // Keep later hazards (dying charcoal drafts) inactive in introductory room 1
    const draftCount = constraints.draftCount;
    drafts = [];
    for (let i = 0; i < draftCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 75 + roomNum * 12 + Math.random() * 35;
      drafts.push({
        x: 120 + Math.random() * (W - 240),
        y: 120 + Math.random() * (H - 240),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        r: 18,
        phase: Math.random() * Math.PI * 2,
        hazardState: "warning", // "warning" | "active" | "recovery"
        hazardTimer: 1.2
      });
    }
  }

  function resetGame() {
    room = 1;
    score = 0;
    elapsedTime = 0;
    gravityIndex = 0;
    actionsUntilShift = 5;
    shiftFlash = 0;
    filamentIndex = 0;
    firstInteractionDone = false;
    particles = [];

    player.x = W / 2;
    player.y = H - WALL - 30;
    player.vx = 0;
    player.vy = 0;
    player.grounded = false;
    player.invuln = 0.8;

    buildRoom(room);
    updateHUD();
  }

  function startGame() {
    resetGame();
    state = "playing";
    overlayStart.classList.remove("active");
    overlayGameOver.classList.remove("active");
  }

  function startNextLevel() {
    room = 2;
    gravityIndex = 0;
    actionsUntilShift = 5;
    shiftFlash = 0;
    filamentIndex = 0;
    particles = [];
    for (const k in keys) keys[k] = false;

    player.x = W / 2;
    player.y = H - WALL - 30;
    player.vx = 0;
    player.vy = 0;
    player.grounded = false;
    player.invuln = 1.0;

    buildRoom(room);
    updateHUD();
    state = "playing";
    overlayGameOver.classList.remove("active");
  }

  function triggerResult(won, reason) {
    if (state === "won" || state === "gameover") return;
    state = won ? "won" : "gameover";
    updateHUD();
    gameOverTitle.textContent = won
      ? room === 2
        ? "FORGE MASTERED"
        : "KILN REGULATED"
      : "CORE MELTDOWN";
    gameOverTitle.style.color = won ? "#4dff9e" : "#ff5e42";
    gameOverReason.textContent = reason;
    finalScoreEl.textContent = String(score);
    nextBtn.style.display = won && room === 1 ? "inline-block" : "none";
    overlayGameOver.classList.add("active");
    playCue(won ? "win" : "melt");
  }

  function triggerGameOver(reason) {
    triggerResult(false, reason);
  }

  function updateHUD() {
    hudRoom.textContent = String(room);
    hudScore.textContent = String(score);
    hudTime.textContent = `${elapsedTime.toFixed(1)}s`;
    hudGravity.textContent = `${GRAVITY_DIRS[gravityIndex].name} (${actionsUntilShift})`;

    const fil = FILAMENTS[filamentIndex];
    hudFilament.textContent = `${fil.name} ${fil.symbol}`;
    hudFilament.style.borderColor = fil.color;
    hudFilament.style.color = fil.color;

    const regulatedCount = pyrometers.filter((p) => p.regulated).length;
    hudCores.textContent = `${regulatedCount} / ${pyrometers.length}`;
  }

  function triggerPyrometerAction(targetPyrometer) {
    let matched = false;
    if (targetPyrometer && !targetPyrometer.regulated && targetPyrometer.state !== "completed") {
      if (targetPyrometer.targetIdx === filamentIndex) {
        targetPyrometer.regulated = true;
        targetPyrometer.state = "completed";
        targetPyrometer.successPulse = 1.0;
        firstInteractionDone = true;
        score += 100 + Math.round((1 - targetPyrometer.heat) * 50);
        playCue("match");
        if (!prefersReducedMotion) {
          spawnBurst(targetPyrometer.x, targetPyrometer.y, FILAMENTS[filamentIndex].color, 22);
        }
        matched = true;
      } else {
        targetPyrometer.heat = Math.min(1, targetPyrometer.heat + 0.12);
        targetPyrometer.invalidShake = 1.0;
        playCue("invalid");
        if (!prefersReducedMotion) {
          spawnBurst(targetPyrometer.x, targetPyrometer.y, "#ff3b2f", 10);
        }
      }
    }

    if (!matched) {
      filamentIndex = (filamentIndex + 1) % FILAMENTS.length;
    }
    registerAction();
    updateHUD();
  }

  function handleActionKey(code) {
    if (state !== "playing") return;

    if (code === "KeyW" || code === "ArrowUp" || code === "Space") {
      if (player.grounded) {
        const g = GRAVITY_DIRS[gravityIndex];
        player.vx -= g.gx * 420;
        player.vy -= g.gy * 420;
        player.grounded = false;
        registerAction();
        updateHUD();
      }
    } else if (code === "KeyE" || code === "ShiftLeft" || code === "ShiftRight") {
      const nearby = pyrometers.find(
        (p) =>
          !p.regulated &&
          p.state !== "completed" &&
          Math.hypot(player.x - p.x, player.y - p.y) <= player.r + p.r
      );
      triggerPyrometerAction(nearby || null);
    }
  }

  window.addEventListener("keydown", (e) => {
    if (!keys[e.code]) {
      keys[e.code] = true;
      if (e.code === "KeyR" && state !== "start") {
        startGame();
        return;
      }
      handleActionKey(e.code);
    }
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
      e.preventDefault();
    }
  });

  window.addEventListener("keyup", (e) => {
    keys[e.code] = false;
  });

  window.addEventListener("blur", () => {
    for (const k in keys) {
      keys[k] = false;
    }
  });

  startBtn.addEventListener("click", startGame);
  restartBtn.addEventListener("click", startGame);
  nextBtn.addEventListener("click", startNextLevel);
  retryBtn.addEventListener("click", startGame);
  muteBtn.addEventListener("click", () => {
    isMuted = !isMuted;
    muteBtn.textContent = isMuted ? "Unmute" : "Mute";
  });

  function getCanvasPointerPos(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left) * (canvas.width / rect.width),
      y: (clientY - rect.top) * (canvas.height / rect.height)
    };
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (state !== "playing") return;
    const pos = getCanvasPointerPos(e.clientX, e.clientY);
    const clicked = pyrometers.find(
      (p) =>
        !p.regulated &&
        p.state !== "completed" &&
        Math.hypot(pos.x - p.x, pos.y - p.y) <= p.r
    );
    triggerPyrometerAction(clicked || null);
  });

  function resolveCollisions() {
    const g = GRAVITY_DIRS[gravityIndex];
    player.grounded = false;

    for (const plat of platforms) {
      const closestX = Math.max(plat.x, Math.min(player.x, plat.x + plat.w));
      const closestY = Math.max(plat.y, Math.min(player.y, plat.y + plat.h));
      const dx = player.x - closestX;
      const dy = player.y - closestY;
      const distSq = dx * dx + dy * dy;

      if (distSq < player.r * player.r) {
        const dist = Math.sqrt(distSq) || 0.001;
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = player.r - dist;

        player.x += nx * overlap;
        player.y += ny * overlap;

        const vn = player.vx * nx + player.vy * ny;
        if (vn < 0) {
          player.vx -= vn * nx;
          player.vy -= vn * ny;
        }

        // Grounded if normal opposes gravity
        if (nx * g.gx + ny * g.gy < -0.6) {
          player.grounded = true;
        }
      }
    }
  }

  function update(dt) {
    if (state !== "playing") return;

    elapsedTime += dt;

    if (shiftFlash > 0) shiftFlash = Math.max(0, shiftFlash - dt);
    if (player.invuln > 0) player.invuln = Math.max(0, player.invuln - dt);

    const g = GRAVITY_DIRS[gravityIndex];
    const moveDir =
      (keys["KeyD"] || keys["ArrowRight"] ? 1 : 0) -
      (keys["KeyA"] || keys["ArrowLeft"] ? 1 : 0);

    // Apply movement along tangent to current gravity
    const targetSpeed = moveDir * 250;
    const tangentVel = player.vx * g.rx + player.vy * g.ry;
    const normalVel = player.vx * g.gx + player.vy * g.gy;

    const newTangent = tangentVel + (targetSpeed - tangentVel) * Math.min(1, dt * 12);
    const newNormal = normalVel + 920 * dt;

    player.vx = g.rx * newTangent + g.gx * newNormal;
    player.vy = g.ry * newTangent + g.gy * newNormal;

    player.x += player.vx * dt;
    player.y += player.vy * dt;

    resolveCollisions();

    // Update pyrometers (fragile cores heat up over time, track idle/selected/completed)
    let allRegulated = true;
    for (const p of pyrometers) {
      if (p.successPulse > 0) p.successPulse = Math.max(0, p.successPulse - dt * 2.2);
      if (p.invalidShake > 0) p.invalidShake = Math.max(0, p.invalidShake - dt * 3.0);
      if (p.regulated) {
        p.state = "completed";
      } else {
        allRegulated = false;
        const nearPlayer = Math.hypot(player.x - p.x, player.y - p.y) <= player.r + p.r;
        p.state = nearPlayer ? "selected" : "idle";
        // Temperature drift using per-level constraint
        const constraints = LEVEL_CONSTRAINTS[room] || LEVEL_CONSTRAINTS[2];
        p.heat += dt * constraints.heatRate;
        if (p.heat >= MELT_THRESHOLD) {
          triggerGameOver("A fragile kiln core melted past the melt threshold!");
          return;
        }
      }
    }

    if (allRegulated) {
      score += 250;
      const winMsg =
        room === 2
          ? `All ${pyrometers.length} kiln zones in Level 2 regulated without melting a fragile core!`
          : `All ${pyrometers.length} kiln zones regulated without melting a fragile core!`;
      triggerResult(true, winMsg);
      return;
    }

    // Update dying charcoal drafts (warning -> active -> recovery)
    for (const d of drafts) {
      d.phase += dt * 4;
      d.hazardTimer -= dt;
      if (d.hazardTimer <= 0) {
        if (d.hazardState === "warning") {
          d.hazardState = "active";
          d.hazardTimer = 2.0;
        } else if (d.hazardState === "active") {
          d.hazardState = "recovery";
          d.hazardTimer = 1.4;
        } else {
          d.hazardState = "warning";
          d.hazardTimer = 1.2;
        }
      }

      d.x += d.vx * dt;
      d.y += d.vy * dt;

      if (d.x - d.r < WALL || d.x + d.r > W - WALL) {
        d.vx *= -1;
        d.x = Math.max(WALL + d.r, Math.min(W - WALL - d.r, d.x));
      }
      if (d.y - d.r < WALL || d.y + d.r > H - WALL) {
        d.vy *= -1;
        d.y = Math.max(WALL + d.r, Math.min(H - WALL - d.r, d.y));
      }

      if (d.hazardState === "active" && player.invuln <= 0) {
        const dist = Math.hypot(player.x - d.x, player.y - d.y);
        if (dist < player.r + d.r - 4) {
          triggerGameOver("You were caught in an active dying charcoal draft!");
          return;
        }
      }
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }

    updateHUD();
  }

  function draw() {
    // Low-contrast blacksmith bellows room background
    ctx.fillStyle = "#110c0a";
    ctx.fillRect(0, 0, W, H);

    // Subtle stone arch & bellows silhouettes (muted background layer)
    ctx.fillStyle = "#19110e";
    ctx.fillRect(90, 60, 150, H - 120);
    ctx.fillRect(W - 240, 60, 150, H - 120);
    ctx.strokeStyle = "rgba(255, 130, 60, 0.045)";
    ctx.lineWidth = 1;
    for (let x = WALL; x < W - WALL; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, WALL);
      ctx.lineTo(x, H - WALL);
      ctx.stroke();
    }
    for (let y = WALL; y < H - WALL; y += 48) {
      ctx.beginPath();
      ctx.moveTo(WALL, y);
      ctx.lineTo(W - WALL, y);
      ctx.stroke();
    }

    if (shiftFlash > 0) {
      ctx.fillStyle = `rgba(255, 179, 71, ${shiftFlash * 0.22})`;
      ctx.fillRect(0, 0, W, H);
    }

    // High-contrast usable platforms & walls
    for (const plat of platforms) {
      ctx.fillStyle = "#4d2f22";
      ctx.fillRect(plat.x, plat.y, plat.w, plat.h);
      ctx.strokeStyle = "#a86c4c";
      ctx.lineWidth = 2;
      ctx.strokeRect(plat.x, plat.y, plat.w, plat.h);
    }

    // Pyrometers (distinct idle, selected, completed, and motion feedback states)
    for (const p of pyrometers) {
      const fil = FILAMENTS[p.targetIdx];
      const shakeX =
        !prefersReducedMotion && p.invalidShake > 0
          ? Math.sin(p.invalidShake * Math.PI * 6) * 5 * p.invalidShake
          : 0;
      const drawX = p.x + shakeX;
      const drawY = p.y;
      ctx.save();

      if (p.state === "completed" || p.successPulse > 0) {
        const ringR = p.r + 5 + (!prefersReducedMotion ? (1 - p.successPulse) * 8 : 0);
        ctx.beginPath();
        ctx.arc(drawX, drawY, ringR, 0, Math.PI * 2);
        ctx.strokeStyle =
          p.successPulse > 0 ? `rgba(77, 255, 158, ${0.4 + p.successPulse * 0.6})` : "rgba(77, 255, 158, 0.45)";
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }

      if (p.invalidShake > 0) {
        ctx.beginPath();
        ctx.arc(drawX, drawY, p.r + 6, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 46, 46, ${p.invalidShake})`;
        ctx.lineWidth = 3;
        ctx.stroke();
      }

      if (p.state === "selected") {
        ctx.beginPath();
        ctx.arc(drawX, drawY, p.r + 7, 0, Math.PI * 2);
        ctx.strokeStyle = "#fff2cc";
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.beginPath();
      ctx.arc(drawX, drawY, p.r, 0, Math.PI * 2);
      ctx.fillStyle =
        p.state === "completed" ? "#1f3327" : p.state === "selected" ? "#36221b" : "#261814";
      ctx.fill();
      ctx.lineWidth = p.state === "selected" ? 4 : 3;
      ctx.strokeStyle = p.invalidShake > 0 ? "#ff2e2e" : p.state === "completed" ? "#4dff9e" : fil.color;
      ctx.stroke();

      // Temperature drift arc, target stripe, and separate melt threshold
      if (p.state !== "completed") {
        // Target stripe band
        const tStart = -Math.PI / 2 + Math.PI * 2 * TARGET_STRIPE_MIN;
        const tEnd = -Math.PI / 2 + Math.PI * 2 * TARGET_STRIPE_MAX;
        ctx.beginPath();
        ctx.arc(drawX, drawY, p.r - 6, tStart, tEnd);
        ctx.strokeStyle = "rgba(77, 255, 158, 0.55)";
        ctx.lineWidth = 6;
        ctx.stroke();

        // Current temperature drift arc
        ctx.beginPath();
        ctx.arc(drawX, drawY, p.r - 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, p.heat));
        ctx.strokeStyle = p.heat > 0.75 ? "#ff2e2e" : "#ffd27d";
        ctx.lineWidth = 3;
        ctx.stroke();

        // Separate melt threshold tick
        const meltAngle = -Math.PI / 2 + Math.PI * 2 * MELT_THRESHOLD;
        const mx1 = drawX + Math.cos(meltAngle) * (p.r - 10);
        const my1 = drawY + Math.sin(meltAngle) * (p.r - 10);
        const mx2 = drawX + Math.cos(meltAngle) * (p.r - 2);
        const my2 = drawY + Math.sin(meltAngle) * (p.r - 2);
        ctx.beginPath();
        ctx.moveTo(mx1, my1);
        ctx.lineTo(mx2, my2);
        ctx.strokeStyle = "#ff2e2e";
        ctx.lineWidth = 3;
        ctx.stroke();
      }

      // Center filament symbol / completed core
      ctx.font = "700 14px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = p.invalidShake > 0 ? "#ff2e2e" : p.state === "completed" ? "#4dff9e" : fil.color;
      ctx.fillText(p.state === "completed" ? "✓" : fil.symbol, drawX, drawY + 1);
      ctx.restore();
    }

    // Short hint on first interaction
    if (!firstInteractionDone && state === "playing" && pyrometers.length > 0) {
      const target = pyrometers[0];
      ctx.save();
      ctx.font = "600 13px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(20, 13, 10, 0.85)";
      ctx.fillRect(target.x - 110, target.y - 54, 220, 24);
      ctx.strokeStyle = "#ffcf87";
      ctx.lineWidth = 1;
      ctx.strokeRect(target.x - 110, target.y - 54, 220, 24);
      ctx.fillStyle = "#ffcf87";
      ctx.fillText("Press E or Click to match filament", target.x, target.y - 38);
      ctx.restore();
    }

    // Dying charcoal drafts (warning, active, recovery)
    for (const d of drafts) {
      const pulse = 1 + Math.sin(d.phase) * 0.14;
      ctx.save();
      if (d.hazardState === "warning") {
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r * 1.25 * pulse, 0, Math.PI * 2);
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = "#ffb833";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(80, 60, 48, 0.55)";
        ctx.fill();
      } else if (d.hazardState === "active") {
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r * pulse, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(180, 48, 32, 0.82)";
        ctx.fill();
        ctx.strokeStyle = "#ff5e42";
        ctx.lineWidth = 3;
        ctx.stroke();
      } else {
        // recovery window
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r * 0.9, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(60, 56, 54, 0.38)";
        ctx.fill();
        ctx.strokeStyle = "rgba(140, 130, 125, 0.45)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Particles
    for (const pt of particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
    }
    ctx.globalAlpha = 1;

    // Player
    const activeFil = FILAMENTS[filamentIndex];
    ctx.save();
    ctx.beginPath();
    ctx.arc(player.x, player.y, player.r, 0, Math.PI * 2);
    ctx.fillStyle = player.invuln > 0 && Math.floor(player.invuln * 12) % 2 === 0 ? "#ffffff" : "#f4d7b7";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = activeFil.color;
    ctx.stroke();
    ctx.restore();
  }

  function loop(timestamp) {
    const dt = Math.min(0.05, (timestamp - lastTime) / 1000 || 0);
    lastTime = timestamp;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  resetGame();
  requestAnimationFrame(loop);
})();
