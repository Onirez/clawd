import { config } from '../config.js';
import { fetchWithRetry } from '../lib/http.js';

async function callEmbeddings(input: string[]): Promise<number[][]> {
  const res = await fetchWithRetry(`${config.embedBaseUrl}/embeddings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.embedApiKey}` },
    body: JSON.stringify({ model: config.embedModel, input, encoding_format: 'float' }),
  });
  if (!res.ok) throw new Error(`Embeddings HTTP ${res.status}`);
  const body = await res.json() as { data?: { index: number; embedding: number[] }[] };
  if (!Array.isArray(body.data) || body.data.length !== input.length) throw new Error('Lot de vecteurs incomplet.');
  return body.data.sort((a,b) => a.index-b.index).map((entry,i) => {
    if (entry.index !== i || !Array.isArray(entry.embedding) || entry.embedding.length !== config.embedDim ||
        !entry.embedding.every(Number.isFinite)) throw new Error('Vecteur ou index incompatible avec bge-m3.');
    return entry.embedding;
  });
}

export async function embed(text: string): Promise<number[]> {
  const [vec] = await callEmbeddings([text]);
  return vec!;
}

export async function embedBatch(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 16) out.push(...await callEmbeddings(texts.slice(i, i + 16)));
  return out;
}
