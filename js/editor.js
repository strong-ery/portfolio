let manifest=[], activeIdx=null, dragSrc=null;
let markup=null;
import('./markup.js').then(m=>{markup=m;if(activeIdx!==null){renderPreview();updateArticle()}});
import('./audio-player.js').then(m=>m.initAudioPlayers());
let _fileHandle=null, _saveTimer=null, _saving=false;

function esc(s){return String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;')}

async function openFile(){
  try{
    const [handle]=await window.showOpenFilePicker({
      types:[{description:'JSON',accept:{'application/json':['.json']}}],
      multiple:false
    });
    _fileHandle=handle;
    const file=await handle.getFile();
    const text=await file.text();
    manifest=JSON.parse(text);
    if(!Array.isArray(manifest))throw new Error('Must be an array');
    _lastSaved=snapshot();
    setFileStatus(handle.name,'saved');
    startEditor();
  }catch(e){
    if(e.name==='AbortError')return;
    document.getElementById('import-error').textContent='Error: '+e.message;
  }
}

// What was last written to the file. The dot in the top bar is filled only when the manifest matches it.
let _lastSaved = null;
const snapshot = () => JSON.stringify(manifest, null, 2);

function scheduleAutoSave() {
  if (!manifest.length && _lastSaved === null) return;
  if (snapshot() === _lastSaved) { setFileStatus(null, 'saved'); return; }
  setFileStatus(null, 'unsaved');
  clearTimeout(_saveTimer);
  _saveTimer = setTimeout(performAutosave, 2000);
}

// Two seconds after you stop typing: a copy in the browser, and the file itself if one is open.
async function performAutosave() {
  if (_saving) { _saveTimer = setTimeout(performAutosave, 500); return; }
  try { localStorage.setItem('manifest_backup', snapshot()); } catch (e) { console.error('Backup failed:', e); }
  if (_fileHandle) await writeFile(true);
}

async function writeFile(quiet) {
  _saving = true;
  const text = snapshot();
  try {
    const writable = await _fileHandle.createWritable();
    await writable.write(text);
    await writable.close();
    _lastSaved = text;
    setFileStatus(_fileHandle.name, snapshot() === text ? 'saved' : 'unsaved');
    if (!quiet) showToast('Saved to file');
  } catch (e) {
    console.error('Save failed:', e);
    setFileStatus(null, 'error');
    showToast('Could not save: ' + e.message);
  } finally {
    _saving = false;
  }
}

// Save button / Ctrl+S. With no file open (Start Fresh) this asks where to put one.
async function saveFile() {
  if (_saving || !manifest) return;
  clearTimeout(_saveTimer);
  if (!_fileHandle) {
    try {
      _fileHandle = await window.showSaveFilePicker({
        suggestedName: 'manifest.json',
        types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }],
      });
    } catch (e) {
      if (e.name !== 'AbortError') showToast('Could not save: ' + e.message);
      return;
    }
  }
  await writeFile(false);
}

window.addEventListener('beforeunload', e => {
  if (manifest.length && snapshot() !== _lastSaved) { e.preventDefault(); e.returnValue = ''; }
});

// Copy JSON button: uses live in-memory manifest if available, else falls back to localStorage autosave
function copyAutosaveJSON(){
  let json;
  if(manifest && manifest.length > 0){
    json = JSON.stringify(manifest, null, 2);
  } else {
    const backup = localStorage.getItem('manifest_backup');
    if(!backup){ showToast('No data to copy'); return; }
    json = backup;
  }
  navigator.clipboard.writeText(json).then(()=>{
    showToast('JSON copied!');
  }).catch(()=>{
    showToast('Copy failed');
  });
}

function showToast(msg){
  const t=document.getElementById('toast');
  t.textContent=msg;
  t.classList.add('show');
  setTimeout(()=>t.classList.remove('show'),1800);
}

function setFileStatus(name,state){
  const el=document.getElementById('file-status');
  const filename=name||(el.dataset.name||'');
  el.dataset.name=filename||'';
  const dot=state==='saved'?'●':state==='unsaved'?'○':'✕';
  const col=state==='saved'?'var(--dim)':state==='unsaved'?'var(--accent)':'#b44';
  el.innerHTML=`<span style="color:${col};margin-right:4px">${dot}</span>${esc(filename)}`;
}

function showImport(){
  document.getElementById('import-panel').style.display='flex';
  document.getElementById('sidebar').style.display='none';
  document.getElementById('editor-area').style.display='none';
}

function loadEmpty(){manifest=[];_fileHandle=null;_lastSaved=null;setFileStatus('not saved to a file yet','unsaved');startEditor()}

function startEditor(){
  document.getElementById('import-panel').style.display='none';
  document.getElementById('sidebar').style.display='flex';
  document.getElementById('editor-area').style.display='flex';
  renderSidebar();
  if(manifest.length>0)selectEntry(0);
}

