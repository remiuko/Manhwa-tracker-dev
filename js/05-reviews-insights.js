/* Manhwa shelf - Reviews UI, journey, archetypes, overview */
/**
 * Builds the review section of a title page.
 *
 * Args:
 *   m (Object): Title record.
 *
 * Returns:
 *   string: HTML.
 */
/**
 * Prepares one sorted review timeline and reuses each calculated score.
 * Keeps the source review array untouched while avoiding repeated avg() work
 * during the same title-page render.
 */
function reviewTimeline(m) {
  const all=[...m.reviews].sort((a,b) => a.t-b.t||(+a.ch||0)-(+b.ch||0)),scores=new Map(),deltas=new Map();
  let previous=null;

  all.forEach(x => {
    const score=avg(x);
    scores.set(x,score);
    deltas.set(x.id,score!==null&&previous!==null? score-previous:null);
    if(score!==null) previous=score;
  });

  const rated=all.filter(x => scores.get(x)!==null);
  return { all,scores,deltas,rated };
}

function reviewsUI(m) {

  const i=cur();
  if(!draft||draft.i!==i) draft={ ...reviewDraft(m),i };
  const d=draft;

  const SN={ characters: 'Chars',art: 'Art',story: 'Story',world: 'World' },clip='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>';

  const tile=k => `<label><span class="sl">${SN[k]}</span><span class="vr"><b class="${d[k]===''? 'e':''}">${d[k]===''? '–':d[k]}</b><small>/10</small></span><i><u style="${barT(d[k])}"></u></i><select data-d="${k}" aria-label="${CN[k]}"><option value="">–</option>${Array.from({ length: 10 },(_,j) => j+1).map(v => `<option value="${v}" ${String(d[k])===String(v)? 'selected':''}>${v}</option>`).join('')}</select></label>`;

  const tagSel=k => !tagBank(k).length? `<button type="button" class="tagadd" data-rv="custom:${k}">＋ ${k==='good'? 'Positive':'Negative'}</button>`:`<select class="tag-select" data-tag="${k}" aria-label="Add ${k==='good'? 'positive':'negative'} tag"><option value="">＋ ${k==='good'? 'Positive':'Negative'}</option>${tagBank(k).map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}<option value="__custom">＋ Custom…</option></select>`;

  const chips=k => d[k].map((t,j) => `<button type="button" class="chip ${k}" data-rv="rm:${k}:${j}">${esc(t)} ×</button>`).join('');

  const composer=`<div class="reviewbox"><h3>${d.id? 'Edit review':'Write a review'}</h3>
 <div class="rs">${CATS.map(tile).join('')}<div class="st" aria-label="Overall rating"><div class="so"><span class="sl">Overall rating</span><span class="vr"><b id="dov">${avg(d)===null? '–':f1(avg(d))}</b><small>/10</small></span></div><i><u id="dob" style="${barT(avg(d))}"></u></i><p class="ov-n">Auto-average of the scores you set. Pillars left blank are skipped.</p></div></div>
 <div class="rmeta"><select data-d="mode" aria-label="Mode"><option ${d.mode==='Reading'? 'selected':''}>Reading</option><option ${d.mode==='Finished'? 'selected':''}>Finished</option><option ${d.mode==='Re-reading'? 'selected':''}>Re-reading</option></select><input data-d="context" value="${esc(d.context)}" placeholder="Context, e.g. Tournament arc" aria-label="Context"></div>
 <textarea data-d="text" rows="3" placeholder="Your thoughts at this point in the story…">${esc(d.text)}</textarea>
 <div class="tags">${chips('good')}${chips('bad')}${tagSel('good')}${tagSel('bad')}</div>
 ${d.attachments.length? `<div class="atts">${d.attachments.map((k,j) => `<div><img loading="lazy" decoding="async" src="${src({ cover: k })}" alt="Attachment ${j+1}"><button type="button" data-rv="unattach:${j}" aria-label="Remove attachment">×</button></div>`).join('')}</div>`:''}
 <input type="file" id="reviewFiles" accept="image/*" multiple hidden>
 <div class="ract"><button type="button" data-rv="draft">Save draft</button><button type="button" data-rv="discard">${armD? 'Tap again':'Discard'}</button><button type="button" data-rv="attach">${clip}Attach</button>${d.id? '<button type="button" data-rv="cancel">Cancel</button>':''}<button type="button" class="post" data-rv="post">${d.id? 'Save':'Post'}</button></div></div>`;

  const pinI='<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.8a2 2 0 0 0-1.1-1.8l-1.8-.9a2 2 0 0 1-1.1-1.8V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>';

  const { all,scores,deltas: dl,rated }=reviewTimeline(m),n=all.length;
  const pin=all.find(x => x.pinned),rest=all.filter(x => x!==pin);

  const sum=!rated.length? '':rated.length>1? f1(scores.get(rated[0]))+' → '+f1(scores.get(rated[rated.length-1])):'★ '+f1(scores.get(rated[0]));

  const row=(x,k,hr) => {

    const a=scores.get(x),c=a===null? '#6b7681':scol(a),dv=dl.get(x.id),at=x.attachments||[],ctx=x.context||'',chap=x.ch!==''&&x.ch!=null? 'Ch. '+x.ch:'',chip=ctx||chap,tx=[x.mode,ctx? chap:'',when(x.t)].filter(Boolean).map(esc).join(' · ');

    const dd=dv==null? '':Math.abs(dv)<.05? '<span class="dl eq">±0</span>':`<span class="dl ${dv>0? 'up':'dn'}">${dv>0? '+':'−'}${f1(Math.abs(dv))}</span>`,sg=CATS.filter(q => x[q]!=='');

    return `<div class="cm ${k}${hr? ' hr':''}"><div class="av" style="color:${c};border-color:${c}55;background:${c}14">${a===null? '–':f1(a)}</div><div class="cb">${x.pinned? `<div class="pn">${pinI}<span>Pinned</span></div>`:''}<div class="cm-m">${chip? `<span class="cp">${esc(chip)}</span>`:''}<span class="cm-t">${tx}</span>${dd}</div>${sg.length? `<div class="sg">${sg.map(q => `<span>${SN[q]} <b style="color:${scol(x[q])}">${f1(x[q])}</b></span>`).join('')}</div>`:''}${x.text? `<p class="cm-p">${esc(x.text)}</p>`:''}${x.good.length||x.bad.length? `<div class="tg2">${x.good.map(t => `<span class="tag good">${esc(t)}</span>`).join('')}${x.bad.map(t => `<span class="tag bad">${esc(t)}</span>`).join('')}</div>`:''}${at.length? `<div class="review-photos">${at.map(k2 => `<img src="${src({ cover: k2 })}" alt="Review attachment">`).join('')}</div>`:''}<div class="ac"><button data-rv="pin:${x.id}" aria-pressed="${!!x.pinned}">${pinI}${x.pinned? 'Unpin':'Pin'}</button><button data-rv="ed:${x.id}">Edit</button><button data-rv="del:${x.id}">${armR===x.id? 'Tap again':'Delete'}</button></div></div></div>`
  };

  const pinH=pin? row(pin,'pin'):'',ord=rvDesc? [...rest].reverse():rest,th=ord.length? `<div class="th">${row(ord[0],'root',ord.length>1)}${ord.length>1? `<div class="rp">${ord.slice(1).map(x => row(x,'rpl')).join('')}</div>`:''}</div>`:'';

  const tb=rest.length>1? `<div class="tb"><button data-ai="order">${rvDesc? 'Newest first':'Oldest first'} ⇅</button></div>`:'',full=n? pinH+tb+th:'<p class="empty">No reviews yet.</p>',part=pin? pinH+(rest.length? `<div class="ac more"><button data-ai="rtoggle">View all ${n} reviews</button></div>`:''):'';

  const comp=cmpOpen||!!d.id,hasDraft=!!(m.reviewDraft||(!d.id&&(d.text.trim()||d.context.trim()||d.good.length||d.bad.length||CATS.some(q => d[q]!==''))));

  const side=`<button class="sx-a" data-ai="compose">${comp? (d.id? 'Cancel':'Close'):hasDraft? 'Resume draft':'Write review'}</button>`;

  return `${aiBlock(m)}`+sx({ title: 'Reviews',count: n,dot: '#6b7a89',pv: sum,pvAlways: true,always: true,open: rvOpen,act: 'rtoggle',side,body: (comp? composer:'')+(rvOpen? full:part) })

}

