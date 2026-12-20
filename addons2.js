/**
 * संजय अमृत डेयरी — Addons Module v2
 * #2 Customer Requests (Passbook Upgrade)
 * #3 Prepaid Advance & Low-Balance Alert
 * #4 Milk Conversion, Home Use, Spoilage & Product Stock
 * #6 Daily Cash Drawer Reconciliation + Container/Can Balance
 * #9 30-Day Recycle Bin (Trash/Undo) + Audit Log
 */
(function () {
  let booted = false;
  let prMode = 'absent';
  let reqTab = 'pending';
  let cashTab = 'drawer';
  let trashTab = 'trash';
  let auditFilter = 'all';
  let stkMode = 'convert';

  const ITEM_RATES = { Curd: 80, Ghee: 700, Paneer: 360, Khoya: 400 };
  const ITEM_HI = { Curd: 'दही', Ghee: 'घी', Paneer: 'पनीर', Khoya: 'खोया' };
  const PROD_LIST = ['Curd', 'Paneer', 'Ghee', 'Khoya'];

  function isCustomerPortalUrl() {
    const p = new URLSearchParams(window.location.search);
    return p.get('portal') === 'customer' || !!p.get('passbook');
  }
  function addDaysLocal(ds, n) {
    const d = parseYMD(ds);
    d.setDate(d.getDate() + n);
    return toLocalYMD(d);
  }
  function daysBetweenLocal(a, b) {
    return Math.round((parseYMD(b) - parseYMD(a)) / 86400000);
  }
  function ensureArrays() {
    ['cattle', 'milking', 'requests', 'stockLog', 'cashClose', 'trash', 'auditLog'].forEach(k => {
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
    if (type === 'Entry') return `${it.date} ${it.shift} ${it.category} ${it.qty}L @ ₹${it.rate} = ₹${it.total}`;
    if (type === 'Customer') return `${it.name} (${it.phone || '-'}) Cow:₹${it.rateCow} Buf:₹${it.rateBuffalo}`;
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

  // =========================================================================
  // 1. BOOTSTRAP
  // =========================================================================
  window.addEventListener('DOMContentLoaded', () => {
    if (booted) return;
    booted = true;
    ensureArrays();

    if (isCustomerPortalUrl()) {
      hookPortalFunctions();
      if (typeof portalActiveCustomerId !== 'undefined' && portalActiveCustomerId) {
        renderPortalExtras();
      }
      return;
    }

    injectHubAndDrawer();
    injectViews();
    injectDetailExtraStrip();
    hookOwnerFunctions();

    // Fresh sync with v4.0 sheets
    setTimeout(() => {
      if (navigator.onLine && state.apiUrl) window.syncFromCloud();
    }, 120);
  });

  // =========================================================================
  // 2. HOOKS INTO CORE + ADDONS.JS
  // =========================================================================
  function hookOwnerFunctions() {
    window.syncFromCloud = async function () {
      if (!state.apiUrl || !navigator.onLine) return;
      if (typeof flushOfflineQueue === 'function') await flushOfflineQueue();
      setSyncText('Sync...');
      try {
        const j = await (await fetch(state.apiUrl + '?action=sync&t=' + Date.now())).json();
        if (j.ok) {
          state.customers = j.customers || [];
          state.entries = j.entries || [];
          state.payments = j.payments || [];
          state.expenses = j.expenses || [];
          if (Array.isArray(j.cattle)) state.cattle = j.cattle;
          if (Array.isArray(j.milking)) state.milking = j.milking;
          if (Array.isArray(j.requests)) state.requests = j.requests;
          if (Array.isArray(j.stockLog)) state.stockLog = j.stockLog;
          if (Array.isArray(j.cashClose)) state.cashClose = j.cashClose;
          if (Array.isArray(j.trash)) state.trash = j.trash;
          if (Array.isArray(j.auditLog)) state.auditLog = j.auditLog;
          if (j.settings && Object.keys(j.settings).length) {
            state.settings = { ...state.settings, ...j.settings };
          }
          saveLocalState();
          applyBranding();
          const lb = document.getElementById('lockBizName'); if (lb) lb.textContent = state.settings.businessName;
          const lt = document.getElementById('lockTagline'); if (lt) lt.textContent = state.settings.tagline;
          const ll = document.getElementById('lockLogo'); if (ll) ll.src = state.settings.logoUrl || 'logo.png';
          renderAll();
          setSyncText('Synced');
        }
      } catch (e) { setSyncText('Backup'); }
    };

    const origRenderAll = window.renderAll;
    window.renderAll = function () {
      ensureArrays();
      origRenderAll();
      updateBadgesAndBanners();
      enhanceHomeCustomerRows();
      if (selectedCustomerId) renderDetailExtras(selectedCustomerId);
      if (isViewActive('requests')) renderRequestsView();
      if (isViewActive('stock')) renderStockView();
      if (isViewActive('cash')) renderCashView();
      if (isViewActive('trash')) renderTrashView();
    };

    const origRenderHome = window.renderHome;
    window.renderHome = function () {
      origRenderHome();
      updateBadgesAndBanners();
      enhanceHomeCustomerRows();
    };

    const origRenderDetail = window.renderCustomerDetail;
    window.renderCustomerDetail = function (cid) {
      origRenderDetail(cid);
      renderDetailExtras(cid);
    };

    const origSwitchView = window.switchView;
    window.switchView = function (name) {
      origSwitchView(name);
      if (name === 'requests') renderRequestsView();
      if (name === 'stock') renderStockView();
      if (name === 'cash') renderCashView();
      if (name === 'trash') renderTrashView();
    };

    // Preserve Low-Balance Tab inside Due Collection Hub
    const duesChips = document.querySelector('#view-dues .chips');
    if (duesChips && !document.getElementById('dueChipLowAdv')) {
      duesChips.insertAdjacentHTML('beforeend', `<button class="chip" id="dueChipLowAdv" onclick="showLowAdvInDues(this)">⚠️ लो-एडवांस</button>`);
    }

    // Wrap saveEntryForm & saveCustomerForm for AuditLog + preserving containerBal
    const origSaveEntry = window.saveEntryForm;
    window.saveEntryForm = function () {
      const id = document.getElementById('eId')?.value;
      const old = id ? JSON.parse(JSON.stringify(state.entries.find(x => String(x.id) === String(id)) || null)) : null;
      origSaveEntry();
      if (old) {
        const updated = state.entries.find(x => String(x.id) === String(id));
        if (updated) {
          const c = state.customers.find(x => String(x.id) === String(updated.customerId));
          const aud = makeAuditRec('Edit', 'Entry', id, `${c?.name || ''} एंट्री बदली`, formatShortItem('Entry', old), formatShortItem('Entry', updated));
          pushToCloud({ action: 'saveAudit', data: aud });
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

    // Single-confirm Delete Wrappers (Trash 30-day Undo + AuditLog)
    window.deleteEditingEntry = function () {
      const id = document.getElementById('eId')?.value;
      if (!id) return;
      const item = state.entries.find(x => String(x.id) === String(id));
      if (!item || !confirm('इस एंट्री को हटाकर Trash (30 दिन Undo) में भेजें?')) return;
      const c = state.customers.find(x => String(x.id) === String(item.customerId));
      const tr = makeTrashRec('Entry', item, `${c?.name || 'ग्राहक'} • ${item.date} • ${item.qty}L (₹${item.total})`);
      const aud = makeAuditRec('Delete', 'Entry', id, `${c?.name || ''} की एंट्री डिलीट`, formatShortItem('Entry', item), 'Trash में');
      state.trash.unshift(tr);
      state.entries = state.entries.filter(x => String(x.id) !== String(id));
      pushToCloud({ action: 'batchSync', ops: [{ action: 'saveTrash', data: tr }, { action: 'saveAudit', data: aud }, { action: 'deleteEntry', id }] });
      closeModal('modal-entry');
      renderAll();
      showToast('🗑️ Trash में भेजा गया (30 दिन में वापस लाएं)');
    };

    window.deleteCurrentCustomer = function () {
      if (!selectedCustomerId) return;
      const item = state.customers.find(x => String(x.id) === String(selectedCustomerId));
      if (!item || !confirm(`"${item.name}" को हटाकर Trash (30 दिन Undo) में भेजें?`)) return;
      const tr = makeTrashRec('Customer', item, `ग्राहक: ${item.name} (${item.phone || '-'})`);
      const aud = makeAuditRec('Delete', 'Customer', item.id, `ग्राहक डिलीट: ${item.name}`, formatShortItem('Customer', item), 'Trash में');
      state.trash.unshift(tr);
      state.customers = state.customers.filter(x => String(x.id) !== String(selectedCustomerId));
      pushToCloud({ action: 'batchSync', ops: [{ action: 'saveTrash', data: tr }, { action: 'saveAudit', data: aud }, { action: 'deleteCustomer', id: item.id }] });
      selectedCustomerId = null;
      switchView('home');
      renderAll();
      showToast('🗑️ ग्राहक Trash में भेजा गया');
    };

    window.deletePayment = function (pid) {
      const item = state.payments.find(x => String(x.id) === String(pid));
      if (!item || !confirm('पेमेंट को हटाकर Trash में भेजें?')) return;
      const c = state.customers.find(x => String(x.id) === String(item.customerId));
      const tr = makeTrashRec('Payment', item, `पेमेंट: ${c?.name || ''} • ₹${item.amount} (${item.mode})`);
      const aud = makeAuditRec('Delete', 'Payment', pid, `${c?.name || ''} का पेमेंट डिलीट`, formatShortItem('Payment', item), 'Trash में');
      state.trash.unshift(tr);
      state.payments = state.payments.filter(x => String(x.id) !== String(pid));
      pushToCloud({ action: 'batchSync', ops: [{ action: 'saveTrash', data: tr }, { action: 'saveAudit', data: aud }, { action: 'deletePayment', id: pid }] });
      renderAll();
      showToast('🗑️ पेमेंट Trash में भेजा गया');
    };

    window.deleteExpense = function (id) {
      const item = state.expenses.find(x => String(x.id) === String(id));
      if (!item || !confirm('खर्च को हटाकर Trash में भेजें?')) return;
      const tr = makeTrashRec('Expense', item, `खर्च: ${item.title} • ₹${item.amount}`);
      const aud = makeAuditRec('Delete', 'Expense', id, `खर्च डिलीट: ${item.title}`, formatShortItem('Expense', item), 'Trash में');
      state.trash.unshift(tr);
      state.expenses = state.expenses.filter(x => String(x.id) !== String(id));
      pushToCloud({ action: 'batchSync', ops: [{ action: 'saveTrash', data: tr }, { action: 'saveAudit', data: aud }, { action: 'deleteExpense', id }] });
      renderExpenses(); renderReports();
      showToast('🗑️ खर्च Trash में भेजा गया');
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

  // =========================================================================
  // 3. UI INJECTION (HUB ROW 2, DRAWER, VIEWS, BANNERS)
  // =========================================================================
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
      <!-- #2 REQUESTS VIEW -->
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

      <!-- #4 STOCK & CONVERSION VIEW -->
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

        <div class="card">
          <div class="sec-h">इस माह का प्रोडक्ट स्टॉक व अनुमानित लाभ</div>
          <div class="mk-prod-grid" id="stkProdGrid"></div>
        </div>

        <div class="card"><div class="sec-h">इस माह के स्टॉक लॉग</div><div id="stkLogList"></div></div>
      </section>

      <!-- #6 CASH DRAWER & CONTAINERS VIEW -->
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
            <div class="form-group">
              <label class="form-label">ओपनिंग कैश (₹ — सुबह गल्ले में रखा)</label>
              <input class="form-input" type="number" id="ccOpening" oninput="updateCashDiffPreview()" />
            </div>
            <div id="ccBreakdown"></div>
            <div class="form-group mt10">
              <label class="form-label">असली गिना हुआ कैश (₹ — शाम को गिनती)</label>
              <input class="form-input" type="number" id="ccCounted" style="font-size:19px;font-weight:800" placeholder="0" oninput="updateCashDiffPreview()" />
            </div>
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

      <!-- #9 TRASH & AUDIT VIEW -->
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

  // =========================================================================
  // 4. #3 PREPAID ADVANCE & LOW-BALANCE CALCULATIONS + BANNERS
  // =========================================================================
  function getAdvanceInfo(c) {
    if (!c || c.type !== 'Sell' || c.status === 'Paused') return null;
    const b = getCustomerBalances(c.id, state.viewMonth);
    if (b.netDue >= 0) return null;
    const adv = Math.abs(b.netDue);

    let dailyCost = (Number(c.morningQty || 0) + Number(c.eveningQty || 0)) * getCustomerRate(c, c.milkType);
    if (dailyCost <= 0) {
      const td = toLocalYMD();
      const from = addDaysLocal(td, -14);
      const recent = state.entries.filter(e => String(e.customerId) === String(c.id) && e.date >= from && e.date <= td && Number(e.total) > 0);
      if (recent.length) {
        const sum = recent.reduce((s, e) => s + Number(e.total || 0), 0);
        const dates = recent.map(e => e.date).sort();
        const span = Math.max(1, Math.min(14, daysBetweenLocal(dates[0], td) + 1));
        dailyCost = sum / span;
      }
    }
    const daysLeft = dailyCost > 0 ? Math.floor(adv / dailyCost) : null;
    return { adv, dailyCost, daysLeft, isLow: daysLeft !== null && daysLeft <= 4 };
  }

  window.sendRechargeWA = function (cid) {
    const c = state.customers.find(x => String(x.id) === String(cid)); if (!c) return;
    const info = getAdvanceInfo(c);
    const daysTxt = info && info.daysLeft !== null ? `लगभग ${info.daysLeft} दिन` : 'बहुत कम समय';
    const msg = `नमस्ते *${c.name}* जी,\n*${state.settings.businessName}* में आपका प्रीपेड एडवांस बैलेंस *${fmtRs(info?.adv || 0)}* बचा है (${daysTxt} का दूध)।\nसुचारु दूध आपूर्ति के लिए कृपया सुविधा अनुसार अगला एडवांस जमा करा दें।\n💳 UPI: ${state.settings.upiId}\nधन्यवाद! 🙏`;
    openWhatsApp(c.phone, msg);
  };

  function updateBadgesAndBanners() {
    ensureArrays();
    const pendCount = state.requests.filter(r => r.status === 'pending').length;
    const badge = document.getElementById('mkReqBadge');
    if (badge) { badge.textContent = pendCount; badge.style.display = pendCount > 0 ? 'flex' : 'none'; }

    const reqWrap = document.getElementById('mkReqBannerWrap');
    if (reqWrap) {
      reqWrap.innerHTML = pendCount > 0 ? `
        <div class="mk-alert-banner req" onclick="switchView('requests')" style="cursor:pointer">
          <span>🔔 <strong>${pendCount} नए ग्राहक अनुरोध</strong> स्वीकृति के लिए प्रतीक्षा में</span>
          <span style="font-weight:800">देखें ›</span>
        </div>` : '';
    }

    const lowList = state.customers.map(c => ({ c, info: getAdvanceInfo(c) })).filter(x => x.info && x.info.isLow);
    const lowWrap = document.getElementById('mkLowBalWrap');
    if (lowWrap) {
      lowWrap.innerHTML = lowList.length ? `
        <div class="mk-alert-banner low" style="display:block">
          <div>⚠️ <strong>लो-एडवांस अलर्ट (${lowList.length}):</strong> इन ग्राहकों का एडवांस खत्म होने वाला है</div>
          <div class="mk-low-chips">
            ${lowList.map(({ c, info }) => `<span class="mk-low-chip" onclick="sendRechargeWA('${c.id}')">${escapeHtml(c.name)} (${info.daysLeft} दिन) 💬</span>`).join('')}
          </div>
        </div>` : '';
    }
  }

  function enhanceHomeCustomerRows() {
    document.querySelectorAll('#customerList .mk-cust-row').forEach(row => {
      const left = row.querySelector('.mk-cust-left');
      if (!left) return;
      const m = (left.getAttribute('onclick') || '').match(/openCustomerDetail\('([^']+)'\)/);
      if (!m) return;
      const c = state.customers.find(x => String(x.id) === String(m[1]));
      if (!c) return;
      const nameEl = row.querySelector('.mk-cust-name');
      const timeEl = row.querySelector('.mk-cust-time');
      const cans = Number(c.containerBal || 0);
      if (nameEl && cans > 0 && !nameEl.querySelector('.mk-can-badge')) {
        nameEl.insertAdjacentHTML('beforeend', `<span class="mk-can-badge">🥛${cans}</span>`);
      }
      const info = getAdvanceInfo(c);
      if (timeEl && info && info.daysLeft !== null && !timeEl.querySelector('.mk-adv-pill')) {
        timeEl.insertAdjacentHTML('beforeend', `<span class="mk-adv-pill ${info.isLow ? 'low' : 'ok'}">${info.isLow ? '⚠️ ' : ''}${info.daysLeft} दिन</span>`);
      }
    });
  }

  function renderDetailExtras(cid) {
    injectDetailExtraStrip();
    const box = document.getElementById('detAddonStrip');
    const c = state.customers.find(x => String(x.id) === String(cid));
    if (!box || !c) return;
    const cans = Number(c.containerBal || 0);
    const info = getAdvanceInfo(c);
    let html = `
      <div class="mk-can-bar">
        <span>🥛 बर्तन / बोतल / केन बाकी: <strong style="font-size:15px">${cans}</strong></span>
        <div class="row-gap">
          <button class="mk-can-btn minus" onclick="adjustContainer('${c.id}', -1)">-1 वापस</button>
          <button class="mk-can-btn plus" onclick="adjustContainer('${c.id}', 1)">+1 दिया</button>
        </div>
      </div>`;
    if (info && info.daysLeft !== null) {
      html += `
        <div class="mk-adv-bar ${info.isLow ? '' : 'healthy'}">
          <span>${info.isLow ? '⚠️' : '💰'} एडवांस ${fmtRs(info.adv)} • लगभग <strong>${info.daysLeft} दिन</strong> चलेगा</span>
          <button class="btn btn-green btn-sm" style="padding:4px 9px;font-size:11px" onclick="sendRechargeWA('${c.id}')">💬 रिचार्ज</button>
        </div>`;
    }
    box.innerHTML = html;
  }

  window.adjustContainer = function (cid, delta) {
    const c = state.customers.find(x => String(x.id) === String(cid)); if (!c) return;
    const oldVal = Number(c.containerBal || 0);
    const newVal = Math.max(0, oldVal + delta);
    if (oldVal === newVal) return;
    c.containerBal = newVal;
    const aud = makeAuditRec('Container', 'Customer', cid, `${c.name} बर्तन अपडेट`, `${oldVal} बाकी`, `${newVal} बाकी`);
    pushToCloud({ action: 'batchSync', ops: [{ action: 'saveCustomer', data: c }, { action: 'saveAudit', data: aud }] });
    renderAll();
    showToast(`🥛 ${c.name}: बर्तन बाकी ${newVal}`);
  };

  window.showLowAdvInDues = function (btn) {
    btn.parentElement.querySelectorAll('.chip').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const lowList = state.customers.map(c => ({ c, info: getAdvanceInfo(c) })).filter(x => x.info);
    lowList.sort((a, b) => (a.info.daysLeft ?? 999) - (b.info.daysLeft ?? 999));
    const total = lowList.reduce((s, x) => s + x.info.adv, 0);
    document.getElementById('dueTotalAmt').textContent = fmtRs(total);
    document.getElementById('dueCount').textContent = `${lowList.length} एडवांस`;
    document.getElementById('dueList').innerHTML = lowList.length ? lowList.map(({ c, info }) => `
      <div class="mk-due-row">
        <div class="between-row" onclick="openCustomerDetail('${c.id}')" style="cursor:pointer">
          <div><strong>${escapeHtml(c.name)}</strong><div class="muted-xs">${info.daysLeft !== null ? `लगभग ${info.daysLeft} दिन शेष` : 'नया एडवांस'}</div></div>
          <div class="c-green" style="font-size:16px;font-weight:800">Adv ${fmtRs(info.adv)}</div>
        </div>
        <div class="mk-due-actions" style="grid-template-columns:1fr 1fr">
          <button class="btn btn-outline btn-sm" onclick="openPaymentModal('${c.id}')">💳 और जोड़ें</button>
          <button class="btn btn-green btn-sm" onclick="sendRechargeWA('${c.id}')">💬 रिचार्ज मैसेज</button>
        </div>
      </div>`).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">किसी ग्राहक का एडवांस बैलेंस नहीं है</div>`;
  };

  // =========================================================================
  // 5. #2 OWNER REQUESTS VIEW (ACCEPT / REJECT)
  // =========================================================================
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
        ? `${fmtDayDate(r.date, true)} • ${r.shift === 'Both' ? 'दोनों समय' : (r.shift === 'Morning' ? 'सुबह' : 'शाम')}`
        : r.type === 'extra'
          ? `${fmtDayDate(r.date, true)} • ${r.shift === 'Morning' ? 'सुबह' : 'शाम'} • +${r.qty} L`
          : `${ITEM_HI[r.item] || r.item} • ${r.qty} Kg • ${fmtDayDate(r.date, false)}`;
      const defRate = ITEM_RATES[r.item] || 100;
      return `<div class="mk-req-card">
        <div class="between-row mb8">
          <div>
            <span class="mk-req-type ${r.type}">${lblMap[r.type] || r.type}</span>
            <strong style="margin-left:6px;font-size:14.5px">${escapeHtml(r.customerName)}</strong>
          </div>
          <span class="mk-req-status ${r.status}">${r.status === 'pending' ? 'प्रतीक्षा' : (r.status === 'accepted' ? 'स्वीकृत ✓' : 'अस्वीकृत')}</span>
        </div>
        <div style="font-size:13px;font-weight:700;color:#1e293b">${desc}</div>
        ${r.note ? `<div class="muted-xs" style="margin-top:2px">नोट: ${escapeHtml(r.note)}</div>` : ''}
        ${r.status === 'pending' ? `
          <div class="row-gap mt10" style="align-items:center">
            ${r.type === 'order' ? `<input type="number" class="mk-inline-rate" id="reqrate_${r.id}" value="${defRate}" title="रेट (₹/Kg)" />` : ''}
            <button class="btn btn-green btn-sm" style="flex:1" onclick="handleRequestAction('${r.id}', 'accept')">✅ Accept (चढ़ा दें)</button>
            <button class="btn btn-soft-red btn-sm" onclick="handleRequestAction('${r.id}', 'reject')">❌</button>
          </div>` : ''}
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
      pushToCloud({ action: 'batchSync', ops });
      renderAll();
      return showToast('अनुरोध अस्वीकृत कर दिया गया');
    }

    const c = state.customers.find(x => String(x.id) === String(req.customerId));
    const createdEntries = [];
    if (req.type === 'absent') {
      const shifts = req.shift === 'Both' ? ['Morning', 'Evening'] : [req.shift || 'Morning'];
      shifts.forEach(sh => {
        const exist = state.entries.find(e => String(e.customerId) === String(req.customerId) && e.date === req.date && e.shift === sh && e.category === 'Milk');
        if (exist) {
          exist.qty = 0; exist.total = 0; exist.remarks = 'ग्राहक अनुरोध: नागा';
          createdEntries.push(exist);
        } else {
          const en = {
            id: uid('en'), customerId: req.customerId, date: req.date, time: nowTimeStr(), shift: sh,
            mode: 'Credit', category: 'Milk', milkType: c?.milkType || 'Cow', qty: 0,
            rate: getCustomerRate(c, c?.milkType), total: 0, remarks: 'ग्राहक अनुरोध: नागा', isAuto: false, createdAt: new Date().toISOString()
          };
          state.entries.push(en); createdEntries.push(en);
        }
      });
    } else if (req.type === 'extra') {
      const qty = Number(req.qty || 0), rate = getCustomerRate(c, c?.milkType);
      const en = {
        id: uid('en'), customerId: req.customerId, date: req.date, time: nowTimeStr(), shift: req.shift || 'Morning',
        mode: 'Credit', category: 'Milk', milkType: c?.milkType || 'Cow', qty, rate,
        total: Number((qty * rate).toFixed(2)), remarks: `एक्स्ट्रा अनुरोध${req.note ? ' - ' + req.note : ''}`, isAuto: false, createdAt: new Date().toISOString()
      };
      state.entries.push(en); createdEntries.push(en);
    } else if (req.type === 'order') {
      const qty = Number(req.qty || 0);
      const rate = Number(document.getElementById('reqrate_' + req.id)?.value || ITEM_RATES[req.item] || 100);
      const en = {
        id: uid('en'), customerId: req.customerId, date: req.date, time: nowTimeStr(), shift: 'Evening',
        mode: 'Credit', category: req.item, milkType: 'Other', qty, rate,
        total: Number((qty * rate).toFixed(2)), remarks: `ऑर्डर अनुरोध${req.note ? ' - ' + req.note : ''}`, isAuto: false, createdAt: new Date().toISOString()
      };
      state.entries.push(en); createdEntries.push(en);
    }

    req.status = 'accepted';
    if (createdEntries.length) ops.push({ action: 'bulkEntries', data: createdEntries });
    ops.push({ action: 'saveRequest', data: req });
    ops.push({ action: 'saveAudit', data: makeAuditRec('RequestAccept', 'Request', req.id, `${req.customerName} (${req.type}) स्वीकृत व एंट्री जुड़ी`, 'pending', 'accepted') });
    pushToCloud({ action: 'batchSync', ops });
    renderAll();
    showToast('✅ अनुरोध स्वीकृत होकर खाते में चढ़ गया!');
  };

  // =========================================================================
  // 6. #2 CUSTOMER PORTAL REQUEST WIDGET (?portal=customer)
  // =========================================================================
  function hookPortalFunctions() {
    const origLoad = window.loadPortalResponse;
    window.loadPortalResponse = function (j) {
      portalData.requests = j.requests || [];
      origLoad(j);
      renderPortalExtras();
    };
    const origRender = window.renderPortalDashboard;
    window.renderPortalDashboard = function () {
      origRender();
      renderPortalExtras();
    };
  }

  function renderPortalExtras() {
    const dash = document.getElementById('portalDashBox');
    if (!dash) return;
    if (!document.getElementById('portalReqCard')) {
      const card = document.createElement('div');
      card.id = 'portalReqCard';
      card.className = 'mk-portal-req';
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

    const mine = (portalData.requests || []).filter(r => String(r.customerId) === String(portalActiveCustomerId))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 5);
    const listBox = document.getElementById('prMyList');
    if (listBox) {
      listBox.innerHTML = mine.length ? `<div style="font-size:11.5px;font-weight:700;color:#64748b;margin-bottom:5px">आपके हाल के अनुरोध:</div>` +
        mine.map(r => `<div class="between-row" style="font-size:12px;padding:5px 0;border-top:1px dashed #e2e8f0">
          <span>${r.type === 'absent' ? 'नागा' : (r.type === 'extra' ? `+${r.qty}L` : `${ITEM_HI[r.item] || r.item} ${r.qty}Kg`)} (${r.date})</span>
          <span class="mk-req-status ${r.status}">${r.status === 'pending' ? 'प्रतीक्षा' : (r.status === 'accepted' ? 'स्वीकृत ✓' : 'अस्वीकृत')}</span>
        </div>`).join('') : '';
    }
  }

  window.setPortalReqMode = function (mode) {
    prMode = mode;
    ['absent', 'extra', 'order'].forEach(m => document.getElementById('prb-' + m)?.classList.toggle('active', m === mode));
    document.getElementById('prShiftWrap').style.display = mode === 'order' ? 'none' : 'block';
    document.getElementById('prItemWrap').style.display = mode === 'order' ? 'block' : 'none';
    document.getElementById('prQtyWrap').style.display = mode === 'absent' ? 'none' : 'block';
    const lbl = document.getElementById('prQtyLbl');
    if (lbl) lbl.textContent = mode === 'order' ? 'मात्रा (Kg)' : 'एक्स्ट्रा दूध (L)';
  };

  window.submitPortalRequest = async function () {
    const c = (portalData.customers || []).find(x => String(x.id) === String(portalActiveCustomerId));
    if (!c) return;
    const btn = document.getElementById('prSubmitBtn');
    const rec = {
      id: uid('req'), customerId: c.id, customerName: c.name, phone: c.phone || '',
      type: prMode, date: document.getElementById('prDate').value || addDaysLocal(toLocalYMD(), 1),
      shift: prMode === 'order' ? 'Evening' : document.getElementById('prShift').value,
      item: prMode === 'order' ? document.getElementById('prItem').value : 'Milk',
      qty: prMode === 'absent' ? 0 : Number(document.getElementById('prQty').value || 1),
      note: document.getElementById('prNote').value.trim(),
      status: 'pending', createdAt: new Date().toISOString()
    };
    btn.disabled = true; btn.textContent = 'भेजा जा रहा है...';
    try {
      const r = await fetch(state.apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'saveRequest', data: rec }) });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error);
      if (!Array.isArray(portalData.requests)) portalData.requests = [];
      portalData.requests.unshift(rec);
      document.getElementById('prNote').value = '';
      renderPortalExtras();
      showToast('✅ आपका अनुरोध डेयरी संचालक को भेज दिया गया!');
    } catch (e) {
      showToast('नेटवर्क समस्या! दोबारा प्रयास करें');
    } finally {
      btn.disabled = false; btn.textContent = '📨 अनुरोध भेजें';
    }
  };

  // =========================================================================
  // 7. #4 MILK CONVERSION, HOME USE, SPOILAGE & PRODUCT STOCK
  // =========================================================================
  window.setStkMode = function (mode, btn) {
    stkMode = mode;
    btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('stkConvWrap').style.display = mode === 'convert' ? 'grid' : 'none';
  };

  function renderStockView() {
    ensureArrays();
    const sd = document.getElementById('stkDate');
    if (sd && !sd.value) sd.value = state.viewDate;
    const ds = sd?.value || state.viewDate;
    const ym = ds.slice(0, 7);

    let buyL = 0, sellL = 0, ownL = 0, convL = 0, homeL = 0, wasteL = 0;
    state.entries.forEach(e => {
      if (e.date !== ds || e.category !== 'Milk') return;
      if (isBuyCustomer(e.customerId)) buyL += Number(e.qty || 0);
      else sellL += Number(e.qty || 0);
    });
    state.milking.forEach(m => { if (m.date === ds) ownL += Number(m.qty || 0); });
    state.stockLog.forEach(s => {
      if (s.date !== ds) return;
      if (s.type === 'convert') convL += Number(s.milkUsedL || 0);
      else if (s.type === 'home') homeL += Number(s.milkUsedL || 0);
      else if (s.type === 'waste') wasteL += Number(s.milkUsedL || 0);
    });

    const totalIn = buyL + ownL;
    const totalOut = sellL + convL + homeL + wasteL;
    const diff = totalIn - totalOut;

    document.getElementById('stkReconGrid').innerHTML = `
      <div class="mk-recon-box"><span>कुल आमद (Buy+पशुधन)</span><strong class="c-blue">${totalIn.toFixed(2)} L</strong></div>
      <div class="mk-recon-box"><span>बिक्री (Sell Milk)</span><strong class="c-green">${sellL.toFixed(2)} L</strong></div>
      <div class="mk-recon-box"><span>दही/पनीर/घी में उपयोग</span><strong class="c-amber">${convL.toFixed(2)} L</strong></div>
      <div class="mk-recon-box"><span>घरेलू + खराब</span><strong class="c-red">${(homeL + wasteL).toFixed(2)} L</strong></div>`;
    const balEl = document.getElementById('stkReconBal');
    balEl.className = 'mk-recon-bal' + (diff < 0 ? ' neg' : '');
    balEl.innerHTML = `<span>${diff >= 0 ? 'शेष / मिलान अंतर' : '⚠️ कमी (अंतर)'}</span><strong>${diff >= 0 ? '+' : ''}${diff.toFixed(2)} L</strong>`;

    // Monthly Product Inventory & Estimated Profit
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
      const proratedCost = prodKg > 0 ? (soldKg / prodKg) * (usedL * avgMilkRate) : 0;
      const estProfit = salesRs - proratedCost;
      return `<div class="mk-prod-card">
        <div style="font-weight:800;font-size:13.5px;margin-bottom:4px">${ITEM_HI[prod]} (${prod})</div>
        <div>बना: <strong>${prodKg.toFixed(2)} Kg</strong> (${usedL.toFixed(1)}L)</div>
        <div>बिका: <strong>${soldKg.toFixed(2)} Kg</strong> (${fmtRs(salesRs)})</div>
        <div class="${leftKg < 0 ? 'c-red' : 'c-blue'}" style="font-weight:700">स्टॉक शेष: ${leftKg.toFixed(2)} Kg</div>
        <div class="muted-xs" style="margin-top:2px">अनुमानित लाभ: <strong class="${estProfit >= 0 ? 'c-green' : 'c-red'}">${fmtRs(estProfit)}</strong></div>
      </div>`;
    }).join('');

    const logs = state.stockLog.filter(s => String(s.date).startsWith(ym)).sort((a, b) => b.date.localeCompare(a.date));
    const tLbl = { convert: '🧈 रूपांतरण', home: '🏠 घर खर्च', waste: '⚠️ खराब' };
    document.getElementById('stkLogList').innerHTML = logs.length ? logs.map(s => `
      <div class="mk-entry-row" style="padding:10px 4px">
        <div><strong>${tLbl[s.type] || s.type}: ${s.milkUsedL} L</strong> ${s.product ? `→ ${s.productQtyKg} Kg ${ITEM_HI[s.product] || s.product}` : ''}<div class="muted-xs">${fmtDayDate(s.date, false)} • ${s.shift} ${s.notes ? '• ' + escapeHtml(s.notes) : ''}</div></div>
        <button class="btn btn-soft-red btn-sm" onclick="deleteStockLog('${s.id}')">🗑</button>
      </div>`).join('') : `<div class="center-box muted-sm">इस माह कोई स्टॉक एंट्री नहीं</div>`;
  }

  window.saveStockLogForm = function () {
    const milkUsedL = Number(document.getElementById('stkMilkL').value || 0);
    if (milkUsedL <= 0) return showToast('सही दूध मात्रा (L) डालें');
    const ds = document.getElementById('stkDate').value || state.viewDate;
    const rec = {
      id: uid('stk'), date: ds, shift: document.getElementById('stkShift').value,
      type: stkMode, milkUsedL,
      product: stkMode === 'convert' ? document.getElementById('stkProd').value : '',
      productQtyKg: stkMode === 'convert' ? Number(document.getElementById('stkProdKg').value || 0) : 0,
      notes: document.getElementById('stkNote').value.trim(),
      createdAt: new Date().toISOString()
    };
    state.stockLog.push(rec);
    pushToCloud({ action: 'saveStockLog', data: rec });
    document.getElementById('stkMilkL').value = '';
    document.getElementById('stkProdKg').value = '';
    document.getElementById('stkNote').value = '';
    renderStockView();
    showToast('✅ स्टॉक लॉग सेव हो गया');
  };

  window.deleteStockLog = function (id) {
    const item = state.stockLog.find(x => String(x.id) === String(id));
    if (!item || !confirm('स्टॉक एंट्री हटाकर Trash में भेजें?')) return;
    const tr = makeTrashRec('StockLog', item, `स्टॉक: ${item.milkUsedL}L (${item.type})`);
    const aud = makeAuditRec('Delete', 'StockLog', id, 'स्टॉक लॉग डिलीट', formatShortItem('StockLog', item), 'Trash में');
    state.trash.unshift(tr);
    state.stockLog = state.stockLog.filter(x => String(x.id) !== String(id));
    pushToCloud({ action: 'batchSync', ops: [{ action: 'saveTrash', data: tr }, { action: 'saveAudit', data: aud }, { action: 'deleteStockLog', id }] });
    renderStockView();
    showToast('🗑️ स्टॉक रिकॉर्ड Trash में गया');
  };

  // =========================================================================
  // 8. #6 CASH DRAWER & CONTAINER TRACKING
  // =========================================================================
  window.setCashTab = function (tab, btn) {
    cashTab = tab;
    btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('cashTab-drawer').style.display = tab === 'drawer' ? 'block' : 'none';
    document.getElementById('cashTab-cans').style.display = tab === 'cans' ? 'block' : 'none';
    renderCashView();
  };

  function renderCashView() {
    if (cashTab === 'drawer') renderCashDrawer();
    else renderCansTab();
  }

  window.stepCashDate = function (delta) {
    const el = document.getElementById('ccDate');
    el.value = addDaysLocal(el.value || state.viewDate, delta);
    renderCashDrawer();
  };

  function computeDayCash(ds) {
    let cashSellEn = 0, cashBuyEn = 0, cashSellPay = 0, cashBuyPay = 0, cashExp = 0, upiIn = 0, bankIn = 0;
    state.entries.forEach(e => {
      if (e.date !== ds || e.mode !== 'Cash') return;
      if (isBuyCustomer(e.customerId)) cashBuyEn += Number(e.total || 0);
      else cashSellEn += Number(e.total || 0);
    });
    state.payments.forEach(p => {
      if (p.date !== ds) return;
      const amt = Number(p.amount || 0);
      if (isBuyCustomer(p.customerId)) { if (p.mode === 'Cash') cashBuyPay += amt; }
      else {
        if (p.mode === 'Cash') cashSellPay += amt;
        else if (p.mode === 'UPI') upiIn += amt;
        else if (p.mode === 'Bank') bankIn += amt;
      }
    });
    state.expenses.forEach(ex => { if (ex.date === ds && ex.mode === 'Cash') cashExp += Number(ex.amount || 0); });
    const cashIn = cashSellEn + cashSellPay;
    const cashOut = cashBuyEn + cashBuyPay + cashExp;
    return { cashSellEn, cashSellPay, cashBuyEn, cashBuyPay, cashExp, cashIn, cashOut, upiIn, bankIn };
  }

  window.renderCashDrawer = function () {
    ensureArrays();
    const el = document.getElementById('ccDate');
    if (el && !el.value) el.value = state.viewDate;
    const ds = el?.value || state.viewDate;
    document.getElementById('ccDateLabel').textContent = fmtDayDate(ds, true);

    const saved = state.cashClose.find(x => x.date === ds);
    const prev = state.cashClose.filter(x => x.date < ds).sort((a, b) => b.date.localeCompare(a.date))[0];
    document.getElementById('ccOpening').value = saved ? Number(saved.openingCash || 0) : (prev ? Number(prev.countedCash || 0) : 0);
    document.getElementById('ccCounted').value = saved ? Number(saved.countedCash || 0) : '';
    document.getElementById('ccNote').value = saved ? (saved.notes || '') : '';

    const d = computeDayCash(ds);
    document.getElementById('ccBreakdown').innerHTML = `
      <div class="mk-cash-line"><span>नकद दूध बिक्री (+)</span><strong class="c-green">${fmtRs(d.cashSellEn)}</strong></div>
      <div class="mk-cash-line"><span>उधार वसूली - Cash (+)</span><strong class="c-green">${fmtRs(d.cashSellPay)}</strong></div>
      <div class="mk-cash-line"><span>नकद खर्च / दूध खरीद (-)</span><strong class="c-red">${fmtRs(d.cashOut)}</strong></div>
      <div class="mk-cash-line" style="background:#f8fafc;padding:6px 8px;border-radius:8px;margin-top:4px">
        <span>📱 UPI: <strong>${fmtRs(d.upiIn)}</strong> • 🏦 Bank: <strong>${fmtRs(d.bankIn)}</strong></span>
        <span class="muted-xs">(गल्ले से बाहर)</span>
      </div>`;
    updateCashDiffPreview();

    const hist = [...state.cashClose].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 7);
    document.getElementById('ccHistory').innerHTML = hist.length ? hist.map(h => `
      <div class="mk-entry-row" style="padding:9px 2px">
        <div><strong>${fmtDayDate(h.date, true)}</strong><div class="muted-xs">अपेक्षित: ${fmtRs(h.expectedCash)} • गिना: ${fmtRs(h.countedCash)}</div></div>
        <strong class="${Number(h.diff) === 0 ? 'c-green' : (Number(h.diff) < 0 ? 'c-red' : 'c-blue')}">${Number(h.diff) === 0 ? 'सही ✓' : (Number(h.diff) > 0 ? '+' : '') + fmtRs(h.diff)}</strong>
      </div>`).join('') : `<div class="center-box muted-sm">अभी कोई गल्ला क्लोज रिकॉर्ड नहीं</div>`;
  };

  window.updateCashDiffPreview = function () {
    const ds = document.getElementById('ccDate')?.value || state.viewDate;
    const d = computeDayCash(ds);
    const opening = Number(document.getElementById('ccOpening')?.value || 0);
    const expected = opening + d.cashIn - d.cashOut;
    const rawCount = document.getElementById('ccCounted')?.value;
    const box = document.getElementById('ccDiffBox');
    if (!box) return;
    if (rawCount === '' || rawCount === undefined) {
      box.className = 'mk-diff-pill extra';
      box.textContent = `गल्ले में अपेक्षित नकद: ${fmtRs(expected)}`;
      return;
    }
    const diff = Number(rawCount) - expected;
    if (Math.abs(diff) < 0.01) {
      box.className = 'mk-diff-pill ok';
      box.textContent = `✅ मिलान बिल्कुल सही! (अपेक्षित: ${fmtRs(expected)})`;
    } else if (diff < 0) {
      box.className = 'mk-diff-pill short';
      box.textContent = `⚠️ गल्ले में कम: ${fmtRs(diff)} (अपेक्षित: ${fmtRs(expected)})`;
    } else {
      box.className = 'mk-diff-pill extra';
      box.textContent = `➕ गल्ले में ज़्यादा: +${fmtRs(diff)} (अपेक्षित: ${fmtRs(expected)})`;
    }
  };

  window.saveCashCloseForm = function () {
    const ds = document.getElementById('ccDate').value || state.viewDate;
    const openingCash = Number(document.getElementById('ccOpening').value || 0);
    const countedCash = Number(document.getElementById('ccCounted').value || 0);
    const d = computeDayCash(ds);
    const expectedCash = openingCash + d.cashIn - d.cashOut;
    const diff = Number((countedCash - expectedCash).toFixed(2));
    const existing = state.cashClose.find(x => x.date === ds);
    const rec = {
      id: existing ? existing.id : uid('cc'), date: ds, openingCash, countedCash, expectedCash, diff,
      notes: document.getElementById('ccNote').value.trim(), createdAt: new Date().toISOString()
    };
    const i = state.cashClose.findIndex(x => String(x.id) === String(rec.id));
    if (i >= 0) state.cashClose[i] = rec; else state.cashClose.push(rec);
    const aud = makeAuditRec('CashClose', 'CashClose', rec.id, `${ds} गल्ला मिलान`, `अपेक्षित ₹${expectedCash}`, `गिना ₹${countedCash} (अंतर ₹${diff})`);
    pushToCloud({ action: 'batchSync', ops: [{ action: 'saveCashClose', data: rec }, { action: 'saveAudit', data: aud }] });
    renderCashDrawer();
    showToast('✅ गल्ला हिसाब सेव हो गया!');
  };

  window.shareCashCloseWA = function () {
    const ds = document.getElementById('ccDate').value || state.viewDate;
    const opening = Number(document.getElementById('ccOpening').value || 0);
    const counted = document.getElementById('ccCounted').value || 0;
    const d = computeDayCash(ds);
    const exp = opening + d.cashIn - d.cashOut;
    openWhatsApp(state.settings.phone, `*${state.settings.businessName}*\n💵 *दैनिक गल्ला क्लोजिंग (${fmtDayDate(ds, true)})*\nओपनिंग कैश: ${fmtRs(opening)}\nनकद आवक (+): ${fmtRs(d.cashIn)}\nनकद खर्च/खरीद (-): ${fmtRs(d.cashOut)}\nअपेक्षित कैश: *${fmtRs(exp)}*\nगिना हुआ कैश: *${fmtRs(counted)}*\nअंतर: *${fmtRs(Number(counted) - exp)}*\n📱 UPI जमा: ${fmtRs(d.upiIn)} | Bank: ${fmtRs(d.bankIn)}`);
  };

  function renderCansTab() {
    const list = state.customers.filter(c => Number(c.containerBal || 0) > 0)
      .sort((a, b) => Number(b.containerBal || 0) - Number(a.containerBal || 0));
    const total = list.reduce((s, c) => s + Number(c.containerBal || 0), 0);
    document.getElementById('canTotalOut').textContent = total;
    document.getElementById('canList').innerHTML = list.length ? list.map(c => `
      <div class="mk-entry-row">
        <div onclick="openCustomerDetail('${c.id}')" style="cursor:pointer">
          <strong>${escapeHtml(c.name)}</strong>
          <div class="muted-xs">📞 ${c.phone || '-'} • बाकी: <b>${c.containerBal}</b></div>
        </div>
        <div class="row-gap">
          <button class="mk-can-btn minus" onclick="adjustContainer('${c.id}', -1)">-1 वापस</button>
          <button class="mk-can-btn plus" onclick="adjustContainer('${c.id}', 1)">+1</button>
          <button class="btn btn-green btn-sm" style="padding:5px 8px" onclick="openWhatsApp('${c.phone}', 'नमस्ते ${c.name} जी, ${state.settings.businessName} के ${c.containerBal} बर्तन/बोतल आपके पास हैं। कृपया अगली बार वापस ला दें। 🙏')">💬</button>
        </div>
      </div>`).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">किसी ग्राहक के पास बर्तन बाकी नहीं 🎉</div>`;
  }

  // =========================================================================
  // 9. #9 TRASH (30-DAY UNDO) & AUDIT LOG
  // =========================================================================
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
    document.getElementById('trTab-trash').innerHTML = state.trash.length ? state.trash.map(t => {
      const left = t.expiresAt ? Math.max(0, daysBetweenLocal(td, t.expiresAt)) : 30;
      return `<div class="mk-trash-row">
        <div class="between-row">
          <div><span class="mk-actor-chip">${escapeHtml(t.entityType)}</span><strong>${escapeHtml(t.label)}</strong></div>
          <span class="muted-xs">${left} दिन शेष</span>
        </div>
        <div class="muted-xs" style="margin:3px 0 7px">हटाया गया: ${fmtShortTime(t.deletedAt)} (${escapeHtml(t.deletedBy || 'Owner')})</div>
        <div class="row-gap">
          <button class="btn btn-green btn-sm" style="flex:1" onclick="restoreTrashItem('${t.id}')">↩️ वापस लाएं (Restore)</button>
          <button class="btn btn-soft-red btn-sm" onclick="permDeleteTrash('${t.id}')">हमेशा हटाएं</button>
        </div>
      </div>`;
    }).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">रीसायकल बिन खाली है ✨</div>`;
    renderAuditList();
  }

  function renderAuditList() {
    const list = [...state.auditLog]
      .filter(a => auditFilter === 'all' || a.entityType === auditFilter)
      .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
      .slice(0, 100);
    document.getElementById('auditList').innerHTML = list.length ? list.map(a => `
      <div class="mk-audit-row">
        <div class="between-row">
          <div><span class="mk-actor-chip ${a.actor === 'Delivery' ? 'del' : (a.actor === 'Customer' ? 'cust' : '')}">${escapeHtml(a.actor)}</span><strong>${escapeHtml(a.action)}</strong> • ${escapeHtml(a.entityType)}</div>
          <span class="muted-xs">${fmtShortTime(a.timestamp)}</span>
        </div>
        <div style="margin-top:3px;font-weight:600">${escapeHtml(a.summary)}</div>
        ${(a.oldVal || a.newVal) ? `<div class="mk-audit-diff">पहले: ${escapeHtml(a.oldVal || '-')} → अब: <strong>${escapeHtml(a.newVal || '-')}</strong></div>` : ''}
      </div>`).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">कोई बदलाव इतिहास नहीं</div>`;
  }

  window.restoreTrashItem = function (trashId) {
    const t = state.trash.find(x => String(x.id) === String(trashId)); if (!t) return;
    let obj;
    try { obj = JSON.parse(t.payload); } catch { return showToast('डेटा पढ़ा नहीं जा सका'); }
    const map = {
      Entry: ['entries', 'saveEntry'], Customer: ['customers', 'saveCustomer'],
      Payment: ['payments', 'savePayment'], Expense: ['expenses', 'saveExpense'],
      Cattle: ['cattle', 'saveCattle'], StockLog: ['stockLog', 'saveStockLog']
    };
    const cfg = map[t.entityType];
    if (!cfg) return showToast('यह प्रकार वापस नहीं लाया जा सकता');
    const [arrKey, saveAct] = cfg;
    if (!Array.isArray(state[arrKey])) state[arrKey] = [];
    const idx = state[arrKey].findIndex(x => String(x.id) === String(obj.id));
    if (idx >= 0) state[arrKey][idx] = obj; else state[arrKey].push(obj);
    state.trash = state.trash.filter(x => String(x.id) !== String(trashId));
    const aud = makeAuditRec('Restore', t.entityType, obj.id, `Trash से वापस लाया: ${t.label}`, 'Trash में', 'Restore');
    pushToCloud({ action: 'batchSync', ops: [{ action: saveAct, data: obj }, { action: 'deleteTrash', id: trashId }, { action: 'saveAudit', data: aud }] });
    renderAll();
    showToast('↩️ रिकॉर्ड सफलतापूर्वक वापस आ गया!');
  };

  window.permDeleteTrash = function (trashId) {
    if (!confirm('हमेशा के लिए हटाएं? इसे फिर वापस नहीं लाया जा सकेगा।')) return;
    state.trash = state.trash.filter(x => String(x.id) !== String(trashId));
    pushToCloud({ action: 'deleteTrash', id: trashId });
    renderTrashView();
  };

  window.purgeExpiredTrashNow = function () {
    const td = toLocalYMD();
    state.trash = state.trash.filter(t => !t.expiresAt || String(t.expiresAt) >= td);
    pushToCloud({ action: 'purgeOldTrash' });
    renderTrashView();
    showToast('🧹 30 दिन से पुराने रिकॉर्ड साफ़ हो गए');
  };
})();
