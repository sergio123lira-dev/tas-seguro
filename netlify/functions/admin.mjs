// Área do corretor da Tás Seguro: login, lista de cotações e CRM.
// Variáveis de ambiente necessárias (Netlify > Configuração do projeto > Variáveis ambientais):
//   ADMIN_EMAIL    e-mails que entram no painel, separados por vírgula
//   ADMIN_SENHA_1  senha do 1º e-mail, ADMIN_SENHA_2 senha do 2º, e assim por diante
//                  (ou ADMIN_SENHA: uma senha só para todos)
//   NETLIFY_TOKEN  token de acesso pessoal do Netlify (User settings > Applications)
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

// Etapas do funil (mesmas do CRM de protótipo) e motivos de perda.
const ETAPAS = ["novo", "qualificado", "atendimento", "cotando", "enviada", "fechado", "perdido", "posvenda"];
const MOTIVOS = ["preco", "ja_tem", "nao_respondeu", "cobertura", "outro"];
const FOLLOW = [1, 3, 7]; // dias após o envio da cotação
// Status antigo (cotações salvas antes do funil) -> etapa nova
const DE_LEGADO = { novo: "novo", contato: "atendimento", enviada: "enviada", fechado: "fechado", perdido: "perdido" };
// Etapa nova -> status antigo (mantido para compatibilidade)
const PARA_LEGADO = { novo: "novo", qualificado: "contato", atendimento: "contato", cotando: "contato", enviada: "enviada", fechado: "fechado", perdido: "perdido", posvenda: "fechado" };

const resposta = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const usuarios = () =>
  String(process.env.ADMIN_EMAIL || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)
    .map((email, i) => ({ email, senha: process.env[`ADMIN_SENHA_${i + 1}`] || process.env.ADMIN_SENHA || "" }));

const segredo = () =>
  crypto.createHash("sha256").update(`${usuarios().map((u) => u.email + ":" + u.senha).join("|")}|${process.env.NETLIFY_TOKEN}|tas-admin`).digest();

const assinar = (dados) => {
  const b = Buffer.from(JSON.stringify(dados)).toString("base64url");
  const s = crypto.createHmac("sha256", segredo()).update(b).digest("base64url");
  return `${b}.${s}`;
};

const conferir = (token) => {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const [b, s] = token.split(".");
  const esperado = crypto.createHmac("sha256", segredo()).update(b).digest("base64url");
  if (s.length !== esperado.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(esperado))) return null;
  try {
    const d = JSON.parse(Buffer.from(b, "base64url").toString());
    return d.exp > Date.now() ? d : null;
  } catch {
    return null;
  }
};

const igual = (a, b) => {
  const x = crypto.createHash("sha256").update(String(a)).digest();
  const y = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};

async function api(caminho, opcoes = {}) {
  const r = await fetch(`https://api.netlify.com/api/v1${caminho}`, {
    ...opcoes,
    headers: { Authorization: `Bearer ${process.env.NETLIFY_TOKEN}`, ...(opcoes.headers || {}) },
  });
  if (!r.ok) throw new Error(`netlify_${r.status}`);
  return r.status === 204 ? null : r.json();
}

