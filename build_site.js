/* =========================================================
   build_site.js — '소식' 글을 웹페이지로 만들어 dist 폴더에 모으는 프로그램
   실행: node build_site.js   (Netlify는 올릴 때마다 자동 실행 — netlify.toml)

   하는 일
   1) homepage 폴더의 페이지·이미지·CSS·JS를 dist 폴더로 복사 (원본은 건드리지 않음)
   2) content/posts/*.md 글을 읽어 소식 목록(dist/news.html)과 글 페이지(dist/news/글이름.html)를 만듦
      - draft: true 인 글은 만들지 않음
   3) dist 안의 페이지 메뉴와 푸터에 '소식' 링크를 넣음 (원본 index.html에는 넣지 않음)
   4) admin(글쓰기 화면) 폴더를 dist로 복사
   5) dist/sitemap.xml, dist/robots.txt를 공개 주소에 맞춰 만듦
   설치할 것 없음: Node.js 기본 기능만 씁니다.
   ========================================================= */
'use strict';

const fs = require('fs');
const path = require('path');

/* ===== 공개 주소: 여기 한 곳에서 바꿉니다 =====
   Netlify에서 실행하면 공개 주소(URL)가 자동으로 들어옵니다.
   직접 정하고 싶으면 아래 '' 안에 넣으세요. 예) 'https://tongin-franchise.netlify.app' */
const SITE_URL_MANUAL = '';
const SITE_URL = String(SITE_URL_MANUAL || process.env.SITE_URL || process.env.URL || '').replace(/\/+$/, '');
const URL_PLACEHOLDER = '[배포 후 입력]';

/* 이 웹페이지가 사내 매뉴얼·교육 페이지(검색 제외)라면 true로 바꾸세요.
   true면 소식 목록·글 페이지에 noindex를 넣고 sitemap.xml을 만들지 않습니다. 지금 페이지는 공개 안내 페이지라 false */
const NOINDEX = false;

const ROOT = __dirname;
const ADMIN_DIR = path.join(ROOT, 'admin');
const DIST = path.join(ROOT, 'dist');

/* 게시판 목록: 글 폴더 하나가 게시판 하나.
   새 게시판을 만들려면 여기에 한 줄 더하고, admin/config.yml에 같은 이름(collection)의 글쓰기 항목을 만드세요 */
const BOARDS = [
  { key: 'news', label: '소식', collection: 'posts', dir: path.join(ROOT, 'content', 'posts'), src: 'content/posts',
    list: 'news.html', urlDir: 'news', kicker: 'NEWS', heading: '가맹팀 소식',
    banner: '통인익스프레스 가맹팀의 공지사항과 가맹 안내, 현장 소식을 전해드려요.',
    intro: '채널을 골라 원하는 글만 모아 볼 수 있어요.',
    description: '통인익스프레스 가맹팀의 공지사항, 가맹 안내, 현장 소식을 채널별로 모아 보는 페이지입니다.' },
  { key: 'blog', label: 'BLOG', collection: 'blog', dir: path.join(ROOT, 'content', 'blog'), src: 'content/blog',
    list: 'blog.html', urlDir: 'blog', kicker: 'BLOG', heading: '가맹 창업 블로그',
    banner: '포장이사 창업과 가맹점 운영에 도움이 되는 이야기를 모았어요.',
    intro: '포장이사 창업을 준비하는 분과 가맹점주를 위한 글이에요.',
    description: '포장이사 창업, 가맹점 운영, 현장 노하우를 다루는 통인익스프레스 가맹팀 블로그입니다.' }
];
const PUBLISHER = '통인익스프레스';
const SITE_NAME = '통인익스프레스 가맹팀';

/* dist로 복사하지 않는 것 (프로그램·원고·설정 파일) */
const SKIP_TOP = new Set(['dist', 'content', 'admin', 'node_modules', '.git', '.github', '.netlify',
  'build_site.js', 'netlify.toml', 'README.md', '.gitignore', 'package.json', 'package-lock.json']);

const warnings = [];
const warn = (msg) => { if (!warnings.includes(msg)) warnings.push(msg); };

/* ---------- 작은 도구들 ---------- */
const read = (p) => fs.readFileSync(p, 'utf8').replace(/^﻿/, '');
const write = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s, 'utf8'); };
const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const jsonForScript = (obj) => JSON.stringify(obj, null, 2).replace(/</g, '\\u003c');
const absUrl = (p) => SITE_URL ? SITE_URL + '/' + String(p).replace(/^\/+/, '') : '';
const isExternal = (u) => /^(https?:)?\/\//i.test(u) || /^(mailto|tel):/i.test(u);

