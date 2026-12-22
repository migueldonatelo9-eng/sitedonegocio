/* Os 12 indicadores do plano de ação (TCE/SC). Sem DOM: cada um devolve tabela, resumo e o que falta. */
(function (g) {
'use strict';
const A = g.Analise || require('./analise.js').Analise;

const PADRAO = {
  profPorTurma: 1,
  idadeMulher: 57, idadeHomem: 60, anosServico: 10,
  maxAte1: 6, max2a3: 12, max4a5: 20,
  atendeCreche: 50, atendePre: 100,
  prazoAnos: 4, metaConversao: 100,
  fundebRec: null, fundebProf: null
};

const nf = v => v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
const dec = v => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const brl = v => v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const pct = (a, b) => b ? dec(a / b * 100) + '%' : '—';

/* número de série do Excel, dd/mm/aaaa ou aaaa-mm-dd */
function data(v) {
  if (typeof v === 'number') return v > 5000 && v < 80000 ? new Date(Math.round((v - 25569) * 864e5)) : null;
  const s = String(v ?? '').trim();
  let m, a, me, d;
  if ((m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})\b/))) { d = +m[1]; me = +m[2]; a = +m[3]; if (a < 100) a += a > 30 ? 1900 : 2000; }
  else if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) { a = +m[1]; me = +m[2]; d = +m[3]; }
  else return null;
  if (me < 1 || me > 12 || d < 1 || d > 31) return null;
  return new Date(Date.UTC(a, me - 1, d));
}

const col = (t, re, nao) => t.colunas.findIndex(c => { const n = A.norm(c); return re.test(n) && !(nao && nao.test(n)); });
const tabelas = docs => docs.flatMap(d => d.tabelas.filter(t => t.tipo !== 'ignorar').map(t => ({ d, t })));
const porTipo = (docs, tipo) => tabelas(docs).filter(x => x.t.tipo === tipo);
const texto = (l, i) => i < 0 ? '' : String(l[i] ?? '').trim();
const numero = (l, i) => i < 0 ? null : A.num(l[i]);
const funcao = cargo => /prof|docent|pedagog|regente/.test(A.norm(cargo)) ? 'Professor' : /auxiliar|monitor|agente|atendente|estagi|assistente/.test(A.norm(cargo)) ? 'Auxiliar' : 'Outros';

const faixaEtaria = (v, ref) => {
  const s = A.norm(v);
  if (!s) return null;
  const nasc = data(v);
  let idade = null;
  if (nasc) idade = (ref - nasc) / 31557600000;
  else if (/bercario|creche|maternal|^0 ?(a|-) ?[123]|^[123] ?(a|-) ?3/.test(s)) return /bercario|^0 ?(a|-) ?1\b/.test(s) ? 'ate1' : '2a3';
  else if (/pre|^4 ?(a|-) ?5|jardim/.test(s)) return '4a5';
  else { const m = s.match(/\d+([.,]\d+)?/); if (m) idade = +m[0].replace(',', '.'); if (/mes/.test(s) && idade !== null) idade /= 12; }
  return idade === null || idade < 0 || idade >= 6 ? null : idade < 2 ? 'ate1' : idade < 4 ? '2a3' : '4a5';
};
const NOME_FAIXA = { ate1: '0 a 1 ano', '2a3': '2 a 3 anos', '4a5': '4 a 5 anos' };

function desligamentos(docs) {
  const saida = [];
  for (const { t } of tabelas(docs)) {
    const i = col(t, /deslig|exonera|rescis|data de saida|vacancia/, /motivo|tipo/);
    const m = col(t, /(motivo|tipo).*(deslig|exonera|saida|vacancia|rescis)|^motivo$/);
    if (i < 0 && !(t.tipo === 'desligamentos' && m >= 0)) continue;
    const u = t.mapa.unidade ?? -1, v = t.mapa.vinculo ?? -1;
    for (const l of t.dados) {
      const quando = i >= 0 ? data(l[i]) : null;
      if (!quando && !(t.tipo === 'desligamentos' && texto(l, m))) continue;
      saida.push({ quando, unidade: texto(l, u) || 'Não informada', vinculo: A.vinculoDe(texto(l, v)) || texto(l, v) || 'Não informado', motivo: texto(l, m) || 'Não informado' });
    }
  }
  return saida;
}

