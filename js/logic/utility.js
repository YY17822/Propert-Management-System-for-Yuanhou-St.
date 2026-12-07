/* =========================================================
   計算：電表／水表、交接抄表規則、水電計費
   ========================================================= */
/* ---------------------------------------------------------
   交接規則：入住日、退租日當天一定要抄表
     - 房客只收「入住那天的抄表 → 退租那天的抄表」之間的期間，不多收也不少收
     - 交接日前後一天的抄表也算（舊約 11/30 到期、新約 12/01 起，抄一次就好）；兩天都有抄時，以剛好當天的為準
     - 交接那天沒抄表：跨過交接日的那一期兩邊都不收，並一直顯示警告，直到補上抄表
   --------------------------------------------------------- */
// 這個表有抄表（含初始度數）的日期
function meterDates(kind, room){
  const m = meterOf(kind, room), ds = m.readings.map(r => r.date);
  if(m.initial !== '' && m.initial != null && m.initialDate) ds.push(m.initialDate);
  return ds;
}
// 交接日當天（或前／後一天）的抄表日；沒有就回傳 ''
//   dir = -1：入住（可用前一天的抄表）；dir = +1：退租（可用後一天的抄表）
function handoverDate(kind, room, date, dir){
  if(!date || !room) return '';
  const ds = meterDates(kind, room);
  if(ds.includes(date)) return date;
  const alt = addDays(date, dir);
  return ds.includes(alt) ? alt : '';
}
// 房客有沒有這項費用（沒設定單價就不收，也就不用檢查抄表）
// 這份合約有沒有這項費用（沒設定單價就不收，也就不用檢查抄表）
const billsKind = (l, kind) => { if(!l) return false; const base = kind === 'elec' ? l.elecRate : l.waterRate;
  return (base !== '' && base != null) || (l.rateChanges || []).some(c => c.kind === kind); };
// 這一段抄表期間能不能向房客收費（s = 這段入住紀錄）
function chargeableFor(l, r, s, kind){
  const b = stayBounds(l, s);
  if(!r.fromDate) return false;                                  // 沒有起算日，無法判斷
  if(b.from){                                                    // 起算日要在「入住那天的抄表」當天或之後
    const st = handoverDate(kind, s.roomId, b.from, -1) || b.from;
    if(r.fromDate < st) return false;
  }
  if(s.moveOut){                                                 // 抄表日要在「退租那天的抄表」當天或之前
    const en = handoverDate(kind, s.roomId, s.moveOut, +1) || s.moveOut;
    if(r.date > en) return false;
  }
  else if(s.needsCheck && b.to && r.fromDate > b.to) return false; // 舊資料退租日未知：先用到期日（還住著的照常收，不停在到期日）
  return true;
}
// 表有初始度數卻沒填初始日期 → 第一期不知道從哪天開始，無法計費
const meterNoInitDate = (kind, room) => { const m = meterOf(kind, room); return m.initial !== '' && m.initial != null && !m.initialDate; };
// 一段入住缺哪些交接抄表：[{ kind, which:'入住'|'退租'|'初始日期', date }]
function stayMeterIssues(t, s){
  const out = [];
  if(!s || !s.roomId || s.needsCheck) return out;
  const now = today();   // 交接日還沒到，不用警告
  ['elec','water'].forEach(kind => {
    if(!billsKind(leaseOfStay(s) || currentLease(t), kind)) return;
    if(s.moveIn && s.moveIn <= now && !handoverDate(kind, s.roomId, s.moveIn, -1))
      out.push(meterNoInitDate(kind, s.roomId) ? { kind, which:'初始日期', date:s.moveIn, room:s.roomId }
                                               : { kind, which:'入住', date:s.moveIn, room:s.roomId });
    if(s.moveOut && s.moveOut <= now && !handoverDate(kind, s.roomId, s.moveOut, +1)) out.push({ kind, which:'退租', date:s.moveOut, room:s.roomId });
  });
  return out;
}
const issueText = i => `${i.kind === 'elec' ? '⚡ 電表' : '💧 水表'} ${i.room}：` + (i.which === '初始日期'
  ? `有初始度數但沒填「初始日期」，第一期不知道從哪天算起，無法計費（請到${i.kind === 'elec' ? '電表' : '水表'}分頁補初始日期）`
  : `${i.which}日 ${i.date} 沒有抄表`);