const LV=v => v<6? 'L':v<7.5? 'M':'H',LW={ L: 'rough',M: 'decent',H: 'great' };

const doneAt=m => m.status==='Completed'? (+m.doneAt>0? +m.doneAt:+m.read>0? +m.read:+m.total>0? +m.total:0):0;

function journey(m) {

  const dn=doneAt(m),rd=m.read===''? '–':m.read;

  const b=m.status==='Completed'? 'Finished at ch. '+(dn||'–'):m.status==='Dropped'? 'Dropped at ch. '+rd:m.status==='Backlog'? 'In backlog at ch. '+rd:'';

  const hue=g => { let h=0; for(const c of g.toLowerCase()) h=(h*31+c.charCodeAt(0))%360; return h };
  const gn=GS(m).map(g => `<span style="--h:${hue(g)}">${esc(g)}</span>`).join('');

  const releaseLabel=m.rel||'Unknown',releaseKey=releaseLabel.toLowerCase().replace(/[^a-z0-9]+/g,'-');
  const rs=`<span class="rj-pill" data-release="${esc(releaseKey)}" aria-label="Release status: ${esc(releaseLabel)}">${esc(releaseLabel)}</span>`,ss=`<span class="rj-status-pill" data-reading-status="${esc(String(m.status||'').toLowerCase().replace(/[^a-z0-9]+/g,'-'))}" aria-label="Reading status: ${esc(m.status||'Unknown')}">${esc(m.status||'Unknown')}</span>`;

  return `<div class="jr jctl">${rs}${ss}</div>${b? `<div class="jr"><span>${esc(b)}</span></div>`:''}${gn? `<div class="gn">${gn}</div>`:''}`
}

