const $ = (id) => document.getElementById(id);
const stages = [
  { id:'equipment', duration:3, ar:['البداية','كل حكاية،\nلها بداية.','الشفشق والقمع الزجاجي يستقرّوا، استعدادًا لفنجان يستاهل الانتظار.','دخول الأدوات · لقطة مركّبة','الأدوات'], en:['THE BEGINNING','A moment\nin the making.','The glass server and dripper settle into place. A good cup starts with a little care.','Equipment entrance · composed shot','Equipment'] },
  { id:'equipment', duration:3, ar:['ورقة الفلتر','تفصيلة صغيرة.\nفرق كبير.','ورقة الفلتر تنزل بهدوء وتستقر داخل القمع.','نزول الفلتر · لقطة مركّبة','الفلتر'], en:['THE FILTER','A small detail.\nA beautiful difference.','The paper filter gently settles into the glass dripper.','Filter placement · composed shot','Filter'] },
  { id:'equipment', duration:2.4, ar:['البن المطحون','هنا تبدأ\nالرائحة.','البن المطحون ينساب داخل الفلتر.','انسياب البن','البن'], en:['THE GROUNDS','Where the\naroma begins.','Freshly ground coffee settles into the filter.','Falling coffee grounds','Grounds'] },
  { id:'bloom', duration:4.2, ar:['المياه والفقاقيع','لحظة القهوة\nوهي بتصحى.','المياه بتتوزّع، والبن بينتفخ، والفقاقيع بتظهر. التفاصيل دي من تصوير بريق نفسه.','من تصوير بريق · مياه وفقاقيع حقيقية','الفقاقيع'], en:['THE BLOOM','Watch the\ncoffee come alive.','Water meets the grounds. The coffee blooms and bubbles. Every detail is real Bareeq footage.','Filmed at Bareeq · real water and bloom','Bloom'] },
  { id:'equipment', duration:2.4, ar:['زاوية أقرب','صبّة هادية.\nمذاق يستاهل.','نرجع للقمع من الأمام، مع صبّة قصيرة وهادية.','زاوية أمامية · حركة مركّبة','من الأمام'], en:['ANOTHER PERSPECTIVE','A gentle pour.\nA richer moment.','A brief, gentle pour seen from the front.','Front view · composed motion','Front view'] },
  { id:'equipment', duration:2.8, ar:['قطرة بقطرة','كل قطرة،\nتكمّل الحكاية.','القهوة تتجمع داخل الشفشق، بهدوء.','التنقيط · لقطة مركّبة لاستكمال التسلسل','التنقيط'], en:['DROP BY DROP','Every drop\ntells the story.','The coffee collects in the server, one quiet drop at a time.','Dripping · composed continuation','Dripping'] },
  { id:'finale', duration:4, ar:['خذ الحكاية معاك','بريق،\nفي بيتك.','كيس بن بريق يظهر في نهاية الرحلة. بعدها نكمل إلى CoffeeStory.','نهاية الحكاية · كيس بريق','كيس بريق'], en:['TAKE THE RITUAL HOME','A little Bareeq.\nAll yours.','Our coffee bag closes the story, before the homepage continues into CoffeeStory.','The finale · Bareeq coffee','Bareeq bag'] },
];
let language='ar', index=0, running=false, automatic=false, elapsed=0, last=performance.now(), timer=0, transition=0;
const videos=[...document.querySelectorAll('video')];
const activeMedia=()=>index===3?$('surface'):null;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const load = (id) => $(id);
const playVideo = (video) => {if(!(video instanceof HTMLVideoElement))return;video.play().then(()=>{$('resume').hidden=true;}).catch(()=>{if(video===activeMedia()){$('resume').hidden=false;running=false;clearInterval(timer);renderControl();}});};
function renderControl(){ $('play').innerHTML=(running?(language==='ar'?'إيقاف مؤقت':'Pause'):(language==='ar'?'شغّل الحكاية':'Play the story'))+` <span>${running?'Ⅱ':'▶'}</span>`; $('frame').classList.toggle('paused',!running); }
function render(){
  const text=stages[index][language];document.documentElement.lang=language;document.documentElement.dir=language==='ar'?'rtl':'ltr';
  $('eyebrow').textContent=`0${index+1} / ${text[0]}`;$('title').textContent=text[1];$('description').textContent=text[2];$('source').textContent=text[3];$('shot-label').textContent=text[3];
  $('language').textContent=language==='ar'?'EN':'ع';$('preview-label').textContent=language==='ar'?'معاينة للمراجعة · لم تُنشر':'LOCAL MOTION REVIEW · UNPUBLISHED';
  $('hint').textContent=language==='ar'?'شغّلي التسلسل كاملًا، أو اختاري أي مرحلة من الشريط.':'Play the full sequence, or choose a chapter below.';
  $('footnote').textContent=language==='ar'?'مشهد متحرك بدون أشخاص. سطح القهوة الحقيقي معزول داخل الحركة، وبقية المراحل مركّبة.':'An animated composition without people. Real coffee-surface motion is isolated inside the scene; the supporting stages are composed.';
  $('replay').setAttribute('aria-label',language==='ar'?'إعادة من البداية':'Replay from beginning');$('resume').textContent=language==='ar'?'اضغطي لتشغيل الفيديو':'Tap to play the video';
  $('chapters').replaceChildren(...stages.map((s,i)=>{const b=document.createElement('button');b.innerHTML=`<span>0${i+1}</span>${s[language][4]}`;b.setAttribute('aria-current',i===index?'step':'false');b.addEventListener('click',()=>{automatic=false;show(i,true);});return b;}));renderControl();
}
function tick(){const now=performance.now();const delta=Math.min((now-last)/1000,.3);last=now;if(!running||document.hidden)return;const active=(activeMedia() || $(stages[index].id));if(active instanceof HTMLVideoElement){elapsed=active.currentTime;}else elapsed+=delta;
  $('progress').style.transform=`scaleX(${Math.min(elapsed/stages[index].duration,1)})`;
  if(automatic && elapsed>=stages[index].duration-.08){if(index<stages.length-1)show(index+1,true);else stop();}
}
function start(){running=true;last=performance.now();clearInterval(timer);timer=setInterval(tick,100);playVideo((activeMedia() || $(stages[index].id)));renderControl();}
function stop(){running=false;clearInterval(timer);videos.forEach(v=>v.pause());renderControl();}
function show(next,play=false){
  clearTimeout(transition);stop();index=next;elapsed=0;$('progress').style.transform='scaleX(0)';$('resume').hidden=true;
  const active=load(stages[index].id);if(index===3)$('surface').currentTime=0;
  document.querySelectorAll('.layer').forEach(layer=>layer.classList.toggle('active',layer===active));
  $('frame').dataset.stage=String(index);render();if(play)start();

}
videos.forEach(video=>video.addEventListener('ended',()=>{if(video!==activeMedia()||!running)return;if(automatic)show(index+1,true);else stop();}));
$('play').addEventListener('click',()=>{if(running)stop();else{automatic=true;if(index===6&&elapsed>=4)show(0,true);else start();}});
$('replay').addEventListener('click',()=>{automatic=true;show(0,true);});$('language').addEventListener('click',()=>{language=language==='ar'?'en':'ar';render();});$('resume').addEventListener('click',start);
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
new IntersectionObserver(([entry])=>{if(!entry.isIntersecting&&running)stop();},{threshold:.05}).observe($('frame'));
reduced.addEventListener('change',()=>{if(reduced.matches)stop();});
show(0);
