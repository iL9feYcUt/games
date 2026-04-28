// main.js - 3D city renderer + simulation (ES Module)
// Uses Three.js (ES Module) and OrbitControls from examples/jsm
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.152.2/build/three.module.js';
import { OrbitControls } from 'https://cdn.jsdelivr.net/npm/three@0.152.2/examples/jsm/controls/OrbitControls.js';

// Grid configuration (matches previous canvas-derived values)
const COLS = 25;
const ROWS = 18;
const CELL = 4; // world units per cell

// DOM elements
const moneyEl = document.getElementById('money-val');
const controls = document.getElementById('controls');
const eraseBtn = document.getElementById('erase');
const tooltip = document.getElementById('tooltip');

// Simulation state
let money = 1000;
let mode = 'house';
let eraseMode = false;
let toolMode = 'build';
const buildingDefs = {
  house: {cost:100, income:2, maintenance:1, pop:4, jobs:0, color:0x6aa84f, name:'住宅'},
  factory: {cost:300, income:8, maintenance:5, pop:0, jobs:6, color:0x999999, name:'工場'},
  park: {cost:150, income:1, maintenance:1, pop:0, jobs:0, color:0x76c7c0, name:'公園'},
  shop: {cost:120, income:3, maintenance:1, pop:0, jobs:2, color:0xf1c40f, name:'商店'},
  office: {cost:200, income:4, maintenance:2, pop:0, jobs:4, color:0x3498db, name:'事務所'}
};

const zones = Array.from({length:ROWS}, ()=>Array(COLS).fill(null));
const grid = Array.from({length:ROWS}, ()=>Array(COLS).fill(null));
const roads = Array.from({length:ROWS}, ()=>Array(COLS).fill(false));
const signals = Array.from({length:ROWS}, ()=>Array(COLS).fill(null));

let selected = null;
let mouse = {x:-1,y:-1,cellX:-1,cellY:-1};

// Three.js setup
let renderer, scene, camera, controls3d, raycaster;
const buildingMeshes = {};
const roadMeshes = {};

function initThree(){
  renderer = new THREE.WebGLRenderer({antialias:true}); renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  document.getElementById('container').appendChild(renderer.domElement);

  scene = new THREE.Scene(); scene.background = new THREE.Color(0xeef3f8);
  camera = new THREE.PerspectiveCamera(50, window.innerWidth/window.innerHeight, 0.1, 1000);
  const worldW = COLS * CELL, worldH = ROWS * CELL;
  camera.position.set(worldW*0.6, Math.max(worldW, worldH)*0.9, worldH*0.6);

  // instantiate OrbitControls (imported as module)
  controls3d = new OrbitControls(camera, renderer.domElement);
  controls3d.target.set(0,0,0); controls3d.enableDamping = true; controls3d.dampingFactor = 0.08;

  const dir = new THREE.DirectionalLight(0xffffff, 0.9); dir.position.set(50,80,40); dir.castShadow = true; scene.add(dir);
  const amb = new THREE.AmbientLight(0xffffff, 0.45); scene.add(amb);

  const groundGeo = new THREE.PlaneGeometry(worldW, worldH);
  const groundMat = new THREE.MeshStandardMaterial({color:0xf2f6f9});
  const ground = new THREE.Mesh(groundGeo, groundMat); ground.rotation.x = -Math.PI/2; ground.receiveShadow = true; scene.add(ground);

  const gridHelper = new THREE.GridHelper(Math.max(worldW, worldH), Math.max(COLS, ROWS), 0xcccccc, 0xe6eef6); scene.add(gridHelper);

  raycaster = new THREE.Raycaster();

  window.addEventListener('resize', ()=>{ renderer.setSize(window.innerWidth, window.innerHeight); camera.aspect = window.innerWidth/window.innerHeight; camera.updateProjectionMatrix(); });
}

function cellToWorld(x,y){
  const offsetX = - (COLS * CELL) / 2 + CELL/2;
  const offsetZ = - (ROWS * CELL) / 2 + CELL/2;
  return {x: offsetX + x * CELL, y: 0, z: offsetZ + y * CELL};
}