function revBox(m) {
  const rc=[...new Set(m.reviews.filter(x => x.ch!==''&&x.ch!=null).map(x => +x.ch))].filter(x => !isNaN(x)).sort((a,b) => a-b);
  if(!rc.length) return '';
  return `<div class="rvch" aria-label="Chapters you reviewed"><b>Reviewed at</b><div class="rvl" tabindex="0">${rc.map(c => `<span>Ch. ${c}</span>`).join('')}</div></div>`
}

function levelRuns(o) {

  const ok=(l,p,v,s) => Math.abs(s)>=.75||Math.abs('LMH'.indexOf(l)-'LMH'.indexOf(p))>1||(l==='H'? v>=8:l==='L'? v<=5.5:p==='H'? v<=7:v>=6.5);

  let p=LV(o[0]);
  const lv=[p];

  for(let i=1;i<o.length;i++) {
    const l=LV(o[i]);
    if(l!==p&&ok(l,p,o[i],o[i]-o[i-1])) p=l;
    lv.push(p)
  }

  const runs=[];
  lv.forEach((l,i) => {
    const r=runs[runs.length-1];
    if(r&&r.l===l) r.c++; else runs.push({ l,c: 1,s: i })
  });
  return runs
}

const FR=[['pacing',/pac|slow|rush|drag|fill|stall/i,'whether the pacing tightens or keeps stretching'],['repetition',/repet|same|formula|recycl|clich/i,'whether the next arc breaks the formula or reuses it'],['power creep',/power|scal|overpower|\bop\b|creep|stakes/i,'whether the stakes keep escalating or the scale gets reset'],['art',/\bart|panel|artist|draw/i,'whether the art holds its consistency as chapters pile up'],['dialogue',/dialog|writing|cring/i,'whether the writing sharpens'],['characters',/character|lead|cast|rival|protag|\bmc\b/i,'whether the cast gains depth or stays archetypal'],['worldbuilding',/world|lore|setting|magic/i,'whether the setting keeps deepening or stalls'],['plot',/plot|story|twist|predict/i,'whether the plot gets harder to predict']];

const frOf=r => {
  const s=new Set();
  r.bad.forEach(t => {
    const h=FR.find(x => x[1].test(t));
    if(h) s.add(h[0])
  });
  return s
};

