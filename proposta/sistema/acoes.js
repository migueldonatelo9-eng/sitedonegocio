/* Plano de Ação do TCE/SC: metas, prazos, responsáveis e situação. Todos veem; quem tem senha edita. */
window.ACOES = (() => {
  const SIT = ['Não iniciada', 'Em andamento', 'Concluída'];
  const INICIAIS = ['Estudar a demanda de profissionais', 'Definir a estrutura permanente necessária', 'Avaliar a criação de cargos efetivos',
    'Realizar concursos públicos', 'Reduzir gradualmente as contratações temporárias', 'Reavaliar a parceria com a Afasc',
    'Projetar os afastamentos periodicamente', 'Estimar a demanda futura com dados demográficos', 'Apresentar o novo Plano de Ação ao TCE/SC']
    .map((acao, i) => ({ id: 'tce' + (i + 1), acao, meta: '', prazo: '', resp: '', sit: SIT[0], obs: '' }));
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const data = d => d ? d.split('-').reverse().join('/') : '';
  const hoje = () => new Date().toLocaleDateString('sv-SE');
  const atrasada = a => a.prazo && a.prazo < hoje() && a.sit !== SIT[2];
  let salvo = null, itens = INICIAIS.map(a => ({ ...a })), mexido = false, papel = null, ligado = false;

  function resumo() {
    const l = salvo?.itens || INICIAIS;
    const n = f => l.filter(f).length;
    return `<div class="caixa"><h3>Plano de Ação: monitoramento</h3>
<p class="mut">${n(a => a.sit === SIT[2])} de ${l.length} concluídas · ${n(a => a.sit === SIT[1])} em andamento · ${n(atrasada)} atrasadas · ${n(a => !a.resp)} sem responsável${salvo?.data ? ` · atualizado em ${new Date(salvo.data).toLocaleString('pt-BR')}` : ''}</p>
<div class="rolar"><table><tr><th>Ação</th><th>Meta</th><th>Prazo</th><th>Responsável</th><th>Situação</th></tr>${l.map(a => `<tr><td style="white-space:normal">${esc(a.acao)}${a.obs ? `<br><span class="mut">${esc(a.obs)}</span>` : ''}</td><td style="white-space:normal">${esc(a.meta) || 'A definir'}</td><td>${data(a.prazo) || 'A definir'}</td><td style="white-space:normal">${esc(a.resp) || 'A definir'}</td><td${atrasada(a) ? ' class="erro"' : ''}>${esc(a.sit)}${atrasada(a) ? ' (atrasada)' : ''}</td></tr>`).join('')}</table></div></div>`;
  }
  const mostrar = () => { const el = document.getElementById('acoesGeral'); if (el) el.innerHTML = resumo(); };

  function desenhar() {
    const el = document.getElementById('acoes');
    if (!ligado) { el.innerHTML = '<div class="caixa">O Plano de Ação precisa do sistema ligado ao servidor.</div>'; return; }
    const campo = (i, k, rotulo, extra = 'type="text" maxlength="300"') => `<label class="c">${rotulo}<input ${extra} data-i="${i}" data-k="${k}" value="${esc(itens[i][k])}"></label>`;
    el.innerHTML = `<div class="caixa"><h3>Plano de Ação</h3><p class="mut">Use setor ou cargo como responsável: esta tabela aparece no painel aberto. ${papel === 'admin' ? '' : 'Só o administrador remove ações.'}</p></div>
${itens.map((a, i) => `<div class="caixa"><div class="campos">${campo(i, 'acao', 'Ação')}${campo(i, 'meta', 'Meta')}${campo(i, 'prazo', 'Prazo', 'type="date"')}${campo(i, 'resp', 'Responsável')}
<label class="c">Situação<select data-i="${i}" data-k="sit">${SIT.map(s => `<option${s === a.sit ? ' selected' : ''}>${s}</option>`).join('')}</select></label>${campo(i, 'obs', 'Observação')}</div>
${papel === 'admin' ? `<button class="btn d sm" data-tirar="${i}">Remover ação</button>` : ''}</div>`).join('')}
<button class="btn d" id="acaoNova">Adicionar ação</button> <button class="btn" id="acaoSalvar">Salvar plano</button> <span class="mut" id="acaoAviso">${mexido ? 'Há alterações não salvas.' : ''}</span>`;
  }

  async function carregar() {
    try {
      const r = await (await fetch('api.php?a=acoes', { cache: 'no-store' })).json();
      ligado = 'acoes' in r;
      if (!mexido) { salvo = r.acoes; itens = (salvo?.itens || INICIAIS).map(a => ({ ...a })); }
      papel = (await (await fetch('api.php?a=estado', { cache: 'no-store' })).json()).papel;
      mostrar();
    } catch { ligado = false; }
  }
  async function salvar() {
    const aviso = document.getElementById('acaoAviso');
    try {
      const r = await Nuvem.pedir('salvaracoes', { itens, base: salvo?.data || null });
      salvo = r.acoes; itens = salvo.itens.map(a => ({ ...a })); mexido = false; desenhar(); mostrar();
      document.getElementById('acaoAviso').textContent = 'Salvo.';
    } catch (e) { aviso.textContent = e.message; }
  }
  document.addEventListener('input', e => {
    const d = e.target.dataset;
    if (!e.target.closest('#acoes') || d.k === undefined) return;
    itens[+d.i][d.k] = e.target.value; mexido = true;
    document.getElementById('acaoAviso').textContent = 'Há alterações não salvas.';
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('#acoes')) return;
    if (e.target.id === 'acaoSalvar') salvar();
    else if (e.target.id === 'acaoNova') { itens.push({ id: 'n' + Date.now(), acao: '', meta: '', prazo: '', resp: '', sit: SIT[0], obs: '' }); mexido = true; desenhar(); }
    else if (e.target.dataset.tirar !== undefined && confirm('Remover esta ação?')) { itens.splice(+e.target.dataset.tirar, 1); mexido = true; desenhar(); }
  });
  addEventListener('beforeunload', e => { if (mexido) e.preventDefault(); });
  carregar();
  setInterval(carregar, 30000);
  return { resumo, desenhar: () => { desenhar(); if (!mexido) carregar().then(desenhar); } };
})();
