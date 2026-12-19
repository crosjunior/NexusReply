(()=>{
const $=(s,c=document)=>c.querySelector(s),$$=(s,c=document)=>[...c.querySelectorAll(s)];
const calmo=matchMedia('(prefers-reduced-motion: reduce)').matches;
const store={get:k=>{try{return localStorage.getItem(k)}catch(e){return null}},set:(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}}};
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl=u=>{u=String(u||'');return /^(https?:|mailto:|tel:|#|\/|\.\/|\.\.\/)/i.test(u)?u:'#'};
const digits=v=>String(v||'').replace(/\D/g,'');

let WHATS='551334725636', EMAIL='contato@villamarshopping.com.br';
const producao=/(^|\.)villamarshopping\.com\.br$/.test(location.hostname);

const topo=$('.topo'),prog=$('.progresso');
const rolar=()=>{if(!topo||!prog)return;topo.classList.toggle('solido',scrollY>40);const t=document.documentElement.scrollHeight-innerHeight;prog.style.transform=`scaleX(${t?scrollY/t:0})`};
addEventListener('scroll',rolar,{passive:true});rolar();
const burger=$('.burger');
const abrir=v=>{if(!topo||!burger)return;topo.classList.toggle('aberto',v);burger.setAttribute('aria-expanded',v)};
if(burger)burger.onclick=()=>abrir(!topo.classList.contains('aberto'));
$$('.menu a').forEach(a=>a.onclick=()=>abrir(false));
addEventListener('keydown',e=>e.key==='Escape'&&abrir(false));

const obs=new IntersectionObserver(es=>es.forEach(e=>{if(!e.isIntersecting)return;const a=$(`.menu a[href="#${e.target.id}"]`);if(a){$$('.menu a').forEach(x=>x.classList.remove('ativo'));a.classList.add('ativo')}}),{rootMargin:'-45% 0px -50% 0px'});
$$('section[id]').forEach(s=>obs.observe(s));
const rv=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('visto');rv.unobserve(e.target)}}),{rootMargin:'0px 0px -8% 0px'});
$$('.rv').forEach(el=>rv.observe(el));

/* contadores */
const fmt=n=>n.toLocaleString('pt-BR');
const cnt=new IntersectionObserver(es=>es.forEach(e=>{if(!e.isIntersecting)return;const el=e.target,n=+el.dataset.n,p=el.dataset.p||'';cnt.unobserve(el);if(calmo)return;const t0=performance.now();(function q(t){const k=Math.min(1,(t-t0)/1400);el.textContent=p+fmt(Math.round(n*(1-Math.pow(1-k,3))));k<1&&requestAnimationFrame(q)})(t0)}),{threshold:.6});
$$('[data-n]').forEach(el=>cnt.observe(el));

/* vídeos: o do topo pausa fora da tela */
const hv=$('#hero-video');
if(hv){if(calmo){hv.removeAttribute('autoplay');hv.pause()}else new IntersectionObserver(([e])=>e.isIntersecting?hv.play().catch(()=>{}):hv.pause()).observe(hv)}
const mar=$('#mar'),som=$('.som');
if(mar&&som){som.onclick=()=>{if(mar.paused){mar.volume=.35;mar.play().then(()=>som.setAttribute('aria-pressed','true')).catch(()=>{})}else{mar.pause();som.setAttribute('aria-pressed','false')}}}

/* motivos */
const bindMotivos=()=>{
  const mot=$$('.motivos li');
  mot.forEach(li=>{
    const btn=$('button',li);
    if(!btn)return;
    const on=()=>mot.forEach(x=>{x.classList.toggle('on',x===li);const b=$('button',x);if(b)b.setAttribute('aria-expanded',x===li)});
    li.onmouseenter=on;btn.onfocus=on;btn.onclick=on;
  });
};
bindMotivos();

/* área de influência */
let auto;const aneis=$$('.anel'),faixas=$$('.faixas button');
const faixa=i=>{aneis.forEach(a=>a.classList.toggle('on',+a.dataset.i===i));faixas.forEach(b=>{b.classList.toggle('on',+b.dataset.i===i);b.setAttribute('aria-pressed',+b.dataset.i===i)})};
[...aneis,...faixas].forEach(el=>{const f=()=>{clearInterval(auto);faixa(+el.dataset.i)};el.onmouseenter=f;el.onclick=f;el.onfocus=f});
if(faixas.length){faixa(0);if(!calmo){let i=0;auto=setInterval(()=>faixa(i=(i+1)%faixas.length),2600)}}

/* pisos */
const abas=$$('[role=tab]');
abas.forEach((b,i)=>{b.onclick=()=>abas.forEach(x=>{const s=x===b;x.setAttribute('aria-selected',s);x.tabIndex=s?0:-1;const p=$('#'+x.getAttribute('aria-controls'));if(p)p.hidden=!s});
b.onkeydown=e=>{const d={ArrowRight:1,ArrowLeft:-1}[e.key];if(d){const n=abas[(i+d+abas.length)%abas.length];n.focus();n.click()}}});

/* âncoras: leve inclinação */
const bindAncoras=()=>{
  if(!calmo&&matchMedia('(hover:hover)').matches)$$('.ancoras li').forEach(c=>{c.onmousemove=e=>{const r=c.getBoundingClientRect(),x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;c.style.transform=`rotateY(${x*10}deg) rotateX(${-y*10}deg) translateY(-4px)`};c.onmouseleave=()=>c.style.transform=''});
};
bindAncoras();

/* diretório de marcas: cards agrupados por piso + modal de detalhes da loja */
let piso='';
const busca=$('#busca'),total=$('#total-marcas'),dirList=$('.nomes');
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const normKey=s=>norm(s).replace(/[^a-z0-9]+/g,'');

