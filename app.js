// ===== Sagec Plan Élec V2 Ultra (Corrections) =====
const canvas = document.getElementById('planCanvas');
const ctx = canvas.getContext('2d');

// UI refs
const fileInput = document.getElementById('fileInput');
const elementType = document.getElementById('elementType');
const heightInput = document.getElementById('heightCm');
const modeSelect = document.getElementById('mode');
const circuitColorInput = document.getElementById('circuitColor');
const maskSizeInput = document.getElementById('maskSize');
const undoBtn = document.getElementById('undoBtn');
const redoBtn = document.getElementById('redoBtn');
const downloadBtn = document.getElementById('downloadBtn');
const numeroLogement = document.getElementById('numeroLogement');
const nomResidence = document.getElementById('nomResidence');
const pdfControls = document.getElementById('pdfControls');
const prevPageBtn = document.getElementById('prevPage');
const nextPageBtn = document.getElementById('nextPage');
const pageInfo = document.getElementById('pageInfo');

// Symbols + default heights
const SYMBOLS = {
  'prise_standard': { glyph: '⭘', defaultHeight: 30 },
  'prise_rj45': { glyph: '⌗', defaultHeight: 110 },
  'prise_tv': { glyph: '⌁', defaultHeight: 110 },
  'prise_frigo': { glyph: '🧊', defaultHeight: 110 },
  'prise_mal': { glyph: '🧺', defaultHeight: 110 },
  'prise_lave_vaisselle': { glyph: '🍽️', defaultHeight: 110 },
  'prise_four': { glyph: '🔥', defaultHeight: 30 },
  'prise_plaque_32a': { glyph: '◎', defaultHeight: 30 },
  'interrupteur': { glyph: '⎋', defaultHeight: 110 },
  'lampe': { glyph: '☼', defaultHeight: null }, // null => pas d'affichage hauteur
};

// State
let baseImage = null; // plan rendu (image ou PDF rendu)
let baseW = 1600, baseH = 900;
let pdfDoc = null, currentPage = 1, totalPages = 0;

let items = [];  // {id,x,y,type,status,heightCm}
let circuits = []; // {color, points:[{x,y}]}
let masks = [];    // {x,y,size} peint en blanc
let currentCircuit = null;

let zoom = 1, offsetX = 0, offsetY = 0;
let isPanning = false, isMouseDown = false;
let panStart = {x:0,y:0};
let draggingItemId = null;
let dragDelta = {x:0,y:0};
let selected = { kind: null, id: null }; // kind: 'item' | 'circuit' | null

// Undo/Redo
let undoStack = [], redoStack = [];
function snapshot() {
  undoStack.push(JSON.parse(JSON.stringify({items, circuits, masks, zoom, offsetX, offsetY, currentPage})));
  if (undoStack.length>120) undoStack.shift();
  redoStack = [];
}
function undo(){ if(!undoStack.length) return;
  redoStack.push(JSON.parse(JSON.stringify({items, circuits, masks, zoom, offsetX, offsetY, currentPage})));
  const prev = undoStack.pop(); ({items, circuits, masks, zoom, offsetX, offsetY, currentPage}=prev);
  if (pdfDoc) renderPDFPage(currentPage, false).then(draw); else draw();
}
function redo(){ if(!redoStack.length) return;
  undoStack.push(JSON.parse(JSON.stringify({items, circuits, masks, zoom, offsetX, offsetY, currentPage})));
  const nxt = redoStack.pop(); ({items, circuits, masks, zoom, offsetX, offsetY, currentPage}=nxt);
  if (pdfDoc) renderPDFPage(currentPage, false).then(draw); else draw();
}

// Canvas sizing
function resizeCanvas(){
  const rect = document.getElementById('canvasWrap').getBoundingClientRect();
  canvas.width = Math.max(800, Math.floor(rect.width));
  canvas.height = Math.max(600, Math.floor(rect.height));
  draw();
}
window.addEventListener('resize', resizeCanvas);

// Helpers
function screenToWorld(sx, sy){ return { x:(sx - offsetX)/zoom, y:(sy - offsetY)/zoom }; }
function worldToScreen(wx, wy){ return { x: wx*zoom + offsetX, y: wy*zoom + offsetY }; }

function pickItemWorld(wx, wy){
  for (let i=items.length-1;i>=0;i--){
    const it=items[i];
    if (Math.hypot(wx - it.x, wy - it.y) <= 12/zoom) return it;
  }
  return null;
}
function pickItemScreen(sx, sy){ const w = screenToWorld(sx,sy); return pickItemWorld(w.x,w.y); }