const TROPES=[[/regress|return|reincarn/i,['power-scaling once foreknowledge stops being an edge','a mid-series reset that re-tests the premise']],[/cultivat|murim|martial/i,['tournament and realm-grind repetition','sect politics slowing the pace']],[/romance/i,['misunderstanding-driven delays','the pacing of the central relationship payoff']],[/isekai|game|system|tower/i,['stat and level inflation','floor-by-floor repetition']],[/fantasy/i,['world expansion turning into exposition','mid-series arc resets']],[/action|war|historical/i,['fight escalation and power creep','rival-of-the-arc repetition']],[/comedy|slice/i,['gag fatigue','plots stalling for episodic beats']],[/drama|psych/i,['melodrama escalation','slow-burn payoffs that arrive late']],[/thriller|mystery|horror/i,['twist inflation','reveal pacing']]];

const INT={ 'Front-Loaded Hook': 'The opening did the heavy lifting and every review since has been measured against it.','Slow-Burn Climb': 'It keeps earning points as it goes, which usually means the payoffs are landing for you rather than just the premise.','Season 2 Slump': 'Your early reviews were stable before the drop, so this reads as the story changing course, not your mood.','Mid-Run Fade': 'You warmed to it first and cooled afterwards, which points at the execution of the middle stretch rather than the hook.','Volatile Rollercoaster': 'Your scores follow individual arcs more than the series as a whole, so the series average hides how strongly you react chapter to chapter.','Steady Resonance': 'Holding this tightly across reviews means it keeps delivering what first drew you in.','Initial Anchor': 'Your scores have barely moved from your first impression, which suggests your opinion formed early and nothing has pushed it either way.','Rebound Arc': 'It lost you for a while and then won you back, which is a stronger signal than never dipping at all.','Gradual Cooldown': 'There was no single collapse, just a slow loss of enthusiasm, the pattern of a story that stops surprising you.','Quiet Drift': 'The scores wander without committing to a direction, so your opinion is still open.' };

function archetype(o,chs) {
  const n=o.length,F=o[0],La=o[n-1],mx=Math.max(...o),mn=Math.min(...o),pk=o.indexOf(mx),tr=o.indexOf(mn),rg=mx-mn,av=o.reduce((a,b) => a+b,0)/n;

  let fl=0,p=0;
  o.slice(1).forEach((v,j) => {
    const s=v-o[j];
    if(Math.abs(s)>=.5) {
      const q=Math.sign(s);
      if(p&&q!==p) fl++;
      p=q
    }
  });

  const known=chs.every(x => x!==''&&x!=null),cL=+chs[n-1];

  if(n<=2) return 'Initial Anchor';
  if(rg<1) return av>=7? 'Steady Resonance':'Initial Anchor';
  if(fl>=2&&rg>=1.5) return 'Volatile Rollercoaster';

  if(tr>0&&tr<n-1&&La-mn>=1&&F-mn>=.75) return 'Rebound Arc';
  if(pk===0&&mx-La>=1) return 'Front-Loaded Hook';

  if(pk>0&&pk<n-1&&mx-La>=1&&mx-F>=.5) return known&&+chs[pk]/cL>=.4&&Math.max(...o.slice(0,pk+1))-Math.min(...o.slice(0,pk+1))<=1.25? 'Season 2 Slump':'Mid-Run Fade';

  if(La-F>=1) return 'Slow-Burn Climb';
  if(La-F<=-1) return 'Gradual Cooldown';
  return 'Quiet Drift'
}