function renderSidebar(){
  const list=document.getElementById('entry-list');
  list.innerHTML='';
  manifest.forEach((p,i)=>{
    const el=document.createElement('div');
    el.className='entry-item'+(i===activeIdx?' active':'')+(!articleStarted(p)?' wip':'');
    el.onclick=()=>selectEntry(i);
    const thumb=p.thumb
      ?`<img class="entry-thumb-s" src="${esc(p.thumb)}" onerror="this.style.display='none'">`
      :`<div class="entry-ph">${esc((p.title||'?').slice(0,3))}</div>`;
    el.innerHTML=`${thumb}<div class="entry-info"><div class="entry-name">${esc(p.title||'(untitled)')}</div><div class="entry-year">${esc(p.year||'')}</div></div>${!articleStarted(p)?'<div class="wip-dot"></div>':''}`;
    list.appendChild(el);
  });
  document.getElementById('entry-count').textContent=manifest.length+' entries';
}

function selectEntry(i){activeIdx=i;renderSidebar();renderForm();renderPreview()}

function addEntry(){
  manifest.push({id:'new-entry',title:'New Entry',date:'',year:'',category:'',tags:[],thumb:'',body:'',links:[]});
  selectEntry(manifest.length-1);
}

function deleteEntry(){
  if(activeIdx===null||!confirm('Delete "'+manifest[activeIdx].title+'"?'))return;
  manifest.splice(activeIdx,1);
  activeIdx=Math.min(activeIdx,manifest.length-1);
  if(manifest.length===0){activeIdx=null;document.getElementById('editor-form').innerHTML='';document.getElementById('preview-col').innerHTML=''}
  renderSidebar();
  if(activeIdx!==null){renderForm();renderPreview()}
}

function renderForm(){
  if(activeIdx===null)return;
  const p=manifest[activeIdx];
  document.getElementById('editor-form').innerHTML=`
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:1rem">
      <span style="font-family:var(--font-display);font-size:0.95rem">${esc(p.title||'(untitled)')}</span>
      <button class="btn danger" style="font-size:10px;padding:3px 8px" onclick="deleteEntry()">Delete</button>
    </div>
    <div class="sec">Identity</div>
    <div class="field"><label class="field-label">ID</label><input id="f-id" value="${esc(p.id||'')}"></div>
    <div class="field"><label class="field-label">Title</label><input id="f-title" value="${esc(p.title||'')}"></div>
    <div class="field-row">
      <div class="field"><label class="field-label">Date</label><input id="f-date" value="${esc(p.date||'')}" placeholder="2025-04-06"></div>
      <div class="field"><label class="field-label">Year (display)</label><input id="f-year" value="${esc(p.year||'')}"></div>
    </div>
    <div class="field"><label class="field-label">Category</label><input id="f-category" value="${esc(p.category||'')}"></div>
    <div class="field"><label class="field-label">Margin note (handwritten on the home page, optional)</label><input id="f-note" value="${esc(p.note||'')}" placeholder="e.g. scope creep sucks lol"></div>
    <div class="sec">Thumbnail</div>
    <div class="field"><label class="field-label">Path</label><input id="f-thumb" value="${esc(p.thumb||'')}" placeholder="resources/project/thumb.jpg"></div>
    <button class="btn" style="font-size:10px;margin-bottom:1rem" onclick="pickThumb()">Browse…</button>
    <div class="sec">Tags</div>
    <div class="tags-wrap" id="tags-wrap"></div>
    <div class="tag-add"><input id="tag-input" placeholder="add tag…" onkeydown="if(event.key==='Enter'){addTag();event.preventDefault()}"><button class="btn" onclick="addTag()">+</button></div>
    <div class="sec">Article</div>
    <button class="btn primary" onclick="openArticle()">Write article…</button>
    <div class="article-meta" id="article-meta">${wordCount(plain(p.body))} words</div>
    ${p.gallery?`<div class="sec">Gallery media</div>
    <div class="media-list" id="media-list"></div>
    <div class="media-add-row">
      <button class="btn" onclick="addMedia('image')">+ Image</button>
      <button class="btn" onclick="addMedia('group')">+ Group</button>
      <button class="btn" onclick="addMedia('audio')">+ Audio</button>
      <button class="btn" onclick="addMedia('youtube')">+ YouTube</button>
      <button class="btn" onclick="addMedia('vimeo')">+ Vimeo</button>
      <button class="btn" onclick="addMedia('break')">+ Break</button>
      <button class="btn" onclick="pickMediaBatch()">Browse files…</button>
    </div>`:''}
    <div class="sec">Links</div>
    <div class="links-list" id="links-list"></div>
    <button class="btn" style="font-size:10px;margin-top:5px" onclick="addLink()">+ Add link</button>
  `;
  renderTags();renderMediaList();renderLinks();bindFields();
}

function bindFields(){
  ['id','title','date','year','category','note','thumb'].forEach(k=>{
    const el=document.getElementById('f-'+k);if(!el)return;
    el.addEventListener('input',()=>{
      manifest[activeIdx][k]=el.value;
      if(['title','thumb','desc'].includes(k))renderSidebar();
      renderPreview();
    });
  });
}

