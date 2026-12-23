// Read only teacher-forced reference-token attention. Prompt tokens do not
// describe sung words, and must not compete with them in the timing path.
export function referenceAttentionTimes(output,heads,prefix,count,frames) {
  const steps=output.cross_attentions;
  const rows=steps.reduce((n,step)=>n+step[0].dims[2],0);
  if(rows!==prefix+count)throw new Error('原词注意力长度不完整。');
  const matrix=Array.from({length:count},()=>new Float32Array(frames));
  for(const [layer,head] of heads){
    const attention=[];
    for(const step of steps){
      const tensor=step[layer],width=tensor.dims[3],queries=tensor.dims[2];
      for(let r=0;r<queries;r++)attention.push(tensor.data.subarray((head*queries+r)*width,(head*queries+r)*width+frames));
    }
    const mean=new Float32Array(frames),std=new Float32Array(frames);
    for(let f=0;f<frames;f++){
      for(const row of attention)mean[f]+=row[f]/rows;
      for(const row of attention)std[f]+=(row[f]-mean[f])**2/rows;
      std[f]=Math.sqrt(std[f]) || 1;
    }
    for(let r=0;r<count;r++){
      // Like the logits, each causal query predicts the following token.
      const row=attention[prefix-1+r],normalized=Float32Array.from(row,(v,f)=>(v-mean[f])/std[f]);
      for(let f=0;f<frames;f++){
        const neighborhood=[];
        for(let d=-3;d<=3;d++)neighborhood.push(normalized[Math.max(0,Math.min(frames-1,f+d))]);
        neighborhood.sort((a,b)=>a-b);matrix[r][f]+=neighborhood[3]/heads.length;
      }
    }
  }
  // Zero-cost boundary rows absorb silence before and after the supplied text.
  // Each actual text row must still be visited in order; no timing is interpolated.
  const n=count+2,m=frames+1,trace=new Uint8Array((n+1)*m);
  let previous=new Float64Array(m).fill(Infinity);previous[0]=0;
  for(let r=1;r<=n;r++){
    const current=new Float64Array(m).fill(Infinity);
    for(let f=1;f<m;f++){
      const diagonal=previous[f-1],up=previous[f],left=current[f-1];
      const direction=diagonal<=up && diagonal<=left?0:up<=left?1:2;
      trace[r*m+f]=direction;
      current[f]=(direction===0?diagonal:direction===1?up:left)-(r>1 && r<n?matrix[r-2][f-1]:0);
    }
    previous=current;
  }
  const times=new Array(count).fill(NaN);let r=n,f=frames;
  while(r>0 && f>0){
    if(r>1 && r<n)times[r-2]=(f-1)*.02;
    const direction=trace[r*m+f];if(direction===0){r--;f--;}else if(direction===1)r--;else f--;
  }
  if(times.some(t=>!Number.isFinite(t)))throw new Error('未找到全部原词的音频位置。');
  return times;
}
