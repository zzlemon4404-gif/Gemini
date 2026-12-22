'use strict';
/*
 * 拾数盘点 PRD v1.3 · 商品汇总单一数据源模块
 * 由 差异对账（reconciliation.html）、盘点记录（app.js）、完整六表导出（export.js）共用。
 * 严格遵循 D-004 与 2026-12-22 补充整改指令：
 *  - SKU（独立条码规格）、款数（款号去重）、件数（数量）严格区分
 *  - 未盘（scanning 阶段）与漏扫待核（reviewing 阶段）均不按 0 计入确认盈亏
 *  - 服务项未处理、部分已盘/待核、陌生商品均不计入确认盈亏
 *  - 缺价商品差异金额标「待定」并注明排除 SKU 数
 */
const ShishuSummary = (() => {
  const cash = n => n == null || !Number.isFinite(n) ? '—' : n.toLocaleString('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const signedQty = n => n === 0 ? '0' : (n > 0 ? '+' : '') + n;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const topCatOf = c => {
    if (typeof topCategory === 'function') return topCategory(c) || '未填品类';
    const s = String(c ?? '').trim();
    if (!s) return '未填品类';
    return s.split(/\s*[\/›＞>]\s*/)[0].trim() || '未填品类';
  };

  function normalizeItem(o, pendingHoldIds, coverageByCode) {
    const [kindRaw, name, catRaw, expRaw, actRaw, retRaw, costRaw, hint, mark, note] = o.r || [];
    const code = String(o.code ?? '');
    const style = String(o.style ?? '').trim();
    const cat = String(catRaw ?? '').trim() || '未填品类';
    const top = topCatOf(cat);
    const isService = top === '服务项';
    const expected = (expRaw === '' || expRaw == null) ? null : Number(expRaw);
    const actual = (actRaw === '' || actRaw == null) ? null : Number(actRaw);
    const retail = (retRaw === '' || retRaw == null || !Number.isFinite(Number(retRaw))) ? null : Number(retRaw);
    const cost = (costRaw === '' || costRaw == null || !Number.isFinite(Number(costRaw))) ? null : Number(costRaw);
    const isUnknown = expected == null || kindRaw === '陌生商品';
    const hasPendingHold = !!(o.id && pendingHoldIds && pendingHoldIds.has(o.id));
    const covPartial = !!(coverageByCode && coverageByCode.get(code) === 'partial');
    const isServicePending = isService && !isUnknown && actual == null;
    const isPartial = !isUnknown && !isService && (kindRaw === '差异待定' || hasPendingHold || (covPartial && actual != null));
    const isUncounted = !isUnknown && !isService && !isPartial && actual == null;
    const isConfirmed = !isUnknown && !isServicePending && !isPartial && !isUncounted && actual !== null;
    const diff = (isConfirmed && actual !== null && expected !== null) ? (actual - expected) : null;
    const isMissingRetail = !isUnknown && retail == null;
    const isMissingCost = !isUnknown && cost == null;
    const isMissingAnyPrice = isMissingRetail || isMissingCost;
    const retailDiff = (isConfirmed && diff !== null && retail !== null) ? Number((diff * retail).toFixed(2)) : null;
    const costDiff = (isConfirmed && diff !== null && cost !== null) ? Number((diff * cost).toFixed(2)) : null;
    const statusLabel = isUnknown ? '陌生商品'
      : isServicePending ? '未处理'
      : isPartial ? '差异待定'
      : isUncounted ? (kindRaw === '漏扫' ? '漏扫' : '未盘')
      : diff > 0 ? '盘盈'
      : diff < 0 ? '盘亏'
      : '相符';
    return {
      code, id: o.id || '', style, name: String(name || ''), category: cat, topCat: top,
      isService, isUnknown, isServicePending, isPartial, isUncounted, isConfirmed,
      expected, actual, retail, cost, diff, retailDiff, costDiff,
      isMissingRetail, isMissingCost, isMissingAnyPrice,
      statusLabel, hint: hint || '', mark: mark || '', note: note || '',
      markInvalidated: !!o.markInvalidated
    };
  }

  function createBucket(category) {
    return {
      category,
      isServiceBucket: category === '服务项',
      skuSet: new Set(),
      styleSet: new Set(),
      bookQty: 0,
      confirmedActualQty: 0,
      partialQty: 0,
      uncountedSkus: 0,
      servicePendingSkus: 0,
      unknownSkus: 0,
      unknownQty: 0,
      gainQty: 0,
      lossQty: 0,
      netDiffQty: 0,
      retailDiffSum: 0,
      costDiffSum: 0,
      missingRetailSkus: 0,
      missingCostSkus: 0,
      missingPriceAllSkus: 0,
      partialSkus: 0,
      confirmedSkus: 0,
      anomalySkus: 0
    };
  }

  function pushInto(b, n) {
    b.skuSet.add(n.code);
    b.styleSet.add(n.style || ('SKU:' + n.code));
    if (n.isMissingAnyPrice) b.missingPriceAllSkus++;
    if (n.isUnknown) {
      b.unknownSkus++;
      b.unknownQty += n.actual ?? 0;
      b.anomalySkus++;
      return;
    }
    if (n.expected != null) b.bookQty += n.expected;
    if (n.isServicePending) {
      b.servicePendingSkus++;
      if (n.actual != null) b.partialQty += n.actual;
      return;
    }
    if (n.isUncounted) {
      b.uncountedSkus++;
      b.anomalySkus++;
      return;
    }
    if (n.isPartial) {
      b.partialSkus++;
      b.partialQty += n.actual ?? 0;
      b.anomalySkus++;
      return;
    }
    if (n.isConfirmed) {
      b.confirmedSkus++;
      b.confirmedActualQty += n.actual ?? 0;
      if (n.diff > 0) { b.gainQty += n.diff; b.anomalySkus++; }
      else if (n.diff < 0) { b.lossQty += n.diff; b.anomalySkus++; }
      b.netDiffQty += n.diff;
      if (n.diff !== 0) {
        if (n.isMissingRetail) b.missingRetailSkus++;
        else b.retailDiffSum += n.retailDiff;
        if (n.isMissingCost) b.missingCostSkus++;
        else b.costDiffSum += n.costDiff;
      }
    }
  }

  function finalizeBucket(b) {
    return {
      category: b.category,
      isServiceBucket: b.isServiceBucket,
      skuCount: b.skuSet.size,
      styleCount: b.styleSet.size,
      bookQty: b.bookQty,
      confirmedActualQty: b.confirmedActualQty,
      partialQty: b.partialQty,
      uncountedSkus: b.uncountedSkus,
      servicePendingSkus: b.servicePendingSkus,
      unknownSkus: b.unknownSkus,
      unknownQty: b.unknownQty,
      gainQty: b.gainQty,
      lossQty: b.lossQty,
      netDiffQty: b.netDiffQty,
      retailDiffKnown: Number(b.retailDiffSum.toFixed(2)),
      costDiffKnown: Number(b.costDiffSum.toFixed(2)),
      retailDiffComplete: b.missingRetailSkus === 0 && b.uncountedSkus === 0 && b.partialSkus === 0 && b.servicePendingSkus === 0,
      costDiffComplete: b.missingCostSkus === 0 && b.uncountedSkus === 0 && b.partialSkus === 0 && b.servicePendingSkus === 0,
      missingRetailSkus: b.missingRetailSkus,
      missingCostSkus: b.missingCostSkus,
      missingPriceAllSkus: b.missingPriceAllSkus,
      partialSkus: b.partialSkus,
      confirmedSkus: b.confirmedSkus,
      anomalySkus: b.anomalySkus,
      hasPending: b.uncountedSkus > 0 || b.partialSkus > 0 || b.servicePendingSkus > 0 || b.unknownSkus > 0
    };
  }

  function compute(roundItems, opts = {}) {
    const items = Array.isArray(roundItems) ? roundItems : [];
    const pendingHoldIds = new Set(opts.pendingHoldIds || []);
    const coverageByCode = opts.coverageByCode || null;
    const categoryOrder = opts.categoryOrder || [];
    const specialFilter = opts.specialFilter || '';
    const query = String(opts.query || '').trim().toLowerCase();
    const category = opts.category || '';

    const normalizedAll = items.map(o => normalizeItem(o, pendingHoldIds, coverageByCode));
    const filtered = normalizedAll.filter(n => {
      if (category && n.topCat !== category) return false;
      if (query && ![n.name, n.style, n.code, n.category, n.note].some(v => String(v || '').toLowerCase().includes(query))) return false;
      if (specialFilter === 'diff') return n.isConfirmed && n.diff !== 0;
      if (specialFilter === 'uncounted') return n.isUncounted || n.isServicePending;
      if (specialFilter === 'partial') return n.isPartial;
      if (specialFilter === 'missingPrice') return n.isMissingAnyPrice;
      if (specialFilter === 'service') return n.isService;
      if (specialFilter === 'unknown') return n.isUnknown;
      return true;
    });

    const map = new Map();
    const totalBucket = createBucket('合计');
    const physicalTotalBucket = createBucket('实物合计');

    for (const n of filtered) {
      let b = map.get(n.topCat);
      if (!b) { b = createBucket(n.topCat); map.set(n.topCat, b); }
      pushInto(b, n);
      pushInto(totalBucket, n);
      if (!n.isService) pushInto(physicalTotalBucket, n);
    }

    const sortRank = c => {
      if (c === '服务项') return 1e8;
      if (c === '未填品类') return 1e9;
      const idx = categoryOrder.indexOf(c);
      return idx >= 0 ? idx : 1e6;
    };

    const byCategory = [...map.values()]
      .sort((a, b) => sortRank(a.category) - sortRank(b.category) || a.category.localeCompare(b.category, 'zh-CN'))
      .map(finalizeBucket);

    const sortBy = opts.sortBy || '';
    const sortDir = opts.sortDir === 'asc' ? 1 : -1;
    if (sortBy) {
      byCategory.sort((a, b) => {
        if (sortBy === 'category') return a.category.localeCompare(b.category, 'zh-CN') * sortDir;
        return ((a[sortBy] ?? 0) - (b[sortBy] ?? 0)) * sortDir;
      });
    }

    const allTotalBucket = createBucket('全范围合计');
    for (const n of normalizedAll) pushInto(allTotalBucket, n);

    const isFiltered = !!(category || query || specialFilter);
    return {
      isFiltered,
      scopeLabel: isFiltered ? '当前筛选结果' : '全范围',
      rows: filtered,
      allRows: normalizedAll,
      byCategory,
      totals: finalizeBucket(totalBucket),
      physicalTotals: finalizeBucket(physicalTotalBucket),
      allTotals: finalizeBucket(allTotalBucket)
    };
  }

  function amountCell(known, complete, missingCount, hasPending, isUnknownOnly) {
    if (isUnknownOnly) return '<span class="sum-pending">不计盈亏</span>';
    const cls = known < 0 ? 'loss neg' : known > 0 ? 'gain' : '';
    const prefix = known > 0 ? '+' : '';
    if (complete) return `<b class="${cls}">${prefix}${cash(known)}</b>`;
    const parts = [];
    if (missingCount > 0) parts.push(`缺价${missingCount}`);
    if (hasPending) parts.push('含待核');
    return `<b class="${cls}">${prefix}${cash(known)}</b><small class="sum-note">待定（${parts.join('·')}）</small>`;
  }

  function renderTags(b) {
    const tags = [];
    if (b.isServiceBucket) tags.push(`<span class="sum-tag service">服务项${b.servicePendingSkus ? ' 待' + b.servicePendingSkus : ''}</span>`);
    if (b.unknownSkus > 0) tags.push(`<span class="sum-tag unknown">陌生 ${b.unknownSkus}</span>`);
    if (b.partialSkus > 0) tags.push(`<span class="sum-tag warn">待核 ${b.partialSkus}</span>`);
    if (b.missingPriceAllSkus > 0) tags.push(`<span class="sum-tag warn">缺价 ${b.missingPriceAllSkus}</span>`);
    return tags.length ? tags.join(' ') : '<span class="muted">—</span>';
  }

  /* 精简版商品汇总（补充整改第 3 条）：顶部紧凑总数值 + 单一品类对比表 */
  function renderSummaryTableHtml(summary, opts = {}) {
    const clickable = !!opts.clickable;
    const sortBy = opts.sortBy || '';
    const sortDir = opts.sortDir || 'desc';
    const sortTh = (key, label, isNum = false) => {
      const active = sortBy === key;
      const arrow = active ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '';
      return `<th class="${isNum ? 'num ' : ''}sortable" data-sum-sort="${key}" aria-sort="${active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}"><button type="button" class="th-sort-btn">${label}${arrow}</button></th>`;
    };
    const t = summary.totals;
    const scopeNote = summary.isFiltered
      ? `当前筛选：${t.skuCount} SKU / ${t.styleCount} 款（全轮 ${summary.allTotals.skuCount} SKU）`
      : `全范围：${t.skuCount} SKU / ${t.styleCount} 款（含相符项）`;

    const kpiHtml = `
      <div class="sum-kpi-strip compact" role="region" aria-label="商品汇总总数值">
        <div class="sum-kpi"><small>账面件数</small><b>${t.bookQty.toLocaleString('zh-CN')}</b></div>
        <div class="sum-kpi"><small>已确认实盘</small><b>${t.confirmedActualQty.toLocaleString('zh-CN')}</b>${t.uncountedSkus ? `<span class="sum-sub warn-text">未盘 ${t.uncountedSkus} SKU</span>` : ''}</div>
        <div class="sum-kpi"><small>确认净差异</small><b class="${t.netDiffQty < 0 ? 'loss neg' : t.netDiffQty > 0 ? 'gain' : ''}">${signedQty(t.netDiffQty)}</b></div>
        <div class="sum-kpi"><small>盘盈 / 盘亏</small><b class="sum-inline-pair"><span class="gain">+${t.gainQty}</span> / <span class="loss neg">${t.lossQty}</span></b></div>
        <div class="sum-kpi"><small>零售差额</small>${amountCell(t.retailDiffKnown, t.retailDiffComplete, t.missingRetailSkus, t.hasPending, false)}</div>
        <div class="sum-kpi"><small>成本差额</small>${amountCell(t.costDiffKnown, t.costDiffComplete, t.missingCostSkus, t.hasPending, false)}</div>
      </div>`;

    const rowsHtml = summary.byCategory.map(b => {
      const onlyUnknown = b.skuCount === b.unknownSkus && b.unknownSkus > 0;
      const cls = b.isServiceBucket ? ' class="sum-row-service"' : '';
      const rowAttr = clickable ? ` data-sum-cat="${esc(b.category)}" title="点击查看「${esc(b.category)}」明细"` : '';
      const catCell = clickable
        ? `<button type="button" class="sum-cat-link" data-sum-cat="${esc(b.category)}">${esc(b.category)}</button>`
        : `<strong>${esc(b.category)}</strong>`;
      return `<tr${cls}${rowAttr}>
        <td>${catCell}</td>
        <td class="num">${b.skuCount}</td>
        <td class="num">${b.styleCount}</td>
        <td class="num">${b.bookQty}</td>
        <td class="num">${b.confirmedActualQty}${b.partialQty ? `<small class="sum-note">待核 ${b.partialQty}</small>` : ''}</td>
        <td class="num">${b.uncountedSkus ? `<b class="warn-text">${b.uncountedSkus}</b>` : '0'}${b.servicePendingSkus ? `<small class="sum-note">服务 ${b.servicePendingSkus}</small>` : ''}</td>
        <td class="num">${b.gainQty ? `<b class="gain">+${b.gainQty}</b>` : '0'}</td>
        <td class="num">${b.lossQty ? `<b class="loss neg">${b.lossQty}</b>` : '0'}</td>
        <td class="num">${onlyUnknown ? '<span class="muted">不计</span>' : `<b class="${b.netDiffQty < 0 ? 'loss neg' : b.netDiffQty > 0 ? 'gain' : ''}">${signedQty(b.netDiffQty)}</b>`}</td>
        <td class="num">${amountCell(b.retailDiffKnown, b.retailDiffComplete, b.missingRetailSkus, b.hasPending, onlyUnknown)}</td>
        <td class="num">${amountCell(b.costDiffKnown, b.costDiffComplete, b.missingCostSkus, b.hasPending, onlyUnknown)}</td>
        <td>${renderTags(b)}</td>
      </tr>`;
    }).join('');

    const totalRowHtml = `<tr class="sum-total-row">
      <td><strong>合计${summary.isFiltered ? '（筛选）' : ''}</strong></td>
      <td class="num"><strong>${t.skuCount}</strong></td>
      <td class="num"><strong>${t.styleCount}</strong></td>
      <td class="num"><strong>${t.bookQty}</strong></td>
      <td class="num"><strong>${t.confirmedActualQty}</strong></td>
      <td class="num"><strong>${t.uncountedSkus}</strong></td>
      <td class="num"><strong class="gain">${t.gainQty ? '+' + t.gainQty : '0'}</strong></td>
      <td class="num"><strong class="loss neg">${t.lossQty}</strong></td>
      <td class="num"><strong class="${t.netDiffQty < 0 ? 'loss neg' : t.netDiffQty > 0 ? 'gain' : ''}">${signedQty(t.netDiffQty)}</strong></td>
      <td class="num">${amountCell(t.retailDiffKnown, t.retailDiffComplete, t.missingRetailSkus, t.hasPending, false)}</td>
      <td class="num">${amountCell(t.costDiffKnown, t.costDiffComplete, t.missingCostSkus, t.hasPending, false)}</td>
      <td>${t.missingRetailSkus || t.missingCostSkus ? `<span class="sum-tag warn">缺价 ${t.missingRetailSkus}/${t.missingCostSkus}</span>` : (t.hasPending ? '<span class="sum-tag warn">含未盘/待核</span>' : '<span class="sum-tag ok">完整</span>')}</td>
    </tr>`;

    return `
      ${kpiHtml}
      <div class="table-wrap sum-table-wrap">
        <table class="sum-table">
          <thead>
            <tr>
              ${sortTh('category', '品类', false)}
              ${sortTh('skuCount', 'SKU', true)}
              ${sortTh('styleCount', '款数', true)}
              ${sortTh('bookQty', '账面', true)}
              ${sortTh('confirmedActualQty', '已确认实盘', true)}
              ${sortTh('uncountedSkus', '未盘 SKU', true)}
              ${sortTh('gainQty', '盘盈', true)}
              ${sortTh('lossQty', '盘亏', true)}
              ${sortTh('netDiffQty', '净差异', true)}
              ${sortTh('retailDiffKnown', '零售差额', true)}
              ${sortTh('costDiffKnown', '成本差额', true)}
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || '<tr><td colspan="12" class="empty">当前没有可汇总的商品</td></tr>'}
          </tbody>
          ${rowsHtml ? `<tfoot>${totalRowHtml}</tfoot>` : ''}
        </table>
      </div>
      <p class="sum-footnote">${esc(scopeNote)}　｜　未盘、待核、服务待处理与陌生商品不计入确认盈亏；缺价差异金额标「待定」。</p>`;
  }

  /* 明确标注的内置模拟示例数据（仅在全新空存储首次加载或用户点击「载入模拟示例」时使用） */
  function demoSeed() {
    const t0 = '2026-12-15 10:00:00';
    const t1 = '2026-12-15 16:40:00';
    const tNow = new Date().toLocaleString('sv-SE', {timeZone: 'Asia/Shanghai'});
    const demoCatalog = [
      {id:'RKT-AX-100', code:'6901001000011', style:'AYPT001', name:'雷霆100全碳素进攻羽毛球拍 4U 午夜蓝', category:'球拍/雷霆AXFORCE', expected:12, actual:12, retail:1299, cost:680, memberPrice:1169, locations:['racket'], ledgerNote:''},
      {id:'RKT-BX-800', code:'6901001000028', style:'AYPT002', name:'锋影800速度型羽毛球拍 3U 翡翠绿', category:'球拍/锋影BLADEX', expected:8, actual:8, retail:1099, cost:560, memberPrice:989, locations:['racket','bags'], ledgerNote:'双货位陈列'},
      {id:'RKT-HB-500', code:'6901001000035', style:'AYPT003', name:'战戟500控制型均衡羽毛球拍 4U 曜石黑', category:'球拍/战戟HALBERTEC', expected:10, actual:10, retail:899, cost:455, memberPrice:799, locations:['racket'], ledgerNote:''},
      {id:'SHO-AZ-42', code:'6901002000018', style:'AYAT011', name:'贴地飞行室内防滑羽毛球鞋 42码 白灰', category:'鞋/男鞋', expected:6, actual:6, retail:599, cost:310, memberPrice:539, locations:['shoes'], ledgerNote:''},
      {id:'SHO-AZ-43', code:'6901002000025', style:'AYAT011', name:'贴地飞行室内防滑羽毛球鞋 43码 白灰', category:'鞋/男鞋', expected:5, actual:5, retail:599, cost:310, memberPrice:539, locations:['shoes'], ledgerNote:''},
      {id:'SHO-WM-38', code:'6901002000032', style:'AYAT022', name:'轻羽减震训练羽毛球鞋女款 38码 米白', category:'鞋/女鞋', expected:7, actual:7, retail:469, cost:240, memberPrice:419, locations:['shoes'], ledgerNote:''},
      {id:'APP-TS-L', code:'6901003000015', style:'AAYT031', name:'大赛速干排汗短袖训练服 L码 深灰', category:'服装/男装', expected:15, actual:14, retail:229, cost:108, memberPrice:199, locations:['apparel'], ledgerNote:''},
      {id:'APP-TS-XL', code:'6901003000022', style:'AAYT031', name:'大赛速干排汗短袖训练服 XL码 深灰', category:'服装/男装', expected:12, actual:12, retail:229, cost:108, memberPrice:199, locations:['apparel'], ledgerNote:''},
      {id:'APP-SK-M', code:'6901003000039', style:'AAYT045', name:'高弹百褶速干羽毛球短裙女款 M码 黑色', category:'服装/女裙', expected:9, actual:9, retail:269, cost:125, memberPrice:239, locations:['apparel'], ledgerNote:''},
      {id:'ACC-BAG-09', code:'6901004000012', style:'ABJT051', name:'六支装独立鞋仓矩形羽毛球拍包 藏青', category:'配件/球包', expected:8, actual:8, retail:369, cost:185, memberPrice:329, locations:['bags'], ledgerNote:''},
      {id:'ACC-SHU-12', code:'6901004000029', style:'AYQT062', name:'比赛级精选鹅毛羽毛球 12只筒装 77速', category:'配件/羽毛球', expected:40, actual:40, retail:148, cost:98, memberPrice:138, locations:['racket'], ledgerNote:''},
      {id:'ACC-GRP-03', code:'6901004000036', style:'GP1000', name:'吸汗防滑平面羽毛球手胶 3只装 白色', category:'配件/手胶', expected:30, actual:31, retail:39, cost:14, memberPrice:35, locations:['racket'], ledgerNote:''},
      {id:'ACC-GRM-01', code:'000018', style:'GM018', name:'球拍通用单连钉护线管配件包（实物）', category:'配件/A护线管', expected:25, actual:25, retail:25, cost:8, memberPrice:22, locations:['racket'], ledgerNote:'简码护线管实物'},
      {id:'ACC-NEW-99', code:'6901004000098', style:'AC990', name:'限量联名吸汗运动毛巾礼盒（示例缺价）', category:'配件/毛巾', expected:6, actual:6, retail:null, cost:null, memberPrice:null, locations:['bags'], ledgerNote:'示例：缺失零售与进货价'},
      {id:'STR-65-200', code:'6901005000019', style:'AX65', name:'高弹耐打羽毛球拍线 0.65mm 白色 单条装', category:'羽毛球线/单线', expected:20, actual:20, retail:68, cost:29, memberPrice:60, locations:['racket'], ledgerNote:''},
      {id:'STR-66-BIG', code:'6901005000026', style:'AX66-BIG', name:'比赛级控制大盘羽毛球线 200米 黑色', category:'羽毛球线/大盘线', expected:3, actual:3, retail:880, cost:520, memberPrice:799, locations:['racket'], ledgerNote:''},
      {id:'SVC-STR-01', code:'000001', style:'SV001', name:'专业四结手工穿线服务（含调磅）', category:'服务项/A穿线', expected:10, actual:10, retail:40, cost:0, memberPrice:35, locations:['checkout'], ledgerNote:'服务项不纳入实物进度'},
      {id:'SVC-GRM-02', code:'000002', style:'SV002', name:'球拍手工换钉维修服务', category:'服务项/A护线管', expected:5, actual:5, retail:30, cost:0, memberPrice:25, locations:['checkout'], ledgerNote:'服务项人工确认'}
    ];

    const makeFrozen = cat => Object.fromEntries(cat.map(p => [p.code, {retail:p.retail, cost:p.cost}]));
    const makeExpected = cat => Object.fromEntries(cat.map(p => [p.code, p.expected]));

    const oldItems = demoCatalog.map((p, i) => {
      const a = p.actual;
      const kind = a > p.expected ? '盘盈' : a < p.expected ? '盘亏' : '相符';
      return {
        code: p.code, id: p.id, style: p.style, memberPrice: p.memberPrice, i, done: '', markInvalidated: false,
        r: [kind, p.name, p.category, p.expected, a, p.retail, p.cost, kind === '相符' ? '数量一致' : '模拟历史记录', '', p.ledgerNote]
      };
    });

    const oldArchive = {
      id: 'DEMO-ARC-20261215',
      roundKey: 'DEMO-ARC-20261215#R1',
      name: '12月15日年终初盘（模拟数据）',
      date: '2026-12-15',
      createdAt: t0,
      archivedAt: t1,
      source: '模拟示例账面表_20261215.xlsx',
      isDemo: true,
      rounds: [{
        id: 1,
        archiveId: 'DEMO-ARC-20261215',
        source: '模拟示例账面表_20261215.xlsx',
        phase: 'finished',
        start: t0,
        end: t1,
        endedAt: t1,
        syncedAt: t1,
        paused: false,
        pausedAt: '',
        voided: '',
        voidReason: '',
        archived: true,
        scans: 221,
        frozenSnapshot: true,
        frozenPrices: makeFrozen(demoCatalog),
        frozenExpected: makeExpected(demoCatalog),
        frozenCatalog: structuredClone(demoCatalog),
        frozenCategories: {},
        frozenNotes: {},
        frozenScanRows: [
          {time:'2026-12-15 10:12:04', qty:12, code:'6901001000011', name:'雷霆100全碳素进攻羽毛球拍 4U 午夜蓝', category:'球拍/雷霆AXFORCE', cumulative:12, book:12, unknown:false},
          {time:'2026-12-15 11:05:31', qty:14, code:'6901003000015', name:'大赛速干排汗短袖训练服 L码 深灰', category:'服装/男装', cumulative:14, book:15, unknown:false},
          {time:'2026-12-15 14:22:18', qty:31, code:'6901004000036', name:'吸汗防滑平面羽毛球手胶 3只装 白色', category:'配件/手胶', cumulative:31, book:30, unknown:false}
        ],
        items: oldItems,
        events: [
          {time:t0, text:'冻结账面 · 模拟示例账面表_20261215.xlsx'},
          {time:t1, text:'结束并归档本轮 · 更新已确认库存 18 SKU'}
        ],
        offset: 0
      }],
      scanRows: [],
      holds: [],
      catalog: structuredClone(demoCatalog),
      productCategories: {},
      productNotes: {}
    };

    const currentScanCounts = {
      'RKT-AX-100': 12,
      'RKT-BX-800': 7,
      'RKT-HB-500': 10,
      'SHO-AZ-42': 6,
      'SHO-AZ-43': 6,
      'SHO-WM-38': 7,
      'APP-TS-L': 15,
      'APP-TS-XL': 11,
      'APP-SK-M': 9,
      'ACC-BAG-09': 8,
      'ACC-SHU-12': 38,
      'ACC-GRP-03': 30,
      'ACC-GRM-01': 25,
      'ACC-NEW-99': 8
    };
    const counts = {
      'RKT-AX-100': {racket:12},
      'RKT-BX-800': {racket:5, bags:3},
      'RKT-HB-500': {racket:10},
      'SHO-AZ-42': {shoes:6},
      'SHO-AZ-43': {shoes:5},
      'SHO-WM-38': {shoes:7},
      'APP-TS-L': {apparel:14},
      'APP-TS-XL': {apparel:12},
      'APP-SK-M': {apparel:9},
      'ACC-BAG-09': {bags:8},
      'ACC-SHU-12': {racket:40},
      'ACC-GRP-03': {racket:31},
      'ACC-GRM-01': {racket:25},
      'ACC-NEW-99': {bags:6},
      'STR-65-200': {racket:20},
      'STR-66-BIG': {racket:3}
    };
    const confirmedStock = Object.fromEntries(demoCatalog.map(p => [p.code, p.actual]));
    const pending = [
      {code:'6909998887771', qty:2, name:'门店寄卖碳纤维拍柄盖（示例陌生商品）', category:'配件', retail:35, cost:null, note:'待店主核实来源'}
    ];
    const scanRows = [
      {time:'2026-12-22 09:42:10', qty:2, code:'6909998887771', name:'门店寄卖碳纤维拍柄盖（示例陌生商品）', category:'配件', cumulative:2, book:null, unknown:true},
      {time:'2026-12-22 09:38:05', qty:8, code:'6901004000098', name:'限量联名吸汗运动毛巾礼盒（示例缺价）', category:'配件/毛巾', cumulative:8, book:6, unknown:false},
      {time:'2026-12-22 09:31:22', qty:25, code:'000018', name:'球拍通用单连钉护线管配件包（实物）', category:'配件/A护线管', cumulative:25, book:25, unknown:false},
      {time:'2026-12-22 09:20:14', qty:7, code:'6901001000028', name:'锋影800速度型羽毛球拍 3U 翡翠绿', category:'球拍/锋影BLADEX', cumulative:7, book:8, unknown:false},
      {time:'2026-12-22 09:15:02', qty:12, code:'6901001000011', name:'雷霆100全碳素进攻羽毛球拍 4U 午夜蓝', category:'球拍/雷霆AXFORCE', cumulative:12, book:12, unknown:false}
    ];
    const currentRound = {
      id: 2,
      archiveId: 'DEMO-ARC-CURRENT',
      source: '模拟示例账面表_20261222.xlsx',
      phase: 'scanning',
      start: tNow,
      end: '',
      endedAt: '',
      syncedAt: '',
      paused: false,
      pausedAt: '',
      voided: '',
      voidReason: '',
      archived: false,
      scans: 189,
      scanCounts: currentScanCounts,
      serviceDone: {},
      frozenPrices: makeFrozen(demoCatalog),
      frozenExpected: makeExpected(demoCatalog),
      items: [],
      events: [
        {time: tNow, text: '载入模拟示例数据（扫码阶段 · 含缺价、未盘、服务项与陌生商品样例）'}
      ],
      offset: 0
    };

    return {
      schema: 2,
      empty: false,
      cleared: false,
      isDemo: true,
      ledger: {name:'模拟示例账面表_20261222.xlsx', time:tNow, values:Object.fromEntries(demoCatalog.map(p=>[p.id,p.expected]))},
      originalLedger: {name:'模拟示例账面表_20261222.xlsx', time:tNow, catalog:structuredClone(demoCatalog), values:Object.fromEntries(demoCatalog.map(p=>[p.id,p.expected]))},
      ledgerHistory: [],
      catalog: demoCatalog,
      counts,
      unassigned: {},
      confirmedStock,
      confirmedAt: t1,
      rounds: [currentRound],
      scanRows,
      pending,
      holds: [],
      logs: [],
      productNotes: {'RKT-BX-800':'球拍墙5把+球包架3把', 'ACC-NEW-99':'缺价样例，差异金额待定'},
      productCategories: {},
      customCategories: ['服务项','服装','配件','球拍','鞋','羽毛球线'],
      categoryRenames: {},
      deletedCategories: [],
      archives: [oldArchive],
      archive: {id:'DEMO-ARC-CURRENT', name:'12月复盘示例（模拟数据）', date:'2026-12-22', createdAt:tNow},
      lastSyncedArchive: null,
      revision: 0
    };
  }

  return {compute, renderSummaryTableHtml, demoSeed, cash, signedQty, normalizeItem};
})();
