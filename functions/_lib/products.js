// Catálogo da loja: fonte única de preços (servidor), textos e ofertas de cada produto.
// Para lançar um produto novo:
//   1. adicione uma entrada aqui (id, rota, textos, imagem, ofertas e preços em centavos);
//   2. envie a imagem para a raiz do repositório;
//   3. crie functions/<rota>.js com: export { onRequestGet } from './_lib/page.js';
// O checkout, a HyperCash, a UTMify, o Pixel e o banco são compartilhados.
//
// A página principal (/) é o index.html estático do Mini Mop e serve de modelo para as outras.

const SITE = 'https://donaflorautilidades.pages.dev';

export const PRODUCTS = Object.freeze({
  'mini-mop': {
    id: 'mini-mop',
    route: '/',
    name: 'Mini Mop Dobrável — Limpeza Rápida sem Molhar as Mãos',
    shortName: 'Mini Mop Dobrável',
    unit: ['Mini Mop', 'Mini Mops'],
    image: 'mini-mop.webp',
    // Títulos enviados à HyperCash e à UTMify (mantidos iguais aos já usados).
    offers: {
      1: { amount: 2990, title: 'Mini Mop Dobrável — Kit com 1 unidade' },
      2: { amount: 4700, title: 'Mini Mop Dobrável — Kit com 2 unidades' },
      3: { amount: 5990, title: 'Mini Mop Dobrável — Kit com 3 unidades' },
    },
    externalRefPrefix: 'mini-mop-kit-',
  },
  'modelador-hamburguer': {
    id: 'modelador-hamburguer',
    route: '/modelador-hamburguer',
    name: 'Prensa de Hambúrguer com Pote — Modele, Empilhe e Congele sem Bagunça',
    shortName: 'Prensa de Hambúrguer com Pote',
    unit: ['Prensa', 'Prensas'],
    image: 'modelador-hamburguer.webp',
    imageSize: [1000, 1000],
    imageAlt: 'Prensa de hambúrguer com pote',
    description: 'Prepare hambúrgueres uniformes em segundos, empilhe com os discos separadores e armazene diretamente no pote. Mais praticidade na cozinha e hambúrgueres caseiros sempre à mão!',
    seo: {
      title: 'Prensa de Hambúrguer com Pote — Modele, Empilhe e Congele sem Bagunça | Dona Flora Utilidades',
      description: 'Prepare hambúrgueres uniformes em segundos, empilhe com os discos separadores e armazene diretamente no pote. Mais praticidade na cozinha e hambúrgueres caseiros sempre à mão!',
      ogTitle: 'Prensa de Hambúrguer com Pote — Modele, Empilhe e Congele sem Bagunça',
      ogDescription: 'Prepare hambúrgueres uniformes em segundos, empilhe com os discos separadores e armazene diretamente no pote. Mais praticidade na cozinha e hambúrgueres caseiros sempre à mão!',
    },
    offers: {
      1: { amount: 3490, title: 'Prensa de Hambúrguer com Pote — Kit com 1 unidade', text: 'Pra experimentar' },
      2: { amount: 5490, title: 'Prensa de Hambúrguer com Pote — Kit com 2 unidades', tag: 'PRA CASA E PRO CHURRASCO', text: 'Por só R$ 20,00 a mais' },
      3: { amount: 6990, title: 'Prensa de Hambúrguer com Pote — Kit com 3 unidades', tag: 'MELHOR CUSTO-BENEFÍCIO', text: 'Pra casa, pro churrasco e até pra presentear' },
    },
    defaultOffer: 3,
    // Mesmas clientes e ordem da página principal; textos autorizados para este produto.
    reviews: [
      'Modelei todos iguais em minutos, empilhei no pote e congelei sem grudar. Domingo é só tirar e ir pra grelha.',
      'Acabou aquela história de moldar um por um, sujando as mãos. Prensa, empilha, freezer — e ocupa quase nada de espaço.',
      'Comprei pra testar e virou fixo aqui. Hambúrguer caseiro perfeito, sem bagunça na cozinha.',
    ],
    externalRefPrefix: 'modelador-hamburguer-kit-',
  },
  'descascador-alho': {
    id: 'descascador-alho',
    route: '/descascador-alho',
    name: 'Descascador de Alho Prático — Corte e Descasque sem Cheiro nas Mãos',
    shortName: 'Descascador de Alho Prático',
    unit: ['Descascador', 'Descascadores'],
    image: 'descascador-alho.webp',
    imageSize: [1000, 1000],
    imageAlt: 'Descascador de alho prático',
    description: 'Chega de perder tempo descascando alho! Corte as pontas e remova a casca com facilidade, reduzindo o contato direto com o alho. Mais praticidade, menos bagunça e agilidade no preparo das suas receitas.',
    seo: {
      title: 'Descascador de Alho Prático — Corte e Descasque sem Cheiro nas Mãos | Dona Flora Utilidades',
      description: 'Chega de perder tempo descascando alho! Corte as pontas e remova a casca com facilidade, reduzindo o contato direto com o alho. Mais praticidade, menos bagunça e agilidade no preparo das suas receitas.',
      ogTitle: 'Descascador de Alho Prático — Corte e Descasque sem Cheiro nas Mãos',
      ogDescription: 'Chega de perder tempo descascando alho! Corte as pontas e remova a casca com facilidade, reduzindo o contato direto com o alho. Mais praticidade, menos bagunça e agilidade no preparo das suas receitas.',
    },
    // Cards no mesmo estilo dos outros: kit de 1 sem selo, uma linha curta em cada.
    offers: {
      1: { amount: 990, title: 'Descascador de Alho Prático — Kit com 1 unidade', text: 'Pra facilitar sua rotina' },
      2: { amount: 1790, title: 'Descascador de Alho Prático — Kit com 2 unidades', tag: 'LEVE MAIS, PAGUE MENOS', text: 'Leve o segundo por apenas R$ 8,00' },
      3: { amount: 2490, title: 'Descascador de Alho Prático — Kit com 3 unidades', tag: 'MÁXIMA ECONOMIA', text: 'Leve o terceiro por apenas R$ 7,00!', eachPrefix: 'Apenas ' },
    },
    defaultOffer: 3,
    // Mesmas clientes e ordem da página principal; textos autorizados para este produto.
    reviews: [
      'Descasco alho em segundos e a mão não fica com cheiro. Virou meu queridinho da cozinha.',
      'Corta a pontinha e já descasca, sem faca, sem bagunça. Prático demais.',
      'Comprei achando que era besteira, hoje não cozinho sem. Até cebolinha ele apara.',
    ],
    externalRefPrefix: 'descascador-alho-kit-',
  },
  'forma-silicone': {
    id: 'forma-silicone',
    route: '/forma-silicone',
    name: 'Forma de Silicone para Congelar Porções — Prepare, Congele e Use Quando Quiser',
    shortName: 'Forma de Silicone para Congelar Porções',
    unit: ['Forma de Silicone', 'Formas de Silicone'],
    image: 'forma-silicone.webp',
    imageSize: [1000, 1000],
    imageAlt: 'Forma de silicone para congelar porções',
    description: 'Organize suas refeições com muito mais praticidade! Congele carnes, molhos, caldos e temperos em porções individuais, desenforme com facilidade e utilize apenas o necessário. Menos desperdício, mais organização e agilidade na cozinha.',
    seo: {
      title: 'Forma de Silicone para Congelar Porções — Prepare, Congele e Use Quando Quiser | Dona Flora Utilidades',
      description: 'Organize suas refeições com muito mais praticidade! Congele carnes, molhos, caldos e temperos em porções individuais, desenforme com facilidade e utilize apenas o necessário. Menos desperdício, mais organização e agilidade na cozinha.',
      ogTitle: 'Forma de Silicone para Congelar Porções — Prepare, Congele e Use Quando Quiser',
      ogDescription: 'Organize suas refeições com muito mais praticidade! Congele carnes, molhos, caldos e temperos em porções individuais, desenforme com facilidade e utilize apenas o necessário. Menos desperdício, mais organização e agilidade na cozinha.',
    },
    // Cards no mesmo estilo dos outros: kit de 1 sem selo, uma linha curta em cada.
    offers: {
      1: { amount: 990, title: 'Forma de Silicone para Congelar Porções — Kit com 1 unidade', text: 'Pra facilitar sua rotina' },
      2: { amount: 1790, title: 'Forma de Silicone para Congelar Porções — Kit com 2 unidades', tag: 'DOBRE A PRATICIDADE', text: 'Uma pra carnes, outra pra molhos' },
      3: { amount: 2490, title: 'Forma de Silicone para Congelar Porções — Kit com 3 unidades', tag: 'MELHOR CUSTO-BENEFÍCIO', text: 'Carnes, molhos e temperos sempre à mão' },
    },
    defaultOffer: 3,
    // Mesmas clientes e ordem da página principal; textos autorizados para este produto.
    reviews: [
      'Congelo carne moída em porção e tiro só o que vou usar. Acabou descongelar o pacote inteiro.',
      'Molho, caldo, feijão — tudo em porção certinha, empilha no freezer e não ocupa espaço.',
      'Desenforma fácil, vai direto pra frigideira. Meal prep da semana resolvido em minutos.',
    ],
    externalRefPrefix: 'forma-silicone-kit-',
  },
  'cortador-temperos': {
    id: 'cortador-temperos',
    route: '/cortador-temperos',
    name: 'Cortador de Temperos e Legumes 6 Lâminas — Corte Tudo em Segundos',
    shortName: 'Cortador de Temperos e Legumes 6 Lâminas',
    unit: ['Cortador', 'Cortadores'],
    image: 'cortador-temperos.webp',
    imageSize: [1000, 1000],
    imageAlt: 'Cortador de temperos e legumes com 6 lâminas',
    description: 'Chega de perder tempo cortando temperos um por um! Com suas 6 lâminas, você corta cebolinhas, pimentas e legumes em pedaços uniformes com muito mais facilidade. Menos esforço e mais agilidade no preparo das suas receitas.',
    seo: {
      title: 'Cortador de Temperos e Legumes 6 Lâminas — Corte Tudo em Segundos | Dona Flora Utilidades',
      description: 'Chega de perder tempo cortando temperos um por um! Com suas 6 lâminas, você corta cebolinhas, pimentas e legumes em pedaços uniformes com muito mais facilidade. Menos esforço e mais agilidade no preparo das suas receitas.',
      ogTitle: 'Cortador de Temperos e Legumes 6 Lâminas — Corte Tudo em Segundos',
      ogDescription: 'Chega de perder tempo cortando temperos um por um! Com suas 6 lâminas, você corta cebolinhas, pimentas e legumes em pedaços uniformes com muito mais facilidade. Menos esforço e mais agilidade no preparo das suas receitas.',
    },
    // Cards no mesmo estilo dos outros: kit de 1 sem selo, uma linha curta em cada.
    // Kit de 3: "3 por menos que 2 avulsos" (R$ 34,90 contra 2 x R$ 19,90 = R$ 39,80).
    offers: {
      1: { amount: 1990, title: 'Cortador de Temperos e Legumes 6 Lâminas — Kit com 1 unidade', text: 'Pra agilizar o preparo das refeições' },
      2: { amount: 2790, title: 'Cortador de Temperos e Legumes 6 Lâminas — Kit com 2 unidades', tag: 'PRATICIDADE EM DOBRO', text: 'Um pra temperos, outro pra pimentas' },
      3: { amount: 3490, title: 'Cortador de Temperos e Legumes 6 Lâminas — Kit com 3 unidades', tag: 'LEVE 3 POR MENOS QUE 2 AVULSOS', text: 'Dois pra sua cozinha e um pra presentear' },
    },
    defaultOffer: 3,
    // Mesmas clientes e ordem da página principal; textos autorizados para este produto.
    reviews: [
      'Cebolinha cortada em segundos, tudo do mesmo tamanho. Acabou ficar picando um por um.',
      'Pressiona e sai tudo em rodelinha — vagem, pimenta, pepino. Prático demais.',
      'Comprei pra testar e virou fixo aqui. Preparo da semana em minutos.',
    ],
    externalRefPrefix: 'cortador-temperos-kit-',
  },
});

export const DEFAULT_PRODUCT = 'mini-mop';
export const SITE_URL = SITE;

export function getProduct(id) {
  const key = id == null || id === '' ? DEFAULT_PRODUCT : String(id);
  return Object.hasOwn(PRODUCTS, key) ? PRODUCTS[key] : null;
}

// Uma oferta (kit) do produto: quantidade, valor total e valor unitário, sempre do servidor.
export function getOffer(product, qty) {
  const q = Number(qty);
  const o = product && Object.hasOwn(product.offers, q) ? product.offers[q] : null;
  if (!o) return null;
  return { qty: q, amount: o.amount, unitPrice: Math.round(o.amount / q), title: o.title, externalRef: product.externalRefPrefix + q };
}
