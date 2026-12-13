import {NextRequest,NextResponse} from 'next/server';
import {z} from 'zod';import bcrypt from 'bcryptjs';
import {pool,transaction,audit} from '@/lib/db';import {currentUser,manager,token,cookieOptions} from '@/lib/auth';import {capture,run,finalize} from '@/lib/workflow';import {validateRatings} from '@/lib/math';
export const runtime='nodejs';
const uuid=z.uuid(),text=(n:number)=>z.string().trim().min(1).max(n),optional=z.string().trim().max(2000).default('');
const account=z.object({name:text(100),email:z.email().max(150).transform(s=>s.toLowerCase()),password:z.string().min(12).max(72),role:z.enum(['admin','moderator','dm','viewer']).default('dm')});
const criterionWeights=z.array(z.object({criterion_id:uuid,weight:z.number().min(0).max(9999.9999).multipleOf(0.0001)})).max(30)
 .refine(weights=>new Set(weights.map(w=>w.criterion_id)).size===weights.length,'Pilihan kriteria duplikat.')
 .refine(weights=>!weights.length||weights.some(w=>w.weight>0),'Total bobot kriteria harus positif.');
const attempts=new Map<string,{n:number;until:number}>();
function throttle(key:string){const now=Date.now(),v=attempts.get(key);if(v&&v.until>now){if(v.n>=10)throw Error('Terlalu banyak percobaan. Coba lagi 15 menit.');v.n++;}else attempts.set(key,{n:1,until:now+900000});if(attempts.size>5000)for(const [k,v]of attempts)if(v.until<now)attempts.delete(k);}
export async function POST(req:NextRequest){try{
 const origin=req.headers.get('origin');if(!origin||origin!==process.env.APP_ORIGIN)return NextResponse.json({error:'Origin tidak diizinkan.'},{status:403});
 if(!req.headers.get('content-type')?.includes('application/json'))return NextResponse.json({error:'JSON diperlukan.'},{status:415});
 const body=await req.text();if(body.length>250000)return NextResponse.json({error:'Payload terlalu besar.'},{status:413});
 const data=JSON.parse(body);const action=text(40).parse(data.action);
 if(action==='bootstrap'||action==='login'){
 throttle((req.headers.get('x-forwarded-for')??'local')+':'+action);
 let id:string;
 if(action==='bootstrap'){const a=account.parse(data);const hash=await bcrypt.hash(a.password,12);id=await transaction(async db=>{await db.query('SELECT pg_advisory_xact_lock(173451,82011)');if(Number((await db.query('SELECT count(*) n FROM users')).rows[0].n)>0)throw Error('Admin awal sudah dibuat. Silakan masuk.');const r=await db.query("INSERT INTO users(name,email,password_hash,role,is_active) VALUES($1,$2,$3,'admin',true) RETURNING id",[a.name,a.email,hash]);await audit(db,r.rows[0].id,'bootstrap','users',r.rows[0].id);return r.rows[0].id;});}
 else {const a=z.object({email:z.email().transform(s=>s.toLowerCase()),password:z.string().min(1).max(72)}).parse(data);const u=(await pool.query('SELECT id,password_hash,is_active FROM users WHERE email=$1',[a.email])).rows[0];if(!u||!u.is_active||!await bcrypt.compare(a.password,u.password_hash))return NextResponse.json({error:'Email atau kata sandi salah.'},{status:401});id=u.id;}
 const res=NextResponse.json({ok:true});res.cookies.set('siuas_session',await token(id),cookieOptions());return res;
 }
 const user=await currentUser();if(!user)return NextResponse.json({error:'Silakan masuk.'},{status:401});
 if(action==='logout'){const res=NextResponse.json({ok:true});res.cookies.set('siuas_session','',{...cookieOptions(),maxAge:0});return res;}
 const result=await transaction(async db=>{
 if(action==='user'){if(user.role!=='admin')throw Error('Hanya admin yang dapat mengelola akun.');const a=account.parse(data);const r=await db.query('INSERT INTO users(name,email,password_hash,role,is_active) VALUES($1,$2,$3,$4,true) RETURNING id',[a.name,a.email,await bcrypt.hash(a.password,12),a.role]);await audit(db,user.id,'create','users',r.rows[0].id);return {id:r.rows[0].id};}
 if(action==='user-active'){if(user.role!=='admin')throw Error('Hanya admin.');const id=uuid.parse(data.id);if(id===user.id)throw Error('Tidak dapat menonaktifkan akun sendiri.');await db.query('UPDATE users SET is_active=$2 WHERE id=$1',[id,z.boolean().parse(data.is_active)]);await audit(db,user.id,'active','users',id);return {};}
 if(['supplier','supplier-active','criterion','session','configure','set-weights','open','calculate','finalize','reopen'].includes(action)&&!manager(user))throw Error('Akses moderator diperlukan.');
 if(action==='supplier'){const a=z.object({id:uuid.optional(),name:text(150),contact:z.string().max(100).default(''),address:optional,materials:optional}).parse(data);const r=a.id?await db.query('UPDATE suppliers SET name=$2,contact=$3,address=$4,materials=$5 WHERE id=$1 RETURNING id',[a.id,a.name,a.contact,a.address,a.materials]):await db.query('INSERT INTO suppliers(name,contact,address,materials,is_active) VALUES($1,$2,$3,$4,true) RETURNING id',[a.name,a.contact,a.address,a.materials]);await audit(db,user.id,'save','suppliers',r.rows[0].id);return {};}
 if(action==='supplier-active'){const id=uuid.parse(data.id);await db.query('UPDATE suppliers SET is_active=$2 WHERE id=$1',[id,z.boolean().parse(data.is_active)]);await audit(db,user.id,'active','suppliers',id);return {};}
 if(action==='criterion'){const a=z.object({id:uuid.optional(),code:text(10),name:text(100),type:z.enum(['benefit','cost']),unit:z.string().max(30).default(''),scale_type:z.enum(['ratio','ordinal']),description:optional,is_active:z.boolean().default(true)}).parse(data);const r=a.id?await db.query('UPDATE criteria SET code=$2,name=$3,type=$4,unit=$5,scale_type=$6,description=$7,is_active=$8 WHERE id=$1 RETURNING id',[a.id,a.code,a.name,a.type,a.unit,a.scale_type,a.description,a.is_active]):await db.query('INSERT INTO criteria(code,name,type,unit,scale_type,description,is_active) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',[a.code,a.name,a.type,a.unit,a.scale_type,a.description,a.is_active]);await audit(db,user.id,'save','criteria',r.rows[0].id);return {};}
 if(action==='session'){const a=z.object({title:text(200),description:optional,deadline:z.iso.datetime({offset:true}).nullable().default(null)}).parse(data);const r=await db.query("INSERT INTO decision_sessions(title,description,deadline,created_by,status) VALUES($1,$2,$3,$4,'draft') RETURNING id",[a.title,a.description,a.deadline,user.id]);await audit(db,user.id,'create','decision_sessions',r.rows[0].id);return {id:r.rows[0].id};}
 const id=uuid.parse(data.session_id);const session=(await db.query('SELECT * FROM decision_sessions WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!session)throw Error('Sesi tidak ditemukan.');if(session.status==='locked')throw Error('Sesi final tidak dapat diubah.');
 if(action==='configure'){
  if(session.status!=='draft')throw Error('Konfigurasi hanya pada draft.');
  const a=z.object({suppliers:z.array(uuid).max(100),criteria:criterionWeights}).parse(data);
  if(new Set(a.suppliers).size!==a.suppliers.length)throw Error('Pilihan supplier duplikat.');
  await db.query('DELETE FROM session_suppliers WHERE session_id=$1',[id]);
  await db.query('DELETE FROM session_criteria WHERE session_id=$1',[id]);
  for(const supplierId of a.suppliers){
   const result=await db.query('INSERT INTO session_suppliers(session_id,supplier_id) SELECT $1,id FROM suppliers WHERE id=$2 AND is_active',[id,supplierId]);
   if(!result.rowCount)throw Error('Supplier tidak aktif.');
  }
  for(const criterion of a.criteria){
   const result=await db.query('INSERT INTO session_criteria(session_id,criterion_id,weight) SELECT $1,id,$3 FROM criteria WHERE id=$2 AND is_active',[id,criterion.criterion_id,criterion.weight]);
   if(!result.rowCount)throw Error('Kriteria tidak aktif.');
  }
 }else if(action==='set-weights'){
  if(!['open','calculated'].includes(session.status))throw Error('Gunakan konfigurasi sesi untuk mengisi bobot kriteria.');
  const links=(await db.query('SELECT criterion_id,weight FROM session_criteria WHERE session_id=$1',[id])).rows;
  if(links.every(link=>link.weight!==null))throw Error('Bobot kriteria sesi sudah ditetapkan.');
  const weights=criterionWeights.parse(data.criteria);
  if(weights.length!==links.length||weights.some(w=>!links.some(link=>link.criterion_id===w.criterion_id)))throw Error('Isi bobot untuk setiap kriteria sesi.');
  for(const w of weights)await db.query('UPDATE session_criteria SET weight=$3 WHERE session_id=$1 AND criterion_id=$2',[id,w.criterion_id,w.weight]);
  await db.query("UPDATE decision_sessions SET status='open' WHERE id=$1",[id]);
 }else if(action==='open'){
  if(session.status!=='draft')throw Error('Hanya draft dapat dibuka.');
  const input=await capture(db,id);
  if(input.suppliers.length<3||input.criteria.length<3)throw Error('Pilih minimal 3 supplier dan 3 kriteria.');
  if(input.criterionWeights.some(weight=>weight<0)||!input.criterionWeights.some(weight=>weight>0))throw Error('Lengkapi bobot kriteria dengan total bobot positif.');
  await db.query('DELETE FROM session_members WHERE session_id=$1',[id]);
  const participants=await db.query("INSERT INTO session_members(session_id,user_id) SELECT $1,id FROM users WHERE is_active AND role='dm' ORDER BY id",[id]);
  if((participants.rowCount??0)<2)throw Error('Diperlukan minimal 2 akun DM aktif.');
  await db.query("UPDATE decision_sessions SET status='open' WHERE id=$1",[id]);
 }else if(action==='reopen'){if(!['open','calculated'].includes(session.status))throw Error('Sesi belum dibuka.');const mid=uuid.parse(data.member_id);await db.query("UPDATE session_members SET status='draft',submitted_at=null WHERE id=$1 AND session_id=$2",[mid,id]);await db.query("UPDATE decision_sessions SET status='open' WHERE id=$1",[id]);
 }else if(action==='input'||action==='submit'){if(session.status!=='open')throw Error('Input hanya saat sesi open.');if(session.deadline&&new Date(session.deadline)<new Date())throw Error('Batas waktu sesi telah lewat.');const member=(await db.query('SELECT * FROM session_members WHERE session_id=$1 AND user_id=$2',[id,user.id])).rows[0];if(!member||user.role==='viewer')throw Error('Anda bukan DM sesi ini.');if(member.status==='submitted')throw Error('Input sudah disubmit. Minta moderator membuka kembali.');
 if(action==='input'){const a=z.object({ratings:z.array(z.object({supplier_id:uuid,criterion_id:uuid,value:z.number().finite().positive().max(9999999999.9999)})).max(3000)}).parse(data);
 for(const r of a.ratings)await db.query('INSERT INTO ratings(session_id,member_id,supplier_id,criterion_id,value) VALUES($1,$2,$3,$4,$5) ON CONFLICT(member_id,supplier_id,criterion_id) DO UPDATE SET value=excluded.value',[id,member.id,r.supplier_id,r.criterion_id,r.value]);await db.query("UPDATE session_members SET status='draft' WHERE id=$1",[member.id]);
 }else {const i=await capture(db,id);const own=i.members.find(m=>m.id===member.id)!;validateRatings(own.values,i.suppliers.length,i.criteria.length);if(i.members.length<2)throw Error('Minimal dua DM.');await db.query("UPDATE session_members SET status='submitted',submitted_at=now() WHERE id=$1",[member.id]);}
 }else if(action==='calculate'){if(!['open','calculated'].includes(session.status))throw Error('Sesi belum dibuka.');await run(db,id);
 }else if(action==='finalize'){if(session.status!=='calculated')throw Error('Hitung ulang sebelum finalisasi.');await finalize(db,id);
 }else throw Error('Operasi tidak dikenal.');
 await audit(db,user.id,action,'decision_sessions',id);return {};
 });return NextResponse.json({ok:true,...result});
 }catch(error){if(error instanceof z.ZodError)return NextResponse.json({error:error.issues.map(i=>i.path.join('.')+': '+i.message).join('; ')},{status:400});const e=error as Error&{code?:string};const messages:Record<string,string>={'23505':'Data sudah ada. Gunakan email/kode unik.','23503':'Referensi tidak valid atau data sedang digunakan.','23514':'Data melanggar kebijakan: periksa skala ordinal 1–5, definisi kriteria terpakai, atau status sesi.','40001':'Transaksi bersamaan. Silakan ulangi.','40P01':'Transaksi bersamaan. Silakan ulangi.'};return NextResponse.json({error:e.code?messages[e.code]??'Database tidak dapat menyelesaikan operasi.':e.message},{status:400});}}