function makeBuildingMesh(x,y,type,level){
  const def = buildingDefs[type] || buildingDefs.house;
  const height = 1 + (def.pop||0)*0.12 + (level||1) * 1.2;
  const geo = new THREE.BoxGeometry(CELL*0.8, height, CELL*0.8);
  const mat = new THREE.MeshStandardMaterial({color: def.color});
  const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true;
  const p = cellToWorld(x,y); m.position.set(p.x, height/2, p.z);
  return m;
}

function makeRoadMesh(x,y){
  // Create a textured road tile (plane) with a dashed center line and small curbs
  function createRoadTexture(dir){
    const size = 256;
    const c = document.createElement('canvas'); c.width = c.height = size;
    const ctx = c.getContext('2d');
    // asphalt base
    ctx.fillStyle = '#3b3b3b'; ctx.fillRect(0,0,size,size);
    // subtle noise/variation
    for(let i=0;i<200;i++){ ctx.fillStyle = `rgba(0,0,0,${Math.random()*0.06})`; ctx.fillRect(Math.random()*size, Math.random()*size, Math.random()*6, Math.random()*6); }
    // center dashed line
    ctx.strokeStyle = '#f2f2f2'; ctx.lineWidth = 8; ctx.setLineDash([18,18]); ctx.lineDashOffset = 0;
    ctx.beginPath();
    if(dir === 'vertical') { ctx.moveTo(size/2, 0); ctx.lineTo(size/2, size); }
    else if(dir === 'horizontal'){ ctx.moveTo(0, size/2); ctx.lineTo(size, size/2); }
    else { ctx.moveTo(size/2, 0); ctx.lineTo(size/2, size); ctx.moveTo(0, size/2); ctx.lineTo(size, size/2); }
    ctx.stroke();
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; return tex;
  }

  // decide dominant direction from neighbors
  const n = (y>0 && roads[y-1][x]);
  const s = (y<ROWS-1 && roads[y+1][x]);
  const e = (x<COLS-1 && roads[y][x+1]);
  const w = (x>0 && roads[y][x-1]);
  let dir = 'cross';
  const total = (n?1:0)+(s?1:0)+(e?1:0)+(w?1:0);
  if(total === 2 && (n && s) && !e && !w) dir = 'vertical';
  else if(total === 2 && (e && w) && !n && !s) dir = 'horizontal';

  const tex = createRoadTexture(dir);
  const geo = new THREE.PlaneGeometry(CELL*0.96, CELL*0.96);
  const mat = new THREE.MeshStandardMaterial({map: tex});
  const plane = new THREE.Mesh(geo, mat); plane.receiveShadow = true; plane.rotation.x = -Math.PI/2;
  const p = cellToWorld(x,y); plane.position.set(p.x, 0.02, p.z);

  // add small curbs (lighter thin boxes) to give depth
  const group = new THREE.Group(); group.add(plane);
  const curbMat = new THREE.MeshStandardMaterial({color:0x666666});
  const curbThickness = 0.04;
  const curbHeight = 0.06;
  // left curb
  const curbL = new THREE.BoxGeometry(CELL*0.96, curbHeight, curbThickness);
  const meshL = new THREE.Mesh(curbL, curbMat); meshL.position.set(p.x, curbHeight/2, p.z - (CELL*0.5 - curbThickness/2)); meshL.receiveShadow = true; meshL.castShadow = false; group.add(meshL);
  // right curb
  const meshR = new THREE.Mesh(curbL, curbMat); meshR.position.set(p.x, curbHeight/2, p.z + (CELL*0.5 - curbThickness/2)); meshR.receiveShadow = true; meshR.castShadow = false; group.add(meshR);

  return group;
}

function updateMeshes(){
  for(let y=0;y<ROWS;y++){
    for(let x=0;x<COLS;x++){
      const key = x+','+y;
      const b = grid[y][x];
      if(b){ if(!buildingMeshes[key]){ const m = makeBuildingMesh(x,y,b.type,b.level||1); scene.add(m); buildingMeshes[key]=m; } else { const m = buildingMeshes[key]; const h = 1 + (buildingDefs[b.type].pop||0)*0.12 + (b.level||1)*1.2; m.scale.set(1, h / m.geometry.parameters.height, 1); m.position.y = h/2; } }
      else { if(buildingMeshes[key]){ scene.remove(buildingMeshes[key]); delete buildingMeshes[key]; } }
      if(roads[y][x]){ if(!roadMeshes[key]){ const r = makeRoadMesh(x,y); scene.add(r); roadMeshes[key]=r; } }
      else { if(roadMeshes[key]){ scene.remove(roadMeshes[key]); delete roadMeshes[key]; } }
    }
  }
}

