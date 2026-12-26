/* संजय अमृत डेयरी — Data Doctor, Vet/Breeding Calendar & Annual Summary PDF (Part 4) */
(function () {
  const WALKIN_ID = 'WALKIN_COUNTER';
  const MONTHS_HI = ['जन', 'फर', 'मार्च', 'अप्रै', 'मई', 'जून', 'जुल', 'अग', 'सितं', 'अक्टू', 'नव', 'दिसं'];
  const MONTHS_FULL = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];
  const ITEM_HI = { Milk: 'दूध', Paneer: 'पनीर', Curd: 'दही', Ghee: 'घी', Khoya: 'खोया', Other: 'अन्य' };
  const VET_TYPES = {
    Heat: { lbl: 'हीट में आई', icon: '🔴', nextDays: 21, nextLbl: 'अगली अनुमानित हीट' },
    AI: { lbl: 'AI / गर्भाधान', icon: '💉', nextDays: 21, nextLbl: 'हीट रिपीट जांच' },
    PD: { lbl: 'गाभिन जांच (PD)', icon: '🩺', nextDays: 0, nextLbl: '' },
    Vaccine: { lbl: 'टीकाकरण', icon: '🛡️', nextDays: 180, nextLbl: 'अगला टीका' },
    Deworming: { lbl: 'डिवॉर्मिंग (कृमिनाशक)', icon: '💊', nextDays: 90, nextLbl: 'अगली डिवॉर्मिंग' },
    Doctor: { lbl: 'डॉक्टर / इलाज', icon: '👨‍⚕️', nextDays: 0, nextLbl: '' },
    Medicine: { lbl: 'दवाई / टॉनिक', icon: '🧴', nextDays: 0, nextLbl: '' },
    DryOff: { lbl: 'दूध सुखाया (Dry-off)', icon: '💤', nextDays: 0, nextLbl: '' },
    Calving: { lbl: 'ब्यांत (Calving)', icon: '🐮', nextDays: 0, nextLbl: '' }
  };

  let booted = false;
  let lastScan = null;
  let docFilter = 'all';
  let vetCattleFilter = 'all';
  let activeYearStr = String(new Date().getFullYear());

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
  function addDaysL(ds, n) {
    const p = normDate(ds).split('-').map(Number);
    if (p.length !== 3) return '';
    const d = new Date(p[0], p[1] - 1, p[2]);
    d.setDate(d.getDate() + Number(n || 0));
    return toLocalYMD(d);
  }
  function daysDiff(a, b) {
    const pa = normDate(a).split('-').map(Number);
    const pb = normDate(b).split('-').map(Number);
    if (pa.length !== 3 || pb.length !== 3) return 0;
    const da = new Date(pa[0], pa[1] - 1, pa[2]);
    const db = new Date(pb[0], pb[1] - 1, pb[2]);
    return Math.round((db - da) / 86400000);
  }
  function cleanPh10(p) {
    return String(p || '').replace(/\D/g, '').slice(-10);
  }
  function frozenCheck(dateOrYm) {
    return typeof window.isMonthFrozen === 'function' ? window.isMonthFrozen(dateOrYm) : false;
  }
  function ensureArrays() {
    ['customers', 'entries', 'payments', 'discounts', 'expenses', 'cattle', 'milking', 'vetLog', 'trash', 'auditLog'].forEach(k => {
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
  function getCustName(cid) {
    if (cid === WALKIN_ID) return 'फुटकर (Walk-in)';
    const c = state.customers.find(x => String(x.id) === String(cid));
    return c ? c.name : '(डिलीट हो चुका ग्राहक)';
  }
  function getCattleById(id) {
    return state.cattle.find(x => String(x.id) === String(id)) || null;
  }
  function fmtDateHiShort(ds) {
    const clean = normDate(ds);
    const p = clean.split('-').map(Number);
    if (p.length !== 3) return clean || '-';
    return `${p[2]} ${MONTHS_HI[p[1] - 1] || ''} ${p[0]}`;
  }

  /* =========================================================================
     STYLES
     ========================================================================= */
  function injectStyles() {
    if (document.getElementById('mkDocRepStyles')) return;
    const st = document.createElement('style');
    st.id = 'mkDocRepStyles';
    st.textContent = `
      /* ===== DATA DOCTOR ===== */
      .mk-doc-hero {
        display: flex; align-items: center; gap: 14px;
        background: #fff; border-radius: 18px; padding: 14px;
        margin-bottom: 10px; box-shadow: 0 3px 12px rgba(0,0,0,0.05);
        border: 1px solid #e2e8f0;
      }
      .mk-score-ring {
        width: 72px; height: 72px; border-radius: 50%; flex-shrink: 0;
        display: flex; flex-direction: column; align-items: center; justify-content: center;
        font-weight: 800; border: 6px solid #16a34a; background: #f0fdf4; color: #166534;
      }
      .mk-score-ring.warn { border-color: #f59e0b; background: #fffbeb; color: #92400e; }
      .mk-score-ring.bad { border-color: #dc2626; background: #fef2f2; color: #b91c1c; }
      .mk-score-ring strong { font-size: 22px; line-height: 1; }
      .mk-score-ring span { font-size: 9.5px; font-weight: 700; }
      .mk-doc-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-bottom: 10px; }
      .mk-dstat {
        background: #fff; border: 1px solid #e2e8f0; border-radius: 12px;
        padding: 8px 6px; text-align: center; cursor: pointer; font-size: 10.5px; font-weight: 700;
      }
      .mk-dstat strong { display: block; font-size: 17px; margin-bottom: 1px; }
      .mk-dstat.has { border-color: #fca5a5; background: #fef2f2; color: #991b1b; }
      .mk-dstat.ok { border-color: #bbf7d0; background: #f0fdf4; color: #166534; }
      .mk-doc-sec {
        padding: 9px 12px; background: #f8fafc; border-bottom: 1px solid #e2e8f0;
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        font-size: 12.5px; font-weight: 800;
      }
      .mk-doc-row {
        display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;
        padding: 11px 12px; border-bottom: 1px solid #e9eef5; background: #fff; font-size: 12.5px;
      }
      .mk-doc-row:last-child { border-bottom: none; }
      .mk-doc-acts { display: flex; gap: 4px; flex-shrink: 0; align-items: center; }

      /* ===== VET & BREEDING CALENDAR ===== */
      .mk-vet-alert {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        border-radius: 12px; padding: 9px 11px; margin-bottom: 7px; font-size: 12px; font-weight: 700;
        border: 1.5px solid #fcd34d; background: #fffbeb; color: #92400e;
      }
      .mk-vet-alert.urgent { background: #fef2f2; border-color: #fca5a5; color: #991b1b; }
      .mk-vet-alert.info { background: #eff6ff; border-color: #93c5fd; color: #1e3a8a; }
      .mk-vet-cost-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 7px; margin-bottom: 9px; }
      .mk-vet-ccard {
        background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px;
        padding: 9px 10px; font-size: 12px;
      }
      .mk-vet-row {
        display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;
        padding: 11px 12px; border-bottom: 1px solid #e9eef5; background: #fff; font-size: 12.5px;
      }
      .mk-vet-chip {
        display: inline-block; font-size: 10px; font-weight: 800; padding: 2px 7px;
        border-radius: 999px; background: #eef5ff; color: #1d4ed8; margin-right: 4px;
      }
      .mk-vet-chip.vac { background: #dcfce7; color: #166534; }
      .mk-vet-chip.heat { background: #fee2e2; color: #b91c1c; }
      .mk-vet-chip.ai { background: #ede9fe; color: #5b21b6; }
      .mk-vet-chip.med { background: #fef3c7; color: #92400e; }

      /* ===== YEARLY BUSINESS SUMMARY PDF (crisp white even in dark mode) ===== */
      .mk-yr-wrap { overflow-x: auto; padding: 4px 0; }
      .mk-yr-sheet {
        background: #fff !important; color: #0f172a !important;
        width: 100%; max-width: 720px; margin: 0 auto;
        border: 2px solid #cbd5e1; border-radius: 12px; padding: 16px 14px;
        font-family: 'Inter', 'Noto Sans Devanagari', sans-serif; font-size: 11px;
      }
      .mk-yr-head {
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
        border-bottom: 3px solid #1266e3; padding-bottom: 10px; margin-bottom: 11px;
      }
      .mk-yr-brand { display: flex; align-items: center; gap: 10px; }
      .mk-yr-logo { width: 52px; height: 52px; object-fit: contain; border-radius: 10px; border: 1px solid #e2e8f0; padding: 2px; background: #fff; }
      .mk-yr-biz { font-size: 19px; font-weight: 800; color: #0c3891; line-height: 1.15; }
      .mk-yr-tag { font-size: 10.5px; font-weight: 700; color: #b45309; }
      .mk-yr-meta { text-align: right; font-size: 10.5px; color: #475569; line-height: 1.4; }
      .mk-yr-kpis {
        display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; margin-bottom: 11px;
      }
      .mk-yr-kpi {
        background: #f8fafc !important; border: 1px solid #e2e8f0; border-radius: 9px;
        padding: 7px 9px;
      }
      .mk-yr-kpi span { display: block; font-size: 9.8px; color: #64748b !important; font-weight: 700; }
      .mk-yr-kpi strong { font-size: 14.5px; font-weight: 800; color: #0f172a; }
      .mk-yr-kpi strong.g { color: #15803d !important; }
      .mk-yr-kpi strong.r { color: #b91c1c !important; }
      .mk-yr-kpi strong.b { color: #1d4ed8 !important; }
      .mk-yr-h { font-size: 12px; font-weight: 800; color: #0c3891; margin: 10px 0 5px; }
      .mk-yr-tbl { width: 100%; border-collapse: collapse; font-size: 10px; margin-bottom: 9px; }
      .mk-yr-tbl th {
        background: #1266e3 !important; color: #fff !important;
        padding: 5px 4px; text-align: right; font-weight: 700; border: 1px solid #1266e3;
      }
      .mk-yr-tbl th:first-child, .mk-yr-tbl td:first-child { text-align: left; }
      .mk-yr-tbl td {
        padding: 4px; text-align: right; border: 1px solid #e2e8f0;
        color: #0f172a !important; background: #fff !important;
      }
      .mk-yr-tbl tr:nth-child(even) td { background: #f8fafc !important; }
      .mk-yr-tbl tfoot td {
        background: #eff6ff !important; font-weight: 800; border-top: 2px solid #1266e3;
      }
      .mk-yr-two { display: grid; grid-template-columns: 1.15fr 0.85fr; gap: 9px; margin-bottom: 10px; }
      .mk-yr-box {
        background: #f8fafc !important; border: 1px solid #e2e8f0; border-radius: 9px; padding: 8px 10px;
      }
      .mk-yr-line {
        display: flex; justify-content: space-between; font-size: 10.3px; padding: 2.5px 0;
        border-bottom: 1px dashed #cbd5e1; color: #1e293b !important;
      }
      .mk-yr-line:last-child { border-bottom: none; }
      .mk-yr-foot {
        display: flex; justify-content: space-between; align-items: flex-end; gap: 10px;
        border-top: 1.5px dashed #94a3b8; margin-top: 10px; padding-top: 8px;
        font-size: 9.5px; color: #475569 !important;
      }
      .mk-yr-sign { text-align: center; min-width: 120px; border-top: 1px solid #334155; padding-top: 3px; font-weight: 700; color: #0f172a !important; }
      .mk-yr-modal-sheet { max-width: 780px !important; }

      /* Dark Mode Adjustments */
      body.mk-dark .mk-doc-hero, body.mk-dark .mk-dstat,
      body.mk-dark .mk-doc-row, body.mk-dark .mk-vet-row,
      body.mk-dark .mk-vet-ccard {
        background: #1e293b !important; border-color: #334155 !important; color: #f1f5f9 !important;
      }
      body.mk-dark .mk-doc-sec { background: #0f172a !important; border-color: #334155 !important; color: #e2e8f0 !important; }
      body.mk-dark .mk-dstat.has { background: #3b1219 !important; border-color: #991b1b !important; color: #fecaca !important; }
      body.mk-dark .mk-dstat.ok { background: #052e16 !important; border-color: #166534 !important; color: #bbf7d0 !important; }
      body.mk-dark .mk-vet-alert { background: #3b2a0f !important; border-color: #92400e !important; color: #fde68a !important; }
      body.mk-dark .mk-vet-alert.urgent { background: #3b1219 !important; border-color: #991b1b !important; color: #fecaca !important; }
      body.mk-dark .mk-vet-alert.info { background: #172554 !important; border-color: #1e40af !important; color: #dbeafe !important; }

      @media print {
        body.printing-yearly * { visibility: hidden !important; }
        body.printing-yearly #yrPdfRenderArea, body.printing-yearly #yrPdfRenderArea * { visibility: visible !important; }
        body.printing-yearly #yrPdfRenderArea {
          position: fixed !important; left: 0 !important; top: 0 !important;
          width: 196mm !important; max-width: 196mm !important;
          border: none !important; margin: 0 !important; padding: 6mm !important;
          box-shadow: none !important;
        }
      }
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
    ensureArrays();
    injectStyles();
    injectDoctorView();
    enhanceCattleViewWithVet();
    injectYearlyPdfModal();
    injectVetFormModal();
    injectDrawerLinks();
    injectReportsYearlyBtn();
    hookCoreFunctions();

    setTimeout(() => {
      enhanceCattleViewWithVet();
      injectReportsYearlyBtn();
      if (isViewActive('doctor')) runDataDoctorScan();
      if (isViewActive('cattle')) enhanceCattleCardsWithVet();
    }, 320);
  });

  function hookCoreFunctions() {
    const origSwitch = window.switchView;
    window.switchView = function (name) {
      origSwitch(name);
      if (name === 'doctor') runDataDoctorScan();
      if (name === 'cattle') {
        enhanceCattleViewWithVet();
        enhanceCattleCardsWithVet();
      }
      if (name === 'reports') injectReportsYearlyBtn();
    };

    const origRenderAll = window.renderAll;
    window.renderAll = function () {
      ensureArrays();
      origRenderAll();
      if (isViewActive('doctor')) runDataDoctorScan();
      if (isViewActive('cattle')) {
        enhanceCattleCardsWithVet();
        if (document.getElementById('catTab-vet')?.style.display !== 'none') renderVetTab();
      }
    };

    /* Wrap restoreTrashItem to handle VetLog restoration */
    const origRestore = window.restoreTrashItem;
    window.restoreTrashItem = function (trashId) {
      const t = (state.trash || []).find(x => String(x.id) === String(trashId));
      if (!t || t.entityType !== 'VetLog') {
        if (typeof origRestore === 'function') origRestore(trashId);
        return;
      }
      let obj;
      try { obj = JSON.parse(t.payload); } catch { return showToast('डेटा पढ़ा नहीं जा सका'); }
      const idx = state.vetLog.findIndex(x => String(x.id) === String(obj.id));
      if (idx >= 0) state.vetLog[idx] = obj; else state.vetLog.push(obj);
      state.trash = state.trash.filter(x => String(x.id) !== String(trashId));
      const aud = makeAudit('Restore', 'VetLog', obj.id, `Trash से वापस: ${t.label}`, 'Trash में', 'Restore');
      pushToCloud({ action: 'batchSync', ops: [{ action: 'saveVetLog', data: obj }, { action: 'deleteTrash', id: trashId }, { action: 'saveAudit', data: aud }] });
      renderAll();
      showToast('↩️ Vet रिकॉर्ड वापस आ गया!');
    };

    /* Override setCattleTab to handle 3 tabs: list | milk | vet */
    const origSetCatTab = window.setCattleTab;
    window.setCattleTab = function (tab, btn) {
      if (btn && btn.parentElement) {
        btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      }
      const lEl = document.getElementById('catTab-list');
      const mEl = document.getElementById('catTab-milk');
      const vEl = document.getElementById('catTab-vet');
      if (lEl) lEl.style.display = tab === 'list' ? 'block' : 'none';
      if (mEl) mEl.style.display = tab === 'milk' ? 'block' : 'none';
      if (vEl) vEl.style.display = tab === 'vet' ? 'block' : 'none';
      if (tab === 'milk') {
        const md = document.getElementById('milkDate');
        if (md && !md.value) md.value = state.viewDate;
        if (typeof window.renderMilkingLog === 'function') window.renderMilkingLog();
      } else if (tab === 'vet') {
        renderVetTab();
      } else if (tab === 'list' && typeof origSetCatTab === 'function') {
        enhanceCattleCardsWithVet();
      }
    };
  }

  function injectDrawerLinks() {
    const drw = document.querySelector('.drawer');
    if (!drw || document.getElementById('drwDoctorBtn')) return;
    drw.insertAdjacentHTML('beforeend', `
      <button id="drwDoctorBtn" class="drawer-item owner-only" onclick="switchView('doctor');closeDrawer()">🩺 डेटा डॉक्टर (Health Check)</button>
      <button id="drwVetCalBtn" class="drawer-item owner-only" onclick="openVetTabDirect();closeDrawer()">🐄 पशुधन प्रजनन व Vet कैलेंडर</button>
      <button id="drwYearlyPdfBtn" class="drawer-item owner-only" onclick="openYearlyPdfModal();closeDrawer()">📄 सालाना बिज़नेस सारांश PDF</button>`);
  }

  function injectReportsYearlyBtn() {
    const pnl = document.getElementById('rep-pnl');
    if (!pnl || document.getElementById('repYearlyPdfBtn')) return;
    pnl.insertAdjacentHTML('afterbegin', `
      <div class="card between-row" id="repYearlyPdfBtn" style="padding:11px 13px">
        <div><strong style="font-size:13.5px">📄 सालाना बिज़नेस सारांश PDF</strong><div class="muted-xs">लोन व ऑडिट समीक्षा के लिए A4 रिपोर्ट</div></div>
        <button type="button" class="btn btn-primary btn-sm" onclick="openYearlyPdfModal()">खोलें</button>
      </div>`);
  }

  /* =========================================================================
     1. GLOBAL DATA DOCTOR (1-CLICK HEALTH CHECK)
     ========================================================================= */
  function injectDoctorView() {
    const main = document.querySelector('main.mk-sheet');
    if (!main || document.getElementById('view-doctor')) return;
    main.insertAdjacentHTML('beforeend', `
      <section id="view-doctor" class="view owner-only">
        <div class="mk-summary-card between-row">
          <button class="btn btn-outline btn-sm" onclick="switchView('home')">← वापस</button>
          <strong style="font-size:15.5px">🩺 डेटा डॉक्टर</strong>
          <button class="btn btn-primary btn-sm" onclick="runDataDoctorScan(true)">↻ स्कैन</button>
        </div>

        <div id="docHeroBox"></div>
        <div class="mk-doc-stats" id="docStatsBox"></div>
        <div class="mk-list-card" id="docIssuesBox"></div>
      </section>`);
  }

  function computeDoctorScan() {
    ensureArrays();
    const custIds = new Set(state.customers.map(c => String(c.id)));
    const trashCustIds = new Set(state.trash.filter(t => t.entityType === 'Customer').map(t => String(t.originalId)));

    /* 1. Invalid / missing phone numbers */
    const badPhones = state.customers.filter(c => cleanPh10(c.phone).length !== 10);

    /* 2. Exact duplicate entries across all customers & months (excluding Walk-in) */
    const dupGroupsMap = {};
    state.entries.forEach(e => {
      if (String(e.customerId) === WALKIN_ID) return;
      const ds = normDate(e.date);
      const key = `${e.customerId}|${ds}|${e.shift}|${e.category || 'Milk'}|${e.milkType || 'Cow'}|${Number(e.qty || 0).toFixed(2)}`;
      if (!dupGroupsMap[key]) dupGroupsMap[key] = [];
      dupGroupsMap[key].push(e);
    });
    const dupGroups = Object.values(dupGroupsMap).filter(arr => arr.length > 1);
    const dupExtraCount = dupGroups.reduce((s, arr) => s + (arr.length - 1), 0);

    /* 3. Zero-rate or zero-total non-absent entries */
    const zeroEntries = state.entries.filter(e => {
      const q = Number(e.qty || 0), r = Number(e.rate || 0), t = Number(e.total || 0);
      return q > 0 && (r <= 0 || t <= 0);
    });

    /* 4. Math mismatch (qty * rate != total) */
    const mathBad = state.entries.filter(e => {
      const expected = Number(e.qty || 0) * Number(e.rate || 0);
      return Number(e.qty || 0) > 0 && Number(e.rate || 0) > 0 && Math.abs(expected - Number(e.total || 0)) > 0.5;
    });

    /* 5. Orphan records (Entries, Payments, Discounts pointing to deleted customers) */
    const orphans = [];
    ['entries', 'payments', 'discounts'].forEach(arrKey => {
      const eType = arrKey === 'entries' ? 'Entry' : (arrKey === 'payments' ? 'Payment' : 'Discount');
      (state[arrKey] || []).forEach(rec => {
        const cid = String(rec.customerId || '');
        if (!cid || cid === WALKIN_ID) return;
        if (!custIds.has(cid)) {
          orphans.push({ entityType: eType, arrKey, rec, inTrash: trashCustIds.has(cid) });
        }
      });
    });

    /* 6. Legacy 1899-12-30 time strings */
    const badTimes = state.entries.filter(e => String(e.time || '').includes('1899'));

    const totalIssues = badPhones.length + dupExtraCount + zeroEntries.length + mathBad.length + orphans.length + badTimes.length;
    const penalty = Math.min(100,
      badPhones.length * 3 +
      dupExtraCount * 5 +
      zeroEntries.length * 4 +
      mathBad.length * 5 +
      orphans.length * 4 +
      badTimes.length * 1
    );
    const score = Math.max(0, 100 - penalty);

    return { badPhones, dupGroups, dupExtraCount, zeroEntries, mathBad, orphans, badTimes, totalIssues, score };
  }

  window.setDocFilter = function (f) {
    docFilter = f;
    renderDoctorReport();
  };

  window.runDataDoctorScan = function (toastOnDone) {
    lastScan = computeDoctorScan();
    renderDoctorReport();
    if (toastOnDone) {
      showToast(lastScan.totalIssues === 0 ? '✅ आपका डेटा बिल्कुल स्वस्थ है (100/100)!' : `🩺 स्कैन पूरा: ${lastScan.totalIssues} समस्याएँ मिलीं`);
    }
  };

  function renderDoctorReport() {
    if (!lastScan) lastScan = computeDoctorScan();
    const s = lastScan;
    const hero = document.getElementById('docHeroBox');
    const stats = document.getElementById('docStatsBox');
    const listBox = document.getElementById('docIssuesBox');
    if (!hero || !stats || !listBox) return;

    const ringCls = s.score >= 85 ? '' : (s.score >= 60 ? 'warn' : 'bad');
    hero.innerHTML = `<div class="mk-doc-hero">
      <div class="mk-score-ring ${ringCls}"><strong>${s.score}</strong><span>/ 100</span></div>
      <div style="flex:1;min-width:0">
        <div style="font-size:15.5px;font-weight:800">${s.totalIssues === 0 ? '🎉 डेटा बिल्कुल साफ-सुथरा है!' : `कुल ${s.totalIssues} जांच बिंदु मिले`}</div>
        <div class="muted-xs" style="margin-top:3px">कुल ${state.customers.length} ग्राहक • ${state.entries.length} एंट्री • ${state.payments.length} पेमेंट स्कैन किए गए</div>
        ${s.totalIssues > 0 ? `<div class="muted-xs" style="margin-top:3px;color:#b45309">बल्क सफाई से पहले Settings से JSON बैकअप लेना सुरक्षित रहेगा।</div>` : ''}
      </div>
    </div>`;

    stats.innerHTML = `
      <div class="mk-dstat ${s.badPhones.length ? 'has' : 'ok'}" onclick="setDocFilter('phones')"><strong>${s.badPhones.length}</strong>अधूरे नंबर</div>
      <div class="mk-dstat ${s.dupExtraCount ? 'has' : 'ok'}" onclick="setDocFilter('dups')"><strong>${s.dupExtraCount}</strong>डबल एंट्री</div>
      <div class="mk-dstat ${s.zeroEntries.length ? 'has' : 'ok'}" onclick="setDocFilter('zero')"><strong>${s.zeroEntries.length}</strong>₹0 रेट/बिल</div>
      <div class="mk-dstat ${s.mathBad.length ? 'has' : 'ok'}" onclick="setDocFilter('math')"><strong>${s.mathBad.length}</strong>गणना अंतर</div>
      <div class="mk-dstat ${s.orphans.length ? 'has' : 'ok'}" onclick="setDocFilter('orphans')"><strong>${s.orphans.length}</strong>अनाथ रिकॉर्ड</div>
      <div class="mk-dstat ${s.badTimes.length ? 'has' : 'ok'}" onclick="setDocFilter('times')"><strong>${s.badTimes.length}</strong>1899 टाइम</div>`;

    if (s.totalIssues === 0) {
      listBox.innerHTML = `<div style="text-align:center;padding:28px;color:var(--green);font-weight:700">✨ कोई गड़बड़ी नहीं मिली! आपका पूरा खाता स्वस्थ है।</div>`;
      return;
    }

    let html = '';
    const show = (k) => docFilter === 'all' || docFilter === k;

    if (docFilter !== 'all') {
      html += `<div class="mk-doc-sec"><span>फिल्टर सक्रिय</span><button type="button" class="btn btn-outline btn-sm" style="padding:3px 9px;font-size:11px" onclick="setDocFilter('all')">सभी दिखाएं</button></div>`;
    }

    if (show('dups') && s.dupGroups.length) {
      html += `<div class="mk-doc-sec"><span>⚠️ डबल एंट्री (${s.dupExtraCount} अतिरिक्त कॉपी)</span><button type="button" class="btn btn-soft-red btn-sm" style="padding:4px 8px;font-size:11px" onclick="docFixAllDups()">सब डबल हटाएं</button></div>`;
      html += s.dupGroups.slice(0, 25).map(grp => {
        const ex = grp[0];
        const ds = normDate(ex.date);
        const cname = getCustName(ex.customerId);
        const fz = frozenCheck(ds) ? ' 🔒' : '';
        return `<div class="mk-doc-row">
          <div><strong>${escapeHtml(cname)}</strong> (${grp.length}× कॉपी)${fz}<div class="muted-xs">${fmtDateHiShort(ds)} • ${ex.shift === 'Evening' ? 'शाम' : 'सुबह'} • ${ex.qty} (${ex.category || 'Milk'}) = ₹${ex.total}</div></div>
          <div class="mk-doc-acts">
            <button type="button" class="btn btn-outline btn-sm" style="padding:4px 7px;font-size:11px" onclick="docOpenCustMonth('${escJs(ex.customerId)}', '${ymOf(ds)}')">देखें</button>
            <button type="button" class="btn btn-soft-red btn-sm" style="padding:4px 7px;font-size:11px" onclick="docFixOneDupGroup('${escJs(ex.customerId)}','${ds}','${ex.shift}','${escJs(ex.category || 'Milk')}','${escJs(ex.milkType || 'Cow')}',${Number(ex.qty || 0).toFixed(2)})">साफ़</button>
          </div>
        </div>`;
      }).join('');
    }

    if (show('math') && s.mathBad.length) {
      html += `<div class="mk-doc-sec"><span>🧮 गणना अंतर (${s.mathBad.length})</span><button type="button" class="btn btn-primary btn-sm" style="padding:4px 8px;font-size:11px" onclick="docFixAllMath()">ऑटो-ठीक करें</button></div>`;
      html += s.mathBad.slice(0, 20).map(e => {
        const exp = (Number(e.qty) * Number(e.rate)).toFixed(2);
        return `<div class="mk-doc-row">
          <div><strong>${escapeHtml(getCustName(e.customerId))}</strong><div class="muted-xs">${fmtDateHiShort(e.date)} • ${e.qty} × ₹${e.rate} = <b>₹${exp}</b> (दर्ज: ₹${e.total})</div></div>
          <button type="button" class="btn btn-outline btn-sm" style="padding:4px 7px;font-size:11px" onclick="openEntryModal('${escJs(e.customerId)}','${escJs(e.id)}')">✏️</button>
        </div>`;
      }).join('');
    }

    if (show('zero') && s.zeroEntries.length) {
      html += `<div class="mk-doc-sec"><span>₹0 रेट / बिल वाली एंट्री (${s.zeroEntries.length})</span></div>`;
      html += s.zeroEntries.slice(0, 20).map(e => `<div class="mk-doc-row">
        <div><strong>${escapeHtml(getCustName(e.customerId))}</strong><div class="muted-xs">${fmtDateHiShort(e.date)} • ${e.qty} @ ₹${e.rate} = ₹${e.total}</div></div>
        <div class="mk-doc-acts">
          <button type="button" class="btn btn-outline btn-sm" style="padding:4px 7px;font-size:11px" onclick="openEntryModal('${escJs(e.customerId)}','${escJs(e.id)}')">✏️</button>
          <button type="button" class="btn btn-soft-red btn-sm" style="padding:4px 7px;font-size:11px" onclick="docDeleteEntry('${escJs(e.id)}')">🗑</button>
        </div>
      </div>`).join('');
    }

    if (show('orphans') && s.orphans.length) {
      const nonTrashCnt = s.orphans.filter(o => !o.inTrash).length;
      html += `<div class="mk-doc-sec"><span>👻 अनाथ रिकॉर्ड (${s.orphans.length})</span>${nonTrashCnt > 0 ? `<button type="button" class="btn btn-soft-red btn-sm" style="padding:4px 8px;font-size:11px" onclick="docTrashNonTrashOrphans()">हटाएं (${nonTrashCnt})</button>` : ''}</div>`;
      html += s.orphans.slice(0, 25).map(o => `<div class="mk-doc-row">
        <div><strong>${o.entityType}: ${fmtDateHiShort(o.rec.date)}</strong>${o.inTrash ? ' <span class="mk-sched-pill vac">ग्राहक Trash में</span>' : ''}<div class="muted-xs">ID: ${escapeHtml(o.rec.customerId)} • ₹${o.rec.total ?? o.rec.amount ?? 0}</div></div>
        <div class="mk-doc-acts">
          ${o.inTrash ? `<button type="button" class="btn btn-green btn-sm" style="padding:4px 7px;font-size:11px" onclick="switchView('trash')">Trash</button>` : `<button type="button" class="btn btn-soft-red btn-sm" style="padding:4px 7px;font-size:11px" onclick="docDeleteOrphan('${o.entityType}','${escJs(o.rec.id)}')">🗑</button>`}
        </div>
      </div>`).join('');
    }

    if (show('phones') && s.badPhones.length) {
      html += `<div class="mk-doc-sec"><span>📵 अधूरे / खाली मोबाइल नंबर (${s.badPhones.length})</span></div>`;
      html += s.badPhones.map(c => `<div class="mk-doc-row">
        <div><strong>${escapeHtml(c.name)}</strong><div class="muted-xs">मोबाइल: ${escapeHtml(c.phone || 'खाली')} (${c.type})</div></div>
        <button type="button" class="btn btn-primary btn-sm" style="padding:4px 8px;font-size:11px" onclick="openCustomerModal('${escJs(c.id)}')">✏️ जोड़ें</button>
      </div>`).join('');
    }

    if (show('times') && s.badTimes.length) {
      html += `<div class="mk-doc-sec"><span>🕒 पुरानी 1899 टाइम गड़बड़ी (${s.badTimes.length})</span><button type="button" class="btn btn-primary btn-sm" style="padding:4px 8px;font-size:11px" onclick="docFixBadTimes()">सब साफ़ करें</button></div>`;
    }

    listBox.innerHTML = html || `<div style="text-align:center;padding:24px;color:var(--green);font-weight:700">इस श्रेणी में कोई समस्या नहीं है 🎉</div>`;
  }

  window.docOpenCustMonth = function (cid, ym) {
    if (!state.customers.some(c => String(c.id) === String(cid))) return showToast('यह ग्राहक मौजूद नहीं है');
    state.viewMonth = ym;
    state.viewDate = ym + '-01';
    openCustomerDetail(cid);
  };

  function trashDuplicateExtras(groups) {
    const ops = [];
    const removeIds = new Set();
    let skippedFrozen = 0;
    groups.forEach(grp => {
      const sorted = [...grp].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
      for (let i = 1; i < sorted.length; i++) {
        const item = sorted[i];
        if (frozenCheck(item.date)) { skippedFrozen++; continue; }
        const tr = makeTrash('Entry', item, `डबल: ${getCustName(item.customerId)} • ${normDate(item.date)} • ${item.qty} (₹${item.total})`);
        state.trash.unshift(tr);
        removeIds.add(String(item.id));
        ops.push({ action: 'saveTrash', data: tr });
        ops.push({ action: 'deleteEntry', id: item.id });
      }
    });
    if (removeIds.size > 0) {
      state.entries = state.entries.filter(e => !removeIds.has(String(e.id)));
      ops.push({ action: 'saveAudit', data: makeAudit('DoctorFixDup', 'Entry', 'multi', `डेटा डॉक्टर: ${removeIds.size} डबल एंट्री साफ़`, `${removeIds.size}`, 'Trash में') });
      pushToCloud({ action: 'batchSync', ops });
      renderAll();
    }
    showToast(`✅ ${removeIds.size} डबल एंट्री Trash में गईं${skippedFrozen ? ` (${skippedFrozen} लॉक माह छोड़े)` : ''}`);
  }

  window.docFixOneDupGroup = function (cid, ds, shift, cat, mt, qtyStr) {
    if (frozenCheck(ds)) return showToast('🔒 यह महीना लॉक है — पहले अनलॉक करें');
    const grp = state.entries.filter(e =>
      String(e.customerId) === String(cid) && normDate(e.date) === ds &&
      e.shift === shift && (e.category || 'Milk') === cat &&
      (e.milkType || 'Cow') === mt && Number(e.qty || 0).toFixed(2) === qtyStr
    );
    if (grp.length < 2) return runDataDoctorScan(true);
    if (!confirm(`${getCustName(cid)} की ${grp.length - 1} अतिरिक्त डबल कॉपी Trash में भेजें? (1 एंट्री सुरक्षित रहेगी)`)) return;
    trashDuplicateExtras([grp]);
  };

  window.docFixAllDups = function () {
    const s = computeDoctorScan();
    if (!s.dupGroups.length) return showToast('कोई डबल एंट्री नहीं है');
    if (!confirm(`पूरे ऐप की ${s.dupExtraCount} अतिरिक्त डबल एंट्री Trash (30-दिन Undo) में भेजें?\n(लॉक महीने सुरक्षित रहेंगे)`)) return;
    trashDuplicateExtras(s.dupGroups);
  };

  window.docFixAllMath = function () {
    const s = computeDoctorScan();
    if (!s.mathBad.length) return showToast('कोई गणना अंतर नहीं है');
    if (!confirm(`${s.mathBad.length} एंट्रीज का टोटल (qty × rate) ऑटो-ठीक करें?`)) return;
    const fixed = [];
    let skipped = 0;
    s.mathBad.forEach(e => {
      if (frozenCheck(e.date)) { skipped++; return; }
      e.total = Number((Number(e.qty) * Number(e.rate)).toFixed(2));
      fixed.push(e);
    });
    if (fixed.length) {
      pushToCloud({
        action: 'batchSync',
        ops: [
          { action: 'bulkEntries', data: fixed },
          { action: 'saveAudit', data: makeAudit('DoctorFixMath', 'Entry', 'multi', `${fixed.length} एंट्री टोटल ठीक`, '', 'Auto-recalc') }
        ]
      });
      renderAll();
    }
    showToast(`✅ ${fixed.length} एंट्री ठीक हुईं${skipped ? ` (${skipped} लॉक छोड़ीं)` : ''}`);
  };

  window.docDeleteEntry = function (id) {
    const e = state.entries.find(x => String(x.id) === String(id));
    if (!e) return;
    if (frozenCheck(e.date)) return showToast('🔒 यह महीना लॉक है');
    if (typeof window.quickDeleteEntry === 'function') window.quickDeleteEntry(id);
  };

  window.docDeleteOrphan = function (entityType, id) {
    const arrKey = entityType === 'Entry' ? 'entries' : (entityType === 'Payment' ? 'payments' : 'discounts');
    const delAct = entityType === 'Entry' ? 'deleteEntry' : (entityType === 'Payment' ? 'deletePayment' : 'deleteDiscount');
    const rec = state[arrKey].find(x => String(x.id) === String(id));
    if (!rec) return;
    if (frozenCheck(rec.date)) return showToast('🔒 यह महीना लॉक है');
    if (!confirm(`इस अनाथ ${entityType} रिकॉर्ड को Trash में भेजें?`)) return;
    const tr = makeTrash(entityType, rec, `अनाथ ${entityType}: ${normDate(rec.date)} • ₹${rec.total ?? rec.amount ?? 0}`);
    state.trash.unshift(tr);
    state[arrKey] = state[arrKey].filter(x => String(x.id) !== String(id));
    pushToCloud({ action: 'batchSync', ops: [{ action: 'saveTrash', data: tr }, { action: delAct, id }] });
    renderAll();
    showToast('🗑️ अनाथ रिकॉर्ड Trash में गया');
  };

  window.docTrashNonTrashOrphans = function () {
    const s = computeDoctorScan();
    const targets = s.orphans.filter(o => !o.inTrash && !frozenCheck(o.rec.date));
    if (!targets.length) return showToast('हटाने लायक (खुले माह का) अनाथ रिकॉर्ड नहीं मिला');
    if (!confirm(`${targets.length} अनाथ रिकॉर्ड Trash (30-दिन Undo) में भेजें?`)) return;
    const ops = [];
    const rmByKey = { entries: new Set(), payments: new Set(), discounts: new Set() };
    targets.forEach(o => {
      const tr = makeTrash(o.entityType, o.rec, `अनाथ ${o.entityType}: ${normDate(o.rec.date)} • ₹${o.rec.total ?? o.rec.amount ?? 0}`);
      state.trash.unshift(tr);
      rmByKey[o.arrKey].add(String(o.rec.id));
      ops.push({ action: 'saveTrash', data: tr });
      ops.push({ action: o.entityType === 'Entry' ? 'deleteEntry' : (o.entityType === 'Payment' ? 'deletePayment' : 'deleteDiscount'), id: o.rec.id });
    });
    ['entries', 'payments', 'discounts'].forEach(k => {
      if (rmByKey[k].size) state[k] = state[k].filter(x => !rmByKey[k].has(String(x.id)));
    });
    ops.push({ action: 'saveAudit', data: makeAudit('DoctorCleanOrphans', 'Multi', 'all', `${targets.length} अनाथ रिकॉर्ड Trash में`, '', 'Cleaned') });
    pushToCloud({ action: 'batchSync', ops });
    renderAll();
    showToast(`✅ ${targets.length} अनाथ रिकॉर्ड साफ़ हो गए!`);
  };

  window.docFixBadTimes = function () {
    const s = computeDoctorScan();
    if (!s.badTimes.length) return;
    const fixed = [];
    s.badTimes.forEach(e => { e.time = ''; fixed.push(e); });
    pushToCloud({ action: 'bulkEntries', data: fixed });
    renderAll();
    showToast(`✅ ${fixed.length} टाइम वैल्यू साफ़ हो गईं!`);
  };

  /* =========================================================================
     2. CATTLE BREEDING & VET CALENDAR (INSIDE #view-cattle)
     ========================================================================= */
  window.openVetTabDirect = function () {
    switchView('cattle');
    setTimeout(() => {
      enhanceCattleViewWithVet();
      const btn = document.getElementById('catTabBtnVet');
      window.setCattleTab('vet', btn);
    }, 60);
  };

  function enhanceCattleViewWithVet() {
    const sec = document.getElementById('view-cattle');
    if (!sec) return;
    const tabs = sec.querySelector('.mk-seg-tabs');
    if (tabs && !document.getElementById('catTabBtnVet')) {
      tabs.classList.remove('two-col');
      tabs.insertAdjacentHTML('beforeend', `<button class="mk-seg-btn" id="catTabBtnVet" onclick="setCattleTab('vet', this)">🩺 Vet/प्रजनन</button>`);
    }
    if (!document.getElementById('catTab-vet')) {
      sec.insertAdjacentHTML('beforeend', `<div id="catTab-vet" style="display:none"></div>`);
    }
  }

  function getCattleAlerts(ct) {
    const td = toLocalYMD();
    const alerts = [];
    const logs = state.vetLog
      .filter(v => String(v.cattleId) === String(ct.id))
      .sort((a, b) => normDate(b.date).localeCompare(normDate(a.date)));

    /* Latest AI (from cattle record or VetLog) */
    const aiLog = logs.find(v => v.eventType === 'AI');
    const aiDate = (aiLog && normDate(aiLog.date) >= normDate(ct.aiDate)) ? normDate(aiLog.date) : normDate(ct.aiDate);
    const hasCalvedAfterAi = aiDate && logs.some(v => v.eventType === 'Calving' && normDate(v.date) > aiDate);
    const hasPdAfterAi = aiDate && logs.some(v => v.eventType === 'PD' && normDate(v.date) >= aiDate);

    /* Calving & Dry-off (~60 days before calving) */
    const dueDate = normDate(ct.dueDate) || (aiDate ? addDaysL(aiDate, ct.type === 'Buffalo' ? 310 : 283) : '');
    if (dueDate && !hasCalvedAfterAi) {
      const daysToCalv = daysDiff(td, dueDate);
      if (daysToCalv >= -7 && daysToCalv <= 45) {
        alerts.push({
          lvl: daysToCalv <= 10 ? 'urgent' : 'warn',
          icon: '🐮',
          text: daysToCalv >= 0 ? `ब्यांत लगभग ${daysToCalv} दिन में (${fmtDateHiShort(dueDate)})` : `ब्यांत अनुमानित तारीख़ बीत चुकी (${fmtDateHiShort(dueDate)})`
        });
      }
      if (ct.status !== 'Dry') {
        const dryOff = addDaysL(dueDate, -60);
        const daysToDry = daysDiff(td, dryOff);
        if (daysToDry <= 30 && daysToCalv > 10) {
          alerts.push({
            lvl: daysToDry <= 0 ? 'urgent' : 'info',
            icon: '💤',
            text: daysToDry <= 0
              ? `ड्राई-ऑफ (दूध सुखाने) का समय हो गया (${fmtDateHiShort(dryOff)})`
              : `ड्राई-ऑफ रिमाइंडर: ~${daysToDry} दिन में (${fmtDateHiShort(dryOff)})`
          });
        }
      }
    }

    /* ~21-day Heat Cycle / Repeat-Heat Check */
    if (aiDate && !hasCalvedAfterAi && !hasPdAfterAi && ct.status !== 'Pregnant') {
      const repeatCheck = addDaysL(aiDate, 21);
      const d = daysDiff(td, repeatCheck);
      if (d >= -3 && d <= 10) {
        alerts.push({ lvl: d <= 0 ? 'warn' : 'info', icon: '🔴', text: `हीट रिपीट जांच (~21 दिन): ${fmtDateHiShort(repeatCheck)}` });
      }
      const pdCheck = addDaysL(aiDate, 60);
      const pdDays = daysDiff(td, pdCheck);
      if (pdDays >= -5 && pdDays <= 14) {
        alerts.push({ lvl: 'info', icon: '🩺', text: `गाभिन जांच (PD) समय: ~${fmtDateHiShort(pdCheck)}` });
      }
    } else if (ct.status !== 'Pregnant') {
      const heatLog = logs.find(v => v.eventType === 'Heat');
      if (heatLog && (!aiDate || normDate(heatLog.date) > aiDate)) {
        const nextHeat = normDate(heatLog.nextDate) || addDaysL(heatLog.date, 21);
        const hd = daysDiff(td, nextHeat);
        if (hd >= -3 && hd <= 14) {
          alerts.push({ lvl: hd <= 2 ? 'warn' : 'info', icon: '🔴', text: `अगली अनुमानित हीट (~21 दिन): ${fmtDateHiShort(nextHeat)}` });
        }
      }
    }

    /* Upcoming Vaccine / Deworming / Vet nextDate */
    logs.forEach(v => {
      if (!v.nextDate || v.eventType === 'Heat' || v.eventType === 'AI') return;
      const d = daysDiff(td, v.nextDate);
      if (d >= -14 && d <= 30) {
        const meta = VET_TYPES[v.eventType] || { lbl: v.eventType, icon: '📌' };
        alerts.push({
          lvl: d <= 3 ? 'urgent' : 'warn',
          icon: meta.icon,
          text: `${meta.lbl} (${d < 0 ? Math.abs(d) + ' दिन बाकी/लेट' : (d === 0 ? 'आज!' : d + ' दिन में')}) — ${fmtDateHiShort(v.nextDate)}`
        });
      }
    });

    return alerts;
  }

  function getVetCostForCattle(ct, ymFilter) {
    const vl = state.vetLog.filter(v =>
      String(v.cattleId) === String(ct.id) &&
      (!ymFilter || ymOf(v.date) === ymFilter)
    );
    const vetSum = vl.reduce((s, v) => s + Number(v.cost || 0), 0);

    /* Match manual Medicine expenses mentioning this cattle name/tag (exclude [VETLOG: synced ones to avoid double count!) */
    const nm = String(ct.name || '').toLowerCase().trim();
    const tg = String(ct.tag || '').toLowerCase().trim();
    const expSum = state.expenses.filter(ex => {
      if (ymFilter && ymOf(ex.date) !== ymFilter) return false;
      const note = String(ex.note || '');
      if (note.includes('[VETLOG:')) return false;
      if (ex.category !== 'Medicine') return false;
      const hay = (String(ex.title || '') + ' ' + note).toLowerCase();
      return (nm.length >= 2 && hay.includes(nm)) || (tg.length >= 2 && hay.includes(tg));
    }).reduce((s, ex) => s + Number(ex.amount || 0), 0);

    return vetSum + expSum;
  }

  function enhanceCattleCardsWithVet() {
    document.querySelectorAll('#catTab-list .mk-cattle-card').forEach(card => {
      const ed = card.querySelector('button[onclick*="openCattleForm"]');
      if (!ed) return;
      const m = (ed.getAttribute('onclick') || '').match(/openCattleForm\('([^']+)'\)/);
      if (!m) return;
      const ct = getCattleById(m[1]);
      if (!ct) return;
      const old = card.querySelector('.v6-vet-mini');
      if (old) old.remove();
      const costM = getVetCostForCattle(ct, state.viewMonth);
      const alerts = getCattleAlerts(ct);
      const topAlert = alerts[0];
      card.insertAdjacentHTML('beforeend', `
        <div class="v6-vet-mini" style="margin-top:6px;display:flex;align-items:center;justify-content:space-between;gap:6px">
          <span class="muted-xs">${costM > 0 ? `💊 इस माह दवा/Vet: <b>${fmtRs(costM)}</b>` : (topAlert ? `${topAlert.icon} ${escapeHtml(topAlert.text)}` : '🩺 कोई बकाया अलर्ट नहीं')}</span>
          <button type="button" class="btn btn-outline btn-sm" style="padding:3px 9px;font-size:11px" onclick="openVetLogModal('${escJs(ct.id)}')">+ Vet</button>
        </div>`);
    });
  }

  function renderVetTab() {
    const box = document.getElementById('catTab-vet');
    if (!box) return;
    ensureArrays();

    const allAlerts = [];
    state.cattle.forEach(ct => {
      getCattleAlerts(ct).forEach(a => allAlerts.push({ ...a, cattle: ct }));
    });
    const order = { urgent: 0, warn: 1, info: 2 };
    allAlerts.sort((a, b) => (order[a.lvl] ?? 2) - (order[b.lvl] ?? 2));

    const totalCostAll = state.cattle.reduce((s, ct) => s + getVetCostForCattle(ct, ''), 0);
    const totalCostMonth = state.cattle.reduce((s, ct) => s + getVetCostForCattle(ct, state.viewMonth), 0);

    const filtLogs = state.vetLog
      .filter(v => vetCattleFilter === 'all' || String(v.cattleId) === String(vetCattleFilter))
      .sort((a, b) => normDate(b.date).localeCompare(normDate(a.date)));

    box.innerHTML = `
      <div class="card">
        <div class="between-row mb8">
          <div><strong style="font-size:14.5px">🩺 प्रजनन व डॉक्टर कैलेंडर</strong><div class="muted-xs">इस माह खर्च: <b>${fmtRs(totalCostMonth)}</b> • कुल: <b>${fmtRs(totalCostAll)}</b></div></div>
          <button type="button" class="btn btn-primary btn-sm" onclick="openVetLogModal('${vetCattleFilter !== 'all' ? escJs(vetCattleFilter) : ''}')">+ एंट्री</button>
        </div>
        ${allAlerts.length ? allAlerts.map(a => `<div class="mk-vet-alert ${a.lvl}">
          <span>${a.icon} <strong>${escapeHtml(a.cattle.name)}:</strong> ${escapeHtml(a.text)}</span>
          <button type="button" class="btn btn-outline btn-sm" style="padding:2px 7px;font-size:10.5px" onclick="openVetLogModal('${escJs(a.cattle.id)}')">दर्ज</button>
        </div>`).join('') : `<div class="muted-xs center-box" style="padding:8px">अभी अगले 30 दिन में कोई प्रजनन / टीकाकरण अलर्ट नहीं है (अनुमानित गणना)</div>`}
      </div>

      ${state.cattle.length ? `<div class="mk-vet-cost-grid">
        ${state.cattle.map(ct => {
          const mC = getVetCostForCattle(ct, state.viewMonth);
          const tC = getVetCostForCattle(ct, '');
          return `<div class="mk-vet-ccard">
            <strong>${ct.type === 'Buffalo' ? '🐃' : '🐄'} ${escapeHtml(ct.name)}</strong>
            <div class="muted-xs">इस माह: <b class="c-red">${fmtRs(mC)}</b></div>
            <div class="muted-xs">कुल दवा/Vet: <b>${fmtRs(tC)}</b></div>
          </div>`;
        }).join('')}
      </div>` : ''}

      <div class="card" style="padding:10px 12px;margin-bottom:8px">
        <div class="between-row">
          <span class="muted-xs" style="font-weight:700">पशु फिल्टर:</span>
          <select class="form-select" style="width:65%" onchange="setVetFilter(this.value)">
            <option value="all" ${vetCattleFilter === 'all' ? 'selected' : ''}>सभी पशु (${state.vetLog.length})</option>
            ${state.cattle.map(ct => `<option value="${escapeHtml(ct.id)}" ${String(vetCattleFilter) === String(ct.id) ? 'selected' : ''}>${escapeHtml(ct.name)}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="mk-list-card">
        ${filtLogs.length ? filtLogs.map(v => {
          const ct = getCattleById(v.cattleId);
          const meta = VET_TYPES[v.eventType] || { lbl: v.eventType, icon: '📌' };
          const chipCls = v.eventType === 'Vaccine' || v.eventType === 'Deworming' ? 'vac' : (v.eventType === 'Heat' ? 'heat' : (v.eventType === 'AI' ? 'ai' : 'med'));
          return `<div class="mk-vet-row">
            <div style="flex:1;min-width:0">
              <div><span class="mk-vet-chip ${chipCls}">${meta.icon} ${meta.lbl}</span><strong>${escapeHtml(ct?.name || 'पशु')}</strong></div>
              <div class="muted-xs" style="margin-top:3px">${fmtDateHiShort(v.date)}${v.nextDate ? ` • अगली: <b>${fmtDateHiShort(v.nextDate)}</b>` : ''}</div>
              ${v.doctor || v.notes ? `<div class="muted-xs">${escapeHtml([v.doctor, v.notes].filter(Boolean).join(' • '))}</div>` : ''}
            </div>
            <div style="text-align:right;flex-shrink:0">
              ${Number(v.cost) > 0 ? `<div class="c-red" style="font-weight:800">${fmtRs(v.cost)}</div>` : ''}
              <div class="row-gap" style="margin-top:4px">
                <button type="button" class="btn btn-outline btn-sm" style="padding:3px 7px;font-size:11px" onclick="openVetLogModal('${escJs(v.cattleId)}','${escJs(v.id)}')">✏️</button>
                <button type="button" class="btn btn-soft-red btn-sm" style="padding:3px 7px;font-size:11px" onclick="deleteVetLogItem('${escJs(v.id)}')">🗑</button>
              </div>
            </div>
          </div>`;
        }).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">अभी कोई प्रजनन / डॉक्टर रिकॉर्ड नहीं है</div>`}
      </div>`;
  }

  window.setVetFilter = function (val) {
    vetCattleFilter = val;
    renderVetTab();
  };

  function injectVetFormModal() {
    if (document.getElementById('modal-vetlog')) return;
    document.body.insertAdjacentHTML('beforeend', `
      <div class="modal-backdrop" id="modal-vetlog" onclick="if(event.target===this) closeModal('modal-vetlog')">
        <div class="modal-sheet">
          <div class="modal-header"><div class="modal-title" id="vlTitle">🩺 नया Vet / प्रजनन रिकॉर्ड</div><button class="close-btn" onclick="closeModal('modal-vetlog')">×</button></div>
          <input type="hidden" id="vlId" />
          <div class="grid-2">
            <div class="form-group"><label class="form-label">पशु चुनें *</label><select class="form-select" id="vlCattleId"></select></div>
            <div class="form-group">
              <label class="form-label">इवेंट प्रकार</label>
              <select class="form-select" id="vlType" onchange="onVetTypeChange()">
                ${Object.keys(VET_TYPES).map(k => `<option value="${k}">${VET_TYPES[k].icon} ${VET_TYPES[k].lbl}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="grid-2">
            <div class="form-group"><label class="form-label">तारीख *</label><input class="form-input" type="date" id="vlDate" onchange="onVetTypeChange()" /></div>
            <div class="form-group"><label class="form-label">अगली तारीख़ (<span id="vlNextLbl">अनुमानित</span>)</label><input class="form-input" type="date" id="vlNextDate" /></div>
          </div>
          <div class="grid-2">
            <div class="form-group"><label class="form-label">खर्च (₹)</label><input class="form-input" type="number" id="vlCost" placeholder="0" /></div>
            <div class="form-group"><label class="form-label">डॉक्टर / दवा नाम</label><input class="form-input" id="vlDoctor" placeholder="Optional" /></div>
          </div>
          <div class="form-group"><label class="form-label">नोट्स</label><input class="form-input" id="vlNotes" placeholder="जैसे: PD पॉजिटिव / खुराक" /></div>
          <label id="vlSyncExpWrap" style="display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;margin-bottom:10px;background:#f8fafc;padding:9px;border-radius:10px"><input type="checkbox" id="vlSyncExp" checked style="width:17px;height:17px" /> खर्च को डेयरी Expenses (Medicine) में भी ऑटो-जोड़ें</label>
          <button type="button" class="btn btn-primary full" onclick="saveVetLogForm()">💾 सेव करें</button>
        </div>
      </div>`);
  }

  window.openVetLogModal = function (presetCattleId, vetId) {
    if (!state.cattle.length) return showToast('पहले पशु सूची में गाय या भैंस जोड़ें');
    const v = vetId ? state.vetLog.find(x => String(x.id) === String(vetId)) : null;
    document.getElementById('vlTitle').textContent = v ? '🩺 Vet रिकॉर्ड एडिट करें' : '🩺 नया Vet / प्रजनन रिकॉर्ड';
    document.getElementById('vlId').value = v ? v.id : '';
    const sel = document.getElementById('vlCattleId');
    sel.innerHTML = state.cattle.map(ct => `<option value="${escapeHtml(ct.id)}">${ct.type === 'Buffalo' ? '🐃' : '🐄'} ${escapeHtml(ct.name)}</option>`).join('');
    sel.value = v ? v.cattleId : (presetCattleId || state.cattle[0].id);
    document.getElementById('vlType').value = v ? v.eventType : 'Vaccine';
    document.getElementById('vlDate').value = v ? normDate(v.date) : toLocalYMD();
    document.getElementById('vlCost').value = v && Number(v.cost) > 0 ? v.cost : '';
    document.getElementById('vlDoctor').value = v ? (v.doctor || '') : '';
    document.getElementById('vlNotes').value = v ? (v.notes || '') : '';
    if (v) {
      document.getElementById('vlNextDate').value = normDate(v.nextDate);
      document.getElementById('vlSyncExpWrap').style.display = 'none';
    } else {
      document.getElementById('vlSyncExpWrap').style.display = 'flex';
      document.getElementById('vlSyncExp').checked = true;
      window.onVetTypeChange();
    }
    openModal('modal-vetlog');
  };

  window.onVetTypeChange = function () {
    const t = document.getElementById('vlType')?.value || 'Vaccine';
    const ds = document.getElementById('vlDate')?.value || toLocalYMD();
    const meta = VET_TYPES[t] || { nextDays: 0, nextLbl: 'अगली तारीख़' };
    document.getElementById('vlNextLbl').textContent = meta.nextLbl || 'Optional';
    document.getElementById('vlNextDate').value = meta.nextDays > 0 ? addDaysL(ds, meta.nextDays) : '';
  };

  window.saveVetLogForm = function () {
    const id = document.getElementById('vlId').value || uid('vl');
    const cattleId = document.getElementById('vlCattleId').value;
    const eventType = document.getElementById('vlType').value;
    const date = document.getElementById('vlDate').value || toLocalYMD();
    const cost = Math.max(0, Number(document.getElementById('vlCost').value || 0));
    const ct = getCattleById(cattleId);

    const rec = {
      id, cattleId, date, eventType,
      nextDate: document.getElementById('vlNextDate').value || '',
      cost, doctor: document.getElementById('vlDoctor').value.trim(),
      notes: document.getElementById('vlNotes').value.trim(),
      createdAt: new Date().toISOString()
    };

    const idx = state.vetLog.findIndex(x => String(x.id) === String(id));
    const isNew = idx < 0;
    if (isNew) state.vetLog.push(rec); else state.vetLog[idx] = rec;

    const ops = [{ action: 'saveVetLog', data: rec }];

    /* Auto-update parent cattle milestones cleanly */
    if (ct) {
      let ctChanged = false;
      if (eventType === 'Vaccine') { ct.lastVaccine = date; ctChanged = true; }
      else if (eventType === 'AI') {
        ct.aiDate = date;
        ct.dueDate = addDaysL(date, ct.type === 'Buffalo' ? 310 : 283);
        ctChanged = true;
      } else if (eventType === 'PD' && /pos|पॉज़|गाभिन|हाँ|yes/i.test(rec.notes)) {
        ct.status = 'Pregnant'; ctChanged = true;
      } else if (eventType === 'DryOff') {
        ct.status = 'Dry'; ctChanged = true;
      } else if (eventType === 'Calving') {
        ct.status = 'Milking'; ct.aiDate = ''; ct.dueDate = ''; ctChanged = true;
      }
      if (ctChanged) ops.push({ action: 'saveCattle', data: ct });
    }

    /* Optional auto-sync with Dairy Expenses (tagged [VETLOG:id] to avoid double-counting) */
    const syncMarker = `[VETLOG:${id}]`;
    const existingExp = state.expenses.find(ex => String(ex.note || '').includes(syncMarker));
    if (isNew && cost > 0 && document.getElementById('vlSyncExp')?.checked) {
      const expRec = {
        id: uid('exp'), date, category: 'Medicine',
        title: `${VET_TYPES[eventType]?.lbl || eventType} - ${ct?.name || ''}`,
        amount: cost, mode: 'Cash',
        note: `${[rec.doctor, rec.notes].filter(Boolean).join(' ')} ${syncMarker}`.trim(),
        createdAt: new Date().toISOString()
      };
      state.expenses.push(expRec);
      ops.push({ action: 'saveExpense', data: expRec });
    } else if (!isNew && existingExp) {
      existingExp.date = date; existingExp.amount = cost;
      existingExp.title = `${VET_TYPES[eventType]?.lbl || eventType} - ${ct?.name || ''}`;
      ops.push({ action: 'saveExpense', data: existingExp });
    }

    pushToCloud({ action: 'batchSync', ops });
    closeModal('modal-vetlog');
    renderAll();
    renderVetTab();
    showToast('✅ Vet / प्रजनन रिकॉर्ड सेव हो गया!');
  };

  window.deleteVetLogItem = function (id) {
    const item = state.vetLog.find(x => String(x.id) === String(id));
    if (!item || !confirm('इस Vet रिकॉर्ड को Trash में भेजें?')) return;
    const ct = getCattleById(item.cattleId);
    const tr = makeTrash('VetLog', item, `Vet (${VET_TYPES[item.eventType]?.lbl || item.eventType}): ${ct?.name || ''} • ${normDate(item.date)}`);
    state.trash.unshift(tr);
    state.vetLog = state.vetLog.filter(x => String(x.id) !== String(id));
    const ops = [{ action: 'saveTrash', data: tr }, { action: 'deleteVetLog', id }];
    const linked = state.expenses.find(ex => String(ex.note || '').includes(`[VETLOG:${id}]`));
    if (linked) {
      state.expenses = state.expenses.filter(ex => String(ex.id) !== String(linked.id));
      ops.push({ action: 'deleteExpense', id: linked.id });
    }
    pushToCloud({ action: 'batchSync', ops });
    renderAll();
    renderVetTab();
    showToast('🗑️ Vet रिकॉर्ड Trash में गया');
  };

  /* =========================================================================
     3. ANNUAL BUSINESS SUMMARY PDF (LOAN / AUDIT REPORT)
     ========================================================================= */
  function injectYearlyPdfModal() {
    if (document.getElementById('modal-yearly-pdf')) return;
    document.body.insertAdjacentHTML('beforeend', `
      <div class="modal-backdrop" id="modal-yearly-pdf" onclick="if(event.target===this) closeModal('modal-yearly-pdf')">
        <div class="modal-sheet mk-yr-modal-sheet">
          <div class="modal-header">
            <div class="modal-title">📄 सालाना बिज़नेस सारांश PDF</div>
            <button class="close-btn" onclick="closeModal('modal-yearly-pdf')">×</button>
          </div>
          <div class="row-gap mb8" style="align-items:center">
            <label class="muted-xs" style="font-weight:800">वर्ष चुनें:</label>
            <select class="form-select" id="yrPdfSel" style="width:120px" onchange="renderYearlyReport(this.value)"></select>
            <span class="muted-xs" style="margin-left:auto">लोन / ऑडिट हेतु A4 रिपोर्ट</span>
          </div>
          <div class="mk-yr-wrap"><div id="yrPdfRenderArea" class="mk-yr-sheet"></div></div>
          <div class="grid-2 mt10">
            <button type="button" class="btn btn-primary" onclick="downloadYearlyPDF()">📄 PDF डाउनलोड (A4)</button>
            <button type="button" class="btn btn-green" onclick="downloadYearlyPNG()">🖼️ PNG डाउनलोड</button>
            <button type="button" class="btn btn-outline" onclick="printYearlyReport()">🖨️ सीधे प्रिंट करें</button>
            <button type="button" class="btn btn-soft-green" onclick="shareYearlySummaryWA()">💬 WhatsApp सारांश</button>
          </div>
        </div>
      </div>`);
  }

  window.openYearlyPdfModal = function () {
    ensureArrays();
    const years = new Set([String(new Date().getFullYear())]);
    state.entries.forEach(e => { const y = String(e.date || '').slice(0, 4); if (/^\d{4}$/.test(y)) years.add(y); });
    state.payments.forEach(p => { const y = String(p.date || '').slice(0, 4); if (/^\d{4}$/.test(y)) years.add(y); });
    state.expenses.forEach(x => { const y = String(x.date || '').slice(0, 4); if (/^\d{4}$/.test(y)) years.add(y); });
    const sorted = Array.from(years).sort().reverse();
    const sel = document.getElementById('yrPdfSel');
    sel.innerHTML = sorted.map(y => `<option value="${y}">${y}</option>`).join('');
    activeYearStr = sorted[0];
    sel.value = activeYearStr;
    renderYearlyReport(activeYearStr);
    openModal('modal-yearly-pdf');
  };

  function computeYearlySummary(year) {
    ensureArrays();
    const isBuy = (cid) => {
      if (String(cid) === WALKIN_ID) return false;
      const c = state.customers.find(x => String(x.id) === String(cid));
      return c?.type === 'Buy';
    };
    const monthly = [];
    for (let m = 1; m <= 12; m++) {
      monthly.push({ m, sellL: 0, sellRs: 0, buyL: 0, buyRs: 0, exp: 0, disc: 0, net: 0 });
    }
    const prodMap = {};
    const saleDays = new Set();
    let walkinRs = 0, cashRec = 0, upiRec = 0, bankRec = 0, ownMilkL = 0, vetCost = 0, supPurchRs = 0;

    state.entries.forEach(e => {
      const ds = normDate(e.date);
      if (!ds.startsWith(year)) return;
      const mIdx = Number(ds.slice(5, 7)) - 1;
      if (mIdx < 0 || mIdx > 11) return;
      const qty = Number(e.qty || 0), tot = Number(e.total || 0);
      if (isBuy(e.customerId)) {
        if ((e.category || 'Milk') === 'Milk') monthly[mIdx].buyL += qty;
        monthly[mIdx].buyRs += tot;
      } else {
        if ((e.category || 'Milk') === 'Milk') {
          monthly[mIdx].sellL += qty;
          if (qty > 0) saleDays.add(ds);
        }
        monthly[mIdx].sellRs += tot;
        if (String(e.customerId) === WALKIN_ID) walkinRs += tot;
        if (e.mode === 'Cash') cashRec += tot;
        const cat = e.category || 'Milk';
        if (!prodMap[cat]) prodMap[cat] = { cat, qty: 0, rs: 0, unit: cat === 'Milk' ? 'L' : 'Kg' };
        prodMap[cat].qty += qty;
        prodMap[cat].rs += tot;
      }
    });

    state.expenses.forEach(x => {
      const ds = normDate(x.date);
      if (!ds.startsWith(year)) return;
      const mIdx = Number(ds.slice(5, 7)) - 1;
      if (mIdx >= 0 && mIdx <= 11) monthly[mIdx].exp += Number(x.amount || 0);
    });
    state.discounts.forEach(d => {
      const ds = normDate(d.date || d.month);
      if (!ds.startsWith(year)) return;
      const mIdx = Number(ds.slice(5, 7)) - 1;
      if (mIdx >= 0 && mIdx <= 11) monthly[mIdx].disc += Number(d.amount || 0);
    });
    state.payments.forEach(p => {
      const ds = normDate(p.date);
      if (!ds.startsWith(year) || isBuy(p.customerId)) return;
      const amt = Number(p.amount || 0);
      if (p.mode === 'Cash') cashRec += amt;
      else if (p.mode === 'UPI') upiRec += amt;
      else bankRec += amt;
    });
    state.milking.forEach(mk => {
      if (normDate(mk.date).startsWith(year)) ownMilkL += Number(mk.qty || 0);
    });
    state.vetLog.forEach(v => {
      if (normDate(v.date).startsWith(year)) vetCost += Number(v.cost || 0);
    });
    state.supplierTx.forEach(t => {
      if (normDate(t.date).startsWith(year) && t.txType === 'purchase') supPurchRs += Number(t.amount || 0);
    });

    const tot = { sellL: 0, sellRs: 0, buyL: 0, buyRs: 0, exp: 0, disc: 0, net: 0 };
    monthly.forEach(row => {
      row.net = row.sellRs - row.buyRs - row.exp - row.disc;
      Object.keys(tot).forEach(k => { tot[k] += row[k]; });
    });

    const topProds = Object.values(prodMap).sort((a, b) => b.rs - a.rs).slice(0, 5);
    const activeSellCust = state.customers.filter(c => c.type === 'Sell' && c.status !== 'Paused' && c.status !== 'Inactive').length;
    const marketDue = state.customers.filter(c => c.type === 'Sell').reduce((s, c) => s + Math.max(0, getCustomerBalances(c.id, toLocalYMD().slice(0, 7)).netDue), 0);
    const avgDailyL = saleDays.size > 0 ? tot.sellL / saleDays.size : 0;
    const margin = tot.sellRs > 0 ? (tot.net / tot.sellRs) * 100 : 0;

    return { year, monthly, tot, topProds, saleDaysCount: saleDays.size, avgDailyL, margin, walkinRs, cashRec, upiRec, bankRec, ownMilkL, vetCost, supPurchRs, activeSellCust, marketDue };
  }

  window.renderYearlyReport = function (year) {
    activeYearStr = String(year || new Date().getFullYear());
    const box = document.getElementById('yrPdfRenderArea');
    if (!box) return;
    const r = computeYearlySummary(activeYearStr);
    const s = state.settings || {};

    box.innerHTML = `
      <div class="mk-yr-head">
        <div class="mk-yr-brand">
          <img src="${escapeHtml(s.logoUrl || 'logo.png')}" class="mk-yr-logo" onerror="this.src=FALLBACK_LOGO" />
          <div>
            <div class="mk-yr-biz">${escapeHtml(s.businessName || 'संजय अमृत डेयरी')}</div>
            <div class="mk-yr-tag">${escapeHtml(s.tagline || 'शुद्धता हमारी पहचान')}</div>
            <div style="font-size:10px;color:#475569">📞 +91 ${escapeHtml(s.phone || '')}${s.address ? ' • ' + escapeHtml(s.address) : ''}</div>
          </div>
        </div>
        <div class="mk-yr-meta">
          <div style="font-size:13px;font-weight:800;color:#0c3891">वार्षिक बिज़नेस सारांश</div>
          <div><strong>वर्ष: ${r.year}</strong></div>
          <div>तैयार दिनांक: ${fmtDateHiShort(toLocalYMD())}</div>
        </div>
      </div>

      <div class="mk-yr-kpis">
        <div class="mk-yr-kpi"><span>कुल बिक्री (Sell + Walk-in)</span><strong class="g">${fmtRs(r.tot.sellRs)}</strong></div>
        <div class="mk-yr-kpi"><span>कुल दूध खरीद (Buy)</span><strong class="b">${fmtRs(r.tot.buyRs)}</strong></div>
        <div class="mk-yr-kpi"><span>कुल डेयरी खर्च</span><strong class="r">${fmtRs(r.tot.exp)}</strong></div>
        <div class="mk-yr-kpi"><span>शुद्ध मुनाफ़ा (${r.margin.toFixed(1)}%)</span><strong class="${r.tot.net >= 0 ? 'g' : 'r'}">${fmtRs(r.tot.net)}</strong></div>
        <div class="mk-yr-kpi"><span>औसत दैनिक दूध (${r.saleDaysCount} दिन)</span><strong class="b">${r.avgDailyL.toFixed(1)} L/दिन</strong></div>
        <div class="mk-yr-kpi"><span>फुटकर बिक्री (Walk-in)</span><strong>${fmtRs(r.walkinRs)}</strong></div>
      </div>

      <div class="mk-yr-h">महीने-वार वित्तीय विवरण (Monthly Breakdown)</div>
      <table class="mk-yr-tbl">
        <thead>
          <tr><th>माह</th><th>बिक्री (L)</th><th>बिक्री (₹)</th><th>खरीद (₹)</th><th>खर्च (₹)</th><th>छूट (₹)</th><th>शुद्ध लाभ (₹)</th></tr>
        </thead>
        <tbody>
          ${r.monthly.map(row => `<tr>
            <td>${MONTHS_FULL[row.m - 1]}</td>
            <td>${row.sellL.toFixed(1)}</td>
            <td>${row.sellRs.toFixed(0)}</td>
            <td>${row.buyRs.toFixed(0)}</td>
            <td>${row.exp.toFixed(0)}</td>
            <td>${row.disc.toFixed(0)}</td>
            <td style="font-weight:700;color:${row.net >= 0 ? '#15803d' : '#b91c1c'}">${row.net.toFixed(0)}</td>
          </tr>`).join('')}
        </tbody>
        <tfoot>
          <tr>
            <td>कुल योग</td>
            <td>${r.tot.sellL.toFixed(1)}</td>
            <td>${r.tot.sellRs.toFixed(0)}</td>
            <td>${r.tot.buyRs.toFixed(0)}</td>
            <td>${r.tot.exp.toFixed(0)}</td>
            <td>${r.tot.disc.toFixed(0)}</td>
            <td style="color:${r.tot.net >= 0 ? '#15803d' : '#b91c1c'}">${r.tot.net.toFixed(0)}</td>
          </tr>
        </tfoot>
      </table>

      <div class="mk-yr-two">
        <div class="mk-yr-box">
          <div class="mk-yr-h" style="margin-top:0">टॉप-5 प्रोडक्ट्स (बिक्री के आधार पर)</div>
          ${r.topProds.length ? r.topProds.map((p, i) => {
            const share = r.tot.sellRs > 0 ? ((p.rs / r.tot.sellRs) * 100).toFixed(1) : '0.0';
            return `<div class="mk-yr-line"><span>#${i + 1} ${ITEM_HI[p.cat] || p.cat} (${p.qty.toFixed(1)} ${p.unit})</span><strong>${fmtRs(p.rs)} (${share}%)</strong></div>`;
          }).join('') : `<div class="mk-yr-line"><span>कोई बिक्री डेटा नहीं</span><span>-</span></div>`}
        </div>
        <div class="mk-yr-box">
          <div class="mk-yr-h" style="margin-top:0">कैशफ़्लो व अतिरिक्त सारांश</div>
          <div class="mk-yr-line"><span>नकद आवक (Cash)</span><strong>${fmtRs(r.cashRec)}</strong></div>
          <div class="mk-yr-line"><span>UPI आवक</span><strong>${fmtRs(r.upiRec)}</strong></div>
          <div class="mk-yr-line"><span>बैंक ट्रांसफर</span><strong>${fmtRs(r.bankRec)}</strong></div>
          <div class="mk-yr-line"><span>खुद पशुधन उत्पादन</span><strong>${r.ownMilkL.toFixed(1)} L</strong></div>
          <div class="mk-yr-line"><span>सक्रिय ग्राहक / Vet खर्च</span><strong>${r.activeSellCust} / ${fmtRs(r.vetCost)}</strong></div>
          <div class="mk-yr-line"><span>वर्तमान मार्केट बकाया</span><strong style="color:#b91c1c">${fmtRs(r.marketDue)}</strong></div>
          ${r.supPurchRs > 0 ? `<div class="mk-yr-line"><span>सप्लायर बोरी खरीद (अलग)</span><strong>${fmtRs(r.supPurchRs)}</strong></div>` : ''}
        </div>
      </div>

      <div class="mk-yr-foot">
        <div>नोट: यह रिपोर्ट ऐप में दर्ज दैनिक डेटा का आंतरिक सारांश है। औपचारिक लोन/टैक्स फाइलिंग से पहले कृपया बैंक/अकाउंटेंट से सत्यापित करा लें।</div>
        <div class="mk-yr-sign">संचालक हस्ताक्षर<br/><span style="font-weight:400">${escapeHtml(s.receiverName || s.businessName || '')}</span></div>
      </div>`;
  };

  window.downloadYearlyPDF = async function () {
    const el = document.getElementById('yrPdfRenderArea');
    if (!el || !window.html2canvas || !window.jspdf) return showToast('PDF लाइब्रेरी लोड नहीं हुई');
    showToast('A4 PDF तैयार हो रही है...');
    const canvas = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
    const imgData = canvas.toDataURL('image/png');
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
    const pageW = 210, pageH = 297, margin = 8;
    const maxW = pageW - margin * 2, maxH = pageH - margin * 2;
    let imgW = maxW, imgH = (canvas.height * imgW) / canvas.width;
    if (imgH > maxH) {
      imgH = maxH;
      imgW = (canvas.width * imgH) / canvas.height;
    }
    const x = (pageW - imgW) / 2;
    pdf.addImage(imgData, 'PNG', x, margin, imgW, imgH);
    pdf.save(`SanjayAmritDairy_Summary_${activeYearStr}.pdf`);
    showToast('📄 A4 PDF डाउनलोड हो गई!');
  };

  window.downloadYearlyPNG = async function () {
    const el = document.getElementById('yrPdfRenderArea');
    if (!el || !window.html2canvas) return;
    showToast('PNG तैयार हो रही है...');
    const canvas = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
    const a = document.createElement('a');
    a.download = `SanjayAmritDairy_Summary_${activeYearStr}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
    showToast('🖼️ PNG डाउनलोड हो गई!');
  };

  window.printYearlyReport = function () {
    document.body.classList.add('printing-yearly');
    window.print();
    setTimeout(() => document.body.classList.remove('printing-yearly'), 800);
  };

  window.shareYearlySummaryWA = function () {
    const r = computeYearlySummary(activeYearStr);
    const msg = `*${state.settings.businessName}*\n📄 *वार्षिक बिज़नेस सारांश (${r.year})*\n\n🥛 कुल दूध बिक्री: *${r.tot.sellL.toFixed(1)} L* (औसत ${r.avgDailyL.toFixed(1)} L/दिन)\n💰 कुल बिक्री: *${fmtRs(r.tot.sellRs)}* (फुटकर: ${fmtRs(r.walkinRs)})\n🛒 दूध खरीद: ${fmtRs(r.tot.buyRs)}\n💸 खर्च: ${fmtRs(r.tot.exp)} | छूट: ${fmtRs(r.tot.disc)}\n📈 शुद्ध मुनाफ़ा: *${fmtRs(r.tot.net)}* (${r.margin.toFixed(1)}%)\n\n💵 नकद: ${fmtRs(r.cashRec)} | 📱 UPI: ${fmtRs(r.upiRec)} | 🏦 Bank: ${fmtRs(r.bankRec)}\nवर्तमान मार्केट बकाया: *${fmtRs(r.marketDue)}*`;
    openWhatsApp(state.settings.phone, msg);
  };
})();
