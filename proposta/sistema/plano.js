/* Quadro fixo "Plano TCE": notícia oficial do TCE/SC de 30/09/2026 e orçamento declarado ao Tesouro. */
Object.defineProperty(window, 'PLANO', { get: () => (window.ACOES ? `<div id="acoesGeral">${ACOES.resumo()}</div>` : '') + PLANO_TCE });
const PLANO_TCE = (() => {
  const t = (cab, linhas) => `<div class="rolar"><table><tr>${cab.map(c => `<th>${c}</th>`).join('')}</tr>${linhas.map(l => `<tr>${l.map(c => `<td style="white-space:normal">${c}</td>`).join('')}</tr>`).join('')}</table></div>`;
  return `<div class="caixa"><h3>Plano TCE: novo Plano de Ação em 180 dias</h3>
<p class="mut">Processo PMO 24/00246569, Decisão n. 643/2026, publicada em 18/09/2026. Confirmar com a Procuradoria a data final da contagem.</p>
<h3 style="margin-top:14px">Situação apontada pelo Tribunal</h3>
${t(['Indicador', 'Dado', 'Referência'], [
  ['Professores temporários', '247 → 378', '2023 → maio/2024'],
  ['Meta do plano de 2022', 'cerca de 101 temporários e 136 vagas por concurso', 'cumprida em parte'],
  ['Afasc', '40 Centros de Educação Infantil e 1.016 professores', 'dados examinados no processo']])}
<h3 style="margin-top:14px">O que o novo plano precisa ter</h3>
${t(['Exigência', 'No sistema', 'O que falta'], [
  ['Cronograma e metas', 'Plano de Ação e curva de substituição', 'Prazos, metas e quantitativos'],
  ['Responsáveis e monitoramento', 'Plano de Ação', 'Definição da Secretaria'],
  ['Demanda de profissionais e estrutura permanente', 'Déficit e aluno por profissional', 'Turmas e quadro de cargos'],
  ['Criação de cargos e concursos', 'Simulação de custo e efeito na LRF', 'Folha e quadro de cargos'],
  ['Reavaliação da parceria com a Afasc', 'Comparativo de custo', 'Dados da Afasc'],
  ['Projeção de afastamentos (recomendação)', 'Licenças e reserva técnica', 'Histórico de afastamentos'],
  ['Demanda futura por dados demográficos (recomendação)', 'Projeção com nascimentos do IBGE', 'Capacidade das unidades e fila']])}
<h3 style="margin-top:14px">Orçamento de 2026, função Educação</h3>
${t(['Área', 'Orçamento atualizado', 'Liquidado até outubro'], [
  ['Educação, total', 'R$ 589,3 milhões', 'R$ 288,4 milhões'],
  ['Ensino Fundamental', 'R$ 372,3 milhões', 'R$ 180,1 milhões'],
  ['Educação Infantil', 'R$ 172,1 milhões', 'R$ 86,6 milhões']])}
<p class="mut">Fontes: TCE/SC, notícia de 30/09/2026; Tesouro Nacional (Siconfi), RREO Anexo 02, 5º bimestre de 2026, sem despesas intraorçamentárias.</p></div>`;
})();
