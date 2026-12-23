import {freeQuestion,meaning} from './free-questions.mjs'
const atlasHost = 'securefiles19.doctine-staging.pages.dev'
const atlasModel = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
const atlasQuestions = [
  'What does this structure do? Explain one mechanism clearly.',
  'Where is this structure? Describe its position and two nearby structures.',
  'How does it work with another structure? Give a concrete example.',
  'Which parts or layers make up this structure, and how do they differ?'
]
const atlasNames = new Set(['Heart','Lungs','brain','Blood flow','Arteries','Veins',/*ATLAS_NAMES*/])
function referenceNotes(topic) {
  if (/^heart( wall)?$/i.test(topic)) return 'Explain that only the middle layer, the myocardium, is the pumping muscle. Mention the inner lining (endocardium) and outer covering (epicardium). Distinguish contraction and relaxation.'
  if (/kidney/i.test(topic)) return 'Nephrons filter blood in the glomerulus. Tubules return needed water and substances to blood. Urine leaves via the ureter to the bladder. Each kidney sits below the rib cage on its own side of the spine.'
  if (/lung/i.test(topic)) return 'The left lung has upper and lower lobes. The right has upper, middle and lower lobes. Fissures separate lobes. The heart fits against the notch in the upper left lobe. Air sacs exchange gases with blood.'
  return ''
}
// Only the signed-in caller's RLS-filtered, current grant is accepted.
// The preview never forwards the user's token to the inference binding.
async function memoryGrant(request,env,config){
  const authorization=request.headers.get('authorization')
  if(!/^Bearer [^\s]+$/i.test(authorization||''))return 401
  const project=config?.project||'https://hmlxqmhqfaxfgbizcjyg.supabase.co'
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000)
  let stage='configuration'
  try{
    // The Pages preview may only have the AI binding. Resolve public configuration
    // from the same pinned staging backend as the rest of this preview.
    let apikey=env.SUPABASE_URL===project?env.SUPABASE_ANON_KEY:null
    if(!apikey){
      if(config)return 503
      const publicConfig=await fetch('https://doctine-staging.pages.dev/api/config',{redirect:'manual',signal:controller.signal})
      if(!publicConfig.ok)return 503
      const cfg=await publicConfig.json()
      if(cfg.environment!=='staging'||cfg.supabaseUrl!==project||!cfg.supabaseAnonKey)return 503
      apikey=cfg.supabaseAnonKey
    }
    stage='consent'
    const response=await fetch(project+'/rest/v1/consents?select=granted&kind=eq.chat_history&granted=eq.true',{
      headers:{authorization,apikey,'cache-control':'no-store'},redirect:'manual',signal:controller.signal
    })
    if(!response.ok)return [401,403].includes(response.status)?response.status:503
    const rows=await response.json()
    return Array.isArray(rows)&&rows.length===1&&rows[0].granted===true?0:403
  }catch{
    console.warn('Memory permission unavailable during '+stage)
    return 503
  }finally{clearTimeout(timer)}
}
async function readPreviewBody(request){
  const reader=request.body?.getReader()
  if(!reader)throw Error()
  const decoder=new TextDecoder('utf-8',{fatal:true})
  let size=0,raw=''
  for(;;){
    const {value,done}=await reader.read()
    if(done)break
    size+=value.byteLength
    if(size>60000){await reader.cancel();throw Error()}
    raw+=decoder.decode(value,{stream:true})
  }
  return JSON.parse(raw+decoder.decode())
}
const pendingAtlas = new Map()
async function answerAtlas(request,env,ctx,config) {
  const validNames=config?new Set([...atlasNames,...config.names]):atlasNames
  const url=new URL(request.url)
  const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}})
  const fail=(error,status)=>json({error},status)
  if(url.hostname!==(config?.host||atlasHost) || request.method!=='POST' || request.headers.get('origin')!==url.origin)
    return fail('preview_only',403)
  if(!request.headers.get('content-type')?.startsWith('application/json') ||
    Number(request.headers.get('content-length'))>60000)
    return fail('invalid',400)
  let body
  try{body=await readPreviewBody(request)}catch{return fail('invalid',400)}
  if(url.pathname==='/api/meaning'||body?.memory!==undefined){
    const status=await memoryGrant(request,env,config)
    if(status)return fail(status===503?'unavailable':'history_consent_required',status)
  }
  if(url.pathname==='/api/meaning')return meaning(request,env,atlasModel,body)
  if(url.pathname==='/api/free-chat')return freeQuestion(request,env,atlasModel,body)
  if(validNames.has(body?.topic) && typeof body?.question==='string')
    return freeQuestion(request,env,atlasModel,body,body.topic,referenceNotes(body.topic))
  if(!body || Object.keys(body).length!==2 || !validNames.has(body.topic) ||
    !Number.isInteger(body.question) || !atlasQuestions[body.question])return fail('invalid',400)
  if(!env.DOCTINE_ATLAS_AI)return fail('unavailable',503)
  const {topic,question}=body
  // Shared cache keys depend only on public atlas entries and fixed prompts.
  const key=url.origin+'/__atlas/v2/'+encodeURIComponent(topic)+'/'+question
  const cache=caches.default
  const hit=await cache.match(key).catch(()=>null)
  if(hit)return json({...await hit.json(),cached:true})
  try {
    if(!pendingAtlas.has(key)){
      const work=env.DOCTINE_ATLAS_AI.run(atlasModel,{
        messages:[
          {role:'system',content:'You teach introductory human anatomy. Give a precise, plain English explanation in one paragraph of 50 to 75 words. Begin with the name in a grammatical sentence using the appropriate article. Explain the mechanism, not just a definition. Answer the question directly using relevant reference notes when provided. Use plain text. Explain general anatomy only. Never refer to a patient, a scan, symptoms, diagnoses, treatment, medications or medical advice. If uncertain, reply only UNKNOWN.'},
          {role:'user',content:'Anatomy topic: '+topic+'. '+atlasQuestions[question]+' '+referenceNotes(topic)}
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
