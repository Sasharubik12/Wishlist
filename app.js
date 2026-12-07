const tg = window.Telegram?.WebApp;
if (tg) { tg.ready(); tg.expand(); tg.setHeaderColor?.("#101110"); tg.setBackgroundColor?.("#101110"); }
const initData = tg?.initData || "";
const params = new URLSearchParams(location.search);
const listId = params.get("list");
let me=null, wishes=[], friends=[], filter="Все", viewedOwner=null;
const $ = id => document.getElementById(id);
const api = async (url, options={}) => {
  const res = await fetch(url,{...options,headers:{"Content-Type":"application/json","X-Telegram-Init-Data":initData,...(options.headers||{})}});
  const data=await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(data.error||"Что-то пошло не так");
  return data;
};
function toast(msg){const el=$("toast");el.textContent=msg;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),2600)}
function escapeHtml(s=""){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function init(){
  if(!initData){$("userBadge").textContent="Открой через Telegram"; $("wishList").innerHTML='<div class="panel muted">Это приложение работает внутри Telegram. Сначала открой бота и нажми кнопку «Открыть вишлист».</div>'; $("openAdd").disabled=true; return;}
  try{
    const data=await api("/api/me");me=data.me;wishes=data.wishes;friends=data.friends;
    $("userBadge").textContent=me.first_name;
    if(listId && listId!==me.id){await showShared(listId);return;}
    render();
  }catch(e){toast(e.message)}
}
async function showShared(ownerId){
  try{
    const data=await api("/api/list/"+encodeURIComponent(ownerId));viewedOwner=data.owner;
    $("userBadge").textContent="Список: "+data.owner.first_name;
    $("minePanel").querySelector(".section-head h2").innerHTML="Желания "+escapeHtml(data.owner.first_name);
    $("openAdd").classList.add("hidden");$("shareBtn").classList.add("hidden");
    wishes=data.wishes;renderWishes(true);
  }catch(e){toast(e.message)}
}
function render(){
  $("count").textContent=wishes.length;renderFilters();renderWishes(false);renderFriends();
}
function renderFilters(){
  const cats=["Все",...new Set(wishes.map(w=>w.category))];
  $("filters").innerHTML=cats.map(c=>`<button class="filter ${filter===c?"active":""}" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join("");
  document.querySelectorAll(".filter").forEach(b=>b.onclick=()=>{filter=b.dataset.cat;renderFilters();renderWishes(false)});
}
function renderWishes(shared){
  const visible=filter==="Все"?wishes:wishes.filter(w=>w.category===filter);
  $("wishList").innerHTML=visible.length?visible.map(w=>{
    const reserved=w.reserved_by;
    const ownerView=!shared;
    const reservedText=reserved?(ownerView?`Забронировал: ${escapeHtml(reserved.first_name||"Пользователь")}`:"Уже забронировано"):"Свободно";
    const image=w.image_url?`<img src="${escapeHtml(w.image_url)}" onerror="this.style.display='none'">`:'<div class="placeholder">✦</div>';
    const action=shared?(reserved?'<span class="reserved">ЗАНЯТО</span>':`<button class="small-btn" data-reserve="${w.id}">ЗАБРОНИРОВАТЬ</button>`):`<button class="small-btn" data-delete="${w.id}">УДАЛИТЬ</button>`;
    return `<article class="wish">${image}<div><div class="tag">${escapeHtml(w.category||"Другое")}</div><h3>${escapeHtml(w.title)}</h3><p>${escapeHtml(w.description||"Без описания")}</p><div class="wish-actions"><span class="price">${escapeHtml(w.price||"Цена не указана")}</span>${action}</div><div class="wish-actions"><span class="${reserved?'reserved':'muted'}">${reservedText}</span>${w.url?`<a class="small-btn" href="${escapeHtml(w.url)}" target="_blank">ОТКРЫТЬ ↗</a>`:""}</div></div></article>`;
  }).join(""):'<div class="panel muted">Пока здесь пусто. Добавь первое желание.</div>';
  document.querySelectorAll("[data-delete]").forEach(b=>b.onclick=async()=>{try{await api("/api/wishes/"+b.dataset.delete,{method:"DELETE"});wishes=wishes.filter(w=>w.id!==b.dataset.delete);render()}catch(e){toast(e.message)}});
  document.querySelectorAll("[data-reserve]").forEach(b=>b.onclick=async()=>{try{await api("/api/wishes/"+b.dataset.reserve+"/reserve",{method:"POST"});toast("Подарок забронирован!");await showShared(viewedOwner.id)}catch(e){toast(e.message)}});
}
function renderFriends(){$("friendList").innerHTML=friends.length?friends.map(f=>`<div class="friend">◉ ${escapeHtml(f.first_name)} ${f.username?"· @"+escapeHtml(f.username):""}</div>`).join(""):'<p class="muted">Пока друзей нет. Добавь друга по username.</p>'}
$("openAdd").onclick=()=>$("addModal").classList.remove("hidden");
$("closeAdd").onclick=()=>$("addModal").classList.add("hidden");
$("addModal").onclick=e=>{if(e.target.id==="addModal")$("addModal").classList.add("hidden")};
$("wishForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);const body=Object.fromEntries(f.entries());try{await api("/api/wishes",{method:"POST",body:JSON.stringify(body)});e.target.reset();$("addModal").classList.add("hidden");const d=await api("/api/me");wishes=d.wishes;render();toast("Желание добавлено")}catch(err){toast(err.message)}};
$("shareBtn").onclick=async()=>{try{const d=await api("/api/share");const url=location.origin+"/?list="+me.id;if(navigator.share)await navigator.share({title:"Мой вишлист",url});else if(tg?.switchInlineQuery) {await navigator.clipboard?.writeText(url);toast("Ссылка скопирована")}else{await navigator.clipboard.writeText(url);toast("Ссылка скопирована")}}catch(e){toast("Не удалось поделиться ссылкой")}};
document.querySelectorAll(".tab").forEach(b=>b.onclick=()=>{document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x===b));$("minePanel").classList.toggle("hidden",b.dataset.tab!=="mine");$("friendsPanel").classList.toggle("hidden",b.dataset.tab!=="friends")});
$("addFriend").onclick=async()=>{try{const d=await api("/api/friends",{method:"POST",body:JSON.stringify({username:$("friendName").value})});friends.push(d.friend);$("friendName").value="";renderFriends();toast("Друг добавлен")}catch(e){toast(e.message)}};
init();
