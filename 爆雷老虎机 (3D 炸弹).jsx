import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Volume2,
  VolumeX,
  Zap,
  Settings,
  X,
  Shuffle,
  RotateCcw,
  Bomb,
  Upload,
  Sparkles,
  Trophy,
  Info,
  AlertTriangle,
} from 'lucide-react';

/**
 * ==========================================
 * 1. 常量、主题皮肤与 99% RTP 数学公式
 * ==========================================
 */
const GRID_SIZE = 5;
const TOTAL_TILES = 25;
const HOUSE_EDGE = 0.01;
const INITIAL_BALANCE = 1000.0;
const BET_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
const MINE_PRESETS = [1, 3, 5, 10, 15, 24];

const THEMES = {
  royal: {
    id: 'royal',
    name: '皇家金紫',
    pageBg: 'radial-gradient(circle at 50% 25%, #3a1959 0%, #190a29 55%, #0c0414 100%)',
    cabinetBg: 'linear-gradient(180deg, #2d124a 0%, #1b0a2e 52%, #130621 100%)',
    frameOuter: 'linear-gradient(160deg, #ffe58f 0%, #d49424 30%, #8a560b 65%, #f5c64f 100%)',
    marqueeBg: 'linear-gradient(180deg, #4a1c75 0%, #240c3b 100%)',
    reelFrameBg: 'linear-gradient(180deg, #120621 0%, #1e0b36 100%)',
    tileGrad: 'linear-gradient(180deg, #5a2b91 0%, #3d1966 55%, #2c104c 100%)',
    tileHover: 'linear-gradient(180deg, #743ab8 0%, #522387 55%, #3d1766 100%)',
    tileBorder: '#9b6ad6',
    deckBg: 'linear-gradient(180deg, #2b1047 0%, #150726 100%)',
    accent: '#f5c64f',
    accentText: '#ffe58f',
    lcdBg: '#0c0514',
    bulbActive: '#ffe58f',
  },
  vegas: {
    id: 'vegas',
    name: '赌城红金',
    pageBg: 'radial-gradient(circle at 50% 25%, #5c121b 0%, #2b070c 55%, #120204 100%)',
    cabinetBg: 'linear-gradient(180deg, #4a0e16 0%, #2b070c 55%, #1a0407 100%)',
    frameOuter: 'linear-gradient(160deg, #fff0a6 0%, #dfa02c 32%, #8c5607 68%, #ffd166 100%)',
    marqueeBg: 'linear-gradient(180deg, #6e1520 0%, #36080d 100%)',
    reelFrameBg: 'linear-gradient(180deg, #1a0407 0%, #2e090f 100%)',
    tileGrad: 'linear-gradient(180deg, #871c29 0%, #5c1019 55%, #3d090f 100%)',
    tileHover: 'linear-gradient(180deg, #ab2636 0%, #751621 55%, #520d15 100%)',
    tileBorder: '#d96b78',
    deckBg: 'linear-gradient(180deg, #3d0b11 0%, #1f0407 100%)',
    accent: '#ffd166',
    accentText: '#fff0a6',
    lcdBg: '#120305',
    bulbActive: '#fff0a6',
  },
  neon: {
    id: 'neon',
    name: '霓虹街机',
    pageBg: 'radial-gradient(circle at 50% 25%, #0e2e52 0%, #07172b 55%, #030a14 100%)',
    cabinetBg: 'linear-gradient(180deg, #0c2340 0%, #071529 55%, #040d1a 100%)',
    frameOuter: 'linear-gradient(160deg, #7df9ff 0%, #0ea5e9 30%, #f59e0b 70%, #fde047 100%)',
    marqueeBg: 'linear-gradient(180deg, #103259 0%, #07192e 100%)',
    reelFrameBg: 'linear-gradient(180deg, #040c17 0%, #091d36 100%)',
    tileGrad: 'linear-gradient(180deg, #16406e 0%, #0d2a4a 55%, #081c33 100%)',
    tileHover: 'linear-gradient(180deg, #1f5894 0%, #133c69 55%, #0c294a 100%)',
    tileBorder: '#38bdf8',
    deckBg: 'linear-gradient(180deg, #0b223d 0%, #051121 100%)',
    accent: '#38bdf8',
    accentText: '#7df9ff',
    lcdBg: '#030a14',
    bulbActive: '#7df9ff',
  },
};

function calculateMultiplier(revealedCount, minesCount) {
  if (revealedCount <= 0) return 1.0;
  let product = 1;
  for (let i = 0; i < revealedCount; i++) {
    product *= (TOTAL_TILES - i) / (TOTAL_TILES - minesCount - i);
  }
  const raw = (1 - HOUSE_EDGE) * product;
  return Math.max(1.01, Math.floor(raw * 100) / 100);
}

function formatMoney(num) {
  return Number(num || 0).toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatMult(num) {
  if (!Number.isFinite(num) || num <= 0) return '0.00×';
  if (num >= 10000) return `${Math.floor(num).toLocaleString()}×`;
  return `${Number(num).toFixed(2)}×`;
}

function getWinTier(mult) {
  if (mult >= 15) return { title: '传说爆奖 MEGA WIN', color: '#fde047', sub: '震撼全场的超级幸运！' };
  if (mult >= 5) return { title: '超级大奖 SUPER WIN', color: '#fbbf24', sub: '手气爆棚，收获满满！' };
  if (mult >= 2) return { title: '精彩赢取 BIG WIN', color: '#34d399', sub: '漂亮的一局，稳健提现！' };
  return { title: '恭喜中奖', color: '#6ee7b7', sub: '成功落袋演示币收益' };
}

/**
 * ==========================================
 * 2. 零依赖 Web Audio API 老虎机音效引擎
 * ==========================================
 */
class SlotSoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.scale = [
      523.25, 587.33, 659.25, 783.99, 880.0,
      1046.5, 1174.66, 1318.51, 1567.98, 1760.0, 2093.0,
    ];
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(muted) {
    this.muted = muted;
  }

  playButton() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.045);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  playStartSpin() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    [330, 440, 659.25].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const t = now + i * 0.045;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  }

  playGem(comboIndex) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const idx = Math.min(Math.max(0, comboIndex - 1), this.scale.length - 1);
    const extra = comboIndex > this.scale.length ? Math.pow(1.06, comboIndex - this.scale.length) : 1;
    const baseFreq = this.scale[idx] * extra;

    const osc1 = this.ctx.createOscillator();
    const gain1 = this.ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(baseFreq, now);
    gain1.gain.setValueAtTime(0.001, now);
    gain1.gain.linearRampToValueAtTime(0.17, now + 0.012);
    gain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
    osc1.connect(gain1);
    gain1.connect(this.ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.42);

    const osc2 = this.ctx.createOscillator();
    const gain2 = this.ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(baseFreq * 2, now + 0.03);
    gain2.gain.setValueAtTime(0.001, now + 0.03);
    gain2.gain.linearRampToValueAtTime(0.065, now + 0.042);
    gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
    osc2.connect(gain2);
    gain2.connect(this.ctx.destination);
    osc2.start(now + 0.03);
    osc2.stop(now + 0.26);
  }

  playBombExplosion() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    // 低频轰鸣
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.65);
    oscGain.gain.setValueAtTime(0.32, now);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.68);

    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(420, now);
    lowpass.frequency.exponentialRampToValueAtTime(55, now + 0.58);

    osc.connect(lowpass);
    lowpass.connect(oscGain);
    oscGain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.7);

    // 爆破白噪音
    const bufferSize = Math.floor(this.ctx.sampleRate * 0.58);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (this.ctx.sampleRate * 0.14));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1500, now);
    filter.frequency.exponentialRampToValueAtTime(160, now + 0.5);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.34, now);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.ctx.destination);
    noise.start(now);
  }

  playCashout(isBig = false) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = isBig
      ? [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98]
      : [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const start = now + i * (isBig ? 0.055 : 0.065);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.15, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.52);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.55);
    });
  }
}

const slotSound = new SlotSoundEngine();

/**
 * ==========================================
 * 3. 动态加载 Three.js r128 CDN（StrictMode 安全）
 * ==========================================
 */
let threeLoadPromise = null;
function loadThreeJS() {
  if (typeof window !== 'undefined' && window.THREE) {
    return Promise.resolve(window.THREE);
  }
  if (threeLoadPromise) return threeLoadPromise;

  threeLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
    script.async = true;
    script.onload = () => {
      if (window.THREE) resolve(window.THREE);
      else reject(new Error('Three.js 加载失败'));
    };
    script.onerror = () => {
      script.remove();
      reject(new Error('无法加载 Three.js r128'));
    };
    document.head.appendChild(script);
  });
  return threeLoadPromise;
}

