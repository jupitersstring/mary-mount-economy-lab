/* All rights reserved. Written permission required. See LICENSE. */
'use strict';
// Economy and markets. Every figure on this view is computed by reconcile.py; this file only sets it on the page.
let reconcileCase='scenario';
const caseName=c=>c==='baseline'?'Reference':'Alternative';
const known=x=>x!=null&&Number.isFinite(x);
const proper=s=>s.replace(/^-/,'−');
const times=(x,n=2)=>known(x)?proper(fmt(x,n))+'×':'Unavailable';
const rate=(x,n=2)=>known(x)?proper(fmt(x*100,n))+'%':'Unavailable';
const nil=(x,n=2)=>Number(Math.abs(x).toFixed(n))===0;
const signed=(x,n=2,unit='')=>!known(x)?'Unavailable':(nil(x,n)?'':x>0?'+':'−')+fmt(Math.abs(x),n)+unit;
const points=(x,n=2)=>!known(x)?'Unavailable':signed(x*100,n,' pp');
const tone=(x,n=2)=>!known(x)||nil(x,n)?'quiet':x>0?'up':'dn';
const tapeText=(field,x)=>field.unit==='rate'?rate(x):times(x,3);
const tapeGap=(field,a,b)=>!known(a)||!known(b)?'Unavailable':field.unit==='rate'?points(a-b):signed(a-b,3,'×');
const gapTone=(field,x)=>!known(x)?'quiet':field.unit==='rate'?tone(x*100,2):tone(x,3);

// A table whose second column draws each row as a bar on one shared scale: totals stand on zero, steps float.
function barTable(headers,rows){
  const ends=rows.flatMap(r=>[r.from,r.to]).filter(known),low=Math.min(0,...ends),high=Math.max(0,...ends),span=(high-low)||1,W=300,x=v=>(v-low)/span*W;
  const t=el('table',{class:'bar-table'}),head=el('thead'),h=el('tr'),body=el('tbody');
  headers.forEach(s=>h.append(el('th',{scope:'col'},s)));head.append(h);t.append(head,body);
  for(const r of rows){
    const tr=el('tr',r.kind==='total'?{class:'total'}:{});tr.append(el('th',{scope:'row'},r.label));
    const cell=el('td',{class:'bar'});
    if(known(r.from)&&known(r.to)){
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      for(const[k,v]of Object.entries({viewBox:'0 0 '+W+' 14',preserveAspectRatio:'none',class:'impact-chart','aria-hidden':'true'}))svg.setAttribute(k,v);
      const add=(tag,attrs)=>{const e=document.createElementNS(svg.namespaceURI,tag);for(const[k,v]of Object.entries(attrs))e.setAttribute(k,v);svg.append(e);};
      const a=x(r.from),b=x(r.to),ink=CH.INK;
      if(r.kind==='total'||Math.abs(b-a)>.3)add('rect',{x:Math.min(a,b),y:3,width:Math.max(Math.abs(b-a),.8),height:8,fill:r.kind==='total'?ink.ink:r.to>=r.from?ink.up:ink.dn});
      else add('line',{x1:a,x2:a,y1:3,y2:11,stroke:ink.ink3,'stroke-width':.8,'vector-effect':'non-scaling-stroke'});
      add('line',{x1:x(0),x2:x(0),y1:0,y2:14,stroke:ink.ink3,'stroke-width':.8,'vector-effect':'non-scaling-stroke'});
      cell.append(svg);
    }
    tr.append(cell);
    for(const c of r.cells)tr.append(el('td',c.cls?{class:c.cls}:{},c.text));
    body.append(tr);
  }
  return t;
}
function waterfall(labels,parts,total){
  let level=0;const rows=labels.map((label,i)=>{const from=level;level+=parts[i].value;return {label,from,to:level,kind:'step',cells:parts[i].cells};});
  rows.push({label:total.label,from:0,to:total.value,kind:'total',cells:total.cells});return rows;
}

// The loop, live. Knobs and switches set the alternative; a change is recomputed at once when Live is on.
const KNOBS=[
  {keys:['equity_premium','terminal_equity_premium'],label:'Equity risk premium',min:0,max:.1,step:.0005},
  {keys:['terminal_growth'],label:'Growth at the horizon',min:0,max:.06,step:.0005},
  {keys:['policy_base'],label:'Policy-rate anchor',min:-.01,max:.1,step:.0005},
  {keys:['profit_share'],label:'Gross surplus share',min:.2,max:.5,step:.005},
  {keys:['payout'],label:'Payout of earnings',min:0,max:1,step:.01},
  {keys:['government_share'],label:'Government purchases',min:.1,max:.35,step:.005},
  {keys:['market_duration'],label:'Duration of the quoted multiple',min:1,max:40,step:.5},
  {keys:['market_delay'],label:'Quote adjustment delay',min:.125,max:5,step:.125}];
const SWITCHES=[
  {head:'Market loops'},
  {key:'equity_wealth_mpc',label:'Market feeds spending',options:[['Off',0],['On',.02]]},
  {key:'q_investment_response',label:'Market feeds investment',options:[['Off',0],['On',.5]]},
  {key:'liquidity_weight',label:'Money moves the quote',options:[['Off',0],['On',.5]]},
  {key:'sentiment_target',label:'Mood',options:[['Fear',-1],['Neutral',0],['Euphoria',1]]},
  {key:'market_extrapolation',label:'Growth the market sees',options:[['Anchored',0],['Mixed',.5],['Chased',1]]},
  {head:'Distribution, finance and the budget'},
  {key:'profit_investment_response',label:'Profits drive investment',options:[['Off',0],['On',.5]]},
  {key:'increasing_risk',label:'Lenders price gearing',options:[['Off',0],['On',.1]]},
  {key:'wage_pressure',label:'Tight capacity lifts wages',options:[['Off',0],['On',.2]]},
  {key:'interest_markup_response',label:'Dear money lifts markups',options:[['Off',0],['On',.5]]},
  {key:'fiscal_gap_response',label:'Budget leans against the cycle',options:[['Off',0],['On',1]]},
  {head:'Money and prices'},
  {key:'budget_balance_rule',label:'Sound finance: a balanced budget',options:[['Off',0],['On',1]]},
  {key:'markup_price_response',label:'Markups passed on in prices',options:[['Off',0],['On',1]]}];
const SECTOR={house:'#2F4F7F',firm:'#1C1A17',state:'#4F7A6B',lender:'#5F5D5B',world:'#9A7B4F'};
const knobText=(k,v)=>boot.schema[k].unit==='years'?fmt(v,v<10?2:1)+' yrs':proper(fmt(show(k,v),2))+(percent(k)?'%':'');
function buildKnobs(){
  for(const[target,source]of [['live-regime','archetype'],['live-experiment','experiment-select']]){
    for(const o of $(source).options)$(target).append(el('option',{value:o.value},o.textContent));
    $(target).addEventListener('change',()=>{$(source).value=$(target).value;$(source).dispatchEvent(new Event('change',{bubbles:true}));});
  }
  put('live-toggles',SWITCHES.map(sw=>{if(sw.head)return el('p',{class:'knob-head'},sw.head);const row=el('div',{class:'switch',role:'group','aria-label':sw.label}),seg=el('span',{class:'seg'});row.append(el('span',{},sw.label),seg);
    for(const[name,value]of sw.options){const b=el('button',{'data-switch':sw.key,'data-value':value,'aria-pressed':'false'},name);b.addEventListener('click',()=>{if(policy[sw.key]===value)return;remember();policy[sw.key]=value;selectedArchetype='custom';renderKnobs();dirty();message(sw.label+': '+name.toLowerCase()+'.');liveRun();});seg.append(b);}return row;}));
  put('live-sliders',KNOBS.map(spec=>{const k=spec.keys[0],id='knob-'+k,row=el('div',{class:'knob'}),input=el('input',{id,type:'range',min:spec.min,max:spec.max,step:spec.step,'data-knob':k}),out=el('output',{for:id});
    let fresh=true;const arm=()=>{fresh=true;};input.addEventListener('pointerdown',arm);input.addEventListener('keydown',arm);
    input.addEventListener('input',()=>{if(fresh){remember();fresh=false;}const v=Number(input.value);for(const key of spec.keys)policy[key]=v;selectedArchetype='custom';out.textContent=knobText(k,v);dirty();liveRun();});
    row.append(el('label',{for:id},spec.label),out,input);return row;}));
}
function renderKnobs(){
  $('live-regime').value=$('archetype').value;$('live-experiment').value=$('experiment-select').value;
  document.querySelectorAll('[data-switch]').forEach(b=>{const sw=SWITCHES.find(x=>x.key===b.dataset.switch),v=policy[sw.key],mine=Number(b.dataset.value);b.setAttribute('aria-pressed',String(sw.options.length>2?Math.abs(v-mine)<1e-12:mine===0?v===0:v!==0));});
  document.querySelectorAll('[data-knob]').forEach(input=>{const k=input.dataset.knob;if(document.activeElement!==input)input.value=policy[k];document.querySelector('output[for="'+input.id+'"]').textContent=knobText(k,policy[k]);});
}

