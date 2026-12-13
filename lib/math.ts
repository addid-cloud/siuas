export type Input = {
  suppliers: {id:string;name:string}[];
  criteria: {id:string;type:string;[key:string]:unknown}[];
  criterionWeights: number[];
  members: {id:string;values:number[][]}[];
};

const near = (a:number,b:number) => Math.abs(a-b) <= 1e-10;

export function validateRatings(values:number[][], supplierCount:number, criterionCount:number) {
  if (values.length !== supplierCount || values.some(row =>
    row.length !== criterionCount || row.some(value => !Number.isFinite(value) || value <= 0)
  )) throw Error('Lengkapi nilai semua supplier untuk setiap kriteria.');
}

export function calculate({suppliers,criteria,criterionWeights,members}:Input) {
  const supplierCount = suppliers.length;
  if (supplierCount < 3 || criteria.length < 3 || members.length < 2) {
    throw Error('Minimal 3 supplier, 3 kriteria, 2 pengambil keputusan.');
  }
  const weightSum = criterionWeights.reduce((sum, weight) => sum + weight, 0);
  if (criterionWeights.length !== criteria.length || !Number.isFinite(weightSum) || weightSum <= 0 ||
    criterionWeights.some(weight => !Number.isFinite(weight) || weight < 0)) {
    throw Error('Lengkapi bobot kriteria dengan total bobot positif.');
  }
  const weights = criterionWeights.map(weight => weight / weightSum);

  const topsis = members.map(member => {
    validateRatings(member.values, supplierCount, criteria.length);
    const denominators = criteria.map((_,j) => Math.hypot(...member.values.map(row => row[j])));
    const normalized = member.values.map(row => row.map((value,j) => value / denominators[j]));
    const weighted = normalized.map(row => row.map((value,j) => value * weights[j]));
    const idealPlus = criteria.map((c,j) => (c.type==='benefit' ? Math.max : Math.min)(...weighted.map(row => row[j])));
    const idealMinus = criteria.map((c,j) => (c.type==='benefit' ? Math.min : Math.max)(...weighted.map(row => row[j])));
    const rows = weighted.map((row,i) => {
      const d_plus = Math.hypot(...row.map((value,j) => value - idealPlus[j]));
      const d_minus = Math.hypot(...row.map((value,j) => value - idealMinus[j]));
      return {supplier_id:suppliers[i].id,d_plus,d_minus,closeness:d_plus+d_minus===0 ? 0.5 : d_minus/(d_plus+d_minus),rank:0,borda:0};
    }).sort((a,b) => b.closeness-a.closeness || a.supplier_id.localeCompare(b.supplier_id));

    for (let start=0; start<supplierCount;) {
      let end = start + 1;
      while (end<supplierCount && near(rows[start].closeness,rows[end].closeness)) end++;
      const points = supplierCount - (start+end-1)/2;
      for (let i=start; i<end; i++) {
        rows[i].rank = start+1;
        rows[i].borda = points;
      }
      start = end;
    }
    return {member_id:member.id,weights,denominators,normalized,weighted,idealPlus,idealMinus,rows};
  });

  const borda = suppliers.map(supplier => {
    const rows = topsis.map(result => result.rows.find(row => row.supplier_id === supplier.id)!);
    return {
      supplier_id:supplier.id,
      points:rows.reduce((sum,row) => sum+row.borda,0),
      avg_closeness:rows.reduce((sum,row) => sum+row.closeness,0)/members.length,
      final_rank:0,
    };
  }).sort((a,b) => b.points-a.points || a.supplier_id.localeCompare(b.supplier_id));
  borda.forEach((row,i) => {
    row.final_rank = i>0 && near(row.points,borda[i-1].points) ? borda[i-1].final_rank : i+1;
  });
  return {topsis,borda};
}
