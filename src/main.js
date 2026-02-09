/*
 * Painel Guias — módulo principal
 *
 * Esta implementação reusa a lógica original do painel de guias, mas adapta
 * para um projeto Vite. Todas as funções são carregadas no escopo global
 * para facilitar a integração com o HTML. Foram incluídos os seguintes
 * aprimoramentos:
 *
 *  - Botão extra nos bonecos (📋) para colar conteúdo sem formatação
 *  - Painel de monitor que agrupa as linhas por guia e exibe cards estilo
 *    "Papers, Please" com nome, guia, data de emissão, exames e total.
 *    Permite filtrar por nome/guia, selecionar cards, somar selecionados,
 *    marcar como pago e remover cartões.
 *
 * O restante da lógica (parsers, filtros, remessas, exportação) permanece
 * equivalente ao código fornecido pelo usuário, com correções aplicadas
 * conforme relatado anteriormente.
 */

// Remote image URLs for boneco and remessa states (fallback)
const IMG_STAGE1_URL = "https://raw.githubusercontent.com/NICOFIREBOLT/images/refs/heads/main/download.jpg";
const IMG_STAGE2_URL = "https://raw.githubusercontent.com/NICOFIREBOLT/images/refs/heads/main/download%20(1).jpg";
const IMG_REMESSA_UNPAID_URL = "https://raw.githubusercontent.com/NICOFIREBOLT/images2/refs/heads/main/images.png";
const IMG_REMESSA_PAID_URL = "https://raw.githubusercontent.com/NICOFIREBOLT/images2/refs/heads/main/download.jpg";

// Colunas básicas fixas
const BASE_COLS = [
  "Nº Guia Operadora","Situação da Guia","Alterar","Lote","Documento",
  "Registro ANS","Nº Guia do Prestador","Data de Emissão da Guia","Guia SIASS",
  "Nome","Sexo","Data de Nascimento","CPF","RG",
  "Item","Código Serviço","CBO","Data Atendimento","Descrição","Qtd",
  "Valor (R$)","Fonte Valor","Nomenclatura Correta","Nomenclatura Manual","Código Manual",
  "Data Verificação"
];

// Colunas extras adicionadas via UI
let EXTRA_COLS = [];

// Linhas de dados do painel (cada objeto representa uma linha da tabela)
let dataRows = [];

// Estado dos filtros (até três filtros simultâneos)
let filters = [
  {col:"", op:"contains", val:""},
  {col:"", op:"contains", val:""},
  {col:"", op:"contains", val:""}
];

// Estado da comparação (coluna e termos a destacar)
let compare = {col:"", terms:[]};

// Catálogos carregados
let CAT_GEAP = [];
let CAT_CNEN = [];
let CAT_GEAP_RAW = "";
let CAT_CNEN_RAW = "";

// Armazenamento dos bonecos (texto copiado) e configurações por boneco
let bonecoStorage = {};
let bonecoConfigs = {};

// Label customizado para cada boneco (ex.: nome do arquivo PDF)
// Quando disponível, este valor será usado para exibir o nome completo
// sobre a cabeça do boneco na rua e no mini‑game sniper. Caso não exista
// nenhuma entrada para o ID do boneco, será usado o nome ou número da guia.
let bonecoLabels = {};
// Persistência de estado da aplicação (JSON)
let remessaItems = [];
let activeRemessaId = null;

// Monitor de guias
let monitorCards = [];

// Índice da linha selecionada para correção rápida
let selectedRowForFix = -1;
let currentBonecoIdForModal = null;

// Chave do localStorage para persistir estado
const LS_KEY = "__guias_neon_vals_remessa_on_v4_remessas__";

// Atalho para querySelector
const $ = s => document.querySelector(s);

/**
 * Retorna a lista de colunas (base + extras)
 */
function headers() {
  return [...BASE_COLS, ...EXTRA_COLS];
}

/* === Persistência === */
function serializeCatalogText(items) {
  if (!items || !items.length) return "";
  return items.map(it => {
    const val = (it.value ?? "") === "" ? "" : it.value;
    const valueStr = (val === null || val === "") ? "" : String(val).replace(".",",");
    return [it.code || "", it.name || "", valueStr].join("; ");
  }).join("\n");
}

/**
 * Constrói um snapshot do estado atual da aplicação para salvar no localStorage
 */
function getAppState() {
  CAT_GEAP_RAW = (("#catGeap" in document && $("#catGeap"))?.value || CAT_GEAP_RAW || "");
  CAT_CNEN_RAW = (("#catCnen" in document && $("#catCnen"))?.value || CAT_CNEN_RAW || "");
  return {
    dataRows,
    EXTRA_COLS,
    filters,
    compare,
    CAT_GEAP,
    CAT_CNEN,
    CAT_GEAP_RAW,
    CAT_CNEN_RAW,
    bonecoStorage,
    bonecoConfigs,
    remessaItems,
    activeRemessaId,
    // Estado do mini‑game Super KO: apenas a contagem de KOs atual. A lista de
    // lutadores não é persistida, pois o mini‑game roda em um iframe isolado.
    superKoCount: (function() {
      const el = document.getElementById('superKoCount');
      return el ? parseInt(el.textContent || '0', 10) || 0 : 0;
    })()
  };
}

/**
 * Persiste o estado atual da aplicação tanto no `localStorage` (para
 * fallback offline) quanto no backend. O backend expõe um endpoint
 * `/api/state` que aceita o snapshot em um corpo JSON. Esta função
 * dispara a requisição assíncrona para o servidor sem aguardar
 * explicitamente pela sua conclusão. Caso o backend não esteja
 * disponível, o erro é ignorado silenciosamente.
 */
function save() {
  const snap = getAppState();
  // Salva no localStorage para manter compatibilidade com a versão original
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(snap));
  } catch (e) {
    // ignora erros de quota
  }
  // Também envia para o backend se fetch estiver disponível
  if (typeof fetch === 'function') {
    try {
      fetch('/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: snap })
      }).catch(() => { /* ignora erros de rede */ });
    } catch (err) {
      // ignora erros de rede
    }
  }
}

// === Rua dos Bonecos ===
// Armazenamento dos bonecos que foram enviados para a rua
let streetBonecos = [];

/**
 * Adiciona um boneco à rua quando ele for enviado para a tabela.
 * O boneco desce com animação e exibe o nome completo.
 * Ao clicar, ele explode e é removido.
 * @param {string} id - ID do boneco original
 */
function addToStreet(id) {
  const rawText = bonecoStorage[id];
  if (!rawText) return;
  // Tenta extrair nome e número da guia do texto
  let nome = "";
  let guia = "";
  try {
    const regs = splitRegistros(rawText).map(parseUmaGuia);
    if (regs.length > 0) {
      nome = regs[0].nome || "";
      guia = regs[0].guia || "";
    }
  } catch (e) {}
  const rua = document.getElementById("ruaContainer");
  if (!rua) return;
  const div = document.createElement("div");
  div.className = "street-boneco";
  // Em vez de usar o avatar de robô, usamos um emoji de pessoa em pé para
  // representar um boneco com braços e pernas.
  const personIcon = "🧍";
  div.innerHTML = `
    <div class="avatar">${personIcon}</div>
    <div class="name">${esc(bonecoLabels[id] || nome || guia)}</div>
  `;
  div.addEventListener("click", () => {
    // animação de explosão e remoção
    // muda o conteúdo para mostrar ossos e inicia a explosão
    div.innerHTML = `<div class="avatar">💀💀</div>`;
    div.classList.add("explode");
    setTimeout(() => {
      div.remove();
      updateStreetCount();
    }, 500);
  });
  rua.appendChild(div);
  streetBonecos.push(div);

  // Atribui uma animação de caminhada aleatória
  // Cada boneco se move para frente e para trás horizontalmente,
  // com duração aleatória entre 5 e 15 segundos. A animação
  // alterna para criar um vai-e-vem contínuo na rua.
  try {
    const minDur = 5;
    const maxDur = 15;
    const dur = Math.random() * (maxDur - minDur) + minDur;
    div.style.animation = `walk ${dur}s linear infinite alternate`;
  } catch (err) {
    // ignora erros silenciosamente caso o navegador não suporte animações
  }

  // Atualiza o contador de bonecos na rua após adicionar
  updateStreetCount();
}

/**
 * Atualiza a contagem de bonecos exibida na rua.
 */
function updateStreetCount() {
  const countEl = document.getElementById("streetCount");
  if (countEl) {
    const count = document.querySelectorAll(".street-boneco").length;
    countEl.textContent = count.toString();
  }
}

/**
 * Carrega o estado da aplicação a partir do backend. Tenta buscar
 * inicialmente em `/api/state`. Se a requisição falhar ou não houver
 * estado remoto, faz o fallback para o `localStorage`. Esta função
 * retorna uma Promise que é resolvida após carregar o estado (ou
 * quando nenhum estado persistido é encontrado).
 */
async function load() {
  // Tenta carregar do backend
  let loaded = false;
  if (typeof fetch === 'function') {
    try {
      const resp = await fetch('/api/state');
      if (resp && resp.ok) {
        const data = await resp.json();
        if (data && data.state) {
          loadState(data.state);
          loaded = true;
        }
      }
    } catch (err) {
      // ignora erros de rede
    }
  }
  if (loaded) return;
  // Fallback: tenta carregar do localStorage
  try {
    const snap = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    if (snap) {
      loadState(snap);
    }
  } catch (e) {
    // ignora erros de parsing
  }
}

/**
 * Recarrega o estado da aplicação a partir de um snapshot (carregado via JSON)
 */
