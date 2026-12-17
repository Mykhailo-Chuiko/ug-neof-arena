const API="/api";
let supportNotificationPoller=null,supportConversationPoller=null,currentSupportTicketId=null,currentSupportTicket=null;let currentUser=null, players=[], tournaments=[], selectedMatch=null, currentBattle=null, battleResources=[], presenceTimer=null, playersCurrentPage=1;let resourcesCurrentPage=1;let miniGameProfile=null,guessRound=null,guessHistory=[],guessWalletBalance=0,slotsFreeSpins=0,slotsAudioContext=null,slotsMusicNodes=null,slotsSettings={music:true,sfx:true,musicVolume:65,sfxVolume:65};
const $=id=>document.getElementById(id);
const roles={owner:"Власник",deputy:"Заступник",player:"Гравець"};
const isAdmin=()=>["owner","deputy"].includes(currentUser?.role);
function ugDialog({title="Підтвердження",message="",placeholder="",confirmText="Підтвердити",cancelText="Скасувати",danger=false,input=false}={}){return new Promise(resolve=>{const modal=$("ugDialog"),field=$("ugDialogInput");$("ugDialogTitle").textContent=title;$("ugDialogMessage").textContent=message;$("ugDialogConfirm").textContent=confirmText;$("ugDialogCancel").textContent=cancelText;$("ugDialogConfirm").classList.toggle("danger",danger);field.classList.toggle("hidden",!input);field.placeholder=placeholder;field.value="";revealUI(modal);const finish=result=>{concealUI(modal);$("ugDialogConfirm").onclick=null;$("ugDialogCancel").onclick=null;modal.onclick=null;resolve(result);};$("ugDialogConfirm").onclick=()=>finish(input?field.value:true);$("ugDialogCancel").onclick=()=>finish(null);modal.onclick=e=>{if(e.target===modal)finish(null);};if(input)field.focus();else $("ugDialogConfirm").focus();});}

function revealUI(target){
 const el=typeof target==="string"?$(target):target;if(!el)return;
 clearTimeout(el._ugCloseTimer);el.classList.remove("is-closing");el.classList.remove("hidden");el.classList.add("is-opening");
 requestAnimationFrame(()=>requestAnimationFrame(()=>el.classList.remove("is-opening")));
}
function concealUI(target){
 const el=typeof target==="string"?$(target):target;if(!el||el.classList.contains("hidden")||el.classList.contains("is-closing"))return;
 el.classList.remove("is-opening");el.classList.add("is-closing");
 const finish=()=>{el.classList.remove("is-closing");el.classList.add("hidden");};
 el.addEventListener("animationend",function done(e){if(e.target!==el)return;el.removeEventListener("animationend",done);finish();},{once:false});
 clearTimeout(el._ugCloseTimer);el._ugCloseTimer=setTimeout(finish,el.id==="guessGamePanel"?320:240);
}
function toggleAnimatedUI(target){
 const el=typeof target==="string"?$(target):target;if(!el)return;
 if(el.classList.contains("hidden"))revealUI(el);else concealUI(el);
}

function toast(m){const n=$("toast"),dock=$("fortuneWheelDock");if(!n)return;n.textContent=m;n.classList.add("show");if(dock){const lift=Math.ceil(n.getBoundingClientRect().height)+18;dock.style.setProperty("--toast-lift",lift+"px");dock.classList.add("toast-raised");}clearTimeout(toast.t);toast.t=setTimeout(()=>{n.classList.remove("show");dock?.classList.remove("toast-raised");},3000);}
async function api(path,opts={}){const r=await fetch(API+path,{credentials:"include",cache:"no-store",...opts,headers:{...(opts.headers||{})}});const d=await r.json().catch(()=>({}));if(!r.ok){const error=Error(d.error||"Помилка запиту");error.status=r.status;throw error;}return d;}
const post=(p,b)=>api(p,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b)});
function showForgotPassword(){$("loginForm").classList.add("hidden");$("registerForm").classList.add("hidden");$("forgotPassword").classList.remove("hidden");$("authMessage").textContent="";$("resetMessage").textContent="";}
function showLoginFromReset(){$("forgotPassword").classList.add("hidden");showLogin();}
function showRegister(){$("loginForm").classList.add("hidden");$("registerForm").classList.remove("hidden");$("authMessage").textContent="";}
function showLogin(){$("registerForm").classList.add("hidden");$("loginForm").classList.remove("hidden");$("authMessage").textContent="";}
function showAuth(){if(supportNotificationPoller){clearInterval(supportNotificationPoller);supportNotificationPoller=null;}$("fortuneWheelDock")?.classList.add("hidden");$("fortuneWheelModal")?.classList.add("hidden");if(presenceTimer){clearInterval(presenceTimer);presenceTimer=null;}currentUser=null;$("app").classList.add("hidden");$("authScreen").classList.remove("hidden");showLogin();}
function renderAvatar(data){const letter=(currentUser?.nickname||"U")[0].toUpperCase();["avatar","profileAvatar"].forEach(id=>{const el=$(id);if(!el)return;el.textContent="";el.style.backgroundImage=data?"url("+JSON.stringify(data)+")":"";el.classList.toggle("has-image",!!data);if(!data)el.textContent=letter;});}
function startPresenceHeartbeat(){
 const ping=()=>{api("/presence",{method:"POST"}).then(d=>{const count=$("sideOnlineCount");if(count)count.textContent=String(Number(d.online_count||0));}).catch(()=>{});if($("page-players")?.classList.contains("active")&&isAdmin())loadPlayers();};
 const stop=()=>{if(presenceTimer){clearInterval(presenceTimer);presenceTimer=null;}};
 const resume=()=>{if(document.hidden){stop();return;}ping();if(!presenceTimer)presenceTimer=setInterval(ping,60000);};
 if(!document.documentElement.dataset.presenceVisibilityBound){
  document.documentElement.dataset.presenceVisibilityBound="1";
  document.addEventListener("visibilitychange",()=>{if(currentUser)resume();},{passive:true});
 }
 resume();
}
function applySnowAmount(amount){const n=Math.max(0,Math.min(180,Math.round(Number(amount)||0))),slider=$("snowAmount"),value=$("snowAmountValue");if(slider)slider.value=String(n);if(value)value.textContent=String(n);if(window.ugSetSnowAmount)window.ugSetSnowAmount(n);if(window.ugSaveSnowAmount)window.ugSaveSnowAmount();}
async function saveSnowPreference(amount){try{await api("/me/preferences",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({snow_amount:amount})});if(window.ugSaveSnowAmount)window.ugSaveSnowAmount();}catch(e){toast("Не вдалося зберегти налаштування снігу: "+e.message);}}
function initSnowControl(serverAmount=null){const slider=$("snowAmount"),value=$("snowAmountValue");if(!slider)return;const initial=serverAmount!==null&&serverAmount!==undefined?serverAmount:(window.ugGetSnowAmount?window.ugGetSnowAmount():Number(slider.value));applySnowAmount(initial);if(slider.dataset.bound)return;slider.dataset.bound="1";slider.addEventListener("input",()=>{const n=Number(slider.value);if(value)value.textContent=String(n);if(window.ugSetSnowAmount)window.ugSetSnowAmount(n);});slider.addEventListener("change",()=>saveSnowPreference(Number(slider.value)));}
function showApp(u){if(Date.now()<1797642000000&&u?.role!=="owner"){$("app").classList.add("hidden");$("authScreen").classList.add("hidden");$("launchGate").hidden=false;currentUser=null;return;}if(Date.now()<1797642000000&&u?.role==="owner")$("launchGate").hidden=true;$("fortuneWheelDock")?.classList.remove("hidden");renderFortuneWheel();currentUser=u;startSupportNotificationPolling();loadFortuneWheelStatus();initSnowControl(u.snow_amount);startPresenceHeartbeat();$("authScreen").classList.add("hidden");$("app").classList.remove("hidden");$("roleLabel").textContent=roles[u.role]||"Гравець";renderAvatar(u.avatar_data||null);$("adminNav").classList.toggle("hidden",!isAdmin());$("playersNavButton").classList.toggle("hidden",!isAdmin());$("createTournamentBtn").classList.toggle("hidden",!isAdmin());$("ownerWalletAdmin").classList.toggle("hidden",!isAdmin());$("ownerPasswordResetAdmin").classList.toggle("hidden",u.role!=="owner");$("profileNick").textContent=u.nickname;$("profileEmail").textContent=u.email;$("editEmail").value=u.email||"";$("editTelegram").value=u.telegram||"";$("profileId").textContent=u.game_id;$("profileTelegram").textContent=u.telegram||"Не вказано";$("profileRole").textContent=roles[u.role]||"Гравець";renderProfileStats(u.stats||{});loadStats();loadWallet();applyPremiumAppearance(u);loadPremiumPage();goByName("home");window.setTimeout(checkWinnerAnnouncement,450);if(u.avatar_data===undefined||u.snow_amount===undefined)api("/me").then(d=>{if(currentUser&&String(currentUser.id)===String(d.user.id)){currentUser=d.user;renderAvatar(d.user.avatar_data||null);if(d.user.snow_amount===null||d.user.snow_amount===undefined)saveSnowPreference(Number($("snowAmount")?.value??(window.ugGetSnowAmount?window.ugGetSnowAmount():92)));else applySnowAmount(d.user.snow_amount);}}).catch(()=>{});}

let premiumChatPoller=null,premiumChatOpened=false,premiumLastSpinAt=null,premiumExpiryTimer=null;
let premiumCustomizationDraft={nickname_font:"inter",nickname_emoji:"",theme:"dark"};
const premiumFontClass=font=>({inter:"premium-font-inter",serif:"premium-font-serif",mono:"premium-font-mono",rounded:"premium-font-rounded"})[font]||"premium-font-inter";
function applyPremiumAppearance(user=currentUser){
 const active=!!user?.premium?.active,settings=user?.premium_customization||{};
 clearTimeout(premiumExpiryTimer);
 if(active&&user?.premium?.expires_at){const expires=new Date(String(user.premium.expires_at).replace(" ","T")+"Z").getTime();const delay=expires-Date.now();if(delay>0)premiumExpiryTimer=setTimeout(()=>{if(Date.now()<expires){applyPremiumAppearance(currentUser);return;}if(currentUser){currentUser.premium.active=false;currentUser.premium_customization={...(currentUser.premium_customization||{}),theme:"dark"};}document.documentElement.dataset.theme="dark";applyPremiumAppearance(currentUser);loadPremiumPage();},Math.min(delay+250,2147483647));}
 document.documentElement.dataset.theme=active&&settings.theme==="light"?"light":"dark";
 const nick=$("profileNick");
 if(nick){nick.className=active?premiumFontClass(settings.nickname_font):"";nick.textContent=(active&&settings.nickname_emoji?settings.nickname_emoji+" ":"")+(user?.nickname||"Гравець");}
}
function syncPremiumCustomizationChoices(){
 document.querySelectorAll("[data-premium-font]").forEach(button=>button.classList.toggle("selected",button.dataset.premiumFont===premiumCustomizationDraft.nickname_font));
 document.querySelectorAll("[data-premium-emoji]").forEach(button=>button.classList.toggle("selected",button.dataset.premiumEmoji===premiumCustomizationDraft.nickname_emoji));
 document.querySelectorAll("[data-premium-theme]").forEach(button=>button.classList.toggle("selected",button.dataset.premiumTheme===premiumCustomizationDraft.theme));
 const preview=$("premiumNicknamePreview");if(preview){preview.className=premiumFontClass(premiumCustomizationDraft.nickname_font);preview.textContent=(premiumCustomizationDraft.nickname_emoji?premiumCustomizationDraft.nickname_emoji+" ":"")+(currentUser?.nickname||"Гравець");}
}
function selectPremiumOption(key,value){
 if(!["nickname_font","nickname_emoji","theme"].includes(key))return;
 premiumCustomizationDraft[key]=value;syncPremiumCustomizationChoices();
}
function premiumDate(value){if(!value)return"—";const d=new Date(String(value).replace(" ","T")+"Z");return Number.isNaN(d.getTime())?"—":d.toLocaleString("uk-UA",{dateStyle:"medium",timeStyle:"short"});}
let premiumRoulettePrizes=[],premiumRouletteRotation=0,premiumRouletteBusy=false;
function updatePremiumSpinState(data){
 premiumLastSpinAt=data?.last_spin_at||null;
 const btn=$("premiumSpinBtn"),note=$("premiumSpinCooldown");if(!btn||!note)return;
 const active=!!data?.active,admin=!!data?.is_admin,can=!!data?.can_spin;
 btn.disabled=!can;
 note.textContent=admin?"ADMIN MODE · Необмежена кількість прокрутів.":!active?"Потрібен активний преміум-статус.":can?"Твоя щоденна нагорода вже чекає!":"Наступний прокрут буде доступний через 24 години.";
 const badge=$("premiumRouletteAdminBadge");if(badge)badge.classList.toggle("hidden",!admin);
 const go=$("premiumRouletteGoBtn");if(go)go.textContent=admin?"ADMIN SPIN · БЕЗ ЛІМІТУ":"КРУТИТИ РУЛЕТКУ ✦";
}
function renderPremiumRouletteWheel(prizes){
 const wheel=$("premiumRouletteWheel"),symbols=$("premiumRouletteSymbols"),legend=$("premiumRouletteLegend");if(!wheel||!symbols||!legend||!Array.isArray(prizes))return;
 premiumRoulettePrizes=prizes;
 const colors=["#f4c96b","#8e68d8","#e9a7cb","#5c9fe1","#54c7b4","#c18a4c"];
 const sectorSize=prizes.length?360/prizes.length:0;const stops=[],nodes=[],items=[];
 prizes.forEach((p,i)=>{
  const start=i*sectorSize,end=(i+1)*sectorSize,mid=start+sectorSize/2,weight=Math.max(1,Number(p.weight)||1);
  stops.push(colors[i%colors.length]+" "+start+"deg "+end+"deg");
  nodes.push('<span class="premium-wheel-symbol" style="--sector-mid:'+mid+'deg">'+esc(p.icon||"✦")+'</span>');
  items.push('<div class="premium-roulette-legend-item"><i style="--legend-color:'+colors[i%colors.length]+'"></i><span>'+esc(p.label)+'</span></div>');
 });
 wheel.style.background="conic-gradient(from 0deg,"+stops.join(",")+")";
 symbols.innerHTML=nodes.join("");legend.innerHTML=items.join("");
}
function closePremiumRoulette(){
 const modal=$("premiumRouletteModal");if(modal&&!premiumRouletteBusy)modal.classList.add("hidden");
}
async function spinPremiumRoulette(){
 const modal=$("premiumRouletteModal");if(!modal)return;
 const data=await loadPremiumPage();if(!data||(!data.active&&!data.is_admin)){toast("Преміум-рулетка доступна з активним преміум-статусом або для адміністрації.");return;}
 renderPremiumRouletteWheel(data.roulette||[]);
 const status=$("premiumRouletteStatus"),win=$("premiumRouletteWin"),go=$("premiumRouletteGoBtn");
 if(status)status.textContent=data.is_admin?"Адміністративний режим · необмежені прокрути.":data.can_spin?"Твоя щоденна нагорода вже чекає.":"Щоденний прокрут уже використано. Наступна спроба буде доступна через 24 години.";
 if(win){win.classList.add("hidden");win.innerHTML="";}
 if(go){go.disabled=!data.can_spin;go.classList.remove("is-done");go.textContent=data.is_admin?"ADMIN SPIN · БЕЗ ЛІМІТУ":data.can_spin?"КРУТИТИ РУЛЕТКУ ✦":"ПОВЕРТАЙСЯ ЧЕРЕЗ 24 ГОД";}
 modal.classList.remove("hidden");
}
async function executePremiumRouletteSpin(){
 const wheel=$("premiumRouletteWheel"),go=$("premiumRouletteGoBtn"),status=$("premiumRouletteStatus"),win=$("premiumRouletteWin");
 if(!wheel||!go||premiumRouletteBusy)return;
 premiumRouletteBusy=true;go.disabled=true;go.classList.remove("is-done");
 if(status)status.textContent="Колесо набирає швидкість…";
 if(win){win.classList.add("hidden");win.innerHTML="";}
 try{
  const d=await post("/premium/roulette",{});
  const prize=d.prize,index=premiumRoulettePrizes.findIndex(p=>p.id===prize.id);
  if(index<0)throw Error("Не вдалося визначити сектор виграшу.");
  const center=(index+.5)*360/premiumRoulettePrizes.length;
  const current=((premiumRouletteRotation%360)+360)%360,target=(360-center%360+360)%360,delta=(target-current+360)%360;
  const start=premiumRouletteRotation;premiumRouletteRotation=start+360*8+delta;
  wheel.getAnimations().forEach(a=>a.cancel());wheel.style.transform="rotate("+start+"deg)";void wheel.offsetWidth;
  const animation=wheel.animate([{transform:"rotate("+start+"deg)"},{transform:"rotate("+premiumRouletteRotation+"deg)"}],{duration:6500,easing:"cubic-bezier(.10,.72,.12,1)",fill:"forwards"});
  await animation.finished;wheel.style.transform="rotate("+premiumRouletteRotation+"deg)";wheel.getAnimations().forEach(a=>a.cancel());
  if(status)status.textContent="✨ РУЛЕТКА ОБРАЛА ПЕРЕМОЖЦЯ ✨";
  if(win){win.innerHTML='<span class="premium-roulette-win-icon">'+esc(prize.icon||"✦")+'</span><b>'+esc(prize.label)+'</b><small>НАГОРОДУ ЗАРАХОВАНО</small>';win.classList.remove("hidden");win.classList.remove("is-revealed");void win.offsetWidth;win.classList.add("is-revealed");}
  go.textContent="ЩЕ ОДИН ПРОКРУТ ✦";go.classList.add("is-done");go.disabled=false;
  const inline=$("premiumSpinResult");if(inline){inline.innerHTML='<strong>'+esc(prize.icon||"🎁")+'</strong><b>'+esc(prize.label)+'</b><span>Нагороду успішно отримано!</span>';inline.classList.remove("hidden");}
  toast("Преміум-рулетка: "+prize.label);await loadPremiumPage();await loadWallet();
 }catch(e){if(status)status.textContent=e.message;toast(e.message);await loadPremiumPage();go.disabled=false;}
 finally{premiumRouletteBusy=false;}
}
async function loadPremiumPage(){
 try{
  const d=await api("/premium");
  const title=$("premiumStatusTitle"),badge=$("premiumStatusBadge"),expiry=$("premiumExpiry"),desc=$("premiumStatusDescription"),buy=$("premiumPurchaseBtn");
  if(title)title.textContent=d.active?"Premium активний":"Premium не активний";
  if(badge){badge.textContent=d.active?"ACTIVE":"INACTIVE";badge.classList.toggle("active",!!d.active);badge.classList.toggle("inactive",!d.active);}
  if(expiry)expiry.textContent=d.active?premiumDate(d.expires_at):"—";
  if(desc)desc.textContent=d.active?"Усі чотири преміум-можливості відкриті. Повторна покупка додасть ще 30 днів до чинного терміну.":"Придбай преміум за 250 UG COIN на 30 днів. Якщо статус ще активний, термін буде продовжено.";
  if(buy){buy.disabled=Number(d.balance)<250;buy.innerHTML=Number(d.balance)<250?"Недостатньо UG COIN":"Придбати преміум <span>→</span>";}
  updatePremiumSpinState(d);
  premiumCustomizationDraft={nickname_font:d.customization?.nickname_font||"inter",nickname_emoji:d.customization?.nickname_emoji||"",theme:d.customization?.theme||"dark"};
  syncPremiumCustomizationChoices();
  const settingsBtn=$("premiumSaveSettingsBtn");if(settingsBtn)settingsBtn.disabled=!d.active;
  const chatForm=$("premiumChatForm"),chatNotice=$("premiumChatNotice");
  if(chatForm)chatForm.classList.toggle("premium-chat-disabled",!d.active);
  if(chatNotice)chatNotice.textContent=d.active?"Тільки активні преміум-користувачі можуть читати й надсилати повідомлення.":"Потрібен активний преміум-статус.";
  if(currentUser){currentUser.premium={active:!!d.active,expires_at:d.expires_at,price:d.price,days:d.days};currentUser.premium_customization=d.customization;applyPremiumAppearance(currentUser);}
  const bal=$("topbarWalletBalance");if(bal)bal.textContent=Number(d.balance||0).toLocaleString("uk-UA");
  const effects=$("premiumActiveEffects");if(effects){effects.innerHTML=(d.effects||[]).length?d.effects.map(effect=>'<span>'+esc(effect.effect==="immunity"?"🛡️ Імунітет":effect.effect==="xp_boost"?"⚡ XP Boost":"✦ Coin Boost")+' · до '+esc(premiumDate(effect.expires_at))+'</span>').join(""):'<span class="sub">Активних бафів поки немає.</span>';}
  return d;
 }catch(e){if(e.status===401)return;toast(e.message);return null;}
}
async function buyPremium(){
 const confirmed=await ugDialog({title:"Придбати Premium?",message:"З балансу буде списано 250 UG COIN. Статус діятиме 30 днів, а якщо він уже активний — ще 30 днів додадуться до поточного терміну.",confirmText:"Придбати за 250",cancelText:"Скасувати"});
 if(!confirmed)return;
 const btn=$("premiumPurchaseBtn");if(btn)btn.disabled=true;
 try{
  const d=await post("/premium/purchase",{});
  if(currentUser){currentUser.premium={active:true,expires_at:d.expires_at,price:250,days:30};}
  toast("Premium активовано! Термін продовжено.");
  await loadPremiumPage();await loadWallet();
  const me=await api("/me");currentUser=me.user;applyPremiumAppearance(currentUser);
 }catch(e){toast(e.message);await loadPremiumPage();}
 finally{if(btn)btn.disabled=false;}
}
async function savePremiumCustomization(){
 const payload={...premiumCustomizationDraft};
 const btn=$("premiumSaveSettingsBtn"),message=$("premiumSettingsMessage");if(btn)btn.disabled=true;if(message)message.textContent="Збереження…";
 try{
  const d=await api("/premium/customization",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
  if(currentUser){currentUser.premium_customization=d.customization;applyPremiumAppearance(currentUser);}
  premiumCustomizationDraft={...d.customization};syncPremiumCustomizationChoices();
  if(message)message.textContent="Налаштування збережено.";
  toast("Преміум-оформлення оновлено.");
 }catch(e){if(message)message.textContent=e.message;toast(e.message);}
 finally{if(btn)btn.disabled=!currentUser?.premium?.active;}
}
function focusPremiumSettings(){ $("premiumSettingsCard")?.scrollIntoView({behavior:"smooth",block:"center"}); }
async function openPremiumChat(){
 const d=await loadPremiumPage();if(!d?.active){toast("Преміум-чат доступний лише з активним статусом.");return;}
 premiumChatOpened=true;$("premiumChatCard")?.scrollIntoView({behavior:"smooth",block:"center"});
 await loadPremiumChat();
 if(premiumChatPoller)clearInterval(premiumChatPoller);
 premiumChatPoller=setInterval(()=>{if(!document.hidden&&document.getElementById("page-premium")?.classList.contains("active")&&premiumChatOpened)loadPremiumChat();},10000);
}
async function loadPremiumChat(){
 const box=$("premiumChatMessages");if(!box)return;
 try{
  const d=await api("/premium/chat/messages");
  box.innerHTML=(d.messages||[]).length?d.messages.map(m=>{
   const date=m.created_at?new Date(m.created_at.replace(" ","T")+"Z").toLocaleTimeString("uk-UA",{hour:"2-digit",minute:"2-digit"}):"";
   const cls=premiumFontClass(m.nickname_font);
   return '<article class="premium-chat-message"><div class="premium-chat-message-head"><b class="'+cls+'">'+esc((m.nickname_emoji?m.nickname_emoji+" ":"")+m.nickname)+'</b><time>'+esc(date)+'</time></div><p>'+esc(m.message)+'</p></article>';
  }).join(""):'<div class="empty">Поки що повідомлень немає. Будь першим!</div>';
  box.scrollTop=box.scrollHeight;
  $("premiumChatNotice").textContent="Повідомлення оновлюються автоматично.";
 }catch(e){box.innerHTML='<div class="empty">'+esc(e.message)+'</div>';if(e.status===403){premiumChatOpened=false;if(premiumChatPoller){clearInterval(premiumChatPoller);premiumChatPoller=null;}}}
}
async function sendPremiumChatMessage(event){
 event?.preventDefault();const input=$("premiumChatInput"),message=input?.value.trim();if(!message)return;
 const btn=$("premiumChatForm")?.querySelector("button");if(btn)btn.disabled=true;
 try{await post("/premium/chat/messages",{message});input.value="";await loadPremiumChat();}
 catch(e){toast(e.message);}
 finally{if(btn)btn.disabled=false;}
}

function renderProfileStats(stats={}){
 const matches=Math.max(0,Number(stats.matches)||0),wins=Math.max(0,Number(stats.wins)||0),losses=Math.max(0,Number(stats.losses)||0);
 const rate=matches?Math.min(100,Math.max(0,wins/matches*100)):0;
 $("profileWinrate").textContent=rate.toFixed(1)+"%";
 $("profileWinrateBar").style.width=rate+"%";
 $("profileWinrateTrack").setAttribute("aria-valuenow",rate.toFixed(1));
 $("profileMatches").textContent=matches.toLocaleString("uk-UA");
 $("profileWins").textContent=wins.toLocaleString("uk-UA");
 $("profileLosses").textContent=losses.toLocaleString("uk-UA");
 $("profileStatsNote").textContent=matches?"Враховано "+matches+" завершених "+(matches===1?"матч":matches<5?"матчі":"матчів")+".":"Ще немає завершених матчів — статистика з’явиться після першого результату.";
}
async function refreshProfileStats(){try{const d=await api("/me");if(currentUser&&String(currentUser.id)===String(d.user.id)){currentUser=d.user;renderProfileStats(d.user.stats||{});}}catch(e){console.error(e);}}
async function loadStats(){try{const d=await api("/stats");$("statPlayers").textContent=d.players||0;$("statTournaments").textContent=d.tournaments||0;$("statMatches").textContent=d.matches||0;$("statActive").textContent=d.active||0;$("playerCount").textContent=(d.players||0)+" ГРАВЦІВ";}catch(e){console.error(e);}}
let adventState=null;function adventMoney(n){return Number(n||0).toLocaleString("uk-UA");}
let adventTaskData=null;
async function loadAdventCalendar(){
 const action=$("adventDayAction");
 try{
  const d=await api("/advent");adventState=d;
  const opened=(d.claims||[]).length,next=Number(d.next_day||0),today=Number(d.today_day||0),claimMap=new Map((d.claims||[]).map(x=>[Number(x.day),x]));
  $("adventProgressText").textContent=opened+" / 30";$("adventProgressBar").style.width=Math.min(100,opened/30*100)+"%";$("adventStreak").textContent=opened;$("adventRecoveryCount").textContent=Number(d.paid_recoveries||0);
  const grid=$("adventCalendarGrid");if(grid){grid.innerHTML=Array.from({length:30},(_,i)=>{const day=i+1,claimed=claimMap.has(day),current=day===next,locked=day>today||day>next&&!claimed,cls=claimed?"is-opened":current?"is-current":locked?"is-locked":"is-missed";return '<button class="advent-calendar-door '+cls+'" type="button" '+(claimed||locked?'disabled':'onclick="openAdventTasks('+day+')"')+'><em>'+(claimed?'✓':locked?'✦':current?'◆':'↻')+'</em><b>'+String(day).padStart(2,"0")+'</b><span>'+(claimed?'ВІДКРИТО':current?'ВІДКРИТИ':locked?'ЗАЧИНЕНО':'НАДОЛУЖИТИ')+'</span></button>';}).join("");}

  if(next>30){$("adventDayKicker").textContent="MISSION COMPLETE";$("adventDayNumber").innerHTML="30<span> / 30</span>";$("adventDayTitle").textContent="Ти пройшов Cyber Advent!";$("adventDayDescription").textContent="Усі 30 днів позаду. Дякуємо, що був частиною зимової події UG NEOF ARENA.";$("adventDayAction").innerHTML='<span class="cyber-advent-complete">✦ УСІ ЗАВДАННЯ ВИКОНАНО</span>';}
  else if(d.event_ended){$("adventDayKicker").textContent="EVENT CLOSED";$("adventDayNumber").innerHTML="30<span> / 30</span>";$("adventDayTitle").textContent="Подію завершено";$("adventDayDescription").textContent="Cyber Advent завершився 17 січня 2027 року. Дякуємо, що був частиною зимової події UG NEOF ARENA.";$("adventDayAction").innerHTML='<span class="cyber-advent-locked">ПОДІЮ ЗАВЕРШЕНО</span>';}
  else if(!d.active){$("adventDayKicker").textContent="EVENT STARTS SOON";$("adventDayNumber").innerHTML="19<span> DEC</span>";$("adventDayTitle").textContent="Підготовка до запуску";$("adventDayDescription").textContent="Перший день Cyber Advent відкриється 19 грудня 2026 року.";$("adventDayAction").innerHTML='<span class="cyber-advent-locked">ПОДІЯ ЩЕ НЕ ПОЧАЛАСЯ</span>';}
  else{
   const missed=!d.admin_test&&next<today,recovery=missed,free=!Number(d.free_recovery_used),cost=free?0:25*(Number(d.paid_recoveries||0)+1);
   $("adventDayKicker").textContent=missed?"RECOVERY REQUIRED":"DAILY CHALLENGE";
   $("adventDayNumber").innerHTML=String(next).padStart(2,"0")+'<span> / 30</span>';
   $("adventDayTitle").textContent=missed?"Потрібно надолужити день "+next:"Твій виклик на сьогодні";
   $("adventDayDescription").textContent=missed?(free?"Ти маєш одне безкоштовне відновлення. Виконай обидва завдання, щоб продовжити.":"Виконай обидва завдання дня. Вартість відновлення: "+adventMoney(cost)+" UG COIN."):"Виконай обидва випадкові випробування дня, щоб відкрити подарунок.";
   const completed=claimMap.has(next);
   $("adventDayAction").innerHTML=completed?'<span class="cyber-advent-complete">✓ ДЕНЬ ВІДКРИТО</span>': '<button class="btn primary" type="button" onclick="openAdventTasks('+next+')">'+(missed?"Відкрити завдання дня":"Відкрити завдання")+' <span>→</span></button>';
  }
 }catch(e){if(action)action.innerHTML='<span class="cyber-advent-locked">'+esc(e.message)+'</span>';toast(e.message);}
}
async function openAdventTasks(day){
 const target=Number(day||adventState?.next_day||0);if(!target)return;
 try{
  const d=await api("/advent/tasks?day="+target);adventTaskData=d;
  $("adventTaskDay").textContent="DAY "+String(target).padStart(2,"0");
  $("adventTaskOptions").innerHTML=(d.tasks||[]).map((t,i)=>{const done=(d.completed_tasks||[]).includes(t.id),progress=Number(d.progress?.[t.id]||0),required=Number(t.required||1);return '<article class="advent-task-option '+(done?"is-complete":"")+'"><div class="advent-task-option-icon">'+esc(t.icon)+'</div><div class="advent-task-option-copy"><span>ВИПРОБУВАННЯ 0'+(i+1)+'</span><h3>'+esc(t.title)+'</h3><p>'+esc(t.description)+'</p><div class="advent-task-progress"><i style="width:'+Math.min(100,progress/required*100)+'%"></i></div><small class="advent-task-progress-label">Прогрес: '+progress+' / '+required+'</small><div class="advent-task-option-actions">'+(done?'<b class="advent-task-done">✓ ВИКОНАНО</b>':'<button class="btn secondary" type="button" onclick="goToAdventTask(\''+t.id+'\')">'+(t.id==="slots"?"Відкрити UG Slots":t.id==="mines"?"Відкрити UG Mines":"Перейти до мініігор")+'</button><button class="btn primary" type="button" onclick="verifyAdventTask(\''+t.id+'\')">Перевірити</button>')+'</div></div></article>';}).join("");
  const allDone=(d.tasks||[]).length===2&&(d.completed_tasks||[]).length===2;
  $("adventTaskBottom").innerHTML=allDone?'<span class="advent-task-done">Обидва випробування пройдено!</span> <button class="btn primary" type="button" onclick="claimAdventDay('+target+')">Забрати подарунок →</button>':'Потрібно виконати обидва випробування. Після кожного натисни «Перевірити».';
  revealUI("adventTaskModal");
 }catch(e){toast(e.message);}
}
function closeAdventTasks(){concealUI("adventTaskModal");}
function goToAdventTask(taskId){closeAdventTasks();if(taskId==="wheel"){toggleFortuneWheel(true);return;}go("minigames");window.setTimeout(()=>{if(taskId==="guess")startGuessGame();else if(taskId==="rps")openRpsGame();else if(taskId==="slots")openSlotsGame();else if(taskId==="mines")openMinesGame();},120);}
async function verifyAdventTask(taskId){
 const day=Number(adventTaskData?.day||adventState?.next_day||0);
 try{await api("/advent/tasks/complete",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({day,task_id:taskId})});toast("Завдання підтверджено!");await openAdventTasks(day);await loadAdventCalendar();}
 catch(e){await openAdventTasks(day);toast(e.message);}
}
async function claimAdventDay(day){
 const recovery=!adventState?.admin_test&&Number(day)<Number(adventState?.today_day||0),free=!Number(adventState?.free_recovery_used),cost=free?0:25*(Number(adventState?.paid_recoveries||0)+1);
 if(recovery&&!await ugDialog({title:"Відновлення дня",message:free?"Використати єдине безкоштовне відновлення?":"Відновити день за "+adventMoney(cost)+" UG COIN?",confirmText:"Підтвердити",cancelText:"Скасувати"}))return;
 try{const x=await api("/advent/claim",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({day})});toast(x.message||"Подарунок отримано!");closeAdventTasks();await loadAdventCalendar();loadWallet();}
 catch(e){toast(e.message);}
}
async function loadAdventAdminDay(){if(!isAdmin()||!$("adventAdminTask"))return;try{const d=await api("/advent/admin"),x=(d.days||[]).find(v=>Number(v.day)===Number($("adventAdminDay").value||1));if(x){$("adventAdminTask").value=x.task||"";$("adventAdminRewardType").value=x.reward_type||"coins";$("adventAdminReward").value=x.reward||"";$("adventAdminAmount").value=Number(x.reward_amount||0);}}catch(e){$("adventAdminMessage").textContent=e.message;}}
async function saveAdventAdminDay(){const day=Number($("adventAdminDay").value),task=$("adventAdminTask").value.trim(),reward_type=$("adventAdminRewardType").value,reward=$("adventAdminReward").value.trim(),reward_amount=Number($("adventAdminAmount").value);if(!task||!reward||!Number.isInteger(reward_amount)||reward_amount<0){$("adventAdminMessage").textContent="Заповни завдання, нагороду та кількість монет.";return;}try{await api("/advent/admin/day",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({day,task,reward_type,reward,reward_amount})});$("adventAdminMessage").textContent="День "+day+" збережено.";toast("Налаштування календаря збережено.");if($("page-advent")?.classList.contains("active"))loadAdventCalendar();}catch(e){$("adventAdminMessage").textContent=e.message;}}
async function loadWallet(){
 const balance=$("walletBalance"),history=$("walletHistory");
 if(balance)balance.textContent="…";
 if(history)history.innerHTML='<div class="empty">Завантаження історії…</div>';
 try{
  const d=await api("/wallet");
  const formattedBalance=Number(d.balance||0).toLocaleString("uk-UA");if(balance)balance.textContent=formattedBalance;const topbarBalance=$("topbarWalletBalance");if(topbarBalance)topbarBalance.textContent=formattedBalance;
  const rows=d.transactions||[];
  if(!history)return;
  history.innerHTML=rows.length?rows.map(t=>{
   const positive=Number(t.amount)>0;
   const amount=(positive?"+":"")+Number(t.amount).toLocaleString("uk-UA");
   const date=t.created_at?new Date(t.created_at.replace(" ","T")+"Z").toLocaleString("uk-UA"):"";
   return '<div class="wallet-transaction"><div class="wallet-transaction-icon '+(positive?"positive":"negative")+'">'+(positive?"＋":"−")+'</div><div class="wallet-transaction-info"><b>'+esc(t.reason)+'</b><span>'+esc(date)+'</span></div><div class="wallet-transaction-amount '+(positive?"positive":"negative")+'">'+esc(amount)+'</div></div>';
  }).join(""):'<div class="empty">Операцій поки немає. Історія з’явиться після першого нарахування або списання монет.</div>';
 }catch(e){if(history)history.innerHTML='<div class="empty">'+esc(e.message)+'</div>';if(balance)balance.textContent="—";}
}
async function logout(){const confirmed=await ugDialog({title:"Вийти з акаунта?",message:"Ти впевнений, що хочеш завершити поточний сеанс і вийти зі свого акаунта?",confirmText:"Так, вийти",cancelText:"Залишитися",danger:true});if(!confirmed)return;try{await api("/logout",{method:"POST"});showAuth();}catch(e){toast(e.message);}}
async function loadProfile(){
 let lastError=null;
 for(let attempt=0;attempt<3;attempt++){
  try{const d=await api("/me",{cache:"no-store"});showApp(d.user);return;}
  catch(e){
   lastError=e;
   if(e.status===401){showAuth();return;}
   if(attempt<2)await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));
  }
 }
 // Не скидаємо користувача на екран входу через тимчасову помилку мережі/сервера.
 $("authMessage").textContent="Не вдалося перевірити сесію. Онови сторінку ще раз або спробуй пізніше.";
 console.warn("UG NEOF ARENA: session check failed",lastError);
}

