/* global supabase, APP_CONFIG */
const $=id=>document.getElementById(id);
const CATEGORIES=["Điện","IT","Hệ thống lạnh","Khu bay","Thiết bị khác"];
const openCats=new Set();
const client=(window.supabase&&APP_CONFIG.SUPABASE_URL.startsWith("https://"))?window.supabase.createClient(APP_CONFIG.SUPABASE_URL,APP_CONFIG.SUPABASE_ANON_KEY):null;
let currentUser=null, profile=null, devices=[], activeView="dashboard", activeCategory=null, selectedId=null;
const statusClass=s=>s==="Bình thường"?"normal":s==="Hư hỏng"?"fault":"repair";
const safe=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function show(view,title){activeView=view;["dashboard","listView","detailView","faultsView"].forEach(id=>$(id).classList.add("hidden"));$(({dashboard:"dashboard",list:"listView",detail:"detailView",faults:"faultsView"})[view]).classList.remove("hidden");$("pageTitle").textContent=title;document.querySelectorAll(".nav[data-view]").forEach(b=>b.classList.toggle("active",b.dataset.view===view));}
function isMaster(){return profile?.role==="master";}
function dotColor(s){return s==="Hư hỏng"?"#ef5350":s==="Bảo trì"?"#e5ad36":"#31b66b";}
function renderNav(){
  $("categoryNav").innerHTML=CATEGORIES.map((cat,i)=>{
    const list=devices.filter(d=>d.category===cat), open=openCats.has(cat), bad=list.filter(d=>d.status!=="Bình thường").length;
    return `<div class="cat-group${open?" open":""}">
      <button class="cat-btn" data-cat="${safe(cat)}" aria-expanded="${open}" aria-controls="sub-${i}">
        <span class="cat-name">${safe(cat)}</span>
        <span class="cat-meta">${bad?`<em class="cat-bad" title="Thiết bị hư hỏng/bảo trì">${bad}</em>`:""}<small>${list.length}</small><span class="chev">⌄</span></span>
      </button>
      <div class="sub-list" id="sub-${i}"${open?"":" hidden"}>
        <button class="sub-all" data-all="${safe(cat)}">Xem tất cả ${safe(cat)}</button>
        ${list.map(d=>`<button class="sub-device${String(d.id)===String(selectedId)&&activeView==="detail"?" current":""}" data-id="${d.id}"><i class="dot" style="background:${dotColor(d.status)}"></i><span>${safe(d.name)}</span></button>`).join("")||'<div class="sub-empty">Chưa có thiết bị</div>'}
      </div></div>`;}).join("");
  $("categoryNav").querySelectorAll(".cat-btn").forEach(b=>b.onclick=()=>{const c=b.dataset.cat;openCats.has(c)?openCats.delete(c):openCats.add(c);renderNav();});
  $("categoryNav").querySelectorAll(".sub-all").forEach(b=>b.onclick=()=>{activeCategory=b.dataset.all;$("statusFilter").value="";$("search").value="";renderList();show("list",activeCategory);renderNav();});
  $("categoryNav").querySelectorAll(".sub-device").forEach(b=>b.onclick=()=>openDetail(b.dataset.id));
}
function row(d){return `<div class="device-row" data-id="${d.id}"><i class="dot" style="background:${d.status==="Hư hỏng"?"#dc3038":d.status==="Bảo trì"?"#d59b19":"#16834a"}"></i><div class="device-info"><b>${safe(d.code)} · ${safe(d.name)}</b><div class="muted">${safe(d.category)} · ${safe(d.manager||"Chưa phân công")}</div></div><span class="pill ${statusClass(d.status)}">${safe(d.status)}</span></div>`;}
function bindRows(root){root.querySelectorAll(".device-row").forEach(el=>el.onclick=()=>openDetail(el.dataset.id));}
function renderDashboard(){
  $("normalCount").textContent=devices.filter(d=>d.status==="Bình thường").length;
  $("faultCount").textContent=devices.filter(d=>d.status==="Hư hỏng").length;
  $("repairCount").textContent=devices.filter(d=>d.status==="Bảo trì").length;
  $("recentList").innerHTML=devices.slice(0,8).map(row).join("")||"<p class='muted'>Chưa có thiết bị.</p>";bindRows($("recentList"));
}
function renderList(){
  const q=($("search").value||"").toLowerCase(), st=$("statusFilter").value;
  const list=devices.filter(d=>(!activeCategory||d.category===activeCategory)&&(!st||d.status===st)&&(`${d.code} ${d.name}`.toLowerCase().includes(q)));
  $("deviceList").innerHTML=list.map(row).join("")||"<p class='muted'>Không tìm thấy thiết bị.</p>";bindRows($("deviceList"));
}
async function refresh(){
  const {data,error}=await client.from("devices").select("*").order("category").order("code");
  if(error)throw error;devices=data||[];renderNav();renderDashboard();if(activeView==="list")renderList();
}
async function openDetail(id){
  selectedId=id;const d=devices.find(x=>String(x.id)===String(id));if(!d)return;openCats.add(d.category);
  const [{data:events,error}]=await Promise.all([client.from("device_events").select("*").eq("device_id",id).order("created_at",{ascending:false})]);
  if(error)alert(error.message);
  $("detail").innerHTML=`<div class="detail-card"><div class="detail-head"><div><div class="muted">${safe(d.code)} · ${safe(d.category)}</div><h2>${safe(d.name)}</h2><span class="pill ${statusClass(d.status)}">${safe(d.status)}</span></div>${isMaster()?'<button class="secondary" id="editDevice">Sửa thông tin</button>':""}</div>
  <div class="detail-grid"><div class="field"><small>Mô tả thiết bị</small><b>${safe(d.description||"Chưa cập nhật")}</b></div><div class="field"><small>Vị trí</small><b>${safe(d.location||"Chưa cập nhật")}</b></div><div class="field"><small>Ngày báo hỏng hiện tại</small><b>${d.status==="Hư hỏng"&&d.fault_since?safe(new Date(d.fault_since).toLocaleString("vi-VN")):"Không có"}</b></div><div class="field"><small>Nhân viên quản lý</small><b>${safe(d.manager||"Chưa phân công")}</b></div></div>
  <h3>Cập nhật tình trạng</h3><div class="status-actions"><button data-status="Hư hỏng">🔴 Báo hỏng</button><button data-status="Bình thường">🟢 Bình thường</button><button data-status="Bảo trì">🟡 Bảo trì / sửa chữa</button></div>
  <h3>Lịch sử hư hỏng và xử lý</h3>${(events||[]).map(e=>`<div class="history-item"><b>${safe(e.status)} · ${new Date(e.created_at).toLocaleString("vi-VN")}</b><p>${safe(e.note)}</p><small class="muted">Nhân viên: ${safe(e.actor_name||"")}</small></div>`).join("")||"<p class='muted'>Chưa có lịch sử.</p>"}</div>`;
  $("detail").querySelectorAll("[data-status]").forEach(b=>b.onclick=()=>openStatusDialog(d,b.dataset.status));
  if(isMaster()&&$("editDevice"))$("editDevice").onclick=()=>fillDeviceForm(d);
  show("detail","Chi tiết thiết bị");renderNav();
}
function openStatusDialog(d,status){$("statusDeviceId").value=d.id;$("newStatus").value=status;$("eventDate").value=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);$("eventNote").value="";$("eventManager").value=d.manager||profile.full_name||currentUser.email;$("statusDialog").showModal();}
async function saveStatus(){
  const id=$("statusDeviceId").value,status=$("newStatus").value,note=$("eventNote").value.trim(),actor=$("eventManager").value.trim(),when=new Date($("eventDate").value).toISOString();
  if(!note||!actor)return alert("Vui lòng nhập nội dung và nhân viên thực hiện.");
  const d=devices.find(x=>String(x.id)===String(id));
  const {error:e1}=await client.from("devices").update({status,fault_since:status==="Hư hỏng"?(d.status==="Hư hỏng"&&d.fault_since?d.fault_since:when):null,manager:actor,updated_at:new Date().toISOString()}).eq("id",id);
  if(e1)return alert(e1.message);
  const {error:e2}=await client.from("device_events").insert({device_id:id,status,note,actor_name:actor,created_at:when});
  if(e2)return alert("Đã đổi trạng thái nhưng chưa ghi được lịch sử: "+e2.message);
  $("statusDialog").close();await refresh();await openDetail(id);
}
function fillDeviceForm(d=null){
  $("deviceId").value=d?.id||"";$("dialogTitle").textContent=d?"Sửa thiết bị":"Thêm thiết bị";
  ["code","name","category","location","description","manager"].forEach(k=>$(k).value=d?.[k]||"");
  if(!d)$("category").value="Điện";$("deviceDialog").showModal();
}
async function saveDevice(){
  const payload={code:$("code").value.trim(),name:$("name").value.trim(),category:$("category").value,location:$("location").value.trim(),description:$("description").value.trim(),manager:$("manager").value.trim()};
  if(!payload.code||!payload.name)return alert("Cần nhập mã và tên thiết bị.");
  const id=$("deviceId").value;const result=id?await client.from("devices").update(payload).eq("id",id):await client.from("devices").insert(payload);
  if(result.error)return alert(result.error.message);$("deviceDialog").close();await refresh();if(id)openDetail(id);
}
async function start(){
  if(!client){$("loginError").textContent="Bạn cần cấu hình URL và publishable/anon key trong config.js.";return;}
  const {data:{session}}=await client.auth.getSession();if(session)await enter(session.user);
}
async function enter(user){
  currentUser=user;const {data,error}=await client.from("profiles").select("*").eq("id",user.id).single();
  if(error){await client.auth.signOut();$("loginError").textContent="Tài khoản chưa được cấp hồ sơ/quyền truy cập. Liên hệ Master.";return;}
  profile=data;$("login").classList.add("hidden");$("app").classList.remove("hidden");$("userLabel").textContent=`${profile.full_name||user.email} · ${profile.role}`;
  $("addDevice").classList.toggle("hidden",!isMaster());await refresh();show("dashboard","Tổng quan");
}
$("loginForm").onsubmit=async e=>{e.preventDefault();$("loginError").textContent="";const {data,error}=await client.auth.signInWithPassword({email:$("email").value,password:$("password").value});if(error)$("loginError").textContent="Đăng nhập không thành công: "+error.message;else await enter(data.user);};
$("logout").onclick=async()=>{await client.auth.signOut();location.reload();};
document.querySelectorAll(".nav[data-view]").forEach(b=>b.onclick=()=>{activeCategory=null;if(b.dataset.view==="dashboard"){renderDashboard();show("dashboard","Tổng quan");}else if(b.dataset.view==="faults"){const a=devices.filter(d=>d.status!=="Bình thường");$("faultList").innerHTML=a.map(row).join("")||"<p class='muted'>Không có thiết bị cần xử lý.</p>";bindRows($("faultList"));show("faults","Báo hỏng");}});
document.querySelectorAll(".stat").forEach(b=>b.onclick=()=>{$("statusFilter").value=b.dataset.filter;activeCategory=null;renderList();show("list",b.dataset.filter);});
$("allDevices").onclick=()=>{activeCategory=null;$("statusFilter").value="";renderList();show("list","Tất cả thiết bị");};
$("search").oninput=renderList;$("statusFilter").onchange=renderList;
$("addDevice").onclick=()=>fillDeviceForm();$("cancelDialog").onclick=()=>$("deviceDialog").close();$("cancelStatus").onclick=()=>$("statusDialog").close();
$("deviceForm").onsubmit=e=>{e.preventDefault();saveDevice();};$("statusForm").onsubmit=e=>{e.preventDefault();saveStatus();};
start().catch(e=>{$("loginError").textContent=e.message;});
