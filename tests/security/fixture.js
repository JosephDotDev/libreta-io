/* A workspace that uses every block type, property type and setting. text(name) supplies
   each user-writable string, so the same workspace can be built plain or hostile. */
'use strict';
const today = new Date().toISOString().slice(0, 10), now = new Date().toISOString();
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/* What an attacker would put in a field, by the place it might end up. */
const PAYLOADS = [
  `<img src=x onerror=__pwn()>`, `"><img src=x onerror=__pwn()>`, `');__pwn();//`, `&#39;);__pwn();//`, `&quot; onmouseover=&quot;__pwn()`,
  `" __evil="1`, `\\');__pwn();//`, `\u2028');__pwn()//`, `'-__pwn()-'`, `<svg onload=__pwn()>`, `</textarea></script><evil-tag>`,
  `<a href="javascript:__pwn()">x</a>`, `<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=x onerror=__pwn()&gt;">`,
  `<iframe srcdoc="<script>parent.__pwn()</script>"></iframe>`, `red;background:url(https://evil.example/x)`, `<p id="evil-id" class="cfg-panel" style="position:fixed">x</p>`,
  `<noscript><p title="</noscript><img src=x onerror=__pwn()>">`, `java\tscript:__pwn()`, `\${__pwn()}`, `__proto__`,
];

