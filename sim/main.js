const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const moneyEl = document.getElementById('money-val');
const controls = document.getElementById('controls');
const eraseBtn = document.getElementById('erase');

const CELL = 32;
const COLS = Math.floor(canvas.width / CELL);
const ROWS = Math.floor(canvas.height / CELL);

let money = 1000;
let mode = 'house';
let eraseMode = false;
let toolMode = 'build'; // 'build' or 'road'

const buildingDefs = {
  house: {cost:100, income:2, maintenance:1, pop:4, jobs:0, color:'#6aa84f', name:'住宅'},
  factory: {cost:300, income:8, maintenance:5, pop:0, jobs:6, color:'#999', name:'工場'},
  park: {cost:150, income:1, maintenance:1, pop:0, jobs:0, color:'#76c7c0', name:'公園'},
  shop: {cost:120, income:3, maintenance:1, pop:0, jobs:2, color:'#f1c40f', name:'商店'},
  office: {cost:200, income:4, maintenance:2, pop:0, jobs:4, color:'#3498db', name:'事務所'}
};

const zones = Array.from({length:ROWS},()=>Array(COLS).fill(null)); // 'res','com','ind'
let zoneType = null;

const grid = Array.from({length:ROWS},()=>Array(COLS).fill(null));
const roads = Array.from({length:ROWS},()=>Array(COLS).fill(false));
const roadImgs = {};
const signals = Array.from({length:ROWS},()=>Array(COLS).fill(null));

// preload road sprites
['straight','corner','t','cross'].forEach(name=>{
  const img = new Image(); img.src = `assets/road_${name}.svg`; roadImgs[name]=img;
});

let mouse = {x:-1,y:-1,cellX:-1,cellY:-1};
const particles = [];
const cars = [];
let lastCarSpawn = performance.now();
const CAR_SPAWN_INTERVAL = 1200; // ms

const tooltip = document.getElementById('tooltip');
const popEl = document.getElementById('pop-val');
const jobsEl = document.getElementById('jobs-val');
const unemployedEl = document.getElementById('unemployed-val');
const satisfactionEl = document.getElementById('satisfaction-val');
const incomeEl = document.getElementById('income-val');
const maintEl = document.getElementById('maint-val');
const netEl = document.getElementById('net-val');
const selectedVal = document.getElementById('selected-val');
const upgradeBtn = document.getElementById('upgrade');
const saveBtn = document.getElementById('save');
const loadBtn = document.getElementById('load');
const exportBtn = document.getElementById('export');
const importBtn = document.getElementById('import');
const importFile = document.getElementById('import-file');

let selected = null; // {x,y}
const hud = document.getElementById('hud');
const hudToggle = document.getElementById('hud-toggle');
if(hudToggle){ hudToggle.addEventListener('click', ()=>{ hud.classList.toggle('expanded'); }); }

controls.addEventListener('click', e => {
  const t = e.target.closest('button');
  if(!t) return;
  const tool = t.dataset.tool;
  const type = t.dataset.type;
  const z = t.dataset.zone;
  if(tool === 'road'){
    toolMode = 'road'; eraseMode = false; document.querySelectorAll('#controls button').forEach(b=>b.classList.remove('active'));
    t.classList.add('active');
    return;
  }
  if(z){ toolMode = 'zone'; zoneType = z; eraseMode = false; document.querySelectorAll('#controls button').forEach(b=>b.classList.remove('active')); t.classList.add('active'); return; }
  if(type){
    toolMode = 'build'; mode = type; eraseMode = false; document.querySelectorAll('#controls button').forEach(b=>b.classList.remove('active'));
    t.classList.add('active');
  }
});
eraseBtn.addEventListener('click', ()=>{eraseMode = true; document.querySelectorAll('#controls button').forEach(b=>b.classList.remove('active'))});

// HUD button handlers
upgradeBtn.addEventListener('click', ()=>{
  if(!selected) return;
  const b = grid[selected.y][selected.x]; if(!b) return;
  const def = buildingDefs[b.type];
  const cost = Math.ceil(def.cost * (b.level || 1) * 1.5);
  if(money < cost) return;
  money -= cost;
  b.level = (b.level || 1) + 1;
  b.placedAt = performance.now();
  computeTotalsAndUpdateHUD();
});

