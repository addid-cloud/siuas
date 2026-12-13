import {test} from 'node:test';import assert from 'node:assert/strict';import {calculate, type Input} from '../lib/math';
const fixture=():Input=>({suppliers:['a','b','c'].map(id=>({id,name:id})),criteria:['x','y','z'].map(id=>({id,type:'benefit'})),criterionWeights:[1,1,1],members:['m','n'].map(id=>({id,values:[[1,1,1],[1,1,1],[1,1,1]]}))});
test('all identical inputs give 0.5 closeness and average tied Borda points',()=>{const r=calculate(fixture());assert.ok(r.topsis.every(t=>t.rows.every(x=>x.closeness===0.5&&x.rank===1&&x.borda===2)));assert.ok(r.borda.every(x=>x.points===4&&x.final_rank===1));});
test('rejects zero weight sum, missing cells, nonfinite and insufficient participation',()=>{for(const change of [(x:Input)=>x.criterionWeights=[0,0,0],(x:Input)=>x.members[0].values[0]=[],(x:Input)=>x.criterionWeights[0]=NaN,(x:Input)=>x.suppliers.pop()]){const x=fixture();change(x);assert.throws(()=>calculate(x));}});
test('four suppliers receive 4 to 1 points and each DM contributes equally',()=>{
 const input=fixture();
 input.suppliers.push({id:'d',name:'d'});
 input.members[0].values=[[1,1,1],[2,2,2],[3,3,3],[4,4,4]];
 input.members[1].values=[[4,4,4],[3,3,3],[2,2,2],[1,1,1]];
 const result=calculate(input);
 assert.deepEqual(result.topsis[0].rows.map(x=>x.borda),[4,3,2,1]);
 assert.deepEqual(result.borda.map(x=>[x.points,x.final_rank]),[[5,1],[5,1],[5,1],[5,1]]);
});