function workspace(text, opt = {}) {
  const any = opt.any || (() => undefined);                 // hostile value for fields a person can't type into
  const v = (n, good) => { const x = any(n); return x === undefined ? good : x; };
  const opts = p => [{ l: text(p + '.o1'), c: v(p + '.c1', '#4D88E8') }, { l: text(p + '.o2'), c: v(p + '.c2', '#5DC27A') }];
  const sel = opts('sel'), st = opts('st'), ms = opts('ms');
  const html = n => opt.html ? opt.html(n) : text(n);
  let n = 0; const b = (type, x) => Object.assign({ id: v('b.id', 'b_' + (++n)), type: v('b.type', type), content: html(type) }, x);
  const db = (view, x) => b('database', Object.assign({ tableId: 't_1', view, content: '', groupCol: 'c_st', dateCol: 'c_date', colorRules: [{ colId: 'c_sel', value: sel[0].l, color: v('cr', '#E05572') }], filters: [], sort: { colId: 'c_name', dir: 'asc' }, hiddenGroups: {}, groupCollapsed: {} }, x));
  const blocks = [
    ...['paragraph', 'h1', 'h2', 'h3', 'quote', 'bullet', 'numbered', 'alpha', 'code'].map(t => b(t)),
    b('todo', { checked: true }), b('divider', { content: '' }), b('callout', { icon: v('co.icon', '💡'), color: v('co.color', '#4D88E8'), bg: v('co.bg', 'var(--sur)') }),
    b('toggle', { open: true, children: [b('paragraph'), b('toggle', { open: true, children: [b('bullet')] })] }),
    b('columns', { content: '', cols: [[b('paragraph')], [b('image', { src: PNG, caption: text('cap') })]], widths: [0.5, 0.5] }),
    b('image', { src: v('img.src', PNG), caption: text('cap2'), w: v('img.w', 300) }), b('image', { src: v('img.src2', 'https://images.example/a.png'), caption: '' }),
    b('carousel', { images: [{ src: v('car.src', PNG), caption: text('carcap') }, { src: '', caption: '' }], fit: v('car.fit', 'cover') }),
    b('file', { fileName: text('file'), fileType: v('ftype', 'application/pdf'), fileSize: 1234, fileId: v('fid', '') , fileData: v('fdata', 'data:application/pdf;base64,JVBERi0=') }),
    b('math', { content: opt.html ? text('math') : 'a < b^2 & c' }), b('bookmark', { url: v('bm.url', 'https://example.com/a'), meta: { title: text('bm.t'), site: text('bm.s'), desc: text('bm.d'), image: v('bm.i', 'https://images.example/b.png'), favicon: v('bm.f', '') } }),
    b('youtube', { url: v('yt', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'), mode: 'embed', content: '' }), b('youtube', { url: 'https://youtu.be/dQw4w9WgXcQ', mode: 'bookmark', desc: text('ytd'), content: '', meta: { title: text('ytt'), author: text('yta'), thumb: v('ytth', 'https://i.ytimg.com/x.jpg') } }),
    b('page', { pageId: 'd_2', content: '' }), b('page', { pageId: v('pg', 'd_none'), content: '' }),
    b('grid', { content: '', grid: { rows: [[html('g1'), html('g2')], ['2', '=SUM(A2:A2)*2'], ['plain a < b', '=' + text('fx')]], header: true, headerCol: false, colW: [120, v('g.colw', 160)], colBg: [v('g.bg', 'blue'), null], rowBg: [null, 'gray', null], colAlign: ['center', v('g.al', 'right')], rowH: [null, 40, null] } }),
    db('table'), db('board'), db('calendar'), db('timeline'), db('table', { groupCol: 'c_sel' }),
  ];
  const props = p => [
    { id: v('p.id', p + '_1'), name: text('p1'), type: 'select', value: sel[0].l, options: sel }, { id: p + '_2', name: text('p2'), type: 'date', value: v('p.date', today) },
    { id: p + '_3', name: text('p3'), type: 'text', value: text('pv') }, { id: p + '_4', name: text('p4'), type: 'checkbox', value: true },
    { id: p + '_5', name: text('p5'), type: 'number', value: v('p.num', 42) }, { id: p + '_6', name: text('p6'), type: 'url', value: v('p.url', 'https://example.com') },
    { id: p + '_7', name: text('p7'), type: 'file', value: { name: text('pf'), type: v('p.ft', 'image/png'), size: 10, data: v('p.fd', PNG) } }, { id: p + '_8', name: text('p8'), type: v('p.type', 'text'), value: '' },
  ];
  const doc = (id, x) => Object.assign({ id, title: text(id), blocks: [b('paragraph')], props: props('p' + id), fmt: { font: v('fmt', 'lora'), width: v('w', 'focused') }, meta: { icon: v('icon', '📘'), cover: v('cover', 'cv:dusk'), coverPos: v('cpos', 40), wordCount: v('wc', 3), blockCount: 1, tags: [] }, createdAt: now, updatedAt: now }, x);
  const docs = [doc('d_1', { blocks }), doc('d_2', { meta: { icon: v('icon2', 'li:star:#E05572'), cover: v('cover2', PNG), parent: 'd_1' } }), doc('d_3', { meta: { icon: v('icon3', PNG), cover: v('cover3', 'https://images.example/c.png'), pinned: true } }), doc('d_4', { dbId: 't_1', rowId: 'r_1' })];
  const row = (id, x) => ({ id, docId: null, cells: Object.assign({ c_name: text(id), c_st: st[0].l, c_sel: sel[0].l, c_ms: [ms[0].l, ms[1].l], c_date: v('cell.date', today), c_text: text('ct'), c_num: v('cell.num', 3), c_cb: true, c_url: v('cell.url', 'https://example.com'), c_link: v('cell.link', 'https://example.com/x'), c_img: v('cell.img', PNG), c_doc: v('cell.doc', 'd_2') }, x) });
  const col = (id, type, x) => Object.assign({ id: v('col.id', id), name: text(id), type: v('col.type', type) }, x);
  const tbl = { id: 't_1', name: text('tbl'), icon: v('ticon', '🗂'), titleCol: 'c_name', columns: [{ id: 'c_name', name: text('c0'), type: 'text' }, { id: 'c_st', name: text('c1'), type: 'status', options: st }, { id: 'c_sel', name: text('c2'), type: 'select', options: sel }, { id: 'c_ms', name: text('c3'), type: 'multiselect', options: ms }, { id: 'c_date', name: text('c4'), type: 'date' }, { id: 'c_cb', name: text('c5'), type: 'checkbox' }, col('c_text', 'text'), col('c_num', 'number'), col('c_url', 'url'), col('c_link', 'link'), col('c_img', 'image'), col('c_doc', 'document')],
    rows: [row('r_1', {}), row('r_2', { c_st: st[1].l, c_sel: '' }), row('r_3', { c_st: '' })], createdAt: now, updatedAt: now };
  tbl.rows[0].docId = 'd_4';
  const settings = {
    folio_cfg: { theme: v('theme', 'custom'), customSnapshot: { bg: v('cs', '#111111'), sur: '#222222', sur2: '#333333', bd: '#444444', bd2: '#555555', tx: '#eeeeee', mu: '#999999', ac: v('ac', '#E05572'), go: '#D4A83C' }, zoom: v('zoom', '1.1'), filter: v('filter', 'none'), customFonts: [{ key: v('cf', 'cf_abc'), name: text('font'), ref: v('cfref', 'img_font1') }] },
    folio_home_doc: Object.assign(doc('__home__', { titleHidden: false }), {}),
    folio_home_cfg: { order: ['recent', 'favorites', v('hk', 'notes')], collapsed: {} },
    folio_doc_cols: [{ id: 'title', name: text('dc'), vis: true, fixed: true }, { id: v('dcid', 'updatedAt'), name: text('dc2'), vis: true }],
    folio_tasks: [{ id: v('tk', 'tk_1'), title: text('task'), status: text('tstatus'), createdAt: now }],
    folio_trash: [Object.assign(doc('d_tr', {}), { _trash: { batch: v('batch', 'x_1'), at: now, root: true } })],
    folio_versions: { d_1: [{ title: text('ver'), blocks: [b('paragraph'), b('callout', { icon: v('vi', '💡') }), b('todo')], props: [], meta: { icon: v('vi2', '📘') }, fmt: {}, ts: now, label: text('vl') }] },
    folio_calprefs: { colors: { t_1: v('cp', '#4D88E8') }, hidden: {} },
  };
  const strs = {}; for (const k in settings) strs[k] = JSON.stringify(settings[k]);
  return { docs, tables: [tbl], settings: strs };
}
module.exports = { workspace, PAYLOADS, PNG, now, today };
