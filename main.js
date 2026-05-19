const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const scoreEl = document.getElementById("score");
const healthEl = document.getElementById("health");
const overlayEl = document.getElementById("overlay");
const hudEl = document.querySelector(".hud");
const startBtn = document.getElementById("start");
const restartBtn = document.getElementById("restart");

const WORLD = {
  width: canvas.width,
  height: canvas.height,
};

const ASSET_SOURCES = {
  map: "./map.png",
  player: "./player.jpg",
  enemyMelee: "./enemies1.jpg",
  enemyRanged: "./enemies2.jpg",
  enemyKnife: "./enemies3.jpg",
  enemyFast: "./enemies4.jpg",
  enemyBomb: "./enemies5.jpg",
};

const soundtrack = new Audio("./sound.mp3");
soundtrack.loop = true;
soundtrack.volume = 0.55;
soundtrack.preload = "auto";

const keys = new Set();
const mouse = {
  x: WORLD.width / 2,
  y: WORLD.height / 2,
  down: false,
};

const assets = {
  ready: false,
  map: null,
  player: null,
  enemyMelee: null,
  enemyRanged: null,
  enemyKnife: null,
  enemyFast: null,
  enemyBomb: null,
  collisionCanvas: document.createElement("canvas"),
  collisionCtx: null,
  collisionData: null,
};

assets.collisionCtx = assets.collisionCanvas.getContext("2d", { willReadFrequently: true });

const game = {
  running: false,
  over: false,
  score: 0,
  time: 0,
  wave: 1,
  waveState: "banner",
  waveTimer: 0,
  waveBanner: "",
  waveBannerTimer: 0,
  spawnTimer: 0,
  waveTarget: 0,
  waveSpawned: 0,
  buffTimer: 0,
  shake: 0,
  storyActive: false,
  storyTime: 0,
  storyCircles: [],
  storyVirus: { x: 500, y: 500, tx: 500, ty: 500, t: 0 },
  player: null,
  enemies: [],
  bullets: [],
  enemyShots: [],
  bombShots: [],
  buffs: [],
  effects: [],
  loadingText: "Loading assets...",
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function distance(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}

function normalize(dx, dy) {
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

function createImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

function startSoundtrack() {
  soundtrack.currentTime = 0;
  soundtrack.play().catch(() => {});
}

async function loadAssets() {
  const [map, player, enemyMelee, enemyRanged, enemyKnife, enemyFast, enemyBomb] = await Promise.all([
    createImage(ASSET_SOURCES.map),
    createImage(ASSET_SOURCES.player),
    createImage(ASSET_SOURCES.enemyMelee),
    createImage(ASSET_SOURCES.enemyRanged),
    createImage(ASSET_SOURCES.enemyKnife),
    createImage(ASSET_SOURCES.enemyFast),
    createImage(ASSET_SOURCES.enemyBomb),
  ]);

  assets.map = map;
  assets.player = player;
  assets.enemyMelee = enemyMelee;
  assets.enemyRanged = enemyRanged;
  assets.enemyKnife = enemyKnife;
  assets.enemyFast = enemyFast;
  assets.enemyBomb = enemyBomb;
  rebuildCollisionMap();
  assets.ready = true;
  game.loadingText = "Assets loaded";
  startBtn.disabled = false;
  restartBtn.disabled = false;
  render();
}

function rebuildCollisionMap() {
  if (!assets.map) return;
  assets.collisionCanvas.width = canvas.width;
  assets.collisionCanvas.height = canvas.height;
  assets.collisionCtx.clearRect(0, 0, canvas.width, canvas.height);
  assets.collisionCtx.drawImage(assets.map, 0, 0, canvas.width, canvas.height);
  assets.collisionData = assets.collisionCtx.getImageData(0, 0, canvas.width, canvas.height).data;
}

function isBlueWallAt(x, y) {
  if (!assets.collisionData) {
    return x <= 18 || y <= 18 || x >= WORLD.width - 18 || y >= WORLD.height - 18;
  }

  const px = Math.floor(clamp(x, 0, WORLD.width - 1));
  const py = Math.floor(clamp(y, 0, WORLD.height - 1));
  const index = (py * WORLD.width + px) * 4;
  const r = assets.collisionData[index];
  const g = assets.collisionData[index + 1];
  const b = assets.collisionData[index + 2];
  const a = assets.collisionData[index + 3];

  if (a < 20) return false;
  return b > 120 && b > r + 25 && b > g + 25;
}

function canOccupy(x, y, radius) {
  const samples = 10;
  for (let i = 0; i < samples; i += 1) {
    const angle = (Math.PI * 2 * i) / samples;
    const sx = x + Math.cos(angle) * radius;
    const sy = y + Math.sin(angle) * radius;
    if (sx < 0 || sy < 0 || sx >= WORLD.width || sy >= WORLD.height) return false;
    if (isBlueWallAt(sx, sy)) return false;
  }
  return !isBlueWallAt(x, y);
}

function pushOutOfWalls(entity) {
  entity.x = clamp(entity.x, entity.radius, WORLD.width - entity.radius);
  entity.y = clamp(entity.y, entity.radius, WORLD.height - entity.radius);
  if (canOccupy(entity.x, entity.y, entity.radius)) return;

  const directions = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
  ];

  for (const [dx, dy] of directions) {
    const nx = entity.x + dx * 4;
    const ny = entity.y + dy * 4;
    if (canOccupy(nx, ny, entity.radius)) {
      entity.x = nx;
      entity.y = ny;
      return;
    }
  }
}

function randomClearPoint(minDistanceFromPlayer = 0, radius = 18) {
  const tries = 240;
  for (let i = 0; i < tries; i += 1) {
    const x = radius + Math.random() * (WORLD.width - radius * 2);
    const y = radius + Math.random() * (WORLD.height - radius * 2);
    if (!canOccupy(x, y, radius)) continue;
    if (game.player && distance(x, y, game.player.x, game.player.y) < minDistanceFromPlayer) continue;
    return { x, y };
  }
  return { x: WORLD.width / 2, y: WORLD.height / 2 };
}

function spawnNearCenter(radius = 20) {
  const centerX = WORLD.width / 2;
  const centerY = WORLD.height / 2;

  for (let ring = 0; ring < 120; ring += 1) {
    const angle = (Math.PI * 2 * ring) / 120;
    for (let step = 0; step < 22; step += 1) {
      const dist = step * 10;
      const x = clamp(centerX + Math.cos(angle) * dist, radius, WORLD.width - radius);
      const y = clamp(centerY + Math.sin(angle) * dist, radius, WORLD.height - radius);
      if (canOccupy(x, y, radius)) return { x, y };
    }
  }

  return randomClearPoint(0, radius);
}

function spawnAroundPlayer(minDistance, maxDistance, radius) {
  for (let i = 0; i < 80; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const dist = minDistance + Math.random() * (maxDistance - minDistance);
    const x = clamp(game.player.x + Math.cos(angle) * dist, radius, WORLD.width - radius);
    const y = clamp(game.player.y + Math.sin(angle) * dist, radius, WORLD.height - radius);
    if (canOccupy(x, y, radius)) return { x, y };
  }
  return randomClearPoint(260, radius);
}

function pickEnemyType() {
  const pool = ["melee", "melee", "ranged"];
  if (game.wave >= 2) pool.push("fast");
  if (game.wave >= 3) pool.push("knife", "bomb");
  if (game.wave >= 4) pool.push("fast", "knife", "bomb");
  if (game.wave >= 6) pool.push("fast", "bomb");
  return pool[Math.floor(Math.random() * pool.length)];
}

function startWave(waveNumber) {
  game.wave = waveNumber;
  game.waveState = "banner";
  game.waveBanner = `Wave ${waveNumber}`;
  game.waveBannerTimer = 2.2;
  game.waveTimer = 0;
  game.waveTarget = 8 + waveNumber * 5;
  game.waveSpawned = 0;
  game.spawnTimer = 0.9;
}

function enterWavePause() {
  game.waveState = "pause";
  game.waveTimer = 1.15;
  game.waveBanner = `Wave ${game.wave} cleared`;
  game.waveBannerTimer = 1.35;
  game.score += 25;
  if (game.player) {
    game.player.hp = clamp(game.player.hp + 10, 0, 100);
  }
  updateHud();
}

function updateHud() {
  scoreEl.textContent = `Score ${game.score}`;
  healthEl.textContent = `HP ${Math.max(0, Math.ceil(game.player?.hp ?? 0))}`;
}

function resetGame() {
  game.running = true;
  game.over = false;
  game.score = 0;
  game.time = 0;
  game.wave = 1;
  game.waveState = "banner";
  game.waveBanner = "Wave 1";
  game.waveBannerTimer = 2.2;
  game.waveTimer = 0;
  game.waveTarget = 8;
  game.waveSpawned = 0;
  game.spawnTimer = 0;
  game.buffTimer = 2.5;
  game.shake = 0;
  game.enemies = [];
  game.bullets = [];
  game.enemyShots = [];
  game.bombShots = [];
  game.buffs = [];
  game.effects = [];
  const startPoint = spawnNearCenter(24);
  game.player = {
    x: startPoint.x,
    y: startPoint.y,
    radius: 24,
    speed: 245,
    fireCooldown: 0,
    hp: 100,
    invuln: 0,
    hurtFlash: 0,
  };
  hudEl.classList.add("visible");
  overlayEl.classList.add("hidden");
  updateHud();
}

function endGame() {
  game.running = false;
  game.over = true;
  hudEl.classList.remove("visible");
  overlayEl.classList.remove("hidden");
  overlayEl.querySelector("h2").textContent = "You were overwhelmed";
  overlayEl.querySelector("p").textContent =
    "Restart and use the healing and TNT buffs to survive longer.";
  startBtn.textContent = "Play again";
}

function spawnEnemy() {
  const type = pickEnemyType();
  const settings = {
    melee: { radius: 19, speed: 125 + game.wave * 2, hp: 1, texture: assets.enemyMelee, damage: 14, ranged: false },
    ranged: { radius: 18, speed: 95 + game.wave, hp: 2, texture: assets.enemyRanged, damage: 8, ranged: true },
    knife: { radius: 20, speed: 155 + game.wave * 2, hp: 5, texture: assets.enemyKnife, damage: 18, ranged: false },
    fast: { radius: 17, speed: 205 + game.wave * 4, hp: 1, texture: assets.enemyFast, damage: 10, ranged: false },
    bomb: { radius: 19, speed: 85 + game.wave, hp: 3, texture: assets.enemyBomb, damage: 24, ranged: true },
  }[type];

  const point = spawnAroundPlayer(320, 560, settings.radius);

  game.enemies.push({
    x: point.x,
    y: point.y,
    radius: settings.radius,
    speed: settings.speed,
    hp: settings.hp,
    type,
    damage: settings.damage,
    ranged: settings.ranged,
    attackCooldown: settings.ranged ? 0.8 + Math.random() : 0,
    texture: settings.texture,
    flash: 0,
    spinAngle: Math.random() * Math.PI * 2,
  });
}

function spawnBuff() {
  const type = Math.random() < 0.55 ? "heal" : "tnt";
  const point = randomClearPoint(180, 18);

  game.buffs.push({
    x: point.x,
    y: point.y,
    radius: 18,
    type,
    life: 18,
    pulse: 0,
  });
}

function shootBullet() {
  if (!game.running || game.player.fireCooldown > 0) return;

  const aim = normalize(mouse.x - game.player.x, mouse.y - game.player.y);
  game.bullets.push({
    x: game.player.x + aim.x * 24,
    y: game.player.y + aim.y * 24,
    vx: aim.x * 820,
    vy: aim.y * 820,
    radius: 5,
    life: 1.2,
  });

  game.player.fireCooldown = 0.12;
  game.shake = Math.min(game.shake + 1.2, 5);
}

function spawnEnemyShot(enemy, target) {
  const aim = normalize(target.x - enemy.x, target.y - enemy.y);
  game.enemyShots.push({
    x: enemy.x + aim.x * (enemy.radius + 5),
    y: enemy.y + aim.y * (enemy.radius + 5),
    vx: aim.x * 300,
    vy: aim.y * 300,
    radius: 6,
    life: 2.8,
  });
}

function spawnBombShot(enemy, target) {
  const aim = normalize(target.x - enemy.x, target.y - enemy.y);
  game.enemyShots.push({
    x: enemy.x + aim.x * (enemy.radius + 6),
    y: enemy.y + aim.y * (enemy.radius + 6),
    vx: aim.x * 220,
    vy: aim.y * 220,
    radius: 8,
    life: 3.5,
    kind: "bomb",
    explosionRadius: 90,
    explosionDamage: 28,
  });
}

function triggerExplosion(x, y, radius, damage, forcePlayerDamage = false) {
  game.effects.push({ x, y, radius: 18, width: 5, alpha: 1.0, color: "#ffb000" });
  game.effects.push({ x, y, radius: radius * 0.5, width: 8, alpha: 0.7, color: "#ff6a00" });
  game.shake = Math.min(game.shake + 7, 12);

  for (const enemy of game.enemies) {
    const dist = distance(x, y, enemy.x, enemy.y);
    if (dist < radius + enemy.radius) {
      enemy.hp -= Math.max(1, Math.round(damage * (1 - dist / radius)));
      enemy.flash = 0.15;
    }
  }

  game.enemies = game.enemies.filter((enemy) => enemy.hp > 0);

  if (forcePlayerDamage && game.player) {
    const playerDist = distance(x, y, game.player.x, game.player.y);
    if (playerDist < radius + game.player.radius) {
      const applied = Math.max(5, Math.round(damage * (1 - playerDist / radius)));
      damagePlayer(applied);
    }
  }
}

function damagePlayer(amount) {
  const player = game.player;
  if (!player || player.invuln > 0 || !game.running) return;

  player.hp -= amount;
  player.invuln = 0.5;
  player.hurtFlash = 0.18;
  game.shake = Math.min(game.shake + 4, 10);
  game.effects.push({ x: player.x, y: player.y, radius: 26, width: 6, alpha: 1, color: "#ffffff" });

  if (player.hp <= 0) {
    player.hp = 0;
    updateHud();
    endGame();
  }
}

function collectBuff(buff) {
  if (buff.type === "heal") {
    game.player.hp = clamp(game.player.hp + 30, 0, 100);
    game.effects.push({ x: buff.x, y: buff.y, radius: 22, width: 5, alpha: 1, color: "#7dff8f" });
  } else {
    triggerExplosion(buff.x, buff.y, 150, 38, false);
  }
  updateHud();
}

function drawMap() {
  if (assets.map) {
    ctx.drawImage(assets.map, 0, 0, WORLD.width, WORLD.height);
  } else {
    ctx.fillStyle = "#1b1b1b";
    ctx.fillRect(0, 0, WORLD.width, WORLD.height);
    ctx.fillStyle = "#3d91ff";
    ctx.fillRect(0, 0, WORLD.width, 24);
    ctx.fillRect(0, WORLD.height - 24, WORLD.width, 24);
    ctx.fillRect(0, 0, 24, WORLD.height);
    ctx.fillRect(WORLD.width - 24, 0, 24, WORLD.height);
  }
}

function drawSpriteCircle(image, x, y, radius, rotation = 0, flip = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.scale(flip ? -1 : 1, 1);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.clip();

  const size = radius * 2.35;
  ctx.drawImage(image, -size / 2, -size / 2, size, size);
  ctx.restore();
}

function drawPlayer() {
  const player = game.player;
  const angle = Math.atan2(mouse.y - player.y, mouse.x - player.x);
  const texture = assets.player;

  if (texture) {
    drawSpriteCircle(texture, player.x, player.y, player.radius, angle, false);
  } else {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(player.x, player.y, player.radius, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.rotate(angle);
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(28, 0);
  ctx.stroke();
  ctx.restore();
}

function drawEnemy(enemy) {
  const angle = Math.atan2(game.player.y - enemy.y, game.player.x - enemy.x);
  const texture = enemy.texture;

  if (texture) {
    drawSpriteCircle(texture, enemy.x, enemy.y, enemy.radius, angle, enemy.ranged);
  } else {
    ctx.fillStyle = enemy.ranged ? "#ff7c3d" : "#ff4d4d";
    ctx.beginPath();
    ctx.arc(enemy.x, enemy.y, enemy.radius, 0, Math.PI * 2);
    ctx.fill();
  }

  if (enemy.flash > 0) {
    ctx.fillStyle = "rgba(255,255,255,0.25)";
    ctx.beginPath();
    ctx.arc(enemy.x, enemy.y, enemy.radius + 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBullet(bullet, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(bullet.x, bullet.y, bullet.radius, 0, Math.PI * 2);
  ctx.fill();
}

function drawBuff(buff) {
  const pulse = 1 + Math.sin(buff.pulse) * 0.08;
  const size = buff.radius * 2 * pulse;

  ctx.save();
  ctx.translate(buff.x, buff.y);

  if (buff.type === "heal") {
    ctx.fillStyle = "#47f17a";
    ctx.strokeStyle = "#0a0a0a";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, buff.radius * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#fff";
    ctx.fillRect(-4, -10, 8, 20);
    ctx.fillRect(-10, -4, 20, 8);
  } else {
    ctx.fillStyle = "#e53935";
    ctx.strokeStyle = "#0a0a0a";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(-size / 2, -size / 2, size, size, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#111";
    ctx.fillRect(-6, -14, 12, 8);
    ctx.fillStyle = "#ffe082";
    ctx.fillRect(-10, -18, 20, 4);
    ctx.fillStyle = "#111";
    ctx.font = "bold 18px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("TNT", 0, 7);
  }

  ctx.restore();
}

function drawEffects() {
  for (const effect of game.effects) {
    ctx.strokeStyle = effect.color || "#ffffff";
    ctx.lineWidth = effect.width;
    ctx.beginPath();
    ctx.arc(effect.x, effect.y, effect.radius, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function updatePlayer(dt) {
  const player = game.player;
  let dx = 0;
  let dy = 0;

  if (keys.has("w") || keys.has("arrowup")) dy -= 1;
  if (keys.has("s") || keys.has("arrowdown")) dy += 1;
  if (keys.has("a") || keys.has("arrowleft")) dx -= 1;
  if (keys.has("d") || keys.has("arrowright")) dx += 1;

  const speed = player.speed * dt;
  if (dx !== 0 || dy !== 0) {
    const dir = normalize(dx, dy);
    const moveX = dir.x * speed;
    const moveY = dir.y * speed;

    const nextX = player.x + moveX;
    if (canOccupy(nextX, player.y, player.radius)) player.x = nextX;

    const nextY = player.y + moveY;
    if (canOccupy(player.x, nextY, player.radius)) player.y = nextY;
  }

  pushOutOfWalls(player);

  if (player.fireCooldown > 0) player.fireCooldown -= dt;
  if (player.invuln > 0) player.invuln -= dt;
  if (player.hurtFlash > 0) player.hurtFlash -= dt;
}

function updateEnemies(dt) {
  const player = game.player;

  for (const enemy of game.enemies) {
    const toPlayer = normalize(player.x - enemy.x, player.y - enemy.y);
    const dist = distance(enemy.x, enemy.y, player.x, player.y);
    let vx = 0;
    let vy = 0;

    if (enemy.type === "bomb") {
      const ideal = 340;
      if (dist > ideal + 60) {
        vx = toPlayer.x * enemy.speed;
        vy = toPlayer.y * enemy.speed;
      } else if (dist < ideal - 45) {
        vx = -toPlayer.x * enemy.speed * 0.9;
        vy = -toPlayer.y * enemy.speed * 0.9;
      }

      enemy.attackCooldown -= dt;
      if (enemy.attackCooldown <= 0 && dist < 620) {
        spawnBombShot(enemy, player);
        enemy.attackCooldown = 1.8 + Math.random() * 0.7;
      }
    } else if (enemy.ranged) {
      const ideal = 300;
      if (dist > ideal + 50) {
        vx = toPlayer.x * enemy.speed;
        vy = toPlayer.y * enemy.speed;
      } else if (dist < ideal - 35) {
        vx = -toPlayer.x * enemy.speed * 0.8;
        vy = -toPlayer.y * enemy.speed * 0.8;
      }

      enemy.attackCooldown -= dt;
      if (enemy.attackCooldown <= 0 && dist < 560) {
        spawnEnemyShot(enemy, player);
        enemy.attackCooldown = 1.4 + Math.random() * 0.8;
      }
    } else {
      vx = toPlayer.x * enemy.speed;
      vy = toPlayer.y * enemy.speed;
    }

    const nextX = enemy.x + vx * dt;
    const nextY = enemy.y + vy * dt;

    if (canOccupy(nextX, enemy.y, enemy.radius)) enemy.x = nextX;
    if (canOccupy(enemy.x, nextY, enemy.radius)) enemy.y = nextY;
    pushOutOfWalls(enemy);

    if (distance(enemy.x, enemy.y, player.x, player.y) < enemy.radius + player.radius) {
      damagePlayer(enemy.ranged ? 8 : 14);
    }

    if (enemy.flash > 0) enemy.flash -= dt;
  }
}

function updateBullets(dt) {
  for (const bullet of game.bullets) {
    bullet.x += bullet.vx * dt;
    bullet.y += bullet.vy * dt;
    bullet.life -= dt;
  }

  game.bullets = game.bullets.filter((bullet) => {
    if (bullet.life <= 0) return false;
    if (bullet.x < 0 || bullet.x >= WORLD.width || bullet.y < 0 || bullet.y >= WORLD.height) return false;
    return !isBlueWallAt(bullet.x, bullet.y);
  });
}

function explodeBombShot(shot) {
  triggerExplosion(shot.x, shot.y, shot.explosionRadius || 90, shot.explosionDamage || 28, true);
}

function updateEnemyShots(dt) {
  for (const shot of game.enemyShots) {
    shot.x += shot.vx * dt;
    shot.y += shot.vy * dt;
    shot.life -= dt;
  }

  const remaining = [];

  for (const shot of game.enemyShots) {
    const outOfBounds = shot.x < 0 || shot.x >= WORLD.width || shot.y < 0 || shot.y >= WORLD.height;
    const hitWall = isBlueWallAt(shot.x, shot.y);

    if (shot.kind === "bomb" && (outOfBounds || hitWall || shot.life <= 0)) {
      explodeBombShot(shot);
      continue;
    }

    if (shot.life <= 0 || outOfBounds || hitWall) continue;
    remaining.push(shot);
  }

  game.enemyShots = remaining;
}

function updateBuffs(dt) {
  for (const buff of game.buffs) {
    buff.life -= dt;
    buff.pulse += dt * 6;
  }

  game.buffs = game.buffs.filter((buff) => buff.life > 0);

  for (let i = game.buffs.length - 1; i >= 0; i -= 1) {
    const buff = game.buffs[i];
    if (distance(game.player.x, game.player.y, buff.x, buff.y) < game.player.radius + buff.radius) {
      collectBuff(buff);
      game.buffs.splice(i, 1);
    }
  }
}

function updateBulletHits() {
  const remaining = [];

  for (const bullet of game.bullets) {
    let consumed = false;

    for (const enemy of game.enemies) {
      if (distance(bullet.x, bullet.y, enemy.x, enemy.y) <= bullet.radius + enemy.radius) {
        enemy.hp -= 1;
        enemy.flash = 0.15;
        consumed = true;
        game.effects.push({ x: enemy.x, y: enemy.y, radius: 12, width: 4, alpha: 0.9, color: "#ffffff" });

        if (enemy.hp <= 0) {
          game.score += enemy.ranged ? 25 : 10;
          game.effects.push({ x: enemy.x, y: enemy.y, radius: 24, width: 5, alpha: 1, color: "#ffd54f" });
        }
        break;
      }
    }

    if (!consumed) remaining.push(bullet);
  }

  game.bullets = remaining;
  game.enemies = game.enemies.filter((enemy) => enemy.hp > 0);
}

function updateEnemyShotHits() {
  const player = game.player;

  for (const shot of game.enemyShots) {
    if (shot.kind === "bomb") continue;
    if (distance(player.x, player.y, shot.x, shot.y) <= player.radius + shot.radius) {
      shot.life = 0;
      damagePlayer(10);
      game.effects.push({ x: shot.x, y: shot.y, radius: 16, width: 4, alpha: 0.8, color: "#ffb199" });
    }
  }

  game.enemyShots = game.enemyShots.filter((shot) => shot.life > 0);
}

function updateEffects(dt) {
  for (const effect of game.effects) {
    effect.radius += 100 * dt;
    effect.alpha -= 1.6 * dt;
  }
  game.effects = game.effects.filter((effect) => effect.alpha > 0);
}

function buildStoryCircles() {
  return [
    { x: 360, y: 560, r: 28, mood: "friend", turnAt: 2.5 },
    { x: 460, y: 500, r: 26, mood: "friend", turnAt: 3.0 },
    { x: 560, y: 560, r: 30, mood: "friend", turnAt: 3.5 },
    { x: 650, y: 500, r: 25, mood: "friend", turnAt: 4.0 },
    { x: 750, y: 565, r: 29, mood: "friend", turnAt: 4.5 },
  ];
}

function startStoryCutscene() {
  game.storyActive = true;
  game.storyTime = 0;
  game.storyCircles = buildStoryCircles();
  game.storyVirus = { x: 500, y: 320, tx: 500, ty: 320, t: 0 };
  overlayEl.classList.add("hidden");
  hudEl.classList.remove("visible");
  startBtn.disabled = true;
  restartBtn.disabled = true;
}

function finishStoryCutscene() {
  game.storyActive = false;
  restoreStartOverlay();
  startSoundtrack();
  resetGame();
}

function updateStory(dt) {
  game.storyTime += dt;
  game.storyVirus.t += dt;

  const virusPath = [
    { x: 500, y: 320 },
    { x: 610, y: 390 },
    { x: 410, y: 440 },
    { x: 545, y: 515 },
    { x: 650, y: 430 },
    { x: 470, y: 560 },
  ];

  const step = Math.min(virusPath.length - 1, Math.floor(game.storyTime / 1.1));
  const nextStep = virusPath[step + 1] || virusPath[step];
  const localT = clamp((game.storyTime % 1.1) / 1.1, 0, 1);

  game.storyVirus.x = virusPath[step].x + (nextStep.x - virusPath[step].x) * localT;
  game.storyVirus.y = virusPath[step].y + (nextStep.y - virusPath[step].y) * localT;

  if (game.storyTime >= 7.2) {
    finishStoryCutscene();
  }
}

function updateWave(dt) {
  if (game.waveState === "banner") {
    game.waveBannerTimer -= dt;
    if (game.waveBannerTimer <= 0) {
      game.waveState = "combat";
      game.waveBanner = `Wave ${game.wave}`;
      game.waveBannerTimer = 1.2;
      game.spawnTimer = 0.4;
    }
    return;
  }

  if (game.waveState === "pause") {
    game.waveTimer -= dt;
    game.waveBanner = `Next wave in ${Math.ceil(game.waveTimer)}`;
    if (game.waveTimer <= 0) {
      startWave(game.wave + 1);
    }
  }
}

function update(dt) {
  if (game.storyActive) {
    updateStory(dt);
    return;
  }

  if (!game.running) return;

  game.time += dt;
  game.buffTimer -= dt;

  updateWave(dt);

  if (game.waveState === "combat") {
    game.spawnTimer -= dt;
    if (game.waveSpawned < game.waveTarget && game.spawnTimer <= 0) {
      spawnEnemy();
      game.waveSpawned += 1;
      game.spawnTimer = Math.max(0.28, 0.95 - game.wave * 0.06);
    }
  }

  if (game.buffTimer <= 0) {
    spawnBuff();
    game.buffTimer = 8 + Math.random() * 5;
  }

  updatePlayer(dt);

  if (mouse.down) shootBullet();

  updateEnemies(dt);
  updateBullets(dt);
  updateEnemyShots(dt);
  updateBuffs(dt);
  updateBulletHits();
  updateEnemyShotHits();
  updateEffects(dt);

  if (game.waveState === "combat" && game.waveSpawned >= game.waveTarget && game.enemies.length === 0) {
    enterWavePause();
  }

  if (game.shake > 0) game.shake = Math.max(0, game.shake - dt * 18);

  updateHud();
}

function drawLoading() {
  ctx.fillStyle = "#111";
  ctx.fillRect(0, 0, WORLD.width, WORLD.height);
  ctx.fillStyle = "#f4f4f4";
  ctx.font = "bold 34px Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(game.loadingText, WORLD.width / 2, WORLD.height / 2);
}

function drawStoryCutscene() {
  ctx.fillStyle = "#07111a";
  ctx.fillRect(0, 0, WORLD.width, WORLD.height);

  ctx.fillStyle = "rgba(255,255,255,0.08)";
  for (let i = 0; i < 12; i += 1) {
    ctx.beginPath();
    ctx.arc(80 + i * 80, 120 + (i % 2) * 30, 12, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const circle of game.storyCircles) {
    const infected = game.storyTime >= circle.turnAt;
    const pulse = 1 + Math.sin((game.storyTime + circle.x) * 4) * 0.04;
    const radius = circle.r * pulse;

    ctx.save();
    ctx.translate(circle.x, circle.y);
    ctx.fillStyle = infected ? "#ff4d4d" : "#6cff7a";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#111";
    ctx.beginPath();
    ctx.arc(-9, -5, 3.2, 0, Math.PI * 2);
    ctx.arc(9, -5, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 4, 8, 0, Math.PI);
    ctx.stroke();
    ctx.restore();
  }

  const virus = game.storyVirus;
  ctx.save();
  ctx.translate(virus.x, virus.y);
  ctx.fillStyle = "#40ff5a";
  ctx.beginPath();
  ctx.arc(0, 0, 16, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(64,255,90,0.25)";
  ctx.beginPath();
  ctx.arc(0, 0, 34 + Math.sin(game.storyTime * 8) * 4, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 10; i += 1) {
    const angle = (Math.PI * 2 * i) / 10 + game.storyTime * 3;
    ctx.fillStyle = "#40ff5a";
    ctx.beginPath();
    ctx.arc(Math.cos(angle) * 24, Math.sin(angle) * 24, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.font = "bold 28px Impact, Haettenschweiler, 'Arial Narrow Bold', sans-serif";
  ctx.fillText("How the story began", WORLD.width / 2, 115);
  ctx.font = "bold 18px Arial, sans-serif";
  ctx.fillStyle = "#cfd8dc";
  ctx.fillText(
    game.storyTime < 2.5
      ? "They were our friends..."
      : game.storyTime < 4.5
        ? "Then a green virus spread..."
        : "It turned them red and hostile.",
    WORLD.width / 2,
    150
  );
}

function drawWaveBanner() {
  if (!game.running || game.waveBannerTimer <= 0) return;

  const progress = game.waveTarget > 0 ? clamp(game.waveSpawned / game.waveTarget, 0, 1) : 0;
  const enemiesLeft = Math.max(0, game.waveTarget - game.waveSpawned);

  ctx.save();
  ctx.globalAlpha = clamp(game.waveBannerTimer / 2.2, 0.25, 1);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 28px Impact, Haettenschweiler, 'Arial Narrow Bold', sans-serif";
  ctx.fillText(game.waveBanner, 18, 16);

  ctx.fillStyle = "#ffd54f";
  ctx.font = "bold 16px Arial, sans-serif";
  ctx.fillText(game.waveState === "pause" ? "Prepare" : "Fight!", 20, 48);

  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.font = "bold 14px Arial, sans-serif";
  ctx.fillText(`Enemies left: ${enemiesLeft}`, 20, 72);

  ctx.strokeStyle = "rgba(255,255,255,0.9)";
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 96, 170, 12);
  ctx.fillStyle = "#47f17a";
  ctx.fillRect(20, 96, 170 * progress, 12);

  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = "12px Arial, sans-serif";
  ctx.fillText(`Wave progress ${Math.round(progress * 100)}%`, 20, 114);

  ctx.restore();
}

function render() {
  ctx.save();

  if (game.shake > 0) {
    ctx.translate((Math.random() - 0.5) * game.shake, (Math.random() - 0.5) * game.shake);
  }

  if (game.storyActive) {
    drawStoryCutscene();
  } else if (assets.ready) {
    drawMap();

    for (const buff of game.buffs) drawBuff(buff);
    for (const shot of game.enemyShots) drawBullet(shot, shot.kind === "bomb" ? "#ff6a00" : "#ff8e72");
    for (const bullet of game.bullets) drawBullet(bullet, "#ffe66d");
    for (const enemy of game.enemies) drawEnemy(enemy);
    drawPlayer();
    drawEffects();
    drawWaveBanner();
  } else {
    drawLoading();
  }

  ctx.restore();
  requestAnimationFrame(loop);
}

let last = performance.now();

function loop(now) {
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  update(dt);
  render();
}

function getCanvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (event.clientX - rect.left) * scaleX,
    y: (event.clientY - rect.top) * scaleY,
  };
}

window.addEventListener("keydown", (event) => {
  keys.add(event.key.toLowerCase());
  if (event.key === " " && game.running) shootBullet();
});

window.addEventListener("keyup", (event) => {
  keys.delete(event.key.toLowerCase());
});

canvas.addEventListener("mousemove", (event) => {
  const point = getCanvasPoint(event);
  mouse.x = point.x;
  mouse.y = point.y;
});

canvas.addEventListener("mousedown", (event) => {
  if (event.button === 0) {
    mouse.down = true;
    if (game.running) shootBullet();
  }
});

window.addEventListener("mouseup", () => {
  mouse.down = false;
});

function restoreStartOverlay() {
  overlayEl.querySelector("h2").textContent = "Survive the swarm";
  overlayEl.querySelector("p").textContent =
    "Monsters spawn around the arena, rush you, and ranged ones throw projectiles. Collect heal and TNT buffs to survive.";
  startBtn.textContent = "Start game";
  restartBtn.disabled = false;
}

startBtn.addEventListener("click", () => {
  if (!assets.ready) return;

  if (!game.storyActive && !game.running) {
    startStoryCutscene();
    return;
  }

  if (game.storyActive) return;

  restoreStartOverlay();
  startSoundtrack();
  resetGame();
});

restartBtn.addEventListener("click", () => {
  if (!assets.ready || game.storyActive) return;
  restoreStartOverlay();
  startSoundtrack();
  resetGame();
});

overlayEl.classList.remove("hidden");
hudEl.classList.remove("visible");
startBtn.disabled = true;
restartBtn.disabled = true;
game.storyActive = false;
game.storyIndex = 0;
game.storyTimer = 0;
game.player = {
  x: WORLD.width / 2,
  y: WORLD.height / 2,
  radius: 24,
  speed: 245,
  fireCooldown: 0,
  hp: 100,
  invuln: 0,
  hurtFlash: 0,
};
updateHud();
requestAnimationFrame(loop);
loadAssets()
  .then(() => {
    const startPoint = spawnNearCenter(20);
    game.player.x = startPoint.x;
    game.player.y = startPoint.y;
    updateHud();
    startStoryCutscene();
  })
  .catch(() => {
  game.loadingText = "Failed to load assets";
  startBtn.disabled = true;
  restartBtn.disabled = true;
  render();
});
