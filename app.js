'use strict';
// Página principal = Mini Mop. Outras páginas de produto recebem window.DF_PRODUCT do servidor (functions/_lib/products.js).
const product=window.DF_PRODUCT||{id:'mini-mop',name:'Mini Mop Dobrável — Limpeza Rápida sem Molhar as Mãos',unit:['Mini Mop','Mini Mops'],kits:[{qty:1,price:2990,desc:'Pra experimentar',tag:''},{qty:2,price:4700,desc:'Por só R$ 17,10 a mais',tag:'PRA COZINHA E BANHEIRO'},{qty:3,price:5990,desc:'Pra cozinha, banheiro e até pra presentear',tag:'MELHOR CUSTO-BENEFÍCIO'}]};
const currencyFormatter=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const money=c=>currencyFormatter.format(c/100);
const $=id=>document.getElementById(id);
let selected=Number(document.querySelector('input[name="kit"]:checked')?.value??2),method=document.querySelector('input[name="payment"]:checked')?.value??'Pix';
$('phone').addEventListener('input',e=>{const d=e.target.value.replace(/\D/g,'').slice(0,11);e.target.value=d.length<=2?d:d.length<=7?'('+d.slice(0,2)+') '+d.slice(2):'('+d.slice(0,2)+') '+d.slice(2,d.length-4)+'-'+d.slice(-4);});
const paymentActions={'Pix':'Pagar com Pix','Cartão de crédito':'Pagar com cartão','Boleto':'Gerar Boleto'};
function notice(message){const n=$('payment-notice');n.textContent=message;n.hidden=!message;}
function render(){notice('');const k=product.kits[selected];$('quantity').textContent='Kit com '+k.qty+' '+product.unit[k.qty===1?0:1];$('subtotal').textContent=money(k.price);$('total').textContent=money(k.price);$('method').textContent=method;$('buy').textContent=paymentActions[method];$('mobile-buy').textContent=paymentActions[method];$('result').textContent='';$('mobile-total').textContent=money(k.price);if(window.dfPaymentRender)window.dfPaymentRender();}
$('checkout').addEventListener('change',e=>{if(e.target.name==='kit')selected=Number(e.target.value);if(e.target.name==='payment')method=e.target.value;if(e.target.name==='kit'||e.target.name==='payment')render()});
let request, lookupPending=false, lastCep='';
const digitsOnly=v=>v.replace(/\D/g,'');
const addressFields=['street','district','city','state'];
function showManualAddress(){ $('address-summary').hidden=true;$('address-manual').hidden=false; }
$('address-edit').addEventListener('click',()=>{showManualAddress();$('street').focus();});
function summarizeAddress(){
 if(!addressFields.every(id=>$(id).value.trim())){showManualAddress();return false;}
 $('address-text').textContent=$('street').value+' — '+$('district').value+', '+$('city').value+'/'+$('state').value;
 $('address-manual').hidden=true;$('address-summary').hidden=false;return true;
}
$('checkout').addEventListener('invalid',e=>{if(addressFields.includes(e.target.id))showManualAddress();},true);
async function lookupCep(){
 const field=$('cep'), digits=digitsOnly(field.value).slice(0,8);
 field.value=digits.replace(/^(\d{5})(\d)/,'$1-$2');
 if(digits===lastCep)return;
 lastCep=digits;request?.abort();lookupPending=false;
 $('address-summary').hidden=true;$('address-manual').hidden=true;addressFields.forEach(id=>{$(id).value='';$(id).setCustomValidity('');});
 $('cep-status').textContent='Digite o CEP que a gente preenche o endereço pra você 🌿';
 if(digits.length!==8)return;
 const current=request=new AbortController();lookupPending=true;
 $('cep-status').textContent='Consultando CEP…';
 const timeout=setTimeout(()=>current.abort(),8000);
 try{
 const response=await fetch('https://viacep.com.br/ws/'+digits+'/json/',{signal:current.signal});
 if(!response.ok)throw Error();
 const data=await response.json();
 if(current!==request||digits!==lastCep)return;
 if(data.erro)throw Error();
 const values=[data.logradouro,data.bairro,data.localidade,data.uf];
 addressFields.forEach((id,i)=>{if(!$(id).value)$(id).value=values[i]||'';});
 $('cep-status').textContent=summarizeAddress()?'Endereço encontrado ✓ Agora é só o número da casa.':'Complete os dados do endereço abaixo.';
 }catch(err){if(current===request&&digits===lastCep){showManualAddress();$('cep-status').textContent='Não foi possível localizar o CEP. Confira ou preencha o endereço manualmente.';}}
 finally{clearTimeout(timeout);if(current===request)lookupPending=false;}
}
$('cep').addEventListener('input',lookupCep);
$('cep').addEventListener('change',lookupCep);
function validCPF(value){const d=digitsOnly(value);if(d.length!==11||/^(\d)\1{10}$/.test(d))return false;for(let n=9;n<=10;n++){let sum=0;for(let i=0;i<n;i++)sum+=Number(d[i])*(n+1-i);if((sum*10%11)%10!==Number(d[n]))return false;}return true;}
const validators={cpf:v=>validCPF(v)?'':'Informe um CPF válido.',phone:v=>/^[1-9][0-9]9[0-9]{8}$/.test(digitsOnly(v))?'':'Informe um celular com DDD e 9 dígitos.',cep:v=>digitsOnly(v).length===8?'':'Informe um CEP com 8 dígitos.',name:v=>v.trim().split(/\s+/).length>=2?'':'Informe seu nome completo.',state:v=>/^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/.test(v.trim().toUpperCase())?'':'Informe uma UF válida.'};
for(const [id,validate] of Object.entries(validators)){const el=$(id);el.addEventListener('input',()=>el.setCustomValidity(''));el.addEventListener('blur',()=>{if(el.value)el.setCustomValidity(validate(el.value));});}
$('cpf').addEventListener('input',e=>{e.target.value=e.target.value.replace(/\D/g,'').slice(0,11).replace(/^(\d{3})(\d)/,'$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/,'$1.$2.$3').replace(/(\d{3})(\d{1,2})$/,'$1-$2');});
/* pagamento: ver bloco 'Checkout próprio' no fim do arquivo */
$('mobile-buy').addEventListener('click',()=>{$('checkout').requestSubmit();});render();
(()=>{const bar=document.querySelector('.mobile-bar'),button=document.getElementById('buy');if(!bar||!button)return;let pending=false;function sync(){pending=false;const rect=button.getBoundingClientRect();const height=window.visualViewport?.height||window.innerHeight;const hide=window.matchMedia('(max-width:720px)').matches&&rect.bottom<=height-12;bar.classList.toggle('is-away',hide);bar.inert=hide;}function schedule(){if(!pending){pending=true;requestAnimationFrame(sync);}}window.addEventListener('scroll',schedule,{passive:true});window.addEventListener('resize',schedule);window.visualViewport?.addEventListener('resize',schedule);if(window.ResizeObserver)new ResizeObserver(schedule).observe(document.body);sync();})();

/* ================= Checkout próprio (HyperCash) =================
   Dados do cartão são tokenizados no navegador pelo SDK FastSoft; só o token vai ao servidor.
   Nada aqui registra dados do cartão em console ou armazenamento. */
(()=>{
const API_METHOD={'Pix':'PIX','Cartão de crédito':'CREDIT_CARD','Boleto':'BOLETO'};
const SDK_URL='https://js.fastsoftbrasil.com/security.js';
let config=null,configPromise=null,sdkPromise=null,busy=false,pendingKey=null,poll=null,timer=null,current=null;
const ORDER_KEY='df-order'+(product.id==='mini-mop'?'':'-'+product.id);
const store={get(){try{return JSON.parse(sessionStorage.getItem(ORDER_KEY)||'null')}catch{return null}},set(v){try{sessionStorage.setItem(ORDER_KEY,JSON.stringify(v))}catch{}},clear(){try{sessionStorage.removeItem(ORDER_KEY)}catch{}}};
function loadConfig(){if(!configPromise)configPromise=fetch('/api/payments/config?product='+encodeURIComponent(product.id),{cache:'no-store'}).then(r=>r.ok?r.json():{enabled:false}).catch(()=>({enabled:false})).then(c=>(config=c));return configPromise;}
function uuid(){const b=crypto.getRandomValues(new Uint8Array(24));return Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');}
function setBusy(on,label){busy=on;for(const id of ['buy','mobile-buy']){const b=$(id);b.disabled=on;b.textContent=on?(label||'Processando…'):paymentActions[method];}}
// ---- cartão ----
const cc={number:$('cc-number'),name:$('cc-name'),exp:$('cc-exp'),cvv:$('cc-cvv'),inst:$('cc-installments')};
cc.number.addEventListener('input',e=>{e.target.value=digitsOnly(e.target.value).slice(0,19).replace(/(\d{4})(?=\d)/g,'$1 ');e.target.removeAttribute('aria-invalid');});
cc.exp.addEventListener('input',e=>{const d=digitsOnly(e.target.value).slice(0,4);e.target.value=d.length>2?d.slice(0,2)+'/'+d.slice(2):d;e.target.removeAttribute('aria-invalid');});
cc.cvv.addEventListener('input',e=>{e.target.value=digitsOnly(e.target.value).slice(0,4);e.target.removeAttribute('aria-invalid');});
cc.name.addEventListener('input',e=>e.target.removeAttribute('aria-invalid'));
function luhn(n){let s=0,alt=false;for(let i=n.length-1;i>=0;i--){let d=+n[i];if(alt){d*=2;if(d>9)d-=9;}s+=d;alt=!alt;}return s%10===0;}
function readCard(){
 const number=digitsOnly(cc.number.value),holderName=cc.name.value.trim().replace(/\s+/g,' ').toUpperCase(),[mm,yy]=(cc.exp.value||'').split('/'),cvv=digitsOnly(cc.cvv.value);
 const now=new Date(),month=Number(mm),year=2000+Number(yy);
 const bad=(el,msg)=>{el.setAttribute('aria-invalid','true');el.focus();throw new Error(msg);};
 if(number.length<13||number.length>19||!luhn(number))bad(cc.number,'Confira o número do cartão.');
 if(holderName.split(' ').length<2)bad(cc.name,'Informe o nome como está impresso no cartão.');
 if(!(month>=1&&month<=12)||!(yy&&yy.length===2)||year<now.getFullYear()||(year===now.getFullYear()&&month<now.getMonth()+1))bad(cc.exp,'Confira a validade do cartão.');
 if(cvv.length<3)bad(cc.cvv,'Confira o CVV.');
 return {number,holderName,expMonth:String(month).padStart(2,'0'),expYear:String(year),cvv};
}
function fillInstallments(){
 const k=product.kits[selected],max=config?.kits?.[k.qty]?.maxInstallments||1,prev=Number(cc.inst.value)||1;
 cc.inst.innerHTML='';
 for(let n=1;n<=max;n++){const o=document.createElement('option');o.value=n;o.textContent=n===1?'1x de '+money(k.price)+' (à vista)':n+'x de '+money(Math.ceil(k.price/n))+' sem juros';cc.inst.appendChild(o);}
 cc.inst.value=String(Math.min(prev,max));
}
window.dfPaymentRender=()=>{const card=method==='Cartão de crédito';$('card-fields').hidden=!card;if(card){fillInstallments();loadConfig().then(()=>{fillInstallments();preloadSdk();});}if(busy)setBusy(true);};
function preloadSdk(){if(config?.enabled&&config.publicKey&&config.methods.includes('CREDIT_CARD'))loadSdk().catch(()=>{});}
function loadSdk(){
 if(!sdkPromise)sdkPromise=new Promise((res,rej)=>{if(window.FastSoft)return res();const s=document.createElement('script');s.src=SDK_URL;s.async=true;s.onload=res;s.onerror=()=>rej(new Error('SDK'));document.head.appendChild(s);})
  .then(()=>window.FastSoft.setPublicKey(config.publicKey)).catch(e=>{sdkPromise=null;throw e;});
 return sdkPromise;
}
async function tokenizeCard(card,installments,data){
 await loadSdk();
 const FS=window.FastSoft;
 let threeDS=false;try{threeDS=Boolean(await FS.isThreeDSEnabled());}catch{threeDS=false;}
 if(threeDS){
  $('pay-wait-text').textContent='Confirmando com o seu banco…';
  await FS.initializeThreeDS({amount:config.kits[product.kits[selected].qty].amount,currency:'BRL',installments,card:{number:card.number,holderName:card.holderName,expMonth:card.expMonth,expYear:card.expYear}});
  // Pela documentação, mesmo "failure" segue para o gateway, que decide.
  await FS.authenticateThreeDS({customer:{name:data.customer.name,email:data.customer.email,phoneNumber:data.customer.phone},address:{street:data.address.street,streetNumber:data.address.number,complement:data.address.complement,zipCode:data.address.cep,neighborhood:data.address.district,city:data.address.city,state:data.address.state,country:'BR'}});
  await FS.finalizeThreeDS();
 }
 return FS.encrypt(card);
}
// ---- painel ----
const panel=$('pay-panel');
function show(view){for(const id of ['pay-pix','pay-boleto','pay-wait','pay-done'])$(id).hidden=!view.includes(id);panel.querySelector('.pay-box').classList.toggle('is-pix',view.includes('pay-pix'));panel.hidden=false;document.body.style.overflow='hidden';}
function closePanel(){panel.hidden=true;document.body.style.overflow='';stopPoll();}
$('pay-close').addEventListener('click',closePanel);
panel.addEventListener('click',e=>{if(e.target===panel)closePanel();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden)closePanel();});
function copy(id,btn,label){const t=$(id);t.select();(navigator.clipboard?.writeText(t.value)||Promise.reject()).catch(()=>document.execCommand('copy')).finally(()=>{const b=$(btn);b.textContent='Copiado ✓';setTimeout(()=>b.textContent=label,2500);});}
$('pix-copy').addEventListener('click',()=>copy('pix-code','pix-copy','Copiar código Pix'));
$('boleto-copy').addEventListener('click',()=>copy('boleto-line','boleto-copy','Copiar linha digitável'));
function done(ok,title,text){stopPoll();$('pay-title').textContent=title;$('pay-sub').textContent='';$('pay-done').classList.toggle('is-error',!ok);$('pay-done-icon').textContent=ok?'✓':'!';$('pay-done-text').textContent=text;show(['pay-done']);}
// Aviso sobre o nome do recebedor que aparece no app do banco ao pagar.
const PIX_TRUST='No Pix vai aparecer o nome da nossa empresa, responsável pela Loja Dona Flora. É a gente mesmo, pode pagar tranquila.';
const PIX_WAITING='⏳ Aguardando o pagamento… esta tela muda sozinha quando o Pix cair.';
function pixStatus(text,expired){const el=$('pix-status');el.textContent=text;el.classList.toggle('is-expired',!!expired);}
// Sem cronômetro na tela: só avisa quanto tempo o código vale e trata a expiração.
function pixExpiry(iso){clearInterval(timer);const end=Date.parse(iso);const left=end?end-Date.now():0;
 const valid=!end?'':left>=50*60e3?(Math.round(left/3600e3)<=1?'O código vale por 1 hora.':'O código vale por '+Math.round(left/3600e3)+' horas.'):left>60e3?'O código vale por mais '+Math.ceil(left/60e3)+' minutos.':'';
 $('pix-note').textContent=PIX_TRUST+(valid?' '+valid:'');
 const expire=()=>{if(end&&Date.now()>=end){clearInterval(timer);stopPoll();pixStatus('Este código Pix expirou. Toque em Voltar e gere um novo.',true);$('pix-paid').hidden=true;return true;}return false;};
 if(!expire())timer=setInterval(expire,15000);}
function stopPoll(){clearTimeout(poll);poll=null;clearInterval(timer);}
function showPayment(r){
 current=r;const p=r.payment;$('pay-order').textContent='Pedido '+r.orderId;
 if(p.approved){store.clear();return done(true,'Pagamento aprovado!','Recebemos seu pagamento de '+money(p.amount)+'. Seu pedido já está em preparação e chega em 4 a 7 dias úteis. 💚');}
 if(p.status==='REFUSED'){store.clear();return done(false,'Pagamento não aprovado',p.message||'O pagamento foi recusado. Nenhum valor foi cobrado. Você pode tentar de novo.');}
 if(['CANCELED','REFUNDED','CHARGEDBACK'].includes(p.status)){store.clear();return done(false,'Pagamento cancelado','Este pagamento foi cancelado. Se precisar, faça um novo pedido.');}
 if(p.method==='PIX'&&p.pix?.qrcode){
  $('pay-title').textContent='Falta só pagar o Pix 💚';$('pay-sub').textContent='';
  try{window.DFQR.toCanvas($('pix-qr'),p.pix.qrcode,{px:220});$('pix-qr').hidden=false;}catch{$('pix-qr').hidden=true;}
  $('pix-amount').textContent=money(p.amount);$('pix-code').value=p.pix.qrcode;
  pixStatus(PIX_WAITING);$('pix-paid').hidden=false;$('pix-paid').disabled=false;$('pix-paid').textContent='Já paguei';
  show(['pay-pix']);pixExpiry(p.pix.expiresAt);
 }else if(p.method==='BOLETO'&&(p.boleto?.digitableLine||p.boleto?.url)){
  $('pay-title').textContent='Boleto gerado';$('pay-sub').textContent='Pague no app do banco ou na lotérica. A compensação leva até 3 dias úteis.';
  $('boleto-amount').textContent=money(p.amount);$('boleto-line').value=p.boleto.digitableLine||'';$('boleto-copy').hidden=!p.boleto.digitableLine;
  const due=Date.parse(p.boleto.expiresAt);$('boleto-due').textContent=due?'Vencimento: '+new Date(due).toLocaleDateString('pt-BR'):'';
  const a=$('boleto-link');if(p.boleto.url&&/^https:\/\//.test(p.boleto.url)){a.href=p.boleto.url;a.hidden=false;}else a.hidden=true;
  $('pay-wait-text').textContent='Aguardando a compensação…';show(['pay-boleto','pay-wait']);
 }else{
  $('pay-title').textContent=p.method==='CREDIT_CARD'?'Processando o cartão':'Processando';$('pay-sub').textContent='Não feche esta página.';
  $('pay-wait-text').textContent=p.status==='UNKNOWN'?'Confirmando com a operadora. Não pague de novo.':'Aguardando a confirmação…';show(['pay-wait']);
 }
 schedulePoll(p.method==='BOLETO'?30000:p.method==='PIX'?5000:3000);
}
function schedulePoll(ms){clearTimeout(poll);poll=setTimeout(checkStatus,ms);}
async function checkStatus(){
 if(!current||panel.hidden)return false;
 try{const r=await fetch('/api/orders/'+encodeURIComponent(current.orderId),{cache:'no-store',headers:{Authorization:'Bearer '+current.accessToken}});
  if(r.ok){const d=await r.json();const prev=current.payment.status;current={...current,payment:{...current.payment,...d.payment}};store.set(current);
   if(d.payment.approved||['REFUSED','CANCELED','REFUNDED','CHARGEDBACK'].includes(d.payment.status)||prev!==d.payment.status&&!(d.payment.method==='PIX'||d.payment.method==='BOLETO')){showPayment(current);return true;}}
 }catch{}
 schedulePoll(current.payment.method==='BOLETO'?30000:current.payment.method==='PIX'?5000:3000);
 return false;
}
// "Já paguei": confere na hora; se o banco ainda não confirmou, avisa e segue esperando sozinho.
$('pix-paid').addEventListener('click',async()=>{const b=$('pix-paid');if(b.disabled)return;b.disabled=true;b.textContent='Verificando…';
 const changed=await checkStatus();if(changed)return;
 pixStatus('Ainda não recebemos a confirmação do banco. Às vezes leva alguns segundos — esta tela muda sozinha quando o Pix cair.');
 setTimeout(()=>{b.disabled=false;b.textContent='Já paguei';},5000);});
$('pix-back').addEventListener('click',closePanel);
// ---- UTMs (vendas pagas são enviadas pelo servidor para a UTMify) ----
const TRACK_KEYS=['src','sck','utm_source','utm_campaign','utm_medium','utm_content','utm_term','utm_id','fbclid'];
function tracking(){let saved={};try{saved=JSON.parse(sessionStorage.getItem('df-utms')||'{}')||{};}catch{}
 const q=new URLSearchParams(location.search),out={};for(const k of TRACK_KEYS){const v=q.get(k)||saved[k];out[k]=v?String(v).slice(0,300):null;}
 try{sessionStorage.setItem('df-utms',JSON.stringify(out));}catch{}return out;}
tracking();
// ---- envio ----
function formData(){return{customer:{name:$('name').value.trim(),email:$('email').value.trim(),phone:digitsOnly($('phone').value),cpf:digitsOnly($('cpf').value)},address:{cep:digitsOnly($('cep').value),street:$('street').value.trim(),number:$('number').value.trim(),complement:$('complement').value.trim(),district:$('district').value.trim(),city:$('city').value.trim(),state:$('state').value.trim().toUpperCase()}};}
$('checkout').addEventListener('submit',async e=>{
 e.preventDefault();if(busy)return;notice('');
 for(const [id,validate] of Object.entries(validators)){$(id).setCustomValidity(validate($(id).value));}
 if(!$('checkout').reportValidity())return;
 if(lookupPending){notice('Aguarde a consulta do CEP.');return;}
 const apiMethod=API_METHOD[method];
 // Já existe Pix/boleto em aberto para o mesmo valor: reabre em vez de gerar outro.
 if(current&&!current.payment.approved&&current.payment.method===apiMethod&&apiMethod!=='CREDIT_CARD'&&current.payment.amount===product.kits[selected].price&&['WAITING_PAYMENT','PROCESSING','UNKNOWN'].includes(current.payment.status)){showPayment(current);checkStatus();return;}
 setBusy(true,method==='Pix'?'Gerando Pix…':method==='Boleto'?'Gerando boleto…':'Processando…');
 try{
  await loadConfig();
  if(!config?.enabled){notice('Pagamento ainda não disponível. Nenhuma cobrança foi criada.');return;}
  if(!config.methods.includes(apiMethod)){notice(apiMethod==='BOLETO'?'Boleto indisponível no momento. Pague com Pix ou cartão.':'Forma de pagamento indisponível no momento.');return;}
  const data=formData(),body={product:product.id,kit:product.kits[selected].qty,method:apiMethod,...data,tracking:tracking()};
  if(apiMethod==='CREDIT_CARD'){
   let card;try{card=readCard();}catch(err){notice(err.message);return;}
   const installments=Number(cc.inst.value)||1;
   $('pay-title').textContent='Processando o cartão';$('pay-sub').textContent='Não feche esta página.';$('pay-wait-text').textContent='Protegendo os dados do cartão…';show(['pay-wait']);
   let token;try{token=await tokenizeCard(card,installments,data);}catch{closePanel();notice('Não foi possível validar o cartão. Confira os dados ou tente outro cartão.');return;}
   finally{card=null;}
   body.card={token,installments};$('pay-wait-text').textContent='Enviando para a operadora…';
  }
  pendingKey=pendingKey||uuid();body.idempotencyKey=pendingKey;
  let res;
  try{res=await fetch('/api/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});}
  catch{closePanel();notice('Sem conexão. Verifique a internet e toque em pagar de novo: não haverá cobrança duplicada.');return;}
  const r=await res.json().catch(()=>({}));
  if(res.status!==409)pendingKey=null;
  if(!res.ok){closePanel();notice(r.error||'Não foi possível concluir agora.');return;}
  cc.cvv.value='';
  if(apiMethod==='CREDIT_CARD'&&r.payment.status==='REFUSED')cc.number.value='';
  store.set(r);showPayment(r);
 }finally{setBusy(false);}
});
// Pedido em aberto (ex.: página recarregada com Pix gerado): retoma a acompanhamento.
const saved=store.get();
if(saved&&saved.orderId&&saved.accessToken&&saved.payment&&!saved.payment.approved){current=saved;showPayment(saved);checkStatus();}
loadConfig().then(()=>{if(method==='Cartão de crédito')window.dfPaymentRender();});
})();
