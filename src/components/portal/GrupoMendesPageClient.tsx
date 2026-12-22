"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Award,
  BedDouble,
  BriefcaseBusiness,
  Building,
  Building2,
  Check,
  ChevronDown,
  Compass,
  ConciergeBell,
  Crown,
  FileSignature,
  Gem,
  Handshake,
  HardHat,
  Heart,
  HeartHandshake,
  KeyRound,
  LandPlot,
  LineChart,
  Mail,
  Map,
  MapPin,
  Medal,
  MessagesSquare,
  Mic,
  Phone,
  Plane,
  Radio,
  ReceiptText,
  RefreshCw,
  Rocket,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkle,
  Sparkles,
  Store,
  Sun,
  Target,
  Trophy,
  UserRound,
  UsersRound,
  Wallet,
  Zap,
} from "lucide-react";

interface GrupoMendesPageClientProps {
  portalSlug: string;
  portalName: string;
}

const IMG_BASE = "/cms-sites/grupomendes/img";

const HERO_SLIDES = [
  {
    src: `${IMG_BASE}/tower_navegantes.webp`,
    alt: "Residencial Navegantes — Ponta da Praia, Santos",
    caption: "Residencial Navegantes · Ponta da Praia · Santos",
  },
  {
    src: `${IMG_BASE}/corporate.webp`,
    alt: "Praiamar Corporate — Aparecida, Santos",
    caption: "Praiamar Corporate · Aparecida · Santos",
  },
  {
    src: `${IMG_BASE}/brisamar.webp`,
    alt: "Brisamar Shopping — São Vicente",
    caption: "Brisamar Shopping · São Vicente",
  },
];

const MARQUEE_BRANDS = [
  { name: "Praiamar Shopping", color: "text-[#00AEEF]" },
  { name: "Brisamar Shopping", color: "text-[#00D1C1]" },
  { name: "Praiamar Corporate", color: "text-[#D4B45A]" },
  { name: "Miramar Construtora", color: "text-[#FF6B4A]" },
  { name: "Sheraton Santos Hotel", color: "text-[#00D1C1]" },
  { name: "Parque Balneário Hotel", color: "text-[#D4B45A]" },
  { name: "Jovem Pan Santos", color: "text-[#FF6B4A]" },
  { name: "Ineer Energia", color: "text-[#00AEEF]" },
];

type MallTab = "praiamar" | "brisamar" | "corporate";

type IncFilter = "all" | "lanc" | "pronto" | "familia" | "biz";

interface IncItem {
  name: string;
  neighborhood: string;
  tags: string[];
  badge: string;
  details: string[];
  url: string;
  gradient: string;
  hasImg?: boolean;
}

const INCORPORACOES: IncItem[] = [
  {
    name: "Ilhas Resort",
    neighborhood: "Ponta da Praia · Santos",
    tags: ["lanc"],
    badge: "Lançamento",
    details: [
      "113 m² · 2 suítes",
      "163 m² · 3 suítes",
      "214 m² · 3 suítes",
      "301 m² · 4 suítes",
    ],
    url: "https://construtoramiramar.com.br/ilhasresort/",
    gradient: "from-[#00AEEF] to-[#00D1C1]",
  },
  {
    name: "Residencial Navegantes",
    neighborhood: "Ponta da Praia · Santos",
    tags: ["lanc"],
    badge: "Em construção",
    details: [
      "218 e 227 m² · 3 suítes",
      "290 e 500 m² · 4 suítes",
      "até 4 vagas",
    ],
    url: "https://construtoramiramar.com.br/navegantes/",
    gradient: "from-[#00D1C1] to-[#D4B45A]",
    hasImg: true,
  },
  {
    name: "Carina Home",
    neighborhood: "Aparecida · Santos",
    tags: ["pronto"],
    badge: "Pronto para morar",
    details: ["43 e 53 m²", "1 suíte"],
    url: "https://construtoramiramar.com.br/residencialcarinahome",
    gradient: "from-[#55D2FF] to-[#00AEEF]",
  },
  {
    name: "Residencial Reserva Brasil",
    neighborhood: "Aparecida · Santos",
    tags: ["pronto"],
    badge: "Pronto para morar",
    details: ["82 m² · 2 dorms", "120 m² · 3 dorms", "1 ou 2 vagas"],
    url: "https://construtoramiramar.com.br/residencial-reserva-brasil/",
    gradient: "from-[#00D1C1] to-[#00AEEF]",
  },
  {
    name: "Vianna Home",
    neighborhood: "Boqueirão · Santos",
    tags: ["pronto"],
    badge: "Pronto para morar",
    details: ["54 e 83 m²", "1 e 2 suítes"],
    url: "https://construtoramiramar.com.br/vianna-home",
    gradient: "from-[#FF6B4A] to-[#D4B45A]",
  },
  {
    name: "Terrazas Residence",
    neighborhood: "Ponta da Praia · Santos",
    tags: ["familia"],
    badge: "Para a família",
    details: ["135 e 155 m²", "2 e 3 suítes · 2 vagas"],
    url: "https://construtoramiramar.com.br/",
    gradient: "from-[#D4B45A] to-[#FF6B4A]",
  },
  {
    name: "Ville de France",
    neighborhood: "Ponta da Praia · Santos",
    tags: ["familia"],
    badge: "Alto padrão",
    details: ["324 e 345 m²", "4 suítes · 3 vagas"],
    url: "https://construtoramiramar.com.br/",
    gradient: "from-[#EBD48E] to-[#B08D32]",
  },
  {
    name: "Praiamar Residence",
    neighborhood: "Aparecida · Santos",
    tags: ["biz"],
    badge: "Vida a dois",
    details: ["68 e 103 m²", "1 suíte · 1 vaga"],
    url: "https://construtoramiramar.com.br/",
    gradient: "from-[#00AEEF] to-[#0D3C66]",
  },
  {
    name: "Praiamar Corporate",
    neighborhood: "Aparecida · Santos",
    tags: ["biz", "pronto"],
    badge: "Salas e lajes",
    details: ["84 a 1.790 m²", "Locação corporativa"],
    url: "https://construtoramiramar.com.br/praiamar-corporate/",
    gradient: "from-[#0D3C66] to-[#00D1C1]",
  },
];

const BTS_STEPS = [
  {
    icon: Search,
    title: "Identificação da demanda",
    desc: "Entendemos a estratégia do seu negócio, a localização ideal, as características da operação, prazos e orçamento.",
  },
  {
    icon: Map,
    title: "Desenvolvimento da solução",
    desc: "Avaliamos zoneamento, vocação, acessos e incentivos fiscais. Desenvolvemos projetos e memoriais sob medida com a melhor relação custo-benefício.",
  },
  {
    icon: FileSignature,
    title: "Proposta e negociação",
    desc: "Conduzimos a concorrência entre construtoras qualificadas, negociamos o terreno e buscamos o valor de locação mais competitivo até a assinatura do contrato BTS.",
  },
  {
    icon: HardHat,
    title: "Construção",
    desc: "Aquisição do terreno, licenças e alvarás, contratação dos projetos executivos e gerenciamento completo da obra, com relatórios periódicos para você.",
  },
  {
    icon: KeyRound,
    title: "Entrega e parceria de longo prazo",
    desc: "Imóvel entregue no prazo e no padrão acordado, com garantia construtiva e uma parceria aberta a expansões, modernizações e novas demandas.",
  },
];

type ImovFilter = "all" | "Locação" | "Venda";

const IMOVEIS = [
  {
    title: "Loja comercial",
    mode: "Locação" as const,
    price: "R$ 40.000/mês",
    area: "980,8 m²",
    location: "Av. Presidente Wilson, 598 · Centro · São Vicente",
    icon: Store,
  },
  {
    title: "Terreno",
    mode: "Locação" as const,
    price: "Valor sob consulta",
    area: "1.596 m²",
    location: "Av. Gov. Mário Covas Jr. · Jussara",
    icon: LandPlot,
  },
  {
    title: "Sala comercial",
    mode: "Venda" as const,
    price: "R$ 800.000",
    area: "99,3 m²",
    location: "Av. Ana Costa, 151 · Conj. 52 · Santos",
    icon: BriefcaseBusiness,
  },
  {
    title: "Terreno",
    mode: "Venda" as const,
    price: "R$ 4.000.000",
    area: "940,5 m²",
    location: "R. Promotor Gabriel Netuzzi Perez, 199 · Santo Amaro · São Paulo",
    icon: LandPlot,
  },
  {
    title: "Flat Tower Beach Residence",
    mode: "Venda" as const,
    price: "R$ 250.000",
    area: "72,39 m²",
    location: "R. da Constituição, 604 · Ap. 67 · Itararé · São Vicente",
    icon: BedDouble,
  },
];

const TIMELINE = [
  { year: "1963", title: "Chegada ao Brasil", desc: "Armenio Mendes desembarca no Porto de Santos.", dot: "bg-[#D4B45A]" },
  { year: "1975", title: "Miramar Construtora", desc: "A primeira empresa do Grupo.", dot: "bg-[#00AEEF]" },
  { year: "1992", title: "Carina Flat", desc: "Entrada na hotelaria.", dot: "bg-[#00AEEF]" },
  { year: "1994", title: "Jovem Pan Santos", desc: "Terceira afiliada do Brasil.", dot: "bg-[#00AEEF]" },
  { year: "1996", title: "Parque Balneário Hotel", desc: "Aquisição de um ícone de 1914.", dot: "bg-[#00AEEF]" },
  { year: "1997", title: "Anonimato", desc: "Expansão em hotelaria.", dot: "bg-[#00AEEF]" },
  { year: "2000", title: "Praiamar Shopping", desc: "O projeto da virada do milênio.", dot: "bg-[#00D1C1]" },
  { year: "2001", title: "Mendes Convention Center", desc: "O mais completo centro de eventos da região.", dot: "bg-[#00D1C1]" },
  { year: "2007", title: "Brisamar Shopping", desc: "O primeiro grande shopping de São Vicente.", dot: "bg-[#00D1C1]" },
  { year: "2017", title: "Praiamar Corporate", desc: "O primeiro multiuso do Litoral Paulista.", dot: "bg-[#00D1C1]" },
  { year: "2018", title: "Sheraton Santos Hotel", desc: "Padrão internacional conectado ao Praiamar.", dot: "bg-[#00D1C1]" },
  { year: "2021", title: "Power Center", desc: "Novo formato de varejo.", dot: "bg-[#00D1C1]" },
  { year: "2022", title: "Ineer Energia", desc: "Geração solar distribuída.", dot: "bg-[#FF6B4A]" },
];

