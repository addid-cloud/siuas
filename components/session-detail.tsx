'use client';
import {useState,type FormEvent} from 'react';
import type {AppData} from '@/lib/data';
import type {User} from '@/lib/auth';
import {Action,Empty,mutate} from './controls';

export function SessionDetail({data,user,session:s,back}:{data:AppData;user:User;session:AppData['sessions'][number];back:()=>void}) {
  const manage = ['admin','moderator'].includes(user.role);
  const suppliers = data.suppliers.filter(a => data.links.some(x => x.session_id===s.id && x.supplier_id===a.id));
  const criterionLinks = data.criterionLinks.filter(link => link.session_id===s.id);
  const criteria = data.criteria.filter(c => criterionLinks.some(link => link.criterion_id===c.id));
  const weights = new Map<string,string|null>(criterionLinks.map(link => [link.criterion_id,link.weight]));
  const members = data.members.filter(m => m.session_id===s.id);
  const own = members.find(m => m.user_id===user.id);
  const draft = s.status==='draft';
  const activeDmCount = data.users.filter(u => u.is_active && u.role==='dm').length;
  const needsSharedWeights = ['open','calculated'].includes(s.status) && criterionLinks.some(link => link.weight===null);
  const runs = data.snapshots.filter(r => r.session_id===s.id);
  const [run,setRun] = useState(runs[0]?.calc_run??0);
  const snapshot = runs.find(r => r.calc_run===Number(run));
  const ranking = data.borda.filter(r => r.session_id===s.id && r.calc_run===Number(run));

  return <>
    <button className="back" onClick={back}>← Daftar sesi</button>
    <div className="session-strip">
      <span className={'status '+s.status}>{s.status}</span>
      <span>{suppliers.length} supplier / {criteria.length} kriteria / {draft ? activeDmCount : members.length} DM</span>
      {s.deadline&&<span>Batas: {new Date(s.deadline).toLocaleString('id-ID')}</span>}
    </div>
    <p>{s.description}</p>
    {manage&&<div className="actions">
      {draft&&<Action action="open" session_id={s.id}>Buka penilaian →</Action>}
      {!needsSharedWeights&&['open','calculated'].includes(s.status)&&<Action action="calculate" session_id={s.id}>Hitung TOPSIS + Borda</Action>}
      {!needsSharedWeights&&s.status==='calculated'&&<Action action="finalize" session_id={s.id}>Finalisasi keputusan</Action>}
      {s.status==='locked'&&<span className="notice">Keputusan final. Penilaian dan hasil telah dikunci.</span>}
    </div>}
    {manage&&(draft||needsSharedWeights)&&<details className="editor" open>
      <summary>{draft ? 'Konfigurasi cakupan sesi' : 'Tetapkan bobot kriteria sesi'}</summary>
      <Configuration data={data} sessionId={s.id} weights={weights} draft={draft} activeDmCount={activeDmCount}/>
    </details>}
    {!draft&&<section>
      <div className="section-heading"><h2>Kesiapan pengambil keputusan</h2><span>{members.filter(m => m.status==='submitted').length} / {members.length} submit</span></div>
      {members.length ? <div className="table-wrap"><table>
        <thead><tr><th>Anggota</th><th>Status</th>{manage&&<th>Aksi</th>}</tr></thead>
        <tbody>{members.map(m => <tr key={m.id}>
          <td><strong>{m.name}</strong>{m.user_id===user.id&&<small>Anda</small>}</td>
          <td><span className={'status '+(m.status==='submitted' ? 'calculated' : 'draft')}>{m.status}</span></td>
          {manage&&<td>{m.status==='submitted'&&s.status!=='locked'&&<Action action="reopen" session_id={s.id} member_id={m.id}>Buka ulang input</Action>}</td>}
        </tr>)}</tbody>
      </table></div> : <Empty title="Belum ada anggota">Penilaian memerlukan anggota DM.</Empty>}
    </section>}
    {own&&!draft&&<section>
      <div className="section-heading"><h2>Penilaian Anda</h2><span>Nilai aktual / ordinal 1–5</span></div>
      <RatingGrid data={data} sessionId={s.id} memberId={own.id} suppliers={suppliers} criteria={criteria} weights={weights} disabled={s.status!=='open'||own.status==='submitted'}/>
    </section>}
    <section>
      <div className="section-heading"><h2>Hasil agregasi</h2>{runs.length>0&&<label className="inline-label">Versi<select aria-label="Versi hasil" value={run} onChange={e=>setRun(Number(e.target.value))}>{runs.map(r=><option key={r.calc_run} value={r.calc_run}>Run #{r.calc_run} · {new Date(r.created_at).toLocaleDateString('id-ID')}{r.calc_run===runs[0].calc_run?' (terbaru)':''}</option>)}</select></label>}</div>
      {snapshot&&ranking.length ? <>
        <div className="notice">{s.status==='open'||needsSharedWeights ? 'Hasil ini berasal dari perhitungan sebelumnya.' : s.status==='locked' ? 'Keputusan final.' : 'Tinjau hasil sebelum finalisasi.'} <a href={`/api/export?session=${s.id}&run=${run}`}>Unduh CSV ↗</a></div>
        <div className="table-wrap"><table><thead><tr><th>Peringkat</th><th>Supplier saat perhitungan</th><th>Poin Borda</th><th>Rata-rata closeness</th></tr></thead><tbody>{ranking.map(r=><tr key={r.id} className={r.final_rank===1?'winner':''}><td><span className="rank">{r.final_rank.toString().padStart(2,'0')}</span></td><td><strong>{snapshot.payload.input.suppliers.find((x:{id:string;name:string})=>x.id===r.supplier_id)?.name??r.supplier_id}</strong></td><td>{Number(r.points).toFixed(4)}</td><td>{Number(r.avg_closeness).toFixed(8)}</td></tr>)}</tbody></table></div>
        <details className="snapshot"><summary>Langkah TOPSIS, input asli & kebijakan tie</summary><p>Normalisasi vektor → normalisasi bobot → matriks berbobot → solusi ideal benefit/cost → jarak Euclidean → closeness → Borda. Tie memakai rata-rata poin posisi; denominator jarak nol menghasilkan 0,5.</p><pre>{JSON.stringify(snapshot.payload,null,2)}</pre></details>
      </> : <Empty title="Belum ada hasil perhitungan">Hasil muncul setelah semua DM mengirim penilaian lengkap dan moderator menjalankan kalkulasi.</Empty>}
    </section>
  </>;
}

function Configuration({data,sessionId,weights,draft,activeDmCount}:{data:AppData;sessionId:string;weights:Map<string,string|null>;draft:boolean;activeDmCount:number}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [selected,setSelected] = useState(() => Array.from(weights.keys()));
  const criteria = data.criteria.filter(c => draft ? c.is_active : weights.has(c.id));

  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const fd = new FormData(e.currentTarget);
    const criterionWeights = criteria.filter(c => selected.includes(c.id)).map(c => ({criterion_id:c.id,weight:Number(fd.get('w_'+c.id))}));
    try {
      await mutate({action:draft ? 'configure' : 'set-weights',session_id:sessionId,suppliers:fd.getAll('supplier'),criteria:criterionWeights});
      location.reload();
    } catch(error) {
      setError((error as Error).message);
      setBusy(false);
    }
  }

  return <form onSubmit={submit}>
    {draft&&<p>{activeDmCount} akun DM aktif. Semua DM aktif otomatis menilai setiap supplier saat sesi dibuka. Minimal 2 DM.</p>}
    {!draft&&<p>Tetapkan satu set bobot untuk menghitung ulang sesi ini. Nilai supplier yang sudah tersimpan dapat langsung digunakan.</p>}
    <div className={draft ? 'config-columns' : undefined}>
      {draft&&<fieldset><legend>Supplier aktif (min. 3)</legend>{data.suppliers.filter(s => s.is_active).map(s => <label className="check" key={s.id}><input type="checkbox" name="supplier" value={s.id} defaultChecked={data.links.some(x => x.session_id===sessionId&&x.supplier_id===s.id)}/>{s.name}</label>)}</fieldset>}
      <fieldset>
        <legend>{draft ? 'Kriteria dan bobot (min. 3)' : 'Bobot kriteria'}</legend>
        <p className="fine">Setiap kriteria memakai bobot yang sama untuk semua supplier dan DM.</p>
        {criteria.map(c => <div key={c.id} className="criterion-choice">
          {draft ? <label className="check"><input type="checkbox" checked={selected.includes(c.id)} onChange={e => setSelected(e.target.checked ? [...selected,c.id] : selected.filter(id => id!==c.id))}/>{c.code} · {c.name}</label> : <label htmlFor={'w_'+c.id}>{c.code} · {c.name}</label>}
          <input id={'w_'+c.id} aria-label={'Bobot '+c.code} type="number" name={'w_'+c.id} min="0" max="9999.9999" step="0.0001" defaultValue={weights.get(c.id)??(draft ? 1 : '')} required disabled={!selected.includes(c.id)}/>
        </div>)}
      </fieldset>
    </div>
    {error&&<p className="error" role="alert">{error}</p>}
    <button className="primary" disabled={busy}>{busy ? 'Menyimpan…' : draft ? 'Simpan konfigurasi' : 'Simpan bobot kriteria'}</button>
  </form>;
}

function RatingGrid({data,sessionId,memberId,suppliers,criteria,weights,disabled}:{data:AppData;sessionId:string;memberId:string;suppliers:AppData['suppliers'];criteria:AppData['criteria'];weights:Map<string,string|null>;disabled:boolean}) {
  const [error,setError] = useState('');
  const [saved,setSaved] = useState(false);
  const [busy,setBusy] = useState(false);
  async function save(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setSaved(false);
    const fd = new FormData(e.currentTarget);
    const ratings = suppliers.flatMap(s => criteria.filter(c => fd.get('r_'+s.id+'_'+c.id)!=='').map(c => ({supplier_id:s.id,criterion_id:c.id,value:Number(fd.get('r_'+s.id+'_'+c.id))})));
    try {
      await mutate({action:'input',session_id:sessionId,ratings});
      setSaved(true);
    } catch(error) {
      setError((error as Error).message);
    }
    setBusy(false);
  }
  return <>
    <form onSubmit={save} onChange={()=>setSaved(false)}>
      <div className="table-wrap"><table className="rating-table">
        <thead><tr><th>Supplier / kriteria</th>{criteria.map(c => <th key={c.id}>
          {c.code} · {c.name}<small>{c.type} / {c.unit}</small>
          {weights.get(c.id)!=null&&<small>Bobot {Number(weights.get(c.id)).toLocaleString('id-ID',{maximumFractionDigits:4})}</small>}
        </th>)}</tr></thead>
        <tbody>{suppliers.map(s => <tr key={s.id}><th>{s.name}</th>{criteria.map(c => <td key={c.id}>
          <input aria-label={s.name+' '+c.code} name={'r_'+s.id+'_'+c.id} type="number" disabled={disabled} min={c.scale_type==='ordinal'?'1':'0.0001'} max={c.scale_type==='ordinal'?'5':'9999999999.9999'} step={c.scale_type==='ordinal'?'1':'0.0001'} defaultValue={data.ratings.find(r=>r.member_id===memberId&&r.supplier_id===s.id&&r.criterion_id===c.id)?.value??''}/>
        </td>)}</tr>)}</tbody>
      </table></div>
      {error&&<p className="error" role="alert">{error}</p>}
      {saved&&<p className="success" role="status">Penilaian tersimpan.</p>}
      {!disabled&&<button className="primary" disabled={busy}>{busy?'Menyimpan…':'Simpan penilaian'}</button>}
    </form>
    {!disabled&&<div className="submit-row"><p>Simpan setiap perubahan sebelum mengirim penilaian.</p><Action action="submit" session_id={sessionId}>Validasi & submit</Action></div>}
    {disabled&&<p className="fine">Input hanya-baca. Untuk revisi, minta moderator membuka ulang penilaian.</p>}
  </>;
}