const tenantMeterIssues = t => stayList(t).flatMap(s => stayMeterIssues(t, s));
// 兩種表的設定：清單、資料存放位置、圖示、用量名稱
const METER_KINDS = {
  elec:  { title:'電表', page:'電表', store:'meters',      list:[...ROOMS, '公共用電'], icon:'⚡', usageName:'用電',
           label: id => id==='車庫' ? '🚗 車庫' : id==='公共用電' ? '💡 公共用電' : '⚡ ' + id },
  water: { title:'水表', page:'水表', store:'waterMeters', list:[...ROOMS, '公共用水'], icon:'💧', usageName:'用水',
           label: id => id==='車庫' ? '🚗 車庫' : id==='公共用水' ? '🚰 公共用水' : '💧 ' + id }
};
// 改表的初始度數或初始日期前，試算會改到哪些房客的水電費（含已歸檔的）
//   change() 直接改表，試算完會還原；回傳 { lines:[...], archived:有沒有歸檔房客 }
function meterChangeImpact(kind, room, change){
  const m = meterOf(kind, room), snap = JSON.stringify(m);
  const who = data.tenants.filter(t => stayList(t).some(s => s.roomId === room));
  const sum = t => chargesOf(t).filter(i => i.kind === kind && i.roomId === room)
    .map(i => `${i.reading.fromDate || '?'}～${i.reading.date}|${i.amount}`);
  const before = who.map(sum);
  change();
  const after = who.map(sum);
  Object.keys(m).forEach(k => delete m[k]); Object.assign(m, JSON.parse(snap));
  const lines = []; let archived = false;
  who.forEach((t, k) => {
    if(JSON.stringify(before[k]) === JSON.stringify(after[k])) return;
    const tot = arr => arr.reduce((a,x) => a + Number(x.split('|')[1]), 0);
    // 已結清：房客已歸檔，或這間房那段入住所屬的合約已經完成（換房後的舊合約）
    const done = t.archived || leasesOf(t.id).some(l => l.completedAt && leaseStays(l).some(s => s.roomId === room));
    if(done) archived = true;
    const nm = kind === 'elec' ? '電費' : '水費', b = tot(before[k]), a = tot(after[k]);
    const per = arr => arr.map(x => x.split('|')[0]).join();   // 計費期間（不含金額）
    lines.push(`${t.name}${t.archived ? '（已歸檔）' : done ? '（合約已完成）' : ''}：` + (b !== a ? `${nm}合計 ${money(b)} → ${money(a)}`
      : per(before[k]) === per(after[k]) ? `${nm}合計不變（${money(b)}），但各期的金額會改變` : `${nm}合計不變，但計費期間的日期會改變`));
  });
  return { lines, archived };
}
function meterOf(kind, id){
  const store = METER_KINDS[kind].store;
  data[store] = data[store] || {};
  if(!data[store][id]) data[store][id] = { initial:'', readings:[] };
  return data[store][id];
}   // 欄位 id 用編號，避免中文

// 抄表日期的檢查（新增、編輯共用）：不能重複、要晚於初始日期。回傳原因或 ''
function readingDateBlock(m, date, exceptId){
  if(!date) return '請選擇抄表日期';
  if(m.readings.some(r => r.date === date && r.id !== exceptId)) return '這一天已經有抄表紀錄了';
  if(m.initialDate && date <= m.initialDate) return `抄表日期要晚於初始日期 ${m.initialDate}`;
  return '';
}
// 度數合不合理（新增、編輯共用）：不能比前一筆（第一筆比初始度數）小、不能比後一筆大。回傳說明或 ''
function readingValueWarn(m, date, value, exceptId){
  const others = m.readings.filter(r => r.id !== exceptId).sort((a,b) => a.date < b.date ? -1 : 1);
  const prev = others.filter(r => r.date < date).pop(), next = others.find(r => r.date > date);
  const pv = prev ? prev.value : (m.initial !== '' && m.initial != null ? Number(m.initial) : null);
  const out = [];
  if(pv != null && value < pv) out.push(`比前一筆（${prev ? prev.date : '初始度數'} ${pv} 度）小`);
  if(next && value > next.value) out.push(`比後一筆（${next.date} ${next.value} 度）大`);
  return out.join('、');
}
// 哪些抄表期間有向房客收費：{ set: 'kind|房號|抄表id', rooms: 'kind|房號'（這個表有收過費）}
//   房間的表有收過費、但某一期沒有向任何房客收 → 空房、交接空檔，房東自己負擔（畫面標出來）
function billedReadings(){
  const set = new Set(), rooms = new Set();
  data.tenants.forEach(t => chargesOf(t).forEach(i => { if(i.reading){ set.add(i.kind + '|' + i.roomId + '|' + i.reading.id); rooms.add(i.kind + '|' + i.roomId); } }));
  return { set, rooms };
}
// 依日期排序後，算出每一筆和「上一筆」的差＝用量（第一筆和初始度數比）
//   每一筆會帶：usage 用量、fromDate 起算日（上一筆日期，第一筆用初始日期）、days 天數
function meterRows(m){ return cached(m, () => meterRows_(m)); }
function meterRows_(m){
  const sorted = [...m.readings].sort((a,b)=> a.date<b.date ? -1 : a.date>b.date ? 1 : 0);
  let prev = m.initial === '' ? null : Number(m.initial);
  let prevDate = m.initialDate || '';
  return sorted.map(r => {
    const usage = prev==null ? null : r.value - prev;
    const fromDate = prev==null ? '' : prevDate;
    const days = fromDate ? daysBetween(fromDate, r.date) : null;
    prev = r.value; prevDate = r.date;
    return {...r, usage, fromDate, days};
  });
}      // 2026-11-05 → 11/05
// 期間文字：11/05～12/02（27 天）；沒有起算日就寫「起算日未設定」
const periodText = r => r.fromDate ? `${md(r.fromDate)}～${md(r.date)}（${r.days} 天）` : `?～${md(r.date)}（起算日未設定）`;
// 水電費什麼時候收：每月 5 號收款 → 抄表後的下一個 5 號；跟房租一起收 → 抄表後的下一期房租
//   收費方式用這期抄表「起算日」有效的設定（跟單價一樣；續約可以改，續約前用的度數照舊方式收）
function utilDueDate(l, readingDate, fromDate){
  if(l && termAt(l, 'utilMode', fromDate || readingDate) === 'withRent'){
    const next = rentPeriods(l).find(p => p.from >= readingDate);
    if(next) return next.from;
  }
  const [y,m,d] = readingDate.split('-').map(Number);
  return d <= 5 ? `${y}-${String(m).padStart(2,'0')}-05` : addMonths(`${y}-${String(m).padStart(2,'0')}-05`, 1);
}