let pendingAvatarData=null;
$("avatarFile").addEventListener("change",async e=>{
 const file=e.target.files?.[0];pendingAvatarData=null;
 if(!file){$("avatarMessage").textContent="Файл не вибрано.";return;}
 if(!["image/jpeg","image/png","image/webp"].includes(file.type)){e.target.value="";$("avatarMessage").textContent="Підтримуються лише JPG, PNG та WebP.";return;}
 if(file.size>8*1024*1024){e.target.value="";$("avatarMessage").textContent="Вибери зображення до 8 МБ.";return;}
 try{
  const bitmap=await createImageBitmap(file),canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");
  const side=256,scale=Math.min(1,side/Math.max(bitmap.width,bitmap.height));canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
  let quality=.82,data=canvas.toDataURL("image/jpeg",quality);
  while(data.length>160000&&quality>.45){quality-=.08;data=canvas.toDataURL("image/jpeg",quality);}
  if(data.length>160000)throw Error("Зображення не вдалося достатньо стиснути.");
  pendingAvatarData=data;renderAvatar(data);$("avatarMessage").textContent="Попередній перегляд готовий. Натисни «Зберегти аватарку».";
 }catch(err){$("avatarMessage").textContent=err.message||"Не вдалося обробити зображення.";}
});
async function saveAvatar(){
 if(!pendingAvatarData){toast("Спочатку вибери зображення.");return;}
 const b=$("saveAvatarBtn");b.disabled=true;
 try{await api("/me/avatar",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({avatar_data:pendingAvatarData})});currentUser.avatar_data=pendingAvatarData;renderAvatar(pendingAvatarData);$("avatarMessage").textContent="Аватарку успішно збережено.";pendingAvatarData=null;$("avatarFile").value="";toast("Аватарку оновлено.");}
 catch(e){$("avatarMessage").textContent=e.message;toast(e.message);}
 finally{b.disabled=false;}
}
async function saveContact(){
 const email=$("editEmail").value.trim().toLowerCase();
 const telegram=$("editTelegram").value.trim();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){ $("contactMessage").textContent="Вкажи коректну електронну пошту.";return; }
 if(telegram.length>100){$("contactMessage").textContent="Telegram має містити не більше 100 символів.";return;}
 const b=$("saveContactBtn");b.disabled=true;$("contactMessage").textContent="Збереження…";
 try{
  const d=await api("/me/contact",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,telegram})});
  currentUser.email=d.user.email;currentUser.telegram=d.user.telegram;
  $("profileEmail").textContent=d.user.email;$("editEmail").value=d.user.email;$("editTelegram").value=d.user.telegram||"";$("profileTelegram").textContent=d.user.telegram||"Не вказано";
  $("contactMessage").textContent="Контактні дані успішно оновлено.";
  toast("Контактні дані збережено.");
 }catch(e){$("contactMessage").textContent=e.message;toast(e.message);}
 finally{b.disabled=false;}
}
async function removeAvatar(){
 const b=$("removeAvatarBtn");b.disabled=true;
 try{await api("/me/avatar",{method:"DELETE"});currentUser.avatar_data=null;pendingAvatarData=null;$("avatarFile").value="";renderAvatar(null);$("avatarMessage").textContent="Використовується стандартна аватарка.";toast("Аватарку прибрано.");}
 catch(e){toast(e.message);}
 finally{b.disabled=false;}
}

function passwordStrength(value){
 const p=String(value||"");
 if(!p)return {level:0,label:"Введіть пароль, щоб перевірити його надійність"};
 let score=0;
 if(p.length>=10)score++;
 if(p.length>=12)score++;
 if(/[a-zа-яіїєґ]/.test(p)&&/[A-ZА-ЯІЇЄҐ]/.test(p))score++;
 if(/\d/.test(p))score++;
 if(/[^A-Za-zА-Яа-яІіЇїЄєҐґ0-9]/.test(p))score++;
 if(score<=1)return {level:1,label:"Дуже слабкий пароль"};
 if(score===2)return {level:2,label:"Слабкий пароль"};
 if(score===3)return {level:3,label:"Середній пароль"};
 return {level:4,label:"Надійний пароль"};
}
function updatePasswordStrength(inputId,meterId){
 const input=$(inputId),meter=$(meterId);if(!input||!meter)return;
 const result=passwordStrength(input.value);
 meter.dataset.level=String(result.level);
 meter.querySelector(".password-strength-track span").style.width=(result.level*25)+"%";
 meter.querySelector("small").textContent=result.label;
}
["loginPassword","regPassword"].forEach((id)=>{
 const input=$(id);if(input)input.addEventListener("input",()=>updatePasswordStrength(id,id==="loginPassword"?"loginPasswordStrength":"regPasswordStrength"));
});