function headline(o,runs) {
  const n=o.length,F=o[0],La=o[n-1],d=La-F,k=runs.length,R=runs.map(r => r.l).join('');

  if(k===1) {
    const dr=d>=.5? 'up':d<=-.5? 'down':'flat';
    return { H: { flat: 'Consistently great',up: 'Great, and getting greater',down: 'Still great, but cooling' },M: { flat: 'Steady and decent',up: 'Slowly warming up',down: 'Losing a little shine' },L: { flat: 'Consistently underwhelming',up: 'Still rough, but improving',down: 'Sinking further' } }[R][dr]
  }

  if(k===2) {
    const c1=runs[0].c,c2=runs[1].c,DEF={ LM: 'Rough start, now decent',LH: 'A redemption arc',ML: 'It lost you along the way',MH: 'A slow burn that paid off',HL: 'A great start that fell apart',HM: 'Great at first, merely decent now' },LATE={ LM: 'Finally turning a corner',LH: 'Finally clicked',ML: 'A late slump',MH: 'A late bloom',HL: 'Held strong, then fell off',HM: 'Starting to cool' },EARLY={ LM: 'A rough start that settled',LH: 'Rough first impression, then it won you over',ML: 'A decent start, then it lost you',MH: 'Decent first impression, then it grew',HL: "A great first impression that didn't last",HM: 'A great first impression that mellowed' };

    return c1>=2&&c2===1? LATE[R]:c1===1&&c2>=2? EARLY[R]:DEF[R]
  }

  if(k===3) return { LML: 'A rough run with one okay patch',LMH: 'A steady climb from rough to great',LHL: 'A brief high in a rough ride',LHM: 'A rough start, a high, then it cooled',MLM: 'A dip you bounced back from',MLH: 'Rock bottom, then a comeback',MHL: 'Peaked, then crashed',MHM: 'A great stretch that settled back down',HLM: 'A hard fall, partly recovered',HLH: 'A rough patch, then back to great',HML: 'A slow slide from great to rough',HMH: 'A wobble, then back on top' }[R];

  const i=l => 'LMH'.indexOf(l),a=runs[0].l,z=runs[k-1].l;
  return i(z)>i(a)? 'A bumpy ride upward':i(z)<i(a)? 'A bumpy ride downward':'A rollercoaster that came full circle'
}

function baseline(m) {
  const own=GS(m).map(g => g.toLowerCase()),rated=list.filter(x => x!==m&&avg(x)!==null),mean=a => a.reduce((s,x) => s+avg(x),0)/a.length;
  let best=null;

  own.forEach(g => {
    const p=rated.filter(x => GS(x).some(y => y.toLowerCase()===g));
    if(p.length>=3&&(!best||p.length>best.p.length)) best={ g,p }
  });

  if(best) return { v: mean(best.p),label: best.g+' average' };
  if(rated.length>=3) return { v: mean(rated),label: 'library average' };
  return null
}


/**
 * Writes a text summary of how your scores changed.
 *
 * Args:
 *   m (Object): Title record.
 */
