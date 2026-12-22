/* Painel interativo: filtros, indicadores, gráficos clicáveis e montador para qualquer tabela. */
(function () {
'use strict';
const A = Analise;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = v => v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const nf = v => v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
const curto = v => v.toLocaleString('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
const pct = (v, t) => t ? (v / t * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—';
const mes = c => c.slice(5) + '/' + c.slice(0, 4);

const filtro = { vinculo: '', unidade: '', origem: '' };
const meu = { tab: '', dim: '', med: '', op: 'contar' };
const ROTULO = { vinculo: 'Vínculo', unidade: 'Unidade', origem: 'Arquivo' };
const passa = (r, fora) => Object.keys(filtro).every(k => k === fora || !filtro[k] || r[k] === filtro[k]);

/* barras horizontais; com "chave", clicar filtra o painel inteiro */
function barras(itens, { chave, formato = nf, total, vazio = 'Sem dados para este recorte.' } = {}) {
  if (!itens.length) return `<p class="mut">${vazio}</p>`;
  const max = Math.max(...itens.map(i => Math.abs(i.v)), 1e-9);
  return '<div class="barras">' + itens.map(i => {
    const dica = `${i.nome}: ${formato(i.v)}${total ? ' (' + pct(i.v, total) + ')' : ''}`;
    const sel = chave && filtro[chave] ? (filtro[chave] === i.nome ? ' sel' : ' apagada') : '';
    const tag = chave ? 'button' : 'div';
    return `<${tag} class="linha-b${sel}" title="${esc(dica)}"${chave ? ` data-bi="${chave}" data-v="${esc(i.nome)}" aria-pressed="${filtro[chave] === i.nome}"` : ''}>
      <span class="rot">${esc(i.nome)}</span><span class="trilho"><i style="width:${Math.abs(i.v) / max * 100}%"></i></span><span class="val">${formato(i.v)}</span></${tag}>`;
  }).join('') + '</div>';
}
function colunas(itens, formato) {
  const max = Math.max(...itens.map(i => i.v), 1e-9);
  return '<div class="colunas">' + itens.map(i => `<div title="${esc(i.nome + ': ' + formato(i.v))}"><span class="val">${curto(i.v)}</span><i style="height:${i.v / max * 130}px"></i><span class="rot">${esc(i.nome)}</span></div>`).join('') + '</div>';
}
const cartao = (titulo, corpo, largo) => `<div class="caixa${largo ? ' largo' : ''}"><h3>${titulo}</h3>${corpo}</div>`;

function medidor(c) {
  if (!c || c.faltam) return '<p class="mut">Faltam a Receita Corrente Líquida ou a despesa com pessoal. Preencha na aba Simulador.</p>';
  const pos = v => Math.min(Math.max((v - 40) / 18 * 100, 0), 100);
  const linha = (nome, v) => `<div class="med"><span>${nome}: <b>${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</b></span><div class="trilho"><i style="width:${pos(v)}%"></i>${[48.6, 51.3, 54].map(x => `<u style="left:${pos(x)}%" title="${String(x).replace('.', ',')}%"></u>`).join('')}</div></div>`;
  return linha('Hoje', c.p0) + linha('Cenário do simulador', c.pct) +
    `<p><span class="faixa" style="background:${c.banda[3]}">${c.banda[2]}</span></p><p class="mut">Marcas: 48,6% alerta, 51,3% prudencial, 54% máximo. Escala de 40% a 58%. Vale para o município inteiro, sem filtro.</p>`;
}

/* ---------- montador: qualquer tabela lida ---------- */
function montador(docs, oculta) {
  const lista = docs.flatMap((d, di) => d.tabelas.map((t, ti) => ({ k: di + '.' + ti, nome: d.nome + ' › ' + t.nome, t }))).filter(l => l.t.tipo !== 'ignorar');
  if (!lista.length) return '<p class="mut">Nenhuma tabela lida.</p>';
  const x = lista.find(l => l.k === meu.tab) || lista[0], t = x.t, oc = oculta(t);
  meu.tab = x.k;
  const numerica = t.colunas.map((c, i) => {
    if (oc[i] || /matric|cpf|codigo|^cod\b|competencia|\bdata\b|^ano$|^mes$/.test(A.norm(c))) return false;
    const am = t.dados.slice(0, 500).map(l => l[i]).filter(v => String(v ?? '') !== '');
    return am.length > 0 && am.filter(v => A.num(v) !== null).length >= am.length * .9;
  });
  const dims = t.colunas.map((c, i) => i).filter(i => !oc[i]);
  const meds = dims.filter(i => numerica[i]);
  if (!dims.includes(+meu.dim) || meu.dim === '') meu.dim = String([t.mapa.vinculo, t.mapa.unidade].find(i => dims.includes(i)) ?? dims.find(i => !numerica[i]) ?? dims[0] ?? '');
  if (!meds.includes(+meu.med) || meu.med === '') meu.med = String(meds[0] ?? '');
  if (!meds.length) meu.op = 'contar';
  const grupos = new Map();
  if (meu.dim !== '') for (const l of t.dados) {
    const k = String(l[+meu.dim] ?? '').trim() || '(vazio)';
    const g = grupos.get(k) || { nome: k, soma: 0, n: 0, linhas: 0 };
    g.linhas++;
    const v = meu.med === '' ? null : A.num(l[+meu.med]);
    if (v !== null) { g.soma += v; g.n++; }
    grupos.set(k, g);
  }
  const valor = g => meu.op === 'contar' ? g.linhas : meu.op === 'somar' ? g.soma : g.n ? g.soma / g.n : 0;
  let itens = [...grupos.values()].map(g => ({ nome: g.nome, v: valor(g), g })).sort((a, b) => b.v - a.v);
  if (itens.length > 15) {
    const resto = itens.slice(14).reduce((a, i) => ({ soma: a.soma + i.g.soma, n: a.n + i.g.n, linhas: a.linhas + i.g.linhas }), { soma: 0, n: 0, linhas: 0 });
    itens = [...itens.slice(0, 14), { nome: `Outros (${itens.length - 14})`, v: valor(resto) }];
  }
  const sel = (id, rotulo, opcoes, atual) => `<label class="c">${rotulo}<select data-meu="${id}">${opcoes.map(([v, n]) => `<option value="${esc(v)}"${String(v) === atual ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
  return `<div class="campos">${sel('tab', 'Tabela', lista.map(l => [l.k, l.nome]), meu.tab)}${sel('dim', 'Agrupar por', dims.map(i => [i, t.colunas[i]]), meu.dim)}
    ${sel('op', 'Cálculo', [['contar', 'Contar linhas'], ...(meds.length ? [['somar', 'Somar'], ['media', 'Média']] : [])], meu.op)}
    ${meu.op === 'contar' ? '' : sel('med', 'Coluna de valor', meds.map(i => [i, t.colunas[i]]), meu.med)}</div>
    ${barras(itens, { formato: v => v.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) })}`;
}

function desenhar(el, { docs, R, op, cenario, oculta, publico }) {
  /* filtro que não existe mais (arquivo removido) é descartado */
  for (const k in filtro) if (filtro[k] && !R.registros.some(r => r[k] === filtro[k])) filtro[k] = '';
  const regs = R.registros.filter(r => passa(r));
  const vinc = A.agrupar(R.registros.filter(r => passa(r, 'vinculo')), 'vinculo');
  const unid = A.agrupar(R.registros.filter(r => passa(r, 'unidade')), 'unidade');
  const orig = A.agrupar(R.registros.filter(r => passa(r, 'origem')), 'origem');
  const tot = A.agrupar(regs, 'tudo')[0] || { prof: 0, custo: 0, medio: null };
  const soma = (l, k) => l.reduce((a, x) => a + x[k], 0);
  const top = (l, k, n = 12) => [...l].sort((a, b) => b[k] - a[k]).slice(0, n).map(x => ({ nome: x.nome, v: x[k] }));
  const meses = new Map();
  for (const r of R.todos) if (r.comp && passa(r)) meses.set(r.comp, (meses.get(r.comp) || 0) + (r.custo || 0));
  const serie = [...meses].sort().slice(-12).map(([c, v]) => ({ nome: mes(c), v }));
  const lidos = docs.filter(d => !d.erro);
  const linhas = lidos.reduce((a, d) => a + d.tabelas.reduce((b, t) => b + t.dados.length, 0), 0);
  const chaves = publico ? ['vinculo', 'unidade'] : Object.keys(filtro);
  if (publico) filtro.origem = '';
  const seletor = k => `<label class="c">${ROTULO[k]}<select data-filtro="${k}"><option value="">Todos</option>${[...new Set(R.registros.map(r => r[k]))].sort((a, b) => a.localeCompare(b, 'pt-BR')).map(v => `<option${filtro[k] === v ? ' selected' : ''} value="${esc(v)}">${esc(v)}</option>`).join('')}</select></label>`;
  const unidades = new Set(regs.map(r => r.unidade).filter(u => u !== 'Não informada')).size;

  el.innerHTML = `<div class="campos filtros">
    ${chaves.map(seletor).join('')}
    ${publico ? '' : `<label class="c">Cargos<select id="soProf"><option value="1"${op.soProf ? ' selected' : ''}>Somente professores</option><option value="0"${op.soProf ? '' : ' selected'}>Todos</option></select></label>
    <label class="c">Encargos sobre salário (%)<input type="number" id="enc" min="0" max="100" step="0.5" value="${op.encargosPct}"></label>`}
    ${Object.values(filtro).some(Boolean) ? '<button class="btn d sm" data-bi="limpar">Limpar filtros</button>' : ''}
  </div>
  <div class="kp">
    <div><b>${nf(tot.prof)}</b><span>Professores</span></div>
    <div><b title="${brl(tot.custo)}">${brl(tot.custo)}</b><span>Custo mensal</span></div>
    <div><b>${brl(tot.medio)}</b><span>Média por professor</span></div>
    <div><b>${nf(unidades)}</b><span>Unidades</span></div>
    ${publico ? '' : `<div><b>${nf(lidos.length)}<small> de ${nf(docs.length)}</small></b><span>Arquivos lidos · ${nf(linhas)} linhas</span></div>`}
  </div>
  <p class="mut">Clique numa barra para filtrar o painel; clique de novo para soltar.</p>
  <div class="grade">
    ${cartao('Professores por vínculo', barras(top(vinc, 'prof'), { chave: 'vinculo', total: soma(vinc, 'prof') }))}
    ${cartao('Custo mensal por vínculo', barras(top(vinc, 'custo'), { chave: 'vinculo', formato: brl, total: soma(vinc, 'custo') }))}
    ${cartao('Professores por unidade (12 maiores)', barras(top(unid, 'prof'), { chave: 'unidade', total: soma(unid, 'prof') }))}
    ${cartao('Custo mensal por unidade (12 maiores)', barras(top(unid, 'custo'), { chave: 'unidade', formato: brl, total: soma(unid, 'custo') }))}
    ${cartao('Limite da LRF', medidor(cenario))}
    ${publico ? '' : cartao('Professores por arquivo', barras(top(orig, 'prof'), { chave: 'origem' }))}
    ${serie.length > 1 ? cartao('Custo por mês (folha lida)', colunas(serie, brl) + '<p class="mut">Cada mês soma só o que veio nos arquivos daquele mês.</p>', true) : ''}
    ${R.afastamentos.length ? cartao('Afastamentos por motivo (todos)', barras(R.afastamentos.slice(0, 12).map(a => ({ nome: a.nome, v: a.casos })))) : ''}
    ${publico ? '' : cartao('Monte seu gráfico', montador(docs, oculta), true)}
  </div>
  ${publico ? '' : `<h2>Conferência dos dados</h2>${R.avisos.map(a => `<div class="nota">${esc(a)}</div>`).join('') || '<p class="mut">Nenhum ponto de atenção.</p>'}
  ${docs.filter(d => d.erro).map(d => `<div class="nota"><b>${esc(d.nome)}</b> ficou fora: ${esc(d.erro)}</div>`).join('')}`}`;
}

window.BI = {
  desenhar,
  limpar() { for (const k in filtro) filtro[k] = ''; Object.assign(meu, { tab: '', dim: '', med: '', op: 'contar' }); },
  clicar(k, v) { if (k === 'limpar') { for (const f in filtro) filtro[f] = ''; } else filtro[k] = filtro[k] === v ? '' : v; },
  escolher(ds, v) { if (ds.filtro) filtro[ds.filtro] = v; else { if (ds.meu === 'tab') Object.assign(meu, { dim: '', med: '', op: 'contar' }); meu[ds.meu] = v; } }
};
})();
