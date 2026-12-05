import fs from 'node:fs/promises';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';

const API_BASE = (process.env.HOT_API_BASE || '').replace(/\/+$/, '');
const ADMIN_TOKEN = process.env.ADMIN_TOKEN;
const TG_BOT_TOKEN = process.env.TG_BOT_TOKEN;
const TG_CHANNEL_USERNAME = process.env.TG_CHANNEL_USERNAME;

// 内联按钮链接配置（可在 GitHub Actions env / variables 中配置）
const FULL_RANK_URL = 'https://t.me/MiS_StickerBot?start=hot';
// Telegram 的 ?start= 只允许 A-Za-z0-9_-，中文必须先 base64url 编码。
// 占位符：{festival_payload}=完整 b64_xxx；{festival_b64}=不带前缀的裸编码；
//         {festival}=encodeURIComponent 结果；{raw_festival}=原文。
const FESTIVAL_SEARCH_URL_TEMPLATE = 'https://t.me/MiS_StickerBot?start={festival_payload}';

const DOODLE_DIR = path.resolve(process.env.DOODLE_DIR || 'templates/doodles');
const MAX_SETS = 10;
const PER_SET = 5;
const JPEG_QUALITY = 84;
const CONCURRENCY = 6;
const LOOKAHEAD_DAYS = 7; // 向前检测未来 7 天（含当天，覆盖周日到周六完整一周）

/* ==================== 布局（3:4 竖屏 1080x1440） ==================== */
const WIDTH = 1080;
const HEIGHT = 1440;
const PAD = 28;
const HEADER_H = 68;
const HEADER_GAP = 16;
const COL_GAP = 16;
const ROW_GAP = 14;
const COLS = 2;
const ROWS = 5;
const CARD_PAD_X = 16;
const CARD_PAD_Y = 13;
const CARD_HEAD_H = 30;
const HEAD_THUMB_GAP = 10;
const THUMB_GAP = 7;
const CARD_RADIUS = 14;
const THUMB_RADIUS = 10;

const CARD_W = Math.floor((WIDTH - PAD * 2 - COL_GAP * (COLS - 1)) / COLS);
const CARD_H = Math.floor((HEIGHT - PAD * 2 - HEADER_H - HEADER_GAP - ROW_GAP * (ROWS - 1)) / ROWS);
const AVAIL_THUMB_H = CARD_H - CARD_PAD_Y * 2 - CARD_HEAD_H - HEAD_THUMB_GAP;
const AVAIL_THUMB_W = Math.floor((CARD_W - CARD_PAD_X * 2 - THUMB_GAP * (PER_SET - 1)) / PER_SET);
const THUMB = Math.max(48, Math.min(AVAIL_THUMB_W, AVAIL_THUMB_H));

const FONT_FAMILY = "'Noto Sans CJK SC','Noto Sans SC','PingFang SC','Microsoft YaHei',sans-serif";

/* ==================== 精准中国传统农历节日公历对照表（2025-2035） ==================== */
const LUNAR_FESTIVAL_DATES = {
  spring_festival: {
    2025: [1, 29], 2026: [2, 17], 2027: [2, 6], 2028: [1, 26], 2029: [2, 13],
    2030: [2, 3], 2031: [1, 23], 2032: [2, 11], 2033: [1, 31], 2034: [2, 19], 2035: [2, 8],
  },
  lantern_festival: {
    2025: [2, 12], 2026: [3, 3], 2027: [2, 20], 2028: [2, 9], 2029: [2, 27],
    2030: [2, 17], 2031: [2, 6], 2032: [2, 25], 2033: [2, 14], 2034: [3, 5], 2035: [2, 22],
  },
  dragon_boat: {
    2025: [5, 31], 2026: [6, 19], 2027: [6, 9], 2028: [5, 28], 2029: [6, 16],
    2030: [6, 5], 2031: [6, 24], 2032: [6, 12], 2033: [6, 1], 2034: [6, 20], 2035: [6, 10],
  },
  mid_autumn: {
    2025: [10, 6], 2026: [9, 25], 2027: [9, 15], 2028: [10, 3], 2029: [9, 22],
    2030: [9, 12], 2031: [10, 1], 2032: [9, 19], 2033: [9, 8], 2034: [9, 27], 2035: [9, 16],
  },
};

/* ==================== 节日与涂鸦模板映射 ==================== */
const FESTIVALS = [
  { id: 'spring_festival', name: '春节', lunarKey: 'spring_festival', svgFile: 'spring-festival', fallbackTheme: '朱砂暖金' },
  { id: 'lantern_festival', name: '元宵节', lunarKey: 'lantern_festival', svgFile: 'lantern-festival', fallbackTheme: '朱砂暖金' },
  { id: 'dragon_boat', name: '端午节', lunarKey: 'dragon_boat', svgFile: 'dragon-boat', fallbackTheme: '青瓷薄雾' },
  { id: 'mid_autumn', name: '中秋节', lunarKey: 'mid_autumn', svgFile: 'mid-autumn', fallbackTheme: '暮色栗棕' },
  { id: 'new_year', name: '元旦', month: 1, day: 1, svgFile: 'new-year', fallbackTheme: '宣纸暖岩' },
  { id: 'valentines', name: '情人节', month: 2, day: 14, svgFile: 'valentines', fallbackTheme: '桃灰纸感' },
  { id: 'april_fools', name: '愚人节', month: 4, day: 1, svgFile: 'april-fools', fallbackTheme: '苔绿陶土' },
  { id: 'labor_day', name: '劳动节', month: 5, day: 1, svgFile: 'labor-day', fallbackTheme: '青瓷薄雾' },
  { id: 'childrens_day', name: '儿童节', month: 6, day: 1, svgFile: 'childrens-day', fallbackTheme: '青瓷薄雾' },
  { id: 'national_day', name: '国庆节', month: 10, day: 1, svgFile: 'national-day', fallbackTheme: '朱砂暖金' },
  { id: 'halloween', name: '万圣夜', month: 10, day: 31, svgFile: 'halloween', fallbackTheme: '暮色栗棕' },
  { id: 'christmas', name: '圣诞节', month: 12, day: 25, svgFile: 'christmas', fallbackTheme: '暮色栗棕' },
];

