// 儲存層測試：重新開啟（存→讀）、舊格式轉換、只存變動的部分
const {JSDOM,VirtualConsole}=require('jsdom');
const NEW=process.argv[2], OLD=process.argv[3];
async function boot(file, store={}){
  const errs=[]; const vc=new VirtualConsole(); vc.on('jsdomError',e=>errs.push(String(e.message||e)));
  const dom=await JSDOM.fromURL(file,{runScripts:'dangerously',resources:'usable',virtualConsole:vc,beforeParse(w){
    let c=1790000000000; w.Date.now=()=>++c; w.confirm=()=>true; w.alert=m=>{}; w.prompt=()=>'0';
    w.indexedDB={open(){return {}}}; w.HTMLElement.prototype.getBoundingClientRect=()=>({top:0});
    for(const [k,v] of Object.entries(store)) w.localStorage.setItem(k,v); }});
  await new Promise(r=>{ if(dom.window.document.readyState==='complete') r(); else dom.window.addEventListener('load',r); });
  if(dom.window.appReady) await dom.window.appReady;
  const w=dom.window; w.eval("var click=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true}));");
  return {w, errs};
}
const dump=w=>{ const o={}; for(let i=0;i<w.localStorage.length;i++){ const k=w.localStorage.key(i); o[k]=w.localStorage.getItem(k);} return o; };
const dropEmptyMeters=d=>{ d=JSON.parse(JSON.stringify(d)); ['meters','waterMeters'].forEach(k=>{ for(const r in d[k]||{}){ const m=d[k][r]; if((m.initial===''||m.initial==null)&&!m.initialDate&&!(m.readings||[]).length) delete d[k][r]; } }); return d; };
const canon=x=>JSON.stringify(dropEmptyMeters(x),(k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const PAGES=['room','tenant','meter','water','account','equip','maint','opex','bills','report','recon','notebook','settings'];
const screens=w=>{ const out=[]; for(const p of PAGES){ w.eval(`currentPage='${p}';render()`); out.push(w.document.getElementById('view').innerHTML); }
  for(const id of w.eval("data.tenants.map(t=>t.id)")){ w.eval(`openAccount('${id}')`); out.push(w.document.getElementById('modalBox').innerHTML); } return out; };
const MUTATE=[
 "loadSample()",
 "currentPage='room';render(); click('[data-act=\"removeFromRoom\"][data-room=\"101\"]'); $('#mo_date').value='2026-11-15'; click('[data-act=\"doRemoveFromRoom\"]')",
 "openAccount('s1'); $('#p_amount').value='5000'; $('#p_deposit').value=''; click('[data-act=\"addPayment\"]')",
 "(()=>{ if(typeof openTerminateLease==='function'){ data.tenants.push({id:'N',name:'取消的人'}); data.leases.push({id:'LN',tenantId:'N',roomId:'',startDate:'2026-11-20',endDate:'2027-11-19',rent:7000,payCycle:'month',deposit:14000,rateChanges:[],rentAdjust:{}}); save(); openTerminateLease('N'); $('#tm_date').value='2026-11-19'; $('#tm_fee').value='3000'; click('[data-act=\"doTerminateLease\"]'); } else { data.tenants.push({id:'N',name:'取消的人',startDate:'2026-11-20',endDate:'2027-11-19',rent:7000,payCycle:'month',deposit:14000}); save(); openCancelTenant('N'); $('#cx_fee').value='3000'; click('[data-act=\"doCancelTenant\"]'); } })()",
 "openRates('s2'); $('#rt_kind').value='rent'; $('#rt_from').value='2027-08-01'; $('#rt_rate').value='9000'; click('[data-act=\"addRate\"]')",
 "currentPage='meter';render(); const el=document.querySelector('[data-chg=\"initial\"][data-meter=\"303\"][data-kind=\"elec\"]'); el.value='777'; el.dispatchEvent(new Event('change',{bubbles:true}))",
 "data.meters['201'].readings.push({id:'zz',date:'2026-12-05',value:99999}); save()",
 "openMessage('s3','overdue')",
 "data.payments = data.payments.filter(p=>p.id!=='p01'); save()",
];
(async()=>{
  const serve=require('./serve'), path=require('path');
  const SN=await serve(path.dirname(NEW)), SO=await serve(path.dirname(OLD));
  const NEWU=SN.url(path.basename(NEW)), OLDU=SO.url(path.basename(OLD));
  let ok=true; const check=(name,cond,extra='')=>{ console.log((cond?'✔ ':'✘ ')+name, extra); if(!cond) ok=false; };
  // 1. 存 → 重新開啟
  const A=await boot(NEWU); for(const s of MUTATE) A.w.eval(s); await A.w.eval('flushSave()');
  const before={data:canon(A.w.eval('data')), scr:screens(A.w)}, store=dump(A.w);
  const B=await boot(NEWU, store);
  const after={data:canon(B.w.eval('data')), scr:screens(B.w)};
  check('重新開啟：資料相同', before.data===after.data);
  check('重新開啟：13 個分頁＋每位房客帳款視窗畫面相同', JSON.stringify(before.scr)===JSON.stringify(after.scr), `(${before.scr.length} 個畫面)`);
  check('存成資料表（不是整包）', !('suiteDemo2' in store) && JSON.parse(store['suite:_tables']).length>5, Object.keys(store).filter(k=>k.startsWith('suite:')&&k!=='suite:_tables').map(k=>k.slice(6)+'('+JSON.parse(store[k]).length+')').join(' '));
  B.w.eval("data.payments.push({id:'reopen1',tenantId:'s1',date:'2026-12-06',amount:123,deposit:0}); save()"); await B.w.eval('flushSave()');
  check('重新開啟後再修改，也存得進去（曾經發生：打開既有資料後存檔卡住）', JSON.parse(dump(B.w)['suite:payments']).some(p=>p.id==='reopen1'));
  check('沒有 JS 錯誤', !A.errs.length && !B.errs.length, A.errs.concat(B.errs).slice(0,2).join('|'));
  // 2. 舊格式轉換：舊版存的整包 → 新版打開
  const O=await boot(OLDU); for(const s of MUTATE) O.w.eval(s);
  const legacy=dump(O.w); check('舊版存成整包 suiteDemo2', 'suiteDemo2' in legacy);
  const O2=await boot(OLDU, legacy), N2=await boot(NEWU, legacy);
  const accs=w=>w.eval("JSON.stringify(data.tenants.map(t=>{const a=accountOf(t);return [t.id,a.balance,a.items.map(i=>[i.type,i.due,i.amount,i.covered])]}))");
  check('舊格式轉換：每位房客的帳款和舊版相同（合約欄位搬到租約，帳不變）', accs(O2.w)===accs(N2.w));
  check('舊格式轉換：報表相同', ['accrual','due','cash'].every(b=>O2.w.eval(`rptBasis='${b}';JSON.stringify(reportEntries('${b}').map(e=>[e.date,e.kind,e.amount,e.sub]))`)===N2.w.eval(`JSON.stringify(reportEntries('${b}').map(e=>[e.date,e.kind,e.amount,e.sub]))`)));
  await N2.w.eval('flushSave()'); const st2=dump(N2.w);
  check('轉換後寫成資料表，舊的整包保留', 'suite:_tables' in st2 && 'suiteDemo2' in st2);
  const N3=await boot(NEWU, st2); check('轉換後再開一次：資料相同', canon(N3.w.eval('data'))===canon(N2.w.eval('data')));
  // 3. 只存變動的部分
  const C=await boot(NEWU); C.w.eval('loadSample()'); await C.w.eval('flushSave()');
  C.w.eval("var OPS=[]; const L=STORAGE_ADAPTERS.local, u=L.upsert.bind(L), r=L.remove.bind(L); L.upsert=(t,x)=>{OPS.push('upsert '+t+' '+x.length+' 筆');return u(t,x)}; L.remove=(t,x)=>{OPS.push('remove '+t+' '+x.length+' 筆');return r(t,x)};");
  C.w.eval("openAccount('s2'); $('#p_amount').value='1000'; $('#p_deposit').value='0'; click('[data-act=\"addPayment\"]')"); await C.w.eval('flushSave()');
  check('收一筆款 → 只寫入那一筆', C.w.eval('OPS.join()')==='upsert payments 1 筆', C.w.eval('OPS.join("、")'));
  C.w.eval("OPS.length=0; deletePayment(data.payments.at(-1).id,'s2')"); await C.w.eval('flushSave()');
  check('刪一筆收款 → 只刪那一筆', C.w.eval('OPS.join()')==='remove payments 1 筆', C.w.eval('OPS.join("、")'));
  C.w.eval("OPS.length=0; currentPage='meter';render(); $('#mv_'+domId('elec','101')).value='3000'; $('#md_'+domId('elec','101')).value='2026-12-06'; click('[data-act=\"addReading\"][data-kind=\"elec\"][data-meter=\"101\"]')"); await C.w.eval('flushSave()');
  check('抄一次表 → 只寫入那一筆抄表', C.w.eval('OPS.join()')==='upsert readings 1 筆', C.w.eval('OPS.join("、")'));
  C.w.eval("OPS.length=0; openTenantForm(data.tenants.find(t=>t.id==='s3')); $('#f_phone').value='0900-000-000'; click('[data-act=\"saveTenant\"]')"); await C.w.eval('flushSave()');
  check('改房客電話 → 只寫入那位房客', C.w.eval('OPS.join()')==='upsert tenants 1 筆', C.w.eval('OPS.join("、")'));
  C.w.eval("OPS.length=0; loadSample()"); await C.w.eval('flushSave()');
  console.log('  （載入範例資料 → ' + C.w.eval('OPS.join("、")') + '）');
  // 4. 上傳檔案走 Files
  C.w.eval("var FOPS=[]; STORAGE_ADAPTERS.local.files={put:async(i,b)=>FOPS.push('put '+i),get:async i=>{FOPS.push('get '+i);return null},del:async i=>FOPS.push('del '+i)}");
  await C.w.eval("(async()=>{ await Files.put('f1','x'); await Files.get('f1'); await Files.del('f1'); })()");
  check('上傳檔案透過 Files 交給儲存實作', C.w.eval('FOPS.join()')==='put f1,get f1,del f1');
  console.log(ok?'\n全部通過':'\n有失敗'); SN.close(); SO.close();
})();