// One year's flows, drawn to one scale: spending becomes income, income becomes profit, profit becomes price.
function renderFlow(R){
  const rows=result[reconcileCase].rows,f=rows[Math.min(frame,rows.length-1)],Y=f.nominal_gdp,ink=CH.INK,holder=$('flow-plate');
  const W=Math.max(700,Math.floor(holder.clientWidth)),top=30,PH=250,bw=12,left=4,market=188,colW=(W-left-market)/4,X=k=>k<4?left+k*colW:W-market,LH=25;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),add=(tag,attrs,text)=>CH.svgNode(svg,tag,attrs,text);
  const columns=[
    {title:'Spending',parts:[['Household consumption',f.cw+f.co,'house'],['Private investment',f.investment,'firm'],['Government purchases',f.government,'state'],['Net exports',f.net_exports,'world']]},
    {title:'Income',parts:[['Company gross surplus',f.gross_surplus,'firm'],['Land rent',f.rent,'house'],['Wages',f.wages,'house']]},
    {title:'Company accounts',parts:[['Net earnings',f.earnings,'firm'],['Corporate tax',f.tax_f,'state'],['Net interest',f.firm_interest,'lender'],['Depreciation',f.depreciation,'firm',true]]},
    {title:'Owners',parts:[['Dividends paid',f.dividend,'house'],['Retained',f.earnings-f.dividend,'firm']]}];
  let floor=top+PH;
  for(const c of columns){let y=top;c.segments=[];c.negatives=[];
    for(const[name,value,sector,hollow]of c.parts){if(!known(value)||Math.abs(value)/Y<.002)continue;
      if(value<0){c.negatives.push({name,value});continue;}
      const h=value/Y*PH;c.segments.push({name,value,sector,hollow,y0:y,y1:y+h});y+=h;}
    c.bottom=y;}
  const ribbon=(k,a0,a1,b0,b1)=>{const xa=X(k)+bw,xb=X(k+1),xm=(xa+xb)/2;add('path',{d:`M${xa},${a0}C${xm},${a0} ${xm},${b0} ${xb},${b0}L${xb},${b1}C${xm},${b1} ${xm},${a1} ${xa},${a1}Z`,fill:ink.wash});};
  ribbon(0,top,columns[0].bottom,top,columns[1].bottom);
  const surplus=columns[1].segments.find(s=>s.name==='Company gross surplus'),earnings=columns[2].segments.find(s=>s.name==='Net earnings');
  if(surplus)ribbon(1,surplus.y0,surplus.y1,top,columns[2].bottom);
  if(earnings)ribbon(2,earnings.y0,earnings.y1,top,columns[3].bottom);
  columns.forEach((c,k)=>{
    add('text',{x:X(k),y:12,class:'head'},c.title);
    for(const s of c.segments)add('rect',{x:X(k)+.5,y:s.y0+.5,width:bw-1,height:Math.max(s.y1-s.y0-1,.6),fill:s.hollow?ink.paper:SECTOR[s.sector],stroke:SECTOR[s.sector],'stroke-width':1});
    let at=top-LH+10;const labels=[...c.segments.map(s=>({...s,ideal:(s.y0+s.y1)/2+3})),...c.negatives.map(s=>({...s,ideal:c.bottom+14,negative:true}))];
    for(const s of labels){const y=Math.max(s.ideal-6,at+LH);at=y;const tx=X(k)+bw+8;
      if(!s.negative&&Math.abs(y-(s.ideal-6))>3)add('path',{d:`M${X(k)+bw},${s.ideal-3}L${tx-3},${y-3}`,fill:'none',stroke:ink.ink3,'stroke-width':.5});
      add('text',{x:tx,y,class:s.negative?'neg':''},s.negative?'Less '+s.name.toLowerCase():s.name);
      add('text',{x:tx,y:y+11,class:'fig'+(s.negative?' neg':'')},proper(fmt(s.value,1))+' · '+proper(fmt(s.value/Y*100,0))+'%');
      floor=Math.max(floor,y+14);}});
  // The market column keeps its own scale, in times GDP.
  const ax=X(4)+22,marks=[['Quoted value',f.quoted_cap_gdp,f.market_pe,'quoted'],['Foresight value',f.market_cap_gdp,f.pe,'foresight'],['Tape, opening date',R.tape.equity_gdp.value,null,'tape']].filter(m=>known(m[1]));
  add('text',{x:X(4),y:12,class:'head'},'Market price');
  if(marks.length){
    const high=Math.max(1,Math.ceil(Math.max(...marks.map(m=>m[1]))*1.1*2)/2),yv=v=>top+PH-v/high*PH;
    add('line',{x1:ax,x2:ax,y1:top,y2:top+PH,stroke:ink.ink3,'stroke-width':.8});
    for(const v of CH.ticks(0,high,4).filter(v=>v>=0&&v<=high)){add('line',{x1:ax-4,x2:ax,y1:yv(v),y2:yv(v),stroke:ink.ink3,'stroke-width':.8});add('text',{x:ax-7,y:yv(v)+4,'text-anchor':'end',class:'fig'},fmt(v,v%1?1:0)+'×');}
    let at=top-LH+4;
    for(const[name,value,multiple,kind]of [...marks].sort((a,b)=>b[1]-a[1])){const ym=yv(value),y=Math.max(ym-3,at+LH);at=y;
      if(kind==='tape')add('line',{x1:ax-6,x2:ax+10,y1:ym,y2:ym,stroke:ink.ink2,'stroke-width':1.4,'stroke-dasharray':'3 2'});
      else add('circle',{cx:ax,cy:ym,r:4,fill:kind==='quoted'?ink.brass:ink.paper,stroke:kind==='quoted'?ink.brass:ink.ink,'stroke-width':1.4});
      add('path',{d:`M${ax+6},${ym}L${ax+16},${y-3}`,fill:'none',stroke:ink.ink3,'stroke-width':.5});
      add('text',{x:ax+19,y},name);add('text',{x:ax+19,y:y+11,class:'fig'},times(value)+' GDP'+(known(multiple)?' · '+times(multiple,1)+' earnings':''));
      floor=Math.max(floor,y+14);}
    const quoted=marks.find(m=>m[3]==='quoted');
    if(quoted&&columns[3].segments.length){const x0=X(3)+bw/2,y1=yv(quoted[1]),xv=(x0+ax)/2;
      add('path',{d:`M${x0},${top}V${top-9}H${ax}V${top-2}`,fill:'none',stroke:ink.brass,'stroke-width':1});
      add('path',{d:`M${xv-6},${top-13}L${xv+6},${top-5}V${top-13}L${xv-6},${top-5}Z`,fill:ink.paper,stroke:ink.brass,'stroke-width':1});
      add('path',{d:`M${ax-3},${top-3}L${ax},${top+2}L${ax+3},${top-3}Z`,fill:ink.brass});}
  }else add('text',{x:X(4),y:top+14},'No quote on this path.');
  // Loops that return to spending: income always, the quote only when its switch is on.
  const feeds=f.equity_spending>0||result[reconcileCase].parameters.q_investment_response>0,ya=floor+12,yb=floor+34,arrow=(x,y,colour)=>add('path',{d:`M${x-3},${y+5}L${x},${y}L${x+3},${y+5}Z`,fill:colour});
  add('path',{d:`M${X(3)+bw/2},${columns[3].bottom+2}V${ya}H${X(0)+3}V${columns[0].bottom+4}M${X(1)+bw/2},${columns[1].bottom+2}V${ya}`,fill:'none',stroke:ink.ink3,'stroke-width':.8});
  arrow(X(0)+3,columns[0].bottom+2,ink.ink3);
  add('text',{x:X(0)+16,y:ya-4},'wages, rents and dividends return as spending');
  if(marks.length){
    add('path',{d:`M${ax},${top+PH+2}V${yb}H${X(0)+9}V${columns[0].bottom+4}`,fill:'none',stroke:feeds?ink.brass:ink.faint,'stroke-width':feeds?1.2:1,'stroke-dasharray':feeds?'none':'4 3'});
    arrow(X(0)+9,columns[0].bottom+2,feeds?ink.brass:ink.faint);
    add('text',{x:X(0)+16,y:yb-4},feeds?'the quoted value feeds '+(f.equity_spending>0?'spending ('+fmt(f.equity_spending,1)+' this year)':'')+(f.equity_spending>0&&result[reconcileCase].parameters.q_investment_response>0?' and ':'')+(result[reconcileCase].parameters.q_investment_response>0?'investment through q':''):'market feedback is off: the quote is a passive mark');
  }
  const H=yb+8;for(const[k,v]of Object.entries({viewBox:`0 0 ${W} ${H}`,role:'img',class:'flow','aria-label':'Flow of one year: spending, income, company accounts, owners and the market price'}))svg.setAttribute(k,v);svg.style.minWidth='700px';
  const scroller=el('div',{class:'table-scroll'});scroller.append(svg);
  const legend=el('div',{class:'flow-legend'});for(const[name,key]of [['Households','house'],['Companies','firm'],['Government','state'],['Lenders','lender'],['Rest of the world','world']]){const item=el('span'),chip=el('i');chip.style.background=SECTOR[key];item.append(chip,document.createTextNode(name));legend.append(item);}
  put('flow-plate',[el('figcaption',{},caseName(reconcileCase)+', year '+fmt(f.t,2)+': one year’s flows as shares of GDP ('+fmt(Y,1)+' model units)'),scroller,legend,el('p',{class:'chart-note'},'Bars share one scale, so a segment’s height is its share of GDP. The market column has its own scale, in times GDP. The valve marks where earnings are capitalised into a price.')]);
  const loop=(tag,title,text,state)=>{const d=el('div',{class:'loop '+state});d.append(el('span',{class:'tag'},tag),el('strong',{},title),document.createTextNode(text));return d;};
  const q=result[reconcileCase].parameters.q_investment_response>0;
  put('flow-loops',[
    loop('R1','Income returns to spending','Wages, rents, dividends and interest come back as consumption: '+fmt(f.cw+f.co,1)+' this year.','on'),
    loop('B1','Capacity, prices and the policy rate','Capacity in use '+rate(f.utilisation,1)+', inflation '+rate(f.inflation,1)+', policy rate '+rate(f.policy_rate)+', required return on equity '+rate(f.cost_of_equity)+'. A hotter economy raises the rate and lowers the multiple.','on'),
    loop('R2','The quote feeds spending',f.equity_spending>0?fmt(f.equity_spending,2)+' of this year’s spending comes out of quoted equity wealth.':'Off. Spending ignores the quoted value.',f.equity_spending>0?'on':'off'),
    loop('R3','The quote feeds investment',q?'Desired investment scales with Tobin’s q: '+times(f.tobin_q)+' now against '+times(rows[0].tobin_q)+' at the opening date.':'Off. Investment ignores the quoted value.',q?'on':'off')]);
}
function renderSimulation(){
  const p='sim-charts';
  put(p,[plot('Real output','real_gdp',{parent:p}),plot('Price level','price',{parent:p,unit:'Index, opening date = 1'}),plot('Capacity in use','utilisation',{parent:p,mode:'pct'}),
    plot('Net corporate earnings','earnings',{parent:p}),plot('Policy rate','policy_rate',{parent:p,mode:'pct'}),plot('Required return on equity','cost_of_equity',{parent:p,mode:'pct'}),
    plot('Quoted value / GDP','quoted_cap_gdp',{parent:p}),plot('Foresight value / GDP','market_cap_gdp',{parent:p}),plot('Sentiment','sentiment',{parent:p}),
    plot('Wage share of income','wage_share',{parent:p,mode:'pct'}),plot('Rate of profit on capital','profit_rate',{parent:p,mode:'pct'}),plot('Business gearing','gearing',{parent:p,unit:'Net debt / capital at replacement cost'})]);
}