let passwordResetRequestId=null,passwordResetRequestKey=null,passwordResetPoller=null,passwordResetAdminPoller=null;
function stopPasswordResetPolling(){if(passwordResetPoller){clearInterval(passwordResetPoller);passwordResetPoller=null;}}
async function requestPasswordReset(){
 const email=$("resetEmail").value.trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){$("resetMessage").textContent="Вкажи коректну електронну пошту.";return;}
 $("resetSubmitBtn").disabled=true;$("resetMessage").textContent="Надсилання запиту…";
 try{
  const d=await post("/password-reset/request",{email});
  if(!d.request_id){$("resetMessage").textContent="Якщо акаунт із цією поштою існує, запит буде передано власнику. Перевір адресу.";return;}
  passwordResetRequestId=d.request_id;passwordResetRequestKey=d.request_key;
  $("resetWaiting").classList.remove("hidden");$("resetNewPasswordBox").classList.add("hidden");
  $("resetMessage").textContent="Запит надіслано власнику. Очікуємо підтвердження…";
  stopPasswordResetPolling();passwordResetPoller=setInterval(()=>{if(!document.hidden)checkPasswordResetStatus();},10000);await checkPasswordResetStatus();
 }catch(e){$("resetMessage").textContent=e.message;}
 finally{$("resetSubmitBtn").disabled=false;}
}
async function checkPasswordResetStatus(){
 if(!passwordResetRequestId||!passwordResetRequestKey)return;
 try{
  const d=await post("/password-reset/status",{request_id:passwordResetRequestId,request_key:passwordResetRequestKey});
  if(d.status==="approved"){stopPasswordResetPolling();$("resetWaiting").classList.add("hidden");$("resetNewPasswordBox").classList.remove("hidden");$("resetMessage").textContent="Власник підтвердив запит. Створи новий пароль.";}
  else if(d.status==="rejected"||d.status==="completed"){stopPasswordResetPolling();$("resetWaiting").classList.add("hidden");$("resetMessage").textContent=d.status==="rejected"?"Власник відхилив запит на зміну пароля.":"Пароль уже змінено.";}
 }catch(e){stopPasswordResetPolling();$("resetWaiting").classList.add("hidden");$("resetMessage").textContent=e.message;}
}
async function completePasswordReset(){
 const password=$("resetNewPassword").value;
 if(password.length<10){$("resetMessage").textContent="Новий пароль має містити щонайменше 10 символів.";return;}
 const button=$("resetNewPasswordBox").querySelector("button");button.disabled=true;
 try{await post("/password-reset/complete",{request_id:passwordResetRequestId,request_key:passwordResetRequestKey,password});stopPasswordResetPolling();passwordResetRequestId=null;passwordResetRequestKey=null;$("resetNewPassword").value="";$("resetNewPasswordBox").classList.add("hidden");$("resetMessage").textContent="Пароль успішно змінено. Тепер можеш увійти з новим паролем.";}
 catch(e){$("resetMessage").textContent=e.message;}
 finally{button.disabled=false;}
}
async function loadPasswordResetRequests(){
 if(currentUser?.role!=="owner")return;
 const box=$("passwordResetRequests");if(!box)return;
 try{
  const d=await api("/admin/password-reset-requests");
  box.innerHTML=(d.requests||[]).length?d.requests.map(r=>'<article class="reset-request"><div><b>'+esc(r.nickname)+'</b><span>GAME ID · '+esc(r.game_id)+'</span><span>'+esc(r.email)+'</span><small>Запит: '+esc(r.created_at)+'</small></div><div class="reset-request-actions"><button class="btn primary small" data-reset-id="'+esc(r.id)+'" data-reset-decision="approve">Підтвердити</button><button class="btn danger small" data-reset-id="'+esc(r.id)+'" data-reset-decision="reject">Відхилити</button></div></article>').join(""):'<div class="empty">Нових запитів на зміну пароля немає.</div>';
  box.querySelectorAll("[data-reset-id]").forEach(btn=>btn.addEventListener("click",()=>decidePasswordReset(btn.dataset.resetId,btn.dataset.resetDecision)));
 }catch(e){box.innerHTML='<div class="empty">'+esc(e.message)+'</div>';}
}
async function decidePasswordReset(id,decision){
 if(!await ugDialog({title:"Обробити запит?",message:"Ти справді хочеш "+(decision==="approve"?"підтвердити":"відхилити")+" запит на зміну пароля?",confirmText:decision==="approve"?"Підтвердити":"Відхилити",danger:decision==="reject"}))return;
 try{await post("/admin/password-reset-requests",{id,decision});toast(decision==="approve"?"Запит підтверджено. Гравець може задати новий пароль.":"Запит відхилено.");await loadPasswordResetRequests();}
 catch(e){toast(e.message);await loadPasswordResetRequests();}
}
$("loginFormElement").addEventListener("submit",async e=>{e.preventDefault();const b=e.submitter;if(b)b.disabled=true;try{const d=await post("/login",{email:$("loginEmail").value.trim(),password:$("loginPassword").value});const verified=await api("/me");if(!verified?.authenticated||!verified.user)throw Error("Не вдалося зберегти авторизацію. Перевір налаштування cookie браузера та спробуй ще раз.");showApp(verified.user);}catch(x){$("authMessage").textContent=x.message;}finally{if(b)b.disabled=false;}});
$("registerFormElement").addEventListener("submit",async e=>{e.preventDefault();const b=e.submitter;if(b)b.disabled=true;try{const d=await post("/register",{nickname:$("regNick").value.trim(),game_id:$("regGameId").value.trim(),email:$("regEmail").value.trim(),telegram:$("regTelegram").value.trim(),password:$("regPassword").value});$("registerFormElement").reset();showApp(d.user);toast("Акаунт створено.");}catch(x){$("authMessage").textContent=x.message;}finally{if(b)b.disabled=false;}});
function go(page){if(!document.getElementById("page-"+page))return;if(["control","resources","players"].includes(page)&&!isAdmin()){toast("Цей розділ доступний лише власнику та заступнику.");return;}document.querySelectorAll(".page").forEach(n=>n.classList.remove("active"));const targetPage=$("page-"+page);targetPage.classList.remove("page-entering");void targetPage.offsetWidth;targetPage.classList.add("page-entering");targetPage.classList.add("active");document.querySelectorAll(".nav button").forEach(n=>n.classList.toggle("active",n.dataset.page===page));$("pageTitle").textContent=({home:"Головна",tournaments:"Турніри",players:"Гравці",profile:"Мій профіль",wallet:"Гаманець",premium:"Преміум",gifts:"Подарунки",advent:"Адвент-календар",support:"Підтримка",minigames:"Мініігри",leaderboard:"Forbs Leader",control:"Панель керування",resources:"Керування ресурсами"})[page]||"UG Neof Arena";if(page==="profile")refreshProfileStats();if(page==="home")loadTournaments();if(page==="players")loadPlayers();if(page==="tournaments")loadTournaments();if(page==="resources")loadResources();if(page==="control"){loadAdmin();loadAdventAdminDay();}if(page==="wallet")loadWallet();if(page==="advent")loadAdventCalendar();if(page==="support")loadSupportTickets();if(page==="minigames")loadMiniGames();if(page==="leaderboard")loadLeaderboards();if(page==="premium"){loadPremiumPage();if(premiumChatOpened)loadPremiumChat();}if(page!=="premium"&&premiumChatPoller){clearInterval(premiumChatPoller);premiumChatPoller=null;}}
function goByName(p){go(p);}
function esc(v){return String(v??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));}
async function loadPlayers(){try{const d=await api("/players");players=d.players||[];playersCurrentPage=1;renderPlayers();}catch(e){$("playersTable").innerHTML='<tr><td colspan="6" class="empty">'+esc(e.message)+'</td></tr>';$("playersPagination").innerHTML="";}}
function renderPlayers(){
 const q=($("playerSearch")?.value||"").trim().toLowerCase();
 const filtered=players.filter(p=>(String(p.nickname||"")+" "+String(p.game_id||"")).toLowerCase().includes(q));
 const perPage=20,totalPages=Math.max(1,Math.ceil(filtered.length/perPage));
 playersCurrentPage=Math.min(Math.max(1,playersCurrentPage),totalPages);
 const start=(playersCurrentPage-1)*perPage;
 const visible=filtered.slice(start,start+perPage);
 $("playersTable").innerHTML=visible.length?visible.map(p=>{
  const avatar=p.avatar_data||null;
  const initial=esc((p.nickname||"U").trim().charAt(0).toUpperCase()||"U");
  const avatarMarkup=avatar?'<img class="player-list-avatar-img" src="'+esc(avatar)+'" alt="" loading="lazy" decoding="async"><span class="player-list-avatar-fallback">'+initial+'</span>':initial;
  const online=!!p.is_online;
  return '<tr><td><div class="player-identity"><div class="player-list-avatar" aria-hidden="true">'+avatarMarkup+'</div><div class="player-list-name"><b>'+esc(p.nickname)+' <span class="player-presence-dot '+(online?"online":"offline")+'" title="'+(online?"Онлайн на сайті":"Офлайн")+'" aria-label="'+(online?"Онлайн":"Офлайн")+'"></span></b><div class="sub">'+esc(roles[p.role]||"Гравець")+'</div></div></div></td><td>'+esc(p.game_id)+'</td><td>'+Number(p.matches||0)+'</td><td>'+Number(p.wins||0)+'</td><td>'+Math.max(0,Number(p.matches||0)-Number(p.wins||0))+'</td><td><b class="wallet-player-balance">₵ '+Number(p.wallet_balance||0).toLocaleString("uk-UA")+'</b></td></tr>';
 }).join(""):'<tr><td colspan="6" class="empty">Гравців не знайдено</td></tr>';
 const pager=$("playersPagination");
 if(!pager)return;
 if(filtered.length<=perPage){pager.innerHTML=filtered.length?'<span class="players-page-summary">Показано '+(start+1)+'–'+filtered.length+' із '+filtered.length+' гравців</span>':"";return;}
 const pages=[];
 pages.push('<button class="players-page-btn" type="button" '+(playersCurrentPage===1?'disabled':'')+' onclick="changePlayersPage('+(playersCurrentPage-1)+')" aria-label="Попередня сторінка">‹</button>');
 for(let page=1;page<=totalPages;page++){
  if(totalPages>7&&page>2&&page<totalPages-1&&Math.abs(page-playersCurrentPage)>1){if(page===3||page===totalPages-2)pages.push('<span class="players-page-ellipsis">…</span>');continue;}
  pages.push('<button class="players-page-btn '+(page===playersCurrentPage?'active':'')+'" type="button" '+(page===playersCurrentPage?'aria-current="page"':'')+' onclick="changePlayersPage('+page+')">'+page+'</button>');
 }
 pages.push('<button class="players-page-btn" type="button" '+(playersCurrentPage===totalPages?'disabled':'')+' onclick="changePlayersPage('+(playersCurrentPage+1)+')" aria-label="Наступна сторінка">›</button>');
 pager.innerHTML='<span class="players-page-summary">Показано '+(start+1)+'–'+Math.min(start+perPage,filtered.length)+' із '+filtered.length+' гравців</span><div class="players-page-controls">'+pages.join("")+'</div>';
}
function changePlayersPage(page){playersCurrentPage=Number(page)||1;renderPlayers();$("page-players")?.scrollIntoView({behavior:"smooth",block:"start"});}
function searchPlayers(){playersCurrentPage=1;renderPlayers();}

async function loadTournaments(){try{const d=await api("/tournaments");tournaments=d.tournaments||[];$("tournamentList").innerHTML=tournaments.length?tournaments.map(t=>{const open=t.status==="upcoming"&&(!t.scheduled_at||new Date(t.scheduled_at).getTime()>Date.now());return '<div class="tournament-row"><div class="tournament-row-main"><b>'+esc(t.title)+'</b><div class="sub">'+esc(t.description||"Без опису")+' · '+(t.registration_count||0)+' / '+(t.capacity||16)+' учасників · '+t.match_count+' матчів</div>'+(t.scheduled_at?'<div class="sub">Старт: '+esc(formatTournamentDate(t.scheduled_at))+'</div>':"")+'</div><span class="tag '+(String(t.status).toLowerCase()==="active"?"live-status":"")+'">'+esc(t.status==="upcoming"?(open?"Реєстрація відкрита":"Очікує старту"):t.status)+'</span> '+(open?'<button class="btn primary small" onclick="openTournamentRegistration('+t.id+')">'+(t.is_registered?"Моя заявка":"Взяти участь")+'</button>':"")+'<button id="tournamentToggle-'+t.id+'" class="btn secondary small" onclick="openTournament('+t.id+')">Деталі</button> '+(isAdmin()?'<button class="btn danger small" onclick="deleteTournament('+t.id+')">Видалити</button>':"")+'</div>';}).join(""):'<div class="empty">Турнірів поки немає</div>';renderHomeTournament();}catch(e){$("tournamentList").textContent=e.message;}}
function formatTournamentDate(value){const d=new Date(value);return Number.isNaN(d.getTime())?"Дата не задана":d.toLocaleString("uk-UA",{dateStyle:"medium",timeStyle:"short"});}
function renderHomeTournament(){const host=$("homeTournamentCountdown");if(!host)return;const t=tournaments.filter(x=>x.status==="upcoming"&&x.scheduled_at&&new Date(x.scheduled_at).getTime()>Date.now()).sort((a,b)=>new Date(a.scheduled_at)-new Date(b.scheduled_at))[0];if(!t){host.classList.add("hidden");return;}host.classList.remove("hidden");const update=()=>{const left=Math.max(0,new Date(t.scheduled_at).getTime()-Date.now()),days=Math.floor(left/86400000),hours=Math.floor(left%86400000/3600000),mins=Math.floor(left%3600000/60000),secs=Math.floor(left%60000/1000);host.innerHTML='<div class="home-countdown-info"><div class="home-countdown-kicker"><span>НАСТУПНИЙ ТУРНІР</span><i>·</i><span class="countdown-open"><span class="countdown-open-dot"></span> РЕЄСТРАЦІЯ ВІДКРИТА</span></div><h3>'+esc(t.title)+'</h3><p class="home-countdown-meta">Зареєстровано <b>'+(t.registration_count||0)+' / '+(t.capacity||16)+'</b><span>·</span> BO3</p><button class="btn primary home-countdown-join" onclick="goByName(\'tournaments\')">Взяти участь <span>→</span></button></div><div class="countdown-units">'+[[days,"ДНІ"],[hours,"ГОД"],[mins,"ХВ"],[secs,"СЕК"]].map(x=>'<div class="countdown-unit"><b>'+String(x[0]).padStart(2,"0")+'</b><span>'+x[1]+'</span></div>').join("")+'</div>';};update();if(window.homeTournamentTimer)clearInterval(window.homeTournamentTimer);window.homeTournamentTimer=setInterval(update,1000);}
function createTournament(){if(!isAdmin())return;const modal=$("createTournamentModal");$("newTournamentTitle").value="";$("newTournamentDescription").value="";const date=new Date(Date.now()+86400000);date.setMinutes(0,0,0);$("newTournamentDate").value=new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);modal.classList.remove("hidden");}
function closeCreateTournament(){concealUI("createTournamentModal");}
async function submitTournamentCreate(){const title=$("newTournamentTitle").value.trim(),description=$("newTournamentDescription").value.trim(),local=$("newTournamentDate").value;if(title.length<3){toast("Назва має містити щонайменше 3 символи.");return;}const date=new Date(local);if(!local||!Number.isFinite(date.getTime())||date.getTime()<=Date.now()){toast("Вкажи дату й час у майбутньому.");return;}const button=$("createTournamentSubmit");button.disabled=true;try{await post("/tournaments",{title,description,scheduled_at:date.toISOString()});closeCreateTournament();toast("Турнір створено. Реєстрацію відкрито.");await loadTournaments();loadStats();}catch(e){toast(e.message);}finally{button.disabled=false;}}
function openTournamentRegistration(id){const t=tournaments.find(x=>Number(x.id)===Number(id));if(!t)return;if(t.is_registered){openTournament(id);return;}if(t.status!=="upcoming"){toast("Реєстрація на цей турнір закрита.");return;}$("registerTournamentId").value=id;$("tournamentRegisterNickname").value=currentUser?.nickname||"";$("tournamentRegisterGameId").value=currentUser?.game_id||"";$("tournamentRegisterTelegram").value=currentUser?.telegram||"";revealUI("tournamentRegisterModal");}
function closeTournamentRegistration(){concealUI("tournamentRegisterModal");}
async function submitTournamentRegistration(){const id=$("registerTournamentId").value,nickname=$("tournamentRegisterNickname").value.trim(),game_id=$("tournamentRegisterGameId").value.trim(),telegram=$("tournamentRegisterTelegram").value.trim();if(!nickname||!game_id||!telegram){toast("Заповни всі три поля.");return;}const button=$("tournamentRegisterSubmit");button.disabled=true;try{await post("/tournaments/"+id+"/register",{nickname,game_id,telegram});closeTournamentRegistration();toast("Ти успішно зареєстрований на турнір!");await loadTournaments();}catch(e){toast(e.message);}finally{button.disabled=false;}}
async function deleteTournament(id){if(!isAdmin()){toast("Недостатньо прав.");return;}const title=tournaments.find(t=>Number(t.id)===Number(id))?.title||("№"+id);if(!await ugDialog({title:"Видалити турнір?",message:"Турнір «"+title+"» та всі його матчі, результати, повідомлення й виключення буде видалено без можливості відновлення.",confirmText:"Так, видалити",danger:true}))return;try{await api("/tournaments/"+id+"/delete",{method:"DELETE"});$("tournamentDetail").classList.add("hidden");$("tournamentMatches").innerHTML="";toast("Турнір видалено.");await loadTournaments();loadStats();}catch(e){toast(e.message);}}

