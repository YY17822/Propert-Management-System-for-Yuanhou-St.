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
// 房租算到哪天：解約 → 解約日；續住 → 不設終點（算到今天為止開始的期別）；其他 → 到期日
function leaseRentEnd(l){
  if(l.terminatedAt) return l.terminatedAt;
  if(isHoldover(l)) return '';
  return l.endDate || '';
}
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
