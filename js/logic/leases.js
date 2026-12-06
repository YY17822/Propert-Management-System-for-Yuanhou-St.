/* =========================================================
   計算：租約（合約）
   ---------------------------------------------------------
   房租、押金、合約條件都看租約；房間的移入、移出只管水電
   lease = { id, tenantId, roomId（租的房號）, startDate, endDate,
             rent, payCycle, deposit, elecRate, waterRate, utilMode,
             rateChanges:[{ id, kind:'rent'|'elec'|'water', from, rate }], rentAdjust:{ 期別key: 自訂金額 },
             terminatedAt 解約日, terminateFee 違約金, terminateNote,
             completedAt 完成合約的日子 }
   入住紀錄 stay.leaseId、押金收款 payment.leaseId、退押金 refund.leaseId 記下屬於哪一份合約
   ========================================================= */
const byStart = (a, b) => (a.startDate || '') < (b.startDate || '') ? -1 : (a.startDate || '') > (b.startDate || '') ? 1 : 0;
const leasesOf = tid => (data.leases || []).filter(l => l.tenantId === tid).sort(byStart);
const leaseById = id => (data.leases || []).find(l => l.id === id) || null;
const openLeasesOf = tid => leasesOf(tid).filter(l => !l.completedAt);
// 目前的合約：還沒完成的裡面最新的一份；都完成了就是最後一份
const currentLease = t => { if(!t) return null; const all = leasesOf(t.id), open = all.filter(l => !l.completedAt); return open[open.length - 1] || all[all.length - 1] || null; };
const L = t => currentLease(t) || {};          // 畫面取合約欄位用（沒有合約時給空物件）
const leaseStays = l => (data.stays || []).filter(s => s.leaseId === l.id);
const leaseOpenStay = l => (data.stays || []).find(s => s.leaseId === l.id && !s.moveOut && !s.needsCheck) || null;
const leaseOfStay = s => (s && leaseById(s.leaseId)) || null;
const tenantOfLease = l => data.tenants.find(t => t.id === l.tenantId) || null;

// 續住：租期已滿、沒有解約、房客還住在這份合約的房間 → 房租照原月租繼續算
const isHoldover = l => !!(l && !l.terminatedAt && l.endDate && l.endDate < today() && leaseOpenStay(l));
// 這份合約最後一段入住的退租日（還沒搬出、或沒有入住紀錄 → ''）
const leaseLastOut = l => leaseStays(l).map(s => s.moveOut || '').sort().pop() || '';
// 房租算到哪天：
//   解約 → 解約日；續住中 → 不設終點（算到今天為止開始的期別）
//   到期後續住、之後搬出 → 退租日（最後一期不足一期按比例）；其他 → 到期日
function leaseRentEnd(l){
  if(l.terminatedAt) return l.terminatedAt;
  if(isHoldover(l)) return '';
  const out = leaseLastOut(l);
  return l.endDate && out > l.endDate ? out : (l.endDate || '');
}
// 還沒起租就解約（取消合約）：不收房租；押金只算已經收到的部分（沒收到的不列應收）
const leaseCancelled = l => !!(l && l.terminatedAt && l.startDate && l.terminatedAt < l.startDate);
// 合約已經結束了嗎（可以結清、完成）：解約日已到；或到期了而且已經搬出（自然結束）
function leaseEnded(l){
  const now = today();
  if(l.terminatedAt) return l.terminatedAt <= now;
  return !!(l.endDate && l.endDate < now && !leaseOpenStay(l));
}
// completed 已完成／ended 已結束待結清／terminating 已約定解約日／holdover 到期續住／active 合約中
function leaseState(l){
  if(l.completedAt) return 'completed';
  if(leaseEnded(l)) return 'ended';
  if(l.terminatedAt) return 'terminating';
  if(isHoldover(l)) return 'holdover';
  return 'active';
}
const canTerminate = l => !!(l && l.id && !l.terminatedAt && !l.completedAt);

// 這間房目前被誰的合約占著（合約還沒結束、也還沒完成）；except = 不算這位房客
function roomHolder(no, exceptTid){
  return (data.leases || []).find(l => l.roomId === no && l.tenantId !== exceptTid && !l.completedAt && !leaseEnded(l)) || null;
}

// ---------- 續約、更正、簽新約的規則 ----------
// 鎖住起租日、到期日：這份合約的房客已經放進過房間（之後只能用續約、解約、更正改）
const leaseLocked = l => !!(l && l.id && leaseStays(l).length);
// 可以續約：合約還在（沒解約、沒完成）
const canRenew = l => !!(l && l.id && !l.terminatedAt && !l.completedAt && l.endDate);
// 可以簽新約：沒有合約，或目前的合約已經解約／結束／完成（換房、解約後再回來）
function canSignNew(t){
  const l = currentLease(t);
  return !t.archived && (!l || !!l.completedAt || !!l.terminatedAt || leaseEnded(l));
}
// 新合約的檢查：不能和自己其他合約的期間重疊；不能簽別人合約中的房間
function newLeaseBlock(t, rec){
  if(!rec.startDate) return '請填起租日';
  if(rec.endDate && rec.endDate <= rec.startDate) return '到期日要晚於起租日';
  for(const o of leasesOf(t.id)){
    const oEnd = o.terminatedAt || o.endDate || '';
    if(!oEnd) return `${o.roomId || ''} 那份合約沒有到期日，請先解約`;
    if(rec.startDate <= oEnd) return `起租日要在上一份合約結束（${oEnd}）之後`;
  }
  if(rec.roomId){
    const h = roomHolder(rec.roomId, t.id);
    if(h){
      const hEnd = h.terminatedAt || h.endDate || '';
      if(!hEnd || rec.startDate <= hEnd){ const o = tenantOfLease(h);
        return `${rec.roomId} 是「${o ? o.name : '其他房客'}」的合約（到 ${hEnd || '未定'}），起租日要在他的合約結束之後`; }
    }
  }
  return '';
}

// ---------- 房間和合約的檢查（Room 分頁用）----------
// 解約日已過、房客還住在那份合約的房間 → 要移出並抄表（解約日當天還可以住）
function moveOutDue(){
  const now = today();
  return (data.stays || []).filter(s => !s.moveOut && !s.needsCheck).map(s => ({ s, l: leaseOfStay(s), t: data.tenants.find(x => x.id === s.tenantId) }))
    .filter(x => x.l && x.t && !x.t.archived && x.l.terminatedAt && x.l.terminatedAt < now)
    .map(x => ({ ...x, days: daysBetween(x.l.terminatedAt, now) }));
}
// 住的房間和合約的房號對不上（資料異常）
function roomMismatch(){
  return (data.stays || []).filter(s => !s.moveOut && !s.needsCheck).map(s => ({ s, l: leaseOfStay(s), t: data.tenants.find(x => x.id === s.tenantId) }))
    .filter(x => x.t && !x.t.archived && (!x.l || (x.l.roomId && x.l.roomId !== x.s.roomId)));
}