function copyDir(src, dest, skipTop) {
  fs.mkdirSync(dest, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    if (skipTop && skipTop.has(name)) continue;
    const s = path.join(src, name);
    const d = path.join(dest, name);
    const st = fs.statSync(s);
    if (st.isDirectory()) copyDir(s, d, null);
    else if (/\.txt$/i.test(name) && name.toLowerCase() !== 'robots.txt') continue; /* 작업용 메모(.txt)는 공개하지 않음 */
    else fs.copyFileSync(s, d);
  }
}

/* ---------- 글 맨 위 정보(front matter) 읽기 ---------- */
function parseFrontMatter(src) {
  src = src.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const m = src.match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)([\s\S]*)$/);
  if (!m) return { data: {}, body: src, hasFrontMatter: false };
  const data = {};
  const lines = m[1].split('\n');
  for (let i = 0; i < lines.length; i++) {
    const mm = lines[i].match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
    if (!mm) continue;
    const key = mm[1];
    let v = mm[2].trim();
    if (/^[|>][+-]?$/.test(v)) { /* 여러 줄 값 (| 또는 >) */
      const folded = v.startsWith('>');
      const block = [];
      while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || /^\s*$/.test(lines[i + 1]))) block.push(lines[++i].trim());
      v = folded ? block.filter(Boolean).join(' ') : block.join('\n').trim();
    } else if (/^".*"$/.test(v)) {
      v = v.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    } else if (/^'.*'$/.test(v)) {
      v = v.slice(1, -1).replace(/''/g, "'");
    } else if (/^(true|yes)$/i.test(v)) v = true;
    else if (/^(false|no)$/i.test(v)) v = false;
    else if (v === '' || v === 'null' || v === '~') v = '';
    data[key] = v;
  }
  return { data, body: m[2], hasFrontMatter: true };
}

function normalizeDate(v) {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v || '').trim();
  const m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (!m) return '';
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}
const showDate = (d) => d ? d.replace(/-/g, '.') : '';

/* 이미지·링크 주소를 페이지 위치에 맞게 고침 (prefix: 글 페이지는 '../') */
function localSrc(src, prefix) {
  if (!src) return '';
  if (isExternal(src) || src.startsWith('data:')) return src;
  return prefix + src.replace(/^\.?\/+/, '');
}