function overview(m) {

  const P=m.reviews.filter(x => avg(x)!==null).sort((a,b) => a.t-b.t||(+a.ch||0)-(+b.ch||0)),n=P.length;
  if(n<2) return '';

  const f=f1,o=P.map(avg),chs=P.map(x => x.ch),known=chs.every(x => x!==''&&x!=null),c0=+chs[0],cL=+chs[n-1],span=known&&cL>c0? cL-c0:0;

  const F=o[0],La=o[n-1],mx=Math.max(...o),mn=Math.min(...o),pk=La>=mx-1e-9? n-1:o.indexOf(mx),tr=o.indexOf(mn),net=La-F,sg=v => (v>=0? '+':'−')+f(Math.abs(v)),at=i => chs[i]!==''&&chs[i]!=null? 'ch. '+chs[i]:'review '+(i+1);

  const arch=archetype(o,chs),hl=headline(o,levelRuns(o))+'.',B=baseline(m),rl=d => d>=1? 'well above':d>=.4? 'above':d>-.4? 'in line with':d>-1? 'below':'well below';

  const sum=pk===n-1? `First: ${f(F)} → Peak/Current: ${f(mx)} (${sg(La-F)})`:pk===0? `Peak: ${f(mx)} → Current: ${f(La)} (${sg(La-mx)})`:`First: ${f(F)} → Peak: ${f(mx)} → Current: ${f(La)} (${sg(La-mx)} from peak)`;

  const an=[];

  if(n<=2) {
    an.push(`You've logged ${n} reviews so far, opening at ${f(F)} (${at(0)}).`);
    an.push(B? `Against your ${B.label} of ${f(B.v)}, that starts ${rl(F-B.v)}${rl(F-B.v)==='in line with'? ' it':' it ('+sg(F-B.v)+')'}, so it's too early to call a trend.`:'There are too few rated titles to compare that against yet.')
  }
  else {

    if(mx-mn<1&&span>=50) an.push(`Across ${span} chapters your score has stayed between ${f(mn)} and ${f(mx)}, which is real resilience for a long read where most titles give you reasons to drift.`);
    else {
      const vel=span>=20&&Math.abs(net)>=.05? `, roughly ${f(Math.abs(net)/span*100)} points per 100 chapters`:'';
      an.push(`From ${at(0)} to ${at(n-1)} you moved ${Math.abs(net)<.05? 'nowhere net':sg(net)+' net'}${span? ' over '+span+' chapters':''}${vel}, with a high of ${f(mx)} at ${at(pk)} and a low of ${f(mn)} at ${at(tr)}.`)
    }

    an.push(INT[arch]);

    let b=0,bs=0;
    o.forEach((v,i) => {
      if(i&&Math.abs(v-o[i-1])>Math.abs(bs)) {
        b=i;
        bs=v-o[i-1]
      }
    });

    if(Math.abs(bs)>=.75) {
      const A=P[b-1],Z=P[b],ck=CATS.map(k => ({ k,p: A[k],q: Z[k] })).filter(c => c.p!==''&&c.q!=='').sort((x,y) => Math.abs(y.q-y.p)-Math.abs(x.q-x.p))[0],dc=known? +chs[b]-+chs[b-1]:0,
        tg=(bs<0? Z.bad:Z.good).slice(0,2).map(t => '"'+t+'"'),tg2=tg.length? tg:(bs<0? Z.good:Z.bad).slice(0,2).map(t => '"'+t+'"');

      let s=`The sharpest shift came between ${at(b-1)} and ${at(b)} (${sg(bs)}${dc>0? ' in '+dc+' chapters':''})`;

      if(ck&&Math.abs(ck.q-ck.p)>=1) s+=`, led by ${CN[ck.k].toLowerCase()} (${f(ck.p)} → ${f(ck.q)})`;

      if(Z.context) s+=` during "${Z.context}"`;

      s+=tg2.length? `, and your notes there mention ${tg2.join(' and ')}.`:Z.text&&Z.text.trim()? `, and you wrote: "${Z.text.trim().slice(0,90)}".`:', with no notes logged to explain it.';
      an.push(s)
    }
    else if(mx-mn>=1) an.push('There was no single sharp turn; the change came in small steps, so no one arc is to blame.');

    const T=P.filter(x => x.bad.length),pc={};
    T.forEach(r => frOf(r).forEach(c => pc[c]=(pc[c]||0)+1));
    const lt=[...P].reverse().find(x => x.good.length||x.bad.length),lastF=lt? frOf(lt):new Set(),still=[...lastF].filter(c => pc[c]>=2),fresh=[...lastF].filter(c => pc[c]<2),gone=Object.keys(pc).filter(c => !lastF.has(c));

    if(T.length>1) {
      const ph=[];
      if(still.length) ph.push(`your latest notes still raise ${still.slice(0,2).join(' and ')}`);
      if(fresh.length) ph.push(`${fresh[0]} is a newer complaint`);
      if(gone.length) ph.push(`complaints about ${gone[0]} have dropped off your radar`);
      if(ph.length) an.push(ph.join(', while ').replace(/^./,c => c.toUpperCase())+'.')
    }
  }

  if(B&&n>2) {
    const dc=La-B.v,dp=mx-B.v;
    an.push(`Against your ${B.label} of ${f(B.v)}, your current ${f(La)} sits ${rl(dc)}${rl(dc)==='in line with'? ' it':' it ('+sg(dc)+')'}${pk!==n-1? `, and even your peak of ${f(mx)} was ${rl(dp)} it`:''}.`)
  }

  const dn=doneAt(m),lv=P[n-1],lowW=La<6,fr=(() => {
    const q=[...P].reverse().find(x => x.good.length||x.bad.length);
    return q? frOf(q):new Set()
  })(),fl=[...fr].slice(0,2);
  let ah;

  if(n<=2) {
    const tp=TROPES.filter(t => GS(m).some(g => t[0].test(g))).flatMap(t => t[1]).slice(0,2);
    const L=tp.length? tp:['mid-series pacing sag','arc-reset repetition'];
    ah=`Genre habits that tend to test a first impression like this: ${L.join(' and ')}.`
  }
  else if(m.status==='Completed') {
    const after=lv.mode==='Finished'||(dn&&lv.ch!==''&&+lv.ch>=dn);
    ah=`You finished at ch. ${dn||'the end'}; ${after? 'your final verdict is already logged.':'a review at the ending would close the picture, since your last one was '+(dn&&lv.ch!==''? (dn-lv.ch)+' chapters before it':'before the finish')+'.'}`
  }
  else if(m.status==='Dropped') ah=`You dropped it at ch. ${m.read===''? '–':m.read} with your last score at ${f(La)}, so anything beyond that point is untested for you.`;
  else {
    const ds=[];
    if(fl.length) {
      const h=FR.filter(x => fl.includes(x[0]));
      ds.push(`Your recurring friction (${fl.join(', ')}) is the thing to watch: the next stretch will show ${h.map(x => x[2]).join(' and ')}.`)
    }
    else if(net>=1) ds.push('Momentum is on your side; the real test is whether it survives the next arc transition.'); else if(net<=-1) ds.push(`The slide hasn't shown a floor yet, so the next review will say whether it levels off near ${f(La)} or keeps going.`); else ds.push('Nothing in your notes points at a specific weak spot, so the next arc change is the likeliest thing to move your score.');

    if(+m.latest>+m.read&&m.rel!=='Completed') ds.push(`You're ${m.latest-m.read} chapters behind the latest release.`); else if(m.rel==='Completed'&&+m.total>+m.read) ds.push(`${m.total-m.read} chapters remain in a finished series.`);
    ah=ds.join(' ')
  }

  return sx({ title: 'Overview',dot: '#5dc269',pv: arch+' · '+sum,open: aiOpen,act: 'toggle',body: `<div class="ak"><span class="cp">${esc(arch)}</span><span class="sm">${esc(sum)}</span></div><p class="wr-h">${esc(hl)}</p><p class="wr-s">${esc(an.join(' '))}</p><p class="wr-s">${esc(ah)}</p>` })
}