function renderTape(R){
  const c=R.cases[reconcileCase],first=result[reconcileCase].rows[0],m=c.rates.model;
  const model={equity_gdp:c.equity.model.cap_gdp,profit_gdp:c.equity.model.earnings_gdp,nominal_10y:m.long_yield,real_10y:m.long_yield-m.expected_inflation,policy_rate:m.policy_now,credit_spread:m.credit_spread,equity_q:c.capital[0].equity_q_foresight,inflation:first.inflation,nominal_growth:m.nominal_growth};
  const t=el('table'),head=el('thead'),h=el('tr'),body=el('tbody');
  for(const s of ['Opening date','Tape',caseName(reconcileCase),'Gap','Date and source'])h.append(el('th',{scope:'col'},s));head.append(h);t.append(head,body);
  for(const[k,f]of Object.entries(R.fields)){
    const entry=R.tape[k],typed=Object.prototype.hasOwnProperty.call(market,k),tr=el('tr',{class:typed?'entered':entry.status});
    const id='tape-'+k,input=el('input',{id,type:'number',step:'any','aria-label':f.label+(f.unit==='rate'?', percent':', times'),placeholder:'enter'});
    const shown=typed?market[k]:entry.value;if(known(shown))input.value=f.unit==='rate'?(shown*100).toFixed(2):shown.toFixed(3);
    watch(input,()=>{if(input.value==='')delete market[k];else if(Number.isFinite(Number(input.value)))market[k]=Number(input.value)/(f.unit==='rate'?100:1);dirty();message('Tape figure changed. Run comparison to reconcile against it.');});
    const name=el('th',{scope:'row',title:f.help});name.append(el('label',{for:id},f.label));
    const figure=el('td');figure.append(input,document.createTextNode(f.unit==='rate'?' %':' ×'));
    const gap=known(shown)&&known(model[k])?shown-model[k]:null;
    tr.append(name,figure,el('td',{},tapeText(f,model[k])),el('td',{class:gapTone(f,gap)},tapeGap(f,shown,model[k])),
      el('td',{class:'status'},typed?'Entered by you'+(entry.status==='entered'?'':' · not yet run'):entry.status==='missing'?'Missing · enter a figure':entry.as_of+' · '+entry.source));
    body.append(tr);
  }
  put('tape',[t]);
}

function renderReadings(R){
  const e=R.cases[reconcileCase].equity,r=e.readings;
  if(!r){put('reading-lede',[note(e.reason)]);put('readings',[]);put('reading-note',[]);return;}
  const left=e.steps[3].change;
  put('reading-lede',[note(caseName(reconcileCase)+': the foresight value opens at '+times(e.model.cap_gdp)+' GDP and the tape shows '+times(e.observed.cap_gdp)+'. With profits'+(known(r.yield_shift)?' and the long yield':'')+' taken from the tape, '+signed(left,2,'×')+' GDP is left. Any one of these, alone, would close it.')]);
  const cell=(kicker,figure,against)=>{const d=el('div',{class:'reading-cell'});d.append(el('span',{class:'kicker'},kicker),el('span',{class:'figure'},figure),el('span',{class:'against'},against));return d;};
  put('readings',[
    cell('Premium alone',known(r.premium)?rate(r.premium):'No value',known(r.premium)?'equity risk premium · the model assumes '+rate(e.model.premium):'no required return in the model’s domain reaches the price'),
    cell('Growth alone',known(r.growth)?rate(r.growth):'No value',known(r.growth)?'terminal growth · the model assumes '+rate(e.model.growth):'no terminal growth in the model’s domain reaches the price'),
    cell('Profits alone',rate(r.profits,1),'after-tax profits / GDP · the tape shows '+rate(e.observed.earnings_gdp,1))]);
  put('reading-note',[el('p',{class:'chart-note'},r.note)]);
}

function renderEquityBridge(R){
  const e=R.cases[reconcileCase].equity;
  if(!e.steps){put('equity-bridge',[note(e.reason)]);put('equity-note',[]);return;}
  let before=0;const rows=e.steps.map(s=>{const from=s.kind==='total'?0:before;before=s.level;
    return {label:s.label,from:s.kind!=='total'&&!known(s.change)?null:from,to:s.level,kind:s.kind==='total'?'total':'step',
      cells:[{text:s.kind==='total'?'':signed(s.change,3,'×'),cls:s.kind==='total'?'':tone(s.change,3)},{text:times(s.level,3)}]};});
  put('equity-bridge',[barTable([caseName(reconcileCase)+', opening date','','Change, × GDP','Level, × GDP'],rows)]);
  put('equity-note',[table(['The same gap as two factors','Model','Tape'],[['After-tax profits / GDP',rate(e.model.earnings_gdp,1),rate(e.observed.earnings_gdp,1)],['Multiple: value / profits',times(e.model.pe,1),times(e.observed.pe,1)],['Value / GDP',times(e.model.cap_gdp,3),times(e.observed.cap_gdp,3)],['Long yield',rate(e.model.long_yield),rate(e.observed.long_yield)]]),
    el('p',{class:'chart-note'},'The steps are sequential, so their sizes depend on the stated order; their sum does not. The model’s quoted value, which adjusts with a delay, opens at '+times(e.model.quoted_cap_gdp)+' GDP on '+times(e.model.quoted_pe,1)+' earnings.')]);
}