const VALUES = [
  { icon: HeartHandshake, title: "Foco no cliente", desc: "Olhar que entende e fideliza" },
  { icon: ShieldCheck, title: "Integridade", desc: "Íntegros, sempre confiáveis" },
  { icon: Crown, title: "Comprometimento de dono", desc: "Guardiões de um legado" },
  { icon: RefreshCw, title: "Melhoria contínua", desc: "Melhores todos os dias" },
  { icon: Rocket, title: "Agilidade", desc: "O futuro não espera" },
  { icon: Target, title: "Resultado", desc: "Obstinados por resultados" },
  { icon: Gem, title: "Qualidade", desc: "Excelência é o nosso padrão" },
  { icon: MessagesSquare, title: "Respeito", desc: "Diálogo que une e constrói" },
  { icon: Sparkles, title: "Legado", desc: "Celebrar o presente com os olhos no futuro" },
];

const ONGS = [
  "Gota de Leite",
  "Associação Entre Amigos Vila Margarida",
  "Amigos da Vila Fátima",
  "ONG Frutos do Amanhã",
  "ABRACCII",
  "Viva Vida",
  "Creche Lar Escola Irmã Scheilla",
  "Associação Equoterapia",
  "Instituto Neo Mama",
  "Creche Vovó Alaíde",
  "Nova Dimensão",
  "Associação Esculpir",
];

const SUBJECT_OPTIONS = [
  "Comercial — Praiamar / Brisamar",
  "Praiamar Corporate — salas e lajes",
  "Built to Suit",
  "Locação / Venda de imóvel",
  "Venda de terreno",
  "Projeto Cuidar — indicar instituição",
  "Institucional",
  "Jurídico",
  "Outros",
];

const SUBNAV_LINKS = [
  { label: "Atuação", href: "#atuacao" },
  { label: "Malls", href: "#malls" },
  { label: "Incorporações", href: "#incorporacoes" },
  { label: "Built to Suit", href: "#bts" },
  { label: "Imóveis", href: "#imoveis" },
  { label: "Serviços", href: "#servicos" },
  { label: "O Grupo", href: "#historia" },
  { label: "Cultura", href: "#cultura" },
  { label: "Projeto Cuidar", href: "#social" },
  { label: "Contato", href: "#contato" },
];