function pickCircuitScreen(sx, sy){
  const w = screenToWorld(sx, sy);
  const th = 6/zoom;
  for (let ci=circuits.length-1; ci>=0; ci--){
    const pts = circuits[ci].points;
    for (let i=0;i<pts.length-1;i++){
      if (pointSegDist(w, pts[i], pts[i+1]) <= th) return {ci, seg:i};
    }
  }
  return null;
}
function pointSegDist(p, a, b){
  const A = {x:p.x-a.x, y:p.y-a.y};
  const B = {x:b.x-a.x, y:b.y-a.y};
  const t = Math.max(0, Math.min(1, (A.x*B.x + A.y*B.y) / (B.x*B.x + B.y*B.y)));
  const proj = { x: a.x + t*B.x, y: a.y + t*B.y };
  return Math.hypot(p.x - proj.x, p.y - proj.y);
}

// File handling
fileInput.addEventListener('change', async (e)=>{
  const file = e.target.files?.[0];
  if(!file) return;
  snapshot();

  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (isPdf) {
    try {
      const buf = await file.arrayBuffer();
      pdfDoc = await pdfjsLib.getDocument({data: new Uint8Array(buf)}).promise;
      totalPages = pdfDoc.numPages; currentPage = 1;
      pdfControls.style.display = 'inline-flex';
      await renderPDFPage(currentPage, true);
    } catch (err) {
      alert("Impossible de lire le PDF. Essayez d'exporter votre plan en PNG/JPG.\\nDétail: " + err.message);
      console.error(err);
    }
  } else {
    pdfDoc = null; pdfControls.style.display = 'none';
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = ()=>{
      baseImage = img;
      baseW = img.naturalWidth; baseH = img.naturalHeight;
      fitToScreen(); draw();
    };
    img.src = url;
  }
});

async function renderPDFPage(pageNum, resetView=true){
  const page = await pdfDoc.getPage(pageNum);
  const viewport = page.getViewport({ scale: 3.0 }); // qualité élevée
  baseW = viewport.width; baseH = viewport.height;
  const off = document.createElement('canvas');
  off.width = baseW; off.height = baseH;
  await page.render({canvasContext: off.getContext('2d'), viewport}).promise;
  const img = new Image();
  return new Promise((resolve)=>{
    img.onload = ()=>{
      baseImage = img;
      if (resetView) fitToScreen();
      pageInfo.textContent = `${currentPage} / ${totalPages}`;
      draw(); resolve();
    };
    img.src = off.toDataURL('image/png');
  });
}
prevPageBtn?.addEventListener('click', async ()=>{
  if(!pdfDoc || currentPage<=1) return;
  snapshot(); currentPage--; await renderPDFPage(currentPage, false);
});
nextPageBtn?.addEventListener('click', async ()=>{
  if(!pdfDoc || currentPage>=totalPages) return;
  snapshot(); currentPage++; await renderPDFPage(currentPage, false);
});

function fitToScreen(){
  const rect = document.getElementById('canvasWrap').getBoundingClientRect();
  canvas.width = Math.max(800, Math.floor(rect.width));
  canvas.height = Math.max(600, Math.floor(rect.height));
  const z = Math.min(canvas.width / baseW, canvas.height / baseH) * 0.98;
  zoom = z;
  offsetX = (canvas.width - baseW * zoom) / 2;
  offsetY = (canvas.height - baseH * zoom) / 2;
}

// Interactions
canvas.addEventListener('contextmenu', e=>e.preventDefault());
let isMasking = false;

canvas.addEventListener('mousedown', (e)=>{
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
  isMouseDown = true;

  if (e.button === 2 || modeSelect.value === 'pan') {
    isPanning = true;
    panStart = {x:sx - offsetX, y:sy - offsetY};
    canvas.style.cursor = 'grab';
    return;
  }

  const mode = modeSelect.value;
  if (mode === 'add') {
    snapshot();
    const w = screenToWorld(sx, sy);
    const t = elementType.value;
    const hDefault = SYMBOLS[t]?.defaultHeight;
    const h = t==='lampe' ? null : Number(heightInput.value || hDefault || 30);
    items.push({ id: uid(), x: w.x, y: w.y, type: t, status: 'new', heightCm: h });
    draw();
  } else if (mode === 'remove') {
    const hit = pickItemScreen(sx, sy);
    if (hit) { snapshot(); hit.status = hit.status === 'remove' ? undefined : 'remove'; selected = {kind:'item', id:hit.id}; draw(); }
  } else if (mode === 'move') {
    const hit = pickItemScreen(sx, sy);
    if (hit) {
      snapshot();
      selected = {kind:'item', id: hit.id};
      draggingItemId = hit.id;
      const scr = worldToScreen(hit.x, hit.y);
      dragDelta = {x: sx - scr.x, y: sy - scr.y};
    }
  } else if (mode === 'circuit') {
    const w = screenToWorld(sx, sy);
    if (!currentCircuit) { snapshot(); currentCircuit = { color: circuitColorInput.value, points: [w] }; }
    else { currentCircuit.points.push(w); draw(); }
  } else if (mode === 'select') {
    const hitItem = pickItemScreen(sx, sy);
    if (hitItem) { selected = {kind:'item', id: hitItem.id}; draw(); return; }
    const hitSeg = pickCircuitScreen(sx, sy);
    if (hitSeg) { selected = {kind:'circuit', id: hitSeg.ci}; draw(); return; }
    selected = {kind:null, id:null}; draw();
  } else if (mode === 'mask') {
    snapshot();
    isMasking = true;
    const w = screenToWorld(sx, sy);
    masks.push({ x: w.x, y: w.y, size: Number(maskSizeInput.value) });
    draw();
  }
});

