// Recebe o formulário de cotação do site e grava no banco (substitui o Netlify Forms).
import { query } from "../lib/db.js";

const resposta = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const limpo = (v, n = 200) => String(v ?? "").trim().slice(0, n);

export default async function handler(req) {
  if (req.method !== "POST") return resposta({ erro: "metodo" }, 405);

  let corpo = {};
  try { corpo = await req.json(); } catch { return resposta({ erro: "corpo" }, 400); }

  // Campo "armadilha" do formulário: se vier preenchido, é robô. Finge que deu certo.
  if (limpo(corpo["bot-field"])) return resposta({ ok: true });

  const dados = {
    tipo: limpo(corpo.tipo, 60),
    nome: limpo(corpo.nome, 120),
    tel: limpo(corpo.tel, 30),
    email: limpo(corpo.email, 120),
    modelo: limpo(corpo.modelo, 120),
    ano: limpo(corpo.ano, 10),
    placa: limpo(corpo.placa, 10).toUpperCase(),
    uso: limpo(corpo.uso, 60),
    cep: limpo(corpo.cep, 10),
    idade: limpo(corpo.idade, 10),
    fipe: limpo(corpo.fipe, 20),
    produto: limpo(corpo.produto, 120),
    detalhes: limpo(corpo.detalhes, 1000),
    enviado_em: limpo(corpo.enviado_em, 40),
    origem: limpo(corpo.origem, 60),
    origem_meio: limpo(corpo.origem_meio, 60),
    campanha: limpo(corpo.campanha, 120),
    conteudo: limpo(corpo.conteudo, 120),
  };

  if (!dados.nome || dados.tel.replace(/\D/g, "").length < 10) return resposta({ erro: "dados" }, 422);

  try {
    await query("insert into cotacoes (dados) values ($1)", [JSON.stringify(dados)]);
    return resposta({ ok: true });
  } catch (e) {
    return resposta({ erro: "servidor", detalhe: String(e.message || e) }, 502);
  }
}
