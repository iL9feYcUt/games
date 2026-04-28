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
let mode = 'park';
let eraseMode = false;
let toolMode = 'build';
const buildingDefs = {
  // Residential densities
  house_low: {cost:0, income:0, maintenance:0.2, pop:4, jobs:0, color:0x6aa84f, name:'住宅（低）', height:2},
  house_med: {cost:0, income:0, maintenance:0.6, pop:12, jobs:0, color:0x5aa34a, name:'住宅（中）', height:6},
  house_high: {cost:0, income:0, maintenance:2, pop:40, jobs:0, color:0x3f8f3a, name:'住宅（高）', height:18},
  // Commercial
  shop_low: {cost:0, income:2, maintenance:0.5, pop:0, jobs:2, color:0xf1c40f, name:'商店（低）', height:3},
  shop_high: {cost:0, income:6, maintenance:2, pop:0, jobs:8, color:0xe0b000, name:'商業（高）', height:12},
  // Industrial (low density only)
  factory_low: {cost:0, income:6, maintenance:5, pop:0, jobs:6, color:0x999999, name:'工場（低）', height:6},
  // Parks and special
  park: {cost:150, income:0, maintenance:0.2, pop:0, jobs:0, color:0x76c7c0, name:'公園', height:1}
};

const zones = Array.from({length:ROWS}, ()=>Array(COLS).fill(null));
const grid = Array.from({length:ROWS}, ()=>Array(COLS).fill(null));
const roads = Array.from({length:ROWS}, ()=>Array(COLS).fill(false));
const signals = Array.from({length:ROWS}, ()=>Array(COLS).fill(null));
const SIDEWALK_WIDTH = CELL * 0.22;
const SIDEWALK_OFFSET = CELL*0.5 + SIDEWALK_WIDTH/2 + 0.02;

let selected = null;
let mouse = {x:-1,y:-1,cellX:-1,cellY:-1};
let zoneType = 'res_low';

// Three.js setup
let renderer, scene, camera, controls3d, raycaster;
const buildingMeshes = {};
const roadMeshes = {};
const cars = [];
const pedestrians = [];

const SIGNAL_MESHES = {};

const CAR_SPAWN_INTERVAL = 1400; // ms
let lastCarSpawn = performance.now();

function findPath(sx,sy,tx,ty, allowOffRoad=false){
  if(sx===tx && sy===ty) return [{x:sx,y:sy}];
  const inBounds = (x,y)=> x>=0&&y>=0&&x<COLS&&y<ROWS;
  const heuristic = (x1,y1,x2,y2)=> Math.abs(x1-x2)+Math.abs(y1-y2);
  const g = Array.from({length:ROWS},()=>Array(COLS).fill(Infinity));
  const came = {};
  const open = [];
  g[sy][sx]=0; open.push({x:sx,y:sy,f:heuristic(sx,sy,tx,ty)});
  while(open.length){
    open.sort((a,b)=>a.f-b.f);
    const cur = open.shift(); const cx=cur.x, cy=cur.y;
    if(cx===tx && cy===ty){ const path = []; let key = tx+','+ty; while(key){ const [px,py] = key.split(',').map(Number); path.push({x:px,y:py}); key = came[key]; } path.reverse(); return path; }
    const DIRS = [{dx:0,dy:-1},{dx:1,dy:0},{dx:0,dy:1},{dx:-1,dy:0}];
    for(const d of DIRS){ const nx = cx + d.dx, ny = cy + d.dy; if(!inBounds(nx,ny)) continue; if(!allowOffRoad && !roads[ny][nx]) continue; const ng = g[cy][cx] + 1; if(ng < g[ny][nx]){ g[ny][nx]=ng; came[nx+','+ny] = cx+','+cy; const f = ng + heuristic(nx,ny,tx,ty); open.push({x:nx,y:ny,f}); } }
  }
  return null;
}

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
  const def = buildingDefs[type] || buildingDefs.house_low;
  const height = def.height || (1 + (def.pop||0)*0.12 + (level||1) * 1.2);
  const geo = new THREE.BoxGeometry(CELL*0.8, height, CELL*0.8);
  const mat = new THREE.MeshStandardMaterial({color: def.color});
  const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true;
  m.userData = { type, level };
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

  // add small curbs (lighter thin boxes) to give depth and sidewalks
  const group = new THREE.Group(); group.add(plane);
  const curbMat = new THREE.MeshStandardMaterial({color:0x666666});
  const curbThickness = 0.04;
  const curbHeight = 0.06;
  const curbGeoH = new THREE.BoxGeometry(CELL*0.96, curbHeight, curbThickness);
  const curbGeoV = new THREE.BoxGeometry(curbThickness, curbHeight, CELL*0.96);
  // sidewalks/curbs only on edges where there is no neighboring road (avoid overlaps)
  const sidewalkWidth = CELL * 0.22;
  const sidewalkMat = new THREE.MeshStandardMaterial({color:0xd9d9d9});
  const sideGeo = new THREE.PlaneGeometry(CELL*0.96, sidewalkWidth);
  if(!n){ const meshTop = new THREE.Mesh(curbGeoH, curbMat); meshTop.position.set(p.x, curbHeight/2, p.z - (CELL*0.5 - curbThickness/2)); meshTop.receiveShadow = true; group.add(meshTop); const side1 = new THREE.Mesh(sideGeo, sidewalkMat); side1.rotation.x = -Math.PI/2; side1.position.set(p.x, curbHeight + 0.01, p.z - (CELL*0.5 + sidewalkWidth/2)); group.add(side1); }
  if(!s){ const meshBot = new THREE.Mesh(curbGeoH, curbMat); meshBot.position.set(p.x, curbHeight/2, p.z + (CELL*0.5 - curbThickness/2)); meshBot.receiveShadow = true; group.add(meshBot); const side2 = new THREE.Mesh(sideGeo, sidewalkMat); side2.rotation.x = -Math.PI/2; side2.position.set(p.x, curbHeight + 0.01, p.z + (CELL*0.5 + sidewalkWidth/2)); group.add(side2); }
  if(!w){ const meshLeft = new THREE.Mesh(curbGeoV, curbMat); meshLeft.position.set(p.x - (CELL*0.5 - curbThickness/2), curbHeight/2, p.z); meshLeft.receiveShadow = true; group.add(meshLeft); }
  if(!e){ const meshRight = new THREE.Mesh(curbGeoV, curbMat); meshRight.position.set(p.x + (CELL*0.5 - curbThickness/2), curbHeight/2, p.z); meshRight.receiveShadow = true; group.add(meshRight); }

  // add simple crosswalk texture at signalized intersections to avoid plain gray rectangles
  const key = x+','+y;
  if(signals[y] && signals[y][x]){
    const cwSize = 256; const cc = document.createElement('canvas'); cc.width = cc.height = cwSize; const ctx = cc.getContext('2d');
    ctx.clearRect(0,0,cwSize,cwSize);
    // draw stripes both ways to look like pedestrian crossing
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    const stripeW = 18; for(let i=0;i<cwSize;i+=stripeW*2){ ctx.fillRect(i, cwSize*0.45, stripeW, cwSize*0.1); ctx.fillRect(cwSize*0.45, i, cwSize*0.1, stripeW); }
    const cwTex = new THREE.CanvasTexture(cc); cwTex.wrapS = cwTex.wrapT = THREE.ClampToEdgeWrapping;
    const cwMat = new THREE.MeshStandardMaterial({map: cwTex, transparent:true, opacity:0.95});
    const cwGeo = new THREE.PlaneGeometry(CELL*0.9, CELL*0.9);
    const cw = new THREE.Mesh(cwGeo, cwMat); cw.rotation.x = -Math.PI/2; cw.position.set(p.x, 0.03, p.z); group.add(cw);
  }

  return group;
}

