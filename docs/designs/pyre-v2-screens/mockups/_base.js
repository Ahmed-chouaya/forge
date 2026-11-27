(function(){
const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
const MOLTEN=[[0,0,0,0],[40,10,4,1],[80,16,4,1],[120,24,2,1],[160,32,0,1],[190,44,0,1],[218,58,0,1],[226,70,6,1],[236,84,10,1]];
const BRIGHT=[...MOLTEN,[255,120,40,1],[255,138,61,1],[255,176,46,1]];
const FLAME=[[0,0,0,0],[90,18,4,.25],[150,30,2,.45],[200,50,0,.65],[218,58,0,.8],[240,90,20,.9],[255,138,61,1],[255,176,46,1]];
function fire(cv,{pal=MOLTEN,decay=1.3,floor=3,src=1}={}){const r=cv.getBoundingClientRect(),C=3,w=Math.max(1,Math.ceil(r.width/C)),h=Math.max(1,Math.ceil(r.height/C));cv.width=w;cv.height=h;
 const x=cv.getContext('2d'),img=x.createImageData(w,h),M=pal.length-1,a=new Uint8Array(w*h);
 const step=()=>{for(let i=0;i<w;i++)a[(h-1)*w+i]=Math.random()<src?M:M-2;for(let y=0;y<h-1;y++)for(let i=0;i<w;i++){const d=Math.random()*decay*2|0;a[y*w+Math.min(w-1,Math.max(0,i-d+1))]=Math.max(floor,a[(y+1)*w+i]-(d&1))}
  for(let k=0;k<w*h;k++){const c=pal[Math.min(M,a[k])];img.data.set([c[0],c[1],c[2],c[3]*255],k*4)}x.putImageData(img,0,0)};
 for(let i=0;i<40;i++)step();if(!still)setInterval(step,70)}
document.querySelectorAll('.btn.lit').forEach(b=>{const c=document.createElement('canvas');b.prepend(c);fire(c)});
document.querySelectorAll('canvas.mark').forEach(c=>fire(c,{pal:FLAME,decay:1.2,floor:0}));
document.querySelectorAll('canvas.edge').forEach(c=>fire(c,{pal:FLAME,decay:2.0,floor:0,src:.6}));
document.querySelectorAll('.molten .fill canvas').forEach(c=>fire(c,{pal:BRIGHT,decay:.9,floor:5}));
const P={thinking:[[0,1,4,5],[1,2,5,6],[5,6,9,10],[4,5,8,9]],reading:[[0,4,8,12],[1,5,9,13],[2,6,10,14],[3,7,11,15]],
 building:[[12,13,14,15],[8,9,10,11,12,13,14,15],[4,5,6,7,8,9,10,11,12,13,14,15],[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15]],
 verifying:[[0,2,5,7,8,10,13,15],[1,3,4,6,9,11,12,14]],researching:[[5],[1,4,6,9],[0,2,5,8,10],[1,4,6,9]],waiting:[[5,6,9,10]],stuck:[[0,3,5,6,9,10,12,15]],done:[[3,4,6,8,9]],idle:[[5]],idea:[[1,4,5,6,9,13]]};
const COL={thinking:'var(--flame)',reading:'var(--spark)',building:'var(--ember)',verifying:'var(--flame)',researching:'var(--spark)',waiting:'var(--spark)',stuck:'var(--bad)',done:'var(--ok)',idle:'#6b5a48',idea:'var(--spark)'};
const LIVE=['thinking','reading','building','verifying','researching'];
document.querySelectorAll('.gl[data-s]').forEach((g,n)=>{const s=g.dataset.s;g.innerHTML='<i></i>'.repeat(16);const cells=[...g.children];let f=n%4;
 const draw=()=>{const on=P[s][f%P[s].length];cells.forEach((c,i)=>{c.style.background=on.includes(i)?(s==='building'?['var(--ember)','var(--flame)','var(--spark)'][(i+f)%3]:COL[s]):''});f++};
 draw();if(!still&&LIVE.includes(s))setInterval(draw,s==='building'?240:s==='reading'?170:420)});
})();