const flush=k => {
  const key=k[0]+'i',t=String(draft[key]||'').trim().slice(0,60);
  if(t&&draft[k].length<20&&!draft[k].some(x => x.toLowerCase()===t.toLowerCase())) draft[k].push(t);
  draft[key]=''
},fin=m => {
  rvOpen=true;
  const L=[...m.reviews].sort((a,b) => b.t-a.t).find(x => avg(x)!==null);
  CATS.forEach(k => m[k]=L? L[k]:'');
  m.updated=Date.now();
  save();
  draw()
};

function saveReviewDraft(m) {
  m.reviewDraft=normalDraft(draft);
  m.updated=Date.now();
  save();
  warn('Review draft saved.')
}

$('#page').addEventListener('input',e => {
  const k=e.target.dataset.d;
  if(!k||!draft) return;
  draft[k]=e.target.value;
  if(CATS.includes(k)) paintOv()
});

$('#page').addEventListener('change',async e => {

  const k=e.target.dataset.d;
  if(k&&draft) {
    draft[k]=e.target.value;
    if(CATS.includes(k)) {
      paintOv();
      const b=e.target.parentElement.querySelector('b'),u=e.target.parentElement.querySelector('u');
      if(b) {
        b.textContent=e.target.value||'–';
        b.classList.toggle('e',!e.target.value)
      }
      if(u) u.style.cssText=barT(e.target.value)
    }
  }

  const tg=e.target.dataset.tag;
  if(tg&&e.target.value) {
    let t=e.target.value;
    if(t==='__custom') {
      t=prompt('Create a reusable '+(tg==='good'? 'positive':'negative')+' tag:','');
      if(t&&t.trim()) {
        t=t.trim().slice(0,60);
        saveTag(tg,t)
      }
    }
    if(t&&t!=='__custom'&&!draft[tg].some(x => x.toLowerCase()===t.toLowerCase())) draft[tg].push(t);
    page()
  }

});