function renderProfitBridge(R){
  const i=Math.min(frame,result.scenario.rows.length-1),b=R.cases.baseline.profits,s=R.cases.scenario.profits,chosen=R.cases[reconcileCase].profits;
  const triple=(x,y)=>[{text:proper(fmt(x))},{text:proper(fmt(y))},{text:signed(y-x),cls:tone(y-x)}];
  const rows=waterfall(R.profit_labels,R.profit_labels.map((_,k)=>({value:chosen.parts[i][k],cells:triple(b.parts[i][k],s.parts[i][k])})),{label:'Net corporate earnings',value:chosen.earnings[i],cells:triple(b.earnings[i],s.earnings[i])});
  put('profit-bridge',[barTable(['Year '+fmt(current().t,2)+', annual flow','','Reference','Alternative','Difference'],rows)]);
}

function renderRates(R){
  const b=R.cases.baseline.rates,s=R.cases.scenario.rates,o=s.observed,g=R.cases[reconcileCase].rates.gap,m=R.cases[reconcileCase].rates.model,h=fmt(s.model.horizon,0);
  const row=(label,key,tape,implied)=>[label,rate(b.model[key]),rate(s.model[key]),rate(tape)+(implied&&known(tape)?' implied':''),known(tape)?points(tape-s.model[key]):'Unavailable'];
  put('rates-table',[table(['','Reference','Alternative','Tape','Tape − alternative'],[
    row('Policy rate today','policy_now',o.policy_now),
    ['Policy rate expected over '+h+' years',rate(b.model.expected_policy),rate(s.model.expected_policy),'Not on the tape',''],
    row('Term premium','term_premium',R.cases.scenario.rates.gap.term_premium,true),
    row('10-year yield','long_yield',o.long_yield),
    row('Real rate expected over '+h+' years','expected_real',o.real_yield),
    row('Inflation expected over '+h+' years','expected_inflation',o.breakeven),
    row('Nominal growth','nominal_growth',o.nominal_growth),
    row('Growth less the 10-year yield','growth_less_yield',o.growth_less_yield),
    row('Corporate credit spread','credit_spread',o.credit_spread)])]);
  const lines=[];
  if(known(g.term_premium)){let text=caseName(reconcileCase)+': the tape’s 10-year yield stands '+points(g.term_premium)+' from the policy rate this path expects over '+h+' years; the model assumes a term premium of '+rate(m.term_premium)+'.';
    if(known(g.real)&&known(g.inflation))text+=' Of that, '+points(g.real)+' is the real yield against the path’s expected real rate and '+points(g.inflation)+' is breakeven inflation against the path’s expected inflation. The two parts sum to the whole.';lines.push(note(text));}
  else lines.push(note('Enter a 10-year yield on the tape to read the term premium the bond market implies.'));
  lines.push(el('p',{class:'chart-note'},'On the tape, the real rate is the inflation-indexed yield, expected inflation is the breakeven, and growth is the last four quarters. The model’s side is the average of its own path, not a forecast of the tape.'+(s.note?' '+s.note:'')));
  put('rates-note',lines);
}

function renderCapital(R){
  const c=R.cases[reconcileCase],open=c.capital[0],now=c.capital[Math.min(frame,c.capital.length-1)],q=R.tape.equity_q.value;
  put('capital-summary',[note(caseName(reconcileCase)+': at the opening date the quoted business is worth '+times(open.q_quoted)+' the replacement cost of its capital and the foresight value '+times(open.q_foresight)+'; at year '+fmt(current().t,2)+' they stand at '+times(now.q_quoted)+' and '+times(now.q_foresight)+'.'),
    note('Equity alone, over net worth at replacement cost: quoted '+times(open.equity_q_quoted)+', foresight '+times(open.equity_q_foresight)+(known(q)?', and '+times(q)+' on the tape ('+R.tape.equity_q.as_of+').':'. The tape has no figure.')+' A q above one says the market pays more for installed capital than it costs to build: rents, intangibles the accounts omit, or a low required return.')]);
  const rows=result[reconcileCase].rows,pair={baseline:{rows:rows.map(r=>({...r,_v:r.equity_value}))},scenario:{rows:rows.map(r=>({...r,_v:r.market_value})),valuation_error:result[reconcileCase].market_error}};
  const events=result.scenario.shocks,common={parent:'capital-charts',scale:'values'};
  put('capital-charts',[
    CH.plot({title:caseName(reconcileCase)+': quoted against foresight value',getter:'_v',runs:pair,frame,onInspect:inspectChart,options:{...common,unit:'Nominal model units',names:['Foresight value','Quoted value'],shocks:reconcileCase==='scenario'?events:[]}}),
    CH.plot({title:'Quote relative to foresight value',getter:'valuation_gap',runs:result,frame,onInspect:inspectChart,options:{...common,mode:'pct',unit:'Quoted value / foresight value − 1',shocks:events}}),
    CH.plot({title:'Tobin’s q: quoted business value / replacement cost',getter:'tobin_q',runs:result,frame,onInspect:inspectChart,options:{...common,unit:'Times replacement cost',shocks:events}}),
    CH.plot({title:'Quoted multiple: price / earnings',getter:'market_pe',runs:result,frame,onInspect:inspectChart,options:{...common,unit:'Times annual earnings',shocks:events}})]);
}

function renderWealthBridge(R){
  const i=Math.min(frame,result.scenario.rows.length-1),b=R.cases.baseline.wealth[i],s=R.cases.scenario.wealth[i],chosen=R.cases[reconcileCase].wealth[i];
  if(!known(chosen.change)){put('wealth-bridge',[note('The path has no foresight equity value, so the marked part cannot be separated.')]);return;}
  const triple=k=>[{text:known(b[k])?proper(fmt(b[k])):'Unavailable'},{text:known(s[k])?proper(fmt(s[k])):'Unavailable'},{text:known(b[k])&&known(s[k])?signed(s[k]-b[k]):'Unavailable',cls:known(b[k])&&known(s[k])?tone(s[k]-b[k]):'quiet'}];
  const keys=['saved','retained','marked','land'],labels=['Saved out of income','Retained by companies','Marked up or down by the market','Land marks'];
  if(b.issued||s.issued){keys.splice(1,0,'issued');labels.splice(1,0,'Received as new base');}
  put('wealth-bridge',[barTable(['Year 0 to year '+fmt(current().t,2),'','Reference','Alternative','Difference'],waterfall(labels,keys.map(k=>({value:chosen[k],cells:triple(k)})),{label:'Change in household wealth',value:chosen.change,cells:triple('change')}))]);
}

function renderAnchors(R){
  const a=R.anchors,figure=(k,v)=>known(v)?proper(fmt(show(k,v),2))+(percent(k)?'%':''):'Unavailable',ready=a.items.filter(x=>x.status==='ready').length;
  $('tape-anchors').disabled=busy||!ready;
  put('anchor-table',[table(['Opening assumption','Now','From the tape','Basis'],a.items.map(x=>[label(x.parameter),figure(x.parameter,x.current),x.status==='ready'?figure(x.parameter,x.value):'Not applied'+(known(x.value)?' ('+figure(x.parameter,x.value)+')':''),x.basis+(x.reason?'. '+x.reason:'')]))]);
  const lines=[];
  if(a.check&&a.check.error)lines.push(note('With the available anchors applied the reference path fails: '+a.check.error));
  else if(a.check)lines.push(note('With the available anchors applied the reference opens at '+rate(a.check.utilisation,1)+' of capacity with profits at '+rate(a.check.earnings_gdp,1)+' of GDP, a foresight value of '+times(a.check.cap_gdp)+' GDP, a long yield of '+rate(a.check.long_yield)+' and a policy rate of '+rate(a.check.policy_rate)+'.'));
  lines.push(el('p',{class:'chart-note'},a.note+' They are applied to both paths; Undo restores the previous inputs.'));
  put('anchor-note',lines);
}