saveBtn.addEventListener('click', ()=>{ saveGame(); });
loadBtn.addEventListener('click', ()=>{ loadGame(); });
exportBtn.addEventListener('click', ()=>{ exportGame(); });
importBtn.addEventListener('click', ()=>{ importFile.click(); });
importFile.addEventListener('change', e=>{
  const f = e.target.files[0]; if(!f) return;
  const r = new FileReader(); r.onload = ()=>{ try{ const obj = JSON.parse(r.result); loadFromObject(obj); alert('インポートしました'); }catch(err){ alert('不正なファイルです'); }}; r.readAsText(f);
});

let drawingRoad = false;
canvas.addEventListener('mousemove', e=>{
  const rect = canvas.getBoundingClientRect();
  const cx = Math.floor((e.clientX - rect.left)/CELL);
  const cy = Math.floor((e.clientY - rect.top)/CELL);
  mouse.x = e.clientX - rect.left; mouse.y = e.clientY - rect.top; mouse.cellX = cx; mouse.cellY = cy;
  if(drawingRoad && toolMode === 'road'){
    if(cx>=0 && cy>=0 && cx<COLS && cy<ROWS){ roads[cy][cx] = true; }
    computeTotalsAndUpdateHUD();
  }
});
canvas.addEventListener('mouseleave', ()=>{ mouse.cellX = -1; mouse.cellY = -1 });

canvas.addEventListener('mousedown', e=>{
  if(toolMode === 'road' && e.button === 0){ drawingRoad = true; const rect = canvas.getBoundingClientRect(); const cx = Math.floor((e.clientX - rect.left)/CELL); const cy = Math.floor((e.clientY - rect.top)/CELL); if(cx>=0&&cy>=0&&cx<COLS&&cy<ROWS){ roads[cy][cx]=true; computeTotalsAndUpdateHUD(); } }
});
canvas.addEventListener('mouseup', e=>{ drawingRoad = false; });

canvas.addEventListener('click', e=>{
  const rect = canvas.getBoundingClientRect();
  const x = Math.floor((e.clientX - rect.left)/CELL);
  const y = Math.floor((e.clientY - rect.top)/CELL);
  if(x<0||y<0||x>=COLS||y>=ROWS) return;
  // erase behavior: remove road or building
  if(eraseMode){ if(roads[y][x]){ roads[y][x]=false; } else { grid[y][x]=null; selected=null; } computeTotalsAndUpdateHUD(); return; }
  // if road tool, toggle road
  if(toolMode === 'road'){ roads[y][x] = true; computeTotalsAndUpdateHUD(); return; }
  // zone tool
  if(toolMode === 'zone' && zoneType){ zones[y][x] = zoneType; computeTotalsAndUpdateHUD(); return; }
  // select existing building
  if(grid[y][x]){ selected = {x,y}; computeTotalsAndUpdateHUD(); return; }
  // place new building: must be adjacent to road
  const def = buildingDefs[mode];
  const adjRoad = (y>0 && roads[y-1][x]) || (y<ROWS-1 && roads[y+1][x]) || (x>0 && roads[y][x-1]) || (x<COLS-1 && roads[y][x+1]);
  if(!adjRoad) return; // only place along road
  if(money < def.cost) return;
  money -= def.cost;
  grid[y][x] = {type:mode, level:1, placedAt:performance.now(), anim:{}};
  selected = {x,y};
  computeTotalsAndUpdateHUD();
});

function updateHUD(incomeTotal=0, maintTotal=0, popTotal=0, jobsTotal=0, unemployed=0, satisfaction=100){
  moneyEl.textContent = Math.max(0, money).toFixed(0);
  popEl.textContent = popTotal;
  jobsEl.textContent = jobsTotal;
  unemployedEl.textContent = unemployed;
  satisfactionEl.textContent = satisfaction + '%';
  incomeEl.textContent = incomeTotal.toFixed(0);
  maintEl.textContent = maintTotal.toFixed(0);
  netEl.textContent = (incomeTotal - maintTotal).toFixed(0);
  if(selected){
    const b = grid[selected.y][selected.x]; if(b){ const def = buildingDefs[b.type]; selectedVal.textContent = `${def.name} Lv.${b.level}`; } else { selectedVal.textContent = 'なし'; }
  }
}

function saveGame(){
  const data = { money, grid: grid.map(row=>row.map(cell=>cell?{type:cell.type, level:cell.level||1}:null)), roads: roads, savedAt: Date.now() };
  localStorage.setItem('city_save_v1', JSON.stringify(data));
  alert('セーブしました');
}