async function openTournament(id){const detail=$("tournamentDetail");if(!detail.classList.contains("hidden")&&String(detail.dataset.tournamentId)===String(id)){detail.classList.add("hidden");detail.dataset.tournamentId="";const toggle=$("tournamentToggle-"+id);if(toggle)toggle.textContent="Розгорнути";return;}try{const d=await api("/tournaments/"+id);detail.dataset.tournamentId=String(id);detail.classList.remove("hidden");document.querySelectorAll('[id^="tournamentToggle-"]').forEach(b=>b.textContent="Розгорнути");const toggle=$("tournamentToggle-"+id);if(toggle)toggle.textContent="Згорнути";$("tournamentDetailTitle").textContent=d.tournament.title;const registrationInfo='<div class="tournament-detail-meta"><b>'+(d.registrations||[]).length+' / '+(d.tournament.capacity||16)+' учасників зареєстровано</b>'+(d.tournament.scheduled_at?'<span>Початок: '+esc(formatTournamentDate(d.tournament.scheduled_at))+'</span>':"")+(isAdmin()&&d.registrations?.length?'<div class="registered-players-list"><b>Список учасників</b>'+d.registrations.map(r=>'<div>'+esc(r.nickname)+' · ID '+esc(r.game_id)+' · '+esc(r.telegram)+'</div>').join("")+'</div>':"")+"</div>";$("tournamentMatches").innerHTML=registrationInfo+(d.matches||[]).map(m=>'<div class="match-admin"><div><b>Матч '+m.match_number+'</b><div class="sub">'+esc(m.guest_nickname||"Гість не вибраний")+' vs '+esc(m.opponent_nickname||"Суперник не вибраний")+'</div><div class="score">'+m.guest_score+' : '+m.opponent_score+'</div></div><div>'+(isAdmin()?'<button class="btn primary small" onclick="openBattle('+id+','+m.match_number+','+m.id+')">Відкрити арену</button> ':"")+'<button class="btn secondary small" onclick="openMatch('+m.id+')">Раунди / чат</button></div></div>').join("");}catch(e){toast(e.message);}}
async function roulette(id,num){try{const guestGameId=await ugDialog({title:"Вибір гостя",message:"Вкажи ігровий ID учасника.",placeholder:"Ігровий ID, наприклад 666",confirmText:"Запустити рулетку",input:true});if(!guestGameId||!guestGameId.trim())return;const d=await post("/tournaments/"+id+"/roulette",{match_number:num,guest_game_id:guestGameId.trim()});toast("Суперник: "+d.opponent.nickname);openTournament(id);}catch(e){toast(e.message);}}
function closeBattle(){concealUI("battleDialog");}
async function openBattle(tournamentId,matchNumber,matchId){
 currentBattle={tournamentId,matchNumber,matchId,guest:null,opponent:null,selections:{}};
 $("battleTitle").textContent="АРЕНА БИТВИ · МАТЧ "+matchNumber;
 $("battleMatchNumber").textContent="MATCH / "+String(matchNumber).padStart(2,"0");
 $("battleGuestId").value="";
 $("battleSetup").classList.remove("hidden");$("battleArena").classList.add("hidden");$("battleFooter").classList.add("hidden");$("battleDialog").classList.remove("hidden");
 try{
  const [md,pd,rd]=await Promise.all([api("/matches/"+matchId),api("/players"),api("/resources")]);
  const match=md.match;players=pd.players||[];battleResources=rd.resources||[];
  if(match.guest_id&&match.opponent_id){
   currentBattle.guest=players.find(p=>Number(p.id)===Number(match.guest_id))||null;
   currentBattle.opponent=players.find(p=>Number(p.id)===Number(match.opponent_id))||null;
   if(!currentBattle.guest||!currentBattle.opponent)throw Error("Не вдалося завантажити профілі вже визначених учасників.");
   const guest=currentBattle.guest,opponent=currentBattle.opponent;
   $("battleGuestName").textContent=guest.nickname;$("battleGuestGameId").textContent="GAME ID · "+guest.game_id;$("battleGuestGender").textContent=genderLabel(guest);$("battleGuestAvatar").textContent=(guest.nickname||"G")[0].toUpperCase();
   $("battleOpponentName").textContent=opponent.nickname;$("battleOpponentGameId").textContent="GAME ID · "+opponent.game_id;$("battleOpponentGender").textContent=genderLabel(opponent);$("battleOpponentAvatar").textContent=(opponent.nickname||"?")[0].toUpperCase();
   $("battleSetup").classList.add("hidden");$("battleArena").classList.remove("hidden");$("battleFooter").classList.remove("hidden");renderBattleSkinOverrides();
   toast("Завантажено раніше визначених учасників матчу.");
  }
 }catch(e){toast(e.message);}
}
function randomItem(category){const list=battleResources.filter(r=>r.category===category);return list.length?list[Math.floor(Math.random()*list.length)]:null;}
function detectPlayerGender(nickname){
 const first=String(nickname||"").replace(/_/g," ").trim().split(/\s+/)[0]?.toLocaleLowerCase("uk-UA").replace(/[^\p{L}’'-]/gu,"")||"";
 if(!first)return null;
 const female=new Set(["анастасія","анастасия","анна","марія","мария","олена","елена","катерина","екатерина","наталія","наталья","ірина","ирина","вікторія","виктория","дарина","дарья","софія","софия","єва","ева","поліна","полина","юлія","юлия","валерія","валерия","діана","диана","аліна","алина","ксенія","ксения","людмила","світлана","светлана","оксана","маргарита","вероніка","вероника","ярина","богдана","соломія","христина","емілія","эмилия","таїсія","таисия","злата","мілана","милана","віолетта","алла","надія","надежда","любов","віра","вера","галина","тетяна","татьяна","єлизавета","елизавета","лілія","лилия","каріна","карина","евеліна","олександра"]);
 const male=new Set(["михайло","михаил","олександр","александр","андрій","андрей","максим","артем","артём","дмитро","дмитрий","іван","иван","владислав","богдан","данило","данил","роман","сергій","сергей","євген","евгений","павло","павел","віктор","виктор","юрій","юрий","олег","тарас","назар","микита","никита","ілля","илья","лука","лев","марк","матвій","матвей","тимур","кирил","кирилл","руслан","ярослав","григорій","григорий","костянтин","константин","валентин","петро","петр","степан","остап","денис","едуард","антон","віталій","витали","діма","дима","коля","петя","ваня","толя","гриша","миша","федя","сава","яша","жора"]);
 if(female.has(first))return "female";
 if(male.has(first))return "male";
 if(["саша","женя","валя","шура","даня"].includes(first))return null;
 if(/[ая]$/u.test(first))return "female";
 if(/[бвгґджзйклмнпрстфхцчшщьо]$/u.test(first))return "male";
 return null;
}
function genderLabel(player){const g=detectPlayerGender(player?.nickname);return g==="female"?"Жіночий скін":g==="male"?"Чоловічий скін":"Стать за ніком не визначена";}
function showResourceImage(item){const visual=$("battleMapVisual");if(item?.image_url){visual.innerHTML='<img src="'+esc(item.image_url)+'" alt="'+esc(item.name)+'">';}else{visual.innerHTML='<div class="map-placeholder"><span>◎</span><b>'+esc(item?.name||"КАРТА НЕ ДОДАНА")+'</b><small>'+(item?"Зображення не вказане в ресурсах":"Додай карти в керуванні ресурсами")+'</small></div>';}}
function spinSlotFromPool(id,pool,selectionKey){
 const el=$(id),picked=pool.length?pool[Math.floor(Math.random()*pool.length)]:null;
 if(!pool.length){el.textContent="Не додано";currentBattle.selections[selectionKey]="";return Promise.resolve(null);}
 el.classList.add("is-spinning");let ticks=0;
 return new Promise(resolve=>{const timer=setInterval(()=>{el.textContent=pool[Math.floor(Math.random()*pool.length)].name;ticks++;if(ticks>=15){clearInterval(timer);el.textContent=picked.name;el.classList.remove("is-spinning");currentBattle.selections[selectionKey]=picked.name;resolve(picked);}},85);});
}
function spinSlot(id,category,selectionKey){return spinSlotFromPool(id,battleResources.filter(r=>r.category===category),selectionKey);}
function spinPlayerSkin(id,player,selectionKey){
 const gender=detectPlayerGender(player?.nickname);
 const category=gender==="female"?"skin_female":gender==="male"?"skin_male":null;
 const specific=category?battleResources.filter(r=>r.category===category):[];
 const pool=specific.length?specific:battleResources.filter(r=>r.category==="skin");
 return spinSlotFromPool(id,pool,selectionKey);
}
function renderBattleSkinOverrides(){if(!isAdmin())return;["guest","opponent"].forEach(side=>{const box=$(side+"SkinAdmin");if(!box)return;box.classList.remove("hidden");box.innerHTML='<label>Коригування скіну · '+(side==="guest"?"Гість":"Суперник")+'</label><div class="skin-gender-picker"><button type="button" class="btn secondary small" data-skin-gender="male" onclick="chooseBattleSkinGender(\''+side+'\',\'male\')">♂ Чоловічий</button><button type="button" class="btn secondary small" data-skin-gender="female" onclick="chooseBattleSkinGender(\''+side+'\',\'female\')">♀ Жіночий</button></div><small class="sub skin-random-hint">Обери стать — скін підбереться випадково.</small>';});}
function applyBattleSkin(side){
 if(!isAdmin()||!currentBattle||!["guest","opponent"].includes(side))return;
 const select=$(side+"SkinChoice");
 const name=select?.value?.trim();
 if(!name){toast("Спочатку обери скін зі списку.");return;}
 const item=battleResources.find(r=>r.name===name&&["skin","skin_male","skin_female"].includes(r.category));
 if(!item){toast("Обраний скін не знайдено серед ресурсів.");return;}
 currentBattle.selections[side+"_skin"]=item.name;
 const display=$(side+"Skin");
 if(display)display.textContent=item.name;
 toast("Скін для "+(side==="guest"?"гостя":"суперника")+" застосовано.");
}
function chooseBattleSkinGender(side,gender){if(!isAdmin()||!currentBattle||!["guest","opponent"].includes(side)||!["male","female"].includes(gender))return;const category=gender==="female"?"skin_female":"skin_male";let pool=battleResources.filter(r=>r.category===category);if(!pool.length)pool=battleResources.filter(r=>r.category==="skin");if(!pool.length){toast("У цій категорії ще немає скінів.");return;}const item=pool[Math.floor(Math.random()*pool.length)];currentBattle.selections[side+"_skin"]=item.name;$(side+"Skin").textContent=item.name;const box=$(side+"SkinAdmin");box.querySelectorAll("[data-skin-gender]").forEach(b=>b.classList.toggle("selected",b.dataset.skinGender===gender));toast((side==="guest"?"Гостю":"Супернику")+" випадково підібрано "+(gender==="female"?"жіночий":"чоловічий")+" скін.");}
async function spinBattleResources(){
 if(!currentBattle?.guest||!currentBattle?.opponent)return;
 const tasks=[
  spinSlot("guestWeapon","weapon","guest_weapon"),spinPlayerSkin("guestSkin",currentBattle.guest,"guest_skin"),spinSlot("guestArmor","armor","guest_armor"),
  spinSlot("opponentWeapon","weapon","opponent_weapon"),spinPlayerSkin("opponentSkin",currentBattle.opponent,"opponent_skin"),spinSlot("opponentArmor","armor","opponent_armor"),
  spinSlot("battleMapName","map","map")
 ];
 const results=await Promise.all(tasks);showResourceImage(results[6]);
}
async function animateOpponentRoulette(pool,finalOpponent){
 const nameEl=$("battleOpponentName"),idEl=$("battleOpponentGameId"),avatarEl=$("battleOpponentAvatar");
 const candidates=(pool||[]).filter(p=>String(p.game_id)!==String(currentBattle?.guest?.game_id));
 const list=candidates.length?candidates:[finalOpponent];
 nameEl.classList.add("is-spinning");idEl.classList.add("is-spinning");
 const started=Date.now(),duration=3200;
 let tick=0;
 while(Date.now()-started<duration){
  const p=list[tick%list.length]||finalOpponent;
  nameEl.textContent=p.nickname||"Пошук суперника…";
  idEl.textContent="GAME ID · "+(p.game_id??"—");
  avatarEl.textContent=(p.nickname||"?")[0].toUpperCase();
  tick++;
  const progress=Math.min(1,(Date.now()-started)/duration);
  await new Promise(resolve=>setTimeout(resolve,55+Math.pow(progress,2)*300));
 }
 nameEl.textContent=finalOpponent.nickname;
 idEl.textContent="GAME ID · "+finalOpponent.game_id;
 $("battleOpponentGender").textContent=genderLabel(finalOpponent);
 avatarEl.textContent=(finalOpponent.nickname||"?")[0].toUpperCase();
 nameEl.classList.remove("is-spinning");idEl.classList.remove("is-spinning");
}
async function startBattleRoulette(){
 const button=$("battleSetup").querySelector("button"),gameId=$("battleGuestId").value.trim();
 if(!gameId){toast("Вкажи ігровий ID гостя.");return;}
 button.disabled=true;button.textContent="РУЛЕТКА ЗАПУЩЕНА…";
 try{
  const [pd,rd]=await Promise.all([api("/players"),api("/resources")]);
  players=pd.players||[];battleResources=rd.resources||[];
  const guest=players.find(p=>String(p.game_id)===gameId);
  if(!guest)throw Error("Не вдалося завантажити профіль гостя.");
  currentBattle.guest=guest;
  $("battleGuestName").textContent=guest.nickname;$("battleGuestGameId").textContent="GAME ID · "+guest.game_id;$("battleGuestGender").textContent=genderLabel(guest);$("battleGuestAvatar").textContent=(guest.nickname||"G")[0].toUpperCase();
  $("battleOpponentName").textContent="Пошук суперника…";$("battleOpponentGameId").textContent="РУЛЕТКА ЗАПУЩЕНА";$("battleOpponentAvatar").textContent="?";
  $("battleSetup").classList.add("hidden");$("battleArena").classList.remove("hidden");$("battleFooter").classList.remove("hidden");
  const rouletteRequest=post("/tournaments/"+currentBattle.tournamentId+"/roulette",{match_number:currentBattle.matchNumber,guest_game_id:gameId});
  const d=await rouletteRequest;
  if(!d.opponent)throw Error("Сервер не повернув суперника.");
  currentBattle.opponent=d.opponent;
  await animateOpponentRoulette(players,d.opponent);
  renderBattleSkinOverrides();
  toast("Суперника обрано. Запускаємо рулетку ресурсів…");
  await spinBattleResources();
 }catch(e){toast(e.message);$("battleSetup").classList.remove("hidden");$("battleArena").classList.add("hidden");$("battleFooter").classList.add("hidden");}finally{button.disabled=false;button.textContent="ЗАПУСТИТИ ВИБІР";}
}
async function recordBattleRound(){
 if(!currentBattle?.guest||!currentBattle?.opponent){toast("Спочатку запусти вибір учасників.");return;}
 await openMatch(currentBattle.matchId);
 $("roundMap").value=currentBattle.selections.map||"";
 $("roundWeapon").value="Гість: "+(currentBattle.selections.guest_weapon||"—")+" | Суперник: "+(currentBattle.selections.opponent_weapon||"—");
 $("roundSkin").value="Гість: "+(currentBattle.selections.guest_skin||"—")+" | Суперник: "+(currentBattle.selections.opponent_skin||"—");
 $("roundArmor").value="Гість: "+(currentBattle.selections.guest_armor||"—")+" | Суперник: "+(currentBattle.selections.opponent_armor||"—");
 toast("Ресурси гостя перенесено у форму результату раунду.");
}
async function openMatch(id){try{selectedMatch=id;const d=await api("/matches/"+id);$("matchDialog").classList.remove("hidden");$("matchDialogTitle").textContent="Матч #"+id+" — "+d.match.guest_score+":"+d.match.opponent_score;$("roundList").innerHTML=(d.rounds||[]).map(r=>'<div class="match-row"><span>Раунд '+r.round_number+'</span><b>'+esc(r.winner_nickname||"—")+'</b></div>').join("")||'<div class="empty">Раунди ще не внесені</div>';$("roundControls").classList.toggle("hidden",!isAdmin());if(isAdmin())$("roundWinner").innerHTML='<option value="'+d.match.guest_id+'">Гість (ID '+d.match.guest_id+')</option><option value="'+d.match.opponent_id+'">Суперник (ID '+d.match.opponent_id+')</option>';await loadMessages();}catch(e){toast(e.message);}}
async function saveRound(){try{await post("/matches/"+selectedMatch+"/rounds",{round_number:Number($("roundNumber").value),winner_id:Number($("roundWinner").value),map_name:$("roundMap").value,weapon_name:$("roundWeapon").value,skin_name:$("roundSkin").value,armor_name:$("roundArmor").value});toast("Раунд збережено.");openMatch(selectedMatch);loadStats();}catch(e){toast(e.message);}}
async function loadMessages(){try{const d=await api("/matches/"+selectedMatch+"/messages");$("matchMessages").innerHTML=(d.messages||[]).map(m=>'<div class="chat-line"><b>'+esc(m.nickname)+'</b><div>'+esc(m.message)+'</div></div>').join("")||'<div class="empty">Повідомлень поки немає</div>';}catch(e){$("matchMessages").textContent=e.message;}}
async function sendMatchMessage(){const field=$("matchMessageInput"),button=$("matchSendButton"),message=field?.value.trim();if(!message)return;if(button){button.disabled=true;button.classList.add("is-sending");button.setAttribute("aria-busy","true");}try{await post("/matches/"+selectedMatch+"/messages",{message});if(field.value.trim()===message)field.value="";await loadMessages();}catch(e){toast(e.message);}finally{if(button){button.disabled=false;button.classList.remove("is-sending");button.removeAttribute("aria-busy");}}}
async function loadResources(){try{const d=await api("/resources");const resources=d.resources||[];const labels={map:"Мапа",weapon:"Зброя",skin_male:"Чоловічі скіни",skin_female:"Жіночі скіни",skin:"Універсальний скін",armor:"Броня"};const categories=[["map","Мапа"],["weapon","Зброя"],["skin_male","Чоловічий скін"],["skin_female","Жіночий скін"],["skin","Універсальний скін"],["armor","Броня"]];const perPage=10,totalPages=Math.max(1,Math.ceil(resources.length/perPage));resourcesCurrentPage=Math.min(Math.max(1,resourcesCurrentPage),totalPages);const start=(resourcesCurrentPage-1)*perPage;const visible=resources.slice(start,start+perPage);$("resourceList").innerHTML=visible.map(r=>{const w=Number(r.image_width)||442,h=Number(r.image_height)||438;return '<div class="resource-entry"><div class="resource-row"><div class="resource-row-info"><div class="resource-thumb-wrap"><img class="resource-thumb" src="'+esc(r.image_url||"")+'" alt="'+esc(r.name)+'" referrerpolicy="'+imageReferrerPolicy(r.image_url||"")+'" loading="lazy" onload="this.classList.add(\'image-loaded\');this.nextElementSibling.classList.add(\'hidden\')" onerror="this.classList.remove(\'image-loaded\');this.nextElementSibling.classList.remove(\'hidden\')"><div class="resource-thumb-empty">'+(r.image_url?'Зображення не завантажилось':'Немає зображення')+'</div></div><div><b>'+esc(r.name)+'</b><div class="sub">'+(labels[r.category]||esc(r.category))+'</div><div class="sub resource-size-label">Розмір: '+w+' × '+h+' px</div></div></div>'+(isAdmin()?'<div class="resource-actions"><button class="btn secondary small" onclick="toggleResourceEdit('+r.id+')">Редагувати</button><button class="btn danger small" onclick="deleteResource('+r.id+')">Видалити</button></div>':"")+'</div>'+(isAdmin()?'<div class="resource-edit hidden" id="resourceEdit'+r.id+'"><div class="resource-edit-grid"><label>Категорія<select id="resourceEditCategory'+r.id+'" class="input">'+categories.map(c=>'<option value="'+c[0]+'" '+(r.category===c[0]?'selected':'')+'>'+c[1]+'</option>').join("")+'</select></label><label>Назва<input id="resourceEditName'+r.id+'" class="input" value="'+esc(r.name)+'"></label><label class="resource-edit-url">Посилання на зображення<input id="resourceEditImage'+r.id+'" class="input" value="'+esc(r.image_url||'')+'" placeholder="https://..."></label><label>Ширина (px)<input id="resourceEditWidth'+r.id+'" class="input" type="number" min="20" max="1000" value="'+w+'"></label><label>Висота (px)<input id="resourceEditHeight'+r.id+'" class="input" type="number" min="20" max="1000" value="'+h+'"></label></div><div class="resource-edit-actions"><button class="btn primary small" onclick="saveResource('+r.id+')">Зберегти зміни</button><button class="btn secondary small" onclick="toggleResourceEdit('+r.id+')">Скасувати</button></div></div>':"")+'</div>';}).join("")||'<div class="empty">Ресурсів поки немає</div>';const pager=$("resourcePagination");if(!pager)return;if(resources.length<=perPage){pager.innerHTML=resources.length?'<span class="resource-page-summary">Показано '+resources.length+' із '+resources.length+' ресурсів</span>':"";return;}const pages=[];pages.push('<button class="players-page-btn" '+(resourcesCurrentPage===1?'disabled':'')+' onclick="changeResourcePage('+(resourcesCurrentPage-1)+')">‹</button>');for(let page=1;page<=totalPages;page++)pages.push('<button class="players-page-btn '+(page===resourcesCurrentPage?'active':'')+'" '+(page===resourcesCurrentPage?'aria-current="page"':'')+' onclick="changeResourcePage('+page+')">'+page+'</button>');pages.push('<button class="players-page-btn" '+(resourcesCurrentPage===totalPages?'disabled':'')+' onclick="changeResourcePage('+(resourcesCurrentPage+1)+')">›</button>');pager.innerHTML='<span class="resource-page-summary">Показано '+(start+1)+'–'+Math.min(start+perPage,resources.length)+' із '+resources.length+' ресурсів</span><div class="players-page-controls">'+pages.join("")+'</div>';}catch(e){$("resourceList").textContent=e.message;}}
function changeResourcePage(page){resourcesCurrentPage=Number(page)||1;loadResources();}
function toggleResourceEdit(id){const box=$("resourceEdit"+id);if(box)box.classList.toggle("hidden");}
async function saveResource(id){const category=$("resourceEditCategory"+id).value,name=$("resourceEditName"+id).value.trim(),image_url=$("resourceEditImage"+id).value.trim(),image_width=Number($("resourceEditWidth"+id).value),image_height=Number($("resourceEditHeight"+id).value);if(!name){toast("Вкажи назву ресурсу.");return;}try{await api("/resources/"+id,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({category,name,image_url,image_width,image_height})});toast("Ресурс оновлено.");await loadResources();}catch(e){toast(e.message);}}
function toggleResourceForm(){const box=$("resourceFormPanel"),btn=$("toggleResourceFormBtn");if(!box||!btn)return;const opening=box.classList.contains("hidden");box.classList.toggle("hidden");btn.textContent=opening?"Закрити форму":"＋ Додати ресурс";if(opening) $("resourceName").focus();}
function closeSelectPicker(){concealUI("selectPickerModal");window.activeSelectPicker=null;}
function openSelectPicker(select){if(!select||select.disabled||!select.options?.length)return;const modal=$("selectPickerModal"),title=$("selectPickerTitle"),list=$("selectPickerOptions");if(!modal||!list)return;window.activeSelectPicker=select;const label=select.closest(".field")?.querySelector("label")?.textContent||select.getAttribute("aria-label")||"Оберіть варіант";title.textContent=label;list.innerHTML=Array.from(select.options).map((o,i)=>'<button type="button" class="select-picker-option '+(o.disabled?"disabled ":"")+(o.value===select.value?"active":"")+'" data-option-index="'+i+'" '+(o.disabled?"disabled":"")+'><span>'+esc(o.textContent)+'</span>'+(o.value===select.value?'<span class="select-picker-check">✓</span>':"")+'</button>').join("");list.querySelectorAll("[data-option-index]").forEach(btn=>btn.addEventListener("click",()=>{const option=select.options[Number(btn.dataset.optionIndex)];if(!option||option.disabled)return;select.value=option.value;select.dispatchEvent(new Event("input",{bubbles:true}));select.dispatchEvent(new Event("change",{bubbles:true}));closeSelectPicker();}));revealUI(modal);}
document.addEventListener("pointerdown",e=>{const select=e.target.closest("select");if(!select)return;e.preventDefault();e.stopPropagation();openSelectPicker(select);},true);
document.addEventListener("click",e=>{const select=e.target.closest("select");if(!select)return;e.preventDefault();e.stopPropagation();const modal=$("selectPickerModal");if(!modal||modal.classList.contains("hidden")||window.activeSelectPicker!==select)openSelectPicker(select);},true);
document.addEventListener("keydown",e=>{if(e.key==="Escape"){closeSelectPicker();return;}const select=e.target.closest?.("select");if(select&&["Enter"," ","ArrowDown"].includes(e.key)){e.preventDefault();e.stopPropagation();openSelectPicker(select);}} ,true);
function imageReferrerPolicy(url){try{return new URL(url).hostname==="i.imageupload.app"?"no-referrer":"";}catch{return "";}}
let resourceImageCheckTimer=null;function previewResourceImage(){const url=$("resourceImage").value.trim(),box=$("resourceImagePreview"),img=$("resourceImagePreviewImg"),status=$("resourceImagePreviewStatus");if(resourceImageCheckTimer){clearTimeout(resourceImageCheckTimer);resourceImageCheckTimer=null;}if(!url){box.classList.add("hidden");img.onload=null;img.onerror=null;img.removeAttribute("src");return;}box.classList.remove("hidden");status.textContent="Перевіряємо посилання…";img.onload=()=>{if(resourceImageCheckTimer){clearTimeout(resourceImageCheckTimer);resourceImageCheckTimer=null;}box.classList.remove("hidden");status.textContent="Зображення доступне · "+img.naturalWidth+" × "+img.naturalHeight+" px";};img.onerror=()=>{if(resourceImageCheckTimer){clearTimeout(resourceImageCheckTimer);resourceImageCheckTimer=null;}box.classList.remove("hidden");status.textContent="Не вдалося завантажити. Перевір пряме HTTPS-посилання або спробуй інший хостинг.";};img.referrerPolicy=imageReferrerPolicy(url);img.src=url;resourceImageCheckTimer=setTimeout(()=>{resourceImageCheckTimer=null;if(!img.complete||!img.naturalWidth)status.textContent="Сервер зображення не відповів за 15 секунд. Спробуй відкрити посилання окремо або використати інший хостинг.";},15000);}
async function addResource(){const category=$("resourceCategory").value,name=$("resourceName").value.trim(),image_url=$("resourceImage").value.trim(),image_width=Number($("resourceImageWidth").value),image_height=Number($("resourceImageHeight").value);if(!name){toast("Вкажи назву ресурсу.");return;}if(!Number.isInteger(image_width)||image_width<20||image_width>1000||!Number.isInteger(image_height)||image_height<20||image_height>1000){toast("Вкажи ширину й висоту від 20 до 1000 px.");return;}try{await post("/resources",{category,name,image_url,image_width,image_height});resourcesCurrentPage=1;$("resourceName").value="";$("resourceImage").value="";$("resourceImageWidth").value="442";$("resourceImageHeight").value="438";$("resourceImagePreview").classList.add("hidden");toggleResourceForm();await loadResources();toast("Ресурс додано.");}catch(e){toast(e.message);}}
async function deleteResource(id){if(!await ugDialog({title:"Видалити ресурс?",message:"Цей ресурс буде видалено з арени.",confirmText:"Так, видалити",danger:true}))return;try{await api("/resources/"+id,{method:"DELETE"});loadResources();}catch(e){toast(e.message);}}
async function creditWallet(all=false,operation="credit"){
 const gameId=$("walletTargetGameId").value.trim();
 const amount=$("walletCreditAmount").value;
 const reason=$("walletCreditReason").value.trim();
 const isDebit=operation==="debit";
 if(!amount||(!all&&!gameId)){toast(all?"Вкажи кількість монет для масового нарахування.":"Вкажи ігровий ID та кількість монет.");return;}
 if(isDebit&&all){toast("Масове списання недоступне.");return;}
 if(isDebit&&!await ugDialog({title:"Підтвердити списання UG COINS?",message:"З гаманця гравця з ID "+gameId+" буде списано "+Number(amount).toLocaleString("uk-UA")+" UG COINS. Якщо балансу недостатньо, операція не виконається.",confirmText:"Так, списати",danger:true}))return;
 if(all&&!await ugDialog({title:"Нарахувати всім гравцям?",message:"Буде зараховано "+Number(amount).toLocaleString("uk-UA")+" UG COINS кожному акаунту з роллю «Гравець». Операція не має автоматичного скасування.",confirmText:"Так, нарахувати всім",danger:true}))return;
 const buttons=document.querySelectorAll("#ownerWalletAdmin button");
 buttons.forEach(button=>button.disabled=true);
 try{
  const result=await post("/admin/wallet",all?{all:true,amount:Number(amount),reason}:{game_id:gameId,amount:Number(amount),reason,operation});
  if(result.all)toast("Нараховано "+Number(result.amount).toLocaleString("uk-UA")+" UG COINS для "+result.players_count+" гравців.");
  else toast((isDebit?"З гравця "+result.player.nickname+" списано ":"Гравцю "+result.player.nickname+" нараховано ")+Number(result.amount).toLocaleString("uk-UA")+" UG COINS. Баланс: "+Number(result.balance).toLocaleString("uk-UA")+".");
  $("walletTargetGameId").value="";$("walletCreditAmount").value="";$("walletCreditReason").value="";
  await loadPlayers();
  if(currentUser&&String(currentUser.id)===String(result.player?.id))loadWallet();
  else if(all&&currentUser)loadWallet();
 }catch(e){toast(e.message);}
 finally{buttons.forEach(button=>button.disabled=false);}
}
async function creditWalletAll(){return creditWallet(true);}
async function debitWallet(){return creditWallet(false,"debit");}

let giftLetterCounterBound=false;
function updateGiftLetterCounter(){
 const field=$("giftLetterText"),counter=$("giftLetterCounter"),progress=$("giftLetterProgress");
 if(!field||!counter)return;
 const count=field.value.length,formatted=count.toLocaleString("uk-UA").replace(/\u00a0/g," ");
 counter.innerHTML=esc(formatted)+' <i>/</i> 3 000';
 counter.classList.toggle("is-full",count>=3000);
 if(progress)progress.style.width=Math.min(100,count/3000*100)+"%";
}
function showGiftLetterLimitNotice(){
 const notice=$("giftLetterLimitNotice");
 if(!notice||!notice.classList.contains("hidden"))return;
 revealUI(notice);
}
function closeGiftLetterLimitNotice(){
 concealUI("giftLetterLimitNotice");
 $("giftLetterText")?.focus();
}
function bindGiftLetterCounter(){
 if(giftLetterCounterBound)return;
 const field=$("giftLetterText");
 if(!field)return;
 field.addEventListener("input",updateGiftLetterCounter);
 field.addEventListener("beforeinput",event=>{
  if(field.value.length>=3000&&event.inputType?.startsWith("insert")){
   event.preventDefault();
   showGiftLetterLimitNotice();
  }
 });
 field.addEventListener("paste",event=>{
  if(field.value.length>=3000){event.preventDefault();showGiftLetterLimitNotice();}
 });
 field.addEventListener("keydown",event=>{
  if(field.value.length>=3000&&event.key.length===1&&!event.ctrlKey&&!event.metaKey&&!event.altKey){
   event.preventDefault();
   showGiftLetterLimitNotice();
  }
 });
 giftLetterCounterBound=true;
}
function openGiftLetter(){
 if(!currentUser){toast("Увійди в акаунт, щоб подати лист.");return;}
 $("giftNickname").value=currentUser.nickname||"";
 $("giftGameId").value=currentUser.game_id||"";
 $("giftTelegram").value=currentUser.telegram||"";
 $("giftLetterText").value="";
 $("giftLetterLimitNotice")?.classList.add("hidden");
 revealUI("giftLetterModal");
 bindGiftLetterCounter();updateGiftLetterCounter();
 $("giftNickname").focus();
}
function closeGiftLetter(){concealUI("giftLetterModal");}
async function submitGiftLetter(event){
 event?.preventDefault();
 const nickname=$("giftNickname").value.trim(),game_id=$("giftGameId").value.trim(),telegram=$("giftTelegram").value.trim(),letter=$("giftLetterText").value.trim(),button=$("giftLetterSubmitBtn");
 if(letter.length>3000){toast("Лист не може містити більше ніж 3000 символів. Скороти текст і спробуй ще раз.");return;}
 if(nickname.length<2||!game_id||!telegram||letter.length<20){toast("Заповни всі поля, а лист зроби не коротшим за 20 символів.");return;}
 button.disabled=true;
 try{await post("/gifts",{nickname,game_id,telegram,letter});closeGiftLetter();toast("Лист успішно надіслано команді UG NEOF ARENA!");}
 catch(e){toast(e.message);}
 finally{button.disabled=false;}
}
async function toggleAdminGiftLetters(){const panel=$("adminGiftLettersPanel"),button=$("adminGiftLettersToggle");if(!panel)return;const opening=panel.classList.contains("hidden");panel.classList.toggle("hidden",!opening);if(button)button.textContent=opening?"✕ Згорнути листи":"✉ Відкрити листи";if(opening)await loadAdminGiftLetters();}
async function loadAdminGiftLetters(){const list=$("adminGiftLettersList");if(!list)return;list.innerHTML='<div class="empty">Завантаження листів…</div>';try{const d=await api("/gifts"),items=d.gifts||[];$("adminGiftLettersCount").textContent=items.length+" ЛИСТІВ";if(!items.length){list.innerHTML='<div class="empty">Поки що немає поданих листів.</div>';return;}
 list.innerHTML=items.map(item=>{const id=Number(item.id),selected=!!Number(item.winner_selected),reviewed=item.status==="reviewed",date=item.created_at?new Date(String(item.created_at).replace(" ","T")+"Z").toLocaleString("uk-UA"):"";return '<article class="admin-gift-letter-card"><div class="admin-gift-letter-summary"><div class="admin-gift-letter-number">№'+id+'</div><div class="admin-gift-letter-player"><b>'+esc(item.nickname)+'</b><span>ІГРОВИЙ ID · '+esc(item.game_id)+'</span></div><div class="admin-gift-letter-badges">'+(selected?'<span class="gift-letter-status winner-selected">ПЕРЕМОЖЕЦЬ</span>':reviewed?'<span class="gift-letter-status reviewed">ОПРАЦЬОВАНО</span>':'<span class="gift-letter-status new">НОВИЙ</span>')+'</div><button class="btn secondary small admin-gift-expand" type="button" onclick="toggleAdminGiftLetter('+id+')">Розгорнути⌄</button></div><div class="admin-gift-letter-details hidden" id="adminGiftLetterDetails'+id+'"><div class="admin-gift-letter-text">'+esc(item.letter)+'</div><div class="admin-gift-letter-contact"><span>TELEGRAM ДЛЯ ЗВ’ЯЗКУ</span><b>'+esc(item.telegram)+'</b></div><div class="admin-gift-letter-date">'+esc(date)+'</div><div class="admin-gift-letter-actions"><button class="btn '+(selected?"secondary":"primary")+' small" type="button" onclick="toggleGiftWinner('+id+','+(selected?"false":"true")+')">'+(selected?"Зняти статус переможця":"🏆 Вибрати переможцем")+'</button>'+(reviewed?'':'<button class="btn secondary small" type="button" onclick="markAdminGiftReviewed('+id+')">Позначити опрацьованим</button>')+'<button class="btn danger small" type="button" onclick="deleteGiftLetter('+id+')">🗑 Видалити лист</button>'+'</div></div></article>';}).join("");
 }catch(e){list.innerHTML='<div class="empty">'+esc(e.message)+'</div>';}}
function toggleAdminGiftLetter(id){const details=$("adminGiftLetterDetails"+id);if(!details)return;const opening=details.classList.contains("hidden");details.classList.toggle("hidden",!opening);const button=details.parentElement?.querySelector(".admin-gift-expand");if(button)button.textContent=opening?"Згорнути⌃":"Розгорнути⌄";}
async function toggleGiftWinner(id,selected){const choose=selected===true||selected==="true";try{await api("/gifts/"+id,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({winner_selected:choose})});toast(choose?"Переможця обрано! Під час наступного входу він побачить привітання.":"Статус переможця знято.");await loadAdminGiftLetters();}catch(e){toast(e.message);}}
let pendingGiftDeleteId=null;
function deleteGiftLetter(id){
 const card=$("adminGiftLetterDetails"+id)?.closest(".admin-gift-letter-card");
 const nickname=card?.querySelector(".admin-gift-letter-player b")?.textContent||"цей лист";
 pendingGiftDeleteId=Number(id);
 $("giftDeleteLetterName").textContent=nickname+" · лист №"+id;
 $("giftDeleteModal").classList.remove("hidden");
}
function closeGiftDeleteModal(){pendingGiftDeleteId=null;concealUI("giftDeleteModal");}
async function confirmGiftLetterDelete(){
 const id=pendingGiftDeleteId;if(!id)return;
 const button=$("giftDeleteConfirmBtn");button.disabled=true;
 try{await api("/gifts/"+id,{method:"DELETE"});closeGiftDeleteModal();toast("Лист №"+id+" видалено.");await loadAdminGiftLetters();}
 catch(e){toast(e.message||"Не вдалося видалити лист.");}
 finally{button.disabled=false;}
}
async function markAdminGiftReviewed(id){try{await api("/gifts/"+id,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({status:"reviewed"})});toast("Лист позначено як опрацьований.");await loadAdminGiftLetters();}catch(e){toast(e.message);}}
let winnerConfettiMounted=false,winnerNoticeCheckInFlight=false,winnerNoticeShown=false;
async function checkWinnerAnnouncement(){
 if(!currentUser||winnerNoticeCheckInFlight||winnerNoticeShown)return;
 winnerNoticeCheckInFlight=true;
 try{
  let data=null,lastError=null;
  for(let attempt=0;attempt<4;attempt++){
   try{data=await api("/me/winner-notice",{cache:"no-store"});break;}
   catch(error){lastError=error;if(error.status===401||error.status===403)break;if(attempt<3)await new Promise(resolve=>setTimeout(resolve,700*(attempt+1)));}
  }
  if(!data){if(lastError)console.warn("Перевірка привітання переможця не вдалася:",lastError);return;}
  const winner=data.winner;
  if(!winner)return;
  const modal=$("winnerAnnouncement"),name=$("winnerAnnouncementName"),number=$("winnerAnnouncementNumber");
  if(!modal||!name||!number)return;
  name.textContent=currentUser?.nickname||"Гравець";
  number.textContent="ТВІЙ ЛИСТ №"+Number(winner.id)+" · ОБРАНО ПЕРЕМОЖЦЕМ";
  modal.classList.remove("hidden");
  document.body.classList.add("winner-announcement-open");
  winnerNoticeShown=true;
  launchWinnerConfetti();
 }finally{winnerNoticeCheckInFlight=false;}
}
function launchWinnerConfetti(){const layer=$("winnerConfetti");if(!layer||winnerConfettiMounted)return;winnerConfettiMounted=true;const colors=["#53d8ff","#78f0c0","#ffd36b","#ff78ad","#a98bff","#ffffff"];for(let i=0;i<105;i++){const piece=document.createElement("i");piece.className="winner-confetti-piece";piece.style.left=(Math.random()*100)+"%";piece.style.setProperty("--confetti-x",((Math.random()-.5)*260)+"px");piece.style.setProperty("--confetti-rotate",(Math.random()*900-450)+"deg");piece.style.setProperty("--confetti-duration",(2.8+Math.random()*3.8)+"s");piece.style.setProperty("--confetti-delay",(Math.random()*1.7)+"s");piece.style.setProperty("--confetti-color",colors[i%colors.length]);piece.style.setProperty("--confetti-shape",i%3===0?"50%":"2px");layer.appendChild(piece);}}
async function acknowledgeWinnerAnnouncement(){const button=$("winnerAnnouncementConfirm");if(button)button.disabled=true;try{await api("/me/winner-notice/ack",{method:"POST"});$("winnerAnnouncement").classList.add("hidden");document.body.classList.remove("winner-announcement-open");if(button)button.disabled=false;}catch(e){if(button)button.disabled=false;toast(e.message||"Не вдалося підтвердити перегляд привітання.");}}
async function loadAdmin(){await Promise.all([loadPlayers(),loadTournaments(),loadResources(),loadStats(),loadAdminSupportTickets()]);$("adminSummary").textContent="У системі "+players.length+" гравців. Турнірів: "+tournaments.length+".";if(!$("adminGiftLettersPanel")?.classList.contains("hidden"))await loadAdminGiftLetters();if(currentUser?.role==="owner"){await loadPasswordResetRequests();if(!passwordResetAdminPoller)passwordResetAdminPoller=setInterval(()=>{if(!document.hidden&&currentUser?.role==="owner"&&$("page-control")?.classList.contains("active"))loadPasswordResetRequests();},30000);}}

