/* global supabase, APP_CONFIG */
const $=id=>document.getElementById(id);
const CATEGORIES=["Điện","IT","Hệ thống lạnh","Khu bay","Thiết bị khác"];
const openCats=new Set();
const client=(window.supabase&&APP_CONFIG.SUPABASE_URL.startsWith("https://"))?window.supabase.createClient(APP_CONFIG.SUPABASE_URL,APP_CONFIG.SUPABASE_ANON_KEY):null;
let currentUser=null, profile=null, devices=[], activeView="dashboard", activeCategory=null, selectedId=null;

/* ===== Ảnh kiểm tra hằng ngày / ảnh hư hỏng ===== */
const BUCKET="device-photos",MAX_DAILY=5,MAX_FAULT=2;
const TZ="Asia/Ho_Chi_Minh";
const vnToday=()=>new Date().toLocaleDateString("en-CA",{timeZone:TZ});
const fmtTime=s=>new Date(s).toLocaleTimeString("vi-VN",{hour:"2-digit",minute:"2-digit",timeZone:TZ});
const fmtDateTime=s=>new Date(s).toLocaleString("vi-VN",{timeZone:TZ});
let photoGroups={daily:{rows:[],urls:{}},fault:{rows:[],urls:{}}}, lightbox={rows:[],urls:{},i:0}, lastDay=vnToday();
async function compressImage(file){
  const bmp=await createImageBitmap(file);
  const s=Math.min(1,1600/Math.max(bmp.width,bmp.height));
  const c=document.createElement("canvas");c.width=Math.round(bmp.width*s);c.height=Math.round(bmp.height*s);
  c.getContext("2d").drawImage(bmp,0,0,c.width,c.height);if(bmp.close)bmp.close();
  return new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(new Error("Không xử lý được ảnh.")),"image/jpeg",0.8));
}
async function signedUrls(rows){
  if(!rows.length)return {};
  const {data}=await client.storage.from(BUCKET).createSignedUrls(rows.map(r=>r.path),3600);
  const m={};(data||[]).forEach(x=>{if(x.signedUrl)m[x.path]=x.signedUrl;});return m;
}
function photoGrid(rows,urls,group){
  if(!rows.length)return "<p class='muted'>Chưa có ảnh.</p>";
  return rows.map((p,i)=>`<button type="button" class="photo-thumb" data-group="${group}" data-i="${i}" title="Bấm để xem ảnh lớn">${urls[p.path]?`<img src="${safe(urls[p.path])}" alt="Ảnh thiết bị lúc ${fmtTime(p.created_at)}">`:'<span class="photo-missing">Không tải được ảnh</span>'}<span class="photo-time">${fmtTime(p.created_at)}</span></button>`).join("");
}
async function loadPhotos(d){
  const isFault=d.status!=="Bình thường";
  const [a,b]=await Promise.all([
    client.from("device_photos").select("*").eq("device_id",d.id).eq("kind","daily").eq("taken_on",vnToday()).order("created_at"),
    isFault?client.from("device_photos").select("*").eq("device_id",d.id).eq("kind","fault").order("created_at"):Promise.resolve({data:[]})
  ]);
  if(String(selectedId)!==String(d.id))return;
  if(a.error)$("dailyPhotos").innerHTML=`<p class="error">${safe(a.error.message)}</p>`;
  const groups={daily:a.data||[],fault:b.data||[]};
  for(const k of ["daily","fault"]){
    const rows=groups[k];if(k==="fault"&&!isFault)continue;
    const urls=await signedUrls(rows);if(String(selectedId)!==String(d.id))return;
    photoGroups[k]={rows,urls};
    const max=k==="daily"?MAX_DAILY:MAX_FAULT;
    $(k+"Photos").innerHTML=photoGrid(rows,urls,k);
    $(k+"Count").textContent=`${rows.length}/${max}`;
    const btn=$(k+"Btn");btn.disabled=rows.length>=max;btn.textContent=rows.length>=max?`Đã đủ ${max} ảnh`:"＋ Tải ảnh lên";
  }
}
async function uploadPhotos(d,kind,files,remaining){
  let list=[...files].filter(f=>f.type.startsWith("image/"));
  if(!list.length)return 0;
  if(remaining<=0){alert("Đã đủ số ảnh tối đa.");return 0;}
  if(list.length>remaining){alert(`Chỉ còn ${remaining} chỗ trống, hệ thống sẽ tải ${remaining} ảnh đầu tiên.`);list=list.slice(0,remaining);}
  let ok=0;
  for(const f of list){
    const path=`${d.id}/${kind}/${crypto.randomUUID()}.jpg`;
    try{
      const blob=await compressImage(f);
      const {data:row,error:e1}=await client.from("device_photos").insert({device_id:d.id,kind,path,uploader_name:profile.full_name||currentUser.email}).select("id").single();
      if(e1){alert(e1.message);break;}
      const {error:e2}=await client.storage.from(BUCKET).upload(path,blob,{contentType:"image/jpeg"});
      if(e2){await client.from("device_photos").delete().eq("id",row.id);alert("Không tải được ảnh: "+e2.message);break;}
      ok++;
    }catch(err){alert("Lỗi xử lý ảnh: "+err.message);break;}
  }
  return ok;
}
async function handleUpload(d,kind,input){
  const files=[...input.files];input.value="";
  const max=kind==="daily"?MAX_DAILY:MAX_FAULT, btn=$(kind+"Btn");
  btn.disabled=true;btn.textContent="Đang tải ảnh...";
  try{await uploadPhotos(d,kind,files,max-photoGroups[kind].rows.length);}finally{await loadPhotos(d);}
}
function bindPhotoUI(d){
  ["daily","fault"].forEach(k=>{
    if(!$(k+"Btn"))return;
    $(k+"Btn").onclick=()=>$(k+"Input").click();
    $(k+"Input").onchange=e=>handleUpload(d,k,e.target);
  });
  document.querySelectorAll(".photo-grid").forEach(g=>g.onclick=e=>{const t=e.target.closest(".photo-thumb");if(t)openLightbox(t.dataset.group,+t.dataset.i);});
}
function showLightbox(){
  const {rows,urls,i}=lightbox,p=rows[i];if(!p)return;
  $("photoBig").src=urls[p.path]||"";
  $("photoCaption").textContent=`${fmtDateTime(p.created_at)} · ${p.uploader_name||""} · ${i+1}/${rows.length}`;
  $("photoPrev").hidden=$("photoNext").hidden=rows.length<2;
}
function openLightbox(group,i){const g=photoGroups[group];lightbox={rows:g.rows,urls:g.urls,i};showLightbox();$("photoDialog").showModal();}
function stepLightbox(n){const L=lightbox.rows.length;if(!L)return;lightbox.i=(lightbox.i+n+L)%L;showLightbox();}
/* Xóa ảnh: xóa file trong kho trước, rồi mới xóa dòng dữ liệu */
async function purgePhotos(rows){
  if(!rows.length)return;
  const {data,error}=await client.storage.from(BUCKET).remove(rows.map(r=>r.path));
  if(error){console.warn("Không xóa được ảnh:",error.message);return;}
  const gone=new Set((data||[]).map(o=>o.name));
  const ids=rows.filter(r=>gone.has(r.path)).map(r=>r.id);
  if(ids.length)await client.from("device_photos").delete().in("id",ids);
}
async function removeFaultPhotos(deviceId){
  const {data}=await client.from("device_photos").select("id,path").eq("device_id",deviceId).eq("kind","fault");
  await purgePhotos(data||[]);
}
async function cleanupPhotos(){
  try{
    const {data:old}=await client.from("device_photos").select("id,path").eq("kind","daily").lt("taken_on",vnToday()).limit(200);
    await purgePhotos(old||[]);
    const {data:res}=await client.from("device_photos").select("id,path,devices!inner(status)").eq("kind","fault").eq("devices.status","Bình thường").limit(200);
    await purgePhotos(res||[]);
  }catch(e){console.warn(e);}
}
setInterval(async()=>{const t=vnToday();if(t!==lastDay&&profile){lastDay=t;await cleanupPhotos();if(activeView==="detail"&&selectedId)openDetail(selectedId);}},60000);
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
  <div class="photo-section"><div class="photo-head"><h3>Ảnh kiểm tra hôm nay <span class="count" id="dailyCount"></span></h3><div><button class="secondary" id="dailyBtn" type="button">＋ Tải ảnh lên</button><input id="dailyInput" type="file" accept="image/*" multiple hidden></div></div><p class="muted">Tối đa 5 ảnh mỗi ngày. Ảnh cũ tự động xóa sau 00:00.</p><div id="dailyPhotos" class="photo-grid"><p class="muted">Đang tải ảnh...</p></div></div>
  ${d.status!=="Bình thường"?`<div class="photo-section fault"><div class="photo-head"><h3>Ảnh hư hỏng <span class="count" id="faultCount"></span></h3><div><button class="secondary" id="faultBtn" type="button">＋ Tải ảnh lên</button><input id="faultInput" type="file" accept="image/*" multiple hidden></div></div><p class="muted">Tối đa 2 ảnh. Ảnh được giữ đến khi thiết bị trở lại Bình thường.</p><div id="faultPhotos" class="photo-grid"><p class="muted">Đang tải ảnh...</p></div></div>`:""}
  <h3>Cập nhật tình trạng</h3><div class="status-actions"><button data-status="Hư hỏng">🔴 Báo hỏng</button><button data-status="Bình thường">🟢 Bình thường</button><button data-status="Bảo trì">🟡 Bảo trì / sửa chữa</button></div>
  <h3>Lịch sử hư hỏng và xử lý</h3>${(events||[]).map(e=>`<div class="history-item"><b>${safe(e.status)} · ${new Date(e.created_at).toLocaleString("vi-VN")}</b><p>${safe(e.note)}</p><small class="muted">Nhân viên: ${safe(e.actor_name||"")}</small></div>`).join("")||"<p class='muted'>Chưa có lịch sử.</p>"}</div>`;
  $("detail").querySelectorAll("[data-status]").forEach(b=>b.onclick=()=>openStatusDialog(d,b.dataset.status));
  if(isMaster()&&$("editDevice"))$("editDevice").onclick=()=>fillDeviceForm(d);
  show("detail","Chi tiết thiết bị");renderNav();bindPhotoUI(d);loadPhotos(d);
}
function openStatusDialog(d,status){$("statusDeviceId").value=d.id;$("newStatus").value=status;$("eventDate").value=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);$("eventNote").value="";$("eventManager").value=d.manager||profile.full_name||currentUser.email;$("eventPhotos").value="";togglePhotoField();$("statusDialog").showModal();}
function togglePhotoField(){$("faultPhotoField").classList.toggle("hidden",$("newStatus").value!=="Hư hỏng");}
async function saveStatusInner(){
  const id=$("statusDeviceId").value,status=$("newStatus").value,note=$("eventNote").value.trim(),actor=$("eventManager").value.trim(),when=new Date($("eventDate").value).toISOString();
  if(!note||!actor)return alert("Vui lòng nhập nội dung và nhân viên thực hiện.");
  const d=devices.find(x=>String(x.id)===String(id));
  const {error:e1}=await client.from("devices").update({status,fault_since:status==="Hư hỏng"?(d.status==="Hư hỏng"&&d.fault_since?d.fault_since:when):null,manager:actor,updated_at:new Date().toISOString()}).eq("id",id);
  if(e1)return alert(e1.message);
  const {error:e2}=await client.from("device_events").insert({device_id:id,status,note,actor_name:actor,created_at:when});
  if(e2)return alert("Đã đổi trạng thái nhưng chưa ghi được lịch sử: "+e2.message);
  if(status==="Hư hỏng"){
    const files=[...$("eventPhotos").files];
    if(files.length){
      const {count}=await client.from("device_photos").select("id",{count:"exact",head:true}).eq("device_id",id).eq("kind","fault");
      const rem=MAX_FAULT-(count||0);
      if(rem<=0)alert("Thiết bị đã có đủ 2 ảnh hư hỏng, ảnh mới không được lưu.");else await uploadPhotos(d,"fault",files,rem);
    }
  }
  if(status==="Bình thường")await removeFaultPhotos(id);
  $("statusDialog").close();await refresh();await openDetail(id);
}
async function saveStatus(){
  const sb=document.querySelector("#statusForm button[type=submit]");sb.disabled=true;const t=sb.textContent;sb.textContent="Đang lưu...";
  try{await saveStatusInner();}finally{sb.disabled=false;sb.textContent=t;}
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
  $("addDevice").classList.toggle("hidden",!isMaster());await refresh();show("dashboard","Tổng quan");cleanupPhotos();
}
$("loginForm").onsubmit=async e=>{e.preventDefault();$("loginError").textContent="";const {data,error}=await client.auth.signInWithPassword({email:$("email").value,password:$("password").value});if(error)$("loginError").textContent="Đăng nhập không thành công: "+error.message;else await enter(data.user);};
$("logout").onclick=async()=>{await client.auth.signOut();location.reload();};
document.querySelectorAll(".nav[data-view]").forEach(b=>b.onclick=()=>{activeCategory=null;if(b.dataset.view==="dashboard"){renderDashboard();show("dashboard","Tổng quan");}else if(b.dataset.view==="faults"){const a=devices.filter(d=>d.status!=="Bình thường");$("faultList").innerHTML=a.map(row).join("")||"<p class='muted'>Không có thiết bị cần xử lý.</p>";bindRows($("faultList"));show("faults","Báo hỏng");}});
document.querySelectorAll(".stat").forEach(b=>b.onclick=()=>{$("statusFilter").value=b.dataset.filter;activeCategory=null;renderList();show("list",b.dataset.filter);});
$("allDevices").onclick=()=>{activeCategory=null;$("statusFilter").value="";renderList();show("list","Tất cả thiết bị");};
$("search").oninput=renderList;$("statusFilter").onchange=renderList;
$("addDevice").onclick=()=>fillDeviceForm();$("cancelDialog").onclick=()=>$("deviceDialog").close();$("cancelStatus").onclick=()=>$("statusDialog").close();
$("newStatus").onchange=togglePhotoField;
$("photoPrev").onclick=()=>stepLightbox(-1);$("photoNext").onclick=()=>stepLightbox(1);$("photoClose").onclick=()=>$("photoDialog").close();
$("photoDialog").onclick=e=>{if(e.target===$("photoDialog")||e.target.classList.contains("photo-stage"))$("photoDialog").close();};
$("photoDialog").addEventListener("keydown",e=>{if(e.key==="ArrowLeft")stepLightbox(-1);if(e.key==="ArrowRight")stepLightbox(1);});
$("deviceForm").onsubmit=e=>{e.preventDefault();saveDevice();};$("statusForm").onsubmit=e=>{e.preventDefault();saveStatus();};
start().catch(e=>{$("loginError").textContent=e.message;});