canvas.addEventListener('mousemove', (e)=>{
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left, sy = e.clientY - rect.top;

  if (isPanning && isMouseDown) {
    offsetX = sx - panStart.x;
    offsetY = sy - panStart.y;
    draw(); return;
  }
  if (draggingItemId && isMouseDown) {
    const w = screenToWorld(sx - dragDelta.x, sy - dragDelta.y);
    const it = items.find(i=>i.id===draggingItemId);
    if (it) { it.x = w.x; it.y = w.y; draw(); }
    return;
  }
  if (isMasking && isMouseDown) {
    const w = screenToWorld(sx, sy);
    masks.push({ x: w.x, y: w.y, size: Number(maskSizeInput.value) });
    draw(); return;
  }
  if (currentCircuit) {
    draw();
    const last = currentCircuit.points[currentCircuit.points.length-1];
    const a = worldToScreen(last.x, last.y);
    ctx.strokeStyle = currentCircuit.color; ctx.lineWidth = 2; ctx.setLineDash([6,4]);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(sx, sy); ctx.stroke();
    ctx.setLineDash([]);
  }
});

['mouseup','mouseleave'].forEach(ev=>canvas.addEventListener(ev, ()=>{
  isMouseDown = false; isPanning = false; isMasking = false; draggingItemId = null; canvas.style.cursor = 'crosshair';
}));

canvas.addEventListener('dblclick', ()=>{
  if (currentCircuit && currentCircuit.points.length>1) { circuits.push(currentCircuit); currentCircuit=null; draw(); }
});

canvas.addEventListener('wheel', (e)=>{
  e.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
  const before = screenToWorld(sx, sy);
  const factor = e.deltaY>0 ? 0.9 : 1.1;
  const next = Math.max(0.1, Math.min(8, zoom*factor));
  zoom = next;
  const scr = { x: before.x*zoom, y: before.y*zoom };
  offsetX = sx - scr.x; offsetY = sy - scr.y;
  draw();
}, {passive:false});

window.addEventListener('keydown', (e)=>{
  if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='z'){ e.preventDefault(); undo(); }
  if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='y'){ e.preventDefault(); redo(); }
  if (e.key==='Enter' && currentCircuit && currentCircuit.points.length>1){ circuits.push(currentCircuit); currentCircuit=null; draw(); }
  if (e.key==='Delete' && selected.kind){
    snapshot();
    if (selected.kind==='item') items = items.filter(i=>i.id!==selected.id);
    else if (selected.kind==='circuit') circuits = circuits.filter((_,i)=>i!==selected.id);
    selected = {kind:null, id:null};
    draw();
  }
});

undoBtn.addEventListener('click', undo);
redoBtn.addEventListener('click', redo);

