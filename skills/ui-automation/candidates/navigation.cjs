'use strict';

// Candidate: pass the already-bound Playwright Page and locally supplied selectors.
// Self-contained so an authorized runner can embed this function in its existing callback.
async function navigate(page, plan, checkBinding = async()=>true) {
  const started = Date.now();
  let phase = 'validate', actions = 0;
  const trace = [];
  const result = (status, reason) => ({status, reason, phase, actions, trace, elapsed_ms: Date.now()-started});
  const stop = reason => { const e = new Error(reason); e.navigationReason = reason; throw e; };
  const str = x => typeof x === 'string' && x.trim().length > 0;
  const spec = x => x && str(x.selector) && (x.text === undefined || str(x.text)) && (x.value === undefined || str(x.value)) && !(x.text !== undefined && x.value !== undefined);
  const readySpec = x => x && Array.isArray(x.markers) && x.markers.length > 0 && x.markers.every(spec) && (x.hashPath === undefined || str(x.hashPath));
  const targetSpec = x => x && str(x.scope) && spec(x.target) && str(x.target.text) && readySpec(x.ready);
  const parentSpec = x => x && str(x.scope) && readySpec(x);
  const stepLevels = new Set(['workspace-tab','business-tab','page-menu','detail-tab']);
  const broadScope = x => /^(?:html|body|:root|\*)$/i.test(x.trim());
  const workspaceResetSpec = x => x && str(x.tabSelector) && str(x.closeSelector) && !broadScope(x.tabSelector) && !broadScope(x.closeSelector);
  const sameMarker = (a,b) => a.selector === b.selector && a.text === b.text && a.value === b.value;
  // The global search is exclusively for opening modules. Later steps require a
  // page-ready parent, a child scope beneath it, and a state marker linked to the
  // immediately preceding navigation level.
  const escapeRegex = text => text.replace(/[|\\{}()[\]^$+*?.-]/g, '\\$&');
  const exact = text => new RegExp('^\\s*' + text.trim().split(/\s+/).map(escapeRegex).join('\\s+') + '\\s*$');
  try {
    if (!page || !plan || !str(plan.origin) || !spec(plan.identity) || !str(plan.identity.text) || (plan.reuseOnly !== undefined && typeof plan.reuseOnly !== 'boolean')) stop('INVALID_PLAN');
    if (plan.workspaceReset !== undefined && (!plan.search || !workspaceResetSpec(plan.workspaceReset))) stop('INVALID_WORKSPACE_RESET');
    const reuseOnly = plan.reuseOnly === true;
    if (reuseOnly) {
      if (plan.search !== undefined || plan.workspaceReset !== undefined) stop('INVALID_PLAN');
      if (plan.steps === undefined) {
        if (!readySpec(plan.ready)) stop('INVALID_PLAN');
      } else {
        if (!readySpec(plan.ready) || !str(plan.globalSearchScope) || !Array.isArray(plan.steps) || !plan.steps.every(x => x && stepLevels.has(x.level))) stop('STEP_NAVIGATION_LEVEL_REQUIRED');
        if (!plan.steps.every(targetSpec)) stop('INVALID_PLAN');
        let previousReady = plan.ready;
        let previousParentMarkers = [];
        for (const step of plan.steps) {
          if (!parentSpec(step.parentReady)) stop('STEP_PARENT_CONTEXT_REQUIRED');
          if (step.parentReady.scope === plan.globalSearchScope || step.scope === plan.globalSearchScope ||
              step.parentReady.scope === step.scope || broadScope(step.parentReady.scope) || broadScope(step.scope)) stop('STEP_PARENT_SCOPE_INVALID');
          const immediateStateMarkers = previousReady.markers.filter(previousMarker =>
            !previousParentMarkers.some(ancestorMarker => sameMarker(previousMarker,ancestorMarker)));
          if (!step.parentReady.markers.some(parentMarker => immediateStateMarkers.some(previousMarker => sameMarker(parentMarker,previousMarker)))) stop('STEP_PARENT_NOT_LINKED');
          if (!step.ready.markers.some(stepMarker => !step.parentReady.markers.some(parentMarker => sameMarker(stepMarker,parentMarker)))) stop('STEP_READY_NOT_DISTINCT');
          previousReady = step.ready;
          previousParentMarkers = step.parentReady.markers;
        }
      }
    } else {
      if (!plan.search || plan.search.level !== 'module-search') stop('MODULE_SEARCH_LEVEL_REQUIRED');
      if (!str(plan.search.scope) || !str(plan.search.input) || !str(plan.search.keyword) || (plan.search.inputScope !== undefined && !str(plan.search.inputScope)) || (plan.search.open !== undefined && (!str(plan.search.open.scope) || !spec(plan.search.open.target) || !spec(plan.search.open.popup))) || !targetSpec(plan.search)) stop('INVALID_MODULE_SEARCH');
      if (!Array.isArray(plan.steps) || !plan.steps.every(x => x && stepLevels.has(x.level))) stop('STEP_NAVIGATION_LEVEL_REQUIRED');
      if (!plan.steps.every(targetSpec)) stop('INVALID_PLAN');
      let previousReady = plan.search.ready;
      let previousParentMarkers = [];
      for (const step of plan.steps) {
        if (!parentSpec(step.parentReady)) stop('STEP_PARENT_CONTEXT_REQUIRED');
        if (step.parentReady.scope === plan.search.scope || step.scope === plan.search.scope ||
            step.parentReady.scope === step.scope || broadScope(step.parentReady.scope) || broadScope(step.scope)) {
          stop('STEP_PARENT_SCOPE_INVALID');
        }
        const immediateStateMarkers = previousReady.markers.filter(previousMarker =>
          !previousParentMarkers.some(ancestorMarker => sameMarker(previousMarker,ancestorMarker)));
        if (!step.parentReady.markers.some(parentMarker => immediateStateMarkers.some(previousMarker => sameMarker(parentMarker,previousMarker)))) {
          stop('STEP_PARENT_NOT_LINKED');
        }
        if (!step.ready.markers.some(stepMarker => !step.parentReady.markers.some(parentMarker => sameMarker(stepMarker,parentMarker)))) {
          stop('STEP_READY_NOT_DISTINCT');
        }
        previousReady = step.ready;
        previousParentMarkers = step.parentReady.markers;
      }
    }
    const steps = plan.steps ?? [];
    if (new URL(plan.origin).origin !== plan.origin || !(plan.origin.startsWith('https://') || plan.origin.startsWith('http://'))) stop('INVALID_ORIGIN');
    const timeout = plan.timeoutMs ?? 8000;
    if (!Number.isInteger(timeout) || timeout < 100 || timeout > 20000 || steps.length > 12) stop('INVALID_BOUNDS');
    const deadline = started + timeout * (2 + steps.length);
    const remaining = () => Math.max(0, deadline - Date.now());
    const visible = (root, selector) => root.locator(selector).filter({visible:true});
    const match = (root, x) => {
      let l = visible(root, x.selector);
      if (x.text !== undefined) l = l.filter({hasText:exact(x.text)});
      return l;
    };
    const markerIn = async (root,x) => {
      // A parentReady marker may identify the parent container itself. Page-level
      // readiness still requires a visible descendant, keeping global matches unique.
      if (root !== page) {
        const selfMatches = await root.evaluate((el,m) => el.matches(m.selector) &&
          (m.text === undefined || el.innerText.trim() === m.text.trim()) &&
          (m.value === undefined || (el.value ?? '') === m.value), x);
        if (selfMatches) return true;
      }
      const l = match(root,x);
      if (await l.count() !== 1) return false;
      return x.value === undefined || await l.inputValue({timeout:Math.min(500,remaining()) || 1}) === x.value;
    };
    const guard = async () => {
      if (page.isClosed() || !remaining()) stop('PAGE_CLOSED_OR_TIMEOUT');
      if (new URL(page.url()).origin !== plan.origin) stop('ORIGIN_CHANGED');
      if (!await markerIn(page,plan.identity)) stop('IDENTITY_NOT_UNIQUE_OR_CHANGED');
      if (!await checkBinding()) stop('ENVIRONMENT_OR_BINDING_CHANGED');
    };
    const readyIn = async (root,x) => {
      if (x.hashPath !== undefined && new URL(page.url()).hash.split('?')[0] !== x.hashPath) return false;
      for (const m of x.markers) if (!await markerIn(root,m)) return false;
      return true;
    };
    const ready = async x => { await guard(); return readyIn(page,x); };
    const wait = async (probe, reason) => {
      const end = Date.now() + Math.min(timeout,remaining());
      while (Date.now() < end) {
        await guard();
        const v = await probe();
        if (v) return v;
        await new Promise(resolve => setTimeout(resolve,Math.min(100,Math.max(0,end-Date.now()))));
      }
      stop(reason);
    };
    const scoped = async (root,selector,ambiguousReason='AMBIGUOUS_SCOPE') => {
      const l = visible(root,selector), n = await l.count();
      if (n > 1) stop(ambiguousReason);
      return n === 1 ? l : null;
    };
    const locate = async (root,scope,target) => {
      const parent = await scoped(root,scope);
      if (!parent) return null;
      const l = match(parent,target), n = await l.count();
      if (n > 1) stop('AMBIGUOUS_TARGET');
      return n === 1 ? l : null;
    };
    const parentRoot = async step => {
      const root = await scoped(page,step.parentReady.scope,'AMBIGUOUS_PARENT_SCOPE');
      if (!root) return null;
      // A page-wide wrapper containing the global module search is not a valid
      // parent for a module/page-local action.
      const globalSearchScope = plan.search?.scope ?? plan.globalSearchScope;
      if (globalSearchScope && await root.locator(globalSearchScope).count() > 0) stop('PARENT_CONTAINS_GLOBAL_SEARCH');
      if (!await readyIn(root,step.parentReady)) return null;
      return root;
    };
    const locateStep = async step => {
      const root = await parentRoot(step);
      if (!root) return null;
      return locate(root,step.scope,step.target);
    };
    const stepReady = async step => {
      await guard();
      const root = await parentRoot(step);
      if (!root) return false;
      const local = await scoped(root,step.scope,'AMBIGUOUS_LOCAL_SCOPE');
      if (!local || !await readyIn(root,step.ready)) return false;
      // At least one step-specific ready marker must live inside the declared
      // child scope; parent/page markers alone cannot prove this step is active.
      for (const marker of step.ready.markers) {
        if (!step.parentReady.markers.some(parentMarker => sameMarker(marker,parentMarker)) && await markerIn(local,marker)) return true;
      }
      return false;
    };
    const clickSearch = async step => {
      await wait(() => locate(page,step.scope,step.target),'MODULE_TARGET_NOT_FOUND');
      await guard();
      const target = await locate(page,step.scope,step.target);
      if (!target) stop('MODULE_TARGET_CHANGED');
      actions++;
      await target.click({timeout:Math.min(timeout,remaining()) || 1});
      await wait(() => ready(step.ready),'MODULE_NOT_READY');
    };
    const clickStep = async step => {
      await wait(() => parentRoot(step),'PARENT_NOT_READY');
      await wait(() => locateStep(step),'TARGET_NOT_FOUND');
      await guard();
      const target = await locateStep(step);
      if (!target) stop('TARGET_CHANGED');
      actions++;
      await target.click({timeout:Math.min(timeout,remaining()) || 1});
      await wait(() => stepReady(step),'TARGET_NOT_READY');
    };

    await guard();
    const last = steps.at(-1);
    const finalReady = async () => {
      if (reuseOnly) {
        if (!steps.length) return ready(plan.ready);
        for (const step of steps) if (!await stepReady(step)) return false;
        return true;
      }
      return last ? stepReady(last) : ready(plan.search.ready);
    };
    phase = 'final-reuse';
    if (!plan.workspaceReset && await finalReady()) {
      trace.push({step:'final',state:'REUSED'});
      return result('READY','ALREADY_AT_TARGET');
    }
    if (reuseOnly) stop('NOT_AT_TARGET');
    if (plan.workspaceReset) {
      phase = 'workspace-reset';
      const workspaceTab = () => match(page,{selector:plan.workspaceReset.tabSelector,text:plan.search.keyword});
      const tabCount = await workspaceTab().count();
      if (tabCount > 1) stop('AMBIGUOUS_WORKSPACE_TAB');
      if (tabCount === 1) {
        const tab = await workspaceTab();
        const close = visible(tab,plan.workspaceReset.closeSelector);
        if (await close.count() !== 1) stop('WORKSPACE_CLOSE_NOT_UNIQUE');
        await guard();
        actions++;
        await close.click({timeout:Math.min(timeout,remaining()) || 1});
        await wait(async()=>await workspaceTab().count() === 0,'WORKSPACE_TAB_CLOSE_NOT_CONFIRMED');
        trace.push({step:'workspace-tab',level:'workspace-tab',state:'CLOSED'});
      } else trace.push({step:'workspace-tab',level:'workspace-tab',state:'ABSENT'});
    }
    phase = 'module';
    if (plan.workspaceReset || !await ready(plan.search.ready)) {
      if (plan.search.open) {
        const popup = () => match(page,plan.search.open.popup);
        let popupCount = await popup().count();
        if (popupCount > 1) stop('AMBIGUOUS_SEARCH_POPUP');
        if (popupCount === 0) {
          const openRoot = await scoped(page,plan.search.open.scope,'AMBIGUOUS_SEARCH_TRIGGER_SCOPE');
          if (!openRoot) stop('SEARCH_TRIGGER_SCOPE_NOT_FOUND');
          const trigger = match(openRoot,plan.search.open.target), triggerCount = await trigger.count();
          if (triggerCount > 1) stop('AMBIGUOUS_SEARCH_TRIGGER');
          if (triggerCount !== 1) stop('SEARCH_TRIGGER_NOT_FOUND');
          await guard();
          actions++;
          await trigger.click({timeout:Math.min(timeout,remaining()) || 1});
          await wait(async()=>await popup().count() === 1,'MODULE_SEARCH_POPUP_NOT_OPEN');
        }
      }
      const searchInput = async () => {
        const inputRoot = await scoped(page,plan.search.inputScope ?? plan.search.scope);
        if (!inputRoot) return null;
        const l = visible(inputRoot,plan.search.input), n = await l.count();
        if (n > 1) stop('AMBIGUOUS_SEARCH_INPUT');
        return n === 1 ? l : null;
      };
      await wait(searchInput,'SEARCH_INPUT_NOT_FOUND');
      await guard();
      const input = await searchInput();
      if (!input) stop('SEARCH_INPUT_CHANGED');
      const before = await input.inputValue({timeout:Math.min(timeout,remaining()) || 1});
      if (before !== plan.search.keyword) {
        actions++;
        await input.fill(plan.search.keyword,{timeout:Math.min(timeout,remaining()) || 1});
      }
      if (await input.inputValue({timeout:Math.min(timeout,remaining()) || 1}) !== plan.search.keyword) stop('SEARCH_INPUT_NOT_SET');
      await clickSearch(plan.search);
      trace.push({step:'module',level:'module-search',state:'READY'});
    } else trace.push({step:'module',level:'module-search',state:'REUSED'});
    for (let i=0;i<steps.length;i++) {
      phase = 'step-'+(i+1);
      const step = steps[i];
      if (await stepReady(step)) trace.push({step:i+1,level:step.level,state:'REUSED'});
      else { await clickStep(step); trace.push({step:i+1,level:step.level,state:'READY'}); }
    }
    phase = 'final';
    if (!await finalReady()) stop('FINAL_TARGET_NOT_READY');
    return result('READY','TARGET_CONFIRMED');
  } catch (e) {
    // Browser errors can include raw selectors or page content; do not forward them.
    return result('BLOCKED',e?.navigationReason ?? 'PLAYWRIGHT_ACTION_OR_STATE_ERROR');
  }
}

module.exports = { navigate };
