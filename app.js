'use strict';
const product={name:'Mini Mop Dobrável — Limpeza Rápida sem Molhar as Mãos',unit:2990,kits:[{qty:1,price:2990,desc:'Pra experimentar',tag:''},{qty:2,price:4700,desc:'Por só R$ 17,10 a mais',tag:'PRA COZINHA E BANHEIRO'},{qty:3,price:5990,desc:'Pra cozinha, banheiro e até pra presentear',tag:'MELHOR CUSTO-BENEFÍCIO'}]};
const currencyFormatter=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const money=c=>currencyFormatter.format(c/100);
const $=id=>document.getElementById(id);
let selected=2,method='Pix';
$('product-name').textContent=product.name;
$('kits').innerHTML=product.kits.map((k,i)=>`<label class="option"><input type="radio" name="kit" value="${i}" ${i===selected?'checked':''}><span class="desc"><strong>${k.qty} ${k.qty===1?'Mini Mop':'Mini Mops'}</strong>${k.tag?`<span class="tag">${k.tag}</span>`:""}<small>${k.desc}</small></span><span class="price"><strong>${money(k.price)}</strong><small>${money(k.price/k.qty)} cada</small>${k.qty>1?'<small class="saving">Economize '+money(product.unit*k.qty-k.price)+'</small>':''}</span></label>`).join('');
$('payments').innerHTML=['Pix','Cartão de crédito','Boleto'].map((p,i)=>`<label class="option"><input type="radio" name="payment" value="${p}" ${i===0?'checked':''}><span class="desc"><strong>${p} ${i===0?'<span class="pay-tag">MAIS RÁPIDO</span>':''}</strong><small>${['Aprovação geralmente na hora, sem complicação','Visa, Mastercard, Elo e outros','Pra pagar no banco ou na lotérica'][i]}</small></span><span class="pay-icon" aria-hidden="true">${["<svg viewBox=\"0 0 40 40\" aria-hidden=\"true\"><path fill=\"#32b4aa\" d=\"M20 2 38 20 20 38 2 20z\"/><path d=\"m5 9 11 11a6 6 0 0 0 8 0L35 9M5 31l11-11a6 6 0 0 1 8 0l11 11\" fill=\"none\" stroke=\"white\" stroke-width=\"2.5\"/></svg>","<svg viewBox=\"0 0 40 40\" aria-hidden=\"true\"><rect x=\"2\" y=\"8\" width=\"36\" height=\"25\" rx=\"4\" fill=\"white\" stroke=\"#aeb5ae\" stroke-width=\"2\"/><path d=\"M3 15h34\" stroke=\"#34533c\" stroke-width=\"5\"/><path d=\"M7 26h10\" stroke=\"#c7cdc7\" stroke-width=\"3\"/></svg>","<svg viewBox=\"0 0 40 40\" aria-hidden=\"true\"><rect x=\"2\" y=\"8\" width=\"36\" height=\"25\" rx=\"3\" fill=\"white\" stroke=\"#aeb5ae\" stroke-width=\"2\"/><path d=\"M7 13v15m4-15v15m5-15v15m3-15v15m5-15v15m5-15v15m4-15v15\" stroke=\"#343934\" stroke-width=\"2\"/></svg>"][i]}</span></label>`).join('');
$('phone').addEventListener('input',e=>{const d=e.target.value.replace(/\D/g,'').slice(0,11);e.target.value=d.length<=2?d:d.length<=7?'('+d.slice(0,2)+') '+d.slice(2):'('+d.slice(0,2)+') '+d.slice(2,d.length-4)+'-'+d.slice(-4);});
const paymentActions={'Pix':'Pagar com Pix','Cartão de crédito':'Pagar com cartão','Boleto':'Gerar Boleto'};
function notice(message){const n=$('payment-notice');n.textContent=message;n.hidden=!message;}
function render(){notice('');const k=product.kits[selected];$('quantity').textContent='Kit com '+k.qty+' '+(k.qty===1?'Mini Mop':'Mini Mops');$('subtotal').textContent=money(k.price);$('total').textContent=money(k.price);$('method').textContent=method;$('buy').textContent=paymentActions[method];$('mobile-buy').textContent=paymentActions[method];$('result').textContent='';$('mobile-total').textContent=money(k.price);}
$('checkout').addEventListener('change',e=>{if(e.target.name==='kit')selected=Number(e.target.value);if(e.target.name==='payment')method=e.target.value;if(e.target.name==='kit'||e.target.name==='payment')render()});
let request, lookupPending=false, lastCep='';
const digitsOnly=v=>v.replace(/\D/g,'');
const addressFields=['street','district','city','state'];
async function lookupCep(){
 const field=$('cep'), digits=digitsOnly(field.value).slice(0,8);
 field.value=digits.replace(/^(\d{5})(\d)/,'$1-$2');
 if(digits===lastCep)return;
 lastCep=digits;request?.abort();lookupPending=false;
 addressFields.forEach(id=>$(id).value='');
 $('cep-status').textContent='Digite o CEP para preencher o endereço.';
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
 $('cep-status').textContent='Confira o endereço preenchido.';
 }catch(err){if(current===request&&digits===lastCep)$('cep-status').textContent='Não foi possível localizar o CEP. Confira ou preencha o endereço manualmente.';}
 finally{clearTimeout(timeout);if(current===request)lookupPending=false;}
}
$('cep').addEventListener('input',lookupCep);
$('cep').addEventListener('change',lookupCep);
function validCPF(value){const d=digitsOnly(value);if(d.length!==11||/^(\d)\1{10}$/.test(d))return false;for(let n=9;n<=10;n++){let sum=0;for(let i=0;i<n;i++)sum+=Number(d[i])*(n+1-i);if((sum*10%11)%10!==Number(d[n]))return false;}return true;}
const validators={cpf:v=>validCPF(v)?'':'Informe um CPF válido.',phone:v=>/^[1-9][0-9]9[0-9]{8}$/.test(digitsOnly(v))?'':'Informe um celular com DDD e 9 dígitos.',cep:v=>digitsOnly(v).length===8?'':'Informe um CEP com 8 dígitos.',name:v=>v.trim().split(/\s+/).length>=2?'':'Informe seu nome completo.',state:v=>/^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/.test(v.trim().toUpperCase())?'':'Informe uma UF válida.'};
for(const [id,validate] of Object.entries(validators)){const el=$(id);el.addEventListener('input',()=>el.setCustomValidity(''));el.addEventListener('blur',()=>{if(el.value)el.setCustomValidity(validate(el.value));});}
$('cpf').addEventListener('input',e=>{e.target.value=e.target.value.replace(/\D/g,'').slice(0,11).replace(/^(\d{3})(\d)/,'$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/,'$1.$2.$3').replace(/(\d{3})(\d{1,2})$/,'$1-$2');});
$('checkout').addEventListener('submit',async e=>{e.preventDefault();for(const [id,validate] of Object.entries(validators)){$(id).setCustomValidity(validate($(id).value));}if(!$('checkout').reportValidity())return;if(lookupPending){notice('Aguarde a consulta do CEP.');return;}if(method==='Boleto'){notice('Não deu para gerar o boleto agora. Tente de novo ou pague no Pix.');return;}if($('cpf').value.replace(/\D/g,'').length!==11||$('cep').value.replace(/\D/g,'').length!==8){notice('Confira o CPF e o CEP informados.');return;}try{const r=await fetch('/api/payments/status',{cache:'no-store'});if(!r.ok)throw Error();const status=await r.json();if(!status.enabled)throw Error();notice('Pagamento ainda não disponível. Nenhuma cobrança foi criada.');}catch{notice('Pagamento ainda não disponível. Nenhuma cobrança foi criada.');}});
$('mobile-buy').addEventListener('click',()=>{$('checkout').requestSubmit();});render();
(()=>{const bar=document.querySelector('.mobile-bar'),button=document.getElementById('buy');if(!bar||!button)return;let pending=false;function sync(){pending=false;const rect=button.getBoundingClientRect();const height=window.visualViewport?.height||window.innerHeight;const hide=window.matchMedia('(max-width:720px)').matches&&rect.bottom<=height-12;bar.classList.toggle('is-away',hide);bar.inert=hide;}function schedule(){if(!pending){pending=true;requestAnimationFrame(sync);}}window.addEventListener('scroll',schedule,{passive:true});window.addEventListener('resize',schedule);window.visualViewport?.addEventListener('resize',schedule);if(window.ResizeObserver)new ResizeObserver(schedule).observe(document.body);sync();})();
