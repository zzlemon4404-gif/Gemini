'use strict';

const $ = id => document.getElementById(id);
const {zones,products,categories,count,totals,locations,unassigned,expectedAt,currentExpected,roundExpected} = Stock;
const key='shishu-workbench-demo-v1';
const name=id=>zones[id]?.label??(id==='island'?'中岛台':'未放置区域');
const item=id=>products.find(p=>p.id===id);
const number=n=>n===null?'未盘':`${n} 件`;
const signed=n=>`${n>0?'+':''}${n}`;
const safe=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn=(label,action,id='',style='')=>`<button type="button" class="${style}" data-action="${action}" data-id="${safe(id)}">${safe(label)}</button>`;
const effectiveAmount=p=>stock.ledger?(Stock.roundCount(stock,p.id)??totals(stock,p).amount):totals(stock,p).amount;
const title=p=>`<span class="name">${safe(p.name)}</span><small class="meta">${p.id} · ${safe(p.code)}</small>${priceTag(p,effectiveAmount(p))}`;
const date=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const stock=Store.load();
function frozenPrice(p){const f=stock.rounds.at(-1)?.frozenPrices?.[p.code];return f||{retail:p.retail,cost:p.cost}}
function priceTag(p,n){const f=frozenPrice(p);return '<small class="meta prices">零售 '+Store.cash(f.retail)+(p.memberPrice!=null?'　会员 '+Store.cash(p.memberPrice):'')+'　进货 '+Store.cash(f.cost)+'　金额 '+(n==null||f.retail==null?'待定':Store.cash(n*f.retail))+'</small>'}
function paintBalance(){
 const r=Store.sync(stock);
 const isIdle=!r||r.phase==='idle';
 const list=isIdle?[]:(r.items||[]);
 const known=list.filter(o=>o.r[3]!=null&&topCategory(o.r[2])!=='服务项');
 const context=$('inventory-context');
 if(context){
   const source=stock.ledger?.name;
   context.innerHTML=`<span>盘点任务：<b>${isIdle?'待机':r.phase==='reviewing'?'核对中':'扫码中'}</b></span><span>数据来源：<b title="${safe(source||'模拟数据')}">${source?'本机导入':(stock.isDemo?'模拟数据':'未导入')}</b></span>`;
 }
 const progress=document.getElementById('roundProgress');
 if(progress){
   if(isIdle){
     progress.innerHTML=`<span class="nav-state-chip is-frozen">待机</span>${stock.archives?.length?`历史 ${stock.archives.length} 条`:'未开始盘点'}`;
   }else{
     const n=known.filter(o=>o.r[4]!=null).length;
     const unscanned=Math.max(0,known.length-n);
     const st=r.voided?'已作废':r.end?'已冻结':r.paused?'已暂停':r.phase==='reviewing'?'核对中':(stock.isDemo?'模拟数据':'');
     const badge=st?`<span class="nav-state-chip${r.paused?' is-paused':r.end?' is-frozen':r.voided?' is-void':r.phase==='reviewing'?' is-paused':' is-demo'}">${st}</span>`:'';
     progress.innerHTML=badge+`<progress max="${known.length||1}" value="${n}"></progress> 已扫 ${n}/${known.length}${unscanned?` · 未扫 ${unscanned}`:''}`;
   }
 }
}
paintBalance();if(!stock.revision&&Store.hasAnyWorkspaceData(stock))Store.write(stock);
renderArchiveLabel();
const shelves=Object.keys(zones).filter(id=>id!=='checkout');
const pendingItems=()=>products.filter(p=>unassigned(stock,p.id)>0);
let page='floor',zone=null,draft=null,missing='',inventoryTab='all',query='',recordZone='',recordItem='',scannerOpen=false;
let recordSearch='',recordDate='',recordModeFilter='',selectedArchiveId='',selectedRoundId='',recordCatFilter='',recordTab='summary',recordStatusFilter='';
let recordSumSort='',recordSumDir='desc',recordSumSpecial='';
let detailZone=null,selectedItem='',edit='',timer,backFromDialog=null;
const detail=$('detail');
function snapshotStock(){
  try{return structuredClone(stock);}catch{return JSON.parse(JSON.stringify(stock));}
}
function restoreStock(snap){
  if(!snap)return;
  for(const k of Object.keys(stock))delete stock[k];
  Object.assign(stock,snap);
  if(stock.catalog)products.splice(0,products.length,...stock.catalog);
  paintBalance();
}
function save(){
  paintBalance();
  const ok=Store.write(stock);
  if(!ok)flash(Store.lastError()?.message||'保存失败：浏览器本地存储不可写或存在冲突，本次改动没有保存。',true);
  return ok;
}
function downloadBackup(){
  const raw=localStorage.getItem(Store.key)||JSON.stringify(stock);
  const blob=new Blob([raw],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download='拾数盘点-完整备份-'+new Date().toISOString().slice(0,16).replace(/[:T]/g,'-')+'.json';
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
async function restoreBackup(file){
  try{
    const data=JSON.parse(await file.text());
    if(!data||!Array.isArray(data.catalog)||!Array.isArray(data.rounds))throw new Error('格式不对');
    if(!window.confirm('用这个备份覆盖当前全部数据？当前未备份的改动会丢失。'))return;
    data.revision=0;localStorage.setItem(Store.key,JSON.stringify(data));location.reload();
  }catch(e){flash('备份文件不对，没有覆盖当前数据。',true);}
}
function focus(id,select=false){const el=$(id);if(!el)return;el.focus({preventScroll:true});if(select)el.select();}
const feedback=$('feedback');
function flash(message,error=false,canUndo=false){
  if(!error&&Store.writeFailed&&Store.writeFailed()){message=Store.lastError()?.message||'保存失败：浏览器存储已满或冲突，本次改动没有保存。';error=true;}
  const host=$('move-dialog').open?$('move-dialog'):detail.open?detail:document.body;
  host.appendChild(feedback);
  feedback.textContent=message;
  if(canUndo)feedback.insertAdjacentHTML('beforeend',btn('撤销','undo-last'));
  feedback.classList.toggle('error',error);
  feedback.hidden=false;
  clearTimeout(timer);
  timer=setTimeout(()=>{feedback.hidden=true;},canUndo?6500:3200);
}
function scrollDock(id='scanner'){const el=$(id);if(el&&!el.hidden)el.scrollIntoView({block:'nearest',behavior:'smooth'});}

const quick=document.createElement('div');quick.className='list-only-in-mobile';quick.setAttribute('aria-label','按名称选区域');$('stage').after(quick);
quick.innerHTML=Object.keys(zones).map(id=>btn(name(id),'zone',id)).join('');
$('map').innerHTML=Object.keys(zones).map(id=>btn(name(id),'zone',id,'hotspot')).join('');
const markers=[...$('map').children];
const rotation=$('view-rotation');
let scrubbing=false;
const camera=createScene($('scene'),(positions,{W,H,angle,zoom,panned})=>{
  $('view-angle').textContent=`${zoom}% · ${angle}°`;
  if(!scrubbing)rotation.value=angle;
  rotation.style.setProperty('--progress',`${(Number(rotation.value)+180)/3.6}%`);
  $('reset-camera').hidden=!zone&&zoom===100&&angle===0&&!panned;
  for(const b of markers){
    const [x,y]=positions[b.dataset.id];
    b.hidden=x<42||x>W-42||y<42||y>H-70;
    b.style.left=`${x}px`;b.style.top=`${y}px`;
  }
});

const searchBox=$('search-text');
const pageScroll={};
let previousPage='floor';
let routingReady=false;
let reconciliationRound='',reconciliationArchive='',reconcileFrameLoaded=false,reconcileFrameQuery='';
try {
  const view=JSON.parse(sessionStorage.getItem('shishu.inventory.view.v1')||'null');
  if(view&&typeof view==='object'){
    query=typeof view.query==='string'?view.query.slice(0,200):'';
    stockZone=[...shelves,'island','pending'].includes(view.stockZone)?view.stockZone:'';
    inventoryTab=['all','pending','assigned'].includes(view.inventoryTab)?view.inventoryTab:'all';
    categoryFilter=typeof view.categoryFilter==='string'?view.categoryFilter.slice(0,100):'';
    statusFilter=['','正常','盘盈','盘亏','漏扫','陌生商品'].includes(view.statusFilter)?view.statusFilter:'';
    inventoryPage=Number.isInteger(view.inventoryPage)&&view.inventoryPage>0?view.inventoryPage:1;
    inventoryPageSize=[20,50,100].includes(view.inventoryPageSize)?view.inventoryPageSize:20;
    if(Number.isFinite(view.scroll)&&view.scroll>=0)pageScroll.inventory=view.scroll;
  }
} catch (_) {}
addEventListener('pagehide',()=>{
  try {sessionStorage.setItem('shishu.inventory.view.v1',JSON.stringify({query,stockZone,inventoryTab,categoryFilter,statusFilter,inventoryPage,inventoryPageSize,scroll:page==='inventory'?scrollY:pageScroll.inventory||0}));} catch (_) {}
});
function todayStr(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function renderArchiveLabel(){
  const a=stock.archive||{};const el=$('archive-label');if(el)el.textContent=a.name?(a.name+' · '+a.date):'未建档案';
}
function showArchiveDialog(){
  const a=stock.archive||{};
  const hasCur=Store.hasAnyWorkspaceData(stock);
  const hasUnfinished=!stock.isDemo&&Store.hasActiveWork(stock);
  if(hasUnfinished){
    openDialog(`<div class="dialog-head"><h1 id="detail-title" tabindex="-1">当前有未完成盘点</h1>${btn('取消','close-detail')}</div>
    <div class="dialog-body"><p>当前还有进行中的盘点未结束，新建盘点<strong>不会擅自将其标记为完成</strong>。请选择处理方式：</p>
    <div class="actions wide">
      ${btn('先去差异对账核对并结束','archive-goto-recon','','primary')}
      <button type="button" id="archive-discard-btn" class="clear-all-btn">放弃当前未完成盘点并新建</button>
      ${btn('取消','close-detail')}
    </div></div>`);
    const discardBtn=$('archive-discard-btn');
    if(discardBtn)discardBtn.onclick=()=>openNewArchiveForm(a,hasCur,true);
    focus('detail-title');
    return;
  }
  openNewArchiveForm(a,hasCur,false);
}
function openNewArchiveForm(a,hasCur,discardUnfinished){
  openDialog(`<div class="dialog-head"><h1 id="detail-title" tabindex="-1">新建盘点</h1>${btn('关闭','close-detail')}</div>
  <div class="dialog-body"><p class="muted">${discardUnfinished?'已选择放弃当前未完成草稿（不会自动标记完成）；':'新建盘点会保留'}长期商品资料、货位、已确认库存、分类、备注、未完挂单及全部历史盘点记录。</p><form id="archive-form" class="ledger-edit-form">
  <label>盘点名称<input name="name" maxlength="60" value="${safe(discardUnfinished?'':(a.name||''))}" placeholder="例如：12月月度盘点" required></label>
  <label>盘点日期<input name="date" type="date" value="${safe(todayStr())}"></label>
  <div class="actions wide"><button type="submit" class="primary">${discardUnfinished?'确认放弃草稿并新建':'开始新盘点'}</button>${!hasCur?btn('载入模拟示例数据','load-demo'):''}${btn('取消','close-detail')}</div>
  </form><p id="archive-error" class="warn" role="alert"></p></div>`);
  $('archive-form').addEventListener('submit',e=>{
    e.preventDefault();
    const name=String($('archive-form').elements.name.value||'').trim();
    const date=String($('archive-form').elements.date.value||todayStr());
    if(!name){$('archive-error').textContent='请填写盘点名称。';return;}
    const created=Store.newArchive(stock,{name,date},{archiveOld:false,forceDiscard:!!discardUnfinished});
    if(!created){
      $('archive-error').textContent=Store.lastError()?.message||'当前还有未完成的盘点任务，请先处理后再新建。';
      return;
    }
    if(!Store.write(stock)){
      $('archive-error').textContent=Store.lastError()?.message||'保存失败，请检查存储空间或冲突。';
      return;
    }
    location.reload();
  });
  focus('detail-title');
}
function show(next,fromHistory=false){
  if(next===page&&!fromHistory){if(next==='records')renderRecords();return;}
  closeCheckoutMenu();
  closeGearMenu();
  const openedRound=next==='reconciliation'?reconciliationRound:'';
  const changing=page!==next;
  if(changing){
    if(page==='reconciliation'){
      const updated=Store.load();
      for(const k of Object.keys(stock))delete stock[k];
      Object.assign(stock,updated);
      delete document.body.dataset.reconcileOpen;
      paintBalance();
    }
    renamingProduct='';
    pageScroll[page]=scrollY;
    if(next==='records')previousPage=page;
    feedback.hidden=true;
    rangeAnchor='';
  }
  page=next;
  renderArchiveLabel();
  scannerOpen=next==='scan';
  for(const id of ['floor','scan','inventory','ledger','records','reconciliation'])$(id).hidden=id!==page;
  for(const b of document.querySelectorAll('.nav button,.top-records')){
    if(b.dataset.action===page)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
  }
  if(next==='floor'){renderFloor();camera.refresh();}
  if(next==='scan')renderScanner();
  if(next==='inventory')renderInventory();
  if(next==='ledger')renderLedger();
  if(next==='records')renderRecords();
  if(next==='reconciliation'){
    document.body.dataset.reconcileOpen='1';
    const fr=$('reconcile-frame');
    const reqArchive=reconciliationArchive||'';
    const reqRound=reconciliationRound||'';
    const targetKey=reqArchive+'#'+reqRound;
    if(!reconcileFrameLoaded){
      const params=new URLSearchParams({embed:'1',ui:'8',v:'30'});
      if(reqRound)params.set('round',reqRound);
      if(reqArchive)params.set('archive',reqArchive);
      fr.src='./reconciliation.html?'+params.toString();
      reconcileFrameLoaded=true;
      reconcileFrameQuery=targetKey;
    }else{
      // 保持 iframe 实例不重载，无闪烁就地刷新数据并保留筛选/滚动
      try{
        fr.contentWindow?.postMessage({shishuRefresh:true,archive:reqArchive,round:reqRound},location.origin);
      }catch{}
      reconcileFrameQuery=targetKey;
    }
    reconciliationRound='';
    reconciliationArchive='';
  }
  if(changing){
    if(!fromHistory){const routeState=next==='reconciliation'?{shishuRound:openedRound}:null;if(routingReady)history.pushState(routeState,'','#'+next);else history.replaceState(routeState,'','#'+next);}
    window.scrollTo(0,next==='floor'||next==='scan'?0:pageScroll[next]??0);
  }
}
function leaveDraft(){
  if(page!=='scan')return true;
  if(!confirmLeaveScanEdit()){focusScanner();return false;}
  const pending=$('barcode')?.value.trim();/* 已扫商品/陌生码都已自动记一行，draft/missing 只是上件展示 */
  if(pending&&!window.confirm('这笔扫码还没保存。要放弃输入并离开吗？')){
    focusScanner();return false;
  }
  scanEditDirty=false;
  if(pending||draft)cancelScan();
  return true;
}
function selectZone(id,refocus=false){
  if(!Object.hasOwn(zones,id))return false;
  if(id!==zone&&!leaveDraft())return false;
  zone=id;
  if(id==='checkout'){show('scan');focusScanner();return true;}
  camera.focus(id,refocus);show('floor');
  return true;
}
function overview(){
  if(!leaveDraft())return;
  zone=null;lastPick=null;camera.reset();show('floor');
}
function focusScanner(){if(!scannerOpen)return;focus('barcode');}
function cancelScan(){
  if(!confirmLeaveScanEdit())return false;
  scanEditDirty=false;
  draft=null;missing='';scanNotice=null;resetScanEdit();
  renderScanner();if(scannerOpen)focus('barcode');return true;
}
function openInventory(){
  if(page==='inventory')return;/* 已在实际库存：不重渲染、不跳滚动 */
  if(!leaveDraft())return;
  show('inventory');
}

/* 六页底部不再重复放更多/设置，统一收拢至右上角小齿轮 */
function moreSettings(){return '';}
function closeGearMenu(){
  const pop=$('gear-popover'),b=$('gear-btn');
  if(pop)pop.hidden=true;
  if(b)b.setAttribute('aria-expanded','false');
}
function renderGearMenu(){
  const pop=$('gear-popover');if(!pop)return;
  const editable=typeof ledgerEditable==='function'&&ledgerEditable();
  const pageItems=[];
  if(page==='inventory'){
    pageItems.push(
      '<div class="gear-section-label">实际库存</div>',
      '<button type="button" class="gear-item" data-action="places">管理货位（卖场工作台）</button>',
      '<button type="button" class="gear-item" data-action="stock-add-category">新增品类</button>',
      `<button type="button" class="gear-item" data-action="stock-toggle-money">${stockShowMoney?'隐藏金额列':'显示金额列'}</button>`,
      `<label class="gear-item gear-inline-select" for="stock-sort"><span>排序</span><select id="stock-sort">${opt('',sortMode,'默认顺序')}${opt('large',sortMode,'差异最大优先')}${opt('small',sortMode,'差异最小优先')}${opt('category',sortMode,'按品类')}</select></label>`,
      '<hr class="gear-sep">'
    );
  }else if(page==='scan'){
    pageItems.push(
      '<div class="gear-section-label">扫码录入</div>',
      '<button type="button" class="gear-item" id="prefs">扫码设置</button>',
      '<label class="gear-item file-label">导入旧扫码表<input type="file" data-import-scan accept=".xlsx,.csv"></label>',
      '<hr class="gear-sep">'
    );
  }else if(page==='ledger'){
    pageItems.push(
      '<div class="gear-section-label">账面库存</div>',
      '<button type="button" class="gear-item" data-action="ledger-categories">管理品类</button>',
      '<button type="button" class="gear-item" data-action="ledger-export-book8">导出账面库存 (8列)</button>',
      '<button type="button" class="gear-item" data-action="ledger-history">原库存记录</button>',
      '<button type="button" class="gear-item" data-action="ledger-link-import">粘贴链接导入</button>',
      '<button type="button" class="gear-item" data-action="ledger-summary">生成总结</button>',
      '<hr class="gear-sep">'
    );
  }else if(page==='reconciliation'){
    pageItems.push(
      '<div class="gear-section-label">差异对账</div>',
      '<button type="button" class="gear-item" data-action="gear-recon-action" data-recon-act="toggle-scope">切换异常项 / 完整盘点表</button>',
      '<button type="button" class="gear-item" data-action="gear-recon-action" data-recon-act="show-events">操作流水</button>',
      '<button type="button" class="gear-item" data-action="gear-recon-action" data-recon-act="show-history">本轮与历史</button>',
      '<button type="button" class="gear-item gear-danger" data-action="gear-recon-action" data-recon-act="void-round">作废本轮并重开</button>',
      '<hr class="gear-sep">'
    );
  }
  const realProtected=Store.hasRealWorkspaceData(stock);
  const common=[
    `<label class="gear-item file-label${editable?'':' is-disabled'}"${editable?'':' title="仅查看不能导入，先在账面库存页切到可更改"'}>导入 Excel 表格<input type="file" data-import-file accept=".xlsx,.csv,.tsv,text/csv,text/tab-separated-values"${editable?'':' disabled'}></label>`,
    '<button type="button" class="gear-item" data-export-full>导出六表 (.xlsx)</button>',
    '<button type="button" class="gear-item" data-export>导出 Excel (.xlsx)</button>',
    `<button type="button" class="gear-item${realProtected?' is-disabled':''}" data-action="load-demo"${realProtected?' disabled title="正式工作区已有数据，禁止用模拟数据覆盖"':''}>载入模拟示例数据${realProtected?'（正式数据保护中）':''}</button>`,
    '<hr class="gear-sep">',
    '<button type="button" class="gear-item" data-action="backup">备份全部数据 (.json)</button>',
    '<label class="gear-item file-label">恢复备份<input type="file" data-restore-file accept=".json,application/json"></label>',
    '<a class="gear-item download-src-link" href="./xingcheng-prototype-v1.3.zip" download>下载完整原型源码 (.zip)</a>',
    '<hr class="gear-sep">',
    '<button type="button" class="gear-item gear-danger" data-action="clear-all">清空五个工作页（保留历史）</button>'
  ];
  pop.innerHTML=[...pageItems,...common].join('');
}
function toggleGearMenu(){
  const pop=$('gear-popover'),b=$('gear-btn');
  if(!pop||!b)return;
  const willOpen=pop.hidden;
  if(willOpen)renderGearMenu();
  pop.hidden=!willOpen;
  b.setAttribute('aria-expanded',String(willOpen));
}
function renderFloor(){
  for(const b of [...markers,...quick.children])b.setAttribute('aria-pressed',String(b.dataset.id===zone));
  const coverage=shelves.map(id=>Stock.coverage(stock,id));
  const emptyGuide=!stock.ledger&&!(stock.catalog||[]).length;
  const histTip=(stock.archives?.length&&emptyGuide)?`（已保留 ${stock.archives.length} 条历史记录）`:'';
  $('status').innerHTML=`<strong class="accent">已盘区域 ${coverage.filter(s=>s==='已盘').length}</strong><span>部分已盘 ${coverage.filter(s=>s==='部分已盘').length}</span><span>未盘区域 ${coverage.filter(s=>s==='未盘').length}</span>${btn(`未放置区域 ${pendingItems().length} 款`,'pending-list','','quiet')}<span class="note">${emptyGuide?'当前无工作区数据'+histTip+'：点右上角「新建盘点」或在账面库存导入 Excel。':(stock.archive?.name?(stock.archive.name+' · '+stock.archive.date):(stock.ledger?'本机导入 · 冻结快照':(stock.isDemo?'模拟示例数据':'已确认库存')))}</span>`;
  const scanner=$('scanner');scanner.hidden=page!=='scan';
  if(page==='scan')renderScanner();
  const summary=$('region-summary');summary.hidden=!zone||zone==='checkout';
  if(!summary.hidden){
    const p=products.filter(p=>locations(stock,p).includes(zone));
    const last=stock.logs.find(r=>r.zone===zone||r.source===zone);
    const checked=p.filter(x=>count(stock,x.id,zone)!==null).length;
    const remaining=p.length-checked;
    summary.innerHTML=`<button type="button" class="side-close" data-action="region-close" aria-label="关闭区域概况">×</button><h2>${name(zone)}</h2><p class="muted">已盘 ${checked} / ${p.length} 款${remaining?` · 待盘 ${remaining} 款`:''}</p><small>${last?`最近操作 ${date.format(new Date(last.time))}`:'本轮暂无操作记录'}</small>${btn('库存详情','detail',zone)}`;
  }
}

const openHolds=()=> (stock.holds??[]).filter(h=>h.status==='pending').length;
function renderScanner(){ const el=$('scanner');el.hidden=page!=='scan';el.innerHTML=checkoutView(); }
function showScanner(){ if(page!=='scan')show('scan');else renderScanner(); }
function closeScanner(){ if(!confirmLeaveScanEdit())return; scanEditDirty=false; show('floor');focus('floor-title'); }
/* 扫码框定版：左右显示，左扫码右产品信息；框外尺寸不变 */
let scanEdit=null,scanEditKey=null,scanEditDirty=false;
const blankScanEdit=()=>({brand:'',name:'',category:'',retail:'',cost:''});
const scanBrands=['李宁','尤尼克斯','胜利','安踏','耐克','阿迪达斯','特步','361度','匹克','鸿星尔克'];
function scanEditFromProduct(p){
  const brand=p.brand||scanBrands.find(b=>p.name.startsWith(b))||'';
  return {brand,name:p.scanName||p.name,category:stock.productCategories?.[p.id]||p.category||'',retail:p.retail??'',cost:p.cost??''};
}
function ensureScanEdit(){
  const key=draft?('id:'+draft.id):missing?('code:'+missing):'';
  if(scanEdit&&(scanEditKey===key||(!key&&scanEditKey.startsWith('last:'))))return scanEdit;
  if(draft)scanEdit=scanEditFromProduct(item(draft.id));
  else if(missing&&scanEditKey===''&&scanEdit&&(scanEdit.name||scanEdit.brand))scanEdit=scanEdit; /* 先说话/识图再扫陌生码，保留已填 */
  else scanEdit=blankScanEdit();
  scanEditKey=key;return scanEdit;
}
function resetScanEdit(){scanEdit=blankScanEdit();scanEditKey='';scanEditDirty=false;window.__scanPhotoPreview='';}
function markScanDirty(){scanEditDirty=true;const b=$('save-scan-info');if(b){b.textContent='保存信息（未保存）';b.classList.add('primary');}}
function confirmLeaveScanEdit(){return !scanEditDirty||window.confirm('右边产品信息改过还没保存。点「保存信息」先保存；确定放弃修改离开吗？');}
const code128Patterns={"0":"BaBbBb","1":"BbBaBb","2":"BbBbBa","3":"AbAbBc","4":"AbAcBb","5":"AcAbBb","6":"AbBbAc","7":"AbBcAb","8":"AcBbAb","9":"BbAbAc","10":"BbAcAb","11":"BcAbAb","12":"AaBbCb","13":"AbBaCb","14":"AbBbCa","15":"AaCbBb","16":"AbCaBb","17":"AbCbBa","18":"BbCbAa","19":"BbAaCb","20":"BbAbCa","21":"BaCbAb","22":"BbCaAb","23":"CaBaCa","24":"CaAbBb","25":"CbAaBb","26":"CbAbBa","27":"CaBbAb","28":"CbBaAb","29":"CbBbAa","30":"BaBaBc","31":"BaBcBa","32":"BcBaBa","33":"AaAcBc","34":"AcAaBc","35":"AcAcBa","36":"AaBcAc","37":"AcBaAc","38":"AcBcAa","39":"BaAcAc","40":"BcAaAc","41":"BcAcAa","42":"AaBaCc","43":"AaBcCa","44":"AcBaCa","45":"AaCaBc","46":"AaCcBa","47":"AcCaBa","48":"CaCaBa","49":"BaAcCa","50":"BcAaCa","51":"BaCaAc","52":"BaCcAa","53":"BaCaCa","54":"CaAaBc","55":"CaAcBa","56":"CcAaBa","57":"CaBaAc","58":"CaBcAa","59":"CcBaAa","60":"CaDaAa","61":"BbAdAa","62":"DcAaAa","63":"AaAbBd","64":"AaAdBb","65":"AbAaBd","66":"AbAdBa","67":"AdAaBb","68":"AdAbBa","69":"AaBbAd","70":"AaBdAb","71":"AbBaAd","72":"AbBdAa","73":"AdBaAb","74":"AdBbAa","75":"BdAbAa","76":"BbAaAd","77":"DaCaAa","78":"BdAaAb","79":"AcDaAa","80":"AaAbDb","81":"AbAaDb","82":"AbAbDa","83":"AaDbAb","84":"AbDaAb","85":"AbDbAa","86":"DaAbAb","87":"DbAaAb","88":"DbAbAa","89":"BaBaDa","90":"BaDaBa","91":"DaBaBa","92":"AaAaDc","93":"AaAcDa","94":"AcAaDa","95":"AaDaAc","96":"AaDcAa","97":"DaAaAc","98":"DaAcAa","99":"AaCaDa","100":"AaDaCa","101":"CaAaDa","102":"DaAaCa","103":"BaAdAb","104":"BaAbAd","105":"BaAbCb","106":"BcCaAaB"};
function barcodeFigure(code){
  code=String(code||'').trim().slice(0,40);
  if(!code||/[^\x20-\x7e]/.test(code))return '<span class="scan-barcode-empty">扫码后<br>生成条码图</span>';
  const ids=[104,...Array.from(code,c=>c.charCodeAt(0)-32)];
  const seq=[...ids,ids.reduce((v,n,i)=>v+n*(i||1),0)%103,106].map(k=>code128Patterns[k]).join('');
  let x=10,path='';
  for(const k of seq){const w=k.toLowerCase().charCodeAt(0)-96;if(k===k.toUpperCase())path+='M'+x+' 0h'+w+'v34h-'+w+'Z';x+=w;}
  return '<svg class="scan-barcode-svg" preserveAspectRatio="none" viewBox="0 0 '+(x+10)+' 34" role="img" aria-label="条形码 '+safe(code)+'"><rect width="100%" height="100%" fill="#ffffff"/><path d="'+path+'" fill="#111111"/></svg>'
    +'<button type="button" class="scan-code-copy" data-copy-code="'+safe(code)+'" title="点击复制条码数字"><span class="barcode-num">'+safe(code)+'</span><span class="barcode-copy-icon" aria-hidden="true">⧉</span></button>';
}
function scanField(label,key,extra=''){
  const f=ensureScanEdit();
  if(key==='category'){const cats=stockCategories();return '<label class="scan-field">'+label+'<select data-scan-field="category"><option value=""'+(f.category?'':' selected')+'>未填品类（待选）</option>'+cats.map(c=>opt(c,f.category)).join('')+'</select></label>';}
  return '<label class="scan-field '+extra+'">'+label+'<input data-scan-field="'+key+'" value="'+safe(f[key])+'" autocomplete="off" placeholder="点此修改"'+(['retail','cost'].includes(key)?' inputmode="decimal"':'')+'></label>';
}
function scanRight(){
  return '<div class="scan-right" aria-label="陌生商品建档信息"><h3>陌生商品建档 <small>只填品名、品类和价格</small> <span class="scan-category-chip" id="scan-category-chip">归类：'+safe(ensureScanEdit().category||'未填品类')+'</span></h3><div class="scan-fields">'
    +scanField('品名','name','wide')+scanField('品类','category')
    +scanField('零售价','retail')+scanField('进货价','cost')
    +'</div><div class="scan-save-row"><button type="button" id="save-scan-info" class="'+(scanEditDirty?'primary':'')+'">改信息</button></div></div>';
}
function scanTalkPhoto(){
  if(!(stock.pending??[]).length)return '<span id="scan-tip" class="scan-tip" role="status" hidden></span>';
  return '<div class="scan-talk-photo"><button type="button" id="scan-talk" class="scan-big-btn has-unknown">🎙 语音补信息</button>'
    +'<button type="button" id="scan-photo-btn" class="scan-big-btn has-unknown">🖼 图片补信息</button>'
    +'<input type="file" id="scan-photo" accept="image/*" hidden>'
    +'<span id="scan-tip" class="scan-tip" role="status" hidden></span>'
    +'<span id="scan-photo-preview-wrap"'+(window.__scanPhotoPreview?'':' hidden')+'><img id="scan-photo-preview" alt="标签照片预览"'+(window.__scanPhotoPreview?' src="'+safe(window.__scanPhotoPreview)+'"':'')+'><button type="button" id="scan-photo-close" aria-label="关闭图片预览">×</button></span></div>';
}

const holdStatusText={pending:'未核实',applied:'已计入',billed:'已补单',cancelled:'已取消'};
function holdScanRows(){
  /* 挂单也进扫码记录：按挂单时间混排显示，只展示不计入扫码数量 */
  return (stock.holds??[]).map(h=>{const prod=item(h.id);return {hold:true,ref:h.ref,status:h.status,time:h.time||'',code:prod?.code||h.id,qty:h.qty,cumulative:h.qty,name:prod?.name||'商品',category:prod?(stock.productCategories?.[prod.id]||prod.category||'未填品类'):'未填品类',note:h.note||'',zone:h.zone||''};});
}
function scanRowStatus(row){
  if(row.hold)return {label:'挂单·'+(holdStatusText[row.status]||row.status),cls:'hold'};
  /* Excel 扫码录入逻辑：账面有条码哪怕数量 0 也显示真实信息，超了叫超账面；账面没有叫陌生商品，补完信息叫新补录 */
  if(row.unknown){const u=(stock.pending??[]).find(x=>x.code===row.code);const filled=u&&u.name&&u.category&&u.retail!=null;return {label:filled?'新补录':'陌生商品',cls:'unknown'};}
  if(row.book==null)return {label:'新补录',cls:'unknown'};
  if(row.cumulative>row.book)return {label:'超账面',cls:'over'};
  return {label:'正常',cls:'normal'};
}
let scanFlashTime='';/* 刚录入的行 time，渲染时闪一下确认扫进去了，闪完即清 */
function recordScanRow(row){
  stock.scanRows??=[];
  const base=new Date().toISOString();let t=base,n=1;
  while(stock.scanRows.some(r=>r.time===t))t=base.slice(0,-1)+'-'+(n++)+'Z';
  scanFlashTime=t;
  stock.scanRows.unshift({time:t,...row});/* 逐扫一行，同码重复扫也逐行记，累计次数递增 */
  setTimeout(()=>document.querySelectorAll('.scan-flash').forEach(el=>el.classList.remove('scan-flash')),900);/* 闪完摘类，颜色恢复原样 */
}
function scanRowMeta(row){
  if(row.hold)return {name:row.name,category:row.category,note:row.note};
  if(row.unknown){const u=(stock.pending??[]).find(x=>x.code===row.code);const nm=u?.name||(row.name&&row.name!=='待识别商品'?row.name:'');return {name:nm||'陌生商品·待补信息',category:u?.category||row.category||'未填品类',note:u?.note||row.note||''};}
  const p=products.find(x=>x.code===row.code);
  return {name:p?.name||row.name,category:p?(stock.productCategories?.[p.id]||p.category||'未填品类'):(row.category||'未填品类'),note:p?(stock.productNotes?.[p.id]||''):(row.note||'')};
}
function scanCategorySummary(){
  const latest=new Map();
  for(const row of stock.scanRows??[])if(!latest.has(row.code))latest.set(row.code,row);
  const groups=new Map();
  for(const row of latest.values()){const m=scanRowMeta(row),g=groups.get(m.category)||{styles:0,qty:0};g.styles++;g.qty+=row.cumulative||0;groups.set(m.category,g);}
  if(!groups.size)return '';
  return '<div class="scan-categories" aria-label="已扫品类"><span class="scan-categories-label">已扫品类</span>'+[...groups].map(([c,g])=>'<span class="category-chip">'+safe(categoryPathText(c))+' <b>'+g.styles+' 款 · '+g.qty+' 件</b></span>').join('')+'</div>';
}
function unknownEditor(){
  const u=(stock.pending??[]).find(x=>x.code===missing);if(!u)return '';
  const cats=topCategories();const autoCat=topCategory(u.category)!=='未填品类'?topCategory(u.category):(autoCategoryByName(u.name)||'');
  const autoSub=autoCat?subCategoryOf(u.category||autoCat,u.name):'未细分';
  const subOptions=autoCat?[...new Set([...subCategoriesOf(autoCat),autoSub])]:['未细分'];
  const f=ensureScanEdit();
  return '<form class="unknown-editor unknown-strip" id="unknown-meta-form"><strong>陌生商品·待补信息 '+safe(missing)+'</strong>'
    +'<label>名字<input id="unknown-name" maxlength="80" autocomplete="off" placeholder="例如：黑色大袜子" value="'+safe(u.name||f.name||'')+'"></label>'
    +'<label>品类<select id="unknown-category"><option value="">未填品类（待选）</option>'+cats.map(c=>opt(c,autoCat)).join('')+'</select></label>'
    +'<label>二级<select id="unknown-subcategory">'+subOptions.map(s=>opt(s,autoSub)).join('')+'</select></label>'
    +'<label>零售价<input id="unknown-retail" inputmode="decimal" autocomplete="off" placeholder="元" value="'+safe(f.retail??'')+'"></label>'
    +'<label>进货价<input id="unknown-cost" inputmode="decimal" autocomplete="off" placeholder="可不填" value="'+safe(f.cost??'')+'"></label>'
    +'<label class="unknown-note">备注<input id="unknown-note" maxlength="120" autocomplete="off" placeholder="备注" value="'+safe(u.note||'')+'"></label>'
    +'<button type="button" class="primary" id="store-sku">保存</button></form>';
}
let scanCatFilter='',scanSearch='';
function scanRowCat(row){return (categoryPathText(scanRowMeta(row).category).split(/\s*[\/＞]\s*/)[0])||'未填品类';}
let scanStateFilter='';
let scanInlineEdit=''; /* 正在行内改的扫码行 time */
function scanRowsView(){
  /* 全表重算：任何加减改删/改账面后，累计、还差/超、状态都按当前数实时算，不用存的旧值 */
  for(const code of new Set((stock.scanRows??[]).map(r=>r.code))){recalibrateScanRows(code);const prod=products.find(x=>x.code===code);if(prod)for(const r of stock.scanRows)if(r.code===code&&!r.unknown)r.book=Stock.roundExpected(stock,prod);}
  const all=[...(stock.scanRows??[]),...holdScanRows()].sort((a,b)=>String(b.time).localeCompare(String(a.time)));/* 逐行显示每一次扫码，挂单按时间混在记录里，不合并同码 */
  /* 空记录也走同一骨架：页签行→品类行→黑表头，不许整块消失把版式顶乱 */
  const counts=new Map();
  for(const row of all){if(row.hold)continue;const c=scanRowCat(row);counts.set(c,(counts.get(c)||0)+(row.qty||1));}/* 品类计数按件数，扫入/改删实时重算；挂单只展示不计数量 */
  const catButtons=[...topCategories(),...(counts.has('未填品类')&&!topCategories().includes('未填品类')?['未填品类']:[])];
  if(scanCatFilter&&!catButtons.includes(scanCatFilter))scanCatFilter='';
  const sq=scanSearch.toLowerCase();
  const rows=all.filter(row=>(!scanCatFilter||scanRowCat(row)===scanCatFilter)&&(!scanStateFilter||scanRowStatus(row).cls===scanStateFilter)&&(!sq||[row.code,scanRowMeta(row).name,scanRowCat(row)].some(v=>String(v||'').toLowerCase().includes(sq))));
  const latest=all[0];
  const chip=(name,label,n)=>'<button type="button" class="scan-cat-chip'+(scanCatFilter===name?' active':'')+'" data-action="scan-cat" data-id="'+safe(name)+'" aria-pressed="'+String(scanCatFilter===name)+'">'+safe(label)+' <b>'+n+'</b></button>';
  const stateCounts={normal:0,over:0,unknown:0,hold:0};
  for(const row of all){const c=scanRowStatus(row).cls;if(c in stateCounts)stateCounts[c]+=(row.qty||1);}/* 状态计数按件数实时重算 */
  const scanQty=all.reduce((n,r)=>n+(r.hold?0:(r.qty||1)),0);/* 扫码数量不含挂单，挂单只展示 */
  const stateBtn=(id,label,n)=>'<button type="button" class="scan-state-chip'+(scanStateFilter===id?' active':'')+'" data-action="scan-state" data-id="'+id+'" aria-pressed="'+String(scanStateFilter===id)+'">'+label+' <b>'+n+'</b></button>';
  const tabs='<div class="tab-row scan-state-row" role="group" aria-label="按状态筛选扫码记录">'
    +'<span class="page-search scan-row-search"><input id="scan-search" type="search" aria-label="搜索扫码记录" value="'+safe(scanSearch)+'" placeholder="品名、款号或条码"><button type="button" data-action="scan-search-btn">搜索</button></span><span class="cat-label">状态</span>'
    +'<button type="button" class="scan-state-chip'+(!scanStateFilter?' active':'')+'" data-action="scan-state" data-id="" aria-pressed="'+String(!scanStateFilter)+'">全部 <b>'+scanQty+'</b></button>'
    +stateBtn('normal','正常',stateCounts.normal)+stateBtn('over','超账面',stateCounts.over)+stateBtn('unknown','陌生商品',stateCounts.unknown)+stateBtn('hold','挂单',stateCounts.hold)+'</div>';
  const chips=tabs+'<div class="cat-row scan-cat-filters cat-buttons" role="group" aria-label="按品类筛选扫码记录"><span class="cat-label">品类</span>'+chip('','全部品类',scanQty)+catButtons.map(c=>chip(c,c,counts.get(c)||0)).join('')+'</div>';
  const body=rows.length
    ? '<div class="scan-table-wrap"><table class="scan-table"><thead><tr><th>序号</th><th>条码</th><th>款号</th><th>品名</th><th>品类</th><th class="num">账面数量</th><th class="num">本次数量</th><th>状态</th><th>时间</th><th>操作</th></tr></thead><tbody>'
      +rows.map((row,rowIdx)=>{
        const st=scanRowStatus(row),m=scanRowMeta(row);
        const editable=!row.hold; /* 都能改：陌生行内改，账面已有开统一改信息弹窗 */
        const editing=editable&&scanInlineEdit===row.time;
        const u=row.unknown?(stock.pending??[]).find(x=>x.code===row.code):null;
        const prod=!row.unknown?products.find(x=>x.code===row.code):null;
        const priceSrc=u||prod||{};
        const holdTag=row.hold?'<span class="hold-row-tag">挂单 '+safe(row.ref)+' · '+row.qty+' 件</span> ':'';
        const nameCell=editing
          ? '<div class="scan-inline-edit"><input id="inline-name" maxlength="80" value="'+safe(u?.name||prod?.name||'')+'" placeholder="品名" aria-label="品名">'
            +'<input id="inline-retail" inputmode="decimal" value="'+safe(priceSrc.retail??'')+'" placeholder="零售价" aria-label="零售价">'
            +'<input id="inline-cost" inputmode="decimal" value="'+safe(priceSrc.cost??'')+'" placeholder="进货价" aria-label="进货价"></div>'
          : holdTag+(editable?cellEdit(row.code,'name',safe(m.name),m.name):'<span class="scan-row-name" title="'+safe(m.name)+'">'+safe(m.name)+'</span>')
            +(m.note?'<small class="scan-row-note">备注：'+safe(m.note)+'</small>':'');
        const catCell=editing
          ? '<select id="inline-category" aria-label="品类"><option value="">未填品类</option>'+stockCategories().map(c=>opt(c,u?.category||prod?.category||'')).join('')+'</select>'
          : (editable?cellEdit(row.code,'category',safe(categoryPathText(m.category,m.name)),topCategory(m.category)):safe(categoryPathText(m.category,m.name)));
        const qtyCell=row.hold
          ? '<strong>'+row.qty+'</strong><small class="hold-row-qty">挂单件数</small>'
          : '<span class="scan-qty-step"><button type="button" data-action="scan-qty-minus" data-id="'+safe(row.time)+'" aria-label="这一行少一件">−</button>'+cellEdit(row.time,'rowqty','<strong>'+(row.qty||1)+'</strong>',row.qty||1)+'<button type="button" data-action="scan-qty-plus" data-id="'+safe(row.time)+'" aria-label="这一行多一件">＋</button></span>';
        const ops=row.hold
          ? (row.status==='pending'?btn('核实挂单','holds','','small-btn hold-row-btn'):btn('查看挂单','holds','','small-btn'))
          : editing
            ? btn('保存','scan-inline-save',row.time,'small-btn primary')+btn('取消','scan-inline-cancel','','small-btn')
            : (editable?btn('改信息',row.unknown?'scan-inline-open':'product-edit',row.unknown?row.time:row.code,'small-btn'):'')+btn('删除','scan-row-delete',row.time,'small-btn scan-row-del');
        return '<tr class="scan-row '+st.cls+(row===latest?' latest':'')+(row.time===scanFlashTime?' scan-flash':'')+'"><td class="scan-row-idx">'+(rowIdx+1)+'</td><td class="scan-row-code"><figure class="table-barcode">'+barcodeFigure(row.code)+'</figure></td><td class="code">'+(editable?cellEdit(row.code,'style',safe(prod?.style||u?.style||'—'),prod?.style||u?.style||''):safe(prod?.style||u?.style||'—'))+'</td><td>'+nameCell+'</td><td>'+catCell+'</td><td class="num">'+(editable&&prod?cellEdit(row.code,'expected',row.book??'—',row.book??''):(row.book??'—'))+'</td><td class="num">'+qtyCell+'</td><td><button type="button" class="scan-state '+st.cls+'" data-action="scan-state" data-id="'+st.cls+'" aria-pressed="'+String(scanStateFilter===st.cls)+'" title="点状态只看这类，再点取消">'+st.label+'</button>'+(row.hold?'':'<small class="scan-cum-small">'+(()=>{const cum=row.cumulative||row.qty||1;if(row.book==null)return '累计 '+cum+' / 账面 —';const d=row.book-cum;return '累计 '+cum+' / 账面 '+row.book+(d>0?'，还差 '+d:d<0?'，超 '+(-d):'，已扫齐');})()+'</small>')+'</td><td class="scan-row-time">'+safe(String(row.time||'').slice(11,19))+'</td><td class="scan-row-ops">'+ops+'</td></tr>';
      }).join('')
      +'</tbody></table></div>'
    : '<div class="scan-table-wrap"><table class="scan-table"><thead><tr><th>序号</th><th>条码</th><th>款号</th><th>品名</th><th>品类</th><th class="num">账面数量</th><th class="num">本次数量</th><th>状态</th><th>时间</th><th>操作</th></tr></thead><tbody><tr><td colspan="10" class="empty">'+(all.length?'这个筛选下暂时没有扫码记录':'还没扫。扫码枪扫一件，这里就多一行；挂的单也会显示在这里。')+'</td></tr></tbody></table></div>';
  scanFlashTime='';/* 只闪录入后第一次渲染，后续搜索/筛选重渲染不重复闪 */
  return chips+body;
}

function adjustScanRow(row,delta){
  if(!delta)return true;
  if(stock.rounds?.at(-1)?.end)return false;
  if(row.unknown){const u=(stock.pending??[]).find(x=>x.code===row.code);if(!u)return false;const q=(u.qty||0)+delta;if(q<0||q>99999)return false;u.qty=q;if(!u.qty)stock.pending=stock.pending.filter(x=>x!==u);return true;}
  const prod=products.find(x=>x.code===row.code);if(!prod)return false;
  const r=stock.rounds?.at(-1);if(!r)return false;r.scanCounts??={};const c=(r.scanCounts[prod.id]||0)+delta;if(c<0||c>99999)return false;
  if(c)r.scanCounts[prod.id]=c;else delete r.scanCounts[prod.id];
  if(stock.ledger)return true;
  stock.unassigned??={};let v=(stock.unassigned[prod.id]||0)+delta;
  if(v<0){
    // 第 8 条：减少数量涉及未知货位时不擅自扣指定货位；仅扣未分配数并标记货位待核
    const need=-v;
    v=0;
    stock.pendingLocationReview??={};
    stock.pendingLocationReview[prod.id]=(Number(stock.pendingLocationReview[prod.id])||0)+need;
    stock.logs.unshift({id:prod.id,zone:null,mode:'note',from:'货位数量待核',to:'减少 '+need+' 件涉及已分配货位，请到实际库存/卖场核对，未自动扣除指定货位',time:new Date().toISOString()});
  }
  if(v>99999)return false;
  stock.unassigned[prod.id]=v;return true;
}
/* 直接把“本轮实盘”改成某个总数时，让扫码行合计跟总数一致；多出来的写一条调账行，少的从最新行扣 */
function normalizeScanRowsToTotal(code,total){
  const target=Math.max(0,Math.min(99999,Number(total)||0));
  const rows=stock.scanRows??[];const prod=products.find(x=>x.code===code);if(!prod)return;
  const list=rows.filter(r=>!r.hold&&!r.unknown&&r.code===code);
  if(!list.length){
    if(target>0)rows.unshift({time:new Date().toISOString(),code,qty:target,cumulative:target,book:roundExpected(stock,prod),name:prod.name,category:stock.productCategories?.[prod.id]||prod.category,cumulative:target,unknown:false,manual:true});
    return;
  }
  let sum=list.reduce((n,r)=>n+(r.qty||1),0);
  if(target<sum){
    for(const row of list){if(target>=sum)break;const take=Math.min(row.qty||1,sum-target);row.qty=(row.qty||1)-take;sum-=take;if(row.qty<=0){const i=rows.indexOf(row);if(i>=0)rows.splice(i,1);}}
  }else if(target>sum){
    list[0].qty=(list[0].qty||1)+(target-sum);
  }
  recalibrateScanRows(code);
}
/* 示例模式也记本轮实盘：实际库存照旧累加，本轮扫码数单独记进 round.scanCounts */
function addRoundScanCount(p,n){
  if(stock.ledger)return;
  const r=stock.rounds.at(-1);if(!r)return;
  r.scanCounts??={};r.scanCounts[p.id]=(r.scanCounts[p.id]||0)+n;
}
function recalibrateScanRows(code){
  /* 同码各行累计按时间顺序重算，改删后状态自动校准；累计=本轮实盘总数（含扫码前已录），不只算扫码行 */
  const rows=(stock.scanRows??[]).filter(r=>r.code===code).slice().reverse();
  const prod=products.find(x=>x.code===code);
  const total=prod?(Stock.roundCount(stock,prod.id)??0):((stock.pending??[]).find(x=>x.code===code)?.qty??0);
  const rowSum=rows.reduce((n,r)=>n+(r.qty||1),0);let cum=Math.max(total,rowSum)-rowSum;
  for(const r of rows){cum+=r.qty||1;r.cumulative=cum;}
}
function scanSummaryView(){
  const rows=stock.scanRows??[];
  const unknown=(stock.pending??[]).length;
  const diffs=Store.sync(stock).items.filter(o=>o.r[0]!=='相符').length;
  return '<div class="scan-summary"><span>已扫记录 <b>'+rows.length+'</b> 行</span><span class="'+(unknown?'scan-summary-red':'')+'">陌生商品 <b>'+unknown+'</b> 款</span><span>和账面不一样 <b>'+diffs+'</b> 款</span>'+btn('去差异对账看多了少了','reconciliation','','scan-recon-link')+'</div>';
}
function scanQuantityChart(row){
  const counted=row?.cumulative??null,book=row?.book??null;
  const max=Math.max(1,counted??0,book??0);
  const bar=(name,value,cls)=>'<div class="scan-bar-line"><span>'+name+'</span><div class="scan-bar-track"><i class="'+cls+'" style="width:'+((value??0)*100/max)+'%"></i></div><b>'+(value??'—')+'</b></div>';
  const tag=row?scanRowStatus(row).label:'等待扫码';
  return '<section class="scan-panel-metrics" aria-label="实盘／账面对比"><div class="scan-metric-heading"><strong>实盘／账面对比</strong><small>'+safe(tag)+'</small></div>'+bar('本轮实盘',counted,'counted')+bar('账面库存',book,'book')+'</section>';
}
function scanCategoryChart(){
  const latest=new Map();
  for(const r of stock.scanRows??[])if(!latest.has(r.code))latest.set(r.code,r);
  const byCat=new Map();
  for(const r of latest.values()){
    const sku=scanRowMeta(r),key=categoryPathText(sku.category).split(/\s*[›\/＞]\s*/)[0]||'未填品类';
    byCat.set(key,(byCat.get(key)||0)+(r.cumulative||0));
  }
  const rows=[...byCat].sort((a,b)=>b[1]-a[1]),total=rows.reduce((n,r)=>n+r[1],0)||1;
  return '<section class="scan-panel-metrics scan-category-chart" aria-label="分类分布"><div class="scan-metric-heading"><strong>分类分布</strong><small>按本轮扫码件数</small></div>'+
    (rows.length?'<div class="scan-distribution">'+rows.map(([name,n],i)=>'<i class="segment-'+i%6+'" style="width:'+(100*n/total)+'%" title="'+safe(name+' '+n+' 件')+'"></i>').join('')+'</div><div class="scan-distribution-labels">'+rows.map(([name,n],i)=>'<span><i class="segment-'+i%6+'"></i>'+safe(name)+' <b>'+n+'</b></span>').join('')+'</div>':'<p class="muted">扫码后显示各品类件数</p>')+'</section>';
}
function checkoutView(){
  const orders=openHolds();
  const round=stock.rounds?.at(-1);
  const isIdle=!round||round.phase==='idle';
  const locked=isIdle||!!(round?.end||round?.voided||round?.archived);
  const paused=!!(!locked&&round?.paused);
  const phase=isIdle?'idle':(round?.phase||'scanning');
  const syncItems=isIdle?[]:(Store.sync(stock)?.items||[]);
  const physicalKnown=syncItems.filter(o=>o.r[3]!=null&&topCategory(o.r[2])!=='服务项');
  const scannedCount=physicalKnown.filter(o=>o.r[4]!=null).length;
  const unscannedCount=Math.max(0,physicalKnown.length-scannedCount);
  const covPct=physicalKnown.length?Math.round(100*scannedCount/physicalKnown.length):0;

  let statusBanner='';
  if(isIdle){
    statusBanner=`<div class="scan-paused-banner is-frozen"><span>当前无进行中盘点，请前往「账面库存」导入 Excel 或点顶部「新建盘点」开始。</span>${btn('去账面库存','ledger','','primary')}</div>`;
  }else if(round?.end||round?.voided||round?.archived){
    statusBanner=`<div class="scan-paused-banner is-frozen"><span>本轮已结束并归档，扫码录入已锁定。</span>${btn('查看盘点记录','records','','primary')}</div>`;
  }else if(paused){
    statusBanner=`<div class="scan-paused-banner"><span><strong>本轮已暂停</strong>${round.pausedAt?' · 暂停于 '+safe(round.pausedAt):''} · 当前进度已保留，暂停期间不接收扫码录入。</span>${btn('继续盘点','round-resume','','primary')}</div>`;
  }

  const phaseBar=!isIdle&&!locked&&!paused?`<div class="scan-phase-bar${phase==='reviewing'?' is-reviewing':''}">
    <div class="scan-phase-stats">
      <span class="nav-state-chip${phase==='reviewing'?' is-paused':' is-demo'}">${phase==='reviewing'?'核对阶段':'扫码阶段'}</span>
      <span>扫描覆盖 <b>${scannedCount} / ${physicalKnown.length}</b> SKU（${covPct}%）</span>
      <span>未扫码 <b class="${unscannedCount?'warn-text':''}">${unscannedCount}</b> SKU</span>
      <span class="scan-phase-track"><i style="width:${covPct}%"></i></span>
    </div>
    <div class="scan-phase-actions">
      ${phase==='scanning'
        ?`<button type="button" class="finish-scan-btn" data-action="finish-scan-phase">我扫完了</button>`
        :`<button type="button" data-action="resume-scan-phase">继续补扫</button>${btn('去差异对账核对','reconciliation','','primary')}`}
    </div>
  </div>`:'';

  const pauseBtn=(!locked&&!paused&&!isIdle)?btn('暂停本轮','round-pause','','quiet pause-round-btn'):'';
  const disabledAttr=(locked||paused)?'disabled':'';
  const form=`<form class="scan-main-form" id="scan-form"><label class="scan-input-label" for="barcode">条码</label><input id="barcode" class="scan-main-input" inputmode="numeric" autocomplete="off" maxlength="40" required autofocus ${disabledAttr} placeholder="${isIdle?'请先导入账面或新建盘点':paused?'已暂停，点上方「继续盘点」恢复录入':locked?'本轮已冻结，不可录入':'扫码枪扫这里，或输入条码按回车'}"><button class="primary scan-main-btn" ${disabledAttr}>记一行</button></form>`;
  const svcItems=serviceItems(),svcPending=servicePendingCount();
  const serviceBtn=svcItems.length?'<button type="button" class="service-main-btn'+(svcPending?' has-pending':'')+'" data-action="service-open" title="服务项不用扫码，点开填实盘数量">服务项处理'+(svcPending?'<span class="hold-count-badge">'+svcPending+'</span>':'')+'</button>':'';
  const holdBtn=orders?'<button type="button" class="hold-main-btn has-pending" data-action="holds" title="有挂单等着核实，点开处理">挂单未核实<span class="hold-count-badge">'+orders+'</span></button>':'<button type="button" class="hold-main-btn" data-action="holds" title="先拿货、后开单时用">新建挂单</button>';
  const workRow='<div class="scan-work-row">'+form+scanTalkPhoto()+holdBtn+serviceBtn+pauseBtn+'</div>';
  const multiActiveWarn=stock.activeRoundWarning?`<div class="scan-paused-banner is-frozen"><span>${safe(stock.activeRoundWarning)}</span>${btn('去盘点记录核对','records','','primary')}</div>`:'';
  return multiActiveWarn+statusBanner+phaseBar+'<section class="scan-compact-log" aria-label="本轮扫码记录">'+scanRowsView()+'</section>'
    +'<div class="scan-compact-input scan-hero">'+workRow+'</div>';
}
function applyScanEditToProduct(p){
  const f=ensureScanEdit(),changes=[];
  const retail=Number(f.retail),cost=f.cost===''?null:Number(f.cost);
  if(!String(f.name).trim()||f.retail===''||!Number.isFinite(retail)||retail<0||(cost!==null&&(!Number.isFinite(cost)||cost<0)))return null;
  const next={brand:String(f.brand).trim(),scanName:String(f.name).trim(),category:f.category,retail,cost};
  next.name=p.scanName||missing?[next.brand,next.scanName].filter(Boolean).join(' '):next.scanName;
  for(const k of ['brand','name','category','retail','cost'])if(String(p[k]??'')!==String(next[k]??''))changes.push(k+'：'+(p[k]??'—')+' → '+next[k]);
  Object.assign(p,next);
  stock.productCategories??={};stock.productCategories[p.id]=next.category;
  const cat=stock.catalog.find(o=>o.id===p.id);if(cat&&cat!==p)Object.assign(cat,next);
  scanEditDirty=false;
  if(changes.length)stock.logs.unshift({id:p.id,mode:'note',from:'扫码框修改产品信息（不改本轮冻结实际库存价）',to:changes.join('；'),time:new Date().toISOString()});
  return p;
}
let scanNotice=null;
function suggestOver(){
  const p=item(draft?.id),node=$('scan-over');if(!p||!node)return;
  const input=Stock.quantity(draft.qty),adjusted=roundExpected(stock,p);
  const total=(Stock.roundCount(stock,p.id)??0)+(input??0);
  node.hidden=adjusted==null||input===null||total<=adjusted;
  node.innerHTML=`<span class="status-chip over">超账面</span> 本轮累计已录 ${total} 件也超过账面数量 ${adjusted} 件。请核对数量。`;
}
async function importOldScan(file){
  if(!file)return;
  const round=stock.rounds?.at(-1);
  if(!round){flash('还没有盘点轮次。',true);return;}
  if(round.end||round.voided||round.archived){flash('本轮已结束并冻结，不能导入扫码；请同步后开启下一轮。',true);return;}
  if(round.paused){flash('本轮已暂停，请先点击「继续盘点」后再导入扫码表。',true);return;}
  let sheet;
  try{sheet=await readScanSheet(file)}catch(e){flash('导入旧扫码表失败：'+e.message,true);return;}
  const rows=sheet.rows.slice(sheet.header+1).map(r=>String(r[sheet.codeCol]??'').trim()).filter(Boolean);
  if(!rows.length){flash('扫码表没有可导入的条码。',true);return;}
  const counts=new Map();for(const code of rows)counts.set(code,(counts.get(code)||0)+1);
  const fingerprint=file.name+'|'+rows.length+'|'+[...counts.entries()].sort().map(([c,n])=>c+':'+n).join(',');
  round.scanImports??=[];
  if(round.scanImports.some(x=>x.fingerprint===fingerprint)){flash('这张扫码表已经导入过，不会重复累计。',true);return;}
  const existing=Object.values(round.scanCounts||{}).reduce((n,v)=>n+(Number(v)||0),0)+(stock.scanRows||[]).reduce((n,r)=>r.hold?0:n+(r.qty||1),0);
  if(existing&&!window.confirm('本轮已有 '+existing+' 条扫码/实盘记录；导入旧扫码表会用它替换本轮实盘和扫码行，确认继续？'))return;
  round.scanCounts={};round.scans=0;stock.scanRows=[];stock.pending=[];
  let imported=0,unknown=0,skippedService=0;
  for(const [code,n] of counts){
    const p=Stock.match(code);
    if(p&&isServiceProduct(p)){skippedService+=n;continue;}
    if(p){
      for(let i=0;i<n;i++){
        const row=Stock.recordRoundScan(stock,p.id,1);if(!row)continue;
        const total=Stock.roundCount(stock,p.id)??0;
        recordScanRow({qty:1,code:p.code,name:p.name,category:stock.productCategories?.[p.id]||p.category,cumulative:total,book:roundExpected(stock,p),unknown:false,logTime:row.time});
        imported++;
      }
    }else{
      for(let i=0;i<n;i++){
        let u=(stock.pending||[]).find(x=>x.code===code);
        if(!u){Stock.deferCode(stock,code,1);u=(stock.pending||[]).find(x=>x.code===code);}
        else u.qty=(u.qty||0)+1;
        if(u){recordScanRow({qty:1,code,name:u.name||'',category:u.category||'未填品类',cumulative:u.qty,book:null,unknown:true});imported++;unknown++;}
      }
    }
  }
  const snapImp=snapshotStock();
  round.scanImports.push({fingerprint,name:file.name,time:new Date().toISOString(),rows:imported});
  round.events.push({time:new Date().toISOString(),text:'导入旧扫码表 '+file.name+' · '+imported+' 行'+(unknown?' · 陌生 '+unknown:'')+(skippedService?' · 跳过服务项 '+skippedService:'')});
  Store.sync(stock);
  if(!save()){restoreStock(snapImp);return;}
  renderScanner();renderFloor();focus('barcode');
  flash('已导入旧扫码表 '+imported+' 行；实盘已按表更新'+(unknown?'；陌生商品 '+unknown+' 件单列':'')+(skippedService?'；服务项 '+skippedService+' 行需单独处理':''),false,true);
}
function beginScan(code){
  code=String(code||'').trim();if(!code)return;
  if(!/^[a-zA-Z0-9._-]{2,40}$/.test(code)||/^9{3,}$/.test(code)){flash('条码需 2–40 位字母/数字/._-，不能是全 9 占位码。',true);return;}
  const curRd=stock.rounds?.at(-1);
  if(curRd?.end||curRd?.voided||curRd?.archived){flash('本轮已结束并冻结；同步实际库存后可开启下一轮。',true);return;}
  if(curRd?.paused){flash('本轮已暂停，请先点击「继续盘点」后再扫码。',true);return;}
  if(scanEditDirty&&(draft||missing)&&!window.confirm('右边产品信息改过还没保存。扫下一件会放弃修改，确定继续吗？（先点「保存信息」可保存）'))return; if(draft||missing)scanEditDirty=false;
  scanNotice=null;
  const p=Stock.match(code);
  if(!p){
    const snapU=snapshotStock();
    let pending=stock.pending.find(u=>u.code===code);
    if(pending){if(pending.qty>=99999){flash('数量超出范围。',true);return;}pending.qty++;}
    else{Stock.deferCode(stock,code,1);pending=stock.pending.find(u=>u.code===code);}
    stock.logs.unshift({zone:null,code,qty:1,mode:'unmatched',time:new Date().toISOString()});
    recordScanRow({qty:1,code,name:pending.name||'',category:pending.category||'未填品类',note:pending.note||'',cumulative:pending.qty,book:null,unknown:true});
    if(!save()){restoreStock(snapU);return;}
    // 第 1 条：陌生商品扫码后不再弹出额外常驻补信息框；如需补录可点列表中「改信息」
    missing='';draft=null;scanNotice={type:'unmatched',text:code+' 是陌生商品·待补信息，已记累计 '+pending.qty+' 件（可点列表中「改信息」补录）'};
    if(page!=='scan')show('scan');showScanner();focus('barcode');
    flash('陌生商品已记一行 · 累计 '+pending.qty+' 件（可点「改信息」补录，不会重复计数）',true,false);return;
  }
  if(isServiceProduct(p)){draft=null;missing='';if(page!=='scan')show('scan');showScanner();showServicePanel();flash('「'+p.name+'」是服务项，不用扫码，在服务项处理里填实盘数量');return;}
  missing='';
  const snapScan=snapshotStock();
  const row=stock.ledger?Stock.recordRoundScan(stock,p.id,1):Stock.recordUnassigned(stock,p.id,1,unassigned(stock,p.id)?'append':'scan');
  if(!row){flash('数量超出范围。',true);return;}
  addRoundScanCount(p,1);
  const total=Stock.roundCount(stock,p.id)??0,expected=roundExpected(stock,p);
  recordScanRow({qty:1,code:p.code,name:p.name,category:stock.productCategories?.[p.id]||p.category,cumulative:total,book:expected,unknown:false,logTime:row.time});
  if(!save()){restoreStock(snapScan);return;}
  draft={id:p.id,qty:1,repeat:false};scanEdit=scanEditFromProduct(p);scanEditKey='id:'+p.id;scanEditDirty=false;
  scanNotice=expected!=null&&total>expected?{type:'over',text:`${p.name}累计已录 ${total} 件，超过账面 ${expected} 件，已进差异对账。`}:null;
  undoRows=[row];
  if(page!=='scan')show('scan');showScanner();focus('barcode');
  flash(`已记一行 · ${p.name} 累计 ${total} · 账面 ${expected??'—'}`,false,true);
}
function submitScan(action){
  if(!draft)return;
  const snapSub=snapshotStock();
  const row=stock.ledger?Stock.recordRoundScan(stock,draft.id,draft.qty):Stock.recordUnassigned(stock,draft.id,draft.qty,unassigned(stock,draft.id)?'append':'scan');
  if(!row){flash('请输入 1 到 99999 件，并核对录入方式。',true);return;}
  const p=item(draft.id);addRoundScanCount(p,Number(draft.qty)||1);
  const total=Stock.roundCount(stock,p.id)??0,expected=roundExpected(stock,p);
  recordScanRow({qty:Number(draft.qty)||1,code:p.code,name:p.name,category:stock.productCategories?.[p.id]||p.category,cumulative:total,book:expected,unknown:false,logTime:row.time});
  if(!save()){restoreStock(snapSub);return;}
  scanNotice=expected!=null&&total>expected?{type:'over',text:`${p.name}累计已录 ${total} 件，超过账面 ${expected} 件，已进差异对账。`}:null;
  undoRows=[row];draft=null;resetScanEdit();renderScanner();renderFloor();focus('barcode');flash(`已手动追加，本轮累计 ${total} 件`,false,true);
}

function openDialog(html){
  if(!detail.open){backFromDialog=document.activeElement;detail.innerHTML=html;detail.showModal();}
  else detail.innerHTML=html;
  focus('detail-title');
}
function openDetails(id,product=''){
  if(!shelves.includes(id))return;
  if(zone!==id&&!selectZone(id))return;
  detailZone=id;selectedItem=product;edit='';areaSelection.clear();rangeAnchor='';renderDetails();
}

function areaActions(){
  if(edit)return '';
  return `${selectedItem?btn('改数量','edit',selectedItem,'primary'):''}
    ${selectedItem&&count(stock,selectedItem,detailZone)>0?btn('转移','transfer',selectedItem):''}
    ${btn('区域记录','area-records',detailZone)}${btn('在实际库存查看','filter-zone',detailZone)}`;
}

function renderDetails(){
  const id=detailZone;
  const rows=products.filter(p=>locations(stock,p).includes(id)).map((p,idx)=>{
    const n=count(stock,p.id,id),expected=expectedAt(stock,p,id);
    const diff=expected===null?'缺本区实盘数':n===null?'待定':signed(n-expected);
    const entry=`<form id="edit-form" class="entry"><label>本区账面库存<input id="edit-qty" class="quantity" inputmode="numeric" maxlength="5" value="${n??''}" required></label>
      <button class="primary">保存</button>${btn('取消','cancel-edit')}</form>`;
    return `<tr data-sku="${p.id}" class="${selectedItem===p.id?'selected-row':''}">
      <td class="stock-check"><span class="stock-row-number">${idx+1}</span></td>
      <td class="barcode-cell"><figure class="table-barcode">${barcodeFigure(p.code)}</figure></td><td>${cellEdit(p.id,'name',safe(p.name),p.name)} ${btn('改信息','product-edit',p.id,'quiet small-btn')}<small class="meta">${p.id} · ${safe(p.code)}</small>${priceTag(p,totals(stock,p).amount)}</td>
      <td class="num">${expected===null?'—':number(expected)}</td>
      <td class="num">${edit===p.id?entry:number(n)}</td>
      <td class="num ${expected===null||n===null?'muted':''}">${diff}</td></tr>`;
  }).join('');
  openDialog(`<div class="dialog-head"><div><h1 id="detail-title" tabindex="-1">${name(id)} · 区域库存</h1>
    <small class="drag-tip">拖商品行移货</small></div>${btn('关闭','close-detail')}</div>
    <div class="dialog-body"><div class="table-wrap"><table id="area-grid">
    <thead><tr><th class="stock-check">序号</th>
    <th>条码</th><th>品名</th><th class="num">本区实盘</th><th class="num">本区账面数量</th><th class="num">本区差异</th></tr></thead>
    <tbody>${rows}</tbody></table></div></div>
    <div class="dialog-actions" id="area-actions">${areaActions()}</div>`);
}
function openLocations(p){
  detailZone=null;
  const counted=countedLocations(p);
  const choices=counted.length?counted:locations(stock,p);
  if(choices.length===1){selectZone(choices[0],true);return;}
  openDialog(`<div class="dialog-head"><h1 id="detail-title" tabindex="-1">选择货位</h1>${btn('关闭','close-detail')}</div><div class="dialog-body"><p>${title(p)}</p><div class="location-list">${choices.map(id=>btn(`${name(id)} · ${number(count(stock,p.id,id))}`,'inventory-locate-zone',id)).join('')}</div></div>`);
}
detail.addEventListener('cancel',e=>{
  if(edit){e.preventDefault();edit='';renderDetails();}
  else if(detailZone&&areaSelection.size){e.preventDefault();areaSelection.clear();refreshSelection('area');}
});
detail.addEventListener('close',()=>{
  if(detail.open)return;
  detailZone=null;edit='';areaSelection.clear();
  if(backFromDialog?.isConnected)backFromDialog.focus({preventScroll:true});
});

const holdStatus={pending:'未核实',applied:'已计入',billed:'已补单',cancelled:'已取消'};
function holdName(h){return item(h.id)?.name||h.name||'商品';}
function showHolds(){
  const list=stock.holds??[];
  const rows=list.map(h=>{
    const ops=h.status==='pending'
      ? `<span class="hold-ops">${btn('已经扫过了','hold-apply-yes',h.ref,'hold-yes')}${btn('还没扫，算进本轮','hold-apply-no',h.ref,'hold-no')}${btn('取消','hold-cancel',h.ref,'quiet hold-cancel-btn')}</span>`
      : h.status==='applied'?btn('登记京东已补单','hold-billed',h.ref,'quiet small-btn'):'';
    return `<li><div class="hold-info"><strong>${safe(holdName(h))} · ${h.qty} 件</strong><small class="meta">${h.ref} · ${holdStatus[h.status]}${h.zone?` · ${name(h.zone)}`:h.status==='applied'?' · 未放置区域':''}${h.note?` · ${safe(h.note)}`:''}</small></div>${ops}</li>`;
  }).join('');
  openDialog(`<div class="dialog-head hold-head"><div><h1 id="detail-title" tabindex="-1">临时挂单</h1><small>客人先拿走了、还没开单的货，先记在这里，免得盘点对不上。</small></div>${btn('关闭','close-detail')}</div><div class="dialog-body hold-body"><form class="entry hold-create" id="hold-create"><label class="barcode">商品<input id="hold-product-input" name="product" list="hold-products" required placeholder="搜品名或条码，搜不到直接写名字" autocomplete="off"><datalist id="hold-products">${products.map(p=>`<option value="${safe(p.id)} ${safe(p.name)} ${safe(p.code)}"></option>`).join('')}</datalist></label><label>数量<input class="quantity" name="amount" inputmode="numeric" maxlength="5" value="1"></label><label>备注<input name="note" maxlength="80" placeholder="可不填"></label><button class="primary">保存挂单</button></form><p id="hold-create-error" class="warn" role="alert"></p><ul class="log hold-list" id="hold-list">${rows||'<li class="muted">暂无挂单记录</li>'}</ul></div>`);
  focus('hold-product-input');
}
/* 服务项单独处理：不用扫码，填实盘数量，保存自动对比，差异进差异页 */
function showServicePanel(){
  const items=serviceItems();
  if(!items.length){flash('账面里没有服务项，不用处理');return;}
  const rows=items.map(p=>{
    const done=serviceProcessed(p),actual=done?(Stock.roundCount(stock,p.id)??totals(stock,p).amount??0):'';
    return `<tr><td>${safe(p.name)}<small class="meta">${safe(p.code)}${p.style?' · 款号 '+safe(p.style):''}</small></td>
      <td class="num">${num(p.expected)}</td>
      <td><span class="service-qty"><button type="button" data-action="service-step" data-id="${safe(p.id)}" data-delta="-1" aria-label="减少">−</button><input data-service-input="${safe(p.id)}" inputmode="numeric" maxlength="5" value="${actual}" placeholder="填实盘数量" aria-label="${safe(p.name)} 实盘数量"><button type="button" data-action="service-step" data-id="${safe(p.id)}" data-delta="1" aria-label="增加">＋</button></span></td>
      <td>${done?'<span class="status-chip done">已处理</span>':'<span class="status-chip partial">未处理</span>'}</td></tr>`;
  }).join('');
  openDialog(`<div class="dialog-head"><div><h1 id="detail-title" tabindex="-1">服务项处理</h1><small class="muted">服务项不用扫码：填实盘数量，保存后自动跟账面对比，不一样自动进差异对账。</small></div>${btn('关闭','close-detail')}</div>
    <div class="dialog-body"><form id="service-form"><div class="table-wrap"><table class="service-table"><thead><tr><th>品名</th><th class="num">账面数量</th><th>实盘数量</th><th>状态</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p id="service-error" class="warn" role="alert"></p>
    <div class="actions"><button type="submit" class="primary">保存并对比</button>${btn('取消','close-detail')}</div></form></div>`);
  document.querySelector('[data-service-input]')?.focus({preventScroll:true});
}
function saveServicePanel(form){
  const round=stock.rounds.at(-1);
  if(round?.end||round?.voided||round?.archived){$('service-error').textContent='本轮已结束并冻结，不能修改服务项。';return;}
  if(round?.paused){$('service-error').textContent='本轮已暂停，请先点击「继续盘点」后再保存。';return;}
  round.scanCounts??={};round.serviceDone??={};
  const entries=[];
  for(const input of form.querySelectorAll('[data-service-input]')){
    const p=item(input.dataset.serviceInput);if(!p)continue;
    const raw=input.value.trim();
    if(raw===''){if(!serviceProcessed(p))continue;entries.push([p,Stock.roundCount(stock,p.id)??0]);continue;}
    const v=Stock.quantity(raw);
    if(v===null){$('service-error').textContent='「'+p.name+'」实盘数量请输入 0 到 99999 的整数。';input.focus();input.select();return;}
    entries.push([p,v]);
  }
  if(!entries.length){$('service-error').textContent='先填至少一项实盘数量再保存。';return;}
  const snapSvc=snapshotStock();
  let same=0,diff=0;
  for(const [p,v] of entries){
    round.scanCounts[p.id]=v;round.serviceDone[p.id]=true;
    stock.logs.unshift({id:p.id,zone:null,before:p.expected,after:v,mode:'service',time:new Date().toISOString()});
    if(v===p.expected)same++;else diff++;
  }
  if(!save()){restoreStock(snapSvc);$('service-error').textContent=Store.lastError()?.message||'保存失败，本次服务项改动没有保存。';return;}
  detail.close();renderScanner();renderFloor();focus('barcode');
  flash('服务项已保存：'+same+' 项和账面一致'+(diff?'，'+diff+' 项不一样，已进差异对账':'')+(servicePendingCount()?'，还剩 '+servicePendingCount()+' 项未处理':'，全部处理完'));
}
const operations={location:"货位对应",undo:'撤销',scan:'扫码录入',append:'追加录入',recount:'重新录入',edit:'修改账面库存',allocate:'分配货位',transfer:'库内转移','hold-create':'保存挂单','hold-apply':'核实计入','hold-billed':'登记京东补单','hold-cancelled':'取消挂单',unmatched:'登记陌生商品',service:'服务项处理',note:'编辑备注',category:'更改品类',rename:'改品名'};
function operationText(r){
  if(r.mode==='undo')return operations[r.original]+' · '+operationText({...r,mode:r.original});
  if(r.mode==='note'||r.mode==='category'||r.mode==='rename')return `${r.from||'—'} → ${r.to||'—'}`;
  if(r.ref)return `${r.ref} · ${r.qty} 件${r.zone?` · ${name(r.zone)}`:''}`;
  if(r.mode==='unmatched')return `${r.qty} 件`;
  if(r.mode==='service')return `账面 ${r.before??'—'} → 实际 ${r.after} 件`;
  if(r.amount)return `${name(r.source)} → ${name(r.zone)} · ${r.amount} 件`;
  return `${name(r.zone)} · ${number(r.before)} → ${number(r.after)}`;
}
function recordZonesOf(r){
  const product=item(r.id);
  const derived=product?(countedLocations(product).find(id=>shelves.includes(id))||(unassigned(stock,product.id)>0?'pending':locations(stock,product).find(id=>shelves.includes(id)))||'pending'):'pending';
  return [...new Set([r.zone,r.source,derived].filter(Boolean))];
}
function roundStats(r,pendingHoldIds=[]){
  const items=r.items||[];
  if(typeof ShishuSummary!=='undefined'){
    const s=ShishuSummary.compute(items,{pendingHoldIds});
    const t=s.totals;
    return {items,skuCount:t.skuCount,styleCount:t.styleCount,book:t.bookQty,actual:t.confirmedActualQty,partialQty:t.partialQty,uncountedSkus:t.uncountedSkus,unknownSkus:t.unknownSkus,servicePendingSkus:t.servicePendingSkus,diffItems:s.rows.filter(x=>x.isConfirmed&&x.diff!==0),netDiff:t.netDiffQty,profit:t.retailDiffKnown,missingRetail:t.missingRetailSkus,pending:t.hasPending||t.missingRetailSkus>0};
  }
  const known=items.filter(o=>o.r[3]!=null);
  const diffItems=items.filter(o=>!['相符','未处理','陌生商品','漏扫','差异待定'].includes(o.r[0]));
  const pending=items.some(o=>['漏扫','陌生商品','未处理','差异待定'].includes(o.r[0]));
  const profit=diffItems.reduce((v,o)=>v+((o.r[4]??0)-(o.r[3]??0))*(o.r[5]||0),0);
  return {items,skuCount:items.length,styleCount:0,book:known.reduce((v,o)=>v+(o.r[3]||0),0),actual:items.reduce((v,o)=>v+(o.r[4]||0),0),partialQty:0,uncountedSkus:0,unknownSkus:0,servicePendingSkus:0,diffItems,netDiff:0,profit,missingRetail:0,pending};
}
function roundStatus(r){return r.voided?'已作废':(r.archived||r.end||r.endedAt)?'已归档':r.paused?'已暂停':r.phase==='reviewing'?'核对中':'进行中'}
function allArchiveEntries(){
  const list=[];
  const curId=stock.archive?.id||'CURRENT';
  const curRounds=(stock.rounds||[]).filter(r=>r&&r.phase!=='idle');
  const hasCur=!!(curRounds.some(r=>(r.items||[]).length||r.source));
  if(hasCur){
    const lastR=curRounds.at(-1);
    const st=lastR?.voided?'已作废':(lastR?.archived||lastR?.end)?'已归档':lastR?.paused?'已暂停':lastR?.phase==='reviewing'?'核对中':'进行中';
    list.push({
      id:curId,isCurrent:true,
      name:stock.archive?.name||(stock.isDemo?'当前盘点（模拟数据）':'当前盘点'),
      date:stock.archive?.date||todayStr(),
      source:stock.ledger?.name||(stock.isDemo?'模拟数据':'未导入'),
      status:st,isDemo:!!stock.isDemo,
      rounds:curRounds,
      scanRows:stock.scanRows||[],
      holds:stock.holds||[],
      catalog:stock.catalog||[],
      productCategories:stock.productCategories||{},
      productNotes:stock.productNotes||{}
    });
  }
  for(const a of (stock.archives||[])){
    const rs=(a.rounds||[]).filter(r=>r&&r.phase!=='idle');
    if(!rs.length)continue;
    const lastR=rs.at(-1);
    const st=rs.every(r=>r.voided)?'已作废':(lastR?.archived||a.archivedAt||lastR?.end)?'已归档':'进行中';
    list.push({
      id:a.id,isCurrent:false,
      name:a.name||'未命名盘点',
      date:a.date||String(a.archivedAt||'').slice(0,10)||'—',
      source:a.ledger?.name||a.source||'历史快照',
      status:st,isDemo:!!a.isDemo,
      rounds:rs,
      scanRows:a.scanRows||[],
      holds:a.holds||[],
      catalog:a.catalog||[],
      productCategories:a.productCategories||{},
      productNotes:a.productNotes||{}
    });
  }
  return list;
}
function findArchiveById(id){return allArchiveEntries().find(a=>String(a.id)===String(id))||null;}
/* 补充整改第 5 条：扁平两级（历史记录列表 → 只读详情），隐藏技术 ID 与中间层 */
function renderRecords(){
  Store.sync(stock);
  const archives=allArchiveEntries();
  const flatRows=[];
  for(const a of archives){
    for(const r of (a.rounds||[]).slice().reverse()){
      flatRows.push({arch:a,round:r});
    }
  }
  const head=(stats,placeholder='搜索盘点名称、日期或来源')=>`<div class="filter-bar" id="records-title" tabindex="-1"><form id="records-search-form" class="page-search" role="search"><input id="records-search-text" type="search" aria-label="搜索盘点记录" value="${safe(recordSearch)}" placeholder="${placeholder}"><button type="submit">搜索</button></form><span class="row-stats">${stats}</span></div>`;
  const statusTabs=`<div class="tab-row record-status-tabs" role="group" aria-label="记录状态筛选"><span class="cat-label">状态</span>${['','进行中','已结束','已归档','已作废'].map(st=>`<button type="button" data-action="record-status-filter" data-id="${safe(st)}" aria-pressed="${recordStatusFilter===st}">${st||'全部状态'}</button>`).join('')}</div>`;
  const catOf=o=>{const c=topCategory(o.r[2]);return c==='未填品类'?'__none__':c;};
  const catRow=list=>ledgerCategoryButtons(list,recordCatFilter,'record-cat',catOf);
  const itemsOf=r=>(r.items||[]).filter(o=>!recordCatFilter||catOf(o)===recordCatFilter);
  const rq=recordSearch.toLowerCase();

  // 第2层：只读详情（6个子标签页，无技术 ID）
  const activeArch=selectedArchiveId?findArchiveById(selectedArchiveId):null;
  const selRound=activeArch?(activeArch.rounds||[]).find(r=>String(r.id)===String(selectedRoundId)):null;
  if(activeArch&&selRound){
    const pendingHoldIds=(activeArch.holds||[]).filter(h=>h.status==='pending').map(h=>h.id);
    const frozenCat=recordCatFilter==='__none__'?'未填品类':recordCatFilter;
    const stText=roundStatus(selRound);
    const scanLogs=selRound.frozenScanRows||(!activeArch.isCurrent?activeArch.scanRows:(selRound===stock.rounds?.at(-1)?(stock.scanRows||[]):[]));
    const fullItems=selRound.items||[];
    const matchText=o=>!rq||[o.code,o.style,o.r[1],o.r[2],o.r[9]].some(v=>String(v||'').toLowerCase().includes(rq));
    const filteredItems=itemsOf(selRound).filter(matchText);
    const sum=typeof ShishuSummary!=='undefined'?ShishuSummary.compute(fullItems,{category:frozenCat,query:recordSearch,pendingHoldIds,sortBy:recordSumSort,sortDir:recordSumDir}):null;
    const st=roundStats({...selRound,items:filteredItems},pendingHoldIds);
    const readOnlyNote=`<div class="record-readonly-banner${selRound.voided?' is-void':''}"><strong>只读历史快照</strong><span>展示归档时的原始账面、实盘、价格、品类与备注，不受后续修改影响。</span>${selRound.voidReason?`<span class="void-reason-chip">作废原因：${safe(selRound.voidReason)}</span>`:''}</div>`;
    const subTabs=[['summary','商品汇总'],['full','完整盘点表'],['diff','差异明细'],['book','账面快照'],['scans','扫码流水'],['events','操作记录']];
    const subTabBar=`<div class="record-subtabs" role="tablist" aria-label="记录详情子视图">${subTabs.map(([k,label])=>`<button type="button" role="tab" aria-selected="${recordTab===k}" data-action="record-tab" data-id="${k}">${label}</button>`).join('')}</div>`;
    let tabBody='';
    if(recordTab==='summary'&&sum){
      tabBody=ShishuSummary.renderSummaryTableHtml(sum,{sortBy:recordSumSort,sortDir:recordSumDir,clickable:true});
    }else if(recordTab==='full'||recordTab==='diff'){
      const list=filteredItems.filter(o=>{
        if(recordTab==='diff'){const [k,, ,e,a]=o.r;return k!=='相符'&&!(e==null&&a==null);}
        return true;
      });
      const trs=list.map(o=>{
        const [kind,titleText,cat,book,actual,retail,cost,hint,mark,note]=o.r;
        const isUnknown=kind==='陌生商品'||book==null;
        const unverified=isUnknown||kind==='未处理'||kind==='差异待定'||kind==='未盘'||kind==='漏扫'||actual==null;
        const diff=unverified?null:actual-book;
        const diffLabel=diff==null?(isUnknown?'不计盈亏':'待定'):(diff>0?'+':'')+diff;
        const moneyLabel=diff==null?(isUnknown?'不计盈亏':'待定'):retail==null?'待定（缺价）':Store.cash(diff*retail);
        const costLabel=diff==null?(isUnknown?'不计盈亏':'待定'):cost==null?'待定（缺价）':Store.cash(diff*cost);
        return `<tr><td><span class="flag">${safe(kind)}</span></td><td class="barcode-cell"><figure class="table-barcode">${barcodeFigure(o.code)}</figure></td><td class="code">${safe(o.style||'—')}</td><td title="${safe(titleText)}">${safe(titleText)}</td><td>${safe(categoryPathText(cat,titleText))}</td><td class="num">${book??'—'}</td><td class="num">${actual??'未盘'}</td><td class="num ${diff>0?'gain':diff<0?'loss':''}">${diffLabel}</td><td class="num">${retail==null?'缺价':Store.cash(retail)}</td><td class="num ${diff>0&&retail!=null?'gain':diff<0&&retail!=null?'loss':''}">${moneyLabel}</td><td class="num">${costLabel}</td><td>${mark==='特别标注'?'<span class="special-on">★ 特别标注</span>':'—'}</td><td>${safe(note||'—')}</td></tr>`;
      }).join('');
      tabBody=trs?`<div class="table-wrap records-readonly-table"><table><thead><tr><th>状态</th><th>条码</th><th>款号</th><th>品名</th><th>品类</th><th class="num">账面</th><th class="num">实盘</th><th class="num">确认差异</th><th class="num">零售价</th><th class="num">差异金额</th><th class="num">差异成本</th><th>标注</th><th>备注</th></tr></thead><tbody>${trs}</tbody></table></div>`:'<p class="empty">当前筛选下没有记录</p>';
    }else if(recordTab==='book'){
      const list=filteredItems.filter(o=>o.r[3]!=null);
      const trs=list.map(o=>{
        const [,titleText,cat,book,,retail,cost,,,note]=o.r;
        return `<tr><td class="barcode-cell"><figure class="table-barcode">${barcodeFigure(o.code)}</figure></td><td class="code">${safe(o.style||'—')}</td><td title="${safe(titleText)}">${safe(titleText)}</td><td>${safe(categoryPathText(cat,titleText))}</td><td class="num">${book}</td><td class="num">${retail==null?'缺价':Store.cash(retail)}</td><td class="num">${cost==null?'缺价':Store.cash(cost)}</td><td>${safe(note||'—')}</td></tr>`;
      }).join('');
      tabBody=trs?`<div class="table-wrap records-readonly-table"><table><thead><tr><th>条码</th><th>款号</th><th>品名</th><th>品类</th><th class="num">冻结账面</th><th class="num">冻结零售价</th><th class="num">冻结进货价</th><th>备注</th></tr></thead><tbody>${trs}</tbody></table></div>`:'<p class="empty">当前筛选下没有账面快照</p>';
    }else if(recordTab==='scans'){
      const rows=(scanLogs||[]).filter(r=>!rq||[r.code,r.name,r.category].some(v=>String(v||'').toLowerCase().includes(rq))).map(r=>`<tr><td>${safe(r.time||'—')}</td><td class="code">${safe(r.code||'—')}</td><td>${safe(r.name||'陌生商品·待补信息')}</td><td>${safe(r.category||'未填品类')}</td><td class="num">${r.qty??1}</td><td class="num">${r.cumulative??'—'}</td><td class="num">${r.book??'—'}</td><td>${r.unknown?'<span class="sum-tag unknown">陌生商品</span>':'正常'}</td></tr>`).join('');
      tabBody=rows?`<div class="table-wrap records-readonly-table"><table><thead><tr><th>时间</th><th>条码</th><th>品名</th><th>品类</th><th class="num">本次</th><th class="num">累计</th><th class="num">账面</th><th>属性</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p class="empty">这一轮没有保存扫码流水明细</p>';
    }else if(recordTab==='events'){
      const evs=(selRound.events||[]).slice().reverse();
      tabBody=evs.length?`<ul class="log">${evs.map(e=>`<li><div><strong>${safe(e.text)}</strong><small class="meta">${safe(e.time)}</small></div></li>`).join('')}</ul>`:'<p class="empty">暂无操作记录</p>';
    }
    const openReconBtn=`<button type="button" data-action="round-reconcile" data-id="${safe(selRound.id)}" data-archive="${safe(activeArch.isCurrent?'':activeArch.id)}">在差异对账打开</button>`;
    const exportBtn=`<button type="button" data-action="round-export-full" data-id="${safe(selRound.id)}" data-archive="${safe(activeArch.id)}">导出六表 (.xlsx)</button>`;
    const dateLabel=(selRound.endedAt||selRound.end||selRound.start||activeArch.date||'—').slice(0,10);
    $('records').innerHTML=
      head(`${safe(activeArch.name)} · 账面 <b>${st.book}</b> 件 · 已确认实盘 <b>${st.actual}</b> 件 · 差异 <b>${st.netDiff>0?'+':''}${st.netDiff}</b> 件`,'搜索品名、款号或条码')+
      `<div class="tab-row records-toolbar">${btn('← 返回历史列表','archive-list')}<span class="record-breadcrumb"><strong>${safe(activeArch.name)}</strong> · ${safe(dateLabel)}</span><span class="nav-state-chip${selRound.voided?' is-void':selRound.paused?' is-paused':selRound.end?' is-frozen':''}">${stText}</span>${activeArch.isDemo?'<span class="nav-state-chip is-demo">模拟数据</span>':''}${exportBtn}${openReconBtn}</div>`+
      readOnlyNote+subTabBar+(recordTab!=='scans'&&recordTab!=='events'?catRow(fullItems):'')+tabBody;
    return;
  }

  // 第1层：扁平历史记录列表（直接点击进只读详情，无技术 ID）
  const visibleFlat=flatRows.filter(({arch,round:r})=>{
    const stText=roundStatus(r);
    if(recordStatusFilter&&!stText.includes(recordStatusFilter))return false;
    const date=(r.endedAt||r.end||r.start||arch.date||'').slice(0,10);
    return !rq||[arch.name,date,stText,r.source,arch.source].some(v=>String(v||'').toLowerCase().includes(rq));
  });
  const rowsHtml=visibleFlat.map(({arch,round:r})=>{
    const pendingHoldIds=(arch.holds||[]).filter(h=>h.status==='pending').map(h=>h.id);
    const st=roundStats(r,pendingHoldIds);
    const date=(r.endedAt||r.end||r.start||arch.date||'—').slice(0,10);
    const stText=roundStatus(r);
    const diffStr=st.netDiff>0?'+'+st.netDiff:String(st.netDiff);
    return `<tr class="round-row" data-round-open="${safe(r.id)}" data-archive-id="${safe(arch.id)}" title="点击查看只读详情">
      <td><strong>${safe(arch.name)}</strong>${arch.isDemo?' <span class="nav-state-chip is-demo">模拟数据</span>':''}${arch.isCurrent?' <span class="nav-state-chip is-frozen">当前</span>':''}${r.voidReason?`<small class="meta warn-text">原因：${safe(r.voidReason)}</small>`:''}</td>
      <td>${safe(date)}</td>
      <td><span class="nav-state-chip${r.voided?' is-void':r.paused?' is-paused':r.end?' is-frozen':''}">${safe(stText)}</span></td>
      <td class="num">${st.book}</td>
      <td class="num">${st.actual}</td>
      <td class="num ${st.netDiff>0?'gain':st.netDiff<0?'loss':''}">${diffStr}${st.uncountedSkus?`<small class="meta warn-text">未盘 ${st.uncountedSkus}</small>`:''}</td>
      <td>${safe(r.source||arch.source||'—')}</td>
      <td><button type="button" data-action="round-record-open" data-archive="${safe(arch.id)}" data-id="${safe(r.id)}">查看详情</button></td>
    </tr>`;
  }).join('');
  $('records').innerHTML=
    head(`共 <b>${flatRows.length}</b> 条盘点记录（点击直接查看只读详情，不含技术编号）`)+
    statusTabs+
    (rowsHtml?`<div class="table-wrap records-flat-table"><table><thead><tr><th>盘点名称</th><th>日期</th><th>状态</th><th class="num">账面件数</th><th class="num">已确认实盘</th><th class="num">确认差异</th><th>来源</th><th>操作</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`:`<div class="empty-guide"><strong>还没有盘点记录</strong><p>完成盘点结束归档后会自动保存在这里。清空五个工作页也不会删除已归档的历史记录。</p><div class="actions">${btn('载入模拟示例数据','load-demo','','primary')}${btn('新建盘点','archive-new')}</div></div>`);
}

// Only the submitted filter survives leaving the search field.
const searchForm=$('search');
searchForm.addEventListener('focusout',e=>{
  if(!searchForm.contains(e.relatedTarget)){
    setTimeout(()=>{if(!searchForm.contains(document.activeElement))searchBox.value='';},0);
  }
});
document.addEventListener('pointerdown',e=>{
  if(!searchForm.contains(e.target))searchBox.value='';
  if(!e.target.closest('#checkout-menu'))closeCheckoutMenu();
});
searchForm.addEventListener('submit',e=>{
  e.preventDefault();
  const value=searchBox.value.trim();
  if(!leaveDraft())return;
  searchBox.value='';
  if(page==='ledger'){
    ledgerQuery=value;
    renderLedger();
    focus('ledger-title');
    return;
  }
  query=value;inventoryTab='all';stockZone='';categoryFilter='';statusFilter='';inventoryPage=1;
  checkedStock.clear();activeStockRow='';pageScroll.inventory=0;
  show('inventory');
  $('stock-grid').querySelector('tr[data-stock-row]')?.focus({preventScroll:true});
  if(!value)focus('inventory-title');
});

document.addEventListener('submit',e=>{
  const f=e.target;
  if(f.id==='ledger-search-form'){e.preventDefault();ledgerQuery=$('ledger-search-text').value.trim();renderLedger();focus('ledger-search-text');return;}
  if(f.id==='records-search-form'){e.preventDefault();recordSearch=$('records-search-text').value.trim();renderRecords();focus('records-search-text');return;}
  if(f.id==='inventory-search'){
    e.preventDefault();query=$('inventory-search-text').value.trim();inventoryPage=1;checkedStock.clear();activeStockRow='';renderInventory();focus('inventory-search-text');return;
  }
  if(f.dataset.noteProduct){e.preventDefault();saveInventoryNote(f);return;}
  if(f.dataset.renameProduct){e.preventDefault();saveRenameProduct(f);return;}
  if(!['scan-form','qty-form','edit-form','unmatched-form','unknown-meta-form','hold-create','stock-edit-form','service-form'].includes(f.id))return;
  e.preventDefault();
  if(f.id==='stock-edit-form'){saveInventoryDialog(f);return;}
  if(f.id==='service-form'){saveServicePanel(f);return;}
  if(f.id==='scan-form'){beginScan($('barcode').value);return;}
  if(f.id==='unknown-meta-form'){storeSku();return;}
  if(f.id==='qty-form'){
    const n=Stock.quantity($('scan-qty').value);if(!n){flash('扫码入库请输入至少 1 件。',true);return;}
    draft.qty=n;submitScan('append');return;
  }
  if(f.id==='unmatched-form'){
    const qty=Stock.quantity($('missing-qty').value);
    if(qty===null){flash('请输入 0 到 99999 的整数。',true);return;}
    const snapUm=snapshotStock();
    if(qty===0){
      stock.pending=stock.pending.filter(u=>u.code!==missing);
      stock.scanRows=(stock.scanRows??[]).filter(r=>!(r.code===missing&&r.unknown));
      if(!save()){restoreStock(snapUm);return;}
      scanNotice=null;missing='';resetScanEdit();renderScanner();renderFloor();focus('barcode');flash('累计数量已改为 0，陌生商品记录已清除');return;
    }
    const existing=stock.pending.find(u=>u.code===missing);
    if(existing)existing.qty=qty;
    else if(!Stock.deferCode(stock,missing,qty)){flash('请核对件数',true);return}
    const latestRow=(stock.scanRows??[]).find(r=>r.code===missing&&r.unknown);
    if(latestRow)latestRow.cumulative=qty;
    if(!save()){restoreStock(snapUm);return;}
    scanNotice={type:'unmatched',text:`${missing} · 累计 ${qty} 件，已记为陌生商品。`};
    missing='';resetScanEdit();renderScanner();renderFloor();focus('barcode');return;
  }
  if(f.id==='hold-create'){
    const d=new FormData(f),raw=String(d.get('product')||'').trim();
    const amountRaw=String(d.get('amount')||'').trim(),amount=amountRaw===''?1:Stock.quantity(amountRaw);
    if(!raw||!amount){$('hold-create-error').textContent='写上品名，数量填 1 到 99999 件。';return;}
    const snapHold=snapshotStock();
    let holdProduct=products.find(p=>raw===p.id||raw.startsWith(p.id+' ')||p.code===raw||p.name===raw);
    if(!holdProduct){const hits=products.filter(p=>p.name.includes(raw)||p.code.includes(raw)||p.id.toLowerCase().includes(raw.toLowerCase()));if(hits.length===1)holdProduct=hits[0];}
    if(!holdProduct){
      /* 搜不到的陌生商品直接记名字挂单：建一条账面没有的商品，核实时按陌生商品进差异 */
      const id='HOLD-'+Date.now().toString(36).toUpperCase();
      holdProduct={id,code:id,style:'',name:raw,category:autoCategoryByName(raw)||'',expected:null,retail:null,cost:null,locations:[]};
      products.push(holdProduct);stock.catalog.push(holdProduct);
      if(holdProduct.category){stock.productCategories??={};stock.productCategories[id]=holdProduct.category;}
    }
    if(!Stock.addHold(stock,holdProduct.id,amount,d.get('note'))){restoreStock(snapHold);$('hold-create-error').textContent='数量填 1 到 99999 件。';return;}
    if(!save()){restoreStock(snapHold);$('hold-create-error').textContent=Store.lastError()?.message||'保存失败，挂单未保存。';return;}
    renderScanner();showHolds();flash('挂单已保存：'+holdProduct.name+' '+amount+' 件',false,true);return;
  }
  if(f.id==='edit-form'){
    const row=Stock.commit(stock,{id:edit,zone:detailZone,value:$('edit-qty').value,mode:'edit'});
    if(!row){flash('请输入 0 到 99999 的整数。',true);return;}
    rememberUndo([row]);edit='';renderDetails();renderFloor();flash('已保存',false,true);
  }
});

document.addEventListener('click',e=>{
  if(!e.target.closest('#checkout-menu'))closeCheckoutMenu();
  if(!e.target.closest('#gear-wrap')&&!e.target.closest('.gear-wrap'))closeGearMenu();
  const roundRow=e.target.closest('#records .round-row');if(roundRow&&!e.target.closest('button')){selectedArchiveId=roundRow.dataset.archiveId||'';selectedRoundId=roundRow.dataset.roundOpen||'';recordTab='summary';recordCatFilter='';recordSearch='';renderRecords();return;}
  const sumSortBtn=e.target.closest('#records [data-sum-sort]');if(sumSortBtn){const k=sumSortBtn.dataset.sumSort;if(recordSumSort===k)recordSumDir=recordSumDir==='asc'?'desc':'asc';else{recordSumSort=k;recordSumDir=k==='category'?'asc':'desc';}renderRecords();return;}
  const sumSpecialBtn=e.target.closest('#records [data-sum-special]');if(sumSpecialBtn){recordSumSpecial=sumSpecialBtn.dataset.sumSpecial||'';renderRecords();return;}
  const sumCatBtn=e.target.closest('#records [data-sum-cat]');if(sumCatBtn){const c=sumCatBtn.dataset.sumCat;recordCatFilter=c==='未填品类'?'__none__':c;recordTab='diff';renderRecords();return;}
  const roundLink=e.target.closest('#records .roundList a');
  if(roundLink){
    e.preventDefault();
    const round=new URL(roundLink.href).searchParams.get('round');
    if(round&&/^\d+$/.test(round)){reconciliationRound=round;show('reconciliation');}
    return;
  }
  const area=e.target.closest('#area-grid tr[data-sku]');
  if(area&&!e.target.closest('form,input')){
    if(edit){focus('edit-qty');return;}
    areaSelection.clear();
    selectedItem=area.dataset.sku;
    for(const row of $('area-grid').tBodies[0].rows)row.classList.toggle('selected-row',row===area);
    refreshSelection('area');
    return;
  }
  const copyBtn=e.target.closest('[data-copy-code]');
  if(copyBtn){
    const code=copyBtn.dataset.copyCode;
    if(navigator.clipboard?.writeText)navigator.clipboard.writeText(code).then(()=>flash('条码已复制：'+code)).catch(()=>flash('复制失败，请长按数字复制：'+code,true));
    else flash('当前浏览器不支持自动复制，请长按数字复制：'+code,true);
    return;
  }
  if(e.target.id==='save-scan-info'){
    if(draft){showProductEdit(draft.id);}
    else if(missing)flash('陌生商品请点「保存并计入本轮」，信息和件数一起保存');
    else flash('先扫一件商品，再改右边信息保存',true);
    return;
  }
  const b=e.target.closest('button[data-action],[data-action="scan-inline-open"],[data-action="product-edit"]');if(!b)return;
  const {action,id}=b.dataset;
  if(action==='floor'){if(leaveDraft())show('floor');return;}
  if(action==='scan'||action==='open-scanner'){show('scan');focusScanner();return;}
  if(action==='undo-last'){feedback.hidden=true;undoLast();return;}
  if(action==='backup'){downloadBackup();return;}
  if(action==='gear-toggle'){e.stopPropagation();toggleGearMenu();return;}
  if(action==='gear-recon-action'){closeGearMenu();const fr=$('reconcile-frame');try{fr?.contentWindow?.postMessage({shishuAction:b.dataset.reconAct},location.origin);}catch{}return;}
  if(action==='places'){closeGearMenu();show('floor');flash('可在卖场工作台点击各货位查看与管理库存');return;}
  if(action==='finish-scan-phase'){const s0=snapshotStock();if(Store.setPhase(stock,'reviewing')){if(!save()){restoreStock(s0);return;}renderScanner();flash('已进入核对阶段，未扫码项已转为「漏扫」待核实；可去差异对账确认');}return;}
  if(action==='resume-scan-phase'){const s0=snapshotStock();if(Store.setPhase(stock,'scanning')){if(!save()){restoreStock(s0);return;}renderScanner();focusScanner();flash('已返回扫码阶段，可继续补扫');}return;}
  if(action==='archive-goto-recon'){detail.close();show('reconciliation');return;}
  if(action==='load-demo'){
    closeGearMenu();
    if(Store.hasRealWorkspaceData(stock)){flash(Store.lastError()?.message||'当前工作区已有正式商品、库存或进行中盘点，禁止用模拟数据覆盖。',true);return;}
    if(Store.hasAnyWorkspaceData(stock)){if(!window.confirm('载入模拟示例数据会替换当前示例工作区（已有的真实历史记录会保留）。确定继续？'))return;}
    const s0=snapshotStock();
    if(Store.loadDemo(stock)){if(!Store.write(stock)){restoreStock(s0);flash(Store.lastError()?.message||'保存失败',true);return;}location.reload();}
    else flash(Store.lastError()?.message||'模拟数据模块未就绪',true);
    return;
  }
  if(action==='archive-new'){showArchiveDialog();return;}
  if(action==='round-pause'){const s0=snapshotStock();if(Store.pauseRound(stock)){if(!save()){restoreStock(s0);return;}renderScanner();flash('已暂停本轮盘点，进度已保留，随时可续盘');}return;}
  if(action==='round-resume'){const s0=snapshotStock();if(Store.resumeRound(stock)){if(!save()){restoreStock(s0);return;}renderScanner();focusScanner();flash('已继续盘点');}return;}
  if(action==='inventory'){openInventory();return;}
  if(action==='pending-list'){
    if(!leaveDraft())return;
    stockZone='';query='';inventoryTab='pending';categoryFilter='';statusFilter='';checkedStock.clear();
    show('inventory');focus('inventory-title');return;
  }
  if(action==='records-back'){if(selectedRoundId){selectedRoundId='';selectedArchiveId='';renderRecords();}else show(previousPage);return;}
  if(action==='archive-list'){selectedArchiveId='';selectedRoundId='';recordSearch='';recordStatusFilter='';renderRecords();return;}
  if(action==='record-tab'){recordTab=id;renderRecords();return;}
  if(action==='record-status-filter'){recordStatusFilter=id;renderRecords();return;}
  if(action==='round-record-open'){selectedArchiveId=b.dataset.archive||'';selectedRoundId=id;recordTab='summary';recordCatFilter='';recordSearch='';renderRecords();return;}
  if(action==='round-reconcile'){reconciliationRound=id;reconciliationArchive=b.dataset.archive||'';show('reconciliation');return;}
  if(action==='round-export-full'){
    const arch=findArchiveById(b.dataset.archive);
    const rd=arch?(arch.rounds||[]).find(r=>String(r.id)===String(id)):stock.rounds.at(-1);
    if(rd&&window.exportWorkbookFull){window.exportWorkbookFull(rd,{archiveName:arch?.name||'盘点记录',pendingHoldIds:(arch?.holds||[]).filter(h=>h.status==='pending').map(h=>h.id)});}
    return;
  }
  if(action==='records-clear-filters'){recordSearch='';recordDate='';recordZone='';recordItem='';recordModeFilter='';recordCatFilter='';recordStatusFilter='';renderRecords();focus('records-search-text');return;}
  if(action==='clear-all'){
    closeGearMenu();
    openDialog(`<div class="dialog-head"><h1 id="detail-title" tabindex="-1">清空五个工作页数据？</h1>${btn('取消','close-detail')}</div><div class="dialog-body"><p>将清空五个工作页数据：<strong>卖场货位、实际库存、扫码录入、账面库存、差异对账及汇总</strong>。<br><strong>保留全部历史盘点记录及界面按钮</strong>，不自动加载示例数据，不能撤销。</p><div class="actions">${btn('继续清空','clear-all-step2','','clear-all-btn')}${btn('取消','close-detail')}</div></div>`);
    return;
  }
  if(action==='clear-all-step2'){
    openDialog(`<div class="dialog-head"><h1 id="detail-title" tabindex="-1">再确认一次</h1>${btn('取消','close-detail')}</div><div class="dialog-body"><p>确认清空五个工作页吗？历史盘点记录不会被删除，清空后不恢复任何模拟数据。</p><div class="actions">${btn('确认清空','clear-all-confirm','','clear-all-btn')}${btn('取消','close-detail')}</div></div>`);
    return;
  }
  if(action==='clear-all-confirm'){
    const res=Store.clearAll(stock);
    if(!res.ok){
      detail.close();
      flash(res.error?.message||'清空失败，原有数据未改动。',true);
      return;
    }
    location.hash='floor';location.reload();return;
  }
  if(action==='ledger'){if(leaveDraft())show('ledger');return;}
  if(action==='reconciliation'){if(leaveDraft())show('reconciliation');return;}
  if(action==='records'){if(leaveDraft()){selectedArchiveId='';selectedRoundId='';recordCatFilter='';recordStatusFilter='';recordSearch='';show('records');}return;}
  if(action==='zone'){pickZone(id,e);return;}
  if(action==='detail'){openDetails(id);return;}
  if(action==='overview'){overview();return;}
  if(action==='zoom-out'||action==='zoom-in'){camera.zoom(action==='zoom-out'?-.2:.2);return;}
  if(action==='simulate'){beginScan(products[0].code);return;}
  if(action==='scan-cat'){scanCatFilter=scanCatFilter===id?'':id;renderScanner();return;}
  if(action==='scan-state'){scanStateFilter=scanStateFilter===id?'':id;renderScanner();return;}
  if(action==='scan-task'){scanStateFilter=id==='all'?'':(scanStateFilter===id?'':id);scanCatFilter='';renderScanner();focus('barcode');return;}
  if(action==='scan-side-close'){window.__scanSideHidden=true;renderScanner();return;}
  if(action==='scan-side-open'){window.__scanSideHidden=false;renderScanner();return;}
  if(action==='region-close'){zone=null;renderFloor();return;}
  if(action==='record-mode'){recordModeFilter=recordModeFilter===id?'':id;renderRecords();return;}
  if(action==='record-cat'){recordCatFilter=recordCatFilter===id?'':id;renderRecords();return;}

  if(action==='scan-row-delete'||action==='scan-row-edit'){
    const curRd=stock.rounds?.at(-1);
    if(curRd?.end||curRd?.voided||curRd?.archived){flash('本轮已结束并冻结，不能改扫码行。',true);return;}
    if(curRd?.paused){flash('本轮已暂停，请先点击「继续盘点」后再改扫码行。',true);return;}
    const rows=stock.scanRows??[],idx=rows.findIndex(r=>r.time===id);if(idx<0)return;const row=rows[idx];
    const snapRow=snapshotStock();
    if(action==='scan-row-delete'){if(!window.confirm('删除这一行扫码记录？数量会自动校准，差异页同步更新。'))return;if(!adjustScanRow(row,-(row.qty||1))){restoreStock(snapRow);flash('数量超出范围。',true);return;}rows.splice(idx,1);}
    else{const v=window.prompt('这一行改成几件？（0=删除）',String(row.qty||1));if(v===null)return;const n=Number(v);if(!Number.isInteger(n)||n<0||n>99999){flash('数量不对',true);return;}if(!adjustScanRow(row,n-(row.qty||1))){restoreStock(snapRow);flash('数量超出范围。',true);return;}if(!n)rows.splice(idx,1);else row.qty=n;}
    recalibrateScanRows(row.code);
    if(!save()){restoreStock(snapRow);return;}
    const reviewNeed=stock.pendingLocationReview?.[products.find(x=>x.code===row.code)?.id];
    renderScanner();renderFloor();focus('barcode');
    flash(reviewNeed?`已校准；有 ${reviewNeed} 件减少涉及已分配货位，已标记货位待核`:'已校准，库存和差异页同步更新',!!reviewNeed,true);return;
  }
  if(action==='edit-unknown'){const r0=(stock.scanRows??[]).find(r=>r.code===id&&r.unknown);if(r0){scanInlineEdit=r0.time;renderScanner();focus('inline-name',true);}else showProductEdit(id);return;}
  if(action==='scan-inline-open'){scanInlineEdit=id;renderScanner();focus('inline-name',true);return;}
  if(action==='scan-inline-cancel'){scanInlineEdit='';renderScanner();focus('barcode');return;}
  if(action==='scan-inline-save'){
    const row=(stock.scanRows??[]).find(r=>r.time===id);if(!row)return;
    const name=$('inline-name').value.trim(),cat=$('inline-category').value;
    const retailRaw=$('inline-retail').value.trim(),costRaw=$('inline-cost').value.trim();
    const retail=retailRaw===''?null:Number(retailRaw),cost=costRaw===''?null:Number(costRaw);
    if(!name||(retail!==null&&(!Number.isFinite(retail)||retail<0))||(cost!==null&&(!Number.isFinite(cost)||cost<0))){flash('品名和价格核对一下',true);return;}
    const snapInl=snapshotStock();
    if(row.unknown){
      const u=(stock.pending??[]).find(x=>x.code===row.code);
      if(u){u.name=name;u.category=cat||autoCategoryByName(name)||'';u.retail=retail;u.cost=cost;}
      row.name=name;row.category=cat;
    }else{
      const prod=products.find(x=>x.code===row.code);
      if(prod){prod.name=name;prod.scanName=name;prod.retail=retail;prod.cost=cost;(stock.productCategories??={})[prod.id]=cat;
        const catRow=stock.catalog.find(o=>o.id===prod.id);if(catRow&&catRow!==prod)Object.assign(catRow,{name,category:cat,retail,cost});
        }
      row.name=name;row.category=cat;
    }
    if(!save()){restoreStock(snapInl);return;}
    scanInlineEdit='';renderScanner();renderFloor();focus('barcode');flash('已保存，实际库存和差异页同步',false,true);return;
  }
  if(action==='scan-qty-plus'||action==='scan-qty-minus'){
    const curRd=stock.rounds?.at(-1);
    if(curRd?.end||curRd?.voided||curRd?.archived){flash('本轮已结束并冻结。',true);return;}
    if(curRd?.paused){flash('本轮已暂停，请先点击「继续盘点」。',true);return;}
    const rows=stock.scanRows??[],idx=rows.findIndex(r=>r.time===id);if(idx<0)return;const row=rows[idx];
    const delta=action==='scan-qty-plus'?1:-1;
    const snapQty=snapshotStock();
    if(delta<0&&(row.qty||1)<=1){if(!adjustScanRow(row,-1)){restoreStock(snapQty);flash('数量超出范围。',true);return;}rows.splice(idx,1);}
    else{if(!adjustScanRow(row,delta)){restoreStock(snapQty);flash('数量超出范围。',true);return;}row.qty=(row.qty||1)+delta;}
    recalibrateScanRows(row.code);
    if(!save()){restoreStock(snapQty);return;}
    renderScanner();renderFloor();focus('barcode');return;
  }
  if(action==='cancel-scan'){cancelScan();return;}
  if(action==='close-scanner'){closeScanner();return;}
  if(action==='append'||action==='recount'){submitScan(action);return;}
  if(action==='holds'){showHolds();return;}
  if(action==='service-open'){showServicePanel();return;}
  if(action==='service-step'){const input=document.querySelector('[data-service-input="'+CSS.escape(id)+'"]');if(input){const delta=Number(b.dataset.delta||0);input.value=Math.max(0,Math.min(99999,(Number(input.value)||0)+delta));input.focus();input.select();}return;}
  if(action==='hold-apply-yes'||action==='hold-apply-no'){
    const h=(stock.holds??[]).find(x=>x.ref===id&&x.status==='pending');if(!h)return;
    const p=item(h.id),already=action==='hold-apply-yes';
    /* 货位自动：已扫的找够数的货位，没扫的用商品原货位，没有就未放置，不用再选 */
    let zone='pending';
    if(p){
      const counted=locations(stock,p).filter(z=>shelves.includes(z)&&(count(stock,p.id,z)??0)>=h.qty);
      zone=(already&&counted[0])||locations(stock,p).find(z=>shelves.includes(z))||'pending';
      if(already&&!stock.ledger&&!counted.length&&unassigned(stock,p.id)>=h.qty)zone='pending';
    }
    const snapHA=snapshotStock();
    if(!Stock.applyHold(stock,id,zone,already,true)){
      const err=$('hold-create-error');if(err)err.textContent=already?'已录数量不够这件，先核对扫码记录再点。':'这件数量超过账面，先核对再点。';
      return;
    }
    if(!save()){restoreStock(snapHA);return;}
    renderScanner();renderFloor();showHolds();
    flash(already?'已核实：这件扫过了，不重复算':'已核实：这件算进本轮，实际库存和差异已同步',false,true);return;
  }
  if(action==='hold-cancel'||action==='hold-billed'){
    const snapHC=snapshotStock();
    if(Stock.closeHold(stock,id,action==='hold-billed'?'billed':'cancelled')){if(!save()){restoreStock(snapHC);return;}renderScanner();showHolds();}return;
  }
  if(action==='product-edit'){showProductEdit(id);return;}
  if(action==='rename-product'){startRenameProduct(id);return;}
  if(action==='rename-cancel'){cancelRenameProduct(id);return;}
  if(action.startsWith('ledger-')){ledgerAction(action,id);return;}
  if(action==='tab'){updateInventoryLocation(id);return;}
  if(action==='clear-zone'){updateInventoryLocation('');return;}
  if(action==='clear-search'){query='';inventoryPage=1;checkedStock.clear();renderInventory();return;}
  if(action==='stock-location'){updateInventoryLocation(id);return;}
  if(action==='stock-page'){
    inventoryPage=Number(id);renderInventory();
    $('inventory').querySelector('.stock-pagination [aria-current="page"]')?.focus({preventScroll:true});return;
  }
  if(action==='stock-toggle-money'){
    stockShowMoney=!stockShowMoney;renderInventory();
    $('inventory').querySelector('.stock-tools > summary')?.focus();return;
  }
  if(action==='stock-category-filter'){
    categoryFilter=categoryFilter===id?'':id;inventoryPage=1;checkedStock.clear();renderInventory();return;
  }
  if(action==='stock-state-filter'){statusFilter=statusFilter===id?'':id;inventoryPage=1;checkedStock.clear();renderInventory();return;}
  if(action==='side-close'){window.__sideHidden=true;renderInventory();return;}
  if(action==='side-open'){window.__sideHidden=false;renderInventory();return;}
  if(action==='stock-clear-checked'){checkedStock.clear();renderInventory();return;}
  if(action==='stock-note'||action==='stock-note-cancel'){toggleInventoryNote(id,action==='stock-note');return;}
  if(['stock-edit','stock-category','stock-add-category','stock-batch-category'].includes(action)){inventoryDialog(action,id);return;}
  if(action==='move-checked'){
    const scope=id==='area'?'area':'inventory';
    startMove([...selectionFor(scope)],scope);return;
  }
  if(action==='allocate'){startMove([id],'inventory','checkout');return;}
  if(action==='transfer'||action==='stock-move'){startMove([id],action==='transfer'?'area':'inventory');return;}
  if(action==='clear-area-selection'){areaSelection.clear();refreshSelection('area');return;}
  if(action==='locate-product'){openLocations(item(id));return;}
  if(action==='inventory-locate-zone'){detail.close();selectZone(id,true);return;}
  if(action==='locate-zone'){const [p,z]=id.split('|');selectZone(z);openDetails(z,p);return;}
  if(action==='close-detail'){if(edit){edit='';renderDetails();}else detail.close();return;}
  if(action==='edit'){edit=id;renderDetails();focus('edit-qty',true);return;}
  if(action==='cancel-edit'){edit='';renderDetails();return;}
  if(action==='filter-zone'){detail.close();stockZone=id;query='';inventoryTab='all';categoryFilter='';statusFilter='';inventoryPage=1;checkedStock.clear();show('inventory');return;}
  if(action==='area-records'||action==='product-records'){if(detail.open)detail.close();selectedRoundId=String(stock.rounds.at(-1)?.id||'');show('records');return;}
  if(action==='clear-record'){recordItem='';renderRecords();}
});
document.addEventListener('input',e=>{
  if(e.target.name==='note'&&e.target.form?.dataset.noteProduct)noteDrafts.set(e.target.form.dataset.noteProduct,e.target.value);
  if(e.target.id==='scan-qty'&&draft){draft.qty=e.target.value;suggestOver();}
  if(e.target.dataset?.scanField){ensureScanEdit()[e.target.dataset.scanField]=e.target.value;markScanDirty();if(e.target.dataset.scanField==='category'){const chip=$('scan-category-chip');if(chip)chip.textContent='归类：'+(e.target.value||'未填品类');}}
  if(['unknown-name','unknown-retail','unknown-cost'].includes(e.target.id)){const f=ensureScanEdit();if(e.target.id==='unknown-name')f.name=e.target.value;if(e.target.id==='unknown-retail')f.retail=e.target.value;if(e.target.id==='unknown-cost')f.cost=e.target.value;}
  if(e.target.id==='unknown-name'){const sel=$('unknown-category'),guess=autoCategoryByName(e.target.value);if(sel&&guess&&(!sel.value||sel.dataset.auto==='1')){sel.value=guess;sel.dataset.auto='1';}}
  if(e.target.id==='barcode'){const fig=$('scan-barcode-fig');if(fig)fig.innerHTML=barcodeFigure(e.target.value);}
  if(e.target.id==='scan-search'){scanSearch=e.target.value;const pos=e.target.selectionStart;renderScanner();const el=$('scan-search');if(el){el.focus({preventScroll:true});el.setSelectionRange(pos,pos);}return;}
});
document.addEventListener('change',e=>{
  const input=e.target;
  if(input.id==='unknown-category'){input.dataset.auto='';const subSel=$('unknown-subcategory');if(subSel){const subs=input.value?subCategoriesOf(input.value):['未细分'];subSel.innerHTML=subs.map(s=>opt(s,subCategoryOf(input.value,$('unknown-name')?.value||''))).join('');}}
  const {id,value}=input;
  if(id==='stock-form-zone'&&input.form.dataset.mode==='stock-edit'){
    const product=input.form.dataset.product;
    $('stock-form-value').value=(value==='pending'?unassigned(stock,product):count(stock,product,value))??'';
    if(value)focus('stock-form-value',true);
    return;
  }
  if(id==='record-zone'){recordZone=value;renderRecords();focus(id);return;}
  if(input.matches?.('[data-restore-file]')){const f=input.files?.[0];if(f)restoreBackup(f);return;}
  if(input.matches?.('[data-import-scan]')){const f=input.files?.[0];input.value='';if(f)importOldScan(f);return;}
  if(id==='ledger-file'||input.matches?.('[data-import-file]')){loadLedger(e.target.files[0]);return;}
  if(id==='ledger-first'||id==='ledger-second'||id==='ledger-filter'){changeLedgerView(id,value);return;}
  if(id==='stock-location'){updateInventoryLocation(value);return;}
  if(id==='stock-category'){categoryFilter=value;checkedStock.clear();}
  else if(id==='status-filter'){statusFilter=value;checkedStock.clear();}
  else if(id==='stock-page-size')inventoryPageSize=Number(value);
  else if(id==='stock-sort')sortMode=value;
  else return;
  inventoryPage=1;
  renderInventory();focus(id);
});
document.addEventListener('keydown',e=>{
  if(e.isComposing||e.keyCode===229)return;
  const target=e.target;
  const escape=e.key==='Escape';
  if(gesture?.active){
    if(escape){e.preventDefault();endGesture(null,true);}
    return;
  }
  if(movePlan)return;
  const command=e.metaKey||e.ctrlKey;
  if(command&&e.key.toLowerCase()==='z'&&!e.shiftKey){
    if(target.closest('input,textarea,select,[contenteditable]')&&!(target.id==='barcode'&&!target.value))return;
    if(detail.open&&(!detailZone||edit))return;
    if(draft||missing)return;
    e.preventDefault();
    if(!e.repeat)undoLast();
    return;
  }
  if(detail.open)return;
  if(command&&e.key.toLowerCase()==='f'){
    e.preventDefault();
    if(!['inventory','ledger','records'].includes(page)){
      if(!leaveDraft())return;
      show('inventory');
    }
    const input=page==='inventory'?$('inventory-search-text'):page==='ledger'?$('ledger-search-text'):page==='records'?$('records-search-text'):searchBox;
    input.focus();input.select();return;
  }
  if(escape&&searchForm.contains(target)){
    e.preventDefault();searchBox.value='';searchBox.blur();focus(page==='floor'?'stage':page+'-title');return;
  }
  if(e.key==='F2'){
    e.preventDefault();
    if(page==='scan'){focusScanner();return;}
    if(leaveDraft()){show('scan');focusScanner();}
    return;
  }
  const noteForm=target.closest('[data-note-product]');
  if(noteForm&&escape){e.preventDefault();toggleInventoryNote(noteForm.dataset.noteProduct,false);return;}
  const renameForm=target.closest('[data-rename-product]');
  if(renameForm&&escape){e.preventDefault();cancelRenameProduct(renameForm.dataset.renameProduct);return;}
  const row=target.closest('[data-stock-row]');
  if(row&&target===row&&['ArrowUp','ArrowDown',' ','Home','End'].includes(e.key)){
    e.preventDefault();
    const rows=[...$('stock-grid').querySelectorAll('[data-stock-row]')];
    const index=rows.indexOf(row);
    if(e.key===' '){
      if(row.dataset.sku)togglePick('inventory',row.dataset.sku,e);
    }else{
      const next=e.key==='Home'?rows[0]:e.key==='End'?rows.at(-1):rows[index+(e.key==='ArrowUp'?-1:1)];
      if(next&&e.shiftKey&&next.dataset.sku){
        rangeAnchor=rangeAnchor||row.dataset.sku;
        selectRange('inventory',rangeAnchor,next.dataset.sku);
        refreshSelection('inventory');
      }else rangeAnchor='';
      next?.focus();
    }
    return;
  }
  if(!escape||e.repeat)return;
  e.preventDefault();
  if(!feedback.hidden)feedback.hidden=true;
  if(page==='records'){show(previousPage);return;}
  if(page==='ledger'&&cancelLedgerAction())return;
  if(page==='inventory'){
    if(checkedStock.size){checkedStock.clear();refreshSelection('inventory');return;}
    if(activeStockRow){const id=activeStockRow;activeStockRow='';renderInventory();focusStockRow(id);return;}
    if(query){query='';inventoryPage=1;renderInventory();return;}
  }
  if(!$('checkout-menu').hidden){closeCheckoutMenu();focus('stage');return;}
  if(page==='scan'){
    const menu=$('scanner').querySelector('details[open]');
    if(menu){menu.open=false;focus('barcode');return;}
    if(draft||missing||$('barcode')?.value){cancelScan();return;}
    closeScanner();return;
  }
  overview();
});
let lastPick=null;
let stageDrag=null,suppressClick=false;
const sceneEl=$('scene');
function closeCheckoutMenu(){$('checkout-menu').hidden=true;}
function hitScene(e){const bounds=sceneEl.getBoundingClientRect();return camera.hit(e.clientX-bounds.left,e.clientY-bounds.top);}
function nearby(previous,e){return previous&&performance.now()-previous.time<480&&Math.hypot(e.clientX-previous.x,e.clientY-previous.y)<9;}
function pickZone(id,e){
  if(!id||page!=='floor'||detail.open||movePlan)return;
  const double=e.detail>0&&lastPick?.id===id&&nearby(lastPick,e);
  if(double){lastPick=null;if(id==='checkout')openInventory();else openDetails(id);return;}
  lastPick=e.detail>0?{id,x:e.clientX,y:e.clientY,time:performance.now()}:null;
  selectZone(id,true);
}
document.addEventListener('contextmenu',e=>{
  if(page!=='floor'||detail.open||movePlan)return;
  const marker=e.target.closest('[data-action="zone"]');
  const target=marker?.dataset.id??(e.target===sceneEl?hitScene(e):null);
  if(target!=='checkout')return;
  e.preventDefault();lastPick=null;
  const menu=$('checkout-menu'),anchor=marker?.getBoundingClientRect();
  menu.hidden=false;
  const x=e.clientX||anchor?.left||12,y=e.clientY||anchor?.bottom||12;
  menu.style.left=`${Math.max(8,Math.min(x,innerWidth-menu.offsetWidth-8))}px`;
  menu.style.top=`${Math.max(8,Math.min(y,innerHeight-menu.offsetHeight-8))}px`;
  menu.querySelector('button').focus({preventScroll:true});
});
const contacts=new Map();
function pointerDistance(){
  const [a,b]=contacts.values();
  return Math.hypot(a.x-b.x,a.y-b.y);
}
sceneEl.addEventListener('pointerdown',e=>{
  if(e.button!==0)return;
  if(!contacts.size){
    suppressClick=false;
    stageDrag={startX:e.clientX,startY:e.clientY,moved:false};
  }
  contacts.set(e.pointerId,{x:e.clientX,y:e.clientY});
  sceneEl.setPointerCapture(e.pointerId);
});
sceneEl.addEventListener('pointermove',e=>{
  const prev=contacts.get(e.pointerId);
  if(!prev||!stageDrag)return;
  const dx=e.clientX-prev.x,dy=e.clientY-prev.y;
  const distance=contacts.size===2?pointerDistance():0;
  if(contacts.size===1&&!stageDrag.moved&&Math.hypot(e.clientX-stageDrag.startX,e.clientY-stageDrag.startY)<5)return;
  if(!stageDrag.moved){stageDrag.moved=true;lastPick=null;sceneEl.classList.add('dragging');}
  contacts.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(contacts.size===2){
    const rect=sceneEl.getBoundingClientRect();
    const [a,b]=contacts.values();
    camera.zoom((pointerDistance()-distance)*.006,(a.x+b.x)/2-rect.left,(a.y+b.y)/2-rect.top);
  }else camera.pan(dx,dy);
});
function endPan(e){
  if(!contacts.delete(e.pointerId)||contacts.size)return;
  suppressClick=stageDrag.moved;
  stageDrag=null;
  sceneEl.classList.remove('dragging');
}
for(const event of ['pointerup','pointercancel','lostpointercapture'])sceneEl.addEventListener(event,endPan);
$('stage').addEventListener('wheel',e=>{
  if(e.target.closest('.region-summary,.view-controls'))return;
  e.preventDefault();closeCheckoutMenu();
  const bounds=sceneEl.getBoundingClientRect();
  camera.zoom(Math.max(-.22,Math.min(.22,-e.deltaY*(e.deltaMode ? .015 : .0025))),e.clientX-bounds.left,e.clientY-bounds.top);
},{passive:false});
sceneEl.addEventListener('click',e=>{
  if(suppressClick){suppressClick=false;return;}
  const id=nearby(lastPick,e)?lastPick.id:hitScene(e);
  if(id)pickZone(id,e);else lastPick=null;
});
rotation.addEventListener('pointerdown',()=>{scrubbing=true;});
rotation.addEventListener('input',()=>{camera.orient(Number(rotation.value));});
for(const event of ['pointerup','pointercancel'])document.addEventListener(event,()=>{if(scrubbing){scrubbing=false;camera.refresh();}});
setupTransfers();
setupLedger();
const firstPage=location.hash.slice(1);
if(firstPage==='reconciliation'&&/^\d+$/.test(String(history.state?.shishuRound||'')))reconciliationRound=String(history.state.shishuRound);
show(['scan','inventory','ledger','records','reconciliation'].includes(firstPage)?firstPage:'floor');
routingReady=true;
addEventListener('popstate',e=>{
  const next=location.hash.slice(1)||'floor';
  if(!['floor','scan','inventory','ledger','records','reconciliation'].includes(next)||next===page)return;
  if(!leaveDraft()){history.pushState(null,'','#'+page);return;}
  if(next==='reconciliation')reconciliationRound=/^\d+$/.test(String(e.state?.shishuRound||''))?String(e.state.shishuRound):'';
  show(next,true);
});
addEventListener('shishu-storage-conflict',()=>{
  let banner=$('storage-conflict-banner');
  if(!banner){
    banner=document.createElement('div');
    banner.id='storage-conflict-banner';
    banner.className='storage-conflict-banner';
    banner.setAttribute('role','alert');
    banner.innerHTML='<span>检测到其他标签页已修改数据，为避免丢失当前编辑未自动刷新。</span><span class="conflict-actions"><button type="button" id="main-conflict-refresh" class="primary">刷新查看最新数据</button><button type="button" id="main-conflict-dismiss">继续保留当前输入</button></span>';
    document.querySelector('main')?.prepend(banner);
    banner.querySelector('#main-conflict-refresh').onclick=()=>{
      banner.hidden=true;
      location.reload();
    };
    banner.querySelector('#main-conflict-dismiss').onclick=()=>{banner.hidden=true;};
  }
  banner.hidden=false;
});
addEventListener('message',e=>{
  if(e.origin!==location.origin||e.source!==$('reconcile-frame').contentWindow)return;
  if(e.data?.shishuUpdated){
    const updated=Store.load();
    for(const k of Object.keys(stock))delete stock[k];
    Object.assign(stock,updated);
    lastInventoryRenderKey='';
    paintBalance();renderArchiveLabel();renderFloor();
    if(page==='inventory')renderInventory();
    if(page==='ledger')renderLedger();
    if(page==='records')renderRecords();
    if(page==='scan')renderScanner();
    return;
  }
  if(e.data?.shishuEdit){showProductEdit(e.data.shishuEdit);return;}
  if(e.data?.shishuNewArchive){showArchiveDialog();return;}
  if(e.data?.shishuCellEdit){
    const {code,field,value}=e.data.shishuCellEdit;
    const snapCE=snapshotStock();
    const err=applyCellEdit(code,field,value);
    if(err){flash(err,true);}
    else if(save()){flash('已保存，六页同步');}
    else{restoreStock(snapCE);}
    // 不重置 fr.src，通过 postMessage 就地刷新并保留筛选/滚动
    try{$('reconcile-frame').contentWindow?.postMessage({shishuRefresh:true},location.origin);}catch{}
    return;
  }
  const next=e.data?.shishuNavigate;
  if(!['floor','scan','inventory','ledger','records'].includes(next))return;
  show(next);
  if(next==='scan')focusScanner();
});
if(page==='floor')renderFloor();
if(page==='scan')focusScanner();
if(new URLSearchParams(location.search).get('scan')==='1'){show('scan');focusScanner();}

/* 条码点击放大：×/Esc/点背景关闭 */
document.addEventListener('click',e=>{
  const svg=e.target.closest('.table-barcode svg,.scan-barcode-svg,.inline-barcode svg');
  if(svg){
    let z=document.getElementById('barcode-zoom');
    if(!z){z=document.createElement('div');z.id='barcode-zoom';z.innerHTML='<button type="button" class="zoom-close" aria-label="关闭放大条码" title="关闭（Esc）">×</button><div class="zoom-card"></div><div class="zoom-hint">点外面或按 Esc 关闭</div>';document.body.appendChild(z);
      z.addEventListener('click',ev=>{if(ev.target===z||ev.target.closest('.zoom-close'))z.hidden=true;});}
    const code=svg.getAttribute('aria-label')?.replace('条形码 ','')||svg.closest('figure')?.querySelector('button')?.textContent.trim()||'';
    z.querySelector('.zoom-card').innerHTML=svg.outerHTML+'<div class="zoom-code">'+code+'</div>';
    z.hidden=false;z.querySelector('.zoom-close').focus();return;
  }
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){const z=document.getElementById('barcode-zoom');if(z&&!z.hidden){z.hidden=true;e.stopPropagation();return;}const gp=document.getElementById('gear-popover');if(gp&&!gp.hidden&&typeof closeGearMenu==='function'){closeGearMenu();e.stopPropagation();}}},true);