function loadFromObject(obj){
  if(!obj) return;
  money = obj.money || money;
  const g = obj.grid || [];
  const r = obj.roads || [];
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++){
    const c = (g[y] && g[y][x]) ? g[y][x] : null;
    grid[y][x] = c ? {type:c.type, level:c.level||1, placedAt:performance.now()} : null;
    roads[y][x] = (r[y] && r[y][x]) ? true : false;
  }
  computeTotalsAndUpdateHUD();
}

function loadGame(){
  const raw = localStorage.getItem('city_save_v1');
  if(!raw){ alert('セーブが見つかりません'); return; }
  try{ const obj = JSON.parse(raw); loadFromObject(obj); alert('ロードしました'); }catch(e){ alert('ロードに失敗しました'); }
}

function exportGame(){
  const data = { money, grid: grid.map(row=>row.map(cell=>cell?{type:cell.type, level:cell.level||1}:null)), roads: roads, exportedAt: Date.now() };
  const blob = new Blob([JSON.stringify(data)], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = 'city_save.json'; a.click(); URL.revokeObjectURL(url);
}

function computeTotals(){
  let incomeTotal = 0, maintTotal = 0, popTotal = 0, jobsTotal = 0;
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++){
    const b = grid[y][x]; if(!b) continue;
    const def = buildingDefs[b.type];
    const lvl = b.level || 1;
    incomeTotal += (def.income || 0) * lvl;
    maintTotal += (def.maintenance || 0) * lvl;
    popTotal += (def.pop || 0) * lvl;
    jobsTotal += (def.jobs || 0) * lvl;
  }
  const unemployed = Math.max(0, popTotal - jobsTotal);
  const unemploymentRate = popTotal > 0 ? unemployed / popTotal : 0;
  const maintPerPerson = popTotal > 0 ? maintTotal / popTotal : 0;
  let satisfaction = Math.round(100 - unemploymentRate * 70 - Math.min(30, maintPerPerson * 5));
  satisfaction = Math.max(0, Math.min(100, satisfaction));
  return {incomeTotal, maintTotal, popTotal, jobsTotal, unemployed, satisfaction};
}

function computeTotalsAndUpdateHUD(){
  const t = computeTotals();
  updateHUD(t.incomeTotal, t.maintTotal, t.popTotal, t.jobsTotal, t.unemployed, t.satisfaction);
  const demand = computeZoneDemand();
  const dRes = document.getElementById('d-res');
  const dCom = document.getElementById('d-com');
  const dInd = document.getElementById('d-ind');
  if(dRes) dRes.textContent = demand.res;
  if(dCom) dCom.textContent = demand.com;
  if(dInd) dInd.textContent = demand.ind;
  updateSignals();
}

function updateSignals(){
  for(let y=0;y<ROWS;y++){
    for(let x=0;x<COLS;x++){
      if(!roads[y][x]){ signals[y][x]=null; continue; }
      const n = (y>0 && roads[y-1][x])?1:0;
      const s = (y<ROWS-1 && roads[y+1][x])?1:0;
      const e = (x<COLS-1 && roads[y][x+1])?1:0;
      const w = (x>0 && roads[y][x-1])?1:0;
      const con = n+s+e+w;
      if(con >= 3){ if(!signals[y][x]) signals[y][x] = {timer:0,cycle:0}; }
      else signals[y][x]=null;
    }
  }
}

function findPath(sx,sy,tx,ty){
  if(sx===tx && sy===ty) return [{x:sx,y:sy}];
  const inBounds = (x,y)=> x>=0&&y>=0&&x<COLS&&y<ROWS;
  const heuristic = (x1,y1,x2,y2)=> Math.abs(x1-x2)+Math.abs(y1-y2);
  const g = Array.from({length:ROWS},()=>Array(COLS).fill(Infinity));
  const came = {};
  const open = [];
  g[sy][sx]=0; open.push({x:sx,y:sy,f:heuristic(sx,sy,tx,ty)});
  while(open.length){
    // pop lowest f
    open.sort((a,b)=>a.f-b.f);
    const cur = open.shift(); const cx=cur.x, cy=cur.y;
    if(cx===tx && cy===ty){
      const path = [];
      let key = tx+','+ty;
      while(key){ const [px,py] = key.split(',').map(Number); path.push({x:px,y:py}); key = came[key]; }
      path.reverse(); return path;
    }
    const DIRS = [{dx:0,dy:-1},{dx:1,dy:0},{dx:0,dy:1},{dx:-1,dy:0}];
    for(const d of DIRS){ const nx = cx + d.dx, ny = cy + d.dy; if(!inBounds(nx,ny)) continue; if(!roads[ny][nx]) continue; const ng = g[cy][cx] + 1; if(ng < g[ny][nx]){ g[ny][nx]=ng; came[nx+','+ny] = cx+','+cy; const f = ng + heuristic(nx,ny,tx,ty); open.push({x:nx,y:ny,f}); } }
  }
  return null;
}

