/* संजय अमृत डेयरी — Accounting Pro Module (Part 3: Discount/Round-off + Passbook Notice Board & Broadcast + Month Freeze Lock) */
(function () {
  const NOTICE_SENT_KEY = 'sanjay_amrit_notice_sent_v1';
  const MONTHS_HI = ['जन', 'फर', 'मार्च', 'अप्रै', 'मई', 'जून', 'जुल', 'अग', 'सितं', 'अक्टू', 'नव', 'दिसं'];
  const PRIO_HI = { normal: 'सूचना', important: 'ज़रूरी', urgent: 'अति आवश्यक' };

  let booted = false;
  let noticeTab = 'manage';
  let activeBroadcastNoticeId = null;
  let pendingUnlockYm = null;

  function isPortalUrl() {
    const p = new URLSearchParams(window.location.search);
    return p.get('portal') === 'customer' || !!p.get('passbook');
  }
  function isViewActive(name) {
    return document.getElementById('view-' + name)?.classList.contains('active');
  }
  function escJs(s) {
    return String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }
  function normDate(ds) {
    return String(ds || '').slice(0, 10);
  }
  function ymOf(ds) {
    return String(ds || '').slice(0, 7);
  }
  function fmtYmHi(ym) {
    const clean = ymOf(ym);
    if (!/^\d{4}-\d{2}$/.test(clean)) return clean;
    const p = clean.split('-').map(Number);
    return `${MONTHS_HI[p[1] - 1] || ''} ${p[0]}`;
  }
  function shiftYm(ym, delta) {
    const p = ymOf(ym || toLocalYMD()).split('-').map(Number);
    const d = new Date(p[0], p[1] - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  function addDaysL(ds, n) {
    const d = parseYMD(ds);
    d.setDate(d.getDate() + n);
    return toLocalYMD(d);
  }
  function cleanPh10(p) {
    return String(p || '').replace(/\D/g, '').slice(-10);
  }
  function isCustInactive(c) {
    return !c || c.status === 'Paused' || c.status === 'Inactive';
  }
  function ensureArrays() {
    ['discounts', 'notices', 'trash', 'auditLog', 'payments', 'entries'].forEach(k => {
      if (!Array.isArray(state[k])) state[k] = [];
    });
  }
  function makeAudit(action, entityType, entityId, summary, oldVal, newVal) {
    ensureArrays();
    const rec = {
      id: uid('aud'), timestamp: new Date().toISOString(),
      actor: state.role === 'delivery' ? 'Delivery' : 'Owner',
      action, entityType, entityId: String(entityId || ''),
      summary: summary || '', oldVal: oldVal || '', newVal: newVal || ''
    };
    state.auditLog.push(rec);
    if (state.auditLog.length > 200) state.auditLog = state.auditLog.slice(-200);
    return rec;
  }
  function makeTrash(entityType, item, label) {
    return {
      id: uid('tr'), entityType, originalId: String(item.id), label,
      payload: JSON.stringify(item), deletedAt: new Date().toISOString(),
      deletedBy: state.role === 'delivery' ? 'Delivery' : 'Owner',
      expiresAt: addDaysL(toLocalYMD(), 30)
    };
  }

  /* ===== MONTH FREEZE HELPERS ===== */
  function getFrozenList() {
    return String(state.settings?.frozenMonths || '')
      .split(',')
      .map(x => x.trim().slice(0, 7))
      .filter(x => /^\d{4}-\d{2}$/.test(x));
  }
  function isMonthFrozen(dateOrYm) {
    const ym = ymOf(dateOrYm);
    if (!/^\d{4}-\d{2}$/.test(ym)) return false;
    return getFrozenList().includes(ym);
  }
  function guardFreeze(dateOrYm, actionLabel) {
    const ym = ymOf(dateOrYm);
    if (!isMonthFrozen(ym)) return true;
    showToast(`🔒 ${fmtYmHi(ym)} लॉक है — ${actionLabel || 'बदलाव'} के लिए पहले अनलॉक करें`);
    return false;
  }
  window.isMonthFrozen = isMonthFrozen;

  /* ===== STYLES ===== */
  function injectStyles() {
    if (document.getElementById('mkAccProStyles')) return;
    const st = document.createElement('style');
    st.id = 'mkAccProStyles';
    st.textContent = `
      .mk-freeze-banner {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        background: #fef2f2; border: 1.5px solid #fca5a5; color: #991b1b;
        border-radius: 12px; padding: 8px 11px; margin-bottom: 8px; font-size: 12px; font-weight: 800;
      }
      .mk-freeze-pill {
        border: 1px solid #cbd5e1; background: #f8fafc; color: #334155;
        border-radius: 999px; padding: 4px 10px; font-size: 11px; font-weight: 800;
        cursor: pointer; white-space: nowrap;
      }
      .mk-freeze-pill.locked { background: #fee2e2; border-color: #fca5a5; color: #b91c1c; }
      .mk-freeze-row {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 10px 12px; border-bottom: 1px solid #e9eef5; font-size: 13.5px;
      }
      .mk-freeze-row:last-child { border-bottom: none; }

      .mk-disc-box {
        background: #fdf4ff; border: 1.5px solid #e9d5ff; border-radius: 12px;
        padding: 9px 10px; margin-bottom: 10px;
      }
      .mk-disc-row {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 11px 13px; border-bottom: 1px solid #e9eef5; background: #fdf4ff;
      }
      .mk-disc-tag {
        display: inline-block; background: #f3e8ff; color: #7e22ce;
        font-size: 10px; font-weight: 800; padding: 1px 6px; border-radius: 999px; margin-left: 4px;
      }
      .mk-disc-preview {
        background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 11px;
        padding: 8px 11px; font-size: 12.5px; font-weight: 700; margin-bottom: 10px;
        display: flex; justify-content: space-between; align-items: center;
      }

      /* Notice Board (Owner & Customer Portal) */
      .mk-notice-card {
        padding: 12px 13px; border-bottom: 1px solid #e9eef5; background: #fff;
      }
      .mk-notice-card.inactive { opacity: 0.65; background: #f8fafc; }
      .mk-nprio {
        font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 999px; display: inline-block;
      }
      .mk-nprio.normal { background: #dbeafe; color: #1d4ed8; }
      .mk-nprio.important { background: #fef3c7; color: #92400e; }
      .mk-nprio.urgent { background: #fee2e2; color: #b91c1c; }

      .mk-portal-notices { margin-bottom: 11px; display: flex; flex-direction: column; gap: 7px; }
      .mk-pn-banner {
        border-radius: 14px; padding: 11px 13px; font-size: 12.5px; line-height: 1.45;
        border: 1.5px solid #93c5fd; background: #eff6ff; color: #1e3a8a;
        box-shadow: 0 2px 8px rgba(0,0,0,0.04);
      }
      .mk-pn-banner.important { background: #fffbeb; border-color: #fcd34d; color: #92400e; }
      .mk-pn-banner.urgent { background: #fef2f2; border-color: #fca5a5; color: #991b1b; }
      .mk-pn-title { font-weight: 800; font-size: 13.5px; margin-bottom: 2px; }

      .mk-bc-prog {
        height: 8px; background: #e2e8f0; border-radius: 999px; overflow: hidden; margin: 7px 0;
      }
      .mk-bc-prog-fill {
        height: 100%; background: linear-gradient(90deg, #16a34a, #22c55e); border-radius: 999px; transition: width 0.25s;
      }
      .mk-bcast-row {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 10px 12px; border-bottom: 1px solid #e9eef5; background: #fff;
      }
      .mk-bcast-row.done { background: #f0fdf4; opacity: 0.8; }

      /* Dark mode overrides */
      body.mk-dark .mk-disc-box, body.mk-dark .mk-disc-row {
        background: #2e1065 !important; border-color: #6b21a8 !important; color: #f3e8ff !important;
      }
      body.mk-dark .mk-disc-preview, body.mk-dark .mk-freeze-row,
      body.mk-dark .mk-notice-card, body.mk-dark .mk-bcast-row {
        background: #1e293b !important; border-color: #334155 !important; color: #f1f5f9 !important;
      }
      body.mk-dark .mk-notice-card.inactive { background: #172033 !important; }
      body.mk-dark .mk-bcast-row.done { background: #052e16 !important; }
      body.mk-dark .mk-freeze-banner { background: #3b1219 !important; border-color: #7f1d1d !important; color: #fecaca !important; }
      body.mk-dark .mk-freeze-pill { background: #0f172a !important; border-color: #475569 !important; color: #e2e8f0 !important; }
      body.mk-dark .mk-freeze-pill.locked { background: #7f1d1d !important; border-color: #ef4444 !important; color: #fee2e2 !important; }
      body.mk-dark .mk-pn-banner { background: #172554 !important; border-color: #1e40af !important; color: #dbeafe !important; }
      body.mk-dark .mk-pn-banner.important { background: #3b2a0f !important; border-color: #92400e !important; color: #fde68a !important; }
      body.mk-dark .mk-pn-banner.urgent { background: #3b1219 !important; border-color: #991b1b !important; color: #fecaca !important; }
    `;
    document.head.appendChild(st);
  }

  /* =========================================================================
     BOOTSTRAP
     ========================================================================= */
  window.addEventListener('DOMContentLoaded', () => {
    if (booted) return;
    booted = true;
    ensureArrays();
    injectStyles();
    hookCalcBalances();

    if (isPortalUrl()) {
      hookPortalNoticesAndDiscounts();
      if (typeof portalActiveCustomerId !== 'undefined' && portalActiveCustomerId) {
        renderPortalNotices();
        renderPortalDiscounts();
      }
      return;
    }

    injectNoticesView();
    injectModals();
    injectDrawerLinks();
    injectDetailDiscountBtn();
    injectSettingsFreezeCard();
    enhancePaymentModal();
    hookOwnerGuardsAndRenders();

    setTimeout(() => {
      if (selectedCustomerId && isViewActive('customer')) renderDetailAccExtras(selectedCustomerId);
      if (isViewActive('notices')) renderNoticesView();
      if (isViewActive('settings')) renderFreezeSettingsList();
    }, 300);
  });

  /* =========================================================================
     1. CORE BALANCE OVERRIDE (DISCOUNTS & ROUND-OFF EVERYWHERE)
     ========================================================================= */
  function hookCalcBalances() {
    const origCalc = window.calcBalances;
    if (typeof origCalc !== 'function') return;
    window.calcBalances = function (customers, entries, payments, custId, ym) {
      const base = origCalc(customers, entries, payments, custId, ym);
      const isPortal = (typeof portalData !== 'undefined') && (customers === portalData.customers);
      const discArr = isPortal ? (portalData.discounts || []) : (state.discounts || []);
      let prevDisc = 0, monthDisc = 0;
      discArr.forEach(d => {
        if (String(d.customerId) !== String(custId)) return;
        const m = ymOf(d.date || d.month);
        const amt = Number(d.amount || 0);
        if (m < ym) prevDisc += amt;
        else if (m === ym) monthDisc += amt;
      });
      const prevBalance = base.prevBalance - prevDisc;
      const monthDue = base.monthAmt - (base.totalPaidThisMonth + monthDisc);
      const netDue = prevBalance + monthDue;
      return {
        ...base,
        prevBalance: Number(prevBalance.toFixed(2)),
        monthDiscount: Number(monthDisc.toFixed(2)),
        monthDue: Number(monthDue.toFixed(2)),
        netDue: Number(netDue.toFixed(2))
      };
    };
  }

  /* =========================================================================
     2. HOOKS: FREEZE GUARDS, DISCOUNTS UI, TRASH RESTORE, BACKUP, REPORTS
     ========================================================================= */
  function hookOwnerGuardsAndRenders() {
    const origRenderAll = window.renderAll;
    window.renderAll = function () {
      ensureArrays();
      origRenderAll();
      if (selectedCustomerId) renderDetailAccExtras(selectedCustomerId);
      if (isViewActive('notices')) renderNoticesView();
      if (isViewActive('settings')) renderFreezeSettingsList();
      if (isViewActive('reports')) renderPnlDiscountLine();
    };

    const origRenderDetail = window.renderCustomerDetail;
    window.renderCustomerDetail = function (cid) {
      origRenderDetail(cid);
      renderDetailAccExtras(cid);
    };

    const origSwitch = window.switchView;
    window.switchView = function (name) {
      origSwitch(name);
      if (name === 'notices') renderNoticesView();
      if (name === 'settings') renderFreezeSettingsList();
      if (name === 'reports') renderPnlDiscountLine();
      if (name === 'customer' && selectedCustomerId) renderDetailAccExtras(selectedCustomerId);
    };

    /* Guard saveEntryForm (both old date and new date) */
    const origSaveEntry = window.saveEntryForm;
    window.saveEntryForm = function () {
      const id = document.getElementById('eId')?.value;
      const newDate = document.getElementById('eDate')?.value;
      const old = id ? state.entries.find(x => String(x.id) === String(id)) : null;
      if (old && !guardFreeze(old.date, 'पुरानी एंट्री बदलने')) return;
      if (!guardFreeze(newDate, 'एंट्री सेव करने')) return;
      origSaveEntry();
    };

    /* Guard quickDeleteEntry */
    const origQuickDel = window.quickDeleteEntry;
    if (typeof origQuickDel === 'function') {
      window.quickDeleteEntry = function (entryId) {
        const it = state.entries.find(x => String(x.id) === String(entryId));
        if (it && !guardFreeze(it.date, 'एंट्री डिलीट करने')) return;
        origQuickDel(entryId);
      };
    }

    /* Guard deleteEditingEntry */
    const origDelEdit = window.deleteEditingEntry;
    window.deleteEditingEntry = function () {
      const id = document.getElementById('eId')?.value;
      const it = id ? state.entries.find(x => String(x.id) === String(id)) : null;
      if (it && !guardFreeze(it.date, 'एंट्री डिलीट करने')) return;
      origDelEdit();
    };

    /* Guard removeExactDuplicatesForCustomer */
    const origRemDup = window.removeExactDuplicatesForCustomer;
    if (typeof origRemDup === 'function') {
      window.removeExactDuplicatesForCustomer = function (cid) {
        if (!guardFreeze(state.viewMonth, 'डबल एंट्री हटाने')) return;
        origRemDup(cid);
      };
    }

    /* Guard auto-entry, catch-up & checklist */
    const origAuto = window.runAutoEntry;
    window.runAutoEntry = function (shift) {
      if (!guardFreeze(state.viewDate, 'ऑटो-एंट्री करने')) return;
      origAuto(shift);
    };
    const origCatch = window.quickCatchEntry;
    if (typeof origCatch === 'function') {
      window.quickCatchEntry = function (cid, ds, shift, isAbs) {
        if (!guardFreeze(ds, 'एंट्री जोड़ने')) return;
        origCatch(cid, ds, shift, isAbs);
      };
    }
    const origFillAll = window.fillAllMissedNow;
    if (typeof origFillAll === 'function') {
      window.fillAllMissedNow = function (ds, shift) {
        if (!guardFreeze(ds, 'ऑटो-फिल करने')) return;
        origFillAll(ds, shift);
      };
    }
    const origChkMark = window.markChecklistEntry;
    if (typeof origChkMark === 'function') {
      window.markChecklistEntry = function (cid, isAbs) {
        if (!guardFreeze(state.viewDate, 'वितरण दर्ज करने')) return;
        origChkMark(cid, isAbs);
      };
    }
    const origUndoAf = window.undoLastAutoFill;
    if (typeof origUndoAf === 'function') {
      window.undoLastAutoFill = function () {
        try {
          const n = JSON.parse(state.settings?.lastAutoFillNotice || 'null');
          if (n && n.date && !guardFreeze(n.date, 'Undo करने')) return;
        } catch {}
        origUndoAf();
      };
    }

    /* Guard deletePayment */
    const origDelPay = window.deletePayment;
    window.deletePayment = function (pid) {
      const it = state.payments.find(x => String(x.id) === String(pid));
      if (it && !guardFreeze(it.date, 'पेमेंट डिलीट करने')) return;
      origDelPay(pid);
    };

    /* Enhanced openPaymentModal & savePaymentForm with Round-off / Discount */
    const origOpenPay = window.openPaymentModal;
    window.openPaymentModal = function (cid) {
      origOpenPay(cid);
      enhancePaymentModal();
      const dInp = document.getElementById('pDiscount');
      if (dInp) dInp.value = '';
      updatePayRemainingPreview();
    };
    window.savePaymentForm = function () {
      const cid = document.getElementById('pCustId')?.value;
      const ds = document.getElementById('pDate')?.value || toLocalYMD();
      if (!guardFreeze(ds, 'पेमेंट या छूट जोड़ने')) return;

      const amt = Math.max(0, Number(document.getElementById('pAmount')?.value || 0));
      const discAmt = Math.max(0, Number(document.getElementById('pDiscount')?.value || 0));
      if (amt <= 0 && discAmt <= 0) return showToast('पेमेंट राशि या छूट डालें');

      const note = (document.getElementById('pNote')?.value || '').trim();
      const mode = document.getElementById('pMode')?.value || 'Cash';
      const ops = [];
      if (amt > 0) {
        const payRec = {
          id: uid('pay'), customerId: cid, date: ds, month: ymOf(ds),
          amount: Number(amt.toFixed(2)), mode, note, createdAt: new Date().toISOString()
        };
        state.payments.push(payRec);
        ops.push({ action: 'savePayment', data: payRec });
      }
      if (discAmt > 0) {
        const discRec = {
          id: uid('dsc'), customerId: cid, date: ds, month: ymOf(ds),
          amount: Number(discAmt.toFixed(2)),
          note: note ? `राउंड-ऑफ/छूट: ${note}` : 'राउंड-ऑफ / छूट',
          createdAt: new Date().toISOString()
        };
        state.discounts.push(discRec);
        ops.push({ action: 'saveDiscount', data: discRec });
        const c = state.customers.find(x => String(x.id) === String(cid));
        ops.push({ action: 'saveAudit', data: makeAudit('Discount', 'Discount', discRec.id, `${c?.name || ''} को ₹${discAmt} छूट/राउंड-ऑफ`, '', `₹${discAmt}`) });
      }

      pushToCloud({ action: 'batchSync', ops });
      closeModal('modal-payment');
      renderAll();
      showToast(discAmt > 0 ? `✅ ₹${amt} जमा व ₹${discAmt} छूट सेव!` : '✅ पेमेंट सेव हुआ');

      if (document.getElementById('pSendWA')?.checked) {
        const c = state.customers.find(x => String(x.id) === String(cid));
        const b = getCustomerBalances(cid, ymOf(ds));
        const discLine = discAmt > 0 ? `\nछूट / राउंड-ऑफ: *₹${discAmt}*` : '';
        openWhatsApp(c?.phone || '', `*${state.settings.businessName}*\nपेमेंट रसीद ✅\nनाम: ${c?.name || ''}\nदिनांक: ${fmtDayDate(ds, true)}\nजमा: *₹${amt}* (${mode})${discLine}\nशेष बकाया: *${fmtRs(b.netDue)}*`);
      }
    };

    /* Extend restoreTrashItem to handle Discount & Notice */
    const origRestore = window.restoreTrashItem;
    window.restoreTrashItem = function (trashId) {
      const t = state.trash.find(x => String(x.id) === String(trashId));
      if (!t || (t.entityType !== 'Discount' && t.entityType !== 'Notice')) {
        if (typeof origRestore === 'function') origRestore(trashId);
        return;
      }
      let obj;
      try { obj = JSON.parse(t.payload); } catch { return showToast('डेटा पढ़ा नहीं जा सका'); }
      if (t.entityType === 'Discount' && !guardFreeze(obj.date, 'छूट वापस लाने')) return;
      const arrKey = t.entityType === 'Discount' ? 'discounts' : 'notices';
      const saveAct = t.entityType === 'Discount' ? 'saveDiscount' : 'saveNotice';
      const idx = state[arrKey].findIndex(x => String(x.id) === String(obj.id));
      if (idx >= 0) state[arrKey][idx] = obj; else state[arrKey].push(obj);
      state.trash = state.trash.filter(x => String(x.id) !== String(trashId));
      const aud = makeAudit('Restore', t.entityType, obj.id, `Trash से वापस: ${t.label}`, 'Trash में', 'Restore');
      pushToCloud({ action: 'batchSync', ops: [{ action: saveAct, data: obj }, { action: 'deleteTrash', id: trashId }, { action: 'saveAudit', data: aud }] });
      renderAll();
      showToast('↩️ रिकॉर्ड वापस आ गया!');
    };

    /* Ensure Full JSON Backup includes discounts, notices & vetLog */
    window.downloadFullBackupJSON = function () {
      const payload = {
        app: 'SanjayAmritDairy', version: '6.0', exportedAt: new Date().toISOString(),
        customers: state.customers, entries: state.entries, payments: state.payments,
        discounts: state.discounts || [], expenses: state.expenses,
        cattle: state.cattle || [], milking: state.milking || [], vetLog: state.vetLog || [],
        requests: state.requests || [], notices: state.notices || [],
        stockLog: state.stockLog || [], cashClose: state.cashClose || [],
        suppliers: state.suppliers || [], supplierTx: state.supplierTx || [],
        eventOrders: state.eventOrders || [], waQueue: state.waQueue || [],
        trash: state.trash || [], auditLog: state.auditLog || [], settings: state.settings
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `SanjayAmritDairy_Backup_${toLocalYMD()}.json`;
      a.click();
      state.settings.lastBackupDate = toLocalYMD();
      pushToCloud({ action: 'saveSettings', data: { lastBackupDate: state.settings.lastBackupDate } });
      showToast('✅ पूरा v6.0 JSON बैकअप डाउनलोड हुआ!');
    };

    const origRep = window.renderReports;
    if (typeof origRep === 'function') {
      window.renderReports = function () { origRep(); renderPnlDiscountLine(); };
    }
  }

  /* =========================================================================
     3. UI INJECTIONS
     ========================================================================= */
  function injectDetailDiscountBtn() {
    const strip = document.querySelector('#view-customer .mk-action-strip');
    if (!strip || document.getElementById('detDiscountBtn')) return;
    const payBtn = strip.querySelector('button[onclick*="openPaymentModal"]');
    const btn = document.createElement('button');
    btn.id = 'detDiscountBtn';
    btn.className = 'mk-pill-act pr owner-only';
    btn.innerHTML = '🏷️ छूट';
    btn.onclick = () => openDiscountModal(selectedCustomerId);
    if (payBtn) payBtn.insertAdjacentElement('afterend', btn);
    else strip.appendChild(btn);
  }

  function injectDrawerLinks() {
    const drw = document.querySelector('.drawer');
    if (!drw || document.getElementById('drwNoticesBtn')) return;
    drw.insertAdjacentHTML('beforeend', `
      <button id="drwNoticesBtn" class="drawer-item owner-only" onclick="switchView('notices');closeDrawer()">📢 पासबुक नोटिस बोर्ड व ब्रॉडकास्ट</button>
      <button id="drwFreezeBtn" class="drawer-item owner-only" onclick="openMonthFreezeModal();closeDrawer()">🔒 मासिक बिल लॉक / फ़्रीज़</button>`);
  }

  function enhancePaymentModal() {
    const amtEl = document.getElementById('pAmount');
    const modal = document.querySelector('#modal-payment .modal-sheet');
    if (!modal || !amtEl || document.getElementById('pDiscountWrap')) return;
    const grid = amtEl.closest('.grid-2');
    if (grid) {
      grid.insertAdjacentHTML('afterend', `
        <div class="mk-disc-box" id="pDiscountWrap">
          <div class="between-row mb8">
            <span style="font-size:12px;font-weight:800;color:#7e22ce">🏷️ छूट / राउंड-ऑफ (Optional)</span>
            <button type="button" class="chip" style="padding:3px 9px;font-size:11px;border-color:#c084fc;color:#7e22ce" onclick="autoFillRoundOffInPay()">बाकी राउंड-ऑफ</button>
          </div>
          <div class="grid-2" style="align-items:center">
            <input class="form-input" type="number" step="0.5" id="pDiscount" placeholder="जैसे: 9.50" oninput="updatePayRemainingPreview()" />
            <div style="font-size:11.5px;font-weight:700;text-align:right" id="pRemPreview">शेष: ₹0</div>
          </div>
        </div>`);
      amtEl.addEventListener('input', updatePayRemainingPreview);
    }
  }

  window.autoFillRoundOffInPay = function () {
    const cid = document.getElementById('pCustId')?.value;
    if (!cid) return;
    const due = Math.max(0, getCustomerBalances(cid, state.viewMonth).netDue);
    const paid = Math.max(0, Number(document.getElementById('pAmount')?.value || 0));
    const rem = Math.max(0, Number((due - paid).toFixed(2)));
    if (rem > 0) {
      document.getElementById('pDiscount').value = rem;
    } else {
      const dec = Number((due - Math.floor(due)).toFixed(2));
      if (dec > 0) {
        document.getElementById('pAmount').value = Math.floor(due);
        document.getElementById('pDiscount').value = dec;
      }
    }
    updatePayRemainingPreview();
  };

  function updatePayRemainingPreview() {
    const el = document.getElementById('pRemPreview');
    const cid = document.getElementById('pCustId')?.value;
    if (!el || !cid) return;
    const due = getCustomerBalances(cid, state.viewMonth).netDue;
    const paid = Number(document.getElementById('pAmount')?.value || 0);
    const disc = Number(document.getElementById('pDiscount')?.value || 0);
    const left = Number((due - paid - disc).toFixed(2));
    el.innerHTML = left <= 0.01
      ? `<span class="c-green">✅ हिसाब साफ़ (${fmtRs(left)})</span>`
      : `शेष बकाया: <span class="c-red">${fmtRs(left)}</span>`;
  }

  function renderDetailAccExtras(cid) {
    ensureArrays();
    const ym = state.viewMonth;
    const frozen = isMonthFrozen(ym);
    const c = state.customers.find(x => String(x.id) === String(cid));
    if (!c) return;

    /* 1. Freeze Banner inside customer detail */
    const card = document.querySelector('#view-customer .mk-summary-card');
    if (card) {
      let fb = document.getElementById('detFreezeBanner');
      if (frozen) {
        if (!fb) {
          card.insertAdjacentHTML('afterend', `<div id="detFreezeBanner" class="mk-freeze-banner"><span>🔒 ${fmtYmHi(ym)} लॉक (फ़्रीज़) है — एडिट / डिलीट बंद</span><button type="button" class="mk-freeze-pill locked owner-only" onclick="openMonthFreezeModal('${ym}')">🔓 अनलॉक</button></div>`);
        } else {
          fb.innerHTML = `<span>🔒 ${fmtYmHi(ym)} लॉक (फ़्रीज़) है — एडिट / डिलीट बंद</span><button type="button" class="mk-freeze-pill locked owner-only" onclick="openMonthFreezeModal('${ym}')">🔓 अनलॉक</button>`;
        }
      } else if (fb) {
        fb.remove();
      }
    }

    /* 2. Month Lock Pill inside #detAddonStrip */
    const strip = document.getElementById('detAddonStrip');
    if (strip) {
      const oldPill = document.getElementById('detFreezeStripCard');
      if (oldPill) oldPill.remove();
      const b = getCustomerBalances(cid, ym);
      const discTxt = b.monthDiscount > 0 ? ` • 🏷️ छूट: <strong style="color:#7e22ce">${fmtRs(b.monthDiscount)}</strong>` : '';
      strip.insertAdjacentHTML('beforeend', `
        <div id="detFreezeStripCard" class="mk-cred-bar between-row" style="font-size:11.5px">
          <span>${fmtYmHi(ym)} स्थिति: <strong>${frozen ? '🔒 लॉक' : 'खुला'}</strong>${discTxt}</span>
          <button type="button" class="mk-freeze-pill ${frozen ? 'locked' : ''} owner-only" onclick="toggleFreezeQuick('${ym}')">${frozen ? '🔓 अनलॉक' : '🔒 माह लॉक'}</button>
        </div>`);
    }

    /* 3. Render Customer's Discounts inside #custTab-payments */
    const payTab = document.getElementById('custTab-payments');
    if (payTab) {
      const oldDiscSec = document.getElementById('custDiscSection');
      if (oldDiscSec) oldDiscSec.remove();
      const dList = state.discounts
        .filter(d => String(d.customerId) === String(cid))
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
      if (dList.length) {
        const html = `<div id="custDiscSection">
          <div style="padding:8px 13px;background:#f3e8ff;color:#6b21a8;font-size:12px;font-weight:800;border-top:1px solid #e9d5ff">🏷️ दी गई छूट / राउंड-ऑफ (${dList.length})</div>
          ${dList.map(d => `<div class="mk-disc-row">
            <div><strong style="color:#7e22ce">- ${fmtRs(d.amount)}</strong><span class="mk-disc-tag">छूट</span><div class="muted-xs">${fmtDayDate(d.date, true)}${d.note ? ' • ' + escapeHtml(d.note) : ''}</div></div>
            <button type="button" class="btn btn-soft-red btn-sm owner-only" onclick="deleteDiscount('${escJs(d.id)}')">🗑</button>
          </div>`).join('')}
        </div>`;
        payTab.insertAdjacentHTML('beforeend', html);
      }
    }
  }

  function renderPnlDiscountLine() {
    const pnl = document.getElementById('rep-pnl');
    if (!pnl) return;
    const sumCard = pnl.querySelector('.mk-summary-card');
    if (!sumCard) return;
    const old = document.getElementById('pnlDiscFoot');
    if (old) old.remove();
    const ym = state.viewMonth;
    const totDisc = (state.discounts || [])
      .filter(d => ymOf(d.date || d.month) === ym)
      .reduce((s, d) => s + Number(d.amount || 0), 0);
    sumCard.insertAdjacentHTML('beforeend', `
      <div id="pnlDiscFoot" class="mk-summary-foot" style="border-top:1px dashed var(--line);margin-top:6px;padding-top:6px">
        <span>🏷️ इस माह दी गई छूट / राउंड-ऑफ:</span>
        <strong style="color:#7e22ce">${fmtRs(totDisc)}</strong>
      </div>`);
  }

  /* =========================================================================
     4. DISCOUNT / ROUND-OFF MODAL & CRUD
     ========================================================================= */
  window.openDiscountModal = function (cid) {
    const targetCid = cid || selectedCustomerId;
    if (!targetCid) return showToast('पहले ग्राहक चुनें');
    const c = state.customers.find(x => String(x.id) === String(targetCid));
    if (!c) return;
    document.getElementById('dmCustId').value = c.id;
    document.getElementById('dmCustLbl').textContent = c.name;
    document.getElementById('dmDate').value = state.viewDate || toLocalYMD();
    document.getElementById('dmAmt').value = '';
    document.getElementById('dmNote').value = 'राउंड-ऑफ / छूट';
    updateDiscPreview();
    openModal('modal-discount');
  };

  window.setDiscChip = function (mode) {
    const cid = document.getElementById('dmCustId')?.value;
    const due = Math.max(0, getCustomerBalances(cid, ymOf(document.getElementById('dmDate')?.value || state.viewMonth)).netDue);
    const inp = document.getElementById('dmAmt');
    if (mode === 'dec') {
      const dec = Number((due - Math.floor(due)).toFixed(2));
      inp.value = dec > 0 ? dec : '';
    } else if (mode === 'clear') {
      inp.value = due > 0 ? due.toFixed(2) : '';
      document.getElementById('dmNote').value = 'हिसाब निपटान (Settlement)';
    } else {
      inp.value = Number(mode);
    }
    updateDiscPreview();
  };

  window.updateDiscPreview = function () {
    const box = document.getElementById('dmPreview');
    const cid = document.getElementById('dmCustId')?.value;
    if (!box || !cid) return;
    const ds = document.getElementById('dmDate')?.value || state.viewDate;
    const due = getCustomerBalances(cid, ymOf(ds)).netDue;
    const amt = Number(document.getElementById('dmAmt')?.value || 0);
    const after = Number((due - amt).toFixed(2));
    box.innerHTML = `<span>बकाया: <strong>${fmtRs(due)}</strong></span><span>छूट बाद: <strong class="${after <= 0.01 ? 'c-green' : 'c-blue'}">${fmtRs(after)}</strong></span>`;
  };

  window.saveDiscountForm = function () {
    const cid = document.getElementById('dmCustId')?.value;
    const ds = document.getElementById('dmDate')?.value || toLocalYMD();
    if (!guardFreeze(ds, 'छूट दर्ज करने')) return;
    const amt = Number(document.getElementById('dmAmt')?.value || 0);
    if (amt <= 0) return showToast('सही छूट राशि लिखें');
    const c = state.customers.find(x => String(x.id) === String(cid));
    const rec = {
      id: uid('dsc'), customerId: cid, date: ds, month: ymOf(ds),
      amount: Number(amt.toFixed(2)),
      note: (document.getElementById('dmNote')?.value || '').trim() || 'राउंड-ऑफ / छूट',
      createdAt: new Date().toISOString()
    };
    state.discounts.push(rec);
    const aud = makeAudit('Discount', 'Discount', rec.id, `${c?.name || ''} को ₹${amt} छूट`, '', rec.note);
    pushToCloud({ action: 'batchSync', ops: [{ action: 'saveDiscount', data: rec }, { action: 'saveAudit', data: aud }] });
    closeModal('modal-discount');
    renderAll();
    showToast(`🏷️ ₹${amt} छूट / राउंड-ऑफ दर्ज हो गया!`);
  };

  window.deleteDiscount = function (did) {
    const item = state.discounts.find(x => String(x.id) === String(did));
    if (!item) return;
    if (!guardFreeze(item.date, 'छूट डिलीट करने')) return;
    const c = state.customers.find(x => String(x.id) === String(item.customerId));
    if (!confirm(`₹${item.amount} की छूट हटाकर Trash (30 दिन Undo) में भेजें?`)) return;
    const tr = makeTrash('Discount', item, `छूट: ${c?.name || ''} • ₹${item.amount}`);
    const aud = makeAudit('Delete', 'Discount', did, `${c?.name || ''} की छूट डिलीट`, `₹${item.amount}`, 'Trash में');
    state.trash.unshift(tr);
    state.discounts = state.discounts.filter(x => String(x.id) !== String(did));
    pushToCloud({ action: 'batchSync', ops: [{ action: 'saveTrash', data: tr }, { action: 'saveAudit', data: aud }, { action: 'deleteDiscount', id: did }] });
    renderAll();
    showToast('🗑️ छूट Trash में भेजी गई');
  };

  /* =========================================================================
     5. MONTH FREEZE / UNLOCK MANAGER (OWNER PIN REQUIRED TO UNLOCK)
     ========================================================================= */
  window.toggleFreezeQuick = function (ym) {
    const clean = ymOf(ym);
    if (isMonthFrozen(clean)) {
      pendingUnlockYm = clean;
      document.getElementById('ufYmLbl').textContent = fmtYmHi(clean);
      document.getElementById('ufPinInp').value = '';
      openModal('modal-unlock-month');
    } else {
      lockMonthNow(clean);
    }
  };

  function lockMonthNow(ym) {
    const clean = ymOf(ym);
    if (!/^\d{4}-\d{2}$/.test(clean)) return showToast('सही महीना चुनें');
    const set = new Set(getFrozenList());
    if (set.has(clean)) return showToast('यह महीना पहले से लॉक है');
    if (!confirm(`🔒 ${fmtYmHi(clean)} को लॉक (फ़्रीज़) करें?\nलॉक के बाद इस माह की एंट्री, पेमेंट या छूट गलती से एडिट/डिलीट नहीं होंगी।`)) return;
    set.add(clean);
    const val = Array.from(set).sort().join(',');
    state.settings.frozenMonths = val;
    const aud = makeAudit('MonthLock', 'Settings', clean, `${fmtYmHi(clean)} बिल माह लॉक किया`, 'खुला', 'लॉक');
    pushToCloud({ action: 'batchSync', ops: [{ action: 'saveSettings', data: { frozenMonths: val } }, { action: 'saveAudit', data: aud }] });
    renderAll();
    renderFreezeSettingsList();
    showToast(`🔒 ${fmtYmHi(clean)} सफलतापूर्वक लॉक हो गया!`);
  }

  window.confirmUnlockMonth = function () {
    const pin = (document.getElementById('ufPinInp')?.value || '').trim();
    const ownerPin = String(state.settings?.ownerPin || '0000');
    if (pin !== ownerPin) return showToast('❌ गलत Owner PIN!');
    const ym = pendingUnlockYm;
    pendingUnlockYm = null;
    if (!ym) { closeModal('modal-unlock-month'); return; }
    const next = getFrozenList().filter(x => x !== ym).join(',');
    state.settings.frozenMonths = next;
    const aud = makeAudit('MonthUnlock', 'Settings', ym, `${fmtYmHi(ym)} अनलॉक किया गया`, 'लॉक', 'खुला');
    pushToCloud({ action: 'batchSync', ops: [{ action: 'saveSettings', data: { frozenMonths: next } }, { action: 'saveAudit', data: aud }] });
    closeModal('modal-unlock-month');
    renderAll();
    renderFreezeSettingsList();
    showToast(`🔓 ${fmtYmHi(ym)} अनलॉक हो गया!`);
  };

  window.openMonthFreezeModal = function (presetYm) {
    renderFreezeModalList(presetYm);
    openModal('modal-freeze');
  };

  function buildFreezeRowsHTML() {
    const curYm = toLocalYMD().slice(0, 7);
    const months = new Set(getFrozenList());
    for (let i = 0; i < 6; i++) months.add(shiftYm(curYm, -i));
    return Array.from(months).sort().reverse().map(ym => {
      const frozen = isMonthFrozen(ym);
      const cnt = (state.entries || []).filter(e => ymOf(e.date) === ym).length;
      return `<div class="mk-freeze-row">
        <div><strong>${fmtYmHi(ym)}</strong><div class="muted-xs">${cnt} एंट्रीज • ${frozen ? '🔒 लॉक (सुरक्षित)' : 'खुला'}</div></div>
        <button type="button" class="mk-freeze-pill ${frozen ? 'locked' : ''}" onclick="toggleFreezeQuick('${ym}')">${frozen ? '🔓 अनलॉक' : '🔒 लॉक करें'}</button>
      </div>`;
    }).join('');
  }

  function renderFreezeModalList() {
    const box = document.getElementById('frzModalList');
    if (box) box.innerHTML = buildFreezeRowsHTML();
  }

  window.lockCustomMonthFromInput = function (inpId) {
    const v = document.getElementById(inpId)?.value;
    if (!v) return showToast('पहले महीना चुनें');
    lockMonthNow(v);
    renderFreezeModalList();
  };

  function injectSettingsFreezeCard() {
    const sec = document.getElementById('view-settings');
    if (!sec || document.getElementById('accFreezeCard')) return;
    sec.insertAdjacentHTML('beforeend', `
      <div class="card" id="accFreezeCard">
        <div class="sec-h c-blue">🔒 मासिक बिल लॉक / फ़्रीज़</div>
        <div class="muted-xs mb8">जिस माह का हिसाब पक्का हो गया है उसे लॉक करें। अनलॉक करने के लिए Owner PIN लगेगा।</div>
        <div class="row-gap mb8">
          <input type="month" class="form-input" id="setFrzCustomYm" style="flex:1" />
          <button type="button" class="btn btn-primary btn-sm" onclick="lockCustomMonthFromInput('setFrzCustomYm')">🔒 लॉक</button>
        </div>
        <div class="mk-list-card" id="setFrzList"></div>
      </div>`);
    renderFreezeSettingsList();
  }

  function renderFreezeSettingsList() {
    const box = document.getElementById('setFrzList');
    if (box) box.innerHTML = buildFreezeRowsHTML();
    renderFreezeModalList();
  }

  /* =========================================================================
     6. PASSBOOK NOTICE BOARD & WHATSAPP BROADCAST
     ========================================================================= */
  function injectNoticesView() {
    const main = document.querySelector('main.mk-sheet');
    if (!main || document.getElementById('view-notices')) return;
    main.insertAdjacentHTML('beforeend', `
      <section id="view-notices" class="view owner-only">
        <div class="mk-summary-card between-row">
          <button class="btn btn-outline btn-sm" onclick="switchView('home')">← वापस</button>
          <strong style="font-size:15px">📢 नोटिस बोर्ड व ब्रॉडकास्ट</strong>
          <button class="btn btn-primary btn-sm" onclick="openNoticeForm()">+ नया नोटिस</button>
        </div>

        <div class="mk-seg-tabs two-col">
          <button class="mk-seg-btn active" id="ntTabManage" onclick="setNoticeTab('manage', this)">📋 सभी नोटिस</button>
          <button class="mk-seg-btn" id="ntTabBcast" onclick="setNoticeTab('broadcast', this)">📣 WA ब्रॉडकास्ट</button>
        </div>

        <div id="ntPane-manage" class="mk-list-card"></div>

        <div id="ntPane-broadcast" style="display:none">
          <div class="card">
            <div class="form-group">
              <label class="form-label">कौन-सा नोटिस भेजना है?</label>
              <select class="form-select" id="ntBcastSel" onchange="renderBroadcastPane()"></select>
            </div>
            <div class="mk-bc-prog"><div class="mk-bc-prog-fill" id="ntBcastFill" style="width:0%"></div></div>
            <div class="between-row muted-xs mb8" id="ntBcastStats"></div>
            <div class="grid-2">
              <button type="button" class="btn btn-green" onclick="sendNextBroadcastWA()">▶️ अगला भेजें</button>
              <button type="button" class="btn btn-outline btn-sm" onclick="resetBroadcastSent()">↺ सूची रीसेट</button>
            </div>
          </div>
          <div class="mk-list-card" id="ntBcastList"></div>
        </div>
      </section>`);
  }

  window.setNoticeTab = function (tab, btn) {
    noticeTab = tab;
    btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('ntPane-manage').style.display = tab === 'manage' ? 'block' : 'none';
    document.getElementById('ntPane-broadcast').style.display = tab === 'broadcast' ? 'block' : 'none';
    renderNoticesView();
  };

  function getSentMap() {
    try { return JSON.parse(localStorage.getItem(NOTICE_SENT_KEY) || '{}'); } catch { return {}; }
  }
  function saveSentMap(m) {
    try { localStorage.setItem(NOTICE_SENT_KEY, JSON.stringify(m)); } catch {}
  }

  function renderNoticesView() {
    ensureArrays();
    const mBox = document.getElementById('ntPane-manage');
    if (mBox) {
      const today = toLocalYMD();
      const list = [...state.notices].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      mBox.innerHTML = list.length ? list.map(n => {
        const isActive = String(n.active) !== 'false';
        const expired = n.expiresAt && normDate(n.expiresAt) < today;
        const nidJs = escJs(n.id);
        return `<div class="mk-notice-card ${(!isActive || expired) ? 'inactive' : ''}">
          <div class="between-row mb8">
            <div><span class="mk-nprio ${escapeHtml(n.priority || 'normal')}">${PRIO_HI[n.priority] || 'सूचना'}</span> <strong style="font-size:14.5px;margin-left:4px">${escapeHtml(n.title)}</strong></div>
            <span class="muted-xs">${expired ? 'समाप्त' : (isActive ? '✅ चालू' : 'बंद')}</span>
          </div>
          <div style="font-size:12.8px;line-height:1.45;white-space:pre-wrap;margin-bottom:6px">${escapeHtml(n.message)}</div>
          ${n.expiresAt ? `<div class="muted-xs" style="margin-bottom:7px">वैधता: ${normDate(n.expiresAt)} तक</div>` : ''}
          <div class="row-gap">
            <button type="button" class="btn btn-green btn-sm" style="flex:1" onclick="jumpNoticeToBroadcast('${nidJs}')">📣 WA भेजें</button>
            <button type="button" class="btn btn-outline btn-sm" onclick="toggleNoticeActive('${nidJs}')">${isActive ? 'बंद करें' : 'चालू करें'}</button>
            <button type="button" class="btn btn-outline btn-sm" onclick="openNoticeForm('${nidJs}')">✏️</button>
            <button type="button" class="btn btn-soft-red btn-sm" onclick="deleteNotice('${nidJs}')">🗑</button>
          </div>
        </div>`;
      }).join('') : `<div style="text-align:center;padding:26px;color:var(--muted)">अभी कोई नोटिस नहीं है। ऊपर <strong>+ नया नोटिस</strong> दबाकर ग्राहकों के पासबुक पर सूचना लगाएं।</div>`;
    }
    renderBroadcastPane();
  }

  window.openNoticeForm = function (id = null) {
    const n = id ? state.notices.find(x => String(x.id) === String(id)) : null;
    document.getElementById('nfTitleH').textContent = n ? 'नोटिस एडिट करें' : 'नया नोटिस बनाएं';
    document.getElementById('nfId').value = n ? n.id : '';
    document.getElementById('nfTitle').value = n ? n.title : '';
    document.getElementById('nfMsg').value = n ? n.message : '';
    document.getElementById('nfPrio').value = n ? (n.priority || 'normal') : 'important';
    document.getElementById('nfExp').value = n ? normDate(n.expiresAt) : addDaysL(toLocalYMD(), 7);
    document.getElementById('nfActive').checked = n ? (String(n.active) !== 'false') : true;
    openModal('modal-notice-form');
  };

  window.applyNoticeTemplate = function (kind) {
    const t = document.getElementById('nfTitle');
    const m = document.getElementById('nfMsg');
    if (kind === 'time') {
      t.value = 'दूध वितरण समय सूचना';
      m.value = 'कल सुबह दूध वितरण का समय 7:00 बजे रहेगा। कृपया समय से अपना दूध प्राप्त कर लें। धन्यवाद!';
    } else if (kind === 'rate') {
      t.value = 'नया दूध रेट सूचना';
      m.value = 'आगामी माह की 1 तारीख़ से दूध के नए रेट लागू होंगे। अधिक जानकारी के लिए डेयरी से संपर्क करें।';
    } else if (kind === 'fest') {
      t.value = 'त्योहार स्पेशल ऑर्डर बुकिंग';
      m.value = 'आगामी त्योहार के लिए शुद्ध पनीर, खोया, दही व घी की एडवांस बुकिंग चालू है। आज ही ऑर्डर बुक कराएं!';
    } else if (kind === 'holiday') {
      t.value = 'डेयरी अवकाश सूचना';
      m.value = 'आगामी तारीख़ को डेयरी बंद रहेगी। असुविधा के लिए खेद है।';
    }
  };

  window.saveNoticeForm = function () {
    const title = document.getElementById('nfTitle').value.trim();
    const message = document.getElementById('nfMsg').value.trim();
    if (!title || !message) return showToast('शीर्षक व संदेश दोनों लिखें');
    const id = document.getElementById('nfId').value || uid('ntc');
    const rec = {
      id, title, message,
      priority: document.getElementById('nfPrio').value || 'normal',
      active: document.getElementById('nfActive').checked ? 'true' : 'false',
      expiresAt: document.getElementById('nfExp').value || '',
      createdAt: new Date().toISOString()
    };
    const idx = state.notices.findIndex(x => String(x.id) === String(id));
    if (idx >= 0) state.notices[idx] = rec; else state.notices.unshift(rec);
    pushToCloud({ action: 'saveNotice', data: rec });
    closeModal('modal-notice-form');
    renderNoticesView();
    showToast('📢 नोटिस पासबुक पोर्टल पर सेव हो गया!');
  };

  window.toggleNoticeActive = function (nid) {
    const n = state.notices.find(x => String(x.id) === String(nid));
    if (!n) return;
    n.active = String(n.active) === 'false' ? 'true' : 'false';
    pushToCloud({ action: 'saveNotice', data: n });
    renderNoticesView();
    showToast(n.active === 'true' ? '✅ नोटिस चालू हुआ' : 'नोटिस बंद कर दिया गया');
  };

  window.deleteNotice = function (nid) {
    const n = state.notices.find(x => String(x.id) === String(nid));
    if (!n || !confirm('इस नोटिस को हटाकर Trash में भेजें?')) return;
    const tr = makeTrash('Notice', n, `नोटिस: ${n.title}`);
    state.trash.unshift(tr);
    state.notices = state.notices.filter(x => String(x.id) !== String(nid));
    pushToCloud({ action: 'batchSync', ops: [{ action: 'saveTrash', data: tr }, { action: 'deleteNotice', id: nid }] });
    renderNoticesView();
    showToast('🗑️ नोटिस Trash में गया');
  };

  window.jumpNoticeToBroadcast = function (nid) {
    activeBroadcastNoticeId = nid;
    noticeTab = 'broadcast';
    document.getElementById('ntTabManage')?.classList.remove('active');
    document.getElementById('ntTabBcast')?.classList.add('active');
    document.getElementById('ntPane-manage').style.display = 'none';
    document.getElementById('ntPane-broadcast').style.display = 'block';
    renderBroadcastPane();
  };

  function renderBroadcastPane() {
    const sel = document.getElementById('ntBcastSel');
    const listBox = document.getElementById('ntBcastList');
    if (!sel || !listBox) return;

    if (!state.notices.length) {
      sel.innerHTML = `<option value="">पहले एक नोटिस बनाएं</option>`;
      listBox.innerHTML = `<div style="text-align:center;padding:20px;color:var(--muted)">कोई नोटिस उपलब्ध नहीं है</div>`;
      return;
    }

    if (!activeBroadcastNoticeId || !state.notices.some(n => String(n.id) === String(activeBroadcastNoticeId))) {
      activeBroadcastNoticeId = state.notices[0].id;
    }
    sel.innerHTML = state.notices.map(n => `<option value="${escapeHtml(n.id)}" ${String(n.id) === String(activeBroadcastNoticeId) ? 'selected' : ''}>${escapeHtml(n.title)}</option>`).join('');
    activeBroadcastNoticeId = sel.value;

    const sentMap = getSentMap();
    const sentSet = new Set(sentMap[activeBroadcastNoticeId] || []);
    const targets = state.customers
      .filter(c => c.type === 'Sell' && !isCustInactive(c) && cleanPh10(c.phone).length === 10)
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

    const doneCount = targets.filter(c => sentSet.has(String(c.id))).length;
    const pct = targets.length ? Math.round((doneCount / targets.length) * 100) : 0;
    document.getElementById('ntBcastFill').style.width = pct + '%';
    document.getElementById('ntBcastStats').innerHTML = `<span>भेजे गए: <strong>${doneCount} / ${targets.length}</strong></span><span>बाकी: <strong>${targets.length - doneCount}</strong></span>`;

    listBox.innerHTML = targets.length ? targets.map(c => {
      const done = sentSet.has(String(c.id));
      const cidJs = escJs(c.id);
      return `<div class="mk-bcast-row ${done ? 'done' : ''}">
        <div><strong>${escapeHtml(c.name)}</strong><div class="muted-xs">📞 ${cleanPh10(c.phone)}</div></div>
        <button type="button" class="btn ${done ? 'btn-outline' : 'btn-green'} btn-sm" onclick="sendBroadcastToOne('${cidJs}')">${done ? '✓ दोबारा भेजें' : '💬 भेजें'}</button>
      </div>`;
    }).join('') : `<div style="text-align:center;padding:20px;color:var(--muted)">10-अंकों वाले मोबाइल नंबर के साथ कोई सक्रिय Sell ग्राहक नहीं मिला</div>`;
  }

  window.sendBroadcastToOne = function (cid) {
    const n = state.notices.find(x => String(x.id) === String(activeBroadcastNoticeId));
    const c = state.customers.find(x => String(x.id) === String(cid));
    if (!n || !c) return;
    const base = String(state.settings?.waAppBaseUrl || (window.location.origin + window.location.pathname)).trim();
    const msg = `*${state.settings.businessName}*\n📢 *${n.title}*\n\nनमस्ते *${c.name}* जी,\n${n.message}\n\n📖 अपनी पासबुक देखें: ${base}?passbook=${encodeURIComponent(c.id)}`;
    openWhatsApp(c.phone, msg);

    const map = getSentMap();
    const arr = new Set(map[n.id] || []);
    arr.add(String(c.id));
    map[n.id] = Array.from(arr);
    saveSentMap(map);
    renderBroadcastPane();
  };

  window.sendNextBroadcastWA = function () {
    const n = state.notices.find(x => String(x.id) === String(activeBroadcastNoticeId));
    if (!n) return showToast('पहले नोटिस चुनें');
    const sentSet = new Set(getSentMap()[n.id] || []);
    const next = state.customers.find(c => c.type === 'Sell' && !isCustInactive(c) && cleanPh10(c.phone).length === 10 && !sentSet.has(String(c.id)));
    if (!next) return showToast('🎉 सभी ग्राहकों को यह नोटिस भेजा जा चुका है!');
    window.sendBroadcastToOne(next.id);
  };

  window.resetBroadcastSent = function () {
    if (!activeBroadcastNoticeId) return;
    const map = getSentMap();
    delete map[activeBroadcastNoticeId];
    saveSentMap(map);
    renderBroadcastPane();
    showToast('सूची रीसेट हो गई');
  };

  /* =========================================================================
     7. CUSTOMER PASSBOOK PORTAL: PINNED NOTICE BOARD & DISCOUNTS
     ========================================================================= */
  function hookPortalNoticesAndDiscounts() {
    const origLoad = window.loadPortalResponse;
    window.loadPortalResponse = function (j) {
      portalData.notices = Array.isArray(j.notices) ? j.notices : [];
      portalData.discounts = Array.isArray(j.discounts) ? j.discounts : [];
      origLoad(j);
      renderPortalNotices();
      renderPortalDiscounts();
    };
    const origRender = window.renderPortalDashboard;
    window.renderPortalDashboard = function () {
      origRender();
      renderPortalNotices();
      renderPortalDiscounts();
    };
  }

  function renderPortalNotices() {
    const dash = document.getElementById('portalDashBox');
    if (!dash) return;
    const old = document.getElementById('portalNoticesWrap');
    if (old) old.remove();
    const today = toLocalYMD();
    const order = { urgent: 0, important: 1, normal: 2 };
    const active = (portalData.notices || [])
      .filter(n => String(n.active) !== 'false' && (!n.expiresAt || normDate(n.expiresAt) >= today))
      .sort((a, b) => (order[a.priority] ?? 2) - (order[b.priority] ?? 2));
    if (!active.length) return;
    const html = `<div id="portalNoticesWrap" class="mk-portal-notices">
      ${active.map(n => `<div class="mk-pn-banner ${escapeHtml(n.priority || 'normal')}">
        <div class="mk-pn-title">${n.priority === 'urgent' ? '🚨' : (n.priority === 'important' ? '📢' : 'ℹ️')} ${escapeHtml(n.title)}</div>
        <div style="white-space:pre-wrap">${escapeHtml(n.message)}</div>
      </div>`).join('')}
    </div>`;
    dash.insertAdjacentHTML('afterbegin', html);
  }

  function renderPortalDiscounts() {
    const box = document.getElementById('pbTab-pays');
    if (!box || !portalActiveCustomerId) return;
    const old = document.getElementById('pbDiscSection');
    if (old) old.remove();
    const list = (portalData.discounts || [])
      .filter(d => String(d.customerId) === String(portalActiveCustomerId))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    if (!list.length) return;
    box.insertAdjacentHTML('beforeend', `<div id="pbDiscSection">
      <div style="padding:8px 13px;background:#f3e8ff;color:#6b21a8;font-size:12px;font-weight:800">🏷️ छूट / राउंड-ऑफ</div>
      ${list.map(d => `<div class="mk-disc-row"><div><strong style="color:#7e22ce">- ${fmtRs(d.amount)}</strong><div class="muted-xs">${fmtDayDate(d.date, true)}${d.note ? ' • ' + escapeHtml(d.note) : ''}</div></div></div>`).join('')}
    </div>`);
  }

  /* =========================================================================
     8. MODALS (DISCOUNT, NOTICE FORM, FREEZE MANAGER, UNLOCK PIN)
     ========================================================================= */
  function injectModals() {
    if (document.getElementById('modal-discount')) return;
    document.body.insertAdjacentHTML('beforeend', `
      <!-- Discount / Round-Off Modal -->
      <div class="modal-backdrop" id="modal-discount" onclick="if(event.target===this) closeModal('modal-discount')">
        <div class="modal-sheet">
          <div class="modal-header"><div><div class="modal-title">🏷️ छूट / राउंड-ऑफ जोड़ें</div><div class="muted-xs" id="dmCustLbl"></div></div><button class="close-btn" onclick="closeModal('modal-discount')">×</button></div>
          <input type="hidden" id="dmCustId" />
          <div class="mk-disc-preview" id="dmPreview"></div>
          <div class="grid-2">
            <div class="form-group"><label class="form-label">छूट राशि (₹)</label><input class="form-input" type="number" step="0.5" id="dmAmt" style="font-size:19px;font-weight:800" oninput="updateDiscPreview()" /></div>
            <div class="form-group"><label class="form-label">तारीख</label><input class="form-input" type="date" id="dmDate" onchange="updateDiscPreview()" /></div>
          </div>
          <div class="chips mb10">
            <button type="button" class="chip" onclick="setDiscChip('dec')">दशमलव राउंड</button>
            <button type="button" class="chip" onclick="setDiscChip(5)">₹5</button>
            <button type="button" class="chip" onclick="setDiscChip(10)">₹10</button>
            <button type="button" class="chip" onclick="setDiscChip(20)">₹20</button>
            <button type="button" class="chip" onclick="setDiscChip('clear')">पूरा साफ़</button>
          </div>
          <div class="form-group"><label class="form-label">कारण / नोट</label><input class="form-input" id="dmNote" placeholder="राउंड-ऑफ / छूट" /></div>
          <button type="button" class="btn btn-primary full" onclick="saveDiscountForm()">💾 छूट दर्ज करें</button>
        </div>
      </div>

      <!-- Notice Form Modal -->
      <div class="modal-backdrop" id="modal-notice-form" onclick="if(event.target===this) closeModal('modal-notice-form')">
        <div class="modal-sheet">
          <div class="modal-header"><div class="modal-title" id="nfTitleH">नया नोटिस बनाएं</div><button class="close-btn" onclick="closeModal('modal-notice-form')">×</button></div>
          <input type="hidden" id="nfId" />
          <div class="chips mb8">
            <button type="button" class="chip" onclick="applyNoticeTemplate('time')">⏰ समय बदलाव</button>
            <button type="button" class="chip" onclick="applyNoticeTemplate('rate')">📈 नया रेट</button>
            <button type="button" class="chip" onclick="applyNoticeTemplate('fest')">🎉 त्योहार ऑर्डर</button>
            <button type="button" class="chip" onclick="applyNoticeTemplate('holiday')">🚫 अवकाश</button>
          </div>
          <div class="form-group"><label class="form-label">शीर्षक *</label><input class="form-input" id="nfTitle" placeholder="जैसे: कल दूध समय बदलाव" /></div>
          <div class="form-group"><label class="form-label">संदेश *</label><textarea class="form-input" rows="4" id="nfMsg" placeholder="सभी ग्राहकों को दिखने वाला संदेश लिखें..."></textarea></div>
          <div class="grid-2">
            <div class="form-group"><label class="form-label">महत्व</label><select class="form-select" id="nfPrio"><option value="normal">ℹ️ सामान्य (नीला)</option><option value="important">📢 ज़रूरी (पीला)</option><option value="urgent">🚨 अति आवश्यक (लाल)</option></select></div>
            <div class="form-group"><label class="form-label">कब तक दिखे</label><input class="form-input" type="date" id="nfExp" /></div>
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700;margin-bottom:10px"><input type="checkbox" id="nfActive" checked style="width:17px;height:17px" /> पासबुक पोर्टल पर अभी चालू रखें</label>
          <button type="button" class="btn btn-primary full" onclick="saveNoticeForm()">💾 नोटिस सेव करें</button>
        </div>
      </div>

      <!-- Month Freeze Manager Modal -->
      <div class="modal-backdrop" id="modal-freeze" onclick="if(event.target===this) closeModal('modal-freeze')">
        <div class="modal-sheet">
          <div class="modal-header"><div class="modal-title">🔒 मासिक बिल लॉक / फ़्रीज़</div><button class="close-btn" onclick="closeModal('modal-freeze')">×</button></div>
          <div class="row-gap mb8">
            <input type="month" class="form-input" id="frzModalCustomYm" style="flex:1" />
            <button type="button" class="btn btn-primary btn-sm" onclick="lockCustomMonthFromInput('frzModalCustomYm')">🔒 लॉक करें</button>
          </div>
          <div class="mk-list-card" id="frzModalList"></div>
        </div>
      </div>

      <!-- Unlock Month with Owner PIN -->
      <div class="modal-backdrop" id="modal-unlock-month" onclick="if(event.target===this) closeModal('modal-unlock-month')">
        <div class="modal-sheet center-box">
          <div class="modal-header"><div class="modal-title">🔓 <span id="ufYmLbl"></span> अनलॉक करें</div><button class="close-btn" onclick="closeModal('modal-unlock-month')">×</button></div>
          <p class="muted-sm mb8">लॉक महीना खोलने के लिए अपना <strong>Owner PIN</strong> डालें:</p>
          <input type="password" inputmode="numeric" maxlength="6" class="form-input mb10" id="ufPinInp" style="text-align:center;font-size:22px;letter-spacing:8px" onkeydown="if(event.key==='Enter') confirmUnlockMonth()" />
          <button type="button" class="btn btn-primary full" onclick="confirmUnlockMonth()">🔓 अनलॉक करें</button>
        </div>
      </div>`);
  }
})();