function loadState(snap) {
  dataRows = snap.dataRows || [];
  EXTRA_COLS = snap.EXTRA_COLS || [];
  filters = snap.filters || [
    {col:"", op:"contains", val:""},
    {col:"", op:"contains", val:""},
    {col:"", op:"contains", val:""}
  ];
  compare = snap.compare || {col:"", terms:[]};
  CAT_GEAP_RAW = snap.CAT_GEAP_RAW || "";
  CAT_CNEN_RAW = snap.CAT_CNEN_RAW || "";
  CAT_GEAP = snap.CAT_GEAP || [];
  CAT_CNEN = snap.CAT_CNEN || [];
  bonecoStorage = snap.bonecoStorage || {};
  bonecoConfigs = snap.bonecoConfigs || {};
  remessaItems = snap.remessaItems || [];
  activeRemessaId = snap.activeRemessaId || null;

  // Restaura estado do mini‑game Super KO (apenas contador de KOs). A
  // lista de lutadores não é restaurada pois o jogo roda isolado no iframe.
  try {
    const count = snap.superKoCount || 0;
    const el = document.getElementById('superKoCount');
    if (el) {
      el.textContent = String(count);
    }
    // Envia mensagem de reset para o iframe caso seja necessário
    // para manter o contador alinhado. Isso limpa quaisquer lutadores pendentes.
    if (count === 0 && typeof __postToFight === 'function') {
      __postToFight({ type: 'reset' });
    }
  } catch (e) {
    // ignora erros silenciosos
  }
}

