import fs from 'node:fs/promises';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';

const API_BASE = process.env.HOT_API_BASE;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN;
const TG_BOT_TOKEN = process.env.TG_BOT_TOKEN;
const TG_CHANNEL_USERNAME = process.env.TG_CHANNEL_USERNAME;
const MAX_SETS = 10;
const PER_SET = 5;
const JPEG_QUALITY = 84;
const CONCURRENCY = 6;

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

/* ==================== 主题库（每次运行按日期/种子切换，避免千篇一律） ==================== */
const THEMES = [
  {
    name: '宣纸暖岩',
    bgStart: '#f5f1e8',
    bgEnd: '#ebe4d5',
    ink: '#1c1917',
    muted: '#6b635b',
    rule: 'rgba(28, 25, 23, 0.12)',
    cardBg: '#fcfaf5',
    cardBorder: 'rgba(28, 25, 23, 0.11)',
    thumbBg: '#efe9dc',
    tagBg: 'rgba(28, 25, 23, 0.06)',
    tagFg: '#575049',
    accent: '#b45309',
    rank1: { bg: '#b45309', fg: '#fffbeb' },
    rank2: { bg: '#44403c', fg: '#fafaf9' },
    rank3: { bg: '#0f766e', fg: '#f0fdfa' },
    rankOther: { bg: 'rgba(28, 25, 23, 0.08)', fg: '#44403c' },
  },
  {
    name: '青瓷薄雾',
    bgStart: '#eef4f2',
    bgEnd: '#dfeae6',
    ink: '#132a28',
    muted: '#526d69',
    rule: 'rgba(19, 42, 40, 0.12)',
    cardBg: '#f9fcfb',
    cardBorder: 'rgba(19, 42, 40, 0.10)',
    thumbBg: '#e4efeb',
    tagBg: 'rgba(15, 118, 110, 0.09)',
    tagFg: '#115e59',
    accent: '#0f766e',
    rank1: { bg: '#0f766e', fg: '#ffffff' },
    rank2: { bg: '#2563eb', fg: '#ffffff' },
    rank3: { bg: '#c2410c', fg: '#ffffff' },
    rankOther: { bg: 'rgba(19, 42, 40, 0.07)', fg: '#294643' },
  },
  {
    name: '暮色栗棕',
    bgStart: '#181412',
    bgEnd: '#241c18',
    ink: '#f5efe8',
    muted: '#a89b8e',
    rule: 'rgba(245, 239, 232, 0.12)',
    cardBg: '#211a16',
    cardBorder: 'rgba(245, 239, 232, 0.10)',
    thumbBg: '#16110e',
    tagBg: 'rgba(251, 191, 36, 0.12)',
    tagFg: '#fcd34d',
    accent: '#f59e0b',
    rank1: { bg: '#f59e0b', fg: '#181412' },
    rank2: { bg: '#e7e5e4', fg: '#181412' },
    rank3: { bg: '#fb7185', fg: '#181412' },
    rankOther: { bg: 'rgba(245, 239, 232, 0.08)', fg: '#d6cbc0' },
  },
  {
    name: '苔绿陶土',
    bgStart: '#f2f3ec',
    bgEnd: '#e3e6d8',
    ink: '#1b2217',
    muted: '#5c6655',
    rule: 'rgba(27, 34, 23, 0.12)',
    cardBg: '#fafbf7',
    cardBorder: 'rgba(27, 34, 23, 0.10)',
    thumbBg: '#e7eadc',
    tagBg: 'rgba(77, 124, 15, 0.10)',
    tagFg: '#3f6212',
    accent: '#4d7c0f',
    rank1: { bg: '#4d7c0f', fg: '#ffffff' },
    rank2: { bg: '#be123c', fg: '#ffffff' },
    rank3: { bg: '#1d4ed8', fg: '#ffffff' },
    rankOther: { bg: 'rgba(27, 34, 23, 0.07)', fg: '#333d2d' },
  },
  {
    name: '靛蓝夜航',
    bgStart: '#0f172a',
    bgEnd: '#172554',
    ink: '#f1f5f9',
    muted: '#94a3b8',
    rule: 'rgba(241, 245, 249, 0.12)',
    cardBg: '#162038',
    cardBorder: 'rgba(148, 163, 184, 0.14)',
    thumbBg: '#0c1324',
    tagBg: 'rgba(56, 189, 248, 0.14)',
    tagFg: '#7dd3fc',
    accent: '#38bdf8',
    rank1: { bg: '#38bdf8', fg: '#082f49' },
    rank2: { bg: '#a78bfa', fg: '#1e1b4b' },
    rank3: { bg: '#34d399', fg: '#022c22' },
    rankOther: { bg: 'rgba(241, 245, 249, 0.08)', fg: '#cbd5e1' },
  },
  {
    name: '桃灰纸感',
    bgStart: '#f7efec',
    bgEnd: '#eadfd9',
    ink: '#241918',
    muted: '#735f5c',
    rule: 'rgba(36, 25, 24, 0.12)',
    cardBg: '#fdf9f7',
    cardBorder: 'rgba(36, 25, 24, 0.10)',
    thumbBg: '#efe4de',
    tagBg: 'rgba(190, 24, 93, 0.09)',
    tagFg: '#9d174d',
    accent: '#be185d',
    rank1: { bg: '#be185d', fg: '#ffffff' },
    rank2: { bg: '#4338ca', fg: '#ffffff' },
    rank3: { bg: '#047857', fg: '#ffffff' },
    rankOther: { bg: 'rgba(36, 25, 24, 0.07)', fg: '#3d2c2a' },
  },
];

