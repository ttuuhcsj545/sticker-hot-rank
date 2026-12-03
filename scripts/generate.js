// scripts/generate.js
import fs from 'node:fs/promises';
import path from 'node:path';

const API_BASE = process.env.HOT_API_BASE || 'http://your-domain.com:8088';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN;
const TG_BOT_TOKEN = process.env.TG_BOT_TOKEN;
const MAX_SETS = 6;
const PER_SET = 10;

// ---------- 布局常量 ----------
const PAD = 24, HEADER_H = 72, HEADER_GAP = 20, ROW_H = 100, ROW_GAP = 16;
const RANK_W = 100, INFO_W = 260, THUMB = 88, THUMB_GAP = 6;
const WIDTH = PAD * 2 + RANK_W + INFO_W + PER_SET * THUMB + (PER_SET - 1) * THUMB_GAP + 24;

// ---------- 工具 ----------
const escapeXml = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const bytesToBase64 = (buf) => Buffer.from(buf).toString('base64');

function pickFileId(st) {
  if (st.is_animated || st.is_video) {
    return st.thumbnail?.file_id || st.thumb?.file_id || null;
  }
  return st.file_id || null;
}

// ---------- 数据获取 ----------
async function fetchHotSets() {
  const res = await fetch(`${API_BASE}/hot/sets?limit=50&offset=0`, {
    headers: { 'x-admin-token': ADMIN_TOKEN },
  });
  if (!res.ok) throw new Error(`热榜接口返回 ${res.status}`);
  const data = await res.json();
  return Array.isArray(data) ? data : data.data || data.sets || [];
}

async function getSetImages(setName, count) {
  const r = await fetch(
    `https://api.telegram.org/bot${TG_BOT_TOKEN}/getStickerSet?name=${encodeURIComponent(setName)}`
  );
  const meta = await r.json();
  if (!meta.ok) {
    console.warn(`[${setName}] getStickerSet 失败: ${meta.description}`);
    return [];
  }
  const stickers = (meta.result.stickers || []).slice(0, count);
  console.log(`[${setName}] 拿到 ${stickers.length} 张贴纸`);

  const urls = [];
  for (const st of stickers) {
    const fileId = pickFileId(st);
    if (!fileId) { urls.push(null); continue; }
    try {
      const fr = await fetch(
        `https://api.telegram.org/bot${TG_BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`
      );
      const fj = await fr.json();
      if (!fj.ok) { urls.push(null); continue; }

      const bin = await fetch(
        `https://api.telegram.org/file/bot${TG_BOT_TOKEN}/${fj.result.file_path}`
      );
      if (!bin.ok) { urls.push(null); continue; }

      const buf = new Uint8Array(await bin.arrayBuffer());
      const path_ = fj.result.file_path || '';
      let mime = 'image/webp';
      if (/\.png$/i.test(path_)) mime = 'image/png';
      else if (/\.jpe?g$/i.test(path_)) mime = 'image/jpeg';
      else if (/\.gif$/i.test(path_)) mime = 'image/gif';
      urls.push(`data:${mime};base64,${bytesToBase64(buf)}`);
    } catch (e) {
      console.warn(`[${setName}] 下载失败: ${e.message}`);
      urls.push(null);
    }
  }
  return urls.filter(Boolean);
}

// ---------- SVG 渲染 ----------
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
    const imgs = await getSetImages(s.set_name, PER_SET);
    rows.push({
      rank: i + 1,
      name: String(s.set_name || ''),
      total: Number(s.total_count) || 0,
      imgs,
    });
  }

  const height = PAD * 2 + HEADER_H + HEADER_GAP + rows.length * ROW_H + (rows.length - 1) * ROW_GAP;
  const width = WIDTH;
  const today = new Date().toISOString().slice(0, 10);

  const p = [];
  p.push(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ` +
    `font-family="'Inter','PingFang SC','Hiragino Sans GB','Microsoft YaHei',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">`
  );
  p.push(`<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0%" stop-color="#0b1220"/><stop offset="100%" stop-color="#111a2b"/>` +
    `</linearGradient></defs>`);
  p.push(`<rect width="${width}" height="${height}" fill="url(#bg)"/>`);

  // 标题
  p.push(`<text x="${PAD}" y="${PAD + 44}" font-size="42" font-weight="700" fill="#fff">Sticker Hot Ranking</text>`);
  p.push(`<text x="${PAD + 420}" y="${PAD + 44}" font-size="20" fill="#64748b">Top ${rows.length}</text>`);
  p.push(`<text x="${width - PAD}" y="${PAD + 44}" font-size="18" fill="#64748b" text-anchor="end">${today}</text>`);
  p.push(`<line x1="${PAD}" y1="${PAD + HEADER_H}" x2="${width - PAD}" y2="${PAD + HEADER_H}" stroke="rgba(148,163,184,0.18)" stroke-width="1"/>`);

  // 行
  let y = PAD + HEADER_H + HEADER_GAP;
  for (const r of rows) {
    const c = rankColor(r.rank);
    const rowY = y + ROW_H / 2;
    const cx = PAD + 29;

    p.push(`<circle cx="${cx}" cy="${rowY}" r="29" fill="${c.bg}"/>`);
    p.push(`<text x="${cx}" y="${rowY + 9}" font-size="26" font-weight="700" fill="${c.fg}" text-anchor="middle">${r.rank}</text>`);

    const nameX = PAD + RANK_W + 12;
    const name = r.name.length > 26 ? r.name.slice(0, 25) + '…' : r.name;
    p.push(`<text x="${nameX}" y="${rowY - 8}" font-size="17" font-weight="700" fill="#e2e8f0">${escapeXml(name)}</text>`);
    p.push(`<text x="${nameX}" y="${rowY + 16}" font-size="14" fill="#94a3b8">${r.total} stickers</text>`);

    const thumbX0 = PAD + RANK_W + INFO_W;
    for (let ti = 0; ti < r.imgs.length; ti++) {
      const tx = thumbX0 + ti * (THUMB + THUMB_GAP);
      const ty = rowY - THUMB / 2;
      p.push(`<rect x="${tx}" y="${ty}" width="${THUMB}" height="${THUMB}" rx="14" fill="#131d2f"/>`);
      p.push(`<image x="${tx}" y="${ty}" width="${THUMB}" height="${THUMB}" preserveAspectRatio="xMidYMid meet" href="${r.imgs[ti]}" xlink:href="${r.imgs[ti]}"/>`);
    }
    y += ROW_H + ROW_GAP;
  }
  p.push('</svg>');

  const outDir = path.resolve('public');
  await fs.mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, 'hot.svg');
  await fs.writeFile(outPath, p.join('\n'), 'utf-8');
  console.log(`✅ 已生成 ${outPath} (${(p.join('\n').length / 1024).toFixed(1)} KB)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
