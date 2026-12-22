# EducaPlan TCE

- `index.html`: página da proposta (proposta.sitedonegocio.com.br)
- `sistema/`: o sistema. Lê os arquivos no navegador; nada é enviado a servidor.
  - `leitor.js`: Excel, CSV, ODS, PDF (com OCR), Word, imagens, XML, JSON, ZIP
  - `analise.js`: reconhece as colunas e consolida os dados
  - `vendor/`: bibliotecas hospedadas junto (SheetJS, PDF.js, Mammoth, JSZip, Tesseract)

Para publicar, envie o conteúdo desta pasta para a raiz do subdomínio. O sistema precisa de http(s); não abre direto do disco.
O servidor precisa entregar `.mjs` como `text/javascript`.
