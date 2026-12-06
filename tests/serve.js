// 小型靜態網站：讓 jsdom 用 http:// 開頁面（file:// 沒有 localStorage）
const http=require('http'), fs=require('fs'), path=require('path');
module.exports = root => new Promise(res => {
  const srv=http.createServer((q,r)=>{ const f=path.join(root, decodeURIComponent(q.url.split('?')[0])); fs.readFile(f,(e,b)=>{ if(e){r.writeHead(404);r.end();return;}
    r.writeHead(200,{'Content-Type': f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html; charset=utf-8'}); r.end(b); }); });
  srv.listen(0,()=>res({url:p=>`http://127.0.0.1:${srv.address().port}/${p}`, close:()=>srv.close()}));
});