// Several named lines for one path, on the lab's chart conventions. A click inspects that year.
function seriesChart(o){
  const fig=el('figure',{class:'chart'});fig.append(el('figcaption',{},o.title),el('p',{class:'chart-unit'},o.unit));
  const ink=CH.INK,all=o.series.flatMap(s=>s.values).filter(known);
  if(!all.length){fig.append(note('No values on this path.'));return fig;}
  if(o.zero)all.push(0);
  const yt=CH.ticks(Math.min(...all),Math.max(...all)),low=yt[0],high=yt.at(-1),W=CH.dimensions($(o.parent)),H=W<350?250:270,L=54,R=14,T=14,B=38,ts=o.t,minT=ts[0],maxT=ts.at(-1);
  const X=t=>L+(t-minT)/(maxT-minT||1)*(W-L-R),Y=v=>T+(high-v)/(high-low)*(H-T-B),show=v=>o.pct?CH.compact(v*100)+'%':CH.compact(v);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.setAttribute('role','img');svg.setAttribute('aria-label',o.title+'. '+o.unit);
  for(const v of yt){CH.svgNode(svg,'line',{x1:L,x2:W-R,y1:Y(v),y2:Y(v),stroke:v===0?ink.ink2:ink.faint,'stroke-width':v===0?.8:.6});CH.svgNode(svg,'text',{x:L-7,y:Y(v)+4,'text-anchor':'end'},show(v));}
  for(const t of [minT,...CH.ticks(minT,maxT,4).filter(t=>t>minT&&t<maxT&&X(t)-X(minT)>32&&X(maxT)-X(t)>32),maxT]){CH.svgNode(svg,'line',{x1:X(t),x2:X(t),y1:H-B,y2:H-B+4,stroke:ink.ink3});CH.svgNode(svg,'text',{x:X(t),y:H-B+18,'text-anchor':'middle'},CH.number(t,2));}
  CH.svgNode(svg,'line',{x1:L,x2:L,y1:T,y2:H-B,stroke:ink.ink3,'stroke-width':.8});
  const i=Math.min(frame,ts.length-1);CH.svgNode(svg,'line',{x1:X(ts[i]),x2:X(ts[i]),y1:T,y2:H-B,stroke:ink.brass,'stroke-dasharray':'3 3'});
  const legend=el('div',{class:'chart-legend'});
  for(const s of o.series){
    if(s.band){const pts=s.band.upper.map((v,k)=>[ts[k],v,s.band.lower[k]]).filter(q=>known(q[1])&&known(q[2]));if(pts.length>1)CH.svgNode(svg,'path',{d:'M'+pts.map(q=>X(q[0]).toFixed(2)+','+Y(q[1]).toFixed(2)).join('L')+'L'+pts.slice().reverse().map(q=>X(q[0]).toFixed(2)+','+Y(q[2]).toFixed(2)).join('L')+'Z',fill:s.colour,'fill-opacity':s.opacity});}
    else{CH.svgNode(svg,'path',{d:CH.path(s.values.map((v,k)=>[ts[k],v]),X,Y),fill:'none',stroke:s.colour,'stroke-width':s.width||CH.LW,'stroke-dasharray':s.dash||'none','stroke-linejoin':'round'});if(known(s.values[i]))CH.svgNode(svg,'circle',{cx:X(ts[i]),cy:Y(s.values[i]),r:2.8,fill:s.colour});}
    const item=el('span'),mark=el(s.band?'i':'span',s.band?{}:{class:'line-swatch'});if(s.band){mark.style.background=s.colour;mark.style.opacity=s.opacity;}else{mark.style.borderTopColor=s.colour;if(s.dash)mark.style.borderTopStyle='dashed';}item.append(mark,document.createTextNode(s.name));legend.append(item);}
  if(o.band)legend.classList.add('band-legend');
  svg.style.cursor='crosshair';svg.addEventListener('click',e=>{const r=svg.getBoundingClientRect(),x=(e.clientX-r.left)*W/r.width,t=minT+(Math.max(L,Math.min(W-R,x))-L)/(W-L-R)*(maxT-minT);let best=0;ts.forEach((v,k)=>{if(Math.abs(v-t)<Math.abs(ts[best]-t))best=k;});stop();frame=best;renderView();});
  const lines=o.series.filter(s=>!s.band);
  fig.append(legend,svg,el('p',{class:'chart-reading'},'Year '+CH.number(ts[i])+': '+lines.map(s=>s.name.toLowerCase()+' '+(known(s.values[i])?(o.pct?rate(s.values[i]):proper(fmt(s.values[i]))):'unavailable')).join(' · ')+'.'));
  if(o.note)fig.append(el('p',{class:'chart-note'},o.note));
  return fig;
}

function renderFrontier(R){
  const i=Math.min(frame,result.scenario.rows.length-1),b=R.cases.baseline.distribution[i],s=R.cases.scenario.distribution[i],c=R.cases[reconcileCase].distribution[i],ink=CH.INK,holder=$('frontier-plate');
  const W=Math.max(320,Math.floor(holder.clientWidth)),H=320,L=52,Rt=16,T=14,B=44;
  const shares=[b.wage_share,s.wage_share];if(known(c.wage_share_allowed))shares.push(c.wage_share_allowed);
  const lowW=Math.max(0,Math.floor((Math.min(...shares)-.08)*10)/10),yt=CH.ticks(0,Math.max(b.maximum,s.maximum)*(1-lowW),4),high=yt.at(-1);
  const X=w=>L+(w-lowW)/(1-lowW)*(W-L-Rt),Y=v=>T+(high-v)/high*(H-T-B);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),add=(tag,attrs,text)=>CH.svgNode(svg,tag,attrs,text);
  for(const[k,v]of Object.entries({viewBox:`0 0 ${W} ${H}`,role:'img',class:'flow','aria-label':'Wage share of net income against the rate of profit on capital'}))svg.setAttribute(k,v);
  for(const v of yt){add('line',{x1:L,x2:W-Rt,y1:Y(v),y2:Y(v),stroke:v===0?ink.ink2:ink.faint,'stroke-width':v===0?.8:.6});add('text',{x:L-7,y:Y(v)+4,'text-anchor':'end',class:'fig'},CH.compact(v*100)+'%');}
  for(let w=lowW;w<=1.0001;w+=.1){add('line',{x1:X(w),x2:X(w),y1:H-B,y2:H-B+4,stroke:ink.ink3});add('text',{x:X(w),y:H-B+17,'text-anchor':'middle',class:'fig'},Math.round(w*100)+'%');}
  add('line',{x1:L,x2:L,y1:T,y2:H-B,stroke:ink.ink3,'stroke-width':.8});
  add('text',{x:(L+W-Rt)/2,y:H-6,'text-anchor':'middle'},'Wage share of net income');
  const frontier=(d,colour,dash)=>add('line',{x1:X(lowW),y1:Y(d.maximum*(1-lowW)),x2:X(1),y2:Y(0),stroke:colour,'stroke-width':CH.LW,'stroke-dasharray':dash});
  frontier(b,ink.brass,'6 4');frontier(s,ink.ink,'none');
  if(known(c.required)){add('line',{x1:L,x2:W-Rt,y1:Y(c.required),y2:Y(c.required),stroke:ink.up,'stroke-width':1,'stroke-dasharray':'2 3'});add('text',{x:W-Rt-2,y:Y(c.required)-5,'text-anchor':'end'},'required by the market '+rate(c.required));}
  add('line',{x1:X(c.wage_share),x2:X(c.wage_share),y1:Y(c.profit_rate),y2:Y(c.return_on_capital),stroke:ink.ink3,'stroke-width':.8});
  add('path',{d:`M${X(c.wage_share)-5},${Y(c.return_on_capital)}h10`,stroke:ink.ink2,'stroke-width':1.6});
  add('text',{x:X(c.wage_share)+8,y:Y(c.return_on_capital)+4},'after tax and land rent '+rate(c.return_on_capital));
  if(known(c.wage_share_allowed)&&c.wage_share_allowed>=lowW&&c.wage_share_allowed<=1){const x=X(c.wage_share_allowed),y=Y((reconcileCase==='baseline'?b:s).maximum*(1-c.wage_share_allowed));add('path',{d:`M${x},${y-5}l5,5l-5,5l-5,-5Z`,fill:ink.brass});add('text',{x:x+8,y:y-6},'q = 1');}
  add('circle',{cx:X(b.wage_share),cy:Y(b.profit_rate),r:3.4,fill:ink.paper,stroke:ink.brass,'stroke-width':CH.LW});
  add('circle',{cx:X(s.wage_share),cy:Y(s.profit_rate),r:3.4,fill:ink.ink});
  const legend=el('div',{class:'chart-legend'});for(const[name,cls,colour]of [['Reference frontier','line-swatch dashed',ink.brass],['Alternative frontier','line-swatch',ink.ink]]){const item=el('span'),sw=el('span',{class:cls});sw.style.borderTopColor=colour;item.append(sw,document.createTextNode(name));legend.append(item);}
  put('frontier-plate',[el('figcaption',{},'Year '+fmt(current().t,2)+': the rate of profit each wage share leaves'),legend,svg,el('p',{class:'chart-note'},'The frontier is exact: rate of profit = maximum rate × (1 − wage share). The brass mark is the wage share at which capital at replacement cost would earn only what the market requires, the long-period position where q is one.')]);
  put('frontier-table',[table(['Year '+fmt(current().t,2),'Reference','Alternative'],[
    ['Maximum rate of profit',rate(b.maximum),rate(s.maximum)],['Wage share of net income',rate(b.wage_share,1),rate(s.wage_share,1)],['Rate of profit, all property income',rate(b.profit_rate),rate(s.profit_rate)],
    ['Return on capital, after tax and land rent',rate(b.return_on_capital),rate(s.return_on_capital)],['Required return on the business',rate(b.required),rate(s.required)],['Tobin’s q',times(b.q),times(s.q)],
    ['Return on what the market pays',rate(b.yield_on_value),rate(s.yield_on_value)],['Wage share at the required return, q = 1',rate(b.wage_share_allowed,1),rate(s.wage_share_allowed,1)]])]);
  const gap=known(c.required)?c.return_on_capital-c.required:null;
  put('frontier-note',[note(caseName(reconcileCase)+': capital could earn at most '+rate(c.maximum)+'; wages take '+rate(c.wage_share,1)+' of net income and leave '+rate(c.profit_rate)+'. After tax and land rent the business earns '+rate(c.return_on_capital)+' on capital at replacement cost'+(known(gap)?', '+points(gap)+' against the '+rate(c.required)+' the market requires. '+(gap>0?'The excess is what a q above one capitalises; competed away, it would let wages take ':'The shortfall is why q falls toward or below one; to earn the required return wages could take only ')+rate(c.wage_share_allowed,1)+'.':'.'))]);
}