/* ---------- 마크다운 → HTML (자주 쓰는 문법만) ---------- */
function makeInline(prefix) {
  return function inline(text) {
    const codes = [];
    let s = String(text).replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
    s = esc(s);
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^)]*?&quot;)?\)/g,
      (_, alt, src) => `<img src="${esc(localSrc(src.replace(/&amp;/g, '&'), prefix))}" alt="${alt}" loading="lazy">`);
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^)]*?&quot;)?\)/g, (_, label, href) => {
      const raw = href.replace(/&amp;/g, '&');
      const ext = /^https?:/i.test(raw);
      const url = ext || /^(mailto|tel):/i.test(raw) || raw.startsWith('#') ? raw : localSrc(raw, prefix);
      return `<a href="${esc(url)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${label}</a>`;
    });
    s = s.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>').replace(/__(?=\S)([\s\S]*?\S)__/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*\w])\*(?=\S)([^*]*?\S)\*(?!\*)/g, '$1<em>$2</em>');
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[Number(i)])}</code>`);
    return s;
  };
}

/* 1회차 글쓰기방이 남기는 이미지 칸·입력칸 — 공개 페이지에는 내보내지 않고 알림만 */
const PLACEHOLDER_LINE = /^\s*\[(이미지\s*\d*\s*:|여기에 입력|내 경험 입력|확인 필요|연락처 확인 필요)[^\]]*\]\s*$/;

function markdown(md, prefix, fileLabel) {
  const inline = makeInline(prefix);
  const lines = String(md).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  const blank = (l) => /^\s*$/.test(l);
  const isHr = (l) => /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l);
  const isHeading = (l) => /^#{1,6}\s+/.test(l);
  const isUl = (l) => /^\s*[-*+·•]\s+/.test(l);
  const isOl = (l) => /^\s*\d+[.)]\s+/.test(l);
  const isQuote = (l) => /^\s*>/.test(l);
  const isTableSep = (l) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(l || '');
  const isTableStart = (i) => /\|/.test(lines[i]) && isTableSep(lines[i + 1]);
  const startsBlock = (i) => isHeading(lines[i]) || isHr(lines[i]) || isUl(lines[i]) || isOl(lines[i]) ||
    isQuote(lines[i]) || isTableStart(i) || PLACEHOLDER_LINE.test(lines[i]);
  const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (blank(l)) { i++; continue; }
    if (PLACEHOLDER_LINE.test(l)) { warn(`${fileLabel}: 입력칸·이미지 칸이 남아 있어 페이지에서 뺐어요 → ${l.trim()}`); i++; continue; }

    let m = l.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (m) { const lv = Math.max(2, m[1].length); out.push(`<h${lv}>${inline(m[2])}</h${lv}>`); i++; continue; }

    if (isHr(l)) { out.push('<hr>'); i++; continue; }

    if (isQuote(l)) {
      const buf = [];
      while (i < lines.length && isQuote(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${markdown(buf.join('\n'), prefix, fileLabel)}</blockquote>`);
      continue;
    }

    if (isTableStart(i)) {
      const head = cells(lines[i]);
      i += 2;
      const rows = [];
      while (i < lines.length && /\|/.test(lines[i]) && !blank(lines[i])) rows.push(cells(lines[i++]));
      out.push('<div class="table-wrap"><table><thead><tr>' + head.map((c) => `<th>${inline(c)}</th>`).join('') +
        '</tr></thead><tbody>' + rows.map((r) => '<tr>' + r.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') +
        '</tbody></table></div>');
      continue;
    }

    if (isUl(l) || isOl(l)) {
      const ordered = isOl(l);
      const test = ordered ? isOl : isUl;
      const items = [];
      while (i < lines.length && test(lines[i])) {
        let item = lines[i++].replace(ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*+·•]\s+/, '');
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !test(lines[i])) item += ' ' + lines[i++].trim();
        items.push(`<li>${inline(item)}</li>`);
      }
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.join('')}</${ordered ? 'ol' : 'ul'}>`);
      continue;
    }

    /* 사진만 있는 줄 → 그림 블록 */
    m = l.match(/^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/);
    if (m) {
      out.push(`<figure><img src="${esc(localSrc(m[2], prefix))}" alt="${esc(m[1])}" loading="lazy">` +
        (m[1] ? `<figcaption>${esc(m[1])}</figcaption>` : '') + '</figure>');
      i++; continue;
    }

    /* 문단: 한 줄 바꿈은 그대로 줄바꿈으로 보여줌 (블로그식으로 짧게 끊어 쓴 글이 그대로 보이게) */
    const para = [];
    while (i < lines.length && !blank(lines[i]) && !startsBlock(i)) para.push(lines[i++].trim());
    if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    else i++;
  }
  return out.join('\n');
}

/* ---------- 지금 웹페이지(index.html)에서 메뉴·푸터·연락 바를 그대로 가져옴 ---------- */
const INDEX_SRC = read(path.join(ROOT, 'index.html'));

function cut(src, startMarker, endMarker) {
  const s = src.indexOf(startMarker);
  const e = s < 0 ? -1 : src.indexOf(endMarker, s);
  if (s < 0 || e < 0) throw new Error(`index.html에서 '${startMarker}' 부분을 찾지 못했어요.`);
  return src.slice(s, e + endMarker.length);
}

const PARTS = {
  header: cut(INDEX_SRC, '<a class="skip"', '</header>'),
  footer: cut(INDEX_SRC, '<!-- ===== 푸터 ===== -->', '</footer>'),
  mobileBar: cut(INDEX_SRC, '<!-- 모바일 하단 고정 연락 바 -->', '</nav>'),
  fontLink: (INDEX_SRC.match(/<link rel="stylesheet" href="https:\/\/cdn\.jsdelivr\.net[^>]*>/) || [''])[0]
};

/* 연락 수단: 지금 웹페이지에 실제로 들어 있는 것만 씀 */
const FORM_URL = (INDEX_SRC.match(/href="(https:\/\/docs\.google\.com\/forms\/[^"]*viewform[^"]*)"/) || [])[1] || '';
const PHONE = (PARTS.mobileBar.match(/href="tel:([0-9]+)"/) || INDEX_SRC.match(/href="tel:([0-9]+)"/) || [])[1] || '';
const ICON_FORM = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="none" d="M0 0h24v24H0z"/><path fill="currentColor" d="M20 22H4a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1zm-1-2V4H5v16h14zM7 6h4v4H7V6zm0 6h10v2H7v-2zm0 4h10v2H7v-2zm6-9h4v2h-4V7z"/></svg>';
const ICON_PHONE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="none" d="M0 0h24v24H0z"/><path fill="currentColor" d="M21 16.42v3.536a1 1 0 0 1-.93.998c-.437.03-.794.046-1.07.046-8.837 0-16-7.163-16-16 0-.276.015-.633.046-1.07A1 1 0 0 1 4.044 3H7.58a.5.5 0 0 1 .498.45c.023.23.044.413.064.552A13.901 13.901 0 0 0 9.35 8.003c.095.2.033.439-.147.567l-2.158 1.542a13.047 13.047 0 0 0 6.844 6.844l1.54-2.154a.462.462 0 0 1 .573-.149 13.901 13.901 0 0 0 4 1.205c.139.02.322.042.55.064a.5.5 0 0 1 .449.498z"/></svg>';

/* '소식' 링크 넣기 (dist 안에서만) */
function addNewsLink(html, prefix) {
  const navMarker = '<a class="nav-mobile-only"';
  const navLinks = BOARDS.map((b) => `<a href="${prefix}${b.list}">${b.label}</a>`).join('\n      ');
  if (html.includes(navMarker)) html = html.replace(navMarker, `${navLinks}\n      ${navMarker}`);
  else if (html.includes('class="nav"')) warn('상단 메뉴에서 게시판 링크 넣을 자리를 찾지 못했어요.');
  const footMarker = /(<li><a href="[^"]*#gallery">작업 사진<\/a><\/li>)/;
  const footLinks = BOARDS.map((b) => `<li><a href="${prefix}${b.list}">${b.label}</a></li>`).join('\n          ');
  if (footMarker.test(html)) html = html.replace(footMarker, `$1\n          ${footLinks}`);
  return html;
}

/* 하위 페이지용으로 링크·이미지 주소 고치기 */
function forSubPage(html, prefix) {
  return html
    .replace(/class="brand" href="#top"/, `class="brand" href="${prefix}index.html"`)
    .replace(/href="#(?!top"|main")([^"]+)"/g, `href="${prefix}index.html#$1"`)
    .replace(/src="images\//g, `src="${prefix}images/`);
}