// 可选：仅在显式设置 INJECT_TEST_FESTIVAL=1 时注入测试节日（避免误触发）
// 用法：env INJECT_TEST_FESTIVAL=1 INJECT_TEST_FESTIVAL_MONTH=12 INJECT_TEST_FESTIVAL_DAY=6
if (process.env.INJECT_TEST_FESTIVAL === '1') {
  FESTIVALS.push({
    id: 'test_festival',
    name: '测试节日',
    month: Number(process.env.INJECT_TEST_FESTIVAL_MONTH) || 12,
    day: Number(process.env.INJECT_TEST_FESTIVAL_DAY) || 6,
    svgFile: 'christmas',
    fallbackTheme: '暮色栗棕',
  });
}

// 无节日时按中国月份选季节涂鸦；3-5 春、6-8 夏、9-11 秋、12-2 冬
const SEASON_DOODLES = {
  spring: ['spring-1', 'spring-2', 'spring-3'],
  summer: ['summer-1', 'summer-2', 'summer-3'],
  autumn: ['autumn-1', 'autumn-2', 'autumn-3'],
  winter: ['winter-1', 'winter-2', 'winter-3'],
};
const SEASON_LABELS = { spring: '春季', summer: '夏季', autumn: '秋季', winter: '冬季' };
// 季节文件缺失时的最后兜底（保留原有日常涂鸦行为）
const DAILY_DOODLE_FILES = ['daily-1', 'daily-2', 'daily-3', 'daily-4'];

function getSeasonKey(month) {
  const m = Number(month);
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if (m >= 9 && m <= 11) return 'autumn';
  return 'winter';
}

/* ==================== 内置兜底主题库 ==================== */
const FALLBACK_THEMES = [
  {
    name: '宣纸暖岩', bgStart: '#f5f1e8', bgEnd: '#ebe4d5', ink: '#1c1917', muted: '#6b635b',
    rule: 'rgba(28, 25, 23, 0.12)', cardBg: '#fcfaf5', cardBorder: 'rgba(28, 25, 23, 0.11)',
    thumbBg: '#efe9dc', tagBg: 'rgba(28, 25, 23, 0.06)', tagFg: '#575049', accent: '#b45309',
    rank1: { bg: '#b45309', fg: '#fffbeb' }, rank2: { bg: '#44403c', fg: '#fafaf9' },
    rank3: { bg: '#0f766e', fg: '#f0fdfa' }, rankOther: { bg: 'rgba(28, 25, 23, 0.08)', fg: '#44403c' },
  },
  {
    name: '朱砂暖金', bgStart: '#f8efe9', bgEnd: '#eedcd2', ink: '#291512', muted: '#785650',
    rule: 'rgba(185, 28, 28, 0.15)', cardBg: '#fffaf7', cardBorder: 'rgba(185, 28, 28, 0.12)',
    thumbBg: '#f2e3da', tagBg: 'rgba(185, 28, 28, 0.10)', tagFg: '#991b1b', accent: '#b91c1c',
    rank1: { bg: '#b91c1c', fg: '#fffbeb' }, rank2: { bg: '#b45309', fg: '#ffffff' },
    rank3: { bg: '#374151', fg: '#ffffff' }, rankOther: { bg: 'rgba(41, 21, 18, 0.07)', fg: '#4a2c27' },
  },
  {
    name: '青瓷薄雾', bgStart: '#eef4f2', bgEnd: '#dfeae6', ink: '#132a28', muted: '#526d69',
    rule: 'rgba(19, 42, 40, 0.12)', cardBg: '#f9fcfb', cardBorder: 'rgba(19, 42, 40, 0.10)',
    thumbBg: '#e4efeb', tagBg: 'rgba(15, 118, 110, 0.09)', tagFg: '#115e59', accent: '#0f766e',
    rank1: { bg: '#0f766e', fg: '#ffffff' }, rank2: { bg: '#2563eb', fg: '#ffffff' },
    rank3: { bg: '#c2410c', fg: '#ffffff' }, rankOther: { bg: 'rgba(19, 42, 40, 0.07)', fg: '#294643' },
  },
  {
    name: '暮色栗棕', bgStart: '#181412', bgEnd: '#241c18', ink: '#f5efe8', muted: '#a89b8e',
    rule: 'rgba(245, 239, 232, 0.12)', cardBg: '#211a16', cardBorder: 'rgba(245, 239, 232, 0.10)',
    thumbBg: '#16110e', tagBg: 'rgba(251, 191, 36, 0.12)', tagFg: '#fcd34d', accent: '#f59e0b',
    rank1: { bg: '#f59e0b', fg: '#181412' }, rank2: { bg: '#e7e5e4', fg: '#181412' },
    rank3: { bg: '#fb7185', fg: '#181412' }, rankOther: { bg: 'rgba(245, 239, 232, 0.08)', fg: '#d6cbc0' },
  },
  {
    name: '苔绿陶土', bgStart: '#f2f3ec', bgEnd: '#e3e6d8', ink: '#1b2217', muted: '#5c6655',
    rule: 'rgba(27, 34, 23, 0.12)', cardBg: '#fafbf7', cardBorder: 'rgba(27, 34, 23, 0.10)',
    thumbBg: '#e7eadc', tagBg: 'rgba(77, 124, 15, 0.10)', tagFg: '#3f6212', accent: '#4d7c0f',
    rank1: { bg: '#4d7c0f', fg: '#ffffff' }, rank2: { bg: '#be123c', fg: '#ffffff' },
    rank3: { bg: '#1d4ed8', fg: '#ffffff' }, rankOther: { bg: 'rgba(27, 34, 23, 0.07)', fg: '#333d2d' },
  },
  {
    name: '桃灰纸感', bgStart: '#f7efec', bgEnd: '#eadfd9', ink: '#241918', muted: '#735f5c',
    rule: 'rgba(36, 25, 24, 0.12)', cardBg: '#fdf9f7', cardBorder: 'rgba(36, 25, 24, 0.10)',
    thumbBg: '#efe4de', tagBg: 'rgba(190, 24, 93, 0.09)', tagFg: '#9d174d', accent: '#be185d',
    rank1: { bg: '#be185d', fg: '#ffffff' }, rank2: { bg: '#4338ca', fg: '#ffffff' },
    rank3: { bg: '#047857', fg: '#ffffff' }, rankOther: { bg: 'rgba(36, 25, 24, 0.07)', fg: '#3d2c2a' },
  },
];