// Draw
function draw(){
  // resize to container
  const rect = document.getElementById('canvasWrap').getBoundingClientRect();
  if (canvas.width !== Math.floor(rect.width) || canvas.height !== Math.floor(rect.height)) {
    canvas.width = Math.floor(rect.width);
    canvas.height = Math.floor(rect.height);
  }

  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.save(); ctx.translate(offsetX, offsetY); ctx.scale(zoom, zoom);

  // Plan
  if (baseImage) ctx.drawImage(baseImage, 0,0, baseW, baseH);
  else { ctx.fillStyle='#fff'; ctx.fillRect(0,0,baseW,baseH); drawGrid(40); }

  // Masques (pour "effacer" le plan d'origine)
  for (const m of masks){
    ctx.fillStyle = '#fff';
    const s = (m.size||60);
    ctx.fillRect(m.x - s/2, m.y - s/2, s, s);
  }

  // Circuits
  for (let ci=0; ci<circuits.length; ci++){
    const c = circuits[ci];
    ctx.strokeStyle = c.color || '#0a7cff'; ctx.lineWidth = 2;
    const pts = c.points; if (!pts?.length) continue;
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    for(let i=1;i<pts.length;i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
    if (selected.kind==='circuit' && selected.id===ci){
      // halo
      ctx.strokeStyle = '#f59e0b'; ctx.setLineDash([4,4]);
      ctx.stroke(); ctx.setLineDash([]);
    }
  }

  // Éléments
  for (const it of items){
    const spec = SYMBOLS[it.type] || {glyph:'?'};
    const color = it.status==='remove' ? '#ef4444' : '#22c55e';
    // cercle
    ctx.fillStyle=color; ctx.beginPath(); ctx.arc(it.x,it.y,10,0,Math.PI*2); ctx.fill();
    // pictogramme
    ctx.fillStyle='#0f172a'; ctx.font = '12px system-ui, Arial';
    ctx.fillText(spec.glyph, it.x-4, it.y+4);
    // label (pas de hauteur pour lampe)
    let label = readableType(it.type);
    if (it.type!=='lampe' && it.heightCm!=null) label += ` • ${it.heightCm}cm`;
    ctx.fillText(label, it.x + 14, it.y + 4);

    if (selected.kind==='item' && selected.id===it.id){
      ctx.strokeStyle='#0ea5e9'; ctx.strokeRect(it.x-14,it.y-14,28,28);
    }
  }

  ctx.restore();
  if (pdfDoc) pageInfo.textContent = `${currentPage} / ${totalPages}`;
}
function drawGrid(step=40){
  ctx.strokeStyle='#e2e8f0'; ctx.lineWidth=1;
  for(let x=0; x<baseW; x+=step){ ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,baseH); ctx.stroke(); }
  for(let y=0; y<baseH; y+=step){ ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(baseW,y); ctx.stroke(); }
}

// Export PNG haute définition (rendu 1:1 sur baseW x baseH)
downloadBtn.addEventListener('click', ()=>{
  if (!baseW || !baseH) { alert("Importe d'abord un plan."); return; }
  const out = document.createElement('canvas');
  out.width = baseW; out.height = baseH;
  const ox = out.getContext('2d');

  // Plan
  if (baseImage) ox.drawImage(baseImage, 0,0, baseW, baseH);
  else { ox.fillStyle='#fff'; ox.fillRect(0,0,baseW,baseH); }

  // Masques
  for (const m of masks){
    ox.fillStyle = '#fff';
    const s = (m.size||60);
    ox.fillRect(m.x - s/2, m.y - s/2, s, s);
  }

  // Circuits (coords monde, pas de zoom/offset)
  for (const c of circuits){
    ox.strokeStyle = c.color || '#0a7cff'; ox.lineWidth = 2;
    const pts = c.points; if (!pts?.length) continue;
    ox.beginPath(); ox.moveTo(pts[0].x, pts[0].y);
    for(let i=1;i<pts.length;i++) ox.lineTo(pts[i].x, pts[i].y);
    ox.stroke();
  }

  // Éléments
  ox.font = '14px system-ui, Arial';
  for (const it of items){
    const spec = SYMBOLS[it.type] || {glyph:'?'};
    const color = it.status==='remove' ? '#ef4444' : '#22c55e';
    ox.fillStyle=color; ox.beginPath(); ox.arc(it.x,it.y,10,0,Math.PI*2); ox.fill();
    ox.fillStyle='#0f172a';
    ox.fillText(spec.glyph, it.x-4, it.y+4);
    let label = readableType(it.type);
    if (it.type!=='lampe' && it.heightCm!=null) label += ` • ${it.heightCm}cm`;
    ox.fillText(label, it.x + 14, it.y + 4);
  }

  // Cartouche
  ox.fillStyle='rgba(0,0,0,.75)';
  const boxW = 420, boxH = 70;
  ox.fillRect(baseW - boxW - 20, baseH - boxH - 20, boxW, boxH);
  ox.fillStyle='#fff'; ox.font = '18px system-ui, Arial';
  ox.fillText(`Résidence : ${nomResidence.value||'-'}`, baseW - boxW, baseH - boxH);
  ox.fillText(`Logement : ${numeroLogement.value||'-'}`, baseW - boxW, baseH - boxH + 28);

  const a = document.createElement('a');
  a.download = `plan_${(numeroLogement.value||'N_A')}_${(nomResidence.value||'Residence')}_HD.png`;
  a.href = out.toDataURL('image/png'); a.click();
});

// Utils
function readableType(t){
  return {
    'prise_standard':'Prise 16A',
    'prise_rj45':'Prise RJ45',
    'prise_tv':'Prise TV',
    'prise_frigo':'Prise Frigo',
    'prise_mal':'Prise MAL',
    'prise_lave_vaisselle':'Prise LV',
    'prise_four':'Prise Four',
    'prise_plaque_32a':'Prise 32A',
    'interrupteur':'Interrupteur',
    'lampe':'Point lumineux',
  }[t] || t;
}
function uid(){ return (crypto.randomUUID ? crypto.randomUUID() : ('id-'+Math.random().toString(36).slice(2))); }

// Start
resizeCanvas();
draw();