function renderReturns(R){
  const data=R.cases[reconcileCase].returns.rows,ts=data.map(x=>x.t),ink=CH.INK,i=Math.min(frame,ts.length-1),b=R.cases.baseline.returns.rows[i],s=R.cases.scenario.returns.rows[i],o=R.cases.scenario.returns.observed;
  const line=(name,key,colour,dash)=>({name,values:data.map(x=>x[key]),colour,dash});
  put('returns-plate',[...seriesChart({parent:'returns-plate',title:caseName(reconcileCase)+': what each asset returns',unit:'Annual rate',t:ts,pct:true,zero:true,
    series:[line('Capital at replacement cost','capital',ink.ink),line('Shares at the quote','quoted_yield',ink.brass),line('Required on shares','equity_required',ink.up,'6 4'),line('Long bond','long_yield',SECTOR.state),line('Policy rate','policy',ink.ink3,'2 3')]}).childNodes]);
  const row=(label,key,tape)=>[label,rate(b[key]),rate(s[key]),tape===undefined?'':known(tape)?rate(tape):'Not on the tape'];
  put('returns-table',[table(['Year '+fmt(current().t,2),'Reference','Alternative','Tape, opening date'],[
    row('Policy rate','policy',o.policy),row('Long bond yield','long_yield',o.long_yield),row('Business loan rate','loan'),row('Required return on shares','equity_required'),
    row('Return on capital at replacement cost','capital'),row('Return on net worth at replacement cost','net_worth',o.net_worth),row('Earnings yield on shares at the quote','quoted_yield',o.quoted_yield),row('Earnings yield at the foresight value','foresight_yield'),
    row('Nominal growth','growth',o.growth),row('Inflation','inflation',o.inflation)]),
    el('p',{class:'chart-note'},'Return on capital is after-tax operating profit over capital at replacement cost. Divided by q it is the return on what the market pays. On the tape the earnings yield times q gives the return on net worth.')]);
}

function renderKalecki(R){
  const i=Math.min(frame,result.scenario.rows.length-1),b=R.cases.baseline,s=R.cases.scenario,chosen=R.cases[reconcileCase];
  const triple=(x,y)=>[{text:proper(fmt(x))},{text:proper(fmt(y))},{text:signed(y-x),cls:tone(y-x)}];
  put('class-bridge',[barTable(['Year '+fmt(current().t,2)+', annual flow','','Reference','Alternative','Difference'],waterfall(R.class_labels,R.class_labels.map((_,k)=>({value:chosen.classes.parts[i][k],cells:triple(b.classes.parts[i][k],s.classes.parts[i][k])})),{label:'Property income: retained profits and asset households’ income',value:chosen.classes.income[i],cells:triple(b.classes.income[i],s.classes.income[i])}))]);
  const mb=b.monopoly[i],ms=s.monopoly[i],need=chosen.markup_required;
  put('monopoly-table',[table(['Degree of monopoly','Reference','Alternative'],[['Markup of price over prime cost',times(mb.markup,3),times(ms.markup,3)],['Materials bill / wage bill',times(mb.materials_to_wages,2),times(ms.materials_to_wages,2)],['Wage share of value added',rate(mb.wage_share,1),rate(ms.wage_share,1)],
    ['Markup the tape’s price requires, profits alone',need?times(b.markup_required?.markup,3):'Unavailable',need?times(s.markup_required?.markup,3):'Unavailable'],['Wage share that markup would leave',rate(b.markup_required?.wage_share,1),rate(s.markup_required?.wage_share,1)]])]);
  const d=chosen.demand,lines=[];
  if(d.reason)lines.push(note(d.reason));
  else{const a=d.at[0],z=d.at.at(-1);lines.push(note(caseName(reconcileCase)+', with the surplus share one point higher: capacity use '+points(a.utilisation)+' and output '+signed(a.output*100,1,'%')+' at year '+fmt(a.t,0)+'; '+points(z.utilisation)+' and '+signed(z.output*100,1,'%')+' at year '+fmt(z.t,0)+'. Demand on this path is '+d.demand+'.'),
    note('Earnings '+signed(a.earnings*100,1,'%')+' at year '+fmt(a.t,0)+' and '+signed(z.earnings*100,1,'%')+' at year '+fmt(z.t,0)+'; investment '+signed(a.investment*100,1,'%')+' and '+signed(z.investment*100,1,'%')+(known(d.value)?'; the foresight value '+signed(d.value*100,1,'%')+' today':'')+'.'+(d.paradox_of_costs?' A higher share of a smaller output leaves earnings lower: Kalecki’s paradox of costs.':'')));}
  lines.push(el('p',{class:'chart-note'},'The markup uses the stated ratio of sales to value added and is an identity: wage share = 1 / (1 + (markup − 1)(materials / wages + 1)). The demand test reruns this path once and belongs to these assumptions and this horizon only.'));
  put('demand-note',lines);
}

function renderBalances(R){
  const chosen=R.cases[reconcileCase],ts=chosen.balances.map(x=>x.t),ink=CH.INK,i=Math.min(frame,ts.length-1),p='balance-charts';
  put(p,[seriesChart({parent:p,title:caseName(reconcileCase)+': the three balances',unit:'Net lending, share of GDP',t:ts,pct:true,zero:true,
      series:[{name:'Private',values:chosen.balances.map(x=>x.private),colour:ink.ink},{name:'Government',values:chosen.balances.map(x=>x.government),colour:SECTOR.state},{name:'Foreign',values:chosen.balances.map(x=>x.foreign),colour:SECTOR.world,dash:'6 4'}],note:'The three lines sum to zero in every period.'}),
    plot('Private debt / GDP','private_debt_gdp',{parent:p}),plot('New private credit / GDP','credit_flow_gdp',{parent:p,mode:'pct'})]);
  const W=Math.max(320,Math.floor($('financing-strip').clientWidth)),L=92,Rt=14,H=64,minT=ts[0],maxT=ts.at(-1),X=t=>L+(t-minT)/(maxT-minT||1)*(W-L-Rt),colour={hedge:SECTOR.state,speculative:SECTOR.world,Ponzi:ink.dn};
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.setAttribute('role','img');svg.setAttribute('aria-label','Financing position of business over time');
  ['baseline','scenario'].forEach((c,row)=>{const f=R.cases[c].financing,y=6+row*22;CH.svgNode(svg,'text',{x:0,y:y+12},caseName(c));
    f.forEach((x,k)=>{const x0=X(x.t),x1=k+1<f.length?X(f[k+1].t):x0+2;CH.svgNode(svg,'rect',{x:x0,y,width:Math.max(x1-x0+.4,.6),height:16,fill:colour[x.position]});});});
  CH.svgNode(svg,'line',{x1:X(ts[i]),x2:X(ts[i]),y1:2,y2:50,stroke:ink.ink,'stroke-width':1.2});
  for(const t of [minT,...CH.ticks(minT,maxT,4).filter(t=>t>minT&&t<maxT),maxT])CH.svgNode(svg,'text',{x:X(t),y:62,'text-anchor':'middle'},CH.number(t,2));
  const legend=el('div',{class:'flow-legend'});for(const[name,key]of [['Hedge: retained funds cover investment','hedge'],['Speculative: they cover interest, not investment','speculative'],['Ponzi: they do not cover interest','Ponzi']]){const item=el('span'),chip=el('i');chip.style.background=colour[key];item.append(chip,document.createTextNode(name));legend.append(item);}
  const strip=el('div',{class:'strip'});strip.append(svg);put('financing-strip',[el('h4',{},'Financing position of business, by year'),strip,legend]);
  const fb=R.cases.baseline.financing[i],fs=R.cases.scenario.financing[i],nb=R.cases.baseline.norms,ns=R.cases.scenario.norms,years=x=>known(x)?fmt(x,1)+' yrs':'Unavailable';
  put('financing-table',[table(['Business finance, year '+fmt(current().t,2),'Reference','Alternative'],[['Position',fb.position,fs.position],['Retained funds / investment',rate(fb.internal_finance,0),rate(fs.internal_finance,0)],['Cash flow / interest',times(fb.interest_cover,1),times(fs.interest_cover,1)],['Net debt / capital at replacement cost',times(fb.gearing),times(fs.gearing)],['Spread added for gearing',points(fb.risk_spread),points(fs.risk_spread)],['Net new borrowing / GDP',rate(fb.borrowing,1),rate(fs.borrowing,1)]])]);
  put('norms-table',[table(['Stocks against flows, year '+fmt(current().t,2),'Reference','Alternative'],[['Wage households: liquid wealth / income',years(nb.rows[i].worker),years(ns.rows[i].worker)],['Their norm, (1 − spending share) / wealth share',years(nb.worker_norm),years(ns.worker_norm)],['Asset households: deposits / income',years(nb.rows[i].owner),years(ns.rows[i].owner)],['Their norm',years(nb.owner_norm),years(ns.owner_norm)],
    ['Private net financial assets / GDP',times(nb.rows[i].private_assets),times(ns.rows[i].private_assets)],['= Public net liabilities / GDP',times(nb.rows[i].public_liabilities),times(ns.rows[i].public_liabilities)],['+ Net foreign assets / GDP',times(nb.rows[i].foreign_assets),times(ns.rows[i].foreign_assets)]]),
    el('p',{class:'chart-note'},'While a group’s wealth is below its norm it saves, and another sector must run the matching deficit. Private net financial assets equal public net liabilities plus net foreign assets, to the last unit.')]);
}

