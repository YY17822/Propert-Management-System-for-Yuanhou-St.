// 租約規則：房間的移入、移出只管水電；房租看合約（解約、到期、續住）
//   node tests/lease.test.js [舊格式版本資料夾]   ← 有給第二個參數時，另外測舊資料轉換
const {JSDOM}=require('jsdom'); const serve=require('./serve'), path=require('path');
let ok=true; const check=(name,cond,extra='')=>{ console.log((cond?'  ✔ ':'  ✘ ')+name, extra); if(!cond) ok=false; };
(async()=>{
  const S=await serve(path.resolve(__dirname,'..'));
  const boot=async(srv=S, store)=>{ const alerts=[]; const dom=await JSDOM.fromURL(srv.url('index.html'),{runScripts:'dangerously',resources:'usable',beforeParse(w){
    let c=1790000000000; w.Date.now=()=>++c; w.confirm=()=>true; w.alert=m=>alerts.push(m); w.indexedDB={open(){return {}}}; w.HTMLElement.prototype.getBoundingClientRect=()=>({top:0});
    for(const [k,v] of Object.entries(store||{})) w.localStorage.setItem(k,v); }});
    await new Promise(r=>dom.window.addEventListener('load',r)); if(dom.window.appReady) await dom.window.appReady; const w=dom.window;
    w.eval("var click=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true}));"); w.__alerts=alerts; return w; };
  const fresh=async()=>{ const w=await boot(); w.eval('loadSample()'); return w; };
  const T="data.tenants.find(t=>t.id==='s1')";
  const moveOut=(w,d,room='101')=>w.eval(`currentPage='room';render(); click('[data-act="removeFromRoom"][data-room="${room}"]'); $('#mo_date').value='${d}'; click('[data-act="doRemoveFromRoom"]')`);
  const moveIn=(w,d,room='101',id='s1')=>w.eval(`currentPage='room';render(); openPickTenant('${room}'); const b=document.querySelector('[data-act="pickForRoom"][data-id="${id}"]'); if(b){ b.click(); $('#mi_date').value='${d}'; click('[data-act="putInRoom"]'); } else putInRoom('${room}','${id}')`);
  const terminate=(w,d,fee=0,id='s1')=>w.eval(`openTerminateLease('${id}'); $('#tm_date').value='${d}'; $('#tm_fee').value='${fee}'; click('[data-act="doTerminateLease"]')`);
  const rent=w=>w.eval(`chargesOf(${T}).filter(i=>i.type==='房租'&&i.due<'2027-01-01').map(i=>i.due.slice(5,7)+'月 '+i.amount).join('、')`);
  const readAt=(w,d,room='101')=>w.eval(`['meters','waterMeters'].forEach(k=>{ const m=data[k]['${room}']; const last=m.readings.filter(r=>r.date<'${d}').sort((a,b)=>a.date<b.date?-1:1).pop(); m.readings.push({id:'x'+k+'${d}',date:'${d}',value:(last?last.value:m.initial)+(k==='meters'?60:2)}); }); save()`);
  // 結清：欠的收齊、多收的退掉、押金全退
  const settleUp=(w,tid,lid)=>w.eval(`(()=>{ const t=data.tenants.find(x=>x.id==='${tid}'); let a=accountOf(t); const dep=a.items.find(i=>i.deposit&&i.leaseId==='${lid}'&&!i.refunded);
      if(dep) data.refunds.push({id:'rfd${tid}',tenantId:'${tid}',leaseId:'${lid}',kind:'deposit',date:'2026-12-06',deposit:dep.covered,deduct:0,offset:0,payout:dep.covered});
      a=accountOf(t); const net=a.items.reduce((x,i)=>x+i.amount,0)-a.paid;
      if(net>0) data.payments.push({id:'pay${tid}',tenantId:'${tid}',date:'2026-12-06',amount:net,deposit:0});
      if(net<0) data.refunds.push({id:'rfo${tid}',tenantId:'${tid}',kind:'over',date:'2026-12-06',payout:-net});
      save(); return net; })()`);
  const elec=w=>w.eval(`chargesOf(${T}).filter(i=>i.type==='電費').map(i=>i.reading.fromDate.slice(5,7)+'/'+i.reading.date.slice(5,7)).join(' ')`);
  const txt=(w,s)=>{ const e=w.document.querySelector(s); return e?e.textContent.replace(/\s+/g,' '):''; };

  console.log('\n【1】合約期間移出房間：房租照收、水電停（7/31 移出、10/01 搬回）');
  let w=await fresh(); moveOut(w,'2026-07-31');
  w.eval("currentPage='room';render()");
  check('101 顯示「王小明 的合約中（暫時沒住）」', txt(w,'#view').includes('王小明 的合約中（暫時沒住）'));
  w.eval("data.tenants.push({id:'X',name:'新房客'}); data.leases.push({id:'LX',tenantId:'X',roomId:'',startDate:'2026-08-01',endDate:'2027-07-31',rent:7000,payCycle:'month',deposit:0,rateChanges:[],rentAdjust:{}})");
  w.eval("openPickTenant('101')");
  check('別人不能住進 101（放入清單沒有新房客）', !w.document.querySelector('[data-act="pickForRoom"][data-id="X"]'), txt(w,'#modalBox').slice(0,60));
  w.__alerts.length=0; w.eval("$('#modal').innerHTML+=''; const el=document.createElement('input'); el.id='mi_date'; el.value='2026-08-05'; document.body.appendChild(el); putInRoom('101','X'); el.remove()");
  check('硬放也會被擋', w.__alerts.some(a=>a.includes('還是「王小明」的合約')) && !w.eval("data.tenants.find(t=>t.id==='X').roomId"), w.__alerts[0]);
  w.eval("currentPage='account';render()");
  check('帳款頁主列表看得到他（暫時沒住）', txt(w,'#view').includes('王小明暫時沒住'));
  moveIn(w,'2026-10-01');
  check('房租 6～12 月每月都收（8、9 月照合約收）', rent(w).startsWith('06月 7500、07月 7500、08月 7500、09月 7500、10月 7500、11月 7500、12月 7500'), rent(w).split('、').slice(0,7).join('、'));
  check('電費：8/01～10/01 沒住，不收', elec(w)==='06/07 07/08 10/11 11/12', elec(w));
  w.__alerts.length=0; moveOut(w,'2026-12-01'); moveIn(w,'2026-12-02','103');
  check('不能住進合約以外的房間（換房要先解約）', w.__alerts.some(a=>a.includes('合約是 101，只能住進 101')), w.__alerts.find(a=>a.includes('合約'))||'');

  console.log('\n【2】解約：房租算到解約日（11/15 解約、還住著 → 搬出）');
  w=await fresh(); terminate(w,'2026-11-15');
  check('11 月按比例 3,750（15/30 天），12 月起不收', rent(w).endsWith('10月 7500、11月 3750'), rent(w).split('、').slice(-2).join('、'));
  check('還住在房間 → 不能完成，要先移出抄表', w.eval(`settleStatus(${T}).reasons.join('|')`).includes('還住在 101'));
  readAt(w,'2026-11-15'); moveOut(w,'2026-11-15');
  check('搬出後 → 合約已結束、待結清', w.eval(`tenantState(${T})`)==='movedOut' && (w.eval("currentPage='account';render()"), txt(w,'#view').includes('合約已結束、尚未結清')));
  const r=w.eval(`settleStatus(${T}).reasons`); check('還差：押金沒退、12 月房租已付但解約後不用付 → 多收要退', r.some(x=>x.startsWith('押金')) && r.some(x=>x.startsWith('多收')), r.join('｜'));
  const net2=settleUp(w,'s1','L_s1'); console.log('    （結清：'+(net2<0?'退還多收 '+(-net2):'補收 '+net2)+'、押金全退）');
  check('收齊、退押金後可以完成', w.eval(`settleStatus(${T}).ok`), w.eval(`settleStatus(${T}).reasons.join('|')`));
  w.eval("archiveTenant('s1')");
  check('移到歷史，合約標成已完成', w.eval(`${T}.archived && !!data.leases.find(l=>l.id==='L_s1').completedAt`));

  console.log('\n【3】提前解約收違約金');
  w=await fresh(); terminate(w,'2026-12-20',7500);
  check('違約金 7,500 列成一筆應收（12/20）', w.eval(`chargesOf(${T}).some(i=>i.type==='違約金'&&i.amount===7500&&i.due==='2026-12-20')`));
  check('12 月房租按比例（20/31 天）', rent(w).endsWith('12月 4839'), rent(w).split('、').pop());
  w.eval("undoTerminateLease('s1')");
  check('撤銷解約 → 恢復照合約、違約金取消', !w.eval(`chargesOf(${T}).some(i=>i.type==='違約金')`) && rent(w).endsWith('12月 7500'));

  console.log('\n【4】租期已滿、還住著 → 續住，房租繼續算');
  w=await fresh(); w.eval(`data.leases.find(l=>l.id==='L_s1').endDate='2026-10-31'; save()`);
  check('11、12 月照原月租繼續算', rent(w).endsWith('10月 7500、11月 7500、12月 7500'), rent(w).split('、').slice(-3).join('、'));
  w.eval("currentPage='room';render()");
  check('提醒「請盡快續約」', txt(w,'#view').includes('已到期 36 天，續住中，請盡快續約'));
  terminate(w,'2026-12-20');
  check('多住 20 天就走：解約日 12/20 → 12 月按比例', rent(w).endsWith('11月 7500、12月 4839'), rent(w).split('、').pop());

  console.log('\n【5】租期已滿、已經搬出 → 自然結束');
  w=await fresh(); w.eval(`data.leases.find(l=>l.id==='L_s1').endDate='2026-10-31'; save()`); moveOut(w,'2026-10-31');
  check('房租停在 10 月', rent(w).endsWith('10月 7500'), rent(w).split('、').pop());
  check('進入「合約已結束、尚未結清」', w.eval(`tenantState(${T})`)==='movedOut');

  console.log('\n【6】還沒入住就解約（取消入住）');
  w=await fresh();
  w.eval("data.tenants.push({id:'N',name:'取消的人'}); data.leases.push({id:'LN',tenantId:'N',roomId:'',startDate:'2026-12-10',endDate:'2027-12-09',rent:7000,payCycle:'month',deposit:14000,elecRate:5,waterRate:15,rateChanges:[],rentAdjust:{}}); data.payments.push({id:'np',tenantId:'N',leaseId:'LN',date:'2026-12-03',amount:14000,deposit:14000}); save()");
  moveIn(w,'2026-12-10','103','N');
  check('放進 103（預定 12/10 入住）', w.eval("data.tenants.find(t=>t.id==='N').roomId")==='103');
  terminate(w,'2026-12-08',0,'N');
  check('解約日還沒到（12/08）→ 還不能完成', w.eval("settleStatus(data.tenants.find(t=>t.id==='N')).reasons.join()").includes('2026-12-08 才解約'));
  w.eval("undoTerminateLease('N')"); terminate(w,'2026-12-05',0,'N');
  check('解約日在入住日之前 → 一併取消入住，103 空出來', !w.eval("data.tenants.find(t=>t.id==='N').roomId") && !w.eval("data.stays.some(s=>s.tenantId==='N')"));
  check('起租日前解約 → 不收房租', !w.eval("chargesOf(data.tenants.find(t=>t.id==='N')).some(i=>i.type==='房租')"));
  w.eval("data.refunds.push({id:'rn',tenantId:'N',leaseId:'LN',kind:'deposit',date:'2026-12-06',deposit:14000,deduct:3000,deductNote:'訂金不退',offset:0,payout:11000}); save()");
  check('押金扣 3,000、退 11,000 → 可以完成', w.eval("settleStatus(data.tenants.find(t=>t.id==='N')).ok"), w.eval("settleStatus(data.tenants.find(t=>t.id==='N')).reasons.join('|')"));

  console.log('\n【7】改合約條件時：試算後還原，不會改到別的東西');
  w=await fresh(); const before=w.eval("JSON.stringify(data.leases)");
  w.eval("openTenantForm(data.tenants.find(t=>t.id==='s1')); $('#f_rent').value='8000'"); w.eval("window.confirm=()=>false; click('[data-act=\"saveTenant\"]')");
  check('改月租 → 跳出影響確認，按取消後合約完全不變', w.eval("JSON.stringify(data.leases)")===before);

  if(process.argv[2]){
    console.log('\n【8】舊資料轉換（合約欄位在房客身上的舊版）');
    const SO=await serve(path.resolve(process.argv[2]));
    const o=await boot(SO); o.eval('loadSample()');
    o.eval(`currentPage='room';render(); click('[data-act="removeFromRoom"][data-room="101"]'); $('#mo_date').value='2026-07-31'; click('[data-act="doRemoveFromRoom"]')`);
    await o.eval('flushSave()'); const st={}; for(let i=0;i<o.localStorage.length;i++){ const k=o.localStorage.key(i); st[k]=o.localStorage.getItem(k); }
    const n=await boot(S, st);
    const acc="JSON.stringify(data.tenants.map(t=>accountOf(t).items.map(i=>[i.type,i.due,i.amount,i.covered])))";
    check('舊版「移出房客＝退租」→ 轉成 7/31 解約，帳款和舊版一樣', o.eval(acc)===n.eval(acc) && n.eval("data.leases.find(l=>l.id==='L_s1').terminatedAt")==='2026-07-31');
    check('房客身上不再有合約欄位，入住紀錄都有合約', !n.eval("data.tenants.some(t=>'rent' in t)") && n.eval('data.stays.every(s=>s.leaseId)'));
    SO.close();
  }
  console.log(ok?'\n全部通過':'\n有失敗'); S.close();
})();
