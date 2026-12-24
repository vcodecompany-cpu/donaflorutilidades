const BASE = "https://api.hypercashbrasil.com.br";
export const KITS = Object.freeze({1:2990,2:4700,3:5990});
export function kitAmount(quantity) {
  if (!Number.isInteger(quantity) || !Object.hasOwn(KITS,quantity)) throw new Error("Kit inválido");
  return KITS[quantity];
}
export async function hypercash(env, path, {method="GET",body}={}) {
  if (!env.HYPERCASH_SECRET_KEY) throw new Error("Gateway não configurado");
  if (!/^\/api\/user\/(transactions(?:\/[a-zA-Z0-9_-]+)?|wallet\/balance)$/.test(path)) throw new Error("Rota inválida");
  const response = await fetch(BASE+path,{method,redirect:"error",headers:{Authorization:"Basic "+btoa("x:"+env.HYPERCASH_SECRET_KEY),Accept:"application/json","Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});
  if (!response.ok) throw new Error("Gateway HTTP "+response.status);
  return response.json();
}
