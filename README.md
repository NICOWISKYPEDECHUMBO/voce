# Painel Guias Vite

Este projeto contém uma implementação do *Painel de Guias* em formato compatível com Vite e deploy no Vercel. O painel permite importar guias médicas, preencher valores a partir de catálogos GEAP/CNEN, gerenciar remessas de pagamento e, nesta versão, inclui um monitor de guias que agrupa os exames por guia e exibe cartões estilo **Papers, Please**.

## Funcionalidades principais

- **Bonecos**: 500 slots onde você cola o texto da guia copiada (Ctrl+C) e envia para a tabela. Há um botão extra "📋" que cola o conteúdo **sem formatação**, removendo quebras de linha.
- **Tabela editável**: linhas com valores podem ser filtradas, comparadas por lista ou exportadas (CSV/TSV/TXT).
- **Catálogos**: carregue catálogos GEAP e CNEN no formato `Código;Descrição;Valor` para preencher valores e sugerir nomenclaturas.
- **Remessas**: organize as guias aprovadas em remessas, some valores e marque como pagas.
- **Monitor de Guias**: agrupa as linhas da tabela por guia e exibe cards com foto de cartoon, nome, número da guia, data de emissão, lista de exames e total. Permite filtrar por nome/guia, selecionar cartões, somar os selecionados, marcar como pago e remover.

## Como rodar localmente

1. Instale as dependências:

```bash
npm install
```

2. Rode o servidor de desenvolvimento:

```bash
npm run dev
```

3. Acesse o painel em `http://localhost:5173`.

### Habilitando o backend com banco de dados

Esta versão inclui um servidor backend opcional escrito em Python que persiste
todo o estado da aplicação em um banco SQLite. Isso elimina a dependência
exclusiva do `localStorage` e permite que os dados permaneçam disponíveis
mesmo após fechar o navegador ou trocar de máquina.

1. Certifique‑se de ter o Python 3 instalado. O servidor não requer
   bibliotecas externas.
2. Na pasta `money-main`, execute:

   ```bash
   # cria/atualiza o banco e inicia o servidor na porta 3000
   npm run server
   ```

   Isso iniciará o backend em `http://localhost:3000`. O servidor expõe a rota
   `GET /api/state` para carregar o estado salvo e `POST /api/state` para
   persistir um novo estado. Todos os outros caminhos servem arquivos estáticos
   da pasta atual.
3. Execute o frontend normalmente (`npm run dev` ou `npm run build`) em outra
   janela. O painel detectará automaticamente o backend e irá salvar e
   restaurar o estado através da API. Se o backend não estiver em execução,
   o painel voltará a usar apenas o `localStorage`.

## Exportando dados para o Google Sheets

Esta versão adiciona um recurso para exportar as linhas da tabela
diretamente para uma planilha do Google. Como a API oficial do Google
Sheets requer credenciais e bibliotecas específicas, a solução
sugerida utiliza um **Google Apps Script** associado à sua planilha.

### Passos para configurar o Apps Script

1. Abra a planilha do Google que deseja utilizar.
2. No menu **Extensões → Apps Script**, crie um novo projeto.
3. Apague qualquer código existente e cole o seguinte script de exemplo:

   ```javascript
   // Este script expõe um endpoint que aceita POSTs com JSON
   // contendo `sheetLink`, `sheetTab`, `columns` e `rows`. Ele grava
   // os dados na aba indicada, substituindo qualquer conteúdo existente.
   function doPost(e) {
     const payload = JSON.parse(e.postData.contents);
     const sheet = SpreadsheetApp.openByUrl(payload.sheetLink).getSheetByName(payload.sheetTab);
     if (!sheet) {
       return ContentService.createTextOutput('Aba não encontrada');
     }
     // Limpa a aba
     sheet.clearContents();
     // Define cabeçalhos
     sheet.getRange(1, 1, 1, payload.columns.length).setValues([payload.columns]);
     // Insere linhas
     if (payload.rows && payload.rows.length) {
       sheet.getRange(2, 1, payload.rows.length, payload.columns.length).setValues(payload.rows);
     }
     return ContentService.createTextOutput('OK');
   }
   ```

4. Clique em **Deploy → New deployment**. Escolha **Web app** e, em
   "Quem tem acesso", selecione **Anyone** (qualquer pessoa). Copie a
   URL do Web App fornecida após a implantação.
5. Volte ao Painel Guias e, na área *Exportar para Google Sheets*,
   informe o link da planilha, o nome da aba de destino e a URL do Web App.
   Ao clicar em **Exportar p/ Google**, todas as linhas atuais serão
   enviadas para a planilha.

> **Observação:** A exportação envia **todas** as linhas da tabela,
> independentemente dos filtros aplicados. Adapte a função `doExportGoogle()`
> em `src/main.js` caso deseje enviar apenas as linhas visíveis.

## Como publicar no Vercel

1. Faça o push deste repositório para o GitHub.
2. No painel da Vercel, importe o repositório e use o preset **Vite**.
3. Configure os comandos:
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`

O deploy será gerado automaticamente e você terá uma URL para acessar seu painel online.