function animate(){ if(controls3d && typeof controls3d.update === 'function') controls3d.update(); renderer.render(scene, camera); requestAnimationFrame(animate); }

initThree();

// UI wiring (controls)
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

const hudToggle = document.getElementById('hud-toggle'); if(hudToggle) hudToggle.addEventListener('click', ()=>{ document.getElementById('hud').classList.toggle('expanded'); });

controls.addEventListener('click', e => {
  const t = e.target.closest('button'); if(!t) return; const tool = t.dataset.tool; const type = t.dataset.type; const z = t.dataset.zone;
  if(tool === 'road'){ toolMode = 'road'; eraseMode = false; document.querySelectorAll('#controls button').forEach(b=>b.classList.remove('active')); t.classList.add('active'); return; }
  if(z){ toolMode = 'zone'; eraseMode = false; document.querySelectorAll('#controls button').forEach(b=>b.classList.remove('active')); zoneType = z; t.classList.add('active'); return; }
  if(type){ toolMode = 'build'; mode = type; eraseMode = false; document.querySelectorAll('#controls button').forEach(b=>b.classList.remove('active')); t.classList.add('active'); }
});
eraseBtn.addEventListener('click', ()=>{ eraseMode = true; document.querySelectorAll('#controls button').forEach(b=>b.classList.remove('active')); });

upgradeBtn.addEventListener('click', ()=>{ if(!selected) return; const b = grid[selected.y][selected.x]; if(!b) return; const def = buildingDefs[b.type]; const cost = Math.ceil(def.cost * (b.level || 1) * 1.5); if(money < cost) return; money -= cost; b.level = (b.level || 1) + 1; b.placedAt = performance.now(); computeTotalsAndUpdateHUD(); updateMeshes(); });

saveBtn.addEventListener('click', ()=>{ saveGame(); }); loadBtn.addEventListener('click', ()=>{ loadGame(); }); exportBtn.addEventListener('click', ()=>{ exportGame(); }); importBtn.addEventListener('click', ()=>{ importFile.click(); });
importFile.addEventListener('change', e=>{ const f = e.target.files[0]; if(!f) return; const r = new FileReader(); r.onload = ()=>{ try{ const obj = JSON.parse(r.result); loadFromObject(obj); alert('インポートしました'); }catch(err){ alert('不正なファイルです'); }}; r.readAsText(f); });

// Input: pointer -> world -> cell mapping using raycaster
let pointerDown = false;
renderer.domElement.addEventListener('pointermove', ev=>{
  const rect = renderer.domElement.getBoundingClientRect(); const xN = ((ev.clientX - rect.left) / rect.width) * 2 - 1; const yN = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera({x:xN,y:yN}, camera);
  const plane = new THREE.Plane(new THREE.Vector3(0,1,0), 0); const intersect = new THREE.Vector3(); raycaster.ray.intersectPlane(plane, intersect);
  if(intersect){ const offX = - (COLS * CELL) / 2 + CELL/2; const offZ = - (ROWS * CELL) / 2 + CELL/2; const fx = Math.floor((intersect.x - offX) / CELL + 0.0001); const fy = Math.floor((intersect.z - offZ) / CELL + 0.0001); mouse.cellX = fx; mouse.cellY = fy; }
  if(pointerDown && toolMode==='road'){ if(mouse.cellX>=0 && mouse.cellY>=0) { roads[mouse.cellY][mouse.cellX]=true; computeTotalsAndUpdateHUD(); } }
});
renderer.domElement.addEventListener('pointerdown', ev=>{ pointerDown = true; if(toolMode==='road'){ const p = getCellFromEvent(ev); if(p) { roads[p.y][p.x]=true; computeTotalsAndUpdateHUD(); updateMeshes(); } } });
renderer.domElement.addEventListener('pointerup', ev=>{ pointerDown = false; });
renderer.domElement.addEventListener('click', ev=>{ const p = getCellFromEvent(ev); if(!p) return; const x = p.x, y = p.y; if(eraseMode){ if(roads[y][x]){ roads[y][x]=false; } else { grid[y][x]=null; selected=null; } computeTotalsAndUpdateHUD(); updateMeshes(); return; } if(toolMode==='road'){ roads[y][x]=true; computeTotalsAndUpdateHUD(); updateMeshes(); return; } if(toolMode==='zone' && zoneType){ zones[y][x]=zoneType; computeTotalsAndUpdateHUD(); updateMeshes(); return; } if(grid[y][x]){ selected={x,y}; computeTotalsAndUpdateHUD(); return; } const def = buildingDefs[mode]; const adjRoad = (y>0 && roads[y-1][x]) || (y<ROWS-1 && roads[y+1][x]) || (x>0 && roads[y][x-1]) || (x<COLS-1 && roads[y][x+1]); if(!adjRoad) return; if(money < def.cost) return; money -= def.cost; grid[y][x] = {type:mode, level:1, placedAt:performance.now()}; selected = {x,y}; computeTotalsAndUpdateHUD(); updateMeshes(); });