let bands=null,bandsKey='';
function renderSystem(){
  const loops=result.dynamics?.loops;
  if(loops){const t=el('table',{class:'loop-table'}),head=el('thead'),h=el('tr'),body=el('tbody'),first=loops.find(l=>l.effects)?.effects||[];
    for(const x of ['Loop on the alternative path','Chain of causes',...first.flatMap(e=>['Output, year '+fmt(e.t,0),'Quote, year '+fmt(e.t,0)])])h.append(el('th',{scope:'col'},x));head.append(h);t.append(head,body);
    for(const l of loops){const tr=el('tr',{class:l.present?'on':'off'}),name=el('th',{scope:'row'});name.append(el('span',{class:'polarity',title:l.polarity==='R'?'Reinforcing':'Balancing'},l.polarity),document.createTextNode(l.name));
      const chain=el('td',{class:'chain-cell'}),span=el('span',{class:'chain'});l.chain.forEach(([node,sign])=>{span.append(document.createTextNode(node));if(sign)span.append(el('b',sign==='−'?{class:'minus'}:{},' →'+sign+' '));});chain.append(span);tr.append(name,chain);
      if(l.effects)for(const e of l.effects){tr.append(el('td',{class:tone(e.real_gdp*100,1)},signed(e.real_gdp*100,1,'%')),el('td',{class:known(e.market_value)?tone(e.market_value*100,1):'quiet'},known(e.market_value)?signed(e.market_value*100,1,'%'):'Unavailable'));}
      else{const cell=el('td',{class:'t',colspan:Math.max(1,first.length*2)},l.present?l.reason:'Off');tr.append(cell);}
      body.append(tr);}
    put('loop-table',[t,el('p',{class:'chart-note'},'R reinforces, B balances. Each figure is the path with the loop less the path without it: what the loop adds to output and to the quoted value. Loops interact, so the figures do not sum.')]);
  }else put('loop-table',[note('Start the Python launcher to analyse the loops.')]);
  if(!bands){put('sensitivity-charts',[]);$('sensitivity-status').textContent='Each run draws every nonzero behavioural coefficient afresh. It takes a few seconds.';return;}
  const p='sensitivity-charts',ink=CH.INK,chart=(title,key,pct)=>seriesChart({parent:p,title,unit:pct?'Annual rate or share':'Model units',t:bands.t,pct,band:true,
    series:[{name:'5th to 95th percentile',band:{upper:bands.bands[key]['0.95'],lower:bands.bands[key]['0.05']},colour:ink.brass,opacity:.14},{name:'25th to 75th',band:{upper:bands.bands[key]['0.75'],lower:bands.bands[key]['0.25']},colour:ink.brass,opacity:.3},
      {name:'Median',values:bands.bands[key]['0.5'],colour:ink.brass,dash:'6 4'},{name:'Alternative',values:bands.central[key],colour:ink.ink}]});
  put(p,[chart('Real output','real_gdp'),chart('Capacity in use','utilisation',true),chart('Inflation','inflation',true),chart('Policy rate','policy_rate',true),chart('Net corporate earnings','earnings'),chart('Quoted value / GDP','quoted_cap_gdp')]);
  $('sensitivity-status').textContent=bands.completed+' of '+bands.runs+' paths completed, each of '+bands.keys.length+' coefficients within ±'+fmt(bands.spread*100,0)+'%.'+(bands.failed?' '+bands.failed+' left the model’s domain ('+bands.reasons[0]+')':'')+(bandsKey!==key()?' Inputs have changed since these bands were drawn.':'')+' '+bands.note;
}
async function runSensitivity(){
  if(!connected){message('Start the Python launcher to run sensitivity paths.',true);return;}
  const button=$('run-sensitivity');button.disabled=true;$('sensitivity-status').textContent='Running 120 paths…';
  try{const sent=key();bands=await post('/api/sensitivity',{parameters:policy,shocks,runs:120,spread:Number($('sensitivity-spread').value)});bandsKey=sent;renderSystem();}
  catch(e){$('sensitivity-status').textContent=e.message;}finally{button.disabled=false;}
}