const supportCategories={game:"Гра і сервер",wallet:"Гаманець та UG COINS",tournaments:"Турніри та матчі",account:"Акаунт і профіль",player_report:"Скарга на гравця",other:"Інше питання"};
const supportStatuses={open:"Відкрито",in_progress:"В роботі",waiting_user:"Чекає на тебе",closed:"Закрито"};
function supportDate(value){if(!value)return"";const d=new Date(String(value).replace(" ","T")+"Z");return Number.isNaN(d.getTime())?"":d.toLocaleString("uk-UA",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"});}
function supportTicketCard(t,admin=false){
 const id=Number(t.id),status=t.status||"open",unread=Number(admin?t.admin_unread:t.user_unread)>0;
 return '<button type="button" class="support-ticket-row '+(unread?"has-unread":"")+'" onclick="openSupportTicket('+id+')"><span class="support-ticket-mark">#UG-'+(id+1000)+'</span><span class="support-ticket-main"><b>'+esc(t.subject)+'</b><small>'+(admin?esc(t.nickname||"Гравець")+" · ":"")+esc(supportCategories[t.category]||t.category)+' · '+esc(supportDate(t.updated_at||t.created_at))+'</small></span><span class="support-ticket-status status-'+esc(status)+'">'+esc(supportStatuses[status]||status)+'</span>'+(unread?'<i class="support-unread-dot" aria-label="Нова відповідь"></i>':"")+'</button>';
}
function openSupportPlayerLookup(){
 if(!isAdmin())return;
 $("supportPlayerLookupQuery").value="";
 $("supportPlayerLookupResults").innerHTML='<div class="support-empty-state"><span>⌕</span><b>Знайди гравця</b><p>Усі його звернення з’являться тут.</p></div>';
 revealUI("supportPlayerLookupModal");
 setTimeout(()=>$("supportPlayerLookupQuery").focus(),50);
}
function closeSupportPlayerLookup(){concealUI("supportPlayerLookupModal");}
async function searchSupportPlayerTickets(event){
 event?.preventDefault();if(!isAdmin())return;
 const query=$("supportPlayerLookupQuery").value.trim(),results=$("supportPlayerLookupResults");
 if(query.length<2){toast("Введи щонайменше 2 символи.");return;}
 results.innerHTML='<div class="empty">Шукаємо гравця…</div>';
 try{
  const d=await api("/support/player-tickets?query="+encodeURIComponent(query));
  if(!d.player){results.innerHTML='<div class="support-empty-state"><span>⌕</span><b>Гравця не знайдено</b><p>Перевір правильність ніку або ID.</p></div>';return;}
  const p=d.player,tickets=d.tickets||[];
  results.innerHTML='<div class="support-player-result-head"><div><b>'+esc(p.nickname)+'</b><span>Ігровий ID: '+esc(p.game_id)+' · ID акаунта: '+esc(p.id)+'</span></div><span class="tag">'+tickets.length+' ТІКЕТІВ</span></div>'+(tickets.length?tickets.map(t=>supportTicketCard({...t,nickname:p.nickname},true)).join(""):'<div class="support-empty-state"><span>✓</span><b>У гравця ще немає тікетів</b><p>Коли гравець створить звернення, воно з’явиться тут.</p></div>');
 }catch(e){results.innerHTML='<div class="empty">'+esc(e.message)+'</div>';}
}
async function loadSupportTickets(){
 const lookupButton=$("supportPlayerLookupBtn");if(lookupButton)lookupButton.classList.toggle("hidden",!isAdmin());
 const list=$("supportMyTickets");if(!list)return;list.innerHTML='<div class="empty">Завантаження звернень…</div>';
 try{const d=await api("/support/tickets");const items=d.tickets||[];$("supportTicketCount").textContent=items.length+" ЗВЕРНЕНЬ";list.innerHTML=items.length?items.map(t=>supportTicketCard(t,false)).join(""):'<div class="support-empty-state"><span>✉</span><b>Тут поки порожньо</b><p>Створи перший тікет — команда UG NEOF ARENA допоможе розібратися.</p></div>';await loadSupportNotifications();}
 catch(e){list.innerHTML='<div class="empty">'+esc(e.message)+'</div>';}
}
async function loadAdminSupportTickets(){
 const list=$("adminSupportTickets");if(!list||!isAdmin())return;list.innerHTML='<div class="empty">Завантаження тікетів…</div>';
 try{const status=$("adminSupportStatusFilter")?.value||"",category=$("adminSupportCategoryFilter")?.value||"",query=new URLSearchParams();if(status)query.set("status",status);if(category)query.set("category",category);const d=await api("/support/tickets"+(query.size?"?"+query.toString():""));const items=d.tickets||[];$("adminSupportCount").textContent=items.length+" ТІКЕТІВ";list.innerHTML=items.length?items.map(t=>supportTicketCard(t,true)).join(""):'<div class="support-empty-state"><span>✓</span><b>Звернень не знайдено</b><p>Спробуй змінити фільтри або онови список.</p></div>';await loadSupportNotifications();}
 catch(e){list.innerHTML='<div class="empty">'+esc(e.message)+'</div>';}
}
async function createSupportTicket(event){
 event?.preventDefault();const category=$("supportCategory").value,subject=$("supportSubject").value.trim(),description=$("supportDescription").value.trim(),button=$("supportCreateBtn");if(subject.length<4||description.length<10){toast("Заповни тему й детально опиши проблему.");return;}button.disabled=true;button.classList.add("is-sending");button.setAttribute("aria-busy","true");
 try{const d=await post("/support/tickets",{category,subject,description});$("supportCreateForm").reset();toast("Тікет #UG-"+(d.ticket_number||d.id+1000)+" створено. Адміністрація вже може його переглянути.");await loadSupportTickets();await openSupportTicket(d.id);}
 catch(e){toast(e.message);}
 finally{button.disabled=false;button.classList.remove("is-sending");button.removeAttribute("aria-busy");}
}
function renderSupportConversation(data){
 const t=data.ticket,box=$("supportTicketMessages"),wasNearBottom=box.scrollHeight-box.scrollTop-box.clientHeight<90;currentSupportTicket=t;
 $("supportTicketModalTitle").textContent="#UG-"+(Number(t.id)+1000)+" · "+t.subject;
 $("supportTicketModalMeta").textContent=(supportCategories[t.category]||t.category)+" · "+(supportStatuses[t.status]||t.status)+" · "+(t.nickname||currentUser?.nickname||"");
 const messages=data.messages||[],signature=messages.map(m=>m.id).join(",");
 if(box.dataset.signature!==signature){box.dataset.signature=signature;box.innerHTML=messages.map(m=>'<article class="support-message '+(Number(m.user_id)===Number(currentUser.id)?"own":"")+'"><div class="support-message-head"><b>'+esc(m.nickname)+'</b><span>'+(m.role==="owner"||m.role==="deputy"?"ПІДТРИМКА":"ГРАВЕЦЬ")+' · '+esc(supportDate(m.created_at))+'</span></div><p>'+esc(m.message).replaceAll(String.fromCharCode(10),"<br>")+'</p></article>').join("")||'<div class="empty">Повідомлень поки немає.</div>';if(wasNearBottom)box.scrollTop=box.scrollHeight;}
 const actions=$("supportTicketAdminActions"),reply=$("supportReplyForm");actions.innerHTML="";actions.classList.toggle("hidden",!isAdmin()||t.status==="closed");
 if(isAdmin()&&t.status!=="closed")actions.innerHTML="<button class=\"btn secondary small\" onclick=\"setSupportTicketStatus(\'in_progress\')\">Взяти в роботу</button><button class=\"btn secondary small\" onclick=\"setSupportTicketStatus(\'waiting_user\')\">Потрібна відповідь гравця</button><button class=\"btn danger small\" onclick=\"setSupportTicketStatus(\'closed\')\">Закрити тікет</button>";
 reply.classList.toggle("hidden",t.status==="closed");if(t.status==="closed"&&!box.querySelector(".support-closed-note"))box.insertAdjacentHTML("beforeend",'<div class="support-closed-note">Цей тікет закрито. Якщо проблема залишилася — створи нове звернення.</div>');if(t.status!=="closed")box.querySelector(".support-closed-note")?.remove();
}
async function refreshSupportConversation(silent=true){if(!currentSupportTicketId)return;try{const d=await api("/support/tickets/"+currentSupportTicketId);if(!currentSupportTicketId)return;renderSupportConversation(d);if(isAdmin())loadAdminSupportTickets();else loadSupportTickets();await loadSupportNotifications();}catch(e){if(!silent)toast(e.message);}}
async function openSupportTicket(id){currentSupportTicketId=Number(id);$("supportTicketMessages").dataset.signature="";$("supportTicketMessages").innerHTML='<div class="empty">Завантаження переписки…</div>';revealUI("supportTicketModal");if(supportConversationPoller)clearInterval(supportConversationPoller);await refreshSupportConversation(false);supportConversationPoller=setInterval(()=>{if(!document.hidden)refreshSupportConversation(true);},10000);}
function closeSupportTicket(){if(supportConversationPoller){clearInterval(supportConversationPoller);supportConversationPoller=null;}concealUI("supportTicketModal");currentSupportTicketId=null;currentSupportTicket=null;if(isAdmin()&&$("page-control")?.classList.contains("active"))loadAdminSupportTickets();else if($("page-support")?.classList.contains("active"))loadSupportTickets();}
async function sendSupportMessage(event){event?.preventDefault();if(!currentSupportTicketId)return;const field=$("supportReplyText"),message=field.value.trim(),button=$("supportReplyBtn"),ticketId=currentSupportTicketId;if(!message)return;button.disabled=true;button.classList.add("is-sending");button.setAttribute("aria-busy","true");field.disabled=true;try{await post("/support/tickets/"+ticketId+"/messages",{message});if(currentSupportTicketId!==ticketId)return;if(field.value.trim()===message)field.value="";await refreshSupportConversation(true);toast("Відповідь надіслано.");}catch(e){toast(e.message);}finally{button.disabled=false;button.classList.remove("is-sending");button.removeAttribute("aria-busy");field.disabled=false;field.focus();}}
async function setSupportTicketStatus(status){
 if(!currentSupportTicketId)return;try{await api("/support/tickets/"+currentSupportTicketId,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({status})});toast("Статус тікета оновлено.");await openSupportTicket(currentSupportTicketId);loadAdminSupportTickets();}
 catch(e){toast(e.message);}
}
async function loadSupportNotifications(){
 if(!currentUser)return;try{const d=await api("/support/notifications"),count=Number(d.count||0);for(const id of ["supportNavBadge","adminSupportNavBadge"]){const el=$(id);if(el){el.textContent=count>99?"99+":String(count);el.classList.toggle("hidden",count<=0);}}}catch(e){console.warn("Support notifications:",e);}
}
function startSupportNotificationPolling(){if(supportNotificationPoller)clearInterval(supportNotificationPoller);loadSupportNotifications();supportNotificationPoller=setInterval(()=>{if(!document.hidden)loadSupportNotifications();},30000);}

function toggleRolePicker(){
 const menu=$("roleValueMenu"),button=$("roleValueMobile");if(!menu||!button)return;
 const opening=menu.classList.contains("hidden");menu.classList.toggle("hidden",!opening);button.setAttribute("aria-expanded",String(opening));
}
function chooseRolePicker(option){
 const value=option?.dataset.roleChoice;if(!["deputy","player"].includes(value))return;
 const select=$("roleValue"),button=$("roleValueMobile"),menu=$("roleValueMenu");select.value=value;
 button.innerHTML=(value==="deputy"?"Заступник":"Гравець")+' <span>⌄</span>';
 menu.querySelectorAll("[data-role-choice]").forEach(item=>{const active=item.dataset.roleChoice===value;item.setAttribute("aria-selected",String(active));item.querySelector("span").textContent=active?"✓":"";});
 menu.classList.add("hidden");button.setAttribute("aria-expanded","false");
}
async function setRole(){try{await api("/admin/players",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({game_id:$("roleUserId").value.trim(),role:$("roleValue").value})});toast("Роль оновлено.");$("roleUserId").value="";loadPlayers();}catch(e){toast(e.message);}}
window.openSupportPlayerLookup=openSupportPlayerLookup;window.closeSupportPlayerLookup=closeSupportPlayerLookup;window.searchSupportPlayerTickets=searchSupportPlayerTickets;window.loadAdminSupportTickets=loadAdminSupportTickets;window.createSupportTicket=createSupportTicket;window.openSupportTicket=openSupportTicket;window.closeSupportTicket=closeSupportTicket;window.sendSupportMessage=sendSupportMessage;window.setSupportTicketStatus=setSupportTicketStatus;window.loadSupportTickets=loadSupportTickets;window.openGiftLetter=openGiftLetter;window.closeGiftLetter=closeGiftLetter;window.closeGiftLetterLimitNotice=closeGiftLetterLimitNotice;window.submitGiftLetter=submitGiftLetter;window.markGiftLetterReviewed=markAdminGiftReviewed;window.toggleAdminGiftLetters=toggleAdminGiftLetters;window.toggleAdminGiftLetter=toggleAdminGiftLetter;window.toggleGiftWinner=toggleGiftWinner;window.markAdminGiftReviewed=markAdminGiftReviewed;window.deleteGiftLetter=deleteGiftLetter;window.acknowledgeWinnerAnnouncement=acknowledgeWinnerAnnouncement;window.showRegister=showRegister;window.showLogin=showLogin;window.showForgotPassword=showForgotPassword;window.showLoginFromReset=showLoginFromReset;window.requestPasswordReset=requestPasswordReset;window.completePasswordReset=completePasswordReset;window.decidePasswordReset=decidePasswordReset;window.logout=logout;window.go=go;window.goByName=goByName;window.renderPlayers=renderPlayers;window.searchPlayers=searchPlayers;window.changePlayersPage=changePlayersPage;window.createTournament=createTournament;window.closeCreateTournament=closeCreateTournament;window.submitTournamentCreate=submitTournamentCreate;window.openTournamentRegistration=openTournamentRegistration;window.closeTournamentRegistration=closeTournamentRegistration;window.submitTournamentRegistration=submitTournamentRegistration;window.openTournament=openTournament;window.roulette=roulette;window.openBattle=openBattle;window.closeBattle=closeBattle;window.startBattleRoulette=startBattleRoulette;window.spinBattleResources=spinBattleResources;window.applyBattleSkin=applyBattleSkin;window.chooseBattleSkinGender=chooseBattleSkinGender;window.closeSelectPicker=closeSelectPicker;window.recordBattleRound=recordBattleRound;window.openMatch=openMatch;window.saveRound=saveRound;window.sendMatchMessage=sendMatchMessage;window.addResource=addResource;window.changeResourcePage=changeResourcePage;window.toggleResourceForm=toggleResourceForm;window.toggleResourceEdit=toggleResourceEdit;window.saveResource=saveResource;window.previewResourceImage=previewResourceImage;window.deleteResource=deleteResource;window.setRole=setRole;window.creditWallet=creditWallet;window.creditWalletAll=creditWalletAll;window.debitWallet=debitWallet;window.toast=toast;

