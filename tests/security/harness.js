/* Runs the app from this checkout in a real browser, entirely offline: a local file server,
   a stand-in for the sync server, and every other address blocked and recorded. */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); }
catch (e) {
  console.error('These tests need Playwright:\n  npm install --no-save playwright && npx playwright install chromium');
  process.exit(2);
}
const ROOT = process.env.LIBRETA_ROOT || path.resolve(__dirname, '..', '..');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/json' };

function serve() {
  return new Promise(done => {
    const s = http.createServer((q, w) => {
      let p = path.normalize(decodeURIComponent(q.url.split('?')[0])).replace(/^([/\\]|\.\.)+/, '');
      if (!p) p = 'index.html';
      // The published site has the landing page at / and the app at /app/.
      if (p === 'landing/') p = 'landing.html'; else if (p.startsWith('landing/app/')) p = p.slice(12) || 'index.html'; else if (p.startsWith('landing/')) p = p.slice(8);
      fs.readFile(path.join(ROOT, p), (e, d) => {
        if (e) { w.statusCode = 404; return w.end(); }
        w.setHeader('Content-Type', TYPES[path.extname(p)] || 'application/octet-stream');
        w.end(d);
      });
    }).listen(0, '127.0.0.1', () => done({ close: () => s.close(), url: 'http://localhost:' + s.address().port }));
  });
}

/* A stand-in for supabase-js. Accounts are { token: {id,email} }; an OAuth code only
   works for a client that started the sign-in and so holds the matching secret. */
const FAKE_SUPABASE = `window.supabase={createClient(u,k,o){
  const opt=(o&&o.auth)||{}, store=opt.storage||localStorage, KEY='fake-'+(opt.storageKey||'main');
  const users=JSON.parse(localStorage.getItem('__users')||'{}'), log=n=>{const a=JSON.parse(localStorage.getItem('__log')||'[]');a.push(n);localStorage.setItem('__log',JSON.stringify(a))};
  const sess=t=>users[t]?{access_token:t,refresh_token:'r-'+t,user:users[t]}:null;
  const auth={
    getSession:async()=>({data:{session:sess(store.getItem(KEY))}}),
    getUser:async t=>users[t]?{data:{user:users[t]},error:null}:{data:{user:null},error:{message:'bad token'}},
    setSession:async({access_token:t})=>{ if(!users[t]) return {data:{},error:{message:'bad token'}}; store.setItem(KEY,t); log('setSession:'+users[t].email); return {data:{session:sess(t)},error:null}; },
    signInWithOAuth:async({options})=>{ if(opt.flowType==='pkce') store.setItem(opt.storageKey+'-code-verifier','mine'); log('oauth:'+(opt.flowType||'implicit')); return {data:{url:'https://accounts.example/?to='+options.redirectTo},error:null}; },
    exchangeCodeForSession:async c=>{ const v=store.getItem(opt.storageKey+'-code-verifier'); log('exchange:'+(v||'none')); if(v!=='mine'||!users[c]) return {data:{session:null},error:{message:'code verifier mismatch'}}; return {data:{session:sess(c)},error:null}; },
    signInWithOtp:async()=>({error:null}), resetPasswordForEmail:async()=>({error:null}),
    signInWithPassword:async({email})=>{ const t=Object.keys(users).find(t=>users[t].email===email); if(!t) return {data:{},error:{message:'no'}}; store.setItem(KEY,t); return {data:{session:sess(t)},error:null}; },
    updateUser:async()=>({data:{user:users[store.getItem(KEY)]},error:null}),
    signOut:async a=>{ log('signOut:'+((a&&a.scope)||'global')); if(!a||a.scope!=='others') store.removeItem(KEY); return {error:null}; },
  };
  const bucket={ upload:async(p,b)=>({error:await __put(p,await b.text())?null:{message:'no'}}), createSignedUrl:async()=>({error:{}}),
    download:async p=>{const t=await __get(p);return t==null?{error:{message:'404'}}:{data:new Blob([t])}}, list:async()=>({data:[]}), remove:async()=>({error:null}) };
  const chan={on(a,b,f){window.__pulse=f;return chan},subscribe(){return chan},send(){}};
  return {auth,storage:{from:()=>bucket},channel:()=>chan,removeChannel(){}};
}};`;

/* open(): a fresh browser profile with the app booted.
   opts: path, local {key:value}, users {token:{id,email}}, cloud Map, real (use the real supabase-js), boot:false */
async function open(browser, url, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 850 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const outside = [], errors = [], popups = [];
  await ctx.addInitScript(([local, users]) => {
    window.__pwned = 0; window.__pwn = () => { window.__pwned++; return 1; };
    if (window.top !== window.self || localStorage.getItem('__seeded')) return;
    localStorage.setItem('__seeded', '1'); localStorage.setItem('libreta_onboarded', '1');
    localStorage.setItem('__users', JSON.stringify(users));
    for (const k in local) localStorage.setItem(k, local[k]);
  }, [opts.local || {}, opts.users || {}]);
  const cloud = opts.cloud || new Map();
  await ctx.exposeFunction('__put', (p, t) => { cloud.set(p, t); return true; });
  await ctx.exposeFunction('__get', p => (cloud.has(p) ? cloud.get(p) : null));
  await ctx.route(u => u.origin !== url && /^https?:/.test(u.protocol), r => { outside.push(r.request().url()); return opts.answer ? opts.answer(r) : r.abort(); });
  if (!opts.real) await ctx.route('**/js/vendor/supabase.js', r => r.fulfill({ contentType: 'text/javascript', body: FAKE_SUPABASE }));
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.stack.split('\n').slice(0, 3).join(' | ')));
  page.ready = () => page.waitForFunction(() => typeof S !== 'undefined' && document.body.dataset.view && DB._ready && !document.getElementById('auth-gate'), null, { timeout: 10000 });
  page.go = async p => { await page.goto(url + p); };
  await page.go(opts.path || '/index.html');
  if (opts.boot !== false) await page.ready();
  return { ctx, page, outside, errors, popups, cloud, url };
}

/* Signs that injected markup or script got through: did any payload run, and is there a
   handler, link or element on the page that a payload created? */
async function inspect(page) {
  const r = await page.evaluate(() => {
    const handlers = [], bad = [];
    for (const el of document.querySelectorAll('*')) {
      for (const a of el.attributes) {
        if (/^on/i.test(a.name)) handlers.push(a.value);
        else if (/^(href|src|action|formaction|xlink:href)$/i.test(a.name) && /^\s*(javascript|vbscript|data:text)/i.test(a.value)) bad.push(el.tagName + ' ' + a.name + '=' + a.value.slice(0, 60));
        if (/^(__evil|onpwn)/i.test(a.name)) bad.push('attribute ' + a.name + ' on ' + el.tagName);
      }
      if (el.tagName === 'EVIL-TAG' || el.id === 'evil-id') bad.push('element ' + el.outerHTML.slice(0, 80));
      const st = el.getAttribute('style') || ''; if (/evil\.example/.test(st)) bad.push('style ' + st.slice(0, 80));
    }
    return { ran: window.__pwned, handlers: [...new Set(handlers)], bad };
  });
  const problems = r.bad;
  if (r.ran) problems.push('a payload ran ' + r.ran + ' time(s)');
  for (const h of r.handlers) {
    try { new Function('event', h); } catch (e) { problems.push('broken handler: ' + h.slice(0, 120)); continue; }
    const code = h.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g, "''");
    if (/__pwn/.test(code)) problems.push('payload is live code in a handler: ' + h.slice(0, 120));
  }
  return problems;
}
module.exports = { chromium, serve, open, inspect, ROOT };