function updateMeshes(){
  for(let y=0;y<ROWS;y++){
    for(let x=0;x<COLS;x++){
      const key = x+','+y;
      const b = grid[y][x];
      if(b){
        if(!buildingMeshes[key]){ const m = makeBuildingMesh(x,y,b.type,b.level||1); scene.add(m); buildingMeshes[key]=m; }
        else {
          const m = buildingMeshes[key];
          if(m.userData.type !== b.type || m.userData.level !== b.level){ scene.remove(m); delete buildingMeshes[key]; const m2 = makeBuildingMesh(x,y,b.type,b.level||1); scene.add(m2); buildingMeshes[key]=m2; }
        }
      }
      else { if(buildingMeshes[key]){ scene.remove(buildingMeshes[key]); delete buildingMeshes[key]; } }
      if(roads[y][x]){ if(!roadMeshes[key]){ const r = makeRoadMesh(x,y); scene.add(r); roadMeshes[key]=r; } }
      else { if(roadMeshes[key]){ scene.remove(roadMeshes[key]); delete roadMeshes[key]; } }
    }
  }
}

let lastFrameTime = performance.now();
function updateSignalTimers(dt){
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++){ const s = signals[y][x]; if(!s) continue; s.timer += dt; if(s.timer > 2500){ s.timer = 0; s.cycle = (s.cycle + 1) % 2; // update visual
      const key = x+','+y; const group = SIGNAL_MESHES[key]; if(group){ const red = group.children[1]; const green = group.children[2]; if(red && green){ if(s.cycle === 0){ red.material.color.setHex(0xff0000); red.material.emissive.setHex(0x440000); green.material.color.setHex(0x003300); green.material.emissive.setHex(0x000000); } else { red.material.color.setHex(0x330000); red.material.emissive.setHex(0x000000); green.material.color.setHex(0x00ff00); green.material.emissive.setHex(0x004400); } } }
    } }
}

