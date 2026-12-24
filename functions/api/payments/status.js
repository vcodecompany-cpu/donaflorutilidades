export function onRequestGet({env}) {
  return Response.json({enabled:false, configured:Boolean(env.HYPERCASH_SECRET_KEY && env.HYPERCASH_PUBLIC_KEY && env.DB)}, {headers:{"Cache-Control":"no-store"}});
}
