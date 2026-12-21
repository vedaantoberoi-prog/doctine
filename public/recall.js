// The transcript stays intact. Budget the model input separately in UTF-8 bytes,
// including room for role delimiters, the system prompt, report and reply.
globalThis.ChatRecall=(()=>{
 const enc=new TextEncoder()
 const bytes=x=>enc.encode(x).length
 const terms=s=>new Set(s.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)||[])
 function pack(history,question='',fields=[]){
   let left=Math.max(3000,20200-bytes(question)-bytes(JSON.stringify(fields)))
   const entries=history.map(([q,a],i)=>({i,q,a,size:bytes(q)+bytes(a)+48}))
   if(entries.reduce((sum,e)=>sum+e.size,0)<=left)return {history}
   const query=terms(question)
   const counts=new Map()
   for(const e of entries){
     e.words=terms(e.q+' '+e.a)
     for(const word of e.words)counts.set(word,(counts.get(word)||0)+1)
   }
   const ref=question.match(/(?:turn|exchange|message|question)\s*#?\s*(\d+)/i)
   const n=entries.length
   for(const e of entries){
     let score=0
     for(const w of e.words)if(query.has(w))score+=Math.log(1+n/counts.get(w))
     e.score=score+e.i/n+(e.i===0?6:0)+(e.i>=n-3?4:0)
     if(e.i===n-1)e.score+=1000
     if((ref&&+ref[1]===e.i+1)||(!e.i&&/\b(first|start|beginning)\b/i.test(question)))e.score+=2000
   }
   const keep=[]
   for(const e of entries.sort((a,b)=>b.score-a.score)){
     if(e.size>left)continue
     keep.push(e);left-=e.size
   }
   keep.sort((a,b)=>a.i-b.i)
   return {history:keep.map(e=>history[e.i]),positions:keep.map(e=>e.i+1),total:n}
 }
 return {pack}
})()
