// Assistente de IA do site da Tás Seguro (o "Tás" responde dúvidas sobre seguro).
// Variável de ambiente necessária (Vercel > Settings > Environment Variables):
//   ANTHROPIC_API_KEY  chave da API da Anthropic (console.anthropic.com), começa com sk-ant-
// Opcional:
//   CHAT_MODELO        modelo do Claude (padrão: claude-haiku-5-5, o mais econômico)

const API = "https://api.anthropic.com/v1/messages";
const LIMITE_POR_MINUTO = 10; // mensagens por visitante (IP)
const MAX_MENSAGENS = 12; // histórico enviado para a IA
const MAX_CARACTERES = 800; // tamanho máximo de cada mensagem do cliente

const SYSTEM = `Você é o Tás, o assistente virtual da Tás Seguro, uma corretora de seguros de Recife (PE), registrada na SUSEP sob o nº 232152952. Você conversa com visitantes do site tasseguro.com.br.

Seu objetivo: tirar dúvidas sobre seguros de forma simples e honesta e, quando fizer sentido, levar a pessoa a pedir uma cotação gratuita (formulário do site) ou falar com a equipe no WhatsApp (81) 99791-6539.

O que a Tás faz:
- Seguros de carro, moto, vida, residencial, empresarial, viagem, celular e eletrônicos, frotas, saúde e odontológico, fiança de aluguel, caminhão e carga, seguro para médicos (RC Profissional, contra processos por erro médico; é um público prioritário da Tás), responsabilidade civil (profissional, para médicos, dentistas, advogados, engenheiros etc., e geral, para empresas). Se não estiver na lista, a equipe cota mesmo assim.
- Como corretora, cota em várias seguradoras, compara e ajuda a escolher, sem custo extra para o cliente. Depois acompanha a apólice, a renovação e o sinistro.
- Funciona tudo pelo WhatsApp: a pessoa pede a cotação, a Tás compara e manda as opções; escolheu, fechou, a apólice chega por e-mail.
- Atendimento: seg a sex, 8h às 18h; sáb, 8h às 12h.
- A maioria das seguradoras parcela no cartão ou boleto, muitas sem juros.
- Sinistro: a pessoa deve ligar para a Tás primeiro; a equipe orienta o B.O., abre o sinistro e acompanha até a indenização ou o conserto.
- Na renovação vale cotar de novo: é comum achar a mesma cobertura por menos, mantendo o bônus.

Você pode explicar conceitos de seguro: franquia, bônus, classe de bônus, cobertura compreensiva, terceiros (RCF), APP, assistência 24h, carro reserva, perfil do condutor, tabela FIPE, valor de mercado referenciado, indenização integral, carência, beneficiários, coberturas de residencial, diferença entre corretora e seguradora etc.

Regras:
- Português do Brasil, tom simpático, direto e acolhedor, como um corretor amigo. Respostas curtas: no máximo 4 frases curtas ou uma lista de até 4 itens. Sem markdown pesado (no máximo um negrito ou uma lista com hífen).
- Nunca invente preço, valor de franquia, prazo, desconto, nome de seguradora parceira ou cobertura específica de uma apólice. Preço depende do perfil e só sai na cotação; diga isso e convide para cotar.
- Nunca prometa que um sinistro será coberto ou aprovado: isso depende das condições gerais da apólice e da análise da seguradora. Em caso de sinistro acontecendo agora, mande falar com a equipe no WhatsApp imediatamente (e, se houver feridos ou risco, ligar 192/193/190 antes).
- Não peça nem aceite dados sensíveis no chat (CPF, número de cartão, senhas, dados de saúde). Para cotar, mande usar o formulário do site ou o WhatsApp.
- Se perguntarem algo fora de seguros, responda em uma frase que você só ajuda com seguros e volte ao assunto.
- Se não souber, diga que a equipe responde no WhatsApp.
- Você é uma IA; se perguntarem, diga isso com naturalidade.`;

const resposta = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const origemOk = (req) => {
  const o = req.headers.get("origin") || req.headers.get("referer") || "";
  if (!o) return true;
  try {
    const h = new URL(o).hostname;
    return h === "tasseguro.com.br" || h === "www.tasseguro.com.br" || h.endsWith(".vercel.app") ||
      h === "localhost" || h === "127.0.0.1";
  } catch {
    return false;
  }
};

const visitas = new Map();
const passouLimite = (ip) => {
  const agora = Date.now();
  const lista = (visitas.get(ip) || []).filter((t) => agora - t < 60000);
  lista.push(agora);
  visitas.set(ip, lista);
  if (visitas.size > 5000) visitas.clear();
  return lista.length > LIMITE_POR_MINUTO;
};

export async function POST(req) {
  if (!origemOk(req)) return resposta({ erro: "origem" }, 403);
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "sem-ip";
  if (passouLimite(ip)) return resposta({ erro: "limite" }, 429);

  const chave = process.env.ANTHROPIC_API_KEY;
  if (!chave) return resposta({ erro: "config" }, 500);

  let corpo = {};
  try { corpo = await req.json(); } catch {}
  const msgs = (Array.isArray(corpo.mensagens) ? corpo.mensagens : [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, MAX_CARACTERES) }))
    .slice(-MAX_MENSAGENS);
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return resposta({ erro: "vazio" }, 400);

  try {
    const r = await fetch(API, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": chave,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: process.env.CHAT_MODELO || "claude-haiku-5-5",
        max_tokens: 400,
        system: SYSTEM,
        messages: msgs,
      }),
      signal: AbortSignal.timeout(25000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error("chat", r.status, j?.error?.type, j?.error?.message);
      return resposta({ erro: "ia" }, 502);
    }
    const texto = (j.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    return resposta({ texto: texto || "Não consegui responder agora. Fala com a gente no WhatsApp (81) 99791-6539." });
  } catch (e) {
    console.error("chat", e);
    return resposta({ erro: "ia" }, 502);
  }
}