function tickIncome(){
  const t = computeTotals();
  money += t.incomeTotal - t.maintTotal;
  updateHUD(t.incomeTotal, t.maintTotal, t.popTotal, t.jobsTotal, t.unemployed, t.satisfaction);
}

setInterval(tickIncome, 1000);

// auto development for zones
function tryDevelopZone(){
  const now = performance.now();
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++){
    const z = zones[y][x]; if(!z) continue;
    if(grid[y][x]) continue; // occupied
    // require adjacent road
    const adjRoad = (y>0 && roads[y-1][x]) || (y<ROWS-1 && roads[y+1][x]) || (x>0 && roads[y][x-1]) || (x<COLS-1 && roads[y][x+1]);
    if(!adjRoad) continue;
    // probability influenced by demand
    const d = computeZoneDemand();
    let prob = 0.04; // base
    if(z==='res') prob += Math.max(0, d.res)/50;
    if(z==='com') prob += Math.max(0, d.com)/50;
    if(z==='ind') prob += Math.max(0, d.ind)/50;
    if(Math.random() < prob){
      if(z==='res') grid[y][x] = {type:'house', level:1, placedAt:now};
      if(z==='com') grid[y][x] = {type: (Math.random()<0.5?'shop':'office'), level:1, placedAt:now};
      if(z==='ind') grid[y][x] = {type:'factory', level:1, placedAt:now};
      computeTotalsAndUpdateHUD();
    }
  }
}
setInterval(tryDevelopZone, 3000);

function computeZoneDemand(){
  const t = computeTotals();
  // simple demand model: need more res if unemployed negative? and more jobs if pop>jobs
  const res = Math.max(0, Math.round((t.jobsTotal - t.popTotal) * -1));
  const com = Math.max(0, Math.round((t.popTotal - t.jobsTotal) * 0.5));
  const ind = Math.max(0, Math.round((t.popTotal - t.jobsTotal) * 0.3));
  return {res, com, ind};
}

function easeOutBack(t){ const c1 = 1.70158; const c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }

function spawnSmoke(cellX, cellY){
  particles.push({
    x: cellX*CELL + CELL*0.5 + (Math.random()-0.5)*6,
    y: cellY*CELL - 6,
    vx: (Math.random()-0.5)*0.02,
    vy: -0.06 - Math.random()*0.04,
    born: performance.now(),
    life: 1200 + Math.random()*800,
    r: 4 + Math.random()*4
  });
}