/* === Helpers === */
function esc(s) {
  return (s ?? "").toString().replace(/&/g, "&amp;").replace(/</g, "&lt;");
}
function norm(s) {
  return (s ?? "").toString().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\s+/g," ").trim();
}
function normalizeCode(c) {
  return (c ?? "").toString().trim().replace(/\D/g,"").replace(/^0+/,"");
}
function download(name, content, mime="text/plain;charset=utf-8") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], {type:mime}));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
}
function toCSV(cols, rows, sep=",") {
  const escC = s => {
    s = (s ?? "").toString();
    return (s.includes('"') || s.includes(sep) || s.includes("\n")) ? '"' + s.replace(/"/g,'""') + '"' : s;
  };
  const head = cols.map(escC).join(sep);
  const body = rows.map(r => cols.map(c => escC(r[c] ?? "")).join(sep)).join("\n");
  return head + "\n" + body;
}
function toTSV(cols, rows) {
  const sep = "\t";
  const escC = s => (s ?? "").toString().replace(/\r?\n/g," ");
  const head = cols.map(escC).join(sep);
  const body = rows.map(r => cols.map(c => escC(r[c] ?? "")).join(sep)).join("\n");
  return head + "\n" + body;
}
function moneyParse(v) {
  if (v == null || v === "") return 0 === v ? 0 : null;
  let s = v.toString().trim();
  s = s.replace(/[R$\s]/g,"");
  if(/,\d{2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

/* === Tyson Mini‑game === */
// Estado do mini‑game Tyson: lista de lutadores ativos e contagem de KOs
let tysonFighters = [];
let tysonKOCount = 0;
let tysonAnimationId = null;

/**
 * Atualiza o marcador de KOs exibido na UI para o mini‑game Tyson.
 */
function updateTysonScore() {
  // Compatibilidade com o mini‑game Super KO: atualiza o marcador se existir.
  const el = document.getElementById('superKoCount') || document.getElementById('tysonKOCount');
  if (el) {
    // Tenta obter o valor atual do marcador salvo no estado global.
    try {
      const count = typeof tysonKOCount !== 'undefined' ? tysonKOCount : 0;
      el.textContent = String(count);
    } catch (e) {
      el.textContent = '0';
    }
  }
}

/**
 * Adiciona um lutador ao mini‑game com um nome de arquivo (ou guia) associado.
 * Cada lutador possui posição aleatória e movimento aleatório dentro da arena.
 * @param {string} label - Nome do PDF ou guia para exibir no lutador.
 * @param {boolean} skipSave - Quando verdadeiro, não salva imediatamente o estado.
 */
function addTysonFighter(label, skipSave = false) {
  const container = document.getElementById('tysonGame');
  if (!container) return;
  // Garante que o ringue exista
  if (!container.querySelector('.tyson-ring')) {
    const r = document.createElement('div');
    r.className = 'tyson-ring';
    container.appendChild(r);
  }
  const f = {
    id: Date.now() + Math.random(),
    label: String(label || 'Guia'),
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    el: null
  };
  const fighterEl = document.createElement('div');
  fighterEl.className = 'tyson-fighter';
  const emojis = ['🥊','🤼','🥋','🤺','🥇','👊'];
  const emoji = emojis[Math.floor(Math.random() * emojis.length)];
  fighterEl.innerHTML = `<span class="emoji">${emoji}</span><span class="label">${esc(f.label)}</span>`;
  // Tamanho aproximado do lutador para cálculo de limites
  const rect = container.getBoundingClientRect();
  const w = 80;
  const h = 30;
  const maxX = rect.width - w;
  const maxY = rect.height - h;
  f.x = Math.random() * Math.max(0, maxX);
  f.y = Math.random() * Math.max(0, maxY);
  const speedRange = 1.5;
  f.vx = (Math.random() * 2 - 1) * speedRange;
  f.vy = (Math.random() * 2 - 1) * speedRange;
  fighterEl.style.left = f.x + 'px';
  fighterEl.style.top = f.y + 'px';
  fighterEl.addEventListener('click', () => destroyTysonFighter(f));
  f.el = fighterEl;
  tysonFighters.push(f);
  container.appendChild(fighterEl);
  if (!skipSave) save();
}

/**
 * Anima a destruição de um lutador (KO): mostra um efeito e remove o lutador.
 * @param {object} f - Objeto representando o lutador.
 */
function destroyTysonFighter(f) {
  const container = document.getElementById('tysonGame');
  if (!container || !f || !f.el) return;
  const rect = f.el.getBoundingClientRect();
  const contRect = container.getBoundingClientRect();
  const x = rect.left - contRect.left;
  const y = rect.top - contRect.top;
  const effect = document.createElement('div');
  effect.className = 'tyson-ko';
  effect.style.left = x + 'px';
  effect.style.top = y + 'px';
  effect.textContent = '💥';
  container.appendChild(effect);
  setTimeout(() => effect.remove(), 600);
  f.el.remove();
  const idx = tysonFighters.indexOf(f);
  if (idx >= 0) tysonFighters.splice(idx, 1);
  tysonKOCount++;
  updateTysonScore();
  save();
}

/**
 * Reinicia o marcador de KOs sem remover os lutadores existentes.
 */
function resetTysonScore() {
  // Compatibilidade: aciona o reset no mini‑game Super KO via ponte e zera o marcador.
  if (typeof window.fightReset === 'function') {
    window.fightReset();
  }
  const el = document.getElementById('superKoCount');
  if (el) el.textContent = '0';
  save();
}

/**
 * Loop de animação: atualiza posição dos lutadores e faz quicar nas bordas.
 */
function animateTyson() {
  const container = document.getElementById('tysonGame');
  if (!container) return;
  const rect = container.getBoundingClientRect();
  tysonFighters.forEach(f => {
    f.x += f.vx;
    f.y += f.vy;
    const elW = f.el.offsetWidth || 80;
    const elH = f.el.offsetHeight || 30;
    if (f.x < 0) { f.x = 0; f.vx = -f.vx; }
    if (f.x > rect.width - elW) { f.x = rect.width - elW; f.vx = -f.vx; }
    if (f.y < 0) { f.y = 0; f.vy = -f.vy; }
    if (f.y > rect.height - elH) { f.y = rect.height - elH; f.vy = -f.vy; }
    f.el.style.left = f.x + 'px';
    f.el.style.top = f.y + 'px';
  });
  tysonAnimationId = requestAnimationFrame(animateTyson);
}

/**
 * Inicia a animação do mini‑game Tyson. Deve ser chamado uma vez na inicialização.
 */
function startTysonAnimation() {
  if (tysonAnimationId) cancelAnimationFrame(tysonAnimationId);
  tysonAnimationId = requestAnimationFrame(animateTyson);
}
function moneyFmt(n) {
  if (n == null || n === "") return "";
  const v = typeof n === "number" ? n : moneyParse(n);
  if (v == null && v !== 0) return "";
  return Number(v).toLocaleString("pt-BR", {style:"currency", currency:"BRL"}).replace("R$ ","R$ ");
}

/* === Parser de Catálogos === */
function parseCatalog(text) {
  const lines = (text || "").replace(/\r/g,"").split("\n").map(l => l.trim());
  const out = [];
  for (const ln of lines) {
    if (!ln) continue;
    const parts = ln.split(/[\t;|]+/).map(s => s.trim()).filter(Boolean);
    if (parts.length < 2) continue;
    let value = null, name = null, code = null;
    if (/^\d{1,}$/.test(parts[0])) {
      code = parts[0];
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const v = moneyParse(parts[i]);
      if (v != null || parts[i] === "0") {
        value = (v == null ? 0 : v);
        parts.splice(i,1);
        break;
      }
    }
    if (!code) {
      const i = parts.findIndex(p => /^\d{1,}$/.test(p));
      if (i >= 0) {
        code = parts[i];
        parts.splice(i,1);
      }
    } else {
      const idx = parts.indexOf(code);
      if (idx >= 0) parts.splice(idx,1);
    }
    name = parts.join(" ").replace(/\s{2,}/g," ").trim();
    if (!name) continue;
    out.push({code:code || "", codeNorm: normalizeCode(code || ""), name, value:(value != null? value : null), nname: norm(name)});
  }
  return out;
}

/* === Parser de Guias === */
function splitRegistros(text) {
  const raw = text.replace(/\r/g,"");
  const lines = raw.split("\n");
  const parts = [];
  let buf = [];
  for (const ln of lines) {
    if (/N[º°]\s*Guia\s*Operadora/i.test(ln) && buf.length) {
      parts.push(buf.join("\n"));
      buf = [ln];
    } else {
      buf.push(ln);
    }
  }
  if (buf.length) parts.push(buf.join("\n"));
  return parts.length ? parts : [raw];
}

function parseUmaGuia(text) {
  const raw = text.replace(/\r/g,"");
  const lines = raw.split("\n").map(l => l.replace(/\t/g," "));
  const findLine = (re, from=0) => {
    for (let i = from; i < lines.length; i++) {
      if (re.test(lines[i])) return i;
    }
    return -1;
  };
  const nextVal = (idx) => {
    for (let i = idx + 1; i < lines.length; i++) {
      const s = lines[i].trim();
      if (s) return s;
    }
    return "";
  };
  // Cabeçalho reconstruído
  let guia = "", situacao = "", remessa = "", lote = "", documento = "";
  const ih = findLine(/N[º°]\s*Guia\s*Operadora/i);
  if (ih >= 0) {
    const L1_text = (lines[ih+1] || "").replace(/\s{2,}/g," ");
    // Formato uma linha
    const oneline_match = L1_text.match(/^(\d{8,})\s+(.*?Alterar\d+\s+\d+\s+\d+.*?)$/i);
    if (oneline_match) {
      guia = oneline_match[1];
      situacao = oneline_match[2].trim();
    } else {
      const g_match = L1_text.match(/^(\d{8,})/);
      if (g_match) guia = g_match[1];
      const s_match = L1_text.match(/^\d{8,}\s+(.*)/);
      if (s_match) situacao = s_match[1].trim();
      const irld = findLine(/(?:Remessa|Alterar):.*Lote:.*Documento:/i, ih);
      if (irld >= 0) {
        let firstValIndex = irld + 1;
        while (firstValIndex < lines.length && !lines[firstValIndex].trim()) {
          firstValIndex++;
        }
        remessa = (lines[firstValIndex] || "").trim();
        lote = (lines[firstValIndex + 1] || "").trim();
        documento = (lines[firstValIndex + 2] || "").trim();
        if (!situacao) {
          const s_extra_match = (lines[irld] || "").match(/^(.*)(?:Remessa|Alterar):.*Lote:.*Documento:/i);
          if (s_extra_match && s_extra_match[1].trim()) {
            situacao = s_extra_match[1].trim();
          } else if (irld > 0 && !(lines[irld - 1] || "").includes(guia)) {
            situacao = (lines[irld - 1] || "").trim();
          }
        }
      }
      if (!guia) {
        const g_match_any = raw.match(/(\d{8,})/);
        if (g_match_any) guia = g_match_any[1];
      }
    }
  }
  // Registro ANS e outros
  const i2 = findLine(/1\s*-\s*Registro\s*ANS.*4\s*-\s*Guia/i);
  let ans = "", guiaPrest = "", emissao = "", siass = "";
  if (i2 >= 0) {
    const v = nextVal(i2);
    const parts = v.split(/\s+/).map(x => x.trim()).filter(Boolean);
    ans = parts[0] || "";
    guiaPrest = parts[1] || "";
    emissao = parts[2] || "";
    const s2 = (lines[i2+2] || "").trim();
    if (/^[A-Za-z0-9.:-]+$/.test(s2)) siass = s2;
    if (!siass) {
      const m = raw.match(/[A-F0-9]{2,}(?:\.[A-F0-9]{2,}){3,}/i);
      if (m) siass = m[0];
    }
  }
  // Nome
  let nome = "";
  // Defina iSNCR (índice da seção Sexo/Nascimento/CPF/RG) uma única vez. Será utilizado
  // tanto para busca reversa do nome quanto para extrair sexo/nascimento/cpf/rg.
  const iSNCR = findLine(/14\s*-\s*Sexo.*15\s*-\s*Data.*16\s*-\s*CPF.*17\s*-\s*RG/i);

  // Primeiro, tente obter o nome usando o campo "13 - Nome" diretamente.
  // Esse campo normalmente contém o nome completo da pessoa na linha imediatamente abaixo do rótulo.
  const inomeLabel = findLine(/13\s*-\s*Nome:?/i);
  if (inomeLabel >= 0) {
    const candidate = nextVal(inomeLabel);
    if (candidate) {
      nome = candidate.trim();
    }
  }
  // Caso não encontre o nome pelo rótulo, tente o método de busca reversa a partir do bloco de sexo/nascimento/CPF/RG.
  if (!nome) {
    // Usa o iSNCR previamente calculado para busca reversa
    if (iSNCR >= 0) {
      for (let i = iSNCR - 1; i >= 0; i--) {
        const s = (lines[i] || "").trim();
        if (!s) continue;
        if (/\d/.test(s)) continue;
        // Ignore linhas que são títulos de seções ou localidades. Além de "RJ", também ignoramos variantes com
        // espaço (R J) e palavras relacionadas a cabeçalhos administrativos.
        if (/RJ|R\s*J|CIDADE|UF|ÓRGÃO|ORGAO|DADOS|PROCEDIMENTO|CONTRATADO|EXECUTANTE/i.test(s)) continue;
        if (s.split(" ").length >= 2 && s.length >= 5) {
          nome = s;
          break;
        }
      }
    }
  }
  // Como último recurso, procure novamente por "13 - Nome" a partir de i2 (caso existam múltiplas guias concatenadas).
  if (!nome && typeof i2 !== 'undefined') {
    const inome = findLine(/13\s*-\s*Nome:?/i, i2);
    if (inome >= 0) nome = nextVal(inome);
  }
  // Sexo, Nasc, CPF, RG
  let sexo = "", nasc = "", cpf = "", rg = "";
  if (iSNCR >= 0) {
    const seq = [];
    for (let k = 1; k <= 8; k++) {
      const s = (lines[iSNCR + k] || "").trim();
      if (s) seq.push(s);
    }
    const sx = seq.find(s => /FEMININO|MASCULINO/i.test(s));
    if (sx) sexo = (sx.match(/FEMININO|MASCULINO/i) || [])[0];
    const dn = seq.find(s => /\d{2}\/\d{2}\/\d{4}/.test(s));
    if (dn) nasc = (dn.match(/\d{2}\/\d{2}\/\d{4}/) || [])[0];
    const cp = seq.find(s => /\d{3}\.\d{3}\.\d{3}-\d{2}/.test(s));
    if (cp) cpf = (cp.match(/\d{3}\.\d{3}\.\d{3}-\d{2}/) || [])[0];
    const rgc = seq.find(s => /^[A-Za-z0-9.\-]{3,}$/.test(s) && !/\d{3}\.\d{3}\.\d{3}-\d{2}/.test(s) && !/\d{2}\/\d{2}\/\d{4}/.test(s) && !/FEMININO|MASCULINO/i.test(s));
    if (rgc) rg = rgc.trim();
  }
  // Procedimentos (versão mais robusta)
  const ip = findLine(/Item\s+Código\s+Servi[cç]o/i);
  const procs = [];
  function isSectionBreak(line) {
    // Esta função identifica linhas que encerram o bloco de procedimentos. Atenção:
    // O termo "TOTAL" aparece em algumas descrições de exames (ex.: "Antígeno Específico Prostático Total"),
    // portanto não deve ser usado isoladamente como gatilho de quebra. Limitamos a verificação a "VALOR TOTAL"
    // e outros cabeçalhos claros de seções.
    return /DADOS DO CONTRATADO|ÓRGÃO RESPONSÁVEL|ORGAO RESPONSAVEL|VALOR TOTAL|RESUMO|ASSINATURA|AUTORIZA|CARIMBO/i.test(line);
  }
function parseProcLine(line) {
    // Procura item e código na frente
  const m = line.match(/^(\d+)\s+(\d+)\s+(.+)$/);
    if (!m) return null;
    const item = m[1] || "";
    const cod  = m[2] || "";
  let rest = m[3] || "";
  // Remove qualquer marcador btnDel_gProcSIASS e variantes (btnDel_gProcSIASSVC, etc.)
  // Alguns sistemas adicionam sufixos ao identificador, por isso usamos \w* para capturar letras/dígitos adicionais.
  rest = rest.replace(/btnDel_gProcSIASS\w*/gi, "").trim();
  // Procura a primeira data (formato dd/mm/aaaa)
  const dateMatch = rest.match(/\d{2}\/\d{2}\/\d{4}/);
  if (!dateMatch) return null;
  const date = dateMatch[0];
  // Divide antes e depois da data
  const parts = rest.split(date);
  const before = parts[0] || "";
  let after = parts.length > 1 ? parts.slice(1).join(date).trim() : "";
  // O texto antes da data é o CBO
  const cbo = before.trim();
  // O texto após a data é a descrição, mas pode terminar com a quantidade
  let desc = after.trim();
  let qtd = "";
  const qtdM = desc.match(/(\d+(?:[.,]\d+)?)(?:\s*)$/);
  if (qtdM) {
    qtd = qtdM[1].replace(",", ".");
    desc = desc.slice(0, desc.length - qtdM[0].length).trim();
  }
  return { item, cod, cbo, data: date, desc, qtd };
  }
  if (ip >= 0) {
    let cur = null;
    for (let i = ip + 1; i < lines.length; i++) {
      const Lraw = (lines[i] || "");
      const L = Lraw.trim();
      if (!L) continue;
      if (isSectionBreak(L)) break;
      // Inicia um novo procedimento se a linha começa com números (item e código)
      // Permite espaços em branco à esquerda para maior robustez
      if (/^\s*\d+\s+\d+/.test(Lraw)) {
        if (cur) procs.push(cur);
        const parsed = parseProcLine(L);
        cur = parsed;
        if (!cur || (!cur.cod && !cur.desc)) cur = null;
        continue;
      }
      if (cur) {
        if (L.length >= 3 && !/^\d{2}\/\d{2}\/\d{4}$/.test(L)) {
          cur.desc = (cur.desc ? (cur.desc + " ") : "") + L;
          cur.desc = cur.desc.replace(/\s{2,}/g," ").trim();
        }
      }
    }
    if (cur) procs.push(cur);
  }
  const procsClean = procs.filter(p => {
    const cod = (p.cod || "").trim();
    const desc = (p.desc || "").trim();
    const date = (p.data || "").trim();
    return (cod.length > 0) && (desc.length > 0 || date.length > 0);
  });
  return {
    guia, situacao, remessa, lote, documento,
    ans, guiaPrest, emissao, siass,
    nome, sexo, nasc, cpf, rg,
    procs: procsClean
  };
}

/* === Expandir linhas de procedimentos === */
function expandLinhas(rec) {
  const orBlank = val => {
    const s = (val ?? "").toString().trim();
    return s ? s : "";
  };
  const base = {
    "Nº Guia Operadora": orBlank(rec.guia),
    "Situação da Guia": orBlank(rec.situacao),
    "Alterar": orBlank(rec.remessa),
    "Lote": orBlank(rec.lote),
    "Documento": orBlank(rec.documento),
    "Registro ANS": orBlank(rec.ans),
    "Nº Guia do Prestador": orBlank(rec.guiaPrest),
    "Data de Emissão da Guia": orBlank(rec.emissao),
    "Guia SIASS": orBlank(rec.siass),
    "Nome": orBlank(rec.nome),
    "Sexo": orBlank(rec.sexo),
    "Data de Nascimento": orBlank(rec.nasc),
    "CPF": orBlank(rec.cpf),
    "RG": orBlank(rec.rg)
  };
  // Filtra procedimentos sem conteúdo
  const clean = Array.isArray(rec.procs) ? rec.procs.filter(p => {
    const cod = orBlank(p.cod);
    const desc = orBlank(p.desc);
    const dt = orBlank(p.data);
    return (cod || desc || dt);
  }) : [];
  if (!clean.length) {
    return [];
  }
  return clean.map(p => ({
    ...base,
    "Item": orBlank(p.item),
    "Código Serviço": orBlank(p.cod),
    "CBO": orBlank(p.cbo),
    "Data Atendimento": orBlank(p.data),
    "Descrição": orBlank(p.desc),
    "Qtd": orBlank(p.qtd),
    "Valor (R$)": "",
    "Fonte Valor": "",
    "Nomenclatura Correta": "",
    "Nomenclatura Manual": orBlank(p.desc),
    "Código Manual": "",
    "Data Verificação": ""
  }));
}

/* === Correspondência por nome (fuzzy) === */
function bestMatchByName(name, catalogs) {
  const target = norm(name);
  let best = null, bestScore = 0;
  for (const cat of catalogs) {
    for (const it of cat) {
      const n = it.nname;
      let score = 0;
      if (n === target) score = 1.0;
      else if (n.includes(target) || target.includes(n)) score = 0.8;
      else {
        const a = new Set(n.split(" ")), b = new Set(target.split(" "));
        let inter = 0; b.forEach(w => { if (a.has(w)) inter++; });
        const denom = Math.max(a.size, b.size) || 1;
        score = inter / denom * 0.75;
      }
      if (score > bestScore) {
        bestScore = score;
        best = it;
      }
      if (bestScore >= 0.999) break;
    }
    if (bestScore >= 0.999) break;
  }
  return bestScore >= 0.55 ? best : null;
}

/* === Lookup Value === */
function lookupValue(row) {
  const codeRaw = (row["Código Serviço"] || "").toString();
  const codeManual = (row["Código Manual"] || "").toString().trim();
  const codeNorm = codeManual ? normalizeCode(codeManual) : normalizeCode(codeRaw);
  const desc = (row["Descrição"] || "").toString().trim();
  const manualName = (row["Nomenclatura Manual"] || "").toString().trim();
  const userEditedName = (manualName !== desc) && (manualName !== "");
  // Código manual (prioridade)
  if (codeManual) {
    let item = CAT_GEAP.find(x => x.codeNorm === codeNorm) || CAT_CNEN.find(x => x.codeNorm === codeNorm);
    if (item && item.value != null) {
      const isGeap = CAT_GEAP.some(x => x.codeNorm === item.codeNorm);
      return {value:item.value, fonte:isGeap ? "GEAP" : "CNEN", name:item.name, via:"codeManual"};
    }
  }
  // Nome manual alterado
  if (userEditedName) {
    const target = norm(manualName);
    let g = CAT_GEAP.find(x => x.nname === target);
    if (g && g.value != null) return {value:g.value, fonte:"GEAP", name:g.name, via:"manualNameExact"};
    let c = CAT_CNEN.find(x => x.nname === target);
    if (c && c.value != null) return {value:c.value, fonte:"CNEN", name:c.name, via:"manualNameExact"};
    g = bestMatchByName(manualName, [CAT_GEAP]);
    if (g && g.value != null) return {value:g.value, fonte:"GEAP", name:g.name, via:"manualNameFuzzy"};
    c = bestMatchByName(manualName, [CAT_CNEN]);
    if (c && c.value != null) return {value:c.value, fonte:"CNEN", name:c.name, via:"manualNameFuzzy"};
    return null;
  }
  // Código original (sem manual)
  if (codeNorm && !codeManual) {
    let item = CAT_GEAP.find(x => x.codeNorm === codeNorm) || CAT_CNEN.find(x => x.codeNorm === codeNorm);
    if (item && item.value != null) {
      const isGeap = CAT_GEAP.some(x => x.codeNorm === item.codeNorm);
      return {value:item.value, fonte:isGeap ? "GEAP" : "CNEN", name:item.name, via:"codeService"};
    }
  }
  // Nome genérico
  const nameToSearch = manualName || desc;
  if (nameToSearch) {
    const target = norm(nameToSearch);
    let g = CAT_GEAP.find(x => x.nname === target);
    if (g && (g.value != null)) return {value:g.value, fonte:"GEAP", name:g.name, via:"nameExact"};
    let c = CAT_CNEN.find(x => x.nname === target);
    if (c && (c.value != null)) return {value:c.value, fonte:"CNEN", name:c.name, via:"nameExact"};
    g = bestMatchByName(nameToSearch, [CAT_GEAP]);
    if (g && (g.value != null)) return {value:g.value, fonte:"GEAP", name:g.name, via:"nameFuzzy"};
    c = bestMatchByName(nameToSearch, [CAT_CNEN]);
    if (c && (c.value != null)) return {value:c.value, fonte:"CNEN", name:c.name, via:"nameFuzzy"};
  }
  return null;
}

/* === Filtros e renderização da tabela === */
function renderFiltersUI() {
  const cols = headers();
  document.querySelectorAll(".f-col").forEach(sel => {
    const keep = sel.value;
    sel.innerHTML = "<option value=''>[coluna]</option>" + cols.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    if (keep && cols.includes(keep)) sel.value = keep;
  });
  const cmp = $("#cmpCol");
  const cur = cmp.value;
  cmp.innerHTML = "<option value=''>[coluna para comparar]</option>" + cols.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
  cmp.value = cur && cols.includes(cur) ? cur : (compare.col || "");
}

function applyAllFilters(rows) {
  const active = filters.filter(f => f.col && f.val != "");
  if (!active.length) return rows;
  return rows.filter(r => active.every(f => {
    const v = (r[f.col] ?? "").toString();
    const nv = norm(v), q = norm(f.val);
    if (f.op === "equals") return nv === q;
    if (f.op === "starts") return nv.startsWith(q);
    return nv.includes(q);
  }));
}

function computeMatches(rows) {
  if (!compare.col || !compare.terms.length) return new Set();
  const terms = compare.terms.map(norm);
  const set = new Set();
  rows.forEach((r, idx) => {
    const nv = norm(r[compare.col] ?? "");
    if (terms.some(t => nv.includes(t))) set.add(idx);
  });
  return set;
}

function renderTable() {
  const wrap = $("#tblWrap");
  const keepScroll = wrap ? wrap.scrollTop : 0;
  const cols = headers();
  const thead = $("#tbl thead");
  const tbody = $("#tbl tbody");
  if (thead) thead.innerHTML = `<tr><th>🗑️</th>${cols.map(c => `<th>${esc(c)}</th>`).join("")}</tr>`;
  const filtered = applyAllFilters(dataRows);
  const matchSet = computeMatches(filtered);
  if (tbody) tbody.innerHTML = "";
  let prevGuia = null;
  filtered.forEach((r, i) => {
    const guia = r["Nº Guia Operadora"] ?? "";
    if (prevGuia !== null && guia !== prevGuia) {
      const sep = document.createElement("tr");
      sep.className = "sepRow";
      sep.innerHTML = `<td></td><td colspan="${cols.length}"></td>`;
      tbody.appendChild(sep);
    }
    prevGuia = guia;
    const tr = document.createElement("tr");
    if (matchSet.has(i)) tr.classList.add("match");
    const baseIndex = dataRows.indexOf(filtered[i]);
    if (baseIndex === selectedRowForFix) {
      tr.classList.add("selected-for-fix");
    }
    const delCell = `<td><button class="btn-del" data-del="${baseIndex}">Excluir</button></td>`;
    tr.innerHTML = delCell + cols.map(c => {
      const val = r[c] ?? "";
      let className = "";
      if (c === "Valor (R$)" && val === "") {
        className = " class='valor-vazio'";
      }
      return `<td${className} contenteditable data-i="${baseIndex}" data-c="${c}">${esc(val)}</td>`;
    }).join("");
    tbody.appendChild(tr);
  });
  // restore scroll
  requestAnimationFrame(() => {
    if (wrap) wrap.scrollTop = keepScroll;
  });
  save();
}

/* === Export functions === */
function getVisibleRows() {
  return applyAllFilters(dataRows);
}
function getAllRows() {
  return dataRows.slice();
}
function doCopyTSVVisible() {
  const cols = headers();
  const rows = getVisibleRows();
  copyToClipboard(toTSV(cols, rows));
}
function doCSVVisible() {
  const cols = headers();
  const rows = getVisibleRows();
  download("guias_visivel.csv", toCSV(cols, rows, ","), "text/csv;charset=utf-8");
}
function doTXTVisible() {
  const cols = headers();
  const rows = getVisibleRows();
  download("guias_visivel.txt", toTSV(cols, rows), "text/plain;charset=utf-8");
}
async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    alert("Copiado.");
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    alert("Copiado (fallback).");
  }
}
function doCopyAllTSV() {
  const cols = headers();
  const rows = getAllRows();
  copyToClipboard(toTSV(cols, rows));
}

/* === JSON backup functions === */
function doExportJson() {
  const state = getAppState();
  const jsonString = JSON.stringify(state, null, 2);
  download("painel_guias_backup.json", jsonString, "application/json;charset=utf-8");
}
function doImportJson(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e_reader) => {
    const text = e_reader.target.result;
    try {
      const snap = JSON.parse(text);
      loadState(snap);
      resetQuickFix();
      if ("#catGeap" in document && $("#catGeap")) $("#catGeap").value = CAT_GEAP_RAW;
      if ("#catCnen" in document && $("#catCnen")) $("#catCnen").value = CAT_CNEN_RAW;
      $("#catStats").textContent = (CAT_GEAP.length || CAT_CNEN.length) ? `GEAP: ${CAT_GEAP.length} itens • CNEN: ${CAT_CNEN.length} itens` : "Sem catálogos carregados.";
      document.querySelectorAll(".f-col").forEach((el,i) => { if (filters[i]) el.value = filters[i].col || ""; });
      document.querySelectorAll(".f-op").forEach((el,i) => { if (filters[i]) el.value = filters[i].op || "contains"; });
      document.querySelectorAll(".f-val").forEach((el,i) => { if (filters[i]) el.value = filters[i].val || ""; });
      $("#cmpCol").value = compare.col || "";
      $("#cmpBox").value = (compare.terms || []).join("\n");
      renderFiltersUI();
      updateBonecosFromStorage();
      renderCheckout();
      renderTable();
      alert("Backup importado com sucesso!");
    } catch (err) {
      alert("Erro: Arquivo JSON inválido ou corrompido.");
      console.error(err);
    }
    e.target.value = null;
  };
  reader.readAsText(file);
}

/* === Exportação para Google Sheets === */
/**
 * Exporta as linhas da tabela para um Web App do Google Apps Script.
 * O usuário deve fornecer o link da planilha, o nome da aba de destino
 * e a URL do Web App que irá processar o JSON. O Apps Script pode
 * iterar sobre as linhas recebidas e gravá‑las na planilha.
 */
async function doExportGoogle() {
  const linkInput = document.getElementById('gsheetLink');
  const tabInput = document.getElementById('gsheetTab');
  const scriptInput = document.getElementById('gsheetScriptUrl');
  if (!linkInput || !tabInput || !scriptInput) {
    alert('Campos da exportação para Google Sheets não encontrados.');
    return;
  }
  const sheetLink = (linkInput.value || '').trim();
  const tabName = (tabInput.value || '').trim();
  const scriptUrl = (scriptInput.value || '').trim();
  if (!sheetLink) {
    alert('Por favor, informe o link da planilha Google.');
    return;
  }
  if (!tabName) {
    alert('Por favor, informe o nome da aba de destino.');
    return;
  }
  if (!scriptUrl) {
    alert('Por favor, informe a URL do Web App do Apps Script que receberá os dados.');
    return;
  }
  // Prepara os dados: colunas e todas as linhas atuais (sem filtros)
  const cols = headers();
  const rows = dataRows.map(r => cols.map(c => r[c] ?? ''));
  const payload = {
    sheetLink: sheetLink,
    sheetTab: tabName,
    columns: cols,
    rows: rows
  };
  try {
    const resp = await fetch(scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (resp && resp.ok) {
      alert('Dados enviados para o Google Apps Script. Verifique a planilha.');
    } else {
      const text = await resp.text();
      alert('Falha ao exportar para Google Sheets: ' + (text || resp.status));
    }
  } catch (err) {
    alert('Erro de rede ao exportar para Google Sheets.');
    console.error(err);
  }
}

/* === Bonecos functions === */
function createBonecos() {
  const grid = $("#bonecoGrid");
  if (!grid) return;
  grid.innerHTML = "";
  for (let i = 1; i <= 500; i++) {
    const cell = document.createElement("div");
    cell.className = "boneco-cell";
    const btn = document.createElement("button");
    btn.className = "boneco";
    btn.dataset.id = i;
    btn.innerHTML = `
      <span class="boneco-head">[vazio]</span>
      <span class="boneco-body">👤</span>
    `;
    btn.addEventListener("click", handleBonecoClick);
    const plainBtn = document.createElement("button");
    plainBtn.className = "boneco-plain";
    plainBtn.dataset.id = i;
    plainBtn.textContent = "📋";
    plainBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      await addPlainDataToBoneco(i);
    });
    cell.appendChild(btn);
    cell.appendChild(plainBtn);
    grid.appendChild(cell);
  }
  updateBonecosFromStorage();
}