$('#page').addEventListener('click',e => {
  const b=e.target.closest('[data-rv]');
  if(!b||!draft) return;
  const [a,x,y]=b.dataset.rv.split(':'),m=list[cur()];
  if(!m) return;

  if(a==='attach') {
    $('#reviewFiles').click()
  }
  else if(a==='custom') {
    let t=prompt('Create a '+(x==='good'? 'positive':'negative')+' tag:','');
    if(t&&t.trim()) {
      t=t.trim().slice(0,60);
      saveTag(x,t);
      if(!draft[x].some(q => q.toLowerCase()===t.toLowerCase())) draft[x].push(t)
    }
    page()
  }
  else if(a==='unattach') {
    draft.attachments.splice(+x,1);
    page()
  }
  else if(a==='draft') {
    saveReviewDraft(m);
    page()
  }
  else if(a==='discard') {
    const has=draft.text.trim()||draft.context.trim()||draft.good.length||draft.bad.length||draft.attachments.length||draft.id||m.reviewDraft||CATS.some(q => draft[q]!=='');
    if(has&&!armD) {
      armD=true;
      page();
      setTimeout(() => {
        if(armD) {
          armD=false;
          page()
        }
      },3000);
      return
    }
    armD=false;
    m.reviewDraft=null;
    draft=blank(cur());
    cmpOpen=false;
    save();
    page()
  }
  else if(a==='rm') {
    draft[x].splice(+y,1);
    page()
  }
  else if(a==='cancel') {
    draft={ ...blank(cur()),i: cur() };
    cmpOpen=false;
    page()
  }
  else if(a==='ed') {
    const r=m.reviews.find(q => q.id===x);
    if(r) {
      draft={ ...blank(cur()),...r,good: [...r.good],bad: [...r.bad],attachments: [...(r.attachments||[])] };
      page();
      $('#page [data-d=text]').scrollIntoView({ block: 'center' })
    }
  }
  else if(a==='pin') {
    const r=m.reviews.find(q => q.id===x);
    if(r&&ready) {
      const was=!!r.pinned;
      m.reviews.forEach(q => q.pinned=false);
      r.pinned=!was;
      save();
      page()
    }
  }
  else if(a==='del') {
    if(armR!==x) {
      armR=x;
      page();
      return
    }
    armR=null;
    if(!ready) return;
    m.reviews=m.reviews.filter(q => q.id!==x);
    fin(m)
  }
  else if(a==='post') {
    if(!ready) return;
    const d=draft,r={ id: d.id||'r'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),t: d.id? d.t:Date.now(),ch: d.id&&d.ch!==''? Math.max(0,+d.ch||0):(+m.read||0),mode: d.mode||'Reading',context: d.context||'',...Object.fromEntries(CATS.map(k => [k,d[k]===''? '':Math.min(10,Math.max(1,+d[k]||1))])),text: d.text.trim(),good: d.good,bad: d.bad,attachments: d.attachments||[],pinned: d.id? !!((m.reviews.find(q => q.id===d.id)||{}).pinned):false };

    if(!(r.text||r.good.length||r.bad.length||r.attachments.length||CATS.some(k => r[k]!==''))) {
      warn('Add a rating, a note, a tag or an attachment first.');
      { const box=e.target.closest('.ract'); if(box&&!box.querySelector('.rv-err')) box.insertAdjacentHTML('beforeend','<p class="rv-err" role="alert">Add a rating, a note, a tag or an attachment first.</p>') }
      return
    }

    m.reviews=d.id? m.reviews.map(q => q.id===d.id? r:q):[r,...m.reviews];
    m.reviewDraft=null;
    draft={ ...blank(cur()),i: cur() };
    cmpOpen=false;
    fin(m)
  }

});

$('#page').addEventListener('change',async e => {

  if(e.target.id!=='reviewFiles'||!e.target.files.length) return;

  const files=[...e.target.files].slice(0,Math.max(0,12-draft.attachments.length));

  for(const file of files) {
    try {
      const data=await shrink(file),key='r'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
      if(!await putCover(key,data)) throw new Error('attachment save failed');
      draft.attachments.push(key)
    } catch(err) {
      warn('One attachment could not be added.')
    }
  }

  page();
  e.target.value='';

});

['#warn','#note'].forEach(s => {
  const el=$(s);
  let a,b;
  new MutationObserver(() => {
    clearTimeout(a);
    clearTimeout(b);
    el.style.opacity='';
    const t=el.textContent;
    if(!t||/…$/.test(t)) return;
    a=setTimeout(() => {
      el.style.transition='opacity .4s';
      el.style.opacity=0;
      b=setTimeout(() => {
        el.textContent='';
        el.style.opacity=''
      },400)
    },Math.min(8000,Math.max(5000,3000+t.length*45)))
  }).observe(el,{ childList: true,characterData: true,subtree: true })
});


draw();
start();
