/**
 * The frame of an isolated Custom HTML element (D05, D23.1, D23.2, D78). The
 * document's `html` goes into `srcdoc` only, behind a shell whose Content
 * Security Policy precedes every byte of author content and whose managed
 * clock runs before it; it is never parsed in the host document.
 */
import type { Asset, CustomHtmlNode } from '@kadrion/schema';

import type { AssetUrls } from './assets.js';
import { cssPixels } from './css.js';
import { RenderError } from './errors.js';

/** The only sandbox token: scripts run, but the origin stays opaque (no `allow-same-origin`). */
export const SANDBOX_TOKENS = 'allow-scripts';

/**
 * No network, no plugins, no base URL, no forms; inline script and style, and
 * fonts as `data:` URLs from verified bytes only (D23.2, D78).
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'font-src data:',
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/**
 * The policy of one element (D94.3): that of D78, grown only by what its
 * assets use: `img-src data:` for an image or SVG asset, and `data:` in
 * `script-src` for a script asset.
 */
export function elementPolicy(types: readonly Asset['type'][]): string {
  const images = types.some((type) => type === 'image' || type === 'svg');
  const scripts = types.includes('script');
  return [
    "default-src 'none'",
    scripts ? "script-src 'unsafe-inline' data:" : "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    ...(images ? ['img-src data:'] : []),
    'font-src data:',
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

/**
 * The most bytes of one asset of `assetIds`, and of all of them together
 * (D94.3), measured in the pinned container: the largest round sizes whose
 * first frame stays under a tenth of the acknowledgement timeout of D28 (two
 * assets of 512 KiB add 136 ms, two of 1 MiB 362 ms), one asset at most half
 * of the total. Fonts keep the rule of D78 and count toward neither.
 */
export const MAX_CUSTOM_HTML_ASSET_BYTES = 512 * 1024;
export const MAX_CUSTOM_HTML_ELEMENT_BYTES = 1024 * 1024;

/** The name of the `meta` element that tells an element its instance ID (D23.3). */
export const INSTANCE_META = 'kadrion-instance';

/**
 * The most bytes of the assets of every Custom HTML frame of a page, the
 * elements of the scenes and those that definitions place together, counted as
 * an element's are (D94.3: the decoded bytes, fonts excluded): 32 frames of
 * 1 MiB, measured by E1 (the Implementation notes of PR-132 in D104).
 */
export const MAX_CUSTOM_HTML_PAGE_BYTES = 32 * 1024 * 1024;

/**
 * The fixed start of every element's document: the policy, then the instance
 * (D23.2). The instance ID is the node's path (D104.4): its ID in a scene, which
 * the schema restricts to `[A-Za-z0-9_-]`, and `instance/node` inside an
 * instance, which adds only `/`, so it needs no escaping. It is no secret: the
 * window a message comes from, not this ID, authenticates it (D23.3).
 */
export function sandboxShell(nodeId: string, policy: string = CONTENT_SECURITY_POLICY): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="${INSTANCE_META}" content="${nodeId}">`;
}

/** The policies an element can have: that of D78, and as it grows by its assets (D94.3). */
const ELEMENT_POLICIES: readonly string[] = [
  elementPolicy([]),
  elementPolicy(['image']),
  elementPolicy(['script']),
  elementPolicy(['image', 'script']),
];

/** Whether a `srcdoc` starts with the shell of `nodeId` under one of the policies of an element. */
export function startsWithShell(srcdoc: string, nodeId: string): boolean {
  return ELEMENT_POLICIES.some((policy) => srcdoc.startsWith(sandboxShell(nodeId, policy)));
}

/**
 * A `data:` URL of base64 bytes: nothing in it can end a CSS string, a style
 * element, or a quoted attribute. The first group is its media type.
 */
const DATA_URL = /^data:([a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/;

/** The number of bytes that the base64 text of a `data:` URL holds. */
function base64Bytes(text: string): number {
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  return Math.floor((text.length * 3) / 4) - padding;
}

/** JSON that may stand in a script element: `<` never appears as itself (D78). */
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}

/**
 * The globals that reach the network past the element's policy (WebRTC, D36)
 * or that it refuses anyway, removed from the element's window before any
 * byte of the author's (D95.1). Every other own global whose name starts with
 * `RTC` or `webkitRTC` goes too.
 */
export const REMOVED_GLOBALS: readonly string[] = Object.freeze([
  'RTCPeerConnection',
  'webkitRTCPeerConnection',
  'RTCDataChannel',
  'RTCIceCandidate',
  'RTCSessionDescription',
  'RTCRtpSender',
  'RTCRtpReceiver',
  'RTCRtpTransceiver',
  'RTCDtlsTransport',
  'RTCIceTransport',
  'RTCSctpTransport',
  'RTCCertificate',
  'WebTransport',
  'WebSocket',
  'EventSource',
  'Worker',
  'SharedWorker',
]);

/** The members of `Navigator.prototype` and `navigator` removed with them (D95.1). */
export const REMOVED_NAVIGATOR_MEMBERS: readonly string[] = Object.freeze([
  'mediaDevices',
  'sendBeacon',
]);

/**
 * The parsers that can attach a declarative shadow root the shell cannot
 * observe, or replace the document under it, removed too (D95.2):
 * `Element.prototype.setHTMLUnsafe`, `ShadowRoot.prototype.setHTMLUnsafe`,
 * `Document.parseHTMLUnsafe`, and `document.write`, `writeln`, and `open`.
 */
export const REMOVED_PARSERS: readonly string[] = Object.freeze([
  'Element.prototype.setHTMLUnsafe',
  'ShadowRoot.prototype.setHTMLUnsafe',
  'Document.parseHTMLUnsafe',
  'Document.prototype.write',
  'Document.prototype.writeln',
  'Document.prototype.open',
]);

/** The elements that host a document of their own, removed from the element's tree (D95.2). */
export const NESTED_DOCUMENT_SELECTOR = 'iframe,frame,object,embed,fencedframe,portal';

/** Protocol version 1 (D23.3, D95.3): what a refused element answers instead of the acknowledgement. */
export const REFUSED_MESSAGE = 'kadrion:refused';
/** The most runs of text a Custom HTML element reports (D103.4, from KL3). */
export const MAX_ELEMENT_TEXT_RUNS: number = 200;
/** Protocol version 1 (D103.4): what the host posts for the runs of text of an element. */
export const LAYOUT_MESSAGE = 'kadrion:layout';
/** Protocol version 1 (D103.4): what the shell answers, with `runs` and `truncated`. */
export const LAYOUT_REPLY_MESSAGE = 'kadrion:layout-reply';

/**
 * Whether the html declares a shadow root: the parser only reads the attribute
 * `shadowrootmode` spelled out, in any case, so its absence from the text is
 * proof (D95.2).
 */
export function declaresShadowRoot(html: string): boolean {
  return /shadowrootmode/i.test(html);
}

/**
 * The capability lock of D95, the first statements of the shell's script:
 *
 * - it captures every intrinsic it calls later, so that the author's code
 *   cannot change what the lock does by changing a prototype;
 * - it defines each of `REMOVED_GLOBALS`, every other `RTC` global, and each
 *   of `REMOVED_NAVIGATOR_MEMBERS` (on `Navigator.prototype` and on
 *   `navigator`) as `undefined`, not writable, not configurable, and so each
 *   of `REMOVED_PARSERS`; `attachShadow` becomes itself followed by observing
 *   the new root, also not writable and not configurable;
 * - a mutation observer of the document and of every root removes each
 *   element of `NESTED_DOCUMENT_SELECTOR` when it is added, before its
 *   document can load;
 * - a failed definition, or any removed element, refuses the element for the
 *   rest of its life: every later message is stopped before any listener of
 *   the author, and a valid time is answered `kadrion:refused` (D95.3). A
 *   failed definition also stops the parser, so the author's html never runs.
 *
 * It declares `PARENT`, `refused`, `timeOf`, and `ROOTS` (every shadow root
 * the lock observes, in the order they were attached) for what follows.
 */
function capabilityLock(): string {
  return [
    'var win=window,doc=document,PARENT=win.parent,refused=false;',
    'var apply=Reflect.apply,define=Object.defineProperty,describe=Object.getOwnPropertyDescriptor,ownKeys=Object.keys,isArray=Array.isArray,safe=Number.isSafeInteger;',
    'var sortFn=Array.prototype.sort,joinFn=Array.prototype.join,testFn=RegExp.prototype.test,names=Object.getOwnPropertyNames;',
    'function getter(proto,name){var d=proto&&describe(proto,name);return d&&d.get}',
    "var sourceOf=getter(MessageEvent.prototype,'source'),dataOf=getter(MessageEvent.prototype,'data'),stopNow=Event.prototype.stopImmediatePropagation;",
    "var addedOf=getter(MutationRecord.prototype,'addedNodes'),lengthOf=getter(NodeList.prototype,'length'),typeOf=getter(Node.prototype,'nodeType');",
    'var matches=Element.prototype.matches,queryAll=Element.prototype.querySelectorAll,removeFn=Element.prototype.remove,observeFn=MutationObserver.prototype.observe;',
    'function refuse(){refused=true}',
    'function lock(target,name,value){if(!target)return;try{define(target,name,{value:value,writable:false,enumerable:false,configurable:false})}catch(error){}',
    'var d=describe(target,name);if(!d||d.configurable||d.writable||d.value!==value){refuse();failed=true}}',
    `var failed=false,GONE=${JSON.stringify(REMOVED_GLOBALS)},MEMBERS=${JSON.stringify(REMOVED_NAVIGATOR_MEMBERS)};`,
    'for(var i=0;i<GONE.length;i+=1)lock(win,GONE[i]);',
    'var own=names(win);for(var j=0;j<own.length;j+=1){if(apply(testFn,/^(?:webkit)?RTC/,[own[j]]))lock(win,own[j])}',
    'var nav=win.Navigator&&win.Navigator.prototype;for(var k=0;k<MEMBERS.length;k+=1){lock(nav,MEMBERS[k]);lock(win.navigator,MEMBERS[k])}',
    "lock(Element.prototype,'setHTMLUnsafe');lock(win.ShadowRoot&&win.ShadowRoot.prototype,'setHTMLUnsafe');lock(win.Document,'parseHTMLUnsafe');",
    "lock(Document.prototype,'write');lock(Document.prototype,'writeln');lock(Document.prototype,'open');",
    `var FRAMES='${NESTED_DOCUMENT_SELECTOR}';`,
    'function sweep(node){if(apply(typeOf,node,[])!==1)return;var found=apply(queryAll,node,[FRAMES]),count=apply(lengthOf,found,[]),all=[];',
    'if(apply(matches,node,[FRAMES]))all[all.length]=node;for(var i=0;i<count;i+=1)all[all.length]=found[i];',
    'for(var j=0;j<all.length;j+=1){apply(removeFn,all[j],[]);refuse()}}',
    'var observer=new MutationObserver(function(records){for(var i=0;i<records.length;i+=1){var added=apply(addedOf,records[i],[]),count=apply(lengthOf,added,[]);for(var j=0;j<count;j+=1)sweep(added[j])}});',
    'function watch(root){apply(observeFn,observer,[root,{childList:true,subtree:true}])}',
    'watch(doc);',
    'var attach=Element.prototype.attachShadow,ROOTS=[];',
    "if(typeof attach==='function')lock(Element.prototype,'attachShadow',function attachShadow(init){var root=apply(attach,this,[init]);watch(root);ROOTS[ROOTS.length]=root;return root});",
    "var KEYS='instanceId,requestId,timeUs,type,version';",
    "function count(n){return typeof n==='number'&&safe(n)&&n>=0}",
    "function timeOf(event){if(apply(sourceOf,event,[])!==PARENT)return null;var data=apply(dataOf,event,[]);if(!data||typeof data!=='object'||isArray(data)||apply(joinFn,apply(sortFn,ownKeys(data),[]),[','])!==KEYS)return null;if(data.type!=='kadrion:time'||data.version!==1||data.instanceId!==INSTANCE||!count(data.requestId)||!count(data.timeUs))return null;return data}",
    `EventTarget.prototype.addEventListener.call(win,'message',function(event){if(!refused)return;apply(stopNow,event,[]);var data=timeOf(event);if(data!==null)PARENT.postMessage({type:'${REFUSED_MESSAGE}',version:1,instanceId:INSTANCE,requestId:data.requestId,timeUs:data.timeUs},'*')},true);`,
    "if(failed&&typeof win.stop==='function')win.stop();",
  ].join('');
}

/**
 * The answer of the shell to `kadrion:layout` (D103.4), registered after the
 * lock and before any listener of the author's. A valid message from the
 * parent, of exactly the five keys of D23.3, is stopped before any listener of
 * the author and answered at once with `kadrion:layout-reply`: the runs of
 * text of every text node of the document and then of every shadow root the
 * lock observed, in tree order; a rectangle per line box
 * (`Range.getClientRects`) clipped to the element's viewport, with the
 * computed `font-size` times the scale of the transforms of its ancestors
 * (the square root of the absolute determinant of each), and the computed
 * `color` as `[r, g, b, a]` (`null` in another form than `rgb()` or
 * `rgba()`). White space, a text node of no element, and an
 * empty rectangle are left out; the first `MAX_ELEMENT_TEXT_RUNS` runs, and
 * `truncated` when there were more. Every intrinsic it calls is captured when
 * the shell starts (D95.1); one the browser lacks gives no runs. The reply
 * carries no text.
 */
function layoutReply(): string {
  return [
    "var vw=getter(win,'innerWidth')||getter(win.Window&&win.Window.prototype,'innerWidth'),vh=getter(win,'innerHeight')||getter(win.Window&&win.Window.prototype,'innerHeight');",
    'var createRange=Document.prototype.createRange,selectContents=win.Range&&win.Range.prototype.selectNodeContents,rectsOf=win.Range&&win.Range.prototype.getClientRects;',
    "var styleOf=win.getComputedStyle,valueOf=win.CSSStyleDeclaration&&win.CSSStyleDeclaration.prototype.getPropertyValue,childrenOf=getter(Node.prototype,'childNodes'),parentOf=getter(Node.prototype,'parentElement'),textOf=getter(win.CharacterData&&win.CharacterData.prototype,'data');",
    "var rectProto=win.DOMRectReadOnly&&win.DOMRectReadOnly.prototype,rectX=getter(rectProto,'x'),rectY=getter(rectProto,'y'),rectW=getter(rectProto,'width'),rectH=getter(rectProto,'height');",
    "var listProto=win.DOMRectList&&win.DOMRectList.prototype,itemOf=listProto&&listProto.item,sizeOf=getter(listProto,'length');",
    'var toNumber=parseFloat,finite=isFinite,sqrt=Math.sqrt,abs=Math.abs,least=Math.min,most=Math.max,execFn=RegExp.prototype.exec,splitFn=String.prototype.split;',
    "function scaleOf(element){var scale=1;for(var at=element;at;at=apply(parentOf,at,[])){var t=apply(valueOf,apply(styleOf,win,[at]),['transform']),m=apply(execFn,/^matrix(3d)?\\(([^)]*)\\)$/,[t]);if(m===null)continue;var n=apply(splitFn,m[2],[',']);for(var i=0;i<n.length;i+=1)n[i]=toNumber(n[i]);scale*=m[1]?sqrt(abs(n[0]*n[5]-n[1]*n[4])):sqrt(abs(n[0]*n[3]-n[1]*n[2]))}return scale}",
    "function colorOf(text){var m=apply(execFn,/^rgba?\\(([^)]*)\\)$/,[text]);if(m===null)return null;var n=apply(splitFn,m[1],[',']);if(n.length<3||n.length>4)return null;var c=[toNumber(n[0]),toNumber(n[1]),toNumber(n[2]),n.length===4?toNumber(n[3]):1];for(var i=0;i<4;i+=1){if(!finite(c[i]))return null}return c}",
    'function texts(node,out){var list=apply(childrenOf,node,[]),size=apply(lengthOf,list,[]);for(var i=0;i<size;i+=1){var child=list[i],kind=apply(typeOf,child,[]);if(kind===3)out[out.length]=child;else if(kind===1||kind===11)texts(child,out)}return out}',
    'function runsOf(){var all=texts(doc,[]);for(var r=0;r<ROOTS.length;r+=1)texts(ROOTS[r],all);var runs=[],truncated=false,W=apply(vw,win,[]),H=apply(vh,win,[]),range=apply(createRange,doc,[]);',
    'for(var i=0;i<all.length&&!truncated;i+=1){var node=all[i];if(apply(testFn,/^\\s*$/,[apply(textOf,node,[])]))continue;var element=apply(parentOf,node,[]);if(!element)continue;',
    "var style=apply(styleOf,win,[element]),size=toNumber(apply(valueOf,style,['font-size'])),color=colorOf(apply(valueOf,style,['color']));if(!finite(size))continue;var fontPx=size*scaleOf(element);",
    'apply(selectContents,range,[node]);var list=apply(rectsOf,range,[]),count=apply(sizeOf,list,[]);',
    `for(var j=0;j<count;j+=1){var rect=apply(itemOf,list,[j]),x=apply(rectX,rect,[]),y=apply(rectY,rect,[]),x0=most(0,x),y0=most(0,y),x1=least(W,x+apply(rectW,rect,[])),y1=least(H,y+apply(rectH,rect,[]));if(!(x1>x0)||!(y1>y0))continue;if(runs.length>=${String(MAX_ELEMENT_TEXT_RUNS)}){truncated=true;break}runs[runs.length]={x:x0,y:y0,width:x1-x0,height:y1-y0,fontPx:fontPx,color:color}}}`,
    'return{runs:runs,truncated:truncated}}',
    `function layoutOf(event){if(apply(sourceOf,event,[])!==PARENT)return null;var data=apply(dataOf,event,[]);if(!data||typeof data!=='object'||isArray(data)||apply(joinFn,apply(sortFn,ownKeys(data),[]),[','])!==KEYS)return null;if(data.type!=='${LAYOUT_MESSAGE}'||data.version!==1||data.instanceId!==INSTANCE||!count(data.requestId)||!count(data.timeUs))return null;return data}`,
    `EventTarget.prototype.addEventListener.call(win,'message',function(event){if(refused)return;var data=layoutOf(event);if(data===null)return;apply(stopNow,event,[]);var read={runs:[],truncated:false};try{read=runsOf()}catch(error){read={runs:[],truncated:false}}PARENT.postMessage({type:'${LAYOUT_REPLY_MESSAGE}',version:1,instanceId:INSTANCE,requestId:data.requestId,timeUs:data.timeUs,runs:read.runs,truncated:read.truncated},'*')},true);`,
  ].join('');
}

/**
 * The managed clock of D78, run before any byte of the author's: the time the
 * host pushes (D23.3), less the node's start and never below 0, is the time of
 * every clock the element can read, so that its animations begin when it
 * appears. On a valid `kadrion:time`, before any listener of the element, it
 * sets the clock and restarts the random source from the node's seed and that
 * time, the seed a hash of the node's document ID, the last segment of its
 * path, so that every placement of an element draws the same numbers (D104.4);
 * after the
 * listeners of the element, it runs the callbacks of `requestAnimationFrame`
 * once with that time, sets the current time of every animation of
 * `document.getAnimations()` to it, and answers once the element's fonts are
 * loaded, unless the element listens to messages itself and so answers for
 * itself (D23.3). It keeps no frame history that the picture depends on.
 */
function managedClock(
  instanceId: string,
  seedId: string,
  startUs: number,
  parameters: string,
  fonts: string,
  assets: string,
  data: string,
): string {
  return [
    '(function(){"use strict";',
    `var INSTANCE="${instanceId}",START=${String(startUs)},PARAMETERS=${parameters},FONTS=${fonts},ASSETS=${assets},DATA=${data};`,
    capabilityLock(),
    layoutReply(),
    'var RealDate=Date;',
    'var listen=EventTarget.prototype.addEventListener;',
    'var clock={timeUs:0,seed:0,state:0,frames:[],next:1,answers:true,held:[],saved:new Map()};',
    'function hash(text,h){for(var i=0;i<text.length;i+=1){h=Math.imul(h^text.charCodeAt(i),16777619)>>>0}return h}',
    // The seed of a placed element is its document ID; in a scene that is its instance ID,
    // and the shell keeps the bytes it had before (D104.4).
    `clock.seed=hash(${seedId === instanceId ? 'INSTANCE' : `"${seedId}"`},2166136261);clock.state=clock.seed;`,
    'function now(){return clock.timeUs/1000}',
    'function random(){clock.state=(clock.state+1831565813)>>>0;var t=clock.state;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296}',
    'function ManagedDate(){var args=Array.prototype.slice.call(arguments);if(!new.target)return new RealDate(Math.floor(now())).toString();return Reflect.construct(RealDate,args.length===0?[Math.floor(now())]:args,new.target)}',
    'ManagedDate.prototype=RealDate.prototype;ManagedDate.now=function(){return Math.floor(now())};ManagedDate.parse=RealDate.parse;ManagedDate.UTC=RealDate.UTC;',
    "Object.defineProperty(win,'Date',{value:ManagedDate,writable:true,configurable:true});",
    'Math.random=random;',
    "if(typeof performance==='object'&&performance!==null)Object.defineProperty(performance,'now',{value:function(){return now()},writable:true,configurable:true});",
    'win.requestAnimationFrame=function(callback){var id=clock.next;clock.next+=1;clock.frames.push({id:id,callback:callback});return id};',
    'win.cancelAnimationFrame=function(id){clock.frames=clock.frames.filter(function(frame){return frame.id!==id})};',
    "win.addEventListener=function(type){if(type==='message')clock.answers=false;return listen.apply(this,arguments)};",
    "var handler=Object.getOwnPropertyDescriptor(win,'onmessage');",
    "if(handler&&handler.set&&handler.configurable)Object.defineProperty(win,'onmessage',{configurable:true,enumerable:handler.enumerable,get:handler.get,set:function(value){clock.answers=false;handler.set.call(this,value)}});",
    "function frozen(value){if(typeof value==='object'&&value!==null){Object.keys(value).forEach(function(key){frozen(value[key])});Object.freeze(value)}return value}",
    "function parsed(url){var text=atob(url.slice(url.indexOf(',')+1)),bytes=new Uint8Array(text.length);for(var i=0;i<text.length;i+=1)bytes[i]=text.charCodeAt(i);return JSON.parse(new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes))}",
    'var data={};Object.keys(DATA).forEach(function(id){data[id]=parsed(DATA[id])});',
    "Object.defineProperty(win,'kadrion',{value:Object.freeze({instanceId:INSTANCE,parameters:frozen(PARAMETERS),assets:frozen(ASSETS),data:frozen(data),get timeUs(){return clock.timeUs}})});",
    "function cssName(key){return key.indexOf('--')===0?key:key==='cssFloat'?'float':key.replace(/[A-Z]/g,function(c){return'-'+c.toLowerCase()})}",
    "function restore(){clock.saved.forEach(function(saved,element){Object.keys(saved).forEach(function(name){var value=saved[name];if(value[0]==='')element.style.removeProperty(name);else element.style.setProperty(name,value[0],value[1])})});clock.saved.clear()}",
    'function keep(element,name){var saved=clock.saved.get(element)||{};if(!(name in saved))saved[name]=[element.style.getPropertyValue(name),element.style.getPropertyPriority(name)];clock.saved.set(element,saved)}',
    "function settle(animation){animation.pause();animation.currentTime=now();var effect=animation.effect,target=effect&&effect.target;if(!target||effect.pseudoElement||!target.style||typeof animation.commitStyles!=='function')return;try{effect.getKeyframes().forEach(function(frame){Object.keys(frame).forEach(function(key){if(key!=='offset'&&key!=='computedOffset'&&key!=='easing'&&key!=='composite')keep(target,cssName(key))})});animation.commitStyles()}catch(error){return}animation.cancel()}",
    "var fonts=doc.fonts,loaded=Promise.all(fonts?FONTS.map(function(family){return fonts.load('16px \"'+family+'\"')}):[]).then(function(){return fonts?fonts.ready:null});",
    "listen.call(win,'message',function(event){var data=timeOf(event);if(data===null)return;clock.timeUs=Math.max(0,data.timeUs-START);clock.state=hash(String(clock.timeUs),clock.seed)},true);",
    'function finish(event){var data=timeOf(event);if(data===null)return;var due=clock.frames,failure=null;clock.frames=[];restore();',
    'due.forEach(function(frame){try{frame.callback(now())}catch(error){if(failure===null)failure={error:error}}});',
    "if(typeof doc.getAnimations==='function'){doc.getAnimations().forEach(function(animation){if(clock.held.indexOf(animation)<0)clock.held.push(animation)});clock.held.forEach(settle)}",
    "if(clock.answers){var reply={type:'kadrion:time-ack',version:1,instanceId:INSTANCE,requestId:data.requestId,timeUs:data.timeUs};var send=function(){PARENT.postMessage(reply,'*')};loaded.then(send,send)}",
    'if(failure!==null)throw failure.error}',
    "listen.call(doc,'DOMContentLoaded',function(){listen.call(win,'message',finish)});",
    '})();',
  ].join('');
}

/** The assets of an element, read from its URLs (D78, D94.3). */
interface ElementAssets {
  /** The `@font-face` rules of its fonts. */
  readonly faces: readonly string[];
  /** The URL of each image and SVG asset by its ID, in the order of `assetIds`. */
  readonly images: Readonly<Record<string, string>>;
  /** The URL of each data asset by its ID, in the order of `assetIds`. */
  readonly data: Readonly<Record<string, string>>;
  /** The URL of each script asset, in the order of `assetIds`. */
  readonly scripts: readonly string[];
  /** The types of its assets, in the order of `assetIds`. */
  readonly types: readonly Asset['type'][];
  /** The bytes of its assets, fonts excluded (D94.3). */
  readonly bytes: number;
}

/**
 * The assets of an element (D94.3): those of `assetIds`, then the asset of
 * every asset parameter that `assetIds` does not list, in the order of the
 * parameters, each once (D104.5).
 */
export function elementAssetIds(node: CustomHtmlNode): string[] {
  const ids = [...node.assetIds];
  for (const parameter of node.parameters) {
    if (parameter.type === 'asset' && !ids.includes(parameter.value)) ids.push(parameter.value);
  }
  return ids;
}

/** The media type that the `data:` URL of an asset of an element must state (D94.3). */
function fitsUrl(type: Asset['type'], mediaType: string): boolean {
  switch (type) {
    case 'image':
      return mediaType.startsWith('image/') && mediaType !== 'image/svg+xml';
    case 'svg':
      return mediaType === 'image/svg+xml';
    case 'data':
      return mediaType === 'application/json';
    case 'script':
      return mediaType === 'text/javascript';
    default:
      return false;
  }
}

/**
 * Reads the fonts and assets of an element from their URLs: each must be a
 * `data:` URL of base64 bytes of its asset's kind (`asset-url-invalid`, D78.2,
 * D94.3); one asset of `assetIds` or of an asset parameter (D104.5) at most
 * `MAX_CUSTOM_HTML_ASSET_BYTES` and
 * all of them together at most `MAX_CUSTOM_HTML_ELEMENT_BYTES`
 * (`custom-html-too-large`). Fonts count toward neither (D78).
 */
function elementAssets(
  node: CustomHtmlNode,
  assetUrls: AssetUrls,
  assets: readonly Pick<Asset, 'id' | 'type'>[],
): ElementAssets {
  const typeOf = new Map(assets.map(({ id, type }) => [id, type]));
  let total = 0;
  const read = (assetId: string, kind: string, type: Asset['type'] | undefined): string => {
    const url = assetUrls[assetId] ?? '';
    const match = DATA_URL.exec(url);
    if (
      match === null ||
      type === undefined ||
      (type !== 'font' && !fitsUrl(type, match[1] ?? ''))
    ) {
      throw new RenderError(
        'asset-url-invalid',
        `The ${kind} "${assetId}" of the Custom HTML element "${node.id}" needs a data: URL of base64 bytes${type === undefined || type === 'font' ? '' : ' of its media type'} (D78, D94.3).`,
      );
    }
    if (type === 'font') return url;
    const size = base64Bytes(match[2] ?? '');
    total += size;
    if (size > MAX_CUSTOM_HTML_ASSET_BYTES) {
      throw new RenderError(
        'custom-html-too-large',
        `The ${kind} "${assetId}" of the Custom HTML element "${node.id}" has ${String(size)} bytes; an asset of an element has at most ${String(MAX_CUSTOM_HTML_ASSET_BYTES)} (D94.3).`,
      );
    }
    return url;
  };
  const faces = node.fontAssetIds.map(
    (assetId) => `@font-face{font-family:"${assetId}";src:url("${read(assetId, 'font', 'font')}")}`,
  );
  const images: Record<string, string> = {};
  const data: Record<string, string> = {};
  const scripts: string[] = [];
  const types: Asset['type'][] = [];
  for (const assetId of elementAssetIds(node)) {
    const type = typeOf.get(assetId);
    const url = read(assetId, type === undefined ? 'asset' : `${type} asset`, type);
    if (type === 'data') data[assetId] = url;
    else if (type === 'script') scripts.push(url);
    else images[assetId] = url;
    if (type !== undefined) types.push(type);
  }
  if (total > MAX_CUSTOM_HTML_ELEMENT_BYTES) {
    throw new RenderError(
      'custom-html-too-large',
      `The assets of the Custom HTML element "${node.id}" have ${String(total)} bytes; an element has at most ${String(MAX_CUSTOM_HTML_ELEMENT_BYTES)} (D94.3).`,
    );
  }
  return { faces, images, data, scripts, types, bytes: total };
}

/**
 * The bytes of the assets of an element as D94.3 counts them, for the bound of
 * a page (D104.4); its URLs are read and refused as `shellHead` reads them.
 */
export function elementAssetBytes(
  node: CustomHtmlNode,
  assetUrls: AssetUrls,
  assets: readonly Pick<Asset, 'id' | 'type'>[] = [],
): number {
  return elementAssets(node, assetUrls, assets).bytes;
}

/**
 * The value of each parameter in the frame (D78, D94.4): a list is an array of
 * objects, one per item, of its fields by key.
 */
function parameterValues(node: CustomHtmlNode): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const parameter of node.parameters) {
    values[parameter.key] =
      parameter.type === 'list'
        ? parameter.value.map((item) => {
            const fields: Record<string, unknown> = {};
            for (const { key, value } of item) fields[key] = value;
            return fields;
          })
        : parameter.value;
  }
  return values;
}

/**
 * The rest of the shell's head (D78, D94.3): a face for every font of the
 * element, named by its asset ID, from its `data:` URL; the number and colour
 * parameters as custom properties of the root; the managed clock with the
 * parameters as `kadrion.parameters` (a list as a frozen array of frozen
 * objects, an asset parameter as its asset's ID), the image and SVG assets as
 * `kadrion.assets`, and the data assets
 * as `kadrion.data`, parsed in the frame and frozen to their leaves; and then
 * one script element per script asset, in the order of `assetIds`. A URL that
 * is no `data:` URL of base64 bytes of its kind is refused with
 * `asset-url-invalid`, and assets past the limits with `custom-html-too-large`.
 */
export function shellHead(
  node: CustomHtmlNode,
  assetUrls: AssetUrls,
  assets: readonly Pick<Asset, 'id' | 'type'>[] = [],
): string {
  return elementHead(node, elementAssets(node, assetUrls, assets));
}

function elementHead(node: CustomHtmlNode, read: ElementAssets): string {
  const properties = node.parameters
    .filter((parameter) => parameter.type === 'number' || parameter.type === 'color')
    .map(({ key, value }) => `--${key}:${String(value)}`);
  const style = [
    ...read.faces,
    ...(properties.length > 0 ? [`:root{${properties.join(';')}}`] : []),
  ];
  const script = managedClock(
    node.id,
    // The document ID, the last segment of the path, which no ID of a node contains (D104.4).
    node.id.slice(node.id.lastIndexOf('/') + 1),
    node.startUs,
    scriptJson(parameterValues(node)),
    scriptJson(node.fontAssetIds),
    scriptJson(read.images),
    scriptJson(read.data),
  );
  // Spelled so that the runtime build never holds the sequence that would end
  // the script element of the render page it is inlined in (D25.2).
  const tag = ['scr', 'ipt'].join('');
  // The attribute is spelled apart too: the render page holds no source attribute (D25.2).
  const source = ['sr', 'c='].join('');
  const libraries = read.scripts.map((url) => `<${tag} ${source}"${url}"></${tag}>`).join('');
  return `${style.length > 0 ? `<style>${style.join('')}</style>` : ''}<${tag}>${script}</${tag}>${libraries}</head>`;
}

/**
 * Set on a frame whose document was replaced after the shell loaded: a
 * navigation, a reload, or an error page (D23.9). It is never removed.
 */
export const NAVIGATED_ATTRIBUTE = 'data-kadrion-navigated';

/** The attributes of a mounted frame, sorted; anything else means the tree was altered. */
export const FRAME_ATTRIBUTES = 'sandbox,srcdoc,style';

/**
 * The `iframe` of one Custom HTML node. `sandbox` is set before `srcdoc`, and
 * both before the frame is attached: sandbox flags take effect when the frame
 * navigates, so a frame that loaded first would run unsandboxed.
 *
 * The frame hosts exactly one document, the shell: the first `load` is the
 * shell's, and every later one marks the frame with `NAVIGATED_ATTRIBUTE`
 * (D23.9). The listener is registered before any synchronization can register
 * its own, so it runs first.
 */
export function sandboxFrame(
  document: Document,
  node: CustomHtmlNode,
  assetUrls: AssetUrls,
  assets: readonly Pick<Asset, 'id' | 'type'>[] = [],
): HTMLIFrameElement {
  // A declared shadow root is refused before the frame exists: the shell could not
  // observe it, so a nested document in it would escape the lock (D95.2).
  if (declaresShadowRoot(node.html)) {
    throw new RenderError(
      'custom-html-refused',
      `The html of the Custom HTML element "${node.id}" declares a shadow root (shadowrootmode), which the sandbox refuses (D95.2).`,
    );
  }
  // The assets are read, and refused, before the frame exists (D94.3).
  const read = elementAssets(node, assetUrls, assets);
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', SANDBOX_TOKENS);
  frame.setAttribute(
    'srcdoc',
    `${sandboxShell(node.id, elementPolicy(read.types))}${elementHead(node, read)}${node.html}`,
  );
  const styles: Readonly<Record<string, string>> = {
    display: 'block',
    width: cssPixels(node.width),
    height: cssPixels(node.height),
    // Longhands, so that every CSS Object Model reads back the same declarations.
    'border-top-style': 'none',
    'border-right-style': 'none',
    'border-bottom-style': 'none',
    'border-left-style': 'none',
  };
  for (const [name, value] of Object.entries(styles)) frame.style.setProperty(name, value);
  const loads = { count: 0 };
  frame.addEventListener('load', () => {
    loads.count += 1;
    if (loads.count > 1) frame.setAttribute(NAVIGATED_ATTRIBUTE, '');
  });
  return frame;
}
