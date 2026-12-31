/* A sign-in callback that lands on the site root (Supabase falls back to its Site URL when
   the requested return address isn't allow-listed) is sent on to the app, which takes the
   values out of the address and checks them. location.replace swaps out this history entry,
   so an address holding a sign-in token doesn't linger in back/forward. */
(function(){
  try{
    var h=location.hash||'', q=location.search||'';
    if(/(^#|&)(access_token|refresh_token|error|error_description|error_code)=/.test(h) || /[?&](code|error|error_description|error_code)=/.test(q))
      location.replace('app/'+q+h);
  }catch(e){}
})();