function spawnCarRandom(){
  const roadCells = [];
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++) if(roads[y][x]) roadCells.push({x,y});
  if(roadCells.length < 2) return;
  const a = roadCells[Math.floor(Math.random()*roadCells.length)];
  let b = roadCells[Math.floor(Math.random()*roadCells.length)]; let tries=0; while(a.x===b.x && a.y===b.y && tries++<6) b = roadCells[Math.floor(Math.random()*roadCells.length)];
  const path = findPath(a.x,a.y,b.x,b.y);
  if(!path || path.length<2) return;
  // create car mesh
  const color = Math.random()<0.6?0xc0392b:0x2980b9;
  const geo = new THREE.BoxGeometry(0.8,0.4,0.5);
  const mat = new THREE.MeshStandardMaterial({color:color});
  const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = false;
  const start = path[0]; const next = path[1] || path[0];
  const pos = cellToWorld(start.x, start.y);
  // determine initial direction and lane offset
  const dirX = next.x - start.x; const dirY = next.y - start.y;
  let laneOffset = (Math.random() < 0.5) ? -0.45 : 0.45; // lane offset in world units
  // if horizontal, offset along z; if vertical, offset along x
  let lateral = {x:0,z:0};
  if(dirX === 0 && dirY !== 0){ lateral.x = laneOffset; }
  else if(dirY === 0 && dirX !== 0){ lateral.z = laneOffset; }
  mesh.position.set(pos.x + lateral.x, 0.22, pos.z + lateral.z);
  scene.add(mesh);
  const maxSpeed = 0.003 + Math.random()*0.002; // units per ms (roughly cells per second)
  cars.push({path, index:1, mesh, maxSpeed, currentSpeed:0, lateral, accel: 0.0008});
}

function spawnCarAlongPath(path){
  if(!path || path.length < 2) return;
  const color = Math.random()<0.6?0xc0392b:0x2980b9;
  const geo = new THREE.BoxGeometry(0.8,0.4,0.5);
  const mat = new THREE.MeshStandardMaterial({color:color});
  const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = false;
  const start = path[0]; const next = path[1] || path[0];
  const pos = cellToWorld(start.x, start.y);
  const dirX = next.x - start.x; const dirY = next.y - start.y;
  let laneOffset = (Math.random() < 0.5) ? -0.45 : 0.45;
  let lateral = {x:0,z:0}; if(dirX === 0 && dirY !== 0){ lateral.x = laneOffset; } else if(dirY === 0 && dirX !== 0){ lateral.z = laneOffset; }
  mesh.position.set(pos.x + lateral.x, 0.22, pos.z + lateral.z);
  scene.add(mesh);
  const maxSpeed = 0.003 + Math.random()*0.002;
  cars.push({path, index:1, mesh, maxSpeed, currentSpeed:0, lateral, accel:0.0008});
}

// Trip generation: simple commuter/shopper trips based on existing houses and buildings
function generateTrips(){
  // gather candidate origins (houses) and destinations
  const houseCells = [];
  const shopCells = [];
  const workCells = [];
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++){
    const b = grid[y][x]; if(!b) continue;
    if(typeof b.type === 'string' && b.type.indexOf('house')===0) houseCells.push({x,y});
    if(typeof b.type === 'string' && (b.type.indexOf('shop')===0 || b.type.indexOf('office')===0)) shopCells.push({x,y});
    if(typeof b.type === 'string' && b.type.indexOf('factory')===0) workCells.push({x,y});
  }
  if(houseCells.length === 0) return;
  // for each house, small chance to generate a trip
  for(const h of houseCells){
    if(Math.random() > 0.02) continue; // low probability per tick
    // choose destination type weighted by RCI
    const rci = computeRCIDemand();
    let destList = Math.random() < 0.6 ? shopCells : workCells;
    if(destList.length === 0) destList = shopCells.length?shopCells:workCells;
    if(destList.length === 0) continue;
    const d = destList[Math.floor(Math.random()*destList.length)];
    const path = findPath(h.x,h.y,d.x,d.y);
    if(!path || path.length < 2) continue;
    // if short distance, spawn pedestrian on sidewalks; otherwise spawn car
    if(path.length <= 2){
      // build sidewalk positions along path similar to spawnPedestrian
      const positions = [];
      for(let i=0;i<path.length;i++){ const w = cellToWorld(path[i].x,path[i].y); positions.push({x:w.x, z:w.z}); }
      const group = new THREE.Group(); const body = new THREE.Mesh(new THREE.CylinderGeometry(0.12,0.12,0.28,8), new THREE.MeshStandardMaterial({color:0x444444})); body.position.y=0.14; group.add(body); const head = new THREE.Mesh(new THREE.SphereGeometry(0.11,8,8), new THREE.MeshStandardMaterial({color:0xffd1a4})); head.position.y=0.36; group.add(head);
      group.position.set(positions[0].x, 0.12, positions[0].z); scene.add(group);
      pedestrians.push({pathPositions: positions, index:1, mesh: group, speed: 0.0012 + Math.random()*0.0009});
    } else {
      spawnCarAlongPath(path);
    }
  }
}

setInterval(generateTrips, 1200);

function normalize(vx, vz){ const d = Math.hypot(vx,vz); if(d===0) return {x:0,z:0}; return {x: vx/d, z: vz/d}; }

function lerp(a,b,t){ return a + (b-a)*t; }

function lerpAngle(a,b,t){ const diff = ((b - a + Math.PI) % (Math.PI*2)) - Math.PI; return a + diff * t; }