/**
 * ==========================================
 * 4. 纯 2D 平面安全宝石 SVG 符号（严格非 3D）
 * ==========================================
 */
function SafeDiamond2D({ dimmed = false }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={`w-[72%] h-[72%] drop-shadow-[0_2px_6px_rgba(16,185,129,0.55)] transition-opacity ${
        dimmed ? 'opacity-40' : 'opacity-100'
      }`}
    >
      <defs>
        <linearGradient id="gemTop" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#a7f3d0" />
          <stop offset="100%" stopColor="#34d399" />
        </linearGradient>
        <linearGradient id="gemMid" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#10b981" />
          <stop offset="100%" stopColor="#047857" />
        </linearGradient>
      </defs>
      {/* 外轮廓 */}
      <polygon
        points="20,10 44,10 56,24 32,56 8,24"
        fill="#064e3b"
        stroke="#fef08a"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      {/* 切面 */}
      <polygon points="20,10 44,10 38,24 26,24" fill="url(#gemTop)" />
      <polygon points="20,10 26,24 8,24" fill="#34d399" />
      <polygon points="44,10 56,24 38,24" fill="#059669" />
      <polygon points="8,24 26,24 32,56" fill="url(#gemMid)" />
      <polygon points="26,24 38,24 32,56" fill="#34d399" />
      <polygon points="38,24 56,24 32,56" fill="#047857" />
      {/* 星光高光 */}
      {!dimmed && (
        <path
          d="M22 14 L23.5 18.5 L28 20 L23.5 21.5 L22 26 L20.5 21.5 L16 20 L20.5 18.5 Z"
          fill="#ffffff"
        />
      )}
    </svg>
  );
}

/**
 * ==========================================
 * 5. 主组件：爆雷老虎机 (2D 机台 + 3D 炸弹叠层)
 * ==========================================
 */