const fortuneWheelPrizes=[
 {name:"350 000 грн",label:"350K грн",weight:40,color:"#183b60"},
 {name:"750 000 грн",label:"750K грн",weight:25,color:"#21496f"},
 {name:"900 000 грн",label:"900K грн",weight:15,color:"#294f76"},
 {name:"15 UG coin",label:"15 UG",weight:5,color:"#173653"},
 {name:"50 UG coin",label:"50 UG",weight:4,color:"#244568"},
 {name:"100 UG coin",label:"100 UG",weight:3,color:"#1b3d5d"},
 {name:"Бронежилети · 10 шт.",label:"10 бронеж.",weight:3,color:"#315675"},
 {name:"5 000 000 грн",label:"5 млн грн",weight:2,color:"#203f63"},
 {name:"Джекпот · VIP статус",label:"VIP",weight:1,color:"#365b78"},
 {name:"+20% до шансу в розіграші",label:"+20% шанс",weight:2,color:"#17344f"}
];
let fortuneWheelBusy=false;let fortuneWheelRotation=0;
function renderFortuneWheel(){
 const wheel=$("fortuneWheelLarge");
 if(!wheel||wheel.dataset.prizesReady)return;
 const slice=360/fortuneWheelPrizes.length,stops=[];
 fortuneWheelPrizes.forEach((prize,index)=>{
  const a=index*slice,b=(index+1)*slice;
  stops.push(prize.color+" "+a.toFixed(3)+"deg "+b.toFixed(3)+"deg");
  const mid=(a+b)/2,rad=mid*Math.PI/180;
  const label=document.createElement("span");label.className="fortune-wheel-sector-label";
  label.dataset.sectorIndex=String(index);
  label.textContent=prize.label||prize.name;label.title=prize.name;
  label.style.left=(50+Math.sin(rad)*31)+"%";
  label.style.top=(50-Math.cos(rad)*31)+"%";
  const initialReadable=mid>90&&mid<270?mid-180:mid;
  label.style.setProperty("--label-rotation",initialReadable+"deg");
  wheel.appendChild(label);
 });
 wheel.style.background="conic-gradient(from 0deg,"+stops.join(",")+")";
 const glow=document.createElement("span");glow.className="fortune-wheel-winning-sector";glow.setAttribute("aria-hidden","true");wheel.prepend(glow);
 wheel.dataset.prizesReady="1";
}
let fortuneWheelCooldownUntil=0,fortuneWheelCooldownTimer=null,fortuneWheelBalance=0;
function updateFortuneWheelCountdown(){
 const free=$("fortuneWheelSpinBtn"),note=$("fortuneWheelAvailability");
 if(!free||!note||!fortuneWheelCooldownUntil)return;
 const remaining=Math.max(0,Math.ceil((fortuneWheelCooldownUntil-Date.now())/1000));
 if(remaining<=0){
  free.disabled=false;free.innerHTML="<span>✦</span> БЕЗКОШТОВНО <span>✦</span>";
  note.textContent="Безкоштовне обертання вже доступне! Баланс: "+fortuneWheelBalance.toLocaleString("uk-UA")+" UG COIN.";
  fortuneWheelCooldownUntil=0;
  if(fortuneWheelCooldownTimer){clearInterval(fortuneWheelCooldownTimer);fortuneWheelCooldownTimer=null;}
  return;
 }
 free.disabled=true;free.innerHTML="БЕЗКОШТОВНО · ОЧІКУВАННЯ";
 note.textContent="Наступне безкоштовне обертання через "+formatWheelCooldown(remaining)+". Баланс: "+fortuneWheelBalance.toLocaleString("uk-UA")+" UG COIN.";
}
async function loadFortuneWheelWins(){
 const list=$("fortuneWheelWinsList");if(!list)return;
 list.innerHTML='<div class="empty">Завантаження списку…</div>';
 try{
  const d=await api("/fortune-wheel/wins");
  const wins=d.wins||[];
  list.innerHTML=wins.length?wins.map((win,index)=>{
   const date=win.created_at?new Date(win.created_at.replace(" ","T")+"Z").toLocaleString("uk-UA",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}):"";
   const type=win.spin_type==="paid"?"ЗА UG COIN":"БЕЗКОШТОВНО";
   return '<article class="fortune-wheel-win"><span class="fortune-wheel-win-rank">'+String(index+1).padStart(2,"0")+'</span><div class="fortune-wheel-win-info"><span>'+esc(win.prize_name)+'</span><small>'+esc(date)+'</small></div><span class="fortune-wheel-win-type">'+type+'</span></article>';
  }).join(""):'<div class="empty">Тут поки немає твоїх виграшів.</div>';
 }catch(e){list.innerHTML='<div class="empty">'+esc(e.message)+'</div>';}
}
function toggleFortuneWheelWins(force){
 const modal=$("fortuneWheelWinsModal"),button=$("fortuneWheelWinsToggle");if(!modal||!button)return;
 const opening=typeof force==="boolean"?force:modal.classList.contains("hidden");
 if(opening)revealUI(modal);else concealUI(modal);button.setAttribute("aria-expanded",String(opening));
 if(opening)loadFortuneWheelWins();
}
window.toggleFortuneWheelWins=toggleFortuneWheelWins;
async function loadFortuneWheelStatus(){
 try{
  const d=await api("/fortune-wheel");
  const free=$("fortuneWheelSpinBtn"),paid=$("fortuneWheelPaidBtn"),note=$("fortuneWheelAvailability");
  if(!free||!paid||!note)return;
  free.classList.remove("hidden");paid.classList.toggle("hidden",!!d.is_admin);
  fortuneWheelBalance=Number(d.balance)||0;
  if(fortuneWheelCooldownTimer){clearInterval(fortuneWheelCooldownTimer);fortuneWheelCooldownTimer=null;}
  if(d.is_admin){fortuneWheelCooldownUntil=0;free.disabled=false;free.innerHTML="<span>✦</span> SPIN БЕЗ ОБМЕЖЕНЬ <span>✦</span>";note.textContent="Для адміністрації обертання без обмежень.";}
  else{
   paid.disabled=fortuneWheelBalance<150;
   paid.innerHTML="SPIN ЗА 150 UG COIN";
   if(d.free_available){fortuneWheelCooldownUntil=0;free.disabled=false;free.innerHTML="<span>✦</span> БЕЗКОШТОВНО <span>✦</span>";note.textContent="Безкоштовне обертання доступне! Баланс: "+fortuneWheelBalance.toLocaleString("uk-UA")+" UG COIN.";}
   else{
    fortuneWheelCooldownUntil=Date.now()+Math.max(0,Number(d.cooldown_seconds)||0)*1000;
    updateFortuneWheelCountdown();
    fortuneWheelCooldownTimer=window.setInterval(updateFortuneWheelCountdown,250);
   }
  }
 }catch(e){const note=$("fortuneWheelAvailability");if(note)note.textContent=e.message;}
}
function formatWheelCooldown(seconds){
 const s=Math.max(0,Math.floor(Number(seconds)||0)),h=Math.floor(s/3600),m=Math.floor((s%3600)/60),r=s%60;
 return [h,m,r].map(v=>String(v).padStart(2,"0")).join(":");
}
let fortuneAudioContext=null,fortuneTickTimer=null,fortuneSpinDrone=null,fortuneNoiseBuffer=null;
function getFortuneAudio(){
 try{
  const AudioCtx=window.AudioContext||window.webkitAudioContext;
  if(!AudioCtx)return null;
  if(!fortuneAudioContext)fortuneAudioContext=new AudioCtx();
  if(fortuneAudioContext.state==="suspended")fortuneAudioContext.resume();
  return fortuneAudioContext;
 }catch(e){return null;}
}
function getFortuneNoise(ctx){
 if(fortuneNoiseBuffer)return fortuneNoiseBuffer;
 const length=Math.floor(ctx.sampleRate*1.5),buffer=ctx.createBuffer(1,length,ctx.sampleRate),data=buffer.getChannelData(0);
 for(let i=0;i<length;i++)data[i]=(Math.random()*2-1)*(.75+Math.random()*.25);
 fortuneNoiseBuffer=buffer;return buffer;
}
function playFortuneTone(freq=700,duration=.1,volume=.05,type="sine",endFreq=null){
 const ctx=getFortuneAudio();if(!ctx)return;
 try{
  const osc=ctx.createOscillator(),gain=ctx.createGain(),now=ctx.currentTime;
  osc.type=type;osc.frequency.setValueAtTime(freq,now);
  if(endFreq!==null)osc.frequency.exponentialRampToValueAtTime(Math.max(1,endFreq),now+duration);
  gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(volume,now+.008);
  gain.gain.exponentialRampToValueAtTime(.0001,now+duration);
  osc.connect(gain);gain.connect(ctx.destination);osc.start(now);osc.stop(now+duration+.02);
 }catch(e){}
}
function playFortuneTick(index){
 const ctx=getFortuneAudio();if(!ctx)return;
 try{
  const now=ctx.currentTime,source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
  source.buffer=getFortuneNoise(ctx);filter.type="bandpass";filter.frequency.setValueAtTime(1500+(index%3)*450,now);filter.Q.value=1.8;
  gain.gain.setValueAtTime(.0001,now);gain.gain.linearRampToValueAtTime(.085,now+.003);gain.gain.exponentialRampToValueAtTime(.0001,now+.045);
  source.connect(filter);filter.connect(gain);gain.connect(ctx.destination);source.start(now,Math.random()*.7,.05);
  const click=ctx.createOscillator(),cg=ctx.createGain();click.type="triangle";click.frequency.setValueAtTime(240+(index%4)*35,now);click.frequency.exponentialRampToValueAtTime(75,now+.035);
  cg.gain.setValueAtTime(.035,now);cg.gain.exponentialRampToValueAtTime(.0001,now+.04);click.connect(cg);cg.connect(ctx.destination);click.start(now);click.stop(now+.045);
 }catch(e){}
}
function startFortuneWheelSound(){
 stopFortuneWheelSound();
 const ctx=getFortuneAudio();if(!ctx)return;
 try{
  const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain(),now=ctx.currentTime;
  source.buffer=getFortuneNoise(ctx);source.loop=true;filter.type="lowpass";filter.frequency.setValueAtTime(180,now);filter.frequency.exponentialRampToValueAtTime(2400,now+1.4);filter.frequency.exponentialRampToValueAtTime(420,now+5.75);filter.Q.value=.7;
  gain.gain.setValueAtTime(.0001,now);gain.gain.linearRampToValueAtTime(.075,now+.45);gain.gain.setValueAtTime(.052,now+3.8);gain.gain.linearRampToValueAtTime(.0001,now+5.75);
  source.connect(filter);filter.connect(gain);gain.connect(ctx.destination);source.start(now);source.stop(now+5.8);fortuneSpinDrone=source;
 }catch(e){}
 let tick=0;
 const gaps=[55,60,65,70,75,80,85,90,95,100,110,120,130,140,150,160,175,190,205,220,240,260,280,300,320,340,360,390,420,450];
 const next=()=>{
  if(tick>=gaps.length)return;
  playFortuneTick(tick);
  const delay=gaps[tick++];fortuneTickTimer=window.setTimeout(next,delay);
 };
 next();
}
function stopFortuneWheelSound(){
 if(fortuneTickTimer){clearTimeout(fortuneTickTimer);fortuneTickTimer=null;}
 if(fortuneSpinDrone){try{fortuneSpinDrone.stop();}catch(e){}fortuneSpinDrone=null;}
}
function playFortuneRewardSound(){
 stopFortuneWheelSound();
 const ctx=getFortuneAudio();if(!ctx)return;
 try{
  const now=ctx.currentTime,source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
  source.buffer=getFortuneNoise(ctx);filter.type="lowpass";filter.frequency.setValueAtTime(950,now);filter.frequency.exponentialRampToValueAtTime(110,now+.48);
  gain.gain.setValueAtTime(.0001,now);gain.gain.linearRampToValueAtTime(.22,now+.012);gain.gain.exponentialRampToValueAtTime(.0001,now+.52);
  source.connect(filter);filter.connect(gain);gain.connect(ctx.destination);source.start(now,0,.55);
  playFortuneTone(92,.42,.11,"sine",42);
  [{t:.08,f:784},{t:.2,f:1046.5},{t:.34,f:1318.5},{t:.49,f:1568}].forEach(n=>window.setTimeout(()=>{playFortuneTone(n.f,.55,.035,"sine",n.f*.99);playFortuneTone(n.f*2,.32,.012,"triangle",n.f*1.96);},n.t*1000));
 }catch(e){}
}
async function spinFortuneWheel(mode="free"){
 const wheel=$("fortuneWheelLarge"),button=$("fortuneWheelSpinBtn"),paidButton=$("fortuneWheelPaidBtn"),result=$("fortuneWheelResult");
 if(!wheel||!button||fortuneWheelBusy)return;
 renderFortuneWheel();getFortuneAudio();fortuneWheelBusy=true;button.disabled=true;if(paidButton)paidButton.disabled=true;
 const originalText=button.innerHTML;button.innerHTML="<span>✦</span> КРУТИТЬСЯ… <span>✦</span>";
 result.classList.remove("is-result","reward-pop");wheel.classList.remove("has-winning-sector");result.textContent="Колесо обирає твій сектор…";
 try{
  const spin=await post("/fortune-wheel",{mode});
  const sector=Number(spin.prize_index);
  if(!Number.isInteger(sector)||sector<0||sector>=fortuneWheelPrizes.length)throw Error("Сервер повернув некоректний результат.");
  const slice=360/fortuneWheelPrizes.length,mid=(sector+.5)*slice;
  wheel.style.setProperty("--winner-sector-start",(sector*slice)+"deg");
  const current=((fortuneWheelRotation%360)+360)%360,targetAngle=(360-mid)%360,delta=(targetAngle-current+360)%360;
  const startRotation=fortuneWheelRotation;fortuneWheelRotation=startRotation+360*7+delta;
  const finalAngle=((fortuneWheelRotation%360)+360)%360;
  wheel.querySelectorAll(".fortune-wheel-sector-label").forEach(label=>{
   const index=Number(label.dataset.sectorIndex),middle=(index+.5)*slice,screenAngle=((middle+finalAngle)%360+360)%360;
   const upright=screenAngle>90&&screenAngle<270?screenAngle-180:screenAngle;
   label.style.setProperty("--label-rotation",(upright-finalAngle)+"deg");
  });
  wheel.getAnimations().forEach(animation=>animation.cancel());
  wheel.classList.add("has-spun","is-spinning");
  wheel.style.animation="none";
  wheel.style.transition="none";
  wheel.style.setProperty("--fortune-current",startRotation+"deg");
  wheel.style.transform="rotate("+startRotation+"deg)";
  void wheel.offsetWidth;
  startFortuneWheelSound();
  const spinAnimation=wheel.animate(
   [{transform:"rotate("+startRotation+"deg)"},{transform:"rotate("+fortuneWheelRotation+"deg)"}],
   {duration:5800,easing:"cubic-bezier(.12,.72,.12,1)",fill:"forwards"}
  );
  window.setTimeout(async()=>{
   wheel.classList.remove("is-spinning");
   wheel.style.setProperty("--fortune-current",fortuneWheelRotation+"deg");
   wheel.style.transform="rotate("+fortuneWheelRotation+"deg)";
   wheel.getAnimations().forEach(animation=>{animation.finish();animation.cancel();});
   stopFortuneWheelSound();playFortuneRewardSound();wheel.classList.add("has-winning-sector");
   result.textContent="Випало: "+fortuneWheelPrizes[sector].name;
   result.classList.remove("reward-pop");void result.offsetWidth;result.classList.add("is-result","reward-pop");button.innerHTML=originalText;fortuneWheelBusy=false;
   await loadFortuneWheelStatus();loadWallet();loadFortuneWheelWins();
  },5900);
 }catch(e){
  stopFortuneWheelSound();result.textContent=e.message;button.innerHTML=originalText;fortuneWheelBusy=false;
  if(e.status===429||e.status===409)await loadFortuneWheelStatus();
  if(paidButton)paidButton.disabled=false;
 }
}
window.spinFortuneWheel=spinFortuneWheel;
function toggleFortuneWheel(){toggleAnimatedUI("fortuneWheelModal");}
function closeFortuneWheel(){concealUI("fortuneWheelModal");}
window.toggleFortuneWheel=toggleFortuneWheel;window.closeFortuneWheel=closeFortuneWheel;

function leaderboardIdentity(player,rank){
 const initial=esc((player.nickname||"U").trim().charAt(0).toUpperCase()||"U");
 const avatar=player.avatar_data?'<img src="'+esc(player.avatar_data)+'" alt="" loading="lazy" decoding="async">':'<span>'+initial+'</span>';
 const medal=rank===1?"🥇":rank===2?"🥈":rank===3?"🥉":String(rank).padStart(2,"0");
 return '<div class="leaderboard-player"><span class="leaderboard-rank">'+medal+'</span><span class="leaderboard-avatar">'+avatar+'</span><b>'+esc(player.nickname||"Гравець")+'</b></div>';
}
function renderLeaderboardTable(targetId,rows,mode){
 const target=$(targetId);if(!target)return;
 if(!rows?.length){target.innerHTML='<tr><td colspan="'+(mode==="activity"?5:3)+'" class="empty">Поки що немає даних для рейтингу.</td></tr>';return;}
 target.innerHTML=rows.map((player,index)=>{
  const rank=index+1,top=rank<=3?' class="leaderboard-top-rank rank-'+rank+'"':"";
  const identity='<td>'+leaderboardIdentity(player,rank)+'</td>';
  if(mode==="coins")return '<tr'+top+'><td><span class="leaderboard-position">'+rank+'</span></td>'+identity+'<td><strong class="leaderboard-score coin-score">'+Number(player.balance||0).toLocaleString("uk-UA")+'</strong></td></tr>';
  if(mode==="xp")return '<tr'+top+'><td><span class="leaderboard-position">'+rank+'</span></td>'+identity+'<td><strong class="leaderboard-score xp-score">'+Number(player.total_xp||0).toLocaleString("uk-UA")+' XP</strong></td></tr>';
  const played=Number(player.games_played||0),wins=Number(player.wins||0),rate=played?Math.min(100,wins/played*100):0;
  return '<tr'+top+'><td><span class="leaderboard-position">'+rank+'</span></td>'+identity+'<td>'+played.toLocaleString("uk-UA")+'</td><td>'+wins.toLocaleString("uk-UA")+'</td><td><span class="leaderboard-winrate">'+rate.toFixed(1)+'%</span></td></tr>';
 }).join("");
}
async function loadLeaderboards(){
 const ids=["leaderboardCoins","leaderboardXp","leaderboardActivity"];
 ids.forEach(id=>{const el=$(id);if(el)el.innerHTML='<tr><td colspan="'+(id==="leaderboardActivity"?5:3)+'" class="empty">Оновлюємо рейтинг…</td></tr>';});
 try{
  const data=await api("/leaderboards");
  $("leaderboardPlayersCount").textContent=Number(data.players_count||0).toLocaleString("uk-UA");
  renderLeaderboardTable("leaderboardCoins",data.coins,"coins");
  renderLeaderboardTable("leaderboardXp",data.xp,"xp");
  renderLeaderboardTable("leaderboardActivity",data.activity,"activity");
 }catch(error){
  ids.forEach(id=>{const el=$(id);if(el)el.innerHTML='<tr><td colspan="'+(id==="leaderboardActivity"?5:3)+'" class="empty">'+esc(error.message)+'</td></tr>';});
 }
}
async function loadMiniGames(){
  const catalog=$("miniGameCatalog");
  try{
    const [d,wallet]=await Promise.all([api("/minigames"),api("/wallet")]);
    miniGameProfile=d.profile;slotsFreeSpins=Number(d.slots_free_spins||0);renderMiniGameProgress();
    guessWalletBalance=Number(wallet.balance||0);if($("miniGameCoinBalance"))$("miniGameCoinBalance").textContent=Number(wallet.balance||0).toLocaleString("uk-UA");
    if($("topbarWalletBalance"))$("topbarWalletBalance").textContent=Number(wallet.balance||0).toLocaleString("uk-UA");
    if(d.active_round){guessRound={...d.active_round,finished:false};guessHistory=Array.isArray(d.active_round.history)?d.active_round.history:[];renderGuessHistory();renderGuessRound();$("guessGamePanel").classList.remove("hidden");$("guessStakeSetup").classList.add("hidden");$("guessGamePlay").classList.remove("hidden");$("guessGameResult").classList.add("hidden");$("guessGameHint").textContent=guessHistory.length?"Твої попередні спроби збережені. Продовжуй!":"Ти повернувся до незавершеного раунду. Продовжуй!";$("guessFeedback").textContent="Залишилося спроб: "+d.active_round.attempts_left+" · Ставка: "+Number(d.active_round.stake||0)+" UG COIN";$("guessNumberInput").disabled=false;$("guessSubmitBtn").disabled=false;$("guessMysteryNumber").textContent="?";}
  }catch(e){if(catalog)catalog.insertAdjacentHTML("beforeend",'<div class="minigame-load-error">'+esc(e.message)+'</div>');}
}
function openLockedGameDialog(requiredLevel,gameName,levelLocked=true){const modal=$("lockedGameModal"),level=Math.max(1,Number(miniGameProfile?.level)||1),xp=Math.max(0,Number(miniGameProfile?.xp)||0),need=Math.max(1,Number(miniGameProfile?.xp_required)||150),percent=Math.min(100,xp/need*100);$("lockedGameName").textContent=gameName;$("lockedGameLevel").textContent="РІВЕНЬ "+requiredLevel;$("lockedGameTitle").textContent=levelLocked?"Гра поки заблокована":"Незабаром у каталозі";$("lockedGameMessage").textContent=levelLocked?"Щоб відкрити цю мінігру, потрібно досягти "+requiredLevel+" рівня. Грай у доступні мініігри та накопичуй досвід.":"Ця мінігра ще готується. Ми повідомимо, щойно вона стане доступною.";$("lockedGameProgressWrap").classList.toggle("hidden",!levelLocked);$("lockedGameXp").textContent=xp.toLocaleString("uk-UA")+" / "+need.toLocaleString("uk-UA")+" XP";$("lockedGameProgress").style.width=percent+"%";revealUI(modal);}
function closeLockedGameDialog(){concealUI("lockedGameModal");}
function renderMiniGameProgress(){
  if(!miniGameProfile)return;
  const p=miniGameProfile,required=Math.max(1,Number(p.xp_required)||150),xp=Math.max(0,Number(p.xp)||0),percent=Math.min(100,xp/required*100);
  $("miniGameLevel").textContent=String(p.level);$("miniGameXp").textContent=xp.toLocaleString("uk-UA");$("miniGameXpNeed").textContent="/ "+required.toLocaleString("uk-UA")+" XP";$("miniGameXpBar").style.width=percent+"%";$("miniGameXpPercent").textContent=Math.floor(percent)+"%";$("miniGameNextLevel").textContent="До рівня "+(Number(p.level)+1);$("miniGameTotalXp").textContent=Number(p.total_xp||0).toLocaleString("uk-UA")+" XP";$("miniGameRounds").textContent=Number(p.games_played||0).toLocaleString("uk-UA");
  const tiles=document.querySelectorAll(".minigame-tile");
  tiles.forEach((tile,index)=>{const needed=index===2?4:index===3?5:index>3?index+2:index+1,levelReached=Number(p.level)>=needed,implemented=index<=3,playable=index===0||(index===1&&(isAdmin()||levelReached))||(index===2&&(isAdmin()||levelReached))||(index===3&&(isAdmin()||levelReached));tile.classList.toggle("available",playable);tile.classList.toggle("locked",!playable);const small=tile.querySelector("small");if(small&&index>0)small.textContent=implemented?(playable?"Доступна гра":"Відкриється на "+needed+" рівні"):(levelReached?"Рівень досягнуто · скоро":"Відкриється на "+needed+" рівні");const lock=tile.querySelector(".minigame-lock");if(lock)lock.textContent=playable?"":"🔒";if(tile.tagName==="BUTTON")tile.disabled=false;tile.onclick=()=>{const name=tile.querySelector(".minigame-tile-meta b")?.textContent||"Мінігра";if(index===0){startGuessGame();return;}if(index===1){if(playable)openRpsGame();else openLockedGameDialog(needed,name,true);return;}if(index===2){if(playable)openSlotsGame();else openLockedGameDialog(4,name,true);return;}if(index===3){if(playable)openMinesGame();else openLockedGameDialog(5,name,true);return;}openLockedGameDialog(needed,name,false);};});
  if($("miniGameUnlockedCount"))$("miniGameUnlockedCount").textContent=tiles.length+" ІГОР У КАТАЛОЗІ";
}
async function startGuessGame(){
  if(guessRound&&!guessRound.finished){
    $("guessGamePanel").classList.remove("hidden");
    $("guessStakeSetup").classList.add("hidden");
    $("guessGamePlay").classList.remove("hidden");
    $("guessGameResult").classList.add("hidden");
    $("guessNumberInput").disabled=false;
    $("guessSubmitBtn").disabled=false;
    renderGuessHistory();renderGuessRound();
    revealUI("guessGamePanel");
    $("guessGamePanel").scrollIntoView({behavior:"smooth",block:"start"});
    toast("Повернули тебе до незавершеного раунду.");
    return;
  }
  guessRound=null;guessHistory=[];renderGuessHistory();$("guessStakeSetup").classList.remove("hidden");$("guessGamePlay").classList.add("hidden");$("guessGameResult").classList.add("hidden");$("guessStakeInput").value="2";updateGuessStakePreview();revealUI("guessGamePanel");$("guessGamePanel").scrollIntoView({behavior:"smooth",block:"start"});
}
function updateGuessStakePreview(){
  const stake=Number($("guessStakeInput")?.value),valid=Number.isInteger(stake)&&stake>=2&&stake<=50;
  $("guessStakePreview").textContent=valid?"У разі перемоги отримаєш "+(stake*2)+" UG COIN · "+(guessWalletBalance>=stake?"Баланс дозволяє ставку":"Недостатньо коштів"):"Введи ціле число від 2 до 50 UG COIN";
  $("guessStartBtn").disabled=!valid||guessWalletBalance<stake;
}
async function startGuessRound(){
  const stake=Number($("guessStakeInput").value),button=$("guessStartBtn");
  if(!Number.isInteger(stake)||stake<10||stake>500){toast("Ставка має бути від 10 до 500 UG COIN.");return;}
  if(stake>guessWalletBalance){toast("Недостатньо UG COIN для цієї ставки.");return;}
  button.disabled=true;button.classList.add("is-sending");
  try{
    const d=await post("/minigames/guess/start",{stake});guessWalletBalance=Number(d.balance??(guessWalletBalance-stake));
    if($("miniGameCoinBalance"))$("miniGameCoinBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");
    if($("topbarWalletBalance"))$("topbarWalletBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");
    guessRound={...d.round,finished:false};guessHistory=Array.isArray(d.round.history)?d.round.history:[];renderGuessHistory();$("guessStakeSetup").classList.add("hidden");$("guessGamePlay").classList.remove("hidden");$("guessGameResult").classList.add("hidden");$("guessGameHint").textContent="Зроби першу спробу, щоб отримати підказку.";$("guessFeedback").textContent="У тебе є 8 спроб · Ставка: "+Number(d.round.stake||stake)+" UG COIN";$("guessMysteryNumber").textContent="?";$("guessNumberInput").disabled=false;$("guessSubmitBtn").disabled=false;$("guessNumberInput").value="";renderGuessRound();$("guessNumberInput").focus();
  }catch(e){toast(e.message);button.disabled=false;}finally{button.classList.remove("is-sending");}
}

