/* संजय अमृत डेयरी — Addons Module v2.3 (Empty All Trash Fix + Customer Manage + Month Nav + Entry Delete) */
(function () {
  let booted = false;
  let prMode = 'absent';
  let reqTab = 'pending';
  let cashTab = 'drawer';
  let trashTab = 'trash';
  let auditFilter = 'all';
  let stkMode = 'convert';
  let homeStatusFilter = 'all';
  let umStatusFilter = 'all';
  let emptyingTrash = false;

  const ITEM_RATES = { Curd: 80, Ghee: 700, Paneer: 360, Khoya: 400 };
  const ITEM_HI = { Curd: 'दही', Ghee: 'घी', Paneer: 'पनीर', Khoya: 'खोया', Milk: 'दूध', Other: 'अन्य' };
  const PROD_LIST = ['Curd', 'Paneer', 'Ghee', 'Khoya'];
  const DAYS_HI = ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'];
  const MONTHS_HI = ['जन', 'फर', 'मार्च', 'अप्रै', 'मई', 'जून', 'जुल', 'अग', 'सितं', 'अक्टू', 'नव', 'दिसं'];

  function isCustomerPortalUrl() {
    const p = new URLSearchParams(window.location.search);
    return p.get('portal') === 'customer' || !!p.get('passbook');
  }
  function isCustInactive(c) {
    return !!c && (c.status === 'Paused' || c.status === 'Inactive');
  }
  function addDaysLocal(ds, n) {
    const d = parseYMD(ds);
    d.setDate(d.getDate() + n);
    return toLocalYMD(d);
  }
  function daysBetweenLocal(a, b) {
    return Math.round((parseYMD(b) - parseYMD(a)) / 86400000);
  }
  function shiftMonthStr(ym, delta) {
    const clean = String(ym || toLocalYMD().slice(0, 7)).slice(0, 7);
    const parts = clean.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  function fmtYmHi(ym) {
    const clean = String(ym || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(clean)) return clean;
    const parts = clean.split('-').map(Number);
    return `${MONTHS_HI[parts[1] - 1] || ''} ${parts[0]}`;
  }
  function fmtEntryDateHi(ds) {
    const clean = String(ds || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
    const parts = clean.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    return `${DAYS_HI[d.getDay()]}, ${parts[2]} ${MONTHS_HI[parts[1] - 1]}`;
  }
  function cleanTimeStr(t) {
    const s = String(t || '').trim();
    if (!s || s.indexOf('1899') !== -1 || /^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
    return s;
  }
  function ensureArrays() {
    ['cattle', 'milking', 'requests', 'stockLog', 'cashClose', 'suppliers', 'supplierTx', 'eventOrders', 'waQueue', 'trash', 'auditLog'].forEach(k => {
      if (!Array.isArray(state[k])) state[k] = [];
    });
  }
  function isBuyCustomer(cid) {
    const c = state.customers.find(x => String(x.id) === String(cid));
    return c?.type === 'Buy';
  }
  function actorLabel() {
    return state.role === 'delivery' ? 'Delivery' : 'Owner';
  }
  function fmtShortTime(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleDateString('hi-IN', { day: '2-digit', month: 'short' }) + ' ' +
        d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    } catch { return String(iso || '').slice(0, 16); }
  }
  function formatShortItem(type, it) {
    if (!it) return '-';
    if (type === 'Entry') return `${String(it.date).slice(0, 10)} ${it.shift} ${it.category} ${it.qty}L @ ₹${it.rate} = ₹${it.total}`;
    if (type === 'Customer') return `${it.name} (${it.phone || '-'}) [${it.status || 'Active'}] Cow:₹${it.rateCow} Buf:₹${it.rateBuffalo}`;
    if (type === 'Payment') return `${it.date} ₹${it.amount} (${it.mode})`;
    if (type === 'Expense') return `${it.date} ${it.title} ₹${it.amount}`;
    if (type === 'Cattle') return `${it.name} (${it.status})`;
    if (type === 'StockLog') return `${it.date} ${it.type} ${it.milkUsedL}L ${it.product || ''} ${it.productQtyKg || ''}`;
    return JSON.stringify(it).slice(0, 80);
  }
  function makeAuditRec(action, entityType, entityId, summary, oldVal, newVal, actor) {
    const rec = {
      id: uid('aud'),
      timestamp: new Date().toISOString(),
      actor: actor || actorLabel(),
      action, entityType, entityId: String(entityId || ''),
      summary: summary || '',
      oldVal: oldVal || '',
      newVal: newVal || ''
    };
    state.auditLog.push(rec);
    if (state.auditLog.length > 200) state.auditLog = state.auditLog.slice(-200);
    return rec;
  }
  function makeTrashRec(entityType, item, label) {
    return {
      id: uid('tr'),
      entityType,
      originalId: String(item.id),
      label: label || formatShortItem(entityType, item),
      payload: JSON.stringify(item),
      deletedAt: new Date().toISOString(),
      deletedBy: actorLabel(),
      expiresAt: addDaysLocal(toLocalYMD(), 30)
    };
  }
  function isViewActive(name) {
    return document.getElementById('view-' + name)?.classList.contains('active');
  }
  function escJs(s) {
    return String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }

  function injectFixStyles() {
    if (document.getElementById('mkFixStyles')) return;
    const st = document.createElement('style');
    st.id = 'mkFixStyles';
    st.textContent = `
      #view-customer .mk-month-row,
      #view-customer .mk-month-nav,
      #view-customer .mk-arrow {
        position: relative; z-index: 20; pointer-events: auto;
      }
      #view-customer .mk-arrow {
        min-width: 36px; min-height: 36px; display: inline-flex;
        align-items: center; justify-content: center;
        touch-action: manipulation; cursor: pointer;
      }
      #view-customer .mk-buyer-badge { pointer-events: none; }
      #custTab-list { padding-bottom: 112px !important; }

      .mk-trash-top {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        background: #fef2f2; border-bottom: 1px solid #fecaca;
        padding: 10px 12px; font-size: 12px;
      }
      .mk-trash-top .muted-xs { color: #991b1b; font-weight: 600; }

      .mk-status-bar {
        display: grid; grid-template-columns: 1fr 1fr 1fr 1.15fr; gap: 5px; margin: 0 0 8px;
      }
      .mk-st-chip {
        border: 1px solid #e2e8f0; background: #fff; color: #334155;
        border-radius: 10px; padding: 6px 4px; font-size: 11.2px; font-weight: 700;
        cursor: pointer; text-align: center; white-space: nowrap;
      }
      .mk-st-chip.active { background: #1266e3; border-color: #1266e3; color: #fff; }
      .mk-st-chip.mgr { background: #eff6ff; border-color: #93c5fd; color: #1d4ed8; }

      .mk-cust-row.is-inactive { opacity: 0.72; background: #f8fafc; }
      .mk-cust-right { gap: 5px !important; }
      .mk-add-btn { padding: 7px 9px !important; font-size: 12px !important; }
      .mk-more-btn {
        width: 28px; height: 32px; border-radius: 9px; border: 1px solid #e2e8f0;
        background: #f1f5f9; color: #334155; font-size: 17px; font-weight: 800;
        cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
        flex-shrink: 0; line-height: 1;
      }
      .mk-more-btn:active { background: #dbeafe; }
      .mk-inact-pill {
        display: inline-block; background: #fee2e2; color: #b91c1c;
        font-size: 9.5px; font-weight: 800; padding: 1px 6px; border-radius: 999px; margin-left: 4px;
      }

      .mk-det-ctrl {
        display: grid; grid-template-columns: 1.35fr 0.85fr 1fr; gap: 6px;
      }
      .mk-ctrl-btn {
        border: 1px solid #e2e8f0; border-radius: 10px; padding: 8px 6px;
        font-size: 11.8px; font-weight: 800; cursor: pointer; text-align: center;
        background: #fff; color: #1e293b;
      }
      .mk-ctrl-btn.deact { background: #fff7ed; border-color: #fdba74; color: #c2410c; }
      .mk-ctrl-btn.act { background: #dcfce7; border-color: #86efac; color: #166534; }
      .mk-ctrl-btn.edit { background: #eff6ff; border-color: #93c5fd; color: #1d4ed8; }
      .mk-ctrl-btn.del { background: #fee2e2; border-color: #fca5a5; color: #b91c1c; }

      .mk-act-head {
        background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px;
        padding: 11px 13px; margin-bottom: 10px;
      }
      .mk-act-list { display: flex; flex-direction: column; gap: 8px; }
      .mk-act-item {
        width: 100%; border: 1px solid #e2e8f0; background: #fff; color: #0f172a;
        border-radius: 13px; padding: 12px 14px; font-size: 14px; font-weight: 700;
        text-align: left; cursor: pointer; display: flex; align-items: center; gap: 10px;
      }
      .mk-act-item.warn { background: #fff7ed; border-color: #fed7aa; color: #c2410c; }
      .mk-act-item.ok { background: #f0fdf4; border-color: #bbf7d0; color: #166534; }
      .mk-act-item.danger { background: #fef2f2; border-color: #fecaca; color: #b91c1c; }
      .mk-edit-actbar {
        display: grid; grid-template-columns: 1.2fr 1fr; gap: 8px; margin-top: 9px;
      }

      .mk-um-row {
        display: flex; flex-direction: column; gap: 8px;
        padding: 12px 13px; border-bottom: 1px solid #e9eef5; background: #fff;
      }
      .mk-um-row.inactive { background: #f8fafc; opacity: 0.85; }
      .mk-um-acts { display: grid; grid-template-columns: 1.25fr 0.85fr 0.85fr; gap: 6px; }
      .mk-um-st {
        font-size: 10.5px; font-weight: 800; padding: 2px 7px; border-radius: 999px; margin-left: 5px;
      }
      .mk-um-st.on { background: #dcfce7; color: #166534; }
      .mk-um-st.off { background: #fee2e2; color: #b91c1c; }

      .mk-dup-banner {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        background: #fef2f2; border: 1.5px solid #fca5a5; color: #991b1b;
        padding: 9px 11px; font-size: 12px; font-weight: 700; border-radius: 12px; margin: 8px;
      }
      .mk-dup-btn {
        background: #dc2626; color: #fff; border: none; border-radius: 8px;
        padding: 6px 10px; font-size: 11.5px; font-weight: 700; cursor: pointer; white-space: nowrap;
      }
      .mk-dup-btn:disabled { opacity: 0.6; cursor: not-allowed; }
      .mk-fe-row {
        display: flex; align-items: flex-start; gap: 10px;
        padding: 12px; border-bottom: 1px solid #e9eef5; background: #fff;
      }
      .mk-fe-row.exact-dup { background: #fff5f5; border-left: 4px solid #dc2626; }
      .mk-fe-row.shift-dup { background: #fffbeb; border-left: 4px solid #f59e0b; }
      .mk-fe-box {
        min-width: 68px; border-radius: 13px; border: 1.5px solid #86efac;
        background: #f0fdf4; padding: 8px 6px 6px; text-align: center;
        position: relative; overflow: hidden; flex-shrink: 0;
      }
      .mk-fe-box.buf { border-color: #93c5fd; background: #eff6ff; }
      .mk-fe-box.oth { border-color: #fcd34d; background: #fffbeb; }
      .mk-fe-box.abs { border-color: #fca5a5; background: #fef2f2; }
      .mk-fe-rib {
        position: absolute; top: 5px; right: -16px; transform: rotate(45deg);
        background: #16a34a; color: #fff; font-size: 7.5px; font-weight: 800;
        padding: 1px 18px; letter-spacing: 0.4px;
      }
      .mk-fe-box.buf .mk-fe-rib { background: #2563eb; }
      .mk-fe-box.oth .mk-fe-rib { background: #d97706; }
      .mk-fe-box.abs .mk-fe-rib { background: #dc2626; }
      .mk-fe-qty { font-size: 16px; font-weight: 800; color: #0f172a; margin-top: 3px; line-height: 1.1; }
      .mk-fe-rate { font-size: 10.5px; font-weight: 700; color: #15803d; margin-top: 2px; }
      .mk-fe-box.buf .mk-fe-rate { color: #1d4ed8; }
      .mk-fe-box.oth .mk-fe-rate { color: #b45309; }
      .mk-fe-box.abs .mk-fe-rate { color: #b91c1c; }
      .mk-fe-mid { flex: 1; min-width: 0; }
      .mk-fe-date { font-size: 14px; font-weight: 800; color: #0f172a; line-height: 1.25; }
      .mk-fe-time { font-size: 11px; color: #64748b; font-weight: 600; margin-left: 4px; }
      .mk-fe-tags { display: flex; flex-wrap: wrap; gap: 4px; margin: 4px 0 2px; }
      .mk-fe-tag {
        font-size: 10.5px; font-weight: 700; padding: 2px 6px; border-radius: 6px;
        background: #f1f5f9; color: #334155;
      }
      .mk-fe-tag.morn { background: #fef3c7; color: #92400e; }
      .mk-fe-tag.eve { background: #e0f2fe; color: #075985; }
      .mk-fe-tag.auto { background: #ede9fe; color: #5b21b6; }
      .mk-fe-tag.cash { background: #dcfce7; color: #166534; }
      .mk-fe-tag.dup { background: #fee2e2; color: #b91c1c; }
      .mk-fe-tag.sdup { background: #fef3c7; color: #92400e; }
      .mk-fe-rem { font-size: 11.5px; color: #64748b; word-break: break-word; }
      .mk-fe-right { display: flex; flex-direction: column; align-items: flex-end; gap: 5px; flex-shrink: 0; }
      .mk-fe-amt { font-size: 15px; font-weight: 800; color: #15803d; }
      .mk-fe-amt.abs { color: #dc2626; }
      .mk-fe-acts { display: flex; align-items: center; gap: 4px; }
      .mk-fe-btn {
        border: none; border-radius: 7px; padding: 4px 7px; font-size: 11px; font-weight: 700;
        cursor: pointer; line-height: 1.2;
      }
      .mk-fe-btn.share { background: #dcfce7; color: #15803d; }
      .mk-fe-btn.edit { background: #eff6ff; color: #1d4ed8; }
      .mk-fe-btn.del { background: #fee2e2; color: #dc2626; }
    `;
    document.head.appendChild(st);
  }

  /* =========================================================================
     1. BOOTSTRAP
     ========================================================================= */
  window.addEventListener('DOMContentLoaded', () => {
    if (booted) return;
    booted = true;
    ensureArrays();
    injectFixStyles();

    if (isCustomerPortalUrl()) {
      hookPortalFunctions();
      if (typeof portalActiveCustomerId !== 'undefined' && portalActiveCustomerId) {
        renderPortalExtras();
      }
      return;
    }

    injectHubAndDrawer();
    injectStatusFilterBar();
    injectViews();
    injectCustActionModal();
    injectDetailExtraStrip();
    enhanceCustomerModalStatus();
    hookOwnerFunctions();
    bindDetailMonthNav();

    setTimeout(() => {
      bindDetailMonthNav();
      injectStatusFilterBar();
      enhanceCustomerModalStatus();
      enhanceHomeCustomerRows();
      if (selectedCustomerId && isViewActive('customer')) renderCleanEntryList(selectedCustomerId);
      if (navigator.onLine && state.apiUrl) window.syncFromCloud();
    }, 150);
  });

  /* =========================================================================
     2. CUSTOMER ACTIVE/DEACTIVATE, DELETE & MANAGE USERS SCREEN
     ========================================================================= */
  function injectStatusFilterBar() {
    const list = document.getElementById('customerList');
    if (!list || document.getElementById('mkStatusFilterBar')) return;
    list.insertAdjacentHTML('beforebegin', `
      <div class="mk-status-bar" id="mkStatusFilterBar">
        <button type="button" class="mk-st-chip active" id="stBtnAll" onclick="setHomeStatusFilter('all', this)">सभी (<span id="stCntAll">0</span>)</button>
        <button type="button" class="mk-st-chip" id="stBtnAct" onclick="setHomeStatusFilter('Active', this)">सक्रिय (<span id="stCntAct">0</span>)</button>
        <button type="button" class="mk-st-chip" id="stBtnPau" onclick="setHomeStatusFilter('Paused', this)">बंद (<span id="stCntPau">0</span>)</button>
        <button type="button" class="mk-st-chip mgr owner-only" onclick="switchView('users')">👥 मैनेज</button>
      </div>`);
  }

  function injectCustActionModal() {
    if (document.getElementById('modal-cust-actions')) return;
    document.body.insertAdjacentHTML('beforeend', `
      <div class="modal-backdrop" id="modal-cust-actions" onclick="if(event.target===this) closeModal('modal-cust-actions')">
        <div class="modal-sheet">
          <div class="modal-header">
            <div class="modal-title">ग्राहक विकल्प</div>
            <button class="close-btn" onclick="closeModal('modal-cust-actions')">×</button>
          </div>
          <div id="custActBody"></div>
        </div>
      </div>`);
  }

  function enhanceCustomerModalStatus() {
    const stSel = document.getElementById('cStatus');
    if (stSel) {
      const opts = stSel.querySelectorAll('option');
      if (opts[0]) opts[0].textContent = '✅ Active (सक्रिय / चालू)';
      if (opts[1]) opts[1].textContent = '⛔ Deactivated / छुट्टी (बंद)';
    }
    const modal = document.querySelector('#modal-customer .modal-sheet');
    if (!modal || document.getElementById('cEditActionBar')) return;
    const saveBtn = modal.querySelector('button[onclick="saveCustomerForm()"]');
    if (saveBtn) {
      saveBtn.insertAdjacentHTML('afterend', `
        <div class="mk-edit-actbar owner-only" id="cEditActionBar" style="display:none">
          <button type="button" class="mk-ctrl-btn deact" id="cToggleActiveBtn" onclick="toggleCustomerFromModal()">⛔ डिएक्टिवेट करें</button>
          <button type="button" class="mk-ctrl-btn del" onclick="deleteCustomerFromModal()">🗑️ ग्राहक डिलीट</button>
        </div>`);
    }
  }

  function syncModalEditActionBar(cid) {
    const bar = document.getElementById('cEditActionBar');
    const tog = document.getElementById('cToggleActiveBtn');
    if (!bar || !tog) return;
    const c = cid ? state.customers.find(x => String(x.id) === String(cid)) : null;
    if (!c) { bar.style.display = 'none'; return; }
    bar.style.display = 'grid';
    const inactive = isCustInactive(c);
    tog.className = 'mk-ctrl-btn ' + (inactive ? 'act' : 'deact');
    tog.textContent = inactive ? '✅ एक्टिवेट (चालू) करें' : '⛔ डिएक्टिवेट (बंद) करें';
  }

  window.toggleCustomerFromModal = function () {
    const cid = document.getElementById('cId')?.value; if (!cid) return;
    window.toggleCustomerStatusById(cid);
    const c = state.customers.find(x => String(x.id) === String(cid));
    const stSel = document.getElementById('cStatus');
    if (stSel && c) stSel.value = c.status;
    syncModalEditActionBar(cid);
  };

  window.deleteCustomerFromModal = function () {
    const cid = document.getElementById('cId')?.value; if (!cid) return;
    window.deleteCustomerById(cid);
  };

  window.setHomeStatusFilter = function (val, btn) {
    homeStatusFilter = val;
    document.querySelectorAll('#mkStatusFilterBar .mk-st-chip').forEach(b => {
      if (!b.classList.contains('mgr')) b.classList.remove('active');
    });
    if (btn) btn.classList.add('active');
    applyHomeStatusFilter();
  };

  function applyHomeStatusFilter() {
    const total = state.customers.length;
    const inactiveCnt = state.customers.filter(isCustInactive).length;
    const activeCnt = total - inactiveCnt;
    const elAll = document.getElementById('stCntAll');
    const elAct = document.getElementById('stCntAct');
    const elPau = document.getElementById('stCntPau');
    if (elAll) elAll.textContent = total;
    if (elAct) elAct.textContent = activeCnt;
    if (elPau) elPau.textContent = inactiveCnt;

    const listBox = document.getElementById('customerList'); if (!listBox) return;
    const oldEmpty = document.getElementById('mkNoStatusMatch'); if (oldEmpty) oldEmpty.remove();

    let visible = 0;
    listBox.querySelectorAll('.mk-cust-row').forEach(row => {
      const left = row.querySelector('.mk-cust-left');
      const m = (left?.getAttribute('onclick') || '').match(/openCustomerDetail\('([^']+)'\)/);
      const c = m ? state.customers.find(x => String(x.id) === String(m[1])) : null;
      if (!c) return;
      const inactive = isCustInactive(c);
      let show = true;
      if (homeStatusFilter === 'Active') show = !inactive;
      else if (homeStatusFilter === 'Paused') show = inactive;
      row.style.display = show ? 'flex' : 'none';
      if (show) visible++;
    });

    if (visible === 0 && listBox.querySelectorAll('.mk-cust-row').length > 0) {
      const msg = homeStatusFilter === 'Paused' ? 'कोई बंद (Deactivated) ग्राहक नहीं है' : 'इस फिल्टर में कोई ग्राहक नहीं है';
      listBox.insertAdjacentHTML('beforeend', `<div id="mkNoStatusMatch" style="text-align:center;padding:24px;color:var(--muted);font-size:13px">${msg}</div>`);
    }
  }

  window.openCustActionSheet = function (cid) {
    const c = state.customers.find(x => String(x.id) === String(cid)); if (!c) return;
    const b = getCustomerBalances(c.id, state.viewMonth);
    const inactive = isCustInactive(c);
    const isOwner = state.role !== 'delivery';
    const cidJs = escJs(c.id);
    const entryCnt = state.entries.filter(e => String(e.customerId) === String(c.id)).length;

    document.getElementById('custActBody').innerHTML = `
      <div class="mk-act-head">
        <div class="between-row">
          <div>
            <strong style="font-size:16px">${escapeHtml(c.name)}</strong>
            <span class="mk-um-st ${inactive ? 'off' : 'on'}">${inactive ? '⛔ बंद / निष्क्रिय' : '✅ सक्रिय'}</span>
          </div>
          <strong class="${b.netDue > 0 ? 'c-red' : 'c-green'}">${b.netDue >= 0 ? 'Due ' : 'Adv '}${fmtRs(Math.abs(b.netDue))}</strong>
        </div>
        <div class="muted-xs" style="margin-top:3px">📞 ${escapeHtml(c.phone || 'नंबर नहीं')} • ${c.type === 'Buy' ? 'पशुपालक (Buy)' : 'ग्राहक (Sell)'} • ${entryCnt} एंट्रीज</div>
      </div>
      <div class="mk-act-list">
        <button type="button" class="mk-act-item" onclick="closeModal('modal-cust-actions');openCustomerDetail('${cidJs}')">📖 पूरा खाता खोलें</button>
        ${isOwner ? `<button type="button" class="mk-act-item" onclick="closeModal('modal-cust-actions');openCustomerModal('${cidJs}')">✏️ एडिट करें (नाम / मोबाइल / रेट)</button>` : ''}
        <button type="button" class="mk-act-item ${inactive ? 'ok' : 'warn'}" onclick="toggleCustomerStatusById('${cidJs}')">
          ${inactive ? '✅ एक्टिवेट करें (खाता चालू करें)' : '⛔ डिएक्टिवेट करें (अस्थायी बंद / छुट्टी)'}
        </button>
        ${isOwner ? `<button type="button" class="mk-act-item danger" onclick="deleteCustomerById('${cidJs}')">🗑️ ग्राहक डिलीट करें (30-दिन Trash)</button>` : ''}
      </div>`;
    openModal('modal-cust-actions');
  };

  window.toggleCustomerStatusById = function (cid) {
    const c = state.customers.find(x => String(x.id) === String(cid)); if (!c) return;
    const oldStatus = isCustInactive(c) ? 'Paused' : 'Active';
    const nextStatus = oldStatus === 'Paused' ? 'Active' : 'Paused';
    c.status = nextStatus;
    const label = nextStatus === 'Paused' ? 'डिएक्टिवेट (बंद)' : 'एक्टिवेट (चालू)';
    const aud = makeAuditRec('Status', 'Customer', c.id, `${c.name} को ${label} किया गया`, oldStatus, nextStatus);
    if (typeof saveLocalState === 'function') saveLocalState();
    pushToCloud({ action: 'batchSync', ops: [{ action: 'saveCustomer', data: c }, { action: 'saveAudit', data: aud }] });
    closeModal('modal-cust-actions');
    renderAll();
    if (isViewActive('users')) renderUsersMgmtView();
    showToast(nextStatus === 'Paused' ? `⛔ ${c.name} बंद (Deactivated) हो गया` : `✅ ${c.name} चालू (Active) हो गया`);
  };

  window.deleteCustomerById = function (cid) {
    const item = state.customers.find(x => String(x.id) === String(cid)); if (!item) return;
    const b = getCustomerBalances(item.id, state.viewMonth);
    const entryCnt = state.entries.filter(e => String(e.customerId) === String(item.id)).length;
    const dueLine = b.netDue !== 0 ? `\nबकाया/एडवांस: ${b.netDue > 0 ? 'Due ' : 'Adv '}${fmtRs(Math.abs(b.netDue))}` : '';
    if (!confirm(`"${item.name}" को डिलीट करके Trash (30 दिन Undo) में भेजें?${dueLine}\nदर्ज एंट्रीज: ${entryCnt}\n(पुरानी एंट्रीज Trash से वापस लाने पर फिर जुड़ जाएंगी)`)) return;

    const tr = makeTrashRec('Customer', item, `ग्राहक: ${item.name} (${item.phone || '-'})`);
    const aud = makeAuditRec('Delete', 'Customer', item.id, `ग्राहक डिलीट: ${item.name}`, formatShortItem('Customer', item), 'Trash में');
    state.trash.unshift(tr);
    state.customers = state.customers.filter(x => String(x.id) !== String(cid));
    if (typeof saveLocalState === 'function') saveLocalState();
    pushToCloud({ action: 'batchSync', ops: [{ action: 'saveTrash', data: tr }, { action: 'saveAudit', data: aud }, { action: 'deleteCustomer', id: item.id }] });
    closeModal('modal-cust-actions');
    closeModal('modal-customer');
    if (String(selectedCustomerId) === String(cid)) { selectedCustomerId = null; switchView('home'); }
    renderAll();
    if (isViewActive('users')) renderUsersMgmtView();
    showToast(`🗑️ "${item.name}" Trash में भेजा गया`);
  };

  window.setUmFilter = function (f, btn) {
    umStatusFilter = f;
    btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    renderUsersMgmtView();
  };

  window.renderUsersMgmtView = function () {
    const box = document.getElementById('umList'); if (!box) return;
    const q = (document.getElementById('umSearch')?.value || '').toLowerCase().trim();
    const total = state.customers.length;
    const inactiveCnt = state.customers.filter(isCustInactive).length;
    const elT = document.getElementById('umCntAll'); if (elT) elT.textContent = total;
    const elA = document.getElementById('umCntAct'); if (elA) elA.textContent = total - inactiveCnt;
    const elP = document.getElementById('umCntPau'); if (elP) elP.textContent = inactiveCnt;

    const list = state.customers.filter(c => {
      const inactive = isCustInactive(c);
      if (umStatusFilter === 'Active' && inactive) return false;
      if (umStatusFilter === 'Paused' && !inactive) return false;
      if (q && !(String(c.name || '').toLowerCase().includes(q) || String(c.phone || '').includes(q))) return false;
      return true;
    }).sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

    if (!list.length) { box.innerHTML = `<div style="text-align:center;padding:24px;color:var(--muted);font-size:13px">कोई ग्राहक नहीं मिला</div>`; return; }

    box.innerHTML = list.map(c => {
      const inactive = isCustInactive(c);
      const b = getCustomerBalances(c.id, state.viewMonth);
      const cnt = state.entries.filter(e => String(e.customerId) === String(c.id)).length;
      const cidJs = escJs(c.id);
      return `<div class="mk-um-row ${inactive ? 'inactive' : ''}">
        <div class="between-row" onclick="openCustomerDetail('${cidJs}')" style="cursor:pointer">
          <div class="min-w0">
            <div><strong style="font-size:14.5px">${escapeHtml(c.name)}</strong><span class="mk-um-st ${inactive ? 'off' : 'on'}">${inactive ? 'बंद' : 'सक्रिय'}</span></div>
            <div class="muted-xs">📞 ${escapeHtml(c.phone || '-')} • ${c.type === 'Buy' ? 'Buy' : 'Sell'} • ${c.milkType} ₹${getCustomerRate(c, c.milkType)}/L • ${cnt} एंट्री</div>
          </div>
          <strong class="${b.netDue > 0 ? 'c-red' : 'c-green'}">${fmtRs(Math.abs(b.netDue))}</strong>
        </div>
        <div class="mk-um-acts">
          <button type="button" class="mk-ctrl-btn ${inactive ? 'act' : 'deact'}" onclick="toggleCustomerStatusById('${cidJs}')">${inactive ? '✅ चालू करें' : '⛔ बंद करें'}</button>
          <button type="button" class="mk-ctrl-btn edit" onclick="openCustomerModal('${cidJs}')">✏️ एडिट</button>
          <button type="button" class="mk-ctrl-btn del" onclick="deleteCustomerById('${cidJs}')">🗑️ डिलीट</button>
        </div>
      </div>`;
    }).join('');
  };

  /* =========================================================================
     3. MONTH NAVIGATION FIX (< दिसं 2026 >) + ENTRY LIST WITH DELETE
     ========================================================================= */
  window.stepCustomerMonth = function (delta) {
    const curYm = state.viewMonth || (state.viewDate || toLocalYMD()).slice(0, 7);
    const nextYm = shiftMonthStr(curYm, delta);
    state.viewMonth = nextYm;
    const parts = nextYm.split('-').map(Number);
    const oldDay = Number((state.viewDate || toLocalYMD()).slice(8, 10)) || 1;
    const maxDay = new Date(parts[0], parts[1], 0).getDate();
    state.viewDate = `${nextYm}-${String(Math.min(oldDay, maxDay)).padStart(2, '0')}`;
    if (typeof saveLocalState === 'function') saveLocalState();
    if (typeof renderAll === 'function') renderAll();
    const lbl = document.getElementById('detPeriodLabel'); if (lbl) lbl.textContent = fmtYmHi(nextYm);
    const mp = document.getElementById('detMonthPicker'); if (mp) mp.value = nextYm;
    if (selectedCustomerId) renderCleanEntryList(selectedCustomerId);
  };

  function ensureMonthPickerOnDetail() {
    const lbl = document.getElementById('detPeriodLabel');
    if (!lbl || document.getElementById('detMonthPicker')) return;
    lbl.style.cursor = 'pointer';
    const wrap = document.createElement('label');
    wrap.style.cssText = 'position:relative;display:inline-flex;align-items:center;cursor:pointer;';
    lbl.parentNode.insertBefore(wrap, lbl);
    wrap.appendChild(lbl);
    const inp = document.createElement('input');
    inp.type = 'month'; inp.id = 'detMonthPicker';
    inp.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;z-index:2;';
    inp.value = state.viewMonth || toLocalYMD().slice(0, 7);
    inp.onchange = function () {
      if (!this.value) return;
      state.viewMonth = this.value;
      const parts = this.value.split('-').map(Number);
      const oldDay = Number((state.viewDate || toLocalYMD()).slice(8, 10)) || 1;
      const maxDay = new Date(parts[0], parts[1], 0).getDate();
      state.viewDate = `${this.value}-${String(Math.min(oldDay, maxDay)).padStart(2, '0')}`;
      if (typeof saveLocalState === 'function') saveLocalState();
      if (typeof renderAll === 'function') renderAll();
      lbl.textContent = fmtYmHi(this.value);
      if (selectedCustomerId) renderCleanEntryList(selectedCustomerId);
    };
    wrap.appendChild(inp);
  }

  function bindDetailMonthNav() {
    const nav = document.querySelector('#view-customer .mk-month-nav'); if (!nav) return;
    const btns = nav.querySelectorAll('button.mk-arrow');
    if (btns.length >= 2) {
      btns[0].removeAttribute('onclick'); btns[1].removeAttribute('onclick');
      btns[0].onclick = function (e) { e.preventDefault(); e.stopPropagation(); window.stepCustomerMonth(-1); };
      btns[1].onclick = function (e) { e.preventDefault(); e.stopPropagation(); window.stepCustomerMonth(1); };
    }
    ensureMonthPickerOnDetail();
    const mp = document.getElementById('detMonthPicker'); if (mp && state.viewMonth) mp.value = state.viewMonth;
    const lbl = document.getElementById('detPeriodLabel'); if (lbl && state.viewMonth) lbl.textContent = fmtYmHi(state.viewMonth);
  }

  function renderCleanEntryList(cid) {
    const box = document.getElementById('custTab-list'); if (!box || !cid) return;
    const ym = String(state.viewMonth || toLocalYMD().slice(0, 7)).slice(0, 7);
    const list = state.entries
      .filter(e => String(e.customerId) === String(cid) && String(e.date || '').slice(0, 10).startsWith(ym))
      .sort((a, b) => {
        const da = String(a.date || '').slice(0, 10), db = String(b.date || '').slice(0, 10);
        if (da !== db) return db.localeCompare(da);
        if (a.shift !== b.shift) return a.shift === 'Evening' ? -1 : 1;
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      });

    const cntEl = document.getElementById('detEntryCount'); if (cntEl) cntEl.textContent = list.length;

    const exactMap = {}, shiftMap = {};
    list.forEach(en => {
      const ds = String(en.date || '').slice(0, 10), cat = en.category || 'Milk', mt = en.milkType || 'Cow';
      const ek = `${ds}|${en.shift}|${cat}|${mt}|${Number(en.qty || 0).toFixed(2)}`;
      const sk = `${ds}|${en.shift}|${cat}`;
      exactMap[ek] = (exactMap[ek] || 0) + 1;
      shiftMap[sk] = (shiftMap[sk] || 0) + 1;
    });

    const exactDupExtraCount = Object.values(exactMap).reduce((s, c) => s + (c > 1 ? c - 1 : 0), 0);
    let bannerHtml = exactDupExtraCount > 0 ? `<div class="mk-dup-banner"><span>⚠️ ${exactDupExtraCount} एक जैसी डबल एंट्री मिलीं</span><button type="button" class="mk-dup-btn" onclick="removeExactDuplicatesForCustomer('${escJs(cid)}')">डबल हटाएं (1 रखें)</button></div>` : '';

    if (!list.length) { box.innerHTML = `<div style="text-align:center;padding:28px 16px;color:var(--muted)">${fmtYmHi(ym)} में कोई एंट्री नहीं है</div>`; return; }

    const rowsHtml = list.map(en => {
      const ds = String(en.date || '').slice(0, 10), cat = en.category || 'Milk', mt = en.milkType || 'Cow';
      const qty = Number(en.qty || 0), rate = Number(en.rate || 0), total = Number(en.total || 0);
      const ek = `${ds}|${en.shift}|${cat}|${mt}|${qty.toFixed(2)}`, sk = `${ds}|${en.shift}|${cat}`;
      const isExactDup = exactMap[ek] > 1, isShiftDup = !isExactDup && shiftMap[sk] > 1;
      const isMilk = cat === 'Milk', unit = isMilk ? 'L' : 'Kg';
      let boxCls = '', ribTxt = mt === 'Buffalo' ? 'BUF' : (mt === 'Other' ? 'OTH' : 'COW');
      if (qty === 0) { boxCls = 'abs'; ribTxt = '0'; }
      else if (!isMilk) { boxCls = 'oth'; ribTxt = cat.slice(0, 4).toUpperCase(); }
      else if (mt === 'Buffalo') { boxCls = 'buf'; }
      else if (mt === 'Other') { boxCls = 'oth'; }

      const timeClean = cleanTimeStr(en.time), eidJs = escJs(en.id), cidJs = escJs(cid);
      return `<div class="mk-fe-row ${isExactDup ? 'exact-dup' : (isShiftDup ? 'shift-dup' : '')}" onclick="openEntryModal('${cidJs}', '${eidJs}')">
        <div class="mk-fe-box ${boxCls}">
          <span class="mk-fe-rib">${escapeHtml(ribTxt)}</span>
          <div class="mk-fe-qty">${qty.toFixed(2)} ${unit}</div>
          <div class="mk-fe-rate">₹${rate}/${unit}</div>
        </div>
        <div class="mk-fe-mid">
          <div class="mk-fe-date">${fmtEntryDateHi(ds)}${timeClean ? `<span class="mk-fe-time">| ${escapeHtml(timeClean)}</span>` : ''}</div>
          <div class="mk-fe-tags">
            <span class="mk-fe-tag ${en.shift === 'Evening' ? 'eve' : 'morn'}">${en.shift === 'Evening' ? '🌙 शाम' : '☀️ सुबह'}</span>
            ${(en.isAuto === true || String(en.isAuto) === 'true') ? '<span class="mk-fe-tag auto">Auto</span>' : ''}
            ${en.mode === 'Cash' ? '<span class="mk-fe-tag cash">Cash</span>' : ''}
            ${!isMilk ? `<span class="mk-fe-tag">${escapeHtml(ITEM_HI[cat] || cat)}</span>` : ''}
            ${isExactDup ? '<span class="mk-fe-tag dup">⚠️ डबल एंट्री</span>' : (isShiftDup ? '<span class="mk-fe-tag sdup">2+ एंट्री</span>' : '')}
          </div>
          ${en.remarks ? `<div class="mk-fe-rem">${escapeHtml(en.remarks)}</div>` : ''}
        </div>
        <div class="mk-fe-right">
          <div class="mk-fe-amt ${qty === 0 ? 'abs' : ''}">${fmtRs(total)}</div>
          <div class="mk-fe-acts">
            <button type="button" class="mk-fe-btn share" onclick="event.stopPropagation();shareSingleEntrySafe('${eidJs}')">Share</button>
            <button type="button" class="mk-fe-btn edit" title="Edit" onclick="event.stopPropagation();openEntryModal('${cidJs}', '${eidJs}')">✏️</button>
            <button type="button" class="mk-fe-btn del" title="Delete" onclick="event.stopPropagation();quickDeleteEntry('${eidJs}')">🗑</button>
          </div>
        </div>
      </div>`;
    }).join('');
    box.innerHTML = bannerHtml + rowsHtml;
  }

  window.shareSingleEntrySafe = function (eid) {
    if (typeof shareSingleEntryWA === 'function') { shareSingleEntryWA(eid); return; }
    const en = state.entries.find(x => String(x.id) === String(eid)); if (!en) return;
    const c = state.customers.find(x => String(x.id) === String(en.customerId));
    openWhatsApp(c?.phone || '', `*${state.settings.businessName}*\n${c?.name || ''}\nतारीख़: ${fmtEntryDateHi(en.date)}\n${en.qty} (${en.category}) @ ₹${en.rate} = *${fmtRs(en.total)}*`);
  };

  window.quickDeleteEntry = function (entryId) {
    const item = state.entries.find(x => String(x.id) === String(entryId)); if (!item) return;
    const c = state.customers.find(x => String(x.id) === String(item.customerId));
    const ds = String(item.date || '').slice(0, 10), sh = item.shift === 'Evening' ? 'शाम' : 'सुबह';
    if (!confirm(`इस एंट्री को हटाकर Trash (30 दिन Undo) में भेजें?\n\n${c?.name || ''} • ${fmtEntryDateHi(ds)} (${sh})\n${item.qty} @ ₹${item.rate} = ₹${item.total}`)) return;

    const tr = makeTrashRec('Entry', item, `${c?.name || 'ग्राहक'} • ${ds} • ${item.qty} (₹${item.total})`);
    const aud = makeAuditRec('Delete', 'Entry', entryId, `${c?.name || ''} की एंट्री डिलीट`, formatShortItem('Entry', item), 'Trash में');
    state.trash.unshift(tr);
    state.entries = state.entries.filter(x => String(x.id) !== String(entryId));
    if (typeof saveLocalState === 'function') saveLocalState();
    pushToCloud({ action: 'batchSync', ops: [{ action: 'saveTrash', data: tr }, { action: 'saveAudit', data: aud }, { action: 'deleteEntry', id: entryId }] });
    if (typeof renderAll === 'function') renderAll();
    if (selectedCustomerId) renderCleanEntryList(selectedCustomerId);
    showToast('🗑️ एंट्री डिलीट होकर Trash में गई');
  };

  window.removeExactDuplicatesForCustomer = function (cid) {
    const ym = String(state.viewMonth || toLocalYMD().slice(0, 7)).slice(0, 7);
    const list = state.entries
      .filter(e => String(e.customerId) === String(cid) && String(e.date || '').slice(0, 10).startsWith(ym))
      .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
    const seen = new Set(), extras = [];
    list.forEach(en => {
      const ds = String(en.date || '').slice(0, 10);
      const k = `${ds}|${en.shift}|${en.category || 'Milk'}|${en.milkType || 'Cow'}|${Number(en.qty || 0).toFixed(2)}`;
      if (seen.has(k)) extras.push(en); else seen.add(k);
    });
    if (!extras.length) return showToast('कोई एक जैसी डबल एंट्री नहीं मिली');
    if (!confirm(`${fmtYmHi(ym)} की ${extras.length} अतिरिक्त डबल एंट्री हटाकर Trash में भेजें? (हर तारीख़/शिफ्ट की 1 एंट्री सुरक्षित रहेगी)`)) return;

    const c = state.customers.find(x => String(x.id) === String(cid));
    const extraIds = new Set(extras.map(x => String(x.id)));
    const ops = [];
    extras.forEach(item => {
      const tr = makeTrashRec('Entry', item, `डबल: ${c?.name || ''} • ${String(item.date).slice(0, 10)} • ${item.qty} (₹${item.total})`);
      state.trash.unshift(tr);
      ops.push({ action: 'saveTrash', data: tr });
      ops.push({ action: 'deleteEntry', id: item.id });
    });
    ops.push({ action: 'saveAudit', data: makeAuditRec('DeleteDup', 'Entry', cid, `${c?.name || ''} की ${extras.length} डबल एंट्री साफ़`, `${extras.length} कॉपी`, 'Trash में') });
    state.entries = state.entries.filter(x => !extraIds.has(String(x.id)));
    if (typeof saveLocalState === 'function') saveLocalState();
    pushToCloud({ action: 'batchSync', ops });
    if (typeof renderAll === 'function') renderAll();
    renderCleanEntryList(cid);
    showToast(`✅ ${extras.length} डबल एंट्री हटा दी गईं!`);
  };

  /* =========================================================================
     4. HOOKS INTO CORE + ADDONS.JS
     ========================================================================= */
  function hookOwnerFunctions() {
    const origAuto = window.runAutoEntry;
    window.runAutoEntry = function (shift) {
      const vd = state.viewDate, tm = nowTimeStr(), created = [];
      state.customers.forEach(c => {
        if (isCustInactive(c)) return;
        const qty = Number(shift === 'Morning' ? c.morningQty : c.eveningQty);
        if (!qty || qty <= 0) return;
        if (state.entries.some(e => String(e.customerId) === String(c.id) && String(e.date).slice(0, 10) === vd && e.shift === shift && e.category === 'Milk')) return;
        const rate = getCustomerRate(c, c.milkType);
        const entry = {
          id: uid('en'), customerId: c.id, date: vd, time: tm, shift, mode: 'Credit',
          category: 'Milk', milkType: c.milkType || 'Cow', qty, rate,
          total: Number((qty * rate).toFixed(2)), remarks: `Auto Entry (${shift})`, isAuto: true, createdAt: new Date().toISOString()
        };
        state.entries.push(entry); created.push(entry);
      });
      if (!created.length) {
        if (typeof origAuto === 'function' && !state.customers.some(isCustInactive)) { origAuto(shift); return; }
        return showToast(`${fmtEntryDateHi(vd)} की ${shift === 'Morning' ? 'सुबह' : 'शाम'} ऑटो-एंट्री पहले से हो चुकी है`);
      }
      pushToCloud({ action: 'bulkEntries', data: created });
      renderAll();
      showToast(`⚡ ${fmtEntryDateHi(vd)}: ${created.length} ऑटो-एंट्री हो गईं!`);
    };

    const origOpenCust = window.openCustomerModal;
    window.openCustomerModal = function (cid = null) {
      origOpenCust(cid);
      enhanceCustomerModalStatus();
      syncModalEditActionBar(cid);
    };

    const origStepPeriod = window.stepPeriod;
    window.stepPeriod = function (delta) {
      if (isViewActive('customer')) { window.stepCustomerMonth(delta); return; }
      const modeSel = document.getElementById('periodModeSelect');
      if (isViewActive('home') && modeSel && modeSel.value === 'monthly') {
        const nextYm = shiftMonthStr(state.viewMonth || (state.viewDate || toLocalYMD()).slice(0, 7), delta);
        state.viewMonth = nextYm;
        const parts = nextYm.split('-').map(Number);
        const oldDay = Number((state.viewDate || toLocalYMD()).slice(8, 10)) || 1;
        const maxDay = new Date(parts[0], parts[1], 0).getDate();
        state.viewDate = `${nextYm}-${String(Math.min(oldDay, maxDay)).padStart(2, '0')}`;
        if (typeof saveLocalState === 'function') saveLocalState();
        renderAll();
        return;
      }
      if (typeof origStepPeriod === 'function') origStepPeriod(delta);
      if (state.viewDate) state.viewMonth = String(state.viewDate).slice(0, 7);
    };

    window.syncFromCloud = async function () {
      if (!state.apiUrl || !navigator.onLine) return;
      if (typeof flushOfflineQueue === 'function') await flushOfflineQueue();
      setSyncText('Sync...');
      try {
        const j = await (await fetch(state.apiUrl + '?action=sync&t=' + Date.now())).json();
        if (j.ok) {
          ['customers','entries','payments','expenses','cattle','milking','requests','stockLog','cashClose','suppliers','supplierTx','eventOrders','waQueue','trash','auditLog'].forEach(k => {
            if (Array.isArray(j[k])) state[k] = j[k];
          });
          if (j.settings && Object.keys(j.settings).length) state.settings = { ...state.settings, ...j.settings };
          saveLocalState(); applyBranding();
          const lb = document.getElementById('lockBizName'); if (lb) lb.textContent = state.settings.businessName;
          const lt = document.getElementById('lockTagline'); if (lt) lt.textContent = state.settings.tagline;
          const ll = document.getElementById('lockLogo'); if (ll) ll.src = state.settings.logoUrl || 'logo.png';
          renderAll(); setSyncText('Synced');
        }
      } catch (e) { setSyncText('Backup'); }
    };

    const origRenderAll = window.renderAll;
    window.renderAll = function () {
      ensureArrays(); origRenderAll();
      injectStatusFilterBar(); updateBadgesAndBanners(); enhanceHomeCustomerRows();
      if (selectedCustomerId) { bindDetailMonthNav(); renderDetailExtras(selectedCustomerId); renderCleanEntryList(selectedCustomerId); }
      if (isViewActive('users')) renderUsersMgmtView();
      if (isViewActive('requests')) renderRequestsView();
      if (isViewActive('stock')) renderStockView();
      if (isViewActive('cash')) renderCashView();
      if (isViewActive('trash')) renderTrashView();
    };

    const origRenderHome = window.renderHome;
    window.renderHome = function () { origRenderHome(); injectStatusFilterBar(); updateBadgesAndBanners(); enhanceHomeCustomerRows(); };

    const origRenderDetail = window.renderCustomerDetail;
    window.renderCustomerDetail = function (cid) { origRenderDetail(cid); bindDetailMonthNav(); renderDetailExtras(cid); renderCleanEntryList(cid); };

    const origSwitchView = window.switchView;
    window.switchView = function (name) {
      origSwitchView(name);
      if (name === 'customer' && selectedCustomerId) { bindDetailMonthNav(); renderCleanEntryList(selectedCustomerId); }
      if (name === 'users') renderUsersMgmtView();
      if (name === 'requests') renderRequestsView();
      if (name === 'stock') renderStockView();
      if (name === 'cash') renderCashView();
      if (name === 'trash') renderTrashView();
    };

    const duesChips = document.querySelector('#view-dues .chips');
    if (duesChips && !document.getElementById('dueChipLowAdv')) {
      duesChips.insertAdjacentHTML('beforeend', `<button class="chip" id="dueChipLowAdv" onclick="showLowAdvInDues(this)">⚠️ लो-एडवांस</button>`);
    }

    const origSaveEntry = window.saveEntryForm;
    window.saveEntryForm = function () {
      const id = document.getElementById('eId')?.value;
      const cid = document.getElementById('eCustId')?.value;
      const ds = String(document.getElementById('eDate')?.value || '').slice(0, 10);
      const shift = document.getElementById('eShift')?.value;
      const cat = document.getElementById('eCategory')?.value || 'Milk';
      if (!id && cid && ds && shift) {
        const dup = state.entries.find(e =>
          String(e.customerId) === String(cid) &&
          String(e.date || '').slice(0, 10) === ds &&
          e.shift === shift && (e.category || 'Milk') === cat
        );
        if (dup) {
          if (!confirm(`⚠️ इस तारीख़ (${fmtEntryDateHi(ds)}) और ${shift === 'Evening' ? 'शाम' : 'सुबह'} की एंट्री (${dup.qty} = ₹${dup.total}) पहले से दर्ज है!\nक्या आप वाकई एक और (डबल) एंट्री जोड़ना चाहते हैं?`)) return;
        }
      }
      const old = id ? JSON.parse(JSON.stringify(state.entries.find(x => String(x.id) === String(id)) || null)) : null;
      origSaveEntry();
      if (old) {
        const updated = state.entries.find(x => String(x.id) === String(id));
        if (updated) {
          const c = state.customers.find(x => String(x.id) === String(updated.customerId));
          pushToCloud({ action: 'saveAudit', data: makeAuditRec('Edit', 'Entry', id, `${c?.name || ''} एंट्री बदली`, formatShortItem('Entry', old), formatShortItem('Entry', updated)) });
        }
      }
    };

    const origSaveCustomer = window.saveCustomerForm;
    window.saveCustomerForm = function () {
      const id = document.getElementById('cId')?.value;
      const old = id ? JSON.parse(JSON.stringify(state.customers.find(x => String(x.id) === String(id)) || null)) : null;
      const oldCan = Number(old?.containerBal || 0);
      origSaveCustomer();
      if (old) {
        const updated = state.customers.find(x => String(x.id) === String(id));
        if (updated) {
          updated.containerBal = oldCan;
          const aud = makeAuditRec('Edit', 'Customer', id, `${updated.name} प्रोफाइल बदली`, formatShortItem('Customer', old), formatShortItem('Customer', updated));
          pushToCloud({ action: 'batchSync', ops: [{ action: 'saveCustomer', data: updated }, { action: 'saveAudit', data: aud }] });
        }
      }
    };

    window.deleteEditingEntry = function () {
      const id = document.getElementById('eId')?.value; if (!id) return;
      closeModal('modal-entry'); window.quickDeleteEntry(id);
    };
    window.deleteCurrentCustomer = function () { if (selectedCustomerId) window.deleteCustomerById(selectedCustomerId); };

    window.deletePayment = function (pid) {
      const item = state.payments.find(x => String(x.id) === String(pid));
      if (!item || !confirm('पेमेंट को हटाकर Trash में भेजें?')) return;
      const c = state.customers.find(x => String(x.id) === String(item.customerId));
      const tr = makeTrashRec('Payment', item, `पेमेंट: ${c?.name || ''} • ₹${item.amount} (${item.mode})`);
      const aud = makeAuditRec('Delete', 'Payment', pid, `${c?.name || ''} का पेमेंट डिलीट`, formatShortItem('Payment', item), 'Trash में');
      state.trash.unshift(tr);
      state.payments = state.payments.filter(x => String(x.id) !== String(pid));
      pushToCloud({ action: 'batchSync', ops: [{ action: 'saveTrash', data: tr }, { action: 'saveAudit', data: aud }, { action: 'deletePayment', id: pid }] });
      renderAll(); showToast('🗑️ पेमेंट Trash में भेजा गया');
    };

    window.deleteExpense = function (id) {
      const item = state.expenses.find(x => String(x.id) === String(id));
      if (!item || !confirm('खर्च को हटाकर Trash में भेजें?')) return;
      const tr = makeTrashRec('Expense', item, `खर्च: ${item.title} • ₹${item.amount}`);
      const aud = makeAuditRec('Delete', 'Expense', id, `खर्च डिलीट: ${item.title}`, formatShortItem('Expense', item), 'Trash में');
      state.trash.unshift(tr);
      state.expenses = state.expenses.filter(x => String(x.id) !== String(id));
      pushToCloud({ action: 'batchSync', ops: [{ action: 'saveTrash', data: tr }, { action: 'saveAudit', data: aud }, { action: 'deleteExpense', id }] });
      renderExpenses(); renderReports(); showToast('🗑️ खर्च Trash में भेजा गया');
    };

    window.deleteCattleRec = function () {
      const id = document.getElementById('catId')?.value;
      const item = state.cattle.find(x => String(x.id) === String(id));
      if (!item || !confirm('पशु को हटाकर Trash में भेजें?')) return;
      const tr = makeTrashRec('Cattle', item, `पशु: ${item.name} (${item.type})`);
      const aud = makeAuditRec('Delete', 'Cattle', id, `पशु डिलीट: ${item.name}`, formatShortItem('Cattle', item), 'Trash में');
      state.trash.unshift(tr);
      state.cattle = state.cattle.filter(x => String(x.id) !== String(id));
      pushToCloud({ action: 'batchSync', ops: [{ action: 'saveTrash', data: tr }, { action: 'saveAudit', data: aud }, { action: 'deleteCattle', id }] });
      closeModal('modal-cattle-form');
      if (typeof renderCattleView === 'function') renderCattleView();
      showToast('🗑️ पशु Trash में भेजा गया');
    };
  }

  /* =========================================================================
     5. UI INJECTION
     ========================================================================= */
  function injectHubAndDrawer() {
    const hub = document.getElementById('mkQuickHub');
    if (hub && !document.getElementById('mkQuickHub2')) {
      hub.insertAdjacentHTML('afterend', `
        <div class="mk-quick-hub2" id="mkQuickHub2">
          <button class="mk-hub2-btn" onclick="switchView('requests')">🔔 अनुरोध<span class="mk-badge-dot" id="mkReqBadge" style="display:none">0</span></button>
          <button class="mk-hub2-btn owner-only" onclick="switchView('stock')">🧈 स्टॉक</button>
          <button class="mk-hub2-btn owner-only" onclick="switchView('cash')">💵 गल्ला</button>
          <button class="mk-hub2-btn owner-only" onclick="switchView('trash')">🗑 Trash</button>
        </div>
        <div id="mkReqBannerWrap"></div>
        <div id="mkLowBalWrap"></div>`);
    }

    const drw = document.getElementById('drwAddonAdded');
    if (drw && !document.getElementById('drwAddon2')) {
      drw.insertAdjacentHTML('afterend', `
        <div id="drwAddon2">
          <button class="drawer-item owner-only" onclick="switchView('users');closeDrawer()">👥 ग्राहक मैनेज (Edit / बंद / Delete)</button>
          <button class="drawer-item" onclick="switchView('requests');closeDrawer()">🔔 ग्राहक अनुरोध (Passbook)</button>
          <button class="drawer-item owner-only" onclick="switchView('stock');closeDrawer()">🧈 दूध रूपांतरण व स्टॉक</button>
          <button class="drawer-item owner-only" onclick="switchView('cash');closeDrawer()">💵 गल्ला मिलान व बर्तन हिसाब</button>
          <button class="drawer-item owner-only" onclick="switchView('trash');closeDrawer()">🗑️ Trash (30d) व ऑडिट लॉग</button>
        </div>`);
    }
  }

  function injectDetailExtraStrip() {
    const strip = document.querySelector('#view-customer .mk-action-strip');
    if (strip && !document.getElementById('detAddonStrip')) {
      strip.insertAdjacentHTML('afterend', `<div class="mk-det-extra" id="detAddonStrip"></div>`);
    }
  }

  function injectViews() {
    const main = document.querySelector('main.mk-sheet');
    if (!main || document.getElementById('view-requests')) return;
    main.insertAdjacentHTML('beforeend', `
      <section id="view-users" class="view owner-only">
        <div class="mk-summary-card">
          <div class="between-row mb8">
            <button class="btn btn-outline btn-sm" onclick="switchView('home')">← वापस</button>
            <strong style="font-size:15.5px">👥 ग्राहक मैनेज करें</strong>
            <button class="btn btn-primary btn-sm" onclick="openCustomerModal()">+ नया</button>
          </div>
          <input type="text" class="form-input mb8" id="umSearch" placeholder="🔍 नाम या मोबाइल से खोजें..." oninput="renderUsersMgmtView()" />
          <div class="mk-seg-tabs" style="margin-bottom:0">
            <button class="mk-seg-btn active" onclick="setUmFilter('all', this)">सभी (<span id="umCntAll">0</span>)</button>
            <button class="mk-seg-btn" onclick="setUmFilter('Active', this)">सक्रिय (<span id="umCntAct">0</span>)</button>
            <button class="mk-seg-btn" onclick="setUmFilter('Paused', this)">बंद (<span id="umCntPau">0</span>)</button>
          </div>
        </div>
        <div class="mk-list-card" id="umList"></div>
      </section>

      <section id="view-requests" class="view">
        <div class="mk-summary-card between-row">
          <button class="btn btn-outline btn-sm" onclick="switchView('home')">← वापस</button>
          <strong style="font-size:15.5px">🔔 ग्राहक अनुरोध</strong>
          <button class="btn btn-outline btn-sm" onclick="syncFromCloud()">↻ रीफ्रेश</button>
        </div>
        <div class="mk-seg-tabs two-col">
          <button class="mk-seg-btn active" onclick="setReqTab('pending', this)">प्रतीक्षा में (<span id="reqPendCnt">0</span>)</button>
          <button class="mk-seg-btn" onclick="setReqTab('done', this)">पुराने (इतिहास)</button>
        </div>
        <div class="mk-list-card" id="reqList"></div>
      </section>

      <section id="view-stock" class="view owner-only">
        <div class="mk-summary-card">
          <div class="between-row mb8">
            <button class="btn btn-outline btn-sm" onclick="switchView('home')">← वापस</button>
            <strong style="font-size:15.5px">🧈 दूध स्टॉक व रूपांतरण</strong>
            <input type="date" id="stkDate" class="form-input" style="width:140px;padding:5px 8px;font-size:12px" onchange="renderStockView()" />
          </div>
          <div class="mk-recon-grid" id="stkReconGrid"></div>
          <div class="mk-recon-bal" id="stkReconBal"><span>अंतर / बचा दूध</span><strong>0 L</strong></div>
        </div>
        <div class="card">
          <div class="sec-h">नई स्टॉक एंट्री जोड़ें</div>
          <div class="mk-seg-tabs" style="margin-bottom:9px">
            <button class="mk-seg-btn active" onclick="setStkMode('convert', this)">🧈 बनाएं</button>
            <button class="mk-seg-btn" onclick="setStkMode('home', this)">🏠 घर खर्च</button>
            <button class="mk-seg-btn" onclick="setStkMode('waste', this)">⚠️ खराब</button>
          </div>
          <div class="grid-2">
            <div class="form-group"><label class="form-label">दूध उपयोग (L)</label><input class="form-input" type="number" step="0.25" id="stkMilkL" placeholder="जैसे: 10" /></div>
            <div class="form-group"><label class="form-label">शिफ्ट</label><select class="form-select" id="stkShift"><option value="Morning">☀️ सुबह</option><option value="Evening">🌙 शाम</option></select></div>
          </div>
          <div class="grid-2" id="stkConvWrap">
            <div class="form-group"><label class="form-label">प्रोडक्ट</label><select class="form-select" id="stkProd"><option value="Paneer">पनीर (Paneer)</option><option value="Curd">दही (Curd)</option><option value="Ghee">घी (Ghee)</option><option value="Khoya">खोया (Khoya)</option></select></div>
            <div class="form-group"><label class="form-label">बना माल (Kg)</label><input class="form-input" type="number" step="0.1" id="stkProdKg" placeholder="जैसे: 2" /></div>
          </div>
          <div class="form-group"><label class="form-label">नोट (Optional)</label><input class="form-input" id="stkNote" placeholder="विवरण लिखें" /></div>
          <button class="btn btn-primary full" onclick="saveStockLogForm()">💾 स्टॉक एंट्री सेव करें</button>
        </div>
        <div class="card"><div class="sec-h">इस माह का प्रोडक्ट स्टॉक व अनुमानित लाभ</div><div class="mk-prod-grid" id="stkProdGrid"></div></div>
        <div class="card"><div class="sec-h">इस माह के स्टॉक लॉग</div><div id="stkLogList"></div></div>
      </section>

      <section id="view-cash" class="view owner-only">
        <div class="mk-summary-card between-row">
          <button class="btn btn-outline btn-sm" onclick="switchView('home')">← वापस</button>
          <strong style="font-size:15.5px">💵 गल्ला व बर्तन हिसाब</strong>
          <span style="width:48px"></span>
        </div>
        <div class="mk-seg-tabs two-col">
          <button class="mk-seg-btn active" onclick="setCashTab('drawer', this)">💵 गल्ला मिलान</button>
          <button class="mk-seg-btn" onclick="setCashTab('cans', this)">🥛 बर्तन / केन</button>
        </div>
        <div id="cashTab-drawer">
          <div class="card">
            <div class="mk-month-row" style="margin-bottom:10px">
              <div class="mk-month-nav">
                <button class="mk-arrow" onclick="stepCashDate(-1)">‹</button>
                <span class="mk-month-text" id="ccDateLabel"></span>
                <button class="mk-arrow" onclick="stepCashDate(1)">›</button>
              </div>
              <input type="date" id="ccDate" class="form-input" style="width:130px;padding:4px 7px;font-size:11.5px" onchange="renderCashDrawer()" />
            </div>
            <div class="form-group"><label class="form-label">ओपनिंग कैश (₹ — सुबह गल्ले में रखा)</label><input class="form-input" type="number" id="ccOpening" oninput="updateCashDiffPreview()" /></div>
            <div id="ccBreakdown"></div>
            <div class="form-group mt10"><label class="form-label">असली गिना हुआ कैश (₹ — शाम को गिनती)</label><input class="form-input" type="number" id="ccCounted" style="font-size:19px;font-weight:800" placeholder="0" oninput="updateCashDiffPreview()" /></div>
            <div class="mk-diff-pill ok" id="ccDiffBox">मिलान के लिए राशि डालें</div>
            <div class="form-group"><input class="form-input" id="ccNote" placeholder="नोट (Optional)" /></div>
            <div class="grid-2">
              <button class="btn btn-primary" onclick="saveCashCloseForm()">💾 गल्ला बंद सेव करें</button>
              <button class="btn btn-green" onclick="shareCashCloseWA()">💬 दिन की रिपोर्ट WA</button>
            </div>
          </div>
          <div class="card"><div class="sec-h">पिछले 7 दिन का गल्ला रिकॉर्ड</div><div id="ccHistory"></div></div>
        </div>
        <div id="cashTab-cans" style="display:none">
          <div class="mk-summary-card center-box">
            <div class="muted-xs">मार्केट में ग्राहकों के पास कुल बर्तन / केन / बोतल</div>
            <div class="mk-metric-val c-blue" style="font-size:26px" id="canTotalOut">0</div>
          </div>
          <div class="mk-list-card" id="canList"></div>
        </div>
      </section>

      <section id="view-trash" class="view owner-only">
        <div class="mk-summary-card between-row">
          <button class="btn btn-outline btn-sm" onclick="switchView('home')">← वापस</button>
          <strong style="font-size:15.5px">🗑 Trash व बदलाव लॉग</strong>
          <button class="btn btn-soft-red btn-sm" onclick="purgeExpiredTrashNow()">🧹 साफ़</button>
        </div>
        <div class="mk-seg-tabs two-col">
          <button class="mk-seg-btn active" onclick="setTrashTab('trash', this)">🗑️ रीसायकल बिन (<span id="trCount">0</span>)</button>
          <button class="mk-seg-btn" onclick="setTrashTab('audit', this)">📜 बदलाव इतिहास</button>
        </div>
        <div id="trTab-trash" class="mk-list-card"></div>
        <div id="trTab-audit" style="display:none">
          <div class="chips mb8" id="trAuditChips">
            <button class="chip active" onclick="setAuditFilter('all', this)">सभी</button>
            <button class="chip" onclick="setAuditFilter('Entry', this)">एंट्री</button>
            <button class="chip" onclick="setAuditFilter('Payment', this)">पेमेंट</button>
            <button class="chip" onclick="setAuditFilter('Customer', this)">ग्राहक</button>
            <button class="chip" onclick="setAuditFilter('Expense', this)">खर्च</button>
          </div>
          <div class="mk-list-card" id="auditList"></div>
        </div>
      </section>`);
  }

  /* =========================================================================
     6. PREPAID ADVANCE, CONTAINERS, DETAIL CONTROLS & BANNERS
     ========================================================================= */
  function getAdvanceInfo(c) {
    if (!c || c.type !== 'Sell' || isCustInactive(c)) return null;
    const b = getCustomerBalances(c.id, state.viewMonth);
    if (b.netDue >= 0) return null;
    const adv = Math.abs(b.netDue);
    let dailyCost = (Number(c.morningQty || 0) + Number(c.eveningQty || 0)) * getCustomerRate(c, c.milkType);
    if (dailyCost <= 0) {
      const td = toLocalYMD(), from = addDaysLocal(td, -14);
      const recent = state.entries.filter(e => String(e.customerId) === String(c.id) && String(e.date).slice(0, 10) >= from && String(e.date).slice(0, 10) <= td && Number(e.total) > 0);
      if (recent.length) {
        const sum = recent.reduce((s, e) => s + Number(e.total || 0), 0);
        const dates = recent.map(e => String(e.date).slice(0, 10)).sort();
        dailyCost = sum / Math.max(1, Math.min(14, daysBetweenLocal(dates[0], td) + 1));
      }
    }
    const daysLeft = dailyCost > 0 ? Math.floor(adv / dailyCost) : null;
    return { adv, dailyCost, daysLeft, isLow: daysLeft !== null && daysLeft <= 4 };
  }

  window.sendRechargeWA = function (cid) {
    const c = state.customers.find(x => String(x.id) === String(cid)); if (!c) return;
    const info = getAdvanceInfo(c);
    const daysTxt = info && info.daysLeft !== null ? `लगभग ${info.daysLeft} दिन` : 'बहुत कम समय';
    openWhatsApp(c.phone, `नमस्ते *${c.name}* जी,\n*${state.settings.businessName}* में आपका प्रीपेड एडवांस बैलेंस *${fmtRs(info?.adv || 0)}* बचा है (${daysTxt} का दूध)।\nकृपया सुविधा अनुसार अगला एडवांस जमा करा दें।\n💳 UPI: ${state.settings.upiId}\nधन्यवाद! 🙏`);
  };

  function updateBadgesAndBanners() {
    ensureArrays();
    const pendCount = state.requests.filter(r => r.status === 'pending').length;
    const badge = document.getElementById('mkReqBadge');
    if (badge) { badge.textContent = pendCount; badge.style.display = pendCount > 0 ? 'flex' : 'none'; }

    const reqWrap = document.getElementById('mkReqBannerWrap');
    if (reqWrap) {
      reqWrap.innerHTML = pendCount > 0 ? `<div class="mk-alert-banner req" onclick="switchView('requests')" style="cursor:pointer"><span>🔔 <strong>${pendCount} नए ग्राहक अनुरोध</strong> स्वीकृति के लिए प्रतीक्षा में</span><span style="font-weight:800">देखें ›</span></div>` : '';
    }

    const lowList = state.customers.map(c => ({ c, info: getAdvanceInfo(c) })).filter(x => x.info && x.info.isLow);
    const lowWrap = document.getElementById('mkLowBalWrap');
    if (lowWrap) {
      lowWrap.innerHTML = lowList.length ? `<div class="mk-alert-banner low" style="display:block"><div>⚠️ <strong>लो-एडवांस अलर्ट (${lowList.length}):</strong> इन ग्राहकों का एडवांस खत्म होने वाला है</div><div class="mk-low-chips">${lowList.map(({ c, info }) => `<span class="mk-low-chip" onclick="sendRechargeWA('${escJs(c.id)}')">${escapeHtml(c.name)} (${info.daysLeft} दिन) 💬</span>`).join('')}</div></div>` : '';
    }
  }

  function enhanceHomeCustomerRows() {
    document.querySelectorAll('#customerList .mk-cust-row').forEach(row => {
      const left = row.querySelector('.mk-cust-left'); if (!left) return;
      const m = (left.getAttribute('onclick') || '').match(/openCustomerDetail\('([^']+)'\)/);
      if (!m) return;
      const c = state.customers.find(x => String(x.id) === String(m[1])); if (!c) return;
      const inactive = isCustInactive(c);
      row.classList.toggle('is-inactive', inactive);
      const nameEl = row.querySelector('.mk-cust-name'), timeEl = row.querySelector('.mk-cust-time'), rightEl = row.querySelector('.mk-cust-right');
      const cidJs = escJs(c.id);

      if (nameEl) {
        const oldInact = nameEl.querySelector('.mk-inact-pill');
        if (inactive && !oldInact) nameEl.insertAdjacentHTML('beforeend', `<span class="mk-inact-pill">बंद</span>`);
        if (!inactive && oldInact) oldInact.remove();
        const cans = Number(c.containerBal || 0);
        if (cans > 0 && !nameEl.querySelector('.mk-can-badge')) nameEl.insertAdjacentHTML('beforeend', `<span class="mk-can-badge">🥛${cans}</span>`);
      }
      const info = getAdvanceInfo(c);
      if (timeEl && info && info.daysLeft !== null && !timeEl.querySelector('.mk-adv-pill')) {
        timeEl.insertAdjacentHTML('beforeend', `<span class="mk-adv-pill ${info.isLow ? 'low' : 'ok'}">${info.isLow ? '⚠️ ' : ''}${info.daysLeft} दिन</span>`);
      }
      if (rightEl && !rightEl.querySelector('.mk-more-btn')) {
        rightEl.insertAdjacentHTML('beforeend', `<button type="button" class="mk-more-btn" title="Edit / बंद / Delete" onclick="event.stopPropagation();openCustActionSheet('${cidJs}')">⋮</button>`);
      }
    });
    applyHomeStatusFilter();
  }

  function renderDetailExtras(cid) {
    injectDetailExtraStrip();
    const box = document.getElementById('detAddonStrip');
    const c = state.customers.find(x => String(x.id) === String(cid));
    if (!box || !c) return;
    const inactive = isCustInactive(c), cans = Number(c.containerBal || 0), info = getAdvanceInfo(c), cidJs = escJs(c.id);
    const pauseBtn = document.getElementById('custStatusToggleBtn');
    if (pauseBtn) pauseBtn.textContent = inactive ? '▶ चालू' : '⏸ बंद';

    let html = `
      <div class="mk-det-ctrl">
        <button type="button" class="mk-ctrl-btn ${inactive ? 'act' : 'deact'}" onclick="toggleCustomerStatusById('${cidJs}')">${inactive ? '✅ एक्टिवेट करें' : '⛔ डिएक्टिवेट'}</button>
        <button type="button" class="mk-ctrl-btn edit owner-only" onclick="openCustomerModal('${cidJs}')">✏️ एडिट</button>
        <button type="button" class="mk-ctrl-btn del owner-only" onclick="deleteCustomerById('${cidJs}')">🗑️ डिलीट</button>
      </div>
      <div class="mk-can-bar">
        <span>🥛 बर्तन / बोतल / केन बाकी: <strong style="font-size:15px">${cans}</strong></span>
        <div class="row-gap">
          <button class="mk-can-btn minus" onclick="adjustContainer('${cidJs}', -1)">-1 वापस</button>
          <button class="mk-can-btn plus" onclick="adjustContainer('${cidJs}', 1)">+1 दिया</button>
        </div>
      </div>`;
    if (info && info.daysLeft !== null) {
      html += `<div class="mk-adv-bar ${info.isLow ? '' : 'healthy'}"><span>${info.isLow ? '⚠️' : '💰'} एडवांस ${fmtRs(info.adv)} • लगभग <strong>${info.daysLeft} दिन</strong> चलेगा</span><button class="btn btn-green btn-sm" style="padding:4px 9px;font-size:11px" onclick="sendRechargeWA('${cidJs}')">💬 रिचार्ज</button></div>`;
    }
    box.innerHTML = html;
  }

  window.adjustContainer = function (cid, delta) {
    const c = state.customers.find(x => String(x.id) === String(cid)); if (!c) return;
    const oldVal = Number(c.containerBal || 0), newVal = Math.max(0, oldVal + delta);
    if (oldVal === newVal) return;
    c.containerBal = newVal;
    const aud = makeAuditRec('Container', 'Customer', cid, `${c.name} बर्तन अपडेट`, `${oldVal} बाकी`, `${newVal} बाकी`);
    pushToCloud({ action: 'batchSync', ops: [{ action: 'saveCustomer', data: c }, { action: 'saveAudit', data: aud }] });
    renderAll(); showToast(`🥛 ${c.name}: बर्तन बाकी ${newVal}`);
  };

  window.showLowAdvInDues = function (btn) {
    btn.parentElement.querySelectorAll('.chip').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const lowList = state.customers.map(c => ({ c, info: getAdvanceInfo(c) })).filter(x => x.info);
    lowList.sort((a, b) => (a.info.daysLeft ?? 999) - (b.info.daysLeft ?? 999));
    document.getElementById('dueTotalAmt').textContent = fmtRs(lowList.reduce((s, x) => s + x.info.adv, 0));
    document.getElementById('dueCount').textContent = `${lowList.length} एडवांस`;
    document.getElementById('dueList').innerHTML = lowList.length ? lowList.map(({ c, info }) => `
      <div class="mk-due-row">
        <div class="between-row" onclick="openCustomerDetail('${escJs(c.id)}')" style="cursor:pointer">
          <div><strong>${escapeHtml(c.name)}</strong><div class="muted-xs">${info.daysLeft !== null ? `लगभग ${info.daysLeft} दिन शेष` : 'नया एडवांस'}</div></div>
          <div class="c-green" style="font-size:16px;font-weight:800">Adv ${fmtRs(info.adv)}</div>
        </div>
        <div class="mk-due-actions" style="grid-template-columns:1fr 1fr">
          <button class="btn btn-outline btn-sm" onclick="openPaymentModal('${escJs(c.id)}')">💳 और जोड़ें</button>
          <button class="btn btn-green btn-sm" onclick="sendRechargeWA('${escJs(c.id)}')">💬 रिचार्ज मैसेज</button>
        </div>
      </div>`).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">किसी ग्राहक का एडवांस बैलेंस नहीं है</div>`;
  };

  /* =========================================================================
     7. REQUESTS VIEW & PORTAL WIDGET
     ========================================================================= */
  window.setReqTab = function (tab, btn) {
    reqTab = tab;
    btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    renderRequestsView();
  };

  function renderRequestsView() {
    ensureArrays();
    const pending = state.requests.filter(r => r.status === 'pending').sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    const done = state.requests.filter(r => r.status !== 'pending').sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    document.getElementById('reqPendCnt').textContent = pending.length;
    const list = reqTab === 'pending' ? pending : done;
    const lblMap = { absent: 'कल नागा / छुट्टी', extra: 'एक्स्ट्रा दूध', order: 'प्रोडक्ट ऑर्डर' };
    document.getElementById('reqList').innerHTML = list.length ? list.map(r => {
      const desc = r.type === 'absent'
        ? `${fmtEntryDateHi(r.date)} • ${r.shift === 'Both' ? 'दोनों समय' : (r.shift === 'Morning' ? 'सुबह' : 'शाम')}`
        : r.type === 'extra'
          ? `${fmtEntryDateHi(r.date)} • ${r.shift === 'Morning' ? 'सुबह' : 'शाम'} • +${r.qty} L`
          : `${ITEM_HI[r.item] || r.item} • ${r.qty} Kg • ${fmtEntryDateHi(r.date)}`;
      const defRate = ITEM_RATES[r.item] || 100;
      return `<div class="mk-req-card">
        <div class="between-row mb8">
          <div><span class="mk-req-type ${r.type}">${lblMap[r.type] || r.type}</span><strong style="margin-left:6px;font-size:14.5px">${escapeHtml(r.customerName)}</strong></div>
          <span class="mk-req-status ${r.status}">${r.status === 'pending' ? 'प्रतीक्षा' : (r.status === 'accepted' ? 'स्वीकृत ✓' : 'अस्वीकृत')}</span>
        </div>
        <div style="font-size:13px;font-weight:700;color:#1e293b">${desc}</div>
        ${r.note ? `<div class="muted-xs" style="margin-top:2px">नोट: ${escapeHtml(r.note)}</div>` : ''}
        ${r.status === 'pending' ? `<div class="row-gap mt10" style="align-items:center">${r.type === 'order' ? `<input type="number" class="mk-inline-rate" id="reqrate_${r.id}" value="${defRate}" />` : ''}<button class="btn btn-green btn-sm" style="flex:1" onclick="handleRequestAction('${escJs(r.id)}', 'accept')">✅ Accept (चढ़ा दें)</button><button class="btn btn-soft-red btn-sm" onclick="handleRequestAction('${escJs(r.id)}', 'reject')">❌</button></div>` : ''}
      </div>`;
    }).join('') : `<div style="text-align:center;padding:26px;color:var(--muted)">${reqTab === 'pending' ? 'कोई नया ग्राहक अनुरोध नहीं 🎉' : 'कोई पुराना रिकॉर्ड नहीं'}</div>`;
  }

  window.handleRequestAction = function (reqId, act) {
    const req = state.requests.find(x => String(x.id) === String(reqId)); if (!req) return;
    const ops = [];
    if (act === 'reject') {
      req.status = 'rejected';
      ops.push({ action: 'saveRequest', data: req });
      ops.push({ action: 'saveAudit', data: makeAuditRec('RequestReject', 'Request', req.id, `${req.customerName} अनुरोध अस्वीकृत`, 'pending', 'rejected') });
      pushToCloud({ action: 'batchSync', ops }); renderAll();
      return showToast('अनुरोध अस्वीकृत कर दिया गया');
    }
    const c = state.customers.find(x => String(x.id) === String(req.customerId));
    const createdEntries = [];
    if (req.type === 'absent') {
      const shifts = req.shift === 'Both' ? ['Morning', 'Evening'] : [req.shift || 'Morning'];
      shifts.forEach(sh => {
        const exist = state.entries.find(e => String(e.customerId) === String(req.customerId) && String(e.date).slice(0, 10) === String(req.date).slice(0, 10) && e.shift === sh && e.category === 'Milk');
        if (exist) { exist.qty = 0; exist.total = 0; exist.remarks = 'ग्राहक अनुरोध: नागा'; createdEntries.push(exist); }
        else {
          const en = { id: uid('en'), customerId: req.customerId, date: req.date, time: nowTimeStr(), shift: sh, mode: 'Credit', category: 'Milk', milkType: c?.milkType || 'Cow', qty: 0, rate: getCustomerRate(c, c?.milkType), total: 0, remarks: 'ग्राहक अनुरोध: नागा', isAuto: false, createdAt: new Date().toISOString() };
          state.entries.push(en); createdEntries.push(en);
        }
      });
    } else if (req.type === 'extra') {
      const qty = Number(req.qty || 0), rate = getCustomerRate(c, c?.milkType);
      const en = { id: uid('en'), customerId: req.customerId, date: req.date, time: nowTimeStr(), shift: req.shift || 'Morning', mode: 'Credit', category: 'Milk', milkType: c?.milkType || 'Cow', qty, rate, total: Number((qty * rate).toFixed(2)), remarks: `एक्स्ट्रा अनुरोध${req.note ? ' - ' + req.note : ''}`, isAuto: false, createdAt: new Date().toISOString() };
      state.entries.push(en); createdEntries.push(en);
    } else if (req.type === 'order') {
      const qty = Number(req.qty || 0), rate = Number(document.getElementById('reqrate_' + req.id)?.value || ITEM_RATES[req.item] || 100);
      const en = { id: uid('en'), customerId: req.customerId, date: req.date, time: nowTimeStr(), shift: 'Evening', mode: 'Credit', category: req.item, milkType: 'Other', qty, rate, total: Number((qty * rate).toFixed(2)), remarks: `ऑर्डर अनुरोध${req.note ? ' - ' + req.note : ''}`, isAuto: false, createdAt: new Date().toISOString() };
      state.entries.push(en); createdEntries.push(en);
    }
    req.status = 'accepted';
    if (createdEntries.length) ops.push({ action: 'bulkEntries', data: createdEntries });
    ops.push({ action: 'saveRequest', data: req });
    ops.push({ action: 'saveAudit', data: makeAuditRec('RequestAccept', 'Request', req.id, `${req.customerName} (${req.type}) स्वीकृत`, 'pending', 'accepted') });
    pushToCloud({ action: 'batchSync', ops }); renderAll();
    showToast('✅ अनुरोध स्वीकृत होकर खाते में चढ़ गया!');
  };

  function hookPortalFunctions() {
    const origLoad = window.loadPortalResponse;
    window.loadPortalResponse = function (j) { portalData.requests = j.requests || []; origLoad(j); renderPortalExtras(); };
    const origRender = window.renderPortalDashboard;
    window.renderPortalDashboard = function () { origRender(); renderPortalExtras(); };
  }

  function renderPortalExtras() {
    const dash = document.getElementById('portalDashBox'); if (!dash) return;
    if (!document.getElementById('portalReqCard')) {
      const card = document.createElement('div');
      card.id = 'portalReqCard'; card.className = 'mk-portal-req';
      card.innerHTML = `
        <div style="font-weight:800;font-size:14.5px;color:#1266e3">📩 डेयरी को तुरंत अनुरोध भेजें</div>
        <div class="mk-pr-btns">
          <button class="mk-pr-btn active" id="prb-absent" onclick="setPortalReqMode('absent')">❌ कल नागा</button>
          <button class="mk-pr-btn" id="prb-extra" onclick="setPortalReqMode('extra')">➕ एक्स्ट्रा दूध</button>
          <button class="mk-pr-btn" id="prb-order" onclick="setPortalReqMode('order')">🧈 दही/पनीर</button>
        </div>
        <div class="grid-2">
          <div class="form-group"><label class="form-label">तारीख</label><input class="form-input" type="date" id="prDate" /></div>
          <div class="form-group" id="prShiftWrap"><label class="form-label">समय</label><select class="form-select" id="prShift"><option value="Morning">सुबह</option><option value="Evening">शाम</option><option value="Both">दोनों समय</option></select></div>
          <div class="form-group" id="prItemWrap" style="display:none"><label class="form-label">सामान</label><select class="form-select" id="prItem"><option value="Curd">दही</option><option value="Paneer">पनीर</option><option value="Ghee">घी</option><option value="Khoya">खोया</option></select></div>
        </div>
        <div class="grid-2">
          <div class="form-group" id="prQtyWrap" style="display:none"><label class="form-label" id="prQtyLbl">मात्रा</label><input class="form-input" type="number" step="0.25" id="prQty" value="1" /></div>
          <div class="form-group" style="grid-column:1 / -1"><input class="form-input" id="prNote" placeholder="कोई संदेश (Optional)" /></div>
        </div>
        <button class="btn btn-primary full" id="prSubmitBtn" onclick="submitPortalRequest()">📨 अनुरोध भेजें</button>
        <div id="prMyList" style="margin-top:10px"></div>`;
      const tabs = dash.querySelector('.mk-seg-tabs');
      if (tabs) dash.insertBefore(card, tabs); else dash.appendChild(card);
      document.getElementById('prDate').value = addDaysLocal(toLocalYMD(), 1);
    }
    const mine = (portalData.requests || []).filter(r => String(r.customerId) === String(portalActiveCustomerId)).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 5);
    const listBox = document.getElementById('prMyList');
    if (listBox) {
      listBox.innerHTML = mine.length ? `<div style="font-size:11.5px;font-weight:700;color:#64748b;margin-bottom:5px">आपके हाल के अनुरोध:</div>` +
        mine.map(r => `<div class="between-row" style="font-size:12px;padding:5px 0;border-top:1px dashed #e2e8f0"><span>${r.type === 'absent' ? 'नागा' : (r.type === 'extra' ? `+${r.qty}L` : `${ITEM_HI[r.item] || r.item} ${r.qty}Kg`)} (${r.date})</span><span class="mk-req-status ${r.status}">${r.status === 'pending' ? 'प्रतीक्षा' : (r.status === 'accepted' ? 'स्वीकृत ✓' : 'अस्वीकृत')}</span></div>`).join('') : '';
    }
  }

  window.setPortalReqMode = function (mode) {
    prMode = mode;
    ['absent', 'extra', 'order'].forEach(m => document.getElementById('prb-' + m)?.classList.toggle('active', m === mode));
    document.getElementById('prShiftWrap').style.display = mode === 'order' ? 'none' : 'block';
    document.getElementById('prItemWrap').style.display = mode === 'order' ? 'block' : 'none';
    document.getElementById('prQtyWrap').style.display = mode === 'absent' ? 'none' : 'block';
    const lbl = document.getElementById('prQtyLbl'); if (lbl) lbl.textContent = mode === 'order' ? 'मात्रा (Kg)' : 'एक्स्ट्रा दूध (L)';
  };

  window.submitPortalRequest = async function () {
    const c = (portalData.customers || []).find(x => String(x.id) === String(portalActiveCustomerId)); if (!c) return;
    const btn = document.getElementById('prSubmitBtn');
    const rec = { id: uid('req'), customerId: c.id, customerName: c.name, phone: c.phone || '', type: prMode, date: document.getElementById('prDate').value || addDaysLocal(toLocalYMD(), 1), shift: prMode === 'order' ? 'Evening' : document.getElementById('prShift').value, item: prMode === 'order' ? document.getElementById('prItem').value : 'Milk', qty: prMode === 'absent' ? 0 : Number(document.getElementById('prQty').value || 1), note: document.getElementById('prNote').value.trim(), status: 'pending', createdAt: new Date().toISOString() };
    btn.disabled = true; btn.textContent = 'भेजा जा रहा है...';
    try {
      const j = await (await fetch(state.apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'saveRequest', data: rec }) })).json();
      if (!j.ok) throw new Error(j.error);
      if (!Array.isArray(portalData.requests)) portalData.requests = [];
      portalData.requests.unshift(rec); document.getElementById('prNote').value = '';
      renderPortalExtras(); showToast('✅ आपका अनुरोध भेज दिया गया!');
    } catch (e) { showToast('नेटवर्क समस्या! दोबारा प्रयास करें'); }
    finally { btn.disabled = false; btn.textContent = '📨 अनुरोध भेजें'; }
  };

  /* =========================================================================
     8. STOCK, CASH DRAWER, CONTAINERS, TRASH (EMPTY ALL FIXED) & AUDIT
     ========================================================================= */
  window.setStkMode = function (mode, btn) {
    stkMode = mode;
    btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('stkConvWrap').style.display = mode === 'convert' ? 'grid' : 'none';
  };

  function renderStockView() {
    ensureArrays();
    const sd = document.getElementById('stkDate'); if (sd && !sd.value) sd.value = state.viewDate;
    const ds = sd?.value || state.viewDate, ym = ds.slice(0, 7);
    let buyL = 0, sellL = 0, ownL = 0, convL = 0, homeL = 0, wasteL = 0;
    state.entries.forEach(e => {
      if (String(e.date).slice(0, 10) !== ds || e.category !== 'Milk') return;
      if (isBuyCustomer(e.customerId)) buyL += Number(e.qty || 0); else sellL += Number(e.qty || 0);
    });
    state.milking.forEach(m => { if (String(m.date).slice(0, 10) === ds) ownL += Number(m.qty || 0); });
    state.stockLog.forEach(s => {
      if (String(s.date).slice(0, 10) !== ds) return;
      if (s.type === 'convert') convL += Number(s.milkUsedL || 0);
      else if (s.type === 'home') homeL += Number(s.milkUsedL || 0);
      else if (s.type === 'waste') wasteL += Number(s.milkUsedL || 0);
    });
    const totalIn = buyL + ownL, totalOut = sellL + convL + homeL + wasteL, diff = totalIn - totalOut;
    document.getElementById('stkReconGrid').innerHTML = `
      <div class="mk-recon-box"><span>कुल आमद (Buy+पशुधन)</span><strong class="c-blue">${totalIn.toFixed(2)} L</strong></div>
      <div class="mk-recon-box"><span>बिक्री (Sell Milk)</span><strong class="c-green">${sellL.toFixed(2)} L</strong></div>
      <div class="mk-recon-box"><span>दही/पनीर/घी में उपयोग</span><strong class="c-amber">${convL.toFixed(2)} L</strong></div>
      <div class="mk-recon-box"><span>घरेलू + खराब</span><strong class="c-red">${(homeL + wasteL).toFixed(2)} L</strong></div>`;
    const balEl = document.getElementById('stkReconBal');
    balEl.className = 'mk-recon-bal' + (diff < 0 ? ' neg' : '');
    balEl.innerHTML = `<span>${diff >= 0 ? 'शेष / मिलान अंतर' : '⚠️ कमी (अंतर)'}</span><strong>${diff >= 0 ? '+' : ''}${diff.toFixed(2)} L</strong>`;

    const buyEns = state.entries.filter(e => String(e.date).startsWith(ym) && e.category === 'Milk' && isBuyCustomer(e.customerId));
    const avgMilkRate = buyEns.length ? (buyEns.reduce((s, e) => s + Number(e.total || 0), 0) / Math.max(0.01, buyEns.reduce((s, e) => s + Number(e.qty || 0), 0))) : 50;
    document.getElementById('stkProdGrid').innerHTML = PROD_LIST.map(prod => {
      const produced = state.stockLog.filter(s => s.type === 'convert' && s.product === prod && String(s.date).startsWith(ym));
      const prodKg = produced.reduce((a, b) => a + Number(b.productQtyKg || 0), 0);
      const usedL = produced.reduce((a, b) => a + Number(b.milkUsedL || 0), 0);
      const sales = state.entries.filter(e => e.category === prod && String(e.date).startsWith(ym));
      const soldKg = sales.reduce((a, b) => a + Number(b.qty || 0), 0);
      const salesRs = sales.reduce((a, b) => a + Number(b.total || 0), 0);
      const leftKg = prodKg - soldKg;
      const estProfit = salesRs - (prodKg > 0 ? (soldKg / prodKg) * (usedL * avgMilkRate) : 0);
      return `<div class="mk-prod-card"><div style="font-weight:800;font-size:13.5px;margin-bottom:4px">${ITEM_HI[prod]} (${prod})</div><div>बना: <strong>${prodKg.toFixed(2)} Kg</strong> (${usedL.toFixed(1)}L)</div><div>बिका: <strong>${soldKg.toFixed(2)} Kg</strong> (${fmtRs(salesRs)})</div><div class="${leftKg < 0 ? 'c-red' : 'c-blue'}" style="font-weight:700">स्टॉक शेष: ${leftKg.toFixed(2)} Kg</div><div class="muted-xs" style="margin-top:2px">अनुमानित लाभ: <strong class="${estProfit >= 0 ? 'c-green' : 'c-red'}">${fmtRs(estProfit)}</strong></div></div>`;
    }).join('');
    const logs = state.stockLog.filter(s => String(s.date).startsWith(ym)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const tLbl = { convert: '🧈 रूपांतरण', home: '🏠 घर खर्च', waste: '⚠️ खराब' };
    document.getElementById('stkLogList').innerHTML = logs.length ? logs.map(s => `<div class="mk-entry-row" style="padding:10px 4px"><div><strong>${tLbl[s.type] || s.type}: ${s.milkUsedL} L</strong> ${s.product ? `→ ${s.productQtyKg} Kg ${ITEM_HI[s.product] || s.product}` : ''}<div class="muted-xs">${fmtEntryDateHi(s.date)} • ${s.shift} ${s.notes ? '• ' + escapeHtml(s.notes) : ''}</div></div><button class="btn btn-soft-red btn-sm" onclick="deleteStockLog('${escJs(s.id)}')">🗑</button></div>`).join('') : `<div class="center-box muted-sm">इस माह कोई स्टॉक एंट्री नहीं</div>`;
  }

  window.saveStockLogForm = function () {
    const milkUsedL = Number(document.getElementById('stkMilkL').value || 0);
    if (milkUsedL <= 0) return showToast('सही दूध मात्रा (L) डालें');
    const ds = document.getElementById('stkDate').value || state.viewDate;
    const rec = { id: uid('stk'), date: ds, shift: document.getElementById('stkShift').value, type: stkMode, milkUsedL, product: stkMode === 'convert' ? document.getElementById('stkProd').value : '', productQtyKg: stkMode === 'convert' ? Number(document.getElementById('stkProdKg').value || 0) : 0, notes: document.getElementById('stkNote').value.trim(), createdAt: new Date().toISOString() };
    state.stockLog.push(rec); pushToCloud({ action: 'saveStockLog', data: rec });
    document.getElementById('stkMilkL').value = ''; document.getElementById('stkProdKg').value = ''; document.getElementById('stkNote').value = '';
    renderStockView(); showToast('✅ स्टॉक लॉग सेव हो गया');
  };

  window.deleteStockLog = function (id) {
    const item = state.stockLog.find(x => String(x.id) === String(id));
    if (!item || !confirm('स्टॉक एंट्री हटाकर Trash में भेजें?')) return;
    const tr = makeTrashRec('StockLog', item, `स्टॉक: ${item.milkUsedL}L (${item.type})`);
    const aud = makeAuditRec('Delete', 'StockLog', id, 'स्टॉक लॉग डिलीट', formatShortItem('StockLog', item), 'Trash में');
    state.trash.unshift(tr); state.stockLog = state.stockLog.filter(x => String(x.id) !== String(id));
    pushToCloud({ action: 'batchSync', ops: [{ action: 'saveTrash', data: tr }, { action: 'saveAudit', data: aud }, { action: 'deleteStockLog', id }] });
    renderStockView(); showToast('🗑️ स्टॉक रिकॉर्ड Trash में गया');
  };

  window.setCashTab = function (tab, btn) {
    cashTab = tab;
    btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('cashTab-drawer').style.display = tab === 'drawer' ? 'block' : 'none';
    document.getElementById('cashTab-cans').style.display = tab === 'cans' ? 'block' : 'none';
    renderCashView();
  };
  function renderCashView() { if (cashTab === 'drawer') renderCashDrawer(); else renderCansTab(); }
  window.stepCashDate = function (delta) { const el = document.getElementById('ccDate'); el.value = addDaysLocal(el.value || state.viewDate, delta); renderCashDrawer(); };

  function computeDayCash(ds) {
    let cashSellEn = 0, cashBuyEn = 0, cashSellPay = 0, cashBuyPay = 0, cashExp = 0, upiIn = 0, bankIn = 0;
    state.entries.forEach(e => {
      if (String(e.date).slice(0, 10) !== ds || e.mode !== 'Cash') return;
      if (isBuyCustomer(e.customerId)) cashBuyEn += Number(e.total || 0); else cashSellEn += Number(e.total || 0);
    });
    state.payments.forEach(p => {
      if (String(p.date).slice(0, 10) !== ds) return;
      const amt = Number(p.amount || 0);
      if (isBuyCustomer(p.customerId)) { if (p.mode === 'Cash') cashBuyPay += amt; }
      else { if (p.mode === 'Cash') cashSellPay += amt; else if (p.mode === 'UPI') upiIn += amt; else if (p.mode === 'Bank') bankIn += amt; }
    });
    state.expenses.forEach(ex => { if (String(ex.date).slice(0, 10) === ds && ex.mode === 'Cash') cashExp += Number(ex.amount || 0); });
    return { cashSellEn, cashSellPay, cashBuyEn, cashBuyPay, cashExp, cashIn: cashSellEn + cashSellPay, cashOut: cashBuyEn + cashBuyPay + cashExp, upiIn, bankIn };
  }

  window.renderCashDrawer = function () {
    ensureArrays();
    const el = document.getElementById('ccDate'); if (el && !el.value) el.value = state.viewDate;
    const ds = el?.value || state.viewDate;
    document.getElementById('ccDateLabel').textContent = fmtEntryDateHi(ds);
    const saved = state.cashClose.find(x => String(x.date).slice(0, 10) === ds);
    const prev = state.cashClose.filter(x => String(x.date).slice(0, 10) < ds).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
    document.getElementById('ccOpening').value = saved ? Number(saved.openingCash || 0) : (prev ? Number(prev.countedCash || 0) : 0);
    document.getElementById('ccCounted').value = saved ? Number(saved.countedCash || 0) : '';
    document.getElementById('ccNote').value = saved ? (saved.notes || '') : '';
    const d = computeDayCash(ds);
    document.getElementById('ccBreakdown').innerHTML = `
      <div class="mk-cash-line"><span>नकद दूध बिक्री (+)</span><strong class="c-green">${fmtRs(d.cashSellEn)}</strong></div>
      <div class="mk-cash-line"><span>उधार वसूली - Cash (+)</span><strong class="c-green">${fmtRs(d.cashSellPay)}</strong></div>
      <div class="mk-cash-line"><span>नकद खर्च / दूध खरीद (-)</span><strong class="c-red">${fmtRs(d.cashOut)}</strong></div>
      <div class="mk-cash-line" style="background:#f8fafc;padding:6px 8px;border-radius:8px;margin-top:4px"><span>📱 UPI: <strong>${fmtRs(d.upiIn)}</strong> • 🏦 Bank: <strong>${fmtRs(d.bankIn)}</strong></span><span class="muted-xs">(गल्ले से बाहर)</span></div>`;
    updateCashDiffPreview();
    const hist = [...state.cashClose].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 7);
    document.getElementById('ccHistory').innerHTML = hist.length ? hist.map(h => `<div class="mk-entry-row" style="padding:9px 2px"><div><strong>${fmtEntryDateHi(h.date)}</strong><div class="muted-xs">अपेक्षित: ${fmtRs(h.expectedCash)} • गिना: ${fmtRs(h.countedCash)}</div></div><strong class="${Number(h.diff) === 0 ? 'c-green' : (Number(h.diff) < 0 ? 'c-red' : 'c-blue')}">${Number(h.diff) === 0 ? 'सही ✓' : (Number(h.diff) > 0 ? '+' : '') + fmtRs(h.diff)}</strong></div>`).join('') : `<div class="center-box muted-sm">अभी कोई गल्ला क्लोज रिकॉर्ड नहीं</div>`;
  };

  window.updateCashDiffPreview = function () {
    const ds = document.getElementById('ccDate')?.value || state.viewDate;
    const d = computeDayCash(ds);
    const expected = Number(document.getElementById('ccOpening')?.value || 0) + d.cashIn - d.cashOut;
    const rawCount = document.getElementById('ccCounted')?.value;
    const box = document.getElementById('ccDiffBox'); if (!box) return;
    if (rawCount === '' || rawCount === undefined) { box.className = 'mk-diff-pill extra'; box.textContent = `गल्ले में अपेक्षित नकद: ${fmtRs(expected)}`; return; }
    const diff = Number(rawCount) - expected;
    if (Math.abs(diff) < 0.01) { box.className = 'mk-diff-pill ok'; box.textContent = `✅ मिलान बिल्कुल सही! (अपेक्षित: ${fmtRs(expected)})`; }
    else if (diff < 0) { box.className = 'mk-diff-pill short'; box.textContent = `⚠️ गल्ले में कम: ${fmtRs(diff)} (अपेक्षित: ${fmtRs(expected)})`; }
    else { box.className = 'mk-diff-pill extra'; box.textContent = `➕ गल्ले में ज़्यादा: +${fmtRs(diff)} (अपेक्षित: ${fmtRs(expected)})`; }
  };

  window.saveCashCloseForm = function () {
    const ds = document.getElementById('ccDate').value || state.viewDate;
    const openingCash = Number(document.getElementById('ccOpening').value || 0);
    const countedCash = Number(document.getElementById('ccCounted').value || 0);
    const d = computeDayCash(ds), expectedCash = openingCash + d.cashIn - d.cashOut;
    const diff = Number((countedCash - expectedCash).toFixed(2));
    const existing = state.cashClose.find(x => String(x.date).slice(0, 10) === ds);
    const rec = { id: existing ? existing.id : uid('cc'), date: ds, openingCash, countedCash, expectedCash, diff, notes: document.getElementById('ccNote').value.trim(), createdAt: new Date().toISOString() };
    const i = state.cashClose.findIndex(x => String(x.id) === String(rec.id));
    if (i >= 0) state.cashClose[i] = rec; else state.cashClose.push(rec);
    const aud = makeAuditRec('CashClose', 'CashClose', rec.id, `${ds} गल्ला मिलान`, `अपेक्षित ₹${expectedCash}`, `गिना ₹${countedCash} (अंतर ₹${diff})`);
    pushToCloud({ action: 'batchSync', ops: [{ action: 'saveCashClose', data: rec }, { action: 'saveAudit', data: aud }] });
    renderCashDrawer(); showToast('✅ गल्ला हिसाब सेव हो गया!');
  };

  window.shareCashCloseWA = function () {
    const ds = document.getElementById('ccDate').value || state.viewDate;
    const opening = Number(document.getElementById('ccOpening').value || 0);
    const counted = document.getElementById('ccCounted').value || 0;
    const d = computeDayCash(ds), exp = opening + d.cashIn - d.cashOut;
    openWhatsApp(state.settings.phone, `*${state.settings.businessName}*\n💵 *दैनिक गल्ला क्लोजिंग (${fmtEntryDateHi(ds)})*\nओपनिंग कैश: ${fmtRs(opening)}\nनकद आवक (+): ${fmtRs(d.cashIn)}\nनकद खर्च/खरीद (-): ${fmtRs(d.cashOut)}\nअपेक्षित कैश: *${fmtRs(exp)}*\nगिना हुआ कैश: *${fmtRs(counted)}*\nअंतर: *${fmtRs(Number(counted) - exp)}*\n📱 UPI जमा: ${fmtRs(d.upiIn)} | Bank: ${fmtRs(d.bankIn)}`);
  };

  function renderCansTab() {
    const list = state.customers.filter(c => Number(c.containerBal || 0) > 0).sort((a, b) => Number(b.containerBal || 0) - Number(a.containerBal || 0));
    document.getElementById('canTotalOut').textContent = list.reduce((s, c) => s + Number(c.containerBal || 0), 0);
    document.getElementById('canList').innerHTML = list.length ? list.map(c => `<div class="mk-entry-row"><div onclick="openCustomerDetail('${escJs(c.id)}')" style="cursor:pointer"><strong>${escapeHtml(c.name)}</strong><div class="muted-xs">📞 ${c.phone || '-'} • बाकी: <b>${c.containerBal}</b></div></div><div class="row-gap"><button class="mk-can-btn minus" onclick="adjustContainer('${escJs(c.id)}', -1)">-1 वापस</button><button class="mk-can-btn plus" onclick="adjustContainer('${escJs(c.id)}', 1)">+1</button><button class="btn btn-green btn-sm" style="padding:5px 8px" onclick="openWhatsApp('${escJs(c.phone)}', 'नमस्ते ${escJs(c.name)} जी, ${escJs(state.settings.businessName)} के ${c.containerBal} बर्तन/बोतल आपके पास हैं। कृपया अगली बार वापस ला दें। 🙏')">💬</button></div></div>`).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">किसी ग्राहक के पास बर्तन बाकी नहीं 🎉</div>`;
  }

  window.setTrashTab = function (tab, btn) {
    trashTab = tab;
    btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('trTab-trash').style.display = tab === 'trash' ? 'block' : 'none';
    document.getElementById('trTab-audit').style.display = tab === 'audit' ? 'block' : 'none';
    renderTrashView();
  };
  window.setAuditFilter = function (f, btn) {
    auditFilter = f;
    btn.parentElement.querySelectorAll('.chip').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    renderAuditList();
  };

  function renderTrashView() {
    ensureArrays();
    const td = toLocalYMD();
    document.getElementById('trCount').textContent = state.trash.length;
    const trBox = document.getElementById('trTab-trash');
    if (trBox) {
      if (!state.trash.length) {
        trBox.innerHTML = `<div style="text-align:center;padding:24px;color:var(--muted)">रीसायकल बिन खाली है ✨</div>`;
      } else {
        const topBar = `<div class="mk-trash-top">
          <span class="muted-xs">30 दिन तक सुरक्षित</span>
          <button type="button" id="mkEmptyTrashBtn" class="mk-dup-btn" ${emptyingTrash ? 'disabled' : ''} onclick="emptyAllTrashNow(false)">${emptyingTrash ? 'साफ़ हो रहा है...' : `🗑️ पूरा खाली करें (${state.trash.length})`}</button>
        </div>`;
        const rows = state.trash.map(t => {
          const left = t.expiresAt ? Math.max(0, daysBetweenLocal(td, String(t.expiresAt).slice(0, 10))) : 30;
          return `<div class="mk-trash-row"><div class="between-row"><div><span class="mk-actor-chip">${escapeHtml(t.entityType)}</span><strong>${escapeHtml(t.label)}</strong></div><span class="muted-xs">${left} दिन शेष</span></div><div class="muted-xs" style="margin:3px 0 7px">हटाया गया: ${fmtShortTime(t.deletedAt)} (${escapeHtml(t.deletedBy || 'Owner')})</div><div class="row-gap"><button class="btn btn-green btn-sm" style="flex:1" onclick="restoreTrashItem('${escJs(t.id)}')">↩️ वापस लाएं (Restore)</button><button class="btn btn-soft-red btn-sm" onclick="permDeleteTrash('${escJs(t.id)}')">हमेशा हटाएं</button></div></div>`;
        }).join('');
        trBox.innerHTML = topBar + rows;
      }
    }
    renderAuditList();
  }

  function renderAuditList() {
    const list = [...state.auditLog].filter(a => auditFilter === 'all' || a.entityType === auditFilter).sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || '')).slice(0, 100);
    document.getElementById('auditList').innerHTML = list.length ? list.map(a => `<div class="mk-audit-row"><div class="between-row"><div><span class="mk-actor-chip ${a.actor === 'Delivery' ? 'del' : (a.actor === 'Customer' ? 'cust' : '')}">${escapeHtml(a.actor)}</span><strong>${escapeHtml(a.action)}</strong> • ${escapeHtml(a.entityType)}</div><span class="muted-xs">${fmtShortTime(a.timestamp)}</span></div><div style="margin-top:3px;font-weight:600">${escapeHtml(a.summary)}</div>${(a.oldVal || a.newVal) ? `<div class="mk-audit-diff">पहले: ${escapeHtml(a.oldVal || '-')} → अब: <strong>${escapeHtml(a.newVal || '-')}</strong></div>` : ''}</div>`).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">कोई बदलाव इतिहास नहीं</div>`;
  }

  window.restoreTrashItem = function (trashId) {
    const t = state.trash.find(x => String(x.id) === String(trashId)); if (!t) return;
    let obj;
    try { obj = JSON.parse(t.payload); } catch { return showToast('डेटा पढ़ा नहीं जा सका'); }
    const map = { Entry: ['entries', 'saveEntry'], Customer: ['customers', 'saveCustomer'], Payment: ['payments', 'savePayment'], Expense: ['expenses', 'saveExpense'], Cattle: ['cattle', 'saveCattle'], StockLog: ['stockLog', 'saveStockLog'] };
    const cfg = map[t.entityType]; if (!cfg) return showToast('यह प्रकार वापस नहीं लाया जा सकता');
    const [arrKey, saveAct] = cfg;
    if (!Array.isArray(state[arrKey])) state[arrKey] = [];
    const idx = state[arrKey].findIndex(x => String(x.id) === String(obj.id));
    if (idx >= 0) state[arrKey][idx] = obj; else state[arrKey].push(obj);
    state.trash = state.trash.filter(x => String(x.id) !== String(trashId));
    const aud = makeAuditRec('Restore', t.entityType, obj.id, `Trash से वापस लाया: ${t.label}`, 'Trash में', 'Restore');
    pushToCloud({ action: 'batchSync', ops: [{ action: saveAct, data: obj }, { action: 'deleteTrash', id: trashId }, { action: 'saveAudit', data: aud }] });
    renderAll(); showToast('↩️ रिकॉर्ड सफलतापूर्वक वापस आ गया!');
  };

  window.permDeleteTrash = function (trashId) {
    if (!confirm('हमेशा के लिए हटाएं? इसे फिर वापस नहीं लाया जा सकेगा।')) return;
    state.trash = state.trash.filter(x => String(x.id) !== String(trashId));
    if (typeof saveLocalState === 'function') saveLocalState();
    pushToCloud({ action: 'deleteTrash', id: trashId });
    renderTrashView();
    showToast('🗑️ रिकॉर्ड हमेशा के लिए हट गया');
  };

  window.emptyAllTrashNow = async function (fromPurgeBtn) {
    ensureArrays();
    if (emptyingTrash) return;
    const count = state.trash.length;
    if (!count) return showToast('रीसायकल बिन पहले से खाली है');
    const msg = fromPurgeBtn
      ? `कोई भी रिकॉर्ड 30 दिन से पुराना नहीं है (सभी ${count} रिकॉर्ड अभी समय सीमा में हैं)।\n\nक्या सभी ${count} रिकॉर्ड अभी हमेशा के लिए डिलीट करना चाहते हैं?\n(इन्हें वापस नहीं लाया जा सकेगा)`
      : `रीसायकल बिन के सभी ${count} रिकॉर्ड हमेशा के लिए डिलीट करें?\n\n(इन्हें वापस नहीं लाया जा सकेगा)`;
    if (!confirm(msg)) return;

    const ids = state.trash.map(t => String(t.id));
    if (!navigator.onLine || !state.apiUrl) {
      const aud = makeAuditRec('EmptyTrash', 'Trash', 'all', `पूरा Trash खाली (${count} रिकॉर्ड)`, `${count} रिकॉर्ड`, '0 रिकॉर्ड');
      const ops = ids.map(id => ({ action: 'deleteTrash', id }));
      ops.push({ action: 'saveAudit', data: aud });
      state.trash = [];
      if (typeof saveLocalState === 'function') saveLocalState();
      renderTrashView();
      pushToCloud({ action: 'batchSync', ops });
      return showToast(`🧹 ${count} रिकॉर्ड हटाए गए (ऑनलाइन होते ही सिंक होंगे)`);
    }

    emptyingTrash = true;
    renderTrashView();
    showToast(`🧹 ${count} रिकॉर्ड साफ़ हो रहे हैं...`);

    const chunkSize = 15;
    const failedIds = [];
    try {
      for (let i = 0; i < ids.length; i += chunkSize) {
        const part = ids.slice(i, i + chunkSize);
        const ops = part.map(id => ({ action: 'deleteTrash', id }));
        try {
          const resp = await fetch(state.apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ action: 'batchSync', ops })
          });
          const json = await resp.json();
          if (!json.ok) failedIds.push(...part);
        } catch (e) {
          failedIds.push(...part);
        }
      }
      const deletedCount = ids.length - failedIds.length;
      if (deletedCount > 0) {
        const aud = makeAuditRec('EmptyTrash', 'Trash', 'all', `Trash खाली (${deletedCount} रिकॉर्ड)`, `${count} रिकॉर्ड`, `${failedIds.length} रिकॉर्ड`);
        pushToCloud({ action: 'saveAudit', data: aud });
      }
      if (failedIds.length) {
        const failSet = new Set(failedIds);
        state.trash = state.trash.filter(t => failSet.has(String(t.id)));
        if (typeof saveLocalState === 'function') saveLocalState();
        showToast(`⚠️ ${deletedCount} हटे, ${failedIds.length} बाकी (दोबारा दबाएं)`);
      } else {
        state.trash = [];
        if (typeof saveLocalState === 'function') saveLocalState();
        showToast(`✅ सभी ${count} रिकॉर्ड हमेशा के लिए साफ़ हो गए!`);
      }
    } finally {
      emptyingTrash = false;
      renderTrashView();
    }
  };

  window.purgeExpiredTrashNow = function () {
    ensureArrays();
    if (!state.trash.length) return showToast('रीसायकल बिन पहले से खाली है');
    const td = toLocalYMD();
    const expired = state.trash.filter(t => t.expiresAt && String(t.expiresAt).slice(0, 10) < td);
    if (expired.length > 0) {
      const expIds = new Set(expired.map(t => String(t.id)));
      state.trash = state.trash.filter(t => !expIds.has(String(t.id)));
      if (typeof saveLocalState === 'function') saveLocalState();
      pushToCloud({ action: 'purgeOldTrash' });
      renderTrashView();
      showToast(`🧹 ${expired.length} पुराने रिकॉर्ड (30 दिन+) साफ़ हो गए`);
    } else {
      window.emptyAllTrashNow(true);
    }
  };
})();
