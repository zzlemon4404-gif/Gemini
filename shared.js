'use strict';
const Store=(()=>{
 const key='shishu-workbench-demo-v1',now=()=>new Date().toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'});
 const prices=[[69,31],[899,485],[138,88],[65,31.5],[329,165],[569,320],[159,79.5],[29.9,15]];
 const model=Stock.products.map((p,i)=>({...p,retail:prices[i][0],cost:prices[i][1],category:({'袜子':'服装','羽毛球':'配件','其他':''})[p.category]??p.category}));
 function bind(s){
   s.catalog??=structuredClone(model);
   Stock.products.splice(0,Stock.products.length,...s.catalog);
   Stock.categories.splice(0,Stock.categories.length,...new Set(s.catalog.map(p=>p.category).filter(Boolean)));
 }
 function load(){
  const raw=localStorage.getItem(key);
  let s=null;
  if(raw){
    try{s=JSON.parse(raw);}catch{s=null;}
  }else if(typeof ShishuSummary!=='undefined'&&ShishuSummary.demoSeed){
    /* 首次无本地存档时载入明确标注的「模拟数据」，方便原型预览与六页面评审；清空后不会再生。 */
    s=ShishuSummary.demoSeed();
  }
  if(!s)s=Stock.initial();
  s.empty??=false;s.archives??=[];s.archive??={name:'',date:'',createdAt:''};s.lastSyncedArchive??=null;
  if(!s.ledger&&!s.empty&&!s.cleared){
    const fix=c=>({'袜子':'服装','羽毛球':'配件','其他':''})[c]??c;
    for(const p of s.catalog||[])p.category=fix(p.category);
    for(const id in s.productCategories||{}){const c=fix(s.productCategories[id]);if(c)s.productCategories[id]=c;else delete s.productCategories[id]}
    for(const u of s.pending||[])u.category=fix(u.category);
    s.customCategories=(s.customCategories||[]).filter(c=>['服务项','服装','配件','球拍','鞋','羽毛球线'].includes(c));
    for(const rd of s.rounds||[])for(const o of rd.items||[])o.r[2]=fix(o.r[2])||'未填品类';
    Stock.withInventoryExample(s);
  }
  bind(s);
  s.originalLedger??=s.ledgerHistory?.find(b=>b.catalog)?structuredClone({name:s.ledgerHistory.find(b=>b.catalog).name,time:s.ledgerHistory.find(b=>b.catalog).time,catalog:s.ledgerHistory.find(b=>b.catalog).catalog,values:s.ledgerHistory.find(b=>b.catalog).values}):undefined;
  s.scanRows??=[];s.rounds??=[];
  if(s.ledger)s.rounds=s.rounds.filter(rd=>rd.source||s.isDemo);
  const currentRound=s.rounds.at(-1);let migrated=false;
  for(const rd of s.rounds)if(rd!==currentRound&&rd.end&&!rd.archived){rd.archived=true;migrated=true;}
  const seenIds=new Set();let hasDup=false;
  for(const rd of s.rounds){if(seenIds.has(rd.id))hasDup=true;seenIds.add(rd.id);}
  if(hasDup){s.rounds.forEach((rd,i)=>{rd.id=i+1;});migrated=true;}
  /* 只对进行中轮次校准条目；已结束/已归档/已作废的历史快照严禁随当前资料变动！ */
  for(const rd of s.rounds){
    if(rd.archived||rd.voided||rd.end)continue;
    for(const o of rd.items||[]){
      const e=o.r[3],a=o.r[4];
      const isSvc=topCategory(o.r[2])==='服务项';
      o.r[0]=e==null?'陌生商品':a===null?(isSvc?'未处理':e===0?'相符':'漏扫'):a>e?'盘盈':a<e?'盘亏':'相符';
      o.r[8]=(o.r[8]&&o.r[8]!=='未标记')?'特别标注':'';
      o.done='';
    }
  }
  if(!s.rounds.length)start(s);
  const r=s.rounds.at(-1);
  if(!r.frozenPrices)r.frozenPrices=Object.fromEntries(s.catalog.map(p=>[p.code,{retail:p.retail,cost:p.cost}]));
  if(!r.frozenExpected)r.frozenExpected=Object.fromEntries(s.catalog.map(p=>[p.code,p.expected]));
  if(!r.archiveId)r.archiveId=s.archive?.id||('ARC-'+Date.now().toString(36).toUpperCase());
  if(migrated||!raw)try{localStorage.setItem(key,JSON.stringify(s));}catch{}
  return s;
 }
 function start(s){
  const nextId=s.rounds.reduce((m,r)=>Math.max(m,Number(r.id)||0),0)+1;
  const archiveId=s.archive?.id||('ARC-'+Date.now().toString(36).toUpperCase());
  s.archive??={};if(!s.archive.id)s.archive.id=archiveId;
  s.rounds.push({
    id:nextId,
    archiveId,
    source:s.ledger?.name||s.archive?.name||'',
    start:now(),
    items:[],
    end:'',
    endedAt:'',
    syncedAt:'',
    paused:false,
    pausedAt:'',
    voided:'',
    voidReason:'',
    archived:false,
    scans:0,
    frozenPrices:Object.fromEntries((s.catalog||[]).map(p=>[p.code,{retail:p.retail,cost:p.cost}])),
    frozenExpected:Object.fromEntries((s.catalog||[]).map(p=>[p.code,p.expected])),
    events:[{time:now(),text:'冻结账面 · '+(s.ledger?.name||s.archive?.name||'未命名档案')}],
    offset:s.logs.length
  });
  if(!s.ledger&&!s.empty&&!s.cleared){
   const r=s.rounds.at(-1);r.scanCounts??={};
   for(const p of s.catalog||[]){
    const t=Stock.totals(s,p);
    if(t.amount!=null)r.scanCounts[p.id]=t.amount;
   }
  }
 }
 /* 冻结完整快照：保证结束后/归档后品名、品类、价格、备注、扫码流水不随当前修改而变 */
 function freezeRoundSnapshot(s,r){
  if(!r||r.frozenSnapshot)return r;
  r.frozenCatalog=structuredClone(s.catalog||[]);
  r.frozenCategories=structuredClone(s.productCategories||{});
  r.frozenNotes=structuredClone(s.productNotes||{});
  r.frozenScanRows=structuredClone(s.scanRows||[]);
  r.frozenSnapshot=true;
  return r;
 }
 function pauseRound(s){
  const r=s.rounds?.at(-1);
  if(!r||r.end||r.archived||r.voided||r.paused)return false;
  r.paused=true;r.pausedAt=now();
  r.events.push({time:r.pausedAt,text:'暂停本轮盘点（进度保留，可随时续盘）'});
  return true;
 }
 function resumeRound(s){
  const r=s.rounds?.at(-1);
  if(!r||r.end||r.archived||r.voided||!r.paused)return false;
  r.paused=false;r.pausedAt='';
  r.events.push({time:now(),text:'继续盘点'});
  return true;
 }
 function endRound(s){
  const r=s.rounds?.at(-1);
  if(!r||r.end||r.archived||r.voided)return false; // 幂等：重复结束不重复记账
  sync(s);
  r.paused=false;r.pausedAt='';
  r.end=now();r.endedAt=r.end;
  freezeRoundSnapshot(s,r);
  r.events.push({time:r.end,text:'结束盘点 · 冻结完整快照（普通扫码与编辑已锁定）'});
  return true;
 }
 function voidRound(s,reason){
  const r=s.rounds?.at(-1);
  if(!r||r.voided||r.archived)return false;
  sync(s);
  r.voided=now();
  r.voidReason=String(reason||'未填写原因').trim().slice(0,120);
  r.paused=false;
  if(!r.end){r.end=r.voided;r.endedAt=r.voided;}
  freezeRoundSnapshot(s,r);
  r.events.push({time:r.voided,text:'作废本轮 · 原因：'+r.voidReason+'（保留历史只读，不计有效结果）'});
  return true;
 }
 function nextRound(s){
  const r=s.rounds?.at(-1);
  if(!r||!r.end)return null;
  if(!r.archived){freezeRoundSnapshot(s,r);r.archived=true;r.events.push({time:now(),text:'开启下一轮，上一轮归档保留'});}
  s.scanRows=[];s.pending=[];s.holds=(s.holds||[]).filter(h=>h.status==='pending');
  start(s);sync(s);return s;
 }
 function blankArchive(name,date){
  return {schema:2,empty:true,cleared:false,isDemo:false,catalog:[],ledger:null,originalLedger:undefined,ledgerHistory:[],counts:{},unassigned:{},rounds:[],scanRows:[],pending:[],holds:[],logs:[],productNotes:{},productCategories:{},customCategories:[],categoryRenames:{},deletedCategories:[],confirmedStock:{},confirmedAt:'',archive:{id:'ARC-'+Date.now().toString(36).toUpperCase(),name:name||'',date:date||now().slice(0,10),createdAt:now()},lastSyncedArchive:null};
 }
 function snapshotArchive(s){
  const roundsCopy=structuredClone(s.rounds||[]);
  for(const r of roundsCopy){
    if(!r.frozenSnapshot&&(r.end||r.archived||r.voided)){
      r.frozenCatalog=structuredClone(s.catalog||[]);
      r.frozenCategories=structuredClone(s.productCategories||{});
      r.frozenNotes=structuredClone(s.productNotes||{});
      r.frozenScanRows=structuredClone(s.scanRows||[]);
      r.frozenSnapshot=true;
    }
  }
  const latestEnd=roundsCopy.filter(r=>!r.voided).at(-1)?.end||'';
  return {
    id:s.archive?.id||('ARC-'+Date.now().toString(36).toUpperCase()),
    name:s.archive?.name||'未命名档案',
    date:s.archive?.date||now().slice(0,10),
    createdAt:s.archive?.createdAt||now(),
    archivedAt:now(),
    ledger:s.ledger?structuredClone(s.ledger):null,
    originalLedger:s.originalLedger?structuredClone(s.originalLedger):undefined,
    ledgerHistory:s.ledgerHistory?structuredClone(s.ledgerHistory):[],
    catalog:structuredClone(s.catalog||[]),
    counts:structuredClone(s.counts||{}),
    unassigned:structuredClone(s.unassigned||{}),
    rounds:roundsCopy,
    scanRows:structuredClone(s.scanRows||[]),
    pending:structuredClone(s.pending||[]),
    holds:structuredClone(s.holds||[]),
    logs:structuredClone(s.logs||[]),
    productNotes:structuredClone(s.productNotes||{}),
    productCategories:structuredClone(s.productCategories||{}),
    customCategories:[...(s.customCategories||[])],
    categoryRenames:{...(s.categoryRenames||{})},
    deletedCategories:[...(s.deletedCategories||[])],
    confirmedStock:structuredClone(s.confirmedStock||{}),
    confirmedAt:s.confirmedAt||latestEnd
  };
 }
 function archiveCurrent(s){
  s.archives??=[];
  const curId=s.archive?.id;
  // 幂等：同一档案 ID 不重复归档
  const existingIdx=curId?s.archives.findIndex(a=>a.id===curId):-1;
  const snap=snapshotArchive(s);
  if(existingIdx>=0)s.archives[existingIdx]=snap;
  else s.archives.unshift(snap);
  return s;
 }
 /* PRD v1.3 §3：新建/退出清理本轮工作区，保留长期商品资料、货位、已确认库存、人工分类、备注、未完挂单和历史档案！ */
 function resetWorkspaceKeepMaster(s,meta){
  s.scanRows=[];
  s.pending=[]; // 本轮待核陌生码随旧档案留档，不盲目带入新轮
  s.holds=(s.holds||[]).filter(h=>h.status==='pending'); // 保留未完挂单
  s.rounds=[];
  s.logs=[];
  s.isDemo=false;
  s.cleared=false;
  s.empty=!(s.catalog||[]).length&&!s.ledger;
  s.archive={id:'ARC-'+Date.now().toString(36).toUpperCase(),name:meta?.name||'',date:meta?.date||now().slice(0,10),createdAt:now()};
  s.lastSyncedArchive=null;
  bind(s);
  start(s);
  sync(s);
  return s;
 }
 function hasWork(s){
  return !!(s.ledger||(s.catalog||[]).length||(s.scanRows||[]).length||(s.pending||[]).length||(s.rounds||[]).some(r=>r.end||(r.items&&r.items.length)||(r.scanCounts&&Object.keys(r.scanCounts).length)));
 }
 function newArchive(s,meta){
  if(hasWork(s))archiveCurrent(s);
  return resetWorkspaceKeepMaster(s,meta);
 }
 function exitArchive(s){
  if(hasWork(s))archiveCurrent(s);
  return resetWorkspaceKeepMaster(s,{name:'',date:now().slice(0,10)});
 }
 function loadDemo(s){
  if(typeof ShishuSummary==='undefined'||!ShishuSummary.demoSeed)return false;
  const fresh=ShishuSummary.demoSeed();
  fresh.revision=(s.revision||0);
  for(const k of Object.keys(s))delete s[k];
  Object.assign(s,fresh);
  bind(s);sync(s);
  return true;
 }
 function restart(s,ledger){
  const hadLedger=!!s.ledger;
  const priorActual=s.ledger?s.counts:null, priorUnassigned=s.ledger?s.unassigned:null;
  const oldNotes=s.productNotes, oldCats=s.productCategories, oldHolds=s.holds, oldCustom=s.customCategories, oldRenames=s.categoryRenames, oldDeleted=s.deletedCategories;
  const r=s.rounds.at(-1);
  if(r&&!r.archived){if(!r.end){r.end=now();r.endedAt=r.endedAt||r.end;}freezeRoundSnapshot(s,r);r.archived=true;r.events.push({time:now(),text:'重新导入，保留原轮次快照'})}
  if(ledger){s.catalog=structuredClone(ledger.catalog);s.ledger={name:ledger.name,time:ledger.time,values:ledger.values};s.originalLedger=structuredClone({name:ledger.name,time:ledger.time,catalog:ledger.catalog,values:ledger.values});const prev=s.ledgerHistory||[];s.ledgerHistory=[ledger,...prev].map((b,i)=>({name:b.name,time:b.time,values:b.values,...(i<2&&b.catalog?{catalog:b.catalog}:{})}));s.empty=false;s.cleared=false;s.isDemo=false;bind(s)}
  s.scanRows=[];s.counts={};s.unassigned={};
  if(ledger)for(const p of s.catalog){
    if(priorActual&&Object.hasOwn(priorActual,p.id))s.counts[p.id]=structuredClone(priorActual[p.id]);
    else if(p.actual!=null){
      const locs=p.locations?.length?p.locations:['racket'];
      s.counts[p.id]=Object.fromEntries(locs.map((z,i)=>[z,i?0:p.actual]));
    }
    if(priorUnassigned&&Object.hasOwn(priorUnassigned,p.id))s.unassigned[p.id]=priorUnassigned[p.id];
  }
  else if(priorActual){s.counts=priorActual;s.unassigned=priorUnassigned??{}}
  if(ledger){
   const keepIds=new Set(s.catalog.map(p=>p.id));
   s.productNotes=hadLedger?Object.fromEntries(Object.entries(oldNotes||{}).filter(([id])=>keepIds.has(id))):{};
   s.productCategories=hadLedger?Object.fromEntries(Object.entries(oldCats||{}).filter(([id])=>keepIds.has(id))):{};
   s.holds=hadLedger?(oldHolds||[]).filter(h=>h.status==='pending'&&keepIds.has(h.id)):[];
   s.pending=[];
   s.customCategories=[...(oldCustom||[])];
   s.categoryRenames={...(oldRenames||{})};
   s.deletedCategories=[...(oldDeleted||[])];
  }else{
   // 作废重开保留长期人工资料与未完挂单
   s.pending=[];
   s.holds=(oldHolds||[]).filter(h=>h.status==='pending');
  }
  s.previousHolds=[...(s.previousHolds||[])];start(s);sync(s)
 }
 function sync(s){
  const r=s.rounds?.at(-1);if(!r||r.archived||r.voided||r.end)return r;
  const old=new Map((r.items||[]).map(o=>[o.code,o]));
  const pendingHoldIds=new Set((s.holds||[]).filter(h=>h.status==='pending').map(h=>h.id));
  const list=(s.catalog||[]).map(p=>{
   const e=r.frozenExpected&&Object.hasOwn(r.frozenExpected,p.code)?r.frozenExpected[p.code]:p.expected,cat=s.productCategories?.[p.id]||p.category||'未填品类',topCat=topCategory(cat)||'未填品类',isService=topCat==='服务项';
   const serviceDone=isService&&(r.serviceDone?.[p.id]||Stock.roundCount(s,p.id)!=null);
   const a=isService&&!serviceDone?null:Stock.roundCount(s,p.id);
   const hasHold=pendingHoldIds.has(p.id);
   const kind=e==null?'陌生商品':hasHold&&a!=null?'差异待定':a===null?(isService?'未处理':e===0?'相符':'漏扫'):a>e?'盘盈':a<e?'盘亏':'相符';
   const hint=({相符:'数量一致',盘亏:'扫到但少于账面，回架核对',盘盈:'实物多于账面，查是否漏录入',漏扫:'一次没扫到，需补扫',陌生商品:'账面无此商品，补信息后核对',差异待定:'存在未核实挂单，核实后再确认差异',未处理:'服务项未处理，点扫码页「服务项处理」填实盘数量'})[kind];
   const frozen=r.frozenPrices?.[p.code];return {code:p.code,id:p.id,style:p.style||'',source:p.source,ledgerNote:p.ledgerNote||'',r:[kind,p.name,cat,e,a,frozen?frozen.retail:p.retail,frozen?frozen.cost:p.cost,hint],memberPrice:p.memberPrice??null}
  });
  for(const u of s.pending||[])list.push({code:u.code,style:'',note:u.note||'',r:['陌生商品',u.name||'陌生商品·待补信息',u.category||'未填品类',null,u.qty,u.retail??null,u.cost??null,'账面无此商品，补信息后核对']});
  r.items=list.map((o,i)=>{
   const prev=old.get(o.code);
   const changed=prev&&(prev.r[4]!==o.r[4]||prev.r[0]!==o.r[0]||prev.r[3]!==o.r[3]);
   const wasMarked=prev?.r[8]==='特别标注';
   /* 依据变更使相关标注/审核失效，需重新核对 */
   o.r.push(wasMarked&&!changed?'特别标注':'',o.note!==undefined?o.note:(prev?.r[9]||s.productNotes?.[o.id]||o.ledgerNote||''));
   return {...o,i,done:'',markInvalidated:!!(wasMarked&&changed)}
  });
  const delta=(s.logs||[]).slice(0,Math.max(0,(s.logs||[]).length-(r.offset||0))).reverse();
  for(const e of delta){
   if(['scan','append','recount','unmatched'].includes(e.mode))r.scans=(r.scans||0)+1;
   const action=({scan:'扫码',append:'追加',recount:'重录',edit:'改信息',unmatched:'陌生商品',service:'服务项处理',undo:'撤销',transfer:'移动',note:'备注',allocate:'分配',rename:'改品名'})[e.mode]||e.mode;
   r.events.push({time:now(),text:action+' '+(e.code||e.id||'')+' '+(e.qty??e.after??'')})
  }
  r.offset=(s.logs||[]).length;return r
 }
 let writeFailed=false;
 function write(s){
  const v=JSON.parse(localStorage.getItem(key)||'null');
  if((v?.revision||0)!==(s.revision||0)){location.reload();return false}
  s.revision=(s.revision||0)+1;
  try{localStorage.setItem(key,JSON.stringify(s));writeFailed=false;return true}catch{--s.revision;writeFailed=true;return false}
 }
 addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
 addEventListener('storage',e=>{if(e.key===key&&document.visibilityState==='visible'&&document.body.dataset.reconcileOpen!=='1')location.reload()});
 const cash=n=>n==null||!Number.isFinite(n)?'—':n.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
 function clearAll(){
  const cleared={...blankArchive('',now().slice(0,10)),cleared:true,revision:0};
  try{localStorage.setItem(key,JSON.stringify(cleared));localStorage.removeItem('shishu.inventory.sideWidth');sessionStorage.removeItem('shishu.inventory.view.v1')}catch{}
 }
 return {key,load,sync,write,restart,nextRound,newArchive,archiveCurrent,exitArchive,loadDemo,pauseRound,resumeRound,endRound,voidRound,freezeRoundSnapshot,clearAll,cash,model,writeFailed:()=>writeFailed}
})();
document.addEventListener('visibilitychange',()=>{
 if(document.visibilityState==='visible'){
 const actual=JSON.parse(localStorage.getItem(Store.key)||'null');
 const current=document.querySelector('#desktop')?(typeof work!=='undefined'?work:null):(typeof stock!=='undefined'?stock:null);
 if(actual&&current&&current.revision!==actual.revision&&document.body.dataset.reconcileOpen!=='1')location.reload()
 }
});