const slotsIcons={"crown":"<svg viewBox=\"0 0 100 100\" class=\"slot-symbol slot-crown\" aria-label=\"Корона\"><defs><linearGradient id=\"sc-g\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop stop-color=\"#fff5b8\"/><stop offset=\".28\" stop-color=\"#ffd85b\"/><stop offset=\".62\" stop-color=\"#e99b24\"/><stop offset=\"1\" stop-color=\"#9e4b0c\"/></linearGradient><linearGradient id=\"sc-side\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop stop-color=\"#f8c64f\"/><stop offset=\"1\" stop-color=\"#8e430b\"/></linearGradient></defs><ellipse cx=\"50\" cy=\"84\" rx=\"32\" ry=\"7\" fill=\"#0008\"/><path d=\"M17 36 34 52 49 19 66 52 83 34 76 72 24 72Z\" fill=\"url(#sc-g)\" stroke=\"#fff0a0\" stroke-width=\"3\" stroke-linejoin=\"round\"/><path d=\"M24 72h52v10H24z\" fill=\"url(#sc-side)\" stroke=\"#ffdf78\" stroke-width=\"2\"/><path d=\"m17 36 8 3 9-7 9 4 6-17 7 17 10-4 8 7 9-5-7 13-25 6-26-6Z\" fill=\"#fff7c9\" opacity=\".32\"/><circle cx=\"17\" cy=\"34\" r=\"6\" fill=\"#ffefff\" stroke=\"#e7a12d\" stroke-width=\"2\"/><circle cx=\"50\" cy=\"17\" r=\"7\" fill=\"#fff\" stroke=\"#e7a12d\" stroke-width=\"2\"/><circle cx=\"83\" cy=\"32\" r=\"6\" fill=\"#fff\" stroke=\"#e7a12d\" stroke-width=\"2\"/><path d=\"M32 77h36\" stroke=\"#fff1a6\" stroke-width=\"3\" stroke-linecap=\"round\"/></svg>","diamond":"<svg viewBox=\"0 0 100 100\" class=\"slot-symbol slot-diamond\" aria-label=\"Діамант\"><defs><linearGradient id=\"sd-a\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop stop-color=\"#eaffff\"/><stop offset=\".35\" stop-color=\"#72efff\"/><stop offset=\"1\" stop-color=\"#1681d7\"/></linearGradient><linearGradient id=\"sd-b\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop stop-color=\"#55dfff\"/><stop offset=\"1\" stop-color=\"#1541a9\"/></linearGradient></defs><ellipse cx=\"50\" cy=\"86\" rx=\"27\" ry=\"6\" fill=\"#0008\"/><path d=\"M18 36 34 17h32l16 19-32 47Z\" fill=\"url(#sd-a)\" stroke=\"#d9ffff\" stroke-width=\"3\" stroke-linejoin=\"round\"/><path d=\"M18 36h64L50 83Z\" fill=\"url(#sd-b)\" opacity=\".72\"/><path d=\"m34 17 16 19 16-19M18 36l16-19m32 0 16 19M34 17l16 66 16-66\" fill=\"none\" stroke=\"#efffff\" stroke-width=\"2.5\" opacity=\".85\"/><path d=\"m24 36 11-14 8 14Z\" fill=\"#fff\" opacity=\".55\"/></svg>","star":"<svg viewBox=\"0 0 100 100\" class=\"slot-symbol slot-star\" aria-label=\"Зірка\"><defs><linearGradient id=\"ss-a\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop stop-color=\"#fffbd0\"/><stop offset=\".4\" stop-color=\"#ffe15b\"/><stop offset=\"1\" stop-color=\"#e67c16\"/></linearGradient></defs><ellipse cx=\"50\" cy=\"84\" rx=\"28\" ry=\"6\" fill=\"#0008\"/><path d=\"m50 9 12 26 28 3-21 19 6 29-25-15-25 15 6-29L10 38l28-3Z\" fill=\"url(#ss-a)\" stroke=\"#fff3a4\" stroke-width=\"3\" stroke-linejoin=\"round\"/><path d=\"m50 9 0 62 19 15-6-29 21-19-22-3Z\" fill=\"#fff\" opacity=\".2\"/><path d=\"m50 9 0 62-25 15 6-29L10 38l28-3Z\" fill=\"#fff\" opacity=\".25\"/><path d=\"m42 34 8-15 8 15\" fill=\"none\" stroke=\"#fff\" stroke-width=\"3\" opacity=\".8\"/></svg>","bell":"<svg viewBox=\"0 0 100 100\" class=\"slot-symbol slot-bell\" aria-label=\"Дзвіночок\"><defs><linearGradient id=\"sb-a\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop stop-color=\"#fff3b3\"/><stop offset=\".4\" stop-color=\"#f7bf42\"/><stop offset=\"1\" stop-color=\"#a95712\"/></linearGradient></defs><ellipse cx=\"50\" cy=\"85\" rx=\"28\" ry=\"6\" fill=\"#0008\"/><path d=\"M23 67c8-10 5-17 9-31 4-14 12-20 19-20s15 6 19 20c4 14 1 21 9 31l-4 8H27Z\" fill=\"url(#sb-a)\" stroke=\"#fff0a0\" stroke-width=\"3\"/><path d=\"M17 76h66v8H17z\" rx=\"4\" fill=\"#d98b24\" stroke=\"#ffdf7b\" stroke-width=\"2\"/><circle cx=\"50\" cy=\"86\" r=\"7\" fill=\"#f4bb43\" stroke=\"#fff0a0\" stroke-width=\"2\"/><path d=\"M38 26c4-6 8-8 12-8\" fill=\"none\" stroke=\"#fff\" stroke-width=\"4\" stroke-linecap=\"round\" opacity=\".8\"/><path d=\"M29 65h42\" stroke=\"#fff4c0\" stroke-width=\"3\" opacity=\".6\"/></svg>","cherry":"<svg viewBox=\"0 0 100 100\" class=\"slot-symbol slot-cherry\" aria-label=\"Вишні\"><defs><radialGradient id=\"sh-r\" cx=\".3\" cy=\".22\"><stop stop-color=\"#ffb1c1\"/><stop offset=\".38\" stop-color=\"#fa426d\"/><stop offset=\"1\" stop-color=\"#9b073d\"/></radialGradient><linearGradient id=\"sh-leaf\"><stop stop-color=\"#b8ff9a\"/><stop offset=\"1\" stop-color=\"#168a4e\"/></linearGradient></defs><ellipse cx=\"50\" cy=\"87\" rx=\"29\" ry=\"6\" fill=\"#0008\"/><path d=\"M49 52C46 29 40 18 33 13M51 51C58 27 68 18 76 17\" fill=\"none\" stroke=\"#7fbd54\" stroke-width=\"5\" stroke-linecap=\"round\"/><path d=\"M48 24c-12-16-27-9-26 2 10 5 19 5 26-2Zm8 0c11-15 25-10 25 1-10 6-18 6-25-1Z\" fill=\"url(#sh-leaf)\" stroke=\"#d4ffb0\" stroke-width=\"2\"/><circle cx=\"35\" cy=\"61\" r=\"20\" fill=\"url(#sh-r)\" stroke=\"#ffb1c2\" stroke-width=\"2\"/><circle cx=\"68\" cy=\"61\" r=\"20\" fill=\"url(#sh-r)\" stroke=\"#ffb1c2\" stroke-width=\"2\"/><ellipse cx=\"28\" cy=\"53\" rx=\"6\" ry=\"9\" fill=\"#fff\" opacity=\".55\"/><ellipse cx=\"61\" cy=\"53\" rx=\"6\" ry=\"9\" fill=\"#fff\" opacity=\".55\"/></svg>","strawberry":"<svg viewBox=\"0 0 100 100\" class=\"slot-symbol slot-strawberry\" aria-label=\"Полуниця\"><defs><linearGradient id=\"sf-r\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop stop-color=\"#ff9caa\"/><stop offset=\".38\" stop-color=\"#fa355e\"/><stop offset=\"1\" stop-color=\"#9e0735\"/></linearGradient></defs><ellipse cx=\"50\" cy=\"87\" rx=\"24\" ry=\"6\" fill=\"#0008\"/><path d=\"M50 29c-13-13-28-5-26 5l10-2-6 10 14-3-4 11 12-5 12 5-4-11 14 3-6-10 10 2c2-10-13-18-26-5Z\" fill=\"#62c75b\" stroke=\"#b7ff9a\" stroke-width=\"2\"/><path d=\"M24 35c5-10 16-13 26-7 10-6 21-3 26 7 0 23-11 47-26 51C35 82 24 58 24 35Z\" fill=\"url(#sf-r)\" stroke=\"#ffb4c1\" stroke-width=\"2\"/><g fill=\"#ffe89a\"><ellipse cx=\"38\" cy=\"42\" rx=\"2\" ry=\"3\"/><ellipse cx=\"53\" cy=\"39\" rx=\"2\" ry=\"3\"/><ellipse cx=\"66\" cy=\"44\" rx=\"2\" ry=\"3\"/><ellipse cx=\"32\" cy=\"55\" rx=\"2\" ry=\"3\"/><ellipse cx=\"47\" cy=\"54\" rx=\"2\" ry=\"3\"/><ellipse cx=\"62\" cy=\"57\" rx=\"2\" ry=\"3\"/><ellipse cx=\"40\" cy=\"68\" rx=\"2\" ry=\"3\"/><ellipse cx=\"55\" cy=\"70\" rx=\"2\" ry=\"3\"/></g><path d=\"M31 38c4-5 8-7 13-7\" fill=\"none\" stroke=\"#fff\" stroke-width=\"4\" stroke-linecap=\"round\" opacity=\".6\"/></svg>","flask":"<svg viewBox=\"0 0 100 100\" class=\"slot-symbol slot-flask\" aria-label=\"Магічний флакон\"><defs><linearGradient id=\"sx-g\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop stop-color=\"#f6d5ff\"/><stop offset=\".4\" stop-color=\"#b56cff\"/><stop offset=\"1\" stop-color=\"#4a2a9b\"/></linearGradient><linearGradient id=\"sx-l\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop stop-color=\"#8affef\"/><stop offset=\"1\" stop-color=\"#16b8c9\"/></linearGradient></defs><ellipse cx=\"50\" cy=\"87\" rx=\"25\" ry=\"6\" fill=\"#0008\"/><path d=\"M39 13h22v9H39z\" rx=\"3\" fill=\"#d6a4ff\" stroke=\"#fff\" stroke-width=\"2\"/><path d=\"M43 22v19L25 68c-5 9 1 15 11 15h28c10 0 16-6 11-15L57 41V22Z\" fill=\"url(#sx-g)\" stroke=\"#f2d9ff\" stroke-width=\"3\"/><path d=\"M31 67h38l8 10c2 5-3 7-10 7H34c-7 0-12-2-10-7Z\" fill=\"url(#sx-l)\" opacity=\".9\"/><path d=\"M38 49c8-5 16 6 25 0\" fill=\"none\" stroke=\"#fff\" stroke-width=\"3\" opacity=\".8\"/><path d=\"m33 34 5-8m26 15 4 7\" stroke=\"#fff\" stroke-width=\"3\" stroke-linecap=\"round\" opacity=\".7\"/><path d=\"m75 19 3-7 4 7 7 4-7 4-4 7-3-7-7-4Z\" fill=\"#fff1b8\"/></svg>"};
function readSlotsSettings(){
 try{const saved=JSON.parse(localStorage.getItem("ugSlotsSettings")||"{}");slotsSettings={music:saved.music===undefined?true:!!saved.music,sfx:saved.sfx!==false,musicVolume:Math.max(0,Math.min(100,Number(saved.musicVolume??65))),sfxVolume:Math.max(0,Math.min(100,Number(saved.sfxVolume??65)))};}catch{}
}
function saveSlotsSettings(){try{localStorage.setItem("ugSlotsSettings",JSON.stringify(slotsSettings));}catch{}}
function syncSlotsSettingsUI(){
 if($("slotsMusicToggle"))$("slotsMusicToggle").checked=slotsSettings.music;
 if($("slotsSfxToggle"))$("slotsSfxToggle").checked=slotsSettings.sfx;
 if($("slotsMusicVolume"))$("slotsMusicVolume").value=slotsSettings.musicVolume;
 if($("slotsSfxVolume"))$("slotsSfxVolume").value=slotsSettings.sfxVolume;
}
function ensureSlotsAudio(){
 const Ctx=window.AudioContext||window.webkitAudioContext;if(!Ctx)return null;
 if(!slotsAudioContext)slotsAudioContext=new Ctx();
 if(slotsAudioContext.state==="suspended"){
  slotsAudioContext.resume().then(()=>{if(slotsSettings.music&&!slotsMusicNodes&&$("slotsGamePanel")&&!$("slotsGamePanel").classList.contains("hidden"))startSlotsMusic();}).catch(()=>{});
 }
 return slotsAudioContext;
}
function startSlotsMusic(){
 const ctx=ensureSlotsAudio();if(!ctx||slotsMusicNodes||!slotsSettings.music)return;
 const master=ctx.createGain();master.gain.value=0;master.connect(ctx.destination);
 master.gain.setTargetAtTime(slotsSettings.musicVolume/100*.19,ctx.currentTime,.8);
 const padFilter=ctx.createBiquadFilter();padFilter.type="lowpass";padFilter.frequency.value=950;padFilter.Q.value=.35;padFilter.connect(master);
 const pad=[110,164.81,220].map((freq,i)=>{
  const osc=ctx.createOscillator(),gain=ctx.createGain();
  osc.type="sine";osc.frequency.value=freq;gain.gain.value=[.12,.065,.045][i];
  osc.connect(gain);gain.connect(padFilter);osc.start();return osc;
 });
 const melodyFilter=ctx.createBiquadFilter();melodyFilter.type="lowpass";melodyFilter.frequency.value=1800;melodyFilter.Q.value=.45;melodyFilter.connect(master);
 const notes=[440,523.25,659.25,523.25,392,493.88,587.33,493.88,440,523.25,698.46,659.25,392,440,523.25,493.88];
 let step=0;
 const playNote=()=>{
  if(!slotsMusicNodes||ctx.state!=="running")return;
  const now=ctx.currentTime,freq=notes[step%notes.length];
  const osc=ctx.createOscillator(),gain=ctx.createGain();
  osc.type="sine";osc.frequency.setValueAtTime(freq,now);
  gain.gain.setValueAtTime(.0001,now);
  gain.gain.exponentialRampToValueAtTime(.027,now+.045);
  gain.gain.exponentialRampToValueAtTime(.0001,now+.34);
  osc.connect(gain);gain.connect(melodyFilter);osc.start(now);osc.stop(now+.37);
  if(step%4===0){
   const bass=ctx.createOscillator(),bg=ctx.createGain();
   bass.type="sine";bass.frequency.setValueAtTime([110,82.41,98,73.42][Math.floor(step/4)%4],now);
   bg.gain.setValueAtTime(.0001,now);bg.gain.exponentialRampToValueAtTime(.045,now+.035);bg.gain.exponentialRampToValueAtTime(.0001,now+.48);
   bass.connect(bg);bg.connect(master);bass.start(now);bass.stop(now+.5);
  }
  step++;
 };
 const timer=setInterval(playNote,420);
 slotsMusicNodes={master,pad,melodyFilter,padFilter,timer};
 playNote();
}
function stopSlotsMusic(){
 if(!slotsMusicNodes)return;
 const nodes=slotsMusicNodes;slotsMusicNodes=null;
 clearInterval(nodes.timer);
 try{
  nodes.master.gain.setTargetAtTime(0,slotsAudioContext.currentTime,.08);
  nodes.pad.forEach(o=>o.stop(slotsAudioContext.currentTime+.35));
  setTimeout(()=>{try{nodes.master.disconnect();nodes.melodyFilter.disconnect();nodes.padFilter.disconnect();}catch{}},450);
 }catch{}
}
function refreshSlotsMusic(){
 if(slotsSettings.music){ensureSlotsAudio();startSlotsMusic();}
 else stopSlotsMusic();
 if(slotsMusicNodes)slotsMusicNodes.master.gain.setTargetAtTime(slotsSettings.musicVolume/100*.19,slotsAudioContext.currentTime,.25);
}
function slotsTone(freq,duration=.18,wave="sine",volume=.15,delay=0){
 if(!slotsSettings.sfx)return;const ctx=ensureSlotsAudio();if(!ctx)return;
 const osc=ctx.createOscillator(),gain=ctx.createGain(),start=ctx.currentTime+delay;
 osc.type=wave;osc.frequency.setValueAtTime(freq,start);gain.gain.setValueAtTime(.0001,start);gain.gain.exponentialRampToValueAtTime(Math.max(.001,volume*slotsSettings.sfxVolume/100),start+.018);gain.gain.exponentialRampToValueAtTime(.0001,start+duration);
 osc.connect(gain);gain.connect(ctx.destination);osc.start(start);osc.stop(start+duration+.03);
}
function playSlotsSpinSound(){slotsTone(95,.55,"sawtooth",.11);slotsTone(145,.42,"triangle",.07,.12);}
function playSlotsRevealSound(win){(win?[660,830,990]:[330,270]).forEach((f,i)=>slotsTone(f,.24,"sine",.12,i*.1));}
function playSlotsBonusSound(){[440,554,659,880,1108].forEach((f,i)=>slotsTone(f,.34,"triangle",.17,i*.11));}
function updateSlotsSetting(key,value){
 if(key==="music"||key==="sfx")slotsSettings[key]=!!value;else slotsSettings[key+""]=Math.max(0,Math.min(100,Number(value)||0));
 saveSlotsSettings();ensureSlotsAudio();refreshSlotsMusic();
}
function openSlotsSettings(){readSlotsSettings();syncSlotsSettingsUI();revealUI("slotsSettingsBackdrop");}
function closeSlotsSettings(){concealUI("slotsSettingsBackdrop");}
function onSlotsStakeInput(){const input=$("slotsStakeInput");input.value=input.value.replace(/\\D/g,"").slice(0,2);const value=Number(input.value);$("slotsStakeHint").textContent=input.value?(value<2||value>50?"Введи число від 2 до 50 UG COIN":value+" UG COIN · ставка прийнята"):"Введи ставку від 2 до 50 UG COIN";}
function normalizeSlotsStake(){const input=$("slotsStakeInput");if(!input.value.trim())input.value="2";const value=Number(input.value);input.value=String(Math.max(2,Math.min(50,Number.isFinite(value)?Math.floor(value):2)));$("slotsStakeHint").textContent="2–50 UG COIN · пари не оплачуються";}
function changeSlotsStake(delta){const input=$("slotsStakeInput");input.value=String(Math.max(2,Math.min(50,(Number(input.value)||2)+delta)));onSlotsStakeInput();}
function updateSlotsFreeSpinUI(){
 const badge=$("slotsFreeSpinBadge"),button=$("slotsSpinButton"),stake=$("slotsStakeInput");
 badge.classList.toggle("hidden",slotsFreeSpins<=0);badge.textContent="FREE SPINS: "+slotsFreeSpins;
 button.innerHTML=slotsFreeSpins>0?'БЕЗКОШТОВНИЙ СПІН <span>✦</span>':'КРУТИТИ <span>✦</span>';
 stake.disabled=slotsFreeSpins>0;
 $("slotsBonusTitle").textContent=slotsFreeSpins>0?"Бонусний режим активний":"Бонусний режим";
 $("slotsBonusText").textContent=slotsFreeSpins>0?"Залишилося безкоштовних спінів: "+slotsFreeSpins+". Повторні три флакони додають ще 5.":"Три магічні флакони запускають 10 безкоштовних спінів.";
}
function openSlotsGame(){
 $("guessGamePanel").classList.add("hidden");$("rpsGamePanel").classList.add("hidden");
 readSlotsSettings();syncSlotsSettingsUI();updateSlotsFreeSpinUI();
 $("slotsStakeInput").value="2";$("slotsResult").textContent="Обери ставку та натисни «Крутити».";
 revealUI("slotsGamePanel");$("slotsGamePanel").scrollIntoView({behavior:"smooth",block:"start"});
 if(slotsSettings.music)startSlotsMusic();
}
function closeSlotsGame(){concealUI("slotsGamePanel");stopSlotsMusic();}
function animateSlotsCounter(element,amount,duration){
 return new Promise(resolve=>{const start=performance.now(),end=Math.max(1,Number(amount)||1);function frame(now){const t=Math.min(1,(now-start)/duration),ease=1-Math.pow(1-t,4),value=Math.max(1,Math.floor(1+(end-1)*ease));element.textContent=value.toLocaleString("uk-UA");if(t<1)requestAnimationFrame(frame);else{element.textContent=end.toLocaleString("uk-UA");resolve();}}requestAnimationFrame(frame);});
}
let slotsPendingWinAmount=0,slotsLastBonusAwarded=10;
async function showSlotsWin(amount){
 const backdrop=$("slotsWinBackdrop"),counter=$("slotsWinAmount"),reels=$("slotsReels");
 // Place the win overlay directly over the complete 3×3 reel area.
 if(reels&&backdrop.parentElement!==reels)reels.appendChild(backdrop);
 $("slotsWinTitle").textContent=Number(amount)>150?"Неймовірний виграш!":"Твій виграш!";
 $("slotsWinCaption").textContent="Виплату "+Number(amount).toLocaleString("uk-UA")+" UG COIN уже зараховано на твій баланс.";
 revealUI(backdrop);await animateSlotsCounter(counter,amount,amount>150?3900:850);
}
function closeSlotsWin(){concealUI("slotsWinBackdrop");}
function showSlotsBonus(){const backdrop=$("slotsBonusBackdrop");const count=$("slotsBonusCount");if(count)count.textContent="+"+slotsLastBonusAwarded;if(backdrop)revealUI(backdrop);}
function closeSlotsBonus(){
 concealUI("slotsBonusBackdrop");
 if(slotsPendingWinAmount>0){const amount=slotsPendingWinAmount;slotsPendingWinAmount=0;showSlotsWin(amount);}
}
async function spinSlots(){
 const button=$("slotsSpinButton"),stake=Number($("slotsStakeInput").value),freeSpin=slotsFreeSpins>0;
 if(!freeSpin&&(!Number.isInteger(stake)||stake<2||stake>50)){toast("Ставка має бути цілим числом від 2 до 50 UG COIN.");return;}
 if(!freeSpin&&stake>guessWalletBalance){toast("Недостатньо UG COIN для такої ставки.");return;}
 button.disabled=true;button.classList.add("is-sending");ensureSlotsAudio();playSlotsSpinSound();
 const reels=$("slotsReels"),cells=[...reels.querySelectorAll(".slots-reel")];reels.classList.add("is-spinning");
 const spinTimer=setInterval(()=>{cells.forEach(el=>{const symbol=Object.values(slotsIcons)[Math.floor(Math.random()*7)];el.innerHTML=symbol;});},75);
 try{
  const d=await post("/minigames/slots/spin",{stake});clearInterval(spinTimer);reels.classList.remove("is-spinning");
  (d.reels||[]).forEach((symbol,i)=>{const el=cells[i];if(!el)return;el.innerHTML=slotsIcons[symbol]||"✦";el.classList.remove("reveal","line-win","line-bonus");void el.offsetWidth;el.classList.add("reveal");});
  const winningRows=(d.winning_lines||[]).filter(x=>!x.bonus).map(x=>Number(x.row));
  const bonusRows=(d.winning_lines||[]).filter(x=>x.bonus).map(x=>Number(x.row));
  winningRows.forEach(row=>[0,1,2].forEach(col=>cells[row*3+col]?.classList.add("line-win")));
  bonusRows.forEach(row=>[0,1,2].forEach(col=>cells[row*3+col]?.classList.add("line-bonus")));
  slotsFreeSpins=Number(d.free_spins||0);guessWalletBalance=Number(d.balance||0);
  $("miniGameCoinBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");$("topbarWalletBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");
  if(miniGameProfile){miniGameProfile={...miniGameProfile,level:d.level,xp:d.xp,total_xp:d.total_xp,xp_required:d.xp_required,games_played:Number(miniGameProfile.games_played||0)+1,wins:Number(miniGameProfile.wins||0)+(d.payout>0||d.bonus_triggered?1:0)};renderMiniGameProgress();}
  updateSlotsFreeSpinUI();
  if(d.bonus_triggered){$("slotsResult").innerHTML="🧪 <b>BONUS GAME АКТИВОВАНО!</b> Додано "+d.bonus_awarded+" безкоштовних спінів."+(winningRows.length?" Є також виграшні лінії!":"");playSlotsBonusSound();}
  else if(d.payout>0){$("slotsResult").innerHTML="✦ <b>ВИГРАШ "+Number(d.payout).toLocaleString("uk-UA")+" UG COIN</b> · Ліній: "+winningRows.length;playSlotsRevealSound(true);}
  else{$("slotsResult").textContent=d.free_spin?"Барабани зупинилися. Спробуй наступний безкоштовний спін!":"Цього разу без виграшу. Спробуй ще раз!";playSlotsRevealSound(false);}
  if(d.bonus_triggered){slotsLastBonusAwarded=Number(d.bonus_awarded||10);slotsPendingWinAmount=Number(d.payout||0);showSlotsBonus();}
  else if(d.payout>0)await showSlotsWin(d.payout);
  if(d.leveled_up)toast("Новий рівень! Тепер рівень "+d.level+".");
 }catch(e){clearInterval(spinTimer);reels.classList.remove("is-spinning");toast(e.message);}
 finally{button.disabled=false;button.classList.remove("is-sending");updateSlotsFreeSpinUI();}
}