function updateBonecosFromStorage() {
  document.querySelectorAll("button.boneco").forEach(btn => {
    const id = btn.dataset.id;
    if (bonecoStorage[id]) {
      try {
        const parsed = parseUmaGuia(bonecoStorage[id]);
        // Se houver um label customizado para o boneco (ex.: nome do arquivo PDF),
        // usamos esse valor para exibir sobre a cabeça. Caso contrário, usamos o
        // primeiro nome do paciente.
        const customLabel = bonecoLabels[id];
        if (customLabel) {
          btn.querySelector(".boneco-head").textContent = customLabel;
        } else {
          const nomeCurto = (parsed.nome || "???").split(" ")[0];
          btn.querySelector(".boneco-head").textContent = nomeCurto;
        }
        const bodyEl = btn.querySelector(".boneco-body");
        if (btn.classList.contains("processed")) {
          bodyEl.innerHTML = `<img src="${IMG_STAGE2_URL}" alt="" class="boneco-img">`;
        } else {
          bodyEl.innerHTML = `<img src="${IMG_STAGE1_URL}" alt="" class="boneco-img">`;
        }
        btn.classList.add("filled");
        if (bonecoConfigs[id]) {
          btn.classList.add("configured");
        } else {
          btn.classList.remove("configured");
        }
      } catch (e) {
        btn.querySelector(".boneco-head").textContent = "Erro!";
        const bodyEl = btn.querySelector(".boneco-body");
        bodyEl.innerHTML = `<img src="${IMG_STAGE1_URL}" alt="" class="boneco-img">`;
        btn.classList.add("filled");
      }
    } else {
      btn.querySelector(".boneco-head").textContent = "[vazio]";
      const bodyEl = btn.querySelector(".boneco-body");
      bodyEl.textContent = "👤";
      btn.classList.remove("filled","processed","configured");
    }
  });
}