const LOGO_BASE='/cms-sites/villamar/assets/logos/';
const BRAND_LOGO_MAP={
  renner:'renner.png',
  riachuelo:'riachuelo.png',
  ca:'cea.png',
  cea:'cea.png',
  cineflix:'cineflix.png',
  smartfit:'smartfit.png',
  havaianas:'havaianas.png',
  lupo:'lupo.png',
  cacaushow:'cacaushow.png',
  oticascarol:'oticascarol.png',
  oticazeiss:'zeiss.png',
  zeiss:'zeiss.png',
  zeissvisioncenter:'zeiss.png',
  cvc:'cvc.png',
  kallan:'kallan.png',
  casadasaliancas:'casadasaliancas.png',
  giraffas:'giraffas.png',
  spoleto:'spoleto.png',
  divinofogao:'divinofogao.png',
  chiquinhosorvetes:'chiquinho.png',
  chiquinho:'chiquinho.png',
  milkymoo:'milkymoo.png',
  reidomate:'reidomate.png',
  choppbrahma:'brahma.png',
  brahma:'brahma.png',
  donanice:'donanice.png',
  burgersbombeef:'bombeef.png',
  bombeef:'bombeef.png',
  magicgames:'magicgames.png',
  clubmen:'clubmen.png',
  lojasmel:'lojasmel.png'
};

const STORE_NUMBER_MAP={
  raizeiro:'1001',
  unhascariocas:'1006',
  escovaexpress:'1007',
  ninamakeup:'1011',
  belliotica:'1013',
  kidstok:'1018',
  atualbijoux:'1019',
  cvc:'1022',
  natusbarber:'1024',
  lojasmel:'1028',
  plushcore:'1035',
  itson:'1040',
  flowersbiju:'1041',
  oticamartins:'1042',
  natura:'1047',
  sthill:'1048/1050',
  lojadascalcinhas:'1052',
  sobrancelhas:'1053',
  havaianas:'1055',
  drogariasaopaulo:'1056',
  criscastro:'1061',
  lupo:'1067',
  redeph:'1068',
  oticazeiss:'1070',
  cafeteriaboulevard:'1078',
  casalagioia:'1082',
  oticascarol:'1091',
  mivi:'1094',
  renner:'1095',
  adrianak:'1096',
  casabauducco:'1098/1099',
  santaeugenia:'1100',
  miamibeachfit:'1101',
  miamiexpress:'1102',
  drdosono:'1103',
  bessie:'1105',
  clubmen:'1107',
  chiquinhosorvetes:'1109',
  hautt:'2022',
  mantegariadoporto:'2023',
  nitrojump:'2029',
  donanice:'2035',
  grupomendes:'2036',
  kopenhagen:'2042',
  oticamartinspremium:'2044',
  claro:'2052',
  casadasaliancas:'2057',
  kallan:'2059',
  florency:'2060',
  jucavalheiro:'2067',
  riachuelo:'2071',
  oticaoclus:'2072',
  sanfranciscocafe:'2080',
  veliesemijoias:'2096',
  ca:'2097',
  cea:'2097',
  oticaix:'2098',
  sscapaseacessorios:'2104',
  uemuracolchoes:'2105',
  reidomate:'2106',
  cantodocafe:'2111',
  visaolazer:'3001',
  zaplivros:'3027',
  belobrigadeiro:'3029',
  milkymoo:'3031',
  choppbrahma:'3032',
  tilinhasrestaurante:'3033',
  kfc:'3036/3037',
  giraffas:'3038',
  sucobagaco:'3039',
  mundodoscrepes:'3040',
  mordidela:'3041',
  grilleto:'3042',
  montanagrill:'3043',
  maniadechurrasco:'3045-3047',
  divinofogao:'3048',
  opaulistinha:'3050',
  doclaudiaocachorrao:'3051',
  cachorraodoclaudiao:'3051',
  capitaocorsario:'3053',
  cacaushow:'3054/3055',
  petboss:'3059',
  fortebarbearia:'3067',
  esmalteriahelo:'3068',
  lanessaconfeitaria:'3081',
  superlu:'3084',
  playcell:'3085',
  siljay:'3087',
  spoleto:'3092',
  churrasexpress:'3093',
  vivendadocamarao:'3094',
  rockabilly:'3096',
  cineflix:'3097/3098',
  gendai:'3099/3100',
  hamburgueriadobetao:'3102',
  guikids:'3105',
  bellagiodonuts:'3107',
  amfjoias:'3109',
  proteinshake:'3111',
  dimpudim:'3113',
  dipietroemporio:'3122',
  magicgames:'3123',
  milkshakemix:'3124'
};

const FLOOR_META={
  '1':{
    title:'Piso 1',
    subtitle:'Comércio de rua com escala de shopping — moda, beleza, óticas e conveniência',
    mapImg:'/cms-sites/villamar/assets/img/planta-1.webp',
    mapPdf:'/cms-sites/villamar/assets/plantas/planta-piso-1.pdf'
  },
  '2':{
    title:'Piso 2',
    subtitle:'Moda, acessórios e grandes marcas em corredores amplos',
    mapImg:'/cms-sites/villamar/assets/img/planta-2.webp',
    mapPdf:'/cms-sites/villamar/assets/plantas/planta-piso-2.pdf'
  },
  '3':{
    title:'Piso 3',
    subtitle:'Gastronomia panorâmica, cinema Cineflix e entretenimento',
    mapImg:'/cms-sites/villamar/assets/img/planta-3.webp',
    mapPdf:'/cms-sites/villamar/assets/plantas/planta-piso-3.pdf'
  },
  '':{
    title:'Academia & Operações Especiais',
    subtitle:'Operação de alto fluxo diário integrada ao empreendimento',
    mapImg:'/cms-sites/villamar/assets/img/mapa-3d.webp',
    mapPdf:''
  }
};

