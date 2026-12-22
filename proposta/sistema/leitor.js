/* Transforma qualquer arquivo em { nome, tabelas: [{nome, linhas}], texto, notas }. */
(function () {
'use strict';
const MAX = 200 * 1024 * 1024;
const scripts = {};
const carregar = src => scripts[src] || (scripts[src] = new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = src; s.onload = ok; s.onerror = () => { delete scripts[src]; no(new Error('Falha ao carregar ' + src)); };
  document.head.appendChild(s);
}));
const ext = n => (n.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();

function decodificar(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { return new TextDecoder('windows-1252').decode(buf); }
}

function separado(texto) {
  const amostra = texto.split(/\r?\n/).slice(0, 30).join('\n').replace(/"[^"]*"/g, '');
  const sep = [';', '\t', '|', ','].map(s => [s, amostra.split(s).length - 1]).sort((a, b) => b[1] - a[1])[0];
  if (!sep[1]) return null;
  const linhas = [];
  let l = [], c = '', aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (aspas) { if (ch === '"') { if (texto[i + 1] === '"') { c += '"'; i++; } else aspas = false; } else c += ch; }
    else if (ch === '"' && c === '') aspas = true;
    else if (ch === sep[0]) { l.push(c.trim()); c = ''; }
    else if (ch === '\n') { l.push(c.trim()); c = ''; if (l.some(Boolean)) linhas.push(l); l = []; }
    else if (ch !== '\r') c += ch;
  }
  l.push(c.trim()); if (l.some(Boolean)) linhas.push(l);
  return linhas;
}

const tabelasHtml = doc => [...doc.querySelectorAll('table')].map((t, i) => ({
  nome: 'Tabela ' + (i + 1),
  linhas: [...t.rows].map(r => [...r.cells].map(c => c.textContent.replace(/\s+/g, ' ').trim()))
})).filter(t => t.linhas.length);

function planilha(buf) {
  return new Promise((ok, no) => {
    const w = new Worker('planilha-worker.js');
    w.onmessage = e => { w.terminate(); e.data.erro ? no(new Error(e.data.erro)) : ok(e.data.abas); };
    w.onerror = () => { w.terminate(); no(new Error('A leitura da planilha falhou. O arquivo pode ser grande demais para este computador.')); };
    w.postMessage(buf, [buf]);
  });
}

/* ---------- OCR (só carrega se aparecer imagem ou PDF escaneado) ---------- */
let ocrWorker;
async function ocr(imagem, aviso) {
  if (!ocrWorker) {
    aviso('preparando a leitura de imagem…');
    await carregar('vendor/ocr/tesseract.min.js');
    const base = new URL('vendor/ocr/', location.href).href;
    ocrWorker = await Tesseract.createWorker('por', 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base, gzip: true });
    await ocrWorker.setParameters({ preserve_interword_spaces: '1' });
  }
  const { data } = await ocrWorker.recognize(imagem);
  return data.text;
}
const linhasDoOcr = texto => texto.split('\n').map(l => l.trim().split(/\s{2,}|\s*\|\s*|\t/).filter(Boolean)).filter(l => l.length > 1);

/* ---------- PDF ---------- */
function celulas(itens) {
  const linhas = [];
  for (const it of itens.sort((a, b) => b.y - a.y || a.x - b.x)) {
    const l = linhas[linhas.length - 1];
    if (l && Math.abs(l.y - it.y) <= Math.max(2, it.h * .5)) l.itens.push(it);
    else linhas.push({ y: it.y, itens: [it] });
  }
  return linhas.map(l => {
    const cels = [];
    for (const it of l.itens.sort((a, b) => a.x - b.x)) {
      const c = cels[cels.length - 1];
      if (c && it.x - c.fim < Math.max(5, it.h * .8)) { c.t += (it.x - c.fim > 1 ? ' ' : '') + it.s; c.fim = it.x + it.w; }
      else cels.push({ t: it.s, x: it.x, fim: it.x + it.w });
    }
    return cels;
  });
}

