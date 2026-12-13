import {cookies} from 'next/headers';
import {SignJWT,jwtVerify} from 'jose';
import {pool} from './db';
export type User={id:string;name:string;email:string;role:string;is_active:boolean};
const secret=()=>{if(!process.env.SESSION_SECRET||process.env.SESSION_SECRET.length<48)throw Error('Session secret belum dikonfigurasi');return new TextEncoder().encode(process.env.SESSION_SECRET);};
export async function token(id:string){return new SignJWT({}).setProtectedHeader({alg:'HS256'}).setSubject(id).setIssuer('siuas').setAudience('siuas-web').setIssuedAt().setExpirationTime('8h').sign(secret());}
export async function currentUser():Promise<User|null>{try{const value=(await cookies()).get('siuas_session')?.value;if(!value)return null;const {payload}=await jwtVerify(value,secret(),{issuer:'siuas',audience:'siuas-web',algorithms:['HS256']});const r=await pool.query('SELECT id,name,email,role,is_active FROM users WHERE id=$1 AND is_active=true',[payload.sub]);return r.rows[0]??null;}catch{return null;}}
export function manager(u:User){return ['admin','moderator'].includes(u.role);}
export function cookieOptions(){return {httpOnly:true,sameSite:'strict' as const,secure:process.env.APP_ORIGIN?.startsWith('https://')??false,path:'/',maxAge:8*60*60};}