const cmsBrandLogos={};
const resolveLogoUrl=(name,explicit)=>{
  if(explicit&&String(explicit).trim())return String(explicit).trim();
  const k=normKey(name);
  if(cmsBrandLogos[k])return cmsBrandLogos[k];
  if(BRAND_LOGO_MAP[k])return LOGO_BASE+BRAND_LOGO_MAP[k];
  return '';
};
const resolveStoreNumber=(name,explicit)=>{
  const raw=String(explicit||'').trim();
  if(raw)return /^loja\b/i.test(raw)?raw:`Loja ${raw.replace(/^suc\s*/i,'')}`;
  const k=normKey(name);
  if(STORE_NUMBER_MAP[k])return `Loja ${STORE_NUMBER_MAP[k]}`;
  return '';
};
const getMonogram=name=>{
  const words=String(name||'').trim().split(/[\s&/-]+/).filter(Boolean);
  if(!words.length)return 'VM';
  if(words.length===1)return words[0].slice(0,2).toUpperCase();
  return (words[0][0]+words[1][0]).toUpperCase();
};
const getMonogramTone=name=>{
  let h=0;const s=String(name||'');
  for(let i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))>>>0;
  return h%4;
};

let storesCatalog=[];
const parseStaticStores=()=>{
  if(!dirList)return [];
  return $$('li',dirList).map((li,idx)=>{
    const sp=$('span',li);
    const floorText=sp?sp.textContent.trim():'';
    const clone=li.cloneNode(true);
    const spc=$('span',clone);if(spc)spc.remove();
    const name=clone.textContent.trim();
    const rawPiso=String(li.dataset.piso||'').trim();
    const m=rawPiso.match(/[123]/);
    const pNum=m?m[0]:'';
    return {
      id:`static-${idx}`,
      name,
      piso:pNum,
      floorLabel:pNum?`Piso ${pNum}`:(floorText||'Operação'),
      numero:resolveStoreNumber(name,li.dataset.numero||''),
      logo:resolveLogoUrl(name,li.dataset.logo||''),
      segmento:pNum?'':floorText,
      descricao:''
    };
  }).filter(s=>s.name);
};
storesCatalog=parseStaticStores();

/* Modal de detalhes da loja */
let brandModal=null,lastFocusEl=null;
const ensureBrandModal=()=>{
  if(brandModal)return brandModal;
  const el=document.createElement('div');
  el.id='brand-detail-modal';
  el.className='brand-modal';
  el.setAttribute('role','dialog');
  el.setAttribute('aria-modal','true');
  el.setAttribute('aria-labelledby','bm-title');
  el.hidden=true;
  el.innerHTML=`
    <div class="bm-backdrop" data-bm-close="1"></div>
    <div class="bm-dialog" role="document">
      <button type="button" class="bm-close" data-bm-close="1" aria-label="Fechar detalhes da loja">×</button>
      <div class="bm-header">
        <div class="bm-logo-box" id="bm-logo-box"></div>
        <div class="bm-head-info">
          <div class="bm-badges" id="bm-badges"></div>
          <h3 id="bm-title"></h3>
          <p class="bm-subtitle" id="bm-subtitle"></p>
        </div>
      </div>
      <div class="bm-map-section">
        <div class="bm-map-head">
          <span class="bm-map-label" id="bm-map-label"></span>
          <div class="bm-map-tabs" id="bm-map-tabs">
            <button type="button" class="bm-zoom-btn" id="bm-tab-3d" aria-pressed="true">Mapa 3D</button>
            <button type="button" class="bm-zoom-btn" id="bm-tab-route" aria-pressed="false">Traçar rota</button>
          </div>
        </div>
        <div class="bm-map-frame bm-map-3d-wrap" id="bm-map-frame">
          <iframe id="bm-map-iframe" title="Mapa 3D interativo do Villamar Shopping" loading="lazy" allow="fullscreen"></iframe>
          <span class="bm-map-pin" id="bm-map-pin"></span>
        </div>
        <div class="bm-actions" id="bm-actions"></div>
      </div>
    </div>
  `;
  document.body.appendChild(el);
  el.addEventListener('click',e=>{
    if(e.target.closest('[data-bm-close]'))closeBrandModal();
  });
  brandModal=el;
  return el;
};

const closeBrandModal=()=>{
  if(!brandModal||brandModal.hidden)return;
  brandModal.hidden=true;
  document.body.classList.remove('bm-open');
  const ifr=$('#bm-map-iframe',brandModal);
  if(ifr)ifr.src='about:blank';
  if(lastFocusEl&&typeof lastFocusEl.focus==='function'){lastFocusEl.focus();lastFocusEl=null}
};