/* ==================== 中国时间与未来一周节日检测 ==================== */
function getChinaDateInfo(date = new Date()) {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric', month: 'numeric', day: 'numeric',
    weekday: 'long', // 返回 "星期一"
  }).formatToParts(date);

  const map = Object.fromEntries(parts.filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const weekdayText = (map.weekday || '星期日').replace(/^星期/, '周');
  const dateText = `${year}年${month}月${day}日`;
  const seedKey = `${year}-${month}-${day}`;

  return {
    year, month, day, weekdayText,
    fullLabel: `${dateText} · ${weekdayText}`,
    seedKey,
  };
}

function getFestivalDateForYear(fest, year) {
  if (fest.lunarKey) {
    const pair = LUNAR_FESTIVAL_DATES[fest.lunarKey]?.[year];
    if (!pair) return null;
    return { month: pair[0], day: pair[1] };
  }
  return { month: fest.month, day: fest.day };
}

// 向前检测未来 7 天（含当天，例如周日运行检测周日~下周六）
function findUpcomingFestival(chinaDate, lookaheadDays = LOOKAHEAD_DAYS) {
  const startUtc = Date.UTC(chinaDate.year, chinaDate.month - 1, chinaDate.day);
  const dayMs = 86400000;

  for (let offset = 0; offset < lookaheadDays; offset++) {
    const targetDate = new Date(startUtc + offset * dayMs);
    const ty = targetDate.getUTCFullYear();
    const tm = targetDate.getUTCMonth() + 1;
    const td = targetDate.getUTCDate();

    for (const fest of FESTIVALS) {
      const fd = getFestivalDateForYear(fest, ty);
      if (fd && fd.month === tm && fd.day === td) {
        return { ...fest, daysUntil: offset, targetDateLabel: `${tm}月${td}日` };
      }
    }
  }
  return null;
}

/* ==================== SVG 涂鸦模板加载与自动吸色配色 ==================== */
function parseColorToRgb(raw) {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (s === 'none' || s === 'transparent' || s.startsWith('url(')) return null;

  const hexMatch = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    let h = hexMatch[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }

  const rgbMatch = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/);
  if (rgbMatch) {
    const alpha = rgbMatch[4] !== undefined ? Number(rgbMatch[4]) : 1;
    if (alpha < 0.25) return null;
    return {
      r: Math.min(255, Math.round(Number(rgbMatch[1]))),
      g: Math.min(255, Math.round(Number(rgbMatch[2]))),
      b: Math.min(255, Math.round(Number(rgbMatch[3]))),
    };
  }
  return null;
}

function rgbToHsl({ r, g, b }) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: Math.round(h * 60), s, l };
}

