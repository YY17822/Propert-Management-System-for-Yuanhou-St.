/* =========================================================
   計算：入住紀錄、房客狀態、入住／退租／取消入住的規則
   ========================================================= */
const staysOf = tid => (data.stays || []).filter(s => s.tenantId === tid)
  .sort((a,b) => (a.moveIn || '') < (b.moveIn || '') ? -1 : 1);
const openStayOf = tid => (data.stays || []).find(s => s.tenantId === tid && !s.moveOut && !s.needsCheck) || null;
// 移出房間／移至歷史時，把這位房客還開著的入住紀錄補上退租日
function closeStay(tid, date){
  const s = openStayOf(tid);
  if(s) s.moveOut = date;
  return s;
}
// 目前住在某房間的房客（沒有就回傳 null）
const tenantInRoom = no => data.tenants.find(t => !t.archived && t.roomId === no) || null;
// 房客的每一段入住（水電費依這個計算）
//   沒有入住紀錄、但目前有房間的（理論上不會發生）→ 用目前房間當成一段，跟舊算法一樣
function stayList(t){
  const list = staysOf(t.id);
  if(!list.length && t.roomId) return [{ id:'', tenantId:t.id, roomId:t.roomId, moveIn:'', moveOut:'' }];
  return list;
}
// 一段入住的計費期間：入住日（沒填用起租日）～ 實際退租日（還住著用到期日）
const stayBounds = (t, s) => ({ from: s.moveIn || t.startDate || '', to: s.moveOut || t.endDate || '' });
// 入住日檢查：不能早於自己上一段的退租日，也不能和這間房其他房客的入住期間重疊
function moveInBlock(no, id, d, exceptSid){
  const last = staysOf(id).filter(s => s.moveOut && s.id !== exceptSid).pop();
  if(last && d < last.moveOut) return `入住日不能早於上一段的退租日 ${last.moveOut}`;
  const clash = (data.stays || []).find(s => s.roomId === no && s.tenantId !== id && !s.needsCheck && (!s.moveOut || s.moveOut > d) && (s.moveIn || '') <= d);
  if(clash){ const o = data.tenants.find(x => x.id === clash.tenantId);
    return `${no} 在 ${d} 還是「${o ? o.name : '其他房客'}」的入住期間（退租日 ${clash.moveOut || '未填'}），入住日要在他退租當天或之後`; }
  return '';
}
// 修改入住日：只限入住日還沒到的那段（已經入住的，度數已經從那天開始算，不能改）
const canEditMoveIn = s => s && !s.moveOut && !s.needsCheck && s.moveIn > today();
// ---------- 退租日：移出房客、移至歷史、補填舊資料的退租日共用 ----------
// 預設：到期日已經過了 → 用到期日；否則用今天
function defaultMoveOut(t){ const now = today(); return t.endDate && t.endDate < now ? t.endDate : now; }
// 房客狀態：living 住在房間／movedOut 已退租（還沒歸檔）／notYet 還沒入住過／archived 歷史
function tenantState(t){
  if(t.archived) return 'archived';
  if(t.cancelledAt) return 'cancelled';
  if(t.roomId) return 'living';
  return staysOf(t.id).length ? 'movedOut' : 'notYet';
}
const lastStayOf = t => { const l = staysOf(t.id); return l[l.length - 1] || null; };
const lastRoomOf = t => t.roomId || (lastStayOf(t) || {}).roomId || t.lastRoomId || '';
// ---------- 取消入住（只限還沒真的住進去的房客）----------
// 可以取消：還沒放進房間；或已經放進房間但入住日還沒到（而且之前沒有住過其他段）
//   date = 取消日；回傳 '' 表示可以，否則回傳原因
function cancelBlock(t, date){
  if(t.archived || t.cancelledAt) return '這位房客已歸檔或已取消';
  const list = staysOf(t.id);
  if(list.some(s => s.moveOut || s.needsCheck)) return '這位房客已經住過房間，請改用「移出房客」';
  const open = list.find(s => !s.moveOut);
  if(open && open.moveIn && date > open.moveIn) return `${open.moveIn} 已經入住，請改用「移出房客」`;
  return '';
}
const canCancel = t => !cancelBlock(t, today());
