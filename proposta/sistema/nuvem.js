/* Fala com o servidor. Antes de enviar, tira nomes, matrículas, CPF e contatos. */
(function () {
'use strict';
const A = Analise;
async function pedir(acao, corpo) {
  const r = await fetch('api.php?a=' + acao, corpo === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-EP': '1' }, body: JSON.stringify(corpo) });
  let j;
  try { j = await r.json(); } catch { throw Object.assign(new Error(r.status === 413 ? 'Arquivo grande demais para o servidor.' : 'O servidor não respondeu como esperado.'), { semApi: true }); }
  if (!r.ok) throw Object.assign(new Error(j.erro || 'Falha no servidor.'), { status: r.status });
  return j;
}
const hex = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const CPF = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;

async function proteger(doc, sal) {
  const codigos = new Map();
  const codigo = async v => { const k = A.norm(v); if (!codigos.has(k)) codigos.set(k, 'p-' + (await hex(sal + k)).slice(0, 14)); return codigos.get(k); };
  const tabelas = [];
  for (const t of doc.tabelas) {
    const linhas = t.linhas.map(l => [...l]), pessoa = [], oculto = [];
    t.colunas.forEach((c, i) => {
      const n = A.norm(c);
      if (t.mapa.alunos === i) return;
      if (['nome', 'matricula', 'cpf'].some(k => t.mapa[k] === i) || /\bcpf\b|^matricula|^nome( completo| do servidor| da crianca| do aluno| do responsavel)?$/.test(n)) pessoa.push(i);
      else if (/\brg\b|e-?mail|telefone|celular|endereco|\bpix\b|conta bancaria|^responsavel$/.test(n)) oculto.push(i);
    });
    for (let r = t.cabecalho + 1; r < linhas.length; r++) {
      for (const i of pessoa) if (String(linhas[r][i] ?? '') !== '') linhas[r][i] = await codigo(linhas[r][i]);
      for (const i of oculto) if (String(linhas[r][i] ?? '') !== '') linhas[r][i] = '•••';
      linhas[r] = linhas[r].map(v => typeof v === 'string' ? v.replace(CPF, '•••') : v);
    }
    tabelas.push({ nome: t.nome, linhas, tipo: t.tipo, mapa: t.mapa, cabecalho: t.cabecalho });
  }
  /* do texto corrido, só ficam as linhas fiscais */
  const texto = (doc.texto || '').split('\n').filter(l => /receita|pessoal|\brcl\b|\bdtp\b|fundeb/.test(A.norm(l))).join('\n').replace(CPF, '•••');
  return { nome: doc.nome, tabelas, texto, notas: doc.notas || [] };
}

window.Nuvem = { pedir, proteger, hex };
})();
