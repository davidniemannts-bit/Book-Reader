const $=s=>document.querySelector(s);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let communityBooks=[];
const allBooks=()=>[...(window.BOOKS||[]),...communityBooks];
function renderBooks(filter="",category="Alle"){
  const grid=$("#bookGrid"); if(!grid)return;
  const q=filter.toLocaleLowerCase("de");
  const list=allBooks().filter(b=>(category==="Alle"||b.category===category)&&[b.title,b.author,b.description,b.category].join(" ").toLocaleLowerCase("de").includes(q));
  grid.innerHTML=list.map(b=>'<article class="book-card"><div class="cover '+esc(b.color)+'">'+esc(b.emoji||"📘")+'</div><h3>'+esc(b.title)+'</h3><p>'+esc(b.category)+' · '+esc(b.age||"ab 8")+'</p><a class="read-link" href="lesen.html?id='+encodeURIComponent(b.id)+'">Jetzt lesen →</a></article>').join("")||'<div class="empty">Keine passenden Bücher gefunden.</div>';
  const count=$("#bookCount"); if(count)count.textContent=list.length+" Bücher";
}
async function loadCommunityBooks(){
  try{const r=await fetch("/api/books");if(r.ok)communityBooks=await r.json();}catch(e){console.warn("Online-Bücher momentan nicht erreichbar.");}
}
document.addEventListener("DOMContentLoaded",async()=>{
  const search=$("#bookSearch");let category="Alle";
  await loadCommunityBooks();renderBooks();
  search?.addEventListener("input",()=>renderBooks(search.value,category));
  document.querySelectorAll("[data-category]").forEach(btn=>btn.addEventListener("click",()=>{
    document.querySelectorAll("[data-category]").forEach(x=>x.classList.remove("active"));
    btn.classList.add("active");category=btn.dataset.category;renderBooks(search?.value||"",category);
  }));
});