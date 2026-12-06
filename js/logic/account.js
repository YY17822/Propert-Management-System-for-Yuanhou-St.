/* =========================================================
   計算：應收項目、收款沖銷（押金與一般分開）、結清檢查、修改影響試算
   ========================================================= */
// 修改前先試算：這次修改會不會改到「已經到期」的帳？會的話列出差異，回傳文字；不會回傳 ''
//   change() 直接改 t（和入住紀錄），試算完會還原
function dueImpact(t, change){
  const now = today(), snapT = JSON.stringify(t), snapS = JSON.stringify(data.stays || []);
  const pick = a => a.items.filter(i => i.due <= now);
  const before = accountOf(t), b = pick(before);
  change();
  const after = accountOf(t), a = pick(after);
  Object.keys(t).forEach(k => delete t[k]); Object.assign(t, JSON.parse(snapT)); data.stays = JSON.parse(snapS);
  const key = i => [i.type, i.due, i.amount].join('|');
  if(JSON.stringify(b.map(key)) === JSON.stringify(a.map(key))) return '';
  const lines = [];
  // 房租：逐期比較
  const rb = {}, ra = {};
  b.filter(i => i.type === '房租').forEach(i => rb[i.due] = i.amount);
  a.filter(i => i.type === '房租').forEach(i => ra[i.due] = i.amount);
  [...new Set([...Object.keys(rb), ...Object.keys(ra)])].sort().forEach(d => {
    if(rb[d] === ra[d]) return;
    lines.push(`房租 ${d} 那期：${d in rb ? money(rb[d]) : '（沒有）'} → ${d in ra ? money(ra[d]) : '（取消）'}`);
  });
  // 其他項目：比較已到期合計
  ['押金','押金扣款','違約金','電費','水費'].forEach(tp => {
    const sb = b.filter(i => i.type === tp).reduce((x,i) => x + i.amount, 0), sa = a.filter(i => i.type === tp).reduce((x,i) => x + i.amount, 0);
    const db = b.filter(i => i.type === tp).map(i => i.due).join(), da = a.filter(i => i.type === tp).map(i => i.due).join();
    if(sb !== sa) lines.push(`${tp}（已到期合計）：${money(sb)} → ${money(sa)}`);
    else if(db !== da) lines.push(`${tp} 的應收日會改變`);
  });
  const bal = x => (x >= 0 ? '尚欠 ' : '預收 ') + money(Math.abs(x));
  lines.push(`目前帳款：${bal(before.balance)} → ${bal(after.balance)}`);
  return '・' + lines.join('\n・');
}
// 某位房客的全部應收項目
function chargesOf(t){
  // 押金：起租日應收；退還押金後，這筆就結清（金額變 0，只留紀錄）
  const depRefund = (data.refunds || []).find(r => r.tenantId === t.id && r.kind === 'deposit');
  const items = [];
  if(t.cancelledAt){                                               // 取消入住：不收押金，只有違約金（沒收金額）
    if(Number(t.cancelFee) > 0) items.push({ type:'違約金', due:t.cancelledAt, desc:t.cancelNote || '取消入住', amount:Number(t.cancelFee) });
  }
  else if(t.startDate && Number(t.deposit)) items.push({ type:'押金', deposit:true, due:t.startDate, origAmount:Number(t.deposit),
    refunded: depRefund ? depRefund.date : '', amount: depRefund ? 0 : Number(t.deposit),
    desc: depRefund ? `押金 ${money(t.deposit)}（${depRefund.date} 已退還／扣抵）` : '押金' });
  // 退押金時的扣款（清潔費、損壞賠償…）列成一筆應收
  (data.refunds || []).filter(r => !t.cancelledAt && r.tenantId === t.id && r.kind === 'deposit' && r.deduct > 0)
    .forEach(r => items.push({ type:'押金扣款', due:r.date, desc:r.deductNote || '清潔、損壞等', amount:r.deduct }));
  rentPeriods(t).forEach(p => items.push({
    type:'房租', due:p.from, period:p, amount:p.amount,
    desc:`${p.from} ～ ${p.to}（${PAY_CYCLE[t.payCycle]||'月繳'}）`
      + (p.holdover ? '　租約已到期，續住中' : '')
      + (p.partial ? `　不足一期（${p.lenText}）・${p.adjusted ? `自訂金額（建議 ${money(p.suggested)}）` : `按比例（整期 ${money(p.full)}）`}` : '') }));
  // 水電費：每一段入住，用「那間房的表」配上「那段日期」計算（不看目前房間，移出、歸檔、換房都不影響舊帳）
  const stays = stayList(t), multiRoom = new Set(stays.map(s => s.roomId)).size > 1, seen = new Set();
  ['elec','water'].forEach(kind => {
    const name = kind === 'elec' ? '電費' : '水費';
    stays.forEach(s => {
      if(!s.roomId) return;
      meterRows(meterOf(kind, s.roomId)).forEach(r => {
        if(r.usage == null || r.usage < 0) return;                     // 沒有起算度數或度數異常，不計費
        if(!chargeableFor(t, r, s, kind)) return;                      // 不在這段入住的抄表範圍內（交接規則）
        const key = kind + '|' + s.roomId + '|' + r.id;                // 同一間房住兩段時，同一筆抄表只算一次
        if(seen.has(key)) return; seen.add(key);
        const rate = rateAt(t, kind, r.fromDate);                      // 用這期起算日的單價（調價落在期中，下一期才用新價）
        if(rate === '' || rate == null) return;
        items.push({ type:name, kind, due:utilDueDate(t, r.date), reading:r, rate, roomId:s.roomId,
          desc:`${multiRoom ? '【' + (s.roomId === '車庫' ? '車庫' : s.roomId) + '】' : ''}${periodText(r)}　${r.usage} 度 × $${rate}`,
          amount: Math.round(r.usage * rate) });
      });
    });
  });
  return items.sort((a,b) => a.due < b.due ? -1 : a.due > b.due ? 1 : 0);
}
// 押金和房租、水電費分開沖銷：
//   押金池：收款裡註明的「其中押金」（最多到押金金額，超過的算一般收款）
//   一般池：其他收款，依應收日先後沖房租、水電費、押金扣款、違約金
//   退押金那天：押金池扣掉實際退還的錢，剩下的（扣款＋抵扣欠款）轉進一般池
//   回傳 { depHeld 押金池目前餘額, events:[{date, amount, src}] 一般池的進出（依日期）}
function moneyFlows(t){
  let room = (!t.cancelledAt && t.startDate && Number(t.deposit)) || 0, held = 0;
  const events = [];
  (data.payments || []).filter(p => p.tenantId === t.id).sort((a,b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0).forEach(p => {
    const dp = Math.max(0, Math.min(Number(p.deposit) || 0, p.amount, room));
    room -= dp; held += dp;
    if(p.amount - dp) events.push({ date:p.date, amount:p.amount - dp, src:'pay' });
  });
  (data.refunds || []).filter(r => r.tenantId === t.id).sort((a,b) => a.date < b.date ? -1 : 1).forEach(r => {
    if(r.kind === 'deposit'){ events.push({ date:r.date, amount: held - (Number(r.payout) || 0), src:'deposit' }); held = 0; }
    else events.push({ date:r.date, amount: -(Number(r.payout) || 0), src:'refund' });
  });
  events.sort((a,b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  return { depHeld: held, events };
}
// 帳務總覽：已到期應收、已收、尚欠、還沒到期的
function accountOf(t){
  const items = chargesOf(t), now = today();
  const pays = (data.payments || []).filter(p => p.tenantId === t.id).sort((a,b) => a.date < b.date ? 1 : -1);
  const dueItems = items.filter(i => i.due <= now), upcoming = items.filter(i => i.due > now);
  const refunds = (data.refunds || []).filter(r => r.tenantId === t.id);
  const refunded = refunds.reduce((a,r)=>a+(Number(r.payout)||0),0);
  const dueTotal = dueItems.reduce((a,i)=>a+i.amount,0), paid = pays.reduce((a,p)=>a+p.amount,0) - refunded;   // 已收＝收款－退款
  // 押金只用押金池沖；其他項目用一般池依應收日先後沖銷：每一筆記下已收多少（covered）
  const flow = moneyFlows(t);
  let left = flow.events.reduce((a,e) => a + e.amount, 0);
  items.forEach(i => {
    if(i.deposit){ i.covered = Math.max(0, Math.min(i.amount, flow.depHeld)); return; }
    i.covered = Math.max(0, Math.min(i.amount, left)); left -= i.covered;
  });
  return { items, dueItems, upcoming, pays, refunds, refunded, dueTotal, paid, balance: dueTotal - paid,
           nextDue: upcoming[0] || null, depHeld: flow.depHeld };
}
// 能不能歸檔：全部結清才可以。回傳 { ok, reasons:[...], net }
//   net = 全部應收（含還沒到期的）－ 已收；押金要已退還（或扣抵）；交接抄表要齊全
function settleStatus(t){
  const a = accountOf(t), reasons = [];
  const net = a.items.reduce((x,i) => x + i.amount, 0) - a.paid;
  if(t.roomId) reasons.push(`還住在 ${t.roomId}，請先到 Room 移出房客並填退租日`);
  if(staysOf(t.id).some(s => s.needsCheck)) reasons.push('有一段入住的退租日未知，請到 Tenant 補填');
  const iss = tenantMeterIssues(t);
  if(iss.length) reasons.push('交接日沒有抄表，最後一期水電費還算不出來（' + iss.map(issueText).join('、') + '）');
  if(net > 0){
    const notDue = a.upcoming.reduce((x,i) => x + i.amount - i.covered, 0);
    reasons.push(`尚欠 ${money(net)}${notDue > 0 ? `（其中 ${money(notDue)} 還沒到期）` : ''}`);
  }
  if(net < 0) reasons.push(`多收 ${money(-net)}，要退還房客`);
  const dep = a.items.find(i => i.deposit);
  if(dep && !dep.refunded) reasons.push(`押金 ${money(dep.origAmount)} 還沒退還（或扣抵）`);
  return { ok: !reasons.length, reasons, net, acc: a };
}
// 已過起租日、還沒放進房間的房客
const overdueNotYet = () => data.tenants.filter(t => tenantState(t) === 'notYet' && t.startDate && t.startDate <= today());
