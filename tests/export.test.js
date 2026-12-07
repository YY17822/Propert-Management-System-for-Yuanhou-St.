// 備份與匯出：設定頁的「匯出備份（JSON）」「匯出 Excel」
//   node tests/export.test.js   （需要 jsdom；讀回 Excel 檢查內容要 exceljs：npm install exceljs@4.4.0）
const {JSDOM}=require('jsdom'); const ExcelJS=require('exceljs'); const serve=require('./serve'), path=require('path');
let ok=true; const check=(name,cond,extra='')=>{ console.log((cond?'  ✔ ':'  ✘ ')+name, extra); if(!cond) ok=false; };
(async()=>{
  const S=await serve(path.resolve(__dirname,'..')); const downloads=[], alerts=[];
  const dom=await JSDOM.fromURL(S.url('index.html'),{runScripts:'dangerously',resources:'usable',beforeParse(w){
    let c=1790000000000; const RD=w.Date, FIX=new RD(2026,11,6,12,0,0).getTime();
    w.Date=class extends RD{ constructor(...a){ if(a.length) super(...a); else super(FIX); } static now(){ return ++c; } };
    w.confirm=()=>true; w.alert=m=>alerts.push(m); w.indexedDB={open(){return {}}}; w.HTMLElement.prototype.getBoundingClientRect=()=>({top:0});
    w.URL.createObjectURL=b=>{ downloads.push(b); return 'blob:x'; }; w.URL.revokeObjectURL=()=>{}; }});
  await new Promise(r=>dom.window.addEventListener('load',r)); await dom.window.appReady; const w=dom.window;
  w.eval("var click=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true}));");
  w.eval("loadSample(); currentPage='settings'; render()");
  const readBlob=(b,how)=>new Promise(r=>{ const fr=new w.FileReader(); fr.onload=()=>r(fr.result); fr[how](b); });
  const txt=s=>{ const e=w.document.querySelector(s); return e?e.textContent.replace(/\s+/g,' '):''; };
  check('設定頁有「備份與匯出」兩個按鈕', !!w.document.querySelector('[data-act="exportJson"]') && !!w.document.querySelector('[data-act="exportExcel"]') && txt('#view').includes('備份與匯出'));

  console.log('\n【JSON】');
  w.eval("click('[data-act=\"exportJson\"]')");
  const jb=JSON.parse(await readBlob(downloads[0],'readAsText'));
  check('下載一個 JSON：附版本號、匯出時間、每一張資料表', jb.version===w.eval('APP_VERSION') && !!jb.exportedAt && jb.tables.payments.length===w.eval('data.payments.length') && jb.tables.readings.length>0, Object.keys(jb.tables).length+' 張表');
  check('下載後提示怎麼保存', alerts.some(a=>a.includes('雲端硬碟')));

  console.log('\n【Excel】');
  w.eval("click('[data-act=\"exportExcel\"]')");
  for(let i=0;i<100 && downloads.length<2;i++) await new Promise(r=>setTimeout(r,100));
  check('下載一個 .xlsx', downloads.length===2 && downloads[1].type.includes('spreadsheetml'), alerts.filter(a=>a.includes('失敗')).join());
  const xbuf=Buffer.from(await readBlob(downloads[1],'readAsArrayBuffer'));
  if(process.env.SAVE_XLSX) require('fs').writeFileSync(process.env.SAVE_XLSX, xbuf);   // 想看產生的檔案：SAVE_XLSX=檔名 node tests/export.test.js
  const wb=new ExcelJS.Workbook(); await wb.xlsx.load(xbuf);
  const names=wb.worksheets.map(s=>s.name);
  check('工作表：說明、帳款總覽、應收明細、每月收支（權責／現金），再加每一張原始資料表', ['說明','帳款總覽','應收明細','每月收支（權責）','每月收支（現金）','房客','租約','收款','抄表','設定與其他'].every(n=>names.includes(n)), names.join('、'));
  const rowsOf=n=>{ const out=[]; wb.getWorksheet(n).eachRow(r=>out.push(r.values.slice(1))); return out; };
  const ov=rowsOf('帳款總覽'), wang=ov.find(r=>r[1]==='王小明');
  check('帳款總覽：王小明尚欠 8,175（和程式一樣）', wang && wang[5]===w.eval("accountOf(data.tenants.find(t=>t.id==='s1')).balance"), JSON.stringify(wang));
  const det=rowsOf('應收明細').filter(r=>r[0]==='王小明');
  check('應收明細：王小明每一筆應收都在', det.length===w.eval("accountOf(data.tenants.find(t=>t.id==='s1')).items.length"), det.length+' 筆');
  const pay=rowsOf('收款');
  check('收款表：標題有中文、筆數和程式一樣', String(pay[0][0]).startsWith('編號') && pay.length-1===w.eval('data.payments.length'));
  const mon=rowsOf('每月收支（權責）');
  check('每月收支：算到今天為止、淨額＝收入－支出', mon.length>1 && mon.slice(1).every(r=>r[0]<='2026-12' && r[r.length-1]===r[4]-r[r.length-2]), mon.length-1+' 個月');
  check('金額欄是數字（千分位格式）', typeof wang[3]==='number' && wb.getWorksheet('帳款總覽').getColumn(4).numFmt==='#,##0');

  console.log('\n【從備份還原】');
  const jsonText=await readBlob(downloads[0],'readAsText'), backupTables=JSON.stringify(JSON.parse(jsonText).tables);
  const restoreFrom=async(text,name='備份.json')=>{ w.eval('window.__f=null'); w.__f=new w.File([text],name,{type:'application/json'}); await w.eval('readRestoreFile(__f)'); };
  // 先把資料改亂：刪掉王小明的收款、新增一位房客、改設定
  w.eval("data.payments=data.payments.filter(p=>p.tenantId!=='s1'); data.tenants.push({id:'ZZ',name:'多出來的人'}); data.settings.bankName='改過'; save(); currentPage='settings'; render()");
  await w.eval('flushSave()');
  check('設定頁有「從備份還原」', !!w.document.querySelector('[data-act="restoreBackup"]') && !!w.document.querySelector('#restoreFile'));
  alerts.length=0; await restoreFrom('這不是 JSON');
  check('不是 JSON → 擋下', alerts.some(a=>a.includes('不是正確的備份檔')), alerts[0]);
  alerts.length=0; await restoreFrom(JSON.stringify({app:'園後街套房管理',tables:{payments:[{id:'x',tenantId:'s1',date:'2026-01-01',amount:'abc'}]}}));
  check('內容不合理（金額不是數字）→ 擋下，說明哪一筆', alerts.some(a=>a.includes('收款') && a.includes('不是數字')), alerts[0]);
  alerts.length=0; await restoreFrom(jsonText,'套房管理備份_測試.json');
  const box=txt('#modalBox');
  check('確認視窗：檔名、備份時間、版本，每張表「備份／目前」的筆數', box.includes('套房管理備份_測試.json') && box.includes('程式版本：v') && /收款\s*\d+\s*\d+\s*多 \d+ 筆/.test(box) && /房客\s*\d+\s*\d+\s*少 1 筆/.test(box), box.match(/收款[^房]*/)?.[0]);
  check('有「匯出目前的備份」按鈕', !!w.document.querySelector('#modalBox [data-act="exportJson"]'));
  let lastConfirm=''; w.confirm=m=>{ lastConfirm=m; return true; };
  w.eval("click('[data-act=\"doRestore\"]')"); for(let i=0;i<50 && !alerts.some(a=>a.includes('已從')); i++) await new Promise(r=>setTimeout(r,50));
  check('最後再確認一次，還原完成', lastConfirm.includes('最後確認') && alerts.some(a=>a.includes('已從「套房管理備份_測試.json」還原')));
  check('還原後資料和備份一模一樣（收款回來了、多出來的人不見了、設定還原）', JSON.stringify(w.eval('toTables(data)'))===backupTables && !w.eval("data.tenants.some(t=>t.id==='ZZ')") && w.eval('data.settings.bankName')!=='改過');
  await w.eval('flushSave()');
  const store={}; for(let i=0;i<w.localStorage.length;i++){ const k=w.localStorage.key(i); store[k]=w.localStorage.getItem(k); }
  const dom2=await JSDOM.fromURL(S.url('index.html'),{runScripts:'dangerously',resources:'usable',beforeParse(w2){ w2.alert=()=>{}; w2.indexedDB={open(){return {}}}; for(const [k,v] of Object.entries(store)) w2.localStorage.setItem(k,v); }});
  await new Promise(r=>dom2.window.addEventListener('load',r)); await dom2.window.appReady;
  check('重新開啟程式，讀到的也是還原後的資料', JSON.stringify(dom2.window.eval('toTables(data)'))===backupTables);
  console.log(ok?'\n全部通過':'\n有失敗'); S.close(); process.exit(ok?0:1);
})();
