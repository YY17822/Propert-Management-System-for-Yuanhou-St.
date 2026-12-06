/* =========================================================
   繳費提醒訊息視窗（帳款分頁 💬）
   ========================================================= */
let msgKind = null;
function openMessage(id, kind){
  const t = data.tenants.find(x => x.id === id), acc = accountOf(t), rem = remindersOf(t, acc);
  const kinds = ['overdue','upcoming'].filter(k => rem[k]);
  // 沒有觸發提醒時，也可以看「下一筆」的通知
  if(!kinds.length){
    const next = acc.items.find(i => i.covered < i.amount);
    if(next){ const items = acc.items.filter(i => i.due === next.due && i.covered < i.amount);
      rem.upcoming = { items, due: next.due, total: items.reduce((a,i)=>a+i.amount-i.covered,0) }; kinds.push('upcoming'); }
  }
  markRead(t, remindersOf(t, acc)); save(); render();
  if(!kinds.length){
    openModal(`<h3>💬 ${esc(t.name)}</h3><div class="muted" style="padding:20px 0;text-align:center">目前沒有需要提醒的款項 ✓</div>
      <div class="form-actions"><button class="btn" data-act="closeModal">關閉</button></div>`); return;
  }
  msgKind = kind && kinds.includes(kind) ? kind : kinds[0];
  const text = buildMessage(t, msgKind, rem[msgKind]);
  const label = { overdue:'⚠ 催繳', upcoming:'⏰ 繳費提醒' };
  openModal(`
    <h3>💬 傳給 ${esc(t.name)}</h3>
    ${kinds.length > 1 ? `<div class="seg" style="margin:8px 0 4px">${kinds.map(k => `<button class="${k===msgKind?'on':''}" data-act="msgKind" data-id="${t.id}" data-v="${k}">${label[k]}</button>`).join('')}</div>` : `<div class="small muted" style="margin:6px 0">${label[msgKind]}</div>`}
    <div class="bubble-wrap" id="msgShot"><div class="bubble">${esc(text)}</div><div class="bubble-meta">${esc(today())}</div></div>
    <details style="margin-top:10px"><summary class="small muted" style="cursor:pointer">要先改一下文字再複製？</summary>
      <textarea id="msgText" style="width:100%;min-height:180px;margin-top:6px;border:1px solid var(--line-strong);border-radius:7px;padding:8px 10px;font:inherit">${esc(text)}</textarea></details>
    <div class="small muted" style="margin-top:8px">可以按「複製文字」貼到 LINE，或直接截圖上面的對話框傳給房客。訊息內容可以到「設定」分頁修改。</div>
    <div class="form-actions">
      <button class="btn" data-act="closeModal">關閉</button>
      <button class="btn primary" data-act="copyMsg">📋 複製文字</button>
    </div>`);
}
async function copyMsg(){
  const text = $('#msgText').value;
  try{ await navigator.clipboard.writeText(text); }
  catch(e){ const ta = $('#msgText'); ta.closest('details').open = true; ta.select(); try{ document.execCommand('copy'); }catch(_){} }
  const btn = $('[data-act=copyMsg]'); if(btn){ btn.textContent = '✓ 已複製'; setTimeout(() => { if(btn) btn.textContent = '📋 複製文字'; }, 1500); }
}