const openBrandModal=storeItem=>{
  if(!storeItem)return;
  lastFocusEl=document.activeElement;
  const modal=ensureBrandModal();
  const fMeta=FLOOR_META[storeItem.piso]||FLOOR_META[''];
  const logoUrl=resolveLogoUrl(storeItem.name,storeItem.logo);
  const numeroText=storeItem.numero||(storeItem.piso?'Localização em definição':'Espaço dedicado');
  const logoBox=$('#bm-logo-box',modal);
  if(logoUrl){
    logoBox.innerHTML=`<img src="${esc(logoUrl)}" alt="Logo ${esc(storeItem.name)}">`;
    const im=$('img',logoBox);
    if(im)im.onerror=()=>{logoBox.innerHTML=`<span class="bm-monogram tone-${getMonogramTone(storeItem.name)}">${esc(getMonogram(storeItem.name))}</span>`};
  }else{
    logoBox.innerHTML=`<span class="bm-monogram tone-${getMonogramTone(storeItem.name)}">${esc(getMonogram(storeItem.name))}</span>`;
  }
  const badges=$('#bm-badges',modal);
  badges.innerHTML=`<span class="bm-pill bm-pill-floor">${esc(storeItem.floorLabel)}</span>`+
    `<span class="bm-pill bm-pill-num">${esc(numeroText)}</span>`+
    (storeItem.segmento&&storeItem.segmento!==storeItem.floorLabel?`<span class="bm-pill bm-pill-seg">${esc(storeItem.segmento)}</span>`:'');
  $('#bm-title',modal).textContent=storeItem.name;
  $('#bm-subtitle',modal).textContent=storeItem.descricao||fMeta.subtitle;
  $('#bm-map-label',modal).textContent=`Mapa 3D · ${storeItem.floorLabel}${storeItem.numero?' — '+storeItem.numero:''}`;

  const qParams=new URLSearchParams({embed:'1',store:storeItem.name});
  if(storeItem.numero)qParams.set('unit',storeItem.numero);
  if(storeItem.piso)qParams.set('floor',storeItem.piso);
  const map3dEmbedUrl=`/cms-sites/villamar/mapa-3d/index.html?${qParams.toString()}`;
  const map3dFullParams=new URLSearchParams({store:storeItem.name});
  if(storeItem.numero)map3dFullParams.set('unit',storeItem.numero);
  if(storeItem.piso)map3dFullParams.set('floor',storeItem.piso);
  const map3dFullUrl=`/cms-sites/villamar/mapa-3d/index.html?${map3dFullParams.toString()}`;
  const routeEmbedUrl=`/diretorio/villamar?embed=1&q=${encodeURIComponent(storeItem.name)}`;
  const routeFullUrl=`/diretorio/villamar?q=${encodeURIComponent(storeItem.name)}`;

  const ifr=$('#bm-map-iframe',modal);
  const tab3d=$('#bm-tab-3d',modal);
  const tabRoute=$('#bm-tab-route',modal);
  const setMode=mode=>{
    const isRoute=mode==='route';
    if(ifr)ifr.src=isRoute?routeEmbedUrl:map3dEmbedUrl;
    if(tab3d)tab3d.setAttribute('aria-pressed',String(!isRoute));
    if(tabRoute)tabRoute.setAttribute('aria-pressed',String(isRoute));
    $('#bm-map-label',modal).textContent=(isRoute?'Trajeto até a loja · ':'Mapa 3D · ')+`${storeItem.floorLabel}${storeItem.numero?' — '+storeItem.numero:''}`;
  };
  if(tab3d)tab3d.onclick=()=>setMode('3d');
  if(tabRoute)tabRoute.onclick=()=>setMode('route');
  setMode('3d');

  $('#bm-map-pin',modal).textContent=`${storeItem.floorLabel}${storeItem.numero?' · '+storeItem.numero:''}`;
  const actions=$('#bm-actions',modal);
  actions.innerHTML=`<a class="btn btn-ciano bm-btn-sm" href="${esc(map3dFullUrl)}" target="_blank" rel="noopener">Explorar no Mapa 3D ↗</a>`+
    `<a class="btn btn-navy bm-btn-sm" href="${esc(routeFullUrl)}" target="_blank" rel="noopener">📍 Traçar rota em tela cheia</a>`;
  modal.hidden=false;
  document.body.classList.add('bm-open');
  const closeBtn=$('.bm-close',modal);
  if(closeBtn)closeBtn.focus();
};

addEventListener('keydown',e=>{
  if(e.key==='Escape'&&brandModal&&!brandModal.hidden)closeBrandModal();
});

const renderBrandCardHtml=(s,idx)=>{
  const logoUrl=resolveLogoUrl(s.name,s.logo);
  const monogram=`<span class="mc-monogram tone-${getMonogramTone(s.name)}" aria-hidden="true">${esc(getMonogram(s.name))}</span>`;
  const logoHtml=logoUrl
    ?`<img src="${esc(logoUrl)}" alt="Logo ${esc(s.name)}" loading="lazy" data-monogram="${esc(getMonogram(s.name))}" data-tone="${getMonogramTone(s.name)}">`
    :monogram;
  const numBadge=s.numero?`<span class="mc-num">${esc(s.numero)}</span>`:'';
  const floorBadge=`<span class="mc-floor">${esc(s.floorLabel)}</span>`;
  return `<li class="marca-card-item"><button type="button" class="marca-card" data-store-idx="${idx}" aria-label="Ver detalhes de ${esc(s.name)}, ${esc(s.floorLabel)}${s.numero?', '+esc(s.numero):''}"><div class="mc-logo">${logoHtml}</div><div class="mc-body"><strong class="mc-name">${esc(s.name)}</strong><div class="mc-meta">${numBadge}${floorBadge}</div></div></button></li>`;
};

const bindCardImgFallbacks=root=>{
  $$('.mc-logo img',root).forEach(img=>{
    img.onerror=()=>{
      const sp=document.createElement('span');
      sp.className=`mc-monogram tone-${img.dataset.tone||'0'}`;
      sp.setAttribute('aria-hidden','true');
      sp.textContent=img.dataset.monogram||'VM';
      img.replaceWith(sp);
    };
  });
};

let lastFilteredStores=[];
let searchDebounceTimer=null;
let lastTrackedSearch='';

