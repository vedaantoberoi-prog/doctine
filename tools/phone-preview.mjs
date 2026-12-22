import {medicalFile} from './medical-file.mjs'
const staging = "https://doctine-staging.pages.dev";
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname==='/api/medical-file') return medicalFile(request,env,true)
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (!/^\/api\/(account|assist|chat|config|consult|doctor|errors|events|gateway|guardian|monitor|quality|scan|share)$/.test(url.pathname))
      return new Response(null,{status:404});
    const origin = request.headers.get("origin");
    if ((origin && origin !== url.origin) || !["GET","POST","DELETE","PATCH","PUT"].includes(request.method))
      return new Response(null,{status:403});
    const headers = new Headers();
    for (const key of ["authorization","content-type","accept","accept-language","x-request-id"]) {
      if (request.headers.has(key)) headers.set(key,request.headers.get(key));
    }
    const res = await fetch(staging + url.pathname + url.search, {
      method:request.method, body:request.body, headers, redirect:"manual"
    });
    if (res.status >= 300 && res.status < 400) return new Response(null,{status:502});
    const out = new Headers(res.headers);
    out.delete("set-cookie");
    out.set("cache-control","private, no-store");
    if (url.pathname === "/api/config") {
      const cfg = await res.clone().json();
      if (cfg.environment !== "staging" || cfg.supabaseUrl !== "https://hmlxqmhqfaxfgbizcjyg.supabase.co")
        return new Response(null,{status:503});
      out.delete('content-length')
      out.delete('content-encoding')
      out.delete('etag')
      return Response.json({...cfg,privateDownloads:true},{headers:out})
    }
    return new Response(res.body,{status:res.status,headers:out});
  }
};
