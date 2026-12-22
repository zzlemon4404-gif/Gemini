'use strict';

/*
 * 拾数盘点 V2 · 统一商品汇总与差异口径计算模块（PRD v1.3 单一数据源）
 * 供「差异对账（差异明细 / 商品汇总）」「盘点记录（档案轮次详情）」「Excel 导出」共用。
 * 严格遵循 D-004 与 PRD v1.3：
 *  - SKU（独立条码规格）、款数（按款号去重）、件数（数量）严格区分，不得混称。
 *  - 服务项、陌生商品、缺价、部分已盘、未盘均独立标识，未核实不计确认盈亏。
 *  - 未盘不按 0 计算差异；缺价金额显示「待定」并标明排除 SKU 数。
 */
const ShishuSummary = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const cash = n => n == null || !Number.isFinite(n) ? '—' : n.toLocaleString('zh-CN', {minimumFractionDigits:2, maximumFractionDigits:2});
  const signedQty = n => n > 0 ? '+' + n : String(n);
  const signedMoney = n => n == null || !Number.isFinite(n) ? '待定' : (n > 0 ? '+' : '') + cash(n);
  const topOf = cat => (typeof topCategory === 'function' ? topCategory(cat) : String(cat || '未填品类').split(/[\/＞>]/)[0].trim() || '未填品类');

  function normalizeItem(o, pendingHoldIds, coverageByCode) {
    const r = o.r || [];
    const kind = r[0] || '漏扫';
    const name = r[1] || '';
    const catRaw = r[2] || '未填品类';
    const topCat = topOf(catRaw);
    const expected = r[3] === '' || r[3] === undefined ? null : r[3];
    const actual = r[4] === '' || r[4] === undefined ? null : r[4];
    const retail = r[5] === '' || r[5] === undefined ? null : r[5];
    const cost = r[6] === '' || r[6] === undefined ? null : r[6];
    const hint = r[7] || '';
    const mark = r[8] || '';
    const note = r[9] || '';
    const style = String(o.style || '').trim();
    const isService = topCat === '服务项';
    const isUnknown = expected == null || kind === '陌生商品';
    const isPendingHold = !!(o.id && pendingHoldIds && pendingHoldIds.has(o.id));
    const isPartialCoverage = !!(coverageByCode && coverageByCode.get(o.code) === 'partial');
    const isUncounted = !isUnknown && !isService && actual == null;
    const isServicePending = isService && (actual == null || kind === '未处理');
    const isPartial = !isUnknown && actual != null && (isPendingHold || isPartialCoverage || kind === '差异待定');
    const isConfirmed = !isUnknown && !isServicePending && !isUncounted && !isPartial && actual != null && expected != null;

    let diff = null;
    let statusLabel = kind;
    if (isUnknown) {
      diff = null;
      statusLabel = '陌生商品';
    } else if (isServicePending) {
      diff = null;
      statusLabel = '未处理';
    } else if (isUncounted) {
      diff = null;
      statusLabel = expected === 0 ? '相符' : '漏扫';
    } else if (isPartial) {
      diff = null;
      statusLabel = '差异待定';
    } else if (isConfirmed) {
      diff = actual - expected;
      statusLabel = diff > 0 ? '盘盈' : diff < 0 ? '盘亏' : '相符';
    }

    const isMissingRetail = isConfirmed && diff !== 0 && (retail == null || !Number.isFinite(Number(retail)));
    const isMissingCost = isConfirmed && diff !== 0 && (cost == null || !Number.isFinite(Number(cost)));
    const isMissingAnyPrice = (retail == null || !Number.isFinite(Number(retail))) || (cost == null || !Number.isFinite(Number(cost)));
    const retailDiff = isConfirmed ? (isMissingRetail ? null : Number((diff * Number(retail ?? 0)).toFixed(2))) : null;
    const costDiff = isConfirmed ? (isMissingCost ? null : Number((diff * Number(cost ?? 0)).toFixed(2))) : null;

    return {
      raw: o,
      i: o.i,
      id: o.id || '',
      code: o.code || '',
      style,
      name,
      category: catRaw,
      topCat,
      expected,
      actual,
      retail: retail == null || !Number.isFinite(Number(retail)) ? null : Number(retail),
      cost: cost == null || !Number.isFinite(Number(cost)) ? null : Number(cost),
      memberPrice: o.memberPrice ?? null,
      hint,
      mark,
      markInvalidated: !!o.markInvalidated,
      note,
      isService,
      isUnknown,
      isPendingHold,
      isUncounted,
      isServicePending,
      isPartial,
      isConfirmed,
      isMissingRetail,
      isMissingCost,
      isMissingAnyPrice,
      diff,
      retailDiff,
      costDiff,
      statusLabel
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
      anomalySkus: 0,
      rows: []
    };
  }

  function pushInto(b, n) {
    b.rows.push(n);
    if (n.code) b.skuSet.add(n.code);
    if (n.style) b.styleSet.add(n.style);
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
      if (n.expected !== 0) b.anomalySkus++;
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
      if (n.diff > 0) {
        b.gainQty += n.diff;
        b.anomalySkus++;
      } else if (n.diff < 0) {
        b.lossQty += n.diff; // 负数存储
        b.anomalySkus++;
      }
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
        const av = a[sortBy] ?? 0;
        const bv = b[sortBy] ?? 0;
        return (av - bv) * sortDir;
      });
    }

    const allTotalBucket = createBucket('全范围合计');
    for (const n of normalizedAll) pushInto(allTotalBucket, n);

    const isFiltered = !!(category || query || specialFilter);
    return {
      isFiltered,
      scopeLabel: isFiltered ? '当前筛选结果' : '全范围（完整盘点范围，非仅异常行）',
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
    const parts = [];
    if (complete) {
      return `<b class="${cls}">${prefix}${cash(known)}</b>`;
    }
    if (missingCount > 0) parts.push(`缺价${missingCount}款`);
    if (hasPending) parts.push('含未盘/待核');
    return `<b class="${cls}">${prefix}${cash(known)}</b><small class="sum-note">待定（${parts.join('·')}）</small>`;
  }

  function renderTags(b) {
    const tags = [];
    if (b.isServiceBucket) tags.push(`<span class="sum-tag service">服务项${b.servicePendingSkus ? ' · 待处理' + b.servicePendingSkus : ''}</span>`);
    if (b.unknownSkus > 0) tags.push(`<span class="sum-tag unknown">陌生 ${b.unknownSkus}</span>`);
    if (b.partialSkus > 0) tags.push(`<span class="sum-tag warn">部分/待核 ${b.partialSkus}</span>`);
    if (b.missingPriceAllSkus > 0) tags.push(`<span class="sum-tag warn">缺价 ${b.missingPriceAllSkus}</span>`);
    return tags.length ? tags.join(' ') : '<span class="muted">—</span>';
  }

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
    const allT = summary.allTotals;
    const scopeHint = summary.isFiltered
      ? `统计范围：<strong>当前筛选结果</strong>（${t.skuCount} 个 SKU / ${t.styleCount} 款 · 账面 ${t.bookQty} 件）　｜　全轮完整范围：${allT.skuCount} 个 SKU / ${allT.styleCount} 款 · 账面 ${allT.bookQty} 件`
      : `统计范围：<strong>全范围完整盘点表</strong>（${t.skuCount} 个 SKU / ${t.styleCount} 款 · 账面 ${t.bookQty} 件，含已相符行，非仅异常行）`;

    const kpiHtml = `
      <div class="sum-kpi-strip" role="region" aria-label="汇总核心指标">
        <div class="sum-kpi"><small>SKU 数 / 款数</small><b>${t.skuCount} <span class="sum-unit">SKU</span> · ${t.styleCount} <span class="sum-unit">款</span></b></div>
        <div class="sum-kpi"><small>账面件数</small><b>${t.bookQty.toLocaleString('zh-CN')}</b></div>
        <div class="sum-kpi"><small>已确认实盘件数</small><b>${t.confirmedActualQty.toLocaleString('zh-CN')}</b>${t.partialQty ? `<span class="sum-sub">另部分/待核 ${t.partialQty} 件</span>` : ''}</div>
        <div class="sum-kpi"><small>未盘 SKU 数</small><b class="${t.uncountedSkus ? 'warn-text' : ''}">${t.uncountedSkus}</b>${t.servicePendingSkus ? `<span class="sum-sub">服务项待处理 ${t.servicePendingSkus}</span>` : ''}</div>
        <div class="sum-kpi"><small>已确认净差异</small><b class="${t.netDiffQty < 0 ? 'loss neg' : t.netDiffQty > 0 ? 'gain' : ''}">${signedQty(t.netDiffQty)}</b><span class="sum-sub">盈 +${t.gainQty} / 亏 ${t.lossQty}</span></div>
        <div class="sum-kpi"><small>零售差额 / 成本差额</small><div class="sum-money-pair">${amountCell(t.retailDiffKnown, t.retailDiffComplete, t.missingRetailSkus, t.hasPending, false)}<span>/</span>${amountCell(t.costDiffKnown, t.costDiffComplete, t.missingCostSkus, t.hasPending, false)}</div></div>
      </div>`;

    const rowsHtml = summary.byCategory.map(b => {
      const onlyUnknown = b.skuCount === b.unknownSkus && b.unknownSkus > 0;
      const cls = b.isServiceBucket ? ' class="sum-row-service"' : '';
      const rowAttr = clickable ? ` data-sum-cat="${esc(b.category)}" title="点击定位「${esc(b.category)}」明细"` : '';
      const catCell = clickable
        ? `<button type="button" class="sum-cat-link" data-sum-cat="${esc(b.category)}">${esc(b.category)}</button>`
        : `<strong>${esc(b.category)}</strong>`;
      return `<tr${cls}${rowAttr}>
        <td>${catCell}</td>
        <td class="num">${b.skuCount}</td>
        <td class="num">${b.styleCount}</td>
        <td class="num">${b.bookQty}</td>
        <td class="num">${b.confirmedActualQty}</td>
        <td class="num">${b.partialQty || '0'}${b.partialSkus ? `<small class="sum-note">${b.partialSkus}款待核</small>` : ''}</td>
        <td class="num">${b.uncountedSkus ? `<b class="warn-text">${b.uncountedSkus}</b>` : '0'}${b.servicePendingSkus ? `<small class="sum-note">服务${b.servicePendingSkus}</small>` : ''}</td>
        <td class="num">${b.gainQty ? `<b class="gain">+${b.gainQty}</b>` : '0'}</td>
        <td class="num">${b.lossQty ? `<b class="loss neg">${b.lossQty}</b>` : '0'}</td>
        <td class="num">${onlyUnknown ? '<span class="muted">不计</span>' : `<b class="${b.netDiffQty < 0 ? 'loss neg' : b.netDiffQty > 0 ? 'gain' : ''}">${signedQty(b.netDiffQty)}</b>`}</td>
        <td class="num">${amountCell(b.retailDiffKnown, b.retailDiffComplete, b.missingRetailSkus, b.hasPending, onlyUnknown)}</td>
        <td class="num">${amountCell(b.costDiffKnown, b.costDiffComplete, b.missingCostSkus, b.hasPending, onlyUnknown)}</td>
        <td>${renderTags(b)}</td>
      </tr>`;
    }).join('');

    const totalRowHtml = `<tr class="sum-total-row">
      <td><strong>合计${summary.isFiltered ? '（筛选）' : '（全范围）'}</strong></td>
      <td class="num"><strong>${t.skuCount}</strong></td>
      <td class="num"><strong>${t.styleCount}</strong></td>
      <td class="num"><strong>${t.bookQty}</strong></td>
      <td class="num"><strong>${t.confirmedActualQty}</strong></td>
      <td class="num"><strong>${t.partialQty}</strong></td>
      <td class="num"><strong>${t.uncountedSkus}</strong></td>
      <td class="num"><strong class="gain">${t.gainQty ? '+' + t.gainQty : '0'}</strong></td>
      <td class="num"><strong class="loss neg">${t.lossQty}</strong></td>
      <td class="num"><strong class="${t.netDiffQty < 0 ? 'loss neg' : t.netDiffQty > 0 ? 'gain' : ''}">${signedQty(t.netDiffQty)}</strong></td>
      <td class="num">${amountCell(t.retailDiffKnown, t.retailDiffComplete, t.missingRetailSkus, t.hasPending, false)}</td>
      <td class="num">${amountCell(t.costDiffKnown, t.costDiffComplete, t.missingCostSkus, t.hasPending, false)}</td>
      <td>${t.missingRetailSkus || t.missingCostSkus ? `<span class="sum-tag warn">缺价排除：零售${t.missingRetailSkus}/成本${t.missingCostSkus}</span>` : (t.hasPending ? '<span class="sum-tag warn">含待核/未盘</span>' : '<span class="sum-tag ok">可核对</span>')}</td>
    </tr>`;

    return `
      <div class="sum-scope-bar">${scopeHint}</div>
      ${kpiHtml}
      <div class="table-wrap sum-table-wrap">
        <table class="sum-table">
          <thead>
            <tr>
              ${sortTh('category', '品类', false)}
              ${sortTh('skuCount', 'SKU 数', true)}
              ${sortTh('styleCount', '款数', true)}
              ${sortTh('bookQty', '账面件数', true)}
              ${sortTh('confirmedActualQty', '已确认实盘', true)}
              ${sortTh('partialQty', '部分已盘小计', true)}
              ${sortTh('uncountedSkus', '未盘 SKU', true)}
              ${sortTh('gainQty', '盘盈件数', true)}
              ${sortTh('lossQty', '盘亏件数', true)}
              ${sortTh('netDiffQty', '净差异', true)}
              ${sortTh('retailDiffKnown', '零售差额', true)}
              ${sortTh('costDiffKnown', '成本差额', true)}
              <th>特殊项标识</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || '<tr><td colspan="13" class="empty">当前筛选下没有可汇总的商品</td></tr>'}
          </tbody>
          ${rowsHtml ? `<tfoot>${totalRowHtml}</tfoot>` : ''}
        </table>
      </div>
      <p class="sum-footnote">口径说明：SKU 为独立条码规格，款数按款号去重，件数为数量；多货位同一 SKU 去重计规格。服务项、陌生商品、部分已盘/待核与未盘均不按零计入确认盈亏；缺价差异金额标为「待定」并注明排除 SKU 数。</p>`;
  }

  /* 明确标注的内置模拟示例数据（仅在全新空存储首次加载或用户点击「载入模拟示例」时使用） */
  function demoSeed() {
    const t0 = '2026-12-15 10:00:00';
    const t1 = '2026-12-15 16:40:00';
    const tNow = new Date().toLocaleString('sv-SE', {timeZone: 'Asia/Shanghai'});
    const demoCatalog = [
      {id:'RKT-AX-100', code:'6901001000011', style:'AYPT001', name:'雷霆100全碳素进攻羽毛球拍 4U 午夜蓝', category:'球拍/雷霆AXFORCE', expected:12, retail:1299, cost:680, memberPrice:1169, locations:['racket'], ledgerNote:''},
      {id:'RKT-BX-800', code:'6901001000028', style:'AYPT002', name:'锋影800速度型羽毛球拍 3U 翡翠绿', category:'球拍/锋影BLADEX', expected:8, retail:1099, cost:560, memberPrice:989, locations:['racket','bags'], ledgerNote:'双货位陈列'},
      {id:'RKT-HB-500', code:'6901001000035', style:'AYPT003', name:'战戟500控制型均衡羽毛球拍 4U 曜石黑', category:'球拍/战戟HALBERTEC', expected:10, retail:899, cost:455, memberPrice:799, locations:['racket'], ledgerNote:''},
      {id:'SHO-AZ-42', code:'6901002000018', style:'AYAT011', name:'贴地飞行室内防滑羽毛球鞋 42码 白灰', category:'鞋/男鞋', expected:6, retail:599, cost:310, memberPrice:539, locations:['shoes'], ledgerNote:''},
      {id:'SHO-AZ-43', code:'6901002000025', style:'AYAT011', name:'贴地飞行室内防滑羽毛球鞋 43码 白灰', category:'鞋/男鞋', expected:5, retail:599, cost:310, memberPrice:539, locations:['shoes'], ledgerNote:''},
      {id:'SHO-WM-38', code:'6901002000032', style:'AYAT022', name:'轻羽减震训练羽毛球鞋女款 38码 米白', category:'鞋/女鞋', expected:7, retail:469, cost:240, memberPrice:419, locations:['shoes'], ledgerNote:''},
      {id:'APP-TS-L', code:'6901003000015', style:'AAYT031', name:'大赛速干排汗短袖训练服 L码 深灰', category:'服装/男装', expected:15, retail:229, cost:108, memberPrice:199, locations:['apparel'], ledgerNote:''},
      {id:'APP-TS-XL', code:'6901003000022', style:'AAYT031', name:'大赛速干排汗短袖训练服 XL码 深灰', category:'服装/男装', expected:12, retail:229, cost:108, memberPrice:199, locations:['apparel'], ledgerNote:''},
      {id:'APP-SK-M', code:'6901003000039', style:'AAYT045', name:'高弹百褶速干羽毛球短裙女款 M码 黑色', category:'服装/女裙', expected:9, retail:269, cost:125, memberPrice:239, locations:['apparel'], ledgerNote:''},
      {id:'ACC-BAG-09', code:'6901004000012', style:'ABJT051', name:'六支装独立鞋仓矩形羽毛球拍包 藏青', category:'配件/球包', expected:8, retail:369, cost:185, memberPrice:329, locations:['bags'], ledgerNote:''},
      {id:'ACC-SHU-12', code:'6901004000029', style:'AYQT062', name:'比赛级精选鹅毛羽毛球 12只筒装 77速', category:'配件/羽毛球', expected:40, retail:148, cost:98, memberPrice:138, locations:['racket'], ledgerNote:''},
      {id:'ACC-GRP-03', code:'6901004000036', style:'GP1000', name:'吸汗防滑平面羽毛球手胶 3只装 白色', category:'配件/手胶', expected:30, retail:39, cost:14, memberPrice:35, locations:['racket'], ledgerNote:''},
      {id:'ACC-GRM-01', code:'000018', style:'GM018', name:'球拍通用单连钉护线管配件包（实物）', category:'配件/A护线管', expected:25, retail:25, cost:8, memberPrice:22, locations:['racket'], ledgerNote:'简码护线管实物'},
      {id:'ACC-NEW-99', code:'6901004000098', style:'AC990', name:'限量联名吸汗运动毛巾礼盒（示例缺价）', category:'配件/毛巾', expected:6, retail:null, cost:null, memberPrice:null, locations:['bags'], ledgerNote:'示例：缺失零售与进货价'},
      {id:'STR-65-200', code:'6901005000019', style:'AX65', name:'高弹耐打羽毛球拍线 0.65mm 白色 单条装', category:'羽毛球线/单线', expected:20, retail:68, cost:29, memberPrice:60, locations:['racket'], ledgerNote:''},
      {id:'STR-66-BIG', code:'6901005000026', style:'AX66-BIG', name:'比赛级控制大盘羽毛球线 200米 黑色', category:'羽毛球线/大盘线', expected:3, retail:880, cost:520, memberPrice:799, locations:['racket'], ledgerNote:''},
      {id:'SVC-STR-01', code:'000001', style:'SV001', name:'专业四结手工穿线服务（含调磅）', category:'服务项/A穿线', expected:10, retail:40, cost:0, memberPrice:35, locations:['checkout'], ledgerNote:'服务项不纳入实物进度'},
      {id:'SVC-GRM-02', code:'000002', style:'SV002', name:'球拍手工换钉维修服务', category:'服务项/A护线管', expected:5, retail:30, cost:0, memberPrice:25, locations:['checkout'], ledgerNote:'服务项人工确认'}
    ];

    const makeFrozen = cat => Object.fromEntries(cat.map(p => [p.code, {retail:p.retail, cost:p.cost}]));
    const makeExpected = cat => Object.fromEntries(cat.map(p => [p.code, p.expected]));

    /* 历史已完成且同步的档案（2026-12-15 年终初盘 · 模拟数据） */
    const oldCounts = {
      'RKT-AX-100':12, 'RKT-BX-800':8, 'RKT-HB-500':10,
      'SHO-AZ-42':6, 'SHO-AZ-43':5, 'SHO-WM-38':7,
      'APP-TS-L':14, 'APP-TS-XL':12, 'APP-SK-M':9,
      'ACC-BAG-09':8, 'ACC-SHU-12':40, 'ACC-GRP-03':31,
      'ACC-GRM-01':25, 'ACC-NEW-99':6, 'STR-65-200':20,
      'STR-66-BIG':3, 'SVC-STR-01':10, 'SVC-GRM-02':5
    };
    const oldItems = demoCatalog.map((p, i) => {
      const a = oldCounts[p.id];
      const kind = a > p.expected ? '盘盈' : a < p.expected ? '盘亏' : '相符';
      return {
        i, id:p.id, code:p.code, style:p.style, memberPrice:p.memberPrice,
        r:[kind, p.name, p.category, p.expected, a, p.retail, p.cost, kind === '相符' ? '数量一致' : kind === '盘盈' ? '实物多于账面' : '扫到但少于账面', '', p.ledgerNote]
      };
    });
    const oldRound = {
      id: 1,
      archiveId: 'DEMO-ARC-20261215',
      source: '示例账面表_2026-12-15（模拟数据）.xlsx',
      start: t0,
      end: t1,
      endedAt: t1,
      syncedAt: '2026-12-15 16:45:00',
      archived: true,
      scans: 231,
      scanCounts: {...oldCounts},
      serviceDone: {'SVC-STR-01': true, 'SVC-GRM-02': true},
      frozenPrices: makeFrozen(demoCatalog),
      frozenExpected: makeExpected(demoCatalog),
      frozenCatalog: structuredClone(demoCatalog),
      items: oldItems,
      events: [
        {time: t0, text: '冻结账面 · 示例账面表_2026-12-15（模拟数据）.xlsx'},
        {time: '2026-12-15 14:20:00', text: '扫码完成 · 累计 231 件'},
        {time: t1, text: '结束盘点 · 冻结完整快照'},
        {time: '2026-12-15 16:45:00', text: '同步到实际库存 · 已更新 18 款'},
        {time: '2026-12-15 16:50:00', text: '归档并退出档案'}
      ],
      offset: 0
    };
    const oldArchive = {
      id: 'DEMO-ARC-20261215',
      name: '2026-12-15 年终初盘（模拟示例）',
      date: '2026-12-15',
      createdAt: t0,
      ledger: {name: '示例账面表_2026-12-15（模拟数据）.xlsx', time: t0, values: Object.fromEntries(demoCatalog.map(p => [p.id, p.expected]))},
      catalog: structuredClone(demoCatalog),
      rounds: [oldRound],
      scanRows: [
        {time:'2026-12-15T14:18:10.000Z', qty:1, code:'6901001000011', name:demoCatalog[0].name, category:demoCatalog[0].category, cumulative:12, book:12, unknown:false},
        {time:'2026-12-15T14:19:05.000Z', qty:1, code:'6901003000015', name:demoCatalog[6].name, category:demoCatalog[6].category, cumulative:14, book:15, unknown:false},
        {time:'2026-12-15T14:20:00.000Z', qty:1, code:'6901004000036', name:demoCatalog[11].name, category:demoCatalog[11].category, cumulative:31, book:30, unknown:false}
      ],
      logs: [],
      confirmedAt: '2026-12-15 16:45:00'
    };

    /* 当前进行中轮次：覆盖相符 / 盘盈 / 盘亏 / 未盘 / 服务项未处理 / 缺价待定 / 陌生商品 */
    const curScanCounts = {
      'RKT-AX-100': 12, // 相符
      'RKT-BX-800': 7,  // 盘亏 -1
      'RKT-HB-500': 10, // 相符
      'SHO-AZ-42': 6,   // 相符
      'SHO-AZ-43': 6,   // 盘盈 +1
      'SHO-WM-38': 7,   // 相符
      'APP-TS-L': 13,   // 盘亏 -2
      'APP-TS-XL': 12,  // 相符
      // APP-SK-M 未盘
      'ACC-BAG-09': 8,  // 相符
      'ACC-SHU-12': 42, // 盘盈 +2
      'ACC-GRP-03': 28, // 盘亏 -2
      'ACC-GRM-01': 25, // 实物护线管 相符
      'ACC-NEW-99': 5,  // 缺价盘亏 -1（金额待定）
      'STR-65-200': 20  // 相符
      // STR-66-BIG 未盘
      // SVC-STR-01 / SVC-GRM-02 服务项未处理
    };
    const counts = {
      'RKT-AX-100': {racket:12}, 'RKT-BX-800': {racket:5, bags:3}, 'RKT-HB-500': {racket:10},
      'SHO-AZ-42': {shoes:6}, 'SHO-AZ-43': {shoes:5}, 'SHO-WM-38': {shoes:7},
      'APP-TS-L': {apparel:14}, 'APP-TS-XL': {apparel:12}, 'APP-SK-M': {apparel:9},
      'ACC-BAG-09': {bags:8}, 'ACC-SHU-12': {racket:40}, 'ACC-GRP-03': {racket:31},
      'ACC-GRM-01': {racket:25}, 'ACC-NEW-99': {bags:6}, 'STR-65-200': {racket:20},
      'STR-66-BIG': {racket:3}, 'SVC-STR-01': {checkout:10}, 'SVC-GRM-02': {checkout:5}
    };
    const curRound = {
      id: 1,
      archiveId: 'DEMO-ARC-CURRENT',
      source: '示例账面表_当前轮（模拟数据）.xlsx',
      start: tNow,
      end: '',
      endedAt: '',
      syncedAt: '',
      archived: false,
      paused: false,
      pausedAt: '',
      scans: 201,
      scanCounts: curScanCounts,
      serviceDone: {},
      frozenPrices: makeFrozen(demoCatalog),
      frozenExpected: makeExpected(demoCatalog),
      items: [],
      events: [{time: tNow, text: '冻结账面 · 示例账面表_当前轮（模拟数据）.xlsx'}],
      offset: 0
    };
    const pending = [{code:'6909998887771', qty:2, name:'门店临时进货腕带（陌生商品示例）', category:'配件/护具', retail:null, cost:null, note:'待补录价格', time:new Date().toISOString()}];
    const scanRows = [
      {time:new Date(Date.now() - 20000).toISOString(), qty:2, code:'6909998887771', name:'门店临时进货腕带（陌生商品示例）', category:'配件/护具', cumulative:2, book:null, unknown:true},
      {time:new Date(Date.now() - 60000).toISOString(), qty:1, code:'6901004000098', name:demoCatalog[13].name, category:demoCatalog[13].category, cumulative:5, book:6, unknown:false},
      {time:new Date(Date.now() - 120000).toISOString(), qty:2, code:'6901004000029', name:demoCatalog[10].name, category:demoCatalog[10].category, cumulative:42, book:40, unknown:false},
      {time:new Date(Date.now() - 180000).toISOString(), qty:1, code:'000018', name:demoCatalog[12].name, category:demoCatalog[12].category, cumulative:25, book:25, unknown:false},
      {time:new Date(Date.now() - 240000).toISOString(), qty:1, code:'6901001000028', name:demoCatalog[1].name, category:demoCatalog[1].category, cumulative:7, book:8, unknown:false}
    ];
    return {
      schema: 2,
      empty: false,
      isDemo: true,
      cleared: false,
      catalog: structuredClone(demoCatalog),
      ledger: {name: '示例账面表_当前轮（模拟数据）.xlsx', time: tNow, values: Object.fromEntries(demoCatalog.map(p => [p.id, p.expected]))},
      originalLedger: {name: '示例账面表_当前轮（模拟数据）.xlsx', time: tNow, catalog: structuredClone(demoCatalog), values: Object.fromEntries(demoCatalog.map(p => [p.id, p.expected]))},
      ledgerHistory: [{name: '示例账面表_当前轮（模拟数据）.xlsx', time: tNow, catalog: structuredClone(demoCatalog), values: Object.fromEntries(demoCatalog.map(p => [p.id, p.expected]))}],
      counts,
      unassigned: {},
      logs: [],
      pending,
      holds: [],
      rounds: [curRound],
      scanRows,
      productNotes: {},
      productCategories: {},
      customCategories: [],
      categoryRenames: {},
      deletedCategories: [],
      confirmedStock: {...oldCounts},
      confirmedAt: '2026-12-15 16:45:00',
      archives: [oldArchive],
      archive: {id: 'DEMO-ARC-CURRENT', name: '2026-12-22 月度复盘（模拟示例）', date: tNow.slice(0, 10), createdAt: tNow},
      lastSyncedArchive: 'DEMO-ARC-20261215',
      revision: 0
    };
  }

  return {
    compute,
    renderSummaryTableHtml,
    demoSeed,
    cash,
    signedQty,
    signedMoney,
    normalizeItem
  };
})();
if (typeof module !== 'undefined') module.exports = ShishuSummary;