/* com cabeçalho reconhecido, cada célula vai para a coluna mais próxima (células vazias não deslocam as outras) */
function tabelaPdf(linhas) {
  const h = Analise.acharCabecalho(linhas.map(l => l.map(c => c.t)));
  if (h < 0 || new Set(linhas[h].map(c => Analise.campoDe(c.t)).filter(Boolean)).size < 2)
    return linhas.filter(l => l.length > 1).map(l => l.map(c => c.t));
  const cab = linhas[h], titulo = cab.map(c => c.t).join('|');
  const saida = [cab.map(c => c.t)];
  linhas.slice(h + 1).forEach(l => {
    if (l.length < 2 || l.map(c => c.t).join('|') === titulo) return;
    const r = cab.map(() => '');
    for (const c of l) {
      let melhor = 0, nota = -Infinity;
      cab.forEach((k, i) => {
        const sobre = Math.min(c.fim, k.fim) - Math.max(c.x, k.x);
        const n = sobre > 0 ? sobre : -Math.abs((c.x + c.fim) / 2 - (k.x + k.fim) / 2);
        if (n > nota) { nota = n; melhor = i; }
      });
      r[melhor] = r[melhor] ? r[melhor] + ' ' + c.t : c.t;
    }
    saida.push(r);
  });
  return saida;
}