let lastTime = performance.now();
function draw(now){
  const dt = now - lastTime; lastTime = now;
  // advance any signal timers
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++){ const s = signals[y][x]; if(s){ s.timer += dt; if(s.timer > 1800){ s.timer = 0; s.cycle = (s.cycle+1) % 2; } } }
  ctx.clearRect(0,0,canvas.width,canvas.height);
  // grid
  ctx.strokeStyle = '#e0e6ef'; ctx.lineWidth = 1;
  for(let x=0;x<=COLS;x++){ ctx.beginPath(); ctx.moveTo(x*CELL,0); ctx.lineTo(x*CELL,ROWS*CELL); ctx.stroke(); }
  for(let y=0;y<=ROWS;y++){ ctx.beginPath(); ctx.moveTo(0,y*CELL); ctx.lineTo(COLS*CELL,y*CELL); ctx.stroke(); }

  // draw roads
  for(let y=0;y<ROWS;y++){
    for(let x=0;x<COLS;x++){
      if(!roads[y][x]) continue;
      const px = x*CELL, py = y*CELL;
      const n = (y>0 && roads[y-1][x])?1:0;
      const s = (y<ROWS-1 && roads[y+1][x])?1:0;
      const e = (x<COLS-1 && roads[y][x+1])?1:0;
      const w = (x>0 && roads[y][x-1])?1:0;
      const con = (n<<3)|(e<<2)|(s<<1)|w; // bitmask
      // choose sprite and rotation
      let sprite='straight', rot = 0;
      const total = n+s+e+w;
      if(total === 4) { sprite='cross'; rot=0; }
      else if(total === 3) { sprite='t'; if(!n) rot = 2; else if(!e) rot = 3; else if(!s) rot = 0; else if(!w) rot = 1; }
      else if(total === 2){
        if((n&&s) && !e && !w){ sprite='straight'; rot = Math.PI/2; }
        else if((e&&w) && !n && !s){ sprite='straight'; rot = 0; }
        else { sprite='corner';
          if(n && e){ rot = 0; }
          else if(e && s){ rot = Math.PI/2; }
          else if(s && w){ rot = Math.PI; }
          else if(w && n){ rot = -Math.PI/2; }
        }
      } else { sprite='straight'; rot=0; }
      const img = roadImgs[sprite];
      if(img && img.complete){
        ctx.save(); ctx.translate(px+CELL/2, py+CELL/2); ctx.rotate(rot); ctx.drawImage(img, -CELL/2, -CELL/2, CELL, CELL); ctx.restore();
      } else {
        ctx.fillStyle = '#4b4b4b'; ctx.fillRect(px+2, py+CELL/2 - 6, CELL-4, 12);
      }
      // draw signal indicator
      const sig = signals[y][x];
      if(sig){
        const nsGreen = (sig.cycle % 2) === 0;
        ctx.beginPath(); ctx.arc(px+6, py+6, 5, 0, Math.PI*2);
        ctx.fillStyle = nsGreen ? '#2ecc71' : '#e74c3c'; ctx.fill();
        ctx.beginPath(); ctx.arc(px+16, py+6, 5, 0, Math.PI*2);
        ctx.fillStyle = nsGreen ? '#e74c3c' : '#2ecc71'; ctx.fill();
      }
    }
  }

  // draw zones overlay
  for(let y=0;y<ROWS;y++){
    for(let x=0;x<COLS;x++){
      const z = zones[y][x]; if(!z) continue;
      const px = x*CELL, py = y*CELL;
      ctx.save();
      if(z === 'res'){ ctx.fillStyle = 'rgba(106,168,79,0.22)'; }
      else if(z === 'com'){ ctx.fillStyle = 'rgba(241,196,15,0.22)'; }
      else if(z === 'ind'){ ctx.fillStyle = 'rgba(153,153,153,0.22)'; }
      ctx.fillRect(px+1, py+1, CELL-2, CELL-2);
      ctx.restore();
    }
  }

  // preview (hover)
  if(mouse.cellX>=0 && mouse.cellY>=0 && mouse.cellX<COLS && mouse.cellY<ROWS){
    const px = mouse.cellX*CELL, py = mouse.cellY*CELL;
    ctx.save();
    const pulse = 1 + 0.06*Math.sin(now/200);
    ctx.globalAlpha = 0.6; ctx.fillStyle = buildingDefs[mode].color;
    ctx.translate(px + CELL/2, py + CELL/2);
    ctx.scale(pulse, pulse);
    ctx.fillRect(-CELL/2+2, -CELL/2+2, CELL-4, CELL-4);
    ctx.restore();
    // tooltip for placement (road or building)
    if(tooltip){
      tooltip.style.display = 'block';
      tooltip.style.left = (mouse.x + 12) + 'px';
      tooltip.style.top = (mouse.y + 12) + 'px';
      if(toolMode === 'road'){
        tooltip.textContent = '道路: クリック/ドラッグで引けます';
      } else {
        const def = buildingDefs[mode];
        tooltip.textContent = `${def.name} コスト:${def.cost} 維持:${def.maintenance}/s 人口:${def.pop}`;
      }
    }
  } else if(tooltip){
    tooltip.style.display = 'none';
  }

  // buildings and inline animations
  // collect buildings and sort by y for pseudo-3D depth
  const placed = [];
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++){ const b = grid[y][x]; if(b) placed.push({x,y,b}); }
  placed.sort((a,b)=> (a.y - b.y) || (a.x - b.x));

  function drawBuilding3D(px, py, size, height, def, level, placedAt){
    // px,py are top-left of cell
    const topW = size - 6;
    const topH = size - 8;
    const centerX = px + size/2;
    const centerY = py + size/2;
    // draw sides: front and right
    const color = def.color;
    // darker shades
    function shade(hex, amt){
      const c = hex.replace('#',''); const num = parseInt(c,16);
      let r = (num>>16) + amt; let g = (num>>8 & 0xFF) + amt; let bch = (num & 0xFF) + amt;
      r = Math.max(0,Math.min(255,r)); g = Math.max(0,Math.min(255,g)); bch = Math.max(0,Math.min(255,bch));
      return '#'+((1<<24) + (r<<16) + (g<<8) + bch).toString(16).slice(1);
    }
    const topColor = shade(color, 24);
    const sideColor = shade(color, -30);
    const rightColor = shade(color, -10);

    // placement pop scale
    let scale = 1;
    if(placedAt){ const t = Math.min(1, (now - placedAt)/350); scale = easeOutBack(t); }

    const h = height * level;
    // top face coordinates (slightly offset for perspective)
    const ox = 6;
    const oy = -h;

    // draw front face
    ctx.fillStyle = sideColor;
    ctx.fillRect(px+2, py+2, size-4, h);
    // windows on front face
    const cellX = Math.round(px / CELL);
    const cellY = Math.round(py / CELL);
    const winCols = Math.max(1, Math.floor((size-8) / 8));
    const winRows = Math.max(1, Math.floor(h / 12));
    const winW = Math.floor((size-8) / winCols) - 4;
    const winH = 6;
    for(let wr=0; wr<winRows; wr++){
      for(let wc=0; wc<winCols; wc++){
        const wx = px + 4 + wc * (winW + 4);
        const wy = py + 6 + wr * 12;
        const phase = (cellX*13 + cellY*7 + wc*3 + wr*11);
        const blink = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(now/300 + phase));
        const lit = blink > 0.6;
        ctx.fillStyle = lit ? `rgba(255,230,140,${Math.min(0.9, blink)})` : 'rgba(0,0,0,0.12)';
        ctx.fillRect(wx, wy, winW, winH);
      }
    }
    // draw right face
    ctx.beginPath(); ctx.moveTo(px+size-2, py+2); ctx.lineTo(px+size-2+ox, py+2+oy); ctx.lineTo(px+size-2+ox, py+2+oy+h); ctx.lineTo(px+size-2, py+2+h); ctx.closePath(); ctx.fillStyle = rightColor; ctx.fill();
    // draw top
    ctx.beginPath(); ctx.moveTo(px+2, py+2+oy); ctx.lineTo(px+2+ox, py+2+oy); ctx.lineTo(px+size-2+ox, py+2+oy); ctx.lineTo(px+size-2, py+2+oy); ctx.closePath(); ctx.fillStyle = topColor; ctx.fill();
    // outline
    ctx.strokeStyle = 'rgba(0,0,0,0.2)'; ctx.strokeRect(px+2, py+2, size-4, h);
    // label
    ctx.fillStyle = 'rgba(0,0,0,0.8)'; ctx.font = '10px sans-serif'; ctx.fillText(def.name[0], px+6, py+12+oy);
  }

  for(const item of placed){
    const x = item.x, y = item.y, b = item.b; const def = buildingDefs[b.type];
    const px = x*CELL, py = y*CELL;
    if(b.type === 'factory' && Math.random() < 0.01){ spawnSmoke(x,y); }
    const level = b.level || 1;
    const baseH = 10 + (def.pop||0) * 1; // base height
    const height = 10 + level * 8;
    drawBuilding3D(px, py, CELL, height, def, level, b.placedAt);
  }

  // particles (smoke)
  for(let i = particles.length-1; i>=0; i--){
    const p = particles[i];
    const age = now - p.born;
    if(age > p.life){ particles.splice(i,1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    const a = 1 - age / p.life;
    ctx.beginPath(); ctx.fillStyle = `rgba(100,100,100,${a*0.6})`;
    ctx.arc(p.x, p.y, p.r * (0.6 + (age / p.life)*0.8), 0, Math.PI*2);
    ctx.fill();
  }

  // spawn cars periodically: pick random road start/destination and compute A* path
  if(now - lastCarSpawn > CAR_SPAWN_INTERVAL){
    lastCarSpawn = now;
    const roadCells = [];
    for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++) if(roads[y][x]) roadCells.push({x,y});
    if(roadCells.length >= 2 && Math.random() < 0.9){
      const a = roadCells[Math.floor(Math.random()*roadCells.length)];
      let b = roadCells[Math.floor(Math.random()*roadCells.length)];
      let tries = 0;
      while((b.x === a.x && b.y === a.y) && tries++ < 6) b = roadCells[Math.floor(Math.random()*roadCells.length)];
      const path = findPath(a.x,a.y,b.x,b.y);
      if(path && path.length > 1){
        const start = path[0]; const px = start.x*CELL + CELL/2; const py = start.y*CELL + CELL/2;
        const types = [ {type:'car', color:'#c0392b', speed:0.18}, {type:'taxi', color:'#f39c12', speed:0.2}, {type:'truck', color:'#2980b9', speed:0.12} ];
        const t = types[Math.floor(Math.random()*types.length)];
        cars.push({path, pathIndex:1, x:px + (Math.random()-0.5)*4, y:py + (Math.random()-0.5)*4, speed:t.speed, color:t.color, type:t.type});
      }
    }
  }

  // car movement along road grid
  // car movement along computed paths (A* destinations)
  const DIRS = [{dx:0,dy:-1},{dx:1,dy:0},{dx:0,dy:1},{dx:-1,dy:0}];
  function isSignalGreen(sig, fromDir){ if(!sig) return true; const ns = (sig.cycle % 2) === 0; return ns ? (fromDir===0||fromDir===2) : (fromDir===1||fromDir===3); }
  for(let i=cars.length-1;i>=0;i--){
    const car = cars[i];
    if(!car.path || car.pathIndex >= car.path.length){ cars.splice(i,1); continue; }
    const next = car.path[car.pathIndex];
    const targetX = next.x*CELL + CELL/2; const targetY = next.y*CELL + CELL/2;
    const vx = targetX - car.x, vy = targetY - car.y; const dist = Math.hypot(vx,vy);
    // determine approach direction index
    const cx = Math.floor(car.x / CELL), cy = Math.floor(car.y / CELL);
    const dirVec = {dx: next.x - cx, dy: next.y - cy};
    let dirIndex = 0; for(let d=0;d<4;d++){ if(DIRS[d].dx===dirVec.dx && DIRS[d].dy===dirVec.dy) dirIndex = d; }
    // check signal at next cell; if red and close, stop before entering
    const sig = signals[next.y] ? signals[next.y][next.x] : null;
    const stopDistance = 12;
    const canEnter = isSignalGreen(sig, dirIndex);
    if(!canEnter && dist < stopDistance){ /* stop */ }
    else {
      if(dist < 2){
        car.x = targetX; car.y = targetY; car.pathIndex++;
      } else {
        const move = Math.min(dist, car.speed * dt);
        car.x += (vx/dist) * move; car.y += (vy/dist) * move;
      }
    }
    // draw shadow
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(car.x-8, car.y+6, 16, 4);
    // draw car oriented along movement
    ctx.save(); ctx.translate(car.x, car.y);
    const angle = Math.atan2(vy, vx);
    ctx.rotate(angle);
    ctx.fillStyle = car.color; ctx.fillRect(-8, -6, 16, 12);
    ctx.restore();
  }

  // hover info for existing building under mouse
  if(mouse.cellX>=0 && mouse.cellY>=0 && mouse.cellX<COLS && mouse.cellY<ROWS){
    const b = grid[mouse.cellY][mouse.cellX];
    if(b){
      const def = buildingDefs[b.type];
      const lvl = b.level || 1;
      const effIncome = (def.income || 0) * lvl;
      const effMaint = (def.maintenance || 0) * lvl;
      const effPop = (def.pop || 0) * lvl;
      selectedVal.textContent = `${def.name} Lv.${lvl} (収:${effIncome}/s 維:${effMaint}/s 人:${effPop})`;
      // when hovering an existing building, show its details in tooltip instead
      if(tooltip){
        tooltip.style.display = 'block';
        tooltip.style.left = (mouse.x + 12) + 'px';
        tooltip.style.top = (mouse.y + 12) + 'px';
        tooltip.textContent = `${def.name} Lv.${lvl}\n収入:${effIncome}/s 維持:${effMaint}/s 人口:${effPop}`;
      }
    } else {
      selectedVal.textContent = 'なし';
    }
  } else {
    selectedVal.textContent = 'なし';
  }

  requestAnimationFrame(draw);
}

updateHUD(); requestAnimationFrame(draw);