function updateCars(dt){
  const dtFactor = Math.min(1, dt / 16);
  for(let i=cars.length-1;i>=0;i--){
    const car = cars[i]; const next = car.path[car.index];
    if(!next){ scene.remove(car.mesh); cars.splice(i,1); continue; }
    const targetCenter = cellToWorld(next.x,next.y);
    // compute desired movement toward target center, but include lateral offset
    const desired = {x: targetCenter.x + (car.lateral?car.lateral.x:0), z: targetCenter.z + (car.lateral?car.lateral.z:0)};
    const vx = desired.x - car.mesh.position.x; const vz = desired.z - car.mesh.position.z; const dist = Math.hypot(vx,vz);
    // determine turn: if next segment direction differs from following, prepare to slow
    let approachingTurn = false;
    const nextIdx = car.index; const nextSeg = car.path[nextIdx]; const nextSeg2 = car.path[nextIdx+1];
    if(nextSeg && nextSeg2){ const dx1 = nextSeg.x - (car.path[nextIdx-1]?car.path[nextIdx-1].x:nextSeg.x); const dy1 = nextSeg.y - (car.path[nextIdx-1]?car.path[nextIdx-1].y:nextSeg.y); const dx2 = nextSeg2.x - nextSeg.x; const dy2 = nextSeg2.y - nextSeg.y; if((dx1!==dx2) || (dy1!==dy2)) approachingTurn = true; }
    // check signal at next cell
    const sig = signals[next.y] ? signals[next.y][next.x] : null;
    // signal allows entry?
    let canEnter = true;
    if(sig){ const cx = Math.floor((car.mesh.position.x + (COLS*CELL)/2 - CELL/2)/CELL + 0.0001); const cy = Math.floor((car.mesh.position.z + (ROWS*CELL)/2 - CELL/2)/CELL + 0.0001); const fromDirX = next.x - cx; const fromDirY = next.y - cy; let fromDir = 0; if(fromDirX===0 && fromDirY===-1) fromDir=0; else if(fromDirX===1 && fromDirY===0) fromDir=1; else if(fromDirX===0 && fromDirY===1) fromDir=2; else if(fromDirX===-1 && fromDirY===0) fromDir=3; const nsGreen = (sig.cycle % 2) === 0; if(nsGreen){ if(!(fromDir===0||fromDir===2)) canEnter=false; } else { if(!(fromDir===1||fromDir===3)) canEnter=false; } }
    // decide target speed
    let targetSpeed = car.maxSpeed;
    if(!canEnter && dist < CELL * 0.6) targetSpeed = 0;
    else if(approachingTurn && dist < CELL * 0.9) targetSpeed = car.maxSpeed * 0.35;
    // accelerate/decelerate
    car.currentSpeed += (targetSpeed - car.currentSpeed) * Math.min(1, 0.06 * dt);
    const move = Math.min(dist, car.currentSpeed * dt);
    if(dist < 0.06){
      // reached center
      car.mesh.position.set(desired.x, car.mesh.position.y, desired.z);
      car.index++;
    } else {
      const n = normalize(vx, vz);
      car.mesh.position.x += n.x * move;
      car.mesh.position.z += n.z * move;
    }
    // smooth rotation toward movement direction
    const angle = Math.atan2(vz, vx);
    car.mesh.rotation.y = lerpAngle(car.mesh.rotation.y, -angle, Math.min(1, 0.06 * dt));
  }
  // spawn
  const now = performance.now(); if(now - lastCarSpawn > CAR_SPAWN_INTERVAL){ lastCarSpawn = now; if(cars.length < 40 && Math.random() < 0.9) spawnCarRandom(); }
}