// XI. The price level read by costs and by money: both exact, in log changes that add.
function renderPrices(R){
  const c=R.cases[reconcileCase],ink=CH.INK,name=caseName(reconcileCase);
  if(!c.prices){put('price-charts',[note('This saved example predates the price readings. Start the Python launcher to compute them.')]);put('price-table',[]);return;}
  const ts=c.prices.map(x=>x.t),i=Math.min(frame,ts.length-1),line=(label,pick,colour,dash)=>({name:label,values:c.prices.map(x=>pick(x.since)),colour,dash});
  put('price-charts',[
    seriesChart({parent:'price-charts',title:name+': the price level read by costs',unit:'Change since the opening date, in log points',t:ts,pct:true,zero:true,
      series:[line('Price level',s=>s.price,ink.ink),line(R.cost_labels[0],s=>s.costs[0],SECTOR.house),line(R.cost_labels[1],s=>s.costs[1],SECTOR.state),line(R.cost_labels[2],s=>s.costs[2],ink.brass,'6 4')],
      note:'Money wages, less productivity, plus the markup: the three add to the change in the price level in every period.'}),
    seriesChart({parent:'price-charts',title:name+': the price level read by money',unit:'Change since the opening date, in log points',t:ts,pct:true,zero:true,
      series:[line('Price level',s=>s.price,ink.ink),line(R.money_labels[0],s=>s.money[0],SECTOR.house),line(R.money_labels[1],s=>s.money[1],SECTOR.world,'6 4'),line(R.money_labels[2],s=>s.money[2],SECTOR.state)],
      note:'Money, plus its velocity, less output: the three add to the same change in the price level.'})]);
  const both=['baseline','scenario'].map(k=>R.cases[k].prices[i]),pc=v=>signed(v*100,2,'%'),row=(label,pick)=>[label,...both.map(x=>x.year?pc(pick(x.year)):'First year'),...both.map(x=>pc(pick(x.since)))];
  const rows=[row('Price level',s=>s.price),...R.cost_labels.map((label,k)=>row('By costs · '+label,s=>s.costs[k])),...R.money_labels.map((label,k)=>row('By money · '+label,s=>s.money[k]))];
  if(both.some(x=>x.since.base))rows.push(...['Outside base','Money per unit of base'].map((label,k)=>['Of money · '+label,...both.map(x=>x.year?.base?pc(x.year.base[k]):'No base'),...both.map(x=>x.since.base?pc(x.since.base[k]):'No base')]));
  put('price-table',[table(['Year '+fmt(ts[i],2)+', change in log points','Reference, past year','Alternative, past year','Reference, since opening','Alternative, since opening'],rows)]);
}
// XII. Money and goods: each money figure beside its quantity, the money itself, and production.
function renderMoneyGoods(R){
  const rows=result[reconcileCase].rows,ts=rows.map(f=>f.t),ink=CH.INK,name=caseName(reconcileCase),p='real-charts';
  if(rows[0].money_stock==null){put(p,[note('This saved example predates the money and production rows. Start the Python launcher to compute them.')]);put('money-charts',[]);put('production-chart',[]);return;}
  const index=pick=>{const first=pick(rows[0]);return rows.map(f=>{const v=pick(f);return known(v)&&known(first)&&first!==0?v/first:null;});};
  const pair=(title,money,goods,labels)=>seriesChart({parent:p,title:name+': '+title,unit:'Index, opening date = 1',t:ts,series:[{name:labels[0],values:index(money),colour:ink.ink},{name:labels[1],values:index(goods),colour:ink.brass},{name:'Price level',values:rows.map(f=>f.price),colour:ink.ink3,dash:'2 3'}]});
  const rates=(title,money,goods)=>seriesChart({parent:p,title:name+': '+title,unit:'Annual rate',t:ts,pct:true,zero:true,series:[{name:'In money',values:rows.map(f=>f[money]),colour:ink.ink},{name:'After expected inflation',values:rows.map(f=>f[goods]),colour:ink.brass}]});
  put(p,[pair('output',f=>f.nominal_gdp,f=>f.real_gdp,['Nominal GDP','Real output']),pair('the wage per hour',f=>f.money_wage,f=>f.money_wage/f.price,['Money wage','Real wage']),
    pair('corporate earnings',f=>f.earnings,f=>f.real_earnings,['In money','In goods']),pair('the quoted value',f=>f.market_value,f=>f.real_market_value,['In money','In goods']),
    rates('the short rate','policy_rate','real_policy_rate'),rates('the lending rate','loan_rate','real_lending_rate')]);
  const m='money-charts';
  put(m,[plot('Money stock','money_stock',{parent:m}),plot('Outside base','base_money',{parent:m}),plot('Money per unit of base','money_multiplier',{parent:m}),
    plot('Velocity of money','money_velocity',{parent:m}),plot('Real money balances','real_balances',{parent:m}),plot('Short-rate premium from scarce money','money_rate_premium',{parent:m,mode:'pct'})]);
  const q=R.cases[reconcileCase].quantities,tones=[SECTOR.state,SECTOR.house,SECTOR.world,SECTOR.lender,ink.brass,ink.dn];
  put('production-chart',[seriesChart({parent:'production-chart',title:name+': where output comes from',unit:'Change since the opening date, in log points',t:ts,pct:true,zero:true,
    series:[{name:'Real output',values:q.map(x=>x.output),colour:ink.ink,width:1.8},...R.quantity_labels.slice(0,5).map((label,k)=>({name:label,values:q.map(x=>x.parts[k]),colour:tones[k],dash:k===4?'6 4':undefined}))],
    note:'Technology, capital, workforce and hours make capacity; output is capacity times the share in use. The parts add to the change in output.'})]);
}
// XIII. The same economy and experiment under each constitution of money.
let regimes=null,regimesKey='';
const REGIME={reference:['Bank credit (reference)','#1C1A17'],gold:['Gold, fractional reserves','#7D5D09'],token:['Token base, elastic credit','#2F4F7F'],fullreserve:['Full reserve, closed','#7A2418'],
  specie:['Full reserve, specie flows','#4F7A6B'],narrow:['Narrow bank, credit outside','#9A7B4F'],fisher:['Fisher 100% money','#5F5D5B','6 4'],kumhof:['Chicago Plan','#393735','2 3']};
function renderConstitutions(){
  const status=$('constitutions-status');
  if(!regimes){put('constitution-charts',[]);put('constitution-table',[]);status.textContent='Reruns the reference economy and the chosen experiment under each constitution. It takes a few seconds.';return;}
  const ok=regimes.regimes.filter(g=>!g.error),p='constitution-charts',label=g=>REGIME[g.id]?.[0]||g.name;
  const chart=(title,k,unit,pct,index)=>seriesChart({parent:p,title,unit,t:regimes.t,pct,zero:pct,series:ok.map(g=>({name:label(g),values:index?g.series[k].map(v=>known(v)&&known(g.series[k][0])?v/g.series[k][0]:null):g.series[k],colour:REGIME[g.id]?.[1]||CH.INK.ink3,dash:REGIME[g.id]?.[2]}))});
  put(p,[chart('Price level','price','Index, opening date = 1'),chart('Real output','real_gdp','Real output units / year'),chart('Nominal GDP','nominal_gdp','Nominal model units / year'),
    chart('Short rate','policy_rate','Annual rate',true),chart('Real short rate','real_policy_rate','Annual rate after expected inflation',true),chart('Money stock','money_stock','Nominal model units'),
    chart('Money wage per hour','money_wage','Index, opening date = 1',false,true),chart('Real quoted value','real_market_value','Index, opening date = 1',false,true),chart('Capacity in use','utilisation','Real output / capacity',true)]);
  const pc=v=>signed(v*100,1,'%'),last=regimes.t.length-1;
  put('constitution-table',[table(['Constitution, change to year '+fmt(regimes.t[last],0),'Price level','= Money wage','Less productivity','Markup','= Money','Velocity','Less output','Real output','Short rate','Real short rate'],
    regimes.regimes.map(g=>{if(g.error)return [label(g),'Does not run: '+g.error,'','','','','','','','',''];const s=g.prices[last].since;return [label(g),pc(s.price),...s.costs.map(pc),...s.money.map(pc),pc(Math.log(g.series.real_gdp[last]/g.series.real_gdp[0])),rate(g.series.policy_rate[last]),rate(g.series.real_policy_rate[last])];})),
    el('p',{class:'chart-note'},'Changes are in log points and add across each reading: price level = money wage less productivity plus markup = money plus velocity less output. A regime is laid over the reference economy at full strength; one that cannot run says why.')]);
  status.textContent=ok.length+' of '+regimes.regimes.length+' constitutions ran with closed accounts.'+(regimesKey!==key()?' Inputs have changed since this comparison was drawn.':'');
}
async function runConstitutions(){
  if(!connected){message('Start the Python launcher to compare the constitutions.',true);return;}
  const button=$('run-constitutions');button.disabled=true;$('constitutions-status').textContent='Running each constitution…';
  try{const sent=key();regimes=await post('/api/constitutions',{parameters:base,shocks});regimesKey=sent;renderConstitutions();}
  catch(e){$('constitutions-status').textContent=e.message;}finally{button.disabled=false;}
}

function renderReconcile(){
  const R=result.reconciliation;
  document.querySelectorAll('[data-reconcile-case]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.reconcileCase===reconcileCase)));
  if(!R){put('tape',[note('This saved example predates the reconciliation. Start the Python launcher to compute it.')]);return;}
  renderKnobs();renderFlow(R);renderSimulation();renderTape(R);renderAnchors(R);renderReadings(R);renderEquityBridge(R);renderProfitBridge(R);renderRates(R);renderCapital(R);renderWealthBridge(R);renderFrontier(R);renderReturns(R);renderKalecki(R);renderBalances(R);renderSystem();renderPrices(R);renderMoneyGoods(R);renderConstitutions();
  const parts=[['profit sources','profit_sources'],['class profits','class_profits'],['liquid wealth','liquid_wealth'],['yield split','fisher'],['frontier','frontier'],['q','q_identity'],['degree of monopoly','degree_of_monopoly'],['three balances','three_balances'],['private assets','private_assets'],['price by costs','price_costs'],['price by money','price_money'],['production','production']].map(([name,k])=>name+' '+['baseline','scenario'].map(c=>{const v=R.cases[c].residuals[k];return v==null?'not computed':v.toExponential(1);}).join(' / '));
  $('reconcile-residuals').textContent='Largest identity residuals across each path, reference / alternative: '+parts.join('; ')+'. Model currency units and rate fractions.';
}

function initReconcile(){
  buildKnobs();
  document.querySelectorAll('[data-reconcile-case]').forEach(b=>b.addEventListener('click',()=>{reconcileCase=b.dataset.reconcileCase;renderView();}));
  $('tape-reset').addEventListener('click',()=>{if(!Object.keys(market).length){message('The tape already shows the snapshot.');return;}remember();market={};dirty();message('Typed figures cleared. Run comparison to reconcile against the snapshot.');run();});
  $('tape-anchors').addEventListener('click',()=>{const items=(result.reconciliation?.anchors.items||[]).filter(a=>a.status==='ready');if(!items.length){message('The tape offers no opening value this model can take.',true);return;}
    remember();for(const a of items){base[a.parameter]=a.value;policy[a.parameter]=a.value;}selectedArchetype='custom';renderControls();dirty();message(items.length+' opening assumptions taken from the tape for both paths. Run comparison to see the reconciled start.');run();});
  $('open-data').addEventListener('click',()=>switchView('data'));
  $('run-sensitivity').addEventListener('click',runSensitivity);
  $('run-constitutions').addEventListener('click',runConstitutions);
}
