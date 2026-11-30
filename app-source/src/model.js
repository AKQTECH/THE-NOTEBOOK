export const STORAGE_KEY = 'akq_notebook_v3';
export const LEGACY_KEY = 'akq_notebook_v2';
export const PALETTE = ['#ffffff','#fbeef7','#eef1fc','#e0ed83','#bbe4c6'];
export const CATEGORIES = ['Journal','Script','Essay','Idea','Draft','Letter','Reminders'];
export const uid = () => crypto.randomUUID();
export function blankState(){return {version:3,notes:[],categories:CATEGORIES.slice(),settings:{view:'board',defaultFont:'DM Sans',defaultPaper:'#ffffff'},updatedAt:0};}
export function newNote(category='Idea'){const now=Date.now();return {id:uid(),title:'',category,doc:{type:'doc',content:[{type:'paragraph'}]},font:'DM Sans',fontSize:16,paper:'#ffffff',pin:'#e0ed83',starred:false,archivedAt:null,deletedAt:null,createdAt:now,updatedAt:now,rev:uid(),ancestors:[]};}
const list=value=>Array.isArray(value)?value:[];
const unique=values=>[...new Set(values.filter(value=>typeof value==='string'&&value))];
const aliases=note=>unique([note.rev,...list(note.equivalentRevs)]);
export function descendsFrom(note,base){return aliases(base).some(rev=>list(note.ancestors).includes(rev));}
const generatedIdTypes=new Set(['taskItem','paragraph','heading','table','image']);
function normalized(value){
 if(Array.isArray(value))return value.map(normalized);
 if(value&&typeof value==='object'){
  const result={};
  for(const key of Object.keys(value).sort()){
   if(value[key]===undefined||value[key]===null)continue;
   let item=value[key];
   if(key==='attrs'&&generatedIdTypes.has(value.type)){item={...item};delete item.id;}
   const clean=normalized(item);
   if(key==='attrs'&&Object.keys(clean).length===0)continue;
   result[key]=clean;
  }
  return result;
 }
 return value;
}
function content(note){
 const {id,rev,ancestors,equivalentRevs,updatedAt,createdAt,conflictOf,...fields}=note;
 return normalized({...fields,starred:!!fields.starred,pinnedToday:!!fields.pinnedToday});
}
export function sameNoteContent(left,right){return JSON.stringify(content(left))===JSON.stringify(content(right));}
function joinEquivalent(left,right){
 const chosen=left.rev.localeCompare(right.rev)<=0?left:right;
 const equivalentRevs=unique([...aliases(left),...aliases(right)]).filter(rev=>rev!==chosen.rev).sort();
 return {...chosen,equivalentRevs,ancestors:unique([...list(left.ancestors),...list(right.ancestors)]).filter(rev=>rev!==chosen.rev&&!equivalentRevs.includes(rev)).sort(),updatedAt:Math.max(left.updatedAt||0,right.updatedAt||0)};
}
export function revise(note,patch){
 const next={...note,...patch};
 if(sameNoteContent(note,next))return note;
 return {...next,updatedAt:Date.now(),rev:uid(),equivalentRevs:[],ancestors:unique([...list(note.ancestors),...aliases(note)])};
}
export function docText(node){if(!node)return '';if(node.type==='text')return node.text||'';if(node.type==='hardBreak')return '\n';if(node.type==='image')return '[Image]';let result=(node.content||[]).map(docText).join(node.type==='tableRow'?'\t':'');if(node.type==='taskItem')result=(node.attrs?.checked?'[x] ':'[ ] ')+result;if(['paragraph','heading','tableRow','taskItem'].includes(node.type))result+='\n';return result;}
export function validState(input){if(!input||input.version!==3||!Array.isArray(input.notes))throw Error('Choose a Notebook backup (JSON).');const seen=new Set();for(const note of input.notes){if(!note||typeof note.id!=='string'||seen.has(note.id)||typeof note.title!=='string'||!note.doc||note.doc.type!=='doc'||typeof note.rev!=='string')throw Error('This backup contains an invalid or duplicate note. Nothing was imported.');seen.add(note.id);validateNode(note.doc);}return {...blankState(),...input,categories:Array.isArray(input.categories)?input.categories.filter(c=>typeof c==='string'&&c.trim()).slice(0,100):CATEGORIES.slice(),settings:{...blankState().settings,...input.settings}};}
function conflictSource(note){return {...note,title:note.conflictOf?note.title.replace(/ — conflict copy$/,''):note.title};}
function retainConflict(map,rootId,other){
 const copies=[...map.values()].filter(note=>note.conflictOf===rootId);
 // A preserved branch advances in place. Do not create a card for each revision.
 for(const copy of copies){
  if(aliases(copy).includes(other.rev)||descendsFrom(copy,other))return;
  if(sameNoteContent(conflictSource(copy),other)){
   const joined=joinEquivalent(copy,{...other,id:copy.id,title:copy.title,conflictOf:rootId});
   map.set(copy.id,{...joined,id:copy.id,conflictOf:rootId});return;
  }
 }
 const previous=copies.find(copy=>descendsFrom(other,copy));
 const id=previous?.id||`${rootId}-conflict-${other.rev}`;
 // If a user edited this copy independently, retain that edit and create a separate branch.
 if(map.has(id)&&!previous)return;
 map.set(id,{...other,id,title:(other.title||'Untitled note')+' — conflict copy',conflictOf:rootId,deletedAt:null,archivedAt:null});
}
export function mergeStates(local,remote){
 validState(remote);
 const map=new Map(local.notes.map(note=>[note.id,note]));
 for(const incoming of remote.notes){
  const existing=map.get(incoming.id);
  if(!existing){map.set(incoming.id,incoming);continue;}
  if(sameNoteContent(existing,incoming)){map.set(existing.id,joinEquivalent(existing,incoming));continue;}
  if(descendsFrom(existing,incoming))continue;
  if(descendsFrom(incoming,existing)){map.set(incoming.id,incoming);continue;}
  // Different branches only: preserve both complete documents, including formatting.
  const hasContent=note=>!!(note.title.trim()||docText(note.doc).trim());
  const [winner,other]=[existing,incoming].sort((a,b)=>Number(hasContent(b))-Number(hasContent(a))||(b.updatedAt||0)-(a.updatedAt||0)||a.rev.localeCompare(b.rev));
  map.set(existing.id,winner);retainConflict(map,existing.id,other);
 }
 return {...local,notes:[...map.values()],categories:[...new Set([...local.categories,...remote.categories])],updatedAt:Math.max(local.updatedAt||0,remote.updatedAt||0)};
}
export function downloadFile(name,body,type='application/json'){const url=URL.createObjectURL(new Blob([body],{type}));const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
export function safeName(s){return (s||'Untitled note').replace(/[\\/:*?"<>|]/g,'-').slice(0,100);}

function validateNode(node){if(!node||typeof node.type!=='string')throw Error('Invalid document node.');if(node.attrs?.src&&!/^(data:image\/(png|jpeg|webp|gif);base64,|https?:\/\/)/i.test(node.attrs.src))throw Error('Unsafe image URL in backup.');for(const mark of node.marks||[]){if(mark.type==='link'&&!/^(https?:|mailto:)/i.test(mark.attrs?.href||''))throw Error('Unsafe link in backup.');}for(const child of node.content||[])validateNode(child);}
