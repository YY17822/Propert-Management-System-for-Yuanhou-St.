/* =========================================================
   舊資料轉換（讀檔時執行）
   ========================================================= */
/* ---------------------------------------------------------
   入住紀錄 data.stays（第 1 步：先建資料，計算還沒改成讀它）
   一筆 = 某位房客住在某個房間的一段時間：
     { id, tenantId, roomId,
       moveIn:  入住日,
       moveOut: 實際退租日（'' = 還住著）,
       （房租調整放在房客的 rateChanges，kind:'rent'，跟電費、水費單價同一套）
       migrated:  true = 從舊資料自動轉入,
       needsCheck: true = 舊資料已移出房間但沒有到期日，退租日未知，請確認 }
   --------------------------------------------------------- */
// 舊資料轉換：還沒有 stays 時，每位住過房間的房客依「起租日、到期日、目前（或最後）房間」建立一筆
// 注意：這裡在程式一開始 load() 時就會執行，不能用 today() 等後面才定義的東西
function migrateStays(d){
  if(Array.isArray(d.stays)){ d.stays.forEach(s => { delete s.rent; delete s.rentChanges; }); return d; }
  d.stays = [];
  (d.tenants || []).forEach(t => {
    const room = t.roomId || t.lastRoomId;
    if(!room) return;                                   // 從沒住進房間的房客，沒有入住紀錄
    const living = !!t.roomId && !t.archived;           // 還住在房間裡 → 退租日留空
    // 已移出：到期日、移至歷史日取比較早的那天（提早退租時，歸檔日比較接近實際退租日）
    const ends = [t.endDate, t.archivedAt].filter(Boolean).sort();
    const moveOut = living ? '' : (ends[0] || '');
    const st = { id:'st_' + t.id, tenantId:t.id, roomId:room, moveIn:t.startDate || '', moveOut,
                 migrated:true };
    if(!living && !moveOut) st.needsCheck = true;
    d.stays.push(st);
  });
  return d;
}
// 舊資料轉換：以前收款一律「先沖押金」，現在收款要註明其中押金多少（payment.deposit）
//   依原本的順序，把最早的幾筆收款標成押金，直到押金金額為止 → 每個人的尚欠金額不變
//   注意：在 load() 時執行，不能用 today() 等後面才定義的東西
function migratePayDeposit(d){
  if(d.payDepositV) return d;
  (d.tenants || []).forEach(t => {
    let need = (!t.cancelledAt && t.startDate && Number(t.deposit)) || 0;
    (d.payments || []).filter(p => p.tenantId === t.id).sort((a,b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
      .forEach(p => { if(p.deposit != null) return; const x = Math.min(need, p.amount); p.deposit = x; need -= x; });
  });
  (d.payments || []).forEach(p => { if(p.deposit == null) p.deposit = 0; });
  d.payDepositV = 1;
  return d;
}