const filtrar=()=>{
  if(!dirList)return;
  const qRaw=busca?busca.value.trim():'';
  const q=norm(qRaw);
  const filtered=storesCatalog.filter(s=>{
    if(piso&&s.piso!==piso)return false;
    if(!q)return true;
    return norm(s.name).includes(q)||norm(s.numero).includes(q)||norm(s.floorLabel).includes(q)||norm(s.segmento).includes(q);
  });
  lastFilteredStores=filtered;
  const n=filtered.length;
  if(total)total.textContent=n?`${n} ${n>1?'marcas':'marca'}`:'Nenhuma marca com esse nome. Sua marca pode ser a primeira: fale com o comercial.';

  if(!n){
    dirList.className='nomes nomes-vazio';
    dirList.innerHTML='<li class="marcas-empty">Nenhuma marca encontrada para o filtro selecionado.</li>';
    return;
  }

  const order=['1','2','3',''];
  const groups=[];
  if(!piso){
    order.forEach(fl=>{
      const items=filtered.filter(s=>s.piso===fl);
      if(items.length)groups.push({floor:fl,items});
    });
  }else{
    groups.push({floor:piso,items:filtered});
  }

  let runningIdx=0;
  const flatRendered=[];
  dirList.className='nomes nomes-grupos';
  dirList.innerHTML=groups.map(g=>{
    const meta=FLOOR_META[g.floor]||FLOOR_META[''];
    const countLabel=`${g.items.length} ${g.items.length>1?'marcas':'marca'}`;
    const cardsHtml=g.items.map(s=>{
      const idx=runningIdx++;
      flatRendered.push(s);
      return renderBrandCardHtml(s,idx);
    }).join('');
    return `<li class="piso-grupo" data-piso-grupo="${esc(g.floor||'especial')}"><div class="piso-grupo-head"><div class="piso-grupo-titulo"><span class="piso-badge">${esc(meta.title)}</span><span class="piso-sub">${esc(meta.subtitle)}</span></div><span class="piso-count">${esc(countLabel)}</span></div><ul class="marcas-grid">${cardsHtml}</ul></li>`;
  }).join('');

  lastFilteredStores=flatRendered;
  bindCardImgFallbacks(dirList);
};

if(dirList){
  dirList.addEventListener('click',e=>{
    const card=e.target.closest('.marca-card');
    if(!card)return;
    const idx=Number(card.dataset.storeIdx);
    if(!Number.isNaN(idx)&&lastFilteredStores[idx]){
      openBrandModal(lastFilteredStores[idx]);
    }
  });
}

if(busca){
  busca.dataset.nexusSearchBound='1';
  busca.oninput=()=>{
    filtrar();
    clearTimeout(searchDebounceTimer);
    const qVal=busca.value.trim();
    if(!qVal){lastTrackedSearch='';return}
    searchDebounceTimer=setTimeout(()=>{
      const qNow=busca.value.trim();
      if(!qNow||qNow===lastTrackedSearch)return;
      lastTrackedSearch=qNow;
      if(typeof window.NEXUS_TRACK_LP_SEARCH==='function'){
        window.NEXUS_TRACK_LP_SEARCH(qNow,lastFilteredStores.length);
      }
    },600);
  };
}
$$('[data-fp]').forEach(b=>b.onclick=()=>{piso=b.dataset.fp;$$('[data-fp]').forEach(x=>x.setAttribute('aria-pressed',x===b));filtrar()});
filtrar();

/* galeria */
const luz=$('dialog.luz'),li=luz?$('img',luz):null,lp=luz?$('p',luz):null;let at=0,todas=false;
const getTiles=()=>$$('.galeria button');
const vis=()=>getTiles().filter(t=>!t.hidden&&!t.classList.contains('extra'));
const ver=i=>{const v=vis();if(!v.length||!li||!lp)return;at=(i+v.length)%v.length;const t=v[at];li.src=t.dataset.full;const im=$('img',t);li.alt=im?im.alt:'';lp.textContent=(im?im.alt:'')+'. Imagem preliminar, sujeita a alteração.'};
const bindGaleria=()=>{
  const tiles=getTiles();
  tiles.forEach(t=>{t.onclick=()=>{ver(vis().indexOf(t));luz&&luz.showModal()}});
  const mais=$('.mais');
  const extras=c=>{const cur=getTiles();cur.forEach((t,i)=>t.classList.toggle('extra',!todas&&!c&&i>=12));if(mais){mais.hidden=todas||!!c||cur.length<=12;mais.textContent=`Ver todas as ${cur.length} imagens`}};
  if(mais)mais.onclick=()=>{todas=true;extras('')};
  $$('[data-fg]').forEach(b=>b.onclick=()=>{const c=b.dataset.fg;extras(c);$$('[data-fg]').forEach(x=>x.setAttribute('aria-pressed',x===b));getTiles().forEach(t=>{t.hidden=!!c&&t.dataset.c!==c;t.classList.toggle('g',!c&&['fachada-1','interna-04'].some(n=>(t.dataset.full||'').includes(n+'.')))})});
  extras('');
};
if(luz){
  $('.x',luz).onclick=()=>luz.close();$('.ant',luz).onclick=()=>ver(at-1);$('.prox',luz).onclick=()=>ver(at+1);
  luz.onclick=e=>e.target===luz&&luz.close();
  luz.onkeydown=e=>{if(e.key==='ArrowLeft')ver(at-1);if(e.key==='ArrowRight')ver(at+1)};
}
bindGaleria();

/* imprensa */
const tr=$('.noticias');
if(tr)$$('[data-rolar]').forEach(b=>b.onclick=()=>tr.scrollBy({left:+b.dataset.rolar*348,behavior:calmo?'auto':'smooth'}));

/* mapa: carrega quando entrar na viewport */
const mapa=$('.mapa');
if(mapa&&mapa.dataset.src){
  new IntersectionObserver(([e],o)=>{
    if(!e.isIntersecting)return;
    o.disconnect();
    const f=document.createElement('iframe');
    f.title='Mapa da localização do Villamar Shopping';
    f.loading='lazy';
    f.src=mapa.dataset.src;
    mapa.prepend(f);
    const im=$('img',mapa);if(im)im.remove();
  },{rootMargin:'300px'}).observe(mapa);
}

