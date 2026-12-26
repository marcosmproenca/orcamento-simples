# Orçamento Simples

Aplicação web estática para montar orçamentos e propostas comerciais no navegador, com prévia em formato A4 e exportação para PDF via impressão.

## Demonstração

https://marcosmproenca.github.io/orcamento-simples/

## O que faz

- Formulário para dados do emissor (nome, CPF/CNPJ opcional e contato), número da proposta, data de emissão, validade em dias e dados do cliente.
- Lista dinâmica de itens com descrição, quantidade, valor unitário em reais (R$) e cálculo de subtotal por linha.
- Desconto em percentual (%) ou valor fixo (R$), limitado ao subtotal para evitar total negativo.
- Cálculo monetário feito em centavos inteiros com `BigInt`, evitando erros de ponto flutuante.
- Prévia atualizada em tempo real ao lado do formulário (empilhada em telas menores) e layout de impressão `@media print` para gerar PDF limpo.
- Salvamento, carregamento e exclusão de rascunhos no `localStorage` do navegador.
- Botão de novo orçamento e preenchimento inicial com dados de exemplo.

## Como adaptar

O projeto usa apenas HTML, CSS e JavaScript puro:

- **Dados iniciais de exemplo:** edite a função `createSampleData()` em `app.js`.
- **Cores, tipografia e bordas:** ajuste as variáveis em `:root` no início de `styles.css`.
- **Rótulos, campos e rodapé de assinatura:** altere diretamente `index.html` e mantenha os `id` correspondentes em `app.js`.
- **Margens do PDF:** configure `@page` dentro de `@media print` em `styles.css`.

## Como publicar no GitHub Pages

1. Faça push dos arquivos para a branch `main` de um repositório público no GitHub.
2. Em **Settings > Pages**, escolha **Deploy from a branch**, branch `main` e pasta `/ (root)`.
3. O arquivo `.nojekyll` já está incluído para servir os arquivos sem processamento Jekyll.

## Limitações

- Os rascunhos ficam salvos somente no navegador e dispositivo atual (`localStorage`); limpar os dados do site apaga os registros.
- Não há conta de usuário, banco de dados, sincronização entre aparelhos ou envio automático por e-mail/WhatsApp.
- A aparência final do PDF depende do diálogo de impressão do navegador; desabilite a opção de cabeçalhos e rodapés do navegador para remover URL e data das margens.
- Trabalha apenas em reais (R$) e não calcula impostos, retenções ou nota fiscal.

## Licença

MIT — consulte [LICENSE](LICENSE).
