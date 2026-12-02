# Contexto do projeto Tás Seguro

Resumo do que está no Projeto do claude.ai, para o Claude Code ter o contexto completo. Atualizado em 2026-12-02.

## Empresa
- Tás Seguro: corretora de seguros em geral (não só carro e moto). Regulada pela SUSEP, nº 232152952.
- Sócios administradores: o usuário (Sérgio) e Fred Souza.
- WhatsApp comercial: (81) 99791-6539.
- Cores da marca: Azul Tás #004AFD, Azul claro #00A4FE, Grafite #111D2C. Degradê do check: #00A4FE → #004AFD.

## Site e CRM (área principal de código)
- Domínio: tasseguro.com.br (Registro.br). Hospedado no Netlify (site capable-salamander-93e5e1), plano Personal.
- Repositório: sergio123lira-dev/tas-seguro (branch main). Push no main publica no Netlify.
- Estrutura: `index.html` (site + captura de origem), `formulario-netlify.html`, `admin/index.html` (CRM), `netlify/functions/admin.mjs` (backend do admin), `netlify/functions/placa.mjs`, `netlify.toml` (headers /admin e atalhos de origem).
- Formulário de cotação: Netlify Forms, nome `cotacao`. Envios aparecem no CRM.
- CRM: funil por etapas (novo, qualificado, atendimento, cotando, enviada, fechado, perdido, pós-venda). Dados de status em Netlify Blobs (store `crm`, chave `meta`). Clientes manuais em store `clientes`, chave `lista`.
- Login do /admin: variáveis de ambiente na Netlify (ADMIN_EMAIL, ADMIN_SENHA_1..n, NETLIFY_TOKEN). Não colocar senhas no repositório. Depois de mudar variável, fazer Trigger deploy.
- Origem do lead: atalhos `/bio`, `/story`, `/meta`, `/google`, `/gmn`, `/c2`, `/indicacao` (302 no netlify.toml). Captura em localStorage ('tas-origem', 30 dias), com fallback pelo referrer.
- Plano de médio prazo: migrar o site para Vercel com banco de dados real (Postgres/Neon ainda não decidido). A troca de domínio só depois de testar.
- Plano de longo prazo: integrar um sistema de multicálculo para cotação automática (cliente vê valores das seguradoras e segue para o WhatsApp). Ainda não contratado.
- Dados de teste do CRM: os envios do formulário foram apagados em 2026-12-02. Falta zerar os blobs `crm/meta` e `clientes/lista`.

## Site: o que ele deve mostrar
- Todos os seguros vendidos: auto, moto, vida, residencial, empresarial, viagem, celular, frotas, saúde/odonto, fiança de aluguel, caminhão e carga.
- Visual claro e limpo, animação minimalista.
- Formulário que puxa modelo e FIPE pela placa (conta pré-paga no consultadeplaca.net criada, integração pendente).

## Marketing
- Cadastro no Google Meu Negócio (planejado).
- Campanhas B2B e B2C com pouca verba, com foco em venda.
- Parceiro: C2 Motos (QR code).
- Feed do Instagram da Tás mais limpo.

## Mascote
- Chamado Tás. Boneco (pessoa, não animal), estilo 3D realista, parecido com a Lu da Magalu.
- Plano: chatbot humanizado no WhatsApp via LetsBot (API oficial), coletando dados e passando para um closer humano.

## Parcerias com lojistas
- Venda de seguro dentro de lojas de moto e carro.
- Apresentação para donos de loja de moto (prevista para 2026-11-05).

## Ideias em avaliação (não decididas)
- Site de consulta/laudo veicular por placa, no estilo do VR Check. Modelo: cliente paga por Pix (R$ 44–50) e o site paga a API de dados. Ainda sem API escolhida.
- Ecossistema vendável: o sistema (site + CRM + cotação + WhatsApp) poderia ser vendido para outras seguradoras.

## Pontos em aberto
- Simulador de cotação com seguradoras fictícias: risco de publicidade enganosa (SUSEP). Precisa revisar antes de publicar.
- Sem Meta Pixel nem Google Analytics instalados.
- Comportamento do botão de WhatsApp após envio do formulário.
- Confirmar que leads de Meta Ads e Instagram chegam com a origem certa (teste em andamento).

## Preferências de trabalho
- Respostas curtas e diretas, em português.
- Explicar o que foi feito e o que falta, sem jargão desnecessário.
- Confirmar o estado real (Netlify, GitHub) antes de dizer que algo foi publicado.
