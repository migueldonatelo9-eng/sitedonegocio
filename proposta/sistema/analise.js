/* Análise: recebe as tabelas e textos já lidos e devolve os dados consolidados. Sem DOM. */
(function (g) {
'use strict';
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/* "R$ 1.234,56", "1,234.56", "(100)", "12,5%" -> número; o que não for número -> null */
function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v ?? '').trim();
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  s = s.replace(/r\$|\s|%/gi, '');
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); }
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const c = s.lastIndexOf(','), p = s.lastIndexOf('.');
  if (c >= 0 && p >= 0) s = c > p ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (c >= 0) s = s.indexOf(',') !== c ? s.replace(/,/g, '') : s.replace(',', '.');
  else if (p >= 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

/* A ordem importa: o primeiro campo que casa com o título da coluna fica com ela. */
const CAMPOS = [
  ['cpf', 'CPF', /\bcpf\b/],
  ['matricula', 'Matrícula', /matric|^registro$|^id (do )?servidor|cod.*(servidor|funcionario)/],
  ['nome', 'Nome da pessoa', /^nome( completo| do (servidor|funcionario|professor|colaborador))?$|^(servidor|funcionario|colaborador|professor)a?$/],
  ['competencia', 'Competência (mês)', /competencia|referencia|^mes\b|\bmes.?ano\b|periodo/],
  ['vinculo', 'Vínculo', /vinculo|regime|tipo (de )?(contrat|admiss)|forma (de )?(admiss|provimento)|situacao funcional|^tipo$|categoria/],
  ['cargo', 'Cargo / função', /\bcargo|\bfuncao|ocupacao/],
  ['unidade', 'Unidade / CEI / escola', /unidade|\bcei\b|escola|lotacao|local( de trabalho)?$|setor|departamento|instituicao|estabelecimento|secretaria/],
  ['quantidade', 'Quantidade de professores', /^(qtd|qtde|quantidade|quant|numero|n[ºo°.]*)( (de )?(professor|docente|profission|servidor|funcionario|vaga)\w*)?\.?$|^(total de )?(professores|docentes)$/],
  ['custo', 'Custo total mensal', /custo|total (mensal|geral|da folha)|valor total|despesa/],
  ['encargos', 'Encargos', /encargo|patronal|\binss\b.*patr|previdencia patronal/],
  ['salario', 'Salário / remuneração bruta', /salari|remunera|bruto|proventos|vencimento|^valor/],
  ['carga', 'Carga horária', /carga|horas|^ch\b/],
  ['motivo', 'Motivo do afastamento', /motivo|afastamento|licenca|\bcid\b/],
  ['dias', 'Dias', /^(qtd |total de |n. de )?dias/],
  ['inicio', 'Início', /inicio|admissao|data inicial/],
  ['fim', 'Fim', /\bfim\b|termino|retorno|data final/],
  ['alunos', 'Alunos / matrículas escolares', /aluno|crianca|estudante/]
];
const NOMES = Object.fromEntries(CAMPOS.map(c => [c[0], c[1]]));

function campoDe(titulo) {
  const t = norm(titulo);
  if (!t || t.length > 80 || num(t) !== null) return null;
  if (/liquid|desconto|consignad/.test(t) && !/receita/.test(t)) return null;
  if (/aluno|crianca|estudante/.test(t)) return 'alunos';
  const c = CAMPOS.find(c => c[2].test(t));
  return c ? c[0] : null;
}

function acharCabecalho(linhas) {
  let melhor = -1, nota = 0;
  for (let i = 0; i < Math.min(linhas.length, 40); i++) {
    const cel = linhas[i].filter(x => String(x ?? '').trim() !== '');
    if (cel.length < 2) continue;
    const textos = cel.filter(x => num(x) === null).length;
    const campos = new Set(linhas[i].map(campoDe).filter(Boolean)).size;
    const n = campos * 10 + textos - (cel.length - textos) * 2;
    if (n > nota) { nota = n; melhor = i; }
  }
  return melhor;
}

function mapear(cab) {
  const m = {};
  cab.forEach((t, i) => {
    const c = campoDe(t);
    if (!c) return;
    if (!(c in m)) m[c] = i;
    /* entre duas colunas de salário/custo, prefere a que diz "bruto" ou "total" */
    else if ((c === 'salario' || c === 'custo') && /bruto|total/.test(norm(t)) && !/bruto|total/.test(norm(cab[m[c]]))) m[c] = i;
  });
  return m;
}

/* planilhas de apoio aos indicadores: reconhecidas pelos títulos, nunca somadas como professores */
function tipoApoio(colunas, nome) {
  const h = colunas.map(norm), tem = re => h.some(c => re.test(c)), n = norm(nome).replace(/[_\-.]/g, ' ');
  const pago = tem(/salari|remunera|vencimento|proventos|custo/);
  if (!pago && tem(/deslig|exonera|rescis|data de saida|vacancia/)) return 'desligamentos';
  if (tem(/(cargos?|vagas?) (criad|previst|autorizad|existent)|(criad|previst|autorizad)[oa]s?$/) && tem(/cargo/)) return 'quadro';
  if (!pago && tem(/turma|faixa etaria/) && tem(/alunos|criancas|matriculad|capacidade|turmas/)) return 'turmas';
  if (tem(/bairro|regiao/) && (/fila|espera|demanda/.test(n) || tem(/fila|espera|solicitacao|inscricao/))) return 'fila';
  if (tem(/^ano/) && tem(/nascid|nascimentos|natalidade|populacao/)) return 'nascimentos';
  return null;
}

function tipoDe(m) {
  const tem = k => k in m;
  if (tem('motivo') || (tem('dias') && (tem('inicio') || tem('matricula') || tem('nome')))) return 'afastamentos';
  if ((tem('salario') || tem('custo')) && (tem('matricula') || tem('nome') || tem('cargo') || tem('vinculo'))) return tem('quantidade') ? 'unidades' : 'folha';
  if (tem('quantidade') && (tem('unidade') || tem('vinculo') || tem('cargo'))) return 'unidades';
  if (tem('matricula') || (tem('nome') && (tem('cargo') || tem('vinculo')))) return 'folha';
  if (tem('unidade') && (tem('alunos') || tem('salario') || tem('custo'))) return 'unidades';
  return 'outra';
}
const TIPOS = { folha: 'Folha / servidores', unidades: 'Unidades / totais por grupo', afastamentos: 'Afastamentos', turmas: 'Turmas e capacidade', quadro: 'Quadro de cargos', desligamentos: 'Desligamentos', fila: 'Fila de espera', nascimentos: 'Nascimentos / população', outra: 'Outra (só leitura)', ignorar: 'Ignorar' };

function preparar(t) {
  const h = t.cabecalho ?? acharCabecalho(t.linhas);
  const cab = h >= 0 ? t.linhas[h].map((x, i) => String(x ?? '').trim() || 'Coluna ' + (i + 1)) : (t.linhas[0] || []).map((_, i) => 'Coluna ' + (i + 1));
  const larg = t.linhas.reduce((a, l) => Math.max(a, l.length), cab.length);
  while (cab.length < larg) cab.push('Coluna ' + (cab.length + 1));
  t.cabecalho = h;
  t.colunas = cab;
  t.dados = t.linhas.slice(h + 1).filter(l => l.some(x => String(x ?? '').trim() !== ''));
  t.mapa = t.mapa || (h >= 0 ? mapear(cab) : {});
  t.tipo = t.tipo || (h >= 0 && tipoApoio(cab, t.nome + ' ' + (t.arquivo || ''))) || tipoDe(t.mapa);
  return t;
}

function vinculoDe(s) {
  const t = norm(s);
  if (!t) return null;
  if (/afasc|conveni|terceir|oscip|parceir|\bosc\b/.test(t)) return 'Conveniado';
  if (/\bacts?\b|tempor|carater|substitut|processo seletivo/.test(t)) return 'ACT / temporário';
  if (/efetiv|concurs|estatut/.test(t)) return 'Efetivo';
  if (/comission/.test(t)) return 'Comissionado';
  return null;
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
function competencia(v) {
  if (v instanceof Date) return v.getFullYear() + '-' + String(v.getMonth() + 1).padStart(2, '0');
  if (typeof v === 'number' && v > 30000 && v < 80000) return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 7);
  const t = norm(v);
  let m;
  if ((m = t.match(/(?:^|[^\d])(20\d\d)[-\/_.](0?[1-9]|1[0-2])(?!\d)/))) return m[1] + '-' + m[2].padStart(2, '0');
  if ((m = t.match(/(?:^|[^\d])(?:\d{1,2}[\/.])?(0?[1-9]|1[0-2])[-\/_.](20\d\d)(?!\d)/))) return m[2] + '-' + m[1].padStart(2, '0');
  if ((m = t.match(/(?:^|[^a-z])(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*[\s\-\/_.]*(?:de )?(20\d\d|\d\d)(?!\d)/))) return (m[2].length === 2 ? '20' + m[2] : m[2]) + '-' + String(MESES.indexOf(m[1]) + 1).padStart(2, '0');
  return null;
}

/* Procura Receita Corrente Líquida e Despesa com Pessoal em qualquer tabela ou texto. */
const RX_FISCAL = {
  dtp: /despesa (total |liquida )?(com |de )pessoal|\bdtp\b/,
  fundebProf: /(profissionais da educacao|remuneracao dos profissionais).*fundeb|fundeb.*(profissionais|remuneracao)/,
  fundebRec: /receitas? (recebidas? |totais? |total )?(do |com o |de recursos do )?fundeb|total.*receitas?.*fundeb/,
  rcl: /receita corrente liquida|\brcl\b/
};
function fiscal(docs) {
  const achados = { rcl: [], dtp: [], fundebRec: [], fundebProf: [] };
  const olhar = (linha, numeros, fonte) => {
    const t = norm(linha);
    if (/limite|alerta|prudencial|percentual|minimo|sobre a (rcl|receita)/.test(t)) return;
    const valor = numeros.find(n => n >= 1e6);
    if (valor === undefined) return;
    const chave = Object.keys(RX_FISCAL).find(k => RX_FISCAL[k].test(t));
    if (chave) achados[chave].push({ valor, fonte, linha: String(linha).slice(0, 160) });
  };
  const numerosDoTexto = s => [...String(s).matchAll(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g)].map(m => {
    const resto = norm(s.slice(m.index + m[0].length, m.index + m[0].length + 10));
    const n = num(m[0]);
    return /^(mi\b|milh)/.test(resto) ? n * 1e6 : /^(bi\b|bilh)/.test(resto) ? n * 1e9 : n;
  });
  for (const d of docs) {
    for (const t of d.tabelas) t.linhas.forEach((l, i) => {
      l.forEach((c, j) => {
        const s = norm(c);
        if (!s || !Object.values(RX_FISCAL).some(re => re.test(s))) return;
        let ns = l.slice(j + 1).map(num).filter(n => n !== null);
        if (!ns.length) ns = numerosDoTexto(String(c));
        if (!ns.length && t.linhas[i + 1]) ns = [num(t.linhas[i + 1][j])].filter(n => n !== null);
        olhar(String(c), ns, d.nome + ' › ' + t.nome);
      });
    });
    if (d.texto) for (const l of d.texto.split('\n')) {
      const s = norm(l);
      if (Object.values(RX_FISCAL).some(re => re.test(s))) olhar(l, numerosDoTexto(l), d.nome);
    }
  }
  for (const k in achados) achados[k] = achados[k].filter((a, i, v) => v.findIndex(b => b.valor === a.valor) === i).slice(0, 8);
  return achados;
}

/* pessoas sem repetição + quantidades dos totais por grupo; qualquer chave inexistente soma tudo */
function agrupar(regs, chave) {
  const mapa = new Map();
  for (const r of regs) {
    const k = r[chave] ?? 'Total';
    const a = mapa.get(k) || { nome: k, prof: 0, custo: 0, comCusto: 0, pessoas: new Set() };
    if (r.tipo === 'folha' && r.mat) { const id = r.mat + '|' + r.vinculo; if (!a.pessoas.has(id)) { a.pessoas.add(id); a.prof++; if (r.custo !== null) a.comCusto++; } }
    else { a.prof += r.qtd; if (r.custo !== null) a.comCusto += r.qtd; }
    a.custo += r.custo || 0;
    mapa.set(k, a);
  }
  return [...mapa.values()].map(a => ({ nome: a.nome, prof: a.prof, custo: a.custo, medio: a.comCusto ? a.custo / a.comCusto : null })).sort((a, b) => b.prof - a.prof);
}

/* o que identifica um documento é o que está dentro dele: nome, ordem das linhas e formato dos números não contam */
function conteudo(doc) {
  const celula = v => { const s = String(v ?? '').trim(); const n = /^(r\$)?\s*-?[\d.,]+\s*%?$/i.test(s) ? num(s) : null; return n === null ? norm(s) : String(n); };
  const tabelas = (doc.tabelas || []).map(t => t.linhas.map(l => l.map(celula).join('|').replace(/\|+$/, '')).filter(Boolean).sort().join('\n')).filter(Boolean).sort();
  const texto = tabelas.length ? '' : norm(doc.texto || '');
  return tabelas.length || texto ? tabelas.join('\n#\n') + texto : '';
}

/* mês de referência do documento: nome do arquivo, da aba ou a coluna de competência */
function referencia(doc) {
  let m = competencia(doc.nome);
  for (const t of doc.tabelas || []) {
    m = m || competencia(t.nome);
    if (t.mapa && 'competencia' in t.mapa) for (const l of t.linhas.slice(t.cabecalho + 1)) { const c = competencia(l[t.mapa.competencia]); if (c && (!m || c > m)) m = c; }
  }
  return m || '';
}
/* mesmo conteúdo só é o mesmo documento se os meses não forem diferentes */
function mesmoDocumento(a, b) {
  const x = conteudo(a), ma = referencia(a), mb = referencia(b);
  return !!x && x === conteudo(b) && (!ma || !mb || ma === mb);
}

function consolidar(docs, op = {}) {
  const encargosPct = op.encargosPct || 0, soProf = op.soProf !== false;
  const avisos = [], regs = [], afast = [], vistos = new Set();
  let repetidas = 0, semValor = 0, semVinculo = 0, naoProf = 0, totais = 0, negativos = 0;
  for (const d of docs) for (const t of d.tabelas) {
    if (!['folha', 'unidades', 'afastamentos'].includes(t.tipo)) continue;
    const m = t.mapa, val = (l, k) => (k in m ? l[m[k]] : undefined);
    const doContexto = vinculoDe(t.nome + ' ' + d.nome.replace(/[_\-.]/g, ' '));
    const compContexto = competencia(t.nome) || competencia(d.nome);
    const temCargoProf = 'cargo' in m && t.dados.some(l => /prof|docent|pedagog|regente/.test(norm(l[m.cargo])));
    const tituloValor = norm(t.colunas[m.custo ?? m.salario]);
    for (const l of t.dados) {
      if (l.slice(0, 3).some(c => /^(sub)?total( geral)?\b|^soma\b/.test(norm(c)))) { totais++; continue; }
      const cargo = String(val(l, 'cargo') ?? '').trim();
      const unidade = String(val(l, 'unidade') ?? '').trim();
      const mat = String(val(l, 'matricula') ?? val(l, 'cpf') ?? val(l, 'nome') ?? '').trim();
      if (t.tipo === 'afastamentos') {
        const dias = num(val(l, 'dias'));
        afast.push({ motivo: String(val(l, 'motivo') ?? 'Não informado').trim() || 'Não informado', unidade, dias: dias || 0, pessoa: mat });
        continue;
      }
      if (soProf && temCargoProf && !/prof|docent|pedagog|regente/.test(norm(cargo))) { naoProf++; continue; }
      const vinculo = vinculoDe(val(l, 'vinculo')) || (String(val(l, 'vinculo') ?? '').trim() || doContexto || vinculoDe(cargo) || 'Não informado');
      let qtd = 1;
      if (t.tipo === 'unidades') { qtd = num(val(l, 'quantidade')); if (qtd === null || qtd < 0) continue; }
      const bruto = num(val(l, 'salario'));
      let enc = num(val(l, 'encargos'));
      let custo = num(val(l, 'custo'));
      if (custo === null && bruto !== null) {
        if (enc === null) custo = bruto * (1 + encargosPct / 100);
        else custo = /%/.test(t.colunas[m.encargos]) || (enc > 0 && enc <= 1) ? bruto * (1 + (enc <= 1 ? enc : enc / 100)) : bruto + enc;
      }
      if (custo !== null && custo < 0) { negativos++; custo = null; }
      /* em totais por grupo, o valor pode ser por professor ou do grupo inteiro */
      if (custo !== null && t.tipo === 'unidades' && /por (prof|docente|servidor)|medio|unitario|\/ ?prof/.test(tituloValor)) custo *= qtd;
      const comp = competencia(val(l, 'competencia')) || compContexto;
      const chave = mat ? [norm(mat), comp, vinculo, custo, norm(cargo), norm(unidade)].join('|') : null;
      if (chave && t.tipo === 'folha') { if (vistos.has(chave)) { repetidas++; continue; } vistos.add(chave); }
      if (custo === null) semValor++;
      if (vinculo === 'Não informado') semVinculo++;
      regs.push({ tipo: t.tipo, vinculo, unidade: unidade || 'Não informada', cargo, qtd, custo, comp, mat: norm(mat), origem: d.nome });
    }
  }
  /* a mesma linha de totais em dois documentos conta uma vez só; valores diferentes para o mesmo grupo geram aviso */
  const linhaDe = new Map(), grupoDe = new Map(), conflitos = new Set();
  let entreArquivos = 0;
  for (let i = 0; i < regs.length; i++) {
    const r = regs[i];
    if (r.tipo !== 'unidades') continue;
    const grupo = [r.vinculo, norm(r.unidade), norm(r.cargo), r.comp || ''].join('|'), linha = [grupo, r.qtd, r.custo].join('|');
    const outra = linhaDe.get(linha);
    if (outra !== undefined && outra !== r.origem) { if (r.custo === null) semValor--; if (r.vinculo === 'Não informado') semVinculo--; regs.splice(i--, 1); entreArquivos++; continue; }
    linhaDe.set(linha, r.origem);
    if (grupoDe.has(grupo) && grupoDe.get(grupo) !== r.origem) conflitos.add(`${r.unidade} (${r.vinculo})`);
    grupoDe.set(grupo, r.origem);
  }
  /* cadastro sem valor de quem já está na folha não conta de novo */
  const pagos = new Set(regs.filter(r => r.custo !== null && r.mat).map(r => r.mat + '|' + r.vinculo));
  for (let i = regs.length - 1; i >= 0; i--) { const r = regs[i]; if (r.tipo === 'folha' && r.custo === null && r.mat && pagos.has(r.mat + '|' + r.vinculo)) { regs.splice(i, 1); semValor--; } }
  /* com vários meses, cada vínculo entra só com o mês mais recente */
  const ultimo = {};
  for (const r of regs) if (r.comp) { const k = r.tipo + r.vinculo; if (!ultimo[k] || r.comp > ultimo[k]) ultimo[k] = r.comp; }
  let usados = regs.filter(r => !r.comp || r.comp === ultimo[r.tipo + r.vinculo]);
  const antigos = regs.length - usados.length;
  /* totais por grupo não somam em cima da folha individual do mesmo vínculo */
  const comFolha = new Set(usados.filter(r => r.tipo === 'folha').map(r => r.vinculo));
  const conferencia = usados.filter(r => r.tipo === 'unidades' && comFolha.has(r.vinculo));
  usados = usados.filter(r => !(r.tipo === 'unidades' && comFolha.has(r.vinculo)));

  const porVinculo = agrupar(usados, 'vinculo'), porUnidade = agrupar(usados, 'unidade');
  const motivos = new Map();
  for (const a of afast) { const x = motivos.get(a.motivo) || { nome: a.motivo, casos: 0, dias: 0 }; x.casos++; x.dias += a.dias; motivos.set(a.motivo, x); }

  if (entreArquivos) avisos.push(`${entreArquivos} linha(s) de totais iguais em mais de um arquivo foram contadas uma vez só.`);
  if (conflitos.size) avisos.push(`Atenção: ${[...conflitos].slice(0, 5).join(', ')}${conflitos.size > 5 ? ' e outros' : ''} aparece(m) em mais de um arquivo com valores diferentes, e os dois foram somados. Se um arquivo substitui o outro, o administrador precisa remover o antigo.`);
  if (antigos) avisos.push(`${antigos} linha(s) de meses anteriores ficaram fora do total: cada vínculo usa só o mês mais recente.`);
  if (repetidas) avisos.push(`${repetidas} linha(s) repetidas (mesma pessoa, mês e valor) foram contadas uma vez só.`);
  if (conferencia.length) {
    for (const v of new Set(conferencia.map(r => r.vinculo))) {
      const q = conferencia.filter(r => r.vinculo === v).reduce((a, r) => a + r.qtd, 0);
      const f = porVinculo.find(x => x.nome === v);
      avisos.push(`${v}: a planilha de totais informa ${q} professores e a folha individual tem ${f ? f.prof : 0}. Vale a folha; confira a diferença.`);
    }
  }
  if (semValor) avisos.push(`${semValor} linha(s) sem salário ou custo: entram na contagem de pessoas, não no valor.`);
  if (negativos) avisos.push(`${negativos} linha(s) com valor negativo: o valor foi desconsiderado.`);
  if (semVinculo) avisos.push(`${semVinculo} linha(s) sem vínculo identificado. Ajuste a coluna "Vínculo" na aba Arquivos.`);
  if (naoProf) avisos.push(`${naoProf} linha(s) de outros cargos ficaram fora (filtro "somente professores").`);
  if (totais) avisos.push(`${totais} linha(s) de total ou subtotal das planilhas foram ignoradas para não somar duas vezes.`);
  if (usados.some(r => r.custo !== null) && !encargosPct && docs.some(d => d.tabelas.some(t => (t.tipo === 'folha' || t.tipo === 'unidades') && 'salario' in t.mapa && !('encargos' in t.mapa) && !('custo' in t.mapa))))
    avisos.push('Há folha só com salário, sem encargos. Informe o percentual de encargos no Painel para o custo ficar completo.');

  return {
    porVinculo, porUnidade, avisos, registros: usados, todos: regs,
    afastamentos: [...motivos.values()].sort((a, b) => b.casos - a.casos),
    totalProf: porVinculo.reduce((a, v) => a + v.prof, 0),
    totalCusto: porVinculo.reduce((a, v) => a + v.custo, 0),
    competencias: [...new Set(usados.map(r => r.comp).filter(Boolean))].sort(),
    fiscal: fiscal(docs)
  };
}

g.Analise = { norm, num, campoDe, acharCabecalho, mapear, tipoDe, preparar, vinculoDe, competencia, fiscal, consolidar, conteudo, referencia, mesmoDocumento, agrupar, CAMPOS, NOMES, TIPOS };
})(typeof module !== 'undefined' ? module.exports : window);
