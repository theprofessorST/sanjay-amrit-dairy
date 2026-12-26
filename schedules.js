/* संजय अमृत डेयरी — Schedules & Reminders Module (Part 2) */
(function () {
  const REM_FIRED_KEY = 'sanjay_amrit_rem_fired_v1';
  const DAYS_SHORT = ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'];
  const MILK_HI = { Cow: 'गाय', Buffalo: 'भैंस', Other: 'अन्य' };

  let booted = false;
  let catchShift = new Date().getHours() < 14 ? 'Morning' : 'Evening';
  let remPollTimer = null;
  let testCountdownTimer = null;
  let testTimeoutId = null;
  let testTargetMs = 0;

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
  function nowHHMM() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  function getNowMins() {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  }
  function toMins(hhmm) {
    const m = String(hhmm || '07:00').match(/(\d{1,2}):(\d{2})/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : 420;
  }
  function addDaysL(ds, n) {
    const d = parseYMD(ds);
    d.setDate(d.getDate() + n);
    return toLocalYMD(d);
  }
  function isInactiveStatus(c) {
    return !c || c.status === 'Paused' || c.status === 'Inactive';
  }
  function isOnVacation(c, ds) {
    if (!c) return false;
    const target = normDate(ds || toLocalYMD());
    const vf = normDate(c.vacFrom);
    const vt = normDate(c.vacTo);
    if (!vf && !vt) return false;
    if (vf && vt) return target >= vf && target <= vt;
    if (vf) return target >= vf;
    return target <= vt;
  }
  function isScheduledOnDate(c, ds) {
    const target = normDate(ds || toLocalYMD());
    const st = String(c?.scheduleType || 'daily');
    if (st === 'alt') {
      const anchor = normDate(c.scheduleAnchor || c.createdAt);
      if (/^\d{4}-\d{2}-\d{2}$/.test(anchor)) {
        const diff = Math.round((parseYMD(target) - parseYMD(anchor)) / 86400000);
        if (diff < 0 || diff % 2 !== 0) return false;
      }
    } else if (st === 'weekdays') {
      const raw = String(c.scheduleDays || '').trim();
      if (raw) {
        const dow = String(parseYMD(target).getDay());
        if (!raw.split(',').map(x => x.trim()).includes(dow)) return false;
      }
    }
    return true;
  }
  function isCustEligibleForDate(c, ds) {
    if (!c || c.type !== 'Sell' || isInactiveStatus(c)) return false;
    if (isOnVacation(c, ds)) return false;
    return isScheduledOnDate(c, ds);
  }
  function getEffectiveShiftMilkType(c, shift) {
    if (!c) return 'Cow';
    const base = c.milkType || 'Cow';
    const specific = shift === 'Evening' ? c.eveningMilkType : c.morningMilkType;
    return (specific && ['Cow', 'Buffalo', 'Other'].includes(specific)) ? specific : base;
  }
  function getEffectiveRate(c, milkType, dateStr) {
    if (!c) return 50;
    const ds = normDate(dateStr || state.viewDate || toLocalYMD());
    const frd = normDate(c.futureRateDate);
    const useFut = frd && ds >= frd;
    if (milkType === 'Buffalo') return Number((useFut && Number(c.futureRateBuf) > 0) ? c.futureRateBuf : (c.rateBuffalo || 65));
    if (milkType === 'Other') return Number((useFut && Number(c.futureRateOther) > 0) ? c.futureRateOther : (c.rateOther || 55));
    return Number((useFut && Number(c.futureRateCow) > 0) ? c.futureRateCow : (c.rateCow || 50));
  }
  function parseAutoFillNotice() {
    try {
      const raw = state.settings?.lastAutoFillNotice;
      if (!raw) return null;
      const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return (obj && obj.count > 0 && Array.isArray(obj.entryIds)) ? obj : null;
    } catch { return null; }
  }
  function getMissedForShift(ds, shift) {
    const target = normDate(ds || toLocalYMD());
    return state.customers.filter(c => {
      if (!isCustEligibleForDate(c, target)) return false;
      const hasEntry = state.entries.some(e =>
        String(e.customerId) === String(c.id) &&
        normDate(e.date) === target &&
        e.shift === shift &&
        (e.category || 'Milk') === 'Milk'
      );
      return !hasEntry;
    }).sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }
  function getPayDayMatches(ds) {
    const target = normDate(ds || toLocalYMD());
    const p = target.split('-').map(Number);
    const day = p[2];
    const ym = target.slice(0, 7);
    const lastDay = new Date(p[0], p[1], 0).getDate();
    return state.customers.filter(c => {
      if (c.type !== 'Sell' || isInactiveStatus(c)) return false;
      const pd = Number(c.payDay || 0);
      if (pd < 1) return false;
      const effectivePd = Math.min(pd, lastDay);
      return effectivePd === day;
    }).map(c => ({ c, due: getCustomerBalances(c.id, ym).netDue }))
      .filter(x => x.due > 0.01)
      .sort((a, b) => b.due - a.due);
  }
  function getUpcomingPayDays(ds) {
    const items = [];
    for (let i = 1; i <= 7; i++) {
      const dStr = addDaysL(ds, i);
      const hits = getPayDayMatches(dStr);
      hits.forEach(h => items.push({ ...h, date: dStr, inDays: i }));
    }
    return items;
  }

  /* Expose helpers for other modules */
  window.isCustEligibleForDate = isCustEligibleForDate;
  window.getEffectiveShiftMilkType = getEffectiveShiftMilkType;

  function injectStyles() {
    if (document.getElementById('mkSchedStyles')) return;
    const st = document.createElement('style');
    st.id = 'mkSchedStyles';
    st.textContent = `
      /* Auto-Fill Orange Banner (matches screenshot look) */
      .mk-af-banner {
        background: linear-gradient(90deg, #f59e0b, #ea580c);
        color: #fff; border-radius: 13px; padding: 10px 12px;
        margin-bottom: 9px; display: flex; align-items: center;
        justify-content: space-between; gap: 8px;
        box-shadow: 0 4px 14px rgba(234,88,12,0.28); font-size: 12.5px; font-weight: 700;
      }
      .mk-af-acts { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
      .mk-af-undo {
        background: #fff; color: #c2410c; border: none; border-radius: 8px;
        padding: 5px 10px; font-size: 11.5px; font-weight: 800; cursor: pointer;
      }
      .mk-af-close {
        background: rgba(255,255,255,0.22); color: #fff; border: none; border-radius: 50%;
        width: 24px; height: 24px; font-size: 14px; font-weight: 800; cursor: pointer;
      }

      /* Pay Day Banner */
      .mk-payday-banner {
        background: #f5f3ff; border: 1.5px solid #c4b5fd; color: #5b21b6;
        border-radius: 13px; padding: 9px 11px; margin-bottom: 9px; font-size: 12px;
      }
      .mk-pd-chips { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 6px; }
      .mk-pd-chip {
        background: #fff; border: 1px solid #8b5cf6; color: #5b21b6;
        border-radius: 999px; padding: 3px 9px; font-size: 11px; font-weight: 700; cursor: pointer;
      }

      /* Missed Entry Catch-Up Card */
      .mk-miss-card {
        background: #fff; border: 1.5px solid #fde68a; border-radius: 14px;
        padding: 9px 11px; margin-bottom: 9px; box-shadow: 0 2px 8px rgba(0,0,0,0.03);
      }
      .mk-miss-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
      .mk-miss-row {
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        padding: 7px 0; border-top: 1px dashed #e2e8f0; margin-top: 6px;
      }
      .mk-miss-qty {
        width: 54px; padding: 5px; border-radius: 8px; border: 1.5px solid #cbd5e1;
        text-align: center; font-size: 12.5px; font-weight: 800; background: #f8fafc;
      }
      .mk-miss-ok {
        background: #16a34a; color: #fff; border: none; border-radius: 8px;
        padding: 6px 9px; font-size: 12px; font-weight: 800; cursor: pointer;
      }
      .mk-miss-no {
        background: #fee2e2; color: #b91c1c; border: none; border-radius: 8px;
        padding: 6px 8px; font-size: 12px; font-weight: 800; cursor: pointer;
      }

      /* Daily Reminders View */
      .mk-rem-hero {
        background: #fff; border-radius: 20px; padding: 18px 14px; text-align: center;
        box-shadow: 0 4px 16px rgba(18,102,227,0.08); margin-bottom: 11px;
      }
      .mk-rem-icon {
        width: 58px; height: 58px; border-radius: 50%; background: #eef5ff; color: #1266e3;
        display: inline-flex; align-items: center; justify-content: center; font-size: 28px; margin-bottom: 6px;
      }
      .mk-rem-master {
        display: flex; align-items: center; justify-content: space-between;
        background: #f0fdf4; border: 2px solid #86efac; border-radius: 16px;
        padding: 13px 15px; margin-bottom: 11px; font-weight: 800; font-size: 15px; color: #166534;
      }
      .mk-rem-master.off { background: #f8fafc; border-color: #cbd5e1; color: #64748b; }
      .mk-toggle {
        position: relative; width: 48px; height: 27px; appearance: none; -webkit-appearance: none;
        background: #cbd5e1; border-radius: 999px; cursor: pointer; transition: background 0.2s; flex-shrink: 0;
      }
      .mk-toggle:checked { background: #16a34a; }
      .mk-toggle.amber:checked { background: #f59e0b; }
      .mk-toggle.indigo:checked { background: #4f46e5; }
      .mk-toggle::after {
        content: ''; position: absolute; top: 3px; left: 3px; width: 21px; height: 21px;
        border-radius: 50%; background: #fff; transition: transform 0.2s; box-shadow: 0 1px 4px rgba(0,0,0,0.2);
      }
      .mk-toggle:checked::after { transform: translateX(21px); }

      .mk-rem-slot {
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
        background: #fff; border: 1px solid #e2e8f0; border-radius: 16px;
        padding: 12px 13px; margin-bottom: 9px; box-shadow: 0 2px 8px rgba(0,0,0,0.03);
      }
      .mk-slot-ic {
        width: 44px; height: 44px; border-radius: 13px; display: flex; align-items: center; justify-content: center;
        font-size: 22px; flex-shrink: 0;
      }
      .mk-slot-ic.morn { background: #fff7ed; }
      .mk-slot-ic.eve { background: #eef2ff; }
      .mk-slot-time {
        border: 1.5px solid #c9dffe; background: #eff6ff; color: #1266e3;
        font-size: 16px; font-weight: 800; border-radius: 10px; padding: 4px 8px; width: 112px;
      }
      .mk-rem-tip {
        background: #fffbeb; border: 1px dashed #fcd34d; color: #92400e;
        border-radius: 12px; padding: 9px 11px; font-size: 12px; font-weight: 700;
        text-align: center; margin-bottom: 10px;
      }

      /* Customer Schedule Badges & Collapsible Editor */
      .mk-sched-pill {
        display: inline-block; font-size: 9.8px; font-weight: 800;
        padding: 1px 6px; border-radius: 999px; margin-left: 4px;
      }
      .mk-sched-pill.vac { background: #e0f2fe; color: #0369a1; }
      .mk-sched-pill.alt { background: #ede9fe; color: #5b21b6; }
      .mk-sched-pill.wk { background: #fef3c7; color: #92400e; }
      .mk-sched-pill.fr { background: #dcfce7; color: #166534; }
      .mk-sched-details {
        border: 1.5px solid #c9dffe; background: #f8fafc; border-radius: 13px;
        padding: 9px 11px; margin-bottom: 10px;
      }
      .mk-sched-details summary {
        font-size: 12.5px; font-weight: 800; color: #1266e3; cursor: pointer; list-style: none;
        display: flex; align-items: center; justify-content: space-between;
      }
      .mk-sched-details summary::-webkit-details-marker { display: none; }
      .mk-wk-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; margin-top: 6px; }
      .mk-wk-chk {
        display: flex; flex-direction: column; align-items: center; gap: 2px;
        border: 1px solid #cbd5e1; background: #fff; border-radius: 8px; padding: 5px 2px;
        font-size: 10.5px; font-weight: 700; cursor: pointer;
      }
      .mk-wk-chk input { width: 14px; height: 14px; }

      /* Dark Mode Overrides */
      body.mk-dark .mk-miss-card,
      body.mk-dark .mk-rem-hero,
      body.mk-dark .mk-rem-slot,
      body.mk-dark .mk-sched-details,
      body.mk-dark .mk-wk-chk { background: #1e293b !important; border-color: #334155 !important; color: #f1f5f9 !important; }
      body.mk-dark .mk-rem-master { background: #052e16 !important; border-color: #166534 !important; color: #bbf7d0 !important; }
      body.mk-dark .mk-rem-master.off { background: #0f172a !important; border-color: #334155 !important; color: #94a3b8 !important; }
      body.mk-dark .mk-rem-icon,
      body.mk-dark .mk-slot-time { background: #172554 !important; border-color: #1e40af !important; color: #93c5fd !important; }
      body.mk-dark .mk-rem-tip { background: #3b2a0f !important; border-color: #92400e !important; color: #fde68a !important; }
      body.mk-dark .mk-payday-banner { background: #2e1065 !important; border-color: #6d28d9 !important; color: #ddd6fe !important; }
      body.mk-dark .mk-pd-chip { background: #1e1b4b !important; border-color: #8b5cf6 !important; color: #e9d5ff !important; }
      body.mk-dark .mk-miss-qty { background: #0f172a !important; border-color: #475569 !important; color: #f8fafc !important; }
      body.mk-dark .mk-slot-ic.morn { background: #3b1f08 !important; }
      body.mk-dark .mk-slot-ic.eve { background: #1e1b4b !important; }
      body.mk-dark .mk-sched-details summary { color: #93c5fd !important; }
    `;
    document.head.appendChild(st);
  }

  /* =========================================================================
     BOOTSTRAP
     ========================================================================= */
  window.addEventListener('DOMContentLoaded', () => {
    if (booted) return;
    booted = true;
    if (isPortalUrl()) return;

    injectStyles();
    injectHomeScheduleSlot();
    injectRemindersView();
    injectDrawerLink();
    enhanceCustomerModalSched();
    hookCoreFunctions();
    bindEntryShiftDateListeners();
    startReminderPolling();

    setTimeout(() => {
      renderHomeScheduleArea();
      decorateCustomerRows();
      if (selectedCustomerId && isViewActive('customer')) renderDetailSchedInfo(selectedCustomerId);
      if (isViewActive('reminders')) renderRemindersView();
      if (window.openProFeature) {
        const sp = new URLSearchParams(window.location.search);
        if (sp.get('open') === 'reminders') switchView('reminders');
      }
    }, 260);
  });

  function hookCoreFunctions() {
    /* Wrap getCustomerRate to support Scheduled Future Rate Revision */
    window.getCustomerRate = function (c, milkType, dateStr) {
      return getEffectiveRate(c, milkType, dateStr);
    };

    /* Wrap runAutoEntry to honor Vacation Range, Alt/Weekday Schedule, Dual-Shift Milk Type & Future Rate */
    window.runAutoEntry = function (shift) {
      const ds = normDate(state.viewDate || toLocalYMD());
      const tm = nowTimeStr();
      const created = [];
      state.customers.forEach(c => {
        if (!isCustEligibleForDate(c, ds)) return;
        const qty = Number(shift === 'Evening' ? c.eveningQty : c.morningQty);
        if (!qty || qty <= 0) return;
        const exists = state.entries.some(e =>
          String(e.customerId) === String(c.id) &&
          normDate(e.date) === ds &&
          e.shift === shift &&
          (e.category || 'Milk') === 'Milk'
        );
        if (exists) return;
        const mt = getEffectiveShiftMilkType(c, shift);
        const rate = getEffectiveRate(c, mt, ds);
        const entry = {
          id: uid('en'), customerId: c.id, date: ds, time: tm, shift, mode: 'Credit',
          category: 'Milk', milkType: mt, qty, rate,
          total: Number((qty * rate).toFixed(2)),
          remarks: `Auto Entry (${shift})`, isAuto: true, createdAt: new Date().toISOString()
        };
        state.entries.push(entry);
        created.push(entry);
      });

      if (!created.length) {
        return showToast(`${ds} (${shift === 'Evening' ? 'शाम' : 'सुबह'}) की सभी योग्य ऑटो-एंट्री पहले से दर्ज हैं`);
      }

      const notice = {
        date: ds, shift, count: created.length,
        names: created.slice(0, 3).map(en => state.customers.find(x => String(x.id) === String(en.customerId))?.name || ''),
        entryIds: created.map(e => e.id),
        at: new Date().toISOString()
      };
      state.settings.lastAutoFillNotice = JSON.stringify(notice);
      pushToCloud({
        action: 'batchSync',
        ops: [
          { action: 'bulkEntries', data: created },
          { action: 'saveSettings', data: { lastAutoFillNotice: state.settings.lastAutoFillNotice } }
        ]
      });
      renderAll();
      showToast(`⚡ ${created.length} ऑटो-एंट्री हो गईं!`);
    };

    /* Wrap openCustomerModal to load all 12 schedule fields */
    const origOpenCust = window.openCustomerModal;
    window.openCustomerModal = function (cid = null) {
      origOpenCust(cid);
      enhanceCustomerModalSched();
      const c = cid ? state.customers.find(x => String(x.id) === String(cid)) : null;
      document.getElementById('cVacFrom').value = normDate(c?.vacFrom);
      document.getElementById('cVacTo').value = normDate(c?.vacTo);
      document.getElementById('cSchedType').value = c?.scheduleType || 'daily';
      document.getElementById('cSchedAnchor').value = normDate(c?.scheduleAnchor || c?.createdAt || toLocalYMD());
      const daysArr = String(c?.scheduleDays || '').split(',').map(x => x.trim()).filter(Boolean);
      document.querySelectorAll('#cSchedDaysWrap input[type="checkbox"]').forEach(cb => {
        cb.checked = daysArr.includes(cb.value);
      });
      document.getElementById('cMornMilkType').value = c?.morningMilkType || '';
      document.getElementById('cEveMilkType').value = c?.eveningMilkType || '';
      document.getElementById('cPayDay').value = c?.payDay ? Number(c.payDay) : '';
      document.getElementById('cFutRateDate').value = normDate(c?.futureRateDate);
      document.getElementById('cFutRateCow').value = c?.futureRateCow ? Number(c.futureRateCow) : '';
      document.getElementById('cFutRateBuf').value = c?.futureRateBuf ? Number(c.futureRateBuf) : '';
      document.getElementById('cFutRateOth').value = c?.futureRateOther ? Number(c.futureRateOther) : '';
      toggleSchedTypeUI();

      const det = document.getElementById('cSchedDetails');
      const hasAny = !!(c && (c.vacFrom || c.vacTo || (c.scheduleType && c.scheduleType !== 'daily') || c.morningMilkType || c.eveningMilkType || c.payDay || c.futureRateDate));
      if (det) det.open = hasAny;
    };

    /* Single clean saveCustomerForm preserving ALL schema fields from Parts 1–2 & addons 1–3 */
    window.saveCustomerForm = function () {
      const name = document.getElementById('cName')?.value.trim();
      if (!name) return showToast('नाम लिखें');
      const vacFrom = document.getElementById('cVacFrom')?.value || '';
      const vacTo = document.getElementById('cVacTo')?.value || '';
      if (vacFrom && vacTo && vacFrom > vacTo) {
        return showToast('छुट्टी की शुरुआत तारीख़, अंत तारीख़ से पहले होनी चाहिए');
      }

      const id = document.getElementById('cId')?.value || uid('c');
      const old = state.customers.find(x => String(x.id) === String(id));
      const checkedDays = [];
      document.querySelectorAll('#cSchedDaysWrap input[type="checkbox"]:checked').forEach(cb => checkedDays.push(cb.value));

      const rec = {
        id,
        name,
        phone: (document.getElementById('cPhone')?.value || '').replace(/\D/g, '').slice(-10),
        type: document.getElementById('cTypeBuy')?.classList.contains('active') ? 'Buy' : 'Sell',
        milkType: document.getElementById('cMilkType')?.value || 'Cow',
        rateCow: Number(document.getElementById('cRateCow')?.value || 50),
        rateBuffalo: Number(document.getElementById('cRateBuf')?.value || 65),
        rateOther: Number(document.getElementById('cRateOther')?.value || 55),
        morningQty: Number(document.getElementById('cMornQty')?.value || 0),
        eveningQty: Number(document.getElementById('cEveQty')?.value || 0),
        openingBal: Number(document.getElementById('cOpenBal')?.value || 0),
        status: document.getElementById('cStatus')?.value || 'Active',
        address: old?.address || '',
        deliveryType: document.getElementById('cDeliveryType')?.value || old?.deliveryType || 'Counter',
        routeOrder: Number(document.getElementById('cRouteOrder')?.value || old?.routeOrder || (state.customers.length + 1)),
        containerBal: Number(old?.containerBal || 0),
        creditLimit: Number(document.getElementById('cCreditLimit')?.value ?? old?.creditLimit ?? 0),
        billingCycle: document.getElementById('cBillingCycle')?.value || old?.billingCycle || 'monthly',
        groupName: (document.getElementById('cGroupName')?.value ?? old?.groupName ?? '').trim(),
        vacFrom,
        vacTo,
        scheduleType: document.getElementById('cSchedType')?.value || 'daily',
        scheduleDays: checkedDays.join(','),
        scheduleAnchor: document.getElementById('cSchedAnchor')?.value || old?.scheduleAnchor || toLocalYMD(),
        morningMilkType: document.getElementById('cMornMilkType')?.value || '',
        eveningMilkType: document.getElementById('cEveMilkType')?.value || '',
        payDay: document.getElementById('cPayDay')?.value ? Math.min(28, Math.max(1, Number(document.getElementById('cPayDay').value))) : '',
        futureRateDate: document.getElementById('cFutRateDate')?.value || '',
        futureRateCow: document.getElementById('cFutRateCow')?.value || '',
        futureRateBuf: document.getElementById('cFutRateBuf')?.value || '',
        futureRateOther: document.getElementById('cFutRateOth')?.value || '',
        createdAt: old?.createdAt || new Date().toISOString()
      };

      const i = state.customers.findIndex(x => String(x.id) === String(id));
      if (i >= 0) state.customers[i] = rec; else state.customers.push(rec);

      const ops = [{ action: 'saveCustomer', data: rec }];
      if (old) {
        if (!Array.isArray(state.auditLog)) state.auditLog = [];
        const aud = {
          id: uid('aud'), timestamp: new Date().toISOString(),
          actor: state.role === 'delivery' ? 'Delivery' : 'Owner',
          action: 'Edit', entityType: 'Customer', entityId: String(id),
          summary: `${rec.name} प्रोफाइल व शेड्यूल अपडेट`,
          oldVal: old.name, newVal: `${rec.name}${rec.futureRateDate ? ' | नया रेट ' + rec.futureRateDate : ''}`
        };
        state.auditLog.push(aud);
        ops.push({ action: 'saveAudit', data: aud });
      }
      pushToCloud({ action: 'batchSync', ops });
      closeModal('modal-customer');
      renderAll();
      showToast('✅ ग्राहक व शेड्यूल सेव हो गया!');
    };

    /* Wrap openEntryModal to apply Dual-Shift Milk Type & Effective Future Rate on NEW entries */
    const origOpenEntry = window.openEntryModal;
    window.openEntryModal = function (cid, entryId = null, presetDate = null) {
      origOpenEntry(cid, entryId, presetDate);
      if (!entryId) applyEntryShiftAndDateDefaults();
      bindEntryShiftDateListeners();
    };

    const origOnMilkChange = window.onEntryMilkTypeChange;
    window.onEntryMilkTypeChange = function () {
      const c = state.customers.find(x => String(x.id) === String(document.getElementById('eCustId')?.value));
      const ds = document.getElementById('eDate')?.value || state.viewDate;
      const mt = document.getElementById('eMilkType')?.value || 'Cow';
      if (c && document.getElementById('eCategory')?.value === 'Milk') {
        document.getElementById('eRate').value = getEffectiveRate(c, mt, ds);
        calcEntryTotal();
        return;
      }
      if (typeof origOnMilkChange === 'function') origOnMilkChange();
    };

    const origRenderAll = window.renderAll;
    window.renderAll = function () {
      origRenderAll();
      renderHomeScheduleArea();
      decorateCustomerRows();
      if (selectedCustomerId) renderDetailSchedInfo(selectedCustomerId);
      if (isViewActive('reminders')) renderRemindersView();
    };

    const origRenderHome = window.renderHome;
    window.renderHome = function () {
      origRenderHome();
      renderHomeScheduleArea();
      decorateCustomerRows();
    };

    const origRenderDetail = window.renderCustomerDetail;
    window.renderCustomerDetail = function (cid) {
      origRenderDetail(cid);
      renderDetailSchedInfo(cid);
    };

    const origSwitch = window.switchView;
    window.switchView = function (name) {
      origSwitch(name);
      if (name === 'reminders') renderRemindersView();
      if (name === 'customer' && selectedCustomerId) renderDetailSchedInfo(selectedCustomerId);
    };
  }

  function applyEntryShiftAndDateDefaults() {
    if (document.getElementById('eId')?.value) return;
    if (document.getElementById('eCategory')?.value !== 'Milk') return;
    const c = state.customers.find(x => String(x.id) === String(document.getElementById('eCustId')?.value));
    if (!c) return;
    const sh = document.getElementById('eShift')?.value || 'Morning';
    const ds = document.getElementById('eDate')?.value || state.viewDate;
    const mt = getEffectiveShiftMilkType(c, sh);
    document.getElementById('eMilkType').value = mt;
    if (c.type !== 'Buy' || !document.getElementById('eFat')?.value) {
      document.getElementById('eRate').value = getEffectiveRate(c, mt, ds);
    }
    const defQty = Number(sh === 'Evening' ? c.eveningQty : c.morningQty);
    if (defQty > 0) document.getElementById('eQty').value = defQty;
    calcEntryTotal();
  }

  function bindEntryShiftDateListeners() {
    const shEl = document.getElementById('eShift');
    const dtEl = document.getElementById('eDate');
    if (shEl && !shEl._mkBound) {
      shEl._mkBound = true;
      shEl.addEventListener('change', () => {
        if (!document.getElementById('eId')?.value) applyEntryShiftAndDateDefaults();
      });
    }
    if (dtEl && !dtEl._mkBound) {
      dtEl._mkBound = true;
      dtEl.addEventListener('change', () => {
        if (!document.getElementById('eId')?.value) applyEntryShiftAndDateDefaults();
      });
    }
  }

  /* =========================================================================
     HOME AREA: AUTO-FILL UNDO BANNER, PAY DAY ALERT, MISSED CATCH-UP CARD
     ========================================================================= */
  function injectHomeScheduleSlot() {
    const target = document.getElementById('mkStatusFilterBar') || document.getElementById('customerList');
    if (!target || document.getElementById('mkSchedHomeArea')) return;
    target.insertAdjacentHTML('beforebegin', `<div id="mkSchedHomeArea"></div>`);
  }

  function injectDrawerLink() {
    const drw = document.querySelector('.drawer');
    if (!drw || document.getElementById('drwRemindersBtn')) return;
    drw.insertAdjacentHTML('beforeend', `<button id="drwRemindersBtn" class="drawer-item owner-only" onclick="switchView('reminders');closeDrawer()">⏰ Daily Reminders व Auto-Fill</button>`);
  }

  function buildAutoFillBannerHTML() {
    const notice = parseAutoFillNotice();
    if (!notice) return '';
    const existingIds = new Set(state.entries.map(e => String(e.id)));
    const aliveCount = notice.entryIds.filter(id => existingIds.has(String(id))).length;
    if (aliveCount === 0) return '';
    const nameTxt = aliveCount === 1 && notice.names?.[0]
      ? `Auto-filled 1 entry for ${escapeHtml(notice.names[0])}`
      : `Auto-filled ${aliveCount} entries (${notice.shift === 'Evening' ? 'शाम' : 'सुबह'} • ${normDate(notice.date)})`;
    return `<div class="mk-af-banner">
      <span>⚡ ${nameTxt}</span>
      <div class="mk-af-acts">
        <button type="button" class="mk-af-undo" onclick="undoLastAutoFill()">↩ Undo</button>
        <button type="button" class="mk-af-close" onclick="dismissAutoFillNotice()">×</button>
      </div>
    </div>`;
  }

  window.undoLastAutoFill = function () {
    const notice = parseAutoFillNotice();
    if (!notice) return;
    const idSet = new Set(notice.entryIds.map(String));
    const hits = state.entries.filter(e => idSet.has(String(e.id)));
    if (!hits.length) { dismissAutoFillNotice(); return; }
    if (!confirm(`${hits.length} ऑटो-फिल एंट्री वापस हटाएं (Trash में भेजें)?`)) return;

    const ops = [];
    const expDate = addDaysL(toLocalYMD(), 30);
    if (!Array.isArray(state.trash)) state.trash = [];
    hits.forEach(item => {
      const c = state.customers.find(x => String(x.id) === String(item.customerId));
      const tr = {
        id: uid('tr'), entityType: 'Entry', originalId: String(item.id),
        label: `Auto-Undo: ${c?.name || ''} • ${normDate(item.date)} • ${item.qty}L`,
        payload: JSON.stringify(item), deletedAt: new Date().toISOString(),
        deletedBy: state.role === 'delivery' ? 'Delivery' : 'Owner', expiresAt: expDate
      };
      state.trash.unshift(tr);
      ops.push({ action: 'saveTrash', data: tr });
      ops.push({ action: 'deleteEntry', id: item.id });
    });
    state.entries = state.entries.filter(e => !idSet.has(String(e.id)));
    state.settings.lastAutoFillNotice = '';
    ops.push({ action: 'saveSettings', data: { lastAutoFillNotice: '' } });
    pushToCloud({ action: 'batchSync', ops });
    renderAll();
    showToast(`↩️ ${hits.length} ऑटो-फिल एंट्री वापस हटा दी गईं!`);
  };

  window.dismissAutoFillNotice = function () {
    state.settings.lastAutoFillNotice = '';
    pushToCloud({ action: 'saveSettings', data: { lastAutoFillNotice: '' } });
    renderHomeScheduleArea();
    if (isViewActive('reminders')) renderRemindersView();
  };

  function renderHomeScheduleArea() {
    injectHomeScheduleSlot();
    const area = document.getElementById('mkSchedHomeArea');
    if (!area) return;
    const ds = normDate(state.viewDate || toLocalYMD());
    const td = toLocalYMD();

    let html = buildAutoFillBannerHTML();

    /* Pay Day Reminder Banner (only for today's matching customers with due > 0) */
    const pdHits = getPayDayMatches(td);
    if (pdHits.length > 0) {
      html += `<div class="mk-payday-banner">
        <div>💳 <strong>आज पेमेंट दिन (${pdHits.length} ग्राहक):</strong> याद दिलाने के लिए नाम पर टैप करें</div>
        <div class="mk-pd-chips">
          ${pdHits.map(({ c, due }) => `<span class="mk-pd-chip" onclick="sendPaymentReminder('${escJs(c.id)}')">${escapeHtml(c.name)} (${fmtRs(due)}) 💬</span>`).join('')}
        </div>
      </div>`;
    }

    /* Compact Missed Entry Catch-Up Card */
    const missed = getMissedForShift(ds, catchShift);
    if (missed.length > 0) {
      const shHi = catchShift === 'Evening' ? 'शाम' : 'सुबह';
      const showRows = missed.slice(0, 4);
      html += `<div class="mk-miss-card">
        <div class="mk-miss-head">
          <div style="font-size:12px;font-weight:800;color:#92400e">⏳ ${shHi} छूटी एंट्री (${missed.length})</div>
          <div class="row-gap">
            <button type="button" class="mk-mini-pill-btn ${catchShift === 'Morning' ? 'warm' : 'cool'}" onclick="toggleCatchShift()">${shHi} ⇄</button>
            <button type="button" class="btn btn-green btn-sm" style="padding:4px 8px;font-size:11px" onclick="fillAllMissedNow('${ds}', '${catchShift}')">⚡ सबकी भरें</button>
          </div>
        </div>
        ${showRows.map(c => {
          const mt = getEffectiveShiftMilkType(c, catchShift);
          const defQty = Number(catchShift === 'Evening' ? c.eveningQty : c.morningQty) || 1;
          const cidJs = escJs(c.id);
          return `<div class="mk-miss-row">
            <div class="min-w0" style="flex:1;cursor:pointer" onclick="openCustomerDetail('${cidJs}')">
              <strong style="font-size:13px">${escapeHtml(c.name)}</strong>
              <span class="muted-xs"> • ${MILK_HI[mt] || mt} ₹${getEffectiveRate(c, mt, ds)}</span>
            </div>
            <div class="row-gap" style="align-items:center">
              <input type="number" step="0.25" class="mk-miss-qty" id="mq_${catchShift}_${c.id}" value="${defQty}" />
              <button type="button" class="mk-miss-ok" onclick="quickCatchEntry('${cidJs}', '${ds}', '${catchShift}', false)">✓</button>
              <button type="button" class="mk-miss-no" onclick="quickCatchEntry('${cidJs}', '${ds}', '${catchShift}', true)">×</button>
            </div>
          </div>`;
        }).join('')}
        ${missed.length > 4 ? `<div style="text-align:center;margin-top:6px"><button type="button" class="btn btn-outline btn-sm" style="font-size:11px;padding:4px 10px" onclick="switchView('reminders')">बाकी ${missed.length - 4} नाम देखें ›</button></div>` : ''}
      </div>`;
    }

    area.innerHTML = html;
  }

  window.toggleCatchShift = function () {
    catchShift = catchShift === 'Morning' ? 'Evening' : 'Morning';
    renderHomeScheduleArea();
    if (isViewActive('reminders')) renderRemindersView();
  };

  window.quickCatchEntry = function (cid, ds, shift, isAbsent) {
    const c = state.customers.find(x => String(x.id) === String(cid));
    if (!c) return;
    const inp = document.getElementById(`mq_${shift}_${cid}`) || document.getElementById(`rmq_${shift}_${cid}`);
    const qty = isAbsent ? 0 : Math.max(0, Number(inp?.value || 1));
    const mt = getEffectiveShiftMilkType(c, shift);
    const rate = getEffectiveRate(c, mt, ds);
    const en = {
      id: uid('en'), customerId: cid, date: normDate(ds), time: nowTimeStr(), shift,
      mode: 'Credit', category: 'Milk', milkType: mt, qty, rate,
      total: Number((qty * rate).toFixed(2)),
      remarks: isAbsent ? 'नागा (Catch-up)' : 'Catch-up Entry',
      isAuto: false, createdAt: new Date().toISOString()
    };
    state.entries.push(en);
    pushToCloud({ action: 'saveEntry', data: en });
    renderAll();
    showToast(isAbsent ? `❌ ${c.name}: नागा दर्ज` : `✅ ${c.name}: ${qty}L दर्ज`);
  };

  window.fillAllMissedNow = function (ds, shift) {
    const missed = getMissedForShift(ds, shift);
    if (!missed.length) return showToast('कोई छूटी एंट्री नहीं है');
    const created = [];
    const tm = nowTimeStr();
    missed.forEach(c => {
      const fixedQty = Number(shift === 'Evening' ? c.eveningQty : c.morningQty);
      if (!fixedQty || fixedQty <= 0) return;
      const mt = getEffectiveShiftMilkType(c, shift);
      const rate = getEffectiveRate(c, mt, ds);
      const en = {
        id: uid('en'), customerId: c.id, date: normDate(ds), time: tm, shift,
        mode: 'Credit', category: 'Milk', milkType: mt, qty: fixedQty, rate,
        total: Number((fixedQty * rate).toFixed(2)),
        remarks: `Auto-Fill (${shift})`, isAuto: true, createdAt: new Date().toISOString()
      };
      state.entries.push(en);
      created.push(en);
    });
    if (!created.length) {
      return showToast('इन ग्राहकों की फिक्स मात्रा (L) 0 है — व्यक्तिगत ✓ बटन दबाएं');
    }
    const notice = {
      date: normDate(ds), shift, count: created.length,
      names: created.slice(0, 3).map(en => state.customers.find(x => String(x.id) === String(en.customerId))?.name || ''),
      entryIds: created.map(e => e.id), at: new Date().toISOString()
    };
    state.settings.lastAutoFillNotice = JSON.stringify(notice);
    pushToCloud({
      action: 'batchSync',
      ops: [
        { action: 'bulkEntries', data: created },
        { action: 'saveSettings', data: { lastAutoFillNotice: state.settings.lastAutoFillNotice } }
      ]
    });
    renderAll();
    showToast(`⚡ ${created.length} छूटी एंट्री भर गईं!`);
  };

  /* =========================================================================
     CUSTOMER ROW & DETAIL BADGES
     ========================================================================= */
  function decorateCustomerRows() {
    const ds = normDate(state.viewDate || toLocalYMD());
    document.querySelectorAll('#customerList .mk-cust-row').forEach(row => {
      const left = row.querySelector('.mk-cust-left');
      const m = (left?.getAttribute('onclick') || '').match(/openCustomerDetail\('([^']+)'\)/);
      if (!m) return;
      const c = state.customers.find(x => String(x.id) === String(m[1]));
      const nameEl = row.querySelector('.mk-cust-name');
      if (!c || !nameEl) return;

      nameEl.querySelectorAll('.mk-sched-pill').forEach(el => el.remove());
      if (isOnVacation(c, ds)) {
        nameEl.insertAdjacentHTML('beforeend', `<span class="mk-sched-pill vac">🏖️ छुट्टी</span>`);
      } else if (c.scheduleType === 'alt') {
        nameEl.insertAdjacentHTML('beforeend', `<span class="mk-sched-pill alt">1-छोड़</span>`);
      } else if (c.scheduleType === 'weekdays' && c.scheduleDays) {
        nameEl.insertAdjacentHTML('beforeend', `<span class="mk-sched-pill wk">सप्ताह</span>`);
      }
      const frd = normDate(c.futureRateDate);
      if (frd && frd > ds) {
        nameEl.insertAdjacentHTML('beforeend', `<span class="mk-sched-pill fr">नया रेट</span>`);
      }
    });
  }

  function renderDetailSchedInfo(cid) {
    const strip = document.getElementById('detAddonStrip');
    const c = state.customers.find(x => String(x.id) === String(cid));
    if (!strip || !c) return;
    const old = document.getElementById('detSchedCard');
    if (old) old.remove();

    const parts = [];
    if (c.vacFrom || c.vacTo) {
      parts.push(`🏖️ छुट्टी रेंज: <b>${normDate(c.vacFrom) || 'अभी'} → ${normDate(c.vacTo) || 'अनिश्चित'}</b>`);
    }
    if (c.scheduleType === 'alt') parts.push(`📆 शेड्यूल: <b>1 दिन छोड़कर</b> (${normDate(c.scheduleAnchor || c.createdAt)} से)`);
    if (c.scheduleType === 'weekdays' && c.scheduleDays) {
      const names = String(c.scheduleDays).split(',').map(i => DAYS_SHORT[Number(i)] || '').filter(Boolean).join(', ');
      parts.push(`📆 शेड्यूल: <b>${names}</b>`);
    }
    if (c.morningMilkType || c.eveningMilkType) {
      parts.push(`🥛 ☀️ ${MILK_HI[getEffectiveShiftMilkType(c, 'Morning')]} • 🌙 ${MILK_HI[getEffectiveShiftMilkType(c, 'Evening')]}`);
    }
    if (c.payDay) parts.push(`💳 पेमेंट दिन: हर माह की <b>${c.payDay} तारीख़</b>`);
    if (c.futureRateDate) {
      parts.push(`📈 <b>${normDate(c.futureRateDate)}</b> से नया रेट: गाय ₹${c.futureRateCow || c.rateCow} • भैंस ₹${c.futureRateBuf || c.rateBuffalo}`);
    }
    if (!parts.length) return;
    strip.insertAdjacentHTML('beforeend', `<div id="detSchedCard" class="mk-cred-bar" style="font-size:11.5px;line-height:1.55">${parts.join('<br/>')}</div>`);
  }

  /* =========================================================================
     CUSTOMER MODAL EXTENSION (VACATION, SCHEDULE, DUAL-SHIFT, PAY DAY, FUTURE RATE)
     ========================================================================= */
  function enhanceCustomerModalSched() {
    const modal = document.querySelector('#modal-customer .modal-sheet');
    if (!modal || document.getElementById('cSchedDetails')) return;
    const saveBtn = modal.querySelector('button[onclick="saveCustomerForm()"]');
    if (!saveBtn) return;

    saveBtn.insertAdjacentHTML('beforebegin', `
      <details class="mk-sched-details" id="cSchedDetails">
        <summary><span>📅 छुट्टी रेंज, शेड्यूल, अलग दूध, Pay Day व नया रेट</span><span>▾</span></summary>
        <div style="margin-top:9px">
          <div class="grid-2">
            <div class="form-group"><label class="form-label">छुट्टी कब से</label><input class="form-input" type="date" id="cVacFrom" /></div>
            <div class="form-group"><label class="form-label">छुट्टी कब तक</label><input class="form-input" type="date" id="cVacTo" /></div>
          </div>

          <div class="grid-2">
            <div class="form-group">
              <label class="form-label">दूध लेने का शेड्यूल</label>
              <select class="form-select" id="cSchedType" onchange="toggleSchedTypeUI()">
                <option value="daily">रोज़ाना (Daily)</option>
                <option value="alt">1 दिन छोड़कर (Alternate)</option>
                <option value="weekdays">सप्ताह के चुने दिन</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">कस्टम पेमेंट दिन (1–28)</label>
              <input class="form-input" type="number" min="1" max="28" id="cPayDay" placeholder="जैसे: 5 या 10" />
            </div>
          </div>

          <div class="form-group" id="cSchedAnchorWrap" style="display:none">
            <label class="form-label">1 दिन छोड़कर की शुरुआत तारीख़</label>
            <input class="form-input" type="date" id="cSchedAnchor" />
          </div>

          <div class="form-group" id="cSchedDaysWrap" style="display:none">
            <label class="form-label">दिन चुनें:</label>
            <div class="mk-wk-grid">
              ${DAYS_SHORT.map((lbl, idx) => `<label class="mk-wk-chk"><input type="checkbox" value="${idx}" /><span>${lbl}</span></label>`).join('')}
            </div>
          </div>

          <div class="grid-2">
            <div class="form-group">
              <label class="form-label">☀️ सुबह दूध प्रकार</label>
              <select class="form-select" id="cMornMilkType">
                <option value="">डिफ़ॉल्ट के समान</option>
                <option value="Cow">गाय (Cow)</option>
                <option value="Buffalo">भैंस (Buffalo)</option>
                <option value="Other">अन्य (Other)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">🌙 शाम दूध प्रकार</label>
              <select class="form-select" id="cEveMilkType">
                <option value="">डिफ़ॉल्ट के समान</option>
                <option value="Cow">गाय (Cow)</option>
                <option value="Buffalo">भैंस (Buffalo)</option>
                <option value="Other">अन्य (Other)</option>
              </select>
            </div>
          </div>

          <div class="form-group" style="border-top:1px dashed #cbd5e1;padding-top:8px;margin-top:4px">
            <label class="form-label">📈 भविष्य में तय तारीख़ से नया रेट (Scheduled Rate)</label>
            <input class="form-input mb8" type="date" id="cFutRateDate" />
            <div class="grid-3">
              <input class="form-input" type="number" id="cFutRateCow" placeholder="गाय ₹" />
              <input class="form-input" type="number" id="cFutRateBuf" placeholder="भैंस ₹" />
              <input class="form-input" type="number" id="cFutRateOth" placeholder="अन्य ₹" />
            </div>
          </div>
        </div>
      </details>`);
  }

  window.toggleSchedTypeUI = function () {
    const t = document.getElementById('cSchedType')?.value || 'daily';
    const aw = document.getElementById('cSchedAnchorWrap');
    const dw = document.getElementById('cSchedDaysWrap');
    if (aw) aw.style.display = t === 'alt' ? 'block' : 'none';
    if (dw) dw.style.display = t === 'weekdays' ? 'block' : 'none';
  };

  /* =========================================================================
     DAILY REMINDERS VIEW + 2-MINUTE TEST + .ICS + SILENT AUTO-FILL SETTINGS
     ========================================================================= */
  function injectRemindersView() {
    const main = document.querySelector('main.mk-sheet');
    if (!main || document.getElementById('view-reminders')) return;
    main.insertAdjacentHTML('beforeend', `
      <section id="view-reminders" class="view owner-only">
        <div class="mk-summary-card between-row">
          <button class="btn btn-outline btn-sm" onclick="switchView('home')">← वापस</button>
          <strong style="font-size:15.5px">⏰ Daily Reminders</strong>
          <button class="btn btn-outline btn-sm" onclick="renderRemindersView()">↻</button>
        </div>

        <div id="remAfBannerBox"></div>

        <div class="mk-rem-hero">
          <div class="mk-rem-icon">⏰</div>
          <div style="font-size:18px;font-weight:800">कभी एंट्री न छूटे</div>
          <div class="muted-sm" style="margin-top:3px">सुबह-शाम रिमाइंडर, ऑटो-फिल और छूटे ग्राहकों का हिसाब एक जगह</div>
        </div>

        <label class="mk-rem-master" id="remMasterWrap">
          <span id="remMasterLbl">🔔 Reminders ON</span>
          <input type="checkbox" class="mk-toggle" id="remEnabledChk" onchange="updateRemMasterUI()" />
        </label>

        <div class="mk-rem-slot">
          <div class="row-flex">
            <div class="mk-slot-ic morn">☀️</div>
            <div>
              <div style="font-weight:800;font-size:14.5px">Morning Reminder</div>
              <input type="time" class="mk-slot-time" id="remMornTime" value="07:00" />
            </div>
          </div>
          <input type="checkbox" class="mk-toggle amber" id="remMornOn" />
        </div>

        <div class="mk-rem-slot">
          <div class="row-flex">
            <div class="mk-slot-ic eve">🌙</div>
            <div>
              <div style="font-weight:800;font-size:14.5px">Evening Reminder</div>
              <input type="time" class="mk-slot-time" id="remEveTime" value="19:30" />
            </div>
          </div>
          <input type="checkbox" class="mk-toggle indigo" id="remEveOn" />
        </div>

        <div class="mk-rem-tip" id="remTestStatus">💡 Tip: 2 मिनट बाद का समय टेस्ट करने के लिए नीचे बटन दबाएं!</div>
        <div class="grid-2 mb8">
          <button type="button" class="btn btn-primary btn-sm" onclick="startTwoMinuteTest()">🧪 2 मिनट टेस्ट</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="fireReminderAlert('Morning', true)">🔔 अभी टेस्ट अलर्ट</button>
        </div>

        <div class="card">
          <div class="sec-h c-blue">⚡ टाइम-बेस्ड Silent Auto-Fill</div>
          <label class="mk-rem-master" id="afMasterWrap" style="margin-bottom:9px;padding:10px 12px;font-size:13px">
            <span>Apps Script से ऑटो-फिल चालू करें</span>
            <input type="checkbox" class="mk-toggle amber" id="afEnabledChk" />
          </label>
          <div class="grid-2 mb8">
            <div class="form-group"><label class="form-label">सुबह Auto-Fill समय</label><input type="time" class="form-input" id="afMornTime" value="07:00" /></div>
            <div class="form-group"><label class="form-label">शाम Auto-Fill समय</label><input type="time" class="form-input" id="afEveTime" value="19:30" /></div>
          </div>
          <div class="grid-2 mb8">
            <button type="button" class="btn btn-outline btn-sm" onclick="runAutoEntry('Morning')">☀️ अभी सुबह Fill</button>
            <button type="button" class="btn btn-outline btn-sm" onclick="runAutoEntry('Evening')">🌙 अभी शाम Fill</button>
          </div>
          <div class="form-group"><label class="form-label">छूटी एंट्री / अलर्ट ईमेल (Optional)</label><input type="email" class="form-input" id="remEmailInp" placeholder="name@gmail.com" /></div>
          <div class="grid-2">
            <button type="button" class="btn btn-primary" onclick="saveReminderSettings()">💾 सेटिंग्स सेव करें</button>
            <button type="button" class="btn btn-green" onclick="downloadRemindersICS()">📅 फोन अलार्म (.ics)</button>
          </div>
          <div class="grid-2 mt10">
            <button type="button" class="btn btn-outline btn-sm" onclick="activateRemServerTrigger()">⏰ Auto Trigger चालू</button>
            <button type="button" class="btn btn-outline btn-sm" onclick="sendTestRemEmail()">📧 टेस्ट ईमेल</button>
          </div>
          <div class="muted-xs" style="margin-top:8px">Google Apps Script ट्रिगर आमतौर पर तय समय के 0–15 मिनट के भीतर चलता है। ऑफलाइन पक्के फोन अलार्म के लिए <b>.ics</b> फाइल Google Calendar में जोड़ लें।</div>
        </div>

        <div class="card">
          <div class="between-row mb8">
            <div class="sec-h" style="margin-bottom:0">⏳ किसकी एंट्री छूटी? (आज)</div>
            <button type="button" class="btn btn-green btn-sm" style="padding:4px 9px;font-size:11px" onclick="fillAllMissedNow(toLocalYMD(), catchShift)">⚡ सबकी भरें</button>
          </div>
          <div class="mk-seg-tabs two-col mb8">
            <button type="button" class="mk-seg-btn active" id="rmShM" onclick="catchShift='Morning';renderRemindersView()">☀️ सुबह</button>
            <button type="button" class="mk-seg-btn" id="rmShE" onclick="catchShift='Evening';renderRemindersView()">🌙 शाम</button>
          </div>
          <div id="remMissedBox"></div>
        </div>

        <div class="card">
          <div class="sec-h">💳 Pay Day रिमाइंडर (आज व अगले 7 दिन)</div>
          <div id="remPayDayBox"></div>
        </div>
      </section>`);
  }

  window.updateRemMasterUI = function () {
    const on = document.getElementById('remEnabledChk')?.checked;
    const wrap = document.getElementById('remMasterWrap');
    const lbl = document.getElementById('remMasterLbl');
    if (wrap) wrap.classList.toggle('off', !on);
    if (lbl) lbl.textContent = on ? '🔔 Reminders ON' : '🔕 Reminders OFF';
  };

  function renderRemindersView() {
    const s = state.settings || {};
    const afBox = document.getElementById('remAfBannerBox');
    if (afBox) afBox.innerHTML = buildAutoFillBannerHTML();

    const enChk = document.getElementById('remEnabledChk');
    if (enChk) enChk.checked = String(s.remEnabled) !== 'false';
    updateRemMasterUI();
    if (document.getElementById('remMornOn')) document.getElementById('remMornOn').checked = String(s.remMornOn) !== 'false';
    if (document.getElementById('remEveOn')) document.getElementById('remEveOn').checked = String(s.remEveOn) !== 'false';
    if (document.getElementById('remMornTime')) document.getElementById('remMornTime').value = String(s.remMornTime || '07:00').slice(0, 5);
    if (document.getElementById('remEveTime')) document.getElementById('remEveTime').value = String(s.remEveTime || '19:30').slice(0, 5);
    if (document.getElementById('afEnabledChk')) document.getElementById('afEnabledChk').checked = String(s.autoFillEnabled) === 'true';
    if (document.getElementById('afMornTime')) document.getElementById('afMornTime').value = String(s.autoFillMornTime || '07:00').slice(0, 5);
    if (document.getElementById('afEveTime')) document.getElementById('afEveTime').value = String(s.autoFillEveTime || '19:30').slice(0, 5);
    if (document.getElementById('remEmailInp')) document.getElementById('remEmailInp').value = s.waOwnerEmail || '';

    document.getElementById('rmShM')?.classList.toggle('active', catchShift === 'Morning');
    document.getElementById('rmShE')?.classList.toggle('active', catchShift === 'Evening');

    const td = toLocalYMD();
    const missed = getMissedForShift(td, catchShift);
    const mBox = document.getElementById('remMissedBox');
    if (mBox) {
      mBox.innerHTML = missed.length ? missed.map(c => {
        const mt = getEffectiveShiftMilkType(c, catchShift);
        const defQty = Number(catchShift === 'Evening' ? c.eveningQty : c.morningQty) || 1;
        const cidJs = escJs(c.id);
        return `<div class="mk-miss-row" style="margin-top:0">
          <div style="flex:1;min-width:0"><strong>${escapeHtml(c.name)}</strong><div class="muted-xs">${MILK_HI[mt] || mt} ₹${getEffectiveRate(c, mt, td)}/L</div></div>
          <div class="row-gap" style="align-items:center">
            <input type="number" step="0.25" class="mk-miss-qty" id="rmq_${catchShift}_${c.id}" value="${defQty}" />
            <button type="button" class="mk-miss-ok" onclick="quickCatchEntry('${cidJs}', '${td}', '${catchShift}', false)">✓</button>
            <button type="button" class="mk-miss-no" onclick="quickCatchEntry('${cidJs}', '${td}', '${catchShift}', true)">×</button>
          </div>
        </div>`;
      }).join('') : `<div style="text-align:center;padding:14px;color:var(--green);font-weight:700">🎉 आज ${catchShift === 'Evening' ? 'शाम' : 'सुबह'} की कोई एंट्री बाकी नहीं!</div>`;
    }

    const pdToday = getPayDayMatches(td);
    const pdNext = getUpcomingPayDays(td);
    const pBox = document.getElementById('remPayDayBox');
    if (pBox) {
      const rows = [
        ...pdToday.map(x => `<div class="mk-entry-row" style="padding:8px 2px"><div><strong>${escapeHtml(x.c.name)}</strong> <span class="mk-sched-pill fr">आज!</span><div class="muted-xs">हर माह की ${x.c.payDay} तारीख़</div></div><div class="row-gap" style="align-items:center"><strong class="c-red">${fmtRs(x.due)}</strong><button class="btn btn-green btn-sm" style="padding:4px 8px" onclick="sendPaymentReminder('${escJs(x.c.id)}')">💬</button></div></div>`),
        ...pdNext.map(x => `<div class="mk-entry-row" style="padding:8px 2px"><div><strong>${escapeHtml(x.c.name)}</strong><div class="muted-xs">${x.inDays} दिन में (${x.date})</div></div><strong class="c-blue">${fmtRs(x.due)}</strong></div>`)
      ];
      pBox.innerHTML = rows.length ? rows.join('') : `<div class="muted-xs center-box" style="padding:10px">ग्राहक Edit में <b>कस्टम पेमेंट दिन (1–28)</b> सेट करें।</div>`;
    }
  }

  window.saveReminderSettings = function () {
    const patch = {
      remEnabled: document.getElementById('remEnabledChk').checked ? 'true' : 'false',
      remMornOn: document.getElementById('remMornOn').checked ? 'true' : 'false',
      remEveOn: document.getElementById('remEveOn').checked ? 'true' : 'false',
      remMornTime: document.getElementById('remMornTime').value || '07:00',
      remEveTime: document.getElementById('remEveTime').value || '19:30',
      autoFillEnabled: document.getElementById('afEnabledChk').checked ? 'true' : 'false',
      autoFillMornTime: document.getElementById('afMornTime').value || '07:00',
      autoFillEveTime: document.getElementById('afEveTime').value || '19:30',
      waOwnerEmail: document.getElementById('remEmailInp').value.trim()
    };
    state.settings = { ...state.settings, ...patch };
    pushToCloud({ action: 'saveSettings', data: patch });
    showToast('✅ Reminder व Auto-Fill सेटिंग्स सेव हो गईं!');
  };

  window.activateRemServerTrigger = async function () {
    if (typeof window.activateWaServerTrigger === 'function') {
      await window.activateWaServerTrigger();
    } else {
      showToast('Apps Script में setupAutoWaTriggers को 1 बार Run करें');
    }
  };

  window.sendTestRemEmail = async function () {
    if (!state.apiUrl) return showToast('Apps Script URL कनेक्ट नहीं है');
    const em = document.getElementById('remEmailInp')?.value.trim();
    if (!em) return showToast('पहले ऊपर ईमेल लिखें और सेव करें');
    showToast('टेस्ट ईमेल भेजा जा रहा है...');
    try {
      const j = await (await fetch(state.apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'testRemEmail' }) })).json();
      showToast(j.ok ? '✅ ' + j.message : ('❌ ' + (j.error || 'विफल')));
    } catch (e) { showToast('नेटवर्क समस्या — दोबारा प्रयास करें'); }
  };

  /* Audio beep + Browser Notification + In-App Toast */
  function playGentleBeep() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = 'sine'; osc.frequency.value = 660;
      gain.gain.value = 0.08;
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start();
      setTimeout(() => { osc.frequency.value = 880; }, 140);
      setTimeout(() => { osc.stop(); ctx.close(); }, 340);
    } catch (e) {}
  }

  window.fireReminderAlert = function (shift, isTest) {
    const td = toLocalYMD();
    const missed = getMissedForShift(td, shift);
    const title = isTest ? '🧪 टेस्ट रिमाइंडर — संजय अमृत डेयरी' : `⏰ ${shift === 'Evening' ? 'शाम' : 'सुबह'} दूध एंट्री रिमाइंडर`;
    const body = missed.length
      ? `${missed.length} ग्राहकों की ${shift === 'Evening' ? 'शाम' : 'सुबह'} की एंट्री बाकी है।`
      : 'आज की सभी निर्धारित एंट्री दर्ज हो चुकी हैं!';
    playGentleBeep();
    showToast(`${title}: ${body}`);
    if ('Notification' in window && Notification.permission === 'granted') {
      if (navigator.serviceWorker && navigator.serviceWorker.ready) {
        navigator.serviceWorker.ready.then(reg => reg.showNotification(title, { body, icon: 'icon-192.png' })).catch(() => { try { new Notification(title, { body }); } catch {} });
      } else {
        try { new Notification(title, { body, icon: 'icon-192.png' }); } catch {}
      }
    }
  };

  window.startTwoMinuteTest = function () {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
    if (testTimeoutId) clearTimeout(testTimeoutId);
    if (testCountdownTimer) clearInterval(testCountdownTimer);
    testTargetMs = Date.now() + 120000;
    const targetDate = new Date(testTargetMs);
    const hhmm = `${String(targetDate.getHours()).padStart(2, '0')}:${String(targetDate.getMinutes()).padStart(2, '0')}`;
    const tip = document.getElementById('remTestStatus');
    const tick = () => {
      const left = Math.max(0, Math.ceil((testTargetMs - Date.now()) / 1000));
      if (tip) tip.textContent = left > 0 ? `⏳ टेस्ट अलर्ट ${hhmm} पर बजेगा (${left} सेकंड शेष)...` : '✅ टेस्ट अलर्ट बज गया!';
      if (left <= 0 && testCountdownTimer) { clearInterval(testCountdownTimer); testCountdownTimer = null; }
    };
    tick();
    testCountdownTimer = setInterval(tick, 1000);
    testTimeoutId = setTimeout(() => { window.fireReminderAlert(catchShift, true); }, 120000);
    showToast(`🧪 2 मिनट का टेस्ट सेट हो गया (${hhmm})`);
  };

  function startReminderPolling() {
    if (remPollTimer) clearInterval(remPollTimer);
    remPollTimer = setInterval(() => {
      const s = state.settings || {};
      if (String(s.remEnabled) === 'false') return;
      const td = toLocalYMD();
      const curM = getNowMins();
      let fired = {};
      try { fired = JSON.parse(localStorage.getItem(REM_FIRED_KEY) || '{}'); } catch {}
      const checkSlot = (shift, enabledKey, timeKey) => {
        if (String(s[enabledKey]) === 'false') return;
        const targetM = toMins(s[timeKey] || (shift === 'Evening' ? '19:30' : '07:00'));
        const fKey = `${td}_${shift}`;
        if (curM >= targetM && curM <= targetM + 2 && !fired[fKey]) {
          fired[fKey] = true;
          try { localStorage.setItem(REM_FIRED_KEY, JSON.stringify(fired)); } catch {}
          window.fireReminderAlert(shift, false);
        }
      };
      checkSlot('Morning', 'remMornOn', 'remMornTime');
      checkSlot('Evening', 'remEveOn', 'remEveTime');
    }, 30000);
  }

  /* 1-Tap RFC 5545 .ics Calendar Alarms for Offline OS Alerts */
  window.downloadRemindersICS = function () {
    const s = state.settings || {};
    const tdClean = toLocalYMD().replace(/-/g, '');
    const mkTime = (hhmm, def) => String(hhmm || def).slice(0, 5).replace(':', '') + '00';
    const mT = mkTime(s.remMornTime, '07:00');
    const eT = mkTime(s.remEveTime, '19:30');
    const events = [];
    if (String(s.remMornOn) !== 'false') {
      events.push([
        'BEGIN:VEVENT', `UID:sad-morn-${tdClean}@sanjayamrit`, `DTSTAMP:${tdClean}T000000Z`,
        `DTSTART;TZID=Asia/Kolkata:${tdClean}T${mT}`, 'RRULE:FREQ=DAILY',
        'SUMMARY:सुबह दूध एंट्री - संजय अमृत डेयरी',
        'DESCRIPTION:संजय अमृत डेयरी ऐप खोलकर सुबह की दूध एंट्री दर्ज करें।',
        'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT0M',
        'DESCRIPTION:सुबह दूध एंट्री का समय हो गया!', 'END:VALARM', 'END:VEVENT'
      ].join('\r\n'));
    }
    if (String(s.remEveOn) !== 'false') {
      events.push([
        'BEGIN:VEVENT', `UID:sad-eve-${tdClean}@sanjayamrit`, `DTSTAMP:${tdClean}T000000Z`,
        `DTSTART;TZID=Asia/Kolkata:${tdClean}T${eT}`, 'RRULE:FREQ=DAILY',
        'SUMMARY:शाम दूध एंट्री - संजय अमृत डेयरी',
        'DESCRIPTION:संजय अमृत डेयरी ऐप खोलकर शाम की दूध एंट्री दर्ज करें।',
        'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT0M',
        'DESCRIPTION:शाम दूध एंट्री का समय हो गया!', 'END:VALARM', 'END:VEVENT'
      ].join('\r\n'));
    }
    if (!events.length) return showToast('सुबह या शाम में से कम से कम एक रिमाइंडर ON करें');
    const ics = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Sanjay Amrit Dairy//Reminders//HI',
      'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VTIMEZONE', 'TZID:Asia/Kolkata',
      'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0530', 'TZOFFSETTO:+0530', 'TZNAME:IST', 'END:STANDARD',
      'END:VTIMEZONE', ...events, 'END:VCALENDAR'
    ].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    a.download = 'SanjayAmritDairy_Reminders.ics';
    a.click();
    showToast('📅 .ics फाइल डाउनलोड हुई — Google Calendar में खोलकर सेव करें!');
  };
})();