function hslToHex(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const lig = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  let r = 0, g = 0, b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function extractDominantColors(svgContent) {
  const colorRegex = /(?:fill|stroke|stop-color)\s*=\s*["']([^"']+)["']/gi;
  const buckets = new Map();
  let match;

  while ((match = colorRegex.exec(svgContent)) !== null) {
    const rgb = parseColorToRgb(match[1]);
    if (!rgb) continue;
    const hsl = rgbToHsl(rgb);
    if (hsl.l < 0.08 || hsl.l > 0.94 || hsl.s < 0.14) continue;

    const bucketKey = `${Math.round(hsl.h / 15) * 15}`;
    const prev = buckets.get(bucketKey) || { count: 0, score: 0, bestHsl: hsl };
    const vividScore = hsl.s * (1 - Math.abs(hsl.l - 0.5));
    prev.count += 1;
    prev.score += 1 + vividScore * 2;
    if (vividScore > prev.bestHsl.s * (1 - Math.abs(prev.bestHsl.l - 0.5))) prev.bestHsl = hsl;
    buckets.set(bucketKey, prev);
  }

  return Array.from(buckets.values())
    .sort((a, b) => b.score - a.score)
    .map((b) => b.bestHsl);
}

function buildThemeFromSvg(svgContent, defaultLabel) {
  const palette = extractDominantColors(svgContent);
  if (palette.length === 0) return null;

  const primary = palette[0];
  const secondary = palette[1] || { h: (primary.h + 150) % 360, s: 0.55, l: 0.45 };

  const metaNameMatch = svgContent.match(/name\s*:\s*([^|\->\n]+)/i);
  const label = metaNameMatch ? metaNameMatch[1].trim() : defaultLabel;
  const preferDark =
    /theme\s*:\s*dark/i.test(svgContent) ||
    (!/theme\s*:\s*light/i.test(svgContent) && primary.l > 0.68);

  if (preferDark) {
    const accentHex = hslToHex(primary.h, Math.min(0.85, Math.max(0.55, primary.s)), 0.62);
    const secondHex = hslToHex(secondary.h, Math.min(0.80, Math.max(0.50, secondary.s)), 0.65);
    return {
      name: label,
      bgStart: hslToHex(primary.h, 0.28, 0.10),
      bgEnd: hslToHex((primary.h + 12) % 360, 0.32, 0.15),
      ink: '#f5f3ef',
      muted: hslToHex(primary.h, 0.14, 0.68),
      rule: 'rgba(245, 243, 239, 0.12)',
      cardBg: hslToHex(primary.h, 0.24, 0.14),
      cardBorder: 'rgba(245, 243, 239, 0.11)',
      thumbBg: hslToHex(primary.h, 0.26, 0.09),
      tagBg: `${accentHex}24`,
      tagFg: hslToHex(primary.h, 0.80, 0.76),
      accent: accentHex,
      rank1: { bg: accentHex, fg: '#111827' },
      rank2: { bg: '#e5e7eb', fg: '#111827' },
      rank3: { bg: secondHex, fg: '#111827' },
      rankOther: { bg: 'rgba(245, 243, 239, 0.08)', fg: '#d6d3d1' },
    };
  }

  const accentHex = hslToHex(primary.h, Math.min(0.82, Math.max(0.52, primary.s)), 0.38);
  const secondHex = hslToHex(secondary.h, Math.min(0.75, Math.max(0.45, secondary.s)), 0.40);
  const thirdHex = hslToHex((primary.h + 210) % 360, 0.55, 0.38);

  return {
    name: label,
    bgStart: hslToHex(primary.h, 0.22, 0.94),
    bgEnd: hslToHex(primary.h, 0.25, 0.89),
    ink: hslToHex(primary.h, 0.24, 0.14),
    muted: hslToHex(primary.h, 0.14, 0.42),
    rule: 'rgba(28, 25, 23, 0.12)',
    cardBg: hslToHex(primary.h, 0.28, 0.98),
    cardBorder: 'rgba(28, 25, 23, 0.10)',
    thumbBg: hslToHex(primary.h, 0.20, 0.91),
    tagBg: `${accentHex}18`,
    tagFg: accentHex,
    accent: accentHex,
    rank1: { bg: accentHex, fg: '#ffffff' },
    rank2: { bg: secondHex, fg: '#ffffff' },
    rank3: { bg: thirdHex, fg: '#ffffff' },
    rankOther: { bg: 'rgba(28, 25, 23, 0.07)', fg: hslToHex(primary.h, 0.20, 0.26) },
  };
}

function hashSeed(str) {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function splitSvgLayers(rawSvg) {
  const inner = rawSvg
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/^[\s\S]*?<svg[^>]*>/i, '')
    .replace(/<\/svg>\s*$/i, '')
    .trim();

  const backdropMatch = inner.match(/<g[^>]*id=["']layer-backdrop["'][^>]*>[\s\S]*?<\/g>/i);
  if (backdropMatch) {
    const backdrop = backdropMatch[0];
    const overlay = inner.replace(backdrop, '').trim();
    return { backdrop, overlay };
  }
  return { backdrop: '', overlay: inner };
}

async function resolveDoodleAndTheme(chinaDate, festival) {
  const seed = `${chinaDate.seedKey}#${process.env.GITHUB_RUN_ID || ''}`;
  let candidateFile = null;
  let seasonKey = null;

  if (festival) {
    candidateFile = festival.svgFile;
  } else {
    seasonKey = getSeasonKey(chinaDate.month);
    const seasonPool = SEASON_DOODLES[seasonKey];
    const pickSeed = `${seed}#${seasonKey}`;
    try {
      const files = await fs.readdir(DOODLE_DIR);
      // readdir 返回的带 .svg/.SVG 后缀，转成裸名再和季节文件列表比对
      const available = new Set(files.map((f) => f.replace(/\.svg$/i, '')));
      const seasonFiles = seasonPool.filter((f) => available.has(f));
      const dailyFiles = files
        .filter((f) => /^daily-.*\.svg$/i.test(f))
        .map((f) => f.replace(/\.svg$/i, ''))
        .sort();

      let pool;
      if (seasonFiles.length > 0) {
        pool = seasonFiles;
        console.log(`🍃 当前季节：${SEASON_LABELS[seasonKey]}，使用季节涂鸦 (${pool.length} 个)`);
      } else if (dailyFiles.length > 0) {
        pool = dailyFiles;
        console.log(`ℹ️ 未找到${SEASON_LABELS[seasonKey]}季节涂鸦，回退到日常涂鸦`);
      } else {
        pool = seasonPool;
      }
      candidateFile = pool[hashSeed(pickSeed) % pool.length];
    } catch {
      candidateFile = seasonPool[hashSeed(pickSeed) % seasonPool.length];
    }
  }

  let svgRaw = '';
  if (candidateFile) {
    const fullPath = path.join(DOODLE_DIR, `${candidateFile}.svg`);
    try {
      svgRaw = await fs.readFile(fullPath, 'utf8');
      console.log(`🎨 已加载涂鸦模板: ${path.relative(process.cwd(), fullPath)}`);
    } catch {
      console.log(`ℹ️ 未找到涂鸦文件 ${candidateFile}.svg，使用内置配色主题`);
    }
  }

  const layers = svgRaw ? splitSvgLayers(svgRaw) : { backdrop: '', overlay: '' };
  const defaultThemeLabel = festival
    ? `${festival.name}限定`
    : (seasonKey ? `${SEASON_LABELS[seasonKey]}周榜` : '周榜特辑');
  const autoTheme = svgRaw ? buildThemeFromSvg(svgRaw, defaultThemeLabel) : null;

  let theme = autoTheme;
  if (!theme) {
    if (festival?.fallbackTheme) theme = FALLBACK_THEMES.find((t) => t.name === festival.fallbackTheme);
    if (!theme) theme = FALLBACK_THEMES[hashSeed(seed) % FALLBACK_THEMES.length];
  }

  return { theme, layers };
}

/* ==================== 工具函数 ==================== */
const escapeXml = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const escapeHtml = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const pickFileId = (st) =>
  st.is_animated || st.is_video
    ? st.thumbnail?.file_id || st.thumb?.file_id || null
    : st.file_id || null;

function cleanTitle(title) {
  if (!title) return '';
  let s = String(title);
  s = s.replace(/https?:\/\/\S+/gi, ' ');
  s = s.replace(/\bwww\.\S+/gi, ' ');
  s = s.replace(
    /\b[a-z0-9-]+\.(?:com|net|org|io|cn|me|tv|cc|xyz|top|site|info|app|dev|link|shop|vip|club|fun|online|store|us|uk|co|jp|kr|de|fr|ru)\b(?:\/\S*)?/gi,
    ' '
  );
  s = s.replace(/@[A-Za-z0-9_]{2,}/g, ' ');
  s = s.replace(/::/g, ' ');
  s = s.replace(/[^\p{L}\p{N}\s,.\?!;:'"()\[\]{}\-_/\\|<>，。！？、；：""''（）《》【】—…·～&]/gu, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

function normalizeChatId(raw) {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  if (/^-?\d+$/.test(trimmed) || trimmed.startsWith('@')) return trimmed;
  return `@${trimmed}`;
}

function buildStickerUrl(setName) {
  return `https://t.me/addstickers/${encodeURIComponent(setName)}`;
}

// 与 TG.py 的 _search_deep_payload() 保持一致：b64_ + base64url(UTF-8)
// 不用 Buffer 的 'base64url' 别名，兼容旧版 Node（GitHub Actions runner 也可能是 18）。
function encodeStartKeyword(keyword) {
  const b64 = Buffer.from(String(keyword || ''), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `b64_${b64}`;
}

function buildFestivalSearchUrl(festivalName) {
  const name = String(festivalName || '');
  const payload = encodeStartKeyword(name);
  return FESTIVAL_SEARCH_URL_TEMPLATE
    .replace(/\{festival_payload\}/g, payload)
    .replace(/\{festival_b64\}/g, payload.slice(4))
    .replace(/\{festival\}/g, encodeURIComponent(name))
    .replace(/\{raw_festival\}/g, name);
}

/* ==================== 带自动重试的 fetch（修复 ECONNRESET） ==================== */
const RETRYABLE_NET_CODES = new Set([
  'ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'EAI_AGAIN', 'ENOTFOUND',
  'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT',
]);

async function fetchWithTimeout(url, init = {}, timeoutMs = 12000, maxRetries = 3) {
  const method = (init.method || 'GET').toUpperCase();
  const isIdempotent = method === 'GET' || method === 'HEAD';
  let lastErr;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });

      // 对幂等请求的 5xx / 429 做退避重试
      if (isIdempotent && (res.status >= 500 || res.status === 429) && attempt < maxRetries) {
        const delay = Math.min(800 * 2 ** attempt, 6000);
        console.warn(`[fetch] ${method} ${url} → HTTP ${res.status}，${delay}ms 后重试 (${attempt + 1}/${maxRetries})`);
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt >= maxRetries) break;

      const code = err.cause?.code || err.code || err.name;
      const isTimeout = err.name === 'AbortError';
      const retryable = isIdempotent && (RETRYABLE_NET_CODES.has(code) || isTimeout);
      if (!retryable) throw err;

      const delay = Math.min(800 * 2 ** attempt, 6000);
      console.warn(`[fetch] ${method} ${url} 失败 (${code})，${delay}ms 后重试 (${attempt + 1}/${maxRetries})`);
      await new Promise((r) => setTimeout(r, delay));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let idx = 0;
  async function next() {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await worker(items[current], current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, next));
  return results;
}

/* ==================== 数据获取 ==================== */
async function fetchHotSets() {
  const res = await fetchWithTimeout(`${API_BASE}/hot/sets?limit=50&offset=0`, {
    headers: { 'x-admin-token': ADMIN_TOKEN },
  });
  if (!res.ok) throw new Error(`热榜接口返回 ${res.status}`);
  const data = await res.json();
  return Array.isArray(data) ? data : data.data || data.sets || [];
}

async function downloadAsPngDataUrl(url) {
  const res = await fetchWithTimeout(url);
  if (!res.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  try {
    const png = await sharp(buf)
      .resize(THUMB * 2, THUMB * 2, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png({ compressionLevel: 8 })
      .toBuffer();
    return `data:image/png;base64,${png.toString('base64')}`;
  } catch (e) {
    console.warn(`图片转码失败: ${e.message}`);
    return null;
  }
}

async function getSetData(setName, count, fallbackCount = 0) {
  const r = await fetchWithTimeout(
    `https://api.telegram.org/bot${TG_BOT_TOKEN}/getStickerSet?name=${encodeURIComponent(setName)}`
  );
  const meta = await r.json();
  if (!meta?.ok) {
    console.warn(`[${setName}] getStickerSet 失败: ${meta?.description}`);
    return { title: cleanTitle(setName) || setName, totalCount: fallbackCount, imgs: [] };
  }
  const rawTitle = meta.result.title || '';
  const title = cleanTitle(rawTitle) || cleanTitle(setName) || setName;

  const allStickers = Array.isArray(meta.result.stickers) ? meta.result.stickers : [];
  const realCount = allStickers.length > 0 ? allStickers.length : fallbackCount;

  const stickers = allStickers.slice(0, count);
  const imgs = await runPool(stickers, CONCURRENCY, async (st) => {
    const fileId = pickFileId(st);
    if (!fileId) return null;
    try {
      const fr = await fetchWithTimeout(
        `https://api.telegram.org/bot${TG_BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`
      );
      const fj = await fr.json();
      if (!fj?.ok || !fj.result?.file_path) return null;
      return await downloadAsPngDataUrl(
        `https://api.telegram.org/file/bot${TG_BOT_TOKEN}/${fj.result.file_path}`
      );
    } catch (e) {
      console.warn(`[${setName}] 下载异常: ${e.message}`);
      return null;
    }
  });

  return { title, totalCount: realCount, imgs: imgs.filter(Boolean) };
}

/* ==================== 渲染 ==================== */
function rankStyle(rank, theme) {
  if (rank === 1) return theme.rank1;
  if (rank === 2) return theme.rank2;
  if (rank === 3) return theme.rank3;
  return theme.rankOther;
}

function renderCard(cardX, cardY, rank, title, total, imgs, theme) {
  const rs = rankStyle(rank, theme);
  const p = [];

  p.push(
    `<rect x="${cardX}" y="${cardY}" width="${CARD_W}" height="${CARD_H}" ` +
      `rx="${CARD_RADIUS}" fill="${theme.cardBg}" stroke="${theme.cardBorder}" stroke-width="1.2"/>`
  );

  const headY = cardY + CARD_PAD_Y;
  const badgeW = 34;
  const badgeH = 26;
  const badgeY = headY + Math.floor((CARD_HEAD_H - badgeH) / 2);
  const rankText = String(rank).padStart(2, '0');

  p.push(`<rect x="${cardX + CARD_PAD_X}" y="${badgeY}" width="${badgeW}" height="${badgeH}" rx="7" fill="${rs.bg}"/>`);
  p.push(
    `<text x="${cardX + CARD_PAD_X + badgeW / 2}" y="${badgeY + 18}" ` +
      `font-size="13" font-weight="700" fill="${rs.fg}" text-anchor="middle">${rankText}</text>`
  );

  const countLabel = total > 0 ? `${total}张` : '';
  const countW = countLabel ? countLabel.length * 10 + 14 : 0;
  const titleStartX = cardX + CARD_PAD_X + badgeW + 10;
  const titleMaxW = CARD_W - CARD_PAD_X * 2 - badgeW - 10 - (countW ? countW + 8 : 0);
  const maxChars = Math.max(4, Math.floor(titleMaxW / 15));
  const displayTitle = title.length > maxChars ? `${title.slice(0, maxChars - 1)}…` : title;

  p.push(
    `<text x="${titleStartX}" y="${headY + 21}" ` +
      `font-size="15" font-weight="700" fill="${theme.ink}">${escapeXml(displayTitle)}</text>`
  );

  if (countLabel) {
    const pillX = cardX + CARD_W - CARD_PAD_X - countW;
    p.push(`<rect x="${pillX}" y="${badgeY + 2}" width="${countW}" height="${badgeH - 4}" rx="6" fill="${theme.tagBg}"/>`);
    p.push(
      `<text x="${pillX + countW / 2}" y="${badgeY + 17}" ` +
        `font-size="11" font-weight="600" fill="${theme.tagFg}" text-anchor="middle">${escapeXml(countLabel)}</text>`
    );
  }

  const thumbsTotalW = PER_SET * THUMB + (PER_SET - 1) * THUMB_GAP;
  const thumbX0 = cardX + Math.floor((CARD_W - thumbsTotalW) / 2);
  const thumbAreaTop = headY + CARD_HEAD_H + HEAD_THUMB_GAP;
  const thumbY = thumbAreaTop + Math.floor((AVAIL_THUMB_H - THUMB) / 2);

  for (let i = 0; i < PER_SET; i++) {
    const tx = thumbX0 + i * (THUMB + THUMB_GAP);
    // 加 gen- 前缀，避免与外部 SVG 中的同名 id 冲突
    const clipId = `gen-clip-${rank}-${i}`;
    p.push(
      `<defs><clipPath id="${clipId}">` +
        `<rect x="${tx}" y="${thumbY}" width="${THUMB}" height="${THUMB}" rx="${THUMB_RADIUS}"/>` +
        `</clipPath></defs>`
    );
    p.push(`<rect x="${tx}" y="${thumbY}" width="${THUMB}" height="${THUMB}" rx="${THUMB_RADIUS}" fill="${theme.thumbBg}"/>`);
    if (imgs[i]) {
      p.push(
        `<image x="${tx}" y="${thumbY}" width="${THUMB}" height="${THUMB}" ` +
          `clip-path="url(#${clipId})" preserveAspectRatio="xMidYMid meet" ` +
          `href="${imgs[i]}" xlink:href="${imgs[i]}"/>`
      );
    } else {
      p.push(
        `<text x="${tx + THUMB / 2}" y="${thumbY + THUMB / 2 + 4}" ` +
          `font-size="11" fill="${theme.muted}" text-anchor="middle">无</text>`
      );
    }
  }

  return p.join('\n');
}

/* ==================== Telegram 频道推送 ==================== */
function buildChannelText(rows, chinaDate, festival) {
  const lines = [`<b>热门贴纸周榜 · ${escapeHtml(chinaDate.fullLabel)}</b>`];

  if (festival) {
    const countdownText =
      festival.daysUntil === 0
        ? `🎉 今天正是<b>${escapeHtml(festival.name)}</b>，本期已切换为节日限定涂鸦与主题！`
        : `🎉 距离<b>${escapeHtml(festival.name)}</b>（${escapeHtml(festival.targetDateLabel)}）还有 <b>${festival.daysUntil}</b> 天，提前换上节日限定涂鸦与氛围！`;
    lines.push(countdownText);
  }

  lines.push(`本期共整理 Top ${rows.length} 套热门贴纸，点击下方名称即可直达添加：`);
  lines.push('');

  for (const r of rows) {
    const num = String(r.rank).padStart(2, '0');
    const url = buildStickerUrl(r.setName);
    const label = escapeHtml(r.title || r.setName);
    const countPart = r.total > 0 ? `（${r.total}张）` : '';
    lines.push(`${num}. <a href="${escapeHtml(url)}">${label}</a>${countPart}`);
  }

  lines.push('');
  lines.push('数据按每周热度自动汇总更新，点击下方按钮可查看更多榜单或搜索相关贴纸。');
  return lines.join('\n');
}

function buildInlineKeyboard(festival) {
  const buttons = [{ text: '查看完整热榜', url: FULL_RANK_URL }];
  if (festival) {
    buttons.push({ text: `查看相关「${festival.name}」贴纸`, url: buildFestivalSearchUrl(festival.name) });
  }
  return { inline_keyboard: buttons.map((btn) => [btn]) };
}

async function publishToChannel(jpegBuf, rows, chinaDate, festival) {
  if (!TG_BOT_TOKEN || !TG_CHANNEL_USERNAME) {
    console.log('ℹ️ 未配置 TG_BOT_TOKEN 或 TG_CHANNEL_USERNAME，跳过频道推送');
    return;
  }

  const chatId = normalizeChatId(TG_CHANNEL_USERNAME);

  // 1. 单独发送 hot 图片
  const form = new FormData();
  form.append('chat_id', chatId);
  form.append('photo', new Blob([jpegBuf], { type: 'image/jpeg' }), 'hot.jpg');

  const photoRes = await fetchWithTimeout(
    `https://api.telegram.org/bot${TG_BOT_TOKEN}/sendPhoto`,
    { method: 'POST', body: form },
    20000
  );
  const photoJson = await photoRes.json();
  if (!photoRes.ok || !photoJson?.ok) {
    throw new Error(`发送图片失败: ${JSON.stringify(photoJson)}`);
  }
  console.log(`✅ 已发送榜单图片至频道 ${chatId}`);

  // 2. 发送带超链接、节日倒计时和内联按钮的文本消息
  const text = buildChannelText(rows, chinaDate, festival);
  const replyMarkup = buildInlineKeyboard(festival);

  const msgRes = await fetchWithTimeout(
    `https://api.telegram.org/bot${TG_BOT_TOKEN}/sendMessage`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: replyMarkup,
      }),
    },
    15000
  );
  const msgJson = await msgRes.json();
  if (!msgRes.ok || !msgJson?.ok) {
    throw new Error(`发送文本消息失败: ${JSON.stringify(msgJson)}`);
  }
  console.log(`✅ 已发送榜单链接与内联按钮消息至频道 ${chatId}`);
}

/* ==================== c2pa 命名空间清理（Resvg 严格校验） ==================== */
function stripC2PA(input) {
  return input
    .replace(/\s+xmlns:c2pa="[^"]*"/g, '')
    .replace(/<c2pa:([A-Za-z][\w-]*)[^>]*>[\s\S]*?<\/c2pa:\1>/g, '')
    .replace(/<c2pa:[A-Za-z][\w-]*[^>]*\/>/g, '')
    .replace(/\s+c2pa:[A-Za-z][\w-]*="[^"]*"/g, '');
}

/* ==================== 主流程 ==================== */
async function main() {
  // 环境变量校验
  if (!API_BASE) throw new Error('缺少 HOT_API_BASE 环境变量');
  if (!ADMIN_TOKEN) throw new Error('缺少 ADMIN_TOKEN 环境变量');
  if (!TG_BOT_TOKEN) throw new Error('缺少 TG_BOT_TOKEN 环境变量');

  const chinaDate = getChinaDateInfo(new Date());
  const festival = findUpcomingFestival(chinaDate, LOOKAHEAD_DAYS);

  if (festival) {
    console.log(`🎊 检测到未来一周内节日: ${festival.name}（${festival.targetDateLabel}，距今 ${festival.daysUntil} 天）`);
  } else {
    console.log('📅 未来 7 天内无特定节日，使用日常周榜涂鸦模板');
  }

  const { theme, layers } = await resolveDoodleAndTheme(chinaDate, festival);

  const sets = await fetchHotSets();
  const top = sets.slice(0, MAX_SETS);

  const rows = await runPool(top, 4, async (s, i) => {
    const fallbackCount = Number(s.total_count) || 0;
    const data = await getSetData(s.set_name, PER_SET, fallbackCount);
    console.log(
      `[${i + 1}/${top.length}] ${s.set_name} → "${data.title}" (${data.totalCount}张真实 / ${data.imgs.length}张预览)`
    );
    return { rank: i + 1, setName: s.set_name, title: data.title, total: data.totalCount, imgs: data.imgs };
  });

  const p = [];
  p.push(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
      `width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" ` +
      `font-family="${FONT_FAMILY}">`
  );
  p.push(
    `<defs><linearGradient id="bg" x1="0" y1="0" x2="0.8" y2="1">` +
      `<stop offset="0%" stop-color="${theme.bgStart}"/>` +
      `<stop offset="100%" stop-color="${theme.bgEnd}"/>` +
      `</linearGradient></defs>`
  );
  p.push(`<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#bg)"/>`);

  if (layers.backdrop) p.push(layers.backdrop);

  const barY = PAD + 14;
  p.push(`<rect x="${PAD}" y="${barY}" width="6" height="32" rx="3" fill="${theme.accent}"/>`);
  p.push(
    `<text x="${PAD + 16}" y="${barY + 25}" font-size="30" font-weight="800" fill="${theme.ink}">热门贴纸榜</text>`
  );

  const subText = festival
    ? `${festival.name}${festival.daysUntil === 0 ? ' · 今日特辑' : ` · 还有${festival.daysUntil}天`}`
    : `Top ${rows.length} · ${theme.name}`;
  p.push(
    `<text x="${PAD + 176}" y="${barY + 24}" font-size="15" font-weight="600" ` +
      `fill="${festival ? theme.accent : theme.muted}">${escapeXml(subText)}</text>`
  );
  p.push(
    `<text x="${WIDTH - PAD}" y="${barY + 24}" font-size="16" font-weight="600" ` +
      `fill="${theme.ink}" text-anchor="end">${escapeXml(chinaDate.fullLabel)}</text>`
  );
  p.push(
    `<line x1="${PAD}" y1="${PAD + HEADER_H}" x2="${WIDTH - PAD}" y2="${PAD + HEADER_H}" ` +
      `stroke="${theme.rule}" stroke-width="1.5"/>`
  );

  for (let i = 0; i < rows.length; i++) {
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    const cardX = PAD + col * (CARD_W + COL_GAP);
    const cardY = PAD + HEADER_H + HEADER_GAP + row * (CARD_H + ROW_GAP);
    const r = rows[i];
    p.push(renderCard(cardX, cardY, r.rank, r.title, r.total, r.imgs, theme));
  }

  if (layers.overlay) p.push(layers.overlay);
  p.push('</svg>');

  const svg = p.join('\n');
  const safeSvg = stripC2PA(svg);
  if (safeSvg !== svg) {
    console.log('🧹 已从 SVG 中清理 c2pa 命名空间元数据');
  }

  const resvg = new Resvg(safeSvg, {
    fitTo: { mode: 'width', value: WIDTH },
    background: theme.bgStart,
    font: {
      loadSystemFonts: true,
      fontFiles: process.env.FONT_PATH ? [process.env.FONT_PATH] : [],
      defaultFontFamily: 'Noto Sans CJK SC',
    },
  });
  const pngBuf = resvg.render().asPng();

  const jpegBuf = await sharp(pngBuf)
    .jpeg({ quality: JPEG_QUALITY, progressive: true, mozjpeg: true })
    .toBuffer();

  const outDir = path.resolve('public');
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(path.join(outDir, 'hot.jpg'), jpegBuf);

  console.log(
    `✅ 已生成 public/hot.jpg | 主题: ${theme.name} | 日期: ${chinaDate.fullLabel} | ` +
      `${WIDTH}x${HEIGHT} | ${(jpegBuf.length / 1024).toFixed(1)} KB`
  );

  await publishToChannel(jpegBuf, rows, chinaDate, festival);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