export default async (req, context) => {
  if (req.method !== "POST") return resposta({ erro: "metodo" }, 405);
  const lista = usuarios();
  if (!lista.length || lista.some((u) => !u.senha) || !process.env.NETLIFY_TOKEN) return resposta({ erro: "config" }, 500);

  let corpo = {};
  try { corpo = await req.json(); } catch {}
  const acao = corpo.acao;

  if (acao === "login") {
    await new Promise((r) => setTimeout(r, 700)); // freia tentativas repetidas
    const email = String(corpo.email || "").trim().toLowerCase(), senha = String(corpo.senha || "");
    let achou = null;
    for (const u of lista) { const ok = igual(email, u.email) & igual(senha, u.senha); if (ok) achou = u; }
    if (achou) return resposta({ token: assinar({ u: achou.email, exp: Date.now() + 12 * 3600 * 1000 }) });
    return resposta({ erro: "login" }, 401);
  }

  if (!conferir(corpo.token)) return resposta({ erro: "sessao" }, 401);

  const siteId = context?.site?.id || process.env.SITE_ID;
  const store = getStore({ name: "crm", consistency: "strong" });
  const lerMeta = async () => (await store.get("meta", { type: "json" })) || {};
  const clientes = getStore({ name: "clientes", consistency: "strong" });
  const lerClientes = async () => (await clientes.get("lista", { type: "json" })) || [];

  const cotacoes = async () => {
    const subs = [];
    for (let p = 1; p <= 30; p++) {
      const lote = await api(`/sites/${siteId}/submissions?per_page=100&page=${p}`);
      subs.push(...lote);
      if (lote.length < 100) break;
    }
    const meta = await lerMeta();
    return subs
      .filter((s) => !s.form_name || s.form_name === "cotacao")
      .map((s) => {
        const { dados: corrigidos, ...resto } = meta[s.id] || {};
        return { id: s.id, numero: s.number, criado: s.created_at, ...resto, dados: { ...(s.data || {}), ...(corrigidos || {}) } };
      });
  };

  try {
    if (acao === "listar") {
      return resposta({ itens: await cotacoes() });
    }

    if (acao === "salvar") {
      const meta = await lerMeta();
      const id = String(corpo.id || "");
      if (!id) return resposta({ erro: "id" }, 400);
      const antes = meta[id] || {};
      const atual = antes.etapa || DE_LEGADO[antes.status] || "novo";
      const etapa = ETAPAS.includes(corpo.etapa) ? corpo.etapa : atual;
      const motivo = MOTIVOS.includes(corpo.motivo) ? corpo.motivo : "";
      if (etapa === "perdido" && !motivo) return resposta({ erro: "motivo" }, 400);
      const agora = new Date().toISOString();
      const mudou = etapa !== atual;
      const historico = Array.isArray(antes.historico) ? antes.historico.slice(-49) : [];
      if (mudou) historico.push({ de: atual, para: etapa, quando: agora });
      const fu = Array.isArray(corpo.fu) ? corpo.fu.map(Number).filter((d) => FOLLOW.includes(d)) : (antes.fu || []);
      // correções de nome, telefone, cidade, produto e origem (sobrepõem os dados do formulário)
      const c = corpo.dados;
      const limpo = (v) => String(v ?? "").trim().slice(0, 120);
      const dados = c ? { nome: limpo(c.nome), tel: limpo(c.tel), cidade: limpo(c.cidade), produto: limpo(c.produto), origem_meio: limpo(c.origem) } : antes.dados;
      meta[id] = {
        ...(dados ? { dados } : {}),
        etapa,
        status: PARA_LEGADO[etapa],
        motivo: etapa === "perdido" ? motivo : "",
        proxima: String(corpo.proxima || "").slice(0, 200),
        enviadoEm: antes.enviadoEm || (etapa === "enviada" ? agora : ""),
        fu: [...new Set(fu)],
        historico,
        nota: String(corpo.nota || "").slice(0, 4000),
        valor: String(corpo.valor || "").slice(0, 40),
        arquivado: !!corpo.arquivado,
        alterado: mudou || !antes.alterado ? agora : antes.alterado,
        atualizado: agora,
      };
      await store.setJSON("meta", meta);
      // Cotação fechada vira cliente automaticamente (sem apagar o cadastro manual)
      if (corpo.cliente && (etapa === "fechado" || etapa === "posvenda")) {
        const c = corpo.cliente;
        const lista = await lerClientes();
        const cid = `cot-${id}`;
        const reg = {
          id: cid,
          nome: String(c.nome || "").trim().slice(0, 120) || "Sem nome",
          tel: String(c.tel || "").trim().slice(0, 30),
          email: String(c.email || "").trim().slice(0, 120),
          seguro: String(c.seguro || "").slice(0, 60),
          veiculo: String(c.veiculo || "").trim().slice(0, 120),
          placa: String(c.placa || "").trim().toUpperCase().slice(0, 10),
          status: "fechado",
          valor: String(c.valor || "").slice(0, 40),
          nota: String(c.nota || "").slice(0, 4000),
          atualizado: agora,
        };
        const i = lista.findIndex((x) => x.id === cid);
        if (i >= 0) lista[i] = { ...lista[i], ...reg, id: cid };
        else lista.push({ ...reg, criado: agora });
        await clientes.setJSON("lista", lista);
      }
      return resposta({ ok: true });
    }

    if (acao === "clientes_listar") {
      // Cada cotação do site já é um cliente; cadastros manuais continuam na lista
      const manuais = await lerClientes();
      const porId = new Map(manuais.map((c) => [c.id, c]));
      const doSite = (await cotacoes()).map((i) => {
        const d = i.dados || {};
        const id = `cot-${i.id}`;
        const base = {
          id,
          nome: d.nome || "Sem nome",
          tel: d.tel || "",
          email: d.email || "",
          seguro: d.tipo || "",
          veiculo: [d.modelo, d.ano].filter(Boolean).join(" "),
          placa: String(d.placa || "").toUpperCase(),
          status: PARA_LEGADO[i.etapa || DE_LEGADO[i.status] || "novo"] || "novo",
          valor: i.valor || "",
          nota: i.nota || "",
          origem: d.origem_meio || "",
          criado: i.criado,
        };
        // Se já houve edição manual desse cliente, ela prevalece
        return porId.has(id) ? { ...base, ...porId.get(id), id } : base;
      });
      const idsSite = new Set(doSite.map((c) => c.id));
      const soManuais = manuais.filter((c) => !idsSite.has(c.id));
      return resposta({ clientes: [...doSite, ...soManuais] });
    }

    if (acao === "cliente_salvar") {
      const c = corpo.cliente || {};
      const nome = String(c.nome || "").trim().slice(0, 120);
      if (!nome) return resposta({ erro: "nome" }, 400);
      const lista = await lerClientes();
      const id = String(c.id || crypto.randomUUID());
      const dados = {
        nome,
        tel: String(c.tel || "").trim().slice(0, 30),
        email: String(c.email || "").trim().slice(0, 120),
        seguro: String(c.seguro || "").slice(0, 60),
        veiculo: String(c.veiculo || "").trim().slice(0, 120),
        placa: String(c.placa || "").trim().toUpperCase().slice(0, 10),
        status: String(c.status || "novo").slice(0, 20),
        valor: String(c.valor || "").slice(0, 40),
        nota: String(c.nota || "").slice(0, 4000),
        atualizado: new Date().toISOString(),
      };
      const i = lista.findIndex((x) => x.id === id);
      if (i >= 0) lista[i] = { ...lista[i], ...dados, id };
      else lista.push({ ...dados, id, criado: new Date().toISOString() });
      await clientes.setJSON("lista", lista);
      return resposta({ ok: true, id });
    }
  } catch (e) {
    return resposta({ erro: "netlify", detalhe: String(e.message || e) }, 502);
  }

  return resposta({ erro: "acao" }, 400);
};

export const config = { path: "/api/admin" };
