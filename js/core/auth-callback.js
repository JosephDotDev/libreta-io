/* ═══════════════════════════════════════════════════════════════════════════
   FIRST THING ON THE PAGE  —  frame check, then sign-in callback clean-up
   Loaded synchronously in <head>, before any markup or other script.
═══════════════════════════════════════════════════════════════════════════ */
(function(){
  /* Another site could show the app inside an invisible frame and trick someone into
     clicking its buttons. GitHub Pages can't send the header that forbids framing and a
     <meta> policy can't express it, so stop here instead: nothing else gets to load. */
  var framed; try{ framed=window.top!==window.self; }catch(e){ framed=true; }
  if(framed){
    window.stop();
    document.documentElement.innerHTML='<body style="font:15px/1.6 system-ui,sans-serif;padding:32px;background:#0D0C0F;color:#E2DCD4">Libreta can’t run inside another page. <a target="_blank" rel="noopener" style="color:#4D88E8">Open Libreta</a></body>';
    document.querySelector('a').href=location.origin+location.pathname;
    throw new Error('Libreta does not run inside a frame');
  }

  /* Supabase returns to this page with a session in the URL fragment (emailed links) or a
     one-time code in the query (Google). Take the values and clean the address IN PLACE,
     with replaceState, so it never stays in the address bar, back/forward or history.
     js/cloud/sync.js decides what to do with them; nothing here is trusted. App routes use
     "#/…", so an auth fragment can't be confused with one. */
  function capture(){
    try{
      var h=location.hash||'', q=location.search||'';
      if(!/(^#|&)(access_token|refresh_token|error|error_description|error_code)=/.test(h) && !/[?&](code|error|error_description|error_code)=/.test(q)) return false;
      var hp=new URLSearchParams(h.replace(/^#/,'')), qp=new URLSearchParams(q.replace(/^\?/,'')), cb={};
      ['access_token','refresh_token','type','error','error_code','error_description'].forEach(function(k){ var v=hp.get(k)||qp.get(k); if(v) cb[k]=v; });
      if(qp.get('code')) cb.code=qp.get('code');
      ['code','error','error_code','error_description'].forEach(function(k){ qp.delete(k); });
      var rest=qp.toString();
      history.replaceState(history.state,'',location.pathname+(rest?'?'+rest:''));
      window.__libretaAuthCallback=cb;
      return true;
    }catch(e){ return false; }
  }
  capture();
  /* A callback can also arrive as an in-page fragment change (a link pasted into an open
     tab). Registered before the router's listener, so routing never sees the token. */
  window.addEventListener('hashchange',function(){ if(capture()) window.dispatchEvent(new Event('libreta:authcallback')); });
})();
