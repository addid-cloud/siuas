import pg,{PoolClient} from 'pg';
const globalDb=globalThis as unknown as {pool?:pg.Pool};
export const pool=globalDb.pool??new pg.Pool({connectionString:process.env.DATABASE_URL,max:5,ssl:process.env.DATABASE_URL?.includes('localhost')?false:{rejectUnauthorized:true}});
if(process.env.NODE_ENV!=='production')globalDb.pool=pool;
export async function transaction<T>(fn:(db:PoolClient)=>Promise<T>):Promise<T>{const db=await pool.connect();try{await db.query('BEGIN');const r=await fn(db);await db.query('COMMIT');return r;}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}}
export async function audit(db:PoolClient,user:string,action:string,entity:string,id:string|null=null){await db.query('INSERT INTO audit_logs(user_id,action,entity,entity_id,detail) VALUES($1,$2,$3,$4,$5)',[user,action,entity,id,JSON.stringify({source:'supplier-web'})]);}
