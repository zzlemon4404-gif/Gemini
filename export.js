'use strict';
/* 按图片 Excel 导出：毛重及后面的列不要，只留货号和门店会员价；新增PRD v1.3 完整六表工作簿导出 */
const exportHeaders='商品类型|条码/简码|品名|库存|门店零售价(元)|平均进货价|售卖方式|系统末级品类|店内末级品类|款号|门店会员价(元)'.split('|');

function _xmlEsc(s){
 return String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}
function _colLetter(j){
 let n=j,out='';
 do{out=String.fromCharCode(65+n%26)+out;n=Math.floor(n/26)-1;}while(n>=0);
 return out;
}
function _sheetXml(rows,widths){
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 const cols=widths&&widths.length?'<cols>'+widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('')+'</cols>':'';
 const body=rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>{
  const ref=_colLetter(j)+(i+1);
  if(typeof v==='number'&&Number.isFinite(v))return '<c r="'+ref+'"><v>'+v+'</v></c>';
  return '<c r="'+ref+'" t="inlineStr"><is><t>'+_xmlEsc(v)+'</t></is></c>';
 }).join('')+'</row>').join('');
 return '<worksheet xmlns="'+ns+'">'+cols+'<sheetData>'+body+'</sheetData></worksheet>';
}
async function _downloadWorkbook(sheets,filename){
 const zip=new JSZip(),xml='<?xml version="1.0" encoding="UTF-8"?>';
 const ns='http://schemas.openxmlformats.org/',doc=ns+'officeDocument/2006/relationships',sheetNs=ns+'spreadsheetml/2006/main';
 const ct='application/vnd.openxmlformats-officedocument.spreadsheetml.';
 const add=(path,s)=>zip.file(path,xml+s);
 add('[Content_Types].xml','<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="'+ct+'worksheet+xml"/>').join('')+'<Override PartName="/xl/workbook.xml" ContentType="'+ct+'sheet.main+xml"/></Types>');
 add('_rels/.rels','<Relationships xmlns="'+ns+'package/2006/relationships"><Relationship Id="rId1" Type="'+doc+'/officeDocument" Target="xl/workbook.xml"/></Relationships>');
 add('xl/_rels/workbook.xml.rels','<Relationships xmlns="'+ns+'package/2006/relationships">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+doc+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'</Relationships>');
 add('xl/workbook.xml','<workbook xmlns="'+sheetNs+'" xmlns:r="'+doc+'"><sheets>'+sheets.map((s,i)=>'<sheet name="'+_xmlEsc(String(s.name).slice(0,31))+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>');
 sheets.forEach((s,i)=>add('xl/worksheets/sheet'+(i+1)+'.xml',_sheetXml(s.rows,s.widths)));
 const a=document.createElement('a');
 a.href=URL.createObjectURL(await zip.generateAsync({type:'blob',compression:'DEFLATE'}));
 a.download=filename;
 a.click();
 setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}

async function writeTable(items,archive){
 const rows=[archive?['类型',...exportHeaders,'差异','差异金额','差异成本','账面库存','异常标注','备注']:exportHeaders];
 items.forEach(o=>{
  const [kind,title,cat,exp,qty,price,cost,h,mark,note]=o.r;
  const kept=o.source?.length>exportHeaders.length?[0,1,2,3,4,5,6,7,8,11,12].map(k=>o.source[k]??''):o.source??[];
  const line=Array.from({length:exportHeaders.length},(_,k)=>kept[k]??'');if(archive)line.unshift(kind);
  const off=archive?1:0;
  line[off]||='标品';line[off+1]=o.code;line[off+2]=title;line[off+3]=qty??'';line[off+4]=price??'';line[off+5]=cost??'';
  line[off+8]=(String(cat||'').includes('/')?String(cat).split('/').slice(1).join('/'):cat)||line[off+8];
  line[off+9]=o.style||line[off+9];if(o.memberPrice!=null)line[off+10]=o.memberPrice;
  /* PRD v1.3 / D-004：未盘、服务项未处理、差异待定、陌生商品均不计入确认盈亏差异 */
  const unverified=kind==='未处理'||kind==='陌生商品'||kind==='差异待定'||exp==null||qty==null;
  const diff=unverified?null:qty-exp;
  if(archive)line.push(
    diff??(kind==='陌生商品'?'不计盈亏':'待定'),
    diff==null?(kind==='陌生商品'?'不计盈亏':'待定'):(price==null?'待定':+(price*diff).toFixed(2)),
    diff==null?(kind==='陌生商品'?'不计盈亏':'待定'):(cost==null?'待定':+(cost*diff).toFixed(2)),
    exp??'—',
    mark==='特别标注'?'特别标注':'',
    note||''
  );
  rows.push(line);
 });
 await _downloadWorkbook([{name:'库存',rows}],archive?'拾数盘点-差异明细.xlsx':'拾数盘点-库存.xlsx');
}

/* PRD v1.3 完整六表 Excel 导出：使用说明 / 商品汇总 / 账面快照 / 完整盘点表 / 差异明细 / 异常项 */
async function writeWorkbookFull(roundObj,opts={}){
 const items=roundObj?.items||[];
 const sum=typeof ShishuSummary!=='undefined'?ShishuSummary.compute(items,{
  category:opts.category||'',
  query:opts.query||'',
  specialFilter:opts.specialFilter||'',
  pendingHoldIds:opts.pendingHoldIds||[]
 }):null;
 const date=new Date().toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'});
 const archiveName=opts.archiveName||'未命名档案';
 const roundLabel='第 '+(roundObj?.id||1)+' 轮';
 const scope=sum?.isFiltered?('筛选范围（'+(opts.category||'全部品类')+(opts.query?' / 搜索:'+opts.query:'')+'）'):'全范围（完整盘点表）';
 const t=sum?.totals;

 const infoRows=[
  ['拾数盘点 · 完整六表导出（PRD v1.3 统一口径）'],
  ['档案名称',archiveName],
  ['轮次编号',roundLabel],
  ['来源文件',roundObj?.source||'模拟数据'],
  ['轮次状态',roundObj?.voided?'已作废':roundObj?.archived?'已归档':roundObj?.end?'已结束 · 已冻结':roundObj?.paused?'已暂停':'进行中'],
  ['导出时间',date],
  ['统计范围',scope],
  ['SKU / 款数 / 件数说明','SKU 为独立条码规格；款数按款号去重；件数为数量；多货位同一 SKU 去重计规格。'],
  ['D-004 覆盖与缺价说明','未盘不按 0 计算差异；部分已盘/待核/服务项未处理/陌生商品不计确认盈亏；缺价差异金额标「待定」并注明排除 SKU 数。'],
  ['缺价排除统计',t?('零售价缺 '+t.missingRetailSkus+' SKU，成本价缺 '+t.missingCostSkus+' SKU'):'—'],
  ['原账面说明','「账面快照」工作表严格使用本轮冻结账面数量，不使用实盘替代。']
 ];

 const summaryRows=[['品类','SKU数','款数','账面件数','已确认实盘件数','部分已盘小计','未盘SKU数','服务项待处理','陌生商品SKU','盘盈件数','盘亏件数','净差异','零售差额(已知)','成本差额(已知)','待定/缺价说明']];
 if(sum){
  for(const b of sum.byCategory){
   const note=[];
   if(b.missingRetailSkus)note.push('缺零售价'+b.missingRetailSkus);
   if(b.missingCostSkus)note.push('缺成本价'+b.missingCostSkus);
   if(b.uncountedSkus)note.push('未盘'+b.uncountedSkus);
   if(b.partialSkus)note.push('待核'+b.partialSkus);
   if(b.servicePendingSkus)note.push('服务待处理'+b.servicePendingSkus);
   if(b.unknownSkus)note.push('陌生'+b.unknownSkus+'(不计盈亏)');
   summaryRows.push([b.category,b.skuCount,b.styleCount,b.bookQty,b.confirmedActualQty,b.partialQty,b.uncountedSkus,b.servicePendingSkus,b.unknownSkus,b.gainQty,b.lossQty,b.netDiffQty,b.retailDiffKnown,b.costDiffKnown,note.join('；')||'完整可核']);
  }
  if(t){
   summaryRows.push(['合计',t.skuCount,t.styleCount,t.bookQty,t.confirmedActualQty,t.partialQty,t.uncountedSkus,t.servicePendingSkus,t.unknownSkus,t.gainQty,t.lossQty,t.netDiffQty,t.retailDiffKnown,t.costDiffKnown,(t.missingRetailSkus||t.missingCostSkus||t.hasPending)?'含待定/缺价，请核对':'完整可核']);
  }
 }

 const bookRows=[['条码','款号','品名','品类','冻结账面数量','冻结零售价','冻结进货价','备注']];
 const fullRows=[['状态','条码','款号','品名','品类','账面数量','实盘数量','确认差异','零售价','差异金额','进货价','差异成本','处理提示','标注','备注']];
 const diffRows=[['状态','条码','款号','品名','品类','账面数量','实盘数量','确认差异','零售价','差异金额','进货价','差异成本','备注']];
 const anomalyRows=[['异常类型','条码','款号','品名','品类','账面数量','实盘数量','处理提示','备注']];

 for(const o of (sum?sum.rows:[])){
  if(!o.isUnknown)bookRows.push([o.code,o.style,o.name,o.category,o.expected??'',o.retail??'',o.cost??'',o.note]);
  const dVal=o.diff??(o.isUnknown?'不计盈亏':'待定');
  const rVal=o.retailDiff??(o.isUnknown?'不计盈亏':'待定');
  const cVal=o.costDiff??(o.isUnknown?'不计盈亏':'待定');
  fullRows.push([o.statusLabel,o.code,o.style,o.name,o.category,o.expected??'',o.actual??'',dVal,o.retail??'',rVal,o.cost??'',cVal,o.hint,o.mark,o.note]);
  if(o.isConfirmed&&o.diff!==0){
   diffRows.push([o.statusLabel,o.code,o.style,o.name,o.category,o.expected??'',o.actual??'',o.diff,o.retail??'',o.retailDiff??'待定',o.cost??'',o.costDiff??'待定',o.note]);
  }
  if(o.isUnknown||o.isUncounted||o.isPartial||o.isServicePending||o.isMissingAnyPrice){
   const types=[];
   if(o.isUnknown)types.push('陌生商品');
   if(o.isUncounted)types.push('未盘/漏扫');
   if(o.isPartial)types.push('部分/待核');
   if(o.isServicePending)types.push('服务项未处理');
   if(o.isMissingAnyPrice)types.push('缺价');
   anomalyRows.push([types.join('、'),o.code,o.style,o.name,o.category,o.expected??'',o.actual??'',o.hint,o.note]);
  }
 }

 const safeName=archiveName.replace(/[\\/:*?"<>|]/g,'_').slice(0,30);
 const fname='拾数盘点_'+safeName+'_'+roundLabel.replace(/\s+/g,'')+'_'+date.slice(0,10)+'.xlsx';
 await _downloadWorkbook([
  {name:'使用说明',rows:infoRows,widths:[18,72]},
  {name:'商品汇总',rows:summaryRows,widths:[14,8,8,10,13,13,10,12,11,10,10,10,14,14,32]},
  {name:'账面快照',rows:bookRows,widths:[18,12,42,16,12,11,11,30]},
  {name:'完整盘点表',rows:fullRows,widths:[10,18,12,42,16,10,10,10,10,13,10,13,26,12,26]},
  {name:'差异明细',rows:diffRows,widths:[10,18,12,42,16,10,10,10,10,13,10,13,26]},
  {name:'异常项',rows:anomalyRows,widths:[18,18,12,42,16,10,10,26,26]}
 ],fname);
}

/* 店主账面表格式：标题行 + 统计行 + 8 列表头；原账面导出 strictly uses expected book quantities */
function writeBook8(){
 const list=(stock.catalog||[]).map(p=>({p,q:p.expected??0}));
 const total=list.reduce((n,o)=>n+(o.q||0),0);
 const date=new Date().toLocaleDateString('sv-SE');
 const rows=[['账面库存（原始账面导出 '+date+'）'],[list.length+' 个条码，账面合计 '+total+' 件；不使用实盘替代原账面'],['条码','款号','品名','品类','账面数量','零售价','进货价','备注']];
 for(const {p,q} of list)rows.push([p.code,p.style||'',p.name,p.category||'未填品类',q,p.retail??'',p.cost??'',p.ledgerNote||stock.productNotes?.[p.id]||'']);
 return _downloadWorkbook([{name:'账面库存',rows,widths:[17,13,50,14,11,11,11,42]}],'账面库存_'+date+'.xlsx');
}
window.exportBook8=writeBook8;
window.exportWorkbookFull=writeWorkbookFull;
document.addEventListener('click',e=>{
 if(e.target.closest('[data-export-full]')){
  const isRecon=!!document.querySelector('#desktop');
  const rd=isRecon?round:stock.rounds.at(-1);
  const w=isRecon?work:stock;
  const arcName=isRecon&&typeof activeArchiveName!=='undefined'?activeArchiveName:(w.archive?.name||'当前档案');
  writeWorkbookFull(rd,{archiveName:arcName,pendingHoldIds:(w.holds||[]).filter(h=>h.status==='pending').map(h=>h.id)});
  return;
 }
 if(e.target.closest('[data-export]')){
  const archive=!!document.querySelector('#desktop');
  if(archive){
   writeTable(round.items||[],true);
  }else{
   const sourceItems=(stock.rounds?.at(-1)?.items?.length?stock.rounds.at(-1).items:(stock.catalog||[]).map(p=>({code:p.code,id:p.id,style:p.style||'',memberPrice:p.memberPrice??null,r:['相符',p.name,p.category||'未填品类',p.expected,null,p.retail,p.cost,'','',stock.productNotes?.[p.id]||p.ledgerNote||'']})));
   writeTable(sourceItems.map(o=>{
    const p=Stock.products.find(p=>p.id===o.id||p.code===o.code);
    if(!p)return o;
    const r=[...o.r];
    const confirmed=stock.confirmedStock&&Object.hasOwn(stock.confirmedStock,p.code)?stock.confirmedStock[p.code]:(p.actual!=null?p.actual:Stock.totals(stock,p).amount);
    r[4]=confirmed;
    return {...o,r};
   }),false);
  }
 }
});
