/* BOI Games admin extension. The server verifies all capabilities, reads and mutations. */
(() => {
  "use strict";
  const ADMIN_ENDPOINT="https://telegram-v-obrabotke-production.up.railway.app/api/games/admin";
  const LIMIT=50;
  const $=id=>document.getElementById(id);
  const modal=$("adminModal"),shell=$("boiAdminDialog"),settings=$("settingsMenu"),
    menuBtn=$("boiGamesAdminMenuBtn"),bankPanel=$("boiAdminBankPanel"),gamesPanel=$("boiAdminGamesPanel"),
    tabs=$("boiAdminTabs"),bankTab=$("boiAdminBankTab"),gamesTab=$("boiAdminGamesTab"),
    dataPanel=$("boiAdminData"),confirmDialog=$("boiGamesAdminConfirm");
  if(!modal||!shell||!menuBtn||!gamesPanel||!confirmDialog)return;
  let menuScope=null,panelScope=null,gameScope=null;
  let allowed=false,bankAllowed=false,current="bank";
  const stale=Symbol("stale");
  const authStatus=new Set([401,403,404]);
  const legacyBankAllowed=()=>typeof window.isAdminUser==="function"&&window.isAdminUser()===true;
  const rawSession=()=>{const v=window.Telegram?.WebApp?.initData;return typeof v==="string"&&v.length&&v.length<=65536?v:""};
  const scope=()=>({alive:true,controllers:new Set(),timers:new Set()});
  const valid=s=>s?.alive===true;
  function stop(s){if(!s)return;s.alive=false;for(const c of s.controllers)c.abort();s.controllers.clear();for(const t of s.timers)clearTimeout(t);s.timers.clear()}
  function check(s){if(!valid(s))throw stale}
  function error(status){const e=new Error("Games admin request failed");e.status=status;return e}
  async function post(s,action,fields={}){
    check(s);
    const initData=rawSession();
    if(!initData)throw error(401);
    const controller=new AbortController();s.controllers.add(controller);
    const timeout=setTimeout(()=>controller.abort(),12000);
    try{
      const response=await fetch(ADMIN_ENDPOINT,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({initData,action,...fields}),signal:controller.signal,cache:"no-store",
        credentials:"omit",referrerPolicy:"no-referrer",redirect:"error"});
      check(s);
      if(!response.ok)throw error(response.status);
      let result;
      try{result=await response.json()}catch{throw error(0)}
      check(s);
      if(result?.status!=="ok")throw error(0);
      return result;
    }finally{clearTimeout(timeout);s.controllers.delete(controller)}
  }
  async function capabilities(s){return (await post(s,"capabilities"))?.capabilities?.manageAccess===true}
  function validId(v){
    if(typeof v!=="string"||!/^[1-9][0-9]{0,15}$/.test(v))return false;
    try{return BigInt(v)<=4503599627370495n}catch{return false}
  }
  function uuid(){
    if(typeof crypto.randomUUID==="function")return crypto.randomUUID();
    const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
    const h=Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
    return h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20);
  }
  const int=v=>Number.isSafeInteger(v)&&v>=0;
  const when=v=>v===null||(typeof v==="string"&&v.length<=40&&Number.isFinite(Date.parse(v)));
  function cleanList(result,go,io){
    const c=result.counts;
    if(!c||!["grants","invites","unusedInvites","invalidRecords"].every(k=>int(c[k]))||c.unusedInvites>c.invites||
       !Array.isArray(result.grants)||result.grants.length>LIMIT||!Array.isArray(result.invites)||result.invites.length>LIMIT||
       ![result.nextGrantsOffset,result.nextInvitesOffset].every(x=>x===null||int(x))||
       (result.nextGrantsOffset!==null&&result.nextGrantsOffset<=go)||(result.nextInvitesOffset!==null&&result.nextInvitesOffset<=io)||
       !(result.unusedRevision===null||typeof result.unusedRevision==="string"&&/^[a-f0-9]{64}$/.test(result.unusedRevision)))throw error(0);
    const grants=result.grants.map(g=>{
      if(!validId(g?.userId)||!when(g.grantedAt)||typeof g.trustedInviter!=="boolean"||
         !(g.grantedByUserId===null||validId(g.grantedByUserId)))throw error(0);
      return {userId:g.userId,grantedAt:g.grantedAt,trustedInviter:g.trustedInviter};
    });
    const invites=result.invites.map(i=>{
      if(typeof i?.inviteId!=="string"||!/^[a-f0-9]{24}$/.test(i.inviteId)||!when(i.createdAt)||
         !["used","unused"].includes(i.status)||!(i.issuedByUserId===null||validId(i.issuedByUserId))||
         !(i.usedByUserId===null||validId(i.usedByUserId)))throw error(0);
      return {inviteId:i.inviteId,createdAt:i.createdAt,status:i.status};
    });
    if(new Set(grants.map(g=>g.userId)).size!==grants.length||new Set(invites.map(i=>i.inviteId)).size!==invites.length)throw error(0);
    return{grants,invites,counts:{grants:c.grants,invites:c.invites,unusedInvites:c.unusedInvites,invalidRecords:c.invalidRecords},
      unusedRevision:result.unusedRevision,nextGrantsOffset:result.nextGrantsOffset,nextInvitesOffset:result.nextInvitesOffset,
      grantsOffset:go,invitesOffset:io};
  }
  function validInvite(value){
    if(typeof value!=="string"||value.length>240)return null;
    // Exact, canonical BOI path. No link opening / sharing / navigation occurs in this module.
    const expected=/^https:\/\/t\.me\/BankofIlya_bot\/Aero\?startapp=boi_g_[A-Za-z0-9_-]{32}$/;
    return expected.test(value)?value:null;
  }
  const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
  const date=v=>v===null?"Дата неизвестна":new Intl.DateTimeFormat("ru-RU",{day:"numeric",month:"short",year:"2-digit"}).format(new Date(v)).replace(" г.","");
  function gameLive(s){return valid(s)&&gameScope===s&&allowed&&current==="games"&&!modal.classList.contains("hidden")}
  function clearMenu(){
    stop(menuScope);menuScope=null;menuBtn.hidden=true;menuBtn.classList.add("hidden");
  }
  async function checkMenu(){
    clearMenu();
    if(legacyBankAllowed()||!rawSession()||settings.classList.contains("hidden"))return;
    const s=scope();menuScope=s;
    try{
      const ok=await capabilities(s);
      if(valid(s)&&ok&&!settings.classList.contains("hidden")&&!legacyBankAllowed()){menuBtn.hidden=false;menuBtn.classList.remove("hidden")}
    }catch{}
  }
  function clearLink(s){
    if(s)s.freshLink=null;
    $("boiInviteLink").value="";$("boiCreatedInvite").hidden=true;
  }
  function clearGame(){
    const s=gameScope;gameScope=null;
    if(s){stop(s);s.snapshot=null;s.retry=null;clearLink(s)}
    $("boiGrantId").value="";$("boiGrantCount").textContent="";$("boiUnusedCount").textContent="";
    $("boiGrantList").replaceChildren();$("boiInviteList").replaceChildren();$("boiGrantPager").replaceChildren();$("boiInvitePager").replaceChildren();
    $("boiGrantPager").hidden=true;$("boiInvitePager").hidden=true;
    $("boiInviteSummary").textContent="История приглашений";$("boiInviteHistory").open=false;
    $("boiAdminNotice").textContent="";$("boiAdminNotice").hidden=true;$("boiAdminRetry").hidden=true;$("boiInvalidRecords").hidden=true;
    clearLink(null);gamesPanel.removeAttribute("aria-busy");dataPanel.hidden=true;dataPanel.classList.remove("boiga-link-only");
    if(confirmDialog.open){confirmDialog.close("cancel")}
    $("boiConfirmTitle").textContent="";$("boiConfirmText").textContent="";$("boiConfirmAction").textContent="";
  }
  function collapsePanel(){
    clearGame();stop(panelScope);panelScope=null;allowed=false;bankAllowed=false;current="bank";
    tabs.hidden=true;tabs.classList.remove("boiga-only-games");bankTab.hidden=false;gamesTab.hidden=true;
    bankTab.setAttribute("aria-selected","true");gamesTab.setAttribute("aria-selected","false");gamesPanel.hidden=true;
    bankPanel.hidden=false;modal.classList.remove("boiga-active");shell.classList.remove("boiga-expanded");$("boiAdminTitle").textContent="Админ-панель ЦБ";
  }
  function closePanel(){
    if(typeof window.hideModal==="function")window.hideModal("adminModal");else{modal.classList.add("hidden");modal.classList.remove("flex");collapsePanel()}
  }
  function showTabs(){
    modal.classList.add("boiga-active");shell.classList.add("boiga-expanded");$("boiAdminTitle").textContent="Админ-панель";
    bankTab.hidden=!bankAllowed;gamesTab.hidden=false;tabs.classList.toggle("boiga-only-games",!bankAllowed);tabs.hidden=false;
  }
  function doBank(){
    if(!bankAllowed||!legacyBankAllowed())return;
    clearGame();current="bank";bankPanel.hidden=false;gamesPanel.hidden=true;
    bankTab.setAttribute("aria-selected","true");gamesTab.setAttribute("aria-selected","false");
  }
  async function startPanel(wantsBank){
    collapsePanel();
    bankAllowed=wantsBank&&legacyBankAllowed();
    if(!bankAllowed){bankPanel.hidden=true}
    const s=scope();panelScope=s;
    if(!rawSession()){if(!bankAllowed)closePanel();return}
    try{
      const ok=await capabilities(s);
      if(!valid(s)||panelScope!==s)return;
      if(!ok){if(!bankAllowed)closePanel();return}
      // A verified Games owner does not gain access to legacy ЦБ unless its prior guard allowed it.
      allowed=true;
      if(!bankAllowed){
        bankPanel.hidden=true;
        if(typeof window.showModal==="function")window.showModal("adminModal");else{modal.classList.remove("hidden");modal.classList.add("flex")}
      }
      showTabs();
      if(bankAllowed)doBank();else await enterGames();
    }catch(e){
      if(!valid(s)||e===stale)return;
      if(!bankAllowed){
        closePanel();
        if(typeof window.showToast==="function")window.showToast(message(e.status));
      }
    }
  }
  function loseCapability(status){
    const keepBank=bankAllowed&&legacyBankAllowed();
    collapsePanel();
    if(!keepBank){closePanel()}
    if(typeof window.showToast==="function")window.showToast(message(status));
  }
  async function enterGames(){
    if(!allowed||!valid(panelScope)||modal.classList.contains("hidden"))return;
    clearGame();current="games";bankPanel.hidden=true;gamesPanel.hidden=false;
    bankTab.setAttribute("aria-selected","false");gamesTab.setAttribute("aria-selected","true");
    const s=scope();s.snapshot=null;s.freshLink=null;s.retry=null;s.busy=false;gameScope=s;
    await load(s,0,0);
  }
  function message(status){
    switch(status){
    case 400:return "Проверьте данные запроса.";
    case 401:return "Сеанс истёк. Откройте приложение заново из Telegram.";
    case 403:return "Доступ запрещён.";
    case 404:return "Админка Games временно недоступна.";
    case 409:return "Данные изменились. Проверьте обновлённый список и подтвердите действие заново.";
    case 429:return "Слишком много запросов. Повторите через минуту.";
    default:return "Сервис временно недоступен. Попробуйте ещё раз.";
    }
  }
  function notice(s,text,isError=false){
    if(!gameLive(s))return;const n=$("boiAdminNotice");n.textContent=text;n.classList.toggle("error",isError);n.hidden=!text;
  }
  function retryShow(s,text,fn,status=0){
    if(!gameLive(s))return;
    retryHide(s);const b=$("boiAdminRetry");s.retryHandler=fn;b.textContent=text;b.hidden=false;b.disabled=status===429;
    if(status===429){const t=setTimeout(()=>{s.timers.delete(t);if(gameLive(s))b.disabled=false},60000);s.retryTimer=t;s.timers.add(t)}
  }
  function retryHide(s){
    if(s?.retryTimer){clearTimeout(s.retryTimer);s.timers.delete(s.retryTimer);s.retryTimer=null}
    if(s)s.retryHandler=null;
    $("boiAdminRetry").hidden=true;$("boiAdminRetry").disabled=false;
  }
  function showLink(s){
    if(gameLive(s)&&s.freshLink){
      $("boiInviteLink").value=s.freshLink;$("boiCreatedInvite").hidden=false;
    }else{$("boiInviteLink").value="";$("boiCreatedInvite").hidden=true}
  }
  function emptyList(s){
    s.snapshot=null;$("boiGrantList").replaceChildren();$("boiInviteList").replaceChildren();
    $("boiGrantPager").replaceChildren();$("boiInvitePager").replaceChildren();$("boiGrantPager").hidden=true;$("boiInvitePager").hidden=true;
    $("boiGrantCount").textContent="";$("boiUnusedCount").textContent="";$("boiInviteSummary").textContent="История приглашений";
    dataPanel.hidden=!s.freshLink;dataPanel.classList.toggle("boiga-link-only",!!s.freshLink);showLink(s);
  }
  function setBusy(s,busy){
    s.busy=busy;
    if(!gameLive(s))return;
    gamesPanel.setAttribute("aria-busy",String(busy));
    render(s);
  }
  async function load(s,go=0,io=0,{success="",preserveLink=true}={}){
    if(!gameLive(s))return false;
    retryHide(s);
    if(!preserveLink)clearLink(s);
    emptyList(s);setBusy(s,true);notice(s,"Загрузка…");
    try{
      const result=await post(s,"list",{grantsOffset:go,invitesOffset:io,limit:LIMIT});
      if(!gameLive(s))return false;
      s.snapshot=cleanList(result,go,io);
      notice(s,success);return true;
    }catch(e){
      if(!gameLive(s)||e===stale)return false;
      if(authStatus.has(e.status)){loseCapability(e.status);return false}
      emptyList(s);
      notice(s,s.freshLink?"Ссылка создана. Не удалось обновить список.":success?success+" Не удалось обновить список.":message(e.status),true);
      retryShow(s,"Обновить список",()=>load(s,go,io,{success,preserveLink:true}),e.status);
      return false;
    }finally{if(gameLive(s))setBusy(s,false)}
  }
  function pager(s,host,offset,next,go,io,isGrants){
    host.replaceChildren();if(!offset&&next===null){host.hidden=true;return}
    const page=(label,newOffset)=>{
      const b=node("button","",label);b.type="button";b.disabled=s.busy;
      b.addEventListener("click",()=>load(s,isGrants?newOffset:go,isGrants?io:newOffset,{preserveLink:true}));return b
    };
    if(offset)host.append(page("Назад",Math.max(0,offset-LIMIT)));
    if(next!==null)host.append(page("Далее",next));host.hidden=false;
  }
  function render(s){
    if(!gameLive(s))return;
    const snap=s.snapshot;
    if(!snap){showLink(s);return}
    dataPanel.hidden=false;dataPanel.classList.remove("boiga-link-only");
    $("boiGrantCount").textContent=String(snap.counts.grants);$("boiUnusedCount").textContent=snap.counts.unusedInvites+" неиспольз.";
    $("boiInviteSummary").textContent="История приглашений · "+snap.counts.invites;
    const canClear=snap.unusedRevision!==null&&snap.counts.invalidRecords===0;
    $("boiInvalidRecords").hidden=canClear;
    $("boiClearInvites").disabled=s.busy||!canClear||snap.counts.unusedInvites===0;
    $("boiCreateInvite").disabled=s.busy;$("boiGrantId").disabled=s.busy;$("boiGrantForm").querySelector("button").disabled=s.busy;
    const list=$("boiGrantList");list.replaceChildren();
    if(!snap.grants.length)list.append(node("div","boiga-empty","Допусков пока нет"));
    for(const g of snap.grants){
      const row=node("div","boiga-row"),block=node("div","");block.append(node("div","boiga-id","ID "+g.userId),node("span","boiga-meta","Допущен "+date(g.grantedAt)));
      const perm=node("button","boiga-perm");perm.type="button";perm.disabled=s.busy;
      perm.setAttribute("role","switch");perm.setAttribute("aria-checked",String(g.trustedInviter));perm.setAttribute("aria-label","Разрешить приглашать ID "+g.userId);
      perm.append(node("span","","Приглашать"),node("span","boiga-switch"));
      perm.addEventListener("click",async()=>{
        if(s.busy||!gameLive(s))return;
        if(g.trustedInviter){
          if(!await confirm(s,"Запретить приглашать?","ID "+g.userId+" потеряет право приглашать. Его неиспользованные ссылки будут аннулированы; уже выданные допуски сохранятся.","Запретить"))return;
        }
        if(gameLive(s))await mutate(s,g.trustedInviter?"untrust":"trust",{targetId:g.userId,...(g.trustedInviter?{confirm:true}:{})},g.trustedInviter?"Приглашения запрещены":"Право приглашать выдано");
      });
      const more=node("button","boiga-menu","⋯");more.type="button";more.setAttribute("aria-label","Действия ID "+g.userId);more.disabled=s.busy;
      more.addEventListener("click",async()=>{
        if(s.busy||!gameLive(s))return;
        if(await confirm(s,"Отозвать допуск?","ID "+g.userId+" потеряет доступ и право приглашать. Его неиспользованные ссылки будут аннулированы.","Отозвать")){
          await mutate(s,"revoke",{targetId:g.userId,confirm:true},"Допуск отозван");
        }
      });
      row.append(block,perm,more);list.append(row);
    }
    pager(s,$("boiGrantPager"),snap.grantsOffset,snap.nextGrantsOffset,snap.grantsOffset,snap.invitesOffset,true);
    const history=$("boiInviteList");history.replaceChildren();
    if(!snap.invites.length)history.append(node("div","boiga-empty","Приглашений пока нет"));
    for(const inv of snap.invites){
      const row=node("div","boiga-inv-row"),block=node("div","");
      block.append(node("div","boiga-id","Ссылка · "+inv.inviteId.slice(-6).toUpperCase()),node("div","boiga-meta",date(inv.createdAt)));
      row.append(block,node("span","boiga-status "+inv.status,inv.status==="used"?"Использовано":"Не использовано"));history.append(row);
    }
    pager(s,$("boiInvitePager"),snap.invitesOffset,snap.nextInvitesOffset,snap.grantsOffset,snap.invitesOffset,false);
    showLink(s);
  }
  function confirm(s,title,text,button){
    if(!gameLive(s)||confirmDialog.open)return Promise.resolve(false);
    $("boiConfirmTitle").textContent=title;$("boiConfirmText").textContent=text;$("boiConfirmAction").textContent=button;
    confirmDialog.returnValue="cancel";
    return new Promise(resolve=>{
      confirmDialog.addEventListener("close",()=>{const ok=confirmDialog.returnValue==="yes"&&gameLive(s);$("boiConfirmTitle").textContent="";$("boiConfirmText").textContent="";$("boiConfirmAction").textContent="";resolve(ok)},{once:true});
      if(typeof confirmDialog.showModal==="function")confirmDialog.showModal();else resolve(false);
    });
  }
  async function mutate(s,action,fields,success,existing=null){
    if(!gameLive(s)||s.busy||(!existing&&!s.snapshot))return;
    retryHide(s);
    // Loss of an HTTP response must not generate a second logical request. Explicit retry reuses this payload.
    const pending=existing||{action,fields:Object.freeze({...fields,requestId:uuid()}),success};s.retry=pending;
    if(action==="create_invite"||action==="revoke"||action==="untrust"||action==="clear_invites")clearLink(s);
    setBusy(s,true);notice(s,"Выполняется запрос…");
    let knownSuccess=false;
    try{
      const result=await post(s,pending.action,pending.fields);
      if(!gameLive(s))return;
      knownSuccess=true;s.retry=null;
      if(action==="create_invite"){
        const link=validInvite(result.inviteUrl);
        if(!link){await load(s,0,0,{success:"Ссылка не отображена: неверный формат ответа."});return}
        s.freshLink=link;showLink(s);
      }
      if(action==="grant")$("boiGrantId").value="";
      await load(s,0,0,{success:pending.success});
    }catch(e){
      if(!gameLive(s)||e===stale)return;
      if(authStatus.has(e.status)){loseCapability(e.status);return}
      if(e.status===409){
        s.retry=null;
        await load(s,0,0,{success:message(409)});
        return;
      }
      if(e.status===400){s.retry=null;notice(s,message(400),true);return}
      if(knownSuccess){s.retry=null;await load(s,0,0,{success:pending.success});return}
      // Same exact payload + requestId, no auto retry. Hide stale list while outcome is unknown.
      emptyList(s);
      notice(s,"Результат не подтверждён. "+message(e.status),true);
      retryShow(s,"Повторить тот же запрос",()=>mutate(s,pending.action,{},pending.success,pending),e.status);
    }finally{if(gameLive(s))setBusy(s,false)}
  }
  $("boiGrantForm").addEventListener("submit",e=>{
    e.preventDefault();const s=gameScope;if(!gameLive(s)||s.busy)return;
    const id=$("boiGrantId").value.trim();
    if(!validId(id)){notice(s,"Укажите корректный числовой Telegram ID.",true);$("boiGrantId").focus();return}
    if(s.snapshot?.grants.some(x=>x.userId===id)){notice(s,"Этот ID уже допущен.",true);return}
    mutate(s,"grant",{targetId:id},"Допуск выдан");
  });
  $("boiCreateInvite").addEventListener("click",()=>{const s=gameScope;if(gameLive(s))mutate(s,"create_invite",{},"Ссылка создана")});
  $("boiClearInvites").addEventListener("click",async()=>{
    const s=gameScope;if(!gameLive(s)||s.busy||!s.snapshot)return;
    // Count + exact revision are captured atomically BEFORE displaying the confirmation.
    const {counts,unusedRevision}=s.snapshot;
    const expectedUnused=counts.unusedInvites,expectedUnusedRevision=unusedRevision;
    if(!expectedUnused||counts.invalidRecords>0||expectedUnusedRevision===null)return;
    if(await confirm(s,"Аннулировать ссылки?","Будут аннулированы все неиспользованные ссылки ("+expectedUnused+"). Уже выданные допуски сохранятся.","Аннулировать")){
      await mutate(s,"clear_invites",{confirm:true,expectedUnused,expectedUnusedRevision},"Неиспользованные ссылки аннулированы");
    }
  });
  $("boiCopyInvite").addEventListener("click",async()=>{
    const s=gameScope;if(!gameLive(s)||!validInvite(s.freshLink))return;
    try{await navigator.clipboard.writeText(s.freshLink);notice(s,"Ссылка скопирована")}
    catch{if(gameLive(s)){$("boiInviteLink").focus();$("boiInviteLink").select();notice(s,"Ссылка выделена. Скопируйте её вручную.")}}
  });
  $("boiAdminRetry").addEventListener("click",()=>{const s=gameScope;if(!gameLive(s)||s.busy)return;const fn=s.retryHandler;if(fn)fn()});
  bankTab.addEventListener("click",doBank);gamesTab.addEventListener("click",()=>{if(current!=="games")enterGames()});
  window.addEventListener("boi:settings-change",e=>{if(e.detail?.open)checkMenu();else clearMenu()});
  new MutationObserver(()=>{if(settings.classList.contains("hidden"))clearMenu()}).observe(settings,{attributes:true,attributeFilter:["class"]});
  window.addEventListener("boi:bank-admin-open",()=>startPanel(true));
  window.addEventListener("boi:games-admin-open",()=>startPanel(false));
  window.addEventListener("boi:admin-close",collapsePanel);
  function deactivate(){
    clearMenu();
    const wasGames=current==="games"||(!bankAllowed&&valid(panelScope));
    collapsePanel();
    if(wasGames&&!modal.classList.contains("hidden"))closePanel();
  }
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")deactivate()});
  window.addEventListener("boi:tabchange",()=>{if(valid(panelScope)||valid(menuScope))deactivate()});
  window.addEventListener("pagehide",deactivate);
  window.addEventListener("pageshow",e=>{if(e.persisted)deactivate()});
  try{window.Telegram?.WebApp?.onEvent?.("deactivated",deactivate)}catch{}
})();