function calcular(docs, op = {}, ctx = {}) {
  const P = { ...PADRAO, ...op };
  const todos = A.consolidar(docs, { soProf: false, encargosPct: ctx.encargosPct || 0 });
  const profs = A.consolidar(docs, { soProf: true, encargosPct: ctx.encargosPct || 0 });
  const ref = data((profs.competencias.at(-1) || '') + '-01') || ctx.hoje || new Date();
  const ano = ref.getUTCFullYear();
  const deslig = desligamentos(docs);
  const turmas = porTipo(docs, 'turmas');
  const lista = [];
  const add = (grupo, id, titulo, r) => lista.push({ grupo, id, titulo, colunas: [], linhas: [], resumo: '', nota: '', ...r });
  const G1 = '1 · Quadro atual', G2 = '2 · Vacâncias e afastamentos', G3 = '3 · Demanda e expansão', G4 = '4 · Orçamento e transição';
  const VINC = ['Efetivo', 'ACT / temporário', 'Conveniado'];

  /* 1.1 proporção de vínculos por unidade */
  {
    const m = new Map();
    for (const r of todos.registros) {
      const f = r.cargo ? funcao(r.cargo) : 'Professor';
      if (f === 'Outros') continue;
      const k = r.unidade + '|' + f, x = m.get(k) || { u: r.unidade, f, n: {}, tot: 0, vistos: new Set() };
      if (r.tipo === 'folha' && r.mat) { if (x.vistos.has(r.mat + r.vinculo)) continue; x.vistos.add(r.mat + r.vinculo); }
      x.n[r.vinculo] = (x.n[r.vinculo] || 0) + r.qtd; x.tot += r.qtd; m.set(k, x);
    }
    add(G1, 'proporcao', 'Proporção de vínculos por unidade', m.size ? {
      colunas: ['Unidade', 'Função', 'Total', '% efetivos', '% ACT', '% conveniados', '% outros'],
      linhas: [...m.values()].sort((a, b) => a.u.localeCompare(b.u, 'pt-BR') || a.f.localeCompare(b.f)).map(x => [x.u, x.f, nf(x.tot), ...VINC.map(v => pct(x.n[v] || 0, x.tot)), pct(x.tot - VINC.reduce((s, v) => s + (x.n[v] || 0), 0), x.tot)])
    } : { falta: 'Folha ou relação de servidores com unidade, cargo e vínculo.', modelo: 'folha' });
  }

  /* 1.2 déficit de cargos efetivos */
  {
    const efet = new Map();
    let totalEfet = 0;
    for (const r of profs.porUnidade) efet.set(A.norm(r.nome), 0);
    const vistos = new Set();
    for (const r of profs.registros) if (r.vinculo === 'Efetivo') {
      if (r.tipo === 'folha' && r.mat) { if (vistos.has(r.mat)) continue; vistos.add(r.mat); }
      efet.set(A.norm(r.unidade), (efet.get(A.norm(r.unidade)) || 0) + r.qtd); totalEfet += r.qtd;
    }
    const nec = new Map();
    for (const { t } of turmas) {
      const u = t.mapa.unidade ?? -1, nt = col(t, /^(qtd|qtde|quantidade|numero|n[ºo°.]*)? ?(de )?turmas$/);
      for (const l of t.dados) {
        if (/^(sub)?total/.test(A.norm(l[0]))) continue;
        const nome = texto(l, u) || 'Não informada', x = nec.get(A.norm(nome)) || { nome, turmas: 0 };
        x.turmas += nt >= 0 ? numero(l, nt) || 0 : 1; nec.set(A.norm(nome), x);
      }
    }
    const quadro = [];
    for (const { t } of porTipo(docs, 'quadro')) {
      const c = t.mapa.cargo ?? col(t, /cargo/, /criad|previst|ocupad|vag/);
      const cr = col(t, /criad|previst|autorizad|existent/), oc = col(t, /ocupad|providos?/), va = col(t, /vagos|vagas em aberto|em vacancia/);
      for (const l of t.dados) {
        if (/^(sub)?total/.test(A.norm(l[0]))) continue;
        const a = numero(l, cr), b = numero(l, oc), v = numero(l, va) ?? (a !== null && b !== null ? a - b : null);
        quadro.push([texto(l, c) || 'Cargo', a === null ? '—' : nf(a), b === null ? '—' : nf(b), v === null ? '—' : nf(v)]);
      }
    }
    if (nec.size) {
      let total = 0;
      const linhas = [...nec.entries()].map(([k, x]) => { const n = Math.ceil(x.turmas * P.profPorTurma), e = efet.get(k) || 0; total += Math.max(n - e, 0); return [x.nome, nf(x.turmas), nf(n), nf(e), nf(Math.max(n - e, 0))]; });
      add(G1, 'deficit', 'Déficit de cargos efetivos', { resumo: `Faltam ${nf(total)} professores efetivos para as turmas informadas (${nf(totalEfet)} efetivos hoje).`, colunas: ['Unidade', 'Turmas', 'Necessários', 'Efetivos', 'Déficit'], linhas, nota: `Premissa: ${dec(P.profPorTurma)} professor(es) por turma. O nome da unidade precisa ser igual nas duas planilhas.` });
    } else if (quadro.length) add(G1, 'deficit', 'Cargos efetivos criados, ocupados e vagos', { colunas: ['Cargo', 'Criados', 'Ocupados', 'Vagos'], linhas: quadro, nota: 'Para comparar com a necessidade real, envie também a planilha de turmas.' });
    else add(G1, 'deficit', 'Déficit de cargos efetivos', { falta: 'Planilha de turmas (unidade, turma, faixa etária) ou quadro de cargos (criados, ocupados).', modelo: 'turmas' });
  }

  /* 1.3 rotatividade */
  {
    const inicio = new Date(Date.UTC(ano - 1, ref.getUTCMonth() + 1, 1));
    const temp = deslig.filter(d => d.vinculo !== 'Efetivo' && (!d.quando || d.quando >= inicio));
    const quadroTemp = new Map();
    for (const r of todos.registros) if (r.vinculo === 'ACT / temporário' || r.vinculo === 'Conveniado') quadroTemp.set(r.unidade, (quadroTemp.get(r.unidade) || 0) + r.qtd);
    const meses = [...new Set(todos.todos.filter(r => r.tipo === 'folha' && r.comp).map(r => r.comp))].sort();
    if (temp.length) {
      const c = new Map(); for (const d of temp) c.set(d.unidade, (c.get(d.unidade) || 0) + 1);
      add(G1, 'rotatividade', 'Rotatividade de temporários e terceirizados (12 meses)', { colunas: ['Unidade', 'Saídas', 'Quadro atual', 'Taxa'], linhas: [...c].sort((a, b) => b[1] - a[1]).map(([u, n]) => [u, nf(n), nf(quadroTemp.get(u) || 0), pct(n, quadroTemp.get(u) || 0)]) });
    } else if (meses.length > 1) {
      const chave = new Map();
      for (const r of todos.todos) if (r.tipo === 'folha' && r.mat && r.comp && r.vinculo !== 'Efetivo') { const x = chave.get(r.comp) || new Map(); x.set(r.mat, r.unidade); chave.set(r.comp, x); }
      const c = new Map();
      for (let i = 0; i + 1 < meses.length; i++) for (const [mat, u] of chave.get(meses[i]) || []) if (chave.get(meses[i + 1]) && !chave.get(meses[i + 1]).has(mat)) c.set(u, (c.get(u) || 0) + 1);
      add(G1, 'rotatividade', 'Rotatividade de temporários e terceirizados', { resumo: `Comparação entre ${meses.length} folhas mensais.`, colunas: ['Unidade', 'Saídas', 'Quadro atual', 'Taxa'], linhas: [...c].sort((a, b) => b[1] - a[1]).map(([u, n]) => [u, nf(n), nf(quadroTemp.get(u) || 0), pct(n, quadroTemp.get(u) || 0)]), nota: 'Saída = pessoa que estava num mês e não aparece no seguinte.' });
    } else add(G1, 'rotatividade', 'Rotatividade por unidade', { falta: 'Relação de desligamentos (data, unidade, vínculo) ou folhas de dois ou mais meses.', modelo: 'desligamentos' });
  }

  /* 2.1 aposentadorias */
  {
    const pessoas = new Map();
    for (const { t } of tabelas(docs)) {
      const n = col(t, /nascimento|dt\.? ?nasc|data nasc/);
      if (n < 0 || t.tipo === 'fila') continue;
      const s = col(t, /^sexo|genero/), ad = col(t, /admissao|data de posse|^posse|ingresso/, /tipo|forma/);
      for (const l of t.dados) {
        const v = A.vinculoDe(texto(l, t.mapa.vinculo ?? -1)), nasc = data(l[n]);
        const cargo = texto(l, t.mapa.cargo ?? -1);
        if (v !== 'Efetivo' || !nasc || (cargo && funcao(cargo) !== 'Professor')) continue;
        const id = texto(l, t.mapa.matricula ?? t.mapa.cpf ?? t.mapa.nome ?? -1) || pessoas.size + '';
        pessoas.set(A.norm(id), { nasc, sexo: A.norm(texto(l, s))[0], adm: ad >= 0 ? data(l[ad]) : null });
      }
    }
    if (pessoas.size) {
      const faixas = [0, 0, 0, 0, 0, 0];
      let semSexo = 0, semAdm = 0;
      for (const p of pessoas.values()) {
        if (p.sexo !== 'f' && p.sexo !== 'm') { semSexo++; continue; }
        let quando = p.nasc.getUTCFullYear() + (p.sexo === 'f' ? P.idadeMulher : P.idadeHomem);
        if (p.adm) quando = Math.max(quando, p.adm.getUTCFullYear() + P.anosServico); else semAdm++;
        const d = Math.max(quando - ano, 0);
        if (d <= 5) faixas[d]++;
      }
      let ac = 0;
      add(G2, 'aposentadorias', 'Curva de aposentadorias (estimativa)', {
        resumo: `${nf(faixas.reduce((a, b) => a + b, 0))} de ${nf(pessoas.size)} professores efetivos podem se aposentar até ${ano + 5}.`,
        colunas: ['Quando', 'Professores', 'Acumulado'],
        linhas: faixas.map((n, i) => [i ? String(ano + i) : 'Já atingiram (até ' + ano + ')', nf(n), nf(ac += n)]),
        nota: `Estimativa por idade (mulher ${P.idadeMulher}, homem ${P.idadeHomem}) e ${P.anosServico} anos de serviço. Não considera tempo de contribuição nem regras de transição: validar com o instituto de previdência.${semSexo ? ` ${semSexo} sem sexo informado ficaram fora.` : ''}${semAdm ? ` ${semAdm} sem data de admissão.` : ''}`
      });
    } else add(G2, 'aposentadorias', 'Curva de aposentadorias (1 a 5 anos)', { falta: 'Servidores efetivos com data de nascimento, sexo, vínculo e data de admissão.', modelo: 'servidores' });
  }

  /* 2.2 licenças por mês */
  {
    const itens = [];
    for (const { t } of porTipo(docs, 'afastamentos')) {
      const i = t.mapa.inicio ?? -1, f = t.mapa.fim ?? -1;
      for (const l of t.dados) {
        const ini = i >= 0 ? data(l[i]) : null, fim = f >= 0 ? data(l[f]) : null;
        const dias = numero(l, t.mapa.dias ?? -1) ?? (ini && fim ? Math.round((fim - ini) / 864e5) + 1 : null);
        if (ini) itens.push({ ini, dias: dias > 0 ? dias : 0, motivo: texto(l, t.mapa.motivo ?? -1) });
      }
    }
    if (itens.length) {
      const prev = m => /matern|paterni|premio|readapt|ferias|capacit|mestrado|doutorado|gestante|adotante/.test(A.norm(m));
      const meses = new Map();
      for (const x of itens) { const k = x.ini.toISOString().slice(0, 7), m = meses.get(k) || { p: 0, i: 0, dias: 0 }; m[prev(x.motivo) ? 'p' : 'i']++; m.dias += x.dias; meses.set(k, m); }
      const ord = [...meses.keys()].sort();
      const [a0, m0] = ord[0].split('-').map(Number), [a1, m1] = ord.at(-1).split('-').map(Number);
      const periodo = (a1 - a0) * 12 + m1 - m0 + 1;
      const reserva = itens.reduce((a, x) => a + x.dias, 0) / (periodo * 30.4);
      add(G2, 'licencas', 'Licenças: histórico e sazonalidade', {
        resumo: `Média de ${dec(itens.length / periodo)} afastamentos iniciados por mês. Reserva técnica estimada: ${nf(Math.ceil(reserva))} pessoas${profs.totalProf ? ` (${pct(reserva, profs.totalProf)} dos professores)` : ''}.`,
        colunas: ['Mês', 'Previsíveis', 'Imprevisíveis', 'Dias'], linhas: ord.slice(-24).map(k => [k.slice(5) + '/' + k.slice(0, 4), nf(meses.get(k).p), nf(meses.get(k).i), nf(meses.get(k).dias)]),
        nota: `Reserva = total de dias afastados ÷ ${periodo} meses cobertos. Previsíveis: maternidade, prêmio, readaptação, férias e capacitação.`
      });
    } else add(G2, 'licencas', 'Licenças: histórico e sazonalidade', { falta: 'Afastamentos com motivo, data de início e dias (ou data final).', modelo: 'afastamentos' });
  }

  /* 2.3 exonerações */
  {
    const ex = deslig.filter(d => d.vinculo === 'Efetivo' || /exonera/.test(A.norm(d.motivo)));
    if (ex.length) {
      const c = new Map();
      for (const d of ex) { const a = d.quando ? String(d.quando.getUTCFullYear()) : 'Sem data', k = a + '|' + d.motivo; c.set(k, (c.get(k) || 0) + 1); }
      const ef = profs.porVinculo.find(v => v.nome === 'Efetivo')?.prof || todos.porVinculo.find(v => v.nome === 'Efetivo')?.prof || 0;
      add(G2, 'exoneracoes', 'Exonerações e vacâncias de efetivos', { colunas: ['Ano', 'Motivo', 'Desligamentos', '% do quadro efetivo atual'], linhas: [...c].sort().map(([k, n]) => [...k.split('|'), nf(n), pct(n, ef)]) });
    } else add(G2, 'exoneracoes', 'Exonerações e vacâncias de efetivos', { falta: 'Desligamentos com data, vínculo e motivo.', modelo: 'desligamentos' });
  }

  /* 3.1 fila de espera */
  {
    const m = new Map();
    for (const { t } of porTipo(docs, 'fila')) {
      const b = col(t, /bairro|regiao|territorio/), f = col(t, /faixa|idade|etapa|nivel|nascimento/), q = col(t, /^(qtd|qtde|quantidade|total)( (na fila|de criancas))?$|criancas na fila/);
      for (const l of t.dados) {
        if (/^(sub)?total/.test(A.norm(l[0]))) continue;
        const k = texto(l, b) || 'Não informado', x = m.get(k) || { ate1: 0, '2a3': 0, '4a5': 0, sem: 0 };
        x[faixaEtaria(f < 0 ? '' : l[f], ref) || 'sem'] += q >= 0 ? numero(l, q) || 0 : 1; m.set(k, x);
      }
    }
    if (m.size) {
      const linhas = [...m].map(([k, x]) => [k, x.ate1 + x['2a3'], x['4a5'], x.sem, x.ate1 + x['2a3'] + x['4a5'] + x.sem]).sort((a, b) => b[4] - a[4]);
      add(G3, 'fila', 'Fila de espera por bairro', { resumo: `${nf(linhas.reduce((a, l) => a + l[4], 0))} crianças na fila.`, colunas: ['Bairro', 'Creche (0 a 3)', 'Pré-escola (4 e 5)', 'Sem faixa', 'Total'], linhas: linhas.map(l => [l[0], ...l.slice(1).map(nf)]), nota: 'Agrupado por bairro. O sistema não desenha mapa.' });
    } else add(G3, 'fila', 'Fila de espera por bairro', { falta: 'Fila com bairro e idade, faixa ou data de nascimento da criança.', modelo: 'fila' });
  }

  /* capacidade e matrículas, das turmas */
  const porTurma = [];
  for (const { t } of turmas) {
    const al = t.mapa.alunos ?? col(t, /matriculad|alunos|criancas/);
    const pr = col(t, /^(qtd |qtde |n[ºo°.]* )?(de )?(professores|profissionais|adultos|educadores)/), aux = col(t, /auxiliar|monitor/);
    const fx = col(t, /faixa|etapa|nivel|idade/), tu = col(t, /^turma|nome da turma/), cap = col(t, /capacidade|vagas/);
    for (const l of t.dados) {
      if (/^(sub)?total/.test(A.norm(l[0]))) continue;
      porTurma.push({ unidade: texto(l, t.mapa.unidade ?? -1) || 'Não informada', turma: texto(l, tu), faixa: faixaEtaria(fx >= 0 ? l[fx] : texto(l, tu), ref), alunos: numero(l, al), prof: pr < 0 && aux < 0 ? null : (numero(l, pr) || 0) + (numero(l, aux) || 0), cap: numero(l, cap) });
    }
  }

  /* 3.2 projeção */
  {
    const anos = new Map();
    for (const { t } of porTipo(docs, 'nascimentos')) {
      const a = col(t, /^ano/), q = col(t, /nascid|nascimentos|natalidade|populacao|^total|^quantidade/);
      for (const l of t.dados) { const y = numero(l, a), n = numero(l, q); if (y > 1990 && y < 2100 && n !== null) anos.set(y, (anos.get(y) || 0) + n); }
    }
    if (anos.size >= 3) {
      const pts = [...anos].sort((a, b) => a[0] - b[0]);
      const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
      const inc = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
      const nasc = y => anos.get(y) ?? Math.max(Math.round(my + inc * (y - mx)), 0);
      const soma = (de, ate) => { let s = 0; for (let y = de; y <= ate; y++) s += nasc(y); return s; };
      const comVaga = porTurma.filter(x => x.cap !== null || x.alunos !== null);
      const capac = comVaga.reduce((a, x) => a + (x.cap ?? x.alunos), 0);
      const linhas = [];
      for (let y = ano + 1; y <= ano + 5; y++) {
        const cr = Math.round(soma(y - 4, y - 1) * P.atendeCreche / 100), pre = Math.round(soma(y - 6, y - 5) * P.atendePre / 100);
        linhas.push([String(y), nf(nasc(y - 1)), nf(cr), nf(pre), nf(cr + pre), comVaga.length ? nf(capac) : '—', comVaga.length ? nf(capac - cr - pre) : '—']);
      }
      add(G3, 'projecao', 'Projeção da demanda infantil (5 anos)', { resumo: `Tendência de ${inc >= 0 ? '+' : ''}${dec(inc)} nascimentos por ano.`, colunas: ['Ano', 'Nascidos no ano anterior', 'Demanda creche', 'Demanda pré', 'Total', 'Capacidade atual', 'Saldo'], linhas, nota: `Estimativa por tendência linear dos nascimentos, atendendo ${P.atendeCreche}% de 0 a 3 anos e ${P.atendePre}% de 4 e 5. Não considera migração nem obras futuras.` });
    } else add(G3, 'projecao', 'Projeção populacional infantil', { falta: 'Nascidos vivos por ano (pelo menos 3 anos).', modelo: 'nascimentos' });
  }

  /* 3.3 aluno por profissional */
  {
    const lim = { ate1: P.maxAte1, '2a3': P.max2a3, '4a5': P.max4a5 };
    const linhas = porTurma.filter(x => x.alunos !== null && x.prof > 0).map(x => {
      const r = x.alunos / x.prof, m = lim[x.faixa];
      return [x.unidade, x.turma || '—', NOME_FAIXA[x.faixa] || 'Sem faixa', nf(x.alunos), nf(x.prof), dec(r), m ? (r > m ? 'Acima do limite' : r < m * .6 ? 'Ociosa' : 'Dentro') : 'Sem parâmetro'];
    });
    if (linhas.length) add(G3, 'relacao', 'Relação aluno por profissional', { resumo: `${linhas.filter(l => l[6] === 'Acima do limite').length} turma(s) acima do limite e ${linhas.filter(l => l[6] === 'Ociosa').length} ociosa(s), de ${linhas.length}.`, colunas: ['Unidade', 'Turma', 'Faixa', 'Alunos', 'Profissionais', 'Alunos por profissional', 'Situação'], linhas, nota: `Limites usados: ${P.maxAte1} (0 a 1), ${P.max2a3} (2 a 3) e ${P.max4a5} (4 e 5). Confira a norma do Conselho Municipal de Educação. Ociosa: abaixo de 60% do limite.` });
    else add(G3, 'relacao', 'Relação aluno por profissional', { falta: 'Turmas com unidade, faixa etária, número de alunos e de profissionais.', modelo: 'turmas' });
  }

  /* 4.1 custo por posto */
  {
    const v = profs.porVinculo.filter(x => x.medio !== null);
    const ef = v.find(x => x.nome === 'Efetivo');
    if (v.length) {
      const horas = new Map();
      for (const { t } of tabelas(docs)) {
        if (t.tipo !== 'folha' || !('carga' in t.mapa)) continue;
        for (const l of t.dados) { const vi = A.vinculoDe(texto(l, t.mapa.vinculo ?? -1)), h = numero(l, t.mapa.carga); if (vi && h > 0 && h <= 60) { const x = horas.get(vi) || { s: 0, n: 0 }; x.s += h; x.n++; horas.set(vi, x); } }
      }
      add(G4, 'custo', 'Custo por posto de trabalho', {
        colunas: ['Vínculo', 'Custo mensal', 'Custo anual (13,33 meses)', 'Custo por hora', 'Diferença para o efetivo'],
        linhas: v.map(x => { const h = horas.get(x.nome); return [x.nome, brl(x.medio), brl(x.medio * 13.33), h ? (x.medio / (h.s / h.n * 5)).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '—', ef && x !== ef ? brl(x.medio - ef.medio) : '—']; }),
        nota: 'Custo por hora = custo mensal ÷ (carga semanal × 5); aparece quando a folha traz a carga horária. O anual inclui 13º e um terço de férias, só como referência.'
      });
    } else add(G4, 'custo', 'Custo por posto de trabalho', { falta: 'Folha e repasses com custo por vínculo.', modelo: 'folha' });
  }

  /* 4.2 LRF e Fundeb */
  {
    const c = ctx.base || {};
    const rec = P.fundebRec ?? profs.fiscal.fundebRec[0]?.valor ?? null, desp = P.fundebProf ?? profs.fiscal.fundebProf[0]?.valor ?? null;
    const linhas = [];
    if (c.rcl && c.dtp) linhas.push(['Despesa de pessoal ÷ RCL (LRF)', pct(c.dtp, c.rcl), 'Máximo 54%', c.dtp / c.rcl >= .54 ? 'Acima' : c.dtp / c.rcl >= .513 ? 'Prudencial' : c.dtp / c.rcl >= .486 ? 'Alerta' : 'Regular']);
    if (rec && desp !== null) linhas.push(['Profissionais da educação ÷ Fundeb', pct(desp, rec), 'Mínimo 70%', desp / rec >= .7 ? 'Cumpre' : 'Não cumpre']);
    add(G4, 'fiscal', 'RCL, LRF e Fundeb', linhas.length === 2 ? { colunas: ['Indicador', 'Atual', 'Parâmetro', 'Situação'], linhas } : { colunas: linhas.length ? ['Indicador', 'Atual', 'Parâmetro', 'Situação'] : [], linhas, falta: `Falta informar: ${[c.rcl && c.dtp ? '' : 'RCL e despesa de pessoal (aba Simulador)', rec && desp !== null ? '' : 'receita do Fundeb e gasto com profissionais (premissas acima)'].filter(Boolean).join('; ')}.` });
  }

  /* 4.3 curva de substituição */
  {
    const c = ctx.base || {};
    const nAct = profs.porVinculo.find(x => x.nome === 'ACT / temporário')?.prof || 0, nConv = profs.porVinculo.find(x => x.nome === 'Conveniado')?.prof || 0;
    const alvo = Math.round((nAct + nConv) * P.metaConversao / 100);
    if (alvo > 0 && c.ef && c.rcl && c.dtp) {
      const sem = Math.max(Math.round(P.prazoAnos * 2), 1), linhas = [];
      let antes = 0;
      for (let i = 1; i <= sem; i++) {
        const tot = Math.round(alvo * i / sem), act = Math.min(tot, nAct), conv = tot - act;
        const acr = (act * (c.ef - (c.act || 0)) + conv * (c.ef - (c.contado ? c.conv || 0 : 0))) * 12;
        const p = (c.dtp + acr) / c.rcl * 100;
        linhas.push([`${i % 2 ? 1 : 2}º sem. ${ano + 1 + Math.floor((i - 1) / 2)}`, nf(tot - antes), nf(tot), nf(nAct + nConv - tot), brl(acr), dec(p) + '%', p >= 54 ? 'Acima do máximo' : p >= 51.3 ? 'Prudencial' : p >= 48.6 ? 'Alerta' : 'Regular']);
        antes = tot;
      }
      add(G4, 'curva', 'Curva de substituição gradual', { resumo: `Converter ${nf(alvo)} postos em ${dec(P.prazoAnos)} anos.`, colunas: ['Semestre', 'Convocar', 'Acumulado', 'Restam temporários/terceirizados', 'Acréscimo anual', '% da RCL', 'Faixa'], linhas, nota: 'Converte primeiro os ACTs, depois os conveniados. Considera receita e demais despesas constantes.' });
    } else add(G4, 'curva', 'Curva de substituição gradual', { falta: alvo ? 'Informe RCL, despesa de pessoal e custo do efetivo na aba Simulador.' : 'Folha e conveniados com vínculo ACT ou conveniado.', modelo: alvo ? undefined : 'folha' });
  }
  return lista;
}

const MODELOS = {
  folha: ['Matrícula;Cargo;Vínculo;Unidade;Carga horária;Competência;Salário bruto;Encargos'],
  turmas: ['Unidade;Turma;Faixa etária;Alunos;Professores;Auxiliares;Capacidade'],
  desligamentos: ['Matrícula;Unidade;Vínculo;Data de desligamento;Motivo do desligamento'],
  servidores: ['Matrícula;Cargo;Vínculo;Sexo;Data de nascimento;Data de admissão'],
  afastamentos: ['Matrícula;Unidade;Motivo;Data de início;Dias'],
  fila: ['Bairro;Data de nascimento;Data da solicitação'],
  nascimentos: ['Ano;Bairro;Nascidos vivos']
};

g.Indicadores = { calcular, data, faixaEtaria, PADRAO, MODELOS };
})(typeof module !== 'undefined' ? module.exports : window);
