import fs from 'node:fs/promises';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';

const API_BASE = process.env.HOT_API_BASE;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN;
const TG_BOT_TOKEN = process.env.TG_BOT_TOKEN;
const MAX_SETS = 10;
const PER_SET = 5;
const JPEG_QUALITY = 82;

/* ==================== 布局（3:4 竖屏 1080x1440） ==================== */
const WIDTH = 1080;
const HEIGHT = 1440;
const PAD = 20;                 // 画布外边距
const HEADER_H = 60;            // 标题栏高度
const HEADER_GAP = 12;          // 标题栏与卡片间距
const COL_GAP = 14;             // 卡片横向间距
const ROW_GAP = 14;             // 卡片纵向间距
const COLS = 2;                 // 每行卡片数
const ROWS = 5;                 // 卡片行数
const CARD_PAD = 14;            // 卡片内部边距
const THUMB_GAP = 6;            // 缩略图间距
const CARD_RADIUS = 16;         // 卡片圆角
const THUMB_RADIUS = 12;        // 缩略图圆角

const CARD_W = Math.floor((WIDTH - PAD * 2 - COL_GAP * (COLS - 1)) / COLS);
const CARD_H = Math.floor((HEIGHT - PAD * 2 - HEADER_H - HEADER_GAP - ROW_GAP * (ROWS - 1)) / ROWS);
const THUMB = Math.floor((CARD_W - CARD_PAD * 2 - THUMB_GAP * (PER_SET - 1)) / PER_SET);
// 标题区高度约 52，剩余空间居中缩略图
const THUMB_Y_OFFSET = CARD_PAD + 52 + Math.floor((CARD_H - CARD_PAD * 2 - 52 - THUMB) / 2);

const FONT_FAMILY = "'Noto Sans CJK SC','Noto Sans SC','PingFang SC','Microsoft YaHei',sans-serif";

/* ==================== 工具 ==================== */
const escapeXml = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const pickFileId = (st) =>
  (st.is_animated || st.is_video)
    ? (st.thumbnail?.file_id || st.thumb?.file_id || null)
    : (st.file_id || null);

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

/* ==================== 数据获取 ==================== */
async function fetchHotSets() {
  const res = await fetch(`${API_BASE}/hot/sets?limit=50&offset=0`, {
    headers: { 'x-admin-token': ADMIN_TOKEN },
  });
  if (!res.ok) throw new Error(`热榜接口返回 ${res.status}`);
  const data = await res.json();
  return Array.isArray(data) ? data : data.data || data.sets || [];
}

