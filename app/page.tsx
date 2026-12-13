import {currentUser} from '@/lib/auth';import {pool} from '@/lib/db';import {loadData} from '@/lib/data';import {AuthScreen} from '@/components/auth-screen';import {Workspace} from '@/components/workspace';
export const dynamic='force-dynamic';
export default async function Page(){const user=await currentUser();if(!user){const n=(await pool.query('SELECT count(*) n FROM users')).rows[0].n;return <AuthScreen bootstrap={Number(n)===0}/>;}const data=await loadData(user);return <Workspace user={user} data={JSON.parse(JSON.stringify(data))}/>;}