function spawnPedestrian(){
  // choose two road cells with bias toward nearby buildings
  const weightedRoads = [];
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++){
    if(!roads[y][x]) continue;
    // count nearby buildings in 3x3 around this road cell
    let bcount = 0;
    for(let oy=-1;oy<=1;oy++) for(let ox=-1;ox<=1;ox++){ const ny=y+oy, nx=x+ox; if(nx>=0&&ny>=0&&nx<COLS&&ny<ROWS){ if(grid[ny][nx]) bcount++; } }
    const weight = 1 + bcount*0.6; weightedRoads.push({x,y,weight});
  }
  if(weightedRoads.length < 2) return;
  const pickWeighted = ()=>{
    const total = weightedRoads.reduce((s,r)=>s+r.weight,0); let r = Math.random()*total; for(const it of weightedRoads){ r -= it.weight; if(r<=0) return {x:it.x,y:it.y}; } return weightedRoads[0];
  };
  const aCell = pickWeighted(); let bCell = pickWeighted(); let tries=0; while(aCell.x===bCell.x&&aCell.y===bCell.y&&tries++<8) bCell = pickWeighted();
  const roadPath = findPath(aCell.x,aCell.y,bCell.x,bCell.y, false);
  if(!roadPath || roadPath.length < 2) return;
  // helper to build sidewalk positions for a given side (-1 or 1)
  const buildSidePositions = (side)=>{
    const positions = [];
    let currentSide = side;
    for(let i=0;i<roadPath.length;i++){
      const cell = roadPath[i];
      // determine forward direction
      const dirX = (i < roadPath.length-1) ? (roadPath[i+1].x - cell.x) : (cell.x - (roadPath[i-1]?roadPath[i-1].x:cell.x));
      const dirY = (i < roadPath.length-1) ? (roadPath[i+1].y - cell.y) : (cell.y - (roadPath[i-1]?roadPath[i-1].y:cell.y));
      // perpendicular offset
      let offX = 0, offZ = 0;
      if(Math.abs(dirX) > Math.abs(dirY)){ offZ = currentSide * SIDEWALK_OFFSET; }
      else { offX = currentSide * SIDEWALK_OFFSET; }
      const w = cellToWorld(cell.x, cell.y);
      positions.push({x: w.x + offX, z: w.z + offZ, cell});
      // if this cell has a signal, allow crossing to opposite sidewalk sometimes
      if(signals[cell.y] && signals[cell.y][cell.x] && Math.random() < 0.45){
        // cross: go to center then to opposite sidewalk
        positions.push({x: w.x, z: w.z, cell});
        currentSide = -currentSide; // flip to other side
        // add the opposite sidewalk position for same cell
        const w2 = cellToWorld(cell.x, cell.y);
        const offX2 = (Math.abs(dirX) > Math.abs(dirY)) ? (-currentSide) * SIDEWALK_OFFSET : 0;
        const offZ2 = (Math.abs(dirX) > Math.abs(dirY)) ? 0 : (-currentSide) * SIDEWALK_OFFSET;
        positions.push({x: w2.x + (Math.abs(dirX)>Math.abs(dirY)?0:currentSide*SIDEWALK_OFFSET), z: w2.z + (Math.abs(dirX)>Math.abs(dirY)?currentSide*SIDEWALK_OFFSET:0), cell});
      }
    }
    return positions;
  };
  // spawn pedestrians on both sides along this road path
  const sides = [-1,1];
  for(const s of sides){
    const positions = buildSidePositions(s);
    if(!positions || positions.length < 2) continue;
    const group = new THREE.Group();
    const bodyGeo = new THREE.CylinderGeometry(0.12,0.12,0.28,8);
    const bodyMat = new THREE.MeshStandardMaterial({color: Math.random()<0.5?0x333333:0x555555});
    const body = new THREE.Mesh(bodyGeo, bodyMat); body.castShadow = true; body.position.y = 0.14; group.add(body);
    const headGeo = new THREE.SphereGeometry(0.11,8,8);
    const headMat = new THREE.MeshStandardMaterial({color:0xffd1a4});
    const head = new THREE.Mesh(headGeo, headMat); head.castShadow = true; head.position.y = 0.36; group.add(head);
    group.position.set(positions[0].x, 0.12, positions[0].z);
    scene.add(group);
    const speed = 0.0009 + Math.random()*0.0006; // slower than cars
    pedestrians.push({pathPositions: positions, index:1, mesh: group, speed});
  }
}

function updatePedestrians(dt){
  const now = performance.now();
  for(let i=pedestrians.length-1;i>=0;i--){
    const p = pedestrians[i];
    if(p.pathPositions){
      const next = p.pathPositions[p.index];
      if(!next){ scene.remove(p.mesh); pedestrians.splice(i,1); continue; }
      const vx = next.x - p.mesh.position.x; const vz = next.z - p.mesh.position.z; const dist = Math.hypot(vx,vz);
      const move = Math.min(dist, p.speed * dt);
      if(dist < 0.06){ p.mesh.position.set(next.x, p.mesh.position.y, next.z); p.index++; }
      else { p.mesh.position.x += (vx/dist) * move; p.mesh.position.z += (vz/dist) * move; }
      // orient toward movement
      const angle = Math.atan2(vz, vx); p.mesh.rotation.y = -angle;
    } else {
      const next = p.path[p.index];
      if(!next){ scene.remove(p.mesh); pedestrians.splice(i,1); continue; }
      const target = cellToWorld(next.x,next.y); const vx = target.x - p.mesh.position.x; const vz = target.z - p.mesh.position.z; const dist = Math.hypot(vx,vz);
      const move = Math.min(dist, p.speed * dt);
      if(dist < 0.05){ p.mesh.position.set(target.x, p.mesh.position.y, target.z); p.index++; }
      else { p.mesh.position.x += (vx/dist) * move; p.mesh.position.z += (vz/dist) * move; }
    }
    // walking animation: bob and slight sway (applies to group mesh)
    const walkSpeed = 0.008 + (p.speed * 0.5);
    const bob = Math.sin(now * walkSpeed + i) * 0.04;
    p.mesh.position.y = 0.12 + bob;
    // add slight head sway by rotating child head/body a bit (if group)
    if(p.mesh.children && p.mesh.children.length >= 2){
      const head = p.mesh.children[1]; if(head) head.rotation.y = Math.sin(now * walkSpeed * 0.6 + i) * 0.12;
    }
  }
  // occasionally spawn
  if(Math.random() < 0.01) { if(pedestrians.length < 30) spawnPedestrian(); }
}

