/* Interface: envio dos arquivos, painel, dados lidos, simulador e relatório. */
(function () {
'use strict';
const A = Analise;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = v => v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const nf = v => Math.round(v).toLocaleString('pt-BR');
const f1 = v => v.toFixed(1).replace('.', ',');

let docs = [], R = null, ocupado = false, fila = Promise.resolve(), geracao = 0;
const chaves = new Set();
let base_ = null;   /* null = modo local; senão { papel, sal, versao } */
const ehAdmin = () => !base_ || base_.papel === 'admin';
const op = { soProf: true, encargosPct: 0 };
const sim = { sp: 0, sa: 0, ef: null, act: null, conv: null, contado: false, rcl: null, dtp: null };
const ver = { d: 0, t: 0, pag: 0, busca: '' };
const prem = { ...Indicadores.PADRAO };
const PREMISSAS = [['profPorTurma', 'Professores por turma'], ['prazoAnos', 'Prazo da substituição (anos)'], ['metaConversao', 'Meta de conversão (%)'], ['idadeMulher', 'Aposentadoria: idade mulher'], ['idadeHomem', 'Aposentadoria: idade homem'], ['anosServico', 'Anos mínimos de serviço'], ['maxAte1', 'Máx. alunos/prof. 0–1 ano'], ['max2a3', 'Máx. alunos/prof. 2–3 anos'], ['max4a5', 'Máx. alunos/prof. 4–5 anos'], ['atendeCreche', 'Atendimento creche (%)'], ['atendePre', 'Atendimento pré-escola (%)'], ['fundebRec', 'Receita do Fundeb, 12 meses (R$)'], ['fundebProf', 'Gasto do Fundeb com profissionais (R$)']];
const indicadores = () => Indicadores.calcular(docs, prem, { encargosPct: op.encargosPct, base: { ...base(), contado: sim.contado } });

/* ---------- arquivos ---------- */
async function assinatura(f) {
  if (!crypto.subtle || f.size > 200 * 1024 * 1024) return f.name + f.size + f.lastModified;
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].join('.');
}
function receber(arquivos) {
  const lista = [...arquivos], g = geracao;
  fila = fila.then(async () => {
    if (g !== geracao) return;
    ocupado = true;
    for (let i = 0; i < lista.length; i++) {
      const f = lista[i];
      const aviso = t => { $('prog').textContent = `Lendo ${i + 1} de ${lista.length}: ${f.name} — ${t}`; };
      aviso('abrindo');
      try {
        const k = await assinatura(f);
        if (!base_ && chaves.has(k)) { docs.push({ nome: f.name, tabelas: [], notas: [], erro: 'Arquivo idêntico a outro já carregado: ignorado para não somar duas vezes.' }); continue; }
        const novos = await Leitor.ler(f, aviso);
        if (g !== geracao) return;
        chaves.add(k);
        for (const d of novos) d.tabelas.forEach(t => { t.arquivo = d.nome; A.preparar(t); });
        if (base_) {
          for (const d of novos) {
            if (d.erro) { docs.push(d); continue; }
            aviso('salvando na base');
            const limpo = await Nuvem.proteger(d, base_.sal);
            const marca = A.conteudo(limpo);
            const igual = docs.find(x => x.id && A.mesmoDocumento(x, limpo));
            if (igual) { docs.push({ nome: d.nome, tabelas: [], notas: [], erro: `Este conteúdo já está na base (arquivo "${igual.nome}"): não foi somado de novo.` }); continue; }
            limpo.id = await Nuvem.hex(marca ? marca + A.referencia(limpo) : k);
            const mesmoNome = docs.some(x => x.id && x.nome === d.nome && x.id !== limpo.id);
            const r = await Nuvem.pedir('adicionar', { doc: limpo });
            if (r.repetido) docs.push({ nome: d.nome, tabelas: [], notas: [], erro: 'Este conteúdo já está na base: não foi somado de novo.' });
            else if (mesmoNome) docs.push({ nome: d.nome, tabelas: [], notas: [], erro: 'Já havia um arquivo com este nome e conteúdo diferente. Os dois ficaram na base: se o novo substitui o antigo, peça ao admin para remover o antigo.' });
            if (!r.repetido) docs.push(limpo);
          }
          await sincronizar();
          await publicar();
        } else for (const d of novos) {
          const igual = !d.erro && docs.find(x => !x.erro && A.mesmoDocumento(x, d));
          docs.push(igual ? { nome: d.nome, tabelas: [], notas: [], erro: `Mesmo conteúdo de "${igual.nome}": não foi somado de novo.` } : d);
        }
      } catch (e) {
        docs.push({ nome: f.name, tabelas: [], notas: [], erro: e.message || 'Falha na leitura.' });
      }
      atualizar();
    }
    ocupado = false;
    const falhas = docs.filter(d => d.erro).length;
    $('prog').textContent = `Pronto: ${docs.length - falhas} arquivo(s) lido(s)` + (falhas ? `, ${falhas} com problema (veja abaixo).` : '.');
    atualizar();
  });
  return fila;
}

function desenharArquivos() {
  const ordem = docs.map((d, di) => ({ d, di, mes: d.erro ? '' : A.referencia(d) }))
    .sort((a, b) => !!b.d.erro - !!a.d.erro || b.mes.localeCompare(a.mes) || String(b.d.data || '').localeCompare(String(a.d.data || '')));
  $('lista').innerHTML = ordem.map(({ d, di, mes }) => `<div class="caixa">
    ${d.erro ? '' : `<p class="mut">${mes ? 'Referência: ' + mes.slice(5) + '/' + mes.slice(0, 4) : 'Sem mês de referência'}</p>`}
    <h3>${esc(d.nome)} ${ehAdmin() || !d.id ? `<button class="btn d sm" data-rm="${di}">${d.id || !base_ ? 'Remover' : 'Fechar aviso'}</button>` : ''}</h3>
    ${d.data ? `<p class="mut">Salvo em ${new Date(d.data).toLocaleString('pt-BR')} por ${esc(d.por || '')}</p>` : ''}
    ${d.erro ? `<p class="erro">${esc(d.erro)}</p>` : ''}
    ${(d.notas || []).map(n => `<div class="nota">${esc(n)}</div>`).join('')}
    ${!d.erro && !d.tabelas.length ? `<p class="mut">${d.texto?.trim() ? 'Texto lido (' + nf(d.texto.length) + ' caracteres), sem tabela. Valores fiscais citados no texto aparecem no Simulador.' : 'Nada legível encontrado neste arquivo.'}</p>` : ''}
    ${d.tabelas.map((t, ti) => `<div style="margin-top:10px">
      <b>${esc(t.nome)}</b> <span class="mut">— ${nf(t.dados.length)} linhas, ${t.colunas.length} colunas</span>
      <div class="campos"><label class="c">Tipo da tabela<select data-tipo="${di}.${ti}"${ehAdmin() ? '' : ' disabled'}>${Object.entries(A.TIPOS).map(([k, v]) => `<option value="${k}"${t.tipo === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label></div>
      <details><summary>Conferir colunas reconhecidas (${Object.keys(t.mapa).length})</summary>
        <div class="campos"><label class="c">Linha dos títulos<input type="number" min="0" max="${t.linhas.length}" value="${t.cabecalho + 1}" data-cab="${di}.${ti}"${ehAdmin() ? '' : ' disabled'}></label>
        ${A.CAMPOS.map(([k, nome]) => `<label class="c">${nome}<select data-mapa="${di}.${ti}.${k}"${ehAdmin() ? '' : ' disabled'}><option value="">—</option>${t.colunas.map((c, i) => `<option value="${i}"${t.mapa[k] === i ? ' selected' : ''}>${esc(c.slice(0, 40))}</option>`).join('')}</select></label>`).join('')}</div>
      </details></div>`).join('')}
  </div>`).join('');
}

/* ---------- painel ---------- */
const tabela = (cab, linhas, nums = []) => `<div class="rolar"><table><tr>${cab.map((c, i) => `<th${nums.includes(i) ? ' class="n"' : ''}>${esc(c)}</th>`).join('')}</tr>${linhas.map(l => `<tr>${l.map((c, i) => `<td${nums.includes(i) ? ' class="n"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</table></div>`;
const vazio = '<div class="caixa">Envie os documentos na aba <b>Arquivos</b> para ver os dados aqui.</div>';

function blocos() {
  const max = Math.max(1, ...R.porVinculo.map(v => v.prof));
  return `<div class="kp">
    <div><b>${nf(R.totalProf)}</b><span>Professores encontrados</span></div>
    <div><b>${brl(R.totalCusto)}</b><span>Custo mensal somado</span></div>
    <div><b>${nf(R.porUnidade.filter(u => u.nome !== 'Não informada').length)}</b><span>Unidades</span></div>
    <div><b>${esc(R.competencias.map(c => c.slice(5) + '/' + c.slice(0, 4)).join(', ') || 'não informada')}</b><span>Competência usada</span></div>
  </div>
  <h2>Por vínculo</h2>${R.porVinculo.length ? tabela(['Vínculo', 'Professores', 'Custo mensal', 'Média por professor', ''], R.porVinculo.map(v => [esc(v.nome), nf(v.prof), brl(v.custo), brl(v.medio), `<div class="bar" style="width:${v.prof / max * 160}px"></div>`]), [1, 2, 3]) : '<p class="mut">Nenhuma tabela de folha ou de unidades reconhecida. Confira o tipo da tabela na aba Arquivos.</p>'}
  <h2>Por unidade</h2>${R.porUnidade.length ? tabela(['Unidade', 'Professores', 'Custo mensal', 'Média por professor'], R.porUnidade.map(v => [esc(v.nome), nf(v.prof), brl(v.custo), brl(v.medio)]), [1, 2, 3]) : '<p class="mut">Sem dados.</p>'}
  ${R.afastamentos.length ? `<h2>Afastamentos</h2>` + tabela(['Motivo', 'Registros', 'Dias'], R.afastamentos.map(v => [esc(v.nome), nf(v.casos), nf(v.dias)]), [1, 2]) : ''}
  <h2>Conferência dos dados</h2>${R.avisos.map(a => `<div class="nota">${esc(a)}</div>`).join('') || '<p class="mut">Nenhum ponto de atenção.</p>'}
  ${docs.filter(d => d.erro).map(d => `<div class="nota"><b>${esc(d.nome)}</b> ficou fora: ${esc(d.erro)}</div>`).join('')}`;
}

function desenharPainel() {
  if (!docs.length) { $('painel').innerHTML = vazio; return; }
  BI.desenhar($('painel'), { docs, R, op, cenario: cenario(), oculta: sensivel });
}

/* ---------- dados lidos (qualquer planilha, mesmo fora do tema) ---------- */
const sensivel = t => t.colunas.map((c, i) => ['nome', 'matricula', 'cpf'].some(k => t.mapa[k] === i) || /cpf|\brg\b|matric|nome|e-?mail|telefone|endereco|nascimento|conta|\bpix\b/.test(A.norm(c)) && !/nome (da |do )?(unidade|escola|cei|cargo)/.test(A.norm(c)));
const mascarar = v => String(v ?? '').replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '•••.•••.•••-••');
const celula = (v, oculto) => oculto && String(v ?? '') !== '' ? '•••' : mascarar(v);
const todas = () => docs.flatMap((d, di) => d.tabelas.map((t, ti) => ({ d, t, di, ti })));

function resumoColunas(t, ocultas) {
  return t.colunas.map((c, i) => {
    let preench = 0, n = 0, soma = 0, min = Infinity, max = -Infinity;
    const dist = new Set();
    for (const l of t.dados) {
      const v = l[i];
      if (String(v ?? '') === '') continue;
      preench++; dist.add(v);
      const x = A.num(v);
      if (x !== null) { n++; soma += x; if (x < min) min = x; if (x > max) max = x; }
    }
    const numerica = !ocultas[i] && n > 0 && n >= preench * .9 && !/matric|cpf|codigo|^cod\b|ano|mes|competencia|data/.test(A.norm(c));
    const d = x => x.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
    return [esc(c), nf(preench), nf(dist.size), numerica ? d(soma) : '—', numerica ? d(soma / n) : '—', numerica ? d(min) : '—', numerica ? d(max) : '—'];
  });
}

function desenharDados() {
  const lista = todas();
  if (!lista.length) { $('dados').innerHTML = vazio; return; }
  const atual = lista.find(x => x.di === ver.d && x.ti === ver.t) || lista[0];
  ver.d = atual.di; ver.t = atual.ti;
  $('dados').innerHTML = `<div class="campos"><label class="c">Tabela<select id="qual">${lista.map(x => `<option value="${x.di}.${x.ti}"${x === atual ? ' selected' : ''}>${esc(x.d.nome + ' › ' + x.t.nome)}</option>`).join('')}</select></label>
    <label class="c">Buscar nesta tabela<input type="search" id="busca" value="${esc(ver.busca)}"></label></div>
    <h2>Resumo de cada coluna</h2>${tabela(['Coluna', 'Preenchidas', 'Diferentes', 'Soma', 'Média', 'Menor', 'Maior'], resumoColunas(atual.t, sensivel(atual.t)), [1, 2, 3, 4, 5, 6])}
    <h2>Linhas</h2><div id="linhas"></div>`;
  desenharLinhas();
}
function desenharLinhas() {
  const atual = todas().find(x => x.di === ver.d && x.ti === ver.t);
  if (!atual) return;
  const t = atual.t, oc = sensivel(t), q = A.norm(ver.busca);
  const achadas = q ? t.dados.filter(l => A.norm(l.map((v, i) => celula(v, oc[i])).join(' ')).includes(q)) : t.dados;
  const pags = Math.max(1, Math.ceil(achadas.length / 100));
  ver.pag = Math.min(Math.max(ver.pag, 0), pags - 1);
  $('linhas').innerHTML = tabela(t.colunas, achadas.slice(ver.pag * 100, ver.pag * 100 + 100).map(l => t.colunas.map((_, i) => esc(celula(l[i], oc[i]))))) +
    `<p class="linha"><button class="btn d sm" data-pag="-1">Anterior</button><span>Página ${ver.pag + 1} de ${pags} — ${nf(achadas.length)} linhas</span><button class="btn d sm" data-pag="1">Próxima</button></p>
     <p class="mut">Nomes, matrículas, CPF e contatos ficam ocultos.</p>`;
}

/* ---------- simulador ---------- */
const BANDAS = [[0, 48.6, 'Regular', '#15803d', 'Sem restrição da LRF.'], [48.6, 51.3, 'Em alerta', '#b45309', 'O Tribunal de Contas emite alerta (LRF, art. 59).'], [51.3, 54, 'Limite prudencial', '#c2410c', 'LRF, art. 22: restrições a aumento, criação de cargo e provimento, com exceções legais.'], [54, 1e9, 'Acima do limite máximo', '#b91c1c', 'LRF, art. 23: o excesso deve ser eliminado em dois quadrimestres.']];
const vinc = n => R.porVinculo.find(v => v.nome === n) || { prof: 0, medio: null };
let oficial = null;   /* receita e despesa de pessoal vindas do Tesouro Nacional */
/* cruza o que os documentos dizem com o que o município declarou */
function conferir() {
  const linhas = [];
  if (!oficial) return linhas;
  for (const [k, nome] of [['rcl', 'Receita Corrente Líquida'], ['dtp', 'Despesa com pessoal']]) {
    const doc = R.fiscal[k][0]?.valor;
    if (!doc) continue;
    const dif = (doc - oficial[k]) / oficial[k] * 100;
    linhas.push(Math.abs(dif) <= 1 ? `${nome}: o documento confere com o Tesouro.` : `${nome}: o documento informa ${brl(doc)} e o Tesouro ${brl(oficial[k])} (diferença de ${f1(dif)}%). Confira o período e a origem.`);
  }
  const folha = R.porVinculo.filter(v => v.nome !== 'Conveniado').reduce((a, v) => a + v.custo, 0) * 13.33;
  if (folha) linhas.push(folha > oficial.dtp ? `Atenção: a folha enviada, projetada em um ano (${brl(folha)}), é maior que toda a despesa de pessoal do município. Há erro ou duplicidade nos documentos.` : `A folha enviada, sem conveniados, projeta ${brl(folha)} por ano: ${f1(folha / oficial.dtp * 100)}% da despesa de pessoal do município.`);
  return linhas;
}
function base() {
  const ef = vinc('Efetivo'), act = vinc('ACT / temporário'), conv = vinc('Conveniado');
  return {
    nAct: act.prof, nConv: conv.prof,
    ef: sim.ef ?? (ef.medio ? Math.round(ef.medio) : null),
    act: sim.act ?? (act.medio ? Math.round(act.medio) : null),
    conv: sim.conv ?? (conv.medio ? Math.round(conv.medio) : null),
    rcl: sim.rcl ?? oficial?.rcl ?? R.fiscal.rcl[0]?.valor ?? null,
    dtp: sim.dtp ?? oficial?.dtp ?? R.fiscal.dtp[0]?.valor ?? null,
    fonte: oficial && (sim.rcl ?? oficial.rcl) === oficial.rcl && (sim.dtp ?? oficial.dtp) === oficial.dtp ? `Receita e despesa de pessoal: Tesouro Nacional (Siconfi), RGF do Poder Executivo de Criciúma, ${oficial.periodo}, 12 meses.` : '',
    conferencia: conferir()
  };
}
function cenario(b = base()) {
  const faltam = [];
  if (!b.rcl) faltam.push('Receita Corrente Líquida (12 meses)');
  if (!b.dtp) faltam.push('Despesa total com pessoal (12 meses)');
  const n = Math.round(b.nConv * sim.sp / 100), na = Math.round(b.nAct * sim.sa / 100);
  if ((n || na) && !b.ef) faltam.push('custo mensal do professor efetivo');
  if (na && b.act === null) faltam.push('custo mensal do ACT');
  if (n && sim.contado && b.conv === null) faltam.push('custo mensal do conveniado');
  if (faltam.length) return { b, faltam };
  const addC = n * ((b.ef || 0) - (sim.contado ? b.conv || 0 : 0)) * 12;
  const addA = na * ((b.ef || 0) - (b.act || 0)) * 12;
  const add = addC + addA, pct = (b.dtp + add) / b.rcl * 100;
  const banda = BANDAS.find(x => pct >= x[0] && pct < x[1]);
  const memoria = `MEMÓRIA DE CÁLCULO
Conveniados assumidos: ${nf(n)} (${sim.sp}% de ${nf(b.nConv)})
  ${nf(n)} × ${sim.contado ? `(${brl(b.ef)} − ${brl(b.conv)})` : brl(b.ef)} × 12 = ${brl(addC)}
ACTs trocados por efetivos: ${nf(na)} (${sim.sa}% de ${nf(b.nAct)})
  ${nf(na)} × (${brl(b.ef)} − ${brl(b.act)}) × 12 = ${brl(addA)}
Nova despesa de pessoal = ${brl(b.dtp)} + ${brl(add)} = ${brl(b.dtp + add)}
Percentual = ${brl(b.dtp + add)} ÷ RCL ${brl(b.rcl)} = ${f1(pct)}%
Premissa: a despesa com conveniados ${sim.contado ? 'JÁ está' : 'NÃO está'} contada na despesa de pessoal atual.`;
  return { b, n, na, add, pct, banda, p0: b.dtp / b.rcl * 100, memoria, margem: (51.3 - pct) / 100 * b.rcl };
}
function resultado(c = cenario()) {
  if (c.faltam) return `<div class="nota">Para calcular, preencha: <b>${c.faltam.join(', ')}</b>.</div>`;
  return `<div class="caixa"><p><span class="faixa" style="background:${c.banda[3]}">${c.banda[2]}</span> <b>${f1(c.pct)}%</b> da receita vai para pessoal (hoje: ${f1(c.p0)}%).</p>
    <p style="margin-top:8px">${c.banda[4]}</p>
    <p style="margin-top:8px">Acréscimo anual: <b>${brl(c.add)}</b>. ${c.margem >= 0 ? `Ainda cabem <b>${brl(c.margem)}</b> por ano antes do limite prudencial.` : `Passa do limite prudencial em <b>${brl(-c.margem)}</b> por ano.`}</p></div>
    ${c.b.fonte ? `<p class="mut">${esc(c.b.fonte)}</p>` : ''}${(c.b.conferencia || []).map(t => `<div class="nota">${esc(t)}</div>`).join('')}
    <div class="calc">${esc(c.memoria)}</div>`;
}
function desenharSim() {
  if (!docs.length) { $('simulador').innerHTML = vazio; return; }
  const b = base();
  const campo = (k, rotulo) => `<label class="c">${rotulo}<input type="text" inputmode="decimal" data-sim="${k}" value="${b[k] == null ? '' : b[k].toLocaleString('pt-BR')}"></label>`;
  const fontes = (k, nome) => R.fiscal[k].length ? `<p class="mut">${nome} encontrada em: ${R.fiscal[k].map(a => `<button class="btn d sm" data-fiscal="${k}" data-v="${a.valor}" title="${esc(a.linha)}">${brl(a.valor)} · ${esc(a.fonte)}</button>`).join(' ')}</p>` : `<p class="mut">${nome}: não encontrei nos documentos; digite o valor.</p>`;
  $('simulador').innerHTML = `<div class="duas"><div class="caixa">
    <label class="c">Conveniados assumidos pela Prefeitura: <b id="vp">${sim.sp}% de ${nf(b.nConv)}</b><input type="range" id="sp" min="0" max="100" value="${sim.sp}"></label>
    <label class="c">ACTs trocados por efetivos: <b id="va">${sim.sa}% de ${nf(b.nAct)}</b><input type="range" id="sa" min="0" max="100" value="${sim.sa}"></label>
    <div class="campos">${campo('ef', 'Custo mensal do efetivo (R$)')}${campo('act', 'Custo mensal do ACT (R$)')}${campo('conv', 'Custo mensal do conveniado (R$)')}</div>
    <label style="font-size:14px"><input type="checkbox" id="contado"${sim.contado ? ' checked' : ''}> A despesa com conveniados já está na despesa de pessoal</label>
  </div><div class="caixa"><div class="campos">${campo('rcl', 'Receita Corrente Líquida, 12 meses (R$)')}${campo('dtp', 'Despesa com pessoal, 12 meses (R$)')}</div>${fontes('rcl', 'Receita')}${fontes('dtp', 'Despesa')}
    <p class="mut">Confira sempre com o Relatório de Gestão Fiscal.</p></div></div>
  <div id="res">${resultado()}</div>`;
}

/* ---------- indicadores do TCE ---------- */
function blocoIndicadores(lista) {
  let grupo = '';
  return lista.map(i => {
    const cab = i.grupo !== grupo ? `<h2>${esc(grupo = i.grupo)}</h2>` : '';
    return cab + `<div class="caixa"><h3>${esc(i.titulo)} <span class="estado ${i.falta ? 'falta' : 'ok'}">${i.falta ? 'Falta dado' : 'Calculado'}</span></h3>
      ${i.resumo ? `<p>${esc(i.resumo)}</p>` : ''}
      ${i.linhas.length ? tabela(i.colunas, i.linhas.map(l => l.map(esc))) : i.falta ? '' : '<p class="mut">Nenhum caso encontrado nos arquivos.</p>'}
      ${i.falta ? `<p class="mut">${esc(i.falta)}${i.modelo ? ` <button class="btn d sm nao-imprimir" data-modelo="${i.modelo}">Baixar modelo</button>` : ''}</p>` : ''}
      ${i.nota ? `<p class="mut">${esc(i.nota)}</p>` : ''}</div>`;
  }).join('');
}
function desenharInd() {
  if (!docs.length) { $('indicadores').innerHTML = vazio; return; }
  const lista = indicadores(), aberto = $('indicadores').querySelector('details')?.open;
  $('indicadores').innerHTML = `<div class="kp"><div><b>${lista.filter(i => !i.falta).length} de ${lista.length}</b><span>Indicadores calculados</span></div></div>
    <details class="caixa nao-imprimir"${aberto ? ' open' : ''}><summary>Premissas (ajuste conforme as regras do município)</summary><div class="campos">${PREMISSAS.map(([k, r]) => `<label class="c">${r}<input type="text" inputmode="decimal" data-prem="${k}" value="${prem[k] == null ? '' : prem[k].toLocaleString('pt-BR')}"></label>`).join('')}</div></details>
    ${blocoIndicadores(lista)}`;
}
function baixarModelo(nome) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + Indicadores.MODELOS[nome].join('\n') + '\n'], { type: 'text/csv' }));
  a.download = 'modelo_' + nome + '.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------- visão geral: simulador e todos os painéis ---------- */
let publicado = null;
const resumoAtual = () => {
  if (!docs.some(d => !d.erro)) return null;
  const b = base();
  return Visao.resumir(R, indicadores(), { ...b, contado: sim.contado });
};
/* sem login usa o que o operador publicou; operando (ou em modo local) usa a leitura deste navegador */
const fonte = () => publico ? publicado : resumoAtual();
function desenharGeral() {
  const p = fonte(), el = $('geral');
  if (!p) { el.innerHTML = (window.PLANO || '') + '<div class="caixa">Ainda não há dados publicados. Assim que o operador adicionar os documentos, os painéis aparecem aqui.</div>'; return; }
  const b = p.base, nAct = b.nAct, nConv = b.nConv;
  el.innerHTML = `${window.PLANO || ''}${p.data ? `<p class="mut">Atualizado em ${new Date(p.data).toLocaleString('pt-BR')}</p>` : ''}
    <h2>Simulador</h2><div class="duas"><div class="caixa">
      <label class="c">Conveniados assumidos pela Prefeitura: <b id="gvp">${sim.sp}% de ${nf(nConv)}</b><input type="range" id="gsp" min="0" max="100" value="${sim.sp}"></label>
      <label class="c">ACTs trocados por efetivos: <b id="gva">${sim.sa}% de ${nf(nAct)}</b><input type="range" id="gsa" min="0" max="100" value="${sim.sa}"></label>
      <p class="mut">Mova os controles: o limite da LRF abaixo acompanha.</p>
    </div><div id="gres">${resultado(cenario(b))}</div></div>
    <h2>Painéis</h2><div id="gbi"></div>
    <h2>Indicadores do plano de ação</h2><div id="gind">${blocoIndicadores(p.indicadores.map(i => ({ ...i, modelo: null })))}</div>`;
  desenharGeralBI(p);
}
function desenharGeralBI(p) {
  BI.desenhar($('gbi'), { docs: [], R: { registros: p.registros, todos: p.todos, afastamentos: p.afastamentos, avisos: [] }, op, cenario: cenario(p.base), oculta: sensivel, publico: true });
}
async function publicar() {
  const p = resumoAtual();
  if (base_ && p) await Nuvem.pedir('publicar', { painel: p });
}

/* ---------- relatório ---------- */
function desenharRel() {
  if (!docs.length) { $('relatorio').innerHTML = vazio; return; }
  $('relatorio').innerHTML = `<div class="linha nao-imprimir"><button class="btn" id="xlsx">Baixar Excel</button><button class="btn d" id="pdf">Imprimir / salvar em PDF</button></div>
    <h2>Relatório executivo</h2><p class="mut">Gerado em ${new Date().toLocaleDateString('pt-BR')} a partir de ${docs.filter(d => !d.erro).length} arquivo(s). Não constitui parecer contábil ou jurídico.</p>
    ${blocos()}<h2>Cenário simulado</h2>${resultado()}${blocoIndicadores(indicadores())}
    <h2>Arquivos considerados</h2>${tabela(['Arquivo', 'Situação'], docs.map(d => [esc(d.nome), esc(d.erro || `${d.tabelas.length} tabela(s) lida(s)`)]))}`;
}
async function exportar() {
  if (!window.XLSX) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/xlsx.full.min.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  const wb = XLSX.utils.book_new();
  const aba = (nome, linhas) => { const ws = XLSX.utils.aoa_to_sheet(linhas); ws['!cols'] = (linhas[0] || []).map((_, i) => ({ wch: i ? 20 : 45 })); XLSX.utils.book_append_sheet(wb, ws, nome); };
  const grupo = v => [['Nome', 'Professores', 'Custo mensal', 'Média por professor'], ...v.map(x => [x.nome, x.prof, Math.round(x.custo * 100) / 100, x.medio == null ? '' : Math.round(x.medio * 100) / 100])];
  const c = cenario();
  aba('Resumo', [['Indicador', 'Valor'], ['Professores', R.totalProf], ['Custo mensal', R.totalCusto], ['Competência', R.competencias.join(', ')], ['Receita Corrente Líquida', c.b.rcl ?? ''], ['Despesa com pessoal', c.b.dtp ?? ''], ...(c.faltam ? [] : [['Cenário: % da receita', Number(c.pct.toFixed(2))], ['Cenário: faixa da LRF', c.banda[2]], ['Cenário: acréscimo anual', c.add]])]);
  aba('Por vínculo', grupo(R.porVinculo));
  aba('Por unidade', grupo(R.porUnidade));
  if (R.afastamentos.length) aba('Afastamentos', [['Motivo', 'Registros', 'Dias'], ...R.afastamentos.map(a => [a.nome, a.casos, a.dias])]);
  aba('Conferência', [['Ponto de atenção'], ...R.avisos.map(a => [a])]);
  aba('Arquivos', [['Arquivo', 'Situação'], ...docs.map(d => [d.nome, d.erro || d.tabelas.length + ' tabela(s)'])]);
  if (!c.faltam) aba('Memória de cálculo', c.memoria.split('\n').map(l => [l]));
  indicadores().forEach(i => aba((i.id[0].toUpperCase() + i.id.slice(1)).slice(0, 31), [[i.titulo], ...(i.resumo ? [[i.resumo]] : []), ...(i.linhas.length ? [i.colunas, ...i.linhas] : [[i.falta || 'Nenhum caso encontrado']]), ...(i.nota ? [[i.nota]] : [])]));
  XLSX.writeFile(wb, 'educaplan-dados.xlsx');
}

/* ---------- ligação ---------- */
const DESENHOS = { acoes: () => ACOES.desenhar(), usuarios: () => desenharUsuarios().catch(e => { $('usuarios').textContent = e.message; }), geral: desenharGeral, arquivos: desenharArquivos, painel: desenharPainel, indicadores: desenharInd, dados: desenharDados, simulador: desenharSim, relatorio: desenharRel };
let aba = 'geral', publico = false;
function atualizar() {
  R = A.consolidar(docs, op);
  if (aba !== 'arquivos') desenharArquivos();
  DESENHOS[aba]();
}
function abrir(a) {
  aba = a;
  for (const k in DESENHOS) $(k).hidden = k !== a;
  document.querySelectorAll('#abas button').forEach(b => b.classList.toggle('on', b.dataset.a === a));
  DESENHOS[a]();
}
$('abas').onclick = e => e.target.dataset.a && abrir(e.target.dataset.a);
$('arq').onchange = e => { receber(e.target.files); e.target.value = ''; };
for (const ev of ['dragover', 'dragleave', 'drop']) document.addEventListener(ev, e => {
  e.preventDefault();
  if (publico) return;
  $('solta').classList.toggle('sobre', ev === 'dragover');
  if (ev === 'drop' && e.dataTransfer.files.length) { abrir('arquivos'); receber(e.dataTransfer.files); }
});
$('limpar').onclick = async () => {
  if (!ehAdmin()) return;
  if (base_) {
    if (!confirm('Apagar TODOS os documentos da base, para todo mundo?')) return;
    try { await Nuvem.pedir('limpar', {}); docs = []; chaves.clear(); BI.limpar(); await sincronizar(); } catch (e) { alert(e.message); }
    return;
  }
  geracao++; BI.limpar(); docs = []; chaves.clear(); ocupado = false; fila = Promise.resolve();
  Object.assign(prem, Indicadores.PADRAO);
  Object.assign(sim, { sp: 0, sa: 0, ef: null, act: null, conv: null, contado: false, rcl: null, dtp: null });
  $('prog').textContent = ''; abrir('arquivos'); atualizar();
};
const alvo = s => { const [d, t, k] = s.split('.'); return [docs[d].tabelas[t], k]; };
document.addEventListener('change', e => {
  const x = e.target, ds = x.dataset;
  if (ds.conta) mudarConta({ id: ds.conta, papel: x.value });
  else if (ds.filtro || ds.meu) { BI.escolher(ds, x.value); aba === 'geral' ? desenharGeralBI(fonte()) : desenharPainel(); }
  else if (ds.tipo) { alvo(ds.tipo)[0].tipo = x.value; atualizar(); guardar(ds.tipo); }
  else if (ds.mapa) { const [t, k] = alvo(ds.mapa); if (x.value === '') delete t.mapa[k]; else t.mapa[k] = +x.value; t.tipo = A.tipoDe(t.mapa); atualizar(); guardar(ds.mapa);  }
  else if (ds.cab) { const t = alvo(ds.cab)[0]; t.cabecalho = Math.min(Math.max(+x.value - 1, -1), t.linhas.length - 1); delete t.mapa; delete t.tipo; A.preparar(t); atualizar(); guardar(ds.cab); }
  else if (ds.prem) { const n = A.num(x.value); prem[ds.prem] = n === null || n < 0 ? Indicadores.PADRAO[ds.prem] : n; desenharInd(); }
  else if (ds.sim) { sim[ds.sim] = A.num(x.value); desenharSim(); }
  else if (x.id === 'soProf') { op.soProf = x.value === '1'; atualizar(); }
  else if (x.id === 'enc') { op.encargosPct = Math.min(Math.max(+x.value || 0, 0), 100); atualizar(); }
  else if (x.id === 'contado') { sim.contado = x.checked; desenharSim(); }
  else if (x.id === 'qual') { [ver.d, ver.t] = x.value.split('.').map(Number); ver.pag = 0; ver.busca = ''; desenharDados(); }
});
document.addEventListener('input', e => {
  const x = e.target;
  if (x.id === 'gsp' || x.id === 'gsa') {
    sim[x.id.slice(1)] = +x.value;
    const p = fonte(), c = cenario(p.base);
    $('gvp').textContent = `${sim.sp}% de ${nf(p.base.nConv)}`; $('gva').textContent = `${sim.sa}% de ${nf(p.base.nAct)}`;
    $('gres').innerHTML = resultado(c); desenharGeralBI(p);
  } else if (x.id === 'sp' || x.id === 'sa') {
    sim[x.id] = +x.value;
    const b = base();
    $('vp').textContent = `${sim.sp}% de ${nf(b.nConv)}`; $('va').textContent = `${sim.sa}% de ${nf(b.nAct)}`;
    $('res').innerHTML = resultado();
  } else if (x.id === 'busca') { ver.busca = x.value; ver.pag = 0; desenharLinhas(); }
});
document.addEventListener('click', e => {
  const x = e.target.closest('button');
  if (!x) return;
  const ds = x.dataset;
  if (ds.nova) { const nova = prompt('Nova senha para esta conta (mínimo 8 caracteres):'); if (nova) mudarConta({ id: ds.nova, nova }); }
  else if (ds.excluir) { if (confirm('Excluir a conta de ' + ds.quem + '?')) mudarConta({ id: ds.excluir, remover: true }); }
  else if (ds.modelo) baixarModelo(ds.modelo);
  else if (ds.bi) { BI.clicar(ds.bi, ds.v); aba === 'geral' ? desenharGeralBI(fonte()) : desenharPainel(); }
  else if (ds.rm) {
    if (ocupado) return;
    const d = docs[+ds.rm];
    if (base_ && d.id) { if (ehAdmin() && confirm('Remover "' + d.nome + '" da base?')) Nuvem.pedir('remover', { id: d.id }).then(sincronizar).then(publicar).catch(e => alert(e.message)); }
    else { docs.splice(+ds.rm, 1); chaves.clear(); atualizar(); }
  }
  else if (ds.pag) { ver.pag += +ds.pag; desenharLinhas(); }
  else if (ds.fiscal) { sim[ds.fiscal] = +ds.v; desenharSim(); }
  else if (x.id === 'pdf') window.print();
  else if (x.id === 'xlsx') exportar();
});

/* ---------- exemplo fictício, passando pelo mesmo leitor ---------- */
$('exemplo').onclick = () => {
  const csv = (nome, l) => new File([l.map(x => x.join(';')).join('\n')], nome);
  const folha = [['Matrícula', 'Nome', 'Cargo', 'Vínculo', 'Unidade', 'Competência', 'Salário bruto', 'Encargos']];
  for (let i = 1; i <= 120; i++) {
    const act = i > 70, s = act ? 4600 + i % 5 * 90 : 5900 + i % 7 * 120;
    folha.push([1000 + i, 'Pessoa fictícia ' + i, 'Professor', act ? 'ACT' : 'Efetivo', 'CEI ' + String(i % 8 + 1).padStart(2, '0') + ' (fictício)', '11/2026', s.toFixed(2).replace('.', ','), (s * .24).toFixed(2).replace('.', ',')]);
  }
  const conv = [['CEI', 'Vínculo', 'Quantidade de professores', 'Custo médio por professor']];
  for (let i = 9; i <= 20; i++) conv.push(['CEI ' + String(i).padStart(2, '0') + ' (fictício)', 'Afasc', 12 + i % 4, '6400,00']);
  const rgf = [['Demonstrativo fictício', 'Valor'], ['Receita Corrente Líquida', '920.000.000,00'], ['Despesa total com pessoal', '437.000.000,00']];
  const cei = i => 'CEI ' + String(i).padStart(2, '0') + ' (fictício)', dia = (d, m, a) => [d, m, a].map((x, i) => String(x).padStart(i < 2 ? 2 : 4, '0')).join('/');
  const serv = [['Matrícula', 'Cargo', 'Vínculo', 'Sexo', 'Data de nascimento', 'Data de admissão']];
  for (let i = 1; i <= 70; i++) serv.push([1000 + i, 'Professor', 'Efetivo', i % 6 ? 'F' : 'M', dia(10, i % 12 + 1, 1962 + i % 30), dia(1, 3, 2000 + i % 20)]);
  const turmas = [['Unidade', 'Turma', 'Faixa etária', 'Alunos', 'Professores', 'Auxiliares', 'Capacidade']];
  for (let i = 1; i <= 20; i++) ['0 a 1 ano', '2 a 3 anos', '4 a 5 anos'].forEach((f, k) => turmas.push([cei(i), 'Turma ' + (k + 1), f, [12, 18, 22][k] + i % 5, 1, k < 2 ? 1 : 0, [15, 22, 25][k]]));
  const des = [['Matrícula', 'Unidade', 'Vínculo', 'Data de desligamento', 'Motivo do desligamento']];
  for (let i = 1; i <= 30; i++) des.push([3000 + i, cei(i % 9 + 1), i % 6 ? 'ACT' : 'Efetivo', dia(15, i % 11 + 1, 2026), i % 6 ? 'Fim de contrato' : 'Exoneração a pedido']);
  const afa = [['Matrícula', 'Unidade', 'Motivo', 'Data de início', 'Dias']];
  for (let i = 1; i <= 48; i++) afa.push([1000 + i, cei(i % 8 + 1), ['Atestado médico', 'Licença maternidade', 'Atestado médico', 'Licença prêmio'][i % 4], dia(5, i % 11 + 1, 2026), [10, 120, 15, 90][i % 4]]);
  const fila = [['Bairro', 'Faixa etária', 'Quantidade']];
  ['Bairro Norte', 'Bairro Sul', 'Bairro Centro', 'Bairro Leste'].forEach((b, i) => fila.push([b, '0 a 3', 90 - i * 17], [b, '4 a 5', 20 - i * 4]));
  const nasc = [['Ano', 'Nascidos vivos']];
  for (let a = 2018; a <= 2025; a++) nasc.push([a, 1480 - (a - 2018) * 22]);
  rgf.push(['Receitas do Fundeb', '180.000.000,00'], ['Fundeb: remuneração dos profissionais', '133.000.000,00']);
  receber([csv('exemplo_folha_11-2026.csv', folha), csv('exemplo_conveniados.csv', conv), csv('exemplo_rgf.csv', rgf), csv('exemplo_servidores.csv', serv), csv('exemplo_turmas.csv', turmas), csv('exemplo_desligamentos.csv', des), csv('exemplo_afastamentos.csv', afa), csv('exemplo_fila_espera.csv', fila), csv('exemplo_nascimentos.csv', nasc)]);
};

/* ---------- base compartilhada ---------- */
function guardar(ref) {
  if (!base_) return;
  const [di, ti] = ref.split('.').map(Number), d = docs[di], t = d?.tabelas[ti];
  if (d?.id) Nuvem.pedir('ajustar', { id: d.id, tabela: ti, tipo: t.tipo, mapa: t.mapa, cabecalho: t.cabecalho }).then(r => { base_.versao = r.versao; return publicar(); }).catch(e => alert(e.message));
}
async function sincronizar() {
  const j = await Nuvem.pedir('lista');
  base_.versao = j.versao;
  for (const d of j.docs) d.tabelas.forEach(t => { t.arquivo = d.nome; t.mapa = Object.assign({}, t.mapa); A.preparar(t); });
  docs = [...j.docs, ...docs.filter(d => !d.id && d.erro)];
  atualizar();
  const n = j.docs.length;
  $('contagem').textContent = `${n} documento(s) na base · atualizado às ${new Date().toLocaleTimeString('pt-BR')}`;
}
const PAPEIS = { pendente: 'Aguardando liberação', leitor: 'Leitor (só o painel)', operador: 'Operador (envia documentos)', admin: 'Administrador' };
function porta(estado, modo = estado.pronto ? 'entrar' : 'configurar') {
  const campo = (rotulo, nome, tipo, extra = '') => `<label class="c">${rotulo}<input type="${tipo}" name="${nome}" required ${extra}></label>`;
  const conta = modo !== 'entrar';
  $('porta').hidden = false;
  $('porta').innerHTML = `<form class="caixa" id="formPorta"><h3>${{ configurar: 'Primeiro acesso: cadastro do administrador', cadastrar: 'Criar minha conta', entrar: 'Entrar no sistema' }[modo]}</h3>
    ${modo === 'configurar' ? campo('Código de instalação', 'codigo', 'password', 'autocomplete="off"') : ''}
    ${conta ? campo('Nome completo', 'nome', 'text', 'minlength="3" maxlength="80" autocomplete="name"') : ''}
    ${campo('E-mail', 'email', 'email', 'maxlength="120" autocomplete="username"')}
    ${campo(conta ? 'Senha (mínimo 8 caracteres)' : 'Senha', 'senha', 'password', conta ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"')}
    <p class="erro" id="erroPorta" role="alert"></p>
    <button class="btn">${{ configurar: 'Cadastrar', cadastrar: 'Enviar cadastro', entrar: 'Entrar' }[modo]}</button>
    ${modo === 'configurar' ? '' : `<button type="button" class="btn d" id="troca">${modo === 'entrar' ? 'Não tenho conta: cadastrar' : 'Já tenho conta: entrar'}</button>`}</form>`;
  if ($('troca')) $('troca').onclick = () => porta(estado, modo === 'entrar' ? 'cadastrar' : 'entrar');
  $('formPorta').onsubmit = async e => {
    e.preventDefault();
    const dados = Object.fromEntries(new FormData(e.target));
    try {
      await Nuvem.pedir(modo, dados);
      if (modo === 'cadastrar') {
        $('formPorta').innerHTML = '<h3>Cadastro enviado</h3><p>Assim que o administrador liberar, entre com seu e-mail e senha.</p><button type="button" class="btn" id="troca">Entrar</button>';
        $('troca').onclick = () => porta(estado, 'entrar');
        return;
      }
      $('porta').hidden = true; await ligar();
    } catch (err) { $('erroPorta').textContent = err.message; }
  };
}

/* ---------- contas (admin) ---------- */
async function desenharUsuarios() {
  const { usuarios } = await Nuvem.pedir('usuarios');
  const espera = usuarios.filter(u => u.papel === 'pendente').length;
  usuarios.sort((a, b) => (b.papel === 'pendente') - (a.papel === 'pendente') || a.nome.localeCompare(b.nome, 'pt-BR'));
  $('usuarios').innerHTML = `<h2>Contas</h2><p class="mut">${espera ? espera + ' cadastro(s) esperando liberação. Libere somente quem você conhece: o sistema não confirma o e-mail.' : 'Nenhum cadastro esperando.'}</p>
    ${usuarios.map(u => `<div class="caixa"><h3>${esc(u.nome)}</h3><p class="mut">${esc(u.email)} · cadastro em ${new Date(u.data).toLocaleDateString('pt-BR')}</p>
      ${u.id === base_.id ? '<p>Sua conta (administrador)</p>' : `<div class="campos"><label class="c">Perfil<select data-conta="${u.id}">${Object.entries(PAPEIS).map(([k, v]) => `<option value="${k}"${u.papel === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label></div>
      <p class="linha"><button class="btn d sm" data-nova="${u.id}">Definir nova senha</button><button class="btn d sm" data-excluir="${u.id}" data-quem="${esc(u.nome)}">Excluir conta</button></p>`}</div>`).join('')}`;
}
async function mudarConta(corpo) {
  try { await Nuvem.pedir('usuario', corpo); } catch (e) { alert(e.message); }
  await desenharUsuarios();
}

/* leitor: só o painel publicado, sem os documentos */
async function carregarPublico() {
  const j = await Nuvem.pedir('painel');
  const mudou = (j.painel?.data || null) !== (publicado?.data || null);
  publicado = j.painel;
  if (mudou) desenharGeral();
}
async function ligar() {
  let e;
  try { e = await Nuvem.pedir('estado'); }
  catch { $('selo').textContent = 'Modo local: nada é salvo, os dados somem ao fechar a página'; return; }
  /* se o Tesouro não responder, o sistema segue com os documentos */
  Nuvem.pedir('fiscal').then(r => { oficial = r.fiscal; if (oficial) atualizar(); }).catch(() => {});
  if (!e.papel) return porta(e);
  $('porta').hidden = true;
  $('quem').textContent = e.nome;
  $('quem').hidden = $('sair').hidden = $('senhas').hidden = false;
  publico = e.papel === 'leitor';
  $('limpar').hidden = e.papel !== 'admin';
  $('abas').hidden = publico;
  $('abaUsuarios').hidden = e.papel !== 'admin';
  $('exemplo').hidden = true;
  base_ = { papel: e.papel, sal: e.sal, versao: e.versao, id: e.id };
  if (publico) {
    $('selo').textContent = 'Acesso de leitura: painel com os totais';
    await carregarPublico();
    desenharGeral();
    return;
  }
  $('selo').textContent = 'Arquivos lidos no seu computador; na base ficam só os dados, sem nomes nem matrículas';
  await sincronizar();
  await publicar();
}
$('sair').onclick = async () => { try { await Nuvem.pedir('sair', {}); } finally { location.reload(); } };
$('senhas').onclick = async () => {
  const atual = prompt('Sua senha atual:');
  if (!atual) return;
  const nova = prompt('Nova senha (mínimo 8 caracteres):');
  if (nova) try { await Nuvem.pedir('senha', { atual, nova }); alert('Senha trocada.'); } catch (e) { alert(e.message); }
};
setInterval(async () => {
  if (document.hidden || /INPUT|SELECT/.test(document.activeElement?.tagName)) return;
  if (!base_ || ocupado) return;
  try {
    const e = await Nuvem.pedir('estado');
    if (e.papel !== base_.papel) return location.reload();
    if (publico) await carregarPublico();
    else if (e.versao !== base_.versao) await sincronizar();
  } catch { /* sem rede agora: tenta de novo depois */ }
}, 20000);

window.EP = { receber, estado: () => ({ docs, R, base: base_, publicado }), pronto: null };
atualizar();
window.EP.pronto = ligar();
})();
