'use strict';

// Parameterized transient UI controls, on the caller's already-bound Page.
async function interact(page, plan, checkBinding) {
  const started=Date.now(); let actions=0, phase='validate';
  const result=(status,reason,extra={})=>({status,reason,phase,actions,elapsed_ms:Date.now()-started,...extra});
  const stop=reason=>{const e=new Error(reason);e.controlReason=reason;throw e;};
  const str=s=>typeof s==='string'&&s.trim().length>0&&s.length<=300;
  const spec=m=>m&&str(m.selector)&&(m.text===undefined||str(m.text))&&(m.value===undefined||typeof m.value==='string'&&m.value.length<=300)&&!(m.text!==undefined&&m.value!==undefined);
  const exact=s=>new RegExp('^\\s*'+s.trim().split(/\s+/).map(t=>t.replace(/[.*+?^$\x24{}()|[\]\\]/g,'\\$&')).join('\\s+')+'\\s*$');
  const markers=a=>Array.isArray(a)&&a.length>0&&a.length<=12&&a.every(spec);
  try {
    if(!page||!plan||typeof checkBinding!=='function'||!markers(plan.pageMarkers)||!['fill','date','open','select','toggle','query','close','activate','return','reorder','check','notice','assert','calendar','options'].includes(plan.kind)||!str(plan.scope)||!spec(plan.target))stop('INVALID_PLAN');
    const kind=plan.kind, timeout=plan.timeoutMs??5000;
    if(plan.triggerMode!==undefined&&(!['open','select','toggle'].includes(plan.kind)||!['element-ui-select','hover'].includes(plan.triggerMode)))stop('INVALID_TRIGGER_MODE');
    if(!Number.isInteger(timeout)||timeout<100||timeout>20000)stop('INVALID_TIMEOUT');
    if(['fill','date'].includes(kind)&&(typeof plan.value!=='string'||plan.value.length>300||!['blur','Enter','Tab',undefined].includes(plan.commit)))stop('INVALID_VALUE');
    if(kind==='date'){
      const date=s=>{
        const m=/^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(s);
        if(!m||+m[1]<1000||+m[2]<1||+m[2]>12)return false;
        return !m[3]||(+m[3]>=1&&+m[3]<=new Date(Date.UTC(+m[1],+m[2],0)).getUTCDate());
      };
      if(!date(plan.value))stop('INVALID_DATE');
    }
    if(['open','select','close'].includes(kind)&&!spec(plan.popup))stop('INVALID_POPUP');
    if(kind==='select'&&(!spec(plan.option)||!str(plan.option.text)||!markers(plan.expected)))stop('INVALID_OPTION');
    if(kind==='toggle'&&(!spec(plan.option)||!str(plan.option.text)||typeof plan.selected!=='boolean'||plan.multiple!==true))stop('INVALID_TOGGLE');
    if(plan.popupOwner!==undefined&&!markers(plan.popupOwner))stop('INVALID_POPUP_OWNER');
    if(kind==='activate'&&(!str(plan.target.text)||!markers(plan.expected)))stop('INVALID_ACTIVATION');
    if(kind==='return'&&(!markers(plan.expected)||!spec(plan.departure)||plan.departure.selector!==plan.scope))stop('INVALID_RETURN');
    if(kind==='query'&&(!spec(plan.busy)||!markers(plan.expected)||!markers(plan.before)||!str(plan.target.text)))stop('INVALID_QUERY_EVIDENCE');
    if(kind==='close'&&(!spec(plan.popupTitle)||!str(plan.popupTitle.text)||plan.scope!==plan.popup.selector))stop('INVALID_CLOSE');
    if(kind==='reorder'&&(!spec(plan.popup)||plan.scope!==plan.popup.selector||!spec(plan.popupTitle)||!str(plan.popupTitle.text)||
       !str(plan.list)||!str(plan.itemSelector)||!str(plan.labelSelector)||typeof plan.probeOnly!=='boolean'||
       !plan.probeOnly&&(![-1,1].includes(plan.direction)||!Number.isInteger(plan.fromIndex)||plan.fromIndex<0||plan.fromIndex>199)))stop('INVALID_REORDER');
    if(kind==='check'&&(typeof plan.probeOnly!=='boolean'||!plan.probeOnly&&typeof plan.selected!=='boolean'||
       plan.before!==undefined&&typeof plan.before!=='boolean'||
       (plan.popup!==undefined||plan.popupTitle!==undefined)&&(!spec(plan.popup)||plan.scope!==plan.popup.selector||!spec(plan.popupTitle)||!str(plan.popupTitle.text))))stop('INVALID_CHECK');
    if(kind==='notice'&&(!spec(plan.notice)||!str(plan.notice.text)||plan.notice.value!==undefined||
       plan.expected!==undefined&&!markers(plan.expected)))stop('INVALID_NOTICE');
    if(kind==='assert'&&(!markers(plan.expected)||plan.absent!==undefined&&!markers(plan.absent)||plan.observationScope!==undefined&&!['local','page'].includes(plan.observationScope)))stop('INVALID_ASSERT');
    if(kind==='calendar'){
      const c=plan.calendar,month=m=>typeof m==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(m);
      if(!c||!spec(plan.popup)||plan.scope!==plan.popup.selector||!markers(plan.popupOwner)||
         !str(c.yearSelector)||!str(c.monthSelector)||!month(c.month)||!markers(plan.expected)||
         !['navigate','pick'].includes(c.mode)||
         c.mode==='navigate'&&!month(c.toMonth)||
         c.mode==='pick'&&(!Number.isInteger(c.day)||c.day<1||c.day>new Date(Date.UTC(+c.month.slice(0,4),+c.month.slice(5),0)).getUTCDate()||!str(c.dayTextSelector))||
         plan.absent!==undefined&&!markers(plan.absent))stop('INVALID_CALENDAR');
    }
    if(kind==='options'&&(!spec(plan.popup)||plan.scope!==plan.popup.selector||!markers(plan.popupOwner)||
       !Array.isArray(plan.options)||!plan.options.length||plan.options.length>32||
       !plan.options.every(o=>spec(o)&&str(o.text)&&typeof o.selected==='boolean'&&typeof o.disabled==='boolean')||
       new Set(plan.options.map(o=>JSON.stringify([o.selector,o.text.trim().replace(/\s+/g,' ')]))).size!==plan.options.length||
       plan.optionList!==undefined&&(!str(plan.optionList)||!plan.options.every(o=>o.selector===plan.optionList))))stop('INVALID_OPTIONS');
    if(plan.layer!==undefined&&(kind!=='close'||!str(plan.layer.selector)||!markers(plan.layer.remaining)))stop('INVALID_LAYER');
    const deadline=started+timeout;
    const left=()=>Math.max(1,deadline-Date.now());
    const visible=(root,m)=>{
      let l=root.locator(m.selector).filter({visible:true});
      if(m.text!==undefined)l=l.filter({hasText:exact(m.text)});
      return l;
    };
    const unique=async(root,m)=>{
      const l=visible(root,m), n=await l.count();
      if(n>1)stop('AMBIGUOUS_CONTROL');
      return n===1?l:null;
    };
    const present=async(m)=>{
      const l=await unique(page,m);
      if(!l)return false;
      return m.value===undefined||await l.inputValue({timeout:left()})===m.value;
    };
    const all=async a=>{for(const m of a)if(!await present(m))return false;return true;};
    const guard=async(timeoutReason='TIMEOUT')=>{
      if(page.isClosed()||!await checkBinding())stop('BINDING_CHANGED');
      if(!await all(plan.pageMarkers))stop('PAGE_CHANGED');
      if(Date.now()>=deadline)stop(timeoutReason);
    };
    const wait=async(fn,reason)=>{
      // Keep the current wait phase's reason if the binding/marker check
      // itself crosses the deadline; genuine binding changes still win.
      while(Date.now()<deadline){await guard(reason);if(await fn())return;await new Promise(r=>setTimeout(r,Math.min(75,left())));}
      stop(reason);
    };
    const scope=async()=>{const l=await unique(page,{selector:plan.scope});if(!l)stop('SCOPE_MISSING');return l;};
    const target=async()=>{const l=await unique(await scope(),plan.target);if(!l)stop('CONTROL_MISSING');return l;};
    const enabled=async l=>await l.isEnabled({timeout:left()})&&await l.evaluate(e=>!e.closest('[aria-disabled="true"],.is-disabled,[disabled]')&&!e.querySelector('input:disabled'));
    const click=async l=>{await guard();if(!await enabled(l))stop('CONTROL_DISABLED');actions++;await l.click({timeout:left()});};
    await guard();
    phase='operate';
    if(kind==='assert'){
      const root=await scope();
      const observe=plan.observationScope==='local'?async m=>{
        const l=await unique(root,m);
        if(!l)return false;
        const h=await root.elementHandle({timeout:left()});if(!h)stop('SCOPE_MISSING');
        try{if(!await l.evaluate((e,r)=>r.contains(e),h))stop('ASSERTION_OUTSIDE_SCOPE');
          return m.value===undefined||await l.inputValue({timeout:left()})===m.value;
        }finally{await h.dispose().catch(()=>{});}
      }:present;
      let matched=true;for(const m of plan.expected)if(!await observe(m)){matched=false;break;}
      let absent=true;for(const m of plan.absent??[])if(await observe(m)){absent=false;break;}
      return result(matched&&absent?'READY':'BLOCKED',matched&&absent?'ASSERTION_MATCHED':'ASSERTION_MISMATCH',{matches:matched&&absent});
    }else if(kind==='options'){
      const pop=await scope();if(!await all(plan.popupOwner))stop('POPUP_OWNER_UNCONFIRMED');
      const read=async o=>{
        const l=await unique(pop,o);if(!l)return null;
        return l.evaluate(e=>({selected:e.classList.contains('selected')||e.classList.contains('is-selected')||
          e.getAttribute('aria-selected')==='true'||e.getAttribute('aria-checked')==='true'||!!e.querySelector('input[type=checkbox]:checked'),
          disabled:!!e.closest('[aria-disabled="true"],.is-disabled,[disabled]')||!!e.querySelector('input:disabled')}));
      };
      let count=0,matched=0;
      for(const o of plan.options){await guard();const state=await read(o);if(state){count++;if(state.selected===o.selected&&state.disabled===o.disabled)matched++;}}
      // Optional full visible-list verification. Do not infer a virtualized
      // list's complete option set or enumerate any option text in receipts.
      const complete=plan.optionList===undefined||await visible(pop,{selector:plan.optionList}).count()===plan.options.length;
      const matches=count===plan.options.length&&matched===count&&complete;
      return result(matches?'READY':'BLOCKED',matches?'OPTION_STATES_CONFIRMED':'OPTION_STATES_MISMATCH',{count,matchedCount:matched,matches});
    }else if(kind==='calendar'){
      const c=plan.calendar,monthMatches=async m=>{
        const pop=await scope(),y=await unique(pop,{selector:c.yearSelector}),mo=await unique(pop,{selector:c.monthSelector});
        if(!y||!mo)return false;
        const [a,b]=m.split('-').map(Number);
        return await y.evaluate((e,v)=>e.textContent.trim().replace(/\s+/g,'')===String(v)+'年',a)&&
          await mo.evaluate((e,v)=>e.textContent.trim().replace(/\s+/g,'')===String(v)+'月',b);
      };
      if(!await all(plan.popupOwner)||!await monthMatches(c.month))stop('CALENDAR_MONTH_OR_OWNER_MISMATCH');
      let l;
      if(c.mode==='navigate'){
        const serial=m=>+m.slice(0,4)*12 + +m.slice(5);
        const delta=serial(c.toMonth)-serial(c.month);if(![-12,-1,1,12].includes(delta))stop('INVALID_CALENDAR_NAVIGATION');
        l=await target();await click(l);await wait(()=>monthMatches(c.toMonth),'CALENDAR_MONTH_NOT_CONFIRMED');
      }else{
        const pop=await scope(),cells=visible(pop,plan.target),n=await cells.count();if(n>42||n===0)stop('CALENDAR_DAY_NOT_UNIQUE');
        let candidate;
        for(let i=0;i<n;i++){
          const cell=cells.nth(i),ok=await cell.evaluate((e,{day,selector})=>{
            if(e.tagName!=='TD'||e.matches('.disabled,.prev-month,.next-month,[aria-disabled=true]'))return false;
            const a=e.querySelectorAll(selector);if(a.length!==1)return false;
            const text=Array.from(a[0].childNodes).filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim();
            return text===String(day);
          },{day:c.day,selector:c.dayTextSelector});
          if(ok){if(candidate)stop('CALENDAR_DAY_NOT_UNIQUE');candidate=cell;}
        }
        if(!candidate)stop('CALENDAR_DAY_NOT_AVAILABLE');
        await guard();if(!await monthMatches(c.month)||!await all(plan.popupOwner))stop('CALENDAR_MONTH_OR_OWNER_MISMATCH');
        await click(candidate);
      }
      await wait(async()=>{if(!await all(plan.expected))return false;for(const m of plan.absent??[])if(await present(m))return false;return true;},'CALENDAR_STATE_NOT_CONFIRMED');
      return result('READY','CALENDAR_STATE_CONFIRMED',{matches:true});
    }else if(kind==='notice'){
      const button=await target(),h=await button.elementHandle({timeout:left()});if(!h)stop('CONTROL_MISSING');
      let tracker;
      try{
        tracker=await page.evaluateHandle(({trigger,selector,text,ms})=>{
          // A bounded, same-document observer; never store or return actual message text.
          const norm=s=>s.trim().replace(/\s+/g,' '),wanted=norm(text);
          const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility==='visible'&&s.display!=='none';};
          const scan=()=>Array.from(document.querySelectorAll(selector)).filter(visible);
          try{document.querySelectorAll(selector);}catch{return null;}
          if(trigger.getRootNode()!==document)return null;
          let state='waiting',clicked=false,seen=false,matched=false,observer,timer,frame;
          const close=()=>{observer?.disconnect();document.removeEventListener('click',onClick,true);clearTimeout(timer);cancelAnimationFrame(frame);};
          const sample=()=>{if(!clicked||state!=='waiting')return;for(const e of scan()){seen=true;if(norm(e.textContent||'')===wanted){matched=true;state='matched';close();break;}}};
          const tick=()=>{sample();if(state==='waiting')frame=requestAnimationFrame(tick);};
          const onClick=e=>{if(clicked||!e.isTrusted||!e.composedPath().includes(trigger))return;if(scan().length){state='preexisting';close();return;}clicked=true;frame=requestAnimationFrame(tick);};
          if(scan().length)state='preexisting';else{
            observer=new MutationObserver(sample);observer.observe(document.documentElement,{childList:true,subtree:true,characterData:true,attributes:true});
            document.addEventListener('click',onClick,true);timer=setTimeout(()=>{state='expired';close();},ms);
          }
          return {read:()=>({state,seen,matched}),close};
        },{trigger:h,selector:plan.notice.selector,text:plan.notice.text,ms:left()});
        if(await tracker.evaluate(v=>v===null))stop('NOTICE_OBSERVER_UNAVAILABLE');
        if((await tracker.evaluate(v=>v.read())).state==='preexisting')stop('NOTICE_PREEXISTING');
        await click(button);
        let observed;
        try{await wait(async()=>{observed=await tracker.evaluate(v=>v.read());if(observed.state==='preexisting')stop('NOTICE_PREEXISTING');return observed.matched;},'NOTICE_NOT_CONFIRMED');}
        catch(e){if(e.controlReason==='NOTICE_NOT_CONFIRMED')return result('BLOCKED','NOTICE_NOT_CONFIRMED',{noticeSeen:!!observed?.seen,matches:false});throw e;}
        if(plan.expected)await wait(()=>all(plan.expected),'NOTICE_POSTCONDITION_NOT_CONFIRMED');
        return result('READY','NOTICE_CONFIRMED',{noticeSeen:true,matches:true});
      }finally{if(tracker){await tracker.evaluate(v=>v?.close()).catch(()=>{});await tracker.dispose().catch(()=>{});}await h.dispose().catch(()=>{});}
    }else if(kind==='fill'||kind==='date'){
      const l=await target();
      if(!await l.isEditable({timeout:left()}))stop('CONTROL_NOT_EDITABLE');
      const before=await l.inputValue({timeout:left()});
      if(before===plan.value)return result('READY','ALREADY_SET');
      await guard();actions++;await l.fill(plan.value,{timeout:left()});
      if(plan.commit){await guard();actions++;if(plan.commit==='blur')await l.blur({timeout:left()});else await l.press(plan.commit,{timeout:left()});}
      await wait(async()=>await (await target()).inputValue({timeout:left()})===plan.value,'VALUE_NOT_CONFIRMED');
    }else if(kind==='check'){
      // Only native checkbox state in an explicitly scoped visible input or label.
      // Never read the input's value or text; a label containing multiple inputs is ambiguous.
      const read=async()=>{
        const root=await scope();
        if(plan.popupTitle&&!await unique(root,plan.popupTitle))stop('POPUP_TITLE_MISMATCH');
        const l=await target();
        const state=await l.evaluate(e=>{
          const xs=e.matches('input[type=checkbox]')?[e]:e.tagName==='LABEL'?Array.from(e.querySelectorAll('input[type=checkbox]')):[];
          if(xs.length!==1||e.tagName==='LABEL'&&e.control!==xs[0])return null;
          const c=xs[0];return {checked:c.checked,indeterminate:c.indeterminate,disabled:c.disabled||!!c.closest('[aria-disabled="true"],.is-disabled,fieldset:disabled')};
        });
        if(!state)stop('CHECKBOX_NOT_UNIQUE');
        return {l,state};
      };
      const before=await read();
      if(plan.probeOnly)return result('READY','CHECKBOX_STATE_OBSERVED',before.state);
      if(before.state.disabled)stop('CONTROL_DISABLED');
      if(before.state.checked===plan.selected&&!before.state.indeterminate)return result('READY','ALREADY_SET',before.state);
      if(plan.before!==undefined&&before.state.checked!==plan.before)stop('CHECKBOX_PRECONDITION_MISMATCH');
      await guard();const current=await read();
      if(JSON.stringify(current.state)!==JSON.stringify(before.state))stop('CHECKBOX_STATE_CHANGED');
      // Playwright real click on the uniquely identified visible label/input.
      await click(current.l);
      await wait(async()=>{const r=await read();return r.state.checked===plan.selected&&!r.state.indeterminate;},'CHECKBOX_STATE_NOT_CONFIRMED');
      await guard();const after=await read();
      return result('READY','CHECKBOX_STATE_CONFIRMED',{before:before.state.checked,...after.state});
    }else if(kind==='reorder'){
      // Only direct siblings in an explicitly scoped temporary settings dialog.
      // Keep label signatures in memory for local comparisons, never in receipts.
      const pop=await scope();if(!await unique(pop,plan.popupTitle))stop('POPUP_TITLE_MISMATCH');
      const list=await unique(pop,{selector:plan.list});if(!list)stop('REORDER_LIST_MISSING');
      const snapshot=async()=>{
        const row=await target();const h=await row.elementHandle({timeout:left()});if(!h)stop('CONTROL_MISSING');
        try{return await list.evaluate((root,{source,itemSelector,labelSelector})=>{
          const items=Array.from(root.children).filter(e=>e.matches(itemSelector)&&e.getBoundingClientRect().height>0);
          if(items.length<2||items.length>200||source.parentElement!==root||!items.includes(source))return null;
          const signatures=items.map(e=>{const labels=Array.from(e.querySelectorAll(labelSelector));if(labels.length!==1)return null;
            const label=labels[0].textContent.trim().replace(/^\s*\d+\.\s*/,'');
            if(!label||label.length>200)return null;
            const checks=Array.from(e.querySelectorAll('input[type=checkbox]')).map(c=>[c.checked,c.disabled,c.indeterminate]);
            return JSON.stringify([label,checks]);});
          if(signatures.some(v=>v===null)||new Set(signatures).size!==items.length)return null;
          return {index:items.indexOf(source),signatures};
        },{source:h,itemSelector:plan.itemSelector,labelSelector:plan.labelSelector},{timeout:left()});}finally{await h.dispose().catch(()=>{});}
      };
      const before=await snapshot();if(!before)stop('REORDER_STRUCTURE_UNCONFIRMED');
      const size=before.signatures.length;
      if(plan.probeOnly)return result('READY','REORDER_POSITION_CONFIRMED',{index:before.index,count:size});
      if(before.index!==plan.fromIndex)stop('REORDER_PRECONDITION_MISMATCH');
      const to=before.index+plan.direction;if(to<0||to>=size)stop('REORDER_AT_BOUNDARY');
      const expected=before.signatures.slice();expected.splice(to,0,expected.splice(before.index,1)[0]);
      const src=await target();if(!await enabled(src))stop('CONTROL_DISABLED');
      const peer=list.locator(':scope > '+plan.itemSelector).filter({visible:true}).nth(to);
      await src.scrollIntoViewIfNeeded({timeout:left()});await peer.scrollIntoViewIfNeeded({timeout:left()});
      const peerHandle=await peer.elementHandle({timeout:left()});if(!peerHandle)stop('REORDER_PEER_MISSING');
      let points;
      try{points=await src.evaluate((e,{peer,direction})=>{
        if(e.parentElement!==peer.parentElement||e===peer)return null;
        const a=e.getBoundingClientRect(),b=peer.getBoundingClientRect();
        if(a.width<16||a.height<12||b.width<16||b.height<12||Math.abs(a.left-b.left)>4||Math.abs(a.width-b.width)>4||
           direction*(b.top-a.top)<=0)return null;
        const inside=(x,y)=>x>=0&&x<innerWidth&&y>=0&&y<innerHeight;
        // Start only on the row itself, never a checkbox, label, input or button.
        let start=null;for(const dx of [3,6,10,a.width-3,a.width-6,a.width-10,a.width/2])for(const dy of [a.height/2,3,a.height-3]){
          const x=a.left+dx,y=a.top+dy;if(!start&&inside(x,y)&&document.elementFromPoint(x,y)===e)start={x,y};
        }
        if(!start)return null;
        const end={x:start.x,y:direction>0?b.bottom-3:b.top+3};const hit=document.elementFromPoint(end.x,end.y);
        if(!inside(end.x,end.y)||!hit||!(hit===peer||peer.contains(hit))||hit.closest('button,input,select,textarea,a,[role=button]'))return null;
        return {start,end};
      },{peer:peerHandle,direction:plan.direction},{timeout:left()});}finally{await peerHandle.dispose().catch(()=>{});}
      if(!points)stop('REORDER_SAFE_GEOMETRY_UNCONFIRMED');
      await guard();const current=await snapshot();if(!current||current.index!==before.index||JSON.stringify(current.signatures)!==JSON.stringify(before.signatures))stop('REORDER_STATE_CHANGED');
      await page.mouse.move(points.start.x,points.start.y);await guard();
      actions++;await page.mouse.down();try{await page.mouse.move(points.end.x,points.end.y,{steps:15});}finally{await page.mouse.up();}
      await wait(async()=>{const after=await snapshot();return !!after&&after.index===to&&JSON.stringify(after.signatures)===JSON.stringify(expected);},'REORDER_RESULT_NOT_CONFIRMED');
      await guard();return result('READY','REORDER_CONFIRMED',{fromIndex:before.index,toIndex:to,count:size,otherItemsUnchanged:true});
    }else if(kind==='return'){
      if(!await present(plan.departure))stop('RETURN_SOURCE_MISSING');
      await click(await target());
      await wait(async()=>!await present(plan.departure)&&await all(plan.expected),'RETURN_NOT_CONFIRMED');
    }else if(kind==='activate'){
      if(await all(plan.expected))return result('READY','ALREADY_SET');
      await click(await target());
      await wait(()=>all(plan.expected),'ACTIVATION_NOT_CONFIRMED');
    }else if(kind==='open'||kind==='select'||kind==='toggle'){
      // Explicit popup selector: never choose last dropdown or dismiss unrelated popup.
      if(kind==='select'&&await all(plan.expected))return result('READY','ALREADY_SET');
      const alreadyOpen=await present(plan.popup);
      if(!alreadyOpen){
        const trigger=await target();
        if(plan.triggerMode==='element-ui-select'){
          await guard();if(!await enabled(trigger))stop('CONTROL_DISABLED');
          const box=await trigger.boundingBox({timeout:left()});if(!box)stop('CONTROL_NOT_VISIBLE');
          actions++;
          const point={bubbles:true,cancelable:true,clientX:box.x+box.width/2,clientY:box.y+box.height/2,button:0};
          for(const type of ['mousedown','mouseup','click'])await trigger.dispatchEvent(type,point);
        }else if(plan.triggerMode==='hover'){await guard();if(!await enabled(trigger))stop('CONTROL_DISABLED');actions++;await trigger.hover({timeout:left()});}
        else await click(trigger);
        await wait(()=>present(plan.popup),'POPUP_NOT_OPEN');
      }else if(!plan.popupOwner||!await all(plan.popupOwner))stop('POPUP_OWNER_UNCONFIRMED');
      if(plan.popupOwner&&!await all(plan.popupOwner))stop('POPUP_OWNER_UNCONFIRMED');
      if(alreadyOpen&&kind==='open')return result('READY','ALREADY_OPEN');
      if(kind==='select'||kind==='toggle'){
        let option;
        await wait(async()=>{const pop=await unique(page,plan.popup);option=pop&&await unique(pop,plan.option);return !!option;},'OPTION_MISSING');
        await guard();
        const pop=await unique(page,plan.popup);
        if(!pop||(plan.popupOwner&&!await all(plan.popupOwner)))stop('POPUP_OWNER_UNCONFIRMED');
        option=await unique(pop,plan.option);
        if(!option)stop('OPTION_MISSING');
        if(kind==='select'){
          await click(option);
          await wait(()=>all(plan.expected),'VALUE_NOT_CONFIRMED');
        }else{
          const selected=async()=>option.evaluate(e=>e.classList.contains('selected')||e.classList.contains('is-selected')||e.getAttribute('aria-selected')==='true'||e.getAttribute('aria-checked')==='true'||!!e.querySelector('input[type="checkbox"]:checked'));
          if(await selected()!==plan.selected){
            await click(option);
            await wait(async()=>{const current=await unique(pop,plan.option);return !!current&&await current.evaluate(e=>e.classList.contains('selected')||e.classList.contains('is-selected')||e.getAttribute('aria-selected')==='true'||e.getAttribute('aria-checked')==='true'||!!e.querySelector('input[type="checkbox"]:checked'))===plan.selected;},'OPTION_STATE_NOT_CONFIRMED');
          }
        }
      }
    }else if(kind==='close'){
      if(!await present(plan.popup))return result('READY','ALREADY_CLOSED');
      const pop=await unique(page,plan.popup);
      // Match title independently from the full dialog body; never dismiss another dialog.
      if(!await unique(pop,plan.popupTitle))stop('POPUP_TITLE_MISMATCH');
      const l=await unique(pop,plan.target);if(!l)stop('CLOSE_CONTROL_MISSING');
      if(plan.layer){
        if(!await all(plan.layer.remaining))stop('LOWER_LAYER_UNCONFIRMED');
        const h=await pop.elementHandle({timeout:left()});if(!h)stop('POPUP_TITLE_MISMATCH');
        let top;try{top=await page.evaluate(({target,selector})=>{
          const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility==='visible';};
          const a=Array.from(document.querySelectorAll(selector)).filter(visible);
          if(a.length<2||a.length>20||!a.includes(target)||!a.every(e=>e.parentElement===target.parentElement))return false;
          const z=a.map(e=>Number(getComputedStyle(e).zIndex));
          if(!z.every(Number.isFinite)||z.filter(v=>v===Math.max(...z)).length!==1)return false;
          return a[z.indexOf(Math.max(...z))]===target;
        },{target:h,selector:plan.layer.selector});}finally{await h.dispose().catch(()=>{});}
        if(!top)stop('TOP_LAYER_UNCONFIRMED');
      }
      await click(l);await wait(async()=>!await present(plan.popup)&&(!plan.layer||await all(plan.layer.remaining)),'POPUP_NOT_CLOSED');
    }else{
      if(await present(plan.busy))stop('QUERY_ALREADY_RUNNING');
      if(!await all(plan.before))stop('QUERY_PRECONDITION_MISMATCH');
      const button=await target(),watcher=visible(page,plan.busy);
      let handle,tracker;
      try {
        // Native CSS-only markers can be sampled in the page during the actual
        // trusted click. Keep the locator path for non-native selectors/mocks.
        if(plan.busy.text===undefined&&plan.busy.value===undefined&&
           typeof page.evaluateHandle==='function'&&typeof button.elementHandle==='function'){
          handle=await button.elementHandle({timeout:left()});
          if(!handle)stop('CONTROL_MISSING');
          tracker=await page.evaluateHandle(({trigger,selector,ms})=>{
            try{document.querySelectorAll(selector);}catch{return null;}
            if(trigger.getRootNode()!==document)return null;
            let state='waiting',clicked=false,observer,frame,timer;
            const visibleCount=()=>Array.from(document.querySelectorAll(selector)).filter(e=>{
              const r=e.getBoundingClientRect(),style=getComputedStyle(e);
              return r.width>0&&r.height>0&&style.visibility==='visible';
            }).length;
            const close=()=>{
              observer?.disconnect();document.removeEventListener('click',onClick,true);
              cancelAnimationFrame(frame);clearTimeout(timer);
            };
            const finish=value=>{state=value;close();};
            const sample=()=>{
              if(!clicked||state!=='waiting')return;
              const n=visibleCount();
              if(n>1)finish('ambiguous');else if(n===1)finish('started');
            };
            const tick=()=>{sample();if(state==='waiting')frame=requestAnimationFrame(tick);};
            const onClick=e=>{
              if(clicked||state!=='waiting'||!e.isTrusted||!e.composedPath().includes(trigger))return;
              if(visibleCount())return finish('preexisting');
              clicked=true;frame=requestAnimationFrame(tick);
            };
            if(visibleCount())state='preexisting';
            else{
              observer=new MutationObserver(sample);
              observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true});
              document.addEventListener('click',onClick,true);
              timer=setTimeout(()=>finish('expired'),ms);
            }
            return {read:()=>state,close};
          },{trigger:handle,selector:plan.busy.selector,ms:left()});
          if(await tracker.evaluate(v=>v===null)){await tracker.dispose();tracker=null;}
        }
        if(tracker){
          if(await tracker.evaluate(v=>v.read())==='preexisting')stop('QUERY_ALREADY_RUNNING');
          await guard();if(!await enabled(button))stop('CONTROL_DISABLED');
          if(!await all(plan.before))stop('QUERY_PRECONDITION_MISMATCH');
          actions++;await handle.click({timeout:left()});
          await wait(async()=>{
            const state=await tracker.evaluate(v=>v.read());
            if(state==='ambiguous')stop('AMBIGUOUS_CONTROL');
            if(state==='preexisting')stop('QUERY_ALREADY_RUNNING');
            return state==='started';
          },'QUERY_START_NOT_OBSERVED');
        }else{
          const started=typeof watcher.waitFor==='function'
            ? watcher.waitFor({state:'visible',timeout:left()}).then(()=>true,()=>false)
            : null;
          await click(button);
          if(started){if(!await started)stop('QUERY_START_NOT_OBSERVED');}
          else await wait(()=>present(plan.busy),'QUERY_START_NOT_OBSERVED');
        }
        await wait(async()=>!await present(plan.busy)&&await all(plan.expected),'QUERY_COMPLETION_NOT_CONFIRMED');
      }finally{
        if(tracker){await tracker.evaluate(v=>v.close()).catch(()=>{});await tracker.dispose().catch(()=>{});}
        if(handle)await handle.dispose().catch(()=>{});
      }
    }
    phase='verify';await guard();
    return result('READY','STATE_CONFIRMED');
  }catch(e){return result('BLOCKED',e?.controlReason??'CONTROL_ACTION_OR_STATE_ERROR');}
}
module.exports={interact};
