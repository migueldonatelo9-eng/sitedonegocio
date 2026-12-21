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
const op = { soProf: true, encargosPct: 0 };
const sim = { sp: 0, sa: 0, ef: null, act: null, conv: null, contado: false, rcl: null, dtp: null };
const ver = { d: 0, t: 0, pag: 0, busca: '' };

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
        if (chaves.has(k)) { docs.push({ nome: f.name, tabelas: [], notas: [], erro: 'Arquivo idêntico a outro já carregado: ignorado para não somar duas vezes.' }); continue; }
        const novos = await Leitor.ler(f, aviso);
        if (g !== geracao) return;
        chaves.add(k);
        for (const d of novos) d.tabelas.forEach(t => A.preparar(t));
        docs.push(...novos);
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
  $('lista').innerHTML = docs.map((d, di) => `<div class="caixa">
    <h3>${esc(d.nome)} <button class="btn d sm" data-rm="${di}">Remover</button></h3>
    ${d.erro ? `<p class="erro">${esc(d.erro)}</p>` : ''}
    ${(d.notas || []).map(n => `<div class="nota">${esc(n)}</div>`).join('')}
    ${!d.erro && !d.tabelas.length ? `<p class="mut">${d.texto?.trim() ? 'Texto lido (' + nf(d.texto.length) + ' caracteres), sem tabela. Valores fiscais citados no texto aparecem no Simulador.' : 'Nada legível encontrado neste arquivo.'}</p>` : ''}
    ${d.tabelas.map((t, ti) => `<div style="margin-top:10px">
      <b>${esc(t.nome)}</b> <span class="mut">— ${nf(t.dados.length)} linhas, ${t.colunas.length} colunas</span>
      <div class="campos"><label class="c">Tipo da tabela<select data-tipo="${di}.${ti}">${Object.entries(A.TIPOS).map(([k, v]) => `<option value="${k}"${t.tipo === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label></div>
      <details><summary>Conferir colunas reconhecidas (${Object.keys(t.mapa).length})</summary>
        <div class="campos"><label class="c">Linha dos títulos<input type="number" min="0" max="${t.linhas.length}" value="${t.cabecalho + 1}" data-cab="${di}.${ti}"></label>
        ${A.CAMPOS.map(([k, nome]) => `<label class="c">${nome}<select data-mapa="${di}.${ti}.${k}"><option value="">—</option>${t.colunas.map((c, i) => `<option value="${i}"${t.mapa[k] === i ? ' selected' : ''}>${esc(c.slice(0, 40))}</option>`).join('')}</select></label>`).join('')}</div>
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
  $('painel').innerHTML = !docs.length ? vazio : `<div class="campos nao-imprimir">
    <label class="c">Cargos considerados<select id="soProf"><option value="1"${op.soProf ? ' selected' : ''}>Somente professores (quando há coluna de cargo)</option><option value="0"${op.soProf ? '' : ' selected'}>Todos os cargos</option></select></label>
    <label class="c">Encargos a somar sobre o salário, se a planilha não trouxer (%)<input type="number" id="enc" min="0" max="100" step="0.5" value="${op.encargosPct}"></label>
  </div>${blocos()}`;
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
function base() {
  const ef = vinc('Efetivo'), act = vinc('ACT / temporário'), conv = vinc('Conveniado');
  return {
    nAct: act.prof, nConv: conv.prof,
    ef: sim.ef ?? (ef.medio ? Math.round(ef.medio) : null),
    act: sim.act ?? (act.medio ? Math.round(act.medio) : null),
    conv: sim.conv ?? (conv.medio ? Math.round(conv.medio) : null),
    rcl: sim.rcl ?? R.fiscal.rcl[0]?.valor ?? null,
    dtp: sim.dtp ?? R.fiscal.dtp[0]?.valor ?? null
  };
}
function cenario() {
  const b = base();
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
function resultado() {
  const c = cenario();
  if (c.faltam) return `<div class="nota">Para calcular, preencha: <b>${c.faltam.join(', ')}</b>.</div>`;
  return `<div class="caixa"><p><span class="faixa" style="background:${c.banda[3]}">${c.banda[2]}</span> <b>${f1(c.pct)}%</b> da receita vai para pessoal (hoje: ${f1(c.p0)}%).</p>
    <p style="margin-top:8px">${c.banda[4]}</p>
    <p style="margin-top:8px">Acréscimo anual: <b>${brl(c.add)}</b>. ${c.margem >= 0 ? `Ainda cabem <b>${brl(c.margem)}</b> por ano antes do limite prudencial.` : `Passa do limite prudencial em <b>${brl(-c.margem)}</b> por ano.`}</p></div>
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

/* ---------- relatório ---------- */
function desenharRel() {
  if (!docs.length) { $('relatorio').innerHTML = vazio; return; }
  $('relatorio').innerHTML = `<div class="linha nao-imprimir"><button class="btn" id="xlsx">Baixar Excel</button><button class="btn d" id="pdf">Imprimir / salvar em PDF</button></div>
    <h2>Relatório executivo</h2><p class="mut">Gerado em ${new Date().toLocaleDateString('pt-BR')} a partir de ${docs.filter(d => !d.erro).length} arquivo(s). Não constitui parecer contábil ou jurídico.</p>
    ${blocos()}<h2>Cenário simulado</h2>${resultado()}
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
  XLSX.writeFile(wb, 'educaplan-dados.xlsx');
}

/* ---------- ligação ---------- */
const DESENHOS = { arquivos: desenharArquivos, painel: desenharPainel, dados: desenharDados, simulador: desenharSim, relatorio: desenharRel };
let aba = 'arquivos';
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
  $('solta').classList.toggle('sobre', ev === 'dragover');
  if (ev === 'drop' && e.dataTransfer.files.length) { abrir('arquivos'); receber(e.dataTransfer.files); }
});
$('limpar').onclick = () => {
  geracao++; docs = []; chaves.clear(); ocupado = false; fila = Promise.resolve();
  Object.assign(sim, { sp: 0, sa: 0, ef: null, act: null, conv: null, contado: false, rcl: null, dtp: null });
  $('prog').textContent = ''; abrir('arquivos'); atualizar();
};
const alvo = s => { const [d, t, k] = s.split('.'); return [docs[d].tabelas[t], k]; };
document.addEventListener('change', e => {
  const x = e.target, ds = x.dataset;
  if (ds.tipo) { alvo(ds.tipo)[0].tipo = x.value; atualizar(); }
  else if (ds.mapa) { const [t, k] = alvo(ds.mapa); if (x.value === '') delete t.mapa[k]; else t.mapa[k] = +x.value; t.tipo = A.tipoDe(t.mapa); atualizar(); }
  else if (ds.cab) { const t = alvo(ds.cab)[0]; t.cabecalho = Math.min(Math.max(+x.value - 1, -1), t.linhas.length - 1); delete t.mapa; delete t.tipo; A.preparar(t); atualizar(); }
  else if (ds.sim) { sim[ds.sim] = A.num(x.value); desenharSim(); }
  else if (x.id === 'soProf') { op.soProf = x.value === '1'; atualizar(); }
  else if (x.id === 'enc') { op.encargosPct = Math.min(Math.max(+x.value || 0, 0), 100); atualizar(); }
  else if (x.id === 'contado') { sim.contado = x.checked; desenharSim(); }
  else if (x.id === 'qual') { [ver.d, ver.t] = x.value.split('.').map(Number); ver.pag = 0; ver.busca = ''; desenharDados(); }
});
document.addEventListener('input', e => {
  const x = e.target;
  if (x.id === 'sp' || x.id === 'sa') {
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
  if (ds.rm) { if (ocupado) return; docs.splice(+ds.rm, 1); chaves.clear(); atualizar(); }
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
  receber([csv('exemplo_folha_11-2026.csv', folha), csv('exemplo_conveniados.csv', conv), csv('exemplo_rgf.csv', rgf)]);
};

window.EP = { receber, estado: () => ({ docs, R }) };
atualizar();
})();
