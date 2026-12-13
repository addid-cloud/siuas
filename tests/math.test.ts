import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculate} from '../lib/math';
test('independent ideal fixture ranks benefit high / cost low',()=>{
 const r=calculate({suppliers:[{id:'a',name:'A'},{id:'b',name:'B'},{id:'c',name:'C'}],criteria:[{id:'x',type:'benefit'},{id:'y',type:'cost'},{id:'z',type:'benefit'}],criterionWeights:[2,1,1],members:[{id:'m',values:[[1,3,1],[2,2,2],[3,1,3]]},{id:'n',values:[[1,3,1],[2,2,2],[3,1,3]]}]});
 assert.deepEqual(r.borda.map(x=>x.supplier_id),['c','b','a']);
 assert.ok(Math.abs(r.topsis[0].rows.find(x=>x.supplier_id==='b')!.closeness-0.5)<1e-10);
 for(const dm of r.topsis){
  assert.deepEqual(dm.weights,[0.5,0.25,0.25]);
  assert.deepEqual(dm.rows.map(x=>x.borda),[3,2,1]);
 }
 assert.deepEqual(r.borda.map(x=>x.points),[6,4,2]);
});
