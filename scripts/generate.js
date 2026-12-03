import fs from 'node:fs/promises';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';

const API_BASE = process.env.HOT_API_BASE;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN;
const TG_BOT_TOKEN = process.env.TG_BOT_TOKEN;
const MAX_SETS = 13;
const PER_SET = 9;
const JPEG_QUALITY = 82;

/* ---------------- 布局 ---------------- */
const PAD = 24, HEADER_H = 72, HEADER_GAP = 20, ROW_H = 100, ROW_GAP = 16;
const RANK_W = 100, INFO_W = 300, THUMB = 88, THUMB_GAP = 6;
const WIDTH = PAD * 2 + RANK_W + INFO_W + PER_SET * THUMB + (PER_SET - 1) * THUMB_GAP + 24;
const FONT_FAMILY = "'Noto Sans CJK SC','Noto Sans SC','PingFang SC','Microsoft YaHei',sans-serif";

/* ---------------- 工具 ---------------- */
const escapeXml = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const pickFileId = (st) =>
  (st.is_animated || st.is_video)
    ? (st.thumbnail?.file_id || st.thumb?.file_id || null)
    : (st.file_id || null);

/**
 * 标题过滤：
 *  1) 去 http(s) 网址、www.xxx、裸域名
 *  2) 去 @xxx 用户名
 *  3) 去 :: 符号
 *  4) 只保留字母/数字/空白/常用中英文标点，其他（emoji、异体符号）一律去掉
 */
function cleanTitle(title) {
  if (!title) return '';
  let s = String(title);

  // 网址
  s = s.replace(/https?:\/\/\S+/gi, ' ');
  s = s.replace(/\bwww\.\S+/gi, ' ');
  s = s.replace(
    /\b[a-z0-9-]+\.(?:com|net|org|io|cn|me|tv|cc|xyz|top|site|info|app|dev|link|shop|vip|club|fun|online|store|us|uk|co|jp|kr|de|fr|ru)\b(?:\/\S*)?/gi,
    ' '
  );

  // @用户名
  s = s.replace(/@[A-Za-z0-9_]{2,}/g, ' ');

  // :: 符号
  s = s.replace(/::/g, ' ');

  // 只保留：任何语言的字母/数字/空白 + 常用中英文标点
  s = s.replace(
    /[^\p{L}\p{N}\s,.\?!;:'"()\[\]{}\-_/\\|<>，。！？、；：""''（）《》【】—…·～&]/gu,
    ' '
  );

  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

/* ---------------- 数据获取 ---------------- */
async function fetchHotSets() {
  const res = await fetch(`${API_BASE}/hot/sets?limit=50&offset=0`, {
    headers: { 'x-admin-token': ADMIN_TOKEN },
  });
  if (!res.ok) throw new Error(`热榜接口返回 ${res.status}`);
  const data = await res.json();
  return Array.isArray(data) ? data : data.data || data.sets || [];
}

/**
 * 下载一张贴纸并转成小尺寸 PNG（base64），保证 resvg 100% 能解码。
 * 原始 webp 直接内嵌到 SVG 有时在 resvg 上不显示，先统一转 PNG。
 */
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

/* ---------------- SVG 渲染 ---------------- */
function rankColor(rank) {
  if (rank === 1) return { bg: '#fbbf24', fg: '#0b1220' };
  if (rank === 2) return { bg: '#cbd5e1', fg: '#0b1220' };
  if (rank === 3) return { bg: '#fb923c', fg: '#0b1220' };
  return { bg: '#1e293b', fg: '#94a3b8' };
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

  const height = PAD * 2 + HEADER_H + HEADER_GAP + rows.length * ROW_H + (rows.length - 1) * ROW_GAP;
  const today = new Date().toISOString().slice(0, 10);

  const p = [];
  p.push(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" ` +
    `font-family="${FONT_FAMILY}">`
  );
  p.push(`<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0%" stop-color="#0b1220"/><stop offset="100%" stop-color="#111a2b"/>` +
    `</linearGradient></defs>`);
  p.push(`<rect width="${WIDTH}" height="${height}" fill="url(#bg)"/>`);

  // 标题栏（英文主标题 + 中文副标题）
  p.push(`<text x="${PAD}" y="${PAD + 44}" font-size="42" font-weight="700" fill="#fff">Sticker Hot Ranking</text>`);
  p.push(`<text x="${PAD + 430}" y="${PAD + 44}" font-size="20" fill="#94a3b8">贴纸热榜 · Top ${rows.length}</text>`);
  p.push(`<text x="${WIDTH - PAD}" y="${PAD + 44}" font-size="18" fill="#64748b" text-anchor="end">${today}</text>`);
  p.push(`<line x1="${PAD}" y1="${PAD + HEADER_H}" x2="${WIDTH - PAD}" y2="${PAD + HEADER_H}" stroke="rgba(148,163,184,0.18)" stroke-width="1"/>`);

  let y = PAD + HEADER_H + HEADER_GAP;
  for (const r of rows) {
    const c = rankColor(r.rank);
    const rowY = y + ROW_H / 2;
    const cx = PAD + 29;

    // 排名徽章
    p.push(`<circle cx="${cx}" cy="${rowY}" r="29" fill="${c.bg}"/>`);
    p.push(`<text x="${cx}" y="${rowY + 9}" font-size="26" font-weight="700" fill="${c.fg}" text-anchor="middle">${r.rank}</text>`);

    // 标题 + 张数（中文）
    const nameX = PAD + RANK_W + 12;
    const title = r.title.length > 22 ? r.title.slice(0, 21) + '…' : r.title;
    p.push(`<text x="${nameX}" y="${rowY - 8}" font-size="17" font-weight="700" fill="#e2e8f0">${escapeXml(title)}</text>`);
    p.push(`<text x="${nameX}" y="${rowY + 16}" font-size="14" fill="#94a3b8">共 ${r.total} 张</text>`);

    // 缩略图
    const thumbX0 = PAD + RANK_W + INFO_W;
    for (let ti = 0; ti < r.imgs.length; ti++) {
      const tx = thumbX0 + ti * (THUMB + THUMB_GAP);
      const ty = rowY - THUMB / 2;
      p.push(`<rect x="${tx}" y="${ty}" width="${THUMB}" height="${THUMB}" rx="14" fill="#131d2f"/>`);
      p.push(`<image x="${tx}" y="${ty}" width="${THUMB}" height="${THUMB}" preserveAspectRatio="xMidYMid meet" href="${r.imgs[ti]}" xlink:href="${r.imgs[ti]}"/>`);
    }
    if (r.imgs.length === 0) {
      p.push(`<text x="${thumbX0}" y="${rowY + 6}" font-size="16" fill="#475569">暂无预览</text>`);
    }

    y += ROW_H + ROW_GAP;
  }
  p.push('</svg>');

  const svg = p.join('\n');

  // SVG → PNG → JPEG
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
    `✅ 已生成 public/hot.jpg | 尺寸 ${WIDTH}x${height} | 体积 ${(jpegBuf.length / 1024).toFixed(1)} KB`
  );
}

main().catch((e) => { console.error(e); process.exit(1); });