function getCellFromEvent(ev){ const rect = renderer.domElement.getBoundingClientRect(); const xN = ((ev.clientX - rect.left) / rect.width) * 2 - 1; const yN = -((ev.clientY - rect.top) / rect.height) * 2 + 1; raycaster.setFromCamera({x:xN,y:yN}, camera); const plane = new THREE.Plane(new THREE.Vector3(0,1,0), 0); const intersect = new THREE.Vector3(); raycaster.ray.intersectPlane(plane, intersect); if(!intersect) return null; const offX = - (COLS * CELL) / 2 + CELL/2; const offZ = - (ROWS * CELL) / 2 + CELL/2; const fx = Math.floor((intersect.x - offX) / CELL + 0.0001); const fy = Math.floor((intersect.z - offZ) / CELL + 0.0001); if(fx<0||fy<0||fx>=COLS||fy>=ROWS) return null; return {x:fx,y:fy}; }

// Core simulation utilities (computeTotals, HUD, save/load, zones, etc.)
function updateHUD(incomeTotal=0, maintTotal=0, popTotal=0, jobsTotal=0, unemployed=0, satisfaction=100){ moneyEl.textContent = Math.max(0,money).toFixed(0); popEl.textContent = popTotal; jobsEl.textContent = jobsTotal; unemployedEl.textContent = unemployed; satisfactionEl.textContent = satisfaction + '%'; incomeEl.textContent = incomeTotal.toFixed(0); maintEl.textContent = maintTotal.toFixed(0); netEl.textContent = (incomeTotal - maintTotal).toFixed(0); if(selected){ const b = grid[selected.y][selected.x]; if(b){ const def = buildingDefs[b.type]; selectedVal.textContent = `${def.name} Lv.${b.level}`; } else { selectedVal.textContent = 'なし'; } } }

function computeTotals(){ let incomeTotal=0, maintTotal=0, popTotal=0, jobsTotal=0; for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++){ const b = grid[y][x]; if(!b) continue; const def = buildingDefs[b.type]; const lvl = b.level || 1; incomeTotal += (def.income||0) * lvl; maintTotal += (def.maintenance||0) * lvl; popTotal += (def.pop||0) * lvl; jobsTotal += (def.jobs||0) * lvl; } const unemployed = Math.max(0, popTotal - jobsTotal); const unemploymentRate = popTotal>0?unemployed/popTotal:0; const maintPerPerson = popTotal>0?maintTotal/popTotal:0; let satisfaction = Math.round(100 - unemploymentRate*70 - Math.min(30, maintPerPerson*5)); satisfaction = Math.max(0,Math.min(100,satisfaction)); return {incomeTotal, maintTotal, popTotal, jobsTotal, unemployed, satisfaction}; }