async function pdf(buf, aviso, notas) {
  const lib = await import('./vendor/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.mjs';
  const tarefa = lib.getDocument({ data: buf, cMapUrl: 'vendor/cmaps/', cMapPacked: true, standardFontDataUrl: 'vendor/standard_fonts/', isEvalSupported: false });
  let doc;
  try { doc = await tarefa.promise; }
  catch (e) { throw new Error(e.name === 'PasswordException' ? 'PDF protegido por senha. Envie uma cópia sem senha.' : 'PDF danificado ou inválido.'); }
  const linhas = [], escaneadas = [];
  let texto = '';
  for (let p = 1; p <= doc.numPages; p++) {
    aviso(`página ${p} de ${doc.numPages}`);
    const pg = await doc.getPage(p);
    const itens = (await pg.getTextContent()).items.filter(i => i.str && i.str.trim())
      .map(i => ({ s: i.str.trim(), x: i.transform[4], y: i.transform[5], w: i.width, h: i.height || 10 }));
    if (itens.length > 3) {
      const l = celulas(itens);
      linhas.push(...l);
      texto += l.map(c => c.map(x => x.t).join('  ')).join('\n') + '\n';
    } else {
      const vp = pg.getViewport({ scale: 2.2 });
      const cv = document.createElement('canvas');
      cv.width = vp.width; cv.height = vp.height;
      await pg.render({ canvas: cv, canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      aviso(`lendo imagem da página ${p} de ${doc.numPages} (mais demorado)`);
      const t = await ocr(cv, aviso);
      texto += t + '\n';
      escaneadas.push(...linhasDoOcr(t));
      cv.width = cv.height = 0;
    }
    pg.cleanup();
  }
  await tarefa.destroy();
  const tabelas = [];
  const t = tabelaPdf(linhas);
  if (t.length > 1) tabelas.push({ nome: 'Tabela do PDF', linhas: t });
  if (escaneadas.length > 1) {
    tabelas.push({ nome: 'Páginas escaneadas', linhas: escaneadas });
    notas.push('Parte do PDF é imagem escaneada. O reconhecimento pode errar letras e números: confira com o original.');
  }
  return { tabelas, texto };
}

/* XML: cada elemento repetido (o mais interno) vira uma linha, com atributos, níveis internos e dados dos níveis acima. */
function tabelasXml(raiz) {
  const filhos = el => [...el.children];
  /* repetido = a mesma posição na árvore aparece mais de uma vez no arquivo, mesmo que sob pais diferentes */
  const caminho = el => { const c = []; for (let p = el; p; p = p.parentElement) c.push(p.tagName); return c.join('/'); };
  const listas = new Set();
  for (const el of raiz.getElementsByTagName('*')) if (el.nextElementSibling && filhos(el.parentElement).some(x => x !== el && x.tagName === el.tagName)) listas.add(caminho(el));
  const repetido = el => !!el.parentElement && (el.children.length > 0 || el.attributes.length > 0) && listas.has(caminho(el));
  const todos = [raiz, ...raiz.getElementsByTagName('*')];
  const comRegistro = new Set();
  for (const el of todos) if (repetido(el)) for (let p = el.parentElement; p; p = p.parentElement) comRegistro.add(p);
  const campos = (el, pai, out) => {
    for (const at of el.attributes) if (!/^(xmlns|xsi)(:|$)/.test(at.name)) out.push([at.localName, pai, at.value.trim()]);
    if (!el.children.length) { const t = el.textContent.trim(); if (t) out.push([el.localName, pai, t]); }
    else for (const c of el.children) campos(c, el.localName, out);
    return out;
  };
  const dinheiro = v => /^-?(\d{1,3}(\.\d{3})*,\d{1,2}|\d+[.,]\d{2})$/.test(v);
  const grupos = new Map(), usados = new Set();
  for (const el of todos) {
    if (!repetido(el) || comRegistro.has(el)) continue;
    const pares = campos(el, el.localName, []);
    for (let p = el.parentElement, meu = el; p; meu = p, p = p.parentElement) {
      const acima = [];
      for (const at of p.attributes) if (!/^(xmlns|xsi)(:|$)/.test(at.name)) acima.push([at.localName, p.localName, at.value.trim()]);
      for (const c of p.children) if (c !== meu && c.tagName !== meu.tagName && !repetido(c) && !comRegistro.has(c)) campos(c, p.localName, acima);
      /* valor do registro de cima entra só na primeira linha, para não somar em dobro */
      const ja = usados.has(p); usados.add(p);
      pares.push(...acima.map(([n, pai, v]) => [/^(nome|descricao|descrição)$/i.test(n) ? pai : n, pai, ja && dinheiro(v) ? '' : v]));
    }
    const linha = new Map();
    for (const [n, pai, v] of pares) {
      let k = n, i = 2;
      if (linha.has(k)) k = pai + '.' + n;
      while (linha.has(k)) k = pai + '.' + n + ' ' + i++;
      linha.set(k, v);
    }
    const g = grupos.get(el.localName) || []; g.push(linha); grupos.set(el.localName, g);
  }
  return [...grupos].filter(([, v]) => v.length > 1).map(([nome, v]) => {
    const cols = [...new Set(v.flatMap(m => [...m.keys()]))];
    return { nome, linhas: [cols, ...v.map(m => cols.map(c => m.get(c) ?? ''))] };
  });
}

async function zipDe(buf) {
  await carregar('vendor/jszip.min.js');
  return JSZip.loadAsync(buf);
}

async function lerBuffer(nome, buf, aviso, nivel) {
  const e = ext(nome), notas = [];
  const um = extra => [Object.assign({ nome, tabelas: [], texto: '', notas }, extra)];
  if (!buf.byteLength) throw new Error('Arquivo vazio.');
  const ini = new Uint8Array(buf.slice(0, 8));
  const ehPdf = ini[0] === 0x25 && ini[1] === 0x50 && ini[2] === 0x44 && ini[3] === 0x46;

  if (ehPdf || e === 'pdf') return um(await pdf(new Uint8Array(buf), aviso, notas));
  if (['xlsx', 'xls', 'xlsm', 'xlsb', 'xltx', 'ods', 'fods', 'numbers', 'dbf'].includes(e))
    return um({ tabelas: await planilha(buf) });
  if (['csv', 'tsv', 'txt', 'prn', 'md', 'log'].includes(e)) {
    const texto = decodificar(buf), l = separado(texto);
    return um({ texto, tabelas: l && l.length > 1 ? [{ nome: 'Dados', linhas: l }] : [] });
  }
  if (e === 'json') {
    let j;
    try { j = JSON.parse(decodificar(buf)); } catch { throw new Error('JSON inválido.'); }
    const listas = Array.isArray(j) ? [['Dados', j]] : Object.entries(j || {}).filter(([, v]) => Array.isArray(v));
    const tabelas = listas.map(([n, v]) => {
      if (Array.isArray(v[0])) return { nome: n, linhas: v };
      const cols = [...new Set(v.flatMap(o => Object.keys(o || {})))];
      return { nome: n, linhas: [cols, ...v.map(o => cols.map(c => typeof o?.[c] === 'object' && o[c] ? JSON.stringify(o[c]) : o?.[c] ?? ''))] };
    }).filter(t => t.linhas.length > 1);
    return um({ tabelas, texto: tabelas.length ? '' : JSON.stringify(j, null, 1) });
  }
  if (e === 'xml') {
    const t = decodificar(buf);
    if (/urn:schemas-microsoft-com:office:spreadsheet/.test(t)) return um({ tabelas: await planilha(buf) });
    const doc = new DOMParser().parseFromString(t, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('XML inválido.');
    const tabelas = tabelasXml(doc.documentElement);
    if (!tabelas.length) notas.push('Não encontrei registros repetidos neste XML: nada foi somado. Confira o arquivo ou envie em CSV.');
    return um({ tabelas, texto: doc.documentElement.textContent });
  }
  if (e === 'html' || e === 'htm') {
    const doc = new DOMParser().parseFromString(decodificar(buf), 'text/html');
    return um({ tabelas: tabelasHtml(doc), texto: doc.body.textContent });
  }
  if (e === 'docx') {
    await carregar('vendor/mammoth.browser.min.js');
    let r;
    try { r = await mammoth.convertToHtml({ arrayBuffer: buf }, { convertImage: mammoth.images.imgElement(async () => ({ src: '' })) }); }
    catch { throw new Error('Não consegui abrir o Word. Salve de novo como .docx.'); }
    const doc = new DOMParser().parseFromString(r.value, 'text/html');
    const texto = [...doc.body.querySelectorAll('p,h1,h2,h3,h4,li,tr')].map(x => x.tagName === 'TR' ? [...x.cells].map(c => c.textContent).join('  ') : x.closest('tr') ? '' : x.textContent).filter(Boolean).join('\n');
    return um({ tabelas: tabelasHtml(doc), texto });
  }
  if (e === 'odt' || e === 'odp' || e === 'pptx') {
    const z = await zipDe(buf);
    const partes = z.file(e === 'pptx' ? /^ppt\/slides\/slide\d+\.xml$/ : /^content\.xml$/);
    const tabelas = [];
    let texto = '';
    for (const f of partes) {
      const doc = new DOMParser().parseFromString(await f.async('string'), 'application/xml');
      const todos = (el, n) => [...el.getElementsByTagName('*')].filter(x => x.localName === n);
      for (const t of todos(doc, e === 'pptx' ? 'tbl' : 'table'))
        tabelas.push({ nome: 'Tabela ' + (tabelas.length + 1), linhas: todos(t, e === 'pptx' ? 'tr' : 'table-row').map(r => todos(r, e === 'pptx' ? 'tc' : 'table-cell').map(c => c.textContent.trim())) });
      texto += todos(doc, 'p').map(p => p.textContent).join('\n') + '\n';
    }
    return um({ tabelas, texto });
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tif', 'tiff'].includes(e)) {
    if (e.startsWith('tif')) throw new Error('Imagem TIFF não abre no navegador. Converta para PDF ou JPG.');
    aviso('lendo a imagem');
    const texto = await ocr(new Blob([buf]), aviso);
    const l = linhasDoOcr(texto);
    notas.push('Texto reconhecido a partir de imagem: confira os números com o original.');
    return um({ texto, tabelas: l.length > 1 ? [{ nome: 'Imagem', linhas: l }] : [] });
  }
  if (e === 'zip') {
    if (nivel > 1) throw new Error('ZIP dentro de ZIP demais.');
    const z = await zipDe(buf), saida = [];
    let total = 0;
    for (const f of Object.values(z.files)) {
      if (f.dir || /(^|\/)(\.|__MACOSX)/.test(f.name)) continue;
      total += f._data?.uncompressedSize || 0;
      if (total > MAX * 2) throw new Error('O conteúdo do ZIP é grande demais. Envie em partes.');
      const n = nome + ' › ' + f.name;
      try { saida.push(...await lerBuffer(n, await f.async('arraybuffer'), aviso, nivel + 1)); }
      catch (err) { saida.push({ nome: n, tabelas: [], texto: '', notas: [], erro: err.message }); }
    }
    return saida;
  }
  if (e === 'doc' || e === 'ppt' || e === 'rtf') throw new Error(`Formato .${e} antigo. Salve como .docx ou PDF e envie de novo.`);
  /* extensão desconhecida: se for texto, lê; se for binário, avisa */
  if (!new Uint8Array(buf.slice(0, 2000)).includes(0)) {
    const texto = decodificar(buf), l = separado(texto);
    return um({ texto, tabelas: l && l.length > 1 ? [{ nome: 'Dados', linhas: l }] : [] });
  }
  throw new Error(`Formato .${e || '?'} não reconhecido.`);
}

window.Leitor = {
  async ler(arquivo, aviso = () => {}) {
    if (arquivo.size > MAX) throw new Error('Arquivo acima de 200 MB. Divida em partes.');
    return lerBuffer(arquivo.name, await arquivo.arrayBuffer(), aviso, 0);
  }
};
})();