function renderTags(){
  const p=manifest[activeIdx],w=document.getElementById('tags-wrap');if(!w)return;
  w.innerHTML=(p.tags||[]).map((t,i)=>`<div class="tag-chip">${esc(t)}<button onclick="removeTag(${i})">×</button></div>`).join('');
}
function addTag(){const inp=document.getElementById('tag-input');const v=inp.value.trim().toLowerCase();if(!v)return;(manifest[activeIdx].tags=manifest[activeIdx].tags||[]).push(v);inp.value='';renderTags();renderPreview()}
function removeTag(i){manifest[activeIdx].tags.splice(i,1);renderTags();renderPreview()}

function renderMediaList(){
  const p=manifest[activeIdx],el=document.getElementById('media-list');if(!el)return;
  el.innerHTML='';
  (p.media||[]).forEach((m,i)=>{
    const item=document.createElement('div');
    item.className='media-item';item.draggable=true;item.dataset.idx=i;
    let body=`<div class="media-type-label">${m.type}</div>`;
    if(m.type==='image'||m.type==='audio'){
      body+=`<div style="display:flex;gap:4px;margin-bottom:3px"><input value="${esc(m.src||'')}" placeholder="path/to/file" oninput="manifest[activeIdx].media[${i}].src=this.value;renderPreview()"><button class="btn" style="font-size:9px;padding:1px 6px" onclick="pickMediaFor(${i})">…</button></div>`;
      body+=`<input value="${esc(m.caption||'')}" placeholder="caption" oninput="manifest[activeIdx].media[${i}].caption=this.value;renderPreview()">`;
    }else if(m.type==='youtube'||m.type==='vimeo'){
      body+=`<input value="${esc(m.id||'')}" placeholder="${m.type==='youtube'?'YouTube video ID':'Vimeo video ID'}" oninput="manifest[activeIdx].media[${i}].id=this.value;renderPreview()" style="margin-bottom:3px">`;
      body+=`<input value="${esc(m.caption||'')}" placeholder="caption" oninput="manifest[activeIdx].media[${i}].caption=this.value;renderPreview()">`;
    }else if(m.type==='group'){
      body+=`<input value="${esc(m.label||'')}" placeholder="group label" oninput="manifest[activeIdx].media[${i}].label=this.value" style="margin-bottom:5px">`;
      (m.images||[]).forEach((im,j)=>{
        body+=`<div style="border-left:2px solid var(--line);padding-left:6px;margin-bottom:4px"><div style="display:flex;gap:4px;margin-bottom:3px"><input value="${esc(im.src||'')}" placeholder="path/to/image" oninput="manifest[activeIdx].media[${i}].images[${j}].src=this.value;renderPreview()"><button class="btn" style="font-size:9px;padding:1px 6px" onclick="pickGroupImage(${i},${j})">…</button><button class="media-del" onclick="manifest[activeIdx].media[${i}].images.splice(${j},1);renderMediaList();renderPreview()">×</button></div><input value="${esc(im.caption||'')}" placeholder="caption" oninput="manifest[activeIdx].media[${i}].images[${j}].caption=this.value;renderPreview()"></div>`;
      });
      body+=`<div style="display:flex;gap:5px"><button class="btn" style="font-size:9px;padding:2px 7px" onclick="addGroupImage(${i})">+ image</button><button class="btn" style="font-size:9px;padding:2px 7px" onclick="pickGroupImages(${i})">Browse files…</button></div>`;
    }else{body+=`<span style="font-size:10px;color:var(--dim)">starts a new row</span>`}
    item.innerHTML=`<span class="drag-handle">⠿</span><div class="media-body">${body}</div><button class="media-del" onclick="manifest[activeIdx].media.splice(${i},1);renderMediaList();renderPreview()">×</button>`;
    item.addEventListener('dragstart',e=>{dragSrc=i;item.classList.add('dragging');e.dataTransfer.effectAllowed='move'});
    item.addEventListener('dragend',()=>item.classList.remove('dragging'));
    item.addEventListener('dragover',e=>e.preventDefault());
    item.addEventListener('drop',e=>{
      e.preventDefault();if(dragSrc===null||dragSrc===i)return;
      const arr=manifest[activeIdx].media;const[mv]=arr.splice(dragSrc,1);arr.splice(i,0,mv);dragSrc=null;renderMediaList();renderPreview();
    });
    el.appendChild(item);
  });
}
function addGroupImage(i){manifest[activeIdx].media[i].images.push({src:'',caption:''});renderMediaList();renderPreview()}
function pickGroupImages(i){
  const fp=document.getElementById('fp-media');
  fp.onchange=async e=>{
    const g=manifest[activeIdx].media[i];
    const files=Array.from(e.target.files).filter(f=>f.type.startsWith('image'));fp.value='';
    for(const f of files){const src=await importFile(f);if(src)g.images.push({src,caption:''})}
    renderMediaList();renderPreview();
  };fp.click();
}
function pickGroupImage(i,j){
  const fp=document.getElementById('fp-media-single');
  fp.onchange=async e=>{
    const f=e.target.files[0];fp.value='';if(!f)return;
    const src=await importFile(f);if(!src)return;
    manifest[activeIdx].media[i].images[j].src=src;
    renderMediaList();renderPreview();
  };fp.click();
}
function addMedia(type){
  const defaults={group:{type:'group',label:'',images:[]},image:{type:'image',src:'',caption:''},audio:{type:'audio',src:'',caption:''},youtube:{type:'youtube',id:'',caption:''},vimeo:{type:'vimeo',id:'',caption:''},break:{type:'break'}};
  (manifest[activeIdx].media=manifest[activeIdx].media||[]).push(defaults[type]||{type,src:'',caption:''});
  renderMediaList();renderPreview();
}

