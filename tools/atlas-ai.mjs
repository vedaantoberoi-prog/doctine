// Bundled into the direct-upload staging worker. Never accepts chat, files or records.
const atlasHost = 'anatomy9.doctine-staging.pages.dev'
const atlasModel = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
const atlasQuestions = [
  'What does this structure do? Explain one mechanism clearly.',
  'Where is this structure? Describe its position and two nearby structures.',
  'How does it work with another structure? Give a concrete example.',
  'Which parts or layers make up this structure, and how do they differ?'
]
const atlasNames = new Set(['Heart','Lungs','brain','Blood flow','Arteries','Veins',/*ATLAS_NAMES*/])
const pendingAtlas = new Map()
async function answerAtlas(request,env,ctx) {
  const url=new URL(request.url)
  const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}})
  const fail=(error,status)=>json({error},status)
  if(url.hostname!==atlasHost || request.method!=='POST' || request.headers.get('origin')!==url.origin)
    return fail('preview_only',403)
  if(!request.headers.get('content-type')?.startsWith('application/json') ||
    Number(request.headers.get('content-length'))>512)
    return fail('invalid',400)
  const raw=await request.text()
  let body
  try { if(raw.length<=512)body=JSON.parse(raw) } catch { return fail('invalid',400) }
  if(!body || Object.keys(body).length!==2 || !atlasNames.has(body.topic) ||
    !Number.isInteger(body.question) || !atlasQuestions[body.question])return fail('invalid',400)
  if(!env.DOCTINE_ATLAS_AI)return fail('unavailable',503)
  const {topic,question}=body
  // Shared cache keys depend only on public atlas entries and fixed prompts.
  const key=url.origin+'/__atlas/v1/'+encodeURIComponent(topic)+'/'+question
  const cache=caches.default
  const hit=await cache.match(key).catch(()=>null)
  if(hit)return json({...await hit.json(),cached:true})
  try {
    if(!pendingAtlas.has(key)){
      const work=env.DOCTINE_ATLAS_AI.run(atlasModel,{
        messages:[
          {role:'system',content:'You teach introductory human anatomy. Give a precise, plain English explanation in 45 to 80 words, starting with the named structure. Use short sentences and plain text. Explain general anatomy only. Never refer to a patient, a scan, symptoms, diagnoses, treatment, medications or medical advice. If uncertain, reply only UNKNOWN.'},
          {role:'user',content:'Anatomy topic: '+topic+'. '+atlasQuestions[question]}
        ],max_tokens:180,temperature:0.15
      }).then(result=>{
        const answer=result?.response?.trim()
        if(!answer || answer.length<60 || answer.length>1100 || /UNKNOWN|https?:|<[^>]+>|\b(?:your|diagnosis|medication|treatment)\b/i.test(answer) || !/[.!?]$/.test(answer))throw Error('incomplete')
        return {topic,question,answer,model:atlasModel}
      }).finally(()=>pendingAtlas.delete(key))
      pendingAtlas.set(key,work)
    }
    const data=await pendingAtlas.get(key)
    ctx.waitUntil(cache.put(key,Response.json(data,{headers:{'Cache-Control':'public, max-age=86400'}})).catch(()=>{}))
    return json({...data,cached:false})
  } catch(e){
    return e?.status===429 || /quota|neuron|limit exceeded/i.test(e?.message||'') ?
      fail('limit',429) : fail('unavailable',503)
  }
}
export {answerAtlas}
