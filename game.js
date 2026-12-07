(() => {
  "use strict";

  const CANVAS_W = 960;
  const CANVAS_H = 540;
  const TANK = { left: 40, right: 920, top: 30, bottom: 500 };
  const WATER_MAX_H = 400; // 0% -> y=500, 100% -> y=100
  const GRAVITY = 1180;
  const WATER_RATE = 28; // % per second

  // DOM References
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const hudLevel = document.getElementById("hud-level");
  const hudScore = document.getElementById("hud-score");
  const hudTimer = document.getElementById("hud-timer");
  const hudTimerPill = document.getElementById("hud-timer-pill");
  const hudWater = document.getElementById("hud-water");
  const hudSwitches = document.getElementById("hud-switches");
  const dockWaterPct = document.getElementById("dock-water-pct");
  const dockWaterFill = document.getElementById("dock-water-fill");

  const overlays = {
    menu: document.getElementById("overlay-menu"),
    pause: document.getElementById("overlay-pause"),
    complete: document.getElementById("overlay-complete"),
    gameover: document.getElementById("overlay-gameover"),
    victory: document.getElementById("overlay-victory")
  };

  // Buttons
  const btnPlay = document.getElementById("btn-play");
  const btnStartL1 = document.getElementById("btn-start-l1");
  const btnStartL2 = document.getElementById("btn-start-l2");
  const btnSound = document.getElementById("btn-sound");
  const btnPause = document.getElementById("btn-pause");
  const btnRestartHud = document.getElementById("btn-restart-hud");
  const btnResume = document.getElementById("btn-resume");
  const btnRestartPause = document.getElementById("btn-restart-pause");
  const btnMenuPause = document.getElementById("btn-menu-pause");
  const btnNextLevel = document.getElementById("btn-next-level");
  const btnRestartComplete = document.getElementById("btn-restart-complete");
  const btnMenuComplete = document.getElementById("btn-menu-complete");
  const btnRestartGo = document.getElementById("btn-restart-go");
  const btnMenuGo = document.getElementById("btn-menu-go");
  const btnPlayAgain = document.getElementById("btn-play-again");
  const btnMenuVictory = document.getElementById("btn-menu-victory");

  const btnRaiseWater = document.getElementById("btn-raise-water");
  const btnLowerWater = document.getElementById("btn-lower-water");
  const touchLeft = document.getElementById("touch-left");
  const touchRight = document.getElementById("touch-right");
  const touchJump = document.getElementById("touch-jump");

  // Procedural Web Audio SFX Engine
  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.pumpCooldown = 0;
    }

    ensureContext() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    toggleMute() {
      this.muted = !this.muted;
      btnSound.textContent = this.muted ? "🔇" : "🔊";
    }

    tone(freq, dur, type = "sine", vol = 0.08, slideTo = null) {
      const ac = this.ensureContext();
      if (!ac) return;
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + dur);
      }
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }

    jump() {
      this.tone(240, 0.14, "triangle", 0.08, 480);
    }

    splash() {
      this.tone(180, 0.18, "sine", 0.07, 90);
      this.tone(320, 0.12, "triangle", 0.04, 140);
    }

    pumpTick(dir, dt) {
      this.pumpCooldown -= dt;
      if (this.pumpCooldown <= 0) {
        this.pumpCooldown = 0.11;
        this.tone(dir > 0 ? 155 : 115, 0.09, "sine", 0.035, dir > 0 ? 175 : 95);
      }
    }

    switchOn() {
      this.tone(523.25, 0.12, "triangle", 0.09);
      setTimeout(() => this.tone(659.25, 0.18, "triangle", 0.09), 70);
    }

    doorUnlock() {
      this.tone(330, 0.15, "sawtooth", 0.05, 440);
      setTimeout(() => this.tone(587.33, 0.25, "triangle", 0.09, 880), 90);
    }

    hazard() {
      this.tone(160, 0.28, "sawtooth", 0.11, 55);
    }

    victory() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => {
        setTimeout(() => this.tone(n, 0.22, "triangle", 0.09), i * 95);
      });
    }
  }

  const sfx = new AudioEngine();

  // Input Manager (Keyboard + On-Screen Touch/Mouse)
  const input = {
    left: false,
    right: false,
    jump: false,
    jumpPressed: false,
    raiseWater: false,
    lowerWater: false,
    touchLeft: false,
    touchRight: false,
    touchJump: false,
    btnRaise: false,
    btnLower: false
  };

  function bindHoldButton(el, prop, onPress = null) {
    const start = (e) => {
      e.preventDefault();
      sfx.ensureContext();
      if (!input[prop] && onPress) onPress();
      input[prop] = true;
      el.classList.add("active");
    };
    const end = (e) => {
      e.preventDefault();
      input[prop] = false;
      el.classList.remove("active");
    };
    el.addEventListener("pointerdown", start);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointerleave", end);
    el.addEventListener("pointercancel", end);
  }

  bindHoldButton(btnRaiseWater, "btnRaise");
  bindHoldButton(btnLowerWater, "btnLower");
  bindHoldButton(touchLeft, "touchLeft");
  bindHoldButton(touchRight, "touchRight");
  bindHoldButton(touchJump, "touchJump", () => {
    input.jumpPressed = true;
  });

  window.addEventListener("keydown", (e) => {
    const code = e.code;
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(code)) {
      e.preventDefault();
    }
    sfx.ensureContext();

    if (code === "ArrowLeft" || code === "KeyA") input.left = true;
    if (code === "ArrowRight" || code === "KeyD") input.right = true;
    if (code === "Space" || code === "ArrowUp") {
      if (!input.jump) input.jumpPressed = true;
      input.jump = true;
    }
    if (code === "KeyW") input.raiseWater = true;
    if (code === "KeyS") input.lowerWater = true;

    if (code === "KeyR" && (game.state === "PLAYING" || game.state === "GAME_OVER")) {
      startLevel(game.currentLevelIndex);
    }
    if ((code === "KeyP" || code === "Escape") && (game.state === "PLAYING" || game.state === "PAUSED")) {
      togglePause();
    }
  });

  window.addEventListener("keyup", (e) => {
    const code = e.code;
    if (code === "ArrowLeft" || code === "KeyA") input.left = false;
    if (code === "ArrowRight" || code === "KeyD") input.right = false;
    if (code === "Space" || code === "ArrowUp") input.jump = false;
    if (code === "KeyW") input.raiseWater = false;
    if (code === "KeyS") input.lowerWater = false;
  });

  // Level Definitions
  function createLevelDefinitions() {
    return [
      // LEVEL 1: THE BEGINNER'S CHAMBER
      {
        index: 0,
        code: "LEVEL 1",
        name: "The Beginner's Chamber",
        hasTimer: false,
        timeLimit: 0,
        parTime: 40,
        parWaterAdjust: 130,
        initialWater: 15,
        spawn: { x: 82, y: 318 },
        hint: "Raise water (W) to float the wooden crate, cross to push the metal block, then lower water (S) to lock the switch.",
        platforms: [
          // Left spawn ledge
          { x: 40, y: 360, w: 150, h: 140, style: "bulkhead" },
          // Lower tank basin floor
          { x: 190, y: 470, w: 210, h: 30, style: "floor" },
          // Upper platform
          { x: 390, y: 260, w: 240, h: 28, style: "platform" },
          // Small left curb on Upper Platform (prevents pushing metal block left)
          { x: 398, y: 238, w: 16, h: 22, style: "curb" },
          // Divider wall below Upper Platform right edge (guides block down)
          { x: 602, y: 288, w: 28, h: 212, style: "bulkhead" },
          // Lower-right switch & exit floor
          { x: 630, y: 440, w: 290, h: 60, style: "bulkhead" },
          // Right catch curb after switch (jumpable by player, stops block on switch)
          { x: 736, y: 398, w: 18, h: 42, style: "curb" }
        ],
        movingPlatforms: [],
        shiftingFloors: [],
        spikes: [],
        currents: [
          // Gentle water intake stream pushing floating wooden box toward the upper platform
          { x: 190, y: 190, w: 165, h: 130, minWater: 48, vx: 52, maxX: 336 }
        ],
        boxes: [
          { id: "wood1", type: "wood", x: 248, y: 424, w: 46, h: 46, density: 0.48 },
          { id: "metal1", type: "metal", x: 478, y: 214, w: 46, h: 46, density: 2.6 }
        ],
        switches: [
          {
            id: "sw1",
            x: 646,
            y: 432,
            w: 76,
            h: 8,
            kind: "dry_heavy",
            label: "DRY WEIGHT SWITCH"
          }
        ],
        door: { x: 842, y: 368, w: 48, h: 72 }
      },

      // LEVEL 2: THE SHIFTING FLOOD CHAMBER
      {
        index: 1,
        code: "LEVEL 2",
        name: "The Shifting Flood Chamber",
        hasTimer: true,
        timeLimit: 120,
        parTime: 65,
        parWaterAdjust: 210,
        initialWater: 15,
        spawn: { x: 74, y: 298 },
        hint: "Float Crate 1 onto the shuttle, drop Metal 1 onto Switch 1, drop Metal 2 through the shifting floor, then hold water at 18%-33%!",
        platforms: [
          // Left spawn ledge
          { x: 40, y: 340, w: 110, h: 160, style: "bulkhead" },
          // Left wooden crate pocket
          { x: 150, y: 470, w: 80, h: 30, style: "floor" },
          // Spike pit 1 base
          { x: 230, y: 470, w: 140, h: 30, style: "floor" },
          // Central tower support pillar
          { x: 370, y: 267, w: 38, h: 233, style: "bulkhead" },
          // Small step on central pillar so player can climb back up easily
          { x: 408, y: 308, w: 30, h: 12, style: "platform" },
          // Central upper shelf (holds Metal Block 1, extra left standing room)
          { x: 350, y: 245, w: 116, h: 22, style: "platform" },
          // Left curb on central upper shelf
          { x: 352, y: 225, w: 16, h: 20, style: "curb" },
          // Switch 1 pedestal
          { x: 408, y: 370, w: 157, h: 130, style: "bulkhead" },
          // Right stop curb on Switch 1 pedestal
          { x: 548, y: 334, w: 17, h: 36, style: "curb" },
          // Switch 2 pit floor (under shifting floor)
          { x: 565, y: 470, w: 135, h: 30, style: "floor" },
          // Small curb separating spikes from Switch 2
          { x: 606, y: 446, w: 10, h: 24, style: "curb" },
          // Divider pillar between shifting floor and right well
          { x: 700, y: 370, w: 65, h: 130, style: "bulkhead" },
          // Right upper ledge (holds Metal Block 2, clear of Crate 2 shaft at x>=765)
          { x: 645, y: 225, w: 120, h: 22, style: "platform" },
          // Right curb on right upper ledge (forces push left)
          { x: 750, y: 205, w: 15, h: 20, style: "curb" },
          // Wooden Crate 2 well floor
          { x: 765, y: 470, w: 60, h: 30, style: "floor" },
          // Exit platform
          { x: 825, y: 370, w: 95, h: 130, style: "bulkhead" }
        ],
        movingPlatforms: [
          // MP1: Horizontal shuttle over spike pit 1
          { x: 200, y: 315, w: 84, h: 16, startX: 200, startY: 315, endX: 298, endY: 315, speed: 58, phase: 0 },
          // MP2: Upper horizontal shuttle between Central Shelf and Right Upper Ledge
          { x: 478, y: 238, w: 64, h: 16, startX: 478, startY: 238, endX: 558, endY: 238, speed: 66, phase: 0.5 }
        ],
        shiftingFloors: [
          // Periodically shifting hatch over Switch 2 pit
          { x: 565, y: 370, w: 135, h: 18, solidDur: 3.5, warnDur: 1.1, openDur: 2.5, timer: 0 }
        ],
        spikes: [
          { x: 232, y: 452, w: 136, h: 18 },
          { x: 567, y: 452, w: 38, h: 18 }
        ],
        currents: [
          // Gentle stream nudging Wooden Crate 1 over MP1 when water is raised
          { x: 150, y: 195, w: 145, h: 145, minWater: 52, vx: 46, maxX: 242 }
        ],
        boxes: [
          { id: "wood1", type: "wood", x: 167, y: 424, w: 46, h: 46, density: 0.48 },
          { id: "wood2", type: "wood", x: 772, y: 424, w: 46, h: 46, density: 0.48 },
          { id: "metal1", type: "metal", x: 406, y: 199, w: 46, h: 46, density: 2.6 },
          { id: "metal2", type: "metal", x: 676, y: 179, w: 46, h: 46, density: 2.6 }
        ],
        switches: [
          {
            id: "sw1",
            x: 468,
            y: 362,
            w: 74,
            h: 8,
            kind: "dry_heavy",
            label: "DRY (<34%)"
          },
          {
            id: "sw2",
            x: 618,
            y: 462,
            w: 78,
            h: 8,
            kind: "hydro_heavy",
            label: "SUBMERGED (>18%)"
          }
        ],
        door: { x: 852, y: 298, w: 48, h: 72 }
      }
    ];
  }

  const LEVELS = createLevelDefinitions();

  // Game State
  const game = {
    state: "MENU", // MENU, PLAYING, PAUSED, LEVEL_COMPLETE, GAME_OVER, VICTORY
    currentLevelIndex: 0,
    totalScore: 0,
    runStats: { puzzle: 0, time: 0, efficiency: 0 },
    level: null,
    waterLevel: 15,
    waterVelocity: 0,
    totalWaterAdjusted: 0,
    elapsed: 0,
    timeLeft: 0,
    doorUnlocked: false,
    doorOpenAnim: 0,
    waveTime: 0,
    player: null,
    boxes: [],
    movingPlatforms: [],
    shiftingFloors: [],
    switches: [],
    bubbles: [],
    ripples: [],
    plankton: [],
    sparks: []
  };

  function waterLevelToY(pct) {
    return TANK.bottom - (pct / 100) * WATER_MAX_H;
  }

  function createPlayer(spawn) {
    return {
      x: spawn.x,
      y: spawn.y,
      w: 28,
      h: 42,
      vx: 0,
      vy: 0,
      facing: 1,
      onGround: false,
      inWater: false,
      submergedRatio: 0,
      standingOn: null,
      walkAnim: 0,
      squash: 1
    };
  }

  function showOverlay(name) {
    Object.keys(overlays).forEach((key) => {
      overlays[key].classList.toggle("active", key === name);
    });
  }

  function startLevel(index) {
    const def = LEVELS[index];
    game.currentLevelIndex = index;
    game.level = def;
    game.state = "PLAYING";
    game.waterLevel = def.initialWater;
    game.waterVelocity = 0;
    game.totalWaterAdjusted = 0;
    game.elapsed = 0;
    game.timeLeft = def.hasTimer ? def.timeLimit : 0;
    game.doorUnlocked = false;
    game.doorOpenAnim = 0;

    game.player = createPlayer(def.spawn);
    game.boxes = def.boxes.map((b) => ({
      ...b,
      vx: 0,
      vy: 0,
      onGround: false,
      inWater: false,
      submergedRatio: 0,
      standingOn: null,
      tilt: 0
    }));
    game.movingPlatforms = def.movingPlatforms.map((mp) => ({
      ...mp,
      dx: 0,
      dy: 0,
      t: mp.phase || 0
    }));
    game.shiftingFloors = def.shiftingFloors.map((sf) => ({
      ...sf,
      state: "solid", // solid, warning, open
      openRatio: 0
    }));
    game.switches = def.switches.map((sw) => ({
      ...sw,
      active: false,
      awarded: false,
      pressAmount: 0,
      statusText: sw.kind === "dry_heavy" ? "WAIT BLOCK" : "WAIT BLOCK"
    }));

    game.bubbles = [];
    game.ripples = [];
    game.sparks = [];
    initAmbientParticles();

    showOverlay(null);
    updateHUD();
  }

  function initAmbientParticles() {
    game.plankton = [];
    for (let i = 0; i < 34; i++) {
      game.plankton.push({
        x: TANK.left + Math.random() * (TANK.right - TANK.left),
        y: TANK.top + Math.random() * (TANK.bottom - TANK.top),
        r: 1 + Math.random() * 1.8,
        vx: (Math.random() - 0.5) * 10,
        vy: (Math.random() - 0.5) * 8,
        alpha: 0.15 + Math.random() * 0.35
      });
    }
  }

  function spawnBubble(x, y, count = 1, vyBase = -45) {
    for (let i = 0; i < count; i++) {
      game.bubbles.push({
        x: x + (Math.random() - 0.5) * 18,
        y: y + (Math.random() - 0.5) * 8,
        r: 2 + Math.random() * 3.5,
        vy: vyBase - Math.random() * 35,
        wobble: Math.random() * Math.PI * 2,
        alpha: 0.75
      });
    }
  }

  function spawnRipple(x, y, strength = 1) {
    game.ripples.push({
      x,
      y,
      rx: 6,
      maxRx: 24 + strength * 16,
      alpha: 0.85
    });
  }

  function togglePause() {
    if (game.state === "PLAYING") {
      game.state = "PAUSED";
      showOverlay("pause");
    } else if (game.state === "PAUSED") {
      game.state = "PLAYING";
      showOverlay(null);
    }
  }

  function goToMenu() {
    game.state = "MENU";
    hudLevel.textContent = "MAIN MENU";
    showOverlay("menu");
  }

  function triggerGameOver(reason) {
    if (game.state !== "PLAYING") return;
    game.state = "GAME_OVER";
    sfx.hazard();
    document.getElementById("gameover-reason").textContent = reason;
    document.getElementById("go-score").textContent = game.totalScore.toLocaleString();
    showOverlay("gameover");
  }

  function completeCurrentLevel() {
    if (game.state !== "PLAYING") return;
    sfx.victory();

    const def = game.level;
    const puzzlePts = 500;
    let timeBonus = 0;
    if (def.hasTimer) {
      timeBonus = Math.max(0, Math.round(game.timeLeft * 12));
    } else {
      timeBonus = Math.max(50, Math.round(Math.max(0, def.parTime - game.elapsed) * 10 + 150));
    }
    const excessWater = Math.max(0, game.totalWaterAdjusted - def.parWaterAdjust);
    const efficiencyBonus = Math.max(50, Math.round(400 - excessWater * 2.2));

    const levelGain = puzzlePts + timeBonus + efficiencyBonus;
    game.totalScore += levelGain;
    game.runStats.puzzle += puzzlePts;
    game.runStats.time += timeBonus;
    game.runStats.efficiency += efficiencyBonus;

    updateHUD();

    if (game.currentLevelIndex < LEVELS.length - 1) {
      game.state = "LEVEL_COMPLETE";
      document.getElementById("complete-title").textContent = `${def.code} COMPLETED`;
      document.getElementById("bd-puzzle").textContent = `+${puzzlePts}`;
      document.getElementById("bd-time").textContent = `+${timeBonus}`;
      document.getElementById("bd-efficiency").textContent = `+${efficiencyBonus}`;
      document.getElementById("bd-total").textContent = game.totalScore.toLocaleString();
      showOverlay("complete");
    } else {
      game.state = "VICTORY";
      document.getElementById("vic-puzzle").textContent = `+${game.runStats.puzzle}`;
      document.getElementById("vic-time").textContent = `+${game.runStats.time}`;
      document.getElementById("vic-efficiency").textContent = `+${game.runStats.efficiency}`;
      document.getElementById("vic-total").textContent = game.totalScore.toLocaleString();
      showOverlay("victory");
    }
  }

  // Geometry & Collision Helpers
  function aabbOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function getSolidRects() {
    const solids = [
      // Tank walls
      { x: 0, y: 0, w: TANK.left, h: CANVAS_H },
      { x: TANK.right, y: 0, w: CANVAS_W - TANK.right, h: CANVAS_H },
      { x: 0, y: 0, w: CANVAS_W, h: TANK.top },
      { x: 0, y: TANK.bottom, w: CANVAS_W, h: CANVAS_H - TANK.bottom }
    ];
    for (const p of game.level.platforms) solids.push(p);
    for (const mp of game.movingPlatforms) solids.push(mp);
    for (const sf of game.shiftingFloors) {
      if (sf.state !== "open") solids.push(sf);
    }
    return solids;
  }

  function updateMovingPlatforms(dt) {
    for (const mp of game.movingPlatforms) {
      const prevX = mp.x;
      const prevY = mp.y;
      const dist = Math.hypot(mp.endX - mp.startX, mp.endY - mp.startY);
      if (dist > 0) {
        mp.t += (mp.speed * dt) / dist;
        const alpha = 0.5 - 0.5 * Math.cos(mp.t * Math.PI);
        mp.x = mp.startX + (mp.endX - mp.startX) * alpha;
        mp.y = mp.startY + (mp.endY - mp.startY) * alpha;
      }
      mp.dx = mp.x - prevX;
      mp.dy = mp.y - prevY;
    }
  }

  function updateShiftingFloors(dt) {
    for (const sf of game.shiftingFloors) {
      const cycle = sf.solidDur + sf.warnDur + sf.openDur;
      sf.timer = (sf.timer + dt) % cycle;
      if (sf.timer < sf.solidDur) {
        sf.state = "solid";
        sf.openRatio = Math.max(0, sf.openRatio - dt * 6);
      } else if (sf.timer < sf.solidDur + sf.warnDur) {
        sf.state = "warning";
        sf.openRatio = Math.max(0, sf.openRatio - dt * 6);
      } else {
        sf.state = "open";
        sf.openRatio = Math.min(1, sf.openRatio + dt * 7);
      }
    }
  }

  function updateWater(dt) {
    const raise = input.raiseWater || input.btnRaise;
    const lower = input.lowerWater || input.btnLower;
    let dir = 0;
    if (raise && !lower) dir = 1;
    else if (lower && !raise) dir = -1;

    if (dir !== 0) {
      const prev = game.waterLevel;
      game.waterLevel = Math.max(5, Math.min(90, game.waterLevel + dir * WATER_RATE * dt));
      const delta = Math.abs(game.waterLevel - prev);
      if (delta > 0.001) {
        game.totalWaterAdjusted += delta;
        sfx.pumpTick(dir, dt);
        if (Math.random() < 0.35) {
          const wy = waterLevelToY(game.waterLevel);
          spawnBubble(TANK.left + 16 + Math.random() * 24, wy + 16 + Math.random() * 40, 1, -60);
        }
      }
      game.waterVelocity = dir * WATER_RATE;
    } else {
      game.waterVelocity = 0;
    }
  }

  function resolveBoxPhysics(dt, solids) {
    const waterY = waterLevelToY(game.waterLevel);

    // Carry boxes standing on moving platforms first
    for (const box of game.boxes) {
      if (box.standingOn && box.standingOn.dx !== undefined) {
        box.x += box.standingOn.dx;
        box.y += box.standingOn.dy;
      }
    }

    for (const box of game.boxes) {
      const submergedH = Math.max(0, Math.min(box.y + box.h, TANK.bottom) - Math.max(box.y, waterY));
      box.submergedRatio = Math.max(0, Math.min(1, submergedH / box.h));
      const nowInWater = box.submergedRatio > 0.05;

      if (nowInWater && !box.inWater && box.vy > 110) {
        sfx.splash();
        spawnRipple(box.x + box.w / 2, waterY, 1.3);
        spawnBubble(box.x + box.w / 2, waterY + 10, 5, -50);
      }
      box.inWater = nowInWater;

      if (box.submergedRatio > 0) {
        const buoyantAcc = GRAVITY * (box.submergedRatio / box.density);
        box.vy += (GRAVITY - buoyantAcc) * dt;
        const dampY = box.type === "wood" ? 7.8 : 4.5;
        box.vy *= Math.exp(-dampY * dt);
        box.vx *= Math.exp(-5.0 * dt);

        // Gentle chamber current for wooden crates if active
        if (box.type === "wood") {
          for (const cur of game.level.currents) {
            if (game.waterLevel >= cur.minWater && aabbOverlap(box, cur) && box.x < cur.maxX) {
              box.vx = Math.max(box.vx, cur.vx);
            }
          }
          box.tilt = Math.sin(game.waveTime * 3.2 + box.x * 0.04) * 0.04 * (1 - Math.abs(box.submergedRatio - 0.5));
        } else if (box.vy > 40 && Math.random() < 0.25) {
          spawnBubble(box.x + box.w / 2, box.y + 4, 1, -35);
        }
      } else {
        box.vy += GRAVITY * dt;
        box.vx *= Math.exp((box.onGround ? -15 : -5) * dt);
        box.tilt *= Math.exp(-10 * dt);
      }

      // Clamp extreme velocities
      box.vx = Math.max(-240, Math.min(240, box.vx));
      box.vy = Math.max(-500, Math.min(550, box.vy));

      // Horizontal move + solid collision
      box.x += box.vx * dt;
      for (const s of solids) {
        if (aabbOverlap(box, s)) {
          if (box.vx > 0) box.x = s.x - box.w;
          else if (box.vx < 0) box.x = s.x + s.w;
          box.vx = 0;
        }
      }

      // Horizontal box-vs-box collision
      for (const other of game.boxes) {
        if (other === box) continue;
        if (aabbOverlap(box, other)) {
          if (box.x < other.x) box.x = other.x - box.w;
          else box.x = other.x + other.w;
          box.vx = 0;
        }
      }

      // Vertical move + solid collision
      box.onGround = false;
      box.standingOn = null;
      box.y += box.vy * dt;

      for (const s of solids) {
        if (aabbOverlap(box, s)) {
          if (box.vy >= 0) {
            box.y = s.y - box.h;
            box.vy = 0;
            box.onGround = true;
            box.standingOn = s;
          } else {
            box.y = s.y + s.h;
            box.vy = 0;
          }
        }
      }

      // Vertical box-vs-box stacking
      for (const other of game.boxes) {
        if (other === box) continue;
        if (aabbOverlap(box, other)) {
          if (box.vy >= 0 && box.y + box.h - box.vy * dt <= other.y + 12) {
            box.y = other.y - box.h;
            box.vy = 0;
            box.onGround = true;
            box.standingOn = other;
          } else if (box.vy < 0) {
            box.y = other.y + other.h;
            box.vy = 0;
          }
        }
      }
    }
  }

  function tryPushBox(box, moveDx, solids) {
    const pushFactor = box.type === "wood" ? 0.85 : 0.58;
    const desiredDx = moveDx * pushFactor;
    const oldX = box.x;
    box.x += desiredDx;

    let blocked = false;
    for (const s of solids) {
      if (aabbOverlap(box, s)) {
        blocked = true;
        break;
      }
    }
    if (!blocked) {
      for (const other of game.boxes) {
        if (other !== box && aabbOverlap(box, other)) {
          blocked = true;
          break;
        }
      }
    }
    if (blocked) {
      box.x = oldX;
      return false;
    }
    return true;
  }

  function resolvePlayerPhysics(dt, solids) {
    const p = game.player;
    const waterY = waterLevelToY(game.waterLevel);

    // Carry player if standing on a moving platform or box
    if (p.standingOn) {
      if (p.standingOn.dx !== undefined) {
        p.x += p.standingOn.dx;
        p.y += p.standingOn.dy;
      } else if (p.standingOn.vx !== undefined && p.standingOn.type) {
        // Standing on a crate/block: follow gentle horizontal drift if not blocked
        p.x += p.standingOn.vx * dt * 0.5;
      }
    }

    const submergedH = Math.max(0, Math.min(p.y + p.h, TANK.bottom) - Math.max(p.y, waterY));
    p.submergedRatio = Math.max(0, Math.min(1, submergedH / p.h));
    const nowInWater = p.submergedRatio > 0.25;

    if (nowInWater && !p.inWater && p.vy > 120) {
      sfx.splash();
      spawnRipple(p.x + p.w / 2, waterY, 1.1);
      spawnBubble(p.x + p.w / 2, waterY + 12, 6, -55);
    }
    p.inWater = nowInWater;

    // Horizontal movement
    const moveDir = (input.right || input.touchRight ? 1 : 0) - (input.left || input.touchLeft ? 1 : 0);
    const maxSpeed = p.inWater ? 185 : 235;
    const targetVx = moveDir * maxSpeed;
    const accel = p.onGround ? 18 : (p.inWater ? 10 : 12);
    p.vx += (targetVx - p.vx) * Math.min(1, accel * dt);
    if (Math.abs(moveDir) > 0) {
      p.facing = moveDir;
      p.walkAnim += dt * (p.inWater ? 6 : 11);
    }

    // Vertical movement (gravity + swimming + jumping)
    if (p.inWater) {
      // Gentle buoyancy so player never drowns or gets stuck
      const floatGravity = GRAVITY * (0.28 - p.submergedRatio * 0.26);
      p.vy += floatGravity * dt;
      p.vy *= Math.exp(-4.2 * dt);

      if (input.jump || input.touchJump) {
        const atSurface = p.y < waterY + 6;
        if (atSurface && input.jumpPressed) {
          p.vy = -410;
          sfx.jump();
          spawnRipple(p.x + p.w / 2, waterY, 0.9);
        } else {
          p.vy = Math.max(p.vy - 920 * dt, -245);
          if (Math.random() < 0.22) spawnBubble(p.x + p.w / 2, p.y + p.h - 6, 1, -30);
        }
      }
    } else {
      p.vy += GRAVITY * dt;
      if (input.jumpPressed && p.onGround) {
        p.vy = -475;
        p.onGround = false;
        p.standingOn = null;
        p.squash = 1.18;
        sfx.jump();
      }
    }

    input.jumpPressed = false;
    p.squash += (1 - p.squash) * Math.min(1, 12 * dt);
    p.vy = Math.max(-540, Math.min(620, p.vy));

    // Horizontal step + pushing boxes + wall collision
    const dx = p.vx * dt;
    p.x += dx;

    for (const box of game.boxes) {
      if (aabbOverlap(p, box)) {
        const verticalOverlap = Math.min(p.y + p.h, box.y + box.h) - Math.max(p.y, box.y);
        if (verticalOverlap > 8) {
          // Push horizontally
          const pushDx = p.x + p.w / 2 < box.x + box.w / 2 ? Math.max(0, dx) : Math.min(0, dx);
          if (Math.abs(pushDx) > 0.01) {
            tryPushBox(box, pushDx, solids);
          }
          if (aabbOverlap(p, box)) {
            if (p.x + p.w / 2 < box.x + box.w / 2) p.x = box.x - p.w;
            else p.x = box.x + box.w;
            p.vx = 0;
          }
        }
      }
    }

    for (const s of solids) {
      if (aabbOverlap(p, s)) {
        if (dx > 0) p.x = s.x - p.w;
        else if (dx < 0) p.x = s.x + s.w;
        p.vx = 0;
      }
    }

    // Vertical step + platform/box landing
    p.onGround = false;
    p.standingOn = null;
    const dy = p.vy * dt;
    p.y += dy;

    for (const s of solids) {
      if (aabbOverlap(p, s)) {
        if (p.vy >= 0) {
          p.y = s.y - p.h;
          if (p.vy > 180) p.squash = 0.85;
          p.vy = 0;
          p.onGround = true;
          p.standingOn = s;
        } else {
          p.y = s.y + s.h;
          p.vy = 0;
        }
      }
    }

    for (const box of game.boxes) {
      if (aabbOverlap(p, box)) {
        if (p.vy >= 0 && p.y + p.h - dy <= box.y + 14) {
          p.y = box.y - p.h;
          p.vy = 0;
          p.onGround = true;
          p.standingOn = box;
        } else if (p.vy < 0 && p.y - dy >= box.y + box.h - 14) {
          p.y = box.y + box.h;
          p.vy = 0;
        }
      }
    }
  }

  function updateSwitchesAndDoor(dt) {
    const waterY = waterLevelToY(game.waterLevel);
    let activeCount = 0;

    for (const sw of game.switches) {
      let hasMetal = false;
      for (const box of game.boxes) {
        if (box.type !== "metal") continue;
        const overlapX = Math.min(box.x + box.w, sw.x + sw.w) - Math.max(box.x, sw.x);
        const nearY = Math.abs((box.y + box.h) - (sw.y + sw.h)) <= 8;
        if (overlapX >= 18 && nearY) {
          hasMetal = true;
          break;
        }
      }

      let nowActive = false;
      if (!hasMetal) {
        sw.pressAmount += (0 - sw.pressAmount) * Math.min(1, 10 * dt);
        sw.statusText = "NEEDS METAL";
      } else if (sw.kind === "dry_heavy") {
        // Must be dry (water below switch surface)
        if (waterY > sw.y + 4) {
          nowActive = true;
          sw.pressAmount += (1 - sw.pressAmount) * Math.min(1, 12 * dt);
          sw.statusText = "ACTIVE";
        } else {
          sw.pressAmount += (0.45 - sw.pressAmount) * Math.min(1, 10 * dt);
          sw.statusText = "DRAIN WATER";
        }
      } else if (sw.kind === "hydro_heavy") {
        // Must be submerged (>= 18% water, i.e., waterY <= sw.y - 34)
        if (waterY <= sw.y - 34) {
          nowActive = true;
          sw.pressAmount += (1 - sw.pressAmount) * Math.min(1, 12 * dt);
          sw.statusText = "ACTIVE";
        } else {
          sw.pressAmount += (0.45 - sw.pressAmount) * Math.min(1, 10 * dt);
          sw.statusText = "NEED WATER";
        }
      }

      if (nowActive && !sw.active) {
        sfx.switchOn();
        if (!sw.awarded) {
          sw.awarded = true;
          game.totalScore += 250;
          game.runStats.puzzle += 250;
        }
      }
      sw.active = nowActive;
      if (sw.active) activeCount++;
    }

    const allActive = activeCount === game.switches.length;
    if (allActive && !game.doorUnlocked) {
      game.doorUnlocked = true;
      sfx.doorUnlock();
    } else if (!allActive && game.doorUnlocked) {
      game.doorUnlocked = false;
    }

    const targetOpen = game.doorUnlocked ? 1 : 0;
    game.doorOpenAnim += (targetOpen - game.doorOpenAnim) * Math.min(1, 7 * dt);
  }

  function checkHazardsAndExit() {
    const p = game.player;
    // Hazard spikes (inset 4px for fair hitbox)
    for (const sp of game.level.spikes) {
      const hitBox = { x: sp.x + 4, y: sp.y + 4, w: sp.w - 8, h: sp.h - 4 };
      if (aabbOverlap(p, hitBox)) {
        triggerGameOver("You touched high-voltage hazard spikes!");
        return;
      }
    }

    // Exit door check
    if (game.doorUnlocked) {
      const door = game.level.door;
      if (aabbOverlap(p, door)) {
        completeCurrentLevel();
      }
    }
  }

  function updateParticles(dt) {
    const waterY = waterLevelToY(game.waterLevel);

    // Ambient plankton
    for (const pl of game.plankton) {
      pl.x += pl.vx * dt;
      pl.y += pl.vy * dt;
      if (pl.x < TANK.left) pl.x = TANK.right - 2;
      if (pl.x > TANK.right) pl.x = TANK.left + 2;
      if (pl.y < TANK.top) pl.y = TANK.bottom - 2;
      if (pl.y > TANK.bottom) pl.y = TANK.top + 2;
    }

    // Periodic ambient water bubbles
    if (Math.random() < 0.18) {
      const bx = TANK.left + 20 + Math.random() * (TANK.right - TANK.left - 40);
      const by = waterY + 20 + Math.random() * Math.max(10, TANK.bottom - waterY - 24);
      if (by < TANK.bottom) spawnBubble(bx, by, 1, -38);
    }

    // Update rising bubbles
    for (let i = game.bubbles.length - 1; i >= 0; i--) {
      const b = game.bubbles[i];
      b.wobble += dt * 5;
      b.x += Math.sin(b.wobble) * 14 * dt;
      b.y += b.vy * dt;
      if (b.y <= waterY + 2) {
        if (Math.random() < 0.25) spawnRipple(b.x, waterY, 0.35);
        game.bubbles.splice(i, 1);
      }
    }

    // Update surface ripples
    for (let i = game.ripples.length - 1; i >= 0; i--) {
      const r = game.ripples[i];
      r.rx += 42 * dt;
      r.alpha -= 1.2 * dt;
      if (r.alpha <= 0 || r.rx >= r.maxRx) {
        game.ripples.splice(i, 1);
      }
    }
  }

  function updateHUD() {
    const pct = Math.round(game.waterLevel);
    hudWater.textContent = `${pct}%`;
    dockWaterPct.textContent = `${pct}%`;
    dockWaterFill.style.width = `${pct}%`;
    hudScore.textContent = game.totalScore.toLocaleString();

    if (!game.level) return;
    hudLevel.textContent = `${game.level.code}: ${game.level.name.toUpperCase()}`;
    const activeSw = game.switches.filter((s) => s.active).length;
    hudSwitches.textContent = `${activeSw} / ${game.switches.length}`;

    if (game.level.hasTimer) {
      const secs = Math.ceil(Math.max(0, game.timeLeft));
      const m = Math.floor(secs / 60);
      const s = secs % 60;
      hudTimer.textContent = `${m}:${s < 10 ? "0" : ""}${s}`;
      hudTimerPill.classList.toggle("urgent", secs <= 20);
    } else {
      hudTimer.textContent = "SAFE";
      hudTimerPill.classList.remove("urgent");
    }
  }

  // ==================== RENDERER ====================

  function drawBackground() {
    // Deep laboratory hull gradient
    const bgGrad = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
    bgGrad.addColorStop(0, "#081a2e");
    bgGrad.addColorStop(0.55, "#051222");
    bgGrad.addColorStop(1, "#030b16");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Subtle background lab grid panels
    ctx.strokeStyle = "rgba(56, 189, 248, 0.06)";
    ctx.lineWidth = 1;
    for (let x = 80; x < TANK.right; x += 80) {
      ctx.beginPath();
      ctx.moveTo(x, TANK.top);
      ctx.lineTo(x, TANK.bottom);
      ctx.stroke();
    }
    for (let y = 80; y < TANK.bottom; y += 70) {
      ctx.beginPath();
      ctx.moveTo(TANK.left, y);
      ctx.lineTo(TANK.right, y);
      ctx.stroke();
    }

    // Overhead lab spotlights
    for (const lx of [220, 480, 740]) {
      const cone = ctx.createRadialGradient(lx, 30, 8, lx, 220, 260);
      cone.addColorStop(0, "rgba(125, 211, 252, 0.10)");
      cone.addColorStop(1, "rgba(125, 211, 252, 0)");
      ctx.fillStyle = cone;
      ctx.fillRect(lx - 220, 30, 440, 360);

      // Fixture bar
      ctx.fillStyle = "#1a3c5c";
      ctx.fillRect(lx - 24, 24, 48, 8);
      ctx.fillStyle = "#7dd3fc";
      ctx.fillRect(lx - 18, 30, 36, 3);
    }

    // Ambient floating dust/plankton
    for (const pl of game.plankton) {
      ctx.fillStyle = `rgba(186, 230, 253, ${pl.alpha})`;
      ctx.beginPath();
      ctx.arc(pl.x, pl.y, pl.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Depth Ruler on Left Tank Wall
    ctx.fillStyle = "rgba(148, 197, 235, 0.5)";
    ctx.font = "bold 9px Segoe UI, sans-serif";
    ctx.textAlign = "right";
    for (let pct = 10; pct <= 90; pct += 10) {
      const ry = waterLevelToY(pct);
      ctx.fillStyle = "rgba(56, 189, 248, 0.25)";
      ctx.fillRect(TANK.left, ry, pct % 20 === 0 ? 12 : 7, 1.5);
      if (pct % 20 === 0) {
        ctx.fillStyle = "rgba(148, 197, 235, 0.65)";
        ctx.fillText(`${pct}%`, TANK.left + 34, ry + 3);
      }
    }

    // Level 2 Sweet-Spot Water Target Band (18% - 33%)
    if (game.level && game.level.index === 1) {
      const yTop = waterLevelToY(33);
      const yBot = waterLevelToY(18);
      ctx.fillStyle = "rgba(16, 185, 129, 0.14)";
      ctx.fillRect(TANK.left, yTop, 10, yBot - yTop);
      ctx.fillStyle = "#34d399";
      ctx.fillRect(TANK.left, yTop, 14, 1.5);
      ctx.fillRect(TANK.left, yBot, 14, 1.5);
    }
  }

  function drawCurrents() {
    if (!game.level) return;
    for (const cur of game.level.currents) {
      if (game.waterLevel < cur.minWater) continue;
      // Intake nozzle
      ctx.fillStyle = "#1d456b";
      ctx.fillRect(cur.x - 10, cur.y + 40, 12, 34);
      ctx.fillStyle = "#38bdf8";
      ctx.fillRect(cur.x, cur.y + 44, 4, 26);

      // Animated stream lines
      ctx.strokeStyle = "rgba(125, 211, 252, 0.34)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const offset = ((game.waveTime * 75 + i * 38) % cur.w);
        const sy = cur.y + 38 + i * 20;
        ctx.beginPath();
        ctx.moveTo(cur.x + offset, sy);
        ctx.lineTo(Math.min(cur.x + cur.w, cur.x + offset + 22), sy);
        ctx.stroke();
      }
    }
  }

  function drawPlatforms() {
    for (const p of game.level.platforms) {
      if (p.style === "bulkhead") {
        const grad = ctx.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
        grad.addColorStop(0, "#1d3d5e");
        grad.addColorStop(1, "#0c1f34");
        ctx.fillStyle = grad;
        ctx.fillRect(p.x, p.y, p.w, p.h);
        ctx.fillStyle = "#336593";
        ctx.fillRect(p.x, p.y, p.w, 4);
        ctx.strokeStyle = "#0a1626";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1);
      } else if (p.style === "curb") {
        ctx.fillStyle = "#3b6287";
        ctx.fillRect(p.x, p.y, p.w, p.h);
        ctx.fillStyle = "#f59e0b";
        ctx.fillRect(p.x, p.y, p.w, 4);
      } else {
        ctx.fillStyle = "#1b3a59";
        ctx.fillRect(p.x, p.y, p.w, p.h);
        ctx.fillStyle = "#3e78ab";
        ctx.fillRect(p.x, p.y, p.w, 4);
        ctx.strokeStyle = "#0d2238";
        ctx.strokeRect(p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1);
      }
    }

    // Moving Platforms
    for (const mp of game.movingPlatforms) {
      // Guide rail track
      ctx.strokeStyle = "rgba(56, 189, 248, 0.25)";
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(mp.startX + mp.w / 2, mp.startY + mp.h / 2);
      ctx.lineTo(mp.endX + mp.w / 2, mp.endY + mp.h / 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Platform deck
      ctx.fillStyle = "#173c5e";
      ctx.fillRect(mp.x, mp.y, mp.w, mp.h);
      ctx.fillStyle = "#38bdf8";
      ctx.fillRect(mp.x, mp.y, mp.w, 3);
      // Hazard stripe accent
      ctx.fillStyle = "#f59e0b";
      ctx.fillRect(mp.x + 4, mp.y + mp.h - 4, mp.w - 8, 2);
    }

    // Periodically Shifting Floors
    for (const sf of game.shiftingFloors) {
      const half = sf.w / 2;
      const retract = sf.openRatio * (half - 6);
      const isWarn = sf.state === "warning" && Math.floor(game.waveTime * 10) % 2 === 0;

      // Left & right shutter halves
      ctx.fillStyle = isWarn ? "#b45309" : (sf.state === "open" ? "#334155" : "#254e75");
      ctx.fillRect(sf.x, sf.y, half - retract, sf.h);
      ctx.fillRect(sf.x + half + retract, sf.y, half - retract, sf.h);

      ctx.fillStyle = isWarn ? "#fbbf24" : "#38bdf8";
      ctx.fillRect(sf.x, sf.y, half - retract, 3);
      ctx.fillRect(sf.x + half + retract, sf.y, half - retract, 3);

      // Cycle progress bar directly above/below shutter
      const cycle = sf.solidDur + sf.warnDur + sf.openDur;
      const ratio = 1 - sf.timer / cycle;
      ctx.fillStyle = "rgba(4, 15, 29, 0.75)";
      ctx.fillRect(sf.x + 24, sf.y + sf.h + 4, sf.w - 48, 4);
      ctx.fillStyle = sf.state === "open" ? "#ef4444" : (sf.state === "warning" ? "#f59e0b" : "#10b981");
      ctx.fillRect(sf.x + 24, sf.y + sf.h + 4, (sf.w - 48) * ratio, 4);
    }
  }

  function drawSpikes() {
    for (const sp of game.level.spikes) {
      const count = Math.max(2, Math.floor(sp.w / 14));
      const step = sp.w / count;
      ctx.fillStyle = "#dc2626";
      for (let i = 0; i < count; i++) {
        const sx = sp.x + i * step;
        ctx.beginPath();
        ctx.moveTo(sx + 1, sp.y + sp.h);
        ctx.lineTo(sx + step / 2, sp.y);
        ctx.lineTo(sx + step - 1, sp.y + sp.h);
        ctx.closePath();
        ctx.fill();

        // Bright hazard tip
        ctx.fillStyle = "#fca5a5";
        ctx.beginPath();
        ctx.moveTo(sx + step * 0.35, sp.y + sp.h * 0.45);
        ctx.lineTo(sx + step / 2, sp.y);
        ctx.lineTo(sx + step * 0.65, sp.y + sp.h * 0.45);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#dc2626";
      }
    }
  }

  function drawSwitches() {
    for (const sw of game.switches) {
      const depress = sw.pressAmount * 5;
      // Base housing
      ctx.fillStyle = "#162d45";
      ctx.fillRect(sw.x - 4, sw.y + 4, sw.w + 8, 6);

      // Moving pressure plate
      const color = sw.active ? "#10b981" : (sw.pressAmount > 0.2 ? "#f59e0b" : "#ef4444");
      ctx.fillStyle = color;
      ctx.fillRect(sw.x, sw.y + depress, sw.w, sw.h - depress * 0.4);

      // Glow bar
      ctx.fillStyle = sw.active ? "rgba(16, 185, 129, 0.28)" : "rgba(239, 68, 68, 0.18)";
      ctx.fillRect(sw.x - 4, sw.y - 8, sw.w + 8, 12);

      // Label plate under/above switch
      ctx.font = "bold 9px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = sw.active ? "#6ee7b7" : (sw.pressAmount > 0.2 ? "#fcd34d" : "#cbd5e1");
      ctx.fillText(sw.statusText, sw.x + sw.w / 2, sw.y + 22);
    }
  }

  function drawDoor() {
    const d = game.level.door;
    // Outer frame
    ctx.fillStyle = "#122a44";
    ctx.fillRect(d.x - 6, d.y - 8, d.w + 12, d.h + 8);
    ctx.strokeStyle = game.doorUnlocked ? "#10b981" : "#ef4444";
    ctx.lineWidth = 2;
    ctx.strokeRect(d.x - 6, d.y - 8, d.w + 12, d.h + 8);

    // Portal interior when unlocked
    const portalGrad = ctx.createLinearGradient(d.x, d.y, d.x, d.y + d.h);
    if (game.doorUnlocked) {
      portalGrad.addColorStop(0, "#34d399");
      portalGrad.addColorStop(1, "#047857");
    } else {
      portalGrad.addColorStop(0, "#1e293b");
      portalGrad.addColorStop(1, "#0f172a");
    }
    ctx.fillStyle = portalGrad;
    ctx.fillRect(d.x, d.y, d.w, d.h);

    // Sliding blast shutter
    const closedH = d.h * (1 - game.doorOpenAnim);
    if (closedH > 2) {
      ctx.fillStyle = "#2b4663";
      ctx.fillRect(d.x, d.y, d.w, closedH);
      ctx.strokeStyle = "#0f2033";
      ctx.strokeRect(d.x + 1, d.y + 1, d.w - 2, closedH - 2);
      // Lock bar
      if (!game.doorUnlocked) {
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(d.x + 8, d.y + closedH / 2 - 3, d.w - 16, 6);
      }
    }

    // Beacon & Text above door
    ctx.fillStyle = game.doorUnlocked ? "#10b981" : "#ef4444";
    ctx.beginPath();
    ctx.arc(d.x + d.w / 2, d.y - 16, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = "bold 10px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = game.doorUnlocked ? "#6ee7b7" : "#fca5a5";
    ctx.fillText(game.doorUnlocked ? "EXIT OPEN" : "LOCKED", d.x + d.w / 2, d.y - 26);
  }

  function drawBoxes() {
    for (const box of game.boxes) {
      ctx.save();
      const cx = box.x + box.w / 2;
      const cy = box.y + box.h / 2;
      ctx.translate(cx, cy);
      ctx.rotate(box.tilt);

      const hw = box.w / 2;
      const hh = box.h / 2;

      if (box.type === "wood") {
        // Warm wooden floating crate
        ctx.fillStyle = "#b47338";
        ctx.fillRect(-hw, -hh, box.w, box.h);
        ctx.fillStyle = "#915826";
        ctx.fillRect(-hw + 4, -hh + 4, box.w - 8, box.h - 8);
        // Diagonal brace & plank lines
        ctx.strokeStyle = "#d99b5e";
        ctx.lineWidth = 3;
        ctx.strokeRect(-hw + 2, -hh + 2, box.w - 4, box.h - 4);
        ctx.beginPath();
        ctx.moveTo(-hw + 5, -hh + 5);
        ctx.lineTo(hw - 5, hh - 5);
        ctx.stroke();

        // Corner rivets
        ctx.fillStyle = "#475569";
        for (const [rx, ry] of [[-hw + 5, -hh + 5], [hw - 5, -hh + 5], [-hw + 5, hh - 5], [hw - 5, hh - 5]]) {
          ctx.beginPath();
          ctx.arc(rx, ry, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // Heavy dark-steel sinking block
        const mGrad = ctx.createLinearGradient(-hw, -hh, hw, hh);
        mGrad.addColorStop(0, "#64748b");
        mGrad.addColorStop(0.5, "#334155");
        mGrad.addColorStop(1, "#1e293b");
        ctx.fillStyle = mGrad;
        ctx.fillRect(-hw, -hh, box.w, box.h);

        ctx.strokeStyle = "#94a3b8";
        ctx.lineWidth = 2;
        ctx.strokeRect(-hw + 1, -hh + 1, box.w - 2, box.h - 2);

        // Inner plate + weight badge
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(-hw + 8, -hh + 8, box.w - 16, box.h - 16);
        ctx.fillStyle = "#f59e0b";
        ctx.font = "bold 9px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("HEAVY", 0, 3);
      }

      ctx.restore();
    }
  }

  function drawPlayer() {
    const p = game.player;
    const cx = p.x + p.w / 2;
    const by = p.y + p.h;
    const bob = p.inWater ? Math.sin(game.waveTime * 5) * 2 : 0;

    ctx.save();
    ctx.translate(cx, by + bob);
    ctx.scale(p.facing * (2 - p.squash), p.squash);

    // Legs
    const stride = p.onGround && Math.abs(p.vx) > 20 ? Math.sin(p.walkAnim) * 5 : 0;
    ctx.fillStyle = "#1e3a5f";
    ctx.fillRect(-8 + stride * 0.5, -14, 6, 14);
    ctx.fillRect(2 - stride * 0.5, -14, 6, 14);

    // Suit torso
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(-10, -30, 20, 18);
    ctx.fillStyle = "#0284c7";
    ctx.fillRect(-10, -24, 20, 5);

    // Oxygen pack
    ctx.fillStyle = "#f59e0b";
    ctx.fillRect(-14, -29, 5, 14);

    // Helmet & Glowing Visor
    ctx.fillStyle = "#f8fafc";
    ctx.beginPath();
    ctx.roundRect(-10, -43, 20, 15, 6);
    ctx.fill();

    ctx.fillStyle = "#38bdf8";
    ctx.beginPath();
    ctx.roundRect(-1, -40, 10, 8, 3);
    ctx.fill();

    ctx.restore();
  }

  function drawWater() {
    const waterY = waterLevelToY(game.waterLevel);
    if (waterY >= TANK.bottom) return;

    // Animated layered wave polygon
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(TANK.left, TANK.bottom);
    for (let x = TANK.left; x <= TANK.right; x += 12) {
      const wave1 = Math.sin(x * 0.025 + game.waveTime * 2.8) * 3.5;
      const wave2 = Math.cos(x * 0.045 - game.waveTime * 1.9) * 2.0;
      ctx.lineTo(x, waterY + wave1 + wave2);
    }
    ctx.lineTo(TANK.right, TANK.bottom);
    ctx.closePath();

    const waterGrad = ctx.createLinearGradient(0, waterY, 0, TANK.bottom);
    waterGrad.addColorStop(0, "rgba(56, 189, 248, 0.38)");
    waterGrad.addColorStop(0.35, "rgba(14, 116, 184, 0.44)");
    waterGrad.addColorStop(1, "rgba(7, 56, 107, 0.56)");
    ctx.fillStyle = waterGrad;
    ctx.fill();

    // Glowing foam crest line
    ctx.beginPath();
    for (let x = TANK.left; x <= TANK.right; x += 12) {
      const wave1 = Math.sin(x * 0.025 + game.waveTime * 2.8) * 3.5;
      const wave2 = Math.cos(x * 0.045 - game.waveTime * 1.9) * 2.0;
      const wy = waterY + wave1 + wave2;
      if (x === TANK.left) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.strokeStyle = "rgba(186, 230, 253, 0.85)";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Surface Ripples
    for (const r of game.ripples) {
      ctx.strokeStyle = `rgba(224, 242, 254, ${r.alpha})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, r.rx, 3.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Rising Bubbles
    for (const b of game.bubbles) {
      ctx.strokeStyle = `rgba(186, 230, 253, ${b.alpha})`;
      ctx.fillStyle = "rgba(224, 242, 254, 0.22)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawTankFrameAndHint() {
    // Outer tank steel frame (never obscures HUD since HUD is outside canvas)
    ctx.strokeStyle = "#295885";
    ctx.lineWidth = 4;
    ctx.strokeRect(TANK.left - 2, TANK.top - 2, TANK.right - TANK.left + 4, TANK.bottom - TANK.top + 4);

    // Subtle bottom chamber hint bar inside tank footer (below floor at y=500..540)
    ctx.fillStyle = "#061526";
    ctx.fillRect(0, TANK.bottom + 2, CANVAS_W, CANVAS_H - TANK.bottom - 2);
    if (game.level) {
      ctx.fillStyle = "#8fb3d4";
      ctx.font = "600 12px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(game.level.hint, CANVAS_W / 2, TANK.bottom + 25);
    }
  }

  function render() {
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    drawBackground();

    if (game.level) {
      drawCurrents();
      drawPlatforms();
      drawSpikes();
      drawSwitches();
      drawDoor();
      drawBoxes();
      drawPlayer();
      drawWater();
      drawTankFrameAndHint();
    } else {
      // Animated idle water backdrop for Menu
      const idleWaterY = waterLevelToY(32);
      ctx.fillStyle = "rgba(14, 116, 184, 0.35)";
      ctx.fillRect(TANK.left, idleWaterY, TANK.right - TANK.left, TANK.bottom - idleWaterY);
      drawTankFrameAndHint();
    }
  }

  // Main Loop
  let lastTime = performance.now();

  function tick(now) {
    const dt = Math.min(0.033, (now - lastTime) / 1000);
    lastTime = now;
    game.waveTime += dt;

    if (game.state === "PLAYING") {
      game.elapsed += dt;
      if (game.level.hasTimer) {
        game.timeLeft -= dt;
        if (game.timeLeft <= 0) {
          game.timeLeft = 0;
          updateHUD();
          triggerGameOver("Time expired before reaching the exit!");
        }
      }

      if (game.state === "PLAYING") {
        updateWater(dt);
        updateMovingPlatforms(dt);
        updateShiftingFloors(dt);
        const solids = getSolidRects();
        resolveBoxPhysics(dt, solids);
        resolvePlayerPhysics(dt, solids);
        updateSwitchesAndDoor(dt);
        checkHazardsAndExit();
        updateParticles(dt);
        updateHUD();
      }
    } else {
      updateParticles(dt);
    }

    render();
    requestAnimationFrame(tick);
  }

  // Button Wiring
  btnPlay.addEventListener("click", () => {
    sfx.ensureContext();
    game.totalScore = 0;
    game.runStats = { puzzle: 0, time: 0, efficiency: 0 };
    startLevel(0);
  });

  btnStartL1.addEventListener("click", () => {
    sfx.ensureContext();
    game.totalScore = 0;
    game.runStats = { puzzle: 0, time: 0, efficiency: 0 };
    startLevel(0);
  });

  btnStartL2.addEventListener("click", () => {
    sfx.ensureContext();
    game.totalScore = 0;
    game.runStats = { puzzle: 0, time: 0, efficiency: 0 };
    startLevel(1);
  });

  btnSound.addEventListener("click", () => sfx.toggleMute());
  btnPause.addEventListener("click", () => togglePause());
  btnRestartHud.addEventListener("click", () => {
    if (game.level) startLevel(game.currentLevelIndex);
  });

  btnResume.addEventListener("click", () => togglePause());
  btnRestartPause.addEventListener("click", () => startLevel(game.currentLevelIndex));
  btnMenuPause.addEventListener("click", () => goToMenu());

  btnNextLevel.addEventListener("click", () => startLevel(game.currentLevelIndex + 1));
  btnRestartComplete.addEventListener("click", () => startLevel(game.currentLevelIndex));
  btnMenuComplete.addEventListener("click", () => goToMenu());

  btnRestartGo.addEventListener("click", () => startLevel(game.currentLevelIndex));
  btnMenuGo.addEventListener("click", () => goToMenu());

  btnPlayAgain.addEventListener("click", () => {
    game.totalScore = 0;
    game.runStats = { puzzle: 0, time: 0, efficiency: 0 };
    startLevel(0);
  });
  btnMenuVictory.addEventListener("click", () => goToMenu());

  // Initialize Menu state & launch animation loop
  initAmbientParticles();
  updateHUD();
  requestAnimationFrame(tick);
})();
