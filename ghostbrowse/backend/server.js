import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { chromium } from 'playwright';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

const app=express(), PORT=Number(process.env.PORT||3000), PASSWORD=process.env.GHOSTBROWSE_PASSWORD||'', ORIGIN=process.env.FRONTEND_ORIGIN||'';
const ALLOWED=(process.env.ALLOWED_HOSTS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
if(PASSWORD.length<20)throw Error('GHOSTBROWSE_PASSWORD must be at least 20 characters.');
if(!ORIGIN.startsWith('https://'))throw Error('FRONTEND_ORIGIN must be an exact HTTPS origin.');
app.disable('x-powered-by');if(process.env.TRUST_PROXY==='true')app.set('trust proxy',1);
app.use(helmet({crossOriginResourcePolicy:{policy:'cross-origin'},contentSecurityPolicy:false}));
app.use(cors({origin:ORIGIN,methods:['GET','POST'],allowedHeaders:['Content-Type','Authorization']}));
app.use(express.json({limit:'32kb'}));app.use('/api',rateLimit({windowMs:60000,limit:120,standardHeaders:true,legacyHeaders:false}));
const sessions=new Map(),MAX_TABS=5,MAX_SESSIONS=3,TTL=30*60*1000;
function equal(a,b){const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&timingSafeEqual(x,y)}
function privateIp(ip){if(net.isIPv4(ip)){const [a,b]=ip.split('.').map(Number);return a===10||a===127||a===0||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===100&&b>=64&&b<=127)||a>=224}if(net.isIPv6(ip)){const s=ip.toLowerCase();return s==='::'||s==='::1'||s.startsWith('fc')||s.startsWith('fd')||s.startsWith('fe80:')||s.startsWith('::ffff:127.')||s.startsWith('::ffff:10.')}return true}
async function validate(raw){let u;try{u=new URL(raw)}catch{throw Error('Ungültige URL.')}if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error('Nur HTTP(S)-URLs ohne eingebettete Zugangsdaten sind erlaubt.');const host=u.hostname.toLowerCase().replaceAll('[','').replaceAll(']','');if(!host||host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||host.endsWith('.internal'))throw Error('Lokale und interne Ziele sind gesperrt.');if(ALLOWED.length&&!ALLOWED.some(d=>host===d||host.endsWith('.'+d)))throw Error('Diese Domain ist nicht freigegeben.');const ips=net.isIP(host)?[{address:host}]:await dns.lookup(host,{all:true}).catch(()=>[]);if(!ips.length||ips.some(x=>privateIp(x.address)))throw Error('Private, lokale oder nicht auflösbare Zieladressen sind gesperrt.');return u.href}
async function guard(route){try{const u=route.request().url();if(/^(data|blob|about):/.test(u))return route.continue();await validate(u);return route.continue()}catch{return route.abort('blockedbyclient')}}
function list(s){return [...s.tabs.entries()].map(([id,t])=>({id,url:t.page.url(),title:t.title||'Neuer Tab'}))}
async function newTab(s){if(s.tabs.size>=MAX_TABS)throw Error('Maximal fünf Tabs erlaubt.');const page=await s.context.newPage();await page.route('**/*',guard);const id=randomBytes(8).toString('hex'),tab={page,title:'Neuer Tab'};page.on('framenavigated',async f=>{if(f===page.mainFrame())tab.title=await page.title().catch(()=>tab.title)});s.tabs.set(id,tab);s.active=id;return id}
async function close(token){const s=sessions.get(token);if(!s)return;sessions.delete(token);try{await s.browser.close()}catch{}}
function auth(req,res,next){const token=(req.headers.authorization||'').replace(/^Bearer\s+/i,'');const s=sessions.get(token);if(!s||Date.now()-s.last>TTL){if(s)close(token);return res.status(401).json({error:'Sitzung abgelaufen. Bitte erneut anmelden.'})}s.last=Date.now();req.s=s;req.token=token;next()}
app.post('/api/login',async(req,res)=>{if(!equal(req.body?.password||'',PASSWORD))return res.status(401).json({error:'Passwort falsch.'});if(sessions.size>=MAX_SESSIONS)return res.status(429).json({error:'Maximal drei Sitzungen gleichzeitig.'});try{const browser=await chromium.launch({headless:true,args:['--disable-dev-shm-usage','--no-sandbox']});const context=await browser.newContext({viewport:{width:1440,height:900}});const s={browser,context,tabs:new Map(),active:'',last:Date.now()};await newTab(s);const token=randomBytes(32).toString('hex');sessions.set(token,s);res.json({token,tabs:list(s),active:s.active})}catch{res.status(500).json({error:'Chromium konnte nicht gestartet werden.'})}});
app.use('/api',auth);
app.post('/api/tabs/new',async(req,res)=>{try{await newTab(req.s);res.json({tabs:list(req.s),active:req.s.active})}catch(e){res.status(400).json({error:e.message})}});
app.post('/api/navigate',async(req,res)=>{try{const url=await validate(req.body?.url||''),t=req.s.tabs.get(req.body?.tabId);if(!t)throw Error('Tab nicht gefunden.');await t.page.goto(url,{waitUntil:'domcontentloaded',timeout:25000});t.title=await t.page.title().catch(()=>url);req.s.active=req.body.tabId;res.json({url:t.page.url(),tabs:list(req.s)})}catch(e){res.status(400).json({error:e.message||'Navigation fehlgeschlagen.'})}});
app.post('/api/screenshot',async(req,res)=>{try{const t=req.s.tabs.get(req.body?.tabId);if(!t)throw Error('Tab nicht gefunden.');const image=await t.page.screenshot({type:'jpeg',quality:68,fullPage:false,animations:'disabled',timeout:12000});res.json({image:image.toString('base64')})}catch(e){res.status(400).json({error:e.message})}});
app.post('/api/click',async(req,res)=>{try{const t=req.s.tabs.get(req.body?.tabId);if(!t)throw Error('Tab nicht gefunden.');await t.page.mouse.click(Number(req.body.x),Number(req.body.y));res.json({ok:true})}catch(e){res.status(400).json({error:e.message})}});
app.post('/api/type',async(req,res)=>{try{const t=req.s.tabs.get(req.body?.tabId);if(!t)throw Error('Tab nicht gefunden.');await t.page.keyboard.type(String(req.body.text||'').slice(0,2000));res.json({ok:true})}catch(e){res.status(400).json({error:e.message})}});
app.post('/api/scroll',async(req,res)=>{try{const t=req.s.tabs.get(req.body?.tabId);if(!t)throw Error('Tab nicht gefunden.');await t.page.mouse.wheel(0,Math.max(-1200,Math.min(1200,Number(req.body.deltaY)||0)));res.json({ok:true})}catch(e){res.status(400).json({error:e.message})}});
for(const [name,method] of [['back','goBack'],['forward','goForward'],['reload','reload']])app.post('/api/'+name,async(req,res)=>{try{const t=req.s.tabs.get(req.body?.tabId);if(!t)throw Error('Tab nicht gefunden.');await t.page[method]({waitUntil:'domcontentloaded',timeout:15000}).catch(()=>{});res.json({ok:true})}catch(e){res.status(400).json({error:e.message})}});
app.post('/api/logout',async(req,res)=>{await close(req.token);res.json({ok:true})});app.get('/health',(_req,res)=>res.json({ok:true,service:'ghostbrowse'}));app.listen(PORT,'0.0.0.0',()=>console.log('GhostBrowse listening on '+PORT));