/* formulário integrado ao CRM NexusReply + fallback WhatsApp/e-mail */
const form=$('#form-contato'),ret=$('.retorno'),cel=$('#celular');
if(cel)cel.oninput=()=>{const d=cel.value.replace(/\D/g,'').slice(0,11);cel.value=d.length>10?d.replace(/(\d{2})(\d{5})(\d{4})/,'($1) $2-$3'):d.length>6?d.replace(/(\d{2})(\d{4})(\d*)/,'($1) $2-$3'):d.length>2?d.replace(/(\d{2})(\d*)/,'($1) $2'):d};
if(form&&ret){
  form.onsubmit=async e=>{
    e.preventDefault();
    const d=Object.fromEntries(new FormData(form));
    const txt=`Olá! ${d.assunto}.\n\nNome: ${d.nome}\nEmpresa: ${d.empresa}\nE-mail: ${d.email}\nCelular: ${d.celular}${d.mensagem?`\n\n${d.mensagem}`:''}\n\nEnviado pelo site do Villamar Shopping.`;
    window.dataLayer&&window.dataLayer.push({event:'lead_villamar',assunto:d.assunto});
    const links=`<p><a class="btn btn-navy" target="_blank" rel="noopener" href="https://api.whatsapp.com/send/?phone=${WHATS}&text=${encodeURIComponent(txt)}">Abrir no WhatsApp</a> <a class="btn btn-ciano" href="mailto:${EMAIL}?subject=${encodeURIComponent(d.assunto+' – '+d.empresa)}&body=${encodeURIComponent(txt)}">Enviar por e-mail</a></p>`;
    const mostrar=m=>{ret.innerHTML=m;ret.hidden=false;ret.scrollIntoView({block:'nearest',behavior:calmo?'auto':'smooth'})};
    const btn=form.querySelector('button[type="submit"]');
    if(btn){btn.disabled=true}
    try{
      if(typeof window.NEXUS_SEND_LEAD==='function'){
        const res=await window.NEXUS_SEND_LEAD({
          name:String(d.nome||'').trim(),
          email:String(d.email||'').trim(),
          phone:String(d.celular||'').trim(),
          company:String(d.empresa||'').trim(),
          interest:[d.assunto,d.empresa,d.mensagem].filter(Boolean).join(' — '),
          unit:'Villamar Shopping',
          empreendimento_slug:'shopping-villamar',
          source:'lp_villamar_contato'
        });
        if(res&&res.ok!==false&&!res.skipped){
          form.reset();
          if(typeof window.NEXUS_SHOW_WHATSAPP_CONFIRMATION==='function'){
            window.NEXUS_SHOW_WHATSAPP_CONFIRMATION(ret,{
              nomeEmpreendimento:res.nome_empreendimento||'Villamar Shopping',
              leadCodigo:res.lead_codigo||'',
              whatsappNumber:res.whatsapp_number||WHATS,
              whatsappUrl:res.whatsapp_url||'',
              whatsappMessage:res.whatsapp_message||'',
              fallbackEmail:EMAIL
            });
            ret.scrollIntoView({block:'nearest',behavior:calmo?'auto':'smooth'});
          }else{
            const refCode=res.lead_codigo?` (Ref: #${res.lead_codigo})`:'';
            const waText=res.whatsapp_message||`Olá! Acabei de enviar meus dados no site do Villamar Shopping e gostaria de receber as informações solicitadas pelo WhatsApp.${refCode}`;
            const waHref=res.whatsapp_url||`https://wa.me/${WHATS}?text=${encodeURIComponent(waText)}`;
            mostrar(`<strong>Recebemos seu contato!${refCode}</strong> Nossa equipe comercial já recebeu seus dados.<p><a class="btn btn-navy" target="_blank" rel="noopener noreferrer" href="${waHref}">Receber informações agora no WhatsApp</a></p>`);
          }
          return;
        }
      }
      mostrar('<strong>Mensagem pronta.</strong> Escolha por onde enviar diretamente à nossa equipe:'+links);
    }catch(_){
      mostrar('<strong>Use um dos canais abaixo</strong> para enviar sua mensagem diretamente à nossa equipe:'+links);
    }finally{
      if(btn){btn.disabled=false}
    }
  };
}