function renderLinks(){
  const p=manifest[activeIdx],el=document.getElementById('links-list');if(!el)return;
  el.innerHTML=(p.links||[]).map((l,i)=>`<div class="link-row"><input value="${esc(l.label||'')}" placeholder="label" style="width:70px;flex:none" oninput="manifest[activeIdx].links[${i}].label=this.value;renderPreview()"><input value="${esc(l.href||'')}" placeholder="https://…" oninput="manifest[activeIdx].links[${i}].href=this.value"><label><input type="checkbox" ${l.primary?'checked':''} onchange="manifest[activeIdx].links[${i}].primary=this.checked;renderPreview()"> primary</label><button onclick="manifest[activeIdx].links.splice(${i},1);renderLinks();renderPreview()">×</button></div>`).join('');
}
function addLink(){(manifest[activeIdx].links=manifest[activeIdx].links||[]).push({label:'',href:'',primary:false});renderLinks()}

function plain(t){return markup?markup.plainText(t):(t||'')}
function articleStarted(p){return plain(p.body).trim().length>0||/^(!\[|::)/m.test(p.body||'')}
function bodyHtml(t,marked){return markup?markup.renderBody(t,{marked}):''}

function renderPreview(){
  scheduleAutoSave();
  if(activeIdx===null)return;
  const p=manifest[activeIdx];
  const isWip=!articleStarted(p);
  const ratioClass='r43';

  let thumbHtml='';
  if(p.thumb){
    thumbHtml=`<img class="p-card-thumb-preview ${ratioClass}" src="${esc(p.thumb)}" onerror="this.style.display='none';this.nextSibling.style.display='flex'"><div class="p-card-ph ${ratioClass}" style="display:none">${esc((p.title||'').slice(0,4))}</div>`;
  }else{
    thumbHtml=`<div class="p-card-ph ${ratioClass}">${esc((p.title||'').slice(0,4))}</div>`;
  }
  const tags=(p.tags||[]).map(t=>`<span class="p-card-tag-p">${esc(t)}</span>`).join('');
  const html=bodyHtml(p.body);

  document.getElementById('preview-col').innerHTML=`
    <div class="preview-section-label">Card</div>
    <div class="p-card-preview${isWip?' wip':''}">
      ${thumbHtml}
      <div class="p-card-body-p">
        <div class="p-card-title-p">${esc(p.title||'(untitled)')}</div>
        <div class="p-card-meta-p">
          <span class="p-card-year-p">${esc(p.year||'')}</span>
          ${tags}
        </div>
      </div>
    </div>
    <div class="preview-section-label" style="margin-top:1.25rem">Article</div>
    <div class="drawer-preview-wrap" id="drawer-preview-wrap">
      <div class="drawer-preview-scale" id="drawer-preview-scale">
        <div class="article-flow">${html||'<p class="article-empty">Nothing to see here yet! :P</p>'}</div>
      </div>
    </div>`;
  requestAnimationFrame(scaleDrawerPreview);
}

function scaleDrawerPreview(){
  const wrap=document.getElementById('drawer-preview-wrap');
  const inner=document.getElementById('drawer-preview-scale');
  if(!wrap||!inner)return;
  const REAL_WIDTH=860;
  const available=wrap.clientWidth;
  if(!available)return;
  inner.style.zoom=available/REAL_WIDTH;
  inner.style.width=REAL_WIDTH+'px';
}

function wordCount(text){
  const t=(text||'').trim();
  return t?t.split(/\s+/).length:0;
}

function openArticle(){
  if(activeIdx===null)return;
  const p=manifest[activeIdx];
  const input=document.getElementById('article-input');
  document.getElementById('article-title').textContent=p.title||'(untitled)';
  input.value=p.body||'';
  document.getElementById('article-view').hidden=false;
  scaleArticle();
  updateArticle();
  input.focus();
}

function closeArticle(){
  document.getElementById('article-view').hidden=true;
  renderSidebar();
  renderForm();
  renderPreview();
}

function updateArticle(){
  const input=document.getElementById('article-input');
  if(activeIdx!==null)manifest[activeIdx].body=input.value;
  const html=bodyHtml(input.value,true);
  const root=document.getElementById('article-preview');
  root.innerHTML=html||'<p class="article-empty">Nothing yet.</p>';
  root.querySelectorAll('figure[data-l]').forEach(fig=>{
    fig.draggable=true;
    const img=fig.querySelector('img');if(img)img.draggable=false;
    const bar=document.createElement('span');bar.className='fig-tools';
    bar.innerHTML=[['left','◧ left'],['right','right ◨'],['wide','wide'],['full','full'],['small','small'],['','inline']]
      .map(([f,l])=>`<button type="button" data-flag="${f}" class="${fig.classList.contains('fig-'+f)||(!f&&!/fig-(left|right|wide|full|small)/.test(fig.className))?'on':''}">${l}</button>`).join('');
    fig.appendChild(bar);
  });
  document.getElementById('article-count').textContent=wordCount(plain(input.value))+' words';
  scheduleAutoSave();
}

// ---- writing toolbar ----
function ta(){return document.getElementById('article-input')}
function edit(fn){
  const t=ta();const s=t.selectionStart,e=t.selectionEnd;
  const r=fn(t.value,s,e);
  t.value=r.text;t.setSelectionRange(r.start,r.end);t.focus();updateArticle();
}
function wrapSel(before,after,ph){
  edit((v,s,e)=>{
    const mid=v.slice(s,e)||ph||'';
    return{text:v.slice(0,s)+before+mid+after+v.slice(e),start:s+before.length,end:s+before.length+mid.length};
  });
}
function linePrefix(prefix){
  edit((v,s,e)=>{
    const ls=v.lastIndexOf('\n',s-1)+1;
    const rest=v.slice(ls);
    const had=['## ','# ','- ','> '].find(x=>rest.startsWith(x));
    const cut=had?had.length:0;
    const add=had===prefix?'':prefix;
    return{text:v.slice(0,ls)+add+v.slice(ls+cut),start:s+add.length-cut,end:e+add.length-cut};
  });
}
function insertBlock(text){
  edit((v,s,e)=>{
    const before=v.slice(0,e),after=v.slice(e);
    const lead=before===''?'':before.endsWith('\n\n')?'':before.endsWith('\n')?'\n':'\n\n';
    const trail=after.startsWith('\n\n')?'':after.startsWith('\n')?'\n':'\n\n';
    const out=before+lead+text+trail+after;
    const pos=(before+lead+text).length;
    return{text:out,start:pos,end:pos};
  });
}
function insertHeading(){linePrefix('# ')}
function applyColour(sel){
  const v=sel.value;sel.value='';
  if(!v)return;
  wrapSel('{'+v+'|','}','text');
}
function addLinkSyntax(){
  const url=prompt('Link to (URL):','https://');
  if(!url)return;
  wrapSel('[','](' +url+ ')','link text');
}
function setImageFlag(flag){
  edit((v,s,e)=>{
    const ls=v.lastIndexOf('\n',s-1)+1;let le=v.indexOf('\n',s);if(le<0)le=v.length;
    const line=v.slice(ls,le);
    const m=line.match(/^(!\[.*?\]\(.+?\))(\{\w+\})?\s*$/);
    if(!m){showToast('Put the cursor on an image line');return{text:v,start:s,end:e}}
    const nl=m[1]+(flag?'{'+flag+'}':'');
    return{text:v.slice(0,ls)+nl+v.slice(le),start:ls+nl.length,end:ls+nl.length};
  });
}
// The browser only tells us a file's name, not where it lives, so work out the folder from what the entry already uses
// (thumbnail, gallery pictures, pictures in the text), and otherwise guess resources/<id>/.
// ---- placing pictures from the preview ----
// Every picture in the preview knows which line of the text it came from (data-l), so it can be
// moved by dragging it, or have its placement changed from the little bar that shows on hover.
let _undo=[],_dragLine=null,_drop=null;

function pushUndo(){_undo.push(ta().value);if(_undo.length>40)_undo.shift()}
function undoLayout(){
  if(!_undo.length){showToast('Nothing to undo');return}
  ta().value=_undo.pop();updateArticle();showToast('Undone');
}

const FLAG_END=/\{(?:left|right|wide|full|small)\}\s*$/;
const withFlag=(line,flag)=>line.replace(FLAG_END,'')+(flag?'{'+flag+'}':'');

function setFlagAt(n,flag){
  const lines=ta().value.replace(/\r/g,'').split('\n');
  if(!/^!\[.*?\]\(.+?\)/.test(lines[n]||''))return;
  pushUndo();
  lines[n]=withFlag(lines[n].trimEnd(),flag);
  ta().value=lines.join('\n');updateArticle();
}

// Which block is the pointer over, and where would a dropped picture land?
function findDrop(e){
  const root=document.getElementById('article-preview');
  let el=e.target.closest&&e.target.closest('[data-l]');
  if(el&&!root.contains(el))el=null;
  if(!el){
    let best=null,bd=Infinity;
    for(const c of root.children){
      if(!c.dataset.l)continue;
      const r=c.getBoundingClientRect();
      const d=e.clientY<r.top?r.top-e.clientY:e.clientY>r.bottom?e.clientY-r.bottom:0;
      if(d<bd){bd=d;best=c}
    }
    el=best;
  }
  if(!el)return null;
  const l=+el.dataset.l,end=+el.dataset.e;
  if(_dragLine>=l&&_dragLine<=end)return null;
  const r=el.getBoundingClientRect();
  const xr=(e.clientX-r.left)/Math.max(r.width,1),yr=(e.clientY-r.top)/Math.max(r.height,1);
  let mode;
  if(el.tagName==='FIGURE')mode=xr<0.5?'join-before':'join-after';
  else if(/^(P|UL|BLOCKQUOTE)$/.test(el.tagName)&&xr<0.28)mode='left';
  else if(/^(P|UL|BLOCKQUOTE)$/.test(el.tagName)&&xr>0.72)mode='right';
  else mode=yr<0.5?'before':'after';
  return{el,mode,l,end};
}

function clearDrop(){
  document.querySelectorAll('#article-preview [class*="drop-"]').forEach(x=>x.className=x.className.replace(/\bdrop-[\w-]+/g,'').trim());
  _drop=null;
}

function movePicture(from,t){
  const lines=ta().value.replace(/\r/g,'').split('\n');
  if(!/^!\[.*?\]\(.+?\)/.test(lines[from]||''))return;
  pushUndo();
  let line=lines[from].trimEnd();
  lines.splice(from,1);
  // taking the picture out can leave two blank lines side by side; fold them
  let cut=0;
  if(from>0&&from<lines.length&&lines[from-1].trim()===''&&lines[from].trim()===''){lines.splice(from,1);cut=1}
  const adj=n=>n<from?n:n-1-(cut&&n>from+1?1:0);
  let at,join=false;
  switch(t.mode){
    case'before':at=adj(t.l);break;
    case'after':at=adj(t.end)+1;break;
    case'left':case'right':at=adj(t.l);line=withFlag(line,t.mode);break;
    case'join-before':at=adj(t.l);join=true;break;
    case'join-after':at=adj(t.end)+1;join=true;break;
  }
  if(join)line=withFlag(line,'');   // a row is evenly split; a float flag would fight it
  if(!join&&at>0&&lines[at-1].trim()!==''){lines.splice(at,0,'');at++}
  lines.splice(at,0,line);
  if(join){const n=t.mode==='join-before'?at+1:at-1;if(lines[n])lines[n]=withFlag(lines[n].trimEnd(),'')}
  if(!join&&lines[at+1]!==undefined&&lines[at+1].trim()!=='')lines.splice(at+1,0,'');
  ta().value=lines.join('\n');updateArticle();
  if(t.mode==='left'||t.mode==='right'){
    const p=markup&&markup.parseBody(ta().value);
    const next=p&&p.find(b=>b.type==='p'&&b.at>at);
    if(next&&next.lines.join(' ').length<380)showToast('That paragraph is short, so the picture sits inline. Wrap needs a longer paragraph.');
  }
}

function scaleArticle(){
  const pane=document.querySelector('.article-preview'),box=document.getElementById('article-scale');
  if(!pane||!box)return;
  const W=860,k=Math.min(1,pane.clientWidth/W);
  box.style.width=W+'px';box.style.zoom=k;
}

(function wirePreview(){
  const root=document.getElementById('article-preview');
  root.addEventListener('click',e=>{
    const b=e.target.closest('.fig-tools button');if(!b)return;
    e.preventDefault();
    setFlagAt(+b.closest('figure').dataset.l,b.dataset.flag);
  });
  root.addEventListener('dragstart',e=>{
    const fig=e.target.closest&&e.target.closest('figure[data-l]');
    if(!fig){e.preventDefault();return}
    _dragLine=+fig.dataset.l;fig.classList.add('is-dragging');
    e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain','picture');
  });
  root.addEventListener('dragover',e=>{
    if(_dragLine===null)return;
    e.preventDefault();
    const d=findDrop(e);
    clearDrop();
    if(!d)return;
    _drop=d;d.el.classList.add('drop-'+d.mode);
  });
  root.addEventListener('dragleave',e=>{if(!root.contains(e.relatedTarget))clearDrop()});
  root.addEventListener('drop',e=>{
    if(_dragLine===null)return;
    e.preventDefault();
    const d=_drop||findDrop(e);
    const from=_dragLine;
    _dragLine=null;clearDrop();
    if(d)movePicture(from,d);
  });
  root.addEventListener('dragend',()=>{_dragLine=null;clearDrop();root.querySelectorAll('.is-dragging').forEach(x=>x.classList.remove('is-dragging'))});
  window.addEventListener('resize',scaleArticle);
})();

function mediaDir(){
  const p=manifest[activeIdx];if(!p)return'';
  const dirOf=s=>(s&&s.includes('/'))?s.replace(/[^\/]*$/,''):'';
  const fromBody=[...(p.body||'').matchAll(/!\[.*?\]\((.+?)\)|::audio\s+([^|\n]+)/g)].map(m=>dirOf((m[1]||m[2]).trim())).find(Boolean);
  const fromMedia=(p.media||[]).flatMap(m=>m.type==='group'?(m.images||[]).map(i=>i.src):[m.src]).map(dirOf).find(Boolean);
  return dirOf(p.thumb)||fromMedia||fromBody||('resources/'+(p.id||'new-entry')+'/');
}
function withDir(f){return mediaDir()+f.name}

// ---- bringing files into the site ----
// The browser can't tell us where a picked file lives, and can't write into the site on its own. Linking the
// portfolio folder once (remembered between visits) lets the editor copy each picture or sound into
// resources/<folder>/ itself, shrinking big pictures the way tools/optimize_images.py would.
let _siteDir=null;
const MAX_EDGE=2200,BIG=400*1024;

function kvOpen(){return new Promise((res,rej)=>{const r=indexedDB.open('manifest-editor',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
async function kvGet(k){try{const db=await kvOpen();return await new Promise(res=>{const q=db.transaction('kv').objectStore('kv').get(k);q.onsuccess=()=>res(q.result||null);q.onerror=()=>res(null)})}catch{return null}}
async function kvSet(k,v){try{const db=await kvOpen();await new Promise(res=>{const t=db.transaction('kv','readwrite');t.objectStore('kv').put(v,k);t.oncomplete=res;t.onerror=res})}catch{}}

function folderLabel(){
  const b=document.getElementById('folder-btn');if(!b)return;
  b.textContent=_siteDir?'Site folder: '+_siteDir.name:'Link site folder…';
}
async function linkSiteFolder(){
  try{
    const h=await window.showDirectoryPicker({id:'portfolio-site',mode:'readwrite'});
    try{await h.getFileHandle('index.html')}catch{showToast('That folder has no index.html. Pick the portfolio folder itself.');return}
    _siteDir=h;await kvSet('site',h);folderLabel();showToast('Linked: '+h.name+'. New pictures get copied in.');
  }catch(e){if(e.name!=='AbortError')showToast('Could not link: '+e.message)}
}
// The folder, ready to write to, or null if none is linked or you decline the permission prompt.
async function siteDir(){
  if(!_siteDir){_siteDir=await kvGet('site');folderLabel()}
  if(!_siteDir)return null;
  try{
    if(await _siteDir.queryPermission({mode:'readwrite'})!=='granted'&&await _siteDir.requestPermission({mode:'readwrite'})!=='granted')return null;
  }catch{return null}
  return _siteDir;
}

function stamp(){const d=new Date(),p=n=>String(n).padStart(2,'0');return`pasted-${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`}

// Big pictures are scaled to 2200px on the long edge and recompressed (PNG and WebP become WebP, JPG stays JPG). GIFs and small files pass through.
async function shrink(file,name){
  if(!/^image\/(png|jpeg|webp)$/.test(file.type))return{blob:file,name};
  let bmp;try{bmp=await createImageBitmap(file)}catch{return{blob:file,name}}
  const scale=Math.min(1,MAX_EDGE/Math.max(bmp.width,bmp.height));
  if(file.size<=BIG&&scale===1){bmp.close();return{blob:file,name}}
  const c=document.createElement('canvas');c.width=Math.round(bmp.width*scale);c.height=Math.round(bmp.height*scale);
  c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);bmp.close();
  const jpg=file.type==='image/jpeg';
  const blob=await new Promise(r=>c.toBlob(r,jpg?'image/jpeg':'image/webp',jpg?0.85:0.9));
  if(!blob||(blob.size>=file.size&&scale===1))return{blob:file,name};
  return{blob,name:jpg?name:name.replace(/\.\w+$/,'')+'.webp'};
}

// Returns the path to write into the manifest, or null if the file could not be brought in.
async function importFile(file,{needsCopy=false}={}){
  const root=await siteDir();
  let name=(!file.name||/^image\.\w+$/i.test(file.name))?stamp()+'.'+((file.type.split('/')[1]||'png').replace('jpeg','jpg')):file.name;
  name=name.replace(/[^\w.\-]+/g,'-');
  const dir=mediaDir();
  if(!root){
    if(needsCopy){showToast('Link the site folder first (top right) so this can be saved.');return null}
    return dir+name;
  }
  try{
    const out=await shrink(file,name);name=out.name;
    let d=root;for(const part of dir.split('/').filter(Boolean))d=await d.getDirectoryHandle(part,{create:true});
    // same name already there: reuse it if it is the same file, otherwise pick a free name
    let n=name,i=1,reuse=false;
    for(;;){
      let existing=null;try{existing=await(await d.getFileHandle(n)).getFile()}catch{}
      if(!existing)break;
      if(existing.size===out.blob.size){reuse=true;break}
      n=name.replace(/(\.\w+)?$/,m=>'-'+(++i)+(m||''));
    }
    if(!reuse){const w=await(await d.getFileHandle(n,{create:true})).createWritable();await w.write(out.blob);await w.close()}
    const kb=b=>Math.round(b/1024)+' KB';
    showToast((reuse?'Already in ':'Copied to ')+dir+n+(out.blob!==file?' ('+kb(file.size)+' → '+kb(out.blob.size)+')':''));
    return dir+n;
  }catch(e){
    console.error('Import failed:',e);showToast('Could not copy '+file.name+': '+e.message);return null;
  }
}
function pickInline(kind){
  const fp=document.getElementById('fp-inline');
  fp.accept=kind==='audio'?'audio/*':'image/*';
  fp.multiple=kind!=='audio';
  fp.onchange=e=>{
    const files=Array.from(e.target.files);fp.value='';
    insertFiles(files);
  };fp.click();
}
async function insertFiles(files,opts){
  const lines=[];
  for(const f of files){
    const path=await importFile(f,opts);
    if(path)lines.push(f.type.startsWith('audio')?`::audio ${path} | `:`![](${path})`);
  }
  if(lines.length)insertBlock(lines.join('\n'));
}
function addVideo(){
  const v=prompt('YouTube or Vimeo link (or YouTube ID):');
  if(!v)return;
  let m;
  if((m=v.match(/vimeo\.com\/(\d+)/)))return insertBlock('::vimeo '+m[1]+' | ');
  m=v.match(/(?:v=|youtu\.be\/|embed\/)([\w-]{6,})/);
  insertBlock('::youtube '+(m?m[1]:v.trim())+' | ');
}
function insertDivider(){insertBlock('---')}

document.getElementById('article-input').addEventListener('input',updateArticle);
// Pasting a screenshot (or a copied image) puts it into the text where the cursor is.
document.getElementById('article-input').addEventListener('paste',e=>{
  const files=Array.from(e.clipboardData.files).filter(f=>f.type.startsWith('image/'));
  if(!files.length)return;
  e.preventDefault();insertFiles(files,{needsCopy:true});
});
document.getElementById('article-input').addEventListener('dragover',e=>e.preventDefault());
document.getElementById('article-input').addEventListener('drop',e=>{
  if(!e.dataTransfer.files.length)return;
  e.preventDefault();insertFiles(Array.from(e.dataTransfer.files));
});
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key==='s'){e.preventDefault();saveFile();return}
  if(document.getElementById('article-view').hidden)return;
  if(e.key==='Escape')closeArticle();
  if((e.ctrlKey||e.metaKey)&&e.key==='b'){e.preventDefault();wrapSel('**','**','bold')}
  if((e.ctrlKey||e.metaKey)&&e.key==='i'){e.preventDefault();wrapSel('*','*','italic')}
});

function pickThumb(){
  const fp=document.getElementById('fp-thumb');
  fp.onchange=async e=>{
    const f=e.target.files[0];fp.value='';if(!f)return;
    const name=await importFile(f);if(!name)return;
    manifest[activeIdx].thumb=name;
    document.getElementById('f-thumb').value=name;
    renderSidebar();renderPreview();
    if(!_siteDir)showToast('Thumbnail path: '+name+' (link the site folder to copy files automatically)');
  };fp.click();
}

function pickMediaBatch(){
  const fp=document.getElementById('fp-media');
  fp.onchange=async e=>{
    const files=Array.from(e.target.files);fp.value='';
    for(const f of files){
      const src=await importFile(f);if(!src)continue;
      const type=f.type.startsWith('audio')?'audio':'image';
      (manifest[activeIdx].media=manifest[activeIdx].media||[]).push({type,src,caption:''});
    }
    renderMediaList();renderPreview();
  };fp.click();
}

let _pendingMediaIdx=null;
function pickMediaFor(i){
  _pendingMediaIdx=i;
  const fp=document.getElementById('fp-media-single');
  fp.onchange=async e=>{
    const f=e.target.files[0];fp.value='';if(!f)return;
    const src=await importFile(f);if(!src)return;
    manifest[activeIdx].media[_pendingMediaIdx].src=src;
    renderMediaList();renderPreview();
  };fp.click();
}

document.addEventListener('click',e=>{
  const card=e.target.closest('.audio-card-p');
  if(!card)return;
  const audio=card.querySelector('audio');
  if(!audio)return;
  audio.addEventListener('timeupdate',()=>{
    const pct=(audio.currentTime/audio.duration)*100||0;
    const bar=card.querySelector('.audio-progress-bar-p');
    const time=card.querySelector('.audio-time-p');
    if(bar)bar.style.width=pct+'%';
    if(time){const m=Math.floor(audio.currentTime/60);const s=Math.floor(audio.currentTime%60).toString().padStart(2,'0');time.textContent=`${m}:${s}`}
  },{once:false});
  audio.addEventListener('ended',()=>{const btn=card.querySelector('.audio-btn-p');if(btn)btn.textContent='▶';},{once:true});
});

window.addEventListener('resize', scaleDrawerPreview);

kvGet('site').then(h=>{if(h&&!_siteDir){_siteDir=h;folderLabel()}});

showImport();
