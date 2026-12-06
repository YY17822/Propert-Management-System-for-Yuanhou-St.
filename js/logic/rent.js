/* =========================================================
   計算：單價與房租生效日、房租期別、不足一期、續住、租約到期
   ========================================================= */
// 單價（可調整，記在租約上）：
//   l.elecRate / l.waterRate / l.rent = 起租時的單價、月租
//   l.rateChanges = [{ kind:'elec'|'water'|'rent', from:'生效日', rate:新單價（房租＝新月租） }]
//   房租：每一期用「那期第一天」有效的月租；生效日在期中的話，從下一期開始適用
//   電費、水費：用每一期抄表期間「起算日」當天有效的單價
//   （調價日落在抄表期間中間 → 這一期還是舊價，下一次抄表的期間才用新價）
function rateAt(l, kind, date){
  if(!l) return '';
  let rate = kind === 'elec' ? l.elecRate : kind === 'water' ? l.waterRate : l.rent;
  (l.rateChanges || []).filter(c => c.kind === kind && c.from <= date)
    .sort((a,b) => a.from < b.from ? -1 : 1).forEach(c => { rate = c.rate; });
  return rate;
}
const rateChangesOf = (l, kind) => ((l && l.rateChanges) || []).filter(c => c.kind === kind).sort((a,b) => a.from < b.from ? -1 : 1);

// 房租期別（一份合約）：從起租日開始，每 1／3／12 個月一期，期初收款；算到 leaseRentEnd 為止
//   房租只看合約：房客有沒有住在房間裡（移入、移出）不影響房租
function rentPeriods(l){
  if(!l || !l.startDate || l.rent === '' || l.rent == null) return [];
  const n = CYCLE_MONTHS[l.payCycle] || 1, out = [], end = leaseRentEnd(l), hold = isHoldover(l), now = today();
  for(let i=0; i<600; i++){
    const from = addMonths(l.startDate, i*n);
    if(end && from > end) break;
    if(hold && from > now) break;                                  // 續住：只產生到今天為止開始的期別（續約或解約後再定）
    const natEnd = addDays(addMonths(l.startDate, (i+1)*n), -1);   // 整期應該結束的日子
    const to = end && natEnd > end ? end : natEnd;
    const r = rateAt(l, 'rent', from);                              // 這期第一天有效的月租（續約調整不會改到過去的期別）
    const full = (r === '' || r == null ? 0 : Number(r)) * n;
    // 不足一期（到期日、解約日落在期中）：建議金額＝整月 × 月租 ＋ 零頭天數按那個月的天數比例
    //   例：年繳只租 6 個月 → 6 × 月租；月繳 12/15～12/31 → 17/31 × 月租。可以在帳款明細改成實際要收的金額
    const partial = to < natEnd, monthly = full / n;
    let months = 0;
    while(months < n && addDays(addMonths(from, months + 1), -1) <= to) months++;
    const remFrom = addMonths(from, months), remDays = remFrom <= to ? daysBetween(remFrom, to) + 1 : 0;
    const remMonthDays = daysBetween(remFrom, addDays(addMonths(from, months + 1), -1)) + 1;
    const suggested = partial ? Math.round(monthly * months + monthly * remDays / remMonthDays) : full;
    const lenText = (months ? `${months} 個月` : '') + (remDays ? `${months ? '又 ' : ''}${remDays}/${remMonthDays} 天` : '');
    const key = from + '|' + to, ov = (l.rentAdjust || {})[key];
    const adjusted = partial && ov != null && ov !== '';
    out.push({ from, to, amount: adjusted ? Number(ov) : suggested, rent: Number(r) || 0, leaseId: l.id,
               full, partial, suggested, lenText, key, adjusted, holdover: !!l.endDate && from > l.endDate });
    if(out.length > 1 && from > addMonths(today(), 24)) break;   // 只算到兩年後，避免無限長
  }
  return out;
}
// 租約到期提醒：已到期還住著（續住中，請盡快續約）；或在 N 天內到期（N 在設定分頁）
function leaseAlert(l){
  if(!l || !l.endDate || l.terminatedAt || l.completedAt) return null;
  const now = today(), left = daysBetween(now, l.endDate), within = Number(settingsOf().leaseRemindDays) || 0;
  if(left < 0) return isHoldover(l) ? { level:'expired', text:`租約 ${l.endDate} 已到期 ${-left} 天，續住中，請盡快續約` } : null;
  if(left <= within) return { level:'soon', text: left === 0 ? `租約今天（${l.endDate}）到期` : `租約 ${l.endDate} 到期，剩 ${left} 天` };
  return null;
}
