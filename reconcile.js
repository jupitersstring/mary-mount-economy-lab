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
  {key:'equity_wealth_mpc',label:'Market feeds spending',options:[['Off',0],['On',.02]]},
  {key:'q_investment_response',label:'Market feeds investment',options:[['Off',0],['On',.5]]},
  {key:'sentiment_target',label:'Mood',options:[['Fear',-1],['Neutral',0],['Euphoria',1]]},
  {key:'market_extrapolation',label:'Growth the market sees',options:[['Anchored',0],['Mixed',.5],['Chased',1]]}];
const SECTOR={house:'#2F4F7F',firm:'#1C1A17',state:'#4F7A6B',lender:'#5F5D5B',world:'#9A7B4F'};
const knobText=(k,v)=>boot.schema[k].unit==='years'?fmt(v,v<10?2:1)+' yrs':proper(fmt(show(k,v),2))+(percent(k)?'%':'');
function buildKnobs(){
  for(const[target,source]of [['live-regime','archetype'],['live-experiment','experiment-select']]){
    for(const o of $(source).options)$(target).append(el('option',{value:o.value},o.textContent));
    $(target).addEventListener('change',()=>{$(source).value=$(target).value;$(source).dispatchEvent(new Event('change',{bubbles:true}));});
  }
  put('live-toggles',SWITCHES.map(sw=>{const row=el('div',{class:'switch',role:'group','aria-label':sw.label}),seg=el('span',{class:'seg'});row.append(el('span',{},sw.label),seg);
    for(const[name,value]of sw.options){const b=el('button',{'data-switch':sw.key,'data-value':value,'aria-pressed':'false'},name);b.addEventListener('click',()=>{if(policy[sw.key]===value)return;remember();policy[sw.key]=value;selectedArchetype='custom';renderKnobs();dirty();message(sw.label+': '+name.toLowerCase()+'.');liveRun();});seg.append(b);}return row;}));
  put('live-sliders',KNOBS.map(spec=>{const k=spec.keys[0],id='knob-'+k,row=el('div',{class:'knob'}),input=el('input',{id,type:'range',min:spec.min,max:spec.max,step:spec.step,'data-knob':k}),out=el('output',{for:id});
    let fresh=true;const arm=()=>{fresh=true;};input.addEventListener('pointerdown',arm);input.addEventListener('keydown',arm);
    input.addEventListener('input',()=>{if(fresh){remember();fresh=false;}const v=Number(input.value);for(const key of spec.keys)policy[key]=v;selectedArchetype='custom';out.textContent=knobText(k,v);dirty();liveRun();});
    row.append(el('label',{for:id},spec.label),out,input);return row;}));
}
function renderKnobs(){
  $('live-regime').value=$('archetype').value;$('live-experiment').value=$('experiment-select').value;
  document.querySelectorAll('[data-switch]').forEach(b=>b.setAttribute('aria-pressed',String(Math.abs(policy[b.dataset.switch]-Number(b.dataset.value))<1e-12)));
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
    plot('Quoted value / GDP','quoted_cap_gdp',{parent:p}),plot('Foresight value / GDP','market_cap_gdp',{parent:p}),plot('Sentiment','sentiment',{parent:p})]);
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

function renderReconcile(){
  const R=result.reconciliation;
  document.querySelectorAll('[data-reconcile-case]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.reconcileCase===reconcileCase)));
  if(!R){put('tape',[note('This saved example predates the reconciliation. Start the Python launcher to compute it.')]);return;}
  renderKnobs();renderFlow(R);renderSimulation();renderTape(R);renderAnchors(R);renderReadings(R);renderEquityBridge(R);renderProfitBridge(R);renderRates(R);renderCapital(R);renderWealthBridge(R);
  const parts=[['profit sources','profit_sources'],['liquid wealth','liquid_wealth'],['yield split','fisher']].map(([name,k])=>name+' '+['baseline','scenario'].map(c=>{const v=R.cases[c].residuals[k];return v==null?'not computed':v.toExponential(1);}).join(' / '));
  $('reconcile-residuals').textContent='Largest identity residuals across each path, reference / alternative: '+parts.join('; ')+'. Model currency units and rate fractions.';
}

function initReconcile(){
  buildKnobs();
  document.querySelectorAll('[data-reconcile-case]').forEach(b=>b.addEventListener('click',()=>{reconcileCase=b.dataset.reconcileCase;renderView();}));
  $('tape-reset').addEventListener('click',()=>{if(!Object.keys(market).length){message('The tape already shows the snapshot.');return;}remember();market={};dirty();message('Typed figures cleared. Run comparison to reconcile against the snapshot.');run();});
  $('tape-anchors').addEventListener('click',()=>{const items=(result.reconciliation?.anchors.items||[]).filter(a=>a.status==='ready');if(!items.length){message('The tape offers no opening value this model can take.',true);return;}
    remember();for(const a of items){base[a.parameter]=a.value;policy[a.parameter]=a.value;}selectedArchetype='custom';renderControls();dirty();message(items.length+' opening assumptions taken from the tape for both paths. Run comparison to see the reconciled start.');run();});
  $('open-data').addEventListener('click',()=>switchView('data'));
}