const SHARED = (prefix) => ({
  header: addNewsLink(forSubPage(PARTS.header, prefix), prefix),
  footer: addNewsLink(forSubPage(PARTS.footer, prefix), prefix),
  mobileBar: forSubPage(PARTS.mobileBar, prefix)
});

function contactButtons() {
  const btns = [];
  if (FORM_URL) btns.push(`<a class="btn btn-primary" href="${esc(FORM_URL)}" target="_blank" rel="noopener" aria-label="신규 가맹 접수 문의하기 (구글폼 새 창)">${ICON_FORM}<span>가맹 접수 문의하기</span></a>`);
  if (PHONE) btns.push(`<a class="btn btn-soft" href="tel:${PHONE}">${ICON_PHONE}<span>전화로 상담하기</span></a>`);
  return btns.join('\n          ');
}

function pageShell(o) {
  const shared = SHARED(o.prefix);
  const canonical = o.canonicalPath != null ? absUrl(o.canonicalPath) : '';
  const ogImage = o.image ? (isExternal(o.image) ? o.image : (absUrl(o.image.replace(/^\.?\/+/, '')) || localSrc(o.image, o.prefix))) : '';
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.description)}">
${NOINDEX ? '<meta name="robots" content="noindex, nofollow">\n' : ''}${canonical ? `<link rel="canonical" href="${esc(canonical)}">` : '<!-- 대표 주소(canonical): 공개 주소가 정해지면 build_site.js가 자동으로 넣습니다 -->'}
<meta property="og:type" content="${o.ogType}">
<meta property="og:locale" content="ko_KR">
<meta property="og:site_name" content="${esc(SITE_NAME)}">
<meta property="og:title" content="${esc(o.ogTitle || o.title)}">
<meta property="og:description" content="${esc(o.description)}">
${canonical ? `<meta property="og:url" content="${esc(canonical)}">\n` : ''}${ogImage ? `<meta property="og:image" content="${esc(ogImage)}">\n` : ''}<meta name="theme-color" content="#111214">
<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>
${PARTS.fontLink}
<link rel="stylesheet" href="${o.prefix}style.css">
<link rel="stylesheet" href="${o.prefix}news.css">
<noscript><style>.reveal, .reveal-hero { opacity: 1 !important; transform: none !important; }</style></noscript>
${o.jsonld ? `<script type="application/ld+json">\n${jsonForScript(o.jsonld)}\n</script>\n` : ''}</head>
<body>

${shared.header}

<main id="main" class="news-main">
${o.body}
</main>

${shared.footer}

${shared.mobileBar}