/* cookies e medição (Google Tag Manager só com aceite, só no domínio oficial) */
const ck=$('.cookies');
const gtm=()=>{if(!producao)return;window.dataLayer=window.dataLayer||[];dataLayer.push({'gtm.start':Date.now(),event:'gtm.js'});const s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtm.js?id=GTM-58GRPRW7';document.head.appendChild(s)};
if(ck){
  const c=store.get('vm-cookies');
  if(c==='sim')gtm();else if(!c)setTimeout(()=>ck.hidden=false,2500);
  $$('[data-ck]',ck).forEach(b=>b.onclick=()=>{store.set('vm-cookies',b.dataset.ck);ck.hidden=true;b.dataset.ck==='sim'&&gtm()});
}

/* maquete 3D: carrega só quando o visitante pede; no celular abre em tela cheia */
(()=>{const caixa=$('.m3d');if(!caixa)return;
const capa=$('.m3d-capa',caixa),fechar=$('.m3d-fechar');
if(!capa||!fechar)return;
capa.addEventListener('click',()=>{
  if(matchMedia('(max-width:900px)').matches){location.href=capa.dataset.src;return}
  const f=document.createElement('iframe');f.src=capa.dataset.src;f.title='Maquete 3D do Villamar Shopping';f.allow='fullscreen';
  capa.hidden=true;capa.style.display='none';caixa.appendChild(f);fechar.hidden=false;
  caixa.scrollIntoView({behavior:'smooth',block:'center'});
});
fechar.addEventListener('click',()=>{const f=$('iframe',caixa);if(f)f.remove();capa.hidden=false;capa.style.display='';fechar.hidden=true});
})();

/* evita colisão entre botão WhatsApp (.zap) e launcher do Webchat NexusReply */
const syncChatOffset=()=>{document.body.classList.toggle('has-nexus-chat',!!($('#nexus-webchat-launcher')||$('#cb-launch')))};
syncChatOffset();
if('MutationObserver' in window){new MutationObserver(syncChatOffset).observe(document.body,{childList:true})}

/* ---------- Ganchos do CMS NexusReply ---------- */
window.CMS_HOOKS={
  __settings(st){
    if(!st||typeof st!=='object')return;
    if(st.cor_primaria)document.documentElement.style.setProperty('--navy',st.cor_primaria);
    if(st.cor_destaque)document.documentElement.style.setProperty('--ciano',st.cor_destaque);
    if(st.whatsapp){
      const d=digits(st.whatsapp);
      if(d.length>=10){
        WHATS=d.startsWith('55')?d:'55'+d;
        const waHref=`https://api.whatsapp.com/send/?phone=${WHATS}&text=${encodeURIComponent('Olá! Quero abrir uma loja no Villamar Shopping.')}`;
        $$('[data-cms-wa],[data-cms-wa-btn],[data-cms-wa-footer]').forEach(a=>{a.href=waHref});
        const waSpan=$('[data-cms-wa] span');
        if(waSpan)waSpan.innerHTML=`<small>Comercialização de lojas, quiosques e mídia</small>WhatsApp ${esc(st.whatsapp)}`;
        const waFt=$('[data-cms-wa-footer]');
        if(waFt)waFt.textContent=`WhatsApp ${st.whatsapp}`;
      }
    }
    if(st.telefone){
      const d=digits(st.telefone);
      const telEl=$('[data-cms-tel]');
      if(telEl&&d.length>=10){
        telEl.href=`tel:+${d.startsWith('55')?d:'55'+d}`;
        const sp=$('span',telEl);if(sp)sp.innerHTML=`<small>Fale conosco</small>${esc(st.telefone)}`;
      }
    }
    if(st.imprensa_telefone){
      const d=digits(st.imprensa_telefone);
      const impEl=$('[data-cms-imprensa]');
      if(impEl&&d.length>=10){
        impEl.href=`tel:+${d.startsWith('55')?d:'55'+d}`;
        const sp=$('span',impEl);if(sp)sp.innerHTML=`<small>Assessoria de imprensa</small>${esc(st.imprensa_telefone)}`;
      }
    }
    if(st.email){
      EMAIL=st.email;
      $$('[data-cms-email],[data-cms-email-footer]').forEach(a=>{a.href=`mailto:${st.email}`});
      const emSp=$('[data-cms-email] span');if(emSp)emSp.innerHTML=`<small>E-mail</small>${esc(st.email)}`;
      const emFt=$('[data-cms-email-footer]');if(emFt)emFt.textContent=st.email;
    }
    if(st.instagram){
      $$('[data-cms-ig],[data-cms-ig-footer]').forEach(a=>{a.href=safeUrl(st.instagram)});
      const handle=st.instagram.replace(/\/+$/,'').split('/').pop();
      const igSp=$('[data-cms-ig] span');if(igSp&&handle)igSp.innerHTML=`<small>Instagram</small>@${esc(handle.replace(/^@/,''))}`;
    }
    if(st.youtube){
      $$('[data-cms-yt],[data-cms-yt-footer]').forEach(a=>{a.href=safeUrl(st.youtube)});
    }
    if(st.trabalhe_conosco){
      const g=$('[data-cms-gupy]');
      if(g){
        g.href=safeUrl(st.trabalhe_conosco);
        const sp=$('span',g);if(sp)sp.innerHTML=`<small>Trabalhe conosco</small>${esc(st.trabalhe_conosco.replace(/^https?:\/\//,'').replace(/\/+$/,''))}`;
      }
    }
    if(st.endereco){
      const addr=$('[data-cms-endereco]');
      if(addr)addr.innerHTML=`<b>Villamar Shopping</b><br>${esc(st.endereco).replace(/\n/g,'<br>')}`;
    }
  },
  diferenciais(list){
    if(!list||!list.length)return;
    const ul=$('.motivos');if(!ul)return;
    const MOTIVO_IMGS=[
      '/cms-sites/villamar/assets/img/motivo-fluxo.webp',
      '/cms-sites/villamar/assets/img/motivo-visibilidade.webp',
      '/cms-sites/villamar/assets/img/motivo-regiao.webp',
      '/cms-sites/villamar/assets/img/motivo-localizacao.webp',
      '/cms-sites/villamar/assets/img/motivo-infra.webp',
      '/cms-sites/villamar/assets/img/motivo-mix.webp'
    ];
    const withImgs=list.filter(i=>{const d=i.data||{};return !!(d.imagem||d.image||d.foto)});
    const itemsToRender=withImgs.length>=4?withImgs:list;
    ul.innerHTML=itemsToRender.map((i,idx)=>{
      const d=i.data||{};
      const fallback=MOTIVO_IMGS[idx%MOTIVO_IMGS.length];
      let img=String(d.imagem||d.image||d.foto||'').trim();
      if(!img||/motivo-\d+\.webp$/i.test(img))img=fallback;
      return `<li class="${idx===0?'on':''}"><img src="${esc(img)}" alt="${esc(i.title||'')}" loading="lazy" data-fallback="${esc(fallback)}"><button aria-expanded="${idx===0?'true':'false'}"><strong>${esc(i.title)}</strong><span>${esc(d.texto||d.descricao||'')}</span></button></li>`;
    }).join('');
    $$('img[data-fallback]',ul).forEach(im=>{
      im.onerror=()=>{
        const fb=im.dataset.fallback;
        if(fb&&im.src!==fb&&!im.dataset.fbApplied){im.dataset.fbApplied='1';im.src=fb;}
      };
    });
    bindMotivos();
  },
  marcas(list){
    if(!list||!list.length)return;
    list.forEach(i=>{
      const d=i.data||{};
      const logo=i.image_url||d.logo||d.logo_url||'';
      if(logo&&i.title)cmsBrandLogos[normKey(i.title)]=logo;
    });
    const withLogo=list.filter(i=>(i.data&&i.data.logo)||i.image_url);
    if(withLogo.length>=4){
      const half=Math.ceil(withLogo.length/2);
      const rows=[withLogo.slice(0,half),withLogo.slice(half)];
      $$('.esteira ul').forEach((ul,rIdx)=>{
        const r=rows[rIdx]&&rows[rIdx].length?rows[rIdx]:rows[0];
        const items=r.map(i=>`<li><img src="${esc(i.image_url||(i.data&&i.data.logo)||'')}" alt="${esc(i.title)}"></li>`).join('');
        const dup=r.map(i=>`<li aria-hidden="true"><img src="${esc(i.image_url||(i.data&&i.data.logo)||'')}" alt=""></li>`).join('');
        ul.innerHTML=items+dup;
      });
    }
    const anchors=list.filter(i=>i.featured);
    if(anchors.length){
      const ul=$('.ancoras');
      if(ul){
        const conv=$('.convite',ul);
        const convHtml=conv?conv.outerHTML:'<li class="convite"><h3>Sua operação pode ser a próxima</h3><p>Ainda há oportunidades para grandes formatos.</p><a class="btn btn-navy" href="#contato">Falar com o comercial</a></li>';
        ul.innerHTML=anchors.map(i=>{
          const d=i.data||{};
          const logoUrl=i.image_url||d.logo||'';
          const logo=logoUrl?`<img src="${esc(logoUrl)}" alt="Logo ${esc(i.title)}" loading="lazy">`:`<span class="nome">${esc(i.title)}</span>`;
          return `<li><div class="logo">${logo}</div><h3>${esc(i.title)}</h3><p>${esc(d.descricao||d.segmento||'')}</p></li>`;
        }).join('')+convHtml;
        bindAncoras();
      }
    }
    if(storesCatalog.length){
      storesCatalog=storesCatalog.map(s=>({...s,logo:resolveLogoUrl(s.name,s.logo)}));
      filtrar();
    }
  },
  lojas(list){
    if(!list||!list.length)return;
    storesCatalog=list.map((i,idx)=>{
      const d=i.data||{};
      const rawPiso=String(d.piso||'').trim();
      const m=rawPiso.match(/[123]/);
      const pNum=m?m[0]:'';
      const label=pNum?`Piso ${pNum}`:(rawPiso||d.segmento||'Operação');
      const explicitLogo=i.image_url||d.logo||d.logo_url||d.imagem||'';
      const explicitNum=d.numero||d.loja||d.codigo||d.store_number||d.unidade||'';
      return {
        id:i.id||`cms-${idx}`,
        name:String(i.title||'').trim(),
        piso:pNum,
        floorLabel:label,
        numero:resolveStoreNumber(i.title,explicitNum),
        logo:resolveLogoUrl(i.title,explicitLogo),
        segmento:String(d.segmento||'').trim(),
        descricao:String(d.descricao||d.texto||'').trim()
      };
    }).filter(s=>s.name);
    const countEl=$('#lojas-convite-count');
    if(countEl&&storesCatalog.length>0){
      countEl.textContent=`${storesCatalog.length} lojas e operações confirmadas`;
    }
    filtrar();
  },
  marcos(list){
    if(!list||!list.length)return;
    const ol=$('#grupo .linha');if(!ol)return;
    ol.innerHTML=list.map(i=>`<li><b>${esc((i.data||{}).ano||'')}</b>${esc(i.title)}</li>`).join('');
  },
  noticias(list){
    if(!list||!list.length)return;
    const box=$('.noticias');if(!box)return;
    box.innerHTML=list.map(i=>{
      const d=i.data||{};
      const img=d.imagem?`<img src="${esc(d.imagem)}" alt="" loading="lazy">`:'';
      return `<a href="${esc(safeUrl(d.link||'#'))}" target="_blank" rel="noopener">${img}<div><small>${esc(d.fonte||'Imprensa')}</small><p>${esc(i.title)}</p></div></a>`;
    }).join('');
  },
  faq(list){
    if(!list||!list.length)return;
    const box=$('#duvidas .duas > div:last-child');if(!box)return;
    box.innerHTML=list.map(i=>`<details><summary>${esc(i.title)}</summary><p>${esc((i.data||{}).resposta||'')}</p></details>`).join('');
  },
  carrosseis(list){
    if(!list||!list.length)return;
    const galItem=list.find(i=>Array.isArray((i.data||{}).slides)&&(i.data||{}).slides.length);
    if(!galItem)return;
    const gal=$('.galeria');if(!gal)return;
    gal.innerHTML=galItem.data.slides.map((s,idx)=>{
      const img=s.image||'';
      const cap=s.title||'';
      const cat=String(s.text||'').trim().toLowerCase()||'interior';
      return `<button class="${idx===0?'g':''}" data-c="${esc(cat)}" data-full="${esc(img)}"><img src="${esc(img)}" alt="${esc(cap)}" loading="lazy"><span>${esc(cap)}</span></button>`;
    }).join('');
    todas=false;
    bindGaleria();
  }
};
})();