async function downloadAsPngDataUrl(url) {
  const res = await fetch(url);
  if (!res.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  try {
    const png = await sharp(buf)
      .resize(THUMB * 2, THUMB * 2, { fit: 'inside', withoutEnlargement: true })
      .png({ compressionLevel: 9 })
      .toBuffer();
    return `data:image/png;base64,${png.toString('base64')}`;
  } catch (e) {
    console.warn(`图片转码失败: ${e.message}`);
    return null;
  }
}

async function getSetData(setName, count) {
  const r = await fetch(
    `https://api.telegram.org/bot${TG_BOT_TOKEN}/getStickerSet?name=${encodeURIComponent(setName)}`
  );
  const meta = await r.json();
  if (!meta?.ok) {
    console.warn(`[${setName}] getStickerSet 失败: ${meta?.description}`);
    return { title: cleanTitle(setName) || setName, imgs: [] };
  }
  const rawTitle = meta.result.title || '';
  const title = cleanTitle(rawTitle) || cleanTitle(setName) || setName;
  console.log(`[${setName}] 标题 → "${title}"（原始: "${rawTitle}"）`);

  const stickers = (meta.result.stickers || []).slice(0, count);
  const imgs = [];
  for (const st of stickers) {
    const fileId = pickFileId(st);
    if (!fileId) { imgs.push(null); continue; }
    try {
      const fr = await fetch(
        `https://api.telegram.org/bot${TG_BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`
      );
      const fj = await fr.json();
      if (!fj?.ok) { imgs.push(null); continue; }
      const dataUrl = await downloadAsPngDataUrl(
        `https://api.telegram.org/file/bot${TG_BOT_TOKEN}/${fj.result.file_path}`
      );
      imgs.push(dataUrl);
    } catch (e) {
      console.warn(`[${setName}] 下载异常: ${e.message}`);
      imgs.push(null);
    }
  }
  return { title, imgs: imgs.filter(Boolean) };
}

/* ==================== 渲染 ==================== */
function rankColor(rank) {
  if (rank === 1) return { bg: '#fbbf24', fg: '#0b1220' };
  if (rank === 2) return { bg: '#cbd5e1', fg: '#0b1220' };
  if (rank === 3) return { bg: '#fb923c', fg: '#0b1220' };
  return { bg: '#1e293b', fg: '#94a3b8' };
}

function renderCard(cardX, cardY, rank, title, total, imgs) {
  const c = rankColor(rank);
  const p = [];

  // 卡片背景
  p.push(
    `<rect x="${cardX}" y="${cardY}" width="${CARD_W}" height="${CARD_H}" ` +
    `rx="${CARD_RADIUS}" fill="#131d2f" stroke="rgba(148,163,184,0.12)" stroke-width="1"/>`
  );

  // 排名徽章
  const cx = cardX + CARD_PAD + 18;
  const cy = cardY + CARD_PAD + 18;
  p.push(`<circle cx="${cx}" cy="${cy}" r="18" fill="${c.bg}"/>`);
  p.push(`<text x="${cx}" y="${cy + 6}" font-size="18" font-weight="700" fill="${c.fg}" text-anchor="middle">${rank}</text>`);

  // 标题 + 张数
  const titleX = cardX + CARD_PAD + 46;
  const titleY = cardY + CARD_PAD + 22;
  const displayTitle = title.length > 13 ? title.slice(0, 12) + '…' : title;
  p.push(`<text x="${titleX}" y="${titleY}" font-size="15" font-weight="700" fill="#e2e8f0">${escapeXml(displayTitle)}</text>`);
  p.push(`<text x="${titleX}" y="${titleY + 18}" font-size="11" fill="#94a3b8">共 ${total} 张</text>`);

  // 缩略图（水平居中）
  const thumbsW = PER_SET * THUMB + (PER_SET - 1) * THUMB_GAP;
  const thumbX0 = cardX + Math.floor((CARD_W - thumbsW) / 2);
  const thumbY = cardY + THUMB_Y_OFFSET;
  for (let i = 0; i < imgs.length; i++) {
    const tx = thumbX0 + i * (THUMB + THUMB_GAP);
    p.push(`<rect x="${tx}" y="${thumbY}" width="${THUMB}" height="${THUMB}" rx="${THUMB_RADIUS}" fill="#0b1220"/>`);
    p.push(`<image x="${tx}" y="${thumbY}" width="${THUMB}" height="${THUMB}" preserveAspectRatio="xMidYMid meet" href="${imgs[i]}" xlink:href="${imgs[i]}"/>`);
  }
  if (imgs.length === 0) {
    p.push(`<text x="${cardX + CARD_W / 2}" y="${thumbY + THUMB / 2 + 4}" font-size="13" fill="#475569" text-anchor="middle">暂无预览</text>`);
  }

  return p.join('\n');
}

async function main() {
  const sets = await fetchHotSets();
  const top = sets.slice(0, MAX_SETS);

  const rows = [];
  for (let i = 0; i < top.length; i++) {
    const s = top[i];
    const data = await getSetData(s.set_name, PER_SET);
    rows.push({
      rank: i + 1,
      title: data.title,
      total: Number(s.total_count) || 0,
      imgs: data.imgs,
    });
  }

  const today = new Date().toISOString().slice(0, 10);

  const p = [];
  p.push(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" ` +
    `font-family="${FONT_FAMILY}">`
  );
  p.push(`<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0%" stop-color="#0b1220"/><stop offset="100%" stop-color="#111a2b"/>` +
    `</linearGradient></defs>`);
  p.push(`<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#bg)"/>`);

  // 标题栏
  p.push(`<text x="${PAD}" y="${PAD + 36}" font-size="32" font-weight="700" fill="#fff">Sticker Hot Ranking</text>`);
  p.push(`<text x="${PAD + 400}" y="${PAD + 36}" font-size="16" fill="#94a3b8">贴纸热榜 · Top ${rows.length}</text>`);
  p.push(`<text x="${WIDTH - PAD}" y="${PAD + 36}" font-size="14" fill="#64748b" text-anchor="end">${today}</text>`);
  p.push(`<line x1="${PAD}" y1="${PAD + HEADER_H}" x2="${WIDTH - PAD}" y2="${PAD + HEADER_H}" stroke="rgba(148,163,184,0.18)" stroke-width="1"/>`);

  // 卡片网格
  for (let i = 0; i < rows.length; i++) {
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    const cardX = PAD + col * (CARD_W + COL_GAP);
    const cardY = PAD + HEADER_H + HEADER_GAP + row * (CARD_H + ROW_GAP);
    const r = rows[i];
    p.push(renderCard(cardX, cardY, r.rank, r.title, r.total, r.imgs));
  }

  p.push('</svg>');

  const svg = p.join('\n');
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: WIDTH },
    background: '#0b1220',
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
    `✅ 已生成 public/hot.jpg | ${WIDTH}x${HEIGHT} (3:4) | ${(jpegBuf.length / 1024).toFixed(1)} KB | ` +
    `卡片 ${CARD_W}x${CARD_H} | 缩略图 ${THUMB}px`
  );
}

main().catch((e) => { console.error(e); process.exit(1); });