export default function GrupoMendesPageClient({
  portalSlug,
  portalName,
}: GrupoMendesPageClientProps) {
  const [slideIdx, setSlideIdx] = useState(0);
  const [mallTab, setMallTab] = useState<MallTab>("praiamar");
  const [incFilter, setIncFilter] = useState<IncFilter>("all");
  const [imovFilter, setImovFilter] = useState<ImovFilter>("all");
  const [openBts, setOpenBts] = useState<number>(0);
  const [portalsOpen, setPortalsOpen] = useState(false);

  // Contact form state
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [subject, setSubject] = useState(SUBJECT_OPTIONS[0]);
  const [message, setMessage] = useState("");
  const [lgpd, setLgpd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const timelineRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const t = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % HERO_SLIDES.length);
    }, 6500);
    return () => clearInterval(t);
  }, []);

  const jumpToContact = (presetSubject?: string) => {
    if (presetSubject && SUBJECT_OPTIONS.includes(presetSubject)) {
      setSubject(presetSubject);
    }
    const el = document.getElementById("contato");
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  const scrollTimeline = (delta: number) => {
    timelineRef.current?.scrollBy({ left: delta, behavior: "smooth" });
  };

  const filteredInc = INCORPORACOES.filter(
    (item) => incFilter === "all" || item.tags.includes(incFilter),
  );

  const filteredImov = IMOVEIS.filter(
    (item) => imovFilter === "all" || item.mode === imovFilter,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lgpd) return;
    setSubmitting(true);
    try {
      await fetch("/api/public/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          company: company.trim() || undefined,
          interest: [subject, company, message].filter(Boolean).join(" — "),
          unit: "Grupo Mendes",
          empreendimento_slug: portalSlug,
          source: "lp_grupo_mendes_contato",
        }),
      });
    } catch {
      // Fallback silencioso: confirma recebimento ao visitante
    } finally {
      setSubmitting(false);
      setName("");
      setCompany("");
      setEmail("");
      setPhone("");
      setMessage("");
      setLgpd(false);
      setToastMsg("Obrigado pelo contato! Nossa equipe retornará em breve.");
      setTimeout(() => setToastMsg(null), 5000);
    }
  };

  const portalHomeHref = `/lp/${encodeURIComponent(portalSlug)}`;

  return (
    <div id="top" className="min-h-screen bg-[#00101B] text-[#E6EFF6] antialiased selection:bg-[#00D1C1]/30 selection:text-white">
      <style>{`
        @keyframes gmMarquee { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        @keyframes gmSpinSlow { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        @keyframes gmSpinReverse { from { transform: rotate(360deg); } to { transform: rotate(0deg); } }
        .gm-marquee { display: flex; width: max-content; animation: gmMarquee 36s linear infinite; }
        .gm-marquee:hover { animation-play-state: paused; }
        .gm-spin-slow { animation: gmSpinSlow 36s linear infinite; }
        .gm-spin-rev { animation: gmSpinReverse 45s linear infinite; }
        .gm-grid-bg {
          background-image: linear-gradient(rgba(255,255,255,.04) 1px, transparent 1px),
                            linear-gradient(90deg, rgba(255,255,255,.04) 1px, transparent 1px);
          background-size: 48px 48px;
        }
        .gm-text-grad {
          background: linear-gradient(90deg, #00AEEF 0%, #00D1C1 55%, #EBD48E 100%);
          -webkit-background-clip: text;
          -webkit-text-fill-color: transparent;
        }
      `}</style>

      {/* ============ SUBNAV INTERNA GRUPO MENDES ============ */}
      <div className="sticky top-0 z-40 border-b border-white/10 bg-[#00101B]/90 backdrop-blur-xl">
        <div className="mx-auto max-w-7xl px-5 lg:px-8 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`${IMG_BASE}/logo_white.png`}
              alt="Grupo Mendes"
              className="h-8 w-auto"
            />
          </div>

          <nav
            aria-label="Seções do Grupo Mendes"
            className="hidden xl:flex items-center gap-5 text-[13.5px] font-medium text-white/75"
          >
            {SUBNAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="hover:text-[#00D1C1] transition whitespace-nowrap"
              >
                {item.label}
              </a>
            ))}
            <div className="relative">
              <button
                type="button"
                onClick={() => setPortalsOpen((v) => !v)}
                onBlur={() => setTimeout(() => setPortalsOpen(false), 180)}
                className="hover:text-white flex items-center gap-1 text-white/75 transition"
              >
                Portais <ChevronDown className={`w-4 h-4 transition ${portalsOpen ? "rotate-180" : ""}`} />
              </button>
              {portalsOpen && (
                <div className="absolute right-0 top-full mt-3 w-64 rounded-2xl border border-white/15 bg-[#031929]/95 backdrop-blur-xl p-2 shadow-2xl">
                  <a target="_blank" rel="noopener noreferrer" href="https://www.intranetmall.com/praiamarshopping/" className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-white/10 text-sm text-white/85">
                    <Store className="w-4 h-4 text-[#00AEEF]" /> Portal Praiamar Shopping
                  </a>
                  <a target="_blank" rel="noopener noreferrer" href="https://www.intranetmall.com/brisamarshopping/" className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-white/10 text-sm text-white/85">
                    <Store className="w-4 h-4 text-[#00AEEF]" /> Portal Brisamar Shopping
                  </a>
                  <a target="_blank" rel="noopener noreferrer" href="https://www.intranetmall.com/praiamarcorporate/" className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-white/10 text-sm text-white/85">
                    <Building2 className="w-4 h-4 text-[#00AEEF]" /> Portal Praiamar Corporate
                  </a>
                  <a target="_blank" rel="noopener noreferrer" href="https://www.intranetmall.com/grupomendes/" className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-white/10 text-sm text-white/85">
                    <KeyRound className="w-4 h-4 text-[#00AEEF]" /> Imóveis Grupo Mendes
                  </a>
                  <a target="_blank" rel="noopener noreferrer" href="https://portaldocliente.construtoramiramar.com.br/" className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-white/10 text-sm text-white/85">
                    <UserRound className="w-4 h-4 text-[#00AEEF]" /> Portal Cliente Miramar
                  </a>
                </div>
              )}
            </div>
          </nav>

          <div className="flex items-center gap-2.5">
            <a
              href={portalHomeHref}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3.5 py-1.5 text-xs font-semibold text-white/80 hover:border-[#00D1C1] hover:text-white transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> {portalName}
            </a>
            <button
              type="button"
              onClick={() => jumpToContact()}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#00AEEF] to-[#00D1C1] px-4 py-2 text-xs sm:text-sm font-bold text-[#00101B] hover:opacity-95 transition"
            >
              Fale com o comercial <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <main>
        {/* ============ HERO ============ */}
        <section className="relative min-h-[86svh] flex items-end overflow-hidden">
          <div className="absolute inset-0">
            {HERO_SLIDES.map((slide, idx) => (
              <div
                key={slide.src}
                className={`absolute inset-0 transition-opacity duration-1000 ${
                  idx === slideIdx ? "opacity-100" : "opacity-0 pointer-events-none"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={slide.src}
                  alt={slide.alt}
                  className="w-full h-full object-cover scale-105"
                />
              </div>
            ))}
          </div>
          <div className="absolute inset-0 bg-gradient-to-t from-[#00101B] via-[#00101B]/55 to-[#00101B]/30" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#00101B]/90 via-[#00101B]/35 to-transparent" />
          <div className="absolute inset-0 gm-grid-bg opacity-50" />

          <div className="relative z-10 mx-auto max-w-7xl w-full px-5 lg:px-8 pb-16 pt-28">
            <div className="flex items-center gap-3 mb-7">
              <span className="relative flex h-2.5 w-2.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#00D1C1] opacity-75" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#00D1C1]" />
              </span>
              <span className="text-xs sm:text-sm font-semibold tracking-[0.28em] uppercase text-white/80">
                Desde 1975 · Litoral Paulista
              </span>
            </div>

            <h1 className="font-bold text-white leading-[1.03] tracking-tight text-4xl sm:text-6xl lg:text-[5.2rem] max-w-5xl">
              50 anos construindo <span className="gm-text-grad">o futuro</span> do Litoral Paulista.
            </h1>

            <p className="mt-7 max-w-2xl text-lg sm:text-xl text-white/75 leading-relaxed">
              Shopping centers, incorporação, hotelaria, mídia e energia. Um ecossistema de negócios que recebe mais de{" "}
              <strong className="text-white">1,8 milhão de visitas por mês</strong> e assina os marcos que transformaram a Baixada Santista.
            </p>

            <div className="mt-10 flex flex-wrap gap-4">
              <a
                href="#atuacao"
                className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#00AEEF] to-[#00D1C1] px-7 py-4 text-base font-bold text-[#00101B] shadow-lg shadow-[#00AEEF]/20 hover:opacity-95 transition"
              >
                Explore nossos negócios <ArrowRight className="w-5 h-5" />
              </a>
              <a
                href="#historia"
                className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/5 backdrop-blur px-7 py-4 text-base font-semibold text-white hover:bg-white/10 transition"
              >
                Nossa história de 50 anos
              </a>
            </div>

            <div className="mt-14 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
              <div className="flex items-center gap-4">
                <div className="flex gap-2">
                  {HERO_SLIDES.map((s, idx) => (
                    <button
                      key={s.src}
                      type="button"
                      aria-label={`Slide ${idx + 1}`}
                      onClick={() => setSlideIdx(idx)}
                      className={`h-1.5 rounded-full transition-all duration-500 ${
                        idx === slideIdx ? "w-12 bg-[#00D1C1]" : "w-6 bg-white/30 hover:bg-white/50"
                      }`}
                    />
                  ))}
                </div>
                <p className="text-sm text-white/75">{HERO_SLIDES[slideIdx].caption}</p>
              </div>
            </div>
          </div>
        </section>

        {/* ============ KPI STRIP ============ */}
        <section className="relative border-y border-white/10 bg-[#031929]">
          <div className="mx-auto max-w-7xl px-5 lg:px-8 grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-white/10">
            <div className="py-9 px-4 lg:px-6">
              <div className="text-4xl lg:text-5xl font-bold text-white">50+</div>
              <div className="mt-2 text-sm text-white/60">anos de história e solidez</div>
            </div>
            <div className="py-9 px-4 lg:px-6">
              <div className="text-4xl lg:text-5xl font-bold text-white">33 mil+</div>
              <div className="mt-2 text-sm text-white/60">unidades construídas</div>
            </div>
            <div className="py-9 px-4 lg:px-6">
              <div className="text-4xl lg:text-5xl font-bold text-white">3,3 mi</div>
              <div className="mt-2 text-sm text-white/60">de m² construídos</div>
            </div>
            <div className="py-9 px-4 lg:px-6">
              <div className="text-4xl lg:text-5xl font-bold text-white">1,8 mi</div>
              <div className="mt-2 text-sm text-white/60">visitas/mês em nossos malls</div>
            </div>
            <div className="py-9 px-4 lg:px-6 col-span-2 lg:col-span-1">
              <div className="text-4xl lg:text-5xl font-bold text-[#D4B45A]">22x</div>
              <div className="mt-2 text-sm text-white/60">Top of Mind — Praiamar Shopping</div>
            </div>
          </div>
        </section>

        {/* ============ MARQUEE ============ */}
        <section className="py-9 border-b border-white/10 bg-[#021524] overflow-hidden" aria-hidden="true">
          <div className="gm-marquee gap-14 items-center text-2xl sm:text-3xl font-semibold text-white/25 whitespace-nowrap">
            {[0, 1].map((dup) => (
              <span key={dup} className="flex gap-14 items-center pr-14">
                {MARQUEE_BRANDS.map((brand) => (
                  <React.Fragment key={`${dup}-${brand.name}`}>
                    <span>{brand.name}</span>
                    <Sparkle className={`w-5 h-5 ${brand.color}`} />
                  </React.Fragment>
                ))}
              </span>
            ))}
          </div>
        </section>

        {/* ============ ATUAÇÃO ============ */}
        <section id="atuacao" className="relative py-24 lg:py-32">
          <div className="absolute inset-0 gm-grid-bg opacity-60 pointer-events-none" />
          <div className="relative mx-auto max-w-7xl px-5 lg:px-8">
            <div className="max-w-3xl mb-14">
              <p className="text-sm font-semibold tracking-[0.28em] uppercase text-[#00D1C1] mb-4">
                Ecossistema de negócios
              </p>
              <h2 className="text-4xl sm:text-5xl lg:text-6xl font-bold text-white leading-[1.06]">
                Quatro frentes. <span className="gm-text-grad">Uma visão</span> de longo prazo.
              </h2>
              <p className="mt-5 text-lg text-white/65">
                Integramos desenvolvimento imobiliário, operação de ativos e serviços para gerar valor contínuo — para investidores, lojistas, clientes e para a região.
              </p>
            </div>

            <div className="grid md:grid-cols-6 gap-5">
              <a
                href="#malls"
                className="group md:col-span-4 relative rounded-3xl overflow-hidden min-h-[360px] border border-white/10 bg-[#051F33] flex flex-col"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`${IMG_BASE}/praiamar_int.webp`}
                  alt=""
                  loading="lazy"
                  className="absolute inset-0 w-full h-full object-cover opacity-40 group-hover:opacity-55 group-hover:scale-105 transition duration-700"
                />
                <div className="absolute inset-0 bg-gradient-to-tr from-[#00101B] via-[#00101B]/70 to-transparent" />
                <div className="relative p-8 lg:p-10 h-full flex flex-col">
                  <div className="w-14 h-14 rounded-2xl grid place-items-center bg-[#00AEEF] text-[#00101B]">
                    <ShoppingBag className="w-7 h-7" />
                  </div>
                  <div className="mt-auto pt-12">
                    <p className="text-sm font-semibold text-[#55D2FF] tracking-widest uppercase">01 · Malls</p>
                    <h3 className="text-3xl lg:text-4xl font-bold text-white mt-2">
                      Shopping centers que são referência regional
                    </h3>
                    <p className="text-white/70 mt-3 max-w-xl">
                      Praiamar Shopping, Brisamar Shopping e Praiamar Corporate. Gestão, comercialização e operação de ativos de grande porte há quase quatro décadas.
                    </p>
                    <span className="inline-flex items-center gap-2 mt-6 font-semibold text-white group-hover:text-[#00D1C1] transition">
                      Ver malls <ArrowUpRight className="w-4 h-4" />
                    </span>
                  </div>
                </div>
              </a>

              <a
                href="#incorporacoes"
                className="group md:col-span-2 relative rounded-3xl overflow-hidden min-h-[360px] border border-white/10 bg-[#051F33] flex flex-col"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`${IMG_BASE}/tower_navegantes.webp`}
                  alt=""
                  loading="lazy"
                  className="absolute inset-0 w-full h-full object-cover opacity-45 group-hover:opacity-60 group-hover:scale-105 transition duration-700"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#00101B] via-[#00101B]/60 to-transparent" />
                <div className="relative p-8 h-full flex flex-col">
                  <div className="w-14 h-14 rounded-2xl grid place-items-center bg-[#00D1C1] text-[#00101B]">
                    <Building className="w-7 h-7" />
                  </div>
                  <div className="mt-auto pt-12">
                    <p className="text-sm font-semibold text-[#00D1C1] tracking-widest uppercase">02 · Incorporações</p>
                    <h3 className="text-2xl font-bold text-white mt-2">Miramar Construtora</h3>
                    <p className="text-white/70 mt-2 text-sm">
                      50 anos lançando os endereços mais desejados de Santos.
                    </p>
                  </div>
                </div>
              </a>

              <a
                href="#servicos"
                className="group md:col-span-3 relative rounded-3xl overflow-hidden min-h-[280px] border border-white/10 bg-white/[0.04] backdrop-blur hover:bg-white/[0.07] transition p-8 flex flex-col"
              >
                <div className="flex items-center justify-between">
                  <div className="w-14 h-14 rounded-2xl grid place-items-center bg-[#D4B45A] text-[#00101B]">
                    <ConciergeBell className="w-7 h-7" />
                  </div>
                  <ArrowUpRight className="w-6 h-6 text-white/40 group-hover:text-[#EBD48E] transition" />
                </div>
                <div className="mt-auto pt-10">
                  <p className="text-sm font-semibold text-[#EBD48E] tracking-widest uppercase">03 · Serviços</p>
                  <h3 className="text-2xl font-bold text-white mt-2">Hotelaria e mídia</h3>
                  <p className="text-white/65 mt-2">
                    Sheraton Santos Hotel, Parque Balneário Hotel e Jovem Pan Santos 95.1 FM.
                  </p>
                </div>
              </a>

              <a
                href="#servicos"
                className="group md:col-span-3 relative rounded-3xl overflow-hidden min-h-[280px] border border-white/10 bg-white/[0.04] backdrop-blur hover:bg-white/[0.07] transition p-8 flex flex-col"
              >
                <div className="flex items-center justify-between">
                  <div className="w-14 h-14 rounded-2xl grid place-items-center bg-[#FF6B4A] text-[#00101B]">
                    <Sun className="w-7 h-7" />
                  </div>
                  <ArrowUpRight className="w-6 h-6 text-white/40 group-hover:text-[#FF6B4A] transition" />
                </div>
                <div className="mt-auto pt-10">
                  <p className="text-sm font-semibold text-[#FF6B4A] tracking-widest uppercase">04 · Energia</p>
                  <h3 className="text-2xl font-bold text-white mt-2">Ineer Energia</h3>
                  <p className="text-white/65 mt-2">
                    Geração solar distribuída para empresas: economia e sustentabilidade na conta de energia.
                  </p>
                </div>
              </a>
            </div>
          </div>
        </section>

        {/* ============ MALLS ============ */}
        <section id="malls" className="bg-[#F4F7FA] text-[#0A2540] py-24 lg:py-32">
          <div className="mx-auto max-w-7xl px-5 lg:px-8">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8 mb-14">
              <div className="max-w-2xl">
                <p className="text-sm font-semibold tracking-[0.28em] uppercase text-[#0089C4] mb-4">Malls</p>
                <h2 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-[1.06] text-[#0A2540]">
                  Onde as marcas <span className="text-[#0089C4]">encontram o público</span>.
                </h2>
              </div>
              <div className="flex flex-wrap gap-2" role="tablist" aria-label="Empreendimentos de Malls">
                {(
                  [
                    { id: "praiamar", label: "Praiamar Shopping" },
                    { id: "brisamar", label: "Brisamar Shopping" },
                    { id: "corporate", label: "Praiamar Corporate" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={mallTab === t.id}
                    onClick={() => setMallTab(t.id)}
                    className={`px-5 py-2.5 rounded-full border text-sm font-semibold transition ${
                      mallTab === t.id
                        ? "bg-[#0A2540] text-white border-[#0A2540] shadow-md"
                        : "bg-white text-[#0A2540] border-[#0A2540]/15 hover:border-[#0A2540]/40"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {mallTab === "praiamar" && (
              <div className="grid lg:grid-cols-12 gap-8">
                <div className="lg:col-span-7 relative rounded-[32px] overflow-hidden min-h-[420px] shadow-2xl shadow-[#0A2540]/15 group">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`${IMG_BASE}/praiamar_ext.webp`}
                    alt="Praiamar Shopping"
                    className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition duration-700"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#00101B]/85 via-[#00101B]/15 to-transparent" />
                  <div className="absolute top-6 left-6 inline-flex items-center gap-2 rounded-full bg-white/95 px-4 py-1.5 text-[#0A2540] text-xs font-bold">
                    <Award className="w-4 h-4 text-[#B08D32]" /> 22x Top of Mind
                  </div>
                  <div className="absolute bottom-8 left-8 right-8 text-white">
                    <p className="text-sm font-semibold tracking-widest uppercase text-[#55D2FF]">
                      Santos · desde 2000
                    </p>
                    <h3 className="text-3xl lg:text-4xl font-bold mt-1">
                      O maior e mais completo shopping da Baixada Santista
                    </h3>
                  </div>
                </div>
                <div className="lg:col-span-5 flex flex-col">
                  <p className="text-[#475569] text-lg leading-relaxed">
                    Referência em moda e estilo na região, com mix de marcas de sucesso — várias delas exclusivas — e um calendário promocional que gera grandes oportunidades de venda o ano inteiro. A chegada do Papai Noel é um dos eventos mais aguardados da cidade.
                  </p>
                  <div className="grid grid-cols-2 gap-3 mt-7">
                    <div className="rounded-2xl bg-white p-5 shadow-sm border border-[#0A2540]/5"><div className="text-3xl font-bold text-[#0A2540]">+1 mi</div><div className="text-sm text-[#64748B]">consumidores/mês</div></div>
                    <div className="rounded-2xl bg-white p-5 shadow-sm border border-[#0A2540]/5"><div className="text-3xl font-bold text-[#0A2540]">+200</div><div className="text-sm text-[#64748B]">operações</div></div>
                    <div className="rounded-2xl bg-white p-5 shadow-sm border border-[#0A2540]/5"><div className="text-3xl font-bold text-[#0A2540]">2.400</div><div className="text-sm text-[#64748B]">vagas fixas</div></div>
                    <div className="rounded-2xl bg-white p-5 shadow-sm border border-[#0A2540]/5"><div className="text-3xl font-bold text-[#0A2540]">10</div><div className="text-sm text-[#64748B]">salas de cinema</div></div>
                  </div>
                  <p className="text-sm text-[#475569] mt-5">
                    <strong className="text-[#0A2540]">Âncoras:</strong> Cinemark, Renner, Riachuelo e Sodimac · 1.100 lugares na praça de alimentação. Fluxo dobra em feriados e férias.
                  </p>
                  <div className="mt-auto pt-7 grid sm:grid-cols-2 gap-3 text-sm">
                    <div className="rounded-2xl border border-[#0A2540]/10 bg-white/70 p-4">
                      <p className="font-bold text-[#0A2540]">Lojas</p>
                      <p className="text-[#475569]">Mara Lucia Ferreira</p>
                      <p className="text-[#475569]">(13) 99755-4898</p>
                      <p className="text-[#0089C4] break-all">mara.lucia@grupomendes.com.br</p>
                    </div>
                    <div className="rounded-2xl border border-[#0A2540]/10 bg-white/70 p-4">
                      <p className="font-bold text-[#0A2540]">Merchandising</p>
                      <p className="text-[#475569]">Carla Moura</p>
                      <p className="text-[#475569]">(13) 99609-7000</p>
                      <p className="text-[#0089C4] break-all">carla.moura@praiamarshopping.com.br</p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {mallTab === "brisamar" && (
              <div className="grid lg:grid-cols-12 gap-8">
                <div className="lg:col-span-7 relative rounded-[32px] overflow-hidden min-h-[420px] shadow-2xl shadow-[#0A2540]/15 group">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`${IMG_BASE}/brisamar.webp`}
                    alt="Brisamar Shopping"
                    className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition duration-700"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#00101B]/85 via-[#00101B]/15 to-transparent" />
                  <div className="absolute top-6 left-6 inline-flex items-center gap-2 rounded-full bg-white/95 px-4 py-1.5 text-[#0A2540] text-xs font-bold">
                    <Trophy className="w-4 h-4 text-[#B08D32]" /> Prêmio Abrasce
                  </div>
                  <div className="absolute bottom-8 left-8 right-8 text-white">
                    <p className="text-sm font-semibold tracking-widest uppercase text-[#55D2FF]">
                      São Vicente · desde 2007
                    </p>
                    <h3 className="text-3xl lg:text-4xl font-bold mt-1">
                      O primeiro e único grande shopping de São Vicente
                    </h3>
                  </div>
                </div>
                <div className="lg:col-span-5 flex flex-col">
                  <p className="text-[#475569] text-lg leading-relaxed">
                    A uma quadra da praia do Gonzaguinha, o Brisamar trouxe a modernidade que a cidade esperava. São quatro pisos com mix equilibrado, supermercado, as únicas salas de cinema da cidade e uma passarela que conecta o shopping ao edifício-garagem.
                  </p>
                  <div className="grid grid-cols-2 gap-3 mt-7">
                    <div className="rounded-2xl bg-white p-5 shadow-sm border border-[#0A2540]/5"><div className="text-3xl font-bold text-[#0A2540]">800 mil</div><div className="text-sm text-[#64748B]">visitantes/mês</div></div>
                    <div className="rounded-2xl bg-white p-5 shadow-sm border border-[#0A2540]/5"><div className="text-3xl font-bold text-[#0A2540]">+110</div><div className="text-sm text-[#64748B]">operações</div></div>
                    <div className="rounded-2xl bg-white p-5 shadow-sm border border-[#0A2540]/5"><div className="text-3xl font-bold text-[#0A2540]">+1.000</div><div className="text-sm text-[#64748B]">vagas</div></div>
                    <div className="rounded-2xl bg-white p-5 shadow-sm border border-[#0A2540]/5"><div className="text-3xl font-bold text-[#0A2540]">+800</div><div className="text-sm text-[#64748B]">lugares na alimentação</div></div>
                  </div>
                  <p className="text-sm text-[#475569] mt-5">
                    <strong className="text-[#0A2540]">Âncoras:</strong> Lojas Americanas, Riachuelo, C&amp;A e Cine Roxy. Recebe por mês mais que o dobro da população da cidade.
                  </p>
                  <div className="mt-auto pt-7 grid sm:grid-cols-2 gap-3 text-sm">
                    <div className="rounded-2xl border border-[#0A2540]/10 bg-white/70 p-4">
                      <p className="font-bold text-[#0A2540]">Lojas</p>
                      <p className="text-[#475569]">Vitor Costa</p>
                      <p className="text-[#475569]">(13) 97415-9466</p>
                      <p className="text-[#0089C4] break-all">vitor.costa@brisamarshopping.com.br</p>
                    </div>
                    <div className="rounded-2xl border border-[#0A2540]/10 bg-white/70 p-4">
                      <p className="font-bold text-[#0A2540]">Merchandising e quiosques</p>
                      <p className="text-[#475569]">Leissi Campos</p>
                      <p className="text-[#475569]">(13) 99791-8302</p>
                      <p className="text-[#0089C4] break-all">leissi.campos@brisamarshopping.com.br</p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {mallTab === "corporate" && (
              <div className="grid lg:grid-cols-12 gap-8">
                <div className="lg:col-span-7 relative rounded-[32px] overflow-hidden min-h-[420px] shadow-2xl shadow-[#0A2540]/15 group">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`${IMG_BASE}/corporate.webp`}
                    alt="Praiamar Corporate"
                    className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition duration-700"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#00101B]/85 via-[#00101B]/15 to-transparent" />
                  <div className="absolute top-6 left-6 inline-flex items-center gap-2 rounded-full bg-white/95 px-4 py-1.5 text-[#0A2540] text-xs font-bold">
                    <Plane className="w-4 h-4 text-[#0089C4]" /> Heliponto + hangar
                  </div>
                  <div className="absolute bottom-8 left-8 right-8 text-white">
                    <p className="text-sm font-semibold tracking-widest uppercase text-[#55D2FF]">
                      Santos · desde 2017
                    </p>
                    <h3 className="text-3xl lg:text-4xl font-bold mt-1">
                      O primeiro multiuso do Litoral Paulista
                    </h3>
                  </div>
                </div>
                <div className="lg:col-span-5 flex flex-col">
                  <p className="text-[#475569] text-lg leading-relaxed">
                    Salas comerciais, residências e o hotel Sheraton em um só endereço, conectado ao Praiamar Shopping. Único na região com heliponto e hangar para 4 helicópteros, elevadores inteligentes e controle de acesso por aproximação.
                  </p>
                  <div className="grid grid-cols-2 gap-3 mt-7">
                    <div className="rounded-2xl bg-white p-5 shadow-sm border border-[#0A2540]/5"><div className="text-3xl font-bold text-[#0A2540]">138 mil</div><div className="text-sm text-[#64748B]">m² construídos</div></div>
                    <div className="rounded-2xl bg-white p-5 shadow-sm border border-[#0A2540]/5"><div className="text-3xl font-bold text-[#0A2540]">400</div><div className="text-sm text-[#64748B]">salas comerciais</div></div>
                    <div className="rounded-2xl bg-white p-5 shadow-sm border border-[#0A2540]/5"><div className="text-2xl font-bold text-[#0A2540]">31 a 1.790 m²</div><div className="text-sm text-[#64748B]">lajes flexíveis</div></div>
                    <div className="rounded-2xl bg-white p-5 shadow-sm border border-[#0A2540]/5"><div className="text-3xl font-bold text-[#0A2540]">2 torres</div><div className="text-sm text-[#64748B]">25 pavimentos-tipo</div></div>
                  </div>
                  <p className="text-sm text-[#475569] mt-5">
                    Infraestrutura para piso elevado, fibra óptica e ar-condicionado. Business Center com auditório, salas de reunião, academia e lounge.
                  </p>
                  <div className="mt-auto pt-7 flex flex-wrap items-center gap-4">
                    <a
                      href="https://construtoramiramar.com.br/praiamar-corporate/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-full bg-[#0A2540] text-white font-semibold px-6 py-3.5 hover:bg-[#10365C] transition"
                    >
                      Conhecer o Corporate <ArrowRight className="w-4 h-4" />
                    </a>
                    <div className="text-sm">
                      <p className="font-bold text-[#0A2540]">Central de vendas</p>
                      <p className="text-[#475569]">(13) 3228-7500</p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* ============ INCORPORAÇÕES ============ */}
        <section id="incorporacoes" className="relative py-24 lg:py-32 overflow-hidden">
          <div className="relative mx-auto max-w-7xl px-5 lg:px-8">
            <div className="grid lg:grid-cols-12 gap-10 items-end mb-12">
              <div className="lg:col-span-7">
                <p className="text-sm font-semibold tracking-[0.28em] uppercase text-[#00D1C1] mb-4">
                  Incorporações · Miramar Construtora
                </p>
                <h2 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-[1.06] text-white">
                  Endereços que <span className="gm-text-grad">valorizam</span> com o tempo.
                </h2>
                <p className="mt-5 text-lg text-white/65 max-w-xl">
                  A primeira empresa do Grupo, fundada em 1975, tornou-se sinônimo de qualidade, confiança e inovação — a construtora mais lembrada e admirada de Santos.
                </p>
              </div>
              <div className="lg:col-span-5 grid grid-cols-3 gap-3">
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 text-center">
                  <div className="text-2xl sm:text-3xl font-bold text-white">33 mil+</div>
                  <div className="text-xs text-white/55 mt-1">unidades</div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 text-center">
                  <div className="text-2xl sm:text-3xl font-bold text-white">3,3 mi</div>
                  <div className="text-xs text-white/55 mt-1">m² construídos</div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 text-center">
                  <div className="text-2xl sm:text-3xl font-bold text-[#D4B45A]">19x</div>
                  <div className="text-xs text-white/55 mt-1">Top of Mind seguidas</div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 mb-8">
              {(
                [
                  { id: "all", label: "Todos" },
                  { id: "lanc", label: "Lançamentos" },
                  { id: "pronto", label: "Prontos para morar" },
                  { id: "familia", label: "Para a família" },
                  { id: "biz", label: "Vida a dois & business" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setIncFilter(f.id)}
                  className={`px-4 py-2 rounded-full text-sm font-semibold border transition ${
                    incFilter === f.id
                      ? "bg-[#00D1C1] text-[#00101B] border-[#00D1C1]"
                      : "bg-white/[0.04] text-white/80 border-white/15 hover:border-white/40"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredInc.map((p) => (
                <a
                  key={p.name}
                  href={p.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group rounded-3xl overflow-hidden border border-white/10 bg-white/[0.04] hover:border-[#00D1C1]/50 hover:-translate-y-1 transition flex flex-col"
                >
                  <div className={`relative h-40 overflow-hidden bg-gradient-to-br ${p.gradient}`}>
                    {p.hasImg ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={`${IMG_BASE}/tower_navegantes.webp`}
                        alt={p.name}
                        loading="lazy"
                        className="absolute inset-0 w-full h-full object-cover group-hover:scale-110 transition duration-700"
                      />
                    ) : (
                      <>
                        <div className="absolute inset-0 gm-grid-bg opacity-60" />
                        <svg
                          className="absolute right-6 bottom-0 h-32 text-[#00101B]/25 group-hover:-translate-y-1.5 transition duration-500"
                          viewBox="0 0 120 130"
                          fill="currentColor"
                        >
                          <rect x="10" y="40" width="30" height="90" />
                          <rect x="45" y="10" width="34" height="120" />
                          <rect x="84" y="60" width="26" height="70" />
                        </svg>
                      </>
                    )}
                    <span className="absolute top-4 left-4 rounded-full bg-[#00101B]/80 backdrop-blur px-3 py-1 text-xs font-semibold text-white">
                      {p.badge}
                    </span>
                  </div>
                  <div className="p-6 flex-1 flex flex-col">
                    <p className="text-xs text-[#00D1C1] font-semibold tracking-wider uppercase flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5" /> {p.neighborhood}
                    </p>
                    <h3 className="text-xl font-bold text-white mt-2">{p.name}</h3>
                    <ul className="mt-3 space-y-1 text-sm text-white/65 flex-1">
                      {p.details.map((d) => (
                        <li key={d} className="flex gap-2">
                          <span className="text-[#00D1C1]">›</span> {d}
                        </li>
                      ))}
                    </ul>
                    <span className="inline-flex items-center gap-2 mt-5 text-sm font-semibold text-white group-hover:text-[#00D1C1] transition">
                      Ver empreendimento <ArrowUpRight className="w-4 h-4" />
                    </span>
                  </div>
                </a>
              ))}
            </div>

            <div className="mt-12 flex flex-wrap items-center gap-4">
              <a
                href="https://www.construtoramiramar.com.br/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#00AEEF] to-[#00D1C1] px-7 py-4 font-bold text-[#00101B] hover:opacity-95 transition"
              >
                Visitar Miramar Construtora <ArrowRight className="w-5 h-5" />
              </a>
              <p className="text-white/65 text-sm">
                Central de vendas: <strong className="text-white">(13) 3261-6959</strong> · Al. Armênio Mendes, 55 — Aparecida, Santos
              </p>
            </div>
          </div>
        </section>

        {/* ============ BUILT TO SUIT ============ */}
        <section id="bts" className="relative py-24 lg:py-32 bg-gradient-to-b from-[#031929] to-[#00101B] overflow-hidden">
          <div className="absolute inset-0 gm-grid-bg opacity-45 pointer-events-none" />
          <div className="relative mx-auto max-w-7xl px-5 lg:px-8 grid lg:grid-cols-12 gap-12">
            <div className="lg:col-span-5 lg:sticky lg:top-24 self-start">
              <p className="text-sm font-semibold tracking-[0.28em] uppercase text-[#EBD48E] mb-4">Built to Suit</p>
              <h2 className="text-4xl sm:text-5xl font-bold leading-[1.06] text-white">
                Seu imóvel sob medida. <span className="text-[#D4B45A]">Nosso capital.</span>
              </h2>
              <p className="mt-5 text-lg text-white/65 leading-relaxed">
                Desenvolvemos e construímos o empreendimento ideal para a sua operação, com investimento próprio do Grupo Mendes e contrato de locação de longo prazo. Você foca no seu negócio; nós entregamos a estrutura.
              </p>
              <ul className="mt-7 space-y-3 text-white/80">
                <li className="flex gap-3"><Wallet className="w-5 h-5 text-[#00D1C1] shrink-0 mt-0.5" /> Capital de giro livre: sem imobilizar recursos em imóveis</li>
                <li className="flex gap-3"><ReceiptText className="w-5 h-5 text-[#00D1C1] shrink-0 mt-0.5" /> Locação dedutível da base do IR</li>
                <li className="flex gap-3"><LineChart className="w-5 h-5 text-[#00D1C1] shrink-0 mt-0.5" /> Balanço com maior liquidez</li>
                <li className="flex gap-3"><Handshake className="w-5 h-5 text-[#00D1C1] shrink-0 mt-0.5" /> Parceria de longo prazo para expansões e modernizações</li>
              </ul>
              <button
                type="button"
                onClick={() => jumpToContact("Built to Suit")}
                className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#00AEEF] to-[#00D1C1] px-7 py-4 mt-9 font-bold text-[#00101B] hover:opacity-95 transition"
              >
                Apresente sua demanda <ArrowRight className="w-5 h-5" />
              </button>
            </div>

            <div className="lg:col-span-7 relative">
              <div className="absolute left-[27px] top-4 bottom-4 w-px bg-gradient-to-b from-[#00AEEF] via-[#00D1C1] to-[#D4B45A]" />
              <div className="space-y-4">
                {BTS_STEPS.map((step, idx) => {
                  const Icon = step.icon;
                  const isOpen = openBts === idx;
                  return (
                    <div key={step.title} className="relative pl-20">
                      <div
                        className={`absolute left-0 top-0 w-14 h-14 rounded-2xl grid place-items-center border transition duration-300 ${
                          isOpen
                            ? "bg-gradient-to-br from-[#00AEEF] to-[#00D1C1] text-[#00101B] border-transparent"
                            : "bg-[#031929] border-white/15 text-[#00D1C1]"
                        }`}
                      >
                        <Icon className="w-6 h-6" />
                      </div>
                      <button
                        type="button"
                        onClick={() => setOpenBts(isOpen ? -1 : idx)}
                        className="w-full text-left rounded-3xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.06] p-6 lg:p-7 transition"
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-sm font-bold text-[#EBD48E]">0{idx + 1}</span>
                          <h3 className="text-xl font-semibold text-white flex-1">{step.title}</h3>
                          <ChevronDown
                            className={`w-5 h-5 text-white/50 transition duration-300 ${
                              isOpen ? "rotate-180" : ""
                            }`}
                          />
                        </div>
                        {isOpen && (
                          <p className="mt-3 text-white/70 leading-relaxed">{step.desc}</p>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* ============ IMÓVEIS DISPONÍVEIS ============ */}
        <section id="imoveis" className="bg-[#F4F7FA] text-[#0A2540] py-24 lg:py-28">
          <div className="mx-auto max-w-7xl px-5 lg:px-8">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-12">
              <div>
                <p className="text-sm font-semibold tracking-[0.28em] uppercase text-[#0089C4] mb-3">Oportunidades</p>
                <h2 className="text-4xl sm:text-5xl font-bold text-[#0A2540] leading-[1.06]">Imóveis disponíveis</h2>
                <p className="text-[#475569] mt-3 max-w-xl">
                  Lojas, salas, terrenos e residenciais do portfólio do Grupo para locação ou venda.
                </p>
              </div>
              <div className="flex gap-2">
                {(["all", "Locação", "Venda"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setImovFilter(m)}
                    className={`px-5 py-2.5 rounded-full border text-sm font-semibold transition ${
                      imovFilter === m
                        ? "bg-[#0A2540] text-white border-[#0A2540]"
                        : "bg-white text-[#0A2540] border-[#0A2540]/15 hover:border-[#0A2540]/40"
                    }`}
                  >
                    {m === "all" ? "Todos" : m}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredImov.map((item) => {
                const Icon = item.icon;
                return (
                  <article
                    key={`${item.title}-${item.location}`}
                    className="group rounded-3xl bg-white border border-[#0A2540]/5 p-7 shadow-sm hover:shadow-xl hover:-translate-y-1 transition flex flex-col"
                  >
                    <div className="flex items-start justify-between">
                      <span className="w-12 h-12 rounded-2xl grid place-items-center bg-[#00AEEF]/10 text-[#0089C4] group-hover:bg-[#0089C4] group-hover:text-white transition">
                        <Icon className="w-6 h-6" />
                      </span>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-bold ${
                          item.mode === "Venda"
                            ? "bg-[#D4B45A]/20 text-[#9A7722]"
                            : "bg-[#00D1C1]/15 text-[#0F766E]"
                        }`}
                      >
                        {item.mode}
                      </span>
                    </div>
                    <h3 className="text-xl font-bold text-[#0A2540] mt-5">{item.title}</h3>
                    <p className="text-[#475569] text-sm mt-2 flex gap-2">
                      <MapPin className="w-4 h-4 shrink-0 mt-0.5 text-[#0089C4]" /> {item.location}
                    </p>
                    <div className="mt-auto pt-6 flex items-end justify-between border-t border-[#0A2540]/10">
                      <div>
                        <p className="text-xs text-[#64748B]">Valor</p>
                        <p className="text-lg font-bold text-[#0A2540]">{item.price}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-[#64748B]">Área</p>
                        <p className="font-semibold text-[#0A2540]">{item.area}</p>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="mt-10 rounded-3xl bg-[#0A2540] text-white p-8 lg:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div>
                <p className="text-2xl font-semibold">Procura algo específico?</p>
                <p className="text-white/70 mt-1">
                  Fale com nosso time de locação: (13) 3228-7500 · locacao@grupomendes.com.br
                </p>
              </div>
              <button
                type="button"
                onClick={() => jumpToContact("Locação / Venda de imóvel")}
                className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#00AEEF] to-[#00D1C1] px-7 py-4 font-bold text-[#00101B] shrink-0 hover:opacity-95 transition"
              >
                Falar com um especialista <ArrowRight className="w-5 h-5" />
              </button>
            </div>
          </div>
        </section>

        {/* ============ SERVIÇOS & ENERGIA ============ */}
        <section id="servicos" className="relative py-24 lg:py-32">
          <div className="mx-auto max-w-7xl px-5 lg:px-8">
            <div className="max-w-3xl mb-14">
              <p className="text-sm font-semibold tracking-[0.28em] uppercase text-[#EBD48E] mb-4">
                Serviços &amp; Energia
              </p>
              <h2 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-[1.06] text-white">
                Hospitalidade, informação e <span className="text-[#D4B45A]">energia limpa</span>.
              </h2>
            </div>

            <div className="grid md:grid-cols-2 gap-5">
              <article className="group rounded-3xl overflow-hidden border border-white/10 bg-white/[0.04]">
                <div className="relative h-64 overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`${IMG_BASE}/corporate2.webp`}
                    alt="Sheraton Santos Hotel no Praiamar Corporate"
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-700"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#00101B] to-transparent" />
                  <span className="absolute top-5 left-5 rounded-full bg-[#00101B]/75 backdrop-blur px-3 py-1 text-xs font-semibold text-[#EBD48E]">
                    5 estrelas · desde 2018
                  </span>
                </div>
                <div className="p-8">
                  <h3 className="text-2xl font-bold text-white">Sheraton Santos Hotel</h3>
                  <p className="text-white/65 mt-3">
                    Padrão internacional conectado ao Praiamar Shopping, ao lado de um dos portos mais movimentados da América Latina. Lounge executivo, coworking, piscina aquecida panorâmica e o restaurante português O Lagar.
                  </p>
                  <div className="flex flex-wrap gap-2 mt-5 text-xs font-medium">
                    <span className="rounded-full border border-white/15 px-3 py-1.5">212 apartamentos</span>
                    <span className="rounded-full border border-white/15 px-3 py-1.5">1.200 m² para eventos</span>
                    <span className="rounded-full border border-white/15 px-3 py-1.5">Até 500 pessoas</span>
                  </div>
                  <a
                    href="https://www.marriott.com/pt-br/hotels/saoss-sheraton-santos-hotel"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 mt-6 font-semibold text-[#EBD48E] hover:text-white transition"
                  >
                    Reservar ou orçar evento <ArrowUpRight className="w-4 h-4" />
                  </a>
                </div>
              </article>

              <article className="group rounded-3xl overflow-hidden border border-white/10 bg-white/[0.04]">
                <div className="relative h-64 overflow-hidden bg-gradient-to-br from-[#B08D32]/40 via-[#0A2540] to-[#00101B] grid place-items-center">
                  <div className="absolute inset-0 gm-grid-bg opacity-60" />
                  <div className="relative text-center">
                    <p className="text-7xl font-bold text-[#D4B45A]">1914</p>
                    <p className="text-sm tracking-[0.28em] uppercase text-white/65 mt-2">
                      Um ícone do Balneário Santista
                    </p>
                  </div>
                  <span className="absolute top-5 left-5 rounded-full bg-[#00101B]/75 backdrop-blur px-3 py-1 text-xs font-semibold text-[#EBD48E]">
                    Do Grupo desde 1996
                  </span>
                </div>
                <div className="p-8">
                  <h3 className="text-2xl font-bold text-white">Parque Balneário Hotel</h3>
                  <p className="text-white/65 mt-3">
                    Entre os anos 40 e 60 foi considerado o melhor hotel da América Latina e recebeu nomes como Nat King Cole. Hoje alia tradição ao conforto contemporâneo, com administração da rede Atlântica.
                  </p>
                  <div className="flex flex-wrap gap-2 mt-5 text-xs font-medium">
                    <span className="rounded-full border border-white/15 px-3 py-1.5">119 apartamentos</span>
                    <span className="rounded-full border border-white/15 px-3 py-1.5">9 categorias</span>
                    <span className="rounded-full border border-white/15 px-3 py-1.5">Personality Floor</span>
                  </div>
                  <a
                    href="https://www.reserveatlantica.com.br/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 mt-6 font-semibold text-[#EBD48E] hover:text-white transition"
                  >
                    Fazer reserva <ArrowUpRight className="w-4 h-4" />
                  </a>
                </div>
              </article>

              <article className="rounded-3xl border border-white/10 bg-white/[0.04] p-8 flex gap-6 items-start">
                <div className="w-16 h-16 shrink-0 rounded-2xl grid place-items-center bg-gradient-to-br from-[#00AEEF] to-[#0D3C66] text-white">
                  <Radio className="w-8 h-8" />
                </div>
                <div>
                  <p className="text-xs font-semibold tracking-widest uppercase text-[#55D2FF]">95.1 FM · desde 1994</p>
                  <h3 className="text-2xl font-bold text-white mt-1">Jovem Pan Santos</h3>
                  <p className="text-white/65 mt-3">
                    Terceira afiliada da Jovem Pan no Brasil. Jornalismo, prestação de serviço e entretenimento para toda a Baixada Santista — e uma vitrine poderosa para anunciantes.
                  </p>
                  <a
                    href="https://jovempan.com.br/afiliada/santos-fm"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 mt-5 font-semibold text-[#55D2FF] hover:text-white transition"
                  >
                    Anuncie: (13) 3289-2200 <ArrowUpRight className="w-4 h-4" />
                  </a>
                </div>
              </article>

              <article className="rounded-3xl border border-white/10 bg-white/[0.04] p-8 flex gap-6 items-start">
                <div className="w-16 h-16 shrink-0 rounded-2xl grid place-items-center bg-gradient-to-br from-[#FF6B4A] to-[#D4B45A] text-[#00101B]">
                  <Zap className="w-8 h-8" />
                </div>
                <div>
                  <p className="text-xs font-semibold tracking-widest uppercase text-[#FF6B4A]">
                    Geração distribuída · desde 2022
                  </p>
                  <h3 className="text-2xl font-bold text-white mt-1">Ineer Energia</h3>
                  <p className="text-white/65 mt-3">
                    Energia solar fotovoltaica para empresas, gerada em fazendas próprias no interior de São Paulo. Mais economia na conta e um compromisso real com a sustentabilidade.
                  </p>
                  <a
                    href="https://ineer.com.br/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 mt-5 font-semibold text-[#FF6B4A] hover:text-white transition"
                  >
                    Simule sua economia <ArrowUpRight className="w-4 h-4" />
                  </a>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* ============ O GRUPO / HISTÓRIA ============ */}
        <section id="historia" className="relative py-24 lg:py-32 bg-[#031929] overflow-hidden">
          <div className="relative mx-auto max-w-7xl px-5 lg:px-8">
            <div className="grid lg:grid-cols-12 gap-12 items-center">
              <div className="lg:col-span-5 relative">
                <div className="relative aspect-square max-w-md mx-auto">
                  <div className="absolute inset-0 rounded-full border border-[#D4B45A]/25 gm-spin-slow" />
                  <div className="absolute inset-8 rounded-full border border-dashed border-[#00AEEF]/35 gm-spin-rev" />
                  <div className="absolute inset-0 grid place-items-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`${IMG_BASE}/selo50.png`}
                      alt="Grupo Mendes 50 anos"
                      loading="lazy"
                      className="w-3/4 drop-shadow-[0_0_50px_rgba(212,180,90,0.35)]"
                    />
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7">
                <p className="text-sm font-semibold tracking-[0.28em] uppercase text-[#EBD48E] mb-4">
                  Nossa história
                </p>
                <h2 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-[1.06] text-white">
                  De uma bicicletaria 24h ao <span className="text-[#D4B45A]">maior grupo empreendedor</span> do Litoral.
                </h2>
                <div className="mt-7 space-y-4 text-lg text-white/75 leading-relaxed">
                  <p>
                    Em 25 de abril de 1963, o jovem Armenio Mendes, aos 18 anos, desembarcou no Porto de Santos vindo de Portugal com suas ferramentas de marcenaria, pouco dinheiro e muita vontade de vencer.
                  </p>
                  <p>
                    Trabalhou em estaleiro, comprou um caminhão para aterrar o bairro de Santa Rosa, no Guarujá, e percebeu que os trabalhadores do porto precisavam de bicicletas a qualquer hora — abriu uma oficina e estacionamento 24h. Do sucesso veio a construção civil e, em 1975, a Construtora Miramar: o início do Grupo Mendes.
                  </p>
                </div>
                <blockquote className="mt-9 border-l-2 border-[#D4B45A] pl-6">
                  <p className="text-2xl sm:text-3xl text-white italic">
                    “Celebrar o presente com os olhos no futuro.”
                  </p>
                  <cite className="block mt-3 not-italic text-[#EBD48E] text-sm font-semibold tracking-widest uppercase">
                    Armenio Mendes · Fundador
                  </cite>
                </blockquote>
              </div>
            </div>

            {/* Timeline */}
            <div className="mt-20">
              <div className="flex items-center justify-between mb-8">
                <h3 className="text-2xl font-semibold text-white">Linha do tempo das marcas</h3>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => scrollTimeline(-560)}
                    aria-label="Anterior"
                    className="w-11 h-11 rounded-full border border-white/15 bg-white/5 grid place-items-center hover:border-[#00D1C1] transition"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollTimeline(560)}
                    aria-label="Próximo"
                    className="w-11 h-11 rounded-full border border-white/15 bg-white/5 grid place-items-center hover:border-[#00D1C1] transition"
                  >
                    <ArrowRight className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div ref={timelineRef} className="overflow-x-auto pb-6 -mx-5 px-5">
                <div className="relative flex gap-5 w-max">
                  <div className="absolute left-0 right-0 top-[38px] h-px bg-gradient-to-r from-[#D4B45A] via-[#00AEEF] to-[#00D1C1]" />
                  {TIMELINE.map((t) => (
                    <div key={`${t.year}-${t.title}`} className="group relative w-64 shrink-0 pt-16">
                      <span
                        className={`absolute top-[30px] left-6 w-4 h-4 rounded-full ${t.dot} ring-8 ring-[#031929] group-hover:scale-125 transition`}
                      />
                      <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-6 h-full group-hover:-translate-y-1.5 transition">
                        <p className="text-4xl font-bold text-white">{t.year}</p>
                        <p className="font-semibold text-white mt-3">{t.title}</p>
                        <p className="text-white/60 text-sm mt-1">{t.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ============ CULTURA ============ */}
        <section id="cultura" className="bg-[#F4F7FA] text-[#0A2540] py-24 lg:py-32">
          <div className="mx-auto max-w-7xl px-5 lg:px-8">
            <div className="grid lg:grid-cols-2 gap-10 mb-14">
              <div>
                <p className="text-sm font-semibold tracking-[0.28em] uppercase text-[#0089C4] mb-4">Cultura</p>
                <h2 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-[1.06] text-[#0A2540]">
                  Excelência não é meta. <span className="text-[#0089C4]">É o nosso padrão.</span>
                </h2>
              </div>
              <div className="grid gap-4">
                <div className="rounded-3xl bg-white p-7 border border-[#0A2540]/5 shadow-sm">
                  <p className="text-sm font-bold tracking-widest uppercase text-[#0089C4] flex items-center gap-2">
                    <Target className="w-4 h-4" /> Missão
                  </p>
                  <p className="mt-3 text-[#0A2540] leading-relaxed">
                    Ser o melhor em tudo o que nos propusermos a fazer, com excelência na gestão, alta performance e crescimento sustentável — gerando oportunidades para colaboradores e fornecedores e honrando nossas conquistas.
                  </p>
                </div>
                <div className="rounded-3xl bg-[#0A2540] text-white p-7 shadow-xl">
                  <p className="text-sm font-bold tracking-widest uppercase text-[#EBD48E] flex items-center gap-2">
                    <Compass className="w-4 h-4" /> Propósito
                  </p>
                  <p className="mt-3 text-white/85 leading-relaxed">
                    Transformar sonhos em realidade, impulsionar o progresso e deixar um legado de relevância.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              {VALUES.map((v, idx) => {
                const Icon = v.icon;
                return (
                  <div
                    key={v.title}
                    className={`group relative rounded-3xl bg-white p-6 border border-[#0A2540]/5 shadow-sm hover:bg-[#0A2540] hover:shadow-2xl hover:-translate-y-1 transition overflow-hidden ${
                      idx === 8 ? "col-span-2 md:col-span-1" : ""
                    }`}
                  >
                    <span className="w-12 h-12 rounded-2xl grid place-items-center bg-[#00AEEF]/10 text-[#0089C4] group-hover:bg-[#00D1C1] group-hover:text-[#00101B] transition">
                      <Icon className="w-6 h-6" />
                    </span>
                    <p className="font-bold text-[#0A2540] group-hover:text-white mt-5 transition">{v.title}</p>
                    <p className="text-sm text-[#475569] group-hover:text-white/75 mt-1 transition">{v.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ============ PRÊMIOS ============ */}
        <section className="relative py-24">
          <div className="mx-auto max-w-7xl px-5 lg:px-8">
            <div className="text-center max-w-2xl mx-auto mb-14">
              <p className="text-sm font-semibold tracking-[0.28em] uppercase text-[#EBD48E] mb-4">Reconhecimento</p>
              <h2 className="text-4xl sm:text-5xl font-bold text-white leading-[1.06]">
                Marcas que a região <span className="text-[#D4B45A]">lembra e admira</span>.
              </h2>
            </div>

            <div className="grid md:grid-cols-3 gap-5">
              <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-8 text-center">
                <div className="mx-auto w-16 h-16 rounded-full grid place-items-center bg-gradient-to-br from-[#EBD48E] to-[#B08D32] text-[#00101B]">
                  <Award className="w-8 h-8" />
                </div>
                <p className="text-6xl font-bold text-[#D4B45A] mt-6">22x</p>
                <p className="text-white font-semibold mt-2">Top of Mind</p>
                <p className="text-white/60 text-sm mt-2">
                  Praiamar Shopping, o maior vencedor do prêmio do Grupo A Tribuna — além de 2 prêmios Alshop Visa.
                </p>
              </div>
              <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-8 text-center">
                <div className="mx-auto w-16 h-16 rounded-full grid place-items-center bg-gradient-to-br from-[#EBD48E] to-[#B08D32] text-[#00101B]">
                  <Medal className="w-8 h-8" />
                </div>
                <p className="text-6xl font-bold text-[#D4B45A] mt-6">19x</p>
                <p className="text-white font-semibold mt-2">Top of Mind consecutivos</p>
                <p className="text-white/60 text-sm mt-2">
                  Construtora Miramar, a construtora mais lembrada de Santos.
                </p>
              </div>
              <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-8 text-center">
                <div className="mx-auto w-16 h-16 rounded-full grid place-items-center bg-gradient-to-br from-[#EBD48E] to-[#B08D32] text-[#00101B]">
                  <Trophy className="w-8 h-8" />
                </div>
                <p className="text-6xl font-bold text-[#D4B45A] mt-6">1º</p>
                <p className="text-white font-semibold mt-2">Prêmio Abrasce</p>
                <p className="text-white/60 text-sm mt-2">
                  Brisamar, o primeiro shopping da Baixada Santista premiado pela Abrasce.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ============ SOCIAL / PROJETO CUIDAR ============ */}
        <section id="social" className="relative py-24 lg:py-28 bg-gradient-to-br from-[#0A2540] via-[#031929] to-[#00101B] overflow-hidden">
          <div className="absolute inset-0 gm-grid-bg opacity-40 pointer-events-none" />
          <div className="relative mx-auto max-w-7xl px-5 lg:px-8 grid lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-6">
              <p className="text-sm font-semibold tracking-[0.28em] uppercase text-[#00D1C1] mb-4">
                Responsabilidade social
              </p>
              <h2 className="text-4xl sm:text-5xl font-bold leading-[1.06] text-white">
                Projeto Cuidar: <span className="gm-text-grad">cuidar de dentro para fora</span>
              </h2>
              <p className="mt-5 text-lg text-white/75 leading-relaxed">
                Fortalecer laços locais é parte do nosso legado. Por meio de iniciativas em educação, assistência e saúde, revitalizamos sedes, equipamos espaços e apoiamos instituições que transformam a Baixada Santista.
              </p>
              <div className="mt-8 grid grid-cols-3 gap-3">
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
                  <div className="text-3xl font-bold text-white">12+</div>
                  <div className="text-xs text-white/60 mt-1">instituições apoiadas</div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
                  <div className="text-3xl font-bold text-white">3</div>
                  <div className="text-xs text-white/60 mt-1">eixos: educação, assistência e saúde</div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
                  <div className="text-3xl font-bold text-white">2</div>
                  <div className="text-xs text-white/60 mt-1">cidades: Santos e São Vicente</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => jumpToContact("Projeto Cuidar — indicar instituição")}
                className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/5 px-7 py-4 mt-9 font-semibold text-white hover:bg-white/10 transition"
              >
                Indique um projeto para apoiarmos <HeartHandshake className="w-5 h-5" />
              </button>
            </div>

            <div className="lg:col-span-6 flex flex-wrap gap-3">
              {ONGS.map((ong, idx) => {
                const colors = ["bg-[#00AEEF]", "bg-[#00D1C1]", "bg-[#D4B45A]", "bg-[#FF6B4A]"];
                return (
                  <span
                    key={ong}
                    className="rounded-full border border-white/15 bg-white/[0.05] pl-2 pr-5 py-2 flex items-center gap-3 hover:border-[#00D1C1] transition"
                  >
                    <span className={`w-8 h-8 rounded-full grid place-items-center text-[#00101B] ${colors[idx % 4]}`}>
                      <Heart className="w-4 h-4" />
                    </span>
                    <span className="text-white/90 text-sm font-medium">{ong}</span>
                  </span>
                );
              })}
            </div>
          </div>
        </section>

        {/* ============ VENDA SEU TERRENO + TRABALHE ============ */}
        <section className="bg-[#F4F7FA] py-20">
          <div className="mx-auto max-w-7xl px-5 lg:px-8 grid md:grid-cols-2 gap-5">
            <button
              type="button"
              onClick={() => jumpToContact("Venda de terreno")}
              className="group text-left relative rounded-[32px] overflow-hidden bg-[#0A2540] text-white p-10 min-h-[290px] flex flex-col"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`${IMG_BASE}/corporate.webp`}
                alt=""
                loading="lazy"
                className="absolute inset-0 w-full h-full object-cover opacity-25 group-hover:opacity-40 group-hover:scale-105 transition duration-700"
              />
              <div className="absolute inset-0 bg-gradient-to-tr from-[#00101B] via-[#031929]/75 to-transparent" />
              <div className="relative">
                <div className="w-14 h-14 rounded-2xl grid place-items-center bg-[#00D1C1] text-[#00101B]">
                  <LandPlot className="w-7 h-7" />
                </div>
              </div>
              <div className="relative mt-auto pt-10">
                <h3 className="text-3xl font-bold">Venda seu terreno</h3>
                <p className="text-white/75 mt-2 max-w-md">
                  Estamos expandindo para novos bairros e cidades. Tem uma área com potencial? Envie sua proposta para o Grupo Mendes.
                </p>
                <span className="inline-flex items-center gap-2 mt-5 font-semibold text-[#00D1C1]">
                  Enviar proposta <ArrowRight className="w-4 h-4 group-hover:translate-x-1.5 transition" />
                </span>
              </div>
            </button>

            <a
              href="https://grupomendes.gupy.io/"
              target="_blank"
              rel="noopener noreferrer"
              className="group relative rounded-[32px] overflow-hidden bg-gradient-to-br from-[#00AEEF] to-[#00D1C1] text-[#00101B] p-10 min-h-[290px] flex flex-col"
            >
              <div className="relative">
                <div className="w-14 h-14 rounded-2xl grid place-items-center bg-[#00101B] text-[#00D1C1]">
                  <UsersRound className="w-7 h-7" />
                </div>
              </div>
              <div className="relative mt-auto pt-10">
                <h3 className="text-3xl font-bold">Faça parte do time</h3>
                <p className="text-[#00101B]/80 mt-2 max-w-md">
                  Gente obstinada por resultados, com comprometimento de dono. Conheça nossas vagas e construa o próximo capítulo com a gente.
                </p>
                <span className="inline-flex items-center gap-2 mt-5 font-bold">
                  Ver vagas abertas <ArrowUpRight className="w-4 h-4" />
                </span>
              </div>
            </a>
          </div>
        </section>

        {/* ============ CONTATO ============ */}
        <section id="contato" className="relative py-24 lg:py-32">
          <div className="mx-auto max-w-7xl px-5 lg:px-8 grid lg:grid-cols-12 gap-12">
            <div className="lg:col-span-5">
              <p className="text-sm font-semibold tracking-[0.28em] uppercase text-[#00D1C1] mb-4">Contato</p>
              <h2 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-[1.06] text-white">
                Vamos fazer <span className="gm-text-grad">grandes negócios</span> juntos.
              </h2>
              <p className="mt-5 text-lg text-white/65">
                Conte o que você busca e direcionamos sua mensagem ao time certo — comercial, expansão, locação, institucional ou jurídico.
              </p>

              <div className="mt-10 space-y-5">
                <div className="flex items-center gap-4">
                  <span className="w-12 h-12 rounded-xl border border-white/10 bg-white/[0.04] grid place-items-center text-[#00D1C1]">
                    <Phone className="w-5 h-5" />
                  </span>
                  <div>
                    <p className="text-white/50 text-sm">Central</p>
                    <p className="text-white font-semibold text-lg">(13) 3228-7500</p>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <span className="w-12 h-12 rounded-xl border border-white/10 bg-white/[0.04] grid place-items-center text-[#00D1C1]">
                    <Mail className="w-5 h-5" />
                  </span>
                  <div>
                    <p className="text-white/50 text-sm">E-mail</p>
                    <p className="text-white font-semibold text-lg">contato@grupomendes.com.br</p>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <span className="w-12 h-12 rounded-xl border border-white/10 bg-white/[0.04] grid place-items-center text-[#00D1C1]">
                    <MapPin className="w-5 h-5" />
                  </span>
                  <div>
                    <p className="text-white/50 text-sm">Sede</p>
                    <p className="text-white font-medium">
                      Alameda Armenio Mendes, 66 · 24º andar
                      <br />
                      Aparecida · Santos/SP · 11035-260
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <span className="w-12 h-12 rounded-xl border border-white/10 bg-white/[0.04] grid place-items-center text-[#00D1C1]">
                    <Mic className="w-5 h-5" />
                  </span>
                  <div>
                    <p className="text-white/50 text-sm">Assessoria de imprensa</p>
                    <p className="text-white font-semibold">(13) 3301-1766</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7">
              <form
                onSubmit={handleSubmit}
                className="rounded-[32px] border border-white/10 bg-white/[0.04] p-7 sm:p-10 grid gap-4"
              >
                <div className="grid sm:grid-cols-2 gap-4">
                  <label className="grid gap-2 text-sm text-white/75">
                    Nome
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                      placeholder="Como podemos te chamar?"
                      className="rounded-xl border border-white/15 bg-[#031929] px-4 py-3 text-white placeholder:text-white/35 focus:border-[#00D1C1] focus:outline-none"
                    />
                  </label>
                  <label className="grid gap-2 text-sm text-white/75">
                    Empresa
                    <input
                      value={company}
                      onChange={(e) => setCompany(e.target.value)}
                      placeholder="Opcional"
                      className="rounded-xl border border-white/15 bg-[#031929] px-4 py-3 text-white placeholder:text-white/35 focus:border-[#00D1C1] focus:outline-none"
                    />
                  </label>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <label className="grid gap-2 text-sm text-white/75">
                    E-mail
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      placeholder="voce@empresa.com.br"
                      className="rounded-xl border border-white/15 bg-[#031929] px-4 py-3 text-white placeholder:text-white/35 focus:border-[#00D1C1] focus:outline-none"
                    />
                  </label>
                  <label className="grid gap-2 text-sm text-white/75">
                    Telefone / WhatsApp
                    <input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      required
                      placeholder="(13) 90000-0000"
                      className="rounded-xl border border-white/15 bg-[#031929] px-4 py-3 text-white placeholder:text-white/35 focus:border-[#00D1C1] focus:outline-none"
                    />
                  </label>
                </div>

                <label className="grid gap-2 text-sm text-white/75">
                  Assunto
                  <select
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="rounded-xl border border-white/15 bg-[#031929] px-4 py-3 text-white focus:border-[#00D1C1] focus:outline-none"
                  >
                    {SUBJECT_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="grid gap-2 text-sm text-white/75">
                  Mensagem
                  <textarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    rows={4}
                    placeholder="Conte um pouco sobre sua necessidade"
                    className="rounded-xl border border-white/15 bg-[#031929] px-4 py-3 text-white placeholder:text-white/35 focus:border-[#00D1C1] focus:outline-none"
                  />
                </label>

                <label className="flex items-start gap-3 text-sm text-white/65">
                  <input
                    type="checkbox"
                    checked={lgpd}
                    onChange={(e) => setLgpd(e.target.checked)}
                    required
                    className="mt-1 accent-[#00D1C1]"
                  />
                  Concordo com o tratamento dos meus dados conforme a LGPD.
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#00AEEF] to-[#00D1C1] py-4 text-base font-bold text-[#00101B] hover:opacity-95 disabled:opacity-60 transition mt-2"
                >
                  {submitting ? "Enviando..." : "Enviar mensagem"} <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        </section>
      </main>

      {/* ============ FOOTER ============ */}
      <footer className="border-t border-white/10 bg-[#00101B] pt-16 pb-10">
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <div className="grid md:grid-cols-2 lg:grid-cols-5 gap-10">
            <div className="lg:col-span-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`${IMG_BASE}/logo_white.png`} alt="Grupo Mendes" className="h-12 w-auto" />
              <p className="text-white/55 mt-5 max-w-sm">
                Malls, incorporações, serviços e energia. Há 50 anos assinando o desenvolvimento do Litoral Paulista.
              </p>
              <div className="flex gap-3 mt-6">
                <a
                  href="https://www.instagram.com/grupomendesoficial"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Instagram"
                  className="w-11 h-11 rounded-full border border-white/15 bg-white/5 grid place-items-center hover:bg-[#00AEEF] hover:text-[#00101B] transition"
                >
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="3" width="18" height="18" rx="5" />
                    <circle cx="12" cy="12" r="4" />
                    <path d="M17.5 6.5h.01" />
                  </svg>
                </a>
                <a
                  href="https://www.facebook.com/oficialgrupomendes"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Facebook"
                  className="w-11 h-11 rounded-full border border-white/15 bg-white/5 grid place-items-center hover:bg-[#00AEEF] hover:text-[#00101B] transition"
                >
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
                  </svg>
                </a>
                <a
                  href="https://www.youtube.com/channel/UCfRNPMW9tdOIicrIv7-RTlQ"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="YouTube"
                  className="w-11 h-11 rounded-full border border-white/15 bg-white/5 grid place-items-center hover:bg-[#00AEEF] hover:text-[#00101B] transition"
                >
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M22.54 6.42a2.78 2.78 0 0 0-1.94-2C18.88 4 12 4 12 4s-6.88 0-8.6.46a2.78 2.78 0 0 0-1.94 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.4 19c1.72.46 8.6.46 8.6.46s6.88 0 8.6-.46a2.78 2.78 0 0 0 1.94-2 29 29 0 0 0 .46-5.25 29 29 0 0 0-.46-5.33z" />
                    <polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02" />
                  </svg>
                </a>
              </div>
            </div>

            <div>
              <p className="text-white font-semibold mb-4">Empresas do Grupo</p>
              <ul className="space-y-2.5 text-white/55 text-sm">
                <li><a className="hover:text-[#00D1C1] transition" target="_blank" rel="noopener noreferrer" href="https://www.construtoramiramar.com.br/">Miramar Construtora</a></li>
                <li><a className="hover:text-[#00D1C1] transition" target="_blank" rel="noopener noreferrer" href="http://www.praiamarshopping.com.br/">Praiamar Shopping</a></li>
                <li><a className="hover:text-[#00D1C1] transition" target="_blank" rel="noopener noreferrer" href="http://brisamarshopping.com.br/">Brisamar Shopping</a></li>
                <li><a className="hover:text-[#00D1C1] transition" target="_blank" rel="noopener noreferrer" href="https://construtoramiramar.com.br/praiamar-corporate/">Praiamar Corporate</a></li>
                <li><a className="hover:text-[#00D1C1] transition" target="_blank" rel="noopener noreferrer" href="https://www.marriott.com.br/hotels/travel/saoss-sheraton-santos-hotel/">Sheraton Santos Hotel</a></li>
                <li><a className="hover:text-[#00D1C1] transition" target="_blank" rel="noopener noreferrer" href="https://www.letsatlantica.com.br/hotel/parque-balneario-santos-by-atlantica">Parque Balneário Hotel</a></li>
                <li><a className="hover:text-[#00D1C1] transition" target="_blank" rel="noopener noreferrer" href="http://jovempansantos.com.br/">Jovem Pan Santos</a></li>
                <li><a className="hover:text-[#00D1C1] transition" target="_blank" rel="noopener noreferrer" href="https://ineer.com.br/">Ineer Energia</a></li>
              </ul>
            </div>

            <div>
              <p className="text-white font-semibold mb-4">Áreas restritas</p>
              <ul className="space-y-2.5 text-white/55 text-sm">
                <li><a className="hover:text-[#00D1C1] transition" target="_blank" rel="noopener noreferrer" href="https://portalmalls.grupomendes.com.br/login">Portal Malls</a></li>
                <li><a className="hover:text-[#00D1C1] transition" target="_blank" rel="noopener noreferrer" href="https://portaldocliente.construtoramiramar.com.br/">Portal Cliente Miramar</a></li>
                <li><a className="hover:text-[#00D1C1] transition" target="_blank" rel="noopener noreferrer" href="http://extranet.grupomendes.com.br/login">Portal do Colaborador</a></li>
                <li><a className="hover:text-[#00D1C1] transition" target="_blank" rel="noopener noreferrer" href="https://www.intranetmall.com/grupomendes/">Imóveis Grupo Mendes</a></li>
              </ul>
            </div>

            <div>
              <p className="text-white font-semibold mb-4">Fale conosco</p>
              <ul className="space-y-2.5 text-white/55 text-sm">
                <li>(13) 3228-7500</li>
                <li>contato@grupomendes.com.br</li>
                <li>Imprensa: (13) 3301-1766</li>
                <li className="pt-2">
                  Al. Armenio Mendes, 66 · 24º andar
                  <br />
                  Santos · SP · 11035-260
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-14 pt-8 border-t border-white/10 flex flex-col sm:flex-row justify-between gap-4 text-sm text-white/45">
            <p>© 2026 Grupo Mendes. Todos os direitos reservados.</p>
            <div className="flex gap-6">
              <a
                href="https://grupomendes.com.br/lgpd/"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-white transition"
              >
                LGPD e Privacidade
              </a>
              <a href="#top" className="hover:text-white transition flex items-center gap-1">
                Voltar ao topo <ArrowUp className="w-4 h-4" />
              </a>
            </div>
          </div>
        </div>
      </footer>

      {/* Toast */}
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 rounded-2xl border border-white/15 bg-[#031929]/95 backdrop-blur px-6 py-4 flex items-center gap-3 shadow-2xl max-w-[92vw]"
        >
          <span className="w-9 h-9 rounded-full grid place-items-center bg-gradient-to-br from-[#00AEEF] to-[#00D1C1] text-[#00101B]">
            <Check className="w-5 h-5" />
          </span>
          <div>
            <p className="text-white font-semibold">Mensagem enviada!</p>
            <p className="text-white/65 text-sm">{toastMsg}</p>
          </div>
        </div>
      )}
    </div>
  );
}
