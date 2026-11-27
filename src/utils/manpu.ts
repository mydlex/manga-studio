export interface ManpuPreset {
  id: string;
  name: string;
  category: 'expression' | 'movement' | 'environment';
  defaultWidth: number;
  defaultHeight: number;
  defaultColor: string;
  defaultSecondaryColor: string;
  /** Returns SVG inner markup inside a 0 0 100 100 viewBox */
  renderPaths: (color: string, secondary: string, strokeWidth: number) => string;
}

export const MANPU_PRESETS: ManpuPreset[] = [
  {
    id: 'gloom-lines',
    name: 'Gloom Lines',
    category: 'expression',
    defaultWidth: 200,
    defaultHeight: 220,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, _s, sw) => {
      const w = Math.max(3.5, sw * 0.7);
      return `
        <g stroke="${c}" stroke-width="${w}" stroke-linecap="round" fill="none">
          <path d="M 14 10 L 14 82"/>
          <path d="M 28 18 L 28 92"/>
          <path d="M 42 8 L 42 78"/>
          <path d="M 56 22 L 56 94"/>
          <path d="M 70 12 L 70 84"/>
          <path d="M 84 18 L 84 88"/>
        </g>
      `;
    },
  },
  {
    id: 'exclamation',
    name: 'Exclamation (!)',
    category: 'expression',
    defaultWidth: 110,
    defaultHeight: 180,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s) => `
      <g stroke="${s}" stroke-width="6" stroke-linejoin="round" fill="${c}">
        <path d="M 34 8 L 66 8 L 57 66 L 43 66 Z"/>
        <circle cx="50" cy="83" r="11"/>
      </g>
      <path d="M 34 8 L 66 8 L 57 66 L 43 66 Z" fill="${c}"/>
      <circle cx="50" cy="83" r="11" fill="${c}"/>
    `,
  },
  {
    id: 'double-exclamation',
    name: 'Double (!!)',
    category: 'expression',
    defaultWidth: 160,
    defaultHeight: 180,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s) => `
      <g stroke="${s}" stroke-width="6" stroke-linejoin="round" fill="${c}">
        <path d="M 16 10 L 44 10 L 37 66 L 25 66 Z"/>
        <circle cx="31" cy="83" r="10"/>
        <path d="M 56 10 L 84 10 L 75 66 L 63 66 Z"/>
        <circle cx="69" cy="83" r="10"/>
      </g>
      <g fill="${c}">
        <path d="M 16 10 L 44 10 L 37 66 L 25 66 Z"/>
        <circle cx="31" cy="83" r="10"/>
        <path d="M 56 10 L 84 10 L 75 66 L 63 66 Z"/>
        <circle cx="69" cy="83" r="10"/>
      </g>
    `,
  },
  {
    id: 'question-mark',
    name: 'Question (?)',
    category: 'expression',
    defaultWidth: 130,
    defaultHeight: 180,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s) => `
      <g stroke="${s}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" fill="none">
        <path d="M 28 32 C 28 14 74 12 74 34 C 74 50 50 50 50 66"/>
        <circle cx="50" cy="84" r="9" fill="${c}" stroke="${s}" stroke-width="6"/>
      </g>
      <path d="M 28 32 C 28 14 74 12 74 34 C 74 50 50 50 50 66" fill="none" stroke="${c}" stroke-width="13" stroke-linecap="round"/>
      <circle cx="50" cy="84" r="9" fill="${c}"/>
    `,
  },
  {
    id: 'shock-question-excl-first',
    name: 'Shock (!?)',
    category: 'expression',
    defaultWidth: 170,
    defaultHeight: 180,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s) => `
      <g stroke="${s}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">
        <path d="M 14 10 L 40 10 L 33 64 L 21 64 Z" fill="${c}"/>
        <circle cx="27" cy="82" r="9" fill="${c}"/>
        <path d="M 52 28 C 52 13 88 12 88 31 C 88 46 68 47 68 63" fill="none" stroke-width="18"/>
        <circle cx="68" cy="82" r="9" fill="${c}"/>
      </g>
      <path d="M 14 10 L 40 10 L 33 64 L 21 64 Z" fill="${c}"/>
      <circle cx="27" cy="82" r="9" fill="${c}"/>
      <path d="M 52 28 C 52 13 88 12 88 31 C 88 46 68 47 68 63" fill="none" stroke="${c}" stroke-width="11" stroke-linecap="round"/>
      <circle cx="68" cy="82" r="9" fill="${c}"/>
    `,
  },
  {
    id: 'shock-question-quest-first',
    name: 'Disbelief (?!)',
    category: 'expression',
    defaultWidth: 170,
    defaultHeight: 180,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s) => `
      <g stroke="${s}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">
        <path d="M 14 28 C 14 13 50 12 50 31 C 50 46 30 47 30 63" fill="none" stroke-width="18"/>
        <circle cx="30" cy="82" r="9" fill="${c}"/>
        <path d="M 60 10 L 86 10 L 79 64 L 67 64 Z" fill="${c}"/>
        <circle cx="73" cy="82" r="9" fill="${c}"/>
      </g>
      <path d="M 14 28 C 14 13 50 12 50 31 C 50 46 30 47 30 63" fill="none" stroke="${c}" stroke-width="11" stroke-linecap="round"/>
      <circle cx="30" cy="82" r="9" fill="${c}"/>
      <path d="M 60 10 L 86 10 L 79 64 L 67 64 Z" fill="${c}"/>
      <circle cx="73" cy="82" r="9" fill="${c}"/>
    `,
  },
  {
    id: 'move-hand-wave',
    name: 'Hand / Arm Swing',
    category: 'movement',
    defaultWidth: 180,
    defaultHeight: 180,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(4, sw * 0.85);
      const d = `
        <path d="M 18 82 Q 22 30 74 16" fill="none" stroke-linecap="round"/>
        <path d="M 32 88 Q 38 44 86 30" fill="none" stroke-linecap="round"/>
        <path d="M 48 92 Q 56 58 92 48" fill="none" stroke-linecap="round"/>
      `;
      return `<g stroke="${s}" stroke-width="${w + 5}">${d}</g><g stroke="${c}" stroke-width="${w}">${d}</g>`;
    },
  },
  {
    id: 'move-small-jolt',
    name: 'Small Body Jolt',
    category: 'movement',
    defaultWidth: 140,
    defaultHeight: 140,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(4.5, sw * 0.9);
      const d = `
        <path d="M 24 22 Q 46 50 24 78" fill="none" stroke-linecap="round"/>
        <path d="M 46 16 Q 72 50 46 84" fill="none" stroke-linecap="round"/>
      `;
      return `<g stroke="${s}" stroke-width="${w + 5}">${d}</g><g stroke="${c}" stroke-width="${w}">${d}</g>`;
    },
  },
  {
    id: 'move-walking-step',
    name: 'Walking / Step',
    category: 'movement',
    defaultWidth: 190,
    defaultHeight: 110,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(4, sw * 0.85);
      const d = `
        <path d="M 10 74 Q 44 50 86 64" fill="none" stroke-linecap="round"/>
        <path d="M 18 88 Q 52 70 92 80" fill="none" stroke-linecap="round"/>
        <path d="M 30 46 Q 52 34 74 42" fill="none" stroke-linecap="round"/>
      `;
      return `<g stroke="${s}" stroke-width="${w + 5}">${d}</g><g stroke="${c}" stroke-width="${w}">${d}</g>`;
    },
  },
  {
    id: 'move-shiver',
    name: 'Shiver / Tremble',
    category: 'movement',
    defaultWidth: 150,
    defaultHeight: 190,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(3.5, sw * 0.75);
      const d = `
        <path d="M 24 12 Q 14 26 24 40 Q 34 54 24 68 Q 14 82 24 92" fill="none" stroke-linecap="round"/>
        <path d="M 46 16 Q 36 30 46 44 Q 56 58 46 72 Q 36 84 46 92" fill="none" stroke-linecap="round"/>
        <path d="M 74 12 Q 84 26 74 40 Q 64 54 74 68 Q 84 82 74 92" fill="none" stroke-linecap="round"/>
      `;
      return `<g stroke="${s}" stroke-width="${w + 5}">${d}</g><g stroke="${c}" stroke-width="${w}">${d}</g>`;
    },
  },
  {
    id: 'move-quick-dash',
    name: 'Quick Dash Streaks',
    category: 'movement',
    defaultWidth: 240,
    defaultHeight: 130,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s) => `
      <g stroke="${s}" stroke-width="4" stroke-linejoin="round" fill="${c}">
        <polygon points="8,24 92,16 92,26"/>
        <polygon points="18,52 96,46 96,58"/>
        <polygon points="12,80 88,74 88,84"/>
      </g>
      <g fill="${c}">
        <polygon points="8,24 92,16 92,26"/>
        <polygon points="18,52 96,46 96,58"/>
        <polygon points="12,80 88,74 88,84"/>
      </g>
    `,
  },
  {
    id: 'focus-lines',
    name: 'Focus Lines (Radial)',
    category: 'environment',
    defaultWidth: 900,
    defaultHeight: 700,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c) => {
      const rays: string[] = [];
      const count = 44;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        const innerR = 28 + (i % 3) * 5;
        const spread = 0.025 + (i % 2) * 0.014;
        const x0 = 50 + Math.cos(a) * innerR;
        const y0 = 50 + Math.sin(a) * innerR;
        const x1 = 50 + Math.cos(a - spread) * 76;
        const y1 = 50 + Math.sin(a - spread) * 76;
        const x2 = 50 + Math.cos(a + spread) * 76;
        const y2 = 50 + Math.sin(a + spread) * 76;
        rays.push(`<polygon points="${x0.toFixed(1)},${y0.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}" fill="${c}"/>`);
      }
      return rays.join('');
    },
  },
  {
    id: 'speed-lines-horiz',
    name: 'Speed Lines (Horiz)',
    category: 'environment',
    defaultWidth: 900,
    defaultHeight: 450,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c) => {
      const lines: string[] = [];
      for (let i = 0; i < 24; i++) {
        const y = 3 + i * 4.1;
        const thickness = i % 3 === 0 ? 1.5 : 0.7;
        const startX = (i * 19) % 30;
        const endX = 100 - ((i * 13) % 20);
        lines.push(
          `<polygon points="${startX},${y.toFixed(1)} ${endX},${(y - thickness).toFixed(1)} ${endX},${(y + thickness).toFixed(1)}" fill="${c}"/>`
        );
      }
      return lines.join('');
    },
  },
  {
    id: 'impact-burst',
    name: 'Impact Flash',
    category: 'environment',
    defaultWidth: 360,
    defaultHeight: 360,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s) => {
      const pts: string[] = [];
      const spikes = 16;
      for (let i = 0; i < spikes * 2; i++) {
        const a = (i / (spikes * 2)) * Math.PI * 2;
        const r = i % 2 === 0 ? 48 - (i % 4) * 3 : 17 + (i % 3) * 3;
        pts.push(`${(50 + Math.cos(a) * r).toFixed(1)},${(50 + Math.sin(a) * r).toFixed(1)}`);
      }
      return `<polygon points="${pts.join(' ')}" fill="${s}" stroke="${c}" stroke-width="4" stroke-linejoin="miter"/>`;
    },
  },
  // === Custom SVG Manpu created from your uploaded reference sheets ===
  {
    id: 'halo-rays',
    name: 'Halo Shine Rays',
    category: 'expression',
    defaultWidth: 210,
    defaultHeight: 110,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(4, sw * 0.75);
      const angles = [-155, -138, -120, -104, -90, -76, -60, -42, -25];
      const lines = angles
        .map((deg) => {
          const rad = (deg * Math.PI) / 180;
          const r1 = 22;
          const r2 = 42 + (deg === -90 ? 5 : 0);
          const x1 = 50 + Math.cos(rad) * r1;
          const y1 = 78 + Math.sin(rad) * r1;
          const x2 = 50 + Math.cos(rad) * r2;
          const y2 = 78 + Math.sin(rad) * r2;
          return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke-linecap="round"/>`;
        })
        .join('');
      return `<g stroke="${s}" stroke-width="${w + 4}">${lines}</g><g stroke="${c}" stroke-width="${w}">${lines}</g>`;
    },
  },
  {
    id: 'blush-hatch',
    name: 'Blush Hatch',
    category: 'expression',
    defaultWidth: 150,
    defaultHeight: 110,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, _s, sw) => {
      const w = Math.max(3.5, sw * 0.65);
      return `
        <g stroke="${c}" stroke-width="${w}" stroke-linecap="round">
          <line x1="12" y1="84" x2="28" y2="18"/>
          <line x1="26" y1="84" x2="42" y2="18"/>
          <line x1="40" y1="84" x2="56" y2="18"/>
          <line x1="54" y1="84" x2="70" y2="18"/>
          <line x1="68" y1="84" x2="84" y2="18"/>
          <line x1="82" y1="84" x2="95" y2="28"/>
        </g>
      `;
    },
  },
  {
    id: 'shock-zigzag-bolt',
    name: 'Shock Zigzag',
    category: 'expression',
    defaultWidth: 165,
    defaultHeight: 145,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(5.5, sw);
      const d = `<path d="M 16 74 L 30 82 L 24 54 L 46 58 L 36 16 L 60 40 L 66 24 L 88 54" fill="none" stroke-linecap="round" stroke-linejoin="miter"/>`;
      return `<g stroke="${s}" stroke-width="${w + 5}">${d}</g><g stroke="${c}" stroke-width="${w}">${d}</g>`;
    },
  },
  {
    id: 'notice-bars-outlined',
    name: 'Notice Bars (Hollow)',
    category: 'expression',
    defaultWidth: 185,
    defaultHeight: 165,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(3.5, sw * 0.7);
      return `
        <g fill="${s}" stroke="${c}" stroke-width="${w}" stroke-linejoin="round">
          <polygon points="10,44 26,12 48,26 24,52"/>
          <polygon points="32,60 66,30 82,48 40,70"/>
          <polygon points="44,78 90,64 94,84 46,90"/>
        </g>
      `;
    },
  },
  {
    id: 'frustration-scribble',
    name: 'Frustration Scribble',
    category: 'expression',
    defaultWidth: 170,
    defaultHeight: 170,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(3, sw * 0.55);
      const d = `
        <path d="M 32 52 C 18 28 56 12 72 34 C 88 56 46 86 26 68 C 12 52 38 18 64 26 C 88 34 78 78 48 80 C 20 82 18 40 48 30 C 78 20 86 64 60 74 C 36 84 26 48 54 44 C 74 40 66 68 44 64" fill="none" stroke-linecap="round"/>
      `;
      return `<g stroke="${s}" stroke-width="${w + 4}">${d}</g><g stroke="${c}" stroke-width="${w}">${d}</g>`;
    },
  },
  {
    id: 'dizzy-orbit-stars',
    name: 'Dizzy Orbit Stars',
    category: 'expression',
    defaultWidth: 210,
    defaultHeight: 120,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(3.5, sw * 0.65);
      return `
        <g fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round">
          <path d="M 28 28 C 4 40 6 72 34 78"/>
          <path d="M 70 24 C 96 34 94 68 68 78"/>
        </g>
        <polygon points="36,12 40,22 50,23 42,29 44,39 36,33 28,39 30,29 22,23 32,22" fill="${s}" stroke="${c}" stroke-width="${w * 0.9}" stroke-linejoin="round"/>
        <polygon points="66,62 69,70 78,71 71,76 73,84 66,79 59,84 61,76 54,71 63,70" fill="${s}" stroke="${c}" stroke-width="${w * 0.9}" stroke-linejoin="round"/>
        <circle cx="58" cy="24" r="5" fill="${s}" stroke="${c}" stroke-width="${w * 0.85}"/>
        <circle cx="46" cy="78" r="5.5" fill="${s}" stroke="${c}" stroke-width="${w * 0.85}"/>
      `;
    },
  },
  {
    id: 'dizzy-spiral',
    name: 'Dizzy Spiral',
    category: 'expression',
    defaultWidth: 160,
    defaultHeight: 150,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(4, sw * 0.75);
      const d = `<path d="M 52 50 C 52 43 62 43 62 52 C 62 64 40 66 36 52 C 32 34 62 26 74 44 C 88 66 56 88 30 76 C 8 64 12 24 46 16 C 74 10 92 34 88 62" fill="none" stroke-linecap="round"/>`;
      return `<g stroke="${s}" stroke-width="${w + 4}">${d}</g><g stroke="${c}" stroke-width="${w}">${d}</g>`;
    },
  },
  {
    id: 'spark-brow-arc',
    name: 'Spark Zap Arc',
    category: 'expression',
    defaultWidth: 165,
    defaultHeight: 145,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(4, sw * 0.75);
      const d = `
        <path d="M 18 86 Q 34 38 84 22" fill="none" stroke-linecap="round"/>
        <path d="M 14 36 L 34 48 L 28 54 L 46 66" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M 42 12 L 54 34 L 48 38 L 62 56" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
      `;
      return `<g stroke="${s}" stroke-width="${w + 4}">${d}</g><g stroke="${c}" stroke-width="${w}">${d}</g>`;
    },
  },
  {
    id: 'shock-crown-outlined',
    name: 'Shock Crown (Hollow)',
    category: 'expression',
    defaultWidth: 185,
    defaultHeight: 150,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(4, sw * 0.75);
      return `
        <path d="M 14 78 L 8 42 L 32 58 L 48 12 L 60 54 L 88 32 L 74 66 L 94 74 L 74 88 Q 48 64 14 78 Z"
              fill="${s}" stroke="${c}" stroke-width="${w}" stroke-linejoin="miter"/>
      `;
    },
  },
  {
    id: 'stitches-arc',
    name: 'Stitches / Wince',
    category: 'expression',
    defaultWidth: 170,
    defaultHeight: 130,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(4, sw * 0.75);
      const d = `
        <path d="M 12 34 Q 56 38 86 84" fill="none" stroke-linecap="round"/>
        <line x1="26" y1="22" x2="22" y2="48" stroke-linecap="round"/>
        <line x1="46" y1="26" x2="36" y2="56" stroke-linecap="round"/>
        <line x1="64" y1="36" x2="50" y2="66" stroke-linecap="round"/>
        <line x1="78" y1="52" x2="64" y2="76" stroke-linecap="round"/>
      `;
      return `<g stroke="${s}" stroke-width="${w + 4}">${d}</g><g stroke="${c}" stroke-width="${w}">${d}</g>`;
    },
  },
  {
    id: 'swirl-tornado',
    name: 'Swirl Tornado',
    category: 'expression',
    defaultWidth: 135,
    defaultHeight: 190,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(3.5, sw * 0.65);
      const d = `
        <path d="M 22 18 C 36 6 76 10 74 24 C 72 36 32 36 32 26 C 32 18 66 22 66 36 C 66 48 36 48 36 40 C 36 34 62 38 62 50 C 62 60 40 60 40 53 C 40 48 58 52 58 63 C 58 72 44 72 44 66 C 44 62 55 66 55 76 C 55 84 46 86 50 92"
              fill="none" stroke-linecap="round"/>
      `;
      return `<g stroke="${s}" stroke-width="${w + 4}">${d}</g><g stroke="${c}" stroke-width="${w}">${d}</g>`;
    },
  },
  {
    id: 'crosshatch-grid',
    name: 'Shadow Grid (#)',
    category: 'expression',
    defaultWidth: 150,
    defaultHeight: 150,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(4, sw * 0.75);
      const d = `
        <line x1="16" y1="30" x2="88" y2="42" stroke-linecap="round"/>
        <line x1="12" y1="52" x2="86" y2="64" stroke-linecap="round"/>
        <line x1="14" y1="72" x2="84" y2="84" stroke-linecap="round"/>
        <line x1="34" y1="14" x2="22" y2="88" stroke-linecap="round"/>
        <line x1="56" y1="16" x2="44" y2="90" stroke-linecap="round"/>
        <line x1="76" y1="20" x2="64" y2="90" stroke-linecap="round"/>
      `;
      return `<g stroke="${s}" stroke-width="${w + 4}">${d}</g><g stroke="${c}" stroke-width="${w}">${d}</g>`;
    },
  },
  {
    id: 'odor-wavy-smoke',
    name: 'Stink / Bad Vibe',
    category: 'expression',
    defaultWidth: 145,
    defaultHeight: 195,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(4, sw * 0.75);
      const d = `
        <path d="M 32 10 Q 20 26 32 42 Q 42 56 30 70 C 20 82 42 92 48 80 C 52 70 38 66 36 74" fill="none" stroke-linecap="round"/>
        <path d="M 64 20 Q 52 36 64 52 Q 74 66 64 80 C 56 90 76 96 80 84 C 83 76 72 74 70 80" fill="none" stroke-linecap="round"/>
      `;
      return `<g stroke="${s}" stroke-width="${w + 4}">${d}</g><g stroke="${c}" stroke-width="${w}">${d}</g>`;
    },
  },
  {
    id: 'sweat-spray-arc',
    name: 'Sweat Spray Arc',
    category: 'expression',
    defaultWidth: 220,
    defaultHeight: 150,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(3, sw * 0.65);
      return `
        <g fill="${s}" stroke="${c}" stroke-width="${w}" stroke-linejoin="round">
          <path d="M 10 38 Q 22 28 30 34 Q 20 42 10 38 Z"/>
          <path d="M 34 22 Q 52 14 60 22 Q 48 30 34 22 Z"/>
          <path d="M 66 28 Q 84 26 86 38 Q 74 42 66 28 Z"/>
          <path d="M 80 56 Q 94 64 88 80 Q 76 74 80 56 Z"/>
          <path d="M 22 68 Q 34 56 42 62 Q 32 72 22 68 Z"/>
          <path d="M 48 52 Q 64 46 68 56 Q 56 62 48 52 Z"/>
          <path d="M 64 72 Q 76 76 72 88 Q 62 84 64 72 Z"/>
        </g>
      `;
    },
  },
  {
    id: 'spark-pop-tail',
    name: 'Pop / Whistle Spark',
    category: 'expression',
    defaultWidth: 150,
    defaultHeight: 185,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(4, sw * 0.75);
      return `
        <g stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" fill="none">
          <path d="M 24 92 L 50 66 Q 36 58 50 44"/>
          <circle cx="58" cy="34" r="10" fill="${s}"/>
          <line x1="58" y1="10" x2="58" y2="18"/>
          <line x1="76" y1="18" x2="70" y2="24"/>
          <line x1="84" y1="36" x2="74" y2="36"/>
          <line x1="74" y1="52" x2="68" y2="46"/>
          <line x1="40" y1="20" x2="46" y2="26"/>
        </g>
      `;
    },
  },
  {
    id: 'double-anger-vein',
    name: 'Double Anger',
    category: 'expression',
    defaultWidth: 185,
    defaultHeight: 150,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(4.5, sw * 0.85);
      const d = `
        <g fill="none" stroke-linecap="round">
          <path d="M 10 34 Q 26 34 26 18"/>
          <path d="M 38 18 Q 38 34 54 34"/>
          <path d="M 54 46 Q 38 46 38 62"/>
          <path d="M 26 62 Q 26 46 10 46"/>
          <path d="M 46 62 Q 62 62 62 46"/>
          <path d="M 74 46 Q 74 62 90 62"/>
          <path d="M 90 74 Q 74 74 74 90"/>
          <path d="M 62 90 Q 62 74 46 74"/>
        </g>
      `;
      return `<g stroke="${s}" stroke-width="${w + 5}">${d}</g><g stroke="${c}" stroke-width="${w}">${d}</g>`;
    },
  },
  {
    id: 'puff-motion',
    name: 'Fast Puff Cloud',
    category: 'movement',
    defaultWidth: 200,
    defaultHeight: 130,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(4, sw * 0.75);
      return `
        <path d="M 10 46 Q 38 34 60 44" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>
        <path d="M 14 58 Q 40 48 58 56" fill="none" stroke="${c}" stroke-width="${w * 0.8}" stroke-linecap="round"/>
        <path d="M 56 38 C 60 18 88 20 86 42 C 98 48 94 74 76 74 C 66 86 46 78 52 62"
              fill="${s}" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>
      `;
    },
  },
  {
    id: 'sleep-zzz',
    name: 'Sleeping (Zzz...)',
    category: 'expression',
    defaultWidth: 210,
    defaultHeight: 115,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(5, sw * 0.9);
      const d = `
        <path d="M 10 24 L 34 18 L 14 54 L 38 48" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M 42 36 L 62 32 L 46 62 L 66 58" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M 68 50 L 82 48 L 70 72 L 84 70" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
      `;
      return `
        <g stroke="${s}" stroke-width="${w + 5}">${d}</g>
        <g stroke="${c}" stroke-width="${w}">${d}</g>
        <circle cx="80" cy="84" r="3.5" fill="${c}"/>
        <circle cx="88" cy="84" r="3.5" fill="${c}"/>
        <circle cx="96" cy="84" r="3.5" fill="${c}"/>
      `;
    },
  },
  {
    id: 'happy-flowers',
    name: 'Happy Flowers',
    category: 'expression',
    defaultWidth: 210,
    defaultHeight: 135,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(3.2, sw * 0.6);
      const flower = (cx: number, cy: number, r: number, rot: number) => `
        <g transform="translate(${cx},${cy}) rotate(${rot})">
          <path d="M 0 ${-r * 0.45} C ${-r * 0.55} ${-r * 1.15} ${r * 0.55} ${-r * 1.15} 0 ${-r * 0.45}
                   C ${r * 1.15} ${-r * 0.55} ${r * 1.15} ${r * 0.55} ${r * 0.45} 0
                   C ${r * 0.55} ${r * 1.15} ${-r * 0.55} ${r * 1.15} 0 ${r * 0.45}
                   C ${-r * 1.15} ${r * 0.55} ${-r * 1.15} ${-r * 0.55} ${-r * 0.45} 0 Z"
                fill="${s}" stroke="${c}" stroke-width="${w}" stroke-linejoin="round"/>
        </g>
      `;
      return `
        ${flower(26, 60, 18, -12)}
        ${flower(54, 28, 13, 18)}
        ${flower(78, 52, 16, -24)}
        ${flower(12, 82, 9, 10)}
      `;
    },
  },
  {
    id: 'bandage-cross',
    name: 'Cross Bandage',
    category: 'expression',
    defaultWidth: 130,
    defaultHeight: 130,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c, s, sw) => {
      const w = Math.max(4, sw * 0.75);
      return `
        <g fill="${s}" stroke="${c}" stroke-width="${w}" stroke-linejoin="round">
          <rect x="34" y="8" width="32" height="84" rx="5" transform="rotate(45 50 50)"/>
          <rect x="34" y="8" width="32" height="84" rx="5" transform="rotate(-45 50 50)"/>
        </g>
      `;
    },
  },
  {
    id: 'gloom-tapered',
    name: 'Gloom Tapered',
    category: 'expression',
    defaultWidth: 210,
    defaultHeight: 185,
    defaultColor: '#111111',
    defaultSecondaryColor: '#ffffff',
    renderPaths: (c) => {
      const bars = [
        [10, 56],
        [20, 68],
        [30, 82],
        [40, 92],
        [50, 96],
        [60, 90],
        [70, 80],
        [80, 66],
        [90, 54],
      ];
      return bars
        .map(
          ([x, len]) =>
            `<polygon points="${x - 2.2},6 ${x + 2.2},6 ${x},${len}" fill="${c}"/>`
        )
        .join('');
    },
  },
];

export function getManpuPreset(id: string): ManpuPreset | undefined {
  return MANPU_PRESETS.find((p) => p.id === id);
}
