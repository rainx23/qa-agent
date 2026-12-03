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
    if(!page||!plan||typeof checkBinding!=='function'||!markers(plan.pageMarkers)||!['fill','date','open','select','toggle','query','close'].includes(plan.kind)||!str(plan.scope)||!spec(plan.target))stop('INVALID_PLAN');
    const kind=plan.kind, timeout=plan.timeoutMs??5000;
    if(plan.triggerMode!==undefined&&(!['open','select','toggle'].includes(plan.kind)||plan.triggerMode!=='element-ui-select'))stop('INVALID_TRIGGER_MODE');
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
    if(kind==='query'&&(!spec(plan.busy)||!markers(plan.expected)||!markers(plan.before)||!str(plan.target.text)))stop('INVALID_QUERY_EVIDENCE');
    if(kind==='close'&&(!spec(plan.popupTitle)||!str(plan.popupTitle.text)||plan.scope!==plan.popup.selector))stop('INVALID_CLOSE');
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
    const guard=async()=>{
      if(page.isClosed()||!await checkBinding())stop('BINDING_CHANGED');
      if(!await all(plan.pageMarkers))stop('PAGE_CHANGED');
      if(Date.now()>=deadline)stop('TIMEOUT');
    };
    const wait=async(fn,reason)=>{
      while(Date.now()<deadline){await guard();if(await fn())return;await new Promise(r=>setTimeout(r,Math.min(75,left())));}
      stop(reason);
    };
    const scope=async()=>{const l=await unique(page,{selector:plan.scope});if(!l)stop('SCOPE_MISSING');return l;};
    const target=async()=>{const l=await unique(await scope(),plan.target);if(!l)stop('CONTROL_MISSING');return l;};
    const enabled=async l=>await l.isEnabled({timeout:left()})&&await l.evaluate(e=>!e.closest('[aria-disabled="true"],.is-disabled,[disabled]')&&!e.querySelector('input:disabled'));
    const click=async l=>{await guard();if(!await enabled(l))stop('CONTROL_DISABLED');actions++;await l.click({timeout:left()});};
    await guard();
    phase='operate';
    if(kind==='fill'||kind==='date'){
      const l=await target();
      if(!await l.isEditable({timeout:left()}))stop('CONTROL_NOT_EDITABLE');
      const before=await l.inputValue({timeout:left()});
      if(before===plan.value)return result('READY','ALREADY_SET');
      await guard();actions++;await l.fill(plan.value,{timeout:left()});
      if(plan.commit){await guard();actions++;if(plan.commit==='blur')await l.blur({timeout:left()});else await l.press(plan.commit,{timeout:left()});}
      await wait(async()=>await (await target()).inputValue({timeout:left()})===plan.value,'VALUE_NOT_CONFIRMED');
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
        }else await click(trigger);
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
      await click(l);await wait(async()=>!await present(plan.popup),'POPUP_NOT_CLOSED');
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