function pickTheme(seedStr) {
  if (process.env.THEME_NAME) {
    const found = THEMES.find((t) => t.name === process.env.THEME_NAME);
    if (found) return found;
  }
  let hash = 2166136261;
  const input = `${seedStr}#${process.env.GITHUB_RUN_ID || ''}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return THEMES[(hash >>> 0) % THEMES.length];
}

/* ==================== 中国时间与日期格式化 ==================== */
function getChinaDateInfo(date = new Date()) {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
  }).formatToParts(date);

  const map = Object.fromEntries(parts.filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
  const dateText = `${map.year}年${map.month}月${map.day}日`;
  const weekdayText = map.weekday?.startsWith('周') ? map.weekday : `周${map.weekday || ''}`;
  const seedKey = `${map.year}-${map.month}-${map.day}`;
  return {
    fullLabel: `${dateText} · ${weekdayText}`,
    seedKey,
  };
}

/* ==================== 工具函数 ==================== */
const escapeXml = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const escapeHtml = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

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
  s = s.replace(
    /[^\p{L}\p{N}\s,.\?!;:'"()\[\]{}\-_/\\|<>，。！？、；：""''（）《》【】—…·～&]/gu,
    ' '
  );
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

async function fetchWithTimeout(url, init = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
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

  p.push(
    `<rect x="${cardX + CARD_PAD_X}" y="${badgeY}" width="${badgeW}" height="${badgeH}" ` +
      `rx="7" fill="${rs.bg}"/>`
  );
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
    p.push(
      `<rect x="${pillX}" y="${badgeY + 2}" width="${countW}" height="${badgeH - 4}" ` +
        `rx="6" fill="${theme.tagBg}"/>`
    );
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
    const clipId = `clip-${rank}-${i}`;
    p.push(
      `<defs><clipPath id="${clipId}">` +
        `<rect x="${tx}" y="${thumbY}" width="${THUMB}" height="${THUMB}" rx="${THUMB_RADIUS}"/>` +
        `</clipPath></defs>`
    );
    p.push(
      `<rect x="${tx}" y="${thumbY}" width="${THUMB}" height="${THUMB}" ` +
        `rx="${THUMB_RADIUS}" fill="${theme.thumbBg}"/>`
    );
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
function buildChannelText(rows, chinaDate, themeName) {
  const lines = [
    `<b>热门贴纸榜 · ${escapeHtml(chinaDate.fullLabel)}</b>`,
    `本期共收录 Top ${rows.length} 套热门贴纸，点击下方名称即可直达添加：`,
    '',
  ];

  for (const r of rows) {
    const num = String(r.rank).padStart(2, '0');
    const url = buildStickerUrl(r.setName);
    const label = escapeHtml(r.title || r.setName);
    const countPart = r.total > 0 ? `（${r.total}张）` : '';
    lines.push(`${num}. <a href="${escapeHtml(url)}">${label}</a>${countPart}`);
  }

  lines.push('');
  lines.push(`榜单由自动化脚本定时更新 · 今日视觉风格：${escapeHtml(themeName)}`);
  return lines.join('\n');
}

async function publishToChannel(jpegBuf, rows, chinaDate, themeName) {
  if (!TG_BOT_TOKEN || !TG_CHANNEL_USERNAME) {
    console.log('ℹ️ 未配置 TG_BOT_TOKEN 或 TG_CHANNEL_USERNAME，跳过频道推送');
    return;
  }

  const chatId = normalizeChatId(TG_CHANNEL_USERNAME);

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

  const text = buildChannelText(rows, chinaDate, themeName);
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
      }),
    },
    15000
  );
  const msgJson = await msgRes.json();
  if (!msgRes.ok || !msgJson?.ok) {
    throw new Error(`发送文本消息失败: ${JSON.stringify(msgJson)}`);
  }
  console.log(`✅ 已发送榜单链接说明消息至频道 ${chatId}`);
}

/* ==================== 主流程 ==================== */
async function main() {
  const chinaDate = getChinaDateInfo(new Date());
  const theme = pickTheme(chinaDate.seedKey);

  const sets = await fetchHotSets();
  const top = sets.slice(0, MAX_SETS);

  const rows = await runPool(top, 4, async (s, i) => {
    const fallbackCount = Number(s.total_count) || 0;
    const data = await getSetData(s.set_name, PER_SET, fallbackCount);
    console.log(
      `[${i + 1}/${top.length}] ${s.set_name} → "${data.title}" (${data.totalCount}张真实 / ${data.imgs.length}张预览)`
    );
    return {
      rank: i + 1,
      setName: s.set_name,
      title: data.title,
      total: data.totalCount,
      imgs: data.imgs,
    };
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

  const barY = PAD + 14;
  p.push(`<rect x="${PAD}" y="${barY}" width="6" height="32" rx="3" fill="${theme.accent}"/>`);
  p.push(
    `<text x="${PAD + 16}" y="${barY + 25}" font-size="30" font-weight="800" fill="${theme.ink}">` +
      `热门贴纸榜` +
      `</text>`
  );
  p.push(
    `<text x="${PAD + 176}" y="${barY + 24}" font-size="15" font-weight="500" fill="${theme.muted}">` +
      `前 ${rows.length} 套 · ${theme.name}` +
      `</text>`
  );
  p.push(
    `<text x="${WIDTH - PAD}" y="${barY + 24}" font-size="16" font-weight="600" fill="${theme.ink}" text-anchor="end">` +
      `${escapeXml(chinaDate.fullLabel)}` +
      `</text>`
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

  p.push('</svg>');

  const svg = p.join('\n');
  const resvg = new Resvg(svg, {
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

  await publishToChannel(jpegBuf, rows, chinaDate, theme.name);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
