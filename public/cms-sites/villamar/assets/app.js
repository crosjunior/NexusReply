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

/* diretório de lojas movido para /lp/villamar/lojas */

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
  },
  lojas(list){
    if(!list||!list.length)return;
    const activeCount=list.filter(i=>String(i.title||'').trim()).length;
    const countEl=$('#lojas-convite-count');
    if(countEl&&activeCount>0){
      countEl.textContent=`${activeCount} lojas e operações confirmadas`;
    }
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
