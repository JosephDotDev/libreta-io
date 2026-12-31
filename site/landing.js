/* Behaviour for landing.html. A separate file so the page's content security policy can
   refuse every inline script. */
// Add a border to the nav once the page scrolls.
var nav=document.getElementById('nav');
var onScroll=function(){ nav.classList.toggle('scrolled', window.scrollY>8); };
window.addEventListener('scroll', onScroll, {passive:true}); onScroll();
document.getElementById('yr').textContent='© '+new Date().getFullYear();

/* ── Direct downloads ──────────────────────────────────────────────────────
   Every Download button starts out pointing at download.html (which lists every
   file and always works). If we can read the latest release from GitHub's public API and
   recognise the visitor's OS, the buttons become a direct link to the right
   installer and the note underneath names the file, its version and size, with
   the other platforms one click away. Anything unexpected (no release yet, API
   rate-limited, unknown OS, a phone) leaves the safe default in place. */
(function(){
  var REPO='JosephDotDev/libreta-io';
  var ALL='download.html';   // the downloads page: every platform, install steps
  var btns=document.querySelectorAll('.js-dl');
  var notes=document.querySelectorAll('.js-dl-note');
  if(!btns.length||!window.fetch) return;

  function detectOS(){
    var ua=navigator.userAgent||'';
    if(/Android/i.test(ua)) return 'android';
    if(/iPhone|iPad|iPod/i.test(ua)) return 'mobile';
    if(/Macintosh|Mac OS X/i.test(ua)) return 'mac';
    if(/Windows/i.test(ua)) return 'win';
    if(/Linux|X11|CrOS/i.test(ua)) return 'linux';
    return null;
  }
  /* Apple Silicon vs Intel. Chromium exposes it; Safari does not, so fall back to
     the GPU name, then to Apple Silicon (the Intel build is offered right beside). */
  function macArch(){
    return new Promise(function(done){
      try{
        if(navigator.userAgentData&&navigator.userAgentData.getHighEntropyValues){
          return navigator.userAgentData.getHighEntropyValues(['architecture']).then(function(v){
            done(v.architecture==='x86'?'x64':'arm64');
          }).catch(function(){ done(glGuess()); });
        }
      }catch(e){}
      done(glGuess());
    });
    function glGuess(){
      try{
        var gl=document.createElement('canvas').getContext('webgl');
        var ext=gl&&gl.getExtension('WEBGL_debug_renderer_info');
        var r=ext?String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)):'';
        if(/Intel|AMD|Radeon/i.test(r)) return 'x64';
      }catch(e){}
      return 'arm64';
    }
  }
  function pick(assets,re){ for(var i=0;i<assets.length;i++){ if(re.test(assets[i].name)) return assets[i]; } return null; }
  /* The page only ever offers files hosted on this project's GitHub releases. */
  function fromGitHub(a){ return a&&String(a.browser_download_url||'').indexOf('https://github.com/'+REPO+'/releases/download/')===0; }
  function mb(n){ return n?(Math.round(n/1048576*10)/10)+' MB':''; }
  function esc(t){ return String(t).replace(/[&<>"]/g,function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
  function link(a,label){ return a?'<a href="'+esc(a.browser_download_url)+'">'+esc(label)+'</a>':''; }
  function setButtons(url,label){
    for(var i=0;i<btns.length;i++){
      btns[i].href=url;
      if(label&&btns[i].classList.contains('js-dl-label')){
        for(var n=btns[i].firstChild;n;n=n.nextSibling){ if(n.nodeType===3&&n.nodeValue.trim()){ n.nodeValue=label+' '; break; } }
      }
    }
  }
  function setNotes(html){ for(var i=0;i<notes.length;i++) notes[i].innerHTML=html; }

  fetch('https://api.github.com/repos/'+REPO+'/releases/latest',{headers:{'Accept':'application/vnd.github+json'}})
    .then(function(r){ return r.ok?r.json():null; })
    .then(function(rel){
      if(!rel||!rel.assets||!rel.assets.length) return;
      var A=rel.assets.filter(fromGitHub), ver=rel.tag_name||'';
      var f={
        macArm: pick(A,/aarch64.*\.dmg$/i), macX64: pick(A,/x64.*\.dmg$/i),
        win: pick(A,/-setup\.exe$/i)||pick(A,/\.msi$/i),
        appimage: pick(A,/\.AppImage$/i), deb: pick(A,/\.deb$/i), rpm: pick(A,/\.rpm$/i),
        apk: pick(A,/\.apk$/i)
      };
      var all=' · <a href="'+ALL+'">All downloads</a>';
      var os=detectOS();
      if(os==='mac'&&(f.macArm||f.macX64)){
        return macArch().then(function(arch){
          var main=(arch==='x64'?f.macX64:f.macArm)||f.macArm||f.macX64;
          var other=main===f.macArm?f.macX64:f.macArm;
          var isArm=main===f.macArm;
          setButtons(main.browser_download_url,'Download for macOS');
          setNotes('macOS ('+(isArm?'Apple Silicon':'Intel')+') · '+esc(ver)+' · '+mb(main.size)
            +(other?' · '+link(other,isArm?'Intel Mac?':'Apple Silicon Mac?'):'')+all);
        });
      }
      if(os==='win'&&f.win){
        setButtons(f.win.browser_download_url,'Download for Windows');
        setNotes('Windows 10/11 · '+esc(ver)+' · '+mb(f.win.size)+all);
        return;
      }
      if(os==='linux'&&(f.appimage||f.deb||f.rpm)){
        var main=f.appimage||f.deb||f.rpm;
        setButtons(main.browser_download_url,'Download for Linux');
        var alts=[]; if(f.deb&&f.deb!==main) alts.push(link(f.deb,'.deb')); if(f.rpm&&f.rpm!==main) alts.push(link(f.rpm,'.rpm'));
        setNotes('Linux ('+(main===f.appimage?'AppImage':main===f.deb?'.deb':'.rpm')+') · '+esc(ver)+' · '+mb(main.size)
          +(alts.length?' · also '+alts.join(' / '):'')+all);
        return;
      }
      if(os==='android'&&f.apk){
        setButtons(f.apk.browser_download_url,'Download for Android');
        setNotes('Android · '+esc(ver)+' · '+mb(f.apk.size)+all);
        return;
      }
      // iPhone, iPad or unknown OS: keep the downloads page, just say what exists.
      setNotes(esc(ver)+' for macOS, Windows, Linux &amp; Android'+all);
    })
    .catch(function(){ /* keep the default links */ });
})();