let slotsAutoSpinHeld=false,slotsAutoSpinRunning=false;
const slotsAutoSpinDelay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function runSlotsAutoSpin(){
 if(slotsAutoSpinRunning)return;
 slotsAutoSpinRunning=true;
 try{
  while(slotsAutoSpinHeld&&!$("slotsGamePanel")?.classList.contains("hidden")){
   const bonus=$("slotsBonusBackdrop"),win=$("slotsWinBackdrop");
   if(bonus&&!bonus.classList.contains("hidden")){
    concealUI("slotsBonusBackdrop");
    if(slotsPendingWinAmount>0){const amount=slotsPendingWinAmount;slotsPendingWinAmount=0;await showSlotsWin(amount);}
   }
   if(win&&!win.classList.contains("hidden"))closeSlotsWin();
   if(!slotsAutoSpinHeld)break;
   const stake=Number($("slotsStakeInput")?.value);
   if(slotsFreeSpins<=0&&(!Number.isInteger(stake)||stake<2||stake>50||stake>guessWalletBalance)){
    if(stake>guessWalletBalance)toast("Недостатньо UG COIN для наступного спіну.");
    break;
   }
   await spinSlots();
   if(slotsAutoSpinHeld)await slotsAutoSpinDelay(450);
  }
 }finally{slotsAutoSpinRunning=false;}
}
document.addEventListener("keydown",event=>{
 if(event.code!=="Space")return;
 const panel=$("slotsGamePanel");
 if(!panel||panel.classList.contains("hidden"))return;
 // Prevent the browser's default Space behavior (page scrolling) while Slots is open.
 event.preventDefault();
 if(event.repeat)return;
 const target=event.target;
 if(target instanceof HTMLElement&&(target.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)))return;
 slotsAutoSpinHeld=true;runSlotsAutoSpin();
});
document.addEventListener("keyup",event=>{
 if(event.code==="Space"){slotsAutoSpinHeld=false;}
});
window.addEventListener("blur",()=>{slotsAutoSpinHeld=false;});

let minesBombCount=3,minesActive=false,minesBusy=false,minesRevealed=0,minesStake=10,minesMultiplier=1,minesGameId=null;
async function openMinesGame(){
 ["guessGamePanel","rpsGamePanel","slotsGamePanel"].forEach(id=>$(id)?.classList.add("hidden"));
 $("minesGamePanel").classList.remove("hidden");
 $("minesBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");
 $("minesStakeInput").value="10";minesActive=false;minesRevealed=0;minesMultiplier=1;minesGameId=null;resetMinesBoard();
 $("minesSetup").classList.remove("hidden");$("minesActiveControls").classList.add("hidden");
 $("minesStatus").textContent="Обери ставку та кількість мін, щоб почати.";
 $("minesGamePanel").scrollIntoView({behavior:"smooth",block:"start"});
 renderMinesPayoutStrip(0);
 try{const d=await api("/minigames/mines/state");guessWalletBalance=Number(d.balance||0);$("minesBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");if(d.active){minesGameId=d.game_id;minesStake=Number(d.stake);minesBombCount=Number(d.bombs);minesActive=true;minesRevealed=0;selectMinesCount(minesBombCount);$("minesStakeInput").value=minesStake;$("minesSetup").classList.add("hidden");$("minesActiveControls").classList.remove("hidden");document.querySelectorAll(".mines-cell").forEach(c=>c.disabled=false);(d.revealed||[]).forEach(index=>{const cell=document.querySelector('[data-mines-cell="'+index+'"]');if(cell){cell.disabled=true;cell.classList.add("revealed","gem");cell.innerHTML="<span>💎</span>";}});updateMinesStats(d);$("minesStatus").textContent="Відновлено активний раунд. Продовжуй!";$("minesRoundStatus").textContent="РАУНД АКТИВНИЙ";}}
 catch(e){toast("Не вдалося перевірити активний раунд: "+e.message);}
}
function closeMinesGame(){if(minesActive){toast("Спочатку забери виграш або заверши раунд.");return;}$("minesGamePanel").classList.add("hidden");}
function resetMinesBoard(){document.querySelectorAll(".mines-cell").forEach(cell=>{cell.disabled=true;cell.className="mines-cell";cell.innerHTML="<span>?</span>";});$("minesRoundStatus").textContent="ОЧІКУЄМО СТАРТ";}
function changeMinesStake(delta){const input=$("minesStakeInput");input.value=Math.max(10,Math.min(500,(Number(input.value)||10)+delta));}
function setMinesMaxStake(){$("minesStakeInput").value=Math.max(10,Math.min(500,guessWalletBalance));}
function minesCombinations(n,k){if(k<0||k>n)return 0;k=Math.min(k,n-k);let value=1;for(let i=1;i<=k;i++)value=value*(n-k+i)/i;return value;}
function renderMinesPayoutStrip(activeIndex=0){
 const strip=$("minesPayoutStrip");if(!strip)return;
 const maxReveals=25-minesBombCount;
 let track=strip.querySelector(".mines-payout-track");
 if(!track||Number(track.dataset.bombCount)!==minesBombCount){
  const items=Array.from({length:maxReveals+1},(_,revealed)=>{
   const multiplier=Math.max(1,minesCombinations(25,minesBombCount)/minesCombinations(25-revealed,minesBombCount)*0.96);
   return '<div><b>×'+multiplier.toFixed(2)+'</b><small>'+revealed+' '+(revealed===1?'кристал':revealed>=2&&revealed<=4?'кристали':'кристалів')+'</small></div>';
  }).join("");
  strip.innerHTML='<div class="mines-payout-track" data-bomb-count="'+minesBombCount+'">'+items+'</div>';
  track=strip.querySelector(".mines-payout-track");
 }
 const stages=track.children;
 Array.from(stages).forEach((stage,index)=>stage.classList.toggle("current",index===activeIndex));
 track.style.transform='translate3d(-'+(Math.max(0,activeIndex)*82)+'px,0,0)';
}
function selectMinesCount(count){if(![3,5,10,20].includes(Number(count)))return;minesBombCount=Number(count);document.querySelectorAll("[data-mines-count]").forEach(b=>b.classList.toggle("active",Number(b.dataset.minesCount)===minesBombCount));$("minesBombCount").textContent=minesBombCount;renderMinesPayoutStrip();}
async function startMinesGame(){
 if(minesBusy)return;const stake=Number($("minesStakeInput").value);
 if(!Number.isInteger(stake)||stake<10||stake>500){toast("Ставка має бути від 10 до 500 UG COIN.");return;}
 if(stake>guessWalletBalance){toast("Недостатньо UG COIN на балансі.");return;}
 minesBusy=true;$("minesStartBtn").disabled=true;
 try{const d=await post("/minigames/mines/start",{stake,bombs:minesBombCount});resetMinesBoard();minesGameId=d.game_id;minesStake=stake;minesActive=true;minesRevealed=0;minesMultiplier=1;guessWalletBalance=Number(d.balance);$("minesBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");$("miniGameCoinBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");$("topbarWalletBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");$("minesSetup").classList.add("hidden");$("minesActiveControls").classList.remove("hidden");$("minesStatus").textContent="Раунд розпочато. Обирай клітинки!";$("minesRoundStatus").textContent="РАУНД АКТИВНИЙ";document.querySelectorAll(".mines-cell").forEach(c=>{c.disabled=false;});updateMinesStats(d);}catch(e){toast(e.message);}finally{minesBusy=false;$("minesStartBtn").disabled=false;}
}
function updateMinesStats(d){minesRevealed=Number(d.revealed_count||0);minesMultiplier=Number(d.multiplier||1);renderMinesPayoutStrip(minesRevealed);$("minesFoundCount").textContent=minesRevealed;$("minesGemCount").textContent=minesRevealed;$("minesBombCount").textContent=minesBombCount;$("minesMultiplier").textContent="×"+minesMultiplier.toFixed(2);$("minesCashoutAmount").textContent=Number(d.cashout||0).toLocaleString("uk-UA")+" ₵";$("minesCashoutBtn").disabled=minesRevealed<1;}
async function revealMinesCell(index){
 if(!minesActive||minesBusy)return;const cell=document.querySelector('[data-mines-cell="'+index+'"]');if(!cell||cell.classList.contains("revealed"))return;minesBusy=true;
 try{const d=await post("/minigames/mines/reveal",{game_id:minesGameId,index});if(d.game_id)minesGameId=d.game_id;cell.classList.add("revealed");if(d.bomb){cell.classList.add("bomb");cell.innerHTML="<span>💣</span>";minesActive=false;minesBusy=false;document.querySelectorAll(".mines-cell").forEach(c=>c.disabled=true);(d.mines||[]).forEach(i=>{const el=document.querySelector('[data-mines-cell="'+i+'"]');if(el&&!el.classList.contains("revealed")){el.classList.add("mine-shown");el.innerHTML="<span>💣</span>";}});$("minesStatus").textContent="Міна! Раунд завершено — ставка втрачена.";$("minesRoundStatus").textContent="РАУНД ЗАВЕРШЕНО";$("minesActiveControls").classList.add("hidden");$("minesSetup").classList.remove("hidden");$("minesBalance").textContent=Number(d.balance).toLocaleString("uk-UA");guessWalletBalance=Number(d.balance);$("miniGameCoinBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");$("topbarWalletBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");if(miniGameProfile){miniGameProfile={...miniGameProfile,level:d.level,xp:d.xp,total_xp:d.total_xp,xp_required:d.xp_required,games_played:Number(miniGameProfile.games_played||0)+1,losses:Number(miniGameProfile.losses||0)+1};renderMiniGameProgress();}toast("Раунд завершено. +3 XP");}
 else{cell.classList.add("gem");cell.disabled=true;cell.innerHTML="<span>💎</span>";updateMinesStats(d);$("minesStatus").textContent="Кристал знайдено! Можеш продовжити або забрати виграш.";$("minesCashoutBtn").disabled=false;}}
 catch(e){toast(e.message);}finally{minesBusy=false;}
}
async function cashoutMinesGame(){
 if(!minesActive||minesBusy||minesRevealed<1)return;minesBusy=true;$("minesCashoutBtn").disabled=true;
 try{const d=await post("/minigames/mines/cashout",{game_id:minesGameId});if(d.game_id)minesGameId=d.game_id;minesActive=false;guessWalletBalance=Number(d.balance);$("minesBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");$("miniGameCoinBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");$("topbarWalletBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");$("minesStatus").textContent="Виграш зараховано: "+Number(d.payout).toLocaleString("uk-UA")+" UG COIN";$("minesRoundStatus").textContent="ВИГРАШ ЗАФІКСОВАНО";$("minesActiveControls").classList.add("hidden");$("minesSetup").classList.remove("hidden");document.querySelectorAll(".mines-cell").forEach(c=>c.disabled=true);if(miniGameProfile){miniGameProfile={...miniGameProfile,level:d.level,xp:d.xp,total_xp:d.total_xp,xp_required:d.xp_required,games_played:Number(miniGameProfile.games_played||0)+1,wins:Number(miniGameProfile.wins||0)+1};renderMiniGameProgress();}toast("Вітаємо! Виграш зараховано.");}
 catch(e){toast(e.message);$("minesCashoutBtn").disabled=false;}finally{minesBusy=false;}
}
function renderGuessHistory(){const host=$("guessHistory");if(!host)return;host.innerHTML=guessHistory.map((item,i)=>'<div class="guess-history-row"><span>Спроба '+Number(item.attempt||i+1)+'</span><b>'+Number(item.guess)+'</b><small>'+esc(item.hint)+'</small></div>').join("");}
function renderGuessRound(){if(!guessRound)return;const used=Number(guessRound.attempts)||0;$("guessAttempts").innerHTML=Array.from({length:8},(_,i)=>'<span class="'+(i<8-used?"active":"used")+'"></span>').join("");}
function closeGuessGame(){concealUI("guessGamePanel");}

let rpsStake=2,rpsBusy=false;
function openRpsGame(){
 $("guessGamePanel").classList.add("hidden");
 $("rpsGamePanel").classList.remove("hidden");
 $("rpsStakeSetup").classList.remove("hidden");
 $("rpsGamePlay").classList.add("hidden");
 $("rpsResult").classList.add("hidden");
 $("rpsStakeInput").value="2";
 document.querySelectorAll(".rps-choice").forEach(button=>button.disabled=false);
 updateRpsStakePreview();
 revealUI("rpsGamePanel");
 $("rpsGamePanel").scrollIntoView({behavior:"smooth",block:"start"});
}
function closeRpsGame(){concealUI("rpsGamePanel");}
function updateRpsStakePreview(){
 const stake=Number($("rpsStakeInput")?.value),valid=Number.isInteger(stake)&&stake>=2&&stake<=20;
 $("rpsStakePreview").textContent=valid?"Перемога: "+(stake*2)+" UG COIN · "+(guessWalletBalance>=stake?"Баланс дозволяє ставку":"Недостатньо коштів"):"Введи ціле число від 2 до 20 UG COIN";
 $("rpsStartBtn").disabled=!valid||guessWalletBalance<stake;
}
$("rpsStakeInput")?.addEventListener("input",updateRpsStakePreview);
async function startRpsRound(){
 const stake=Number($("rpsStakeInput").value);
 if(!Number.isInteger(stake)||stake<2||stake>20){toast("Ставка має бути від 2 до 20 UG COIN.");return;}
 if(stake>guessWalletBalance){toast("Недостатньо UG COIN для цієї ставки.");return;}
 rpsStake=stake;
 $("rpsStartBtn").disabled=true;
 $("rpsStartBtn").classList.add("is-sending");
 try{
  $("rpsStakeSetup").classList.add("hidden");
  $("rpsGamePlay").classList.remove("hidden");
  $("rpsResult").classList.add("hidden");
 }finally{$("rpsStartBtn").classList.remove("is-sending");$("rpsStartBtn").disabled=false;}
}
async function playRps(choice){
 if(rpsBusy)return;
 rpsBusy=true;
 document.querySelectorAll(".rps-choice").forEach(b=>b.disabled=true);
 try{
  const d=await post("/minigames/rps/play",{choice,stake:rpsStake});
  guessWalletBalance=Number(d.balance??guessWalletBalance);
  if($("miniGameCoinBalance"))$("miniGameCoinBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");
  if($("topbarWalletBalance"))$("topbarWalletBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");
  const names={rock:"Камінь",scissors:"Ножиці",paper:"Папір"},icons={rock:"✊",scissors:"✌️",paper:"✋"};
  const outcome=d.outcome,headline=outcome==="win"?"Перемога!":outcome==="draw"?"Нічия!":"Цього разу програш";
  const detail=outcome==="win"?"Ти виграв "+d.payout+" UG COIN (виплата 2×).":outcome==="draw"?"Ставку "+d.stake+" UG COIN повернуто на баланс.":"Ставка "+d.stake+" UG COIN згоріла.";
  $("rpsResult").classList.remove("hidden");
  $("rpsResult").innerHTML='<div class="rps-duel"><div><span>ТВІЙ ВИБІР</span><strong>'+icons[d.player_choice]+'</strong><b>'+names[d.player_choice]+'</b></div><div class="rps-versus">VS</div><div><span>ВИБІР СИСТЕМИ</span><strong>'+icons[d.computer_choice]+'</strong><b>'+names[d.computer_choice]+'</b></div></div><h4>'+headline+'</h4><p>'+detail+'</p><button class="btn primary" type="button" onclick="openRpsGame()">Зіграти ще раз →</button>';
  if(miniGameProfile){
   miniGameProfile={...miniGameProfile,level:d.level,xp:d.xp,total_xp:d.total_xp,xp_required:d.xp_required,games_played:Number(miniGameProfile.games_played||0)+1,wins:Number(miniGameProfile.wins||0)+(outcome==="win"?1:0),losses:Number(miniGameProfile.losses||0)+(outcome==="loss"?1:0)};
   renderMiniGameProgress();
  }
  await loadWalletBalanceForMiniGames();
 }catch(e){toast(e.message);document.querySelectorAll(".rps-choice").forEach(b=>b.disabled=false);}
 finally{rpsBusy=false;}
}
async function loadWalletBalanceForMiniGames(){
 try{const w=await api("/wallet");guessWalletBalance=Number(w.balance||0);if($("miniGameCoinBalance"))$("miniGameCoinBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");if($("topbarWalletBalance"))$("topbarWalletBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");}catch{}
}

$("guessStakeInput")?.addEventListener("input",updateGuessStakePreview);
async function submitGuess(event){
  event.preventDefault();const input=$("guessNumberInput"),button=$("guessSubmitBtn"),value=input.value.trim();
  if(value===""||!Number.isInteger(Number(value))||Number(value)<0||Number(value)>100){toast("Введи ціле число від 0 до 100.");return;}
  button.disabled=true;button.classList.add("is-sending");button.setAttribute("aria-busy","true");
  try{
    const d=await post("/minigames/guess/attempt",{guess:Number(value)});guessRound={attempts:d.attempts,attempts_left:d.attempts_left,finished:d.finished,stake:d.stake};guessWalletBalance=Number(d.balance??guessWalletBalance);if($("miniGameCoinBalance"))$("miniGameCoinBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");if($("topbarWalletBalance"))$("topbarWalletBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");guessHistory=Array.isArray(d.history)?d.history:guessHistory.concat([{guess:Number(value),hint:d.hint,correct:d.correct,attempt:d.attempts}]);
    renderGuessHistory();$("guessGameHint").textContent=d.hint;$("guessFeedback").textContent=d.finished?(d.correct?"Чудово! Число вгадано. "+(d.stake>0?"Виплата: +"+d.payout+" UG COIN.":""):( "Спроби закінчилися. Ставка "+(d.stake||0)+" UG COIN згоріла.")):d.hint;$("guessMysteryNumber").textContent=d.finished?String(d.secret_number):"?";renderGuessRound();
    if(d.finished){
      $("guessNumberInput").disabled=true;miniGameProfile={...miniGameProfile,level:d.level,xp:d.xp,total_xp:d.total_xp,xp_required:d.xp_required,games_played:Number(miniGameProfile.games_played||0)+1,wins:Number(miniGameProfile.wins||0)+(d.correct?1:0),losses:Number(miniGameProfile.losses||0)+(d.correct?0:1)};renderMiniGameProgress();$("guessGameResult").classList.remove("hidden");
      $("guessGameResult").innerHTML='<div class="guess-result-icon">'+(d.correct?"✦":"↻")+'</div><div><b>'+(d.correct?"Перемога!":"Раунд завершено")+'</b><p>'+(d.correct?"Ти вгадав число "+d.secret_number+".":"Загадане число було "+d.secret_number+". Наступного разу вийде!")+'</p><strong class="guess-result-xp">+'+d.reward_xp+' XP</strong>'+(d.leveled_up?'<span class="guess-level-up">НОВИЙ РІВЕНЬ '+d.level+'!</span>':"")+'</div><button class="btn primary" type="button" onclick="startGuessGame()">Ще раз →</button>';
      const wallet=await api("/wallet");guessWalletBalance=Number(wallet.balance||0);if($("miniGameCoinBalance"))$("miniGameCoinBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");if($("topbarWalletBalance"))$("topbarWalletBalance").textContent=guessWalletBalance.toLocaleString("uk-UA");
    }else{input.value="";input.focus();}
  }catch(e){toast(e.message);}finally{button.classList.remove("is-sending");button.removeAttribute("aria-busy");button.disabled=!!guessRound?.finished;}
}

loadProfile();