function resetSingleBoneco(id, btn) {
  delete bonecoStorage[id];
  delete bonecoConfigs[id];
  delete bonecoLabels[id];
  btn.classList.remove("filled","processed","configured");
  btn.querySelector(".boneco-head").textContent = "[vazio]";
  const bodyEl = btn.querySelector(".boneco-body");
  bodyEl.textContent = "👤";
  save();
}

async function handleBonecoClick(e) {
  const btn = e.currentTarget;
  const id = btn.dataset.id;
  if (btn.classList.contains("processed")) {
    await moveToCheckout(id, btn);
  } else if (btn.classList.contains("filled")) {
    openInjModal(id);
  } else {
    await addDataToBoneco(id, btn);
  }
}

async function addDataToBoneco(id, btn) {
  let text = "";
  try {
    text = await navigator.clipboard.readText();
    if (!text) {
      alert("Área de transferência vazia.");
      return;
    }
  } catch (err) {
    console.error("Erro ao ler clipboard: ", err);
    alert("Falha ao ler da área de transferência.\n\nO navegador pediu permissão? Você precisa 'Permitir'.");
    return;
  }
  bonecoStorage[id] = text;
  // Tenta extrair um nome de arquivo PDF do texto copiado. Caso encontre,
  // armazena em bonecoLabels para uso posterior no monitor e no mini‑game.
  try {
    const pdfMatch = text.match(/[^\s\\\/]+\.pdf/gi);
    if (pdfMatch && pdfMatch.length > 0) {
      // Usa o primeiro arquivo encontrado
      bonecoLabels[id] = pdfMatch[0];
    }
  } catch (e) {
    // ignora erros de regex silenciosamente
  }
  let nomeCurto = "???";
  try {
    const parsed = parseUmaGuia(text);
    nomeCurto = (parsed.nome || "???").split(" ")[0];
  } catch (e) {}
  btn.querySelector(".boneco-head").textContent = nomeCurto;
  const bodyEl = btn.querySelector(".boneco-body");
  bodyEl.innerHTML = `<img src="${IMG_STAGE1_URL}" alt="" class="boneco-img">`;
  btn.classList.add("filled");
  save();
}

async function addPlainDataToBoneco(id) {
  let text = "";
  try {
    text = await navigator.clipboard.readText();
    if (!text) {
      alert("Área de transferência vazia.");
      return;
    }
  } catch (err) {
    console.error(err);
    alert("Falha ao ler da área de transferência.");
    return;
  }
  // Remove quebras de linha e espaços repetidos
  const sanitized = text.replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim();
  bonecoStorage[id] = sanitized;
  // Em colagem plana, também tenta extrair um nome de arquivo PDF
  try {
    const pdfMatch = sanitized.match(/[^\s\\\/]+\.pdf/gi);
    if (pdfMatch && pdfMatch.length > 0) {
      bonecoLabels[id] = pdfMatch[0];
    }
  } catch (e) {
    // ignora
  }
  // Atualiza visual
  updateBonecosFromStorage();
  save();
}

// Modal de injeção de linhas (configurar nomes/valores antes de enviar)
function openInjModal(id) {
  currentBonecoIdForModal = id;
  const txt = bonecoStorage[id];
  if (!txt) return;
  const parsedRegs = splitRegistros(txt).map(parseUmaGuia);
  const allRows = parsedRegs.flatMap(expandLinhas);
  const modal = $("#injModal");
  const body = $("#injModalBody");
  const title = $("#injModalTitle");
  const cols = headers();
  const existingConfig = bonecoConfigs[id] || [];
  title.textContent = `Configurar Boneco #${id}`;
  body.innerHTML = "";
  if (allRows.length === 0) {
    body.innerHTML = "<p>Nenhum procedimento encontrado.</p>";
  } else {
    allRows.forEach((row, idx) => {
      const rowDiv = document.createElement("div");
      rowDiv.className = "inj-row";
      const descShort = (row["Descrição"] || "").substring(0,30) + "...";
      const guiaNum = row["Nº Guia Operadora"] || "??";
      let savedCol = "";
      let savedVal = "";
      if (existingConfig[idx]) {
        savedCol = existingConfig[idx].col || "";
        savedVal = existingConfig[idx].val || "";
      }
      const select = document.createElement("select");
      select.innerHTML = "<option value=''>[Sem injeção]</option>" + cols.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
      select.id = `injCol_${idx}`;
      select.value = savedCol;
      const input = document.createElement("input");
      input.placeholder = "Valor...";
      input.id = `injVal_${idx}`;
      input.value = savedVal;
      rowDiv.innerHTML = `
        <div class="inj-label">
          Guia: ${esc(guiaNum)}<span>${esc(descShort)}</span>
        </div>
      `;
      rowDiv.appendChild(select);
      rowDiv.appendChild(input);
      body.appendChild(rowDiv);
    });
  }
  modal.style.display = "flex";
  const btnConfirm = document.getElementById("btnConfirmInj");
  btnConfirm.onclick = () => processBonecoFromModal(id, allRows.length);
}

function closeInjModal() {
  $("#injModal").style.display = "none";
  currentBonecoIdForModal = null;
}

function saveBonecoConfigOnly() {
  const id = currentBonecoIdForModal;
  if (!id) return;
  const txt = bonecoStorage[id];
  if (!txt) return;
  const parsedRegs = splitRegistros(txt).map(parseUmaGuia);
  const allRows = parsedRegs.flatMap(expandLinhas);
  const totalLines = allRows.length;
  const newConfig = [];
  for (let idx = 0; idx < totalLines; idx++) {
    const colEl = document.getElementById(`injCol_${idx}`);
    const valEl = document.getElementById(`injVal_${idx}`);
    if (colEl && valEl) {
      newConfig.push({ col: colEl.value, val: valEl.value });
    } else {
      newConfig.push(null);
    }
  }
  bonecoConfigs[id] = newConfig;
  save();
  updateBonecosFromStorage();
  closeInjModal();
}

async function processBonecoFromModal(id, totalLines) {
  const txt = bonecoStorage[id];
  if (!txt) return;
  try {
    const parsedRegs = splitRegistros(txt).map(parseUmaGuia);
    let novas = parsedRegs.flatMap(expandLinhas);
    // Fill down colunas base
    const BASE_FILL_COLS = [
      "Nº Guia Operadora","Situação da Guia","Alterar","Lote","Documento",
      "Registro ANS","Nº Guia do Prestador","Data de Emissão da Guia","Guia SIASS",
      "Nome","Sexo","Data de Nascimento","CPF","RG"
    ];
    let last = {};
    novas.forEach(r => {
      BASE_FILL_COLS.forEach(c => {
        const v = (r[c] ?? "").toString().trim();
        if (!v && last[c]) r[c] = last[c];
        if (v) last[c] = v;
      });
    });
    // Remove linhas vazias
    novas = novas.filter(r => {
      const guia = ((r["Nº Guia Operadora"] ?? "") + "").trim();
      const cod  = ((r["Código Serviço"] ?? "") + "").trim();
      const desc = ((r["Descrição"] ?? "") + "").trim();
      const nome = ((r["Nome"] ?? "") + "").trim();
      return (guia || cod || desc || nome);
    });
    novas.forEach(n => {
      EXTRA_COLS.forEach(ec => { if (!(ec in n)) n[ec] = ""; });
    });
    // Injeções do modal
    novas.forEach((n, idx) => {
      if (idx < totalLines) {
        const colEl = document.getElementById(`injCol_${idx}`);
        const valEl = document.getElementById(`injVal_${idx}`);
        if (colEl && valEl) {
          const col = colEl.value;
          const val = valEl.value;
          if (col && val) {
            n[col] = val;
          }
        }
      }
    });
    dataRows.push(...novas);
    delete bonecoConfigs[id];
    save();
    const btn = document.querySelector(`button.boneco[data-id="${id}"]`);
    // Após inserir as linhas na tabela, movemos o boneco diretamente para a remessa ativa.
    // Isso evita a necessidade de um segundo clique para enviar a guia ao checkout.
    if (btn) {
      // Marque como processado para manter consistência visual
      btn.classList.remove("filled", "configured");
      btn.classList.add("processed");
      const bodyEl = btn.querySelector(".boneco-body");
      bodyEl.innerHTML = `<img src="${IMG_STAGE2_URL}" alt="" class="boneco-img">`;
      // O envio para o checkout/remessa não é automático; o usuário deve clicar no boneco processado para enviá‑lo
    }
    // Atualiza a tabela após processar a guia
    renderTable();
    // Adiciona um lutador ao mini‑game (PDF FIGHTER), se estiver carregado.
    try {
      if (typeof window.fightSpawnFighter === "function") {
        let label = bonecoLabels[id];
        if (!label) {
          const rec = parsedRegs && parsedRegs.length ? parsedRegs[0] : null;
          label = rec && (rec.nome || rec.guia) ? (rec.nome || rec.guia) : "Guia";
        }
        window.fightSpawnFighter(label);
      }
    } catch (err) {
      console.error(err);
    }
    // Fecha o modal de injeção
    closeInjModal();
  } catch (e) {
    console.error(e);
    alert("Erro ao processar.");
  }
}

function limparBonecos() {
  if (!confirm("Limpar todos os bonecos carregados? Isso não afeta a tabela.")) return;
  bonecoStorage = {};
  bonecoConfigs = {};
  bonecoLabels = {};
  document.querySelectorAll("button.boneco").forEach(btn => {
    btn.classList.remove("filled","processed","configured");
    btn.querySelector(".boneco-head").textContent = "[vazio]";
    btn.querySelector(".boneco-body").textContent = "👤";
  });
  save();
}

/* === Checkout / Remessa functions === */
async function moveToCheckout(id, btn) {
  const rawText = bonecoStorage[id];
  if (!rawText) return;
  if (!activeRemessaId) {
    alert("Nenhuma remessa ativa. Por favor, crie ou selecione uma remessa primeiro.");
    return;
  }
  const activeRemessa = remessaItems.find(rem => rem.id === activeRemessaId);
  if (!activeRemessa) {
    alert("Erro: Remessa ativa não encontrada. Por favor, selecione novamente.");
    activeRemessaId = null;
    renderCheckout();
    return;
  }
  const parsed = parseUmaGuia(rawText);
  const guiaNum = parsed.guia;
  if (!guiaNum || guiaNum === "X") {
    alert("Erro: Não foi possível identificar o Nº da Guia para este boneco.");
    return;
  }
  if (activeRemessa.items.some(it => it.guia === guiaNum)) {
    alert("Esta guia já está no painel de checkout.");
    resetSingleBoneco(id, btn);
    return;
  }
  const nome = parsed.nome;
  const matchingRows = dataRows.filter(r => r["Nº Guia Operadora"] === guiaNum);
  let itemTotal = 0;
  const examsCopy = matchingRows.map(r => {
    itemTotal += moneyParse(r["Valor (R$)"]) || 0;
    // Usa o nome manual se existir
    const manualName = (r["Nomenclatura Manual"] || "").trim();
    const desc = manualName ? manualName : (r["Descrição"] || "Sem descrição");
    return {
      desc,
      val: r["Valor (R$)"] || "R$ 0,00",
      manualName: manualName,
      date: r["Data Atendimento"] || ""
    };
  });
  if (examsCopy.length === 0 && parsed.procs) {
    parsed.procs.forEach(p => {
      examsCopy.push({ desc: p.desc, val: "", manualName: "", date: p.data || "" });
    });
  }
  activeRemessa.items.push({
    guia: guiaNum,
    nome: nome,
    remessa: parsed.remessa || "",
    paid: false,
    total: itemTotal,
    exams: examsCopy
  });
  renderCheckout();
  save();
  resetSingleBoneco(id, btn);
}

function renderCheckout() {
  const grid = $("#remessaContainer");
  if (!grid) return;
  grid.innerHTML = "";
  let grandTotal = 0;
  if (remessaItems.length === 0) {
    grid.innerHTML = `<div class="note" style="text-align:center; padding: 10px;">Clique em \"Nova Remessa\" para começar.</div>`;
    $("#checkoutGrandTotal").textContent = "Total: R$ 0,00";
    return;
  }
  // Filtra remessas conforme o termo de busca (nome, guia ou data)
  const searchInput = document.getElementById("remessaSearch");
  let filter = "";
  if (searchInput) {
    filter = searchInput.value.trim().toLowerCase();
  }
  const filteredRemessas = remessaItems.filter(remessa => {
    if (!filter) return true;
    const f = filter;
    return remessa.items.some(item => {
      const n = (item.nome || "").toLowerCase();
      const g = (item.guia || "").toLowerCase();
      let hasEx = false;
      if (Array.isArray(item.exams)) {
        hasEx = item.exams.some(ex => {
          return ((ex.desc || "").toLowerCase().includes(f) ||
                  (ex.manualName || "").toLowerCase().includes(f) ||
                  (ex.date || "").toLowerCase().includes(f));
        });
      }
      const rVal = (item.remessa || "").toLowerCase();
      return n.includes(f) || g.includes(f) || hasEx || rVal.includes(f);
    });
  });
  filteredRemessas.forEach((remessa) => {
    const remessaCard = document.createElement("div");
    remessaCard.className = "remessa-card";
    remessaCard.dataset.id = remessa.id;
    if (remessa.id === activeRemessaId) {
      remessaCard.classList.add("active");
    }
    let itemsHTML = '';
    let remessaTotal = 0;
    if (remessa.items.length === 0) {
      itemsHTML = `<div class="note" style="padding: 0 10px 10px;">Remessa vazia. Clique em (👋) para adicionar.</div>`;
    } else {
      itemsHTML = remessa.items.map(item => {
        const itemTotal = item.total || 0;
        if (!item.paid) remessaTotal += itemTotal;
        const paidClass = item.paid ? 'paid' : '';
        const paidText = item.paid ? 'Pago' : 'Pagar';
        const imgSrc  = item.paid ? IMG_REMESSA_PAID_URL : IMG_REMESSA_UNPAID_URL;
        let detailsHtml = "";
        let examsList = item.exams || [];
        if (examsList.length === 0) {
          const rowsForGuia = dataRows.filter(r => r["Nº Guia Operadora"] === item.guia);
          examsList = rowsForGuia.map(r => {
            const manualName = (r["Nomenclatura Manual"] || "").trim();
            const desc = manualName ? manualName : (r["Descrição"] || "");
            return {
              desc,
              val: r["Valor (R$)"] || "",
              manualName: manualName,
              date: r["Data Atendimento"] || ""
            };
          });
        }
        let firstDate = "";
        if (examsList.length > 0) {
          firstDate = examsList[0].date || "";
          const rowsHtml = examsList.map(ex => {
            const name = ex.manualName && ex.manualName.trim() ? ex.manualName : ex.desc;
            return `<div class="detail-row"><span>${esc(name)}</span><span>${esc(ex.val)}</span><span>${esc(ex.date)}</span></div>`;
          }).join("");
          detailsHtml = `<div class="exam-details" style="display:none;">${rowsHtml}</div>`;
        } else {
          detailsHtml = `<div class="exam-details" style="display:none; color:red;">Detalhes não encontrados (Tabela limpa).</div>`;
        }
        return `<div class="checkout-item ${paidClass}" data-guia="${esc(item.guia)}">
          <div class="checkout-main" data-action="toggle-details">
            <span class="checkout-emoji"><img src="${imgSrc}" alt=""></span>
            <div class="checkout-info">
              <strong>${esc(item.nome)}</strong><br>
              <small>Guia: ${esc(item.guia)}</small><br>
              <small>Remessa: ${esc(item.remessa || "")}</small><br>
              <small>Data: ${esc(firstDate)}</small>
            </div>
            <strong class="checkout-total">${moneyFmt(itemTotal)}</strong>
            <button class="small ${item.paid ? '' : 'b-ok'}" data-action="pay">${paidText}</button>
            <button class="small btn-del-checkout" data-action="delete">🗑️</button>
          </div>
          ${detailsHtml}
        </div>`;
      }).join("");
    }
    grandTotal += remessaTotal;
    remessaCard.innerHTML = `
      <div class="remessa-header" data-action="activate-remessa">
        <h3 contenteditable="true" data-action="edit-remessa-name">${esc(remessa.name)}</h3>
        <span class="remessa-total">${moneyFmt(remessaTotal)}</span>
      </div>
      <div class="remessa-body">${itemsHTML}</div>`;
    grid.appendChild(remessaCard);
  });
  $("#checkoutGrandTotal").textContent = `Total: ${moneyFmt(grandTotal)}`;
}

function addRemessa() {
  const newId = "rem-" + Date.now();
  const newName = "Remessa " + (remessaItems.length + 1) + " (Clique p/ editar)";
  remessaItems.push({ id:newId, name:newName, items:[] });
  activeRemessaId = newId;
  renderCheckout();
  save();
}

function handleCheckoutClick(e) {
  const target = e.target;
  const itemEl = target.closest('.checkout-item');
  const remessaEl = target.closest('.remessa-card');
  if (!remessaEl) return;
  const remessaId = remessaEl.dataset.id;
  const remessa = remessaItems.find(rem => rem.id === remessaId);
  if (!remessa) return;
  const action = target.dataset.action;
  if (itemEl) {
    if (action === "pay" || action === "delete") {
      const guia = itemEl.dataset.guia;
      const itemIndex = remessa.items.findIndex(it => it.guia === guia);
      if (itemIndex < 0) return;
      if (action === "pay") {
        remessa.items[itemIndex].paid = !remessa.items[itemIndex].paid;
      } else if (action === "delete") {
        if (confirm(`Remover \"${remessa.items[itemIndex].nome}\" desta remessa?`)) {
          remessa.items.splice(itemIndex,1);
        }
      }
      renderCheckout();
      save();
      return;
    }
    if (!target.closest('button')) {
      const detailsDiv = itemEl.querySelector('.exam-details');
      if (detailsDiv) {
        detailsDiv.style.display = (detailsDiv.style.display === 'none' || detailsDiv.style.display === '') ? 'block' : 'none';
      }
      return;
    }
  }
  if (action === "activate-remessa") {
    activeRemessaId = remessaId;
    renderCheckout();
    save();
    return;
  }
  if (action === "edit-remessa-name") {
    target.addEventListener("blur", () => {
      remessa.name = target.textContent || "Remessa sem nome";
      save();
    }, { once:true });
    return;
  }
}

function clearCheckout() {
  if (!remessaItems.length) return;
  if (!confirm("Limpar TODAS as remessas e todos os itens de pagamento?")) return;
  remessaItems = [];
  activeRemessaId = null;
  renderCheckout();
  save();
}

/* === QuickFix helpers === */
function resetQuickFix() {
  $("#quickFixLabel").textContent = "Clique em uma célula verde (valor vazio) para carregar.";
  $("#quickFixInput").value = "";
  $("#quickFixInput").disabled = true;
  $("#quickFixApply").disabled = true;
  $("#quickFixApplyAll").disabled = true;
  document.querySelectorAll("tr.selected-for-fix").forEach(r => r.classList.remove("selected-for-fix"));
  selectedRowForFix = -1;
}

/* === Monitor functions === */
function generateMonitor() {
  monitorCards = [];
  const groups = {};
  dataRows.forEach(r => {
    const guia = (r["Nº Guia Operadora"] || "").toString().trim();
    if (!guia) return;
    if (!groups[guia]) {
    groups[guia] = {
      guia,
      nome: r["Nome"] || "",
      emissao: r["Data de Emissão da Guia"] || "",
      // captura número de remessa (campo "Alterar" ou "Remessa"), se houver
      remessa: r["Alterar"] || r["Remessa"] || "",
      exams: []
    };
    }
    // Use the nomenclatura manual if disponível, caso contrário caia na descrição original
    groups[guia].exams.push({
        desc: r["Nomenclatura Manual"] || r["Descrição"] || "",
        val: r["Valor (R$)"] || ""
    });
  });
  Object.values(groups).forEach(g => {
    let total = 0;
    g.exams.forEach(ex => {
      total += moneyParse(ex.val) || 0;
    });
    g.total = total;
    g.paid = false;
    g.selected = false;
    monitorCards.push(g);
  });
  renderMonitor();
}

function renderMonitor() {
  const container = document.getElementById("monitorCards");
  if (!container) return;
  const filterValue = (document.getElementById("monitorSearch").value || "").toString().toLowerCase();
  container.innerHTML = "";
  monitorCards.forEach((card, index) => {
    if (filterValue) {
      const f = filterValue;
      const searchFields = [card.nome, card.guia, card.emissao, card.remessa].map(v => (v || "").toLowerCase());
      // se nenhum campo contém o filtro, pule este card
      if (!searchFields.some(v => v.includes(f))) {
        return;
      }
    }
    const cardEl = document.createElement("div");
    let cls = "monitor-card";
    if (card.selected) cls += " selected";
    if (card.paid) cls += " paid";
    cardEl.className = cls;
    cardEl.dataset.index = index.toString();
    const avatar = `https://api.dicebear.com/6.x/bottts/svg?seed=${encodeURIComponent(card.nome || card.guia)}`;
    const actions = `
      <button class="small" data-action="toggle-select">${card.selected ? "✓" : "☐"}</button>
      <button class="small" data-action="toggle-paid">${card.paid ? "Pago" : "Pagar"}</button>
      <button class="small btn-del-monitor" data-action="delete">🗑️</button>
    `;
    const summary = `${card.exams.length} exame${card.exams.length===1 ? "" : "s"}`;
    // Monta bloco de informações, incluindo remessa quando existir
    const infoLines = [];
    infoLines.push(`<strong>${esc(card.nome)}</strong>`);
    infoLines.push(`<small>Guia: ${esc(card.guia)}</small>`);
    infoLines.push(`<small>Emissão: ${esc(card.emissao)}</small>`);
    if (card.remessa) {
      infoLines.push(`<small>Remessa: ${esc(card.remessa)}</small>`);
    }
    const infoHtml = infoLines.join("<br>");
    cardEl.innerHTML = `
      <div class="monitor-header">
        <img src="${avatar}" alt="">
        <div class="monitor-info">
          ${infoHtml}
        </div>
        <div class="monitor-total">${moneyFmt(card.total)}</div>
        <div class="monitor-actions">${actions}</div>
      </div>
      <div class="monitor-summary">${esc(summary)}</div>
      <div class="monitor-exams">${card.exams.map(ex => `<div><span>${esc(ex.desc)}</span> <span>${esc(ex.val)}</span></div>`).join("")}</div>
    `;
    container.appendChild(cardEl);
  });
  updateMonitorTotal();
}

function updateMonitorTotal() {
  const sum = monitorCards.reduce((acc, card) => card.selected ? acc + card.total : acc, 0);
  $("#monitorTotal").textContent = moneyFmt(sum);
}

// Eventos do monitor
function bindMonitorEvents() {
  // Painel de monitor removido: nenhuma ação necessária
}

