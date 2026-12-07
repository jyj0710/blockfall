(() => {
  const COLS = 10;
  const ROWS = 20;
  const SIZE = 30;

  const COLORS = {
    I: "#4dd8f0", O: "#f5d547", T: "#b57cf2", S: "#5fd97a",
    Z: "#f2667a", J: "#5b8cf5", L: "#f5a04a",
  };

  const SHAPES = {
    I: [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]],
    O: [[1,1],[1,1]],
    T: [[0,1,0],[1,1,1],[0,0,0]],
    S: [[0,1,1],[1,1,0],[0,0,0]],
    Z: [[1,1,0],[0,1,1],[0,0,0]],
    J: [[1,0,0],[1,1,1],[0,0,0]],
    L: [[0,0,1],[1,1,1],[0,0,0]],
  };

  // 회전 시 시도할 오프셋 (간단한 월킥)
  const KICKS = [[0,0],[-1,0],[1,0],[0,-1],[-2,0],[2,0],[-1,-1],[1,-1]];
  const LINE_SCORE = [0, 100, 300, 500, 800];
  const FLASH_MS = 180;

  const $ = (id) => document.getElementById(id);
  const boardCtx = $("board").getContext("2d");
  const holdCtx = $("hold").getContext("2d");
  const nextCtx = $("next").getContext("2d");
  const overlay = $("overlay");
  const overlayMsg = $("overlay-msg");
  const startBtn = $("start-btn");

  let grid, piece, holdType, canHold, queue, bag;
  let score, lines, level, dropInterval, dropTimer, lastTime;
  let state = "idle"; // idle | playing | paused | over
  let flashRows = [], flashTimer = 0;

  function safeGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
  function safeSet(k, v) { try { localStorage.setItem(k, v); } catch {} }

  let best = Number(safeGet("blockfall-best")) || 0;
  $("best").textContent = best;

  const emptyGrid = () => Array.from({ length: ROWS }, () => Array(COLS).fill(null));

  // 7개 블록을 섞어서 순서대로 꺼내는 가방 방식
  function nextFromBag() {
    if (!bag || bag.length === 0) {
      bag = Object.keys(SHAPES);
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
    }
    return bag.pop();
  }

  function makePiece(type) {
    const matrix = SHAPES[type].map((r) => r.slice());
    return {
      type, matrix,
      x: Math.floor((COLS - matrix[0].length) / 2),
      y: type === "I" ? -1 : 0,
    };
  }

  function collides(m, x, y) {
    for (let r = 0; r < m.length; r++) {
      for (let c = 0; c < m[r].length; c++) {
        if (!m[r][c]) continue;
        const nx = x + c, ny = y + r;
        if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
        if (ny >= 0 && grid[ny][nx]) return true;
      }
    }
    return false;
  }

  function rotate(m, dir) {
    const n = m.length;
    const out = Array.from({ length: n }, () => Array(n).fill(0));
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        if (dir > 0) out[c][n - 1 - r] = m[r][c];
        else out[n - 1 - c][r] = m[r][c];
    return out;
  }

  function tryRotate(dir) {
    if (piece.type === "O") return;
    const m = rotate(piece.matrix, dir);
    for (const [dx, dy] of KICKS) {
      if (!collides(m, piece.x + dx, piece.y + dy)) {
        piece.matrix = m;
        piece.x += dx;
        piece.y += dy;
        return;
      }
    }
  }

  function move(dx) {
    if (!collides(piece.matrix, piece.x + dx, piece.y)) piece.x += dx;
  }

  function softDrop() {
    if (!collides(piece.matrix, piece.x, piece.y + 1)) {
      piece.y++;
      score += 1;
      updateStats();
    } else {
      lock();
    }
    dropTimer = 0;
  }

  function hardDrop() {
    let d = 0;
    while (!collides(piece.matrix, piece.x, piece.y + 1)) { piece.y++; d++; }
    score += d * 2;
    lock();
  }

  function ghostY() {
    let y = piece.y;
    while (!collides(piece.matrix, piece.x, y + 1)) y++;
    return y;
  }

  function hold() {
    if (!canHold) return;
    const cur = piece.type;
    if (holdType) piece = makePiece(holdType);
    else spawn();
    holdType = cur;
    canHold = false;
    dropTimer = 0;
    drawSide();
  }

  function spawn() {
    piece = makePiece(queue.shift());
    queue.push(nextFromBag());
    canHold = true;
    dropTimer = 0;
    if (collides(piece.matrix, piece.x, piece.y)) gameOver();
    drawSide();
  }

  function lock() {
    let above = false;
    piece.matrix.forEach((row, r) =>
      row.forEach((v, c) => {
        if (!v) return;
        const y = piece.y + r;
        if (y < 0) { above = true; return; }
        grid[y][piece.x + c] = piece.type;
      })
    );
    if (above) { updateStats(); return gameOver(); }

    const full = [];
    for (let y = 0; y < ROWS; y++) if (grid[y].every(Boolean)) full.push(y);
    if (full.length) {
      flashRows = full;
      flashTimer = FLASH_MS;
      score += LINE_SCORE[full.length] * level;
      lines += full.length;
      level = Math.floor(lines / 10) + 1;
      dropInterval = Math.max(60, 800 - (level - 1) * 70);
    }
    updateStats();
    if (!full.length) spawn();
  }

  function clearFlashed() {
    // 위에서부터 순서대로 제거해야 인덱스가 어긋나지 않음
    for (const y of flashRows) {
      grid.splice(y, 1);
      grid.unshift(Array(COLS).fill(null));
    }
    flashRows = [];
    spawn();
  }

  function updateStats() {
    $("score").textContent = score;
    $("lines").textContent = lines;
    $("level").textContent = level;
    if (score > best) {
      best = score;
      $("best").textContent = best;
      safeSet("blockfall-best", best);
    }
  }

  // ---------- 그리기 ----------
  // Flow에서 생성한 회색 타일 이미지를 블록 색상별로 물들여 캐시
  const TILE_PX = 64;
  const tileImg = new Image();
  const tinted = {};
  tileImg.onload = () => {
    for (const color of Object.values(COLORS)) {
      const c = document.createElement("canvas");
      c.width = c.height = TILE_PX;
      const t = c.getContext("2d");
      t.drawImage(tileImg, 0, 0, TILE_PX, TILE_PX);
      t.globalCompositeOperation = "multiply";
      t.fillStyle = color;
      t.fillRect(0, 0, TILE_PX, TILE_PX);
      t.globalCompositeOperation = "soft-light";
      t.drawImage(tileImg, 0, 0, TILE_PX, TILE_PX);
      t.globalCompositeOperation = "destination-in";
      t.drawImage(tileImg, 0, 0, TILE_PX, TILE_PX);
      tinted[color] = c;
    }
    if (queue) drawSide();
  };
  tileImg.src = "assets/tile.webp";

  function cell(ctx, x, y, s, color, alpha = 1) {
    const prev = ctx.globalAlpha;
    ctx.globalAlpha = prev * alpha;
    if (tinted[color]) {
      ctx.drawImage(tinted[color], x, y, s, s);
      ctx.globalAlpha = prev;
      return;
    }
    ctx.fillStyle = color;
    ctx.fillRect(x + 1, y + 1, s - 2, s - 2);
    ctx.fillStyle = "rgba(255,255,255,0.25)";
    ctx.fillRect(x + 1, y + 1, s - 2, 4);
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.fillRect(x + 1, y + s - 5, s - 2, 4);
    ctx.globalAlpha = prev;
  }

  function drawBoard() {
    const ctx = boardCtx;
    ctx.clearRect(0, 0, COLS * SIZE, ROWS * SIZE);

    ctx.strokeStyle = "rgba(255,255,255,0.04)";
    for (let x = 1; x < COLS; x++) {
      ctx.beginPath(); ctx.moveTo(x * SIZE, 0); ctx.lineTo(x * SIZE, ROWS * SIZE); ctx.stroke();
    }
    for (let y = 1; y < ROWS; y++) {
      ctx.beginPath(); ctx.moveTo(0, y * SIZE); ctx.lineTo(COLS * SIZE, y * SIZE); ctx.stroke();
    }

    for (let y = 0; y < ROWS; y++)
      for (let x = 0; x < COLS; x++)
        if (grid[y][x]) cell(ctx, x * SIZE, y * SIZE, SIZE, COLORS[grid[y][x]]);

    if (flashRows.length) {
      ctx.fillStyle = `rgba(255,255,255,${0.3 + 0.5 * Math.max(0, flashTimer / FLASH_MS)})`;
      for (const y of flashRows) ctx.fillRect(0, y * SIZE, COLS * SIZE, SIZE);
      return;
    }

    if (!piece || state === "idle" || state === "over") return;
    drawMatrix(ctx, piece.matrix, piece.x, ghostY(), COLORS[piece.type], 0.22);
    drawMatrix(ctx, piece.matrix, piece.x, piece.y, COLORS[piece.type], 1);
  }

  function drawMatrix(ctx, m, px, py, color, alpha) {
    m.forEach((row, r) =>
      row.forEach((v, c) => {
        if (v && py + r >= 0) cell(ctx, (px + c) * SIZE, (py + r) * SIZE, SIZE, color, alpha);
      })
    );
  }

  function drawMini(ctx, type, oy) {
    const m = SHAPES[type];
    const s = 20;
    const rows = m.filter((r) => r.some(Boolean));
    const cols = m[0].map((_, c) => m.some((r) => r[c]));
    const minC = cols.indexOf(true);
    const w = cols.filter(Boolean).length * s;
    const h = rows.length * s;
    const ox = (96 - w) / 2, top = oy + (96 - h) / 2;
    rows.forEach((row, r) =>
      row.forEach((v, c) => { if (v) cell(ctx, ox + (c - minC) * s, top + r * s, s, COLORS[type]); })
    );
  }

  function drawSide() {
    holdCtx.clearRect(0, 0, 96, 96);
    if (holdType) {
      holdCtx.globalAlpha = canHold ? 1 : 0.35;
      drawMini(holdCtx, holdType, 0);
      holdCtx.globalAlpha = 1;
    }
    nextCtx.clearRect(0, 0, 96, 288);
    queue.slice(0, 3).forEach((t, i) => drawMini(nextCtx, t, i * 96));
  }

  // ---------- 게임 루프 ----------
  function loop(t) {
    const dt = Math.min(100, t - (lastTime ?? t));
    lastTime = t;
    if (state === "playing") {
      if (flashRows.length) {
        flashTimer -= dt;
        if (flashTimer <= 0) clearFlashed();
      } else {
        dropTimer += dt;
        if (dropTimer >= dropInterval) {
          dropTimer = 0;
          if (!collides(piece.matrix, piece.x, piece.y + 1)) piece.y++;
          else lock();
        }
      }
    }
    drawBoard();
    requestAnimationFrame(loop);
  }

  function start() {
    grid = emptyGrid();
    bag = [];
    queue = [nextFromBag(), nextFromBag(), nextFromBag()];
    holdType = null;
    score = 0; lines = 0; level = 1;
    dropInterval = 800;
    flashRows = [];
    state = "playing";
    updateStats();
    spawn();
    if (state === "playing") overlay.classList.add("hidden");
  }

  function togglePause() {
    if (state === "playing") {
      state = "paused";
      showOverlay("일시정지", "P 또는 버튼을 눌러 계속", "계속");
    } else if (state === "paused") {
      state = "playing";
      overlay.classList.add("hidden");
    }
  }

  function gameOver() {
    state = "over";
    showOverlay("GAME OVER", `점수 ${score} · 라인 ${lines}`, "다시 시작");
  }

  function showOverlay(title, msg, btn) {
    overlay.classList.remove("intro");
    overlay.querySelector("h1").textContent = title;
    overlayMsg.textContent = msg;
    startBtn.textContent = btn;
    overlay.classList.remove("hidden");
  }

  function act(a) {
    if (state !== "playing" || flashRows.length) return;
    switch (a) {
      case "left": move(-1); break;
      case "right": move(1); break;
      case "soft": softDrop(); break;
      case "hard": hardDrop(); break;
      case "rotate": tryRotate(1); break;
      case "rotateCCW": tryRotate(-1); break;
      case "hold": hold(); break;
    }
  }

  // ---------- 입력 ----------
  const KEYMAP = {
    ArrowLeft: "left", ArrowRight: "right", ArrowDown: "soft",
    ArrowUp: "rotate", KeyX: "rotate", KeyZ: "rotateCCW",
    Space: "hard", KeyC: "hold", ShiftLeft: "hold", ShiftRight: "hold",
  };
  const NO_REPEAT = new Set(["hard", "hold", "rotate", "rotateCCW"]);

  document.addEventListener("keydown", (e) => {
    if (e.code === "KeyP" || e.code === "Escape") { togglePause(); return; }
    if (e.code === "Enter" && (state === "idle" || state === "over")) { start(); return; }
    const a = KEYMAP[e.code];
    if (!a) return;
    e.preventDefault();
    if (e.repeat && NO_REPEAT.has(a)) return;
    act(a);
  });

  startBtn.addEventListener("click", () => {
    startBtn.blur();
    if (state === "paused") togglePause();
    else start();
  });

  // 터치 버튼: 길게 누르면 반복 이동
  document.querySelectorAll(".touch button").forEach((b) => {
    let timer;
    const a = b.dataset.act;
    const repeatable = a === "left" || a === "right" || a === "soft";
    const stop = () => clearInterval(timer);
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      act(a);
      if (repeatable) { stop(); timer = setInterval(() => act(a), 90); }
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => b.addEventListener(ev, stop));
  });

  grid = emptyGrid();
  queue = [];
  requestAnimationFrame(loop);
})();