function computeZoneDemand(){ const t = computeTotals(); const res = Math.max(0, Math.round((t.jobsTotal - t.popTotal) * -1)); const com = Math.max(0, Math.round((t.popTotal - t.jobsTotal) * 0.5)); const ind = Math.max(0, Math.round((t.popTotal - t.jobsTotal) * 0.3)); return {res, com, ind}; }

function computeTotalsAndUpdateHUD(){ const t = computeTotals(); updateHUD(t.incomeTotal, t.maintTotal, t.popTotal, t.jobsTotal, t.unemployed, t.satisfaction); const demand = computeZoneDemand(); const dRes = document.getElementById('d-res'); const dCom = document.getElementById('d-com'); const dInd = document.getElementById('d-ind'); if(dRes) dRes.textContent = demand.res; if(dCom) dCom.textContent = demand.com; if(dInd) dInd.textContent = demand.ind; updateSignals(); updateMeshes(); }

function updateSignals(){ for(let y=0;y<ROWS;y++){ for(let x=0;x<COLS;x++){ if(!roads[y][x]){ signals[y][x]=null; continue; } const n=(y>0 && roads[y-1][x])?1:0; const s=(y<ROWS-1 && roads[y+1][x])?1:0; const e=(x<COLS-1 && roads[y][x+1])?1:0; const w=(x>0 && roads[y][x-1])?1:0; const con = n+s+e+w; if(con>=3){ if(!signals[y][x]) signals[y][x] = {timer:0,cycle:0}; } else signals[y][x]=null; } } }

function saveGame(){ const data = { money, grid: grid.map(row=>row.map(cell=>cell?{type:cell.type, level:cell.level||1}:null)), roads: roads, savedAt: Date.now() }; localStorage.setItem('city_save_v1', JSON.stringify(data)); alert('セーブしました'); }
function loadFromObject(obj){ if(!obj) return; money = obj.money || money; const g = obj.grid || []; const r = obj.roads || []; for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++){ const c = (g[y] && g[y][x]) ? g[y][x] : null; grid[y][x] = c ? {type:c.type, level:c.level||1, placedAt:performance.now()} : null; roads[y][x] = (r[y] && r[y][x]) ? true : false; } computeTotalsAndUpdateHUD(); updateMeshes(); }
function loadGame(){ const raw = localStorage.getItem('city_save_v1'); if(!raw){ alert('セーブが見つかりません'); return; } try{ const obj = JSON.parse(raw); loadFromObject(obj); alert('ロードしました'); }catch(e){ alert('ロードに失敗しました'); } }
function exportGame(){ const data = { money, grid: grid.map(row=>row.map(cell=>cell?{type:cell.type, level:cell.level||1}:null)), roads: roads, exportedAt: Date.now() }; const blob = new Blob([JSON.stringify(data)], {type:'application/json'}); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'city_save.json'; a.click(); URL.revokeObjectURL(url); }

// Development: auto-develop zones
function tryDevelopZone(){ const now = performance.now(); for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++){ const z = zones[y][x]; if(!z) continue; if(grid[y][x]) continue; const adjRoad = (y>0 && roads[y-1][x]) || (y<ROWS-1 && roads[y+1][x]) || (x>0 && roads[y][x-1]) || (x<COLS-1 && roads[y][x+1]); if(!adjRoad) continue; const d = computeZoneDemand(); let prob = 0.04; if(z==='res') prob += Math.max(0, d.res)/50; if(z==='com') prob += Math.max(0, d.com)/50; if(z==='ind') prob += Math.max(0, d.ind)/50; if(Math.random() < prob){ if(z==='res') grid[y][x] = {type:'house', level:1, placedAt:now}; if(z==='com') grid[y][x] = {type: (Math.random()<0.5?'shop':'office'), level:1, placedAt:now}; if(z==='ind') grid[y][x] = {type:'factory', level:1, placedAt:now}; computeTotalsAndUpdateHUD(); } } }
setInterval(tryDevelopZone, 3000);

// Income tick
function tickIncome(){ const t = computeTotals(); money += t.incomeTotal - t.maintTotal; updateHUD(t.incomeTotal, t.maintTotal, t.popTotal, t.jobsTotal, t.unemployed, t.satisfaction); }
setInterval(tickIncome, 1000);

// Start
computeTotalsAndUpdateHUD(); updateMeshes(); animate();