function animate(){
  const now = performance.now(); const dt = now - lastFrameTime; lastFrameTime = now;
  if(controls3d && typeof controls3d.update === 'function') controls3d.update();
  updateSignalTimers(dt);
  updateCars(dt);
  updatePedestrians(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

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
const exportBtn = document.getElementById('export');
const importBtn = document.getElementById('import');
const importFile = document.getElementById('import-file');

const hudToggle = document.getElementById('hud-toggle'); if(hudToggle) hudToggle.addEventListener('click', ()=>{ document.getElementById('hud').classList.toggle('expanded'); });

controls.addEventListener('click', e => {
  const t = e.target.closest('button'); if(!t) return; const tool = t.dataset.tool; const type = t.dataset.type; const z = t.dataset.zone;
  if(tool === 'road'){ toolMode = 'road'; eraseMode = false; document.querySelectorAll('#controls button').forEach(b=>b.classList.remove('active')); t.classList.add('active'); return; }
  if(z){ toolMode = 'zone'; eraseMode = false; document.querySelectorAll('#controls button').forEach(b=>b.classList.remove('active')); zoneType = z; t.classList.add('active'); return; }
  // allow building only for allowed types (parks remain buildable)
  if(type){ if(type === 'park'){ toolMode = 'build'; mode = type; eraseMode = false; document.querySelectorAll('#controls button').forEach(b=>b.classList.remove('active')); t.classList.add('active'); } else { /* disallow direct purchase for houses/factories */ return; } }
});
eraseBtn.addEventListener('click', ()=>{ eraseMode = true; document.querySelectorAll('#controls button').forEach(b=>b.classList.remove('active')); });

exportBtn.addEventListener('click', ()=>{ exportGame(); }); importBtn.addEventListener('click', ()=>{ importFile.click(); });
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
renderer.domElement.addEventListener('click', ev=>{
  const p = getCellFromEvent(ev); if(!p) return; const x = p.x, y = p.y;
  if(eraseMode){ if(roads[y][x]){ roads[y][x]=false; } else { grid[y][x]=null; selected=null; } computeTotalsAndUpdateHUD(); updateMeshes(); return; }
  if(toolMode==='road'){ roads[y][x]=true; computeTotalsAndUpdateHUD(); updateMeshes(); return; }
  if(toolMode==='zone' && zoneType){ zones[y][x]=zoneType; computeTotalsAndUpdateHUD(); updateMeshes(); return; }
  if(grid[y][x]){ selected={x,y}; computeTotalsAndUpdateHUD(); return; }
  // allow direct purchase only for certain build types (parks)
  if(toolMode === 'build' && mode === 'park'){
    const def = buildingDefs[mode]; const adjRoad = (y>0 && roads[y-1][x]) || (y<ROWS-1 && roads[y+1][x]) || (x>0 && roads[y][x-1]) || (x<COLS-1 && roads[y][x+1]);
    if(!adjRoad) return; if(money < def.cost) return; money -= def.cost; grid[y][x] = {type:mode, level:1, placedAt:performance.now()}; selected = {x,y}; computeTotalsAndUpdateHUD(); updateMeshes(); return;
  }
  // other build types (houses, factories) are created automatically via zoning/demand
});

function getCellFromEvent(ev){ const rect = renderer.domElement.getBoundingClientRect(); const xN = ((ev.clientX - rect.left) / rect.width) * 2 - 1; const yN = -((ev.clientY - rect.top) / rect.height) * 2 + 1; raycaster.setFromCamera({x:xN,y:yN}, camera); const plane = new THREE.Plane(new THREE.Vector3(0,1,0), 0); const intersect = new THREE.Vector3(); raycaster.ray.intersectPlane(plane, intersect); if(!intersect) return null; const offX = - (COLS * CELL) / 2 + CELL/2; const offZ = - (ROWS * CELL) / 2 + CELL/2; const fx = Math.floor((intersect.x - offX) / CELL + 0.0001); const fy = Math.floor((intersect.z - offZ) / CELL + 0.0001); if(fx<0||fy<0||fx>=COLS||fy>=ROWS) return null; return {x:fx,y:fy}; }

// Core simulation utilities (computeTotals, HUD, save/load, zones, etc.)
function updateHUD(incomeTotal=0, maintTotal=0, popTotal=0, jobsTotal=0, unemployed=0, satisfaction=100){ moneyEl.textContent = Math.max(0,money).toFixed(0); popEl.textContent = popTotal; jobsEl.textContent = jobsTotal; unemployedEl.textContent = unemployed; satisfactionEl.textContent = satisfaction + '%'; incomeEl.textContent = incomeTotal.toFixed(0); maintEl.textContent = maintTotal.toFixed(0); netEl.textContent = (incomeTotal - maintTotal).toFixed(0); if(selected){ const b = grid[selected.y][selected.x]; if(b){ const def = buildingDefs[b.type]; selectedVal.textContent = `${def.name} Lv.${b.level}`; } else { selectedVal.textContent = 'なし'; } } }

function computeTotals(){
  let incomeTotal=0, maintTotal=0, popTotal=0, jobsTotal=0;
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++){ const b = grid[y][x]; if(!b) continue; const def = buildingDefs[b.type]; if(!def) continue; incomeTotal += (def.income||0); maintTotal += (def.maintenance||0); popTotal += (def.pop||0); jobsTotal += (def.jobs||0); }
  const unemployed = Math.max(0, popTotal - jobsTotal);
  const unemploymentRate = popTotal>0?unemployed/popTotal:0;
  const maintPerPerson = popTotal>0?maintTotal/popTotal:0;
  let satisfaction = Math.round(100 - unemploymentRate*70 - Math.min(30, maintPerPerson*5));
  satisfaction = Math.max(0,Math.min(100,satisfaction));
  return {incomeTotal, maintTotal, popTotal, jobsTotal, unemployed, satisfaction};
}

function computeZoneDemand(){ const t = computeTotals(); const res = Math.max(0, Math.round((t.jobsTotal - t.popTotal) * -1)); const com = Math.max(0, Math.round((t.popTotal - t.jobsTotal) * 0.5)); const ind = Math.max(0, Math.round((t.popTotal - t.jobsTotal) * 0.3)); return {res, com, ind}; }

// RCI demand model: returns percentages 0-100
function computeRCIDemand(){
  const t = computeTotals();
  // count jobs by type (approx)
  let jobs_res = 0, jobs_com = 0, jobs_ind = 0;
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++){ const b = grid[y][x]; if(!b) continue; const def = buildingDefs[b.type]; if(!def) continue; if(b.type.indexOf('factory')===0) jobs_ind += def.jobs||0; else if(b.type.indexOf('shop')===0 || b.type.indexOf('office')===0) jobs_com += def.jobs||0; else if(b.type.indexOf('house')===0) jobs_res += def.jobs||0; }
  const pop = t.popTotal; const jobs = t.jobsTotal;
  // baseline factors
  const base = 10;
  // residential demand rises if there are more jobs than people
  let resScore = base + Math.max(0, (jobs - pop)) * 6;
  // commercial demand depends on population vs commercial jobs
  let comScore = base + Math.max(0, (pop - jobs_com)) * 4;
  // industrial demand rises if population exceeds available jobs
  let indScore = base + Math.max(0, (pop - jobs)) * 5;
  // reduce score by existing zone supply: if many zones exist, reduce demand
  let resZones=0, comZones=0, indZones=0;
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++){ const z = zones[y][x]; if(!z) continue; if(typeof z === 'string'){ if(z.indexOf('res')===0) resZones++; else if(z.indexOf('com')===0) comZones++; else if(z.indexOf('ind')===0) indZones++; } }
  resScore = Math.max(0, resScore - resZones*3);
  comScore = Math.max(0, comScore - comZones*3);
  indScore = Math.max(0, indScore - indZones*3);
  // normalize to 0-100
  const clamp = v => Math.max(0, Math.min(100, Math.round(v)));
  return { res: clamp(resScore), com: clamp(comScore), ind: clamp(indScore) };
}



