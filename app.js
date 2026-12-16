const $=s=>document.querySelector(s);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let communityBooks=[];
const allBooks=()=>[...(window.BOOKS||[]),...communityBooks];
const allowedIcons=["book-open","laptop","stars","feather","rocket","crown","leaf","wand"];
const iconSvg=name=>{const safe=allowedIcons.includes(name)?name:"book-open";return '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#i-'+safe+'"></use></svg>';};
function renderBooks(filter="",category="Alle"){
  const grid=$("#bookGrid"); if(!grid)return;
  const q=filter.toLocaleLowerCase("de");
  const list=allBooks().filter(b=>(category==="Alle"||b.category===category)&&[b.title,b.author,b.description,b.category].join(" ").toLocaleLowerCase("de").includes(q));
  grid.innerHTML=list.map(b=>'<article class="book-card"><div class="cover '+esc(b.color)+'">'+iconSvg(b.emoji||b.icon||"book-open")+'</div><h3>'+esc(b.title)+'</h3><p>'+esc(b.category)+' · '+esc(b.age||"ab 8")+'</p><a class="read-link" href="lesen.html?id='+encodeURIComponent(b.id)+'">Jetzt lesen</a></article>').join("")||'<div class="empty">Keine passenden Bücher gefunden.</div>';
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