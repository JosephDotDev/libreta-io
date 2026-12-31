/* ═══════════════════════════════════════════════════════════════════════════
   SECURITY  —  escaping, HTML sanitising, and cleaning of untrusted records
   ---------------------------------------------------------------------------
   Libreta is a private workspace, but plenty of what it shows was not typed by
   the person using it: pasted content, imported backups, pages arriving through
   sync, JSON files in a shared folder, titles fetched from the web. Any of it can
   be hostile, and script running in this origin can read every note. Two rules
   keep that from happening — both apply, neither replaces the other:

     1. CLEAN AT THE DOOR. Every record entering the in-memory workspace goes
        through cleanDoc / cleanTbl / cleanSetting (DB.load, DB.replaceAll, sync,
        import, folder settings, block paste). After that, ids are plain tokens,
        colours are colours, and rich text is sanitised.
     2. ESCAPE AT THE SINK. Anything placed in markup is escaped for WHERE it goes:
          text or "attribute"            → escHtml(v)   (escAttr is the same thing)
          'string' inside an onclick="…" → escJs(v)
          rich text (block content)      → sanitizeHtml(v)
          a colour in style="…"          → cssColor(v)
          a stored image/file reference  → srcFor(v)
        escHtml is NOT enough inside an inline handler: the browser decodes
        entities before running the script, so &#39; becomes a live quote again.

   tests/security covers both, by filling every field with hostile values.
═══════════════════════════════════════════════════════════════════════════ */

/* ── Escaping ── */
const _ESC_MAP = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
function escHtml(s){
  if(s == null || s === false) return '';
  return String(s).replace(/[&<>"']/g, c => _ESC_MAP[c]);
}
function escAttr(s){ return escHtml(s); }
/* For a value inside a quoted JS string inside an HTML attribute: onclick="f('${escJs(v)}')".
   Everything but plain characters becomes \uXXXX, which neither parser treats as syntax. */
function escJs(s){
  return String(s == null ? '' : s).replace(/[^A-Za-z0-9 _.\-]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

/* ── URLs ── */
/* Allow only schemes that can't execute script. Everything else (javascript:, data:,
   vbscript:, file:, …) collapses to '#'. Relative, anchor and scheme-less links pass. */
function safeUrl(u){
  const s = String(u == null ? '' : u).trim();
  if(!s) return '';
  // Browsers ignore control chars / whitespace when resolving a scheme, so an
  // attacker can hide one inside "java\tscript:". Strip them before testing.
  const probe = s.replace(/[\x00-\x20]+/g, '').toLowerCase();
  if(/^[a-z][a-z0-9+.\-]*:/.test(probe)) return /^(https?|mailto|tel):/.test(probe) ? s : '#';
  return s;
}
/* A URL for an image or stored file, safe to drop into src="…" or url('…') as is:
   every character that could close either one is percent-encoded. Other schemes → ''. */
function safeMediaUrl(u){
  if(typeof u !== 'string') return '';
  if(!/^(https?:\/\/|blob:|data:(image|font|audio|video|application|text)\/)/i.test(u)) return '';
  return u.replace(/["'`()\\\s<>]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
}

/* ── Colours ── */
const _COLOR_RE = /^(#[0-9a-f]{3,8}|var\(--[\w-]{1,40}\)|(rgb|hsl)a?\([\d.,%\s\/]{1,60}\)|transparent|[a-z]{3,24})$/i;
function cssColor(c, fallback){
  return (typeof c === 'string' && _COLOR_RE.test(c.trim())) ? c.trim() : (fallback === undefined ? '#888888' : fallback);
}
/* Plain hex only — for places that append an alpha suffix to the colour ("#abc" + "22"). */
function safeCssColor(c){
  return (typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c)) ? c : '#888888';
}

/* ── Rich text ── */
/* Tags whose entire subtree is removed (they execute script, load remote
   resources, or carry interactive/scripting surface we never store as content). */
const _SANITIZE_DROP = new Set([
  'SCRIPT','STYLE','IFRAME','OBJECT','EMBED','LINK','META','BASE','TITLE','HEAD',
  'FORM','INPUT','BUTTON','SELECT','OPTION','TEXTAREA','SVG','MATH','FRAME',
  'FRAMESET','APPLET','AUDIO','VIDEO','SOURCE','TRACK','CANVAS','NOSCRIPT','TEMPLATE',
  'NOEMBED','NOFRAMES','XMP','PLAINTEXT','LISTING','PORTAL','DIALOG','SLOT'
]);
/* Inline / structural rich-text tags that contenteditable legitimately produces.
   Anything not here is "unwrapped" (its text is kept, the tag itself dropped),
   so sanitizing only ever loses formatting — never the user's words. */
const _SANITIZE_ALLOW = new Set([
  'A','ABBR','B','STRONG','I','EM','U','S','STRIKE','DEL','INS','MARK','CODE','FONT',
  'PRE','KBD','SAMP','VAR','BR','SPAN','SUB','SUP','SMALL','BLOCKQUOTE',
  'UL','OL','LI','P','DIV','H1','H2','H3','H4','H5','H6','HR'
]);
/* The only classes stored content may carry: link chips and gradient text. App classes
   would let content dress itself up as (or cover) the app's own interface. */
const _CLASS_RE = /^(mention|mention-(fav|site|title)|txt-grad(-[a-z]{2,12})?)$/;
/* Inline style: text/highlight colour and basic emphasis, nothing that can position,
   resize or load anything. */
function _safeStyle(style){
  const out = [];
  const color = v => cssColor(v, '');
  const c = color(style.color), bg = color(style.backgroundColor);
  if(c) out.push('color:' + c);
  if(bg) out.push('background-color:' + bg);
  if(/^(bold|bolder|lighter|normal|[1-9]00)$/.test(style.fontWeight)) out.push('font-weight:' + style.fontWeight);
  if(/^(italic|normal)$/.test(style.fontStyle)) out.push('font-style:' + style.fontStyle);
  if(/^(underline|line-through|none)( (underline|line-through))?$/.test(style.textDecorationLine)) out.push('text-decoration:' + style.textDecorationLine);
  return out.join(';');
}
/* A "<" that starts anything other than a simple tag with no attributes. */
const _NOT_PLAIN = /<(?!\/?(?:b|strong|i|em|u|s|strike|del|mark|code|sub|sup|br|div|p|span|ul|ol|li)>)/i;
/* Allow-list HTML sanitizer. Parses into an inert <template> (no image loads, no
   script runs, nothing is fetched while parsing), then rebuilds each element's
   attributes from scratch, so an attribute nobody thought of is dropped by default. */
function sanitizeHtml(html){
  if(html == null) return html;
  const str = String(html);
  if(!_NOT_PLAIN.test(str)) return str;      // nothing but text and bare formatting tags: skip the parser
  const tpl = document.createElement('template');
  tpl.innerHTML = str;                         // inert: template content is parsed, never live
  const root = tpl.content;
  const comments = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_PROCESSING_INSTRUCTION), gone = [];
  while(comments.nextNode()) gone.push(comments.currentNode);
  gone.forEach(n => n.remove());
  for(const el of Array.from(root.querySelectorAll('*'))){
    if(!root.contains(el)) continue;           // already removed along with an ancestor
    const tag = el.tagName.toUpperCase();
    if(_SANITIZE_DROP.has(tag) || el.namespaceURI !== 'http://www.w3.org/1999/xhtml'){ el.remove(); continue; }
    if(tag === 'IMG'){ _sanitizeFavicon(el); continue; }
    if(!_SANITIZE_ALLOW.has(tag)){             // unknown but harmless → keep children, drop the tag
      const parent = el.parentNode;
      while(el.firstChild) parent.insertBefore(el.firstChild, el);
      parent.removeChild(el);
      continue;
    }
    const get = n => el.getAttribute(n);
    const cls = Array.from(el.classList).filter(c => _CLASS_RE.test(c)).join(' ');
    const mention = tag === 'A' && el.classList.contains('mention');
    const keep = {};
    if(cls) keep['class'] = cls;
    if(el.hasAttribute('style')){ const st = _safeStyle(el.style); if(st) keep.style = st; }
    if(tag === 'FONT'){ const c = cssColor(get('color'), ''); if(c) keep.color = c; }
    if(tag === 'OL' && /^\d{1,6}$/.test(get('start') || '')) keep.start = get('start');
    if(/^(ltr|rtl|auto)$/.test(get('dir') || '')) keep.dir = get('dir');
    if(tag === 'A'){
      const href = safeUrl(get('href'));
      if(href && href !== '#'){ keep.href = href; keep.target = '_blank'; keep.rel = 'noopener noreferrer'; }
      if(mention){
        const u = safeUrl(get('data-url'));
        if(u && u !== '#') keep['data-url'] = u;
        if(/^[\w-]{1,80}$/.test(get('data-mid') || '')) keep['data-mid'] = get('data-mid');
        keep.contenteditable = 'false';
      }
    }
    for(const a of Array.from(el.attributes)) el.removeAttribute(a.name);
    for(const n in keep) el.setAttribute(n, keep[n]);
  }
  return tpl.innerHTML;
}
/* The one image rich text may hold: a link chip's site icon, over https. */
function _sanitizeFavicon(el){
  const src = el.getAttribute('src') || '';
  if(!el.classList.contains('mention-fav') || !/^https:\/\//i.test(src)){ el.remove(); return; }
  for(const a of Array.from(el.attributes)) el.removeAttribute(a.name);
  el.className = 'mention-fav'; el.setAttribute('src', src); el.setAttribute('alt', '');
  el.setAttribute('referrerpolicy', 'no-referrer'); el.setAttribute('loading', 'lazy');
}
/* Plain text of a rich-text string. Parsed inertly: setting innerHTML on an ordinary
   detached element still loads its images and runs their onerror handlers. */
function htmlToText(html){
  const str = String(html == null ? '' : html);
  if(str.indexOf('<') === -1 && str.indexOf('&') === -1) return str;
  const tpl = document.createElement('template');
  tpl.innerHTML = str;
  tpl.content.querySelectorAll('br').forEach(b => b.replaceWith('\n'));
  return tpl.content.textContent || '';
}

/* ── Tokens and ids ── */
/* Ids end up in element attributes, inline handlers, object keys, file names and
   storage paths. Every id the app generates fits this; nothing else is accepted. */
function isSafeId(v){ return typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v) && !(v in Object.prototype); }
function _token(v, fallback){ return (typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v) && !(v in Object.prototype)) ? v : (fallback === undefined ? '' : fallback); }
function _num(v, min, max, fallback){ const n = typeof v === 'number' ? v : parseFloat(v); return isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback; }
/* `max` only guards against absurd sizes — user text must never be trimmed on load. */
function _str(v, max){ return v == null ? '' : (typeof v === 'object' ? '' : String(v)).slice(0, max || 2e7); }
const _obj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const _arr = v => Array.isArray(v) ? v : [];
/* A stored icon: line icon, image reference, or a short emoji/text. */
function cleanIcon(v){
  if(typeof v !== 'string' || !v) return '';
  if(v.startsWith('li:')) return /^li:[a-z0-9-]{1,40}(:(#[0-9a-fA-F]{3,8})?)?$/.test(v) ? v : '';
  if(/^(img_|data:|https?:)/i.test(v)) return cleanMedia(v);
  return (v.length <= 40 && !/[<>&"'`\\=]/.test(v)) ? v : '';
}
/* A stored image/file reference: blob ref, preset key, data: or http(s) URL. */
function cleanMedia(v){
  if(typeof v !== 'string' || !v) return '';
  if(v.startsWith('img_')) return isSafeId(v) ? v : '';
  if(v === '__accent__' || /^(cv|bg):[\w-]{1,40}$/.test(v)) return v;
  return safeMediaUrl(v);
}
function cleanDate(v){ return (typeof v === 'string' && v.length <= 40 && /^[0-9TZ:.+\- ]+$/.test(v) && !isNaN(Date.parse(v))) ? v : ''; }
/* JSON.parse can create an own "__proto__" key, which turns into a prototype swap the
   moment the object is merged or copied. */
function _dropProto(o){ if(Object.prototype.hasOwnProperty.call(o, '__proto__')) delete o['__proto__']; return o; }
/* { key: value } map whose keys are user labels or ids, with cleaned values. */
function _map(o, fn){ const out = {}; if(_obj(o)) for(const k of Object.keys(o)){ if(k in Object.prototype) continue; const v = fn(o[k]); if(v !== undefined) out[k] = v; } return out; }

/* ── Records ── cleaned in place, never dropped: removing a page here would read as
   "the user deleted it" to sync and to media clean-up. ── */
const _MAX_DEPTH = 60;
const _setIf = (o, k, fn) => { if(o[k] != null) o[k] = fn(o[k]); };
/* How a database is being shown. Kept on the block (`sort`) or the table (`_sort`). */
function _cleanViewState(o, p){
  const k = n => p + n;
  _setIf(o, k('sort'), v => _obj(v) ? { colId: isSafeId(v.colId) ? v.colId : '', dir: v.dir === 'desc' ? 'desc' : 'asc' } : null);
  _setIf(o, k('filters'), v => _arr(v).filter(f => _obj(f) && isSafeId(f.colId)).map(f => { _dropProto(f); f.op = _token(f.op, 'is'); ['val','value'].forEach(x => { if(f[x] != null && typeof f[x] === 'object') f[x] = _arr(f[x]).map(y => _str(y)); }); return f; }));
  _setIf(o, k('colorRules'), v => _arr(v).filter(_obj).map(r => { _dropProto(r); r.color = safeCssColor(r.color); if(!isSafeId(r.colId)) r.colId = ''; r.value = _str(r.value); return r; }));
  ['groupCol','dateCol'].forEach(n => _setIf(o, k(n), v => isSafeId(v) ? v : ''));
  _setIf(o, k('hiddenCols'), v => _arr(v).filter(isSafeId));
  _setIf(o, k('hiddenGroups'), v => _map(v, x => !!x));
  _setIf(o, k('colWidths'), v => _map(v, n => _num(n, 20, 5000, undefined)));
  _setIf(o, k('groupShown'), v => _map(v, n => _num(n, 0, 1e9, undefined)));
  _setIf(o, k('groupCollapsed'), v => _map(v, x => !!x));
  _setIf(o, k('groupPageSize'), v => _num(v, 0, 1e5, 0));
  _setIf(o, k('view'), v => _token(v, 'table'));
  _setIf(o, k('calView'), v => _token(v, 'month'));
  _setIf(o, k('calYM'), v => /^\d{4}-\d{2}$/.test(v) ? v : null);
  _setIf(o, k('calAnchorDS'), v => cleanDate(v));
}
function _cleanLinkMeta(m){
  if(!_obj(m)) return null;
  _dropProto(m);
  const https = v => (typeof v === 'string' && /^https?:\/\//i.test(v)) ? v.slice(0, 4000) : '';
  ['title','site','desc','author'].forEach(k => _setIf(m, k, v => _str(v)));
  if(m.url != null) m.url = https(m.url);
  if(m.favicon != null) m.favicon = https(m.favicon);
  if(m.image != null) m.image = https(m.image);
  if(m.thumb != null) m.thumb = https(m.thumb);
  return m;
}
function _cleanGrid(g){
  if(!_obj(g)) return undefined;
  _dropProto(g);
  g.rows = _arr(g.rows).map(r => _arr(r).map(c => gridCellClean(_str(c))));
  if(!g.rows.length) g.rows = [['']];
  g.header = !!g.header; g.headerCol = !!g.headerCol;
  const size = v => _arr(v).map(n => n == null ? null : _num(n, 1, 5000, null));
  _setIf(g, 'colW', size); _setIf(g, 'rowH', size);
  const tok = v => _arr(v).map(x => _token(x, null));
  _setIf(g, 'colBg', tok); _setIf(g, 'rowBg', tok);
  _setIf(g, 'colAlign', v => _arr(v).map(x => /^(left|center|right)$/.test(x) ? x : null));
  return g;
}
/* Cells holding markup are sanitised; the rest is older plain text (see gridCellHtml),
   which must keep a literal "<" as typed. */
function gridCellIsHtml(c){ return /<\/?[a-z][^>]*>|&(amp|lt|gt|nbsp|quot|#\d+);/i.test(c || ''); }
function gridCellClean(c){ return gridCellIsHtml(c) ? sanitizeHtml(c) : c; }
function cleanBlock(b, depth){
  if(!_obj(b)) return null;
  depth = depth || 0;
  _dropProto(b);
  if(!isSafeId(b.id)) b.id = mkId('b');
  b.type = _token(b.type, 'paragraph');
  // Equations keep raw LaTeX, where "<" is just a less-than sign; it is only ever escaped.
  b.content = b.type === 'math' ? _str(b.content) : sanitizeHtml(_str(b.content));
  _setIf(b, 'url', v => { const u = safeUrl(_str(v)); return u === '#' ? '' : u; });
  _setIf(b, 'src', cleanMedia); _setIf(b, 'icon', cleanIcon);
  _setIf(b, 'fileId', v => isSafeId(v) ? v : ''); _setIf(b, 'fileData', cleanMedia);
  _setIf(b, 'fileName', v => _str(v)); _setIf(b, 'fileType', v => _str(v)); _setIf(b, 'fileSize', v => _num(v, 0, 1e12, 0));
  _setIf(b, 'caption', v => _str(v)); _setIf(b, 'desc', v => _str(v));
  _setIf(b, 'color', v => cssColor(v, '')); _setIf(b, 'bg', v => cssColor(v, ''));
  _setIf(b, 'w', v => _num(v, 20, 10000, 0));
  ['hsize','fit','mode','display'].forEach(k => _setIf(b, k, v => _token(v)));
  ['pageId','tableId'].forEach(k => _setIf(b, k, v => isSafeId(v) ? v : ''));
  _setIf(b, 'meta', _cleanLinkMeta);
  _setIf(b, 'images', v => _arr(v).filter(_obj).map(im => { _dropProto(im); im.src = cleanMedia(im.src); im.caption = _str(im.caption); return im; }));
  _setIf(b, 'widths', v => _arr(v).map(n => _num(n, 0.05, 100, 1)));
  _cleanViewState(b, '');
  if(b.grid != null) b.grid = _cleanGrid(b.grid);
  if(b.cols != null) b.cols = _arr(b.cols).map(col => cleanBlocks(col, depth + 1));
  if(b.children != null) b.children = cleanBlocks(b.children, depth + 1);
  return b;
}
function cleanBlocks(list, depth){
  if((depth || 0) > _MAX_DEPTH) return [];      // no real page nests this deep; a bomb would overflow the stack
  return _arr(list).map(b => cleanBlock(b, depth)).filter(Boolean);
}
const _cleanOpts = v => _arr(v).filter(_obj).map(o => { _dropProto(o); o.l = _str(o.l); o.c = safeCssColor(o.c); return o; });
const _cleanFile = v => {
  _dropProto(v);
  if(v.id != null && !isSafeId(v.id)) v.id = '';
  if(v.data != null) v.data = cleanMedia(v.data);
  v.name = _str(v.name); v.type = _str(v.type); v.size = _num(v.size, 0, 1e12, 0);
  return v;
};
function _cleanValue(v){
  if(v == null || typeof v === 'boolean' || typeof v === 'number') return v;
  if(typeof v === 'string') return v;
  if(Array.isArray(v)) return v.map(x => _str(x));
  return _cleanFile(v);
}
function _cleanProps(list){
  return _arr(list).filter(_obj).map(p => {
    _dropProto(p);
    if(!isSafeId(p.id)) p.id = mkId('p');
    p.name = _str(p.name); p.type = _token(p.type, 'text');
    p.value = _cleanValue(p.value);
    _setIf(p, 'options', _cleanOpts);
    return p;
  });
}
function cleanDoc(d){
  if(!_obj(d)) return null;
  _dropProto(d);
  if(!isSafeId(d.id) || d.id === 'root') return null;   // "root" is the tree's own top-level key
  d.title = _str(d.title);
  d.blocks = cleanBlocks(d.blocks);
  d.props = _cleanProps(d.props);
  if(d.dbId != null && !isSafeId(d.dbId)) delete d.dbId;
  d.fmt = _obj(d.fmt) ? _dropProto(d.fmt) : {};
  ['font','width','size'].forEach(k => _setIf(d.fmt, k, v => _token(v)));
  const m = d.meta = _obj(d.meta) ? _dropProto(d.meta) : {};
  _setIf(m, 'icon', cleanIcon); _setIf(m, 'cover', cleanMedia); _setIf(m, 'bg', cleanMedia);
  _setIf(m, 'coverPos', v => _num(v, 0, 100, 50));
  _setIf(m, 'parent', v => isSafeId(v) ? v : ''); _setIf(m, 'hiddenProps', v => _arr(v).filter(isSafeId));
  ['wordCount','blockCount','readingTime'].forEach(k => _setIf(m, k, v => _num(v, 0, 1e9, 0)));
  ['createdAt','updatedAt'].forEach(k => _setIf(d, k, v => cleanDate(v) || '1970-01-01T00:00:00.000Z'));
  return d;
}
function cleanTbl(t){
  if(!_obj(t)) return null;
  _dropProto(t);
  if(!isSafeId(t.id)) return null;
  t.name = _str(t.name);
  _setIf(t, 'icon', cleanIcon);
  t.columns = _arr(t.columns).filter(c => _obj(c) && isSafeId(c.id)).map(c => { _dropProto(c); c.name = _str(c.name); c.type = _token(c.type, 'text'); _setIf(c, 'options', _cleanOpts); return c; });
  if(t.titleCol != null && !isSafeId(t.titleCol)) t.titleCol = '';
  t.rows = _arr(t.rows).filter(_obj).map(r => {
    _dropProto(r);
    if(!isSafeId(r.id)) r.id = mkId('r');
    if(r.docId != null && !isSafeId(r.docId)) r.docId = '';
    r.cells = _map(r.cells, _cleanValue);
    return r;
  });
  _cleanViewState(t, '_');
  ['createdAt','updatedAt'].forEach(k => _setIf(t, k, v => cleanDate(v) || '1970-01-01T00:00:00.000Z'));
  return t;
}
/* Clean a whole list. One odd record must never stop the rest from loading. */
function cleanAll(list, fn){
  const out = [];
  for(const r of _arr(list)){ try{ const c = fn(r); if(c) out.push(c); }catch(e){ console.warn('[security] skipped an unreadable record', e); } }
  return out;
}

/* ── Settings ── the folio_* values that arrive as JSON strings through sync, a backup
   or a shared folder. Returns the cleaned string, or null when it isn't usable. ── */
const _THEME_KEYS = ['bg','sur','sur2','bd','bd2','tx','mu','ac','go','gr','c_docs','re','pu'];
function cleanCfg(c){
  if(!_obj(c)) return {};
  _dropProto(c);
  const colors = o => _THEME_KEYS.forEach(k => { if(o[k] != null){ const v = cssColor(o[k], ''); if(v) o[k] = v; else delete o[k]; } });
  colors(c);
  _setIf(c, 'customSnapshot', v => { if(!_obj(v)) return null; const o = {}; _THEME_KEYS.forEach(k => { if(v[k] != null) o[k] = v[k]; }); colors(o); return o; });
  ['theme','font','filter','openMode'].forEach(k => _setIf(c, k, v => _token(v)));
  _setIf(c, 'zoom', v => String(_num(v, 0.5, 3, 1.1)));
  _setIf(c, 'navHidden', v => _map(v, x => !!x));
  _setIf(c, 'customFonts', v => _arr(v).filter(f => _obj(f) && /^cf_[A-Za-z0-9]{1,40}$/.test(f.key || '') && isSafeId(f.ref)).map(f => ({ key: f.key, name: _str(f.name), ref: f.ref })));
  return c;
}
const _prefMaps = o => { if(!_obj(o)) return {}; _dropProto(o); o.colors = _map(o.colors, v => cssColor(v, undefined)); o.hidden = _map(o.hidden, v => !!v); return o; };
const _SETTING_CLEANERS = {
  folio_cfg: cleanCfg,
  folio_home_doc: d => { if(!_obj(d)) return null; d.id = '__home__'; return cleanDoc(d); },
  folio_home_cfg: c => { if(!_obj(c)) return {}; _dropProto(c); const ok = k => /^(recent|favorites|notes)$/.test(k);
    _setIf(c, 'order', v => _arr(v).filter(ok)); _setIf(c, 'rows', v => _arr(v).map(r => _arr(r).filter(ok)));
    ['collapsed','hidden'].forEach(k => _setIf(c, k, v => _map(v, x => !!x))); _setIf(c, 'flex', v => _map(v, n => _num(n, 0.05, 100, 1))); return c; },
  folio_doc_cols: a => _arr(a).filter(c => _obj(c) && _token(c.id)).map(c => { const o = { id: c.id, name: _str(c.name), vis: !!c.vis }; if(c.fixed) o.fixed = true; return o; }),
  folio_tasks: a => _arr(a).filter(_obj).map(t => { _dropProto(t); if(!isSafeId(t.id)) t.id = mkId('tk'); t.title = _str(t.title); t.status = _str(t.status); return t; }),
  folio_trash: a => _arr(a).map(d => {
    const c = cleanDoc(d); if(!c || !_obj(c._trash)) return null;
    const t = _dropProto(c._trash); if(!isSafeId(t.batch)) return null;
    t.at = cleanDate(t.at) || new Date().toISOString(); t.root = !!t.root;
    if(t.row != null){
      const r = t.row, tmp = _obj(r) && isSafeId(r.tableId) && _obj(r.row) ? cleanTbl({ id: 't', columns: [], rows: [r.row] }) : null;
      if(tmp && tmp.rows[0]) t.row = { tableId: r.tableId, idx: _num(r.idx, 0, 1e7, 0), row: tmp.rows[0] }; else delete t.row;
    }
    return c;
  }).filter(Boolean),
  folio_versions: o => { const out = {}; if(_obj(o)) for(const id of Object.keys(o)){ if(!isSafeId(id)) continue;
    out[id] = _arr(o[id]).filter(v => _obj(v) && cleanDate(v.ts)).map(v => { const label = _str(v.label), ts = v.ts, had = v.label != null; v.id = id; const c = cleanDoc(v); delete c.id; c.ts = ts; if(had) c.label = label; return c; }); } return out; },
  folio_calprefs: _prefMaps, folio_taskprefs: _prefMaps,
};
function cleanSetting(key, value){
  if(typeof key !== 'string' || !/^folio_[a-z_]{1,40}$/.test(key) || typeof value !== 'string') return null;
  const fn = _SETTING_CLEANERS[key];
  if(!fn) return value.length <= 2e6 ? value : null;   // view state (sort order, collapsed ids): escaped where shown
  try{ const v = fn(JSON.parse(value)); return v == null ? null : JSON.stringify(v); }
  catch(e){ return null; }
}
/* One-time pass over settings saved before the app cleaned what it received. */
function cleanStoredSettings(){
  const FLAG = 'libreta_settings_cleaned';
  try{
    if(localStorage.getItem(FLAG) === '1') return;
    Object.keys(_SETTING_CLEANERS).forEach(k => {
      const v = localStorage.getItem(k); if(v == null) return;
      const c = cleanSetting(k, v);
      if(c !== null && c !== v) localStorage.setItem(k, c);
      else if(c === null) console.warn('[security] left an unreadable setting alone:', k);
    });
    localStorage.setItem(FLAG, '1');
  }catch(e){ console.warn('[security] settings pass failed', e); }
}

/* ── Files ── */
/* Types a browser would run as a document if the blob's address were opened in a tab.
   A blob: page shares this origin, so an HTML attachment there could read the notes. */
const _ACTIVE_TYPE = /(html|xml|svg|javascript|ecmascript|xsl)/i;
/* A copy of a stored blob that is safe to give an address. Images stay images; SVG has
   its scripts removed; anything else that could run becomes an inert download. The
   stored bytes are untouched, so saving the file still gives back the original. */
async function inertBlob(blob){
  const type = (blob && blob.type) || '';
  if(!_ACTIVE_TYPE.test(type)) return blob;
  if(/^image\/svg\+xml/i.test(type)){
    try{ return new Blob([sanitizeSvg(await blob.text())], { type: 'image/svg+xml' }); }catch(e){ /* unreadable → inert below */ }
  }
  return new Blob([blob], { type: 'application/octet-stream' });
}
function sanitizeSvg(text){
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  if(doc.querySelector('parsererror') || !doc.documentElement || doc.documentElement.localName !== 'svg') throw new Error('not an SVG');
  const BAD = new Set(['script','foreignobject','iframe','object','embed','audio','video','handler','listener','a','animate','set']);
  for(const el of Array.from(doc.querySelectorAll('*'))){
    const name = (el.localName || '').toLowerCase();
    if(name !== 'a' && BAD.has(name)){ el.remove(); continue; }
    for(const a of Array.from(el.attributes)){
      const n = a.name.toLowerCase(), v = a.value.replace(/[\x00-\x20]+/g, '').toLowerCase();
      if(n.startsWith('on') || ((n === 'href' || n.endsWith(':href')) && !/^(#|data:image\/(png|jpe?g|gif|webp))/.test(v))) el.removeAttribute(a.name);
    }
  }
  return new XMLSerializer().serializeToString(doc);
}