/* === Eventos gerais === */
function bindEvents() {
  $("#limparBonecos").addEventListener("click", limparBonecos);
  $("#limparTabela").addEventListener("click", () => {
    if (!dataRows.length) return;
    if (!confirm("Limpar toda a tabela? (Os bonecos e o checkout não serão limpos)")) return;
    dataRows = [];
    renderTable();
  });
  $("#remessaContainer").addEventListener("click", handleCheckoutClick);
  $("#addRemessa").addEventListener("click", addRemessa);
  $("#clearCheckout").addEventListener("click", clearCheckout);
  $("#tbl").addEventListener("input", (e) => {
    const td = e.target.closest("td");
    if (!td || !td.dataset) return;
    const i = +td.dataset.i, c = td.dataset.c;
    if (Number.isInteger(i) && headers().includes(c)) {
      dataRows[i][c] = td.innerText;
      save();
      if (c === "Valor (R$)" && td.innerText.trim() !== "") {
        td.classList.remove("valor-vazio");
      }
    }
  });
  $("#tbl").addEventListener("click", (e) => {
    const btn = e.target.closest("button.btn-del");
    if (btn) {
      const idx = +btn.dataset.del;
      if (!Number.isInteger(idx) || idx < 0 || idx >= dataRows.length) return;
      if (!confirm("Excluir esta linha?")) return;
      dataRows.splice(idx,1);
      renderTable();
      return;
    }
    const td = e.target.closest("td");
    if (!td) return;
    if (td.classList.contains("valor-vazio")) {
      const baseIndex = +td.dataset.i;
      if (!Number.isInteger(baseIndex) || baseIndex >= dataRows.length) return;
      selectedRowForFix = baseIndex;
      const descText = dataRows[selectedRowForFix]["Descrição"] || "";
      const guiaNum = dataRows[selectedRowForFix]["Nº Guia Operadora"] || "??";
      $("#quickFixLabel").textContent = `Corrigindo Linha (Guia: ${guiaNum})`;
      $("#quickFixInput").value = descText;
      $("#quickFixInput").disabled = false;
      $("#quickFixApply").disabled = false;
      $("#quickFixApplyAll").disabled = false;
      document.querySelectorAll("tr.selected-for-fix").forEach(r => r.classList.remove("selected-for-fix"));
      td.closest("tr").classList.add("selected-for-fix");
    }
  });
  $("#quickFixApply").addEventListener("click", () => {
    if (selectedRowForFix < 0 || selectedRowForFix >= dataRows.length) {
      alert("Nenhuma linha selecionada.");
      return;
    }
    const newText = $("#quickFixInput").value.trim();
    if (!newText) {
      alert("O campo de correção não pode estar vazio.");
      return;
    }
    dataRows[selectedRowForFix]["Nomenclatura Manual"] = newText;
    resetQuickFix();
    renderTable();
    alert("Correção aplicada. Tente 'Preencher valores' novamente para buscar o preço com o novo nome.");
  });
  $("#quickFixApplyAll").addEventListener("click", () => {
    const newText = $("#quickFixInput").value.trim();
    if (!newText) {
      alert("O campo de correção não pode estar vazio.");
      return;
    }
    const allVisibleRows = applyAllFilters(dataRows);
    const rowsToFix = allVisibleRows.filter(row => (row["Valor (R$)"] ?? "") === "");
    if (rowsToFix.length === 0) {
      alert("Nenhuma linha com valor vazio foi encontrada (nas linhas visíveis) para aplicar a correção.");
      return;
    }
    if (!confirm(`Aplicar \"${newText}\" na \"Nomenclatura Manual\" de TODAS as ${rowsToFix.length} linhas visíveis que estão com o valor vazio?`)) {
      return;
    }
    rowsToFix.forEach(row => {
      row["Nomenclatura Manual"] = newText;
    });
    resetQuickFix();
    renderTable();
    alert(`Correção aplicada a ${rowsToFix.length} linhas. Tente 'Preencher valores' novamente.`);
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#tbl") && !e.target.closest("#quickFixBox") && !e.target.closest("#remessaContainer")) {
      resetQuickFix();
    }
  });
  $("#applyFilters").addEventListener("click", () => {
    const rows = Array.from(document.querySelectorAll(".kv"));
    filters = rows.map(row => {
      const col = row.querySelector(".f-col").value;
      const op  = row.querySelector(".f-op").value;
      const val = row.querySelector(".f-val").value.trim();
      return {col: headers().includes(col) ? col : "", op, val};
    });
    save();
    renderTable();
  });
  $("#clearFilters").addEventListener("click", () => {
    filters = [ {col:"",op:"contains",val:""}, {col:"",op:"contains",val:""}, {col:"",op:"contains",val:""} ];
    document.querySelectorAll(".f-col").forEach(el => el.value = "");
    document.querySelectorAll(".f-op").forEach(el => el.value = "contains");
    document.querySelectorAll(".f-val").forEach(el => el.value = "");
    save();
    renderTable();
  });
  $("#applyCompare").addEventListener("click", () => {
    compare.col = $("#cmpCol").value;
    compare.terms = $("#cmpBox").value.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean);
    save();
    renderTable();
  });
  $("#clearCompare").addEventListener("click", () => {
    compare = {col:"", terms:[]};
    $("#cmpCol").value = "";
    $("#cmpBox").value = "";
    save();
    renderTable();
  });
  $("#loadCats").addEventListener("click", () => {
    CAT_GEAP_RAW = $("#catGeap").value || "";
    CAT_CNEN_RAW = $("#catCnen").value || "";
    CAT_GEAP = parseCatalog(CAT_GEAP_RAW);
    CAT_CNEN = parseCatalog(CAT_CNEN_RAW);
    $("#catStats").textContent = `GEAP: ${CAT_GEAP.length} itens • CNEN: ${CAT_CNEN.length} itens`;
    save();
  });
  $("#clearCats").addEventListener("click", () => {
    CAT_GEAP = [];
    CAT_CNEN = [];
    CAT_GEAP_RAW = "";
    CAT_CNEN_RAW = "";
    $("#catGeap").value = "";
    $("#catCnen").value = "";
    $("#catStats").textContent = "Sem catálogos carregados.";
    save();
  });
  $("#fillPrices").addEventListener("click", () => {
    if (!CAT_GEAP.length && !CAT_CNEN.length) {
      alert("Carregue os catálogos GEAP/CNEN primeiro.");
      return;
    }
    const today = new Date().toLocaleDateString("pt-BR");
    dataRows.forEach(r => {
      const currentVal = r["Valor (R$)"];
      if (currentVal && currentVal !== "" && currentVal !== "R$ 0,00") return;
      const found = lookupValue(r);
      if (found) {
        r["Valor (R$)"] = moneyFmt(found.value);
        r["Fonte Valor"] = found.fonte;
        r["Nomenclatura Correta"] = found.name;
        if (!r["Data Verificação"]) r["Data Verificação"] = today;
      }
    });
    renderTable();
  });
  $("#suggestNomen").addEventListener("click", () => {
    if (!CAT_GEAP.length && !CAT_CNEN.length) {
      alert("Carregue os catálogos GEAP/CNEN primeiro.");
      return;
    }
    const rows = applyAllFilters(dataRows);
    rows.forEach(r => {
      const code = (r["Código Serviço"] || "").toString().trim();
      const codeNorm = normalizeCode(code);
      let item = (codeNorm && (CAT_GEAP.find(x => x.codeNorm === codeNorm) || CAT_CNEN.find(x => x.codeNorm === codeNorm))) || bestMatchByName(r["Nomenclatura Manual"] || r["Descrição"] || "", [CAT_GEAP, CAT_CNEN]);
      if (item) {
        r["Nomenclatura Manual"] = item.name;
        r["Código Manual"] = item.code || "";
      }
    });
    renderTable();
  });
  const addColBtn = document.getElementById("addCol");
  if (addColBtn) addColBtn.addEventListener("click", () => {
    const name = prompt("Nome da nova coluna:");
    if (!name) return;
    const cols = headers();
    if (cols.includes(name)) return alert("Já existe uma coluna com esse nome.");
    EXTRA_COLS.push(name);
    dataRows.forEach(r => r[name] = "");
    renderFiltersUI();
    renderTable();
  });
  $("#btnCopy").addEventListener("click", () => { doCopyTSVVisible(); });
  $("#btnCsv").addEventListener("click", () => { doCSVVisible(); });
  $("#btnTxt").addEventListener("click", () => { doTXTVisible(); });
  $("#btnCopyAll").addEventListener("click", () => { doCopyAllTSV(); });
  $("#btnJsonExport").addEventListener("click", doExportJson);
  $("#btnJsonImport").addEventListener("click", () => { $("#jsonFileInput").click(); });
  $("#jsonFileInput").addEventListener("change", doImportJson);

  // Mini‑game Super KO: botão para zerar contagem de KOs
  const resetSuperKoBtn = document.getElementById('btnResetSuperKo');
  if (resetSuperKoBtn) {
    resetSuperKoBtn.addEventListener('click', () => { resetTysonScore(); });
  }

  // Mini‑game Tyson: exportar para Google Sheets já é vinculado em outro lugar

  // Exportar para Google Sheets via Apps Script
  const exportBtn = document.getElementById('btnExportGSheet');
  if (exportBtn) {
    exportBtn.addEventListener('click', () => { doExportGoogle(); });
  }
  // Bind monitor events
  bindMonitorEvents();
  // Adiciona busca para remessas: filtra conforme digita
  const remSearch = document.getElementById("remessaSearch");
  if (remSearch) {
    remSearch.addEventListener("input", () => {
      renderCheckout();
    });
  }
}

/* === Ponte para o mini‑game Super KO (iframe) === */
function __fightTargetOrigin() {
  // Em ambientes file:// o origin pode ser "null". Retorna "*" para garantir que
  // a mensagem seja entregue independentemente da origem.
  try {
    return (window.location && window.location.origin && window.location.origin !== "null")
      ? window.location.origin
      : "*";
  } catch (e) {
    return "*";
  }
}

function __postToFight(payload) {
  const iframe = document.getElementById('fightIframe');
  if (!iframe || !iframe.contentWindow) return false;
  try {
    iframe.contentWindow.postMessage(payload, __fightTargetOrigin());
    return true;
  } catch (e) {
    return false;
  }
}

function setupFightBridge() {
  // Mapeia as chamadas de spawn/reset para o mini‑game dentro do iframe.
  window.fightSpawnFighter = (label) => {
    __postToFight({ type: 'spawn', label: String(label || 'Guia') });
  };
  window.fightReset = () => {
    __postToFight({ type: 'reset' });
  };
  // Ouve mensagens vindas do jogo para atualizar o contador de KOs exibido
  // na interface principal. As mensagens têm os tipos 'superko_ko' e
  // 'superko_reset'.
  window.addEventListener('message', (event) => {
    const d = event && event.data ? event.data : null;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'superko_ko') {
      const el = document.getElementById('superKoCount');
      if (el) el.textContent = String(d.count ?? '0');
    } else if (d.type === 'superko_reset') {
      const el = document.getElementById('superKoCount');
      if (el) el.textContent = '0';
    }
  });
}

/* === Inicialização === */
async function init() {
  // Aguarda o carregamento do estado antes de iniciar a interface
  await load();
  setupFightBridge();
  createBonecos();
  bindEvents();
  renderFiltersUI();
  renderCheckout();
  // O mini‑game Super KO roda em um iframe e não necessita animação aqui.
  // Preenche campos iniciais de catálogo
  if ($("#catGeap")) $("#catGeap").value = CAT_GEAP_RAW || serializeCatalogText(CAT_GEAP);
  if ($("#catCnen")) $("#catCnen").value = CAT_CNEN_RAW || serializeCatalogText(CAT_CNEN);
  $("#catStats").textContent = (CAT_GEAP.length || CAT_CNEN.length) ? `GEAP: ${CAT_GEAP.length} itens • CNEN: ${CAT_CNEN.length} itens` : "Sem catálogos carregados.";
  document.querySelectorAll(".f-col").forEach((el,i) => { if (filters[i]) el.value = filters[i].col || ""; });
  document.querySelectorAll(".f-op").forEach((el,i) => { if (filters[i]) el.value = filters[i].op || "contains"; });
  document.querySelectorAll(".f-val").forEach((el,i) => { if (filters[i]) el.value = filters[i].val || ""; });
  $("#cmpCol").value = compare.col || "";
  $("#cmpBox").value = (compare.terms || []).join("\n");
  renderTable();
}

// Executa init assim que a página é carregada
window.addEventListener('DOMContentLoaded', () => { init(); });