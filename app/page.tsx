"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type Phase = "start" | "running" | "over";
type ScoreRow = { name: string; score: number; date: string };
type Obstacle = { x: number; y: number; r: number; vy: number };

const RANK_KEY = "dodge_rank_top5_v1";
const NAME_KEY = "dodge_player_name_v1";

export default function Page() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number>(0);
  const lastTsRef = useRef<number>(0);
  const inputRef = useRef({ left: false, right: false });
  const worldRef = useRef({
    w: 0,
    h: 0,
    ground: 56,
    lanes: 8,
    laneW: 80,
    safeLane: 0,
  });
  const gameRef = useRef({
    player: { x: 0, y: 0, w: 36, h: 72, vx: 0, dir: 0, accel: 1800, max: 620, drag: 0.85 },
    obstacles: [] as Obstacle[],
    elapsed: 0,
    spawnTimer: 0,
    safeLaneTimer: 0,
    score: 0,
  });

  const [phase, setPhase] = useState<Phase>("start");
  const [score, setScore] = useState(0);
  const [lastScore, setLastScore] = useState(0);
  const [name, setName] = useState("PLAYER");
  const [rankings, setRankings] = useState<ScoreRow[]>([]);
  const [friendCode, setFriendCode] = useState("");
  const [shareCode, setShareCode] = useState("");
  const [compareMsg, setCompareMsg] = useState("내 점수 vs 친구 점수");

  const isMobile = useMemo(
    () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches,
    []
  );

  useEffect(() => {
    const savedName = typeof window !== "undefined" ? localStorage.getItem(NAME_KEY) : null;
    if (savedName) setName(savedName);
    setRankings(loadRankings());
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") inputRef.current.left = true;
      if (e.key === "ArrowRight") inputRef.current.right = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") inputRef.current.left = false;
      if (e.key === "ArrowRight") inputRef.current.right = false;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.floor(rect.width * dpr);
      canvas.height = Math.floor(rect.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      worldRef.current.w = rect.width;
      worldRef.current.h = rect.height;
      worldRef.current.ground = Math.max(48, Math.min(72, rect.height * 0.1));
      worldRef.current.lanes = Math.max(6, Math.floor(rect.width / 72));
      worldRef.current.laneW = rect.width / worldRef.current.lanes;
      const p = gameRef.current.player;
      p.y = rect.height - worldRef.current.ground - p.h - 8;
      p.x = Math.max(0, Math.min(rect.width - p.w, p.x || (rect.width - p.w) / 2));
    };
    resize();
    window.addEventListener("resize", resize);

    const loop = (ts: number) => {
      if (!lastTsRef.current) lastTsRef.current = ts;
      const dt = Math.min(0.033, (ts - lastTsRef.current) / 1000);
      lastTsRef.current = ts;

      updateGame(dt);
      render(ctx);

      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafRef.current);
      window.removeEventListener("resize", resize);
    };
  }, [phase]);

  function resetGame() {
    const g = gameRef.current;
    const w = worldRef.current;
    g.obstacles = [];
    g.elapsed = 0;
    g.spawnTimer = 0;
    g.safeLaneTimer = 0;
    g.score = 0;
    g.player.vx = 0;
    g.player.dir = 0;
    g.player.x = (w.w - g.player.w) / 2;
    g.player.y = w.h - w.ground - g.player.h - 8;
    w.safeLane = Math.max(0, Math.min(w.lanes - 1, Math.floor((g.player.x + g.player.w / 2) / w.laneW)));
    setScore(0);
    setCompareMsg("내 점수 vs 친구 점수");
    setShareCode("");
  }

  function startGame() {
    const safeName = (name.trim() || "PLAYER").slice(0, 16);
    setName(safeName);
    localStorage.setItem(NAME_KEY, safeName);
    inputRef.current.left = false;
    inputRef.current.right = false;
    resetGame();
    setPhase("running");
  }

  function gameOver() {
    const s = gameRef.current.score;
    setLastScore(s);
    setPhase("over");
    setScore(s);
    saveScore({ name: (name.trim() || "PLAYER").slice(0, 16), score: s, date: ymd() });
    setRankings(loadRankings());
  }

  function updateGame(dt: number) {
    if (phase !== "running") return;
    const g = gameRef.current;
    const w = worldRef.current;
    const t = g.elapsed;

    g.elapsed += dt;
    g.score = Math.floor(g.elapsed * 10);
    setScore(g.score);

    const input = inputRef.current;
    g.player.dir = (input.left ? -1 : 0) + (input.right ? 1 : 0);
    if (g.player.dir !== 0) {
      g.player.vx += g.player.dir * g.player.accel * dt;
    } else {
      g.player.vx *= Math.pow(g.player.drag, dt * 60);
    }
    g.player.vx = clamp(g.player.vx, -g.player.max, g.player.max);
    g.player.x += g.player.vx * dt;
    if (g.player.x < 0) {
      g.player.x = 0;
      g.player.vx = 0;
    }
    if (g.player.x + g.player.w > w.w) {
      g.player.x = w.w - g.player.w;
      g.player.vx = 0;
    }

    g.safeLaneTimer -= dt;
    if (g.safeLaneTimer <= 0) {
      const pLane = laneFromX(g.player.x + g.player.w / 2);
      let found = pLane;
      for (let d = 0; d < w.lanes; d++) {
        const a = pLane - d;
        const b = pLane + d;
        if (a >= 0 && laneClear(a)) {
          found = a;
          break;
        }
        if (b < w.lanes && laneClear(b)) {
          found = b;
          break;
        }
      }
      w.safeLane = found;
      g.safeLaneTimer = 0.38;
    }

    const spawnInterval = Math.max(0.2, 0.85 - t * 0.011);
    g.spawnTimer -= dt;
    if (g.spawnTimer <= 0) {
      // 약 2배 많은 똥: 매 스폰 개수 2배 + 스폰 주기 절반
      const count = 2 * (1 + (Math.random() < Math.min(0.45, t * 0.007) ? 1 : 0));
      for (let i = 0; i < count; i++) {
        let lane = Math.floor(Math.random() * w.lanes);
        let tries = 0;
        while (lane === w.safeLane && tries < 10) {
          lane = Math.floor(Math.random() * w.lanes);
          tries++;
        }
        if (lane === w.safeLane) continue;
        const cx = lane * w.laneW + w.laneW / 2 + (Math.random() - 0.5) * w.laneW * 0.34;
        const r = clamp(10 + g.elapsed * 0.08 + Math.random() * 4, 10, 18);
        g.obstacles.push({
          x: clamp(cx, r, w.w - r),
          y: -20 - Math.random() * 40,
          r,
          vy: 155 + g.elapsed * 12 + Math.random() * 85,
        });
      }
      g.spawnTimer = spawnInterval;
    }

    for (let i = g.obstacles.length - 1; i >= 0; i--) {
      const o = g.obstacles[i];
      o.y += o.vy * dt;
      if (o.y - o.r > w.h) g.obstacles.splice(i, 1);
    }

    if (hitTest()) gameOver();

    function laneFromX(x: number) {
      return Math.max(0, Math.min(w.lanes - 1, Math.floor(x / w.laneW)));
    }
    function laneClear(lane: number) {
      const left = lane * w.laneW;
      const right = left + w.laneW;
      const nearTop = g.player.y - 220;
      for (const o of g.obstacles) {
        if (o.y < nearTop || o.y > g.player.y + g.player.h) continue;
        if (o.x >= left && o.x <= right) return false;
      }
      return true;
    }
    function hitTest() {
      const p = g.player;
      for (const o of g.obstacles) {
        const cx = clamp(o.x, p.x, p.x + p.w);
        const cy = clamp(o.y, p.y, p.y + p.h);
        const dx = o.x - cx;
        const dy = o.y - cy;
        if (dx * dx + dy * dy <= o.r * o.r) return true;
      }
      return false;
    }
  }

  function render(ctx: CanvasRenderingContext2D) {
    const w = worldRef.current;
    const g = gameRef.current;
    ctx.clearRect(0, 0, w.w, w.h);

    const grad = ctx.createLinearGradient(0, 0, 0, w.h);
    grad.addColorStop(0, "#93d5ff");
    grad.addColorStop(1, "#ebf9ff");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w.w, w.h);
    ctx.fillStyle = "#8ad078";
    ctx.fillRect(0, w.h - w.ground, w.w, w.ground);

    for (const o of g.obstacles) {
      ctx.save();
      ctx.translate(o.x, o.y);
      ctx.fillStyle = "#6b3f1f";
      ctx.beginPath();
      ctx.arc(0, o.r * 0.2, o.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#7b4a28";
      ctx.beginPath();
      ctx.arc(0, -o.r * 0.45, o.r * 0.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#8f5d3a";
      ctx.beginPath();
      ctx.arc(0, -o.r * 0.95, o.r * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const p = g.player;
    const c = p.x + p.w / 2;
    const swing = p.vx * 0.01;
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(c, p.y + 11, 9, 0, Math.PI * 2);
    ctx.moveTo(c, p.y + 20);
    ctx.lineTo(c, p.y + p.h - 24);
    ctx.moveTo(c, p.y + 30);
    ctx.lineTo(c - 16 - swing, p.y + 42);
    ctx.moveTo(c, p.y + 30);
    ctx.lineTo(c + 16 - swing, p.y + 42);
    ctx.moveTo(c, p.y + p.h - 24);
    ctx.lineTo(c - 12 + swing, p.y + p.h - 2);
    ctx.moveTo(c, p.y + p.h - 24);
    ctx.lineTo(c + 12 + swing, p.y + p.h - 2);
    ctx.stroke();
  }

  function ymd() {
    return new Date().toISOString().slice(0, 10);
  }

  function loadRankings(): ScoreRow[] {
    try {
      const raw = localStorage.getItem(RANK_KEY);
      const parsed = raw ? (JSON.parse(raw) as ScoreRow[]) : [];
      return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
    } catch {
      return [];
    }
  }

  function saveScore(row: ScoreRow) {
    const rows = loadRankings();
    rows.push(row);
    rows.sort((a, b) => b.score - a.score);
    localStorage.setItem(RANK_KEY, JSON.stringify(rows.slice(0, 5)));
  }

  function createShareCode() {
    const payload = `${(name.trim() || "PLAYER").slice(0, 16)}|${lastScore}|${ymd()}`;
    const code = btoa(unescape(encodeURIComponent(payload)));
    setShareCode(code);
  }

  function compareFriend() {
    try {
      const txt = decodeURIComponent(escape(atob(friendCode.trim())));
      const [friendName, friendScoreRaw] = txt.split("|");
      const friendScore = Number(friendScoreRaw);
      if (!friendName || !Number.isFinite(friendScore)) {
        setCompareMsg("코드 형식이 올바르지 않아요.");
        return;
      }
      if (lastScore > friendScore) setCompareMsg(`YOU WIN - ${name}(${lastScore}) vs ${friendName}(${friendScore})`);
      else if (lastScore < friendScore) setCompareMsg(`YOU LOSE - ${name}(${lastScore}) vs ${friendName}(${friendScore})`);
      else setCompareMsg(`DRAW - ${name}(${lastScore}) vs ${friendName}(${friendScore})`);
    } catch {
      setCompareMsg("코드 형식이 올바르지 않아요.");
    }
  }

  const pressLeft = (v: boolean) => (inputRef.current.left = v);
  const pressRight = (v: boolean) => (inputRef.current.right = v);

  return (
    <div className="min-h-screen bg-sky-100 text-white">
      <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-4 p-3 lg:grid-cols-[1fr_360px]">
        <div className="relative overflow-hidden rounded-2xl border border-white/30 bg-black/30 shadow-xl">
          <canvas ref={canvasRef} className="h-[70vh] min-h-[520px] w-full lg:h-[88vh]" />

          <div className="pointer-events-none absolute left-3 top-3 rounded-lg bg-black/45 px-3 py-1 text-lg font-bold">
            SCORE: {score}
          </div>

          {phase === "start" && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/50 p-4">
              <div className="w-full max-w-md rounded-2xl border border-white/20 bg-black/65 p-5">
                <h1 className="text-center text-3xl font-extrabold">Dodge Poop</h1>
                <p className="mt-2 text-center text-sm text-white/85">
                  데스크탑: ←/→, 모바일: 하단 버튼 길게 눌러 이동
                </p>
                <label className="mt-3 block text-sm">닉네임</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value.slice(0, 16))}
                  className="mt-1 w-full rounded-md border border-white/40 bg-white/95 px-3 py-2 text-black"
                />
                <button
                  onClick={startGame}
                  className="mt-4 w-full rounded-xl bg-amber-300 px-4 py-2 font-bold text-black transition hover:bg-amber-200"
                >
                  게임 시작
                </button>
              </div>
            </div>
          )}

          {phase === "over" && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/55 p-4">
              <div className="w-full max-w-md rounded-2xl border border-white/20 bg-black/70 p-5">
                <h2 className="text-center text-3xl font-extrabold">Game Over</h2>
                <p className="mt-2 text-center text-xl font-bold">점수: {lastScore}</p>
                <button
                  onClick={startGame}
                  className="mt-3 w-full rounded-xl bg-amber-300 px-4 py-2 font-bold text-black transition hover:bg-amber-200"
                >
                  다시 시작
                </button>
              </div>
            </div>
          )}

          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-4 lg:hidden">
            <button
              onPointerDown={() => pressLeft(true)}
              onPointerUp={() => pressLeft(false)}
              onPointerCancel={() => pressLeft(false)}
              onPointerLeave={() => pressLeft(false)}
              className="rounded-xl border border-white/30 bg-black/55 px-8 py-3 text-3xl font-bold"
            >
              ←
            </button>
            <button
              onPointerDown={() => pressRight(true)}
              onPointerUp={() => pressRight(false)}
              onPointerCancel={() => pressRight(false)}
              onPointerLeave={() => pressRight(false)}
              className="rounded-xl border border-white/30 bg-black/55 px-8 py-3 text-3xl font-bold"
            >
              →
            </button>
          </div>

          {isMobile && <div className="pointer-events-none absolute bottom-1 right-2 text-[10px] text-white/70">모바일 조작 지원</div>}
        </div>

        <aside className="rounded-2xl border border-white/30 bg-black/55 p-4">
          <h3 className="text-xl font-bold">랭킹 TOP 5</h3>
          <ul className="mt-2 space-y-2 text-sm">
            {rankings.length === 0 && <li className="rounded bg-white/10 px-3 py-2 text-white/80">기록 없음</li>}
            {rankings.map((r, i) => (
              <li key={`${r.name}-${r.score}-${r.date}-${i}`} className="flex items-center justify-between rounded bg-white/10 px-3 py-2">
                <span>{i + 1}. {r.name}</span>
                <span className="font-semibold">{r.score}</span>
              </li>
            ))}
          </ul>

          <div className="mt-6 border-t border-white/20 pt-4">
            <h3 className="text-xl font-bold">친구 점수 대결</h3>
            <button
              onClick={createShareCode}
              className="mt-2 w-full rounded-lg bg-emerald-300 px-3 py-2 font-bold text-black"
            >
              공유 코드 생성
            </button>
            <textarea
              value={shareCode}
              readOnly
              className="mt-2 h-20 w-full rounded-md border border-white/35 bg-white/95 p-2 text-xs text-black"
              placeholder="생성된 코드"
            />
            <input
              value={friendCode}
              onChange={(e) => setFriendCode(e.target.value)}
              className="mt-2 w-full rounded-md border border-white/35 bg-white/95 px-3 py-2 text-black"
              placeholder="친구 코드 붙여넣기"
            />
            <button
              onClick={compareFriend}
              className="mt-2 w-full rounded-lg bg-blue-300 px-3 py-2 font-bold text-black"
            >
              비교하기
            </button>
            <p className="mt-3 rounded bg-white/10 px-3 py-2 text-sm">{compareMsg}</p>
          </div>
        </aside>
      </div>
    </div>
  );
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}