<script src="${o.prefix}glitchtext.js" defer></script>
<script src="${o.prefix}script.js" defer></script>
${(o.extraScripts || []).map((s) => `<script src="${o.prefix}${s}" defer></script>`).join('\n')}
</body>
</html>
`;
}

/* ---------- 게시판 채널(장르) 목록: admin/config.yml의 해당 게시판(collection) 채널 목록을 그대로 씀 ---------- */
function loadChannels(collection) {
  const cfgPath = path.join(ADMIN_DIR, 'config.yml');
  if (!fs.existsSync(cfgPath)) return [];
  const all = read(cfgPath).replace(/\r\n?/g, '\n');
  /* 게시판(collection)별로 잘라서 그 안에서만 찾음 */
  const blocks = all.split(/\n(?=  - name: )/);
  const block = blocks.find((b) => new RegExp(`^  - name: ${collection}\\s*$`, 'm').test(b.split('\n')[0]));
  if (!block) return [];
  const cfg = block;
  const m = cfg.match(/-\s*name:\s*category[\s\S]*?\n\s*options:\s*(\[[^\]]*\]|\n(?:[ \t]+-[^\n]*\n?)+)/);
  if (!m) return []; /* 채널이 없는 게시판 (예: BLOG) */
  const raw = m[1].trim();
  const items = raw.startsWith('[')
    ? raw.slice(1, -1).split(',')
    : raw.split('\n').map((l) => l.replace(/^\s*-\s*/, ''));
  return items.map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
}

/* ---------- 글 읽기 ---------- */
function loadPosts(board) {
  if (!fs.existsSync(board.dir)) return [];
  const posts = [];
  for (const name of fs.readdirSync(board.dir)) {
    if (!/\.md$/i.test(name) || name.startsWith('_') || /^readme\.md$/i.test(name)) continue;
    const label = `${board.src}/${name}`;
    const { data, body, hasFrontMatter } = parseFrontMatter(read(path.join(board.dir, name)));
    if (!hasFrontMatter) { warn(`${label}: 맨 위 정보(--- ... ---)가 없어 건너뛰었어요.`); continue; }
    const draft = data.draft === true || String(data.draft).toLowerCase() === 'true';
    if (draft) { posts.push({ name, draft: true }); continue; }
    const title = String(data.title || '').trim();
    if (!title) { warn(`${label}: 제목(title)이 없어 건너뛰었어요.`); continue; }
    const date = normalizeDate(data.date);
    if (!date) warn(`${label}: 작성일(date)이 없거나 형식이 달라요 (예: 2026-12-04). 날짜 없이 맨 뒤에 놓았어요.`);
    const summary = String(data.summary || '').trim();
    if (!summary) warn(`${label}: 요약(summary)이 비어 있어요. 검색 결과 설명이 비게 돼요.`);
    const image = String(data.image || '').trim();
    if (image && !isExternal(image) && !fs.existsSync(path.join(ROOT, image.replace(/^\.?\/+/, '')))) {
      warn(`${label}: 대표이미지 파일을 찾지 못했어요 → ${image}`);
    }
    /* 본문 첫 줄이 제목과 같은 '# 제목'이면 겹치지 않게 뺌 (1회차 홈페이지용 글 형식) */
    let md = body.replace(/^\s*\n/, '');
    const first = md.match(/^#\s+(.+?)\s*(?:\n|$)/);
    if (first && first[1].trim() === title) md = md.slice(first[0].length);
    const slug = name.replace(/\.md$/i, '');
    posts.push({
      name, draft: false, slug, title, date, summary, image,
      category: String(data.category || '').trim(),
      url: `${board.urlDir}/${encodeURIComponent(slug)}.html`,
      file: path.join(DIST, board.urlDir, `${slug}.html`),
      md
    });
  }
  return posts;
}

/* ---------- 페이지 만들기 ---------- */
function thumb(post, prefix) {
  if (post.image) {
    return `<div class="news-thumb"><img src="${esc(localSrc(post.image, prefix))}" alt="${esc(post.title)} 대표이미지" loading="lazy"></div>`;
  }
  return '<div class="news-thumb news-thumb--empty" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7 9h10M7 13h10M7 17h6"/></svg></div>';
}

function meta(post) {
  return `<div class="news-meta">${post.category ? `<span class="news-cat">${esc(post.category)}</span>` : ''}${post.date ? `<time datetime="${post.date}">${showDate(post.date)}</time>` : ''}</div>`;
}

function buildNewsList(posts, channels, board) {
  /* 탭: 설정의 채널 순서 + 설정에 없는 분류를 쓴 글이 있으면 뒤에 덧붙임 (1회차 글 분류 등) */
  const tabs = channels.slice();
  posts.forEach((p) => { if (p.category && !tabs.includes(p.category)) tabs.push(p.category); });
  const tabLinks = ['전체'].concat(tabs).map((c, i) => {
    const href = i === 0 ? board.list : `${board.list}?channel=${encodeURIComponent(c)}`;
    return `<li><a class="news-tab${i === 0 ? ' is-active' : ''}" href="${href}" data-channel="${i === 0 ? '' : esc(c)}"${i === 0 ? ' aria-current="page"' : ''}>${esc(c)}</a></li>`;
  }).join('\n          ');

  const cards = posts.map((p) => `      <li class="news-card reveal" data-channel="${esc(p.category)}">
        <a href="${p.url}">
          ${thumb(p, '')}
          <div class="news-card-body">
            ${meta(p)}
            <h3>${esc(p.title)}</h3>
            ${p.summary ? `<p>${esc(p.summary)}</p>` : ''}
          </div>
        </a>
      </li>`).join('\n');

  const body = `<section class="news-banner">
  <div class="container">
    <nav class="breadcrumb breadcrumb--light" aria-label="현재 위치"><ol><li><a href="index.html">홈</a></li><li><span aria-current="page">${esc(board.label)}</span></li></ol></nav>
    <h1>${esc(board.label)}</h1>
    <p>${esc(board.banner)}</p>
  </div>
