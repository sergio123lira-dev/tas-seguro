// Área do corretor da Tás Seguro: login, lista de cotações, funil e clientes.
// Variáveis de ambiente necessárias (Vercel > Settings > Environment Variables):
//   ADMIN_EMAIL    e-mails que entram no painel, separados por vírgula
//   ADMIN_SENHA_1  senha do 1º e-mail, ADMIN_SENHA_2 senha do 2º, e assim por diante
//                  (ou ADMIN_SENHA: uma senha só para todos)
//   DATABASE_URL   banco do Supabase
import crypto from "node:crypto";
import { query } from "../lib/db.js";

// Etapas do funil e motivos de perda.
const ETAPAS = ["novo", "qualificado", "atendimento", "cotando", "enviada", "fechado", "perdido", "posvenda"];
const MOTIVOS = ["preco", "ja_tem", "nao_respondeu", "cobertura", "outro"];
const FOLLOW = [1, 3, 7]; // dias após o envio da cotação
// Etapa nova -> status antigo (mantido para compatibilidade com a tela)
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
  crypto.createHash("sha256").update(`${usuarios().map((u) => u.email + ":" + u.senha).join("|")}|tas-admin`).digest();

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

// Linha do banco -> formato que a tela do admin já usa
const paraItem = (r) => ({
  id: r.id,
  numero: r.id,
  criado: r.criado,
  dados: { ...(r.dados || {}), ...(r.dados_corrigidos || {}) },
  etapa: r.etapa,
  status: PARA_LEGADO[r.etapa] || "novo",
  motivo: r.motivo,
  proxima: r.proxima,
  enviadoEm: r.enviado_em || "",
  fu: r.fu || [],
  historico: r.historico || [],
  nota: r.nota,
  valor: r.valor,
  arquivado: r.arquivado,
  alterado: r.alterado || "",
  atualizado: r.atualizado || "",
});

const cotacoes = async () => {
  const { rows } = await query("select * from cotacoes order by criado desc");
  return rows.map(paraItem);
};

export async function POST(req) {
  if (req.method !== "POST") return resposta({ erro: "metodo" }, 405);
  const lista = usuarios();
  if (!lista.length || lista.some((u) => !u.senha)) return resposta({ erro: "config" }, 500);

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

  try {
    if (acao === "listar") {
      return resposta({ itens: await cotacoes() });
    }

    if (acao === "salvar") {
      const id = Number(corpo.id);
      if (!Number.isInteger(id)) return resposta({ erro: "id" }, 400);
      const { rows: [antes] } = await query("select * from cotacoes where id = $1", [id]);
      if (!antes) return resposta({ erro: "nao-encontrada" }, 404);

      const atual = antes.etapa;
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
      const corrigidos = c
        ? { nome: limpo(c.nome), tel: limpo(c.tel), cidade: limpo(c.cidade), produto: limpo(c.produto), origem_meio: limpo(c.origem) }
        : antes.dados_corrigidos;
      const enviadoEm = antes.enviado_em || (etapa === "enviada" ? agora : null);

      await query(
        `update cotacoes set etapa = $2, motivo = $3, proxima = $4, enviado_em = $5, fu = $6,
           historico = $7, nota = $8, valor = $9, arquivado = $10, alterado = $11,
           atualizado = $12, dados_corrigidos = $13
         where id = $1`,
        [
          id,
          etapa,
          etapa === "perdido" ? motivo : "",
          String(corpo.proxima || "").slice(0, 200),
          enviadoEm,
          [...new Set(fu)],
          JSON.stringify(historico),
          String(corpo.nota || "").slice(0, 4000),
          String(corpo.valor || "").slice(0, 40),
          !!corpo.arquivado,
          mudou || !antes.alterado ? agora : antes.alterado,
          agora,
          corrigidos ? JSON.stringify(corrigidos) : null,
        ],
      );

      // Cotação fechada vira cliente automaticamente (sem apagar o cadastro manual)
      if (corpo.cliente && (etapa === "fechado" || etapa === "posvenda")) {
        const cl = corpo.cliente;
        const reg = {
          nome: String(cl.nome || "").trim().slice(0, 120) || "Sem nome",
          tel: String(cl.tel || "").trim().slice(0, 30),
          email: String(cl.email || "").trim().slice(0, 120),
          seguro: String(cl.seguro || "").slice(0, 60),
          veiculo: String(cl.veiculo || "").trim().slice(0, 120),
          placa: String(cl.placa || "").trim().toUpperCase().slice(0, 10),
          status: "fechado",
          valor: String(cl.valor || "").slice(0, 40),
          nota: String(cl.nota || "").slice(0, 4000),
        };
        await query(
          `insert into clientes (id, dados) values ($1, $2)
           on conflict (id) do update set dados = clientes.dados || excluded.dados, atualizado = now()`,
          [`cot-${id}`, JSON.stringify(reg)],
        );
      }
      return resposta({ ok: true });
    }

    if (acao === "clientes_listar") {
      // Cada cotação do site já é um cliente; cadastros manuais continuam na lista
      const { rows: manuaisBanco } = await query("select id, dados, criado from clientes order by criado");
      const porId = new Map(manuaisBanco.map((r) => [r.id, { ...r.dados, id: r.id, criado: r.criado }]));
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
          status: PARA_LEGADO[i.etapa] || "novo",
          valor: i.valor || "",
          nota: i.nota || "",
          origem: d.origem_meio || "",
          criado: i.criado,
        };
        // Se já houve edição manual desse cliente, ela prevalece
        return porId.has(id) ? { ...base, ...porId.get(id), id } : base;
      });
      const idsSite = new Set(doSite.map((c) => c.id));
      const soManuais = [...porId.values()].filter((c) => !idsSite.has(c.id));
      return resposta({ clientes: [...doSite, ...soManuais] });
    }

    if (acao === "cliente_salvar") {
      const c = corpo.cliente || {};
      const nome = String(c.nome || "").trim().slice(0, 120);
      if (!nome) return resposta({ erro: "nome" }, 400);
      const id = String(c.id || crypto.randomUUID()).slice(0, 80);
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
      };
      await query(
        `insert into clientes (id, dados) values ($1, $2)
         on conflict (id) do update set dados = clientes.dados || excluded.dados, atualizado = now()`,
        [id, JSON.stringify(dados)],
      );
      return resposta({ ok: true, id });
    }
  } catch (e) {
    console.error("admin", acao, e);
    return resposta({ erro: "servidor", detalhe: String(e.message || e) }, 502);
  }

  return resposta({ erro: "acao" }, 400);
}
