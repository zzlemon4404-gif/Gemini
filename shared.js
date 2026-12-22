'use strict';
const Store=(()=>{
 const key='shishu-workbench-demo-v1',now=()=>new Date().toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'});
 const prices=[[69,31],[899,485],[138,88],[65,31.5],[329,165],[569,320],[159,79.5],[29.9,15]];
 const model=Stock.products.map((p,i)=>({...p,retail:prices[i][0],cost:prices[i][1],category:({'袜子':'服装','羽毛球':'配件','其他':''})[p.category]??p.category}));
 let lastWriteErr=null;
 let writeFailed=false;

 function bind(s){
   s.catalog??=[];
   Stock.products.splice(0,Stock.products.length,...s.catalog);
   Stock.categories.splice(0,Stock.categories.length,...new Set(s.catalog.map(p=>p.category).filter(Boolean)));
 }
 function ensurePhase(r){
   if(!r)return;
   if(!r.phase)r.phase=(r.end||r.archived||r.voided)?'finished':'scanning';
 }
 function hasActiveWork(s){
   if(!s)return false;
   if((s.scanRows||[]).length>0||(s.pending||[]).length>0)return true;
   const activeRounds=(s.rounds||[]).filter(r=>r&&!r.end&&!r.archived&&!r.voided&&r.phase!=='idle');
   if(!activeRounds.length)return false;
   return activeRounds.some(r=>r.paused||(r.scanCounts&&Object.keys(r.scanCounts).length>0)||(s.ledger&&r.source));
 }
 function hasRealWorkspaceData(s){
   if(!s||s.isDemo)return false;
   return hasAnyWorkspaceData(s)||hasActiveWork(s);
 }
 function activeRoundCount(s){
   return (s?.rounds||[]).filter(r=>r&&!r.end&&!r.archived&&!r.voided&&r.phase!=='idle').length;
 }
 function hasAnyWorkspaceData(s){
   return !!(s&&(s.ledger||(s.catalog||[]).length||(s.scanRows||[]).length||(s.pending||[]).length||Object.keys(s.counts||{}).length||Object.keys(s.confirmedStock||{}).length||(s.rounds||[]).some(r=>!r.archived&&(r.items||[]).length)));
 }
 function makeStandbyRound(s){
   return {
     id:0,
     archiveId:'',
     source:'',
     phase:'idle',
     start:'',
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
     scanCounts:{},
     serviceDone:{},
     frozenPrices:{},
     frozenExpected:{},
     events:[],
     offset:(s.logs||[]).length
   };
 }
 function load(){
  const raw=localStorage.getItem(key);
  let s=null;
  if(raw){
    try{s=JSON.parse(raw);}catch{s=null;}
  }else if(typeof ShishuSummary!=='undefined'&&ShishuSummary.demoSeed){
    /* 首次无本地存档时载入明确标注的「模拟数据」；清空后不会再生。 */
    s=ShishuSummary.demoSeed();
  }
  if(!s)s=Stock.initial();
  s.empty??=false;s.archives??=[];s.archive??={name:'',date:'',createdAt:''};s.lastSyncedArchive??=null;
  s.confirmedStock??={};
  if(!s.ledger&&!s.empty&&!s.cleared&&!s.isDemo&&(s.catalog||[]).length){
    const fix=c=>({'袜子':'服装','羽毛球':'配件','其他':''})[c]??c;
    for(const p of s.catalog||[])p.category=fix(p.category);
    for(const id in s.productCategories||{}){const c=fix(s.productCategories[id]);if(c)s.productCategories[id]=c;else delete s.productCategories[id]}
    for(const u of s.pending||[])u.category=fix(u.category);
    s.customCategories=(s.customCategories||[]).filter(c=>['服务项','服装','配件','球拍','鞋','羽毛球线'].includes(c));
    for(const rd of s.rounds||[])for(const o of rd.items||[])o.r[2]=fix(o.r[2])||'未填品类';
  }
  bind(s);
  s.originalLedger??=s.ledgerHistory?.find(b=>b.catalog)?structuredClone({name:s.ledgerHistory.find(b=>b.catalog).name,time:s.ledgerHistory.find(b=>b.catalog).time,catalog:s.ledgerHistory.find(b=>b.catalog).catalog,values:s.ledgerHistory.find(b=>b.catalog).values}):undefined;
  s.scanRows??=[];s.rounds??=[];
  if(s.ledger&&!s.isDemo)s.rounds=s.rounds.filter(rd=>rd.source);
  const currentRound=s.rounds.at(-1);let migrated=false;
  for(const rd of s.rounds){
    ensurePhase(rd);
    if(rd!==currentRound&&rd.end&&!rd.archived){rd.archived=true;migrated=true;}
  }
  const seenIds=new Set();let hasDup=false;
  for(const rd of s.rounds){if(rd.id&&seenIds.has(rd.id))hasDup=true;if(rd.id)seenIds.add(rd.id);}
  if(hasDup){s.rounds.forEach((rd,i)=>{rd.id=i+1;});migrated=true;}
  /* 只对进行中轮次校准条目；已结束/已归档/已作废的历史快照严禁随当前资料变动！ */
  for(const rd of s.rounds){
    if(rd.archived||rd.voided||rd.end||rd.phase==='idle')continue;
    const isReview=rd.phase==='reviewing';
    for(const o of rd.items||[]){
      const e=o.r[3],a=o.r[4];
      const isSvc=topCategory(o.r[2])==='服务项';
      o.r[0]=e==null?'陌生商品':a===null?(isSvc?'未处理':(isReview?'漏扫':'未盘')):a>e?'盘盈':a<e?'盘亏':'相符';
      o.r[8]=(o.r[8]&&o.r[8]!=='未标记')?'特别标注':'';
      o.done='';
    }
  }
  // 排查旧档案重复进行中轮次：绝不擅自将真实未完成轮次标为完成，仅记录告警供界面提示
  const activeCount=activeRoundCount(s);
  s.activeRoundWarning=activeCount>1?('检测到 '+activeCount+' 个未完成轮次，请先在差异对账/盘点记录核对处理；不会擅自标记为完成。'):'';
  if(!s.rounds.length){
    if(s.cleared||s.empty||!s.ledger&&!(s.catalog||[]).length)s.rounds.push(makeStandbyRound(s));
    else start(s);
  }
  const r=s.rounds.at(-1);
  if(r&&r.phase!=='idle'){
    if(!r.frozenPrices)r.frozenPrices=Object.fromEntries(s.catalog.map(p=>[p.code,{retail:p.retail,cost:p.cost}]));
    if(!r.frozenExpected)r.frozenExpected=Object.fromEntries(s.catalog.map(p=>[p.code,p.expected]));
    if(!r.archiveId)r.archiveId=s.archive?.id||('ARC-'+Date.now().toString(36).toUpperCase());
  }
  if(migrated||!raw)try{localStorage.setItem(key,JSON.stringify(s));}catch{}
  return s;
 }
 function start(s){
  const histMax=(s.archives||[]).reduce((m,a)=>Math.max(m,...(a.rounds||[]).map(r=>Number(r.id)||0)),0);
  const nextId=Math.max(histMax,s.rounds.reduce((m,r)=>Math.max(m,Number(r.id)||0),0))+1;
  const archiveId=s.archive?.id||('ARC-'+Date.now().toString(36).toUpperCase());
  s.archive??={};if(!s.archive.id)s.archive.id=archiveId;
  s.rounds=s.rounds.filter(r=>r.phase!=='idle');
  s.rounds.push({
    id:nextId,
    archiveId,
    source:s.ledger?.name||s.archive?.name||'',
    phase:'scanning',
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
    scanCounts:{},
    serviceDone:{},
    frozenPrices:Object.fromEntries((s.catalog||[]).map(p=>[p.code,{retail:p.retail,cost:p.cost}])),
    frozenExpected:Object.fromEntries((s.catalog||[]).map(p=>[p.code,p.expected])),
    events:[{time:now(),text:'冻结账面 · '+(s.ledger?.name||s.archive?.name||'新建盘点')}],
    offset:(s.logs||[]).length
  });
 }
 /* 冻结完整快照：保证结束后/归档后品名、品类、价格、备注、扫码流水不随当前修改而变 */
 function freezeRoundSnapshot(s,r){
  if(!r||r.frozenSnapshot)return r;
  r.frozenCatalog=structuredClone(s.catalog||[]);
  r.frozenCategories=structuredClone(s.productCategories||{});
  r.frozenNotes=structuredClone(s.productNotes||{});
  r.frozenScanRows=structuredClone(s.scanRows||[]);
  r.frozenHolds=structuredClone(s.holds||[]);
  r.frozenSnapshot=true;
  return r;
 }
 function setPhase(s,phase){
  const r=s.rounds?.at(-1);
  if(!r||r.end||r.archived||r.voided||r.phase==='idle')return false;
  if(phase!=='scanning'&&phase!=='reviewing')return false;
  if(r.phase===phase)return false;
  r.phase=phase;
  r.events.push({time:now(),text:phase==='reviewing'?'进入核对阶段（点击「我扫完了」，未扫码转为漏扫待核实）':'返回扫码阶段（继续补扫）'});
  sync(s);
  return true;
 }
 function pauseRound(s){
  const r=s.rounds?.at(-1);
  if(!r||r.end||r.archived||r.voided||r.paused||r.phase==='idle')return false;
  r.paused=true;r.pausedAt=now();
  r.events.push({time:r.pausedAt,text:'暂停本轮盘点（进度保留，可随时续盘）'});
  return true;
 }
 function resumeRound(s){
  const r=s.rounds?.at(-1);
  if(!r||r.end||r.archived||r.voided||!r.paused||r.phase==='idle')return false;
  r.paused=false;r.pausedAt='';
  r.events.push({time:now(),text:'继续盘点'});
  return true;
 }
 function endRound(s){
  const r=s.rounds?.at(-1);
  if(!r||r.end||r.archived||r.voided||r.phase==='idle')return false;
  sync(s);
  r.paused=false;r.pausedAt='';
  r.phase='finished';
  r.end=now();r.endedAt=r.end;
  r.archived=true;
  freezeRoundSnapshot(s,r);
  r.events.push({time:r.end,text:'结束盘点并自动归档 · 冻结完整快照（普通扫码与编辑已锁定）'});
  archiveSingleRound(s,r);
  return true;
 }
 function voidRound(s,reason){
  const r=s.rounds?.at(-1);
  if(!r||r.voided||r.archived||r.phase==='idle')return false;
  sync(s);
  r.voided=now();
  r.voidReason=String(reason||'未填写原因').trim().slice(0,120);
  r.paused=false;
  r.phase='voided';
  if(!r.end){r.end=r.voided;r.endedAt=r.voided;}
  freezeRoundSnapshot(s,r);
  r.events.push({time:r.voided,text:'作废本轮 · 原因：'+r.voidReason+'（保留历史只读，不计有效结果）'});
  archiveSingleRound(s,r);
  return true;
 }
 function archiveSingleRound(s,r){
  if(!r||r.phase==='idle')return null;
  s.archives??=[];
  const archId=r.archiveId||s.archive?.id||('ARC-'+Date.now().toString(36).toUpperCase());
  const roundKey=archId+'#R'+r.id;
  const dup=s.archives.find(a=>a.roundKey===roundKey||(a.id===archId&&(a.rounds||[]).some(x=>String(x.id)===String(r.id))));
  if(dup){
    // 幂等：已有相同归档，不再重复追加
    return dup;
  }
  const snapRound=structuredClone(r);
  snapRound.archived=true;
  const entry={
    id:archId,
    roundKey,
    name:s.archive?.name||(s.ledger?.name?s.ledger.name.replace(/\.(xlsx|csv|tsv)$/i,''):('第 '+r.id+' 轮盘点')),
    date:(r.endedAt||r.end||r.start||now()).slice(0,10),
    createdAt:s.archive?.createdAt||r.start||now(),
    archivedAt:now(),
    source:r.source||s.ledger?.name||(s.isDemo?'模拟数据':'未导入'),
    isDemo:!!s.isDemo,
    rounds:[snapRound],
    scanRows:structuredClone(r.frozenScanRows||s.scanRows||[]),
    holds:structuredClone(r.frozenHolds||s.holds||[]),
    catalog:structuredClone(r.frozenCatalog||s.catalog||[]),
    productCategories:structuredClone(r.frozenCategories||s.productCategories||{}),
    productNotes:structuredClone(r.frozenNotes||s.productNotes||{})
  };
  s.archives.unshift(entry);
  return entry;
 }
 /*
  * PRD v1.3 补充整改第 4 条：结束盘点一次操作（原子闭环、幂等防重复）
  * 1. 冻结完整快照
  * 2. 自动归档到历史记录（去重幂等）
  * 3. 仅用已确认的实物 SKU 更新 confirmedStock 和 catalog.actual（不虚构货位；未盘/待核/服务待处理保留原库存；陌生商品不入账）
  * 4. 清空扫码/账面/差异工作区，保留实际库存、卖场货位、人工资料与全部历史；不制造空轮次
  */
 function finishRoundOnce(s){
  const r=s.rounds?.at(-1);
  if(!r||r.phase==='idle'||r.voided||r.archived){
    return {ok:false,reason:'already_finished',message:'当前没有可结束的进行中盘点，不会重复归档或覆盖库存。'};
  }
  const hasItems=(r.items||[]).length>0||(s.catalog||[]).length>0||!!s.ledger;
  if(!hasItems){
    return {ok:false,reason:'empty',message:'当前没有盘点数据，无需结束。'};
  }
  if(r.syncedAt&&r.archived){
    return {ok:false,reason:'already_synced',message:'本轮已完成并归档，不会重复操作。'};
  }
  // 先同步进行中数据，再冻结
  if(!r.end){
    sync(s);
    r.paused=false;r.pausedAt='';
    r.end=now();r.endedAt=r.end;
  }
  const t=now();
  const pendingHoldIds=(s.holds||[]).filter(h=>h.status==='pending').map(h=>h.id);
  const sum=typeof ShishuSummary!=='undefined'?ShishuSummary.compute(r.items||[],{pendingHoldIds}):null;
  const allRows=sum?sum.allRows:[];
  s.confirmedStock??={};
  let updated=0,kept=0,unknown=0;
  for(const item of allRows){
    if(item.isUnknown){unknown++;continue;}
    // 第 9 条：账面零但未扫码 (actual == null) 或未确认项，绝不写入空值或覆盖原库存
    if(!item.isConfirmed||item.actual==null||!Number.isFinite(item.actual)){kept++;continue;}
    const p=(s.catalog||[]).find(x=>x.code===item.code);
    if(!p){unknown++;continue;}
    // 只更新确认库存总数，不凭空修改/制造货位 counts！
    s.confirmedStock[item.code]=item.actual;
    p.actual=item.actual;
    updated++;
  }
  s.confirmedAt=t;
  r.syncedAt=t;
  r.phase='finished';
  r.archived=true;
  r.events.push({time:t,text:'结束并归档本轮 · 更新已确认库存 '+updated+' SKU · 保留原库存 '+kept+' SKU · 陌生未入账 '+unknown+' SKU'});
  freezeRoundSnapshot(s,r);
  const archEntry=archiveSingleRound(s,r);
  // 清空本轮工作区（扫码、账面、差异），保留 confirmedStock、catalog、counts（现有货位）、历史记录与人工资料
  s.scanRows=[];
  s.pending=[];
  s.ledger=null;
  s.holds=(s.holds||[]).filter(h=>h.status==='pending');
  s.archive={id:'',name:'',date:now().slice(0,10),createdAt:''};
  s.rounds=[makeStandbyRound(s)];
  s.empty=false;
  s.cleared=false;
  return {ok:true,updated,kept,unknown,archive:archEntry,time:t};
 }
 function nextRound(s){
  const r=s.rounds?.at(-1);
  if(!r||!r.end||r.phase==='idle')return null;
  if(!r.archived){freezeRoundSnapshot(s,r);r.archived=true;archiveSingleRound(s,r);}
  s.scanRows=[];s.pending=[];s.holds=(s.holds||[]).filter(h=>h.status==='pending');
  start(s);sync(s);return s;
 }
 function blankArchive(name,date){
  return {schema:2,empty:true,cleared:false,isDemo:false,catalog:[],ledger:null,originalLedger:undefined,ledgerHistory:[],counts:{},unassigned:{},rounds:[],scanRows:[],pending:[],holds:[],logs:[],productNotes:{},productCategories:{},customCategories:[],categoryRenames:{},deletedCategories:[],confirmedStock:{},confirmedAt:'',archive:{id:'',name:name||'',date:date||now().slice(0,10),createdAt:''},lastSyncedArchive:null};
 }
 function snapshotArchive(s){
  const roundsCopy=structuredClone(s.rounds||[]).filter(r=>r.phase!=='idle');
  for(const r of roundsCopy){
    if(!r.frozenSnapshot&&(r.end||r.archived||r.voided)){
      r.frozenCatalog=structuredClone(s.catalog||[]);
      r.frozenCategories=structuredClone(s.productCategories||{});
      r.frozenNotes=structuredClone(s.productNotes||{});
      r.frozenScanRows=structuredClone(s.scanRows||[]);
      r.frozenHolds=structuredClone(s.holds||[]);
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
    source:s.ledger?.name||(s.isDemo?'模拟数据':'未导入'),
    isDemo:!!s.isDemo,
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
  const roundsReal=(s.rounds||[]).filter(r=>r.phase!=='idle');
  if(!roundsReal.length)return s;
  s.archives??=[];
  const curId=s.archive?.id;
  const existingIdx=curId?s.archives.findIndex(a=>a.id===curId):-1;
  const snap=snapshotArchive(s);
  if(existingIdx>=0)s.archives[existingIdx]=snap;
  else s.archives.unshift(snap);
  return s;
 }
 function resetWorkspaceKeepMaster(s,meta,archiveOld=false){
  if(archiveOld&&hasActiveWork(s))archiveCurrent(s);
  s.scanRows=[];
  s.pending=[];
  s.holds=(s.holds||[]).filter(h=>h.status==='pending');
  s.rounds=[];
  s.logs=[];
  s.isDemo=false;
  s.cleared=false;
  s.empty=!(s.catalog||[]).length&&!s.ledger;
  s.archive={id:meta?.name?('ARC-'+Date.now().toString(36).toUpperCase()):'',name:meta?.name||'',date:meta?.date||now().slice(0,10),createdAt:meta?.name?now():''};
  s.lastSyncedArchive=null;
  bind(s);
  if(meta?.name)start(s);
  else s.rounds=[makeStandbyRound(s)];
  return s;
 }
 function newArchive(s,meta,opts={}){
  // 第 2 条：单人模式最多一个未完成任务；非强制放弃时拦截，绝不擅自标记完成或静默覆盖
  if(!opts.forceDiscard&&!opts.archiveOld&&!s.isDemo&&hasActiveWork(s)){
    lastWriteErr={code:'active_exists',message:'当前还有未完成的盘点任务，请先前往差异对账核对并结束，或显式选择放弃当前未完成盘点后再新建。'};
    return null;
  }
  return resetWorkspaceKeepMaster(s,meta,!!opts.archiveOld);
 }
 function exitArchive(s){
  // 退出不自动制造空轮次
  return resetWorkspaceKeepMaster(s,{name:'',date:now().slice(0,10)},false);
 }
 function loadDemo(s){
  if(typeof ShishuSummary==='undefined'||!ShishuSummary.demoSeed)return false;
  // 第 5 条：禁止在已有正式商品/库存/货位/进行中任务的工作区载入模拟数据
  if(hasRealWorkspaceData(s)){
    lastWriteErr={code:'real_data_protected',message:'当前工作区已有正式商品、库存、货位或进行中盘点，禁止载入模拟数据覆盖。请先结束归档或清空五个工作页后再体验示例。'};
    return false;
  }
  const fresh=ShishuSummary.demoSeed();
  fresh.revision=(s.revision||0);
  // 保留用户已存在的真实历史归档（模拟数据与正式数据隔离，不删历史）
  const realHist=(s.archives||[]).filter(a=>!a.isDemo);
  fresh.archives=[...realHist,...(fresh.archives||[])];
  for(const k of Object.keys(s))delete s[k];
  Object.assign(s,fresh);
  bind(s);sync(s);
  return true;
 }
 function restart(s,ledger){
  const hadRealMaster=!!(s.catalog||[]).length&&!s.isDemo;
  const priorConfirmed=hadRealMaster?structuredClone(s.confirmedStock||{}):{};
  const priorCounts=hadRealMaster?structuredClone(s.counts||{}):{};
  const priorUnassigned=hadRealMaster?structuredClone(s.unassigned||{}):{};
  const oldNotes=hadRealMaster?s.productNotes:{};
  const oldCats=hadRealMaster?s.productCategories:{};
  const oldHolds=hadRealMaster?s.holds:[];
  const oldCustom=hadRealMaster?(s.customCategories||[]):[];
  const oldRenames=hadRealMaster?(s.categoryRenames||{}):{};
  const oldDeleted=hadRealMaster?(s.deletedCategories||[]):[];

  if(ledger){
    // 正式导入与模拟数据彻底隔离：不沿用模拟货位/备注/分类/挂单！
    s.catalog=structuredClone(ledger.catalog).map(p=>({...p,locations:Array.isArray(p.locations)?p.locations:[]}));
    s.ledger={name:ledger.name,time:ledger.time,values:ledger.values};
    s.originalLedger=structuredClone({name:ledger.name,time:ledger.time,catalog:s.catalog,values:ledger.values});
    const prev=s.ledgerHistory||[];
    s.ledgerHistory=[{name:ledger.name,time:ledger.time,values:ledger.values,catalog:s.catalog},...prev.filter(b=>!b.isDemo)].map((b,i)=>({name:b.name,time:b.time,values:b.values,...(i<2&&b.catalog?{catalog:b.catalog}:{})}));
    s.empty=false;s.cleared=false;s.isDemo=false;
    s.confirmedStock=priorConfirmed;
    s.counts=priorCounts;
    s.unassigned=priorUnassigned;
    s.scanRows=[];s.pending=[];
    // 只保留已有真实商品上的备注/分类/挂单，不虚构货位、不覆盖 confirmedStock
    const keepIds=new Set(s.catalog.map(p=>p.id));
    s.productNotes=Object.fromEntries(Object.entries(oldNotes||{}).filter(([id])=>keepIds.has(id)));
    s.productCategories=Object.fromEntries(Object.entries(oldCats||{}).filter(([id])=>keepIds.has(id)));
    s.holds=(oldHolds||[]).filter(h=>h.status==='pending'&&keepIds.has(h.id));
    s.customCategories=[...oldCustom];
    s.categoryRenames={...oldRenames};
    s.deletedCategories=[...oldDeleted];
    s.archive={id:'ARC-'+Date.now().toString(36).toUpperCase(),name:ledger.name.replace(/\.(xlsx|csv|tsv)$/i,''),date:now().slice(0,10),createdAt:now()};
    bind(s);
    start(s);
    sync(s);
  }else{
    // 作废重开：沿用当前冻结账面，从扫描阶段零扫码开始
    s.scanRows=[];s.pending=[];
    s.holds=(s.holds||[]).filter(h=>h.status==='pending');
    start(s);
    sync(s);
  }
 }
 function sync(s){
  const r=s.rounds?.at(-1);
  if(!r||r.archived||r.voided||r.end||r.phase==='idle')return r;
  ensurePhase(r);
  const isReview=r.phase==='reviewing';
  const old=new Map((r.items||[]).map(o=>[o.code,o]));
  const pendingHoldIds=new Set((s.holds||[]).filter(h=>h.status==='pending').map(h=>h.id));
  const list=(s.catalog||[]).map(p=>{
   const e=r.frozenExpected&&Object.hasOwn(r.frozenExpected,p.code)?r.frozenExpected[p.code]:p.expected,cat=s.productCategories?.[p.id]||p.category||'未填品类',topCat=topCategory(cat)||'未填品类',isService=topCat==='服务项';
   const serviceDone=isService&&(r.serviceDone?.[p.id]||Stock.roundCount(s,p.id)!=null);
   const a=isService&&!serviceDone?null:Stock.roundCount(s,p.id);
   const hasHold=pendingHoldIds.has(p.id);
   const kind=e==null?'陌生商品':hasHold&&a!=null?'差异待定':a===null?(isService?'未处理':(isReview?'漏扫':'未盘')):a>e?'盘盈':a<e?'盘亏':'相符';
   const hint=({
     相符:'数量一致',
     盘亏:'扫到但少于账面，回架核对',
     盘盈:'实物多于账面，查是否漏录入',
     未盘:'尚未扫到此商品（扫完后点「我扫完了」进入核对）',
     漏扫:'核对阶段仍未扫到，请补扫或确认',
     陌生商品:'账面无此商品，核实前不入账',
     差异待定:'存在未核实挂单，核实后再确认差异',
     未处理:'服务项未处理，点扫码页「服务项处理」填实盘数量'
   })[kind];
   const frozen=r.frozenPrices?.[p.code];
   return {code:p.code,id:p.id,style:p.style||'',source:p.source,ledgerNote:p.ledgerNote||'',r:[kind,p.name,cat,e,a,frozen?frozen.retail:p.retail,frozen?frozen.cost:p.cost,hint],memberPrice:p.memberPrice??null}
  });
  for(const u of s.pending||[])list.push({code:u.code,style:'',note:u.note||'',r:['陌生商品',u.name||'陌生商品·待补信息',u.category||'未填品类',null,u.qty,u.retail??null,u.cost??null,'账面无此商品，核实前不入账']});
  r.items=list.map((o,i)=>{
   const prev=old.get(o.code);
   const changed=prev&&(prev.r[4]!==o.r[4]||prev.r[0]!==o.r[0]||prev.r[3]!==o.r[3]);
   const wasMarked=prev?.r[8]==='特别标注';
   o.r.push(wasMarked&&!changed?'特别标注':'',o.note!==undefined?o.note:(prev?.r[9]||s.productNotes?.[o.id]||o.ledgerNote||''));
   return {...o,i,done:'',markInvalidated:!!(wasMarked&&changed)}
  });
  const delta=(s.logs||[]).slice(0,Math.max(0,(s.logs||[]).length-(r.offset||0))).reverse();
  for(const e of delta){
   if(['scan','append','recount','unmatched'].includes(e.mode))r.scans=(r.scans||0)+1;
   const action=({scan:'扫码',append:'追加',recount:'重录',edit:'改信息',unmatched:'陌生商品',service:'服务项处理',undo:'撤销',transfer:'移动',note:'备注',allocate:'分配',rename:'改品名'})[e.mode]||e.mode;
   // 补充整改第 9 条：保留原始操作时间戳
   r.events.push({time:e.time||now(),text:action+' '+(e.code||e.id||'')+' '+(e.qty??e.after??'')});
  }
  r.offset=(s.logs||[]).length;
  return r;
 }
 /* 存储最低防护：写入失败或版本冲突绝不静默 reload 丢弃编辑，也不提示成功 */
 function write(s){
  let v=null;
  try{
    const raw=localStorage.getItem(key);
    v=raw?JSON.parse(raw):null;
  }catch{
    v=null;
  }
  if(v&&(v.revision||0)!==(s.revision||0)){
    writeFailed=true;
    lastWriteErr={code:'conflict',message:'检测到其他标签页或窗口已修改数据，为避免覆盖或丢失编辑，本次保存已暂停。请先备份当前数据或刷新核对。'};
    return false;
  }
  s.revision=(s.revision||0)+1;
  try{
    localStorage.setItem(key,JSON.stringify(s));
    writeFailed=false;
    lastWriteErr=null;
    return true;
  }catch(err){
    --s.revision;
    writeFailed=true;
    lastWriteErr={code:'quota',message:'保存失败：浏览器本地存储空间已满或被禁用，本次改动没有保存。'};
    return false;
  }
 }
 addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
 addEventListener('storage',e=>{
  if(e.key===key&&document.visibilityState==='visible'&&document.body.dataset.reconcileOpen!=='1'){
    // 不无提示刷新丢弃正在编辑的输入；仅触发自定义提示事件供页面展示冲突条
    try{window.dispatchEvent(new CustomEvent('shishu-storage-conflict'));}catch{}
  }
 });
 const cash=n=>n==null||!Number.isFinite(n)?'—':n.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
 /*
  * 补充整改第 2 条：全局清空五个工作页数据，保留全部历史盘点记录及界面、按钮；不自动加载示例。
  * 返回 {ok: boolean, message?: string}
  */
 function clearAll(currentState){
  let raw=null,existing=null;
  try{
    raw=localStorage.getItem(key);
    existing=raw?JSON.parse(raw):null;
  }catch{
    existing=null;
  }
  const source=existing||currentState;
  // 若检测到版本冲突且调用方传了 currentState，拒绝盲目清空！
  if(existing&&currentState&&(existing.revision||0)!==(currentState.revision||0)){
    writeFailed=true;
    lastWriteErr={code:'conflict',message:'检测到其他窗口已修改数据，清空已取消，避免误删。请先刷新核对后再操作。'};
    return {ok:false,error:lastWriteErr};
  }
  const preservedArchives=structuredClone(source?.archives||[]);
  const cleared={
    ...blankArchive('',now().slice(0,10)),
    archives:preservedArchives,
    rounds:[],
    cleared:true,
    empty:true,
    isDemo:false,
    revision:(existing?.revision||0)+1
  };
  cleared.rounds=[makeStandbyRound(cleared)];
  try{
    localStorage.setItem(key,JSON.stringify(cleared));
    try{localStorage.removeItem('shishu.inventory.sideWidth');sessionStorage.removeItem('shishu.inventory.view.v1');}catch{}
    writeFailed=false;
    lastWriteErr=null;
    return {ok:true,preservedCount:preservedArchives.length};
  }catch{
    writeFailed=true;
    lastWriteErr={code:'quota',message:'清空失败：浏览器存储不可写，原有数据未改动。'};
    return {ok:false,error:lastWriteErr};
  }
 }
 return {
  key,load,sync,write,restart,nextRound,newArchive,archiveCurrent,exitArchive,
  loadDemo,pauseRound,resumeRound,setPhase,endRound,voidRound,finishRoundOnce,
  freezeRoundSnapshot,clearAll,hasActiveWork,hasAnyWorkspaceData,hasRealWorkspaceData,activeRoundCount,makeStandbyRound,
  cash,model,
  writeFailed:()=>writeFailed,
  lastError:()=>lastWriteErr
 };
})();
document.addEventListener('visibilitychange',()=>{
 if(document.visibilityState==='visible'){
  let actual=null;
  try{actual=JSON.parse(localStorage.getItem(Store.key)||'null');}catch{actual=null;}
  const current=document.querySelector('#desktop')?(typeof work!=='undefined'?work:null):(typeof stock!=='undefined'?stock:null);
  if(actual&&current&&current.revision!==actual.revision&&document.body.dataset.reconcileOpen!=='1'){
    try{window.dispatchEvent(new CustomEvent('shishu-storage-conflict'));}catch{}
  }
 }
});
