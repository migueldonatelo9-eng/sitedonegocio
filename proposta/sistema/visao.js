/* Visão geral: simulador e todos os painéis numa tela. Trabalha só com totais (nunca com linhas dos documentos). */
(function () {
'use strict';

/* resume a leitura em totais por vínculo e unidade: é só isto que vai para a tela aberta */
function resumir(R, indicadores, base) {
  const celulas = (regs, extra) => {
    const m = new Map(), vistos = new Set();
    for (const r of regs) {
      let qtd = r.qtd;
      if (r.tipo === 'folha' && r.mat) { const id = [r.mat, r.vinculo, r.unidade, extra ? r.comp : ''].join('|'); qtd = vistos.has(id) ? 0 : 1; vistos.add(id); }
      const comp = extra ? r.comp : null, k = [r.vinculo, r.unidade, comp, r.custo === null].join('|');
      const x = m.get(k) || { tipo: 'unidades', vinculo: r.vinculo, unidade: r.unidade, origem: 'Base', comp, qtd: 0, custo: r.custo === null ? null : 0 };
      x.qtd += qtd; if (r.custo !== null) x.custo += r.custo;
      m.set(k, x);
    }
    return [...m.values()];
  };
  return {
    registros: celulas(R.registros), todos: celulas(R.todos.filter(r => r.comp), true), afastamentos: R.afastamentos, competencias: R.competencias,
    base, indicadores: indicadores.map(({ grupo, id, titulo, colunas, linhas, resumo, nota, falta }) => ({ grupo, id, titulo, colunas, linhas, resumo, nota, falta }))
  };
}

window.Visao = { resumir };
})();
