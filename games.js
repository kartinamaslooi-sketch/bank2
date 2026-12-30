/* BOI Games access UI. Server makes every access decision. No protected payload in source. */
(() => {
  "use strict";
  // Set to the confirmed HTTPS endpoint only after the backend is deployed and verified.
  const ACCESS_ENDPOINT = "https://telegram-v-obrabotke-production.up.railway.app/api/games/access";
  const $ = id => document.getElementById(id);
  const wrap=$("boiAppSwitch"),brand=$("boiBrandButton"),menu=$("boiAppMenu"),card=$("boiGamesCard"),
        title=$("boiGamesTitle"),caption=$("boiGamesCaption"),cover=$("boiGamesCover"),
        lock=$("boiGamesLock"),spinner=$("boiGamesSpinner"),button=$("boiGamesCheck");
  if(!wrap||!brand||!menu||!card||!button)return;
  const choices=[...menu.querySelectorAll("[data-boi-app]")];
  const bankTabs=new Set(["wallet","debts","wishes","merch","meters"]);
  let current=document.querySelector(".tab-panel.active")?.id?.slice(4)||"wallet";
  let lastBankTab=bankTabs.has(current)?current:"wallet";
  let project=null,activeRequest=null,requestVersion=0;

  function openMenu(open){
    menu.hidden=!open;brand.setAttribute("aria-expanded",String(open));
    if(open){
      const settings=$("settingsMenu"); if(settings&&!settings.classList.contains("hidden")){
        settings.classList.add("hidden"); $("settingsBtn")?.setAttribute("aria-expanded","false");
      }
    }
  }
  function cancel(){
    requestVersion++;
    if(activeRequest){activeRequest.abort();activeRequest=null}
    project=null;
  }
  function render(state,notice){
    card.dataset.state=state;card.setAttribute("aria-busy",String(state==="loading"));
    const granted=state==="granted"&&project;
    if(granted){
      title.textContent=project.title;lock.hidden=true;spinner.hidden=true;
      cover.src=project.coverDataUrl;cover.alt="Обложка игры";cover.hidden=false;
      caption.textContent=project.subtitle||project.description;
      button.textContent="Открыть на ПК";button.disabled=false;
      return;
    }
    project=null;cover.hidden=true;cover.removeAttribute("src");cover.alt="";
    title.textContent="PROJECT 01";lock.hidden=state==="loading";spinner.hidden=state!=="loading";
    caption.textContent=notice||({idle:"Только по приглашению",locked:"Допуск отсутствует",
      loading:"Проверяем допуск…",error:"Не удалось проверить допуск"}[state]||"Только по приглашению");
    button.textContent=state==="loading"?"Проверка…":"Проверить допуск";
    button.disabled=state==="loading";
  }
  function onTabChanged(name){
    if(name!==current){cancel();render("idle")}
    current=name;
    if(bankTabs.has(name))lastBankTab=name;
    const inGames=name==="games";
    document.body.classList.toggle("boi-games-active",inGames);
    $("boiBrandCurrent").textContent=inGames?"games":"aero wallet";
    choices.forEach(c=>{const selected=c.dataset.boiApp===(inGames?"games":"wallet");c.setAttribute("aria-current",String(selected))});
    openMenu(false);
  }
  function endpoint(){
    const u=new URL(ACCESS_ENDPOINT);
    if(u.protocol!=="https:"||!u.hostname||u.username||u.password||u.pathname!=="/api/games/access"||u.search||u.hash)throw Error("Games endpoint unavailable");
    return u.href;
  }
  function validateProject(p){
    if(!p||typeof p!=="object")throw Error("Invalid project");
    for(const [k,max] of [["title",100],["subtitle",240],["description",1600]]){
      if(typeof p[k]!=="string"||p[k].length>max||(k==="title"&&!p[k].trim()))throw Error("Invalid text");
    }
    if(typeof p.coverDataUrl!=="string"||p.coverDataUrl.length>8000000||
       !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(p.coverDataUrl))throw Error("Invalid cover");
    if(typeof p.launchUrl!=="string"||p.launchUrl.length>2000)throw Error("Invalid launch URL");
    const u=new URL(p.launchUrl);
    if(u.protocol!=="https:"||!u.hostname||u.username||u.password)throw Error("Invalid launch URL");
    return {title:p.title,subtitle:p.subtitle,description:p.description,coverDataUrl:p.coverDataUrl,launchUrl:u.href};
  }
  // Presentation only, after server refusal. Never log launch data or identifiers.
  function rejectedSessionCaption(initData){
    const generic="Сеанс Telegram не подтверждён";
    if(/%(?![0-9a-f]{2})/i.test(initData)||/(?:^|&)[^=&]*(?:&|$)/.test(initData))return generic;
    const params=new URLSearchParams(initData);
    const names=[...params.keys()];
    if(new Set(names).size!==names.length)return generic;
    const hasSignature=Boolean(params.get("signature")?.trim());
    if(!hasSignature)return "Telegram не передал подпись запуска";
    const authDate=params.get("auth_date");
    if(!/^\d{1,12}$/.test(authDate??"")||Number(authDate)<=0)return "Данные сеанса Telegram неполные";
    if(Date.now()/1000-Number(authDate)>600)return "Сеанс истёк: откройте заново";
    return generic;
  }
  async function checkAccess(){
    if(current!=="games"||card.dataset.state==="loading")return;
    const webApp=window.Telegram?.WebApp;
    if(!webApp){render("error","Telegram API не загрузился");return}
    const initData=webApp.initData||"";
    if(typeof initData!=="string"||!initData){render("error","Откройте мини-приложение в Telegram");return}
    let url;
    try{url=endpoint()}catch{render("error","Сервис временно недоступен");return}
    cancel();
    const run=requestVersion,controller=new AbortController();activeRequest=controller;
    render("loading");
    const timeout=setTimeout(()=>controller.abort(),10000);
    try{
      const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({initData}),signal:controller.signal,cache:"no-store",credentials:"omit",
        referrerPolicy:"no-referrer",redirect:"error"});
      const data=await response.json();
      if(run!==requestVersion||current!=="games")return;
      if(response.status===401&&data?.code==="telegram_auth_required"){
        render("error",rejectedSessionCaption(initData));return;
      }
      if(!response.ok||data?.status==="error"){render("error","Сервис временно недоступен");return}
      if(response.status===200&&data?.status==="locked"){render("locked");return}
      if(response.status!==200||data?.status!=="granted")throw Error("Unexpected access result");
      const next=validateProject(data.project);
      const img=new Image();img.src=next.coverDataUrl;await img.decode();
      if(run!==requestVersion||current!=="games")return;
      project=next;render("granted");
    }catch{
      if(run===requestVersion&&current==="games")render("error","Не удалось проверить допуск");
    }finally{
      clearTimeout(timeout);
      if(activeRequest===controller)activeRequest=null;
    }
  }

  brand.addEventListener("click",()=>openMenu(menu.hidden));
  choices.forEach(choice=>choice.addEventListener("click",()=>{
    if(typeof window.switchTab!=="function")return;
    const name=choice.dataset.boiApp==="games"?"games":lastBankTab;
    window.switchTab(name);brand.focus({preventScroll:true});
  }));
  document.addEventListener("pointerdown",e=>{if(!menu.hidden&&!wrap.contains(e.target))openMenu(false)});
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!menu.hidden){openMenu(false);brand.focus()}});
  window.addEventListener("boi:tabchange",e=>{if(typeof e.detail?.name==="string")onTabChanged(e.detail.name)});
  let inviteHintHandled=false;
  window.addEventListener("boi:games-invite-hint",()=>{
    if(inviteHintHandled||typeof window.switchTab!=="function")return;
    inviteHintHandled=true;
    if(current!=="games")window.switchTab("games");
    // Never use a client-supplied code as authority or send it separately.
    if(card.dataset.state==="idle")void checkAccess();
  });
  button.addEventListener("click",()=>{
    if(card.dataset.state==="granted"&&project){
      const url=project.launchUrl;
      // Only a deliberate user click can launch the server-provided HTTPS URL.
      if(window.Telegram?.WebApp?.openTelegramLink&&new URL(url).hostname==="t.me")window.Telegram.WebApp.openTelegramLink(url);
      else if(window.Telegram?.WebApp?.openLink)window.Telegram.WebApp.openLink(url);
      else window.open(url,"_blank","noopener,noreferrer");
    }else checkAccess();
  });
  function clearGamesOnDeactivate(){if(current==="games"){cancel();render("idle")}}
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")clearGamesOnDeactivate()});
  try{window.Telegram?.WebApp?.onEvent?.("deactivated",clearGamesOnDeactivate)}catch{}
  window.addEventListener("pagehide",clearGamesOnDeactivate);
  window.addEventListener("pageshow",e=>{if(e.persisted)clearGamesOnDeactivate()});
  onTabChanged(current);
})();

(() => {
  const cards = document.querySelector('#games-cards');
  if (!cards) return;
  const tabs = [...document.querySelectorAll('.games-tabs button')];
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  function syncTabs() {
    const current = cards.scrollLeft >= cards.clientWidth / 2 ? 1 : 0;
    tabs.forEach((tab, index) => tab.setAttribute('aria-pressed', String(index === current)));
  }
  tabs.forEach((tab, index) => tab.addEventListener('click', () => {
    cards.scrollTo({left: index * cards.clientWidth, behavior: motion.matches ? 'instant' : 'smooth'});
  }));
  window.addEventListener('boi:games-show-2345', () => {
    cards.scrollTo({left: cards.clientWidth, behavior: 'instant'});
    syncTabs();
  });
  cards.addEventListener('scroll', syncTabs, {passive: true});
  window.addEventListener('resize', syncTabs);
})();
