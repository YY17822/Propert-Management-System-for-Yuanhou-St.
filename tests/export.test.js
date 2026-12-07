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
  console.log(ok?'\n全部通過':'\n有失敗'); S.close(); process.exit(ok?0:1);
})();
