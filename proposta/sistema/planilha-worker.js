/* Lê planilhas fora da tela principal, para arquivos grandes não travarem a página. */
importScripts('vendor/xlsx.full.min.js');
onmessage = e => {
  try {
    const wb = XLSX.read(e.data, { type: 'array', cellDates: false, dense: true });
    const abas = wb.SheetNames.map(nome => {
      const ws = wb.Sheets[nome];
      const linhas = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: false });
      /* célula mesclada de texto (nome do CEI, por exemplo) vale para todas as linhas dela */
      const base = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']).s : { r: 0, c: 0 };
      const cheias = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true });
      for (const m of ws['!merges'] || []) {
        const v = cheias[m.s.r - base.r]?.[m.s.c - base.c];
        if (typeof v !== 'string' || !v || m.s.c !== m.e.c) continue;
        for (let r = m.s.r + 1; r <= m.e.r; r++) { const l = cheias[r - base.r]; if (l) l[m.s.c - base.c] = v; }
      }
      return { nome, linhas: (ws['!merges'] ? cheias.filter(l => l.some(x => x !== '')) : linhas) };
    }).filter(a => a.linhas.length);
    postMessage({ abas });
  } catch (err) {
    postMessage({ erro: /password-protected|file is password/i.test(err.message) ? 'Planilha protegida por senha. Salve uma cópia sem senha e envie de novo.' : 'Não consegui abrir a planilha: ' + err.message });
  }
};