</section>
<section class="news-list">
  <div class="container">
    <div class="news-intro">
      <p class="news-kicker">${esc(board.kicker)}</p>
      <h2>${esc(board.heading)}</h2>
      <span class="news-bar" aria-hidden="true"></span>
      <p>${esc(board.intro)}</p>
    </div>
    ${tabs.length ? `<nav class="news-tabs" aria-label="${esc(board.label)} 채널">
      <ul>
          ${tabLinks}
      </ul>
    </nav>` : '<div class="news-tabs-gap"></div>'}
    ${posts.length ? `<ul class="news-grid" id="news-grid">\n${cards}\n    </ul>` : ''}
    <p class="news-empty" id="news-empty"${posts.length ? ' hidden' : ''}>${posts.length ? '이 채널에는 아직 올라온 글이 없어요.' : '아직 올라온 글이 없어요.'}</p>
  </div>
</section>`;
  write(path.join(DIST, board.list), pageShell({
    prefix: '', title: `${board.label} | ${SITE_NAME}`, ogTitle: `${board.heading} | ${SITE_NAME}`,
    description: board.description,
    canonicalPath: board.list, ogType: 'website', body, extraScripts: tabs.length ? ['news.js'] : []
  }));
  return tabs;
}

function buildPost(post, board) {
  const prefix = '../';
  const canonical = absUrl(post.url);
  const article = { '@context': 'https://schema.org', '@type': 'Article', headline: post.title };
  if (post.summary) article.description = post.summary;
  if (post.date) article.datePublished = post.date;
  if (post.image) article.image = isExternal(post.image) ? post.image : (absUrl(post.image.replace(/^\.?\/+/, '')) || localSrc(post.image, prefix));
  article.publisher = { '@type': 'Organization', name: PUBLISHER };

  const buttons = contactButtons();
  const body = `<article class="post">
  <div class="container post-inner">
    <nav class="breadcrumb" aria-label="현재 위치"><ol><li><a href="${prefix}index.html">홈</a></li><li><a href="${prefix}${board.list}">${esc(board.label)}</a></li><li><span aria-current="page">${esc(post.title)}</span></li></ol></nav>
    <header class="post-header">
      <h1>${esc(post.title)}</h1>
      ${post.summary ? `<p class="post-summary">${esc(post.summary)}</p>` : ''}
      ${meta(post)}
    </header>
    ${post.image ? `<figure class="post-cover"><img src="${esc(localSrc(post.image, prefix))}" alt="${esc(post.title)} 대표이미지"></figure>` : ''}
    <div class="post-body">
${markdown(post.md, prefix, `${board.src}/${post.name}`)}
    </div>
    <footer class="post-foot">
      <div>
        <a class="post-back" href="${prefix}${board.list}">← ${esc(board.label)} 목록으로</a><br>
        <a class="post-back" href="${prefix}index.html">가맹 안내 페이지로 돌아가기</a>
      </div>
      ${buttons ? `<div class="post-actions">\n          ${buttons}\n      </div>` : ''}
    </footer>
  </div>
</article>`;
  write(post.file, pageShell({
    prefix, title: `${post.title} | ${SITE_NAME} ${board.label}`, ogTitle: post.title,
    description: post.summary || `${post.title} — ${SITE_NAME} ${board.label}`,
    canonicalPath: post.url, ogType: 'article', image: post.image, jsonld: article, body
  }));
  return canonical;
}

/* ---------- FAQ 전체 페이지 (content/faq.md → dist/faq.html) ----------
   faq.md 형식: "## 분류" 아래에 "### 질문", 그 아래 줄들이 답 */
function buildFaq() {
  const file = path.join(ROOT, 'content', 'faq.md');
  if (!fs.existsSync(file)) return 0;
  const { data, body } = parseFrontMatter(read(file));
  const groups = [];
  let group = null;
  let q = null;
  for (const raw of body.replace(/<!--[\s\S]*?-->/g, '').split('\n')) {
    const line = raw.trim();
    let m;
    if ((m = line.match(/^##\s+(.+)$/)) && !line.startsWith('###')) { group = { name: m[1].trim(), items: [] }; groups.push(group); q = null; continue; }
    if ((m = line.match(/^###\s+(.+)$/))) {
      if (!group) { group = { name: '기타', items: [] }; groups.push(group); }
      q = { q: m[1].trim(), a: [] }; group.items.push(q); continue;
    }
    if (q && line) q.a.push(line);
  }
  const all = groups.flatMap((g) => g.items);
  if (!all.length) return 0;
  const toHtml = (lines) => markdown(lines.join('\n'), '', 'content/faq.md');
  const toText = (lines) => lines.join(' ').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();

  const jump = groups.map((g, i) => `<li><a class="news-tab" href="#faq-g${i + 1}">${esc(g.name)}</a></li>`).join('\n          ');
  const sections = groups.map((g, i) => `
    <section class="faq-group" id="faq-g${i + 1}">
      <h2>${esc(g.name)} <span>${g.items.length}</span></h2>
      <div class="faq-list">
