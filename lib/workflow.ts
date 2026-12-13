import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {calculate} from './math';
const algorithm = 'TOPSIS-vector/Borda-v2';
export async function capture(db:PoolClient,id:string){
 const session=(await db.query('SELECT id,title FROM decision_sessions WHERE id=$1',[id])).rows[0];
 const suppliers=(await db.query('SELECT s.id,s.name FROM suppliers s JOIN session_suppliers x ON x.supplier_id=s.id WHERE x.session_id=$1 ORDER BY s.id',[id])).rows;
 const links=(await db.query<{id:string;code:string;name:string;type:string;unit:string;scale_type:string;weight:string|null}>('SELECT c.id,c.code,c.name,c.type,c.unit,c.scale_type,x.weight FROM criteria c JOIN session_criteria x ON x.criterion_id=c.id WHERE x.session_id=$1 ORDER BY c.id',[id])).rows;
 const criteria=links.map(({id,code,name,type,unit,scale_type})=>({id,code,name,type,unit,scale_type}));
 const criterionWeights=links.map(link=>link.weight===null ? -1 : Number(link.weight));
 const ms=(await db.query('SELECT m.id,m.user_id,u.name,m.status FROM session_members m JOIN users u ON u.id=m.user_id WHERE m.session_id=$1 ORDER BY m.id',[id])).rows;
 const rs=(await db.query('SELECT member_id,supplier_id,criterion_id,value FROM ratings WHERE session_id=$1',[id])).rows;
 const ratings=new Map(rs.map(r=>[`${r.member_id}/${r.supplier_id}/${r.criterion_id}`,Number(r.value)]));
 const members=ms.map(m=>({...m,values:suppliers.map(s=>criteria.map(c=>ratings.get(`${m.id}/${s.id}/${c.id}`)??0))}));
 return {session,suppliers,criteria,criterionWeights,members};
}
export function fingerprint(input:unknown){return createHash('sha256').update(JSON.stringify(input)).digest('hex');}
async function ready(db:PoolClient,id:string){const input=await capture(db,id);if(input.members.some(m=>m.status!=='submitted'))throw Error('Semua DM harus submit sebelum kalkulasi.');return input;}
export async function run(db:PoolClient,id:string){const input=await ready(db,id);const output=calculate(input);const calcRun=Number((await db.query('SELECT coalesce(max(calc_run),0)+1 AS n FROM calculation_snapshots WHERE session_id=$1',[id])).rows[0].n);
 const payload={algorithm,policy:{criterionWeights:'one shared vector per session',borda:'sum equal DM votes; rank positions score n..1',ties:'absolute tolerance 1e-10; competition rank; average occupied Borda points',zeroDistance:0.5,averageCloseness:'unweighted descriptive mean'},input,fingerprint:fingerprint(input),steps:output};
 await db.query('INSERT INTO calculation_snapshots(session_id,calc_run,payload) VALUES($1,$2,$3)',[id,calcRun,JSON.stringify(payload)]);
 for(const t of output.topsis)for(const r of t.rows)await db.query('INSERT INTO topsis_results(session_id,member_id,supplier_id,d_plus,d_minus,closeness,rank,calc_run) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,t.member_id,r.supplier_id,r.d_plus,r.d_minus,r.closeness,r.rank,calcRun]);
 for(const r of output.borda)await db.query('INSERT INTO borda_results(session_id,supplier_id,points,avg_closeness,final_rank,calc_run) VALUES($1,$2,$3,$4,$5,$6)',[id,r.supplier_id,r.points,r.avg_closeness,r.final_rank,calcRun]);
 await db.query("UPDATE decision_sessions SET status='calculated' WHERE id=$1",[id]);return calcRun;
}
export async function finalize(db:PoolClient,id:string){const input=await ready(db,id);const snap=(await db.query('SELECT calc_run,payload FROM calculation_snapshots WHERE session_id=$1 ORDER BY calc_run DESC LIMIT 1',[id])).rows[0];if(snap?.payload.algorithm!==algorithm||snap.payload.fingerprint!==fingerprint(input))throw Error('Input berubah. Hitung ulang sebelum finalisasi.');
 const b=await db.query('SELECT count(*) n FROM borda_results WHERE session_id=$1 AND calc_run=$2',[id,snap.calc_run]);const t=await db.query('SELECT count(*) n FROM topsis_results WHERE session_id=$1 AND calc_run=$2',[id,snap.calc_run]);if(Number(b.rows[0].n)!==input.suppliers.length||Number(t.rows[0].n)!==input.suppliers.length*input.members.length)throw Error('Run terbaru tidak lengkap.');await db.query("UPDATE decision_sessions SET status='locked',finalized_at=now() WHERE id=$1",[id]);}
