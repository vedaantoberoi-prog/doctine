/**
 * Read only Doctine public metadata. No login, chat, data access or configuration writes.
 * node check-environments.mjs    exit 0 consistent, 1 observed difference, 2 unavailable
 * node check-environments.mjs --test    offline synthetic checks
 */
import { createHash } from "node:crypto";
import { strict as assert } from "node:assert";
const names = "registrations document_upload pdf_reading sample_data ai_assistant ai_gateway ai_orchestrator ai_actions guardian doctor_onboarding record_sharing doctor_brief doctor_directory consultation_requests".split(" ");
function snapshot(env, build, config) {
  if (config?.environment !== env || config.settingsSource !== "database" ||
      typeof config.aiAvailable !== "boolean" || !/^[0-9a-f]{40}$/.test(build?.commit) ||
      !names.every(key => typeof config.features?.[key] === "boolean")) throw new Error("Missing or inconsistent public metadata");
  const flags = Object.fromEntries(names.map(key => [key, config.features[key]]));
  const fingerprint = createHash("sha256").update(JSON.stringify(flags)).digest("hex");
  return {env, recordsOnly: config.recordsOnly === true, commit:build.commit, assistantConfigured:config.aiAvailable, flags, fingerprint};
}
function compare(a,b) {
  return {sameBuild:a.commit === b.commit, sameRestriction:a.recordsOnly===b.recordsOnly, sameAssistantConfigurationSignal:a.assistantConfigured === b.assistantConfigured,
    differingFlags:names.filter(key=>a.flags[key] !== b.flags[key])};
}
async function inspect(env, origin) {
  const read = async path => {
    const r=await fetch(origin+path,{signal:AbortSignal.timeout(15000),redirect:"error",credentials:"omit",cache:"no-store"});
    if (!r.ok) throw new Error("Public endpoint unavailable");
    return r.json();
  };
  const build=await read("/version.json"), config=await read("/api/config");
  if ((await read("/version.json")).commit !== build.commit) throw new Error("Deployment changed during check");
  return snapshot(env,build,config);
}
if(process.argv.includes("--test")){
  const cfg={environment:"staging",settingsSource:"database",features:Object.fromEntries(names.map(n=>[n,false])),aiAvailable:false,supabaseAnonKey:"omit-me"};
  const build={commit:"a".repeat(40)}, a=snapshot("staging",build,cfg);
  assert.equal(JSON.stringify(a).includes("omit-me"),false);
  assert.throws(()=>snapshot("production",build,cfg));
  assert.throws(()=>snapshot("staging",build,{...cfg,settingsSource:"fallback"}));
  assert.throws(()=>snapshot("staging",build,{...cfg,features:{}}));
  assert.throws(()=>snapshot("staging",{commit:"short"},cfg));
  cfg.features.guardian=true;
  const b=snapshot("staging",build,cfg);
  assert.notEqual(a.fingerprint,b.fingerprint);
  assert.deepEqual(compare(a,b).differingFlags,["guardian"]);
  console.log("7 offline assertions passed");
}else{
  try {
    const [production,staging]=await Promise.all([inspect("production","https://app.doctine.com"),inspect("staging","https://doctine-staging.pages.dev")]);
    const comparison=compare(production,staging);
    console.log(JSON.stringify({observedAt:new Date().toISOString(),scope:"Public build and 14 selected flags only. No provider call or release approval.",production,staging,comparison},null,2));
    if(!comparison.sameRestriction || !comparison.sameBuild || !comparison.sameAssistantConfigurationSignal || comparison.differingFlags.length) process.exitCode=1;
  } catch { console.error("Unknown. Public metadata unavailable, incomplete or inconsistent. No release conclusion."); process.exitCode=2; }
}
