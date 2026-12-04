// Conexão com o Postgres do Supabase.
// Variável necessária (Vercel > Settings > Environment Variables):
//   DATABASE_URL  string de conexão do Supabase (use a do "Transaction pooler", porta 6543)
import pg from "pg";

let pool;

export function query(texto, valores) {
  if (!pool) {
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: 1, // cada função serverless usa uma conexão só
      ssl: { rejectUnauthorized: false }, // o Supabase exige SSL
    });
  }
  return pool.query(texto, valores);
}