export default function App() {
  // 游戏核心状态
  const [balance, setBalance] = useState(INITIAL_BALANCE);
  const [bet, setBet] = useState(10);
  const [minesCount, setMinesCount] = useState(3);
  const [status, setStatus] = useState('idle'); // 'idle' | 'playing' | 'roundOver'
  const [board, setBoard] = useState([]); // 'gem' | 'mine'
  const [revealed, setRevealed] = useState(() => new Array(TOTAL_TILES).fill(false));
  const [hitMineIndex, setHitMineIndex] = useState(-1);
  const [revealedGems, setRevealedGems] = useState(0);
  const [history, setHistory] = useState([]); // [{ id, mult, won }]
  const [floatingLabels, setFloatingLabels] = useState([]); // [{ id, index, text }]

  // 控制与界面弹窗状态
  const [muted, setMuted] = useState(false);
  const [turbo, setTurbo] = useState(false);
  const [themeId, setThemeId] = useState('royal');
  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState('theme'); // 'theme' | 'rules'
  const [showMinePicker, setShowMinePicker] = useState(false);
  const [showBetQuick, setShowBetQuick] = useState(false);
  const [winModal, setWinModal] = useState(null); // { mult, payout, profit, isAuto }
  const [toast, setToast] = useState(null);
  const [shakeScreen, setShakeScreen] = useState(false);
  const [flashRed, setFlashRed] = useState(false);
  const [customBg, setCustomBg] = useState(null);
  const [customBgOpacity, setCustomBgOpacity] = useState(55);
  const [threeLoaded, setThreeLoaded] = useState(false);

  // Refs for DOM-to-Three.js exact pixel projection
  const cabinetRef = useRef(null);
  const overlayCanvasRef = useRef(null);
  const headerLeftBombRef = useRef(null);
  const headerRightBombRef = useRef(null);
  const tileRefs = useRef([]);
  const ribbonItemRefs = useRef([]);
  const fileInputRef = useRef(null);
  const threeApiRef = useRef(null);
  const toastTimerRef = useRef(null);
  const prevBgUrlRef = useRef(null);

  const theme = THEMES[themeId];
  const isPlaying = status === 'playing';
  const totalGems = TOTAL_TILES - minesCount;

  const currentMult = useMemo(
    () => calculateMultiplier(revealedGems, minesCount),
    [revealedGems, minesCount]
  );
  const nextMult = useMemo(
    () => (revealedGems < totalGems ? calculateMultiplier(revealedGems + 1, minesCount) : currentMult),
    [revealedGems, totalGems, minesCount, currentMult]
  );
  const nextSafeRate = useMemo(() => {
    const remaining = TOTAL_TILES - revealedGems;
    const safeRemaining = totalGems - revealedGems;
    if (remaining <= 0 || safeRemaining <= 0) return 0;
    return Math.round((safeRemaining / remaining) * 1000) / 10;
  }, [revealedGems, totalGems]);

  const currentPayout = revealedGems > 0 ? Math.round(bet * currentMult * 100) / 100 : 0;

  // 倍数滚轮阶梯
  const multSteps = useMemo(() => {
    const arr = [];
    for (let k = 1; k <= totalGems; k++) {
      arr.push({ step: k, mult: calculateMultiplier(k, minesCount) });
    }
    return arr;
  }, [totalGems, minesCount]);

  useEffect(() => {
    const idx = Math.min(revealedGems, multSteps.length - 1);
    const el = ribbonItemRefs.current[idx];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [revealedGems, multSteps.length]);

  useEffect(() => {
    return () => {
      if (prevBgUrlRef.current) URL.revokeObjectURL(prevBgUrlRef.current);
    };
  }, []);

  const showToast = useCallback((msg) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast(msg);
    toastTimerRef.current = setTimeout(() => setToast(null), 2600);
  }, []);

  /**
   * ==========================================
   * 6. 单画布透明 Three.js 3D 炸弹叠层引擎
   *    (OrthographicCamera 像素级 1:1 对齐机台 DOM)
   * ==========================================
   */
  useEffect(() => {
    let destroyed = false;
    let renderer = null;
    let scene = null;
    let camera = null;
    let rafId = null;
    let resizeObserver = null;

    loadThreeJS()
      .then((THREE) => {
        if (destroyed || !overlayCanvasRef.current || !cabinetRef.current) return;

        const canvas = overlayCanvasRef.current;
        const cabinet = cabinetRef.current;
        const initRect = cabinet.getBoundingClientRect();
        const width = Math.max(100, initRect.width);
        const height = Math.max(100, initRect.height);

        renderer = new THREE.WebGLRenderer({
          canvas,
          alpha: true,
          antialias: true,
          powerPreference: 'high-performance',
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(width, height, false);
        renderer.setClearColor(0x000000, 0);

        scene = new THREE.Scene();
        camera = new THREE.OrthographicCamera(0, width, height, 0, -500, 500);
        camera.position.set(0, 0, 200);

        // 棚拍级多点光照（凸显金属烤漆质感）
        const hemiLight = new THREE.HemisphereLight(0xfff4d6, 0x1e293b, 0.95);
        scene.add(hemiLight);

        const keyLight = new THREE.DirectionalLight(0xffe7a8, 1.45);
        keyLight.position.set(160, 260, 320);
        scene.add(keyLight);

        const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.95);
        rimLight.position.set(-220, 120, 180);
        scene.add(rimLight);

        const bounceLight = new THREE.DirectionalLight(0xf59e0b, 0.65);
        bounceLight.position.set(0, -240, 160);
        scene.add(bounceLight);

        // 共享几何体与材质模板（节省显存与 GC）
        const sphereGeo = new THREE.SphereGeometry(1, 28, 28);
        const bandGeo = new THREE.TorusGeometry(1.01, 0.065, 10, 32);
        const rivetGeo = new THREE.SphereGeometry(0.11, 10, 10);
        const collarGeo = new THREE.CylinderGeometry(0.32, 0.38, 0.24, 18);
        const capGeo = new THREE.CylinderGeometry(0.22, 0.28, 0.22, 18);
        const sparkCoreGeo = new THREE.SphereGeometry(0.19, 12, 12);
        const sparkOctaGeo = new THREE.OctahedronGeometry(0.14, 0);
        const shockGeo = new THREE.RingGeometry(0.85, 1.15, 36);
        const debrisGeo = new THREE.OctahedronGeometry(1, 0);
        const emberGeo = new THREE.SphereGeometry(1, 10, 10);

        const fuseCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 1.12, 0),
          new THREE.Vector3(0.26, 1.48, 0.1),
          new THREE.Vector3(0.62, 1.62, -0.05),
          new THREE.Vector3(0.88, 1.46, 0.04),
        ]);
        const fuseGeo = new THREE.TubeGeometry(fuseCurve, 14, 0.075, 8, false);

        /**
         * 创建一颗高精度 3D 金属炸弹实例
         */
        function createBomb3D(role = 'showcase') {
          const group = new THREE.Group();
          const isHit = role === 'hit';
          const isRevealed = role === 'revealed';

          const bodyMat = new THREE.MeshPhysicalMaterial({
            color: isHit ? 0x2b0b10 : isRevealed ? 0x1e2530 : 0x151921,
            emissive: isHit ? 0xdc2626 : 0x000000,
            emissiveIntensity: isHit ? 0.65 : 0,
            metalness: 0.72,
            roughness: isHit ? 0.26 : 0.2,
            clearcoat: 1.0,
            clearcoatRoughness: 0.12,
          });
          const body = new THREE.Mesh(sphereGeo, bodyMat);
          group.add(body);

          // 金色腰带环（让 3D 旋转一目了然）
          const bandMat = new THREE.MeshStandardMaterial({
            color: isHit ? 0xff6b6b : isRevealed ? 0x94a3b8 : 0xf5c64f,
            emissive: isHit ? 0xef4444 : 0x3b2600,
            emissiveIntensity: isHit ? 0.55 : 0.15,
            metalness: 0.9,
            roughness: 0.22,
          });
          const band = new THREE.Mesh(bandGeo, bandMat);
          band.rotation.x = Math.PI / 2;
          group.add(band);

          // 4 颗金属铆钉
          for (let i = 0; i < 4; i++) {
            const ang = (i * Math.PI) / 2;
            const rivet = new THREE.Mesh(rivetGeo, bandMat);
            rivet.position.set(Math.cos(ang) * 1.0, 0, Math.sin(ang) * 1.0);
            group.add(rivet);
          }

          // 顶部倾斜的金属颈环与导火管帽
          const topGroup = new THREE.Group();
          topGroup.rotation.z = -0.34;
          group.add(topGroup);

          const collar = new THREE.Mesh(collarGeo, bandMat);
          collar.position.y = 0.92;
          topGroup.add(collar);

          const capMat = new THREE.MeshStandardMaterial({
            color: isHit ? 0xfca5a5 : 0x475569,
            metalness: 0.85,
            roughness: 0.28,
          });
          const cap = new THREE.Mesh(capGeo, capMat);
          cap.position.y = 1.08;
          topGroup.add(cap);

          // 弯曲编织引信
          const fuseMat = new THREE.MeshStandardMaterial({
            color: 0xc2955d,
            roughness: 0.85,
            metalness: 0.05,
          });
          const fuse = new THREE.Mesh(fuseGeo, fuseMat);
          topGroup.add(fuse);

          // 发光火花核心
          const sparkMat = new THREE.MeshBasicMaterial({
            color: isHit ? 0xff4500 : 0xffe066,
            transparent: true,
            opacity: 0.95,
          });
          const spark = new THREE.Mesh(sparkCoreGeo, sparkMat);
          spark.position.set(0.88, 1.46, 0.04);
          topGroup.add(spark);

          const haloMat = new THREE.MeshBasicMaterial({
            color: isHit ? 0xff8c00 : 0xffaa00,
            transparent: true,
            opacity: 0.65,
          });
          const halo = new THREE.Mesh(sparkOctaGeo, haloMat);
          halo.position.copy(spark.position);
          topGroup.add(halo);

          // 保留独立材质引用以便销毁
          const ownedMaterials = [bodyMat, bandMat, capMat, fuseMat, sparkMat, haloMat];

          return {
            group,
            bodyMat,
            spark,
            halo,
            ownedMaterials,
            role,
            scaleCur: role === 'showcase' ? 1 : 0.01,
            scaleTarget: role === 'hit' ? 1.12 : role === 'revealed' ? 0.86 : 1.0,
            scaleVel: role === 'hit' ? 9.5 : role === 'revealed' ? 6.0 : 0,
            delay: 0,
            shake: role === 'hit' ? 1.0 : 0,
            rotSpeed: role === 'hit' ? 2.4 : role === 'revealed' ? 0.95 : 1.35,
            domEl: null,
          };
        }

        function disposeBomb(b) {
          scene.remove(b.group);
          b.ownedMaterials.forEach((m) => m.dispose());
        }

        // 两个常驻头部展示橱窗 3D 炸弹
        const showcaseLeft = createBomb3D('showcase');
        const showcaseRight = createBomb3D('showcase');
        showcaseLeft.domEl = headerLeftBombRef.current;
        showcaseRight.domEl = headerRightBombRef.current;
        scene.add(showcaseLeft.group);
        scene.add(showcaseRight.group);

        const activeBombs = []; // 棋盘上的 3D 炸弹实例
        const particles = []; // 爆炸粒子与火花
        const shockwaves = []; // 3D 冲击波环

        function spawnSparksFromTip(bombObj, radiusPx) {
          const tipWorld = new THREE.Vector3();
          bombObj.spark.getWorldPosition(tipWorld);

          const mat = new THREE.MeshBasicMaterial({
            color: Math.random() > 0.35 ? 0xffe066 : 0xff7b00,
            transparent: true,
            opacity: 0.95,
          });
          const mesh = new THREE.Mesh(sparkOctaGeo, mat);
          mesh.position.copy(tipWorld);
          const s = Math.max(1.8, radiusPx * 0.16);
          mesh.scale.setScalar(s);
          scene.add(mesh);
          particles.push({
            mesh,
            mat,
            vx: (Math.random() - 0.5) * 42,
            vy: 30 + Math.random() * 48,
            vz: (Math.random() - 0.5) * 24,
            gravity: -95,
            life: 0.45 + Math.random() * 0.25,
            maxLife: 0.7,
            scale: s,
            rot: 6,
          });
        }

        function spawnExplosion(x, y, radiusPx) {
          // 冲击波环
          const swMat = new THREE.MeshBasicMaterial({
            color: 0xff6b35,
            transparent: true,
            opacity: 0.95,
            side: THREE.DoubleSide,
          });
          const swMesh = new THREE.Mesh(shockGeo, swMat);
          swMesh.position.set(x, y, 25);
          swMesh.scale.setScalar(radiusPx * 0.4);
          scene.add(swMesh);
          shockwaves.push({
            mesh: swMesh,
            mat: swMat,
            radius: radiusPx * 0.4,
            maxRadius: radiusPx * 3.1,
            life: 0.55,
            maxLife: 0.55,
          });

          // 28 颗 3D 火焰/火花/烟雾/金属碎片
          for (let i = 0; i < 28; i++) {
            const isFire = i < 12;
            const isSmoke = i >= 12 && i < 20;
            const color = isFire
              ? (Math.random() > 0.4 ? 0xff4500 : 0xffd166)
              : isSmoke
              ? 0x334155
              : 0xf5c64f;

            const mat = new THREE.MeshBasicMaterial({
              color,
              transparent: true,
              opacity: isSmoke ? 0.8 : 1,
            });
            const mesh = new THREE.Mesh(isFire || isSmoke ? emberGeo : debrisGeo, mat);
            mesh.position.set(x, y, 30 + Math.random() * 15);
            const s = isSmoke
              ? radiusPx * (0.28 + Math.random() * 0.2)
              : radiusPx * (0.14 + Math.random() * 0.14);
            mesh.scale.setScalar(s);
            scene.add(mesh);

            const angle = Math.random() * Math.PI * 2;
            const speed = radiusPx * (3.2 + Math.random() * 6.5);
            particles.push({
              mesh,
              mat,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed + radiusPx * 2.2,
              vz: (Math.random() - 0.5) * speed * 0.5,
              gravity: isSmoke ? 35 : -240,
              life: isSmoke ? 0.85 : 0.65 + Math.random() * 0.35,
              maxLife: isSmoke ? 0.85 : 1.0,
              scale: s,
              rot: (Math.random() - 0.5) * 14,
            });
          }
        }

        function syncBombPosition(b, ovRect, elapsed, shakeX = 0, shakeY = 0) {
          const el = b.domEl;
          if (!el) {
            b.group.visible = false;
            return 16;
          }
          const elRect = el.getBoundingClientRect();
          if (elRect.width < 2 || elRect.height < 2) {
            b.group.visible = false;
            return 16;
          }
          b.group.visible = true;
          const cx = elRect.left - ovRect.left + elRect.width / 2;
          const cy = ovRect.height - (elRect.top - ovRect.top + elRect.height / 2);
          const baseRadius = Math.min(elRect.width, elRect.height) * 0.34;
          const floatOffset = b.role === 'showcase' ? Math.sin(elapsed * 2.6 + (b === showcaseRight ? 1.5 : 0)) * 2.2 : 0;

          b.group.position.set(cx + shakeX, cy + floatOffset + shakeY, b.role === 'hit' ? 60 : 20);
          b.group.scale.setScalar(Math.max(0.001, baseRadius * b.scaleCur));
          return baseRadius;
        }

        // 暴露给 React 的命令 API
        threeApiRef.current = {
          clearGridBombs: () => {
            while (activeBombs.length > 0) {
              disposeBomb(activeBombs.pop());
            }
          },
          addBomb: (tileIndex, role, delay = 0) => {
            const el = tileRefs.current[tileIndex];
            if (!el) return;
            const b = createBomb3D(role);
            b.domEl = el;
            b.delay = delay;
            scene.add(b.group);
            activeBombs.push(b);

            if (role === 'hit') {
              const ovRect = cabinet.getBoundingClientRect();
              const elRect = el.getBoundingClientRect();
              const cx = elRect.left - ovRect.left + elRect.width / 2;
              const cy = ovRect.height - (elRect.top - ovRect.top + elRect.height / 2);
              const r = Math.min(elRect.width, elRect.height) * 0.36;
              spawnExplosion(cx, cy, r);
            }
          },
        };

        // 监听机台容器尺寸变化
        resizeObserver = new ResizeObserver((entries) => {
          for (const entry of entries) {
            const { width: nw, height: nh } = entry.contentRect;
            if (nw > 20 && nh > 20 && renderer && camera) {
              renderer.setSize(nw, nh, false);
              camera.right = nw;
              camera.top = nh;
              camera.updateProjectionMatrix();
            }
          }
        });
        resizeObserver.observe(cabinet);

        // 主渲染循环
        let lastTime = performance.now();
        let sparkAcc = 0;

        const animate = (now) => {
          if (destroyed) return;
          rafId = requestAnimationFrame(animate);

          const dt = Math.min(0.05, (now - lastTime) / 1000 || 0.016);
          lastTime = now;
          const elapsed = now * 0.001;
          sparkAcc += dt;

          const ovRect = cabinet.getBoundingClientRect();
          showcaseLeft.domEl = headerLeftBombRef.current;
          showcaseRight.domEl = headerRightBombRef.current;

          // 更新顶部橱窗展示炸弹
          const leftR = syncBombPosition(showcaseLeft, ovRect, elapsed);
          const rightR = syncBombPosition(showcaseRight, ovRect, elapsed);
          showcaseLeft.group.rotation.y += 1.25 * dt;
          showcaseLeft.group.rotation.x = 0.22 + Math.sin(elapsed * 1.4) * 0.08;
          showcaseRight.group.rotation.y -= 1.25 * dt;
          showcaseRight.group.rotation.x = 0.22 + Math.cos(elapsed * 1.4) * 0.08;

          const sparkPulse = 0.85 + Math.sin(elapsed * 24) * 0.28;
          showcaseLeft.spark.scale.setScalar(sparkPulse);
          showcaseLeft.halo.rotation.z += 5 * dt;
          showcaseRight.spark.scale.setScalar(sparkPulse);
          showcaseRight.halo.rotation.z -= 5 * dt;

          if (sparkAcc > 0.14) {
            sparkAcc = 0;
            if (showcaseLeft.group.visible) spawnSparksFromTip(showcaseLeft, leftR);
            if (showcaseRight.group.visible) spawnSparksFromTip(showcaseRight, rightR);
          }

          // 更新棋盘 3D 炸弹
          for (let i = 0; i < activeBombs.length; i++) {
            const b = activeBombs[i];
            if (b.delay > 0) {
              b.delay -= dt;
              b.group.visible = false;
              continue;
            }
            // 弹性阻尼缩放
            const force = (b.scaleTarget - b.scaleCur) * 210;
            b.scaleVel = (b.scaleVel + force * dt) * Math.exp(-12 * dt);
            b.scaleCur += b.scaleVel * dt;

            let sx = 0;
            let sy = 0;
            if (b.shake > 0.01) {
              sx = (Math.random() - 0.5) * b.shake * 14;
              sy = (Math.random() - 0.5) * b.shake * 14;
              b.shake *= Math.exp(-6.5 * dt);
            }

            syncBombPosition(b, ovRect, elapsed, sx, sy);
            b.group.rotation.y += b.rotSpeed * dt;
            b.group.rotation.x = 0.24 + (b.role === 'hit' ? Math.sin(elapsed * 14) * 0.15 : 0);
            b.spark.scale.setScalar(0.85 + Math.sin(elapsed * 28 + i) * 0.32);
            b.halo.rotation.y += 6 * dt;

            if (b.role === 'hit') {
              b.bodyMat.emissiveIntensity = 0.55 + Math.sin(elapsed * 18) * 0.35;
            }
          }

          // 更新冲击波
          for (let i = shockwaves.length - 1; i >= 0; i--) {
            const sw = shockwaves[i];
            sw.life -= dt;
            if (sw.life <= 0) {
              scene.remove(sw.mesh);
              sw.mat.dispose();
              shockwaves.splice(i, 1);
              continue;
            }
            const t = 1 - sw.life / sw.maxLife;
            const curR = sw.radius + (sw.maxRadius - sw.radius) * (1 - Math.pow(1 - t, 3));
            sw.mesh.scale.setScalar(curR);
            sw.mat.opacity = Math.max(0, (1 - t) * 0.9);
          }

          // 更新粒子
          for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.life -= dt;
            if (p.life <= 0) {
              scene.remove(p.mesh);
              p.mat.dispose();
              particles.splice(i, 1);
              continue;
            }
            p.vy += p.gravity * dt;
            p.mesh.position.x += p.vx * dt;
            p.mesh.position.y += p.vy * dt;
            p.mesh.position.z += p.vz * dt;
            p.mesh.rotation.x += p.rot * dt;
            p.mesh.rotation.y += p.rot * dt;
            const ratio = Math.max(0, p.life / p.maxLife);
            p.mat.opacity = ratio;
            p.mesh.scale.setScalar(Math.max(0.01, p.scale * ratio));
          }

          renderer.render(scene, camera);
        };

        rafId = requestAnimationFrame(animate);
        setThreeLoaded(true);
      })
      .catch((err) => {
        console.warn('Three.js fallback active:', err);
      });

    return () => {
      destroyed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (resizeObserver) resizeObserver.disconnect();
      threeApiRef.current = null;
      if (renderer) {
        try {
          renderer.dispose();
        } catch (e) {}
      }
    };
  }, []);

  /**
   * ==========================================
   * 7. 核心游戏操作逻辑
   * ==========================================
   */
  const addFloatingLabel = useCallback((index, text) => {
    const id = `${Date.now()}-${Math.random()}`;
    setFloatingLabels((prev) => [...prev.slice(-5), { id, index, text }]);
    setTimeout(() => {
      setFloatingLabels((prev) => prev.filter((item) => item.id !== id));
    }, 900);
  }, []);

  const handleCashout = useCallback(
    (isAuto = false, gemsOverride = null) => {
      const gemsNow = gemsOverride !== null ? gemsOverride : revealedGems;
      if (gemsNow < 1) return;

      const mult = calculateMultiplier(gemsNow, minesCount);
      const payout = Math.round(bet * mult * 100) / 100;
      const profit = Math.max(0, Math.round((payout - bet) * 100) / 100);

      setBalance((prev) => Math.round((prev + payout) * 100) / 100);
      setStatus('roundOver');
      setHistory((prev) => [{ id: Date.now(), mult, won: true }, ...prev].slice(0, 10));
      setWinModal({ mult, payout, profit, isAuto });
      slotSound.playCashout(mult >= 5 || isAuto);

      // 将未翻开的地雷以 3D 钢金属炸弹逐一弹出展示
      if (threeApiRef.current) {
        let d = 0;
        for (let i = 0; i < TOTAL_TILES; i++) {
          if (board[i] === 'mine' && !revealed[i]) {
            threeApiRef.current.addBomb(i, 'revealed', turbo ? 0 : d * 0.045);
            d++;
          }
        }
      }
    },
    [revealedGems, minesCount, bet, board, revealed, turbo]
  );

  const handleStartRound = () => {
    slotSound.init();
    setWinModal(null);
    setShowBetQuick(false);
    setShowMinePicker(false);

    if (bet > balance + 0.0001) {
      showToast('演示币余额不足，请调低单注或点击「重置」');
      return;
    }

    const deck = new Array(TOTAL_TILES).fill('gem');
    for (let i = 0; i < minesCount; i++) deck[i] = 'mine';
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }

    if (threeApiRef.current) threeApiRef.current.clearGridBombs();

    setBoard(deck);
    setRevealed(new Array(TOTAL_TILES).fill(false));
    setHitMineIndex(-1);
    setRevealedGems(0);
    setBalance((prev) => Math.max(0, Math.round((prev - bet) * 100) / 100));
    setStatus('playing');
    slotSound.playStartSpin();
  };

  const handleTileClick = (index) => {
    if (!isPlaying || revealed[index]) return;

    const nextRevealed = [...revealed];
    nextRevealed[index] = true;
    setRevealed(nextRevealed);

    if (board[index] === 'mine') {
      // 踩雷爆破！
      setHitMineIndex(index);
      setStatus('roundOver');
      setHistory((prev) => [{ id: Date.now(), mult: 0, won: false }, ...prev].slice(0, 10));
      slotSound.playBombExplosion();

      // 短暂 2D 震动与红闪
      setShakeScreen(true);
      setFlashRed(true);
      setTimeout(() => setShakeScreen(false), 380);
      setTimeout(() => setFlashRed(false), 420);

      // Three.js 渲染爆炸主炸弹 + 延迟弹出其余钢金属 3D 炸弹
      if (threeApiRef.current) {
        threeApiRef.current.addBomb(index, 'hit', 0);
        let d = 1;
        for (let i = 0; i < TOTAL_TILES; i++) {
          if (i !== index && board[i] === 'mine') {
            threeApiRef.current.addBomb(i, 'revealed', turbo ? 0.04 : 0.14 + d * 0.04);
            d++;
          }
        }
      }
    } else {
      // 安全 2D 宝石！
      const newCount = revealedGems + 1;
      setRevealedGems(newCount);
      const mult = calculateMultiplier(newCount, minesCount);
      addFloatingLabel(index, `+${mult.toFixed(2)}×`);
      slotSound.playGem(newCount);

      if (newCount >= totalGems) {
        handleCashout(true, newCount);
      }
    }
  };

  const handleRandomPick = () => {
    if (!isPlaying) return;
    const unrevealed = [];
    for (let i = 0; i < TOTAL_TILES; i++) {
      if (!revealed[i]) unrevealed.push(i);
    }
    if (unrevealed.length === 0) return;
    const pick = unrevealed[Math.floor(Math.random() * unrevealed.length)];
    handleTileClick(pick);
  };

  const handleCenterButton = () => {
    if (!isPlaying) {
      handleStartRound();
    } else if (revealedGems < 1) {
      handleRandomPick();
    } else {
      handleCashout(false);
    }
  };

  const stepBet = (dir) => {
    slotSound.playButton();
    if (dir > 0) {
      const next = BET_STEPS.find((v) => v > bet) || Math.min(balance, bet + 100);
      setBet(Math.max(1, Math.min(Math.max(1, Math.floor(balance)), next)));
    } else {
      const prev = [...BET_STEPS].reverse().find((v) => v < bet) || 1;
      setBet(Math.max(1, prev));
    }
  };

  const handleResetBalance = () => {
    slotSound.playButton();
    setBalance(INITIAL_BALANCE);
    showToast('已恢复 1,000.00 演示币');
  };

  const handleBgUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    if (prevBgUrlRef.current) URL.revokeObjectURL(prevBgUrlRef.current);
    const url = URL.createObjectURL(file);
    prevBgUrlRef.current = url;
    setCustomBg(url);
    e.target.value = '';
  };

  const clearCustomBg = () => {
    if (prevBgUrlRef.current) URL.revokeObjectURL(prevBgUrlRef.current);
    prevBgUrlRef.current = null;
    setCustomBg(null);
  };

  const tierInfo = winModal ? getWinTier(winModal.mult) : null;

  return (
    <div
      style={{ background: theme.pageBg }}
      className="h-[100dvh] w-screen overflow-hidden flex items-center justify-center p-0 sm:p-2 select-none font-sans"
    >
      <input ref={fileInputRef} type="file" accept="image/*" onChange={handleBgUpload} className="hidden" />

      <style>{`
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        @keyframes bulbChase {
          0%, 100% { opacity: 0.4; transform: scale(0.88); }
          50% { opacity: 1; transform: scale(1.12); }
        }
        @keyframes slotShake {
          0%, 100% { transform: translate(0, 0); }
          20% { transform: translate(-5px, 3px); }
          40% { transform: translate(5px, -3px); }
          60% { transform: translate(-4px, -2px); }
          80% { transform: translate(4px, 2px); }
        }
        @keyframes floatMult {
          0% { opacity: 0; transform: translate(-50%, 0) scale(0.7); }
          25% { opacity: 1; transform: translate(-50%, -26px) scale(1.12); }
          100% { opacity: 0; transform: translate(-50%, -56px) scale(0.95); }
        }
        @keyframes gemPop {
          0% { transform: scale(0.2); opacity: 0; }
          65% { transform: scale(1.14); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes raysSpin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes modalBounce {
          0% { transform: scale(0.7); opacity: 0; }
          70% { transform: scale(1.05); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes heroPulse {
          0%, 100% { box-shadow: 0 0 0 0 rgba(250, 204, 21, 0.55), 0 6px 0 #78350f; }
          50% { box-shadow: 0 0 24px 6px rgba(250, 204, 21, 0.45), 0 6px 0 #78350f; }
        }
        .animate-slot-shake { animation: slotShake 0.36s ease-in-out; }
        .animate-float-mult { animation: floatMult 0.88s ease-out forwards; }
        .animate-gem-pop { animation: gemPop 0.28s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
        .animate-rays { animation: raysSpin 12s linear infinite; }
        .animate-modal-bounce { animation: modalBounce 0.32s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
        .animate-hero-pulse { animation: heroPulse 2s ease-in-out infinite; }
      `}</style>

      {/* ================= 老虎机实体金属外框 (440px 竖版) ================= */}
      <div
        ref={cabinetRef}
        style={{ background: theme.frameOuter }}
        className={`relative w-full max-w-[440px] h-full sm:h-[min(97dvh,840px)] sm:rounded-[28px] p-[5px] shadow-[0_20px_60px_rgba(0,0,0,0.75)] flex flex-col overflow-hidden ${
          shakeScreen ? 'animate-slot-shake' : ''
        }`}
      >
        {/* 单画布透明 Three.js 3D 炸弹叠层 (覆盖整个机台，pointer-events-none) */}
        <canvas
          ref={overlayCanvasRef}
          className="absolute inset-0 w-full h-full z-30 pointer-events-none"
        />

        {/* 踩雷短暂红闪光晕 */}
        {flashRed && (
          <div className="pointer-events-none absolute inset-0 z-20 rounded-[24px] bg-red-600/30 animate-pulse" />
        )}

        {/* 机台深色内腔 */}
        <div
          style={{ background: theme.cabinetBg }}
          className="relative flex-1 w-full h-full sm:rounded-[23px] flex flex-col overflow-hidden"
        >
          {/* 1. 顶部跑马灯与 Logo 头冠 */}
          <div
            style={{ background: theme.marqueeBg }}
            className="relative px-2.5 pt-2 pb-1.5 border-b-2 border-[#f5c64f]/50 shrink-0"
          >
            {/* 顶部跑马灯 LED 灯泡 */}
            <div className="flex justify-around items-center mb-1.5 px-4">
              {Array.from({ length: 13 }).map((_, idx) => (
                <span
                  key={idx}
                  style={{
                    backgroundColor: theme.bulbActive,
                    animation: `bulbChase 1.1s ease-in-out ${(idx % 4) * 0.22}s infinite`,
                    boxShadow: `0 0 6px ${theme.bulbActive}`,
                  }}
                  className="w-1.5 h-1.5 rounded-full"
                />
              ))}
            </div>

            <div className="flex items-center justify-between gap-2">
              {/* 左侧 3D 炸弹圆形展示橱窗 */}
              <div
                ref={headerLeftBombRef}
                className="w-11 h-11 rounded-full shrink-0 border-2 border-[#f5c64f]/80 bg-black/45 shadow-inner flex items-center justify-center relative"
              >
                {!threeLoaded && <Bomb className="w-5 h-5 text-amber-300 opacity-70" />}
              </div>

              {/* 中间电子老虎机霓虹标题 */}
              <div className="flex-1 text-center min-w-0">
                <h1
                  style={{
                    color: theme.accentText,
                    textShadow: '0 2px 0 #78350f, 0 0 14px rgba(245,198,79,0.55)',
                  }}
                  className="text-xl font-black tracking-widest leading-none"
                >
                  爆雷老虎机
                </h1>
                <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/40 border border-[#f5c64f]/40 text-[10px] font-bold text-amber-200/95">
                  <Sparkles className="w-2.5 h-2.5 text-amber-300" />
                  <span>3D 炸弹 · 演示币</span>
                </div>
              </div>

              {/* 右侧 3D 炸弹圆形展示橱窗 */}
              <div
                ref={headerRightBombRef}
                className="w-11 h-11 rounded-full shrink-0 border-2 border-[#f5c64f]/80 bg-black/45 shadow-inner flex items-center justify-center relative"
              >
                {!threeLoaded && <Bomb className="w-5 h-5 text-amber-300 opacity-70" />}
              </div>
            </div>

            {/* 顶部右上/左上极简功能图标 */}
            <div className="flex items-center justify-between mt-1 px-1">
              <div className="flex items-center gap-1">
                <button
                  onClick={() => {
                    const next = !muted;
                    setMuted(next);
                    slotSound.setMuted(next);
                    if (!next) slotSound.playButton();
                  }}
                  title={muted ? '开启音效' : '静音'}
                  className="w-6 h-6 rounded-full bg-black/40 border border-white/15 flex items-center justify-center text-white/85 hover:text-white cursor-pointer"
                >
                  {muted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
                <button
                  onClick={() => {
                    slotSound.playButton();
                    setTurbo((v) => !v);
                  }}
                  title="闪电加速"
                  className={`h-6 px-2 rounded-full border text-[10px] font-bold flex items-center gap-0.5 cursor-pointer transition ${
                    turbo
                      ? 'bg-amber-400/25 border-amber-300 text-amber-200'
                      : 'bg-black/40 border-white/15 text-white/70 hover:text-white'
                  }`}
                >
                  <Zap className="w-3 h-3" />
                  <span>{turbo ? '极速' : '常速'}</span>
                </button>
              </div>
              <button
                onClick={() => {
                  slotSound.playButton();
                  setShowSettings(true);
                }}
                title="设置 / 主题 / 背景"
                className="h-6 px-2 rounded-full bg-black/40 border border-white/15 text-[10px] font-bold text-white/85 hover:text-white flex items-center gap-1 cursor-pointer"
              >
                <Settings className="w-3 h-3" />
                <span>设置</span>
              </button>
            </div>
          </div>

          {/* 2. 最近 10 局历史记录条 */}
          <div className="h-7 bg-black/45 border-b border-white/10 px-2.5 flex items-center gap-1.5 shrink-0 overflow-x-auto no-scrollbar">
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-[9px] font-extrabold text-emerald-300 shrink-0">
              99% RTP
            </span>
            {history.length === 0 ? (
              <span className="text-[10px] text-white/45 font-medium">暂无开奖记录</span>
            ) : (
              history.map((h) => (
                <span
                  key={h.id}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums shrink-0 border ${
                    !h.won
                      ? 'bg-rose-600/25 text-rose-300 border-rose-500/50'
                      : h.mult >= 4
                      ? 'bg-amber-400/25 text-amber-200 border-amber-300/60'
                      : 'bg-emerald-500/20 text-emerald-300 border-emerald-400/45'
                  }`}
                >
                  {h.won ? formatMult(h.mult) : '爆雷'}
                </span>
              ))
            )}
          </div>

          {/* 3. 横向滚动倍数滚轮槽 */}
          <div className="bg-black/35 border-b border-[#f5c64f]/25 px-2 py-1.5 shrink-0">
            <div className="flex items-center justify-between text-[10px] px-1 mb-1">
              <span className="font-bold text-amber-200/90">倍数滚轮槽</span>
              <span className="font-semibold text-emerald-300 tabular-nums">
                下格安全率 {nextSafeRate}%
              </span>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {multSteps.map((s, idx) => {
                const isDone = isPlaying && s.step <= revealedGems;
                const isNext = isPlaying && s.step === revealedGems + 1;
                return (
                  <div
                    key={s.step}
                    ref={(el) => {
                      ribbonItemRefs.current[idx] = el;
                    }}
                    className={`min-w-[60px] px-2 py-1 rounded-lg border text-center shrink-0 transition-all ${
                      isNext
                        ? 'bg-gradient-to-b from-amber-300 to-amber-500 border-amber-100 text-[#2b1003] shadow-[0_0_10px_rgba(251,191,36,0.55)] scale-105'
                        : isDone
                        ? 'bg-emerald-500/30 border-emerald-400 text-emerald-200'
                        : 'bg-black/45 border-white/10 text-white/65'
                    }`}
                  >
                    <div className="text-[9px] font-bold leading-none">{s.step}格</div>
                    <div className="text-[11px] font-black tabular-nums leading-tight mt-0.5">
                      {formatMult(s.mult)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4. 纯 2D 5×5 平面卷轴网格 */}
          <div className="flex-1 min-h-0 p-2 sm:p-2.5 flex items-center justify-center relative">
            <div
              style={{
                backgroundImage: "linear-gradient(rgba(8,28,16,.04),rgba(8,28,16,.04)),url('./\u7206\u96f7\u8001\u864e\u673a\u80cc\u666f.webp')",
                backgroundSize: '100% 100%',
                backgroundPosition: 'center',
                backgroundRepeat: 'no-repeat',
              }}
              className="relative h-full max-h-full w-auto max-w-full aspect-[768/1365] overflow-hidden"
            >
              {/* 可选用户自定义背景图 */}
              {customBg && (
                <img
                  src={customBg}
                  alt="自定义卷轴背景"
                  style={{ opacity: customBgOpacity / 100 }}
                  className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                />
              )}

              {/* 四角金色铆钉 */}
              <span className="pointer-events-none absolute top-1 left-1 w-2 h-2 rounded-full bg-amber-300 border border-amber-700 z-10" />
              <span className="pointer-events-none absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-300 border border-amber-700 z-10" />
              <span className="pointer-events-none absolute bottom-1 left-1 w-2 h-2 rounded-full bg-amber-300 border border-amber-700 z-10" />
              <span className="pointer-events-none absolute bottom-1 right-1 w-2 h-2 rounded-full bg-amber-300 border border-amber-700 z-10" />

              {/* 5×5 网格按钮 */}
              <div
                className="absolute z-10 grid grid-cols-5 grid-rows-5"
                style={{ inset: '36.8% 15.0% 23.2% 13.4%', gap: '0.55% 0.65%' }}
              >
                {Array.from({ length: TOTAL_TILES }).map((_, idx) => {
                  const isRev = revealed[idx];
                  const cellType = board[idx]; // 'gem' | 'mine'
                  const showMine =
                    (status === 'roundOver' && cellType === 'mine') || (isRev && cellType === 'mine');
                  const isHitMine = showMine && idx === hitMineIndex;
                  const showGem = isRev && cellType === 'gem';
                  const showGhostGem = status === 'roundOver' && !isRev && cellType === 'gem';
                  const floatingForTile = floatingLabels.filter((f) => f.index === idx);

                  return (
                    <button
                      key={idx}
                      ref={(el) => {
                        tileRefs.current[idx] = el;
                      }}
                      type="button"
                      disabled={!isPlaying || isRev}
                      onClick={() => handleTileClick(idx)}
                      style={
                        !showMine && !showGem && !showGhostGem
                          ? {
                              background: 'rgba(255,255,255,0.015)',
                              borderColor: 'transparent',
                            }
                          : undefined
                      }
                      className={`relative rounded-xl border-2 flex items-center justify-center transition-all duration-150 overflow-visible ${
                        showMine
                          ? isHitMine
                            ? 'bg-[radial-gradient(circle,#7f1d1d_0%,#2b0509_80%)] border-red-400 shadow-[inset_0_0_16px_rgba(239,68,68,0.85)]'
                            : 'bg-black/65 border-slate-500/70'
                          : showGem
                          ? 'bg-[radial-gradient(circle,#065f46_0%,#022c22_85%)] border-emerald-400 shadow-[inset_0_0_12px_rgba(52,211,153,0.55)]'
                          : showGhostGem
                          ? 'bg-emerald-950/55 border-emerald-500/35'
                          : isPlaying
                          ? 'cursor-pointer hover:bg-white/10 active:scale-95 shadow-none'
                          : 'cursor-default opacity-90 shadow-none'
                      }`}
                    >
                      {/* 未翻开格子的微弱菱形压纹 */}
                      {!showMine && !showGem && !showGhostGem && (
                        <span className="w-3 h-3 rotate-45 rounded-[2px] border border-white/20 bg-white/5" />
                      )}

                      {/* 纯 2D 平面安全宝石 */}
                      {showGem && (
                        <div className="w-full h-full flex items-center justify-center animate-gem-pop">
                          <SafeDiamond2D />
                        </div>
                      )}
                      {showGhostGem && (
                        <div className="w-full h-full flex items-center justify-center">
                          <SafeDiamond2D dimmed />
                        </div>
                      )}

                      {/* 炸弹底槽 Fallback（Three.js 未就绪前显示） */}
                      {showMine && !threeLoaded && (
                        <Bomb className={`w-6 h-6 ${isHitMine ? 'text-red-400' : 'text-slate-300'}`} />
                      )}

                      {/* 翻出宝石飘字 */}
                      {floatingForTile.map((f) => (
                        <span
                          key={f.id}
                          className="pointer-events-none absolute top-1 left-1/2 z-40 text-[11px] font-black text-amber-200 drop-shadow-[0_2px_2px_rgba(0,0,0,0.9)] animate-float-mult whitespace-nowrap"
                        >
                          {f.text}
                        </span>
                      ))}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 5. 经典电子老虎机数码管仪表盘 */}
          <div className="px-2.5 pb-1.5 shrink-0">
            <div className="grid grid-cols-4 gap-1.5">
              {/* 演示币 */}
              <div
                style={{ backgroundColor: theme.lcdBg }}
                className="rounded-lg border border-[#f5c64f]/40 px-1.5 py-1 text-center shadow-inner"
              >
                <div className="text-[9px] font-bold text-amber-200/70 flex items-center justify-center gap-1">
                  <span>演示币</span>
                  {balance < 10 && !isPlaying && (
                    <button
                      onClick={handleResetBalance}
                      className="px-1 rounded bg-rose-500 text-white text-[8px] font-black cursor-pointer"
                    >
                      重置
                    </button>
                  )}
                </div>
                <div className="text-[11px] sm:text-xs font-black text-white tabular-nums truncate">
                  {formatMoney(balance)}
                </div>
              </div>
              {/* 单注 */}
              <div
                style={{ backgroundColor: theme.lcdBg }}
                className="rounded-lg border border-[#f5c64f]/40 px-1.5 py-1 text-center shadow-inner"
              >
                <div className="text-[9px] font-bold text-amber-200/70">单注</div>
                <div className="text-[11px] sm:text-xs font-black text-amber-200 tabular-nums truncate">
                  {formatMoney(bet)}
                </div>
              </div>
              {/* 倍数 */}
              <div
                style={{ backgroundColor: theme.lcdBg }}
                className="rounded-lg border border-[#f5c64f]/40 px-1.5 py-1 text-center shadow-inner"
              >
                <div className="text-[9px] font-bold text-amber-200/70">倍数</div>
                <div
                  className={`text-[11px] sm:text-xs font-black tabular-nums truncate ${
                    revealedGems > 0 ? 'text-amber-300' : 'text-white/80'
                  }`}
                >
                  {formatMult(currentMult)}
                </div>
              </div>
              {/* 可赢 */}
              <div
                style={{ backgroundColor: theme.lcdBg }}
                className="rounded-lg border border-[#f5c64f]/40 px-1.5 py-1 text-center shadow-inner"
              >
                <div className="text-[9px] font-bold text-amber-200/70">可赢</div>
                <div
                  className={`text-[11px] sm:text-xs font-black tabular-nums truncate ${
                    revealedGems > 0 && isPlaying ? 'text-emerald-300' : 'text-white/75'
                  }`}
                >
                  {isPlaying ? formatMoney(currentPayout) : '0.00'}
                </div>
              </div>
            </div>
          </div>

          {/* 6. 底部实体老虎机操控台 */}
          <div
            style={{ background: theme.deckBg }}
            className="relative px-3 pt-2 pb-2.5 border-t-2 border-[#f5c64f]/55 shrink-0"
          >
            {/* 快捷投注浮条 */}
            {showBetQuick && !isPlaying && (
              <div className="absolute -top-9 left-3 z-20 flex items-center gap-1 bg-black/90 border border-amber-300/60 rounded-full px-2 py-1 shadow-lg">
                {[
                  { label: '最小', fn: () => setBet(1) },
                  { label: '½', fn: () => setBet(Math.max(1, Math.floor(bet / 2))) },
                  { label: '2×', fn: () => setBet(Math.min(Math.max(1, Math.floor(balance)), bet * 2)) },
                  { label: '最大', fn: () => setBet(Math.max(1, Math.floor(balance))) },
                ].map((q) => (
                  <button
                    key={q.label}
                    onClick={() => {
                      slotSound.playButton();
                      q.fn();
                    }}
                    className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-amber-400/30 text-[10px] font-black text-amber-200 cursor-pointer"
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              {/* 左侧：单注加减 */}
              <div className="flex flex-col items-center gap-1 w-[112px]">
                <div className="flex items-center gap-1.5">
                  <button
                    disabled={isPlaying}
                    onClick={() => stepBet(-1)}
                    className="w-8 h-8 rounded-full bg-gradient-to-b from-slate-200 to-slate-400 text-slate-900 font-black text-lg flex items-center justify-center border-2 border-white shadow active:scale-95 disabled:opacity-45 cursor-pointer"
                  >
                    −
                  </button>
                  <button
                    disabled={isPlaying}
                    onClick={() => setShowBetQuick((v) => !v)}
                    className="w-8 h-8 rounded-full bg-black/50 border border-amber-300/50 text-[9px] font-black text-amber-200 flex items-center justify-center cursor-pointer disabled:opacity-45"
                  >
                    快选
                  </button>
                  <button
                    disabled={isPlaying}
                    onClick={() => stepBet(1)}
                    className="w-8 h-8 rounded-full bg-gradient-to-b from-slate-200 to-slate-400 text-slate-900 font-black text-lg flex items-center justify-center border-2 border-white shadow active:scale-95 disabled:opacity-45 cursor-pointer"
                  >
                    +
                  </button>
                </div>
                <span className="text-[10px] font-bold text-white/75">单注调整</span>
              </div>

              {/* 中间 HERO 巨型旋转/提现按钮 */}
              <button
                onClick={handleCenterButton}
                className={`relative w-[84px] h-[84px] -mt-5 rounded-full border-[4px] flex flex-col items-center justify-center font-black transition-transform active:scale-95 cursor-pointer shrink-0 ${
                  isPlaying && revealedGems >= 1
                    ? 'bg-[radial-gradient(circle_at_35%_25%,#6ee7b7_0%,#10b981_48%,#047857_100%)] border-[#fde047] text-white shadow-[0_0_24px_rgba(16,185,129,0.75),0_5px_0_#064e3b]'
                    : 'bg-[radial-gradient(circle_at_35%_25%,#fef08a_0%,#f59e0b_55%,#b45309_100%)] border-[#fff7d6] text-[#2b1003] animate-hero-pulse'
                }`}
              >
                {!isPlaying ? (
                  <span className="text-lg tracking-wider leading-none">
                    {status === 'roundOver' ? '再来' : '开始'}
                  </span>
                ) : revealedGems < 1 ? (
                  <>
                    <span className="text-sm leading-none">选格</span>
                    <span className="text-[9px] font-bold opacity-80 mt-0.5">点击随机</span>
                  </>
                ) : (
                  <>
                    <span className="text-base leading-none">提现</span>
                    <span className="text-[11px] font-extrabold tabular-nums mt-0.5 text-yellow-200 drop-shadow">
                      +{formatMoney(currentPayout)}
                    </span>
                  </>
                )}
              </button>

              {/* 右侧：雷数与随机选格 */}
              <div className="flex flex-col items-center gap-1 w-[112px]">
                <div className="flex items-center gap-1.5">
                  <button
                    disabled={isPlaying}
                    onClick={() => {
                      slotSound.playButton();
                      setShowMinePicker(true);
                    }}
                    className="h-8 px-2.5 rounded-full bg-rose-950/80 border border-rose-400/70 text-rose-200 text-[11px] font-black flex items-center gap-1 cursor-pointer disabled:opacity-45 hover:bg-rose-900/80"
                  >
                    <Bomb className="w-3.5 h-3.5 text-rose-400" />
                    <span>{minesCount}雷</span>
                  </button>
                  <button
                    disabled={!isPlaying}
                    onClick={handleRandomPick}
                    title="随机选格"
                    className="w-8 h-8 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 border-2 border-amber-100 text-[#2b1003] flex items-center justify-center shadow active:scale-95 disabled:opacity-40 cursor-pointer"
                  >
                    <Shuffle className="w-4 h-4" />
                  </button>
                </div>
                <span className="text-[10px] font-bold text-white/75">雷数 / 随机</span>
              </div>
            </div>
          </div>

          {/* 轻提示 Toast */}
          {toast && (
            <div className="pointer-events-none absolute top-28 left-1/2 -translate-x-1/2 z-40 px-3.5 py-1.5 rounded-full bg-black/90 border border-amber-300 text-amber-200 text-xs font-bold flex items-center gap-1.5 shadow-xl whitespace-nowrap">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
              <span>{toast}</span>
            </div>
          )}

          {/* ================= 弹窗层 (z-40 / z-50 高于 3D 炸弹叠层) ================= */}

          {/* 1. 雷数快选抽屉 */}
          {showMinePicker && (
            <div
              onClick={() => setShowMinePicker(false)}
              className="absolute inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-end justify-center p-3"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full rounded-2xl bg-[#1a0b2e] border-2 border-[#f5c64f] p-4 shadow-2xl"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-sm font-black text-amber-200 flex items-center gap-1.5">
                    <Bomb className="w-4 h-4 text-rose-400" /> 选择地雷数量 (1–24)
                  </span>
                  <button onClick={() => setShowMinePicker(false)} className="text-white/70 hover:text-white cursor-pointer">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="grid grid-cols-6 gap-1.5 mb-3">
                  {MINE_PRESETS.map((p) => (
                    <button
                      key={p}
                      onClick={() => {
                        slotSound.playButton();
                        setMinesCount(p);
                        setShowMinePicker(false);
                      }}
                      className={`py-1.5 rounded-lg text-xs font-black border cursor-pointer ${
                        minesCount === p
                          ? 'bg-rose-500 border-rose-200 text-white'
                          : 'bg-white/10 border-white/15 text-white/85 hover:bg-white/20'
                      }`}
                    >
                      {p}雷
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-6 gap-1.5">
                  {Array.from({ length: 24 }, (_, i) => i + 1).map((n) => (
                    <button
                      key={n}
                      onClick={() => {
                        slotSound.playButton();
                        setMinesCount(n);
                        setShowMinePicker(false);
                      }}
                      className={`py-1 rounded text-[11px] font-bold border cursor-pointer ${
                        minesCount === n
                          ? 'bg-amber-400 border-white text-[#2b1003]'
                          : 'bg-black/40 border-white/10 text-white/75 hover:bg-white/15'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 2. 华丽 2D 爆奖/提现弹窗 */}
          {winModal && tierInfo && (
            <div
              onClick={() => setWinModal(null)}
              className="absolute inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="relative w-full max-w-[310px] rounded-3xl border-[3px] border-[#f5c64f] bg-gradient-to-b from-[#3b1566] via-[#210a3b] to-[#120421] p-6 text-center shadow-[0_0_50px_rgba(245,198,79,0.45)] overflow-hidden animate-modal-bounce"
              >
                {/* 旋转金色放射光芒 */}
                <div
                  style={{
                    background:
                      'repeating-conic-gradient(from 0deg, rgba(250,204,21,0.16) 0deg 14deg, transparent 14deg 30deg)',
                  }}
                  className="pointer-events-none absolute -inset-24 animate-rays"
                />

                <div className="relative z-10">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-300/60 text-xs font-black text-amber-200 mb-2">
                    <Trophy className="w-4 h-4 text-amber-300" />
                    <span>{winModal.isAuto ? '全清超级大奖!' : tierInfo.title}</span>
                  </div>
                  <div
                    style={{ color: tierInfo.color }}
                    className="text-4xl font-black tabular-nums drop-shadow-[0_3px_0_rgba(0,0,0,0.8)] my-1"
                  >
                    {formatMult(winModal.mult)}
                  </div>
                  <div className="text-xs text-white/75 mb-3">{tierInfo.sub}</div>
                  <div className="bg-black/45 border border-amber-300/40 rounded-2xl py-2.5 px-4 mb-4">
                    <div className="text-[10px] font-bold text-amber-200/80">派彩演示币</div>
                    <div className="text-2xl font-black text-white tabular-nums">
                      {formatMoney(winModal.payout)}
                    </div>
                    <div className="text-[11px] font-bold text-emerald-300 tabular-nums">
                      净盈利 +{formatMoney(winModal.profit)}
                    </div>
                  </div>
                  <button
                    onClick={handleStartRound}
                    className="w-full py-2.5 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 border-2 border-amber-100 text-[#2b1003] font-black text-base shadow-[0_4px_0_#78350f] active:translate-y-[2px] cursor-pointer"
                  >
                    再来一局
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 3. 设置弹窗（主题 / 自定义背景 / 规则） */}
          {showSettings && (
            <div
              onClick={() => setShowSettings(false)}
              className="absolute inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-[340px] rounded-2xl bg-[#180a29] border-2 border-[#f5c64f] p-4 shadow-2xl text-white"
              >
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setSettingsTab('theme')}
                      className={`px-3 py-1 rounded-full text-xs font-black cursor-pointer ${
                        settingsTab === 'theme' ? 'bg-amber-400 text-[#2b1003]' : 'bg-white/10 text-white/75'
                      }`}
                    >
                      皮肤与背景
                    </button>
                    <button
                      onClick={() => setSettingsTab('rules')}
                      className={`px-3 py-1 rounded-full text-xs font-black flex items-center gap-1 cursor-pointer ${
                        settingsTab === 'rules' ? 'bg-amber-400 text-[#2b1003]' : 'bg-white/10 text-white/75'
                      }`}
                    >
                      <Info className="w-3 h-3" /> 规则说明
                    </button>
                  </div>
                  <button onClick={() => setShowSettings(false)} className="text-white/70 hover:text-white cursor-pointer">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {settingsTab === 'theme' ? (
                  <div className="flex flex-col gap-3">
                    <div>
                      <div className="text-xs font-bold text-amber-200 mb-1.5">选择机台皮肤</div>
                      <div className="grid grid-cols-3 gap-2">
                        {Object.values(THEMES).map((t) => (
                          <button
                            key={t.id}
                            onClick={() => {
                              slotSound.playButton();
                              setThemeId(t.id);
                            }}
                            className={`py-2 px-1 rounded-xl border text-xs font-black cursor-pointer ${
                              themeId === t.id
                                ? 'bg-amber-400/25 border-amber-300 text-amber-200'
                                : 'bg-white/5 border-white/15 text-white/75'
                            }`}
                          >
                            {t.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="bg-black/35 border border-white/10 rounded-xl p-3">
                      <div className="text-xs font-bold text-amber-200 mb-2">自定义卷轴背景图</div>
                      <div className="flex items-center gap-2 mb-2">
                        <button
                          onClick={() => fileInputRef.current?.click()}
                          className="flex-1 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" /> 上传图片
                        </button>
                        {customBg && (
                          <button
                            onClick={clearCustomBg}
                            className="px-3 py-1.5 rounded-lg bg-rose-500/25 border border-rose-400/50 text-xs font-bold text-rose-200 cursor-pointer"
                          >
                            清除
                          </button>
                        )}
                      </div>
                      <div className="flex justify-between text-[11px] text-white/70 mb-1">
                        <span>背景透明度</span>
                        <span className="tabular-nums">{customBgOpacity}%</span>
                      </div>
                      <input
                        type="range"
                        min="15"
                        max="100"
                        value={customBgOpacity}
                        onChange={(e) => setCustomBgOpacity(Number(e.target.value))}
                        className="w-full accent-amber-400"
                      />
                    </div>

                    <button
                      onClick={() => {
                        handleResetBalance();
                        setShowSettings(false);
                      }}
                      className="w-full py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> 恢复 1,000.00 演示币
                    </button>
                  </div>
                ) : (
                  <div className="text-xs text-white/80 leading-relaxed space-y-2">
                    <p>
                      <strong className="text-amber-200">玩法说明：</strong>
                      选择单注与地雷数量（1–24 雷），点击「开始」后在 5×5 平面卷轴中翻找 2D 绿宝石以累积倍数。随时点击中央「提现」按钮锁定奖金；若踩中 3D 炸弹则本局结束。
                    </p>
                    <p>
                      <strong className="text-amber-200">理论返还率 (RTP)：</strong>
                      精确遵循 99% 组合数学公式：
                      <br />
                      <code className="text-[10px] text-emerald-300">
                        倍数 = 0.99 × Π((25 - i) / (25 - 雷数 - i))
                      </code>
                    </p>
                    <div className="mt-2 p-2 rounded-lg bg-amber-400/15 border border-amber-300/40 text-amber-200 font-bold text-center">
                      纯娱乐虚拟演示币，不涉及任何真实货币。
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}