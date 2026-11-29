(()=>{
  const root=document.getElementById('maple-atlas-concept');
  const $=s=>root.querySelector(s), $$=s=>[...root.querySelectorAll(s)];
  const DATA=__INLINE_MAP_DATA__;
  const mobile=matchMedia('(max-width:700px)');
  // Declared first: the companion can redraw the panel while it is still being set up.
  let hasInspected=false,noticeTimer=0,shownQuestHtml=null;
  const maps=new Map(DATA.maps.map(m=>[String(m.id),m]));
  const visualMaps=new Map(DATA.visualMaps.map(m=>[String(m.id),m]));
  const spots=new Map(DATA.spots.map(s=>[String(s.id),s]));
  // Spawn slots per map and monster ("mapId:monsterId"), for hunting a drop where it is densest.
  const spawnCount=new Map(DATA.maps.flatMap(m=>(m.monsters||[]).map(x=>[String(m.id)+':'+String(x.id),Number(x.spawns)||0])));
  const get=id=>maps.get(String(id));
  // A map's own world-map dot, or for an inner map (shop, park, dungeon floor) the dot it sits under.
  const spotOf=id=>get(id)?.spot||get(id)?.parentSpot||null;
  const anchor=id=>spots.get(spotOf(id));
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const state={from:'10000000',to:'10001000',selected:'10000012',panel:'place',category:'monsters',layer:'all',pick:false,level:18,status:{},zoom:1,dx:0,dy:0,route:[],routeActive:false,step:0,fitAll:false,focus:null,expanded:false};
  function restore(snapshot){
    const s=snapshot?.modelContent,p=snapshot?.privateContent||{};
    if(s?.preview!=='maple-atlas-data-v2')return false;
    const valid=new Set(DATA.quests.map(q=>q.id));
    state.status=Object.fromEntries(Object.entries(s.quests||{}).filter(([id,v])=>valid.has(id)&&['not-started','in-progress','completed','skipped'].includes(v)));
    state.routeActive=false; // Always open on where you are; a route is shown only when asked for.
    state.level=Math.max(1,Math.min(100,Number(s.level)||18));
    for(const key of ['from','to']){const m=get(s[key+'Id'])||DATA.maps.find(m=>m.name===s[key]);if(m)state[key]=String(m.id);}
    if(get(p.selected))state.selected=String(p.selected);
    if(['place','route','progress'].includes(p.panel))state.panel=p.panel;
    if(['monsters','npcs','quests','connections','crafting'].includes(p.category))state.category=p.category;
    if(['all','quests','shops'].includes(p.layer))state.layer=p.layer;
    return true;
  }
  restore(window.openai?.widgetState);
  function save(){try{window.openai?.setWidgetState?.({modelContent:{preview:'maple-atlas-data-v2',fromId:state.from,toId:state.to,from:get(state.from)?.name,to:get(state.to)?.name,level:state.level,quests:state.status,routeActive:state.routeActive},privateContent:{selected:state.selected,panel:state.panel,category:state.category,layer:state.layer}})?.catch(()=>{$('#mc-status').textContent='Could not save progress in this browser. Your changes are still on this page.';});}catch(_){$('#mc-status').textContent='Browser storage is unavailable.';}}
  function icon(name){return '<i data-lucide="'+name+'" aria-hidden="true"></i>';}
  function sprite(kind,item){const src=DATA.sprites[kind]?.[String(item.id)];return src?'<span class="mc-sprite"><img src="'+esc(src)+'" alt="'+esc(item.name)+' game sprite" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>':'<span class="mc-sprite" aria-hidden="true"></span>';}
  function icons(){if(globalThis.lucide)lucide.createIcons({attrs:{width:18,height:18}});}
  const localMaps=MapleLocalMaps.create({root,get:id=>get(id)||(visualMaps.has(String(id))?{...visualMaps.get(String(id)),localImage:visualMaps.get(String(id)).image,portals:[]}:null)});
  const previewImages=MapleMapImages.previews({root,get});
  const questFlow=MapleQuestFlow.create(DATA.quests),expandedQuests=new Set();
  let questHistoryOpen=false;
  const currentQuests=()=>questFlow.current(state.status,250);
  function mapPreview(m,next){return '<button type="button" class="mc-map-preview" data-localmap="'+m.id+'" data-next="'+(next||'')+'" data-lazy="'+(state.panel==='route')+'" aria-label="View local map of '+esc(m.name)+'">'+(m.minimap?'<span class="mc-preview-media"><img alt="" hidden decoding="async" referrerpolicy="no-referrer"><span class="mc-preview-message" role="status">Loading preview…</span></span>':'')+'<span class="mc-preview-caption">'+icon('scan')+'<span>View local map<small>'+(next?'See the portal to your next stop':'Explore the original game map')+'</small></span></span></button>';}
  function find(text){const v=text.toLowerCase().trim();if(!v)return null;const exact=DATA.maps.filter(m=>m.name.toLowerCase()===v);if(exact.length===1)return exact[0];const matches=DATA.maps.filter(m=>m.name.toLowerCase().includes(v));return matches.length===1?matches[0]:null;}
  function plan(){
    routeFresh=true;state.routeActive=true;state.fitAll=false;state.focus=null;state.dx=0;state.dy=0;state.zoom=1;state.step=0;arrivedAt=0;
    const queue=[[state.from]],seen=new Set();state.route=[];
    while(queue.length){const path=queue.shift(),last=path.at(-1);if(last===state.to){state.route=path;break;}if(seen.has(last))continue;seen.add(last);for(const edge of get(last)?.portals||[]){const id=String(edge.to);if(maps.has(id)&&!seen.has(id))queue.push([...path,id]);}}
  }
  let tracking=new Set();
  function relevantQuests(m){
    const names=new Set(m.npcs.map(n=>n.name));const mobs=new Set(m.monsters.map(n=>Number(n.id)));
    return currentQuests().filter(q=>names.has(q.npc)||q.objectives.some(o=>o.type==='mob'&&mobs.has(Number(o.id)))).map(q=>({...q,here:names.has(q.npc)?'NPC association':'Hunt objective here'})).sort((a,b)=>Number(tracking.has(b.id))-Number(tracking.has(a.id))||a.level-b.level);
  }
  function questRows(qs,empty='No next quests here yet. Earlier steps may need completing elsewhere.'){return qs.map(q=>{
    const status=state.status[q.id]||'not-started';const reward=[q.exp?q.exp.toLocaleString()+' EXP':'',q.mesos?q.mesos.toLocaleString()+' mesos':''].filter(Boolean).join(' · ');
    const objectives=q.objectives.map(o=>'<div class="mc-quest-item">'+(['mob','item'].includes(o.type)?sprite(o.type==='mob'?'monster':'item',o):'')+'<span>'+(o.type==='quest'?'Complete '+esc(o.name):esc(o.name)+' × '+o.count)+'</span></div>').join('');
    const rewards=(q.items||[]).map(o=>'<div class="mc-quest-item">'+sprite('item',o)+'<span>'+esc(o.name)+' × '+o.count+(o.guaranteed?'':' <small>Possible reward</small>')+'</span></div>').join('');
    const label={'not-started':'Not started','in-progress':'In progress',completed:'Completed',skipped:'Skipped'}[status];
    return '<details class="mc-quest" data-quest-card="'+q.id+'"'+(expandedQuests.has(q.id)?' open':'')+'><summary class="mc-quest-heading">'+(q.npcId?sprite('npc',{id:q.npcId,name:q.npc}):'')+'<span class="mc-quest-copy"><strong>'+esc(q.name)+'</strong><small>'+esc(q.npc||'Quest record')+' · Lv. '+q.level+'+</small><small class="mc-quest-state">'+label+'</small></span>'+icon('chevron-down')+'</summary><div class="mc-quest-body"><small>'+esc(q.here||'Quest journal')+' · '+(tracking.has(q.id)?'In your Quest Helper':'Level '+q.level+'+ · Check remaining requirements in game')+'</small>'+(objectives?'<div class="mc-quest-objectives"><strong>Requirements</strong>'+objectives+'</div>':'')+((reward||rewards)?'<div class="mc-quest-rewards"><strong>Rewards'+(reward?' · '+reward:'')+'</strong>'+rewards+'</div>':'')+'<select aria-label="Progress for '+esc(q.name)+'" data-quest="'+q.id+'">'+[['not-started','Not started'],['in-progress','In progress'],['completed','Completed'],['skipped','Skipped']].map(([v,n])=>'<option value="'+v+'" '+(status===v?'selected':'')+'>'+n+'</option>').join('')+'</select></div></details>';
  }).join('')||'<div class="mc-empty">'+esc(empty)+'</div>';}
  function notice(message){clearTimeout(noticeTimer);$('#mc-map-notice').textContent=message;$('#mc-map-notice').hidden=false;noticeTimer=setTimeout(()=>{$('#mc-map-notice').hidden=true;},4500);}
  function mobileChrome(){
    // The quest helper (Progress) opens almost to the top, so the quests are easy to read.
    root.classList.toggle('mc-sheet-tall',state.panel==='progress');
    const selected=get(state.selected),open=root.classList.contains('mc-sheet-open');
    $$('[data-mobile-panel]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mobilePanel===state.panel)));
    $('#mc-sheet-handle').setAttribute('aria-expanded',String(open));
    $('#mc-sheet-handle').setAttribute('aria-label',open?'Collapse details':'Expand details');
    let title='Explore Victoria Island',subtitle='Tap a town · Pinch to zoom';
    if(state.panel==='route'&&state.routeActive){title=get(state.from).name+' → '+get(state.to).name;subtitle=changes(state.route.length?state.route.length-1:0)+' · View directions';}
    else if(state.panel==='progress'){title='Quest helper';subtitle=questPanel.summary()||'Live quests from your game';}
    else if(hasInspected){title=selected.name;subtitle=selected.npcs.length+' NPCs · '+selected.monsters.length+' monster types';}
    $('#mc-peek-title').textContent=title;$('#mc-peek-subtitle').textContent=subtitle;
  }
  function setSheet(open){root.classList.toggle('mc-sheet-open',open);$('#mc-sheet-toggle').textContent=open?'Map':'Details';$('#mc-sheet-toggle').setAttribute('aria-expanded',String(open));mobileChrome();}
  function toggleSheet(){setSheet(!root.classList.contains('mc-sheet-open'));detail();camera();}
  $('#mc-sheet-toggle').onclick=toggleSheet;$('#mc-sheet-handle').onclick=toggleSheet;
  let sheetTouch=null;
  $('#mc-sheet-handle').onpointerdown=e=>{sheetTouch=e.clientY;};
  $('#mc-sheet-handle').onpointerup=e=>{if(sheetTouch===null)return;const distance=e.clientY-sheetTouch;sheetTouch=null;if(Math.abs(distance)>25){e.preventDefault();setSheet(distance<0);detail();camera();$('#mc-sheet-handle').onclick=null;setTimeout(()=>{$('#mc-sheet-handle').onclick=toggleSheet;},0);}};
  function openRoute(){
    if(!mobile.matches){$('#mc-from').focus();return;}
    $('#mc-from').value=get(state.from).name;$('#mc-to').value=get(state.to).name;
    $('#mc-route-note').textContent='Set your current map and where you want to go.';
    $('#mc-clear-route').hidden=!state.routeActive;
    $('#mc-route-slot').append($('#mc-form'));$('#mc-route-dialog').showModal();
  }
  $('#mc-route-dialog').addEventListener('close',()=>$('#mc-route-home').append($('#mc-form')));
  for(const [id,v] of [['mc-search-dialog','search'],['mc-look-dialog','look']])$('#'+id)?.addEventListener('close',()=>{if(document.documentElement.dataset.atlasView===v)askView('map');});
  // Portal hops from your current map, or null when there is no recorded route.
  function hops(id){if(!get(id))return null;if(String(id)===state.from)return 0;const seen=new Set([state.from]);let frontier=[state.from];for(let d=1;frontier.length&&d<60;d++){const next=[];for(const at of frontier)for(const e of get(at)?.portals||[]){const to=String(e.to);if(seen.has(to)||!maps.has(to))continue;if(to===String(id))return d;seen.add(to);next.push(to);}frontier=next;}return null;}
  // Directions from your current map (or the live companion location) to a map.
  // hunt: {monster, name} when the trip is to hunt a monster there (its spawn points are shown);
  // npc: {name} when it is to talk to an NPC there (marked, and the arrow leads to it).
  // Maple Atlas Companion's card over the game shows one view at a time (data-atlas-view):
  // going to the map or to a route from another view asks the card to follow.
  function askView(v){const cur=document.documentElement.dataset.atlasView;if(!cur||cur===v||cur==='map')return;try{webkit.messageHandlers.atlasView.postMessage(v);}catch(_){}}
  function navigateTo(id,hunt=null,npc=null){const m=get(id);if(!m)return;askView('directions');for(const d of $$('.mc-mobile-dialog'))if(d.open)d.close();state.hunt=hunt?{map:String(id),monster:String(hunt.monster),name:String(hunt.name||'')}:null;state.npc=npc?.name?{map:String(id),name:String(npc.name)}:null;navDismissed=false;state.to=String(id);$('#mc-to').value=m.name;$('#mc-from').value=get(state.from)?.name||'';state.panel='route';plan();setSheet(true);render();camera();
    setTimeout(autoNavigate,350);$('#mc-status').textContent=state.route.length?'Directions to '+m.name+(liveFresh&&state.from===liveLocation?' · From your detected location':' · From '+(get(state.from)?.name||'your start')):'No recorded route to '+m.name+' from '+(get(state.from)?.name||'here');save();}
  const search=MapleSearchUI.create({root,url:DATA.searchCatalog,marketUrl:DATA.marketCatalog,
    onMap:(id,kind)=>{if(['monster','npc','quest'].includes(kind))state.category={monster:'monsters',npc:'npcs',quest:'quests'}[kind];inspect(id);},
    onNavigate:navigateTo,routeLength:hops,spawns:(monster,map)=>spawnCount.get(String(map)+':'+String(monster))||0,
    questMarkup:id=>questRows(DATA.quests.filter(q=>q.id===id)),
    onStatus:(id,value)=>{state.status[id]=value;if(['completed','skipped'].includes(value))expandedQuests.delete(id);detail();markers();save();},
    currentQuestIds:()=>new Set(currentQuests().map(q=>q.id)),
    questStatus:id=>({'not-started':'Not started','in-progress':'In progress',completed:'Completed',skipped:'Skipped'}[state.status[id]||'not-started']),
    remainingQuests:id=>{const q=DATA.quests.find(q=>q.id===id);return q?questFlow.remaining(q,state.status).map(id=>DATA.quests.find(q=>q.id===id)?.name||id):[];}
  });
  $$('[data-close-dialog]').forEach(b=>b.onclick=()=>$('#'+b.dataset.closeDialog).close());
  const questPanel=MapleQuestPanel.create({quests:DATA.quests,maps:DATA.maps,sprite,spriteURL:(kind,id)=>DATA.sprites[kind]?.[String(id)]||null,esc,icon,hops,navigate:navigateTo,channel:root.dataset.channel||'main',
    openEntity:(type,name)=>{void search.show(type,name);},openCompanion:()=>$('#mc-mobile-companion').click(),
    status:()=>state.status,setStatus:changes=>{Object.assign(state.status,changes);save();}});
  // Pinned quests for the computer's overlay row; sent when they change and every 15 s.
  let pinsSent='',pinsSentAt=0;
  function pushPins(force=false){const v=[...orePins(),...questPanel.pins()].slice(0,3),key=JSON.stringify(v);if(!force&&key===pinsSent&&Date.now()-pinsSentAt<15000)return;if(companion?.pins?.(v)){pinsSent=key;pinsSentAt=Date.now();}}
  setInterval(()=>pushPins(),5000);
  questPanel.onChange(()=>{setTimeout(()=>pushPins(),0);tracking=new Set(questPanel.tracked().map(q=>q.quest?.id).filter(Boolean));if(state.panel==='progress')detail();else mobileChrome();if(state.layer==='quests')markers();});
  function openProfile(){$('#mc-profile-dialog').showModal();}
  $('#mc-mobile-profile').onclick=openProfile;
  $('#mc-desktop-quests').onclick=()=>{state.panel='progress';setSheet(true);detail();camera();save();};
  // Navigation: the live map opens by itself during a route on a phone, until you close it.
  let navDismissed=false;
  const huntOn=id=>state.hunt&&state.hunt.map===String(id)?state.hunt:null;
  // The NPC you are going to, on its map: {name, x, y} (where it stands), else null.
  const npcOn=id=>{if(!state.npc||state.npc.map!==String(id))return null;const n=(get(id)?.npcs||[]).find(x=>x.name===state.npc.name);return n&&Number.isFinite(n.x)?{id:n.id,name:n.name,x:n.x,y:n.y}:null;};
  function autoNavigate(){
    if(!mobile.matches||!state.routeActive||navDismissed||$('#mc-local-dialog').open||!state.route.length)return;
    const at=liveFresh&&state.route.includes(liveLocation)?liveLocation:state.route[Math.min(state.step,state.route.length-1)],i=state.route.indexOf(at);
    if(i>=0&&(i<state.route.length-1||huntOn(at)||npcOn(at)))localMaps.open(at,state.route[i+1]||'',huntOn(at),npcOn(at));
  }
  let lookUI=null;
  let liveLocation=null,liveFresh=false,livePosition=null,liveHint='',liveAt=0,linkPhase='',searchTimer=null;
  const GRACE=15000;
  // While the computer briefly cannot read the map name, keep showing the last map; after
  // GRACE, say what to do.
  function showSearching(){
    const m=liveLocation&&(get(liveLocation)||visualMaps.get(liveLocation)),since=Date.now()-liveAt;
    clearTimeout(searchTimer);
    if(m&&since<GRACE){$('#mc-companion-badge').textContent='Live · '+m.name;$('#mc-status').textContent='Live · '+m.name;searchTimer=setTimeout(()=>{if(linkPhase==='searching')showSearching();},GRACE-since+50);return;}
    $('#mc-companion-badge').textContent=m?'Map name not visible · Last seen '+m.name:'Map name not visible · Press + on the minimap';
    $('#mc-status').textContent='Press + on the in-game minimap so its map name shows'+(m?' · Last seen '+m.name:'');
  }
  // Portal on the live map that leads to the next stop of the active route.
  function nextPortal(){
    if(!state.routeActive||!livePosition)return null;
    const i=state.route.indexOf(livePosition.id);if(i<0||i>=state.route.length-1)return null;
    return get(livePosition.id)?.portals.find(e=>String(e.to)===state.route[i+1]&&Number.isFinite(Number(e.x)))||null;
  }
  function hintText(){
    if(!livePosition||!liveFresh||Date.now()-livePosition.at>6000)return '';
    const portal=nextPortal();
    if(portal)return MapleMinimapPosition.guidance(livePosition,{x:Number(portal.x),y:Number(portal.y)})?.text||'';
    const npc=state.routeActive&&npcOn(livePosition.id);
    return npc?MapleMinimapPosition.guidance(livePosition,npc,{what:npc.name})?.text||'':'';
  }
  function clearPosition(){livePosition=null;liveHint='';localMaps.setPlayer(null);}
  // Navigation for the computer's overlay on the game: the map you are on, where to go on it
  // (portal or best spot, in map pixels), the step and the live hint. Sent when it changes.
  let navSent='',navSentAt=0;
  function navState(){
    if(!state.routeActive||!state.route.length)return {active:false};
    const isLive=liveFresh&&state.route.includes(liveLocation),i=isLive?state.route.indexOf(liveLocation):Math.max(0,Math.min(state.step,state.route.length-1));
    const id=state.route[i],p=get(id),next=state.route[i+1],edge=p?.portals.find(e=>String(e.to)===next);
    const target=edge&&Number.isFinite(Number(edge.x))&&Number.isFinite(Number(edge.y))?{kind:'portal',label:MapleLocalMaps.instruction(edge,get(next)?.name),x:Math.round(Number(edge.x)),y:Math.round(Number(edge.y))}
      :npcOn(id)?{kind:'npc',label:'Talk to '+npcOn(id).name,x:npcOn(id).x,y:npcOn(id).y}:{kind:'arrived',label:huntText(id)||'You have arrived.'};
    return {active:true,map:String(id),name:p?.name||'',dest:get(state.to)?.name||'',step:i+1,steps:state.route.length,live:isLive,target,hint:liveHint||''};
  }
  function pushNav(force=false){const v=navState(),key=JSON.stringify(v);if(!force&&key===navSent&&Date.now()-navSentAt<10000)return;if(companion?.nav?.(v)){navSent=key;navSentAt=Date.now();}}
  setInterval(()=>pushNav(),5000);
  const companion=MapleCompanionUI.create({root,maps:DATA.maps,visualMaps:DATA.visualMaps,onLocation:value=>{
    const m=get(value.id)||visualMaps.get(value.id);if(!m)return;
    liveAt=Date.now();linkPhase='live';clearTimeout(searchTimer);
    const changed=liveLocation!==value.id||(get(value.id)&&state.from!==value.id),wasFresh=liveFresh;if(liveLocation!==value.id)clearPosition();liveLocation=value.id;liveFresh=true;
    $('#mc-companion-badge').hidden=false;$('#mc-companion-badge').textContent='Live · '+m.name;
    $('#mc-status').textContent='Live · '+m.name;
    if(!changed){if(!wasFresh&&state.panel==='route')detail();return;}
    if(!get(value.id)){state.routeActive=false;state.route=[];state.fitAll=true;render();$('#mc-status').textContent='Live · '+m.name+' · Outside route coverage';localMaps.open(value.id);return;}
    // In the live view, walking into the next map switches the view to it (navigation mode).
    const navigating=$('#mc-local-dialog').open&&state.routeActive;
    if($('#mc-local-dialog').open&&!navigating)$('#mc-local-dialog').close();
    state.from=String(m.id);state.selected=String(m.id);hasInspected=true;$('#mc-from').value=m.name;
    if(state.routeActive)plan();
    if(navigating){const i=state.route.indexOf(String(m.id));if(i>=0)localMaps.open(String(m.id),state.route[i+1]||'',huntOn(m.id),npcOn(m.id));else $('#mc-local-dialog').close();}
    else autoNavigate();
    const a=anchor(m.id);if(a){state.focus=a.id;state.fitAll=false;state.dx=0;state.dy=0;state.zoom=1;}
    render();camera();checkArrival();
  },onPosition:value=>{
    if(value.id!==liveLocation)return;
    const m=get(value.id)||visualMaps.get(value.id);
    livePosition={id:value.id,x:value.x,y:value.y,at:Date.now()};localMaps.setPlayer(livePosition);
    const hint=hintText();
    $('#mc-status').textContent='Live · '+(m?.name||'Current map')+(hint?' · '+hint:' · Position found');
    if(hint!==liveHint){liveHint=hint;if(state.panel==='route')detail();}
    pushNav();if(arrivedAt)checkArrival();
  },onQuests:value=>questPanel.update(value),onLook:value=>lookUI?.received(value),onShow:what=>{
    // The Atlas button on the game (Maple Atlas Companion) opens a view over the game.
    for(const d of root.querySelectorAll('dialog[open]'))d.close();
    if(what==='search')search.open();else if(what==='quests')$('#mc-mobile-journal').click();else if(what==='directions'){if(mobile.matches&&!document.documentElement.dataset.atlasView)openRoute();else{state.panel='route';setSheet(true);detail();camera();save();if(!state.routeActive){$('#mc-to').focus();$('#mc-to').select();}}}else if(what==='look')lookUI?.open();else if(what==='map'){state.panel='place';detail();camera();save();}
  },onConnection:phase=>{
    questPanel.setConnection(phase);linkPhase=phase;if(phase!=='searching')clearTimeout(searchTimer);
    const wasFresh=liveFresh;if(['stale','searching','reconnecting','failed','disconnected'].includes(phase)&&liveHint){liveHint='';if(state.panel==='route')detail();}
    if(['failed','disconnected'].includes(phase))clearPosition();
    $('#mc-companion-badge').hidden=false;
    if(phase==='stale'){liveFresh=false;$('#mc-companion-badge').textContent='Connected · Location paused';$('#mc-status').textContent='Tracking paused · Last location retained';}
    if(phase==='searching'){liveFresh=false;showSearching();}
    if(phase==='connected')$('#mc-companion-badge').textContent='Connected · Waiting for your map';
    if(phase==='connected'){setTimeout(()=>pushNav(true),500);setTimeout(()=>pushPins(true),700);}
    if(phase==='pairing'){liveFresh=false;$('#mc-companion-badge').textContent='Not connected · Finish pairing';}
    if(phase==='linking'){liveFresh=false;$('#mc-companion-badge').textContent='Connecting to the companion…';}
    if(phase==='resuming'){liveFresh=false;$('#mc-companion-badge').textContent='Reconnecting to your Mac…';$('#mc-status').textContent='Reconnecting to your Mac · Last location retained';}
    if(phase==='reconnecting'){liveFresh=false;$('#mc-companion-badge').textContent='Connection interrupted · Reconnecting';$('#mc-status').textContent='Device connection interrupted · Last location retained';}
    if(phase==='failed'){liveLocation=null;liveFresh=false;$('#mc-companion-badge').textContent='Connection failed · Try again';$('#mc-status').textContent='Companion is not connected';}
    if(phase==='disconnected'){liveLocation=null;liveFresh=false;$('#mc-companion-badge').textContent='Companion disconnected';$('#mc-status').textContent='Location set manually · Companion is disconnected';}
    if(wasFresh&&!liveFresh&&state.panel==='route')detail();
  }});
  // Full screen on demand; an installed app (Add to Home screen) is full screen already.
  const fullscreenButton=$('#mc-fullscreen'),installed=matchMedia('(display-mode: fullscreen), (display-mode: standalone)');
  function syncFullscreen(){fullscreenButton.hidden=!document.documentElement.requestFullscreen||installed.matches;fullscreenButton.querySelector('strong').textContent=document.fullscreenElement?'Exit full screen':'Full screen';}
  fullscreenButton.onclick=()=>{$('#mc-profile-dialog').close();if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});else document.documentElement.requestFullscreen({navigationUI:'hide'}).catch(()=>notice('This browser cannot hide its bars. Use Add to Home screen instead.'));};
  document.addEventListener('fullscreenchange',syncFullscreen);syncFullscreen();
  $('#mc-mobile-journal').onclick=()=>{$('#mc-profile-dialog').close();state.panel='progress';setSheet(true);detail();camera();save();};
  $('#mc-mobile-directions').onclick=openRoute;
  $('#mc-mobile-locate').onclick=()=>{if(liveFresh&&liveLocation&&!get(liveLocation)){localMaps.open(liveLocation);return;}const a=anchor(state.from);setSheet(false);if(a){state.focus=a.id;state.zoom=1;state.dx=0;state.dy=0;camera();notice('Starting at '+get(state.from).name+(liveFresh&&state.from===liveLocation?' · Screen detected':' · Set manually'));}else{inspect(state.from);notice('This map has no reviewed atlas position.');}};
  // Back to the default view: where you are, no route.
  const changes=n=>n===1?'1 map change':n+' map changes';
  // Ores tab: every crafting material (ore, rare ore, gem, Maker item) the monsters on this map
  // can drop, best chance first, with who drops it (MapleClassic Wiki drop tables, cached).
  const oreSources=MapleItemSources.create({channel:root.dataset.channel||'main'});
  // Look: what is on a screenshot of the game (src/look-ui.js, src/look.js).
  lookUI=MapleLookUI.create({root,maps:DATA.maps,quests:DATA.quests,look:DATA.look,catalogUrl:DATA.searchCatalog,request:req=>companion.look(req),answer:(req,card)=>companion.lookResult(req,card),progress:(req,text)=>companion.lookProgress?.(req,text),prices:{of:e=>search.priceOf(e),history:n=>search.priceHistory(n),watch:fn=>search.watchPrices(fn),view:on=>search.viewPrices(on)},
    liveMap:()=>liveLocation,openEntity:(type,name)=>{$('#mc-look-dialog').close();if(name)void search.show(type,name);},
    connected:()=>companion.connected,esc,icon,icons});
  $('#mc-look').onclick=()=>lookUI.open();
  // Look's recognition runs on the computer (Maple Atlas Companion): nothing to download here.
  let oreDrops=null,oreState='idle';
  const ORE_PIN_KEY='maple-atlas-pin-ores';
  let oresPinned=false;try{oresPinned=localStorage.getItem(ORE_PIN_KEY)==='on';}catch(_){}
  const CDN='https://cdn.jsdelivr.net/gh/ohmi69/osms_datamine_dashboard@';
  const orePic=item=>DATA.sprites.item?.[String(item.id)]||CDN+'a44f101bffa8272164ca47484ab18c078dcab0a0/data/current/images/items/'+String(item.id).padStart(8,'0')+'.png';
  const monsterPic=mon=>mon?DATA.sprites.monster?.[String(mon.id)]||null:null;
  const pct=v=>v==null?'?':(v>=10?Math.round(v):v>=1?v.toFixed(1):v.toFixed(2))+'%';
  function loadOreDrops(){
    if(oreDrops||oreState==='loading')return;
    oreState='loading';
    oreSources.craftDrops((DATA.crafting||[]).map(c=>c.name)).then(r=>{oreDrops=r;oreState='ready';}).catch(()=>{oreState='error';})
      .finally(()=>{if(state.category==='crafting')detail();pushPins();});
  }
  // The ores and gems the monsters on map m drop: [{item, best, from: [{monster, rate, mon}]}],
  // best chance first; null while the drop tables load.
  function oresFor(m){
    if(!oreDrops)return null;
    const here=new Map((m?.monsters||[]).map(x=>[x.name,x])),kinds=new Map((DATA.crafting||[]).map(c=>[c.name,c])),byItem=new Map();
    for(const d of oreDrops){if(!here.has(d.monster)||!kinds.has(d.item))continue;const e=byItem.get(d.item)||{item:kinds.get(d.item),from:[]};e.from.push({...d,mon:here.get(d.monster)});byItem.set(d.item,e);}
    return [...byItem.values()].map(e=>({...e,from:e.from.sort((a,b)=>(b.rate??0)-(a.rate??0)),best:e.from.some(f=>f.rate!=null)?Math.max(...e.from.map(f=>f.rate??0)):null})).sort((a,b)=>(b.best??-1)-(a.best??-1));
  }
  // The pinned ores for the game overlay: the live map's (or the chosen map's) best six, each
  // with the monster that drops it most and the chance (icon paths under the datamine CDN).
  function orePins(){try{return orePinsNow();}catch(_){return [];}}   // also called before this part of the page has started
  function orePinsNow(){
    if(!oresPinned)return [];
    const id=(liveFresh&&get(liveLocation)?liveLocation:null)||(get(state.selected)?state.selected:null);
    const m=id&&get(id);if(!m)return [];
    if(!oreDrops){loadOreDrops();return [];}
    const list=(oresFor(m)||[]).slice(0,6);if(!list.length)return [];
    const path=u=>u&&u.startsWith(CDN)?u.slice(CDN.length):'';
    return [{t:'Ores · '+m.name,r:false,k:'ores',o:list.map(e=>({n:e.item.name.slice(0,40),h:null,d:null,i:path(orePic(e.item)),m:path(monsterPic(e.from[0]?.mon)),p:e.from[0]?.rate??null}))}];
  }
  function renderOres(items,m){
    if(!(m.monsters||[]).length){items.innerHTML='<div class="mc-empty">No monsters in '+esc(m.name)+', so nothing drops here.</div>';return;}
    const list=oresFor(m);
    if(!list){
      items.innerHTML='<div class="mc-empty">'+(oreState==='error'?'Couldn’t reach the MapleClassic Wiki for drop tables. <button type="button" class="cursor-interaction" id="mc-ores-retry">Try again</button>':'Looking up what drops here…')+'</div>';
      if($('#mc-ores-retry'))$('#mc-ores-retry').onclick=()=>{oreState='idle';renderOres(items,m);};
      if(oreState!=='error')loadOreDrops();
      return;
    }
    const pin='<div class="mc-ore-pin"><button type="button" class="mc-qh-pin" id="mc-ores-pin" aria-pressed="'+oresPinned+'" aria-label="'+(oresPinned?'Unpin the ores from the game overlay':'Pin the ores to the game overlay')+'">'+icon(oresPinned?'pin':'pin-off')+'</button><span>'+(oresPinned?'Shown on the game window for the map you are on':'Show these on the game window (follows the map you are on)')+'</span></div>';
    items.innerHTML=list.length?pin+list.map(e=>
      '<button type="button" class="mc-row mc-ore cursor-interaction" data-ore="'+esc(e.item.name)+'"><span class="mc-sprite"><img src="'+esc(orePic(e.item))+'" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()"></span><div><strong>'+esc(e.item.name)+'</strong><small>'+esc(e.item.kind)+' · '+(e.best==null?'chance not recorded':'best '+pct(e.best))+'</small>'+
      '<span class="mc-ore-from">'+e.from.map(f=>'<span class="mc-ore-mob">'+(monsterPic(f.mon)?'<img src="'+esc(monsterPic(f.mon))+'" alt="" loading="lazy">':'')+'<span>'+esc(f.monster)+'</span>'+(f.rate==null?'':'<b>'+pct(f.rate)+'</b>')+'</span>').join('')+'</span></div></button>').join('')+
      '<div class="mc-datahint">Drop chances per kill from the MapleClassic Wiki (community data, CC BY-NC-SA 4.0).</div>'
      :'<div class="mc-empty">None of the monsters in '+esc(m.name)+' drops ores or gems, as far as the wiki knows.</div>';
    // One handler on the list (the page appends to it afterwards, which drops handlers on rows).
    items.onclick=e=>{
      if(e.target.closest('#mc-ores-pin')){oresPinned=!oresPinned;try{localStorage.setItem(ORE_PIN_KEY,oresPinned?'on':'off');}catch(_){}pushPins(true);detail();return;}
      const ore=e.target.closest('[data-ore]');if(ore)void search.show('item',ore.dataset.ore);
    };
  }
  // At a hunt destination: the map itself is the goal (no particular spot).
  function huntText(id){const h=huntOn(id);if(!h)return '';const n=(get(id)?.monsters||[]).find(x=>String(x.id)===h.monster)?.spawns;return 'You have arrived. Hunt '+h.name+' here'+(n?' ('+n+' spawn points on this map)':'')+'.';}
  // Arrival ends the route by itself: a map destination 10 s after you walk in (the arrival
  // text shows that long); an NPC destination as soon as you stand next to the NPC, after a
  // minute there, or after 20 s when your dot is not seen on that map (no minimap on it).
  let arrivedAt=0,arrivedTimer=null;
  function checkArrival(){
    clearTimeout(arrivedTimer);arrivedTimer=null;
    const last=state.route[state.route.length-1];
    if(!state.routeActive||!last||!liveFresh||liveLocation!==last){arrivedAt=0;return;}
    if(!arrivedAt)arrivedAt=Date.now();
    const npc=npcOn(last),positioned=livePosition&&livePosition.id===last,wait=npc?(positioned?60000:20000):10000;
    const near=!!(npc&&livePosition&&livePosition.id===last&&Math.hypot(livePosition.x-npc.x,livePosition.y-npc.y)<=250);
    if(near||Date.now()-arrivedAt>=wait){const name=get(last)?.name||'';endRoute();pushNav(true);$('#mc-status').textContent='Live · '+name+' · You arrived, route ended';return;}
    arrivedTimer=setTimeout(checkArrival,Math.max(500,wait-(Date.now()-arrivedAt)));
  }
  function endRoute(){navDismissed=false;arrivedAt=0;clearTimeout(arrivedTimer);arrivedTimer=null;state.hunt=null;state.npc=null;state.route=[];state.routeActive=false;state.panel='place';state.step=0;const a=anchor(state.from);state.fitAll=!a;state.focus=a?.id||null;state.zoom=a?1:1.3;state.dx=0;state.dy=0;hasInspected=false;if($('#mc-route-dialog').open)$('#mc-route-dialog').close();setSheet(false);render();save();}
  const byHand=()=>{if(state.routeActive)navDismissed=true;};
  $('#mc-local-close').addEventListener('click',byHand);$('#mc-local-dialog').addEventListener('cancel',byHand);$('#mc-local-dialog').addEventListener('click',e=>{if(e.target===$('#mc-local-dialog'))byHand();});
  $('#mc-clear-route').onclick=endRoute;$('#mc-route-chip').onclick=endRoute;
  $$('[data-mobile-panel]').forEach(b=>b.onclick=()=>{
    if(b.dataset.mobilePanel==='route'&&!state.routeActive){openRoute();return;}
    state.panel=b.dataset.mobilePanel;
    if(state.panel==='place'){hasInspected=false;setSheet(false);}else setSheet(true);
    detail();camera();save();
  });
  mobile.addEventListener('change',()=>{if(!mobile.matches){for(const d of $$('.mc-mobile-dialog'))if(d.open)d.close();$('#mc-route-home').append($('#mc-form'));}detail();camera();});
  function detail(){
    const wasQuests=shownQuestHtml;shownQuestHtml=null;
    $$('.mc-tabs button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.panel===state.panel)));root.dataset.panel=state.panel;root.dataset.route=String(Boolean(state.routeActive));
    const m=get(state.selected),box=$('#mc-detail');if(!m)return;
    if(mobile.matches&&state.panel==='place'&&!hasInspected){
      box.innerHTML='<div class="mc-eyebrow">Your world</div><h3>Explore Victoria Island</h3><div class="mc-secondary">Choose a town to see quests, NPCs and places.</div>'+DATA.maps.filter(p=>p.town&&anchor(p.id)).map(p=>'<button type="button" class="mc-search-result" data-inspect="'+p.id+'">'+icon('map-pin')+'<span><strong>'+esc(p.name)+'</strong><small>'+p.npcs.length+' NPCs · Explore town</small></span></button>').join('');
    }else if(state.panel==='route'&&!state.routeActive){
      box.innerHTML='<div class="mc-eyebrow">Directions</div><h3>Where to?</h3><div class="mc-secondary">You are at '+esc(get(state.from)?.name||'an unknown map')+'. Choose a destination above, or tap Directions on any place.</div>';
    }else if(state.panel==='route'){
      // Navigation shows the map you are on now; the whole list folds into "All steps".
      const n=state.route.length-1,isLive=liveFresh&&state.route.includes(liveLocation);
      const now=isLive?state.route.indexOf(liveLocation):Math.max(0,Math.min(state.step,n));
      const stepOf=i=>{const id=state.route[i],p=get(id),next=state.route[i+1];return {id,p,next,edge:p.portals.find(e=>String(e.to)===next),badge:i===0?'A':i===n?'B':i};};
      let body='<div class="mc-empty">Try a different start. Some scripted destinations are not included in this snapshot.</div>';
      if(n>=0){
        const s=stepOf(now),then=s.next?get(s.next):null;
        body='<section class="mc-now" aria-label="Current map"><div class="mc-now-head"><div><div class="mc-eyebrow">'+(isLive?'You are here':'Step '+(now+1)+' of '+(n+1))+'</div><button type="button" data-inspect="'+s.id+'" class="mc-step-name">'+esc(s.p.name)+'</button></div></div>'
          +'<p class="mc-now-text">'+esc(s.edge?MapleLocalMaps.instruction(s.edge,then?.name):npcOn(s.id)?'You have arrived. '+npcOn(s.id).name+' is marked on the map.':huntText(s.id)||'You have arrived.')+'</p>'
          +(liveHint&&s.id===livePosition?.id?'<p class="mc-live-hint" role="status">'+esc(liveHint)+'</p>':'')
          +(s.next||huntOn(s.id)||npcOn(s.id)?'<button type="button" id="mc-live-view" class="mc-primary mc-live-view">'+icon('navigation')+(s.next?(isLive?'Live map · you and the way to the portal':'Map · the portal to take'):npcOn(s.id)?(isLive?'Live map · you and '+esc(npcOn(s.id).name):'Map · where '+esc(npcOn(s.id).name)+' stands'):(isLive?'Live map · you and the spawn points':'Map · the spawn points'))+'</button>':'')
          +(then?'<p class="mc-now-next">Then: '+esc(then.name)+'</p>':'')+'</section>'
          +'<div class="mc-secondary" style="margin-top:10px">'+(isLive?'Position from your screen':'Connect the companion to follow your position')+'</div>'
          +'<details class="mc-allsteps"><summary>All steps ('+(n+1)+')</summary><ol class="mc-steplist">'+state.route.map((id,i)=>{const t=stepOf(i);return '<li'+(i===now?' aria-current="step"':'')+'><span class="mc-step-badge">'+t.badge+'</span><button type="button" data-inspect="'+id+'" class="mc-step-name">'+esc(t.p.name)+'</button><p>'+esc(t.edge?MapleLocalMaps.instruction(t.edge,get(t.next)?.name):'You have arrived.')+'</p></li>';}).join('')+'</ol></details>';
      }
      box.innerHTML='<div class="mc-route-head"><div class="mc-eyebrow">Your route</div><button type="button" id="mc-edit-route" class="mc-edit-route">Change route</button></div><h3>'+esc(get(state.to).name)+'</h3><div class="mc-secondary">'+(n<0?'No recorded route found':changes(n)+' · Fewest recorded portals')+'</div>'+body;
      // Ending the route lives in the route bar on the map; the panel only offers a change.
      $('#mc-edit-route').onclick=openRoute;
      if($('#mc-live-view'))$('#mc-live-view').onclick=()=>{const s=stepOf(now);navDismissed=false;localMaps.open(s.id,s.next||'',huntOn(s.id),npcOn(s.id));};
    }else if(state.panel==='progress'){
      const history=DATA.quests.filter(q=>['completed','skipped'].includes(state.status[q.id]));
      const html=questPanel.html()+(history.length?'<details class="mc-quest-history"'+(questHistoryOpen?' open':'')+'><summary>Completed & skipped <span>'+history.length+'</span>'+icon('chevron-down')+'</summary><p>Review a quest or change its status.</p>'+questRows(history)+'</details>':'')+'<div id="mc-journal-storage" class="mc-datahint" role="status">'+esc($('#mc-save-status').textContent)+'</div>';
      // Redrawn only when what it shows changed, so it does not flicker or lose its scroll.
      if(html!==wasQuests){box.innerHTML=html;questPanel.bind(box);}
      shownQuestHtml=html;
    }else{
      const a=anchor(m.id),members=a?a.members.map(get).filter(Boolean):[];
      const categories=[['monsters','Monsters'],['crafting','Ores'],['npcs','NPCs'],['quests','Quests'],['connections','Places']];
      box.innerHTML='<div class="mc-eyebrow">'+esc(m.street)+' · '+(m.town?'Town':'Field')+'</div><h3>'+esc(m.name)+'</h3><div class="mc-secondary">'+m.npcs.length+' NPCs · '+m.monsters.length+' monster types · '+m.portals.length+' recorded exits</div><div class="mc-placeactions"><button type="button" id="mc-go" class="mc-primary cursor-interaction">Directions</button><button type="button" id="mc-start" class="cursor-interaction">Start here</button></div>'+mapPreview(m)+(!a?'<div class="mc-datahint">Atlas position not reviewed. Use the connections below.</div>':a.schematic?'<div class="mc-datahint">◇ Schematic position · Portal connections are recorded; this point is placed to explain the forest path.</div>':'')+'<div class="mc-category">'+categories.map(([c,n])=>'<button type="button" class="cursor-interaction" data-category="'+c+'" aria-pressed="'+(c===state.category)+'">'+n+'</button>').join('')+'</div><div id="mc-items"></div>';
      const items=$('#mc-items');
      if(state.category==='monsters')items.innerHTML=m.monsters.length?m.monsters.map(mon=>'<div class="mc-row">'+sprite('monster',mon)+'<div><strong>'+esc(mon.name)+'</strong><small>Level '+mon.level+' · '+mon.exp+' EXP</small><small>'+mon.spawns+' recorded spawn points</small></div></div>').join('')+'<div class="mc-datahint">Spawn points are map data, not live monsters.</div>':'<div class="mc-empty">No monster placements recorded in this map.</div>';
      if(state.category==='npcs')items.innerHTML=m.npcs.length?m.npcs.map(n=>'<div class="mc-row">'+sprite('npc',n)+'<div><strong>'+esc(n.name)+'</strong><small>'+DATA.quests.filter(q=>q.npc===n.name).length+' quest associations</small></div></div>').join(''):'<div class="mc-empty">No NPCs recorded in '+esc(m.name)+'.</div>';
      if(state.category==='quests')items.innerHTML=questRows(relevantQuests(m));
      if(state.category==='crafting')renderOres(items,m);
      if(state.category==='connections'){
        items.innerHTML='<div class="mc-eyebrow">Direct exits</div>'+m.portals.map(e=>'<div class="mc-row"><div><strong>'+esc(get(e.to)?.name||e.to)+'</strong><small>'+esc(MapleLocalMaps.instruction(e))+'</small></div><button type="button" class="cursor-interaction" data-inspect="'+e.to+'">Open</button></div>').join('');
        if(members.length>1)items.innerHTML+='<button type="button" id="mc-expand" class="cursor-interaction mc-expand">'+(state.expanded?'Hide':'Expand')+' '+members.length+' maps in this location</button><div id="mc-memberlist" '+(state.expanded?'':'hidden')+'>'+members.map(p=>'<div class="mc-row"><div><strong>'+esc(p.name)+'</strong><small>'+p.npcs.length+' NPCs · '+p.monsters.length+' monster types</small></div><button type="button" class="cursor-interaction" data-inspect="'+p.id+'">Open</button></div>').join('')+'</div>';
        items.innerHTML+='<div class="mc-datahint">Shop interiors are linked here. Shop inventory and prices need separate verification.</div>';
        if($('#mc-expand'))$('#mc-expand').onclick=()=>{state.expanded=!state.expanded;detail();};
      }
      items.innerHTML+='<a class="mc-source" href="https://osmsdataexplorer.com/?tab=maps&id='+String(m.id).padStart(9,'0')+'" target="_blank" rel="noopener">Map '+m.id+' · Source data ↗</a>';
      $('#mc-go').onclick=()=>{state.to=String(m.id);$('#mc-to').value=m.name;if(mobile.matches){openRoute();return;}state.panel='route';setSheet(true);plan();render();save();};
      $('#mc-start').onclick=()=>setStart(m);
      $$('[data-category]').forEach(b=>b.onclick=()=>{state.category=b.dataset.category;detail();save();});
    }
    $$('[data-localmap]').forEach(b=>b.onclick=()=>localMaps.open(b.dataset.localmap,b.dataset.next));
    previewImages.refresh();
    $$('[data-inspect]').forEach(b=>b.onclick=()=>inspect(b.dataset.inspect));
    $$('[data-quest-card]').forEach(d=>d.ontoggle=()=>{if(!d.isConnected)return;if(d.open)expandedQuests.add(d.dataset.questCard);else expandedQuests.delete(d.dataset.questCard);});
    const history=$('.mc-quest-history');if(history)history.ontoggle=()=>{if(history.isConnected)questHistoryOpen=history.open;};
    $$('[data-quest]').forEach(s=>s.onchange=()=>{state.status[s.dataset.quest]=s.value;if(['completed','skipped'].includes(s.value))expandedQuests.delete(s.dataset.quest);$('#mc-status').textContent='Progress updated · Change the status anytime to undo.';detail();markers();save();});mobileChrome();icons();
  }
  function inspect(id){if(!get(id))return;askView('map');hasInspected=true;state.selected=String(id);state.panel='place';state.expanded=false;if(mobile.matches){const a=anchor(id);if(a){state.focus=a.id;state.dx=0;state.dy=0;state.zoom=1;}}setSheet(true);detail();markers();save();}
  function setStart(m){const picking=state.pick;state.from=String(m.id);$('#mc-from').value=m.name;$('#mc-status').textContent='Starting at '+m.name+' · Set manually';state.pick=false;$('#mc-pickstart').textContent='Pick start on map';if(state.routeActive)plan();render();save();if(mobile.matches){if(picking)openRoute();else notice('Starting at '+m.name);}}
  let questMaps=new Map();
  function markers(){
    questMaps=state.layer==='quests'?questPanel.relevantMaps():new Map();
    const routeSpots=new Set(state.route.map(id=>get(id)?.spot));const selectedSpot=get(state.selected)?.spot;
    $('#mc-markers').innerHTML=DATA.spots.map(s=>{
      const here=(!state.routeActive||liveFresh)&&spotOf(state.from)===s.id,inner=here&&get(state.from)?.spot!==s.id,m=get(s.primary),routeIndex=state.route.findIndex(id=>get(id)?.spot===s.id),isFrom=get(state.from)?.spot===s.id,isTo=get(state.to)?.spot===s.id;
      const relevant=state.layer==='quests'?new Set(s.members.flatMap(id=>[...(questMaps.get(String(id))||[])])).size:state.layer==='shops'?m.portals.map(e=>get(e.to)).filter(x=>x&&/shop|store|market/i.test(x.name)).length:0;
      const selected=s.id===selectedSpot&&(!mobile.matches||hasInspected||state.routeActive),isRoute=routeSpots.has(s.id),town=s.kind==='town';
      return '<button type="button" class="mc-place cursor-interaction" data-spot="'+s.id+'" data-selected="'+selected+'" data-route="'+isRoute+'" data-town="'+town+'" data-schematic="'+Boolean(s.schematic)+'" data-endpoint="'+(isRoute&&(isFrom||isTo))+'"'+(isRoute&&routeFresh?' data-pop style="--i:'+Math.max(0,routeIndex)+'"':'')+' data-here="'+here+'" aria-label="Inspect '+esc(s.label)+(here?' · You are here':'')+(s.schematic?' · Schematic position':'')+'" data-tooltip="'+esc(s.label)+(s.schematic?' · Schematic position':'')+'">'+(here?'<span class="mc-here" aria-hidden="true"><svg viewBox="0 0 24 30"><path d="M12 29 2.5 14.5A10.5 10.5 0 1 1 21.5 14.5z"/><circle cx="12" cy="10.5" r="4"/></svg></span>':'')+'<span class="mc-dot">'+(isRoute?(isFrom?'A':isTo?'B':routeIndex):'')+'</span><span class="mc-tag">'+(s.schematic?'◇ ':'')+(inner?esc(get(state.from).name)+' · in ':'')+esc(s.label)+'</span>'+(state.layer!=='all'&&relevant?'<span class="mc-badge">'+relevant+'</span>':'')+'</button>';
    }).join('');
    $$('[data-spot]').forEach(b=>{b.onclick=()=>{const s=spots.get(b.dataset.spot);if(state.pick)setStart(get(s.primary));
      // The dot holding the map you are on (live, or chosen as start) opens that map, also during
      // a route: a hidden street or shop shows on its town's dot.
      else if(liveFresh&&get(liveLocation)&&spotOf(liveLocation)===s.id)inspect(liveLocation);
      else if(b.dataset.here==='true'&&spotOf(state.from)===s.id)inspect(state.from);else inspect(s.primary);};b.ondblclick=()=>{const s=spots.get(b.dataset.spot);state.focus=s.id;state.zoom=Math.min(2.5,state.zoom*1.35);state.category='connections';state.expanded=true;detail();camera();};});camera();
  }
  let width=1024,height=670,scale=1,ox=0,oy=0,gestures=null,zoomAnchor=null,wheelTimer=0,cameraFrame=0;
  const labelPlanner=MapleLabelLayout.create();
  function queueCamera(){if(!cameraFrame)cameraFrame=requestAnimationFrame(()=>{cameraFrame=0;camera(true);});}
  function placeLabels(points,narrow,left){
    const mapRect=$('#mc-map').getBoundingClientRect();
    const minX=narrow?8:left+8,maxX=width-8,minY=narrow?$('.mc-maptools').getBoundingClientRect().bottom-mapRect.top+12:70,maxY=narrow?Math.max(minY+32,$('.mc-panel').getBoundingClientRect().top-mapRect.top-12):height-80;
    const moving=Boolean(gestures?.moving||wheelTimer||animating);
    const blocked=moving?[]:$$('.mc-mobile-searchbar,.mc-mobile-mapactions,.mc-mobile-nav,.mc-maptools,.mc-zooms,.mc-mapfooter,.mc-routeform,.mc-tabs,.mc-detail,.mc-sheet-handle').filter(e=>e.offsetWidth&&e.offsetHeight).map(e=>{const r=e.getBoundingClientRect();return{x:r.left-mapRect.left,y:r.top-mapRect.top,w:r.width,h:r.height};});
    const route=$('#mc-route'),samples=[],total=!moving&&route.getAttribute('d')?.trim()?route.getTotalLength():0;
    if(total>0)for(let d=0;d<=total;d+=10/scale){const p=route.getPointAtLength(d);samples.push({x:ox+p.x*scale,y:oy+p.y*scale,w:0,h:0});}
    const measured=points.map(p=>{const tag=p.b.querySelector('.mc-tag');tag.style.maxWidth=Math.min(240,maxX-minX)+'px';return{...p,id:p.b.dataset.spot,label:p.b.dataset.selected==='true'||p.b.dataset.town==='true',selected:p.b.dataset.selected==='true',w:tag.offsetWidth,h:tag.offsetHeight};});
    const layouts=labelPlanner.layout({points:measured,bounds:{left:minX,right:maxX,top:minY,bottom:maxY},blocked,route:samples,moving});
    measured.forEach(p=>{
      const layout=layouts.get(p.id),shown=p.label&&Boolean(layout?.visible),tag=p.b.querySelector('.mc-tag');
      p.b.classList.toggle('mc-showlabel',shown);
      if(shown){tag.style.left=layout.dx+22+'px';tag.style.top=layout.dy+22+'px';}
      // Clip only once the marker AND its attached label have left the viewport.
      const markerVisible=p.x+22>=0&&p.x-22<=width&&p.y+22>=0&&p.y-22<=height;
      const labelVisible=shown&&p.x+layout.dx+layout.w>=0&&p.x+layout.dx<=width&&p.y+layout.dy+layout.h>=0&&p.y+layout.dy<=height;
      p.b.hidden=!markerVisible&&!labelVisible;
    });
  }
  function routePath(){let d='',last=null;for(const id of state.route){const a=anchor(id);if(!a){last=null;continue;}if(last&&a.id===anchor(last)?.id){last=id;continue;}if(last){let segment=DATA.artRoutes?.[last+':'+id];if(!segment){const reverse=DATA.artRoutes?.[id+':'+last];if(reverse){const p=reverse.match(/-?\d+(?:\.\d+)?/g).map(Number);segment='M'+p[6]+' '+p[7]+'C'+p[4]+' '+p[5]+' '+p[2]+' '+p[3]+' '+p[0]+' '+p[1];}}d+=segment?' '+segment.slice(segment.indexOf('C')):' M'+a.x+' '+a.y;}else d+=' M'+a.x+' '+a.y;last=id;}return d;}
  // The camera glides to each new view (live location, a route, a place) with an
  // eased pan and zoom; gestures, the wheel and resizing move it instantly.
  let shown=null,cameraAnim=0,animating=false,drawnRoute='',routeFresh=false;
  const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
  function camera(instant=false){
    const el=$('#mc-map');width=el.clientWidth;height=el.clientHeight;const narrow=width<700,left=narrow?0:320,availableW=width-left;
    let mapTop=70,mapBottom=height-84;
    $('.mc-maptools').style.top='';$('.mc-zooms').style.top='';
    if(narrow){const bounds=el.getBoundingClientRect();mapTop=$('.mc-maptools').getBoundingClientRect().bottom-bounds.top+16;mapBottom=Math.max(mapTop+80,$('.mc-panel').getBoundingClientRect().top-bounds.top-16);}
    const routePoints=state.route.map(anchor).filter(Boolean),a=spots.get(state.focus);
    if(a){scale=(narrow?width/600:Math.min(availableW/700,height/600))*state.zoom;ox=left+availableW/2-a.x*scale+state.dx;oy=(narrow?(mapTop+mapBottom)/2:height/2)-a.y*scale+state.dy;}
    else if(state.fitAll||!routePoints.length){scale=Math.min((availableW-25)/1458,(narrow?mapBottom-mapTop:height-90)/1079)*state.zoom;ox=left+(availableW-1458*scale)/2+state.dx;oy=(narrow?mapTop+(mapBottom-mapTop-1079*scale)/2:(height-1079*scale)/2)+state.dy;}
    else if(narrow){const xs=routePoints.map(p=>p.x),ys=routePoints.map(p=>p.y),top=mapTop,bottom=mapBottom,cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2;scale=Math.min((width-64)/(Math.max(...xs)-Math.min(...xs)+40),(bottom-top-20)/(Math.max(...ys)-Math.min(...ys)+40))*state.zoom;ox=width/2-cx*scale+state.dx;oy=(top+bottom)/2-cy*scale+state.dy;}
    else{const xs=routePoints.map(p=>p.x),ys=routePoints.map(p=>p.y),cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2;scale=Math.min((availableW-110)/(Math.max(...xs)-Math.min(...xs)+400),(height-170)/(Math.max(...ys)-Math.min(...ys)+380))*state.zoom;scale=Math.min(scale,1.7*state.zoom);ox=left+availableW/2-cx*scale+state.dx;oy=height*.54-cy*scale+state.dy;}
    if(zoomAnchor){const dx=zoomAnchor.screen.x-(ox+zoomAnchor.world.x*scale),dy=zoomAnchor.screen.y-(oy+zoomAnchor.world.y*scale);state.dx+=dx;state.dy+=dy;ox+=dx;oy+=dy;zoomAnchor=null;}
    const target={ox,oy,scale};cancelAnimationFrame(cameraAnim);
    const still=shown&&Math.abs(shown.ox-target.ox)<1&&Math.abs(shown.oy-target.oy)<1&&Math.abs(shown.scale/target.scale-1)<.002;
    if(instant===true||!shown||still||reduceMotion.matches||gestures?.moving||wheelTimer){animating=false;shown=target;showCamera(target,narrow,left);return;}
    // Pan the view's centre in map space and zoom geometrically, so the path looks straight.
    const from=shown,vx=left+availableW/2,vy=height/2;
    const c0={x:(vx-from.ox)/from.scale,y:(vy-from.oy)/from.scale},c1={x:(vx-target.ox)/target.scale,y:(vy-target.oy)/target.scale};
    const travel=Math.hypot(c1.x-c0.x,c1.y-c0.y)*target.scale+Math.abs(Math.log(target.scale/from.scale))*300;
    const duration=Math.min(950,Math.max(380,300+travel*.5)),t0=performance.now();animating=true;
    const frame=now=>{
      const t=Math.min(1,(now-t0)/duration),e=t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
      if(t>=1){animating=false;shown=target;showCamera(target,narrow,left);return;}
      const k=from.scale*Math.pow(target.scale/from.scale,e),cx=c0.x+(c1.x-c0.x)*e,cy=c0.y+(c1.y-c0.y)*e;
      shown={ox:vx-cx*k,oy:vy-cy*k,scale:k};showCamera(shown,narrow,left);cameraAnim=requestAnimationFrame(frame);
    };
    cameraAnim=requestAnimationFrame(frame);
    // A page that is not drawing (in the background) goes straight to the end.
    setTimeout(()=>{if(animating&&shown===from){cancelAnimationFrame(cameraAnim);animating=false;shown=target;showCamera(target,narrow,left);}},150);
  }
  function showCamera(view,narrow,left){
    ox=view.ox;oy=view.oy;scale=view.scale;
    $('#mc-svg').setAttribute('viewBox','0 0 '+width+' '+height);$('#mc-world').setAttribute('transform','translate('+ox+','+oy+') scale('+scale+')');
    $$('[data-ocean]').forEach(r=>{r.setAttribute('x',-ox/scale-2);r.setAttribute('y',-oy/scale-2);r.setAttribute('width',width/scale+4);r.setAttribute('height',height/scale+4);});
    const selectedSpot=get(state.selected)?.spot;
    const labelPoints=[];
    $$('[data-spot]').forEach(b=>{const s=spots.get(b.dataset.spot),x=ox+s.x*scale,y=oy+s.y*scale;b.style.left=x+'px';b.style.top=y+'px';if(narrow&&scale<.8&&b.dataset.town!=='true'&&b.dataset.route!=='true'&&b.dataset.selected!=='true'){b.hidden=true;return;}b.hidden=false;labelPoints.push({b,x,y,r:b.dataset.route==='true'?13:9});});
    const d=routePath();if(d!==drawnRoute){$('#mc-route').setAttribute('d',d);$('#mc-routehalo').setAttribute('d',d);drawnRoute=d;if(d.trim()&&routeFresh)drawRoute();}const c=anchor(state.route[state.step]);$('#mc-traveler').setAttribute('visibility',c&&state.step?'visible':'hidden');if(c){$('#mc-traveler').setAttribute('cx',c.x);$('#mc-traveler').setAttribute('cy',c.y);}
    placeLabels(labelPoints,narrow,left);
    $('#mc-network').setAttribute('d',Object.values(DATA.artRoutes||{}).join(' '));$('#mc-zoom').textContent=Math.round(state.zoom*100)+'%';const unplaced=state.route.filter(id=>!anchor(id)).length;$('#mc-caption').textContent=state.route.length?(state.route.length-1)+' portal transitions · '+(unplaced?unplaced+' stops have no reviewed atlas position':'Select any numbered stop'):'Explore the recorded map network';
  }
  // A new route draws itself from A to B; its stops pop in one after another.
  let routeAnim=0;
  function drawRoute(){
    routeFresh=false;if(reduceMotion.matches)return;
    const paths=[$('#mc-route'),$('#mc-routehalo')],full=paths[0].getAttribute('d'),length=paths[0].getTotalLength();if(!length)return;
    // Points along the real path; a gap between unplaced stops stays a gap.
    const step=Math.max(2,length/260),points=[];
    for(let d=0;d<=length+step/2;d+=step){const p=paths[0].getPointAtLength(Math.min(d,length));points.push([p.x,p.y]);}
    const partial=n=>points.slice(0,n).map((p,i)=>(i&&Math.hypot(p[0]-points[i-1][0],p[1]-points[i-1][1])<step*3?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1)).join('');
    const start=performance.now()+250,duration=Math.min(1500,650+length*.45),finish=()=>{cancelAnimationFrame(routeAnim);paths.forEach(p=>p.setAttribute('d',full));};
    paths.forEach(p=>p.setAttribute('d','M0 0'));
    // Each stop pops when the line reaches it (the line eases out, so early stops come sooner).
    const stops=$$('[data-pop]'),last=Math.max(1,...stops.map(b=>Number(b.style.getPropertyValue('--i'))||0));
    stops.forEach(b=>{const f=(Number(b.style.getPropertyValue('--i'))||0)/last,t=1-Math.cbrt(1-Math.min(1,f));b.querySelector('.mc-dot').style.animationDelay=Math.round(250+duration*t-120)+'ms';});
    const frame=now=>{
      if(drawnRoute!==full){return;}
      const t=Math.max(0,Math.min(1,(now-start)/duration)),e=1-Math.pow(1-t,3);
      if(t>=1){finish();return;}
      const d=partial(Math.max(1,Math.round(e*points.length)));paths.forEach(p=>p.setAttribute('d',d));routeAnim=requestAnimationFrame(frame);
    };
    cancelAnimationFrame(routeAnim);routeAnim=requestAnimationFrame(frame);
    setTimeout(()=>{if(drawnRoute===full)finish();},duration+600);
  }
  function render(){setTimeout(()=>pushNav(),0);const chip=$('#mc-route-chip');chip.hidden=!state.routeActive;if(state.routeActive)chip.querySelector('span').textContent='Route to '+(get(state.to)?.name||'destination');detail();markers();['all','for-you','shops'].forEach((id,i)=>$('#mc-'+id).setAttribute('aria-pressed',String(state.layer===['all','quests','shops'][i])));}
  function syncFields(){ $('#mc-from').value=get(state.from).name;$('#mc-to').value=get(state.to).name; }
  syncFields();
  $('#mc-towns').innerHTML=DATA.maps.map(m=>'<option value="'+esc(m.name)+'"></option>').join('');
  $('#mc-form').onsubmit=e=>{e.preventDefault();const a=find($('#mc-from').value),b=find($('#mc-to').value);if(!a||!b){$('#mc-status').textContent='Select a map name from the suggestions.';$('#mc-route-note').textContent='Choose a valid starting map and destination.';return;}state.from=String(a.id);state.to=String(b.id);state.panel='route';if($('#mc-route-dialog').open)$('#mc-route-dialog').close();navDismissed=false;state.hunt=null;plan();setSheet(!mobile.matches);render();setTimeout(autoNavigate,350);$('#mc-status').textContent=state.route.length?'Route follows recorded portal connections'+(liveFresh&&state.from===liveLocation?' · Screen detected start':' · Starting place set manually'):'No recorded portal route. Try another start.';if(!state.route.length){setSheet(true);detail();camera();}save();};
  $('#mc-from').onchange=()=>{if(!mobile.matches)$('#mc-form').requestSubmit();};$('#mc-to').onchange=()=>{if(!mobile.matches)$('#mc-form').requestSubmit();};
  $('#mc-pickstart').onclick=()=>{state.pick=!state.pick;$('#mc-pickstart').textContent=state.pick?'Select a point…':'Pick start on map';$('#mc-status').textContent=state.pick?'Click any map point to set your current location.':'Location set manually';if(mobile.matches&&state.pick){$('#mc-route-dialog').close();setSheet(false);camera();notice('Tap a map point to set your starting location.');}};
  $$('.mc-tabs button').forEach(b=>b.onclick=()=>{state.panel=b.dataset.panel;setSheet(true);detail();camera();save();});
  // Crafting: the ores and gems that drop on the map you are on (the live map, else the one
  // chosen), straight on that map's Ores tab.
  $('#mc-crafting').onclick=()=>{
    const id=(liveFresh&&get(liveLocation)?liveLocation:null)||(get(state.selected)?state.selected:null)||state.from;
    if(!get(id))return;
    inspect(id);state.category='crafting';state.panel='place';setSheet(true);detail();save();
  };
  ['all','for-you','shops'].forEach((id,i)=>$('#mc-'+id).onclick=()=>{if(i===1&&!questPanel.tracked().length){state.panel='progress';setSheet(true);detail();camera();save();return;}state.layer=['all','quests','shops'][i];state.category=i===2?'connections':i===1?'quests':'monsters';state.panel='place';if(mobile.matches){if(!hasInspected)state.selected=state.from;hasInspected=true;setSheet(true);}render();save();});
  $('#mc-plus').onclick=()=>{state.zoom=Math.min(5,state.zoom*1.2);camera();};$('#mc-minus').onclick=()=>{state.zoom=Math.max(.5,state.zoom/1.2);camera();};$('#mc-fit').onclick=()=>{state.zoom=1;state.dx=0;state.dy=0;state.fitAll=true;state.focus=null;camera();};
  gestures=MapleGestures.create({element:$('#mc-map'),getCamera:()=>{if(animating){cancelAnimationFrame(cameraAnim);animating=false;camera(true);}if(cameraFrame){cancelAnimationFrame(cameraFrame);cameraFrame=0;camera(true);}return{ox,oy,scale,zoom:state.zoom,dx:state.dx,dy:state.dy};},onStart:()=>{if(wheelTimer){clearTimeout(wheelTimer);wheelTimer=0;}},onPan:(dx,dy)=>{state.dx=dx;state.dy=dy;queueCamera();},onZoom:next=>{state.zoom=next.zoom;zoomAnchor=next;queueCamera();},onEnd:queueCamera});
  $('#mc-map').addEventListener('wheel',e=>{if(e.target.closest('button'))return;e.preventDefault();state.zoom=Math.max(.5,Math.min(5,state.zoom*(e.deltaY<0?1.1:1/1.1)));clearTimeout(wheelTimer);wheelTimer=setTimeout(()=>{wheelTimer=0;queueCamera();},160);queueCamera();},{passive:false});
  $('#mc-network').style.visibility='hidden';if(state.routeActive)plan();else{state.route=[];if(state.panel==='route')state.panel='place';const a=anchor(state.from);if(a){state.focus=a.id;state.zoom=mobile.matches?1:1.1;}else{state.fitAll=true;state.zoom=1.3;}if(!mobile.matches)state.selected=state.from;}render();new ResizeObserver(()=>camera(true)).observe($('#mc-map'));
  if(document.fonts?.ready)document.fonts.ready.then(()=>camera(true));
  window.addEventListener('openai:set_globals',e=>{if(restore(e.detail?.globals?.widgetState)){syncFields();if(state.routeActive)plan();else state.route=[];render();}});
  if(globalThis.Tweak){const options={network:false};const tweak=new Tweak({container:root,onChange:()=>$('#mc-network').style.visibility=options.network?'visible':'hidden'});tweak.addToggle(options,'network',{label:'Show recorded connections'});}
})();
