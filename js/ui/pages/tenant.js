/* =========================================================
   Tenant 分頁：房客資料、租約、單價／房租調整、解約、歸檔
   ========================================================= */
let tenantView = 'current';   // 'current' 目前房客 ／ 'history' 歷史房客

// 一個人的卡片（目前房客、歷史房客共用）
const STATE_TAG = { living:'', movedOut:'合約已結束・待結清', away:'合約中・暫時沒住', notYet:'合約中・尚未入住', none:'沒有合約' };
const LEASE_STATE = { completed:'已完成', ended:'已結束・待結清', terminating:'已約定解約', holdover:'到期續住中', active:'合約中' };
function personCard(t){
  const l = L(t), st = tenantState(t), others = leasesOf(t.id).filter(x => x.id !== l.id);
  return `
    <div class="person ${t.archived ? 'archived' : ''}">
      <div class="person-name">👤 ${esc(t.name)}
        ${t.archived ? `<span class="tag">${esc(t.archivedAt)} 移至歷史</span>`
                     : `<span class="tag">${t.roomId ? '🚪 ' + esc(t.roomId) : esc(STATE_TAG[st] || '')}</span>`}</div>

      <div class="section">房客資料</div>
      <dl>
        <dt>電話</dt><dd>${show(t.phone)}</dd>
        <dt>緊急聯絡人</dt><dd>${show(t.emergencyName)}</dd>
        <dt>緊急聯絡電話</dt><dd>${show(t.emergencyPhone)}</dd>
        <dt>同住人</dt><dd>${show(t.roommateName)}</dd>
        <dt>同住人電話</dt><dd>${show(t.roommatePhone)}</dd>
        <dt>常用匯款銀行</dt><dd>${show(t.bankName)}</dd>
        <dt>常用匯款帳號</dt><dd>${show(t.bankAccount)}</dd>
        <dt>備註</dt><dd>${show(t.note)}</dd>
      </dl>

      <div class="section">租約${l.id ? `<span class="tag">${esc(LEASE_STATE[leaseState(l)])}</span>` : ''}</div>
      ${l.id ? `<dl>
        <dt>房號</dt><dd>${l.roomId ? esc(l.roomId) : '<span class="muted">還沒指定（放入房間時決定）</span>'}</dd>
        <dt>租期</dt><dd>${show(l.startDate)} ～ ${show(l.endDate)}${leaseBadge(t)}</dd>
        ${l.terminatedAt ? `<dt>解約</dt><dd class="warn">${esc(l.terminatedAt)} 解約${Number(l.terminateFee) ? `・違約金 ${money(l.terminateFee)}` : ''}${l.terminateNote ? `<div class="small muted">${esc(l.terminateNote)}</div>` : ''}</dd>` : ''}
        <dt>月租金</dt><dd>${rateDisplay(l, 'rent')}</dd>
        <dt>繳費週期</dt><dd>${PAY_CYCLE[l.payCycle] || '—'}</dd>
        <dt>電費</dt><dd>${rateDisplay(l, 'elec')}</dd>
        <dt>水費</dt><dd>${rateDisplay(l, 'water')}</dd>
        <dt>水電費收款</dt><dd>${UTIL_MODE[l.utilMode] || '—'}</dd>
        <dt>押金</dt><dd>${money(l.deposit)}</dd>
      </dl>
      ${others.length ? `<div class="small muted" style="margin-top:4px">其他合約：${others.map(o => `${esc(o.roomId || '—')} ${esc(o.startDate)}～${esc(o.terminatedAt || o.endDate || '')}（${LEASE_STATE[leaseState(o)]}）`).join('、')}</div>` : ''}`
      : '<div class="small muted">還沒有租約。按「編輯」填起租日、月租等，就會建立租約。</div>'}

      <div class="section">入住紀錄</div>
      <dl>${staysOf(t.id).map(s => `
        <dt>${s.roomId === '車庫' ? '🚗 車庫' : '🚪 ' + esc(s.roomId)}</dt>
        <dd>${show(s.moveIn)} ～ ${s.moveOut ? esc(s.moveOut) : s.needsCheck ? `<span class="warn">退租日未知</span> <button class="btn sm" data-act="fixMoveOut" data-sid="${s.id}">補填</button>` : canEditMoveIn(s) ? `預定入住 <button class="btn sm" data-act="editMoveIn" data-sid="${s.id}">修改</button>` : '入住中'}
          ${stayMeterIssues(t, s).map(i => `<div class="warn small">⚠ ${esc(issueText(i))}</div>`).join('')}</dd>`).join('')
        || '<dt>—</dt><dd class="muted">尚未入住過房間</dd>'}</dl>

      <div class="person-actions">
        ${t.archived
          ? `<button class="btn sm" data-act="restoreTenant" data-id="${t.id}">移回目前房客</button>`
          : `<button class="btn sm" data-act="editTenant" data-id="${t.id}">編輯</button>
             <button class="btn sm" data-act="openRates" data-id="${t.id}">調整單價／房租</button>
             ${canTerminate(l) ? `<button class="btn sm" data-act="terminateLease" data-id="${t.id}">解約</button>` : ''}
             ${l.terminatedAt && !l.completedAt ? `<button class="btn sm" data-act="undoTerminateLease" data-id="${t.id}">撤銷解約</button>` : ''}`}
        <button class="btn sm danger" data-act="deleteTenant" data-id="${t.id}">刪除</button>
      </div>
    </div>`;
}
// 卡片上的單價：目前單價；有調整過就註明生效日和原價
function rateDisplay(l, kind){
  const now = rateAt(l, kind, today()), ch = rateChangesOf(l, kind), last = ch.filter(c => c.from <= today()).pop();
  const next = ch.find(c => c.from > today());
  const unit = kind === 'rent' ? '' : '每度 ';
  return `${unit}${money(now)}`
    + (last ? `<span class="small muted">（${esc(last.from)} 起調整）</span>` : '')
    + (next ? `<div class="small" style="color:#b26a00">${esc(next.from)} 起改為${unit}${money(next.rate)}</div>` : '');
}
function renderTenant(){
  const current = data.tenants.filter(t => !t.archived);
  const history = data.tenants.filter(t => t.archived).sort((a,b) => (b.archivedAt||'').localeCompare(a.archivedAt||''));

  // 歷史房客畫面
  if(tenantView === 'history'){
    return `
      <div class="toolbar">
        <button class="btn" data-act="tenantView" data-v="current">← 返回</button>
        <h2>歷史房客</h2><span class="muted small">共 ${history.length} 人</span>
      </div>
      ${history.length ? `<div class="person-grid">${history.map(personCard).join('')}</div>`
                       : `<div class="empty">目前沒有歷史房客。在房客的「編輯」畫面按「移至歷史房客」，就會移到這裡。</div>`}`;
  }

  // 目前房客畫面
  return `
    <div class="toolbar">
      <h2>Tenant</h2><span class="muted small">共 ${current.length} 人</span>
      <button class="btn" data-act="loadSample">載入範例資料</button>
      <button class="btn" data-act="tenantView" data-v="history">📁 歷史房客（${history.length}）</button>
      <button class="btn primary" data-act="newTenant">＋ 新增房客</button>
    </div>
    ${current.length ? `<div class="person-grid">${current.map(personCard).join('')}</div>`
                     : `<div class="empty">還沒有房客，按右上角「＋ 新增房客」開始建立。</div>`}`;
}
/* ---------- 新增／編輯 房客表單 ---------- */
function openTenantForm(t){
  t = t || {};
  const l = t.id ? L(t) : {};
  const opt = (obj, val) => Object.entries(obj).map(([k,v]) =>
    `<option value="${k}" ${val===k?'selected':''}>${v}</option>`).join('');

  openModal(`
    <h3>${t.id ? '編輯房客' : '新增房客'}</h3>

    <div class="section">房客資料</div>
    <div class="form">
      <label><span>姓名 <span class="req">*</span></span><input id="f_name" value="${esc(t.name)}"></label>
      <label>電話<input id="f_phone" type="tel" value="${esc(t.phone)}"></label>
      <label>緊急聯絡人<input id="f_emergencyName" value="${esc(t.emergencyName)}"></label>
      <label>緊急聯絡人電話<input id="f_emergencyPhone" type="tel" value="${esc(t.emergencyPhone)}"></label>
      <label>同住人姓名<input id="f_roommateName" value="${esc(t.roommateName)}"></label>
      <label>同住人電話<input id="f_roommatePhone" type="tel" value="${esc(t.roommatePhone)}"></label>
      <label>常用匯款銀行<input id="f_bankName" value="${esc(t.bankName)}" placeholder="例如：台灣銀行"></label>
      <label>常用匯款帳號<input id="f_bankAccount" inputmode="numeric" value="${esc(t.bankAccount)}"></label>
      <label class="full">備註<textarea id="f_note">${esc(t.note)}</textarea></label>
    </div>

    <div class="section">租約資料</div>
    <div class="form">
      <label>起租日<input id="f_startDate" type="date" value="${esc(l.startDate)}"></label>
      <label>到期日<input id="f_endDate" type="date" value="${esc(l.endDate)}"></label>
      <label>月租金（起租時）<input id="f_rent" type="number" min="0" value="${esc(l.rent)}"></label>
      <label>繳費週期<select id="f_payCycle">${opt(PAY_CYCLE, l.payCycle || 'month')}</select></label>
      <label>電費（一度幾元，起租時）<input id="f_elecRate" type="number" min="0" step="0.1" value="${esc(l.elecRate)}"></label>
      <label>水費（一度幾元，起租時）<input id="f_waterRate" type="number" min="0" step="0.1" value="${esc(l.waterRate)}"></label>
      <label>水電費收費方式<select id="f_utilMode">${opt(UTIL_MODE, l.utilMode || 'monthly')}</select></label>
      <label>押金金額<input id="f_deposit" type="number" min="0" value="${esc(l.deposit)}"></label>
    </div>

    <div class="form-actions">
      ${t.id ? `<button class="btn danger" style="margin-right:auto" data-act="archiveTenant" data-id="${t.id}">移至歷史房客</button>` : ''}
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn primary" data-act="saveTenant" data-id="${t.id || ''}">儲存</button>
    </div>`);
}
function saveTenant(id){
  const v = key => $('#f_' + key).value.trim();
  const num = key => v(key) === '' ? '' : Number(v(key));

  if(!v('name')){ alert('請輸入姓名'); return; }
  if(v('startDate') && v('endDate') && v('endDate') <= v('startDate')){ alert('到期日要晚於起租日'); return; }

  // 房客資料（記在房客身上）
  const record = {
    name: v('name'), phone: v('phone'),
    emergencyName: v('emergencyName'), emergencyPhone: v('emergencyPhone'),
    roommateName: v('roommateName'), roommatePhone: v('roommatePhone'),
    bankName: v('bankName'), bankAccount: v('bankAccount'),
    note: v('note')
  };
  // 租約資料（記在目前這份合約上）
  const leaseRec = {
    startDate: v('startDate'), endDate: v('endDate'),
    rent: num('rent'), payCycle: v('payCycle'),
    elecRate: num('elecRate'), waterRate: num('waterRate'),
    utilMode: v('utilMode'), deposit: num('deposit')
  };
  const newLease = tid => ({ id: 'L' + Date.now(), tenantId: tid, roomId: '', ...leaseRec, rateChanges: [], rentAdjust: {} });

  if(id){
    const t = data.tenants.find(t => t.id === id), l = currentLease(t);
    if(l && !leaseRec.startDate){ alert('合約的起租日不能清空（要結束合約請用「解約」）'); return; }
    const apply = () => {
      Object.assign(t, record);
      if(l){
        const first = leaseStays(l)[0];
        if(first && first.moveIn === (l.startDate || '') && leaseRec.startDate) first.moveIn = leaseRec.startDate;
        Object.assign(l, leaseRec);
      }else if(leaseRec.startDate) data.leases.push(newLease(t.id));
    };
    // 會改到已到期的帳（改起租日、月租、週期、單價…）→ 先列出影響，確認後才存
    const imp = dueImpact(t, apply);
    if(imp && !confirm(`這次修改會改到「已經到期」的帳：\n\n${imp}\n\n`
        + (l && String(leaseRec.rent) !== String(l.rent) ? '如果是續約調整房租，請改用「調整單價／房租」新增生效日，過去的期別就不會變。\n\n' : '')
        + '確定要修改嗎？')) return;
    apply();
  }else{
    const tid = 't' + Date.now();
    data.tenants.push({ id: tid, ...record });
    if(leaseRec.startDate) data.leases.push(newLease(tid));
  }
  save(); closeModal(); render();
}
// ---------- 調整單價 ----------
function openRates(id){
  const t = data.tenants.find(x => x.id === id), l = currentLease(t);
  if(!l){ alert('這位房客還沒有租約，請先按「編輯」填起租日、月租'); return; }
  const periods = rentPeriods(l);
  const table = kind => {
    const name = kind === 'elec' ? '⚡ 電費' : kind === 'water' ? '💧 水費' : '🏠 房租', base = kind === 'elec' ? l.elecRate : kind === 'water' ? l.waterRate : l.rent;
    const unit = kind === 'rent' ? '月租' : '每度';
    // 房租：生效日在期中 → 從下一期開始
    const startsAt = c => { const p = periods.find(p => p.from >= c.from); return p && p.from !== c.from ? `<div class="small muted">從 ${esc(p.from)} 那期起</div>` : ''; };
    const rows = rateChangesOf(l, kind).map(c => `
      <tr><td>${esc(c.from)} 起${kind === 'rent' ? startsAt(c) : ''}</td><td class="num">${unit} ${money(c.rate)}</td>
        <td><button class="btn sm danger" data-act="deleteRate" data-id="${t.id}" data-cid="${c.id}">刪除</button></td></tr>`).join('');
    return `<div class="rate-block"><div class="util-h">${name}</div>
      <table class="mtable"><tbody>
        <tr><td>${esc(l.startDate || '起租時')}${l.startDate ? ' 起（起租）' : ''}</td><td class="num">${unit} ${money(base)}</td><td></td></tr>${rows}
      </tbody></table></div>`;
  };
  openModal(`
    <h3>調整單價／房租・${esc(t.name)}${l.roomId ? `（${esc(l.roomId)} 合約）` : ''}</h3>
    <div class="small muted" style="margin-bottom:10px">電費、水費用每期抄表「起算日」有效的單價（調價日落在抄表期間中間，這一期還是舊價，下一期才用新價）；房租每一期用「那期第一天」有效的月租（生效日在期中，從下一期開始）。新增未來的調整，已經過去的帳不會變。</div>
    ${table('rent')}${table('elec')}${table('water')}
    <div class="section">新增調整</div>
    <div class="form rate-form">
      <label>項目<select id="rt_kind"><option value="rent">房租（月租）</option><option value="elec">電費</option><option value="water">水費</option></select></label>
      <label>生效日<input type="date" id="rt_from" value="${today()}"></label>
      <label>新金額（房租：每月；水電：每度）<input type="number" min="0" step="0.1" id="rt_rate"></label>
    </div>
    <div class="form-actions">
      <button class="btn" data-act="closeModal">關閉</button>
      <button class="btn primary" data-act="addRate" data-id="${t.id}">＋ 新增調整</button>
    </div>`);
}
function addRate(id){
  const t = data.tenants.find(x => x.id === id), l = currentLease(t);
  const kind = $('#rt_kind').value, from = $('#rt_from').value, rate = $('#rt_rate').value;
  if(!from){ alert('請選擇生效日'); return; }
  if(rate === ''){ alert('請輸入新單價'); return; }
  if(l.startDate && from <= l.startDate){ alert('生效日要在起租日之後。起租時的單價請直接在「編輯」修改。'); return; }
  l.rateChanges = l.rateChanges || [];
  if(l.rateChanges.some(c => c.kind === kind && c.from === from)){ alert('這一天已經有同項目的調整了'); return; }
  const add = () => { l.rateChanges = l.rateChanges || []; l.rateChanges.push({ id:'c'+Date.now(), kind, from, rate:Number(rate) }); };
  const imp = dueImpact(t, add);   // 生效日在過去：會改到已到期的帳 → 先確認
  if(imp && !confirm(`這筆調整的生效日在過去，會改到「已經到期」的帳：\n\n${imp}\n\n確定要新增嗎？`)) return;
  add();
  save(); render(); openRates(id);
}
function deleteRate(id, cid){
  const t = data.tenants.find(x => x.id === id), l = currentLease(t), c = l.rateChanges.find(x => x.id === cid);
  const imp = dueImpact(t, () => { l.rateChanges = l.rateChanges.filter(x => x.id !== cid); });
  if(!confirm(`確定刪除「${c.from} 起${c.kind === 'rent' ? '月租' : '每度'} ${money(c.rate)}」這筆調整？`
      + (imp ? `\n\n會改到「已經到期」的帳：\n\n${imp}` : ''))) return;
  l.rateChanges = l.rateChanges.filter(x => x.id !== cid);
  save(); render(); openRates(id);
}
function archiveTenant(id){
  const t = data.tenants.find(x => x.id === id);
  // 全部結清才能歸檔（還住在房間裡的，要先到 Room 移出）
  const st = settleStatus(t);
  if(!st.ok){
    alert(`「${t.name}」還沒結清，不能移至歷史：\n\n・` + st.reasons.join('\n・')
      + '\n\n可以在「帳款」分頁的「已退租、尚未結清」收款、退押金。');
    return;
  }
  if(!confirm(`確定要把「${t.name}」移至歷史房客嗎？
（資料會保留，之後可以在「歷史房客」查看或移回）`)) return;
  doArchiveTenant(id, true);
}
function doArchiveTenant(id, noRoom){
  const t = data.tenants.find(x => x.id === id);
  let d = '';
  if(!noRoom){ d = readMoveOut(openStayOf(t.id)); if(!d) return; }
  t.archived = true; t.archivedAt = today(); if(t.roomId) t.lastRoomId = t.roomId; t.roomId = '';   // 移至歷史時一併移出房間
  openLeasesOf(t.id).forEach(l => { l.completedAt = today(); });                                      // 合約都完成
  const s = d ? closeStay(t.id, d) : null;   // 入住紀錄補上退租日
  save(); closeModal(); render(); if(s) warnHandover(t, s);
}
function restoreTenant(id){
  const t = data.tenants.find(x => x.id === id);
  if(!confirm(`確定要把「${t.name}」移回目前房客嗎？`)) return;
  t.archived = false; delete t.archivedAt;
  const last = leasesOf(t.id).pop(); if(last) delete last.completedAt;   // 最後一份合約改回「還沒完成」
  save(); render();
}
function deleteTenant(id){
  const t = data.tenants.find(x => x.id === id);
  const np = (data.payments || []).filter(p => p.tenantId === id).length, nr = (data.refunds || []).filter(r => r.tenantId === id).length;
  if(np || nr){
    alert(`「${t.name}」有 ${np ? np + ' 筆收款' : ''}${np && nr ? '、' : ''}${nr ? nr + ' 筆退款' : ''}紀錄，不能刪除。\n\n`
      + '・房客退租或不住了：結清後用「移至歷史」保留紀錄\n・收款是記錯的：先到「帳款」刪掉那幾筆收款，再刪除房客');
    return;
  }
  if(!confirm(`確定要刪除「${t.name}」嗎？`)) return;
  data.tenants = data.tenants.filter(x => x.id !== id);
  data.stays = (data.stays || []).filter(s => s.tenantId !== id);   // 入住紀錄一起刪
  data.leases = (data.leases || []).filter(l => l.tenantId !== id);  // 租約一起刪
  save(); render();
}