${g.items.map((it) => `        <details>
          <summary>${esc(it.q)}</summary>
          <div class="answer">${toHtml(it.a)}</div>
        </details>`).join('\n')}
      </div>
    </section>`).join('\n');

  const body2 = `<section class="news-banner">
  <div class="container">
    <nav class="breadcrumb breadcrumb--light" aria-label="현재 위치"><ol><li><a href="index.html">홈</a></li><li><span aria-current="page">FAQ</span></li></ol></nav>
    <h1>${esc(data.title || '자주 묻는 질문')}</h1>
    <p>${esc(data.summary || '')}</p>
  </div>
</section>
<section class="news-list faq-page">
  <div class="container">
    <nav class="news-tabs" aria-label="FAQ 분류">
      <ul>
          ${jump}
      </ul>
    </nav>
${sections}
    <div class="contact-row">
      <p>찾는 답이 없다면 가맹팀에 직접 물어보세요</p>
      <div class="contact-row-actions">
          ${contactButtons()}
      </div>
    </div>
  </div>
</section>`;
  const faqLd = {
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: all.map((it) => ({ '@type': 'Question', name: it.q, acceptedAnswer: { '@type': 'Answer', text: toText(it.a) } }))
  };
  write(path.join(DIST, 'faq.html'), pageShell({
    prefix: '', title: `가맹 자주 묻는 질문(FAQ) | ${SITE_NAME}`, ogTitle: `가맹 자주 묻는 질문 | ${SITE_NAME}`,
    description: String(data.summary || '통인익스프레스 가맹 상담에서 자주 받는 질문과 답입니다.'),
    canonicalPath: 'faq.html', ogType: 'website', jsonld: faqLd, body: body2
  }));
  return all.length;
}

function buildIndex() {
  let html = addNewsLink(INDEX_SRC, '');
  if (SITE_URL) {
    html = html.replace('<meta property="og:type" content="website">',
      `<link rel="canonical" href="${esc(SITE_URL)}/">\n<meta property="og:url" content="${esc(SITE_URL)}/">\n<meta property="og:type" content="website">`);
    html = html.replace('<meta property="og:image" content="images/hero.png">', `<meta property="og:image" content="${esc(absUrl('images/hero.png'))}">`);
  }
  if (NOINDEX && !/name="robots"/.test(html)) html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<meta name="robots" content="noindex, nofollow">');
  write(path.join(DIST, 'index.html'), html);
}

function buildSitemapAndRobots(boardResults) {
  const base = SITE_URL || URL_PLACEHOLDER;
  const robotsSrc = fs.existsSync(path.join(ROOT, 'robots.txt')) ? read(path.join(ROOT, 'robots.txt')) : 'User-agent: *\nAllow: /\nDisallow: /admin/\n';
  if (NOINDEX) {
    write(path.join(DIST, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
    if (fs.existsSync(path.join(DIST, 'sitemap.xml'))) fs.unlinkSync(path.join(DIST, 'sitemap.xml'));
    return;
  }
  let robots = robotsSrc.split(URL_PLACEHOLDER).join(base);
  if (!/Disallow:\s*\/admin\//.test(robots)) robots = robots.replace(/(Allow: \/\s*\n)/, '$1Disallow: /admin/\n');
  write(path.join(DIST, 'robots.txt'), robots);

  const today = new Date().toISOString().slice(0, 10);
  const urls = [
    { loc: `${base}/`, lastmod: today },
    ...(fs.existsSync(path.join(DIST, 'faq.html')) ? [{ loc: `${base}/faq.html`, lastmod: today }] : []),
    ...boardResults.flatMap(({ board, posts }) => [
      { loc: `${base}/${board.list}`, lastmod: posts[0] && posts[0].date ? posts[0].date : today },
      ...posts.map((p) => ({ loc: `${base}/${p.url}`, lastmod: p.date }))
    ])
  ];
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    (SITE_URL ? '' : `<!-- 공개 주소가 아직 없어 '${URL_PLACEHOLDER}'로 두었어요. build_site.js의 SITE_URL_MANUAL에 넣거나 Netlify에서 만들면 자동으로 채워집니다. -->\n`) +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((u) => `  <url>\n    <loc>${esc(u.loc)}</loc>\n${u.lastmod ? `    <lastmod>${u.lastmod}</lastmod>\n` : ''}  </url>`).join('\n') +
    '\n</urlset>\n';
  write(path.join(DIST, 'sitemap.xml'), xml);
}

/* ---------- RSS (dist/rss.xml): 소식·BLOG 새 글을 네이버 서치어드바이저 등에 알리는 파일 ---------- */
function buildRss(boardResults) {
  if (NOINDEX) return 0;
  const base = SITE_URL || URL_PLACEHOLDER;
  const cdata = (s) => `<![CDATA[${String(s).replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
  const rfc822 = (d) => new Date(`${d}T09:00:00+09:00`).toUTCString();
  const items = boardResults
    .flatMap(({ board, posts }) => posts.map((p) => ({ board, p })))
    .sort((a, b) => (a.p.date < b.p.date ? 1 : a.p.date > b.p.date ? -1 : 0))
    .slice(0, 50);
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">\n<channel>\n' +
    `  <title>${esc(SITE_NAME)}</title>\n  <link>${esc(base)}/</link>\n` +
    `  <description>${esc('통인익스프레스 가맹팀의 소식과 블로그 글입니다.')}</description>\n  <language>ko</language>\n` +
    `  <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>\n` +
    `  <atom:link href="${esc(base)}/rss.xml" rel="self" type="application/rss+xml"/>\n` +
    items.map(({ board, p }) => {
      const link = esc(`${base}/${p.url}`);
      const cover = p.image ? `<p><img src="${esc(localSrc(p.image, `${base}/`))}" alt="${esc(p.title)}"></p>\n` : '';
      const full = cover + markdown(p.md, `${base}/`, `${board.src}/${p.name}`);
      return `  <item>\n    <title>${esc(p.title)}</title>\n    <link>${link}</link>\n    <guid isPermaLink="true">${link}</guid>\n` +
        `    <category>${esc(p.category || board.label)}</category>\n` +
        (p.date ? `    <pubDate>${rfc822(p.date)}</pubDate>\n` : '') +
        `    <description>${cdata(p.summary || p.title)}</description>\n    <content:encoded>${cdata(full)}</content:encoded>\n  </item>`;
    }).join('\n') + '\n</channel>\n</rss>\n';
  write(path.join(DIST, 'rss.xml'), xml);
  return items.length;
}

/* ---------- 실행 ---------- */
function main() {
  fs.rmSync(DIST, { recursive: true, force: true });
  copyDir(ROOT, DIST, SKIP_TOP);
  if (fs.existsSync(ADMIN_DIR)) copyDir(ADMIN_DIR, path.join(DIST, 'admin'), null);

  buildIndex();
  const sortPosts = (a, b) => {
    if (a.date && b.date) return a.date < b.date ? 1 : a.date > b.date ? -1 : a.title.localeCompare(b.title, 'ko');
    return a.date ? -1 : b.date ? 1 : a.title.localeCompare(b.title, 'ko');
  };
  const results = BOARDS.map((board) => {
    const all = loadPosts(board);
    const drafts = all.filter((p) => p.draft);
    const posts = all.filter((p) => !p.draft).sort(sortPosts);
    const channels = loadChannels(board.collection);
    const tabs = buildNewsList(posts, channels, board);
    posts.forEach((p) => buildPost(p, board));
    const extra = tabs.filter((t) => !channels.includes(t));
    if (extra.length && channels.length) warn(`[${board.label}] 글쓰기 화면 채널 목록에 없는 분류를 쓴 글이 있어 탭을 따로 만들었어요 → ${extra.join(', ')} (admin/config.yml 채널 목록에 넣거나 글의 분류를 바꿔 주세요)`);
    return { board, posts, drafts, tabs };
  });
  const faqCount = buildFaq();
  buildSitemapAndRobots(results);
  const rssCount = buildRss(results);

  console.log('✔ dist 폴더를 만들었어요.');
  results.forEach(({ board, posts, drafts, tabs }) => {
    console.log(`  - ${board.label} 목록: dist/${board.list} (글 ${posts.length}개)${tabs.length ? ` · 채널 탭: 전체, ${tabs.join(', ')}` : ''}`);
    const show = posts.length > 8 ? posts.slice(0, 5) : posts;
    show.forEach((p) => console.log(`      · dist/${decodeURIComponent(p.url)}  (${p.date || '날짜 없음'}) ${p.title}`));
    if (show.length < posts.length) console.log(`      · … 외 ${posts.length - show.length}개`);
    if (drafts.length) console.log(`      · 임시저장(draft)이라 만들지 않은 글: ${drafts.map((d) => d.name).join(', ')}`);
  });
  if (faqCount) console.log(`  - FAQ 전체 페이지: dist/faq.html (질문 ${faqCount}개)`);
  if (rssCount) console.log(`  - RSS: dist/rss.xml (글 ${rssCount}개)`);
  console.log(`  - 공개 주소: ${SITE_URL || `아직 없음 → sitemap.xml에 '${URL_PLACEHOLDER}'로 표시`}`);
  console.log(`  - 검색 제외(noindex): ${NOINDEX ? '켜짐' : '꺼짐'}`);
  if (warnings.length) {
    console.log('\n⚠ 확인해 주세요:');
    warnings.forEach((w) => console.log('  - ' + w));
  }
}

main();
