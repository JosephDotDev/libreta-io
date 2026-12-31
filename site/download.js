/* Behaviour for download.html. A separate file so the page's content security policy can
   refuse every inline script. */
var nav=document.getElementById('nav');
var onScroll=function(){ nav.classList.toggle('scrolled', window.scrollY>8); };
window.addEventListener('scroll', onScroll, {passive:true}); onScroll();
document.getElementById('yr').textContent='© '+new Date().getFullYear();

/* Fill every file row from the latest GitHub release, mark the visitor's own
   platform, and offer one recommended download at the top. If GitHub can't be
   reached (or there is no release yet) the rows keep pointing at the Releases page. */
(function(){
  var REPO='JosephDotDev/libreta-io';
  var RELEASES='https://github.com/'+REPO+'/releases';
  var MATCH={ macArm:/aarch64.*\.dmg$/i, macX64:/x64.*\.dmg$/i, winExe:/-setup\.exe$/i, winMsi:/\.msi$/i, appimage:/\.AppImage$/i, deb:/\.deb$/i, rpm:/\.rpm$/i, apk:/\.apk$/i };
  var meta=document.getElementById('dl-meta');
  function esc(t){ return String(t).replace(/[&<>"]/g,function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
  /* The page only ever offers files hosted on this project's GitHub releases. */
  function fromGitHub(a){ return a&&String(a.browser_download_url||'').indexOf('https://github.com/'+REPO+'/releases/download/')===0; }
  function mb(n){ return n?(Math.round(n/1048576*10)/10)+' MB':''; }
  function detectOS(){
    var ua=navigator.userAgent||'';
    if(/Android/i.test(ua)) return 'android';
    if(/iPhone|iPad|iPod/i.test(ua)) return 'ios';
    if(/Macintosh|Mac OS X/i.test(ua)) return 'mac';
    if(/Windows/i.test(ua)) return 'win';
    if(/Linux|X11|CrOS/i.test(ua)) return 'linux';
    return null;
  }
  function macArch(){
    return new Promise(function(done){
      try{
        if(navigator.userAgentData&&navigator.userAgentData.getHighEntropyValues){
          return navigator.userAgentData.getHighEntropyValues(['architecture']).then(function(v){ done(v.architecture==='x86'?'x64':'arm64'); }).catch(function(){ done(glGuess()); });
        }
      }catch(e){}
      done(glGuess());
    });
    function glGuess(){
      try{ var gl=document.createElement('canvas').getContext('webgl'); var ext=gl&&gl.getExtension('WEBGL_debug_renderer_info'); var r=ext?String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)):''; if(/Intel|AMD|Radeon/i.test(r)) return 'x64'; }catch(e){}
      return 'arm64';
    }
  }
  var os=detectOS();
  if(os==='mac'||os==='win'||os==='linux'||os==='android'){ var card=document.querySelector('.pcard[data-os="'+os+'"]'); if(card) card.classList.add('is-you'); }

  fetch('https://api.github.com/repos/'+REPO+'/releases/latest',{headers:{'Accept':'application/vnd.github+json'}})
    .then(function(r){ return r.ok?r.json():null; })
    .then(function(rel){
      if(!rel||!rel.assets||!rel.assets.length){ offline(); return; }
      rel.assets=rel.assets.filter(fromGitHub);
      var found={};
      Object.keys(MATCH).forEach(function(k){ for(var i=0;i<rel.assets.length;i++){ if(MATCH[k].test(rel.assets[i].name)){ found[k]=rel.assets[i]; break; } } });
      var date=rel.published_at?new Date(rel.published_at).toLocaleDateString(undefined,{year:'numeric',month:'long',day:'numeric'}):'';
      meta.innerHTML='Latest version <b>'+esc(rel.tag_name||'')+'</b>'+(date?' · released '+esc(date):'')+' · <a href="'+RELEASES+'">release notes</a>';
      if(rel.html_url) document.getElementById('notes-link').href=RELEASES;
      document.querySelectorAll('[data-asset]').forEach(function(a){
        var f=found[a.getAttribute('data-asset')];
        if(f){ a.href=f.browser_download_url; a.classList.remove('pending'); var sz=document.querySelector('[data-size="'+a.getAttribute('data-asset')+'"]'); if(sz&&f.size) sz.textContent=sz.textContent+' · '+mb(f.size); }
        else { a.classList.remove('pending'); a.textContent='On GitHub'; a.classList.remove('btn-primary'); a.classList.add('btn-ghost'); }
      });
      // One recommended download for the visitor's own system.
      function reco(file,title,sub){
        if(!file) return;
        document.getElementById('reco-title').textContent=title;
        document.getElementById('reco-sub').textContent=sub+' · '+esc(rel.tag_name||'')+' · '+mb(file.size);
        var b=document.getElementById('reco-btn'); b.href=file.browser_download_url; b.textContent='Download '+esc(file.name);
        document.getElementById('dl-reco').hidden=false;
      }
      if(os==='mac'&&(found.macArm||found.macX64)){
        macArch().then(function(arch){ var f=(arch==='x64'?found.macX64:found.macArm)||found.macArm||found.macX64; reco(f,'Recommended for this Mac', f===found.macArm?'Apple Silicon':'Intel'); });
      } else if(os==='win'&&found.winExe){ reco(found.winExe,'Recommended for this PC','Windows installer'); }
      else if(os==='linux'&&found.appimage){ reco(found.appimage,'Recommended for this system','AppImage — runs on any distribution'); }
      else if(os==='android'&&found.apk){ reco(found.apk,'Recommended for this phone','Android APK'); }
    })
    .catch(offline);
  /* No release yet, or GitHub unreachable: say so, and turn every row into a plain
     link to the Releases page so nothing on the page is a dead end. */
  function offline(){
    meta.innerHTML='Couldn\'t load the version list — every file is on the <a href="'+RELEASES+'">GitHub Releases page</a>.';
    document.querySelectorAll('[data-asset]').forEach(function(a){ a.classList.remove('pending'); a.href=RELEASES; a.textContent='On GitHub'; });
  }
})();
