// Consulta de placa para o formulário de cotação da Tás Seguro.
// Recebe a placa, consulta a API do Consulta de Placa (consultadeplaca.net) e devolve
// só os dados do veículo (sem dados do proprietário).
// Variáveis de ambiente necessárias (Vercel > Settings > Environment Variables):
//   CDP_API_KEY   chave da API do consultadeplaca.net (começa com cdp_live_ ou cdp_test_)
//   DATABASE_URL  banco do Supabase (onde fica o cache)
// Para economizar, cada placa consultada fica guardada por 30 dias e não é cobrada de novo.
import crypto from "node:crypto";
import { query } from "../lib/db.js";

const API = "https://consultadeplaca.net/api/v1/lookups";
const DIAS_CACHE = 30;
const LIMITE_POR_MINUTO = 8; // por visitante (IP)

const resposta = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const origemOk = (req) => {
  const o = req.headers.get("origin") || req.headers.get("referer") || "";
  if (!o) return true; // alguns navegadores não mandam; o limite por IP segura
  try {
    const h = new URL(o).hostname;
    return h === "tasseguro.com.br" || h === "www.tasseguro.com.br" || h.endsWith(".vercel.app") ||
      h === "localhost" || h === "127.0.0.1";
  } catch {
    return false;
  }
};

const visitas = new Map(); // limite simples por IP (por instância da função)
const passouLimite = (ip) => {
  const agora = Date.now();
  const lista = (visitas.get(ip) || []).filter((t) => agora - t < 60000);
  lista.push(agora);
  visitas.set(ip, lista);
  if (visitas.size > 5000) visitas.clear();
  return lista.length > LIMITE_POR_MINUTO;
};

const resumo = (v) => {
  if (!v) return null;
  const valor = v.fipe && v.fipe.amount ? Math.round(Number(v.fipe.amount)) : null;
  const tipo = String(v.type || "").toLowerCase();
  return {
    marca: v.brand || "",
    modelo: v.model || "",
    versao: v.version || "",
    ano_fabricacao: v.manufacture_year || null,
    ano_modelo: v.model_year || null,
    cor: v.color || "",
    combustivel: v.fuel || "",
    tipo: /moto|ciclomotor|motoneta|triciclo|quadriciclo/.test(tipo) ? "moto" : tipo ? "carro" : "",
    tipo_original: v.type || "",
    fipe_codigo: (v.fipe && v.fipe.code) || "",
    fipe_valor: Number.isFinite(valor) ? valor : null,
  };
};

export default async function handler(req) {
  if (req.method !== "POST") return resposta({ erro: "metodo" }, 405);
  if (!origemOk(req)) return resposta({ erro: "origem" }, 403);

  let placa = "";
  try {
    placa = String((await req.json()).placa || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  } catch {}
  if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(placa)) return resposta({ erro: "placa-invalida" }, 422);

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "anon";
  if (passouLimite(ip)) return resposta({ erro: "muitas-consultas" }, 429);

  // já consultada nos últimos 30 dias? devolve sem cobrar de novo
  try {
    const { rows } = await query("select dados, em from placas where placa = $1", [placa]);
    if (rows[0] && Date.now() - new Date(rows[0].em).getTime() < DIAS_CACHE * 864e5) {
      return resposta({ ...rows[0].dados, cache: true });
    }
  } catch (e) {
    console.log("consulta de placa: falha ao ler o cache:", String(e.message || e));
  }

  const chave = process.env.CDP_API_KEY;
  if (!chave) { console.log("consulta de placa: variável CDP_API_KEY não encontrada"); return resposta({ erro: "sem-chave" }, 503); }

  let r;
  try {
    r = await fetch(API, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${chave}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify({ plate: placa }),
      signal: AbortSignal.timeout(12000),
    });
  } catch (e) {
    console.log("consulta de placa: não conectou na API:", e && (e.name + " " + e.message));
    return resposta({ erro: "indisponivel" }, 503);
  }

  let corpo = null;
  try { corpo = await r.json(); } catch {}
  console.log("consulta de placa: resposta", r.status, corpo && (corpo.code || corpo.result));
  if (r.status !== 201 || !corpo) {
    const codigo = (corpo && corpo.code) || `http-${r.status}`;
    console.log("consulta de placa falhou:", codigo); // aparece nos logs da função na Vercel
    return resposta({ erro: codigo }, r.status === 429 ? 429 : 503);
  }

  const dados = corpo.result === "found" ? { encontrado: true, placa, ...resumo(corpo.vehicle) } : { encontrado: false, placa };
  try {
    await query(
      "insert into placas (placa, dados, em) values ($1, $2, now()) on conflict (placa) do update set dados = excluded.dados, em = now()",
      [placa, JSON.stringify(dados)],
    );
  } catch (e) {
    console.log("consulta de placa: falha ao gravar o cache:", String(e.message || e));
  }
  return resposta(dados);
}