// Enhanced HUD: show RCI percentages
function computeTotalsAndUpdateHUD(){ const t = computeTotals(); updateHUD(t.incomeTotal, t.maintTotal, t.popTotal, t.jobsTotal, t.unemployed, t.satisfaction); const rci = computeRCIDemand(); const dRes = document.getElementById('d-res'); const dCom = document.getElementById('d-com'); const dInd = document.getElementById('d-ind'); if(dRes) dRes.textContent = rci.res; if(dCom) dCom.textContent = rci.com; if(dInd) dInd.textContent = rci.ind; updateSignals(); updateMeshes(); }

function updateSignals(){
  for(let y=0;y<ROWS;y++){
    for(let x=0;x<COLS;x++){
      if(!roads[y][x]){
        // remove visual if exists
        const key = x+','+y;
        if(signals[y][x]) signals[y][x] = null;
        if(SIGNAL_MESHES[key]){ scene.remove(SIGNAL_MESHES[key]); delete SIGNAL_MESHES[key]; }
        continue;
      }
      const n=(y>0 && roads[y-1][x])?1:0;
      const s=(y<ROWS-1 && roads[y+1][x])?1:0;
      const e=(x<COLS-1 && roads[y][x+1])?1:0;
      const w=(x>0 && roads[y][x-1])?1:0;
      const con = n+s+e+w;
      const key = x+','+y;
      if(con >= 3){
        if(!signals[y][x]){
          signals[y][x] = {timer:0,cycle:0};
        }
        // ensure visual exists
        if(!SIGNAL_MESHES[key]){
          const baseMat = new THREE.MeshStandardMaterial({color:0x222222});
          const pole = new THREE.Mesh(new THREE.BoxGeometry(0.12,0.6,0.12), baseMat);
          const pos = cellToWorld(x,y);
          pole.position.set(pos.x, 0.35, pos.z);
          const lights = new THREE.Group();
          const red = new THREE.Mesh(new THREE.SphereGeometry(0.06,8,6), new THREE.MeshStandardMaterial({color:0x330000, emissive:0x000000}));
          const green = new THREE.Mesh(new THREE.SphereGeometry(0.06,8,6), new THREE.MeshStandardMaterial({color:0x003300, emissive:0x000000}));
          red.position.set(0,0.18,-0.12); green.position.set(0,0.18,0.12);
          lights.add(pole); lights.add(red); lights.add(green);
          lights.position.set(pos.x, 0, pos.z);
          scene.add(lights); SIGNAL_MESHES[key]=lights;
        }
      } else {
        if(signals[y][x]) signals[y][x]=null;
        if(SIGNAL_MESHES[key]){ scene.remove(SIGNAL_MESHES[key]); delete SIGNAL_MESHES[key]; }
      }
    }
  }
}

function saveGame(){ const data = { money, grid: grid.map(row=>row.map(cell=>cell?{type:cell.type, level:cell.level||1}:null)), roads: roads, savedAt: Date.now() }; localStorage.setItem('city_save_v1', JSON.stringify(data)); alert('セーブしました'); }
function loadFromObject(obj){ if(!obj) return; money = obj.money || money; const g = obj.grid || []; const r = obj.roads || []; for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++){ const c = (g[y] && g[y][x]) ? g[y][x] : null; grid[y][x] = c ? {type:c.type, level:c.level||1, placedAt:performance.now()} : null; roads[y][x] = (r[y] && r[y][x]) ? true : false; } computeTotalsAndUpdateHUD(); updateMeshes(); }
function loadGame(){ const raw = localStorage.getItem('city_save_v1'); if(!raw){ alert('セーブが見つかりません'); return; } try{ const obj = JSON.parse(raw); loadFromObject(obj); alert('ロードしました'); }catch(e){ alert('ロードに失敗しました'); } }
function exportGame(){ const data = { money, grid: grid.map(row=>row.map(cell=>cell?{type:cell.type, level:cell.level||1}:null)), roads: roads, exportedAt: Date.now() }; const blob = new Blob([JSON.stringify(data)], {type:'application/json'}); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'city_save.json'; a.click(); URL.revokeObjectURL(url); }

// Development: auto-develop zones
function tryDevelopZone(){
  const now = performance.now();
  const rci = computeRCIDemand();
  for(let y=0;y<ROWS;y++){
    for(let x=0;x<COLS;x++){
      const z = zones[y][x]; if(!z) continue; if(grid[y][x]) continue;
      const adjRoad = (y>0 && roads[y-1][x]) || (y<ROWS-1 && roads[y+1][x]) || (x>0 && roads[y][x-1]) || (x<COLS-1 && roads[y][x+1]); if(!adjRoad) continue;
      let prob = 0.01; // base
      if(typeof z === 'string'){
        if(z.indexOf('res')===0) prob += rci.res / 100 * 0.12;
        else if(z.indexOf('com')===0) prob += rci.com / 100 * 0.12;
        else if(z.indexOf('ind')===0) prob += rci.ind / 100 * 0.12;
      }
      // slightly bias by nearby building density
      let nearbyBuildings = 0; for(let oy=-1;oy<=1;oy++) for(let ox=-1;ox<=1;ox++){ const ny=y+oy, nx=x+ox; if(nx>=0&&ny>=0&&nx<COLS&&ny<ROWS){ if(grid[ny][nx]) nearbyBuildings++; } }
      prob += Math.min(0.06, nearbyBuildings * 0.01);
      if(Math.random() < prob){
        if(typeof z === 'string' && z.indexOf('res')===0){
          if(z.indexOf('res_low')===0) grid[y][x] = {type:'house_low', level:1, placedAt:now};
          else if(z.indexOf('res_med')===0) grid[y][x] = {type:'house_med', level:1, placedAt:now};
          else grid[y][x] = {type:'house_high', level:1, placedAt:now};
        }
        if(typeof z === 'string' && z.indexOf('com')===0){
          if(z.indexOf('com_low')===0) grid[y][x] = {type:'shop_low', level:1, placedAt:now};
          else grid[y][x] = {type:'shop_high', level:1, placedAt:now};
        }
        if(typeof z === 'string' && z.indexOf('ind')===0) grid[y][x] = {type:'factory_low', level:1, placedAt:now};
        computeTotalsAndUpdateHUD();
      }
    }
  }
}
setInterval(tryDevelopZone, 3000);

// Income tick
function tickIncome(){ const t = computeTotals(); money += t.incomeTotal - t.maintTotal; updateHUD(t.incomeTotal, t.maintTotal, t.popTotal, t.jobsTotal, t.unemployed, t.satisfaction); }
setInterval(tickIncome, 1000);

// Auto-upgrade buildings over time based on demand and satisfaction
function autoUpgradeBuildings(){
  const rci = computeRCIDemand();
  const t = computeTotals();
  for(let y=0;y<ROWS;y++){
    for(let x=0;x<COLS;x++){
      const b = grid[y][x]; if(!b) continue;
      // small chance to upgrade if conditions favorable
      const def = buildingDefs[b.type]; if(!def) continue;
      const baseChance = 0.002; // base small chance per tick
      let bonus = 0;
      if(typeof b.type === 'string' && b.type.indexOf('house')===0) bonus += rci.res / 200;
      if(typeof b.type === 'string' && (b.type.indexOf('shop')===0 || b.type.indexOf('office')===0)) bonus += rci.com / 200;
      if(typeof b.type === 'string' && b.type.indexOf('factory')===0) bonus += rci.ind / 200;
      // satisfaction factor
      const sat = t.satisfaction || 50; bonus += (sat - 50) / 1000;
      const chance = Math.min(0.25, baseChance + bonus);
      if(Math.random() < chance){ b.level = (b.level||1) + 1; b.placedAt = performance.now(); }
    }
  }
  computeTotalsAndUpdateHUD(); updateMeshes();
}
setInterval(autoUpgradeBuildings, 30000);

// Start
computeTotalsAndUpdateHUD(); updateMeshes(); animate